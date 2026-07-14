"use client";

import { useCallback, useEffect, useState } from "react";
import type { LatLon } from "./PropertyMap";

type Status = "idle" | "loading" | "error";

// Detects the buyer's home base via the browser's Geolocation API instead of
// a manual address search box, then reverse-geocodes the coordinates into a
// readable label. Distance-from-home on each listing depends on this location
// being set, so it fires automatically on mount with a manual retry button
// for denied/failed permission.
export default function HomeLocation({
  onLocate,
}: {
  onLocate: (location: LatLon, displayName: string) => void;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setStatus("error");
      setErrorMessage("Your browser doesn't support location detection.");
      return;
    }

    setStatus("loading");
    setErrorMessage("");

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude: lat, longitude: lon } = position.coords;
        let displayName = "Your location";
        try {
          const response = await fetch(`/api/geocode?lat=${lat}&lon=${lon}`);
          if (response.ok) {
            const data = await response.json();
            if (data.displayName) displayName = data.displayName;
          }
        } catch {
          // Reverse geocoding is just a label — keep the generic fallback.
        }
        setStatus("idle");
        onLocate({ lat, lon }, displayName);
      },
      (error) => {
        setStatus("error");
        setErrorMessage(
          error.code === error.PERMISSION_DENIED
            ? "Location access denied. Allow it in your browser settings to see distance on listings."
            : "Couldn't detect your location.",
        );
      },
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  }, [onLocate]);

  useEffect(() => {
    // Deferred a tick so the initial geolocation request isn't a synchronous
    // setState call within the effect body (triggers cascading renders).
    const id = setTimeout(locate, 0);
    return () => clearTimeout(id);
  }, [locate]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Home base
        </span>
        <button
          type="button"
          onClick={locate}
          disabled={status === "loading"}
          className="shrink-0 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {status === "loading" ? "Locating…" : "📍 Use my location"}
        </button>
      </div>
      {status === "error" && (
        <p className="text-sm text-red-600 dark:text-red-400">{errorMessage}</p>
      )}
    </div>
  );
}
