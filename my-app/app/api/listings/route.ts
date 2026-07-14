import { NextRequest, NextResponse } from "next/server";
import { Firecrawl } from "firecrawl";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

const ListingSchema = z.object({
  title: z.string(),
  type: z.enum(["business", "property"]),
  price: z.string().nullable(),
  address: z
    .string()
    .nullable()
    .describe(
      "The street address or location of the listing if stated in the source content, e.g. '123 Main St, Springfield, IL'. Null if not stated.",
    ),
  phone: z
    .string()
    .nullable()
    .describe("Contact phone number for the listing if present in the source content. Null if not stated."),
  email: z
    .string()
    .nullable()
    .describe("Contact email address for the listing if present in the source content. Null if not stated."),
  description: z.string(),
  url: z.string(),
  image: z
    .string()
    .nullable()
    .describe(
      "Absolute URL to a photo of the listing (storefront, property exterior/interior, etc.) if one appears " +
        "in the source content, e.g. from a markdown image tag (![alt](url)) or an <img> src. Null if no photo " +
        "is present in the source content.",
    ),
  shopFeatures: z
    .array(z.string())
    .nullable()
    .describe(
      "Short tags (2-4 words each) for any garage/auto-shop-relevant physical features explicitly mentioned in " +
        "the source content, e.g. '3 service bays', '12-ft drive-in door', 'two-post lift', '3-phase power', " +
        "'fenced lot', 'industrial zoning', 'oil/waste separator'. Only include what's actually stated — do not " +
        "infer or guess. Null (not an empty array) if nothing like this is mentioned.",
    ),
});

const ListingsSchema = z.object({
  listings: z.array(ListingSchema),
});

const IntentSchema = z.object({
  searchTerms: z
    .string()
    .describe(
      "The core subject being searched for, e.g. 'mechanic shops', 'warehouses', 'coffee shops', 'commercial real estate'.",
    ),
  area: z
    .string()
    .nullable()
    .describe(
      "The location mentioned in the prompt (city, neighborhood, zip, etc.), normalized to a clear place name. Null if no location is mentioned.",
    ),
  listingTypes: z
    .array(z.enum(["business", "property"]))
    .min(1)
    .describe(
      "Which kinds of listings the user wants: 'business' for operating businesses for sale (e.g. a mechanic shop as a business), 'property' for commercial real estate/land/buildings for sale. Include both if ambiguous or if the request could reasonably cover either.",
    ),
});

const firecrawl = new Firecrawl({ apiKey: process.env.FIRECRAWL_API_KEY });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

interface NormalizedResult {
  url: string;
  title: string;
  content: string;
}

async function searchFor(query: string): Promise<NormalizedResult[]> {
  const results = await firecrawl.search(query, {
    sources: ["web"],
    limit: 3,
    scrapeOptions: { formats: ["markdown"], onlyMainContent: true },
  });

  return (results.web ?? []).map((r) => {
    const metadata = "metadata" in r ? r.metadata : undefined;
    const url = ("url" in r ? r.url : undefined) ?? metadata?.sourceURL ?? metadata?.url ?? "";
    const title = ("title" in r ? r.title : undefined) ?? metadata?.title ?? "";
    const content =
      ("markdown" in r ? r.markdown : undefined) ??
      ("description" in r ? r.description : undefined) ??
      "";
    return { url, title, content: content.slice(0, 6000) };
  });
}

type StreamEvent =
  | { type: "status"; message: string }
  | { type: "done"; listings: z.infer<typeof ListingSchema>[] }
  | { type: "error"; message: string };

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    prompt?: string;
    fallbackArea?: string;
  } | null;
  const prompt = body?.prompt?.trim();
  const fallbackArea = body?.fallbackArea?.trim();

  if (!prompt) {
    return NextResponse.json({ error: "Missing search prompt" }, { status: 400 });
  }

  if (!process.env.FIRECRAWL_API_KEY || !process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "Server is missing FIRECRAWL_API_KEY or ANTHROPIC_API_KEY" },
      { status: 500 },
    );
  }

  const encoder = new TextEncoder();

  // Streams NDJSON progress events as each real pipeline stage (intent parse,
  // web search, extraction) completes, so the client can show what's actually
  // happening instead of a generic spinner for the whole multi-second request.
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      function send(event: StreamEvent) {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      }

      try {
        send({ type: "status", message: "🔍 Understanding your search…" });

        const intentResponse = await anthropic.messages.parse({
          model: "claude-haiku-4-5-20251001",
          max_tokens: 1024,
          system:
            "You parse free-form natural language requests for a commercial property/business-for-sale locator app " +
            "into structured search intent. The user might ask for operating businesses (e.g. 'mechanics', 'coffee shops', " +
            "'laundromats') or commercial real estate (e.g. 'warehouses', 'retail space', 'office buildings', 'land'), " +
            "optionally near a location.",
          messages: [{ role: "user", content: `Request: ${prompt}` }],
          output_config: { format: zodOutputFormat(IntentSchema) },
        });

        const intent = intentResponse.parsed_output;
        if (!intent) {
          send({ type: "error", message: "Failed to understand the search request" });
          return;
        }

        const area = intent.area || fallbackArea || "";
        const locationSuffix = area ? ` near ${area}` : "";
        const listingTypes = intent.listingTypes;

        send({
          type: "status",
          message: `🌐 Searching the web for ${intent.searchTerms}${locationSuffix}…`,
        });

        const searches = listingTypes.map((hint) => {
          const searchQuery =
            hint === "property"
              ? `${intent.searchTerms} commercial real estate for sale${locationSuffix}`
              : `${intent.searchTerms} for sale${locationSuffix}`;
          return searchFor(searchQuery).then((results) =>
            results.map((r) => ({ ...r, hint })),
          );
        });
        const searchResults = await Promise.all(searches);
        const flatResults = searchResults.flat();

        const sourceText = flatResults
          .map(
            (r, i) =>
              `[Source ${i + 1} | likely type: ${r.hint}]\nURL: ${r.url}\nTitle: ${r.title}\nContent:\n${r.content}`,
          )
          .join("\n\n---\n\n");

        if (!sourceText.trim()) {
          send({ type: "done", listings: [] });
          return;
        }

        send({
          type: "status",
          message: `📄 Read ${flatResults.length} source${flatResults.length === 1 ? "" : "s"} — extracting listings…`,
        });

        const response = await anthropic.messages.parse({
          model: "claude-sonnet-5",
          max_tokens: 8192,
          system:
            "You extract structured listings from web search results for a commercial property locator app. " +
            "Given raw search result content, identify distinct listings for (a) operating businesses for sale and " +
            "(b) commercial real estate/properties for sale, near the requested location. Only include real, " +
            "specific listings you can point to in the source content — do not invent listings. Prefer fewer, " +
            "accurate entries over padding the list. If a price, address, phone, or email isn't stated, use null. " +
            "If the source content contains a photo for a listing (a markdown image tag like ![alt](url) or an " +
            "<img> src near the listing details), include its absolute URL as image. Use null if no photo is present. " +
            "Also pull out any garage/auto-shop-relevant physical details that are explicitly stated — bay count, " +
            "door/ceiling clearance, lifts, 3-phase power, fenced or paved lot, industrial/auto-repair zoning, " +
            "environmental permits — as short shopFeatures tags. Never fabricate these; use null if none are mentioned.",
          messages: [
            {
              role: "user",
              content: `User request: ${prompt}\nInterpreted subject: ${intent.searchTerms}${area ? `\nArea: ${area}` : ""}\n\nSearch results:\n\n${sourceText}\n\nExtract the listings.`,
            },
          ],
          output_config: { format: zodOutputFormat(ListingsSchema) },
        });

        const parsed = response.parsed_output;
        if (!parsed) {
          send({ type: "error", message: "Failed to parse listings from model output" });
          return;
        }

        send({ type: "done", listings: parsed.listings });
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Something went wrong",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new NextResponse(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
  });
}
