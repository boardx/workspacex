import { describe, expect, it } from "vitest";
import { isDesktopLocalCompute, isDesktopOllamaCompute } from "../../src/infrastructure/billing/local-compute";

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

describe("desktop local speech compute", () => {
  const asr = {
    WORKSPACEX_EDITION: "local",
    KERNEL_ASR_PROVIDER: "local-gateway",
    KERNEL_ASR_BASE_URL: "ws://127.0.0.1:3320",
  };

  it("recognizes the packaged loopback ASR request", () => {
    expect(isDesktopLocalCompute("local-gateway", "native-asr", asr)).toBe(true);
  });

  it("keeps hosted or mismatched requests under normal billing", () => {
    expect(isDesktopLocalCompute("local-gateway", "native-asr", { ...asr, WORKSPACEX_EDITION: "cloud" })).toBe(false);
    expect(isDesktopLocalCompute("dashscope", "native-asr", asr)).toBe(false);
    expect(isDesktopLocalCompute("local-gateway", "native-image", asr)).toBe(false);
    expect(isDesktopLocalCompute("local-gateway", "native-asr", { ...asr, KERNEL_ASR_PROVIDER: "dashscope" })).toBe(false);
    for (const url of ["wss://speech.example.com", "ws://localhost.example.com", "ws://user@127.0.0.1:3320", "invalid"]) {
      expect(isDesktopLocalCompute("local-gateway", "native-asr", { ...asr, KERNEL_ASR_BASE_URL: url })).toBe(false);
    }
  });
});
