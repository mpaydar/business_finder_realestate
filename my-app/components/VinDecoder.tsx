"use client";

import { FormEvent, useState } from "react";

type VinResult = {
  vin: string;
  make: string | null;
  model: string | null;
  modelYear: string | null;
  trim: string | null;
  vehicleType: string | null;
  bodyClass: string | null;
  engineCylinders: string | null;
  engineDisplacementL: string | null;
  engineHP: string | null;
  fuelType: string | null;
  driveType: string | null;
  transmission: string | null;
  doors: string | null;
  plantCity: string | null;
  plantCountry: string | null;
  gvwr: string | null;
};

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="min-w-[8rem] flex-1 rounded-lg bg-white p-2 shadow-sm dark:bg-zinc-900">
      <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {label}
      </p>
      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{value}</p>
    </div>
  );
}

export default function VinDecoder() {
  const [vin, setVin] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [result, setResult] = useState<VinResult | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = vin.trim();
    if (!trimmed) return;

    setStatus("loading");
    setErrorMessage("");
    setResult(null);

    try {
      const response = await fetch(`/api/vin?vin=${encodeURIComponent(trimmed)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Couldn't decode that VIN.");
      setResult(data);
      setStatus("idle");
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "Something went wrong");
    }
  }

  const engine = result
    ? [
        result.engineCylinders && `${result.engineCylinders}-cyl`,
        result.engineDisplacementL && `${result.engineDisplacementL}L`,
        result.engineHP && `${result.engineHP} hp`,
      ]
        .filter(Boolean)
        .join(" · ") || null
    : null;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <div>
        <h2 className="text-sm font-medium text-zinc-700 dark:text-zinc-300">VIN Decoder</h2>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          Paste any 17-character VIN — a trade-in, a customer&apos;s car, one you&apos;re just
          curious about — and pull its full spec sheet straight from the government database.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          value={vin}
          onChange={(e) => setVin(e.target.value)}
          placeholder="e.g. 1HGCM82633A004352"
          maxLength={17}
          className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm uppercase tracking-wide text-zinc-900 shadow-sm outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-zinc-700"
        />
        <button
          type="submit"
          disabled={status === "loading" || vin.trim().length === 0}
          className="shrink-0 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status === "loading" ? "Decoding…" : "Decode"}
        </button>
      </form>

      {status === "error" && (
        <p className="text-sm text-red-600 dark:text-red-400">{errorMessage}</p>
      )}

      {result && (
        <div className="flex flex-col gap-2">
          <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            {[result.modelYear, result.make, result.model, result.trim].filter(Boolean).join(" ")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Field label="Body style" value={result.bodyClass} />
            <Field label="Vehicle type" value={result.vehicleType} />
            <Field label="Engine" value={engine} />
            <Field label="Fuel type" value={result.fuelType} />
            <Field label="Drive type" value={result.driveType} />
            <Field label="Transmission" value={result.transmission} />
            <Field label="Doors" value={result.doors} />
            <Field label="GVWR" value={result.gvwr} />
            <Field
              label="Assembly plant"
              value={[result.plantCity, result.plantCountry].filter(Boolean).join(", ") || null}
            />
          </div>
          <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
            Source: NHTSA vPIC vehicle database.
          </p>
        </div>
      )}
    </div>
  );
}
