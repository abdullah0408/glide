import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Backend code runs on Node, so we use the node test environment
    // (no jsdom/browser globals).
    environment: "node",
    // Only files ending in .test.ts are treated as test files.
    include: ["src/**/*.test.ts"],
  },
});
