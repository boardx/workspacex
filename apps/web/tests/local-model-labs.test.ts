import { describe, expect, it } from "vitest";
import {
  LOCAL_MODEL_LAB_SPECS,
  findLocalModelLabSpec,
  modelIdToLabSlug,
} from "../lib/local-model-lab-specs";

describe("Local Model Lab Specs (8 models + showcase video storyboards)", () => {
  it("covers all 8 local models with exact sizes and non-bundled base pack tiers", () => {
    expect(LOCAL_MODEL_LAB_SPECS).toHaveLength(8);
    const expected: ReadonlyArray<[string, string, string]> = [
      ["qwen3.5:4b", "3.39 GB", "default"],
      ["qwen3-embedding:0.6b", "639.15 MB", "default"],
      ["qwen3-asr-0.6b-int8", "878.70 MB", "recommended"],
      ["pp-ocrv5-mobile", "21.75 MB", "recommended"],
      ["u2netp", "4.57 MB", "recommended"],
      ["flux2-klein-4b", "5.21 GB", "optional"],
      ["qwen3-tts-0.6b-customvoice", "2.49 GB", "optional"],
      ["depth-anything-v2-small", "99.17 MB", "optional"],
    ];

    for (const [id, sizeLabel, tier] of expected) {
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
    expect(modelIdToLabSlug("qwen3.5:4b")).toBe("qwen3.5-4b");
    expect(findLocalModelLabSpec("qwen3.5-4b")?.id).toBe("qwen3.5:4b");
    expect(findLocalModelLabSpec("qwen3-embedding-0.6b")?.id).toBe("qwen3-embedding:0.6b");
    expect(findLocalModelLabSpec("sensevoice-small-int8")?.id).toBe("qwen3-asr-0.6b-int8");
    expect(findLocalModelLabSpec("qwen3-tts-q5-k")?.id).toBe("qwen3-tts-0.6b-customvoice");
  });
});
