const GiB = 1024 ** 3;
const diskReserveBytes = 4 * GiB;

interface LocalTextModel {
  ref: string;
  name: string;
  use: string;
  downloadBytes: number;
  appleMemoryGiB: number;
  generalMemoryGiB: number;
  appleSiliconOnly?: true;
}

// Start with the model manager's compatible AIDT catalog, lightest default first.
export const localTextModels: readonly LocalTextModel[] = [
  { ref: "qwen2.5:1.5b", name: "Qwen2.5 1.5B", use: "快速问答", downloadBytes: 986_000_000, appleMemoryGiB: 6, generalMemoryGiB: 8 },
  { ref: "qwen3.5:2b", name: "Qwen3.5 2B", use: "轻量对话", downloadBytes: 2_700_000_000, appleMemoryGiB: 8, generalMemoryGiB: 12 },
  { ref: "qwen3.5:4b", name: "Qwen3.5 4B", use: "日常工作", downloadBytes: 3_400_000_000, appleMemoryGiB: 12, generalMemoryGiB: 16 },
  { ref: "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M", name: "Qwen3.5 9B · Q4_K_M", use: "更复杂的任务", downloadBytes: 6_600_000_000, appleMemoryGiB: 24, generalMemoryGiB: 32 },
  { ref: "qwen3.5:4b-mlx", name: "Qwen3.5 4B MLX", use: "Apple Silicon", downloadBytes: 4_000_000_000, appleMemoryGiB: 16, generalMemoryGiB: 16, appleSiliconOnly: true },
];

export interface LocalModelProfile {
  platform: NodeJS.Platform;
  arch: string;
  memoryBytes: number;
  freeDiskBytes: number | null;
  installedRefs: ReadonlySet<string>;
  unconfirmedInstalledRefs?: ReadonlySet<string>;
  inventoryPending?: boolean;
}

export interface LocalModelFit {
  model: LocalTextModel;
  index: number;
  installed: boolean;
  fit: "memory" | "disk" | "unknown-disk" | "ready";
  minimumMemoryGiB: number;
  recommendedDiskBytes: number;
}

function assessModel(model: LocalTextModel, index: number, profile: LocalModelProfile, appleSilicon: boolean): LocalModelFit {
  const installed = profile.installedRefs.has(model.ref);
  const minimumMemoryGiB = appleSilicon ? model.appleMemoryGiB : model.generalMemoryGiB;
  // Model weights are approximate. Leave room for download overhead and working data.
  const recommendedDiskBytes = Math.ceil(model.downloadBytes * 1.15) + diskReserveBytes;
  const assessed = { model, index, installed, minimumMemoryGiB, recommendedDiskBytes };
  if (profile.memoryBytes < minimumMemoryGiB * GiB) return { ...assessed, fit: "memory" };
  if (installed) return { ...assessed, fit: "ready" };
  if (profile.freeDiskBytes === null) return { ...assessed, fit: "unknown-disk" };
  return { ...assessed, fit: profile.freeDiskBytes < recommendedDiskBytes ? "disk" : "ready" };
}

export function recommendLocalModels(profile: LocalModelProfile): { recommended: LocalModelFit | null; models: LocalModelFit[] } {
  const appleSilicon = profile.platform === "darwin" && profile.arch === "arm64";
  const models = localTextModels
    .map((model, index) => assessModel(model, index, profile, appleSilicon))
    .filter(({ model }) => !model.appleSiliconOnly || appleSilicon);
  const recommended = profile.inventoryPending ? null : [...models].reverse().find(row => row.fit === "ready"
    && !row.model.appleSiliconOnly && !profile.unconfirmedInstalledRefs?.has(row.model.ref)) ?? null;
  return { recommended, models };
}
