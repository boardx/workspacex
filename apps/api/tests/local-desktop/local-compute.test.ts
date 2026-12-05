import { describe, expect, it } from "vitest";
import { isDesktopOllamaCompute } from "../../src/infrastructure/billing/local-compute";

const runtime = {
  WORKSPACEX_EDITION: "local",
  KERNEL_MODEL_PROVIDER: "ollama",
  KERNEL_MODEL_BASE_URL: "http://127.0.0.1:11434/v1",
};

describe("desktop Ollama compute", () => {
  it("recognizes the desktop runtime's loopback model", () => {
    expect(isDesktopOllamaCompute("ollama", runtime)).toBe(true);
    expect(isDesktopOllamaCompute("ollama", { ...runtime, KERNEL_MODEL_BASE_URL: "http://[::1]:11434/v1" })).toBe(true);
  });

  it("keeps cloud, hosted, non-Ollama, and malformed endpoints in normal billing", () => {
    expect(isDesktopOllamaCompute("ollama", { ...runtime, WORKSPACEX_EDITION: "cloud" })).toBe(false);
    expect(isDesktopOllamaCompute("openai", runtime)).toBe(false);
    expect(isDesktopOllamaCompute("ollama", { ...runtime, KERNEL_MODEL_PROVIDER: "openai" })).toBe(false);
    for (const url of ["https://example.com/v1", "http://localhost.example.com/v1", "http://user@localhost:11434/v1", "bogus"]) {
      expect(isDesktopOllamaCompute("ollama", { ...runtime, KERNEL_MODEL_BASE_URL: url })).toBe(false);
    }
  });
});
