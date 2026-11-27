import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @anchor-lang/core pulls in `fs` for workspace loading; the browser never needs it.
  turbopack: { resolveAlias: { fs: { browser: "./lib/empty.js" } } },
  images: { remotePatterns: [{ protocol: "https", hostname: "images.unsplash.com" }] },
};

export default nextConfig;
