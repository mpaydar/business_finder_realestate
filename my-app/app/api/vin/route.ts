import { NextRequest, NextResponse } from "next/server";

const NHTSA_URL = "https://vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues";

// The free NHTSA vPIC database — no key required. It's a flat lookup by VIN,
// not a search index, so a syntactically valid but unassigned/garbled VIN
// still returns 200 with mostly empty fields rather than a 404.
function isPlausibleVin(vin: string): boolean {
  return /^[A-HJ-NPR-Z0-9]{17}$/i.test(vin);
}

export async function GET(request: NextRequest) {
  const vin = request.nextUrl.searchParams.get("vin")?.trim().toUpperCase() ?? "";

  if (!isPlausibleVin(vin)) {
    return NextResponse.json(
      { error: "Enter a valid 17-character VIN (letters and numbers, no I/O/Q)." },
      { status: 400 },
    );
  }

  const url = new URL(`${NHTSA_URL}/${vin}`);
  url.searchParams.set("format", "json");

  const response = await fetch(url);
  if (!response.ok) {
    return NextResponse.json({ error: "VIN decoder service unavailable" }, { status: 502 });
  }

  const data = (await response.json()) as { Results?: Array<Record<string, string | null>> };
  const result = data.Results?.[0];

  if (!result || result.ErrorCode !== "0") {
    return NextResponse.json(
      { error: result?.ErrorText || "Couldn't decode that VIN." },
      { status: 422 },
    );
  }

  const clean = (value: string | null | undefined) =>
    value && value.trim() && value.trim() !== "Not Applicable" ? value.trim() : null;

  const displacement = clean(result.DisplacementL);
  const displacementRounded = displacement ? parseFloat(displacement).toFixed(1) : null;

  return NextResponse.json({
    vin,
    make: clean(result.Make),
    model: clean(result.Model),
    modelYear: clean(result.ModelYear),
    trim: clean(result.Trim),
    vehicleType: clean(result.VehicleType),
    bodyClass: clean(result.BodyClass),
    engineCylinders: clean(result.EngineCylinders),
    engineDisplacementL: displacementRounded,
    engineHP: clean(result.EngineHP),
    fuelType: clean(result.FuelTypePrimary),
    driveType: clean(result.DriveType),
    transmission: clean(result.TransmissionStyle),
    doors: clean(result.Doors),
    plantCity: clean(result.PlantCity),
    plantCountry: clean(result.PlantCountry),
    gvwr: clean(result.GVWR),
  });
}
