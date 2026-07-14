"use client";

import { useEffect } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Leaflet's default marker icons reference asset paths that don't survive
// bundling; point them at the CDN copies instead.
const markerIcon = L.icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl:
    "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

export type LatLon = { lat: number; lon: number };

const DEFAULT_CENTER: LatLon = { lat: 39.8283, lon: -98.5795 }; // center of the US
const DEFAULT_ZOOM = 4;
const FOCUS_ZOOM = 16;

function MapFocus({ location }: { location: LatLon | null }) {
  const map = useMap();

  useEffect(() => {
    if (location) {
      map.flyTo([location.lat, location.lon], FOCUS_ZOOM, { duration: 1.2 });
    }
  }, [location, map]);

  return null;
}

export default function PropertyMap({
  location,
  label,
}: {
  location: LatLon | null;
  label?: string;
}) {
  return (
    <MapContainer
      center={[DEFAULT_CENTER.lat, DEFAULT_CENTER.lon]}
      zoom={DEFAULT_ZOOM}
      scrollWheelZoom
      className="h-full w-full"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {location && (
        <Marker position={[location.lat, location.lon]} icon={markerIcon}>
          {label && <Popup>{label}</Popup>}
        </Marker>
      )}
      <MapFocus location={location} />
    </MapContainer>
  );
}
