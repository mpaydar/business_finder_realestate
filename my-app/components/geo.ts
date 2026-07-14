import type { LatLon } from "@/components/PropertyMap";

const EARTH_RADIUS_MILES = 3958.8;

// Great-circle distance between two points, in miles.
export function haversineMiles(a: LatLon, b: LatLon): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return EARTH_RADIUS_MILES * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(miles: number): string {
  if (miles < 0.1) return "< 0.1 mi away";
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi away`;
}
