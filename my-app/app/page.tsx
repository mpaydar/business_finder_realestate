"use client";

import dynamic from "next/dynamic";
import { FormEvent, useState } from "react";
import AddressSearch from "@/components/AddressSearch";
import type { LatLon } from "@/components/PropertyMap";

const PropertyMap = dynamic(() => import("@/components/PropertyMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
      Loading map…
    </div>
  ),
});

export default function Home() {
  const [location, setLocation] = useState<LatLon | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [savedNotes, setSavedNotes] = useState("");
  const [status, setStatus] = useState<"idle" | "saved">("idle");

  function handleSaveNotes(event: FormEvent) {
    event.preventDefault();
    setSavedNotes(notes);
    setStatus("saved");
  }

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
          Commercial Property Locator
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Enter an address to find it on the map and jot down notes.
        </p>
      </header>

      <div className="flex flex-1 flex-col gap-4 p-4 lg:flex-row lg:gap-6 lg:p-6">
        <aside className="flex w-full flex-col gap-5 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm lg:w-96 dark:border-zinc-800 dark:bg-zinc-900">
          <AddressSearch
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

          <form
            onSubmit={handleSaveNotes}
            className="flex flex-1 flex-col gap-2"
          >
            <label
              htmlFor="notes"
              className="text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Notes
            </label>
            <textarea
              id="notes"
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setStatus("idle");
              }}
              placeholder="Square footage, zoning, tenant details…"
              className="min-h-40 flex-1 resize-none rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-zinc-700"
            />
            <button
              type="submit"
              disabled={!notes.trim()}
              className="shrink-0 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            >
              Save notes
            </button>
            {status === "saved" && savedNotes === notes && (
              <p className="text-sm text-emerald-600 dark:text-emerald-400">
                Saved.
              </p>
            )}
          </form>
        </aside>

        <main className="min-h-[24rem] flex-1 overflow-hidden rounded-xl border border-zinc-200 shadow-sm lg:min-h-0 dark:border-zinc-800">
          <PropertyMap location={location} label={resolvedAddress} />
        </main>
      </div>
    </div>
  );
}
