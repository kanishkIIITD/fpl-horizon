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
