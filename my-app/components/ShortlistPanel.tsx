"use client";

import { useState } from "react";
import type { LatLon } from "@/components/PropertyMap";
import { formatDistance, haversineMiles } from "@/components/geo";
import { type ShortlistItem, gradeBadgeClass } from "@/components/shortlist";

// Renders a saved listing's photo, quietly collapsing to nothing if the URL
// turns out to be broken/hotlink-blocked rather than showing a broken-image icon.
function ShortlistImage({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      onError={() => setBroken(true)}
      className="h-16 w-16 shrink-0 rounded-md object-cover"
      loading="lazy"
    />
  );
}

export default function ShortlistPanel({
  items,
  home,
  selectedKey,
  onRemove,
  onFocus,
}: {
  items: ShortlistItem[];
  home: LatLon | null;
  selectedKey: string | null;
  onRemove: (key: string) => void;
  onFocus: (item: ShortlistItem) => void;
}) {
  const sorted = [...items].sort((a, b) => {
    const scoreA = a.score?.value ?? -1;
    const scoreB = b.score?.value ?? -1;
    if (scoreA !== scoreB) return scoreB - scoreA;
    return b.addedAt - a.addedAt;
  });

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Shortlist
        </h2>
        {items.length > 0 && (
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {items.length} saved, ranked by deal score
          </span>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          Star a listing (☆) to save it here. Shortlisted listings are ranked by Deal Score and
          stay on the map — even after you run a new search — so you can compare your best finds
          side by side.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sorted.map((item) => {
            const isSelected = selectedKey === item.key;
            const distanceMiles =
              home && item.lat != null && item.lon != null
                ? haversineMiles(home, { lat: item.lat, lon: item.lon })
                : null;
            return (
              <li
                key={item.key}
                onClick={() => onFocus(item)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onFocus(item);
                  }
                }}
                className={`flex cursor-pointer gap-2.5 rounded-lg border p-2.5 text-sm transition ${
                  isSelected
                    ? "border-amber-400 bg-amber-50 dark:border-amber-600 dark:bg-amber-950/30"
                    : "border-zinc-200 bg-zinc-50 hover:border-amber-300 dark:border-zinc-800 dark:bg-zinc-800 dark:hover:border-amber-700"
                }`}
              >
                {item.image && <ShortlistImage src={item.image} alt={item.title} />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 font-medium text-zinc-900 dark:text-zinc-100">
                      {item.title}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(item.key);
                      }}
                      aria-label="Remove from shortlist"
                      className="shrink-0 rounded-full p-0.5 text-xs text-zinc-400 transition hover:text-red-500 dark:text-zinc-500"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {item.score && (
                      <span
                        title={`Deal score based on ${item.score.reason}`}
                        className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${gradeBadgeClass(item.score.grade)}`}
                      >
                        {item.score.grade} · {item.score.value}/100
                      </span>
                    )}
                    {item.price && (
                      <span className="text-xs text-zinc-600 dark:text-zinc-400">{item.price}</span>
                    )}
                    {distanceMiles != null && (
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        {formatDistance(distanceMiles)}
                      </span>
                    )}
                  </div>
                  {item.shopFeatures && item.shopFeatures.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.shopFeatures.map((feature) => (
                        <span
                          key={feature}
                          className="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-medium text-orange-800 dark:bg-orange-950/50 dark:text-orange-300"
                        >
                          🔧 {feature}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
