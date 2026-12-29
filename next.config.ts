import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  serverExternalPackages: ["highs"],
  outputFileTracingIncludes: {
    "/api/fpl/template": ["./data/snapshots/**/*"],
    "/api/fpl/bootstrap": ["./data/form/**/*", "./data/odds/**/*"],
    "/api/fpl/fixtures": ["./data/odds/**/*"],
    "/api/fpl/optimize": ["./data/form/**/*", "./data/odds/**/*"],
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
