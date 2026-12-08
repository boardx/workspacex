import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const entry = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");

describe("desktop model startup policy", () => {
  it("starts the existing runtime without downloading model weights", () => {
    const startupCall = entry.match(/stack = await up\(\{([\s\S]+?)\n      onServiceHealth:/);
    expect(startupCall?.[1]).toMatch(/\bpullModel:\s*false,/);
    expect(startupCall?.[1]).toMatch(/\bbundleModelsDir:\s*bundleModelsDir\(\)/);
  });
});
