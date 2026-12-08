import { describe, expect, it } from "vitest";
import { recommendLocalModels, type LocalModelProfile } from "../src/workspace-model-recommendations";

const GiB = 1024 ** 3;
const apple: LocalModelProfile = {
  platform: "darwin", arch: "arm64", memoryBytes: 16 * GiB, freeDiskBytes: 17 * GiB, installedRefs: new Set(),
};

describe("desktop model recommendations", () => {
  it("suggests the standard Qwen3.5 4B build for a 16 GiB Apple Silicon machine", () => {
    const result = recommendLocalModels(apple);
    expect(result.recommended?.model.ref).toBe("qwen3.5:4b");
    expect(result.models.find(row => row.model.ref.includes("9B-GGUF"))?.fit).toBe("memory");
    expect(result.models.find(row => row.model.ref === "qwen3.5:2b")?.fit).toBe("ready");
  });

  it("uses a conservative fallback on Windows with 8 GiB and excludes Apple-specific models", () => {
    const result = recommendLocalModels({ ...apple, platform: "win32", arch: "x64", memoryBytes: 8 * GiB });
    expect(result.recommended?.model.ref).toBe("qwen2.5:1.5b");
    expect(result.models.some(({ model }) => model.ref.includes("mlx"))).toBe(false);
  });

  it("backs off to a smaller download on a nearly full disk", () => {
    const result = recommendLocalModels({ ...apple, freeDiskBytes: 5.5 * GiB });
    expect(result.recommended?.model.ref).toBe("qwen2.5:1.5b");
    expect(result.models.find(row => row.model.ref === "qwen3.5:4b")?.fit).toBe("disk");
  });

  it("can still recommend an installed model when disk readings are missing or the disk is full", () => {
    for (const freeDiskBytes of [0, null]) {
      const result = recommendLocalModels({ ...apple, freeDiskBytes, installedRefs: new Set(["qwen3.5:4b"]) });
      expect(result.recommended).toMatchObject({ installed: true, model: { ref: "qwen3.5:4b" } });
    }
  });

  it("does not recommend an extra download before the installed model inventory settles", () => {
    const installedRefs = new Set(["qwen3.5:4b"]);
    const pending = recommendLocalModels({
      ...apple, installedRefs, unconfirmedInstalledRefs: installedRefs, inventoryPending: true,
    });
    expect(pending.recommended).toBeNull();
    expect(recommendLocalModels({ ...apple, installedRefs }).recommended).toMatchObject({
      installed: true, model: { ref: "qwen3.5:4b" },
    });
  });

  it("suggests the next model when the installed tag does not have confirmed chat capability", () => {
    const result = recommendLocalModels({
      ...apple, installedRefs: new Set(["qwen3.5:4b"]), unconfirmedInstalledRefs: new Set(["qwen3.5:4b"]),
    });
    expect(result.recommended?.model.ref).toBe("qwen3.5:2b");
  });

  it("shows every model while withholding a download recommendation when disk space cannot be confirmed", () => {
    const result = recommendLocalModels({ ...apple, freeDiskBytes: null });
    expect(result.recommended).toBeNull();
    expect(result.models.find(row => row.model.ref === "qwen3.5:4b")?.fit).toBe("unknown-disk");
  });

  it("recommends the 9B model on a larger Apple Silicon machine when there is working space", () => {
    const result = recommendLocalModels({ ...apple, memoryBytes: 32 * GiB });
    expect(result.recommended?.model.name).toBe("Qwen3.5 9B · Q4_K_M");
  });
});
