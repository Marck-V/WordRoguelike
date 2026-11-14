import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@wr/engine"],
  // The API routes read the word lists from disk to replay daily runs.
  outputFileTracingIncludes: {
    "/api/**": ["./public/data/**"],
  },
};

export default config;
