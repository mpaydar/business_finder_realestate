"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import type { LatLon, MapPin } from "@/components/PropertyMap";
import { formatDistance, haversineMiles } from "@/components/geo";
import {
  type DealScore,
  type ShortlistItem,
  gradeBadgeClass,
} from "@/components/shortlist";

type Listing = {
  title: string;
  type: "business" | "property";
  price: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  description: string;
  url: string;
  image: string | null;
  shopFeatures: string[] | null;
};

type MarketInsight =
  | {
      available: true;
      naicsCode: string;
      naicsLabel: string;
      geoLevel: "county" | "state";
      geoName: string;
      establishments: number;
      totalRevenue: number;
      revenuePerEstablishment: number;
      year: number;
      source: string;
    }
  | { available: false; reason: string };

const compactCurrencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

// Pulls a numeric dollar value out of strings like "$450,000", "$1.2M", "$85K".
function parsePrice(price: string | null): number | null {
  if (!price) return null;
  const match = price.replace(/,/g, "").match(/[\d.]+/);
  if (!match) return null;
  let value = parseFloat(match[0]);
  if (Number.isNaN(value)) return null;
  if (/m(illion)?/i.test(price)) value *= 1_000_000;
  else if (/k\b/i.test(price)) value *= 1_000;
  return value;
}

function median(sortedAscending: number[]): number {
  const mid = Math.floor(sortedAscending.length / 2);
  return sortedAscending.length % 2
    ? sortedAscending[mid]
    : (sortedAscending[mid - 1] + sortedAscending[mid]) / 2;
}

type PriceRange = { min: number; max: number; median: number; count: number };

// Benchmarks a listing's price against every other priced listing of the same
// type in the current result set, so a buyer sees whether it's cheap or dear
// relative to what else came back — not just the number in isolation.
function computePriceRange(listings: Listing[], type: Listing["type"]): PriceRange | null {
  const prices = listings
    .filter((l) => l.type === type)
    .map((l) => parsePrice(l.price))
    .filter((p): p is number => p != null)
    .sort((a, b) => a - b);
  if (prices.length < 2) return null;
  return {
    min: prices[0],
    max: prices[prices.length - 1],
    median: median(prices),
    count: prices.length,
  };
}

function percentileBelow(price: number, listings: Listing[], type: Listing["type"]): number | null {
  const prices = listings
    .filter((l) => l.type === type)
    .map((l) => parsePrice(l.price))
    .filter((p): p is number => p != null);
  if (prices.length < 2) return null;
  const cheaperCount = prices.filter((p) => p < price).length;
  return Math.round((cheaperCount / (prices.length - 1)) * 100);
}

// Rough rule-of-thumb read on asking-price-to-industry-revenue — not a real
// valuation, just enough signal for a buyer to know whether to dig deeper.
function multipleAssessment(multiple: number): { label: string; className: string } {
  if (multiple < 0.4) {
    return { label: "Low vs. industry avg", className: "text-emerald-700 dark:text-emerald-400" };
  }
  if (multiple > 1.5) {
    return { label: "High vs. industry avg", className: "text-red-700 dark:text-red-400" };
  }
  return { label: "Typical range", className: "text-zinc-700 dark:text-zinc-300" };
}

function gradeFromValue(value: number): DealScore["grade"] {
  if (value >= 85) return "A";
  if (value >= 70) return "B";
  if (value >= 55) return "C";
  if (value >= 40) return "D";
  return "F";
}

// Blends how a listing's price compares to other comparable listings in the
// current results with (for businesses) how its price compares to industry-
// average revenue, into one glanceable score — instead of making a buyer
// mentally combine several disconnected stats themselves.
function computeDealScore(
  percentile: number | null,
  impliedMultiple: number | null,
): DealScore | null {
  const components: number[] = [];
  const reasons: string[] = [];

  if (percentile != null) {
    components.push(100 - percentile);
    reasons.push(`cheaper than ${percentile}% of comparable listings`);
  }
  if (impliedMultiple != null) {
    // ~0.4x industry avg. revenue -> 100, ~1x -> ~60, ~1.5x+ -> 20
    const multipleScore = Math.max(0, Math.min(100, 100 - (impliedMultiple - 0.4) * (80 / 1.1)));
    components.push(multipleScore);
    reasons.push(`${impliedMultiple.toFixed(2)}x industry avg. revenue`);
  }

  if (components.length === 0) return null;

  const value = Math.round(components.reduce((a, b) => a + b, 0) / components.length);
  return { value, grade: gradeFromValue(value), reason: reasons.join(", ") };
}

// Deterministic string hash (djb2) — used both as a stable id for a listing
// (shortlist key, pin key) and as a seed for the map-jitter offset below.
function hashString(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 33) ^ str.charCodeAt(i);
  }
  return Math.abs(hash);
}

function listingKey(listing: Listing): string {
  return hashString(`${listing.title}|${listing.url}`).toString(36);
}

// Nudges an area-level fallback geocode a small, deterministic distance
// (100-300m) so multiple address-less listings don't stack on the same pixel.
function seededOffset(seed: string, lat: number): { dLat: number; dLon: number } {
  const h = hashString(seed);
  const angle = ((h % 3600) / 3600) * 2 * Math.PI;
  const radiusMeters = 100 + (Math.floor(h / 3600) % 200);
  const dLat = (radiusMeters * Math.cos(angle)) / 111_320;
  const metersPerLonDegree = 111_320 * Math.cos((lat * Math.PI) / 180);
  const dLon = (radiusMeters * Math.sin(angle)) / (metersPerLonDegree || 111_320);
  return { dLat, dLon };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Extracted "address" fields are frequently a county/city/state rather than a
// street address (e.g. "Bergen County, NJ") — those geocode to a wide-area
// centroid, not a real location, so a leading street number is the most
// reliable signal that a candidate is actually granular.
function looksLikeStreetAddress(address: string | null): boolean {
  return Boolean(address && /\d/.test(address));
}

// Progressively cheaper/looser queries to try geocoding a listing against —
// an exact street address first, falling back to just the search area so a
// pin can still be placed even when the listing has no stated address.
// The plain address is tried before anything else: appending the listing
// title or area to it just adds noise that makes Nominatim's free-form match
// fail, burning an extra rate-limited round trip for the common case where
// the address alone would have matched.
function buildGeocodeCandidates(listing: Listing, initialArea: string): string[] {
  return [
    [listing.address],
    [listing.address, initialArea],
    [listing.title, initialArea],
    [initialArea],
  ]
    .map((parts) => parts.filter((part) => part && part.trim()).join(", "))
    .filter((q, i, arr) => q.trim() && arr.indexOf(q) === i);
}

async function geocode(query: string) {
  const response = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
  if (!response.ok) return null;
  return (await response.json()) as { lat: number; lon: number; displayName: string };
}

// Renders a listing photo when the source provided one, and quietly collapses
// to nothing if the URL turns out to be broken/hotlink-blocked rather than
// showing a broken-image icon.
function ListingImage({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      onError={() => setBroken(true)}
      className="h-56 w-full rounded-lg object-cover sm:h-64"
      loading="lazy"
    />
  );
}

function StatTile({
  label,
  value,
  caption,
  captionClassName,
}: {
  label: string;
  value: string;
  caption?: string;
  captionClassName?: string;
}) {
  return (
    <div className="min-w-[7.5rem] flex-1 rounded-lg bg-white p-2 shadow-sm dark:bg-zinc-900">
      <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {label}
      </p>
      <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{value}</p>
      {caption && (
        <p className={`mt-0.5 text-[11px] ${captionClassName ?? "text-zinc-500 dark:text-zinc-400"}`}>
          {caption}
        </p>
      )}
    </div>
  );
}

// A thin horizontal track showing where this listing's price sits between the
// cheapest and priciest comparable listing in the current results, with a tick
// at the median so a buyer can eyeball "cheap / typical / expensive" at a glance.
function PriceRangeBar({ price, range }: { price: number; range: PriceRange }) {
  const span = range.max - range.min;
  const fraction = span > 0 ? Math.min(1, Math.max(0, (price - range.min) / span)) : 0.5;
  const medianFraction = span > 0 ? (range.median - range.min) / span : 0.5;

  return (
    <div className="pt-1">
      <div className="relative h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-700">
        <div
          className="absolute top-1/2 h-2.5 w-0.5 -translate-y-1/2 bg-zinc-400 dark:bg-zinc-500"
          style={{ left: `${medianFraction * 100}%` }}
        />
        <div
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-orange-600 dark:border-zinc-900"
          style={{ left: `${fraction * 100}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-zinc-500 dark:text-zinc-400">
        <span>{compactCurrencyFormatter.format(range.min)}</span>
        <span>median {compactCurrencyFormatter.format(range.median)}</span>
        <span>{compactCurrencyFormatter.format(range.max)}</span>
      </div>
    </div>
  );
}

export default function Listings({
  initialArea = "",
  home,
  selectedKey,
  onSelectPin,
  onPinsChange,
  shortlistKeys,
  onToggleShortlist,
}: {
  initialArea?: string;
  home: LatLon | null;
  selectedKey: string | null;
  onSelectPin: (key: string) => void;
  onPinsChange: (pins: MapPin[]) => void;
  shortlistKeys: Set<string>;
  onToggleShortlist: (item: ShortlistItem) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [geocodingCount, setGeocodingCount] = useState(0);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [shopReadyOnly, setShopReadyOnly] = useState(false);
  const [openDashboardIndex, setOpenDashboardIndex] = useState<number | null>(null);
  const [marketInsights, setMarketInsights] = useState<Record<number, MarketInsight>>({});
  const [geocoded, setGeocoded] = useState<Record<string, { lat: number; lon: number }>>({});

  const filteredListings = useMemo(() => {
    if (!listings) return listings;
    const min = minPrice.trim() ? parseFloat(minPrice) : null;
    const max = maxPrice.trim() ? parseFloat(maxPrice) : null;

    return listings.filter((listing) => {
      if (shopReadyOnly && !(listing.shopFeatures && listing.shopFeatures.length > 0)) return false;

      const value = parsePrice(listing.price);
      // Listings without a stated price can't be filtered out, so keep them.
      if (value == null) return true;
      if (min != null && value < min) return false;
      if (max != null && value > max) return false;
      return true;
    });
  }, [listings, minPrice, maxPrice, shopReadyOnly]);

  // Batch-geocode every listing as soon as a new result set arrives, instead
  // of geocoding on click. This puts every result on the map immediately and
  // means clicking a card is an instant pan, not a fresh network round trip.
  useEffect(() => {
    let cancelled = false;

    async function run() {
      setGeocoded({});
      onPinsChange([]);
      onSelectPin("");

      if (!listings || listings.length === 0) {
        setGeocodingCount(0);
        return;
      }

      setGeocodingCount(listings.length);

      const cache = new Map<string, { lat: number; lon: number } | null>();
      const usedCoordKeys = new Set<string>();
      const pins: MapPin[] = [];

      for (let i = 0; i < listings.length; i++) {
        if (cancelled) return;
        const listing = listings[i];
        const candidates = buildGeocodeCandidates(listing, initialArea);
        let coords: { lat: number; lon: number } | null = null;

        for (const query of candidates) {
          let result = cache.get(query);
          if (result === undefined) {
            const data = await geocode(query);
            result = data ? { lat: data.lat, lon: data.lon } : null;
            cache.set(query, result);
            // Nominatim's usage policy caps public requests at ~1/sec.
            await sleep(1100);
          }
          if (result) {
            coords = result;
            break;
          }
        }

        if (cancelled) return;
        setGeocodingCount(listings.length - i - 1);

        if (coords) {
          const precise = looksLikeStreetAddress(listing.address);
          let { lat, lon } = coords;
          // Two different listings can still resolve to the exact same point
          // (shared county-level fallback, duplicate extraction, etc.) — nudge
          // any such collision so pins never sit exactly on top of each other.
          const rawCoordKey = `${lat.toFixed(4)},${lon.toFixed(4)}`;
          if (!precise || usedCoordKeys.has(rawCoordKey)) {
            const offset = seededOffset(`${listing.title}|${listing.url}`, lat);
            lat += offset.dLat;
            lon += offset.dLon;
          }
          usedCoordKeys.add(rawCoordKey);
          const key = listingKey(listing);
          setGeocoded((prev) => ({ ...prev, [key]: { lat, lon } }));
          pins.push({ key, lat, lon, title: listing.title, type: listing.type, precise, index: i });
          onPinsChange([...pins]);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listings]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();

    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) return;

    setStatus("loading");
    setErrorMessage("");
    setStatusMessage("🔍 Understanding your search…");

    try {
      const response = await fetch("/api/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: trimmedPrompt,
          fallbackArea: initialArea,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "Failed to find listings");
      }
      if (!response.body) {
        throw new Error("Failed to find listings");
      }

      // The route streams NDJSON progress events as each pipeline stage
      // (intent parsing, web search, extraction) completes, so we surface
      // real status text instead of a generic spinner for the whole request.
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalListings: Listing[] | null = null;
      let streamError: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const parsedEvent = JSON.parse(line) as
            | { type: "status"; message: string }
            | { type: "done"; listings: Listing[] }
            | { type: "error"; message: string };

          if (parsedEvent.type === "status") setStatusMessage(parsedEvent.message);
          else if (parsedEvent.type === "done") finalListings = parsedEvent.listings;
          else if (parsedEvent.type === "error") streamError = parsedEvent.message;
        }
      }

      if (streamError) throw new Error(streamError);
      if (!finalListings) throw new Error("Failed to find listings");

      setListings(finalListings);
      setStatus("idle");
      setOpenDashboardIndex(null);
      setMarketInsights({});
    } catch (err) {
      setStatus("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Something went wrong",
      );
    } finally {
      setStatusMessage("");
    }
  }

  async function fetchMarketInsight(listing: Listing, index: number, lat: number, lon: number) {
    try {
      const response = await fetch("/api/listings/market-insight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: listing.title,
          description: listing.description,
          type: listing.type,
          lat,
          lon,
        }),
      });
      const data = (await response.json()) as MarketInsight;
      setMarketInsights((prev) => ({ ...prev, [index]: data }));
    } catch {
      setMarketInsights((prev) => ({
        ...prev,
        [index]: { available: false, reason: "Couldn't load a market benchmark." },
      }));
    }
  }

  function handleListingClick(listing: Listing, index: number) {
    setOpenDashboardIndex((prev) => (prev === index ? null : index));

    const key = listingKey(listing);
    const pin = geocoded[key];
    if (pin) {
      onSelectPin(key);
      if (listing.type === "business" && !(index in marketInsights)) {
        void fetchMarketInsight(listing, index, pin.lat, pin.lon);
      }
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <form onSubmit={handleSubmit} className="flex flex-col gap-2">
        <label
          htmlFor="listing-prompt"
          className="text-sm font-medium text-zinc-700 dark:text-zinc-300"
        >
          Find auto shops, garages & dealer lots for sale
        </label>
        <textarea
          id="listing-prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder='e.g. "find me all the mechanic shops for sale near Paramus" or "auto body shops for sale in Austin, TX"'
          rows={2}
          className="resize-none rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-orange-900"
        />
        {initialArea && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            No location in your search? We&apos;ll default to {initialArea}.
          </p>
        )}
        <button
          type="submit"
          disabled={status === "loading" || !prompt.trim()}
          className="shrink-0 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status === "loading" ? "Searching…" : "Search"}
        </button>
      </form>

      {status === "loading" && statusMessage && (
        <p className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-orange-500" />
          {statusMessage}
        </p>
      )}

      {status === "error" && (
        <p className="text-sm text-red-600 dark:text-red-400">
          {errorMessage}
        </p>
      )}

      {listings && listings.length > 0 && (
        <div className="flex items-end gap-2">
          <div className="flex flex-1 flex-col gap-1">
            <label
              htmlFor="min-price"
              className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Min price
            </label>
            <input
              id="min-price"
              type="number"
              inputMode="numeric"
              min={0}
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder="$0"
              className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-zinc-700"
            />
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <label
              htmlFor="max-price"
              className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Max price
            </label>
            <input
              id="max-price"
              type="number"
              inputMode="numeric"
              min={0}
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="No limit"
              className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-zinc-700"
            />
          </div>
          {(minPrice || maxPrice) && (
            <button
              type="button"
              onClick={() => {
                setMinPrice("");
                setMaxPrice("");
              }}
              className="shrink-0 rounded-lg border border-zinc-300 px-2 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {listings && listings.length > 0 && (
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            checked={shopReadyOnly}
            onChange={(e) => setShopReadyOnly(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 text-orange-600 focus:ring-orange-500 dark:border-zinc-700"
          />
          🔧 Shop-ready only
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            (bays, lifts, drive-in doors, or similar mentioned)
          </span>
        </label>
      )}

      {listings && listings.length > 0 && geocodingCount > 0 && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Placing {geocodingCount} more listing{geocodingCount === 1 ? "" : "s"} on the map…
        </p>
      )}

      {listings && listings.length === 0 && status !== "loading" && (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          No listings found nearby.
        </p>
      )}

      {listings &&
        listings.length > 0 &&
        filteredListings &&
        filteredListings.length === 0 && (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            No listings match this price range.
          </p>
        )}

      {filteredListings && filteredListings.length > 0 && (
        <ul className="flex flex-col gap-2">
          {filteredListings.map((listing, i) => {
            const dashboardOpen = openDashboardIndex === i;
            const allListings = listings ?? [];
            const priceValue = parsePrice(listing.price);
            const priceRange = computePriceRange(allListings, listing.type);
            const percentile =
              priceValue != null ? percentileBelow(priceValue, allListings, listing.type) : null;
            const insight = marketInsights[i];
            const impliedMultiple =
              priceValue != null && insight?.available ? priceValue / insight.revenuePerEstablishment : null;
            const dealScore = computeDealScore(percentile, impliedMultiple);
            const key = listingKey(listing);
            const isSelected = selectedKey === key;
            const isShortlisted = shortlistKeys.has(key);
            const isGeocoding = !geocoded[key] && geocodingCount > 0;
            const pinCoords = geocoded[key];
            const distanceMiles =
              home && pinCoords ? haversineMiles(home, pinCoords) : null;

            return (
              <li
                key={key}
                onClick={() => handleListingClick(listing, i)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleListingClick(listing, i);
                  }
                }}
                className={`cursor-pointer rounded-lg border p-3 text-sm transition ${
                  isSelected
                    ? "border-orange-500 bg-orange-50 dark:border-orange-600 dark:bg-orange-950/40"
                    : "border-zinc-200 bg-zinc-50 hover:border-orange-400 hover:bg-orange-50 dark:border-zinc-800 dark:bg-zinc-800 dark:hover:border-orange-700 dark:hover:bg-zinc-700"
                }`}
              >
                <div className="flex flex-col gap-3">
                  {listing.image && <ListingImage src={listing.image} alt={listing.title} />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {listing.title}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {dealScore && (
                          <span
                            title={`Deal score based on ${dealScore.reason}`}
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${gradeBadgeClass(dealScore.grade)}`}
                          >
                            {dealScore.grade} deal
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            listing.type === "business"
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300"
                              : "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300"
                          }`}
                        >
                          {listing.type}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleShortlist({
                              key,
                              title: listing.title,
                              type: listing.type,
                              price: listing.price,
                              url: listing.url,
                              address: listing.address,
                              image: listing.image,
                              shopFeatures: listing.shopFeatures,
                              score: dealScore,
                              lat: geocoded[key]?.lat ?? null,
                              lon: geocoded[key]?.lon ?? null,
                              addedAt: Date.now(),
                            });
                          }}
                          aria-label={isShortlisted ? "Remove from shortlist" : "Add to shortlist"}
                          aria-pressed={isShortlisted}
                          className={`rounded-full p-0.5 text-base leading-none transition ${
                            isShortlisted
                              ? "text-amber-500"
                              : "text-zinc-300 hover:text-amber-400 dark:text-zinc-600 dark:hover:text-amber-400"
                          }`}
                        >
                          {isShortlisted ? "★" : "☆"}
                        </button>
                      </div>
                    </div>
                    {(listing.address || distanceMiles != null) && (
                      <p className="mt-0.5 flex items-baseline gap-1.5 text-zinc-600 dark:text-zinc-400">
                        {listing.address && <span className="truncate">{listing.address}</span>}
                        {distanceMiles != null && (
                          <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
                            · {formatDistance(distanceMiles)}
                          </span>
                        )}
                      </p>
                    )}
                    {listing.price && (
                      <p className="mt-0.5 font-medium text-zinc-700 dark:text-zinc-300">
                        {listing.price}
                      </p>
                    )}
                    <p className="mt-1 line-clamp-2 text-zinc-600 dark:text-zinc-400">
                      {listing.description}
                    </p>
                    {listing.shopFeatures && listing.shopFeatures.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {listing.shopFeatures.map((feature) => (
                          <span
                            key={feature}
                            className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-800 dark:bg-orange-950/50 dark:text-orange-300"
                          >
                            🔧 {feature}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                  {listing.phone && (
                    <a
                      href={`tel:${listing.phone.replace(/[^\d+]/g, "")}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-orange-700 underline dark:text-orange-400"
                    >
                      {listing.phone}
                    </a>
                  )}
                  {listing.email && (
                    <a
                      href={`mailto:${listing.email}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-orange-700 underline dark:text-orange-400"
                    >
                      {listing.email}
                    </a>
                  )}
                  <a
                    href={listing.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-orange-700 underline dark:text-orange-400"
                  >
                    View source
                  </a>
                  {isGeocoding && (
                    <span className="text-zinc-500 dark:text-zinc-400">
                      Placing on map…
                    </span>
                  )}
                </div>

                {dashboardOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="mt-3 flex flex-col gap-3 border-t border-zinc-200 pt-3 dark:border-zinc-700"
                  >
                    <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Buyer insight dashboard
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {dealScore && (
                        <StatTile
                          label="Deal score"
                          value={`${dealScore.grade} · ${dealScore.value}/100`}
                          caption={dealScore.reason}
                        />
                      )}
                      {distanceMiles != null && (
                        <StatTile label="Distance from home base" value={formatDistance(distanceMiles)} />
                      )}
                      <StatTile
                        label="Asking price"
                        value={listing.price ?? "Not stated"}
                        caption={
                          priceValue != null && percentile != null && priceRange
                            ? `Cheaper than ${percentile}% of ${priceRange.count} comparable ${listing.type} listings`
                            : undefined
                        }
                      />
                      {listing.type === "business" && insight?.available && (
                        <>
                          <StatTile
                            label="Industry avg. revenue"
                            value={compactCurrencyFormatter.format(insight.revenuePerEstablishment)}
                            caption={`per ${insight.naicsLabel} establishment in ${insight.geoName}`}
                          />
                          {impliedMultiple != null && (
                            <StatTile
                              label="Price ÷ industry avg. revenue"
                              value={`${impliedMultiple.toFixed(2)}×`}
                              caption={multipleAssessment(impliedMultiple).label}
                              captionClassName={`font-medium ${multipleAssessment(impliedMultiple).className}`}
                            />
                          )}
                          <StatTile
                            label="Local competition"
                            value={String(insight.establishments)}
                            caption={`${insight.naicsLabel} establishments in ${insight.geoName} (${insight.year})`}
                          />
                        </>
                      )}
                    </div>

                    {priceValue != null && priceRange && (
                      <PriceRangeBar price={priceValue} range={priceRange} />
                    )}

                    {listing.type === "business" && insight === undefined && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {geocoded[key]
                          ? "Loading a market benchmark…"
                          : "Market benchmark needs a location — try searching with an area."}
                      </p>
                    )}
                    {listing.type === "business" && insight?.available === false && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{insight.reason}</p>
                    )}

                    {listing.type === "business" && insight?.available && (
                      <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
                        Revenue figures are industry-wide averages from US Census Bureau data, not this
                        listing&apos;s actual financials — use them to sanity-check the asking price, then
                        verify real numbers with the seller.
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
