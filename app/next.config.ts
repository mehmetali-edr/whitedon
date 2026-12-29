import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // @anchor-lang/core pulls in `fs` for workspace loading; the browser never needs it.
  turbopack: { root: __dirname, resolveAlias: { fs: { browser: "./lib/empty.js" } } },
  allowedDevOrigins: ["127.0.0.1"],
  images: { remotePatterns: [{ protocol: "https", hostname: "images.unsplash.com" }] },
};

export default nextConfig;
