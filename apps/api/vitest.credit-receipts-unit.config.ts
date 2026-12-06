import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "tests/billing/desktop-credit-receipts.test.ts",
      ...(process.platform === "win32" ? [] : ["tests/billing/durable-credit-usage.test.ts"]),
    ],
    environment: "node",
    hookTimeout: 15_000,
    testTimeout: 15_000,
  },
});
