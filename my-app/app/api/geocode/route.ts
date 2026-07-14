import { NextRequest, NextResponse } from "next/server";

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
const USER_AGENT = "commercial-property-app/0.1 (address lookup demo)";

export async function GET(request: NextRequest) {
  const lat = request.nextUrl.searchParams.get("lat");
  const lon = request.nextUrl.searchParams.get("lon");
  if (lat && lon) return reverseGeocode(lat, lon);

  const query = request.nextUrl.searchParams.get("q")?.trim();
  if (!query) {
    return NextResponse.json({ error: "Missing query" }, { status: 400 });
  }

  const url = new URL(NOMINATIM_SEARCH_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("addressdetails", "1");

  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
  });

  if (!response.ok) {
    return NextResponse.json(
      { error: "Geocoding service unavailable" },
      { status: 502 },
    );
  }

  const results = (await response.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
  }>;

  if (results.length === 0) {
    return NextResponse.json({ error: "Address not found" }, { status: 404 });
  }

  const [match] = results;

  return NextResponse.json({
    lat: parseFloat(match.lat),
    lon: parseFloat(match.lon),
    displayName: match.display_name,
  });
}

// Turns the browser's geolocation coordinates into a human-readable label
// (e.g. for the "Matched: ..." home-base display) via Nominatim's reverse
// lookup — falls back to the raw coordinates if that label can't be fetched.
async function reverseGeocode(lat: string, lon: string) {
  const url = new URL(NOMINATIM_REVERSE_URL);
  url.searchParams.set("lat", lat);
  url.searchParams.set("lon", lon);
  url.searchParams.set("format", "jsonv2");

  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
  });

  if (!response.ok) {
    return NextResponse.json(
      { error: "Geocoding service unavailable" },
      { status: 502 },
    );
  }

  const match = (await response.json()) as { display_name?: string };

  return NextResponse.json({
    lat: parseFloat(lat),
    lon: parseFloat(lon),
    displayName: match.display_name ?? `${lat}, ${lon}`,
  });
}
