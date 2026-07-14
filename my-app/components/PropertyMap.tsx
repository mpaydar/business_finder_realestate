"use client";

import { useEffect, useRef } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Leaflet's default marker icon references asset paths that don't survive
// bundling; point it at the CDN copy instead. Reserved for the address-search
// "home" pin so it reads as visually distinct from numbered listing pins.
const homeIcon = L.icon({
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

export type MapPin = {
  key: string;
  lat: number;
  lon: number;
  title: string;
  type: "business" | "property";
  // False when the pin was placed by falling back to an area-level geocode
  // (no street address in the listing) rather than a real address match.
  precise: boolean;
  // Ordinal shown on the pin badge. Unused for shortlist pins (star icon).
  index?: number;
};

const DEFAULT_CENTER: LatLon = { lat: 39.8283, lon: -98.5795 }; // center of the US
const DEFAULT_ZOOM = 4;
const FOCUS_ZOOM = 16;

const PIN_COLORS: Record<MapPin["type"], string> = {
  business: "#2563eb", // blue-600
  property: "#d97706", // amber-600
};

function buildPinIcon(pin: MapPin, selected: boolean) {
  const color = PIN_COLORS[pin.type];
  const size = selected ? 34 : 26;
  const borderStyle = pin.precise ? "solid" : "dashed";

  return L.divIcon({
    className: "",
    html: `
      <div style="
        width:${size}px;height:${size}px;
        display:flex;align-items:center;justify-content:center;
        border-radius:9999px;
        background:${selected ? color : "#ffffff"};
        color:${selected ? "#ffffff" : color};
        border:2.5px ${borderStyle} ${color};
        box-shadow:0 1px 4px rgba(0,0,0,0.35);
        font:600 ${selected ? 13 : 11}px system-ui, sans-serif;
      ">${(pin.index ?? 0) + 1}</div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

const SHORTLIST_COLOR = "#f59e0b"; // amber-500

// Shortlisted listings get a star marker that stays on the map across
// searches, independent of the current result set's numbered pins.
function buildShortlistIcon(selected: boolean) {
  const size = selected ? 30 : 24;

  return L.divIcon({
    className: "",
    html: `
      <div style="
        width:${size}px;height:${size}px;
        display:flex;align-items:center;justify-content:center;
        border-radius:9999px;
        background:${selected ? SHORTLIST_COLOR : "#ffffff"};
        color:${selected ? "#ffffff" : SHORTLIST_COLOR};
        border:2.5px solid ${SHORTLIST_COLOR};
        box-shadow:0 1px 4px rgba(0,0,0,0.35);
        font-size:${selected ? 15 : 13}px;
        line-height:1;
      ">★</div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

// Imperatively drives the map: flies to a newly selected pin, or fits the
// view to every pin when a fresh result set arrives and nothing is selected
// yet. Runs inside MapContainer so it can call useMap().
function MapController({
  home,
  pins,
  focusablePins,
  selectedKey,
}: {
  home: LatLon | null;
  pins: MapPin[];
  focusablePins: MapPin[];
  selectedKey: string | null;
}) {
  const map = useMap();
  const lastSelectedKey = useRef<string | null>(null);
  const lastPinsSignature = useRef<string>("");

  // The map sits in a flex layout whose size can change after Leaflet's
  // initial measurement (sidebar content loading in, panel resizing, tab
  // switches). Leaflet only re-measures on window 'resize', so without this
  // it keeps stale tile bounds and newly-revealed area renders grey.
  useEffect(() => {
    const container = map.getContainer();
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  useEffect(() => {
    if (selectedKey && selectedKey !== lastSelectedKey.current) {
      const pin = focusablePins.find((p) => p.key === selectedKey);
      if (pin) {
        map.flyTo([pin.lat, pin.lon], FOCUS_ZOOM, { duration: 1.1 });
      }
    }
    lastSelectedKey.current = selectedKey;
  }, [selectedKey, focusablePins, map]);

  useEffect(() => {
    // Pins stream in progressively as batch geocoding resolves, so this
    // effect re-fires (and re-fits) as each new one lands.
    const signature = pins.map((p) => p.key).join(",");
    if (signature === lastPinsSignature.current) return;
    lastPinsSignature.current = signature;

    if (selectedKey) return; // a listing is already focused — don't yank the view

    const points: [number, number][] = pins.map((p) => [p.lat, p.lon]);
    if (home) points.push([home.lat, home.lon]);

    if (points.length > 1) {
      map.flyToBounds(L.latLngBounds(points), { padding: [48, 48], duration: 1 });
    } else if (points.length === 1) {
      map.flyTo(points[0], FOCUS_ZOOM, { duration: 1 });
    }
  }, [pins, home, selectedKey, map]);

  return null;
}

export default function PropertyMap({
  home,
  homeLabel,
  pins,
  shortlistPins = [],
  selectedKey,
  onSelectPin,
}: {
  home: LatLon | null;
  homeLabel?: string;
  pins: MapPin[];
  shortlistPins?: MapPin[];
  selectedKey: string | null;
  onSelectPin?: (key: string) => void;
}) {
  const pinKeys = new Set(pins.map((p) => p.key));
  // A shortlisted listing from the current result set already has a numbered
  // pin — only render its star marker once that pin is gone (a new search).
  const standaloneShortlistPins = shortlistPins.filter((p) => !pinKeys.has(p.key));
  const focusablePins = [...pins, ...shortlistPins];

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
      {home && (
        <Marker position={[home.lat, home.lon]} icon={homeIcon}>
          {homeLabel && <Popup>{homeLabel}</Popup>}
        </Marker>
      )}
      {pins.map((pin) => (
        <Marker
          key={pin.key}
          position={[pin.lat, pin.lon]}
          icon={buildPinIcon(pin, pin.key === selectedKey)}
          eventHandlers={{ click: () => onSelectPin?.(pin.key) }}
        >
          <Popup>
            <div style={{ fontSize: 13 }}>
              <strong>{pin.title}</strong>
              {!pin.precise && (
                <div style={{ fontSize: 11, color: "#71717a", marginTop: 2 }}>
                  Approximate location
                </div>
              )}
            </div>
          </Popup>
        </Marker>
      ))}
      {standaloneShortlistPins.map((pin) => (
        <Marker
          key={`shortlist-${pin.key}`}
          position={[pin.lat, pin.lon]}
          icon={buildShortlistIcon(pin.key === selectedKey)}
          eventHandlers={{ click: () => onSelectPin?.(pin.key) }}
        >
          <Popup>
            <div style={{ fontSize: 13 }}>
              <strong>{pin.title}</strong>
              <div style={{ fontSize: 11, color: "#71717a", marginTop: 2 }}>Shortlisted</div>
            </div>
          </Popup>
        </Marker>
      ))}
      <MapController home={home} pins={pins} focusablePins={focusablePins} selectedKey={selectedKey} />
    </MapContainer>
  );
}
