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
// All text LLMs are strictly user-downloaded on demand (never pre-bundled in the installer).
export const localTextModels: readonly LocalTextModel[] = [
  { ref: "qwen2.5:1.5b", name: "Qwen2.5 1.5B", use: "快速问答", downloadBytes: 986_000_000, appleMemoryGiB: 6, generalMemoryGiB: 8 },
  { ref: "qwen3.5:2b", name: "Qwen3.5 2B", use: "轻量对话", downloadBytes: 2_700_000_000, appleMemoryGiB: 8, generalMemoryGiB: 12 },
  { ref: "qwen3.5:4b", name: "Qwen3.5 4B", use: "日常工作", downloadBytes: 3_400_000_000, appleMemoryGiB: 12, generalMemoryGiB: 16 },
  { ref: "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M", name: "Qwen3.5 9B · Q4_K_M", use: "更复杂的任务", downloadBytes: 6_600_000_000, appleMemoryGiB: 24, generalMemoryGiB: 32 },
  { ref: "qwen3.5:4b-mlx", name: "Qwen3.5 4B MLX", use: "Apple Silicon", downloadBytes: 4_000_000_000, appleMemoryGiB: 16, generalMemoryGiB: 16, appleSiliconOnly: true },
];

export interface LocalMediaModelSpec {
  id: string;
  name: string;
  category: "asr" | "tts" | "embedding" | "3d" | "image";
  distribution: "bundled" | "on_demand";
  sizeLabel: string;
  repo: string;
}

/**
 * Full offline non-LLM model policy aligned with AIDT:
 * - Bundled by default (~367 MB total): SenseVoice-Small INT8 ASR + Qwen3-TTS Q5_K + Forma/Sand3D
 * - User on-demand download: qwen3-embedding:0.6b, Z-Image-Turbo Q4, FLUX.2 Klein 4B Q4, SD 1.5 + LCM
 */
export const localVoiceAndMediaCatalog: readonly LocalMediaModelSpec[] = [
  { id: "sensevoice-small-int8", name: "SenseVoice-Small INT8（离线中英双语识别）", category: "asr", distribution: "bundled", sizeLabel: "约 165 MB", repo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17" },
  { id: "qwen3-tts-q5-k", name: "Qwen3-TTS Q5_K（开源神经中文语音播报）", category: "tts", distribution: "bundled", sizeLabel: "约 200 MB", repo: "sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF" },
  { id: "forma-3d-engine", name: "Forma + Sand3D（本地 3D 实体建模）", category: "3d", distribution: "bundled", sizeLabel: "约 1.7 MB", repo: "wrong-nebula/forma" },
  { id: "qwen3-embedding:0.6b", name: "Qwen3-Embedding 0.6B（本地语义检索）", category: "embedding", distribution: "on_demand", sizeLabel: "约 640 MB", repo: "ollama:qwen3-embedding:0.6b" },
  { id: "z-image-turbo", name: "Z-Image-Turbo Q4（原生中英文生图）", category: "image", distribution: "on_demand", sizeLabel: "约 6.25 GB", repo: "leejet/Z-Image-Turbo-GGUF" },
  { id: "flux2-klein-4b", name: "FLUX.2 Klein 4B Q4（4 步极速高清生图）", category: "image", distribution: "on_demand", sizeLabel: "约 5.06 GB", repo: "unsloth/FLUX.2-klein-4B-GGUF" },
  { id: "sd15-lcm", name: "SD 1.5 + LCM（轻量兼容生图）", category: "image", distribution: "on_demand", sizeLabel: "约 2.0 GB", repo: "SimianLuo/LCM_Dreamshaper_v7" },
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

export interface LocalModelRecommendationResult {
  recommended: LocalModelFit | null;
  models: LocalModelFit[];
  tightStorage: boolean;
}

export function recommendLocalModels(profile: LocalModelProfile): LocalModelRecommendationResult {
  const appleSilicon = profile.platform === "darwin" && profile.arch === "arm64";
  const models = localTextModels
    .map((model, index) => assessModel(model, index, profile, appleSilicon))
    .filter(({ model }) => !model.appleSiliconOnly || appleSilicon);
  const baseRecommended = profile.inventoryPending ? null : [...models].reverse().find(row => row.fit === "ready"
    && !row.model.appleSiliconOnly && !profile.unconfirmedInstalledRefs?.has(row.model.ref)) ?? null;
  const mlxInstalledSibling =
    appleSilicon && (!baseRecommended || !baseRecommended.installed)
      ? [...models].reverse().find(
          (row) =>
            row.model.appleSiliconOnly === true
            && row.installed
            && row.fit === "ready"
            && !profile.unconfirmedInstalledRefs?.has(row.model.ref),
        ) ?? null
      : null;
  const recommended = mlxInstalledSibling ?? baseRecommended;
  const tightStorage = profile.freeDiskBytes !== null && (
    recommended === null
      ? models.some(row => !row.model.appleSiliconOnly && row.fit === "disk")
      : !recommended.installed && models.some(row => row.index > recommended.index && !row.model.appleSiliconOnly && row.fit === "disk")
  );
  return { recommended, models, tightStorage };
}
