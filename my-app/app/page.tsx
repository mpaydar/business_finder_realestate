"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import HomeLocation from "@/components/HomeLocation";
import Listings from "@/components/Listings";
import ShortlistPanel from "@/components/ShortlistPanel";
import VinDecoder from "@/components/VinDecoder";
import type { LatLon, MapPin } from "@/components/PropertyMap";
import { SHORTLIST_STORAGE_KEY, type ShortlistItem } from "@/components/shortlist";

const PropertyMap = dynamic(() => import("@/components/PropertyMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
      Loading map…
    </div>
  ),
});

const MIN_LIST_WIDTH_PCT = 30;
const MAX_LIST_WIDTH_PCT = 80;
const DEFAULT_LIST_WIDTH_PCT = 62;

export default function Home() {
  const [location, setLocation] = useState<LatLon | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState("");
  const [pins, setPins] = useState<MapPin[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [shortlist, setShortlist] = useState<ShortlistItem[]>([]);
  const [shortlistLoaded, setShortlistLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<"results" | "shortlist" | "vin">("results");
  const [listWidthPct, setListWidthPct] = useState(DEFAULT_LIST_WIDTH_PCT);
  const splitRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  // Lets the listings panel be resized by dragging the divider — the map
  // (flex-1) fills whatever width is left over, so wider list = smaller map.
  useEffect(() => {
    function handlePointerMove(event: PointerEvent) {
      if (!isDraggingRef.current || !splitRef.current) return;
      const rect = splitRef.current.getBoundingClientRect();
      const pct = ((event.clientX - rect.left) / rect.width) * 100;
      setListWidthPct(Math.min(MAX_LIST_WIDTH_PCT, Math.max(MIN_LIST_WIDTH_PCT, pct)));
    }
    function handlePointerUp() {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  function handleDividerPointerDown(event: React.PointerEvent) {
    event.preventDefault();
    isDraggingRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  // Shortlist lives in localStorage so it survives reloads and outlives any
  // single search — load once on mount, then persist on every change.
  useEffect(() => {
    async function load() {
      try {
        const raw = localStorage.getItem(SHORTLIST_STORAGE_KEY);
        if (raw) setShortlist(JSON.parse(raw));
      } catch {
        // Corrupt or unavailable storage — start with an empty shortlist.
      } finally {
        setShortlistLoaded(true);
      }
    }
    void load();
  }, []);

  useEffect(() => {
    if (!shortlistLoaded) return;
    localStorage.setItem(SHORTLIST_STORAGE_KEY, JSON.stringify(shortlist));
  }, [shortlist, shortlistLoaded]);

  function handleToggleShortlist(item: ShortlistItem) {
    setShortlist((prev) => {
      const exists = prev.some((i) => i.key === item.key);
      return exists ? prev.filter((i) => i.key !== item.key) : [item, ...prev];
    });
  }

  const shortlistKeys = new Set(shortlist.map((item) => item.key));
  const shortlistPins: MapPin[] = shortlist
    .filter((item): item is ShortlistItem & { lat: number; lon: number } => item.lat != null && item.lon != null)
    .map((item) => ({
      key: item.key,
      lat: item.lat,
      lon: item.lon,
      title: item.title,
      type: item.type,
      precise: true,
    }));

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 lg:h-dvh lg:overflow-hidden dark:bg-zinc-950">
      <header className="shrink-0 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="h-1.5 w-full garage-stripe" />
        <div className="px-6 py-3">
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            <span aria-hidden="true">🔧</span> Gearhead Finder
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Search auto shops, garages, and dealer lots for sale, see every result on the map, decode
            any VIN, and shortlist your best finds.
          </p>
        </div>
      </header>

      <div
        ref={splitRef}
        className="flex flex-1 flex-col gap-4 p-4 lg:min-h-0 lg:flex-row lg:gap-0 lg:overflow-hidden lg:p-6"
      >
        <aside
          style={{ "--list-width": `${listWidthPct}%` } as React.CSSProperties}
          className="flex w-full flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm lg:w-[var(--list-width)] lg:min-h-0 lg:shrink-0 lg:overflow-y-auto dark:border-zinc-800 dark:bg-zinc-900"
        >
          <HomeLocation
            onLocate={(loc, displayName) => {
              setLocation(loc);
              setResolvedAddress(displayName);
            }}
          />

          {resolvedAddress && (
            <div className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
              <span className="font-medium text-zinc-800 dark:text-zinc-100">
                Matched:
              </span>{" "}
              {resolvedAddress}
            </div>
          )}

          <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
            <button
              type="button"
              onClick={() => setActiveTab("results")}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "results"
                  ? "bg-white text-orange-700 shadow-sm dark:bg-zinc-700 dark:text-orange-400"
                  : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              🔍 Results
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("shortlist")}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "shortlist"
                  ? "bg-white text-orange-700 shadow-sm dark:bg-zinc-700 dark:text-orange-400"
                  : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              ⭐ Shortlist{shortlist.length > 0 ? ` (${shortlist.length})` : ""}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("vin")}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "vin"
                  ? "bg-white text-orange-700 shadow-sm dark:bg-zinc-700 dark:text-orange-400"
                  : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              🚗 VIN Decoder
            </button>
          </div>

          <div className={activeTab === "results" ? "contents" : "hidden"}>
            <Listings
              initialArea={resolvedAddress}
              home={location}
              selectedKey={selectedKey}
              onSelectPin={(key) => setSelectedKey(key || null)}
              onPinsChange={setPins}
              shortlistKeys={shortlistKeys}
              onToggleShortlist={handleToggleShortlist}
            />
          </div>

          <div className={activeTab === "shortlist" ? "contents" : "hidden"}>
            <ShortlistPanel
              items={shortlist}
              home={location}
              selectedKey={selectedKey}
              onRemove={(key) => setShortlist((prev) => prev.filter((item) => item.key !== key))}
              onFocus={(item) => {
                if (item.lat != null && item.lon != null) setSelectedKey(item.key);
              }}
            />
          </div>

          <div className={activeTab === "vin" ? "contents" : "hidden"}>
            <VinDecoder />
          </div>
        </aside>

        <div
          onPointerDown={handleDividerPointerDown}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize listings panel"
          className="hidden shrink-0 touch-none items-center justify-center lg:mx-2 lg:flex lg:w-2 lg:cursor-col-resize"
        >
          <div className="h-12 w-1 rounded-full bg-zinc-300 transition hover:bg-zinc-400 dark:bg-zinc-700 dark:hover:bg-zinc-600" />
        </div>

        <main className="min-h-[24rem] w-full flex-1 overflow-hidden rounded-xl border border-zinc-200 shadow-sm lg:min-h-0 lg:w-auto dark:border-zinc-800">
          <PropertyMap
            home={location}
            homeLabel={resolvedAddress}
            pins={pins}
            shortlistPins={shortlistPins}
            selectedKey={selectedKey}
            onSelectPin={setSelectedKey}
          />
        </main>
      </div>
    </div>
  );
}
