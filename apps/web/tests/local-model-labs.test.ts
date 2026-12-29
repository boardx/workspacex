import { MULTIMODAL_MODEL_CATALOG } from "../lib/model-routing-policy";
import { describe, expect, it } from "vitest";
import {
  LOCAL_MODEL_LAB_SPECS,
  findLocalModelLabSpec,
  modelIdToLabSlug,
} from "../lib/local-model-lab-specs";

describe("Local Model Lab Specs (8 models + showcase video storyboards)", () => {
  it("covers all 8 local models with exact sizes and non-bundled base pack tiers", () => {
    expect(LOCAL_MODEL_LAB_SPECS).toHaveLength(8);
    expect(LOCAL_MODEL_LAB_SPECS).toHaveLength(MULTIMODAL_MODEL_CATALOG.length);

    for (const { id, sizeLabel, installTier: tier } of MULTIMODAL_MODEL_CATALOG) {
      expect(findLocalModelLabSpec(id.replace(/:/g, "-"))?.id).toBe(id);
      const spec = findLocalModelLabSpec(id);
      expect(spec, `missing spec for ${id}`).toBeDefined();
      expect(spec!.sizeLabel).toBe(sizeLabel);
      expect(spec!.installTier).toBe(tier);
      expect(spec!.storyboard).toHaveLength(4);
      expect(spec!.videoDurationSec).toBe(16);
      expect(spec!.strengths.length).toBeGreaterThanOrEqual(3);
      expect(spec!.useCases.length).toBeGreaterThanOrEqual(3);
      expect(spec!.boundaries.length).toBeGreaterThanOrEqual(2);
      expect(spec!.samplePrompts.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("resolves both URL-safe slugs and legacy aliases cleanly", () => {
    expect(findLocalModelLabSpec("missing")).toBeUndefined();
    expect(findLocalModelLabSpec("%")).toBeUndefined();
    expect(modelIdToLabSlug("qwen3.5:4b")).toBe("qwen3.5-4b");
    expect(findLocalModelLabSpec("qwen3.5-4b")?.id).toBe("qwen3.5:4b");
    expect(findLocalModelLabSpec("qwen3-embedding-0.6b")?.id).toBe("qwen3-embedding:0.6b");
    expect(findLocalModelLabSpec("sensevoice-small-int8")?.id).toBe("qwen3-asr-0.6b-int8");
    expect(findLocalModelLabSpec("qwen3-tts-q5-k")?.id).toBe("qwen3-tts-0.6b-customvoice");
  });
});
