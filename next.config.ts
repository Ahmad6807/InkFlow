import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Prisma and opentype.js are native/Node libraries: keep them out of the
  // bundler so their own file loading works in dev and in `next build`.
  serverExternalPackages: ["@prisma/client", "opentype.js"],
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
