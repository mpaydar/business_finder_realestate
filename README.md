# 🔧 Gearhead Finder

<img width="1364" height="596" alt="image" src="https://github.com/user-attachments/assets/83946c4b-f1bf-413e-9698-14ff4013f8b9" />

Thanks to Excalidraw for their amazing platform.

A Next.js app that finds **auto shops, garages, and dealer lots for sale**, plots every result on an interactive map, benchmarks each business listing's asking price against real US Census industry data, decodes any vehicle's VIN, and lets you build a shortlist of your best finds.

Describe what you're looking for in plain English — *"find me all the mechanic shops for sale near Paramus"* — and the app searches the live web, extracts structured listings with an LLM, geocodes them, and drops pins on a Leaflet map centered on your location.

---

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [API routes](#api-routes)
- [Scripts](#scripts)
- [Notes & limitations](#notes--limitations)

---

## Features

### 🔍 Natural-language listing search
Type a free-form request and the app parses your intent (subject, location, business vs. property), searches the web for matching listings, and extracts structured data — title, price, address, contact info, description, photo, and source link — for each one.

### 🗺️ Live map with every result
Every listing is geocoded and pinned on an interactive Leaflet map. Pins are color-coded (blue = business, amber = property) and use a solid border for listings with a precise street address vs. a dashed border for listings only matched to a general area. Click a pin or a list card to select and sync between them.

### 📍 Automatic home base
On load, the app requests your browser location (with a manual retry button if denied) and reverse-geocodes it to a readable address, so every listing shows its distance from you.

### 💰 Deal Score
Each listing gets an at-a-glance **A–F grade** blending:
- How its asking price compares to other comparable listings in the same result set (percentile ranking with a visual price-range bar)
- For businesses: asking price vs. industry-average revenue (see Market Insight below)

### 📊 Market Insight dashboard (business listings)
Click any business listing to open a buyer-insight dashboard that:
1. Classifies the business into a 2022 NAICS industry code via an LLM
2. Resolves the listing's county from its coordinates (US Census geocoder)
3. Looks up real establishment counts and revenue figures from the **US Census Bureau's 2022 Economic Census**, widening the NAICS code and then the geography if figures are suppressed at the finer level
4. Shows asking price ÷ industry-average revenue as a quick sanity check, with a plain-language read ("Low / Typical / High vs. industry avg.")

> Figures are industry-wide averages, not the listing's actual financials — a sanity check, not a valuation.

### 🔧 Shop-ready filtering
Listings are tagged with concrete physical features mentioned in the source content (e.g. "3 service bays", "12-ft drive-in door", "two-post lift", "3-phase power", "fenced lot"). Filter results to shop-ready properties only, or by min/max price.

### ⭐ Shortlist
Star any listing to save it to a persistent shortlist (stored in `localStorage`, survives reloads and new searches). Shortlisted items stay pinned on the map and are ranked by Deal Score for side-by-side comparison.

### 🚗 VIN Decoder
Paste any 17-character VIN to pull a full spec sheet — make, model, year, trim, engine, drivetrain, transmission, GVWR, assembly plant — straight from the NHTSA vPIC government database. Useful for decoding a trade-in or a vehicle that comes with a dealer-lot listing.

### 🖱️ Resizable split view
Drag the divider between the listings panel and the map to resize either pane to your liking.

---

## How it works

```
┌──────────────────┐    1. natural-language prompt    ┌───────────────────┐
│   Browser (UI)    │ ─────────────────────────────────▶│  /api/listings    │
│   Listings.tsx    │                                    │  (streams NDJSON) │
└──────────────────┘                                    └───────────────────┘
        ▲                                                         │
        │ NDJSON progress events                                  │ 2. parse intent
        │ (status → done)                                         ▼    (Claude Haiku)
        │                                                ┌───────────────────┐
        │                                                │  Firecrawl search  │
        │                                                │   (web results)    │
        │                                                └───────────────────┘
        │                                                         │
        │                                                         │ 3. extract structured
        │                                                         ▼    listings (Claude Sonnet)
        │                                                ┌───────────────────┐
        └────────────────────────────────────────────────│   Listings JSON    │
                                                           └───────────────────┘
                    4. geocode each listing (Nominatim, rate-limited ~1/sec)
                    5. plot pins on Leaflet map, compute Deal Score client-side
                    6. click a business listing → /api/listings/market-insight
                       (NAICS classification + US Census geocoder + Economic Census lookup)
```

1. **Intent parsing** — `claude-haiku-4-5` turns your prompt into structured search terms, an area, and which listing types to look for (business and/or property).
2. **Web search** — [Firecrawl](https://firecrawl.dev) searches the live web for matching listings (separate queries for "for sale" businesses vs. commercial real estate).
3. **Extraction** — `claude-sonnet-5` reads the raw search results and extracts only real, verifiable listings into a strict schema (no fabricated data; missing fields are `null`).
4. **Streaming progress** — the whole pipeline streams NDJSON status events back to the client so the UI shows real progress ("Understanding your search…" → "Searching the web…" → "Reading N sources…") instead of a generic spinner.
5. **Geocoding** — each listing is geocoded against OpenStreetMap's Nominatim, trying the listing's address first and falling back to the listing title or search area if that fails. Collisions and area-level fallbacks get a small deterministic pixel offset so pins never stack exactly on top of each other.
6. **Market Insight** — clicking a business listing triggers a second pipeline: NAICS classification (LLM) + county resolution (US Census geocoder) + Economic Census lookup, widening the search (NAICS code, then geography) until published figures are found.

---

## Tech stack

| Layer | Choice |
|---|---|
| Framework | [Next.js 16](https://nextjs.org) (App Router, Turbopack) |
| Language | TypeScript (strict mode) |
| UI | React 19, Tailwind CSS v4 |
| Map | [Leaflet](https://leafletjs.com) + [react-leaflet](https://react-leaflet.js.org) |
| Web search / scraping | [Firecrawl](https://firecrawl.dev) |
| LLM | [Anthropic Claude](https://www.anthropic.com) (`claude-haiku-4-5` for intent parsing & NAICS classification, `claude-sonnet-5` for listing extraction) via `@anthropic-ai/sdk` with Zod-validated structured outputs |
| Validation | [Zod](https://zod.dev) |
| Geocoding | [OpenStreetMap Nominatim](https://nominatim.org) (free, rate-limited) |
| VIN decoding | [NHTSA vPIC](https://vpic.nhtsa.dot.gov/api/) (free, no key) |
| Industry benchmarks | [US Census Bureau Economic Census](https://www.census.gov/programs-surveys/economic-census.html) + [Census Geocoder](https://geocoding.geo.census.gov/) |
| Package manager | pnpm |

---

## Getting started

### Prerequisites
- Node.js
- [pnpm](https://pnpm.io) (this repo has a `pnpm-lock.yaml` and `pnpm-workspace.yaml`)
- API keys for Firecrawl and Anthropic (see below) — a free Census API key is optional but recommended

### Install & run

```bash
cd my-app
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

### Build for production

```bash
pnpm build
pnpm start
```

---

## Environment variables

Create `my-app/.env.local` with:

| Variable | Required | Used by | Get it from |
|---|---|---|---|
| `FIRECRAWL_API_KEY` | Yes — listing search won't work without it | `/api/listings` (web search) | [firecrawl.dev](https://firecrawl.dev) |
| `ANTHROPIC_API_KEY` | Yes — listing search & market insight won't work without it | `/api/listings` (intent parsing, extraction), `/api/listings/market-insight` (NAICS classification) | [console.anthropic.com](https://console.anthropic.com) |
| `CENSUS_API_KEY` | Optional — Market Insight dashboard is disabled without it | `/api/listings/market-insight` (Economic Census lookup) | [api.census.gov/data/key_signup.html](https://api.census.gov/data/key_signup.html) (free) |

Geocoding (Nominatim) and VIN decoding (NHTSA vPIC) require no API key.

---

## Project structure

```
my-app/
├── app/
│   ├── api/
│   │   ├── geocode/route.ts                 # Forward + reverse geocoding via Nominatim
│   │   ├── listings/route.ts                 # Main search pipeline (streams NDJSON)
│   │   ├── listings/market-insight/route.ts  # NAICS + Economic Census benchmark
│   │   └── vin/route.ts                      # VIN decode via NHTSA vPIC
│   ├── layout.tsx
│   ├── page.tsx                              # Main page: layout, tabs, resizable split view
│   └── globals.css
├── components/
│   ├── HomeLocation.tsx                      # Browser geolocation + reverse geocode
│   ├── Listings.tsx                          # Search form, results list, filters, Deal Score, dashboard
│   ├── ShortlistPanel.tsx                    # Persisted shortlist, ranked by Deal Score
│   ├── VinDecoder.tsx                        # VIN input + decoded spec sheet
│   ├── PropertyMap.tsx                       # Leaflet map, pins, popups
│   ├── geo.ts                                # Haversine distance helper
│   └── shortlist.ts                          # Shortlist types + localStorage key
└── ...
```

---

## API routes

### `GET /api/geocode`
- `?q=<query>` — forward geocode a free-text address/place to `{ lat, lon, displayName }`
- `?lat=<lat>&lon=<lon>` — reverse geocode coordinates to a display name

### `POST /api/listings`
Body: `{ prompt: string, fallbackArea?: string }`
Streams `application/x-ndjson` events:
```jsonc
{ "type": "status", "message": "🔍 Understanding your search…" }
{ "type": "status", "message": "🌐 Searching the web for …" }
{ "type": "status", "message": "📄 Read N sources — extracting listings…" }
{ "type": "done", "listings": [ /* Listing[] */ ] }
// or
{ "type": "error", "message": "…" }
```

### `POST /api/listings/market-insight`
Body: `{ title, description, type, lat, lon }`
Returns either:
```jsonc
{ "available": true, "naicsCode": "...", "naicsLabel": "...", "geoLevel": "county" | "state",
  "geoName": "...", "establishments": 123, "totalRevenue": 45600000,
  "revenuePerEstablishment": 370731, "year": 2022, "source": "US Census Bureau, 2022 Economic Census" }
```
or `{ "available": false, "reason": "..." }`

### `GET /api/vin`
- `?vin=<17-char VIN>` — decodes to make/model/year/trim/engine/drivetrain/etc., or a `400`/`422` error for an invalid/undecodable VIN.

---

## Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Start the dev server at `http://localhost:3000` |
| `pnpm build` | Production build |
| `pnpm start` | Run the production build |
| `pnpm lint` | ESLint (flat config, `eslint-config-next` core-web-vitals + TypeScript rules) |

There is no test runner configured yet.

---

## Notes & limitations

- **Nominatim rate limits**: geocoding is capped at ~1 request/second per usage policy, so placing many listings on the map takes a few seconds — the UI shows a live "Placing N more listings on the map…" counter.
- **LLM-extracted data**: listings come from live web search results parsed by an LLM. The extraction prompt is instructed to never fabricate listings or fields, but always verify details (price, contact info) against the linked source before acting on them.
- **Market Insight is a sanity check, not a valuation**: Economic Census figures are industry-wide averages for a NAICS code in a given county/state, not the specific listing's real financials.
- **Area-level pins**: listings without a stated street address are geocoded to their general search area and shown with a dashed pin border to signal the location is approximate.
- CI runs on GitHub Actions (`.github/workflows/app_ci.yml`) with pnpm 10, Node 22 — install, lint, and build on every push/PR to `main`.
