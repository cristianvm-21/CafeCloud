import type { NextConfig } from "next";
import { resolve } from "node:path";

const config: NextConfig = { agentRules: false };
if (process.env.CAFE_STANDALONE === "1") {
  config.output = "standalone";
  config.outputFileTracingRoot = resolve(__dirname, "../..");
}

export default config;
