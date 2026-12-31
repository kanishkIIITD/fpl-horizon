import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  serverExternalPackages: ["highs"],
  outputFileTracingIncludes: {
    "/api/fpl/template": ["./data/snapshots/**/*", "./data/fpl/**/*"],
    "/api/fpl/bootstrap": ["./data/form/**/*", "./data/odds/**/*", "./data/fpl/**/*"],
    "/api/fpl/fixtures": ["./data/odds/**/*", "./data/fpl/**/*"],
    "/api/fpl/optimize": ["./data/form/**/*", "./data/odds/**/*", "./data/fpl/**/*"],
    "/api/fpl/entry/[id]": ["./data/fpl/**/*"],
    "/api/fpl/live/[gw]": ["./data/fpl/**/*"],
    "/api/fpl/review/[id]": ["./data/form/**/*", "./data/fpl/**/*"],
    "/api/fpl/rival/[id]": ["./data/form/**/*", "./data/fpl/**/*"],
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
