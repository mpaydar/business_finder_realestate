import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Economic Census is published every 5 years; 2022 is the latest release.
const CENSUS_YEAR = 2022;

const NaicsSchema = z.object({
  naicsCode: z
    .string()
    .describe(
      "The single most specific 6-digit 2022 NAICS code for this business, e.g. '722511' for full-service restaurants or '812112' for beauty salons.",
    ),
  naicsLabel: z.string().describe("The official NAICS industry title for that code."),
  confident: z
    .boolean()
    .describe(
      "False if the listing description is too vague, mixed, or unusual to confidently assign one specific NAICS code.",
    ),
});

async function classifyNaics(title: string, description: string) {
  const response = await anthropic.messages.parse({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 512,
    system:
      "You classify a business-for-sale listing into the single best-matching 2022 NAICS industry code (6-digit " +
      "'national industry' level) used by the US Census Bureau's Economic Census. Pick the most specific code that " +
      "plausibly matches the core business activity described.",
    messages: [
      { role: "user", content: `Listing title: ${title}\nDescription: ${description}` },
    ],
    output_config: { format: zodOutputFormat(NaicsSchema) },
  });
  return response.parsed_output;
}

// The Census geocoder's Counties layer gives a state FIPS code but not a
// human-readable state name, so map it ourselves for display purposes.
const STATE_FIPS_NAMES: Record<string, string> = {
  "01": "Alabama", "02": "Alaska", "04": "Arizona", "05": "Arkansas", "06": "California",
  "08": "Colorado", "09": "Connecticut", "10": "Delaware", "11": "District of Columbia",
  "12": "Florida", "13": "Georgia", "15": "Hawaii", "16": "Idaho", "17": "Illinois",
  "18": "Indiana", "19": "Iowa", "20": "Kansas", "21": "Kentucky", "22": "Louisiana",
  "23": "Maine", "24": "Maryland", "25": "Massachusetts", "26": "Michigan", "27": "Minnesota",
  "28": "Mississippi", "29": "Missouri", "30": "Montana", "31": "Nebraska", "32": "Nevada",
  "33": "New Hampshire", "34": "New Jersey", "35": "New Mexico", "36": "New York",
  "37": "North Carolina", "38": "North Dakota", "39": "Ohio", "40": "Oklahoma", "41": "Oregon",
  "42": "Pennsylvania", "44": "Rhode Island", "45": "South Carolina", "46": "South Dakota",
  "47": "Tennessee", "48": "Texas", "49": "Utah", "50": "Vermont", "51": "Virginia",
  "53": "Washington", "54": "West Virginia", "55": "Wisconsin", "56": "Wyoming",
  "72": "Puerto Rico",
};

async function resolveCounty(lat: number, lon: number) {
  const url = new URL(
    "https://geocoding.geo.census.gov/geocoder/geographies/coordinates",
  );
  url.searchParams.set("x", String(lon));
  url.searchParams.set("y", String(lat));
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("layers", "Counties");
  url.searchParams.set("format", "json");

  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const county = data?.result?.geographies?.Counties?.[0];
  if (!county?.STATE || !county?.COUNTY) return null;

  return {
    stateFips: county.STATE as string,
    countyFips: county.COUNTY as string,
    countyName: (county.NAME as string) ?? "",
    stateName: STATE_FIPS_NAMES[county.STATE as string] ?? "",
  };
}

interface EconomicCensusMatch {
  geoLevel: "county" | "state";
  naicsCode: string;
  establishments: number;
  totalRevenueThousands: number;
}

// Economic Census figures are frequently suppressed at the detailed 6-digit
// NAICS level for smaller counties (to avoid disclosing an individual
// business's revenue), so we widen the NAICS code and, failing that, widen
// the geography until we find a published figure.
async function fetchEconomicCensus(params: {
  naicsCode: string;
  stateFips: string;
  countyFips: string;
  apiKey: string;
}): Promise<EconomicCensusMatch | null> {
  const codesToTry = [
    params.naicsCode,
    params.naicsCode.slice(0, 4),
    params.naicsCode.slice(0, 3),
    params.naicsCode.slice(0, 2),
  ].filter((c, i, arr) => c.length >= 2 && arr.indexOf(c) === i);

  for (const code of codesToTry) {
    const url = new URL(`https://api.census.gov/data/${CENSUS_YEAR}/ecnbasic`);
    url.searchParams.set("get", "RCPTOT,ESTAB");
    url.searchParams.set("for", `county:${params.countyFips}`);
    url.searchParams.set("in", `state:${params.stateFips}`);
    url.searchParams.set("NAICS2022", code);
    url.searchParams.set("key", params.apiKey);

    const res = await fetch(url);
    if (!res.ok) continue;
    const rows = await res.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length < 2) continue;

    const [header, row] = rows as [string[], string[]];
    const rcptot = Number(row[header.indexOf("RCPTOT")]);
    const estab = Number(row[header.indexOf("ESTAB")]);
    if (!rcptot || !estab) continue;

    return { geoLevel: "county", naicsCode: code, establishments: estab, totalRevenueThousands: rcptot };
  }

  // Nothing published at county level for any code width — fall back to state.
  for (const code of codesToTry) {
    const url = new URL(`https://api.census.gov/data/${CENSUS_YEAR}/ecnbasic`);
    url.searchParams.set("get", "RCPTOT,ESTAB");
    url.searchParams.set("for", `state:${params.stateFips}`);
    url.searchParams.set("NAICS2022", code);
    url.searchParams.set("key", params.apiKey);

    const res = await fetch(url);
    if (!res.ok) continue;
    const rows = await res.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length < 2) continue;

    const [header, row] = rows as [string[], string[]];
    const rcptot = Number(row[header.indexOf("RCPTOT")]);
    const estab = Number(row[header.indexOf("ESTAB")]);
    if (!rcptot || !estab) continue;

    return { geoLevel: "state", naicsCode: code, establishments: estab, totalRevenueThousands: rcptot };
  }

  return null;
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    title?: string;
    description?: string;
    type?: string;
    lat?: number;
    lon?: number;
  } | null;

  if (body?.type !== "business") {
    return NextResponse.json({ available: false, reason: "Only business listings have a NAICS-based revenue benchmark." });
  }

  const title = body.title?.trim();
  const description = body.description?.trim() ?? "";
  const lat = body.lat;
  const lon = body.lon;

  if (!title || lat == null || lon == null) {
    return NextResponse.json({ available: false, reason: "Missing listing details or location." });
  }

  const censusApiKey = process.env.CENSUS_API_KEY;
  if (!censusApiKey || !process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ available: false, reason: "Server is missing CENSUS_API_KEY or ANTHROPIC_API_KEY." });
  }

  const [naics, county] = await Promise.all([
    classifyNaics(title, description),
    resolveCounty(lat, lon),
  ]);

  if (!naics || !naics.confident) {
    return NextResponse.json({ available: false, reason: "Couldn't confidently classify this business's industry." });
  }
  if (!county) {
    return NextResponse.json({ available: false, reason: "Couldn't resolve a county for this listing's location." });
  }

  const match = await fetchEconomicCensus({
    naicsCode: naics.naicsCode,
    stateFips: county.stateFips,
    countyFips: county.countyFips,
    apiKey: censusApiKey,
  });

  if (!match) {
    return NextResponse.json({
      available: false,
      reason: `No published Economic Census revenue figures for ${naics.naicsLabel} near ${county.countyName || "this area"}.`,
    });
  }

  const totalRevenue = match.totalRevenueThousands * 1000;
  const revenuePerEstablishment = Math.round(totalRevenue / match.establishments);

  return NextResponse.json({
    available: true,
    naicsCode: match.naicsCode,
    naicsLabel: naics.naicsLabel,
    geoLevel: match.geoLevel,
    geoName: match.geoLevel === "county" ? county.countyName : county.stateName,
    establishments: match.establishments,
    totalRevenue,
    revenuePerEstablishment,
    year: CENSUS_YEAR,
    source: `US Census Bureau, ${CENSUS_YEAR} Economic Census`,
  });
}
