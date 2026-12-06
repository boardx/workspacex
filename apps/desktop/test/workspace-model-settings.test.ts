import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isLocalModelReference, readModelSettings, saveModelSettings } from "../src/workspace-model-settings";
import { modelActionFromUrl } from "../src/workspace-model-view";

describe("desktop local models", () => {
  let dataDir: string;
  beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "wsx-model-settings-")); });
  afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

  it("restores the selected model and makes an interrupted download resumable", () => {
    const settings = readModelSettings(dataDir);
    settings.selected = "qwen3.5:2b";
    settings.transfers["qwen3.5:4b"] = "downloading";
    saveModelSettings(dataDir, settings);
    expect(readModelSettings(dataDir)).toEqual({ selected: "qwen3.5:2b", transfers: { "qwen3.5:4b": "paused" } });
    expect(existsSync(join(dataDir, "model-settings.json.part"))).toBe(false);
  });

  it("discards invalid model preferences and excludes cloud models", () => {
    writeFileSync(join(dataDir, "model-settings.json"), JSON.stringify({
      selected: "qwen:7b-Cloud",
      transfers: { "qwen3.5:4b": "unknown", "../elsewhere": "paused" },
    }));
    expect(readModelSettings(dataDir)).toEqual({ selected: null, transfers: {} });
    expect(isLocalModelReference("hf.co/example/Qwen:Q4_K_M")).toBe(true);
    expect(isLocalModelReference("https://example.invalid")).toBe(false);
  });

  it("accepts action links only from the local desktop panel", () => {
    expect(modelActionFromUrl("https://workspacex-models.invalid/select/qwen3.5%3A2b")).toBe("select/qwen3.5%3A2b");
    expect(modelActionFromUrl("https://workspacex-models.invalid.other.invalid/restart")).toBeNull();
    expect(modelActionFromUrl("https://workspacex-models.invalid/restart?redirect=other")).toBeNull();
    expect(modelActionFromUrl("not a URL")).toBeNull();
  });
});
