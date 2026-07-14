import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.join(__dirname),
  },
  // react-leaflet's MapContainer creates the Leaflet map instance in a ref
  // callback but tears it down in a useEffect cleanup — Strict Mode's dev-only
  // double-invoked effects fire that cleanup without the ref callback ever
  // re-running, so the map is destroyed right after creation and never comes
  // back (blank map). See https://github.com/PaulLeCam/react-leaflet/issues/1133.
  reactStrictMode: false,
};

export default nextConfig;
