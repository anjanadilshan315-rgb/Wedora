import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Keep build-time environment values out of the persistent Turbopack cache.
    turbopackFileSystemCacheForBuild: false,
  },
  images: {
    qualities: [75, 90],
  },
  // Runtime databases and local browser QA artifacts must stay out of server bundles.
  outputFileTracingExcludes: {
    "/*": ["./.data/**/*"],
  },
};

export default nextConfig;
