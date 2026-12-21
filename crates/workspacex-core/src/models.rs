//! Multimodal Local Model Catalog & HTTP-Range Resumable Download Manager
//!
//! Ported from `crates/aidt-engine/src/models.rs` into WorkSpaceX with:
//! - Text LLMs (Ollama): `qwen3.5:4b`
//! - Embedding (Ollama): `qwen3-embedding:0.6b`
//! - Speech Recognition (STT): `qwen3-asr-0.6b-int8` (with legacy `sensevoice-small-int8` compatibility)
//! - OCR: `pp-ocrv5-mobile`
//! - Vision: `u2netp`, `depth-anything-v2-small`
//! - Speech Synthesis (TTS): `qwen3-tts-0.6b-customvoice`
//! - Image Generation: `flux2-klein-4b`
//!
//! Hard R3 constraint: WorkSpaceX downloads strictly target `~/.workspacex/models/<subdir>/`
//! (`WORKSPACEX_DATA_DIR/models/`) and NEVER write to `~/.aidt/` or reference `oss://cn-boardx/aidt/`.

pub use crate::model_downloader as downloader;
pub use crate::model_downloader::{
    available_disk_bytes, bump_cancel_generation, cancel_pull, check_disk_space_preflight,
    compute_file_sha256, current_cancel_generation, delete_local_model_pack, delete_model,
    delete_model_with_state, download_file_resumable_hardened, inspect_tar_archive_entries,
    inspect_zip_central_directory_entries, normalize_sha256_hex, parse_content_range,
    require_trusted_sha256_from_env, required_bytes_with_margin, validate_archive_entry_paths,
    validate_tar_archive_entries, validate_target_file_boundary, validate_zip_archive_entries,
    write_complete_marker_safe, CancelPullResult, DeleteModelResult, DiskPreflightResult,
    DownloadFileOptions, ModelDownloadError, ModelPullManager, ParsedContentRange,
    VerifiedDownloadResult, ENV_REQUIRE_TRUSTED_MODEL_SHA256, ENV_TEST_FREE_BYTES, ERR_CANCELLED,
    ERR_CLEANUP_FAILED, ERR_HTTP_STATUS, ERR_INSUFFICIENT_DISK_SPACE, ERR_INVALID_CONTENT_RANGE,
    ERR_INVALID_MODEL_PATH, ERR_INVALID_SHA256_FORMAT, ERR_IO, ERR_MISSING_TRUSTED_SHA256,
    ERR_NETWORK, ERR_OLLAMA_DELETE_UNSUPPORTED, ERR_SHA256_MISMATCH, ERR_SIZE_MISMATCH,
    ERR_TASK_STOP_TIMEOUT, ERR_UNKNOWN_MODEL,
};

use crate::voice;
use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tokio::fs::OpenOptions;
use tokio::io::AsyncWriteExt;
use tokio::task::JoinHandle;

pub const RECOMMENDED_LOCAL_MODEL: &str = "qwen3.5:4b";
pub const DEFAULT_OSS_MODELS_BASE: &str = "https://files.workspacex.cn/workspacex/models";
pub const DEFAULT_OSS_RUNTIME_BASE: &str = "https://files.workspacex.cn/workspacex/runtime";
pub const SHARED_OSS_OLLAMA_MANIFEST_URL: &str =
    "https://files.workspacex.cn/aidt/models/ollama/models-manifest.json";
pub const DEFAULT_HF_MIRROR: &str = "https://hf-mirror.com";
pub const UPSTREAM_HF_BASE: &str = "https://huggingface.co";

/// Returns the primary Aliyun OSS GGUF URL for Ollama catalog models so China Windows/macOS
/// users download from high-speed domestic OSS CDN and register locally via `ollama create`
/// without depending on `registry.ollama.ai`.
pub fn oss_ollama_gguf_spec(ollama_name: &str) -> Option<(&'static str, &'static str)> {
    match ollama_name.trim() {
        "qwen3.5:4b" => Some((
            "qwen3.5-4b",
            "https://files.workspacex.cn/workspacex/models/ollama/qwen3.5-4b/model.gguf",
        )),
        "qwen3-embedding:0.6b" => Some((
            "qwen3-embedding-0.6b",
            "https://files.workspacex.cn/workspacex/models/ollama/qwen3-embedding-0.6b/model.gguf",
        )),
        _ => None,
    }
}

/// Computes the primary Aliyun OSS mirror URL for any default `hf-mirror.com` file URL.
/// Returns `None` when a custom `WORKSPACEX_HF_MIRROR` or loopback mock mirror is active.
pub fn oss_hf_primary_url(url: &str) -> Option<String> {
    if let Ok(env_m) = std::env::var("WORKSPACEX_HF_MIRROR") {
        let trimmed = env_m.trim().trim_end_matches('/');
        if !trimmed.is_empty() && trimmed != DEFAULT_HF_MIRROR {
            return None;
        }
    }
    url.strip_prefix("https://hf-mirror.com/")
        .map(|rest| format!("{DEFAULT_OSS_MODELS_BASE}/hf/{rest}"))
}

#[derive(Clone, Debug)]
pub struct CatalogItem {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,       // "llm" | "embedding" | "stt" | "ocr" | "vision" | "tts" | "image"
    pub category_label: &'static str,
    pub provider: &'static str,       // "ollama" | "hf-repo" | "sensevoice-pack" | "qwen3-tts-pack" | "flux2-klein-pack"
    pub ollama_model: &'static str,
    pub repo: &'static str,
    pub local_subdir: &'static str,
    pub description: &'static str,
    pub size_label: &'static str,
    pub estimated_bytes: u64,
    pub recommended: bool,
    pub install_tier: &'static str,       // "default" | "recommended" | "optional"
    pub install_tier_label: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PackFileSpec {
    pub repo: &'static str,
    pub remote_path: &'static str,
    pub local_rel_path: &'static str,
    pub expected_size: u64,
    pub fallback_url: Option<&'static str>,
}

pub const QWEN3_ASR_PACK_FILES: &[PackFileSpec] = &[
    PackFileSpec {
        repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        remote_path: "conv_frontend.onnx",
        local_rel_path: "conv_frontend.onnx",
        expected_size: 44_148_281,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        remote_path: "encoder.int8.onnx",
        local_rel_path: "encoder.int8.onnx",
        expected_size: 182_491_662,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        remote_path: "decoder.int8.onnx",
        local_rel_path: "decoder.int8.onnx",
        expected_size: 755_914_231,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        remote_path: "tokenizer/vocab.json",
        local_rel_path: "tokenizer/vocab.json",
        expected_size: 2_776_833,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        remote_path: "tokenizer/merges.txt",
        local_rel_path: "tokenizer/merges.txt",
        expected_size: 1_671_853,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        remote_path: "tokenizer/tokenizer_config.json",
        local_rel_path: "tokenizer/tokenizer_config.json",
        expected_size: 12_487,
        fallback_url: None,
    },
];

pub const PP_OCRV5_MOBILE_PACK_FILES: &[PackFileSpec] = &[
    PackFileSpec {
        repo: "PaddlePaddle/PP-OCRv5_mobile_det_onnx",
        remote_path: "inference.onnx",
        local_rel_path: "det.onnx",
        expected_size: 4_826_518,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "PaddlePaddle/PP-OCRv5_mobile_det_onnx",
        remote_path: "inference.yml",
        local_rel_path: "det_config.yml",
        expected_size: 903,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "PaddlePaddle/PP-OCRv5_mobile_rec_onnx",
        remote_path: "inference.onnx",
        local_rel_path: "rec.onnx",
        expected_size: 16_534_782,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "PaddlePaddle/PP-OCRv5_mobile_rec_onnx",
        remote_path: "inference.yml",
        local_rel_path: "rec_config.yml",
        expected_size: 148_345,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "monkt/paddleocr-onnx",
        remote_path: "languages/chinese/dict.txt",
        local_rel_path: "dict.txt",
        expected_size: 74_012,
        fallback_url: None,
    },
];

pub const U2NETP_PACK_FILES: &[PackFileSpec] = &[
    PackFileSpec {
        repo: "BritishWerewolf/U-2-Netp",
        remote_path: "onnx/model.onnx",
        local_rel_path: "u2netp.onnx",
        expected_size: 4_574_861,
        fallback_url: Some(
            "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx",
        ),
    },
    PackFileSpec {
        repo: "BritishWerewolf/U-2-Netp",
        remote_path: "config.json",
        local_rel_path: "config.json",
        expected_size: 388,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "BritishWerewolf/U-2-Netp",
        remote_path: "preprocessor_config.json",
        local_rel_path: "preprocessor_config.json",
        expected_size: 438,
        fallback_url: None,
    },
];

pub const DEPTH_ANYTHING_V2_SMALL_PACK_FILES: &[PackFileSpec] = &[
    PackFileSpec {
        repo: "onnx-community/depth-anything-v2-small",
        remote_path: "onnx/model.onnx",
        local_rel_path: "onnx/model.onnx",
        expected_size: 99_060_839,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "onnx-community/depth-anything-v2-small",
        remote_path: "config.json",
        local_rel_path: "config.json",
        expected_size: 38,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "onnx-community/depth-anything-v2-small",
        remote_path: "preprocessor_config.json",
        local_rel_path: "preprocessor_config.json",
        expected_size: 461,
        fallback_url: None,
    },
];

pub const FLUX2_KLEIN_4B_PACK_FILES: &[PackFileSpec] = &[
    PackFileSpec {
        repo: "unsloth/FLUX.2-klein-4B-GGUF",
        remote_path: "flux-2-klein-4b-Q4_K_M.gguf",
        local_rel_path: "flux-2-klein-4b-Q4_K_M.gguf",
        expected_size: 2_604_311_104,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "unsloth/Qwen3-4B-Instruct-2507-GGUF",
        remote_path: "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
        local_rel_path: "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
        expected_size: 2_497_281_120,
        fallback_url: None,
    },
    PackFileSpec {
        repo: "Comfy-Org/flux2-dev",
        remote_path: "split_files/vae/flux2-vae.safetensors",
        local_rel_path: "flux2-vae.safetensors",
        expected_size: 336_213_556,
        fallback_url: None,
    },
];

pub fn pinned_pack_files_for(item_id: &str) -> Option<&'static [PackFileSpec]> {
    let canonical = find_catalog_item(item_id).map(|c| c.id).unwrap_or(item_id);
    match canonical {
        "qwen3-asr-0.6b-int8" => Some(QWEN3_ASR_PACK_FILES),
        "pp-ocrv5-mobile" => Some(PP_OCRV5_MOBILE_PACK_FILES),
        "u2netp" => Some(U2NETP_PACK_FILES),
        "depth-anything-v2-small" => Some(DEPTH_ANYTHING_V2_SMALL_PACK_FILES),
        "flux2-klein-4b" => Some(FLUX2_KLEIN_4B_PACK_FILES),
        _ => None,
    }
}

pub fn sherpa_stt_runtime_archive_spec() -> Result<(&'static str, u64), String> {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        return Ok(("sherpa-onnx-v2.0.4-osx-arm64-shared-no-tts.tar.bz2", 30_081_908));
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        return Ok((
            "sherpa-onnx-v2.0.4-osx-universal2-shared-no-tts.tar.bz2",
            63_946_322,
        ));
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        return Ok(("sherpa-onnx-v2.0.4-linux-x64-shared-no-tts.tar.bz2", 41_877_951));
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        return Ok((
            "sherpa-onnx-v2.0.4-win-x64-shared-MT-Release-no-tts.tar.bz2",
            32_427_158,
        ));
    }
    #[cfg(not(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "x86_64"),
    )))]
    {
        Err("当前系统架构暂不支持预编译 sherpa-onnx 运行时".to_string())
    }
}

pub const CATALOG: &[CatalogItem] = &[
    CatalogItem {
        id: "qwen3.5:4b",
        name: "Qwen3.5 4B Q4",
        category: "llm",
        category_label: "中文对话、纪要与设计问题",
        provider: "ollama",
        ollama_model: "qwen3.5:4b",
        repo: "",
        local_subdir: "",
        description: "基础包，沿用 Ollama 实测构建。兼容的视觉构建也可用于读图（安装包不内置，首次使用提示下载）",
        size_label: "3.39 GB",
        estimated_bytes: 3_640_000_000,
        recommended: true,
        install_tier: "default",
        install_tier_label: "基础包（提示安装）",
    },
    CatalogItem {
        id: "qwen3-embedding:0.6b",
        name: "Qwen3-Embedding 0.6B Q8",
        category: "embedding",
        category_label: "中英语义检索及引文定位",
        provider: "ollama",
        ollama_model: "qwen3-embedding:0.6b",
        repo: "",
        local_subdir: "",
        description: "基础包，语义与关键词联合召回（安装包不内置，首次使用提示下载）",
        size_label: "639.15 MB",
        estimated_bytes: 670_200_000,
        recommended: true,
        install_tier: "default",
        install_tier_label: "基础包（提示安装）",
    },
    CatalogItem {
        id: "qwen3-asr-0.6b-int8",
        name: "Qwen3-ASR 0.6B INT8",
        category: "stt",
        category_label: "录后复转",
        provider: "sensevoice-pack",
        ollama_model: "",
        repo: "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        local_subdir: "qwen3-asr-0.6b-int8",
        description: "中文增强，sherpa-onnx 压缩包。复转结果与原音可对照",
        size_label: "969.98 MB",
        estimated_bytes: 1_017_097_255,
        recommended: true,
        install_tier: "recommended",
        install_tier_label: "中文增强",
    },
    CatalogItem {
        id: "pp-ocrv5-mobile",
        name: "PP-OCRv5 mobile",
        category: "ocr",
        category_label: "扫描件与便利贴入库",
        provider: "hf-repo",
        ollama_model: "",
        repo: "PaddlePaddle/PP-OCRv5_mobile_det_onnx",
        local_subdir: "pp-ocrv5-mobile",
        description: "中文增强，包含检测、识别及配置。保留页码和文字位置",
        size_label: "21.58 MB",
        estimated_bytes: 21_584_560,
        recommended: true,
        install_tier: "recommended",
        install_tier_label: "中文增强",
    },
    CatalogItem {
        id: "u2netp",
        name: "U²-NetP",
        category: "vision",
        category_label: "一键去背景",
        provider: "hf-repo",
        ollama_model: "",
        repo: "BritishWerewolf/U-2-Netp",
        local_subdir: "u2netp",
        description: "ONNX Runtime，保留原图和可撤销掩膜",
        size_label: "4.58 MB",
        estimated_bytes: 4_575_687,
        recommended: true,
        install_tier: "recommended",
        install_tier_label: "图像增强",
    },
    CatalogItem {
        id: "flux2-klein-4b",
        name: "FLUX.2 Klein 4B Q4",
        category: "image",
        category_label: "手绘分镜及参考图修改",
        provider: "flux2-klein-pack",
        ollama_model: "",
        repo: "unsloth/FLUX.2-klein-4B-GGUF",
        local_subdir: "flux2-klein-4b",
        description: "按设备选装，包含扩散模型、文本编码器和解码器",
        size_label: "5.06 GB",
        estimated_bytes: 5_437_805_780,
        recommended: false,
        install_tier: "optional",
        install_tier_label: "按设备选装",
    },
    CatalogItem {
        id: "qwen3-tts-0.6b-customvoice",
        name: "Qwen3-TTS 0.6B CustomVoice",
        category: "tts",
        category_label: "中文朗读与原型配音",
        provider: "qwen3-tts-pack",
        ollama_model: "",
        repo: "sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF",
        local_subdir: "qwen3-tts-0.6b-customvoice",
        description: "按需下载，包含主模型和语音 tokenizer",
        size_label: "880.69 MB",
        estimated_bytes: 880_686_079,
        recommended: false,
        install_tier: "optional",
        install_tier_label: "按需下载",
    },
    CatalogItem {
        id: "depth-anything-v2-small",
        name: "Depth Anything V2 Small",
        category: "vision",
        category_label: "单图空间分层草图",
        provider: "hf-repo",
        ollama_model: "",
        repo: "onnx-community/depth-anything-v2-small",
        local_subdir: "depth-anything-v2-small",
        description: "按需下载，推断相对深度，分层结果由用户调整",
        size_label: "99.06 MB",
        estimated_bytes: 99_061_338,
        recommended: false,
        install_tier: "optional",
        install_tier_label: "按需下载",
    },
];

#[derive(Debug, Clone, Deserialize)]
pub struct ModelPullProgress {
    pub model: String,
    pub status: String, // "idle" | "downloading" | "paused" | "installed" | "cancelled" | "not_running" | "error"
    pub message: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u64,
    pub speed_bps: u64,
    pub resumable: bool,
    pub error: Option<String>,
    #[serde(rename = "errorCode", default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(
        rename = "availableDiskBytes",
        alias = "availableBytes",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub available_disk_bytes: Option<u64>,
    #[serde(
        rename = "requiredDiskBytes",
        alias = "requiredBytes",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub required_disk_bytes: Option<u64>,
    #[serde(
        rename = "shortfallBytes",
        alias = "shortfallDiskBytes",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub shortfall_bytes: Option<u64>,
    pub updated_at: u64,
}

impl ModelPullProgress {
    pub fn effective_shortfall_bytes(&self) -> Option<u64> {
        self.shortfall_bytes.or_else(|| {
            match (self.required_disk_bytes, self.available_disk_bytes) {
                (Some(req), Some(avail)) => Some(req.saturating_sub(avail)),
                _ => None,
            }
        })
    }
}

impl Serialize for ModelPullProgress {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        use serde::ser::SerializeStruct;
        let shortfall = self.effective_shortfall_bytes();
        let extra = usize::from(self.error_code.is_some())
            + if self.available_disk_bytes.is_some() { 2 } else { 0 }
            + if self.required_disk_bytes.is_some() { 2 } else { 0 }
            + if shortfall.is_some() { 2 } else { 0 };
        let mut s = serializer.serialize_struct("ModelPullProgress", 14 + extra)?;
        s.serialize_field("model", &self.model)?;
        s.serialize_field("status", &self.status)?;
        s.serialize_field("message", &self.message)?;
        s.serialize_field("downloaded_bytes", &self.downloaded_bytes)?;
        s.serialize_field("downloadedBytes", &self.downloaded_bytes)?;
        s.serialize_field("completedBytes", &self.downloaded_bytes)?;
        s.serialize_field("total_bytes", &self.total_bytes)?;
        s.serialize_field("totalBytes", &self.total_bytes)?;
        s.serialize_field("percent", &self.percent)?;
        s.serialize_field("speed_bps", &self.speed_bps)?;
        s.serialize_field("speedBps", &self.speed_bps)?;
        s.serialize_field("resumable", &self.resumable)?;
        s.serialize_field("error", &self.error)?;
        if let Some(ref code) = self.error_code {
            s.serialize_field("errorCode", code)?;
        }
        if let Some(avail) = self.available_disk_bytes {
            s.serialize_field("availableDiskBytes", &avail)?;
            s.serialize_field("availableBytes", &avail)?;
        }
        if let Some(req) = self.required_disk_bytes {
            s.serialize_field("requiredDiskBytes", &req)?;
            s.serialize_field("requiredBytes", &req)?;
        }
        if let Some(sf) = shortfall {
            s.serialize_field("shortfallBytes", &sf)?;
            s.serialize_field("shortfallDiskBytes", &sf)?;
        }
        s.serialize_field("updated_at", &self.updated_at)?;
        s.end()
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn find_catalog_item(id: &str) -> Option<&'static CatalogItem> {
    let trimmed = id.trim();
    let stripped = trimmed.strip_prefix("ollama:").unwrap_or(trimmed);
    let normalized = match stripped {
        "sensevoice-small-int8" | "qwen3-asr:0.6b" => "qwen3-asr-0.6b-int8",
        "qwen3-tts-q5-k" | "qwen3-tts:0.6b" => "qwen3-tts-0.6b-customvoice",
        "flux-2-klein-4b" => "flux2-klein-4b",
        other => other,
    };
    CATALOG.iter().find(|c| {
        c.id == trimmed
            || c.id == normalized
            || (!c.ollama_model.is_empty() && c.ollama_model == normalized)
    })
}

/// Resolves `raw_id` to its canonical `CATALOG` `item.id` when known (handling
/// leading/trailing whitespace, `ollama:` prefixes, and legacy catalog aliases);
/// falls back to the trimmed identifier for custom/non-catalog Ollama models.
pub fn canonical_model_key(raw_id: &str) -> String {
    let trimmed = raw_id.trim();
    if let Some(item) = find_catalog_item(trimmed) {
        item.id.to_string()
    } else {
        trimmed.to_string()
    }
}

/// Returns `(name_en, category_label_en, description_en, install_tier_label_en)`
/// for each of the 8 multimodal models in `CATALOG`.
pub fn catalog_english_meta(
    item_id: &str,
) -> (&'static str, &'static str, &'static str, &'static str) {
    let canonical = find_catalog_item(item_id).map(|c| c.id).unwrap_or(item_id);
    match canonical {
        "qwen3.5:4b" => (
            "Qwen3.5 4B Q4",
            "Chat, Meeting Notes & Design Q&A",
            "Base pack powered by local Ollama; compatible vision builds also support image reading (not bundled in installer, prompted on first use).",
            "Base Pack (Prompted)",
        ),
        "qwen3-embedding:0.6b" => (
            "Qwen3-Embedding 0.6B Q8",
            "Bilingual Semantic Search & Citations",
            "Base pack for hybrid semantic and keyword retrieval (not bundled in installer, prompted on first use).",
            "Base Pack (Prompted)",
        ),
        "qwen3-asr-0.6b-int8" => (
            "Qwen3-ASR 0.6B INT8",
            "Offline Speech-to-Text",
            "Speech enhancement pack via sherpa-onnx with audio-aligned offline transcription.",
            "Speech Enhancement",
        ),
        "pp-ocrv5-mobile" => (
            "PP-OCRv5 mobile",
            "Document & Sticky Note OCR",
            "OCR enhancement pack with text detection, recognition, and page bounding boxes.",
            "OCR Enhancement",
        ),
        "u2netp" => (
            "U²-NetP",
            "One-Click Background Removal",
            "ONNX Runtime cutout model preserving original image and reversible mask.",
            "Vision Enhancement",
        ),
        "flux2-klein-4b" => (
            "FLUX.2 Klein 4B Q4",
            "Storyboard Sketch & Image Editing",
            "Optional by device capability; includes diffusion backbone, text encoder, and VAE decoder.",
            "Optional by Device",
        ),
        "qwen3-tts-0.6b-customvoice" => (
            "Qwen3-TTS 0.6B CustomVoice",
            "Neural Speech Synthesis & Voiceover",
            "On-demand neural TTS pack including backbone weights and speech tokenizer.",
            "On-Demand",
        ),
        "depth-anything-v2-small" => (
            "Depth Anything V2 Small",
            "Single-Image Spatial Depth Layering",
            "On-demand monocular relative depth estimation with user-adjustable spatial layers.",
            "On-Demand",
        ),
        _ => (
            "Local AI Model",
            "Local Capability",
            "On-device AI model pack.",
            "Optional",
        ),
    }
}

pub fn localize_pull_status_message_en(msg: &str) -> Option<&'static str> {
    match msg {
        "已安装就绪" => Some("Installed & Ready"),
        "已暂停 · 支持断点续传" => Some("Paused · Resumable"),
        "已检测到已下载模型，免重复下载" => Some("Installed & Ready (detected on disk)"),
        "已取消下载" => Some("Download cancelled"),
        "无法连接本机 Ollama 服务" => Some("Cannot connect to local Ollama service"),
        "下载连接中断，可点击断点续传继续" => {
            Some("Download interrupted · Click Resume to continue")
        }
        _ => None,
    }
}

/// Localizes `name`, `categoryLabel`, `description`, `installTierLabel`, and
/// `currentFile` status text in-place when `is_en == true`, while leaving the
/// slice completely unchanged when `is_en == false`.
pub fn localize_catalog_status_for_locale(items: &mut [Value], is_en: bool) {
    if !is_en {
        return;
    }
    for item in items.iter_mut() {
        let Some(obj) = item.as_object_mut() else {
            continue;
        };
        let id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let (fb_name, fb_cat, fb_desc, fb_tier) = catalog_english_meta(&id);
        let name_en = obj
            .get("nameEn")
            .and_then(|v| v.as_str())
            .unwrap_or(fb_name)
            .to_string();
        let cat_en = obj
            .get("categoryLabelEn")
            .and_then(|v| v.as_str())
            .unwrap_or(fb_cat)
            .to_string();
        let desc_en = obj
            .get("descriptionEn")
            .and_then(|v| v.as_str())
            .unwrap_or(fb_desc)
            .to_string();
        let tier_en = obj
            .get("installTierLabelEn")
            .and_then(|v| v.as_str())
            .unwrap_or(fb_tier)
            .to_string();
        obj.insert("name".to_string(), json!(name_en));
        obj.insert("categoryLabel".to_string(), json!(cat_en));
        obj.insert("description".to_string(), json!(desc_en));
        obj.insert("installTierLabel".to_string(), json!(tier_en));
        if let Some(cur_en) = obj
            .get("currentFile")
            .and_then(|v| v.as_str())
            .and_then(localize_pull_status_message_en)
        {
            obj.insert("currentFile".to_string(), json!(cur_en));
        }
    }
}

pub fn detect_hardware_json() -> Value {
    let arch = std::env::consts::ARCH.to_string();
    let os = std::env::consts::OS.to_string();
    let is_apple_silicon = cfg!(target_os = "macos") && arch == "aarch64";

    #[cfg(target_os = "macos")]
    let (chip, ram_gb) = {
        let chip_str = std::process::Command::new("sysctl")
            .args(["-n", "machdep.cpu.brand_string"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Apple Silicon ({})", arch));
        let mem_bytes: u64 = std::process::Command::new("sysctl")
            .args(["-n", "hw.memsize"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(16 * 1024 * 1024 * 1024);
        let gb = ((mem_bytes as f64) / (1024.0 * 1024.0 * 1024.0)).round() as u64;
        (chip_str, gb)
    };

    #[cfg(target_os = "windows")]
    let (chip, ram_gb) = {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        static CACHED_WIN_RAM_BYTES: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
        let chip_str = std::env::var("PROCESSOR_IDENTIFIER")
            .unwrap_or_else(|_| format!("Windows CPU ({})", arch));
        let mem_bytes = *CACHED_WIN_RAM_BYTES.get_or_init(|| {
            std::process::Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .ok()
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(16 * 1024 * 1024 * 1024)
        });
        let gb = ((mem_bytes as f64) / (1024.0 * 1024.0 * 1024.0)).round() as u64;
        (chip_str, gb)
    };

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let (chip, ram_gb) = (format!("{} ({})", os, arch), 16u64);

    let (tier, primary_model, primary_size, primary_reason_zh, primary_reason_en) = if ram_gb >= 32 {
        (
            "high",
            "qwen3.5:4b",
            "3.39 GB",
            "基础包，沿用 Ollama 实测构建。兼容的视觉构建也可用于读图（32GB+ 内存亦可按设备选装 FLUX.2）",
            "Base pack: Qwen3.5 4B Q4 via Ollama (32GB+ RAM can also enable FLUX.2)",
        )
    } else if ram_gb >= 16 {
        (
            "standard",
            "qwen3.5:4b",
            "3.39 GB",
            "基础包，沿用 Ollama 实测构建。兼容的视觉构建也可用于读图",
            "Base pack: Qwen3.5 4B Q4 via Ollama with vision support",
        )
    } else {
        (
            "light",
            "qwen3.5:4b",
            "3.39 GB",
            "基础包，沿用 Ollama 实测构建（安装包不内置，首次使用提示下载）",
            "Base pack: Qwen3.5 4B Q4 via Ollama (prompted on first use)",
        )
    };

    json!({
        "os": os,
        "arch": arch,
        "isAppleSilicon": is_apple_silicon,
        "chip": chip,
        "ram_gb": ram_gb,
        "tier": tier,
        "recommendedModelId": primary_model,
        "recommendedVoiceModelId": "qwen3-tts-0.6b-customvoice",
        "recommendedSttModelId": "qwen3-asr-0.6b-int8",
        "recommendedImageModelId": "flux2-klein-4b",
        "recommended_models": [
            {
                "id": primary_model,
                "role": "chat",
                "required": true,
                "size": primary_size,
                "reason_zh": primary_reason_zh,
                "reason_en": primary_reason_en
            },
            {
                "id": "qwen3-embedding:0.6b",
                "role": "embedding",
                "required": true,
                "size": "639.15 MB",
                "reason_zh": "基础包，语义与关键词联合召回",
                "reason_en": "Base pack: bilingual semantic + keyword retrieval"
            },
            {
                "id": "qwen3-asr-0.6b-int8",
                "role": "stt",
                "required": false,
                "size": "969.98 MB",
                "reason_zh": "中文增强，sherpa-onnx 压缩包。复转结果与原音可对照",
                "reason_en": "Chinese enhancement: Qwen3-ASR 0.6B INT8 via sherpa-onnx"
            },
            {
                "id": "pp-ocrv5-mobile",
                "role": "ocr",
                "required": false,
                "size": "21.58 MB",
                "reason_zh": "中文增强，包含检测、识别及配置。保留页码和文字位置",
                "reason_en": "Chinese enhancement: PP-OCRv5 mobile detection & recognition"
            },
            {
                "id": "u2netp",
                "role": "vision",
                "required": false,
                "size": "4.58 MB",
                "reason_zh": "ONNX Runtime，保留原图和可撤销掩膜",
                "reason_en": "One-click background removal via ONNX Runtime"
            },
            {
                "id": "flux2-klein-4b",
                "role": "image",
                "required": false,
                "size": "5.06 GB",
                "reason_zh": "按设备选装，包含扩散模型、文本编码器和解码器",
                "reason_en": "Optional by device: FLUX.2 Klein 4B Q4 storyboard & editing"
            },
            {
                "id": "qwen3-tts-0.6b-customvoice",
                "role": "tts",
                "required": false,
                "size": "880.69 MB",
                "reason_zh": "按需下载，包含主模型和语音 tokenizer",
                "reason_en": "On-demand: Qwen3-TTS 0.6B CustomVoice"
            },
            {
                "id": "depth-anything-v2-small",
                "role": "vision",
                "required": false,
                "size": "99.06 MB",
                "reason_zh": "按需下载，推断相对深度，分层结果由用户调整",
                "reason_en": "On-demand: Depth Anything V2 Small spatial layering"
            }
        ]
    })
}

/// Inspects a model pack directory on disk: returns `(total_bytes_on_disk, has_part_file, has_complete_marker)`.
/// Uses `symlink_metadata` exclusively so symlinks are never followed during traversal.
pub fn dir_bytes_and_parts(dir: &Path) -> (u64, bool, bool) {
    let mut total = 0u64;
    let mut has_part = false;
    let complete = fs::symlink_metadata(dir.join(".complete.json"))
        .map(|m| !m.file_type().is_symlink() && m.is_file())
        .unwrap_or(false);
    fn walk(p: &Path, total: &mut u64, has_part: &mut bool) {
        if let Ok(entries) = fs::read_dir(p) {
            for e in entries.flatten() {
                let ep = e.path();
                if let Ok(meta) = fs::symlink_metadata(&ep) {
                    if meta.file_type().is_symlink() {
                        continue;
                    }
                    if meta.is_dir() {
                        walk(&ep, total, has_part);
                    } else if meta.is_file() {
                        *total += meta.len();
                        if ep.extension().and_then(|x| x.to_str()) == Some("part") {
                            *has_part = true;
                        }
                    }
                }
            }
        }
    }
    if let Ok(meta) = fs::symlink_metadata(dir) {
        if !meta.file_type().is_symlink() && meta.is_dir() {
            walk(dir, &mut total, &mut has_part);
        }
    }
    (total, has_part, complete)
}

pub fn legacy_subdirs_for(item_id: &str) -> &'static [&'static str] {
    match item_id {
        "qwen3-asr-0.6b-int8" | "sensevoice-small-int8" => &["sensevoice-small-int8", "stt-runtime"],
        "qwen3-tts-0.6b-customvoice" | "qwen3-tts-q5-k" => &["qwen3-tts-q5-k"],
        "pp-ocrv5-mobile" => &["pp-ocrv5", "paddleocr-onnx"],
        "u2netp" => &["u2netp-onnx"],
        "depth-anything-v2-small" => &["depth-anything-v2"],
        "flux2-klein-4b" | "flux-2-klein-4b" => &["flux-2-klein-4b"],
        _ => &[],
    }
}

pub fn ollama_model_matches(installed_name: &str, item: &CatalogItem) -> bool {
    let norm = |s: &str| {
        let t = s.trim().to_ascii_lowercase();
        t.strip_suffix(":latest").unwrap_or(&t).to_string()
    };
    let inst = norm(installed_name);
    let target = norm(item.ollama_model);
    if !target.is_empty() && inst == target {
        return true;
    }
    if item.id == "qwen3.5:4b" && inst == "qwen3.5:4b-mlx" {
        return true;
    }
    item.id == "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M" && inst == "qwen3.5:9b"
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PpOcrv5ResolvedFiles {
    pub det_onnx: PathBuf,
    pub rec_onnx: PathBuf,
    pub dict_txt: PathBuf,
}

pub fn resolve_pp_ocrv5_model_files(dir: &Path) -> Option<PpOcrv5ResolvedFiles> {
    if !dir.is_dir() {
        return None;
    }
    // 1. Check flat layout (`det.onnx`, `rec.onnx`, `dict.txt`) first.
    let flat_det = dir.join("det.onnx");
    let flat_rec = dir.join("rec.onnx");
    let flat_dict = dir.join("dict.txt");
    if flat_det.is_file() && flat_rec.is_file() && flat_dict.is_file() {
        return Some(PpOcrv5ResolvedFiles {
            det_onnx: flat_det,
            rec_onnx: flat_rec,
            dict_txt: flat_dict,
        });
    }

    // 2. Check nested `monkt/paddleocr-onnx` layout (`detection/v5/det.onnx` or `detection/v3/det.onnx`
    //    + `languages/chinese/{rec.onnx,dict.txt}`), falling back to mixed flat/nested candidates.
    let det_onnx = [
        flat_det,
        dir.join("detection").join("v5").join("det.onnx"),
        dir.join("detection").join("v3").join("det.onnx"),
    ]
    .into_iter()
    .find(|p| p.is_file())?;
    let rec_onnx = [
        flat_rec,
        dir.join("languages").join("chinese").join("rec.onnx"),
    ]
    .into_iter()
    .find(|p| p.is_file())?;
    let dict_txt = [
        flat_dict,
        dir.join("languages").join("chinese").join("dict.txt"),
    ]
    .into_iter()
    .find(|p| p.is_file())?;

    Some(PpOcrv5ResolvedFiles {
        det_onnx,
        rec_onnx,
        dict_txt,
    })
}

fn dir_has_non_empty_onnx_file(dir: &Path) -> bool {
    fn walk(p: &Path) -> bool {
        let Ok(entries) = fs::read_dir(p) else {
            return false;
        };
        for e in entries.flatten() {
            let ep = e.path();
            let Ok(meta) = fs::symlink_metadata(&ep) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                if walk(&ep) {
                    return true;
                }
            } else if meta.is_file()
                && meta.len() > 0
                && ep
                    .extension()
                    .and_then(|x| x.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("onnx"))
            {
                return true;
            }
        }
        false
    }
    fs::symlink_metadata(dir)
        .map(|m| !m.file_type().is_symlink() && m.is_dir() && walk(dir))
        .unwrap_or(false)
}

fn has_qwen3_asr_weights(dir: &Path) -> bool {
    [dir.to_path_buf(), dir.join("qwen3-asr")]
        .iter()
        .any(|base| {
            base.join("conv_frontend.onnx").is_file()
                && base.join("encoder.int8.onnx").is_file()
                && base.join("decoder.int8.onnx").is_file()
                && base.join("tokenizer").join("vocab.json").is_file()
        })
}

fn has_legacy_sensevoice_weights(dir: &Path) -> bool {
    (dir.join("model.int8.onnx").is_file() && dir.join("tokens.txt").is_file())
        || (dir.join("sensevoice").join("model.int8.onnx").is_file()
            && dir.join("sensevoice").join("tokens.txt").is_file())
}

pub fn is_model_dir_ready(item: &CatalogItem, dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let (bytes, has_part, complete) = dir_bytes_and_parts(dir);
    if has_part {
        return false;
    }
    match item.id {
        "qwen3-asr-0.6b-int8" | "sensevoice-small-int8" => {
            voice::find_sensevoice_binary_in_dir(dir).is_some()
                && (has_qwen3_asr_weights(dir) || has_legacy_sensevoice_weights(dir))
        }
        "qwen3-tts-0.6b-customvoice" | "qwen3-tts-q5-k" => {
            let bin_name = if cfg!(windows) { "speech.exe" } else { "speech" };
            let has_bin =
                dir.join(bin_name).is_file() || dir.join("bin").join(bin_name).is_file();
            let model = dir.join("model.gguf");
            has_bin
                && model.is_file()
                && fs::metadata(&model).map(|m| m.len()).unwrap_or(0) >= 100 * 1024 * 1024
        }
        "pp-ocrv5-mobile" => {
            resolve_pp_ocrv5_model_files(dir).is_some()
                || (complete && dir_has_non_empty_onnx_file(dir))
        }
        _ => complete && bytes > 0,
    }
}

pub fn resolve_existing_model_dir_in_roots(
    item: &CatalogItem,
    primary_models_dir: &Path,
    extra_roots: &[PathBuf],
) -> Option<PathBuf> {
    if item.provider == "ollama" || item.local_subdir.is_empty() {
        return None;
    }
    let subdirs: Vec<&str> = std::iter::once(item.local_subdir)
        .chain(legacy_subdirs_for(item.id).iter().copied())
        .collect();
    for root in std::iter::once(primary_models_dir).chain(extra_roots.iter().map(|p| p.as_path())) {
        for sub in &subdirs {
            let candidate = root.join(sub);
            if is_model_dir_ready(item, &candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn build_catalog_status(
    installed_ollama: &[String],
    pulls: &HashMap<String, ModelPullProgress>,
    root_dir: &Path,
    models_dir: &Path,
    hw: &Value,
) -> Vec<Value> {
    let extra_roots = crate::config::legacy_models_search_dirs(models_dir);
    build_catalog_status_with_roots(installed_ollama, pulls, root_dir, models_dir, &extra_roots, hw)
}

pub fn build_catalog_status_with_roots(
    installed_ollama: &[String],
    pulls: &HashMap<String, ModelPullProgress>,
    root_dir: &Path,
    models_dir: &Path,
    extra_roots: &[PathBuf],
    hw: &Value,
) -> Vec<Value> {
    let is_apple_silicon = cfg!(target_os = "macos") && std::env::consts::ARCH == "aarch64";
    let sensevoice_ready = voice::find_sensevoice_runtime(root_dir, models_dir).is_some();
    let qwen_tts_ready = voice::find_qwen_runtime(root_dir, models_dir).is_some();
    let sdcpp_cli_path = find_sdcpp_cli_binary(root_dir);

    let hw_rec_llm = hw
        .get("recommendedModelId")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let hw_rec_voice = hw
        .get("recommendedVoiceModelId")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let hw_rec_stt = hw
        .get("recommendedSttModelId")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let hw_rec_img = hw
        .get("recommendedImageModelId")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    CATALOG
        .iter()
        .filter(|item| {
            if item.id == "qwen3.5:4b-mlx" && !is_apple_silicon {
                return false;
            }
            true
        })
        .map(|item| {
            let pull_opt = pulls.get(item.id);
            let mut installed = false;
            let mut resumable = pull_opt.map(|p| p.resumable).unwrap_or(false);
            let mut local_path = String::new();
            let mut downloaded = pull_opt.map(|p| p.downloaded_bytes).unwrap_or(0);
            let mut total = pull_opt
                .map(|p| if p.total_bytes > 0 { p.total_bytes } else { item.estimated_bytes })
                .unwrap_or(item.estimated_bytes);
            let mut status = pull_opt
                .map(|p| p.status.clone())
                .unwrap_or_else(|| "idle".to_string());
            let mut percent_f64 = pull_opt.map(|p| p.percent as f64).unwrap_or(0.0);

            if item.provider == "ollama" {
                installed = installed_ollama.iter().any(|n| ollama_model_matches(n, item));
                if installed && status != "downloading" {
                    status = "installed".to_string();
                    downloaded = total;
                    percent_f64 = 100.0;
                    resumable = false;
                }
            } else {
                let primary_dir = models_dir.join(item.local_subdir);
                let discovered_dir = resolve_existing_model_dir_in_roots(item, models_dir, extra_roots);
                let active_dir = discovered_dir.as_deref().unwrap_or(&primary_dir);
                local_path = active_dir.to_string_lossy().to_string();
                let (disk_bytes, has_part, _complete) = dir_bytes_and_parts(active_dir);

                let is_item_installed = discovered_dir.is_some()
                    || match item.id {
                        "qwen3-asr-0.6b-int8" | "sensevoice-small-int8" => sensevoice_ready,
                        "qwen3-tts-0.6b-customvoice" | "qwen3-tts-q5-k" => qwen_tts_ready,
                        _ => false,
                    };

                if is_item_installed {
                    installed = true;
                    status = "installed".to_string();
                    downloaded = disk_bytes.max(total);
                    total = downloaded.max(total);
                    percent_f64 = 100.0;
                    resumable = false;
                } else if status != "downloading" && (has_part || disk_bytes > 0) {
                    resumable = true;
                    downloaded = downloaded.max(disk_bytes);
                    if status == "idle" {
                        status = "paused".to_string();
                    }
                    if total > 0 {
                        percent_f64 = ((downloaded as f64 / total as f64) * 100.0).min(99.0);
                    }
                } else if status == "installed" && !is_item_installed {
                    status = "idle".to_string();
                }
            }

            if percent_f64 == 0.0 && total > 0 && downloaded > 0 {
                percent_f64 = ((downloaded as f64 / total as f64) * 100.0).min(100.0);
            }

            let (name_en, category_label_en, description_en, install_tier_label_en) =
                catalog_english_meta(item.id);
            let mut item_json = json!({
                "id": item.id,
                "name": item.name,
                "nameEn": name_en,
                "category": item.category,
                "categoryLabel": item.category_label,
                "categoryLabelEn": category_label_en,
                "provider": item.provider,
                "ollamaModel": item.ollama_model,
                "repo": item.repo,
                "localSubdir": item.local_subdir,
                "description": item.description,
                "descriptionEn": description_en,
                "sizeLabel": item.size_label,
                "recommended": item.recommended,
                "installTier": item.install_tier,
                "installTierLabel": item.install_tier_label,
                "installTierLabelEn": install_tier_label_en,
                "hardwareRecommended": item.id == hw_rec_llm || item.id == hw_rec_voice || item.id == hw_rec_stt || item.id == hw_rec_img,
                "installed": installed,
                "status": status,
                "downloadedBytes": downloaded,
                "completedBytes": downloaded,
                "totalBytes": total,
                "percent": (percent_f64 * 10.0).round() / 10.0,
                "speedBps": pull_opt.map(|p| p.speed_bps).unwrap_or(0),
                "currentFile": pull_opt.map(|p| p.message.as_str()).unwrap_or(""),
                "resumable": resumable || status == "paused",
                "localPath": local_path,
                "error": pull_opt.and_then(|p| p.error.clone()),
            });
            if let (Some(p), Some(obj)) = (pull_opt, item_json.as_object_mut()) {
                if let Some(ref code) = p.error_code {
                    obj.insert("errorCode".to_string(), json!(code));
                }
                if let Some(avail) = p.available_disk_bytes {
                    obj.insert("availableDiskBytes".to_string(), json!(avail));
                    obj.insert("availableBytes".to_string(), json!(avail));
                }
                if let Some(req) = p.required_disk_bytes {
                    obj.insert("requiredDiskBytes".to_string(), json!(req));
                    obj.insert("requiredBytes".to_string(), json!(req));
                }
                if let Some(sf) = p.effective_shortfall_bytes() {
                    obj.insert("shortfallBytes".to_string(), json!(sf));
                    obj.insert("shortfallDiskBytes".to_string(), json!(sf));
                }
            }
            if item.id == "flux2-klein-4b" {
                if let Some(obj) = item_json.as_object_mut() {
                    let runtime_ready = sdcpp_cli_path.is_some();
                    obj.insert("runtime_ready".to_string(), json!(runtime_ready));
                    obj.insert("runtimeReady".to_string(), json!(runtime_ready));
                    if let Some(ref bin_path) = sdcpp_cli_path {
                        obj.insert(
                            "runtimePath".to_string(),
                            json!(bin_path.to_string_lossy()),
                        );
                    } else {
                        let reason = "Missing stable-diffusion.cpp (sd-cli) runtime binary. Click Install sd-cli Runtime to download (~10 MB).";
                        obj.insert("runtime_missing_reason".to_string(), json!(reason));
                        obj.insert("runtimeMissingReason".to_string(), json!(reason));
                    }
                }
            }
            item_json
        })
        .collect()
}

pub fn merge_disk_resumable_pulls(
    pulls: &mut HashMap<String, ModelPullProgress>,
    models_dir: &Path,
) {
    let extra_roots = crate::config::legacy_models_search_dirs(models_dir);
    merge_disk_resumable_pulls_with_roots(pulls, models_dir, &extra_roots);
}

pub fn merge_disk_resumable_pulls_with_roots(
    pulls: &mut HashMap<String, ModelPullProgress>,
    models_dir: &Path,
    extra_roots: &[PathBuf],
) {
    for item in CATALOG {
        if item.provider == "ollama" || item.local_subdir.is_empty() {
            continue;
        }
        if pulls.contains_key(item.id) {
            continue;
        }
        if let Some(existing_dir) = resolve_existing_model_dir_in_roots(item, models_dir, extra_roots)
        {
            let (bytes, _, _) = dir_bytes_and_parts(&existing_dir);
            pulls.insert(
                item.id.to_string(),
                ModelPullProgress {
                    model: item.id.to_string(),
                    status: "installed".to_string(),
                    message: "已安装就绪".to_string(),
                    downloaded_bytes: bytes.max(item.estimated_bytes),
                    total_bytes: bytes.max(item.estimated_bytes),
                    percent: 100,
                    speed_bps: 0,
                    resumable: false,
                    error: None,
                    error_code: None,
                    available_disk_bytes: None,
                    required_disk_bytes: None,
                    shortfall_bytes: None,
                    updated_at: now_ms(),
                },
            );
            continue;
        }
        let dir = models_dir.join(item.local_subdir);
        let (bytes, has_part, _complete) = dir_bytes_and_parts(&dir);
        if has_part || bytes > 0 {
            let total = item.estimated_bytes.max(bytes);
            let pct = if total > 0 {
                ((bytes * 100) / total).min(99)
            } else {
                0
            };
            pulls.insert(
                item.id.to_string(),
                ModelPullProgress {
                    model: item.id.to_string(),
                    status: "paused".to_string(),
                    message: "已暂停 · 支持断点续传".to_string(),
                    downloaded_bytes: bytes,
                    total_bytes: total,
                    percent: pct,
                    speed_bps: 0,
                    resumable: true,
                    error: None,
                    error_code: None,
                    available_disk_bytes: None,
                    required_disk_bytes: None,
                    shortfall_bytes: None,
                    updated_at: now_ms(),
                },
            );
        }
    }
}

pub fn spawn_model_pull_task(
    model_id: String,
    mirror: Option<String>,
    ollama_base: String,
    models_dir: PathBuf,
    client: Client,
    pulls_map: Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> JoinHandle<()> {
    let clean_mirror = normalize_mirror(mirror.as_deref());
    let model_id = canonical_model_key(&model_id);
    let catalog_opt = find_catalog_item(&model_id);

    tokio::spawn(async move {
        if let Some(item) = catalog_opt {
            if item.provider != "ollama" {
                let extra_roots = crate::config::legacy_models_search_dirs(&models_dir);
                if let Some(existing_dir) =
                    resolve_existing_model_dir_in_roots(item, &models_dir, &extra_roots)
                {
                    let (bytes, _, _) = dir_bytes_and_parts(&existing_dir);
                    let total_done = bytes.max(item.estimated_bytes);
                    update_pull_progress(&pulls_map, &model_id, |st| {
                        st.status = "installed".to_string();
                        st.message = "已检测到已下载模型，免重复下载".to_string();
                        st.downloaded_bytes = total_done;
                        st.total_bytes = total_done;
                        st.percent = 100;
                        st.speed_bps = 0;
                        st.resumable = false;
                        st.error = None;
                        st.error_code = None;
                        st.available_disk_bytes = None;
                        st.required_disk_bytes = None;
                        st.shortfall_bytes = None;
                        st.updated_at = now_ms();
                    });
                    return;
                }
                let require_trusted = require_trusted_sha256_from_env();
                let res = match item.provider {
                    "sensevoice-pack" => {
                        download_sensevoice_pack_resumable(
                            &client,
                            item,
                            &models_dir,
                            &clean_mirror,
                            &model_id,
                            &pulls_map,
                            require_trusted,
                        )
                        .await
                    }
                    "qwen3-tts-pack" => {
                        download_qwen3_tts_pack_resumable(
                            &client,
                            item,
                            &models_dir,
                            &clean_mirror,
                            &model_id,
                            &pulls_map,
                            require_trusted,
                        )
                        .await
                    }
                    "flux2-klein-pack" => {
                        download_flux2_pack_resumable(
                            &client,
                            item,
                            &models_dir,
                            &clean_mirror,
                            &model_id,
                            &pulls_map,
                            require_trusted,
                        )
                        .await
                    }
                    _ => {
                        download_hf_repo_resumable(
                            &client,
                            item,
                            &models_dir,
                            &clean_mirror,
                            &model_id,
                            &pulls_map,
                            require_trusted,
                        )
                        .await
                    }
                };
                match res {
                    Ok(total_done) => {
                        update_pull_progress(&pulls_map, &model_id, |st| {
                            if st.status == "cancelled" {
                                return;
                            }
                            st.status = "installed".to_string();
                            st.message = "已安装就绪".to_string();
                            st.downloaded_bytes = total_done.max(st.downloaded_bytes);
                            st.total_bytes = total_done.max(st.total_bytes);
                            st.percent = 100;
                            st.speed_bps = 0;
                            st.resumable = false;
                            st.error = None;
                            st.error_code = None;
                            st.available_disk_bytes = None;
                            st.required_disk_bytes = None;
                            st.shortfall_bytes = None;
                            st.updated_at = now_ms();
                        });
                    }
                    Err(e) => {
                        if e.code == ERR_CANCELLED {
                            update_pull_progress(&pulls_map, &model_id, |st| {
                                st.status = "cancelled".to_string();
                                st.message = "已取消下载".to_string();
                                st.speed_bps = 0;
                                st.resumable = false;
                                st.error = None;
                                st.error_code = None;
                                st.available_disk_bytes = None;
                                st.required_disk_bytes = None;
                                st.shortfall_bytes = None;
                                st.updated_at = now_ms();
                            });
                        } else {
                            let err_str = e.to_string();
                            let err_code = e.code;
                            let avail_bytes = e.available_bytes;
                            let req_bytes = e.required_bytes;
                            let sf_bytes = e.shortfall_bytes;
                            update_pull_progress(&pulls_map, &model_id, |st| {
                                st.status = "error".to_string();
                                st.message = err_str.clone();
                                st.speed_bps = 0;
                                st.resumable = true;
                                st.error = Some(err_str);
                                st.error_code = Some(err_code);
                                st.available_disk_bytes = avail_bytes;
                                st.required_disk_bytes = req_bytes;
                                st.shortfall_bytes = sf_bytes;
                                st.updated_at = now_ms();
                            });
                        }
                    }
                }
                return;
            }
        }

        // Ollama pull path (OSS GGUF primary + local `ollama create`, fallback to `/api/pull`)
        let ollama_name = catalog_opt
            .map(|c| c.ollama_model.to_string())
            .unwrap_or_else(|| model_id.strip_prefix("ollama:").unwrap_or(&model_id).to_string());
        pull_ollama_streaming(
            &client,
            &ollama_base,
            &models_dir,
            &model_id,
            &ollama_name,
            &pulls_map,
        )
        .await;
    })
}

pub fn normalize_mirror(mirror: Option<&str>) -> String {
    if let Some(m) = mirror.map(str::trim).filter(|s| !s.is_empty()) {
        return m.trim_end_matches('/').to_string();
    }
    if let Ok(env_m) = std::env::var("WORKSPACEX_HF_MIRROR") {
        let t = env_m.trim().trim_end_matches('/');
        if !t.is_empty() {
            return t.to_string();
        }
    }
    DEFAULT_HF_MIRROR.to_string()
}

/// Computes the automatic per-file fallback URL on `https://huggingface.co` when using the
/// default `https://hf-mirror.com` mirror (returns `None` when `WORKSPACEX_HF_MIRROR` is set
/// to a non-default custom mirror or when `url` does not target `https://hf-mirror.com`).
pub fn hf_mirror_fallback_url(url: &str) -> Option<String> {
    if let Ok(env_m) = std::env::var("WORKSPACEX_HF_MIRROR") {
        let trimmed = env_m.trim().trim_end_matches('/');
        if !trimmed.is_empty() && trimmed != DEFAULT_HF_MIRROR {
            return None;
        }
    }
    url.strip_prefix("https://hf-mirror.com/")
        .map(|rest| format!("{UPSTREAM_HF_BASE}/{rest}"))
}

fn update_pull_progress<F>(
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    model_id: &str,
    f: F,
) where
    F: FnOnce(&mut ModelPullProgress),
{
    if let Ok(mut g) = pulls_map.lock() {
        let entry = g.entry(model_id.to_string()).or_insert_with(|| ModelPullProgress {
            model: model_id.to_string(),
            status: "downloading".to_string(),
            message: String::new(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            speed_bps: 0,
            resumable: true,
            error: None,
            error_code: None,
            available_disk_bytes: None,
            required_disk_bytes: None,
            shortfall_bytes: None,
            updated_at: now_ms(),
        });
        f(entry);
    }
}

pub(crate) fn resolve_ollama_models_root() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("OLLAMA_MODELS") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())?;
    Some(PathBuf::from(home).join(".ollama").join("models"))
}

/// Shared high-speed Aliyun OSS Ollama blob-mirror downloader (reuses the live
/// `files.workspacex.cn/aidt/models/ollama/models-manifest.json` blob store so
/// `qwen3.5:4b` downloads at full domestic CDN speed with zero `registry.ollama.ai` traffic).
async fn try_install_ollama_from_shared_oss_manifest(
    client: &Client,
    ollama_name: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<(), String> {
    let ollama_root = resolve_ollama_models_root().ok_or_else(|| "no_ollama_dir".to_string())?;
    let resp = client
        .get(SHARED_OSS_OLLAMA_MANIFEST_URL)
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("manifest_http_{}", resp.status().as_u16()));
    }
    let manifest: Value = resp.json().await.map_err(|e| e.to_string())?;
    let entry = manifest
        .get("models")
        .and_then(|m| m.get(ollama_name))
        .ok_or_else(|| "model_not_in_shared_manifest".to_string())?;
    let base_url = manifest
        .get("baseUrl")
        .and_then(|v| v.as_str())
        .unwrap_or("https://files.workspacex.cn/aidt/models/ollama")
        .trim_end_matches('/');
    let manifest_rel = entry
        .get("manifestPath")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let manifest_asset = entry
        .get("manifestAsset")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let blobs = entry
        .get("blobs")
        .and_then(|v| v.as_array())
        .filter(|a| !a.is_empty())
        .ok_or_else(|| "manifest_missing_blobs".to_string())?;
    if manifest_rel.is_empty() || manifest_asset.is_empty() {
        return Err("manifest_incomplete".to_string());
    }

    let total_all: u64 = entry
        .get("totalBytes")
        .and_then(|v| v.as_u64())
        .unwrap_or_else(|| {
            blobs
                .iter()
                .filter_map(|b| b.get("size").and_then(|v| v.as_u64()))
                .sum()
        });
    let blobs_dir = ollama_root.join("blobs");
    let manifest_file = ollama_root.join("manifests").join(manifest_rel);
    fs::create_dir_all(&blobs_dir).map_err(|e| e.to_string())?;
    if let Some(parent) = manifest_file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let mut completed_prefix: u64 = 0;
    for blob in blobs {
        let digest = blob.get("digest").and_then(|v| v.as_str()).unwrap_or("");
        let expected_size = blob.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        let first_part = blob
            .get("parts")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if digest.is_empty() || first_part.is_empty() {
            return Err("invalid_blob_spec".to_string());
        }
        let blob_filename = digest.replace(':', "-");
        let final_path = blobs_dir.join(&blob_filename);
        if let Ok(meta) = fs::metadata(&final_path) {
            if expected_size > 0 && meta.len() == expected_size {
                completed_prefix = completed_prefix.saturating_add(expected_size);
                update_pull_progress(pulls_map, model_id, |st| {
                    st.downloaded_bytes = completed_prefix.min(total_all);
                    st.total_bytes = total_all;
                    if total_all > 0 {
                        st.percent = ((completed_prefix * 100) / total_all).min(99);
                    }
                    st.updated_at = now_ms();
                });
                continue;
            }
        }
        let blob_url = format!("{base_url}/{}", first_part.trim_start_matches('/'));
        let opts = DownloadFileOptions {
            expected_sha256: None,
            required_bytes: if expected_size > 0 { Some(expected_size) } else { None },
            expected_size_bytes: if expected_size > 0 { Some(expected_size) } else { None },
            require_trusted_sha256: false,
            allowed_root_dir: Some(ollama_root.clone()),
            verify_existing_only: false,
        };
        let verified = download_file_resumable_hardened(
            client,
            &blob_url,
            &final_path,
            &blob_filename,
            model_id,
            completed_prefix,
            total_all,
            pulls_map,
            &opts,
        )
        .await
        .map_err(|e| format!("{}: {}", e.code, e.message))?;
        completed_prefix = completed_prefix.saturating_add(verified.bytes_written);
    }

    let manifest_url = format!("{base_url}/{}", manifest_asset.trim_start_matches('/'));
    let m_resp = client
        .get(&manifest_url)
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !m_resp.status().is_success() {
        return Err(format!("manifest_asset_http_{}", m_resp.status().as_u16()));
    }
    let m_bytes = m_resp.bytes().await.map_err(|e| e.to_string())?;
    fs::write(&manifest_file, &m_bytes).map_err(|e| e.to_string())?;
    Ok(())
}

async fn try_install_ollama_model_from_oss(
    client: &Client,
    ollama_base: &str,
    models_dir: &Path,
    model_id: &str,
    ollama_name: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<(), String> {
    let Some((slug, oss_url)) = oss_ollama_gguf_spec(ollama_name) else {
        return Err("no_oss_spec".to_string());
    };
    let target_dir = models_dir.join("ollama-gguf").join(slug);
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
    let gguf_path = target_dir.join("model.gguf");

    update_pull_progress(pulls_map, model_id, |st| {
        st.status = "downloading".to_string();
        st.message = format!("正在从高速 OSS 镜像下载 {ollama_name}…");
        st.updated_at = now_ms();
    });

    let opts = DownloadFileOptions {
        expected_sha256: None,
        required_bytes: None,
        expected_size_bytes: None,
        require_trusted_sha256: false,
        allowed_root_dir: Some(models_dir.to_path_buf()),
        verify_existing_only: false,
    };
    let verified = download_file_resumable_hardened(
        client,
        oss_url,
        &gguf_path,
        &format!("{slug}/model.gguf"),
        model_id,
        0,
        0,
        pulls_map,
        &opts,
    )
    .await
    .map_err(|e| format!("{}: {}", e.code, e.message))?;

    if verified.bytes_written < 50_000_000 {
        let _ = fs::remove_file(&gguf_path);
        return Err("oss_gguf_too_small".to_string());
    }

    update_pull_progress(pulls_map, model_id, |st| {
        st.status = "downloading".to_string();
        st.message = format!("正在导入 {ollama_name} 到本机 AI 引擎…");
        st.percent = 99;
        st.speed_bps = 0;
        st.updated_at = now_ms();
    });

    let clean_gguf = gguf_path
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_string();
    let modelfile_path = target_dir.join("Modelfile");
    fs::write(&modelfile_path, format!("FROM {clean_gguf}\n")).map_err(|e| e.to_string())?;

    let ollama_host = ollama_base
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_end_matches('/')
        .to_string();
    let name_owned = ollama_name.to_string();
    let mf_owned = modelfile_path
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_string();

    let imported = tokio::task::spawn_blocking(move || {
        for bin in crate::gateway::ollama_binary_candidates() {
            let bin_path = std::path::Path::new(&bin);
            if (bin.contains('/') || bin.contains('\\')) && !bin_path.is_file() {
                continue;
            }
            let mut cmd = std::process::Command::new(&bin);
            cmd.args(["create", &name_owned, "-f", &mf_owned])
                .env("OLLAMA_HOST", &ollama_host)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null());
            if let Some(parent) = bin_path.parent().filter(|p| p.is_dir()) {
                cmd.current_dir(parent);
            }
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000);
            }
            if let Ok(status) = cmd.status() {
                if status.success() {
                    return true;
                }
            }
        }
        false
    })
    .await
    .unwrap_or(false);

    if !imported {
        return Err("ollama_local_create_failed".to_string());
    }

    // Remove temporary GGUF copy once Ollama has ingested it into its blob store to save disk space.
    let _ = fs::remove_file(&gguf_path);
    let _ = fs::remove_file(&modelfile_path);
    Ok(())
}

async fn pull_ollama_streaming(
    client: &Client,
    ollama_base: &str,
    models_dir: &Path,
    model_id: &str,
    ollama_name: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) {
    // A copied manifest alone cannot answer chat requests. Finish engine setup
    // before either model installation path can report success.
    let use_oss_shortcut = crate::gateway::ollama_chat::is_default_daemon(ollama_base);
    update_pull_progress(pulls_map, model_id, |st| {
        st.status = "downloading".to_string();
        st.message = "正在准备本地 AI 引擎…".to_string();
        st.updated_at = now_ms();
    });
    #[cfg(target_os = "macos")]
    let ready = crate::gateway::macos_ollama::prepare_for_pull(
        client, ollama_base, model_id, pulls_map,
    ).await;
    #[cfg(not(target_os = "macos"))]
    let ready = crate::gateway::ensure_ollama_installed_and_running_silent(
        client, ollama_base, 60,
    ).await;
    if let Err(reason) = ready {
        update_pull_progress(pulls_map, model_id, |st| {
            if st.status != "cancelled" {
                st.status = "error".to_string();
                st.message = format!("本地 AI 引擎准备失败（{reason}），请检查 Ollama 后重试");
                st.speed_bps = 0;
                st.resumable = true;
                st.error = Some(reason);
                st.updated_at = now_ms();
            }
        });
        return;
    }

    // Prefer the shared model mirror for the default daemon only.
    if use_oss_shortcut
        && try_install_ollama_from_shared_oss_manifest(client, ollama_name, model_id, pulls_map)
            .await
            .is_ok()
    {
        update_pull_progress(pulls_map, model_id, |st| {
            if st.status != "cancelled" {
                st.status = "installed".to_string();
                st.message = "已从高速 OSS 镜像安装就绪".to_string();
                st.percent = 100;
                st.speed_bps = 0;
                st.resumable = false;
                st.error = None;
                st.updated_at = now_ms();
            }
        });
        return;
    }

    // Primary path 2: WorkspaceX OSS GGUF + local offline `ollama create`.
    if use_oss_shortcut
        && try_install_ollama_model_from_oss(
            client,
            ollama_base,
            models_dir,
            model_id,
            ollama_name,
            pulls_map,
        )
        .await
        .is_ok()
    {
        update_pull_progress(pulls_map, model_id, |st| {
            if st.status != "cancelled" {
                st.status = "installed".to_string();
                st.message = "已从高速 OSS 镜像安装就绪".to_string();
                st.percent = 100;
                st.speed_bps = 0;
                st.resumable = false;
                st.error = None;
                st.updated_at = now_ms();
            }
        });
        return;
    }

    let url = format!("{}/api/pull", ollama_base.trim_end_matches('/'));
    let mut last_err: Option<String> = None;
    let mut resp_opt = None;
    for attempt in 0..3 {
        match client
            .post(&url)
            .json(&json!({ "name": ollama_name, "stream": true }))
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => {
                resp_opt = Some(r);
                break;
            }
            Ok(r) => {
                let code = r.status().as_u16();
                last_err = Some(format!("Ollama 返回 HTTP {code}"));
                if attempt < 2 {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                }
            }
            Err(e) => {
                last_err = Some(format!("无法连接本机 AI 引擎: {e}"));
                if attempt < 2 {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                }
            }
        }
    }

    let Some(resp) = resp_opt else {
        let err_msg = last_err.unwrap_or_else(|| "无法连接本机 AI 引擎".to_string());
        update_pull_progress(pulls_map, model_id, |st| {
            st.status = "error".to_string();
            st.message = err_msg.clone();
            st.speed_bps = 0;
            st.resumable = true;
            st.error = Some(err_msg);
            st.updated_at = now_ms();
        });
        return;
    };

    let mut stream = resp.bytes_stream();
    let mut buf = String::new();
    let mut last_bytes: u64 = 0;
    let mut last_tick = Instant::now();
    let mut last_speed: u64 = 0;
    let mut saw_success = false;

    while let Some(chunk_res) = stream.next().await {
        match chunk_res {
            Ok(chunk) => {
                buf.push_str(&String::from_utf8_lossy(&chunk));
                while let Some(idx) = buf.find('\n') {
                    let line = buf[..idx].trim().to_string();
                    buf.drain(..=idx);
                    if line.is_empty() {
                        continue;
                    }
                    if let Ok(val) = serde_json::from_str::<Value>(&line) {
                        if let Some(err_str) = val.get("error").and_then(|v| v.as_str()) {
                            let err_owned = err_str.to_string();
                            update_pull_progress(pulls_map, model_id, |st| {
                                st.status = "error".to_string();
                                st.message = err_owned.clone();
                                st.speed_bps = 0;
                                st.resumable = true;
                                st.error = Some(err_owned);
                                st.updated_at = now_ms();
                            });
                            return;
                        }
                        let status_msg = val
                            .get("status")
                            .and_then(|v| v.as_str())
                            .unwrap_or("downloading")
                            .to_string();
                        let completed = val.get("completed").and_then(|v| v.as_u64());
                        let total = val.get("total").and_then(|v| v.as_u64());

                        if status_msg == "success" {
                            saw_success = true;
                        }

                        update_pull_progress(pulls_map, model_id, |st| {
                            let dl = completed.unwrap_or(st.downloaded_bytes);
                            let tot = total.unwrap_or(st.total_bytes);
                            let elapsed = last_tick.elapsed().as_secs_f64();
                            if elapsed >= 0.4 && dl >= last_bytes {
                                last_speed = ((dl - last_bytes) as f64 / elapsed) as u64;
                                last_bytes = dl;
                                last_tick = Instant::now();
                            } else if dl < last_bytes {
                                last_bytes = dl;
                                last_tick = Instant::now();
                            }
                            let pct = if saw_success {
                                100
                            } else if tot > 0 {
                                ((dl * 100) / tot).min(99)
                            } else {
                                st.percent
                            };
                            st.status = if saw_success {
                                "installed".to_string()
                            } else {
                                "downloading".to_string()
                            };
                            st.message = if saw_success {
                                "已安装就绪".to_string()
                            } else {
                                status_msg
                            };
                            st.downloaded_bytes = dl;
                            st.total_bytes = tot;
                            st.percent = pct;
                            st.speed_bps = if saw_success { 0 } else { last_speed };
                            st.resumable = !saw_success;
                            st.error = None;
                            st.updated_at = now_ms();
                        });
                    }
                }
            }
            Err(e) => {
                update_pull_progress(pulls_map, model_id, |st| {
                    st.status = "error".to_string();
                    st.message = "下载连接中断，可点击断点续传继续".to_string();
                    st.speed_bps = 0;
                    st.resumable = true;
                    st.error = Some(format!("download stream interrupted: {e}"));
                    st.updated_at = now_ms();
                });
                return;
            }
        }
    }

    update_pull_progress(pulls_map, model_id, |st| {
        if st.status == "downloading" {
            st.status = "installed".to_string();
            st.message = "已安装就绪".to_string();
            st.percent = 100;
            st.speed_bps = 0;
            st.resumable = false;
            st.updated_at = now_ms();
        }
    });
}

fn is_custom_mirror(mirror: &str) -> bool {
    let trimmed = mirror.trim().trim_end_matches('/');
    !trimmed.is_empty() && trimmed != DEFAULT_HF_MIRROR && trimmed != UPSTREAM_HF_BASE
}

fn is_loopback_mock_mirror(mirror: &str) -> bool {
    let trimmed = mirror.trim();
    trimmed.starts_with("http://127.0.0.1")
        || trimmed.starts_with("http://localhost")
        || trimmed.starts_with("http://[::1]")
}

fn is_fatal_local_or_security_error(code: &str) -> bool {
    matches!(
        code,
        ERR_INSUFFICIENT_DISK_SPACE
            | ERR_CANCELLED
            | ERR_INVALID_MODEL_PATH
            | ERR_MISSING_TRUSTED_SHA256
            | ERR_INVALID_SHA256_FORMAT
    )
}

#[allow(clippy::too_many_arguments)]
async fn download_hardened_with_auto_hf_fallback(
    client: &Client,
    url: &str,
    final_path: &Path,
    display_name: &str,
    task_id: &str,
    completed_prefix: u64,
    total_all: u64,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    options: &DownloadFileOptions,
) -> Result<VerifiedDownloadResult, ModelDownloadError> {
    // Primary path for production China/Global users: Aliyun OSS CDN (`files.workspacex.cn/workspacex/models/hf/...`).
    if let Some(oss_url) = oss_hf_primary_url(url) {
        match download_file_resumable_hardened(
            client,
            &oss_url,
            final_path,
            display_name,
            task_id,
            completed_prefix,
            total_all,
            pulls_map,
            options,
        )
        .await
        {
            Ok(v) => return Ok(v),
            Err(oss_err) if is_fatal_local_or_security_error(&oss_err.code) => {
                return Err(oss_err);
            }
            Err(_) => {
                // Non-fatal OSS miss (e.g. 404 before mirror sync): fall through to hf-mirror / upstream HF.
            }
        }
    }

    match download_file_resumable_hardened(
        client,
        url,
        final_path,
        display_name,
        task_id,
        completed_prefix,
        total_all,
        pulls_map,
        options,
    )
    .await
    {
        Ok(v) => Ok(v),
        Err(primary_err) => {
            if is_fatal_local_or_security_error(&primary_err.code) {
                return Err(primary_err);
            }
            if let Some(fb_url) = hf_mirror_fallback_url(url) {
                download_file_resumable_hardened(
                    client,
                    &fb_url,
                    final_path,
                    display_name,
                    task_id,
                    completed_prefix,
                    total_all,
                    pulls_map,
                    options,
                )
                .await
            } else {
                Err(primary_err)
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn download_pinned_pack_files_with_total(
    client: &Client,
    specs: &[PackFileSpec],
    models_dir: &Path,
    target_dir: &Path,
    mirror: &str,
    model_id: &str,
    initial_completed_prefix: u64,
    total_all: u64,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    enforce_trusted: bool,
) -> Result<(u64, HashMap<String, String>), ModelDownloadError> {
    if enforce_trusted {
        return Err(ModelDownloadError::missing_trusted_sha256());
    }
    fs::create_dir_all(target_dir).map_err(|e| ModelDownloadError::io(e.to_string()))?;
    update_pull_progress(pulls_map, model_id, |st| {
        st.total_bytes = total_all;
    });

    let loopback_mock = is_loopback_mock_mirror(mirror);
    let mut completed_prefix = initial_completed_prefix;
    let mut sha256_map: HashMap<String, String> = HashMap::new();

    for spec in specs {
        let final_path = target_dir.join(spec.local_rel_path);
        let part_path = PathBuf::from(format!("{}.part", final_path.display()));
        validate_target_file_boundary(&final_path, &part_path, Some(models_dir))?;

        if loopback_mock {
            if let Ok(meta) = fs::symlink_metadata(&final_path) {
                if !meta.file_type().is_symlink() && meta.is_file() && meta.len() > 0 {
                    let sz = meta.len();
                    let sha = compute_file_sha256(&final_path)?;
                    sha256_map.insert(spec.local_rel_path.to_string(), sha);
                    completed_prefix += sz;
                    update_pull_progress(pulls_map, model_id, |st| {
                        st.message = spec.local_rel_path.to_string();
                        st.downloaded_bytes = completed_prefix;
                        if total_all > 0 {
                            st.total_bytes = total_all;
                            st.percent = ((completed_prefix * 100) / total_all).min(99);
                        }
                        st.updated_at = now_ms();
                    });
                    continue;
                }
            }
        }

        let expected_opt = if loopback_mock {
            None
        } else {
            Some(spec.expected_size)
        };
        let dl_url = format!("{mirror}/{}/resolve/main/{}", spec.repo, spec.remote_path);
        let opts = DownloadFileOptions {
            expected_sha256: None,
            required_bytes: expected_opt,
            expected_size_bytes: expected_opt,
            require_trusted_sha256: enforce_trusted,
            allowed_root_dir: Some(models_dir.to_path_buf()),
            verify_existing_only: false,
        };
        let verified = match download_hardened_with_auto_hf_fallback(
            client,
            &dl_url,
            &final_path,
            spec.local_rel_path,
            model_id,
            completed_prefix,
            total_all,
            pulls_map,
            &opts,
        )
        .await
        {
            Ok(v) => v,
            Err(primary_err) => {
                if is_fatal_local_or_security_error(&primary_err.code) {
                    return Err(primary_err);
                }
                if let Some(fb_url) = spec.fallback_url.filter(|_| !is_custom_mirror(mirror)) {
                    let _ = fs::remove_file(&part_path);
                    let fb_opts = DownloadFileOptions {
                        expected_sha256: None,
                        required_bytes: None,
                        expected_size_bytes: None,
                        require_trusted_sha256: enforce_trusted,
                        allowed_root_dir: Some(models_dir.to_path_buf()),
                        verify_existing_only: false,
                    };
                    let v = download_file_resumable_hardened(
                        client,
                        fb_url,
                        &final_path,
                        spec.local_rel_path,
                        model_id,
                        completed_prefix,
                        total_all,
                        pulls_map,
                        &fb_opts,
                    )
                    .await?;
                    if spec.expected_size >= 1_000_000 && v.bytes_written < 1_000_000 {
                        let _ = fs::remove_file(&final_path);
                        return Err(ModelDownloadError::size_mismatch(
                            spec.expected_size,
                            v.bytes_written,
                        ));
                    }
                    v
                } else {
                    return Err(primary_err);
                }
            }
        };
        sha256_map.insert(spec.local_rel_path.to_string(), verified.sha256);
        completed_prefix += verified.bytes_written;
    }

    Ok((completed_prefix, sha256_map))
}

#[allow(clippy::too_many_arguments)]
async fn download_hf_repo_files(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    target_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    require_trusted_sha256: bool,
) -> Result<(u64, u64, HashMap<String, String>), ModelDownloadError> {
    let enforce_trusted = require_trusted_sha256 || require_trusted_sha256_from_env();
    check_disk_space_preflight(models_dir, item.estimated_bytes)?;
    fs::create_dir_all(target_dir).map_err(|e| ModelDownloadError::io(e.to_string()))?;

    let tree_url = format!("{mirror}/api/models/{}/tree/main?recursive=true", item.repo);
    let tree_res = match client.get(&tree_url).send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            if let Some(fb_tree_url) = hf_mirror_fallback_url(&tree_url) {
                let fb_res = client
                    .get(&fb_tree_url)
                    .send()
                    .await
                    .map_err(|e| ModelDownloadError::network(format!("获取模型清单失败：{e}")))?;
                if !fb_res.status().is_success() {
                    return Err(ModelDownloadError::http_status(
                        "模型清单",
                        fb_res.status().as_u16(),
                    ));
                }
                fb_res
            } else {
                return Err(ModelDownloadError::http_status(
                    "模型清单",
                    r.status().as_u16(),
                ));
            }
        }
        Err(e) => {
            if let Some(fb_tree_url) = hf_mirror_fallback_url(&tree_url) {
                let fb_res = client.get(&fb_tree_url).send().await.map_err(|fb_e| {
                    ModelDownloadError::network(format!(
                        "获取模型清单失败：{e}（回退亦失败：{fb_e}）"
                    ))
                })?;
                if !fb_res.status().is_success() {
                    return Err(ModelDownloadError::http_status(
                        "模型清单",
                        fb_res.status().as_u16(),
                    ));
                }
                fb_res
            } else {
                return Err(ModelDownloadError::network(format!("获取模型清单失败：{e}")));
            }
        }
    };
    let tree: Vec<Value> = tree_res
        .json()
        .await
        .map_err(|e| ModelDownloadError::network(format!("解析模型清单失败：{e}")))?;

    let files: Vec<(String, u64, Option<String>)> = tree
        .into_iter()
        .filter(|e| e.get("type").and_then(|v| v.as_str()) == Some("file"))
        .filter_map(|e| {
            let p = e.get("path").and_then(|v| v.as_str())?.to_string();
            let sz = e.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
            let lfs_sha = e
                .get("lfs")
                .and_then(|l| l.get("oid"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string);
            let keep = p.ends_with(".onnx")
                || p.ends_with(".safetensors")
                || p.ends_with(".json")
                || p.ends_with(".txt")
                || p.ends_with(".model")
                || p.ends_with(".bin")
                || p.ends_with(".gguf");
            if keep && !p.starts_with('.') {
                Some((p, sz, lfs_sha))
            } else {
                None
            }
        })
        .collect();

    if files.is_empty() {
        return Err(ModelDownloadError::network("模型仓库未返回可下载文件。"));
    }

    // WP2-01: Reject missing digests BEFORE any file download when trusted digest enforcement is enabled.
    if enforce_trusted && files.iter().any(|(_, _, sha)| sha.is_none()) {
        return Err(ModelDownloadError::missing_trusted_sha256());
    }

    let total_all: u64 = files.iter().map(|(_, s, _)| *s).sum();
    let total_est = if total_all > 0 {
        total_all
    } else {
        item.estimated_bytes
    };
    update_pull_progress(pulls_map, model_id, |st| {
        st.total_bytes = total_est;
    });

    let mut completed_prefix: u64 = 0;
    let mut sha256_map: HashMap<String, String> = HashMap::new();
    for (rel_path, expected_size, expected_sha256) in &files {
        let final_path = target_dir.join(rel_path);
        let dl_url = format!("{mirror}/{}/resolve/main/{rel_path}", item.repo);
        let verified = download_hardened_with_auto_hf_fallback(
            client,
            &dl_url,
            &final_path,
            rel_path,
            model_id,
            completed_prefix,
            total_est,
            pulls_map,
            &DownloadFileOptions {
                expected_sha256: expected_sha256.clone(),
                required_bytes: if *expected_size > 0 {
                    Some(*expected_size)
                } else {
                    None
                },
                expected_size_bytes: if *expected_size > 0 {
                    Some(*expected_size)
                } else {
                    None
                },
                require_trusted_sha256: enforce_trusted,
                allowed_root_dir: Some(models_dir.to_path_buf()),
                verify_existing_only: false,
            },
        )
        .await?;
        sha256_map.insert(rel_path.clone(), verified.sha256);
        completed_prefix += verified.bytes_written;
    }

    Ok((completed_prefix, total_est, sha256_map))
}

#[allow(clippy::too_many_arguments)]
pub async fn download_hf_repo_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    require_trusted_sha256: bool,
) -> Result<u64, ModelDownloadError> {
    let enforce_trusted = require_trusted_sha256 || require_trusted_sha256_from_env();
    check_disk_space_preflight(models_dir, item.estimated_bytes)?;
    let target_dir = models_dir.join(item.local_subdir);
    let (completed_prefix, sha256_map) = if let Some(specs) = pinned_pack_files_for(item.id) {
        let total_all: u64 = specs.iter().map(|s| s.expected_size).sum();
        download_pinned_pack_files_with_total(
            client,
            specs,
            models_dir,
            &target_dir,
            mirror,
            model_id,
            0,
            total_all,
            pulls_map,
            enforce_trusted,
        )
        .await?
    } else {
        let (done, _, shas) = download_hf_repo_files(
            client,
            item,
            models_dir,
            &target_dir,
            mirror,
            model_id,
            pulls_map,
            enforce_trusted,
        )
        .await?;
        (done, shas)
    };

    let marker_json = serde_json::to_string_pretty(&json!({
        "id": item.id,
        "repo": item.repo,
        "completed": true,
        "sha256": sha256_map
    }))
    .unwrap_or_default();
    write_complete_marker_safe(&target_dir, models_dir, &marker_json)?;

    Ok(completed_prefix)
}

#[allow(clippy::too_many_arguments)]
pub async fn download_sensevoice_pack_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    require_trusted_sha256: bool,
) -> Result<u64, ModelDownloadError> {
    let enforce_trusted = require_trusted_sha256 || require_trusted_sha256_from_env();
    if enforce_trusted {
        return Err(ModelDownloadError::missing_trusted_sha256());
    }
    check_disk_space_preflight(models_dir, item.estimated_bytes)?;
    let target_dir = models_dir.join(item.local_subdir);
    let (archive_name, archive_expected_size) =
        sherpa_stt_runtime_archive_spec().map_err(ModelDownloadError::io)?;
    let hf_files_total: u64 = QWEN3_ASR_PACK_FILES.iter().map(|s| s.expected_size).sum();
    let total_all = hf_files_total + archive_expected_size;

    let (mut completed_prefix, sha256_map) = download_pinned_pack_files_with_total(
        client,
        QWEN3_ASR_PACK_FILES,
        models_dir,
        &target_dir,
        mirror,
        model_id,
        0,
        total_all,
        pulls_map,
        enforce_trusted,
    )
    .await?;

    if voice::find_sensevoice_binary_in_dir(&target_dir).is_some() {
        completed_prefix += archive_expected_size;
    } else {
        let custom_archive_url = std::env::var("WORKSPACEX_STT_RUNTIME_ARCHIVE_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let has_custom_archive_env = custom_archive_url.is_some();
        let archive_url = custom_archive_url.unwrap_or_else(|| {
            if is_custom_mirror(mirror) {
                format!(
                    "{}/k2-fsa/sherpa-onnx/releases/download/v2.0.4/{archive_name}",
                    mirror.trim_end_matches('/')
                )
            } else {
                format!(
                    "https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/{archive_name}"
                )
            }
        });
        let archive_expected_opt =
            if has_custom_archive_env || is_loopback_mock_mirror(mirror) {
                None
            } else {
                Some(archive_expected_size)
            };

        let archive_path = target_dir.join(archive_name);
        let archive_opts = DownloadFileOptions {
            expected_sha256: None,
            required_bytes: archive_expected_opt,
            expected_size_bytes: archive_expected_opt,
            require_trusted_sha256: enforce_trusted,
            allowed_root_dir: Some(models_dir.to_path_buf()),
            verify_existing_only: false,
        };
        let verified_archive = if !has_custom_archive_env && !is_custom_mirror(mirror) {
            let oss_archive_url = format!("{DEFAULT_OSS_RUNTIME_BASE}/sherpa-onnx/{archive_name}");
            match download_file_resumable_hardened(
                client,
                &oss_archive_url,
                &archive_path,
                archive_name,
                model_id,
                completed_prefix,
                total_all,
                pulls_map,
                &archive_opts,
            )
            .await
            {
                Ok(v) => v,
                Err(oss_err) if is_fatal_local_or_security_error(&oss_err.code) => {
                    return Err(oss_err);
                }
                Err(_) => {
                    download_file_resumable_hardened(
                        client,
                        &archive_url,
                        &archive_path,
                        archive_name,
                        model_id,
                        completed_prefix,
                        total_all,
                        pulls_map,
                        &archive_opts,
                    )
                    .await?
                }
            }
        } else {
            download_file_resumable_hardened(
                client,
                &archive_url,
                &archive_path,
                archive_name,
                model_id,
                completed_prefix,
                total_all,
                pulls_map,
                &archive_opts,
            )
            .await?
        };
        completed_prefix += verified_archive.bytes_written;

        // WP2-03: Inspect tar archive listing and validate all entry paths BEFORE extraction.
        if let Err(e) = validate_tar_archive_entries(&archive_path) {
            let _ = fs::remove_file(&archive_path);
            return Err(e);
        }

        update_pull_progress(pulls_map, model_id, |st| {
            st.message = format!("正在解压 {archive_name}…");
            st.speed_bps = 0;
        });

        let tar_cmd = if cfg!(target_os = "windows") {
            "tar.exe"
        } else {
            "tar"
        };
        let mut cmd = std::process::Command::new(tar_cmd);
        cmd.args(["--strip-components=1", "-xf"])
            .arg(&archive_path)
            .arg("-C")
            .arg(&target_dir);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let strip_ok = cmd.status().map(|s| s.success()).unwrap_or(false);
        if !strip_ok || voice::sherpa_binary_files(&target_dir).next().is_none() {
            let mut cmd_flat = std::process::Command::new(tar_cmd);
            cmd_flat
                .args(["-xf"])
                .arg(&archive_path)
                .arg("-C")
                .arg(&target_dir);
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd_flat.creation_flags(CREATE_NO_WINDOW);
            }
            let flat_ok = cmd_flat.status().map(|s| s.success()).unwrap_or(false);
            if !flat_ok {
                let _ = fs::remove_file(&archive_path);
                return Err(ModelDownloadError::io(format!(
                    "解压 sherpa-onnx 运行时失败 ({archive_name})"
                )));
            }
        }
        let _ = fs::remove_file(&archive_path);

        let bin_path = voice::sherpa_binary_files(&target_dir).next().ok_or_else(|| {
            ModelDownloadError::io("解压完成但未找到 sherpa-onnx-offline 可执行文件")
        })?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&bin_path, fs::Permissions::from_mode(0o755))
                .map_err(|e| ModelDownloadError::io(format!("无法设置语音识别程序的执行权限: {e}")))?;
        }
        #[cfg(not(unix))]
        let _ = bin_path;
    }

    let marker_json = serde_json::to_string_pretty(&json!({
        "id": item.id,
        "repo": item.repo,
        "engine": "sherpa-onnx",
        "completed": true,
        "sha256": sha256_map
    }))
    .unwrap_or_default();
    write_complete_marker_safe(&target_dir, models_dir, &marker_json)?;

    Ok(completed_prefix)
}

#[allow(clippy::too_many_arguments)]
pub async fn download_flux2_pack_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    require_trusted_sha256: bool,
) -> Result<u64, ModelDownloadError> {
    let enforce_trusted = require_trusted_sha256 || require_trusted_sha256_from_env();
    // WP2-01: Static pack files have no pinned trusted SHA-256 yet -> fail closed with 0 HTTP hits.
    if enforce_trusted {
        return Err(ModelDownloadError::missing_trusted_sha256());
    }
    check_disk_space_preflight(models_dir, item.estimated_bytes)?;
    let target_dir = models_dir.join(item.local_subdir);
    let total_all: u64 = FLUX2_KLEIN_4B_PACK_FILES.iter().map(|s| s.expected_size).sum();
    let (completed_prefix, sha256_map) = download_pinned_pack_files_with_total(
        client,
        FLUX2_KLEIN_4B_PACK_FILES,
        models_dir,
        &target_dir,
        mirror,
        model_id,
        0,
        total_all,
        pulls_map,
        enforce_trusted,
    )
    .await?;

    let marker_json = serde_json::to_string_pretty(&json!({
        "id": item.id,
        "engine": "stable-diffusion.cpp",
        "model": "FLUX.2-klein-4B-Q4_K_M",
        "completed": true,
        "sha256": sha256_map
    }))
    .unwrap_or_default();
    write_complete_marker_safe(&target_dir, models_dir, &marker_json)?;

    Ok(completed_prefix)
}

#[allow(clippy::too_many_arguments)]
pub async fn download_qwen3_tts_pack_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    require_trusted_sha256: bool,
) -> Result<u64, ModelDownloadError> {
    let enforce_trusted = require_trusted_sha256 || require_trusted_sha256_from_env();
    // WP2-01: Static pack files have no pinned trusted SHA-256 yet -> fail closed with 0 HTTP hits.
    if enforce_trusted {
        return Err(ModelDownloadError::missing_trusted_sha256());
    }
    check_disk_space_preflight(models_dir, item.estimated_bytes)?;
    let target_dir = models_dir.join(item.local_subdir);
    fs::create_dir_all(&target_dir).map_err(|e| ModelDownloadError::io(e.to_string()))?;

    let (runtime_archive, runtime_expected_size): (&str, u64) = {
        #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
        {
            ("speech-0.18.0-macos-arm64-metal.zip", 6_791_935)
        }
        #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
        {
            ("speech-0.18.0-windows-x64-vulkan.zip", 30_192_722)
        }
        #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
        {
            ("speech-0.18.0-linux-x64-cpu.zip", 7_130_928)
        }
        #[cfg(not(any(
            all(target_os = "macos", target_arch = "aarch64"),
            all(target_os = "windows", target_arch = "x86_64"),
            all(target_os = "linux", target_arch = "x86_64"),
        )))]
        {
            return Err(ModelDownloadError::io(
                "当前系统架构暂不支持预编译 speech.cpp 运行时（需要 Apple Silicon macOS / Windows x64 / Linux x64）",
            ));
        }
    };

    const MODEL_REMOTE_FILE: &str = "Qwen3-TTS-12Hz-0.6B-CustomVoice-Q5_K.gguf";
    const MODEL_EXPECTED_SIZE: u64 = 873_894_144;
    let total_all = runtime_expected_size + MODEL_EXPECTED_SIZE;

    update_pull_progress(pulls_map, model_id, |st| {
        st.total_bytes = total_all;
    });

    let loopback_mock = is_loopback_mock_mirror(mirror);
    let mut completed_prefix: u64 = 0;
    let speech_bin = target_dir.join(if cfg!(windows) { "speech.exe" } else { "speech" });
    if speech_bin.is_file() {
        completed_prefix += runtime_expected_size;
    } else {
        let zip_path = target_dir.join(runtime_archive);
        let custom_archive_env = std::env::var("WORKSPACEX_SPEECH_RUNTIME_ARCHIVE_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let has_custom_archive_env = custom_archive_env.is_some();
        let gh_zip_url = custom_archive_env.unwrap_or_else(|| {
            if is_custom_mirror(mirror) {
                format!(
                    "{}/nyosegawa/speech.cpp/releases/download/v0.18.0/{runtime_archive}",
                    mirror.trim_end_matches('/')
                )
            } else {
                format!(
                    "https://github.com/nyosegawa/speech.cpp/releases/download/v0.18.0/{runtime_archive}"
                )
            }
        });
        let runtime_expected_opt = if has_custom_archive_env || loopback_mock {
            None
        } else {
            Some(runtime_expected_size)
        };
        let runtime_opts = DownloadFileOptions {
            expected_sha256: None,
            required_bytes: runtime_expected_opt,
            expected_size_bytes: runtime_expected_opt,
            require_trusted_sha256: enforce_trusted,
            allowed_root_dir: Some(models_dir.to_path_buf()),
            verify_existing_only: false,
        };
        if !has_custom_archive_env && !is_custom_mirror(mirror) {
            let oss_zip_url = format!("{DEFAULT_OSS_RUNTIME_BASE}/speech-cpp/{runtime_archive}");
            match download_file_resumable_hardened(
                client,
                &oss_zip_url,
                &zip_path,
                runtime_archive,
                model_id,
                completed_prefix,
                total_all,
                pulls_map,
                &runtime_opts,
            )
            .await
            {
                Ok(_) => {}
                Err(oss_err) if is_fatal_local_or_security_error(&oss_err.code) => {
                    return Err(oss_err);
                }
                Err(_) => {
                    download_file_resumable_hardened(
                        client,
                        &gh_zip_url,
                        &zip_path,
                        runtime_archive,
                        model_id,
                        completed_prefix,
                        total_all,
                        pulls_map,
                        &runtime_opts,
                    )
                    .await?;
                }
            }
        } else {
            download_file_resumable_hardened(
                client,
                &gh_zip_url,
                &zip_path,
                runtime_archive,
                model_id,
                completed_prefix,
                total_all,
                pulls_map,
                &runtime_opts,
            )
            .await?;
        }

        // WP2-03: Inspect zip Central Directory and validate all entry paths BEFORE extraction.
        if let Err(e) = validate_zip_archive_entries(&zip_path) {
            let _ = fs::remove_file(&zip_path);
            return Err(e);
        }

        update_pull_progress(pulls_map, model_id, |st| {
            st.message = format!("正在解压 {runtime_archive}…");
            st.speed_bps = 0;
        });

        #[cfg(not(target_os = "windows"))]
        {
            let status = std::process::Command::new("unzip")
                .args(["-oq"])
                .arg(&zip_path)
                .arg("-d")
                .arg(&target_dir)
                .status()
                .map_err(|e| {
                    ModelDownloadError::io(format!(
                        "解压 speech.cpp 运行时失败（缺少 unzip）：{e}"
                    ))
                })?;
            if !status.success() {
                let _ = fs::remove_file(&zip_path);
                return Err(ModelDownloadError::io("解压 speech.cpp 运行时压缩包失败"));
            }
            if speech_bin.is_file() {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(meta) = fs::metadata(&speech_bin) {
                    let mut perms = meta.permissions();
                    perms.set_mode(0o755);
                    let _ = fs::set_permissions(&speech_bin, perms);
                }
            }
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let tar_ok = std::process::Command::new("tar.exe")
                .args(["-xf"])
                .arg(&zip_path)
                .arg("-C")
                .arg(&target_dir)
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if !tar_ok {
                let ps_cmd = format!(
                    "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                    zip_path.display().to_string().replace('\'', "''"),
                    target_dir.display().to_string().replace('\'', "''"),
                );
                let ps_ok = std::process::Command::new("powershell")
                    .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps_cmd])
                    .creation_flags(CREATE_NO_WINDOW)
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
                if !ps_ok {
                    let _ = fs::remove_file(&zip_path);
                    return Err(ModelDownloadError::io("解压 Windows speech.cpp 运行时失败"));
                }
            }
        }
        let _ = fs::remove_file(&zip_path);
        if !speech_bin.is_file() {
            return Err(ModelDownloadError::io(
                "解压完成但未找到 speech 可执行文件",
            ));
        }
        completed_prefix += runtime_expected_size;
    }

    let model_path = target_dir.join("model.gguf");
    let model_expected_opt = if loopback_mock {
        None
    } else {
        Some(MODEL_EXPECTED_SIZE)
    };
    let hf_model_url = format!("{mirror}/{}/resolve/main/{MODEL_REMOTE_FILE}", item.repo);
    let verified = download_hardened_with_auto_hf_fallback(
        client,
        &hf_model_url,
        &model_path,
        MODEL_REMOTE_FILE,
        model_id,
        completed_prefix,
        total_all,
        pulls_map,
        &DownloadFileOptions {
            expected_sha256: None,
            required_bytes: model_expected_opt,
            expected_size_bytes: model_expected_opt,
            require_trusted_sha256: enforce_trusted,
            allowed_root_dir: Some(models_dir.to_path_buf()),
            verify_existing_only: false,
        },
    )
    .await?;
    completed_prefix += verified.bytes_written;

    let marker_json = serde_json::to_string_pretty(&json!({
        "id": item.id,
        "repo": item.repo,
        "engine": "speech.cpp",
        "version": "0.18.0",
        "model": MODEL_REMOTE_FILE,
        "completed": true,
        "sha256": {
            "model.gguf": verified.sha256
        }
    }))
    .unwrap_or_default();
    write_complete_marker_safe(&target_dir, models_dir, &marker_json)?;

    Ok(completed_prefix)
}

#[allow(clippy::too_many_arguments)]
async fn download_single_url_resumable_once(
    client: &Client,
    url: &str,
    final_path: &Path,
    display_name: &str,
    task_id: &str,
    completed_prefix: u64,
    total_all: u64,
    expected_size: Option<u64>,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    if let Some(parent) = final_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    let mut existing_part = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);

    // Promote complete .part directly without issuing any network call.
    if existing_part > 0 && Some(existing_part) == expected_size {
        fs::rename(&part_path, final_path).map_err(|e| e.to_string())?;
        update_pull_progress(pulls_map, task_id, |st| {
            st.message = display_name.to_string();
            st.downloaded_bytes = completed_prefix + existing_part;
            if total_all > 0 {
                st.total_bytes = total_all;
                st.percent = (((completed_prefix + existing_part) * 100) / total_all).min(99);
            }
            st.resumable = true;
            st.updated_at = now_ms();
        });
        return Ok(existing_part);
    }

    let mut req = client.get(url);
    if existing_part > 0 {
        req = req.header("Range", format!("bytes={existing_part}-"));
    }

    let mut res = req
        .send()
        .await
        .map_err(|e| format!("下载 {display_name} 失败：{e}"))?;

    // On HTTP 416 Range Not Satisfiable, discard stale .part and retry cleanly from byte 0.
    if res.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let _ = fs::remove_file(&part_path);
        existing_part = 0;
        res = client
            .get(url)
            .send()
            .await
            .map_err(|e| format!("下载 {display_name} 重试失败：{e}"))?;
    }

    let status = res.status();
    let append_mode = status == reqwest::StatusCode::PARTIAL_CONTENT && existing_part > 0;
    if !status.is_success() && status != reqwest::StatusCode::PARTIAL_CONTENT {
        return Err(format!("下载 {display_name} 返回 HTTP {status}"));
    }

    let mut file = if append_mode {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .await
            .map_err(|e| e.to_string())?
    } else {
        OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
            .await
            .map_err(|e| e.to_string())?
    };

    let mut file_bytes = if append_mode { existing_part } else { 0 };
    let mut stream = res.bytes_stream();
    let mut last_tick = Instant::now();
    let mut tick_bytes = 0u64;

    update_pull_progress(pulls_map, task_id, |st| {
        st.message = display_name.to_string();
        st.downloaded_bytes = completed_prefix + file_bytes;
        if total_all > 0 {
            st.total_bytes = total_all;
            st.percent = (((completed_prefix + file_bytes) * 100) / total_all).min(99);
        }
        st.resumable = true;
        st.updated_at = now_ms();
    });

    while let Some(chunk) = stream.next().await {
        let data = chunk.map_err(|e| format!("读取 {display_name} 中断：{e}"))?;
        file.write_all(&data).await.map_err(|e| e.to_string())?;
        file.flush().await.map_err(|e| e.to_string())?;
        file_bytes += data.len() as u64;
        tick_bytes += data.len() as u64;

        let elapsed = last_tick.elapsed().as_secs_f64();
        let speed = if elapsed >= 0.25 {
            let s = (tick_bytes as f64 / elapsed) as u64;
            last_tick = Instant::now();
            tick_bytes = 0;
            Some(s)
        } else {
            None
        };
        update_pull_progress(pulls_map, task_id, |st| {
            st.message = display_name.to_string();
            st.downloaded_bytes = completed_prefix + file_bytes;
            if total_all > 0 {
                st.total_bytes = total_all;
                st.percent = (((completed_prefix + file_bytes) * 100) / total_all).min(99);
            }
            if let Some(s) = speed {
                st.speed_bps = s;
            }
            st.resumable = true;
            st.updated_at = now_ms();
        });
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    if let Some(exp) = expected_size {
        let actual_len = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(file_bytes);
        if file_bytes != exp || actual_len != exp {
            let _ = fs::remove_file(&part_path);
            return Err(format!(
                "下载 {display_name} 大小校验失败（预期 {exp} 字节，实际 {actual_len} 字节）"
            ));
        }
    }

    fs::rename(&part_path, final_path).map_err(|e| e.to_string())?;
    Ok(file_bytes)
}

#[allow(clippy::too_many_arguments)]
pub async fn download_single_file_resumable_with_fallback(
    client: &Client,
    url: &str,
    fallback_url: Option<&str>,
    final_path: &Path,
    display_name: &str,
    task_id: &str,
    completed_prefix: u64,
    total_all: u64,
    expected_size: Option<u64>,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    match download_single_url_resumable_once(
        client,
        url,
        final_path,
        display_name,
        task_id,
        completed_prefix,
        total_all,
        expected_size,
        pulls_map,
    )
    .await
    {
        Ok(written) => Ok(written),
        Err(primary_err) => {
            if let Some(fb_url) = fallback_url.filter(|fb| !fb.is_empty() && *fb != url) {
                download_single_url_resumable_once(
                    client,
                    fb_url,
                    final_path,
                    display_name,
                    task_id,
                    completed_prefix,
                    total_all,
                    expected_size,
                    pulls_map,
                )
                .await
                .map_err(|fb_err| format!("{primary_err}（回退 {fb_url} 亦失败：{fb_err}）"))
            } else {
                Err(primary_err)
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn download_single_file_resumable(
    client: &Client,
    url: &str,
    final_path: &Path,
    display_name: &str,
    task_id: &str,
    completed_prefix: u64,
    total_all: u64,
    expected_size: Option<u64>,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    let auto_fallback = hf_mirror_fallback_url(url);
    download_single_file_resumable_with_fallback(
        client,
        url,
        auto_fallback.as_deref(),
        final_path,
        display_name,
        task_id,
        completed_prefix,
        total_all,
        expected_size,
        pulls_map,
    )
    .await
}

fn is_isolated_mode_env_flag() -> bool {
    ["WORKSPACEX_ISOLATED_MODE", "AIDT_ISOLATED_MODE"]
        .iter()
        .any(|k| {
            std::env::var(k)
                .ok()
                .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
                .unwrap_or(false)
        })
}

/// Locate the `stable-diffusion.cpp` (`sd-cli`) runtime binary matching `aidt-engine/src/image.rs`.
pub fn find_sdcpp_cli_binary(data_dir: &Path) -> Option<PathBuf> {
    let isolated = is_isolated_mode_env_flag();
    let home_dir = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    find_sdcpp_cli_binary_with_options(data_dir, home_dir.as_deref(), isolated, true)
}

pub(crate) fn find_sdcpp_cli_binary_with_options(
    data_dir: &Path,
    home_dir: Option<&Path>,
    isolated: bool,
    search_system_paths: bool,
) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if !isolated {
        if let Ok(env_dir) = std::env::var("AIDT_SDCPP_RUNTIME") {
            let trimmed = env_dir.trim();
            if !trimmed.is_empty() {
                dirs.push(PathBuf::from(trimmed));
            }
        }
    }
    dirs.push(data_dir.join("runtime"));
    dirs.push(data_dir.join("sdcpp-runtime"));
    dirs.push(
        data_dir
            .join("models")
            .join("flux2-klein-4b")
            .join("sdcpp-runtime"),
    );
    dirs.push(data_dir.join("models").join("flux2-klein-4b"));

    if !isolated {
        if let Some(home) = home_dir {
            let wsx_home = home.join(".workspacex");
            dirs.push(wsx_home.join("runtime"));
            dirs.push(wsx_home.join("sdcpp-runtime"));
            dirs.push(
                wsx_home
                    .join("models")
                    .join("flux2-klein-4b")
                    .join("sdcpp-runtime"),
            );
            dirs.push(wsx_home.join("models").join("flux2-klein-4b"));
        }
        if search_system_paths {
            if let Ok(exe) = std::env::current_exe() {
                if let Some(exe_dir) = exe.parent() {
                    dirs.push(exe_dir.join("sdcpp-runtime"));
                    dirs.push(exe_dir.join("runtime"));
                    if let Some(exe_parent) = exe_dir.parent() {
                        dirs.push(exe_parent.join("sdcpp-runtime"));
                        dirs.push(exe_parent.join("runtime"));
                    }
                }
            }
            #[cfg(not(windows))]
            {
                #[cfg(target_os = "macos")]
                {
                    dirs.push(PathBuf::from(
                        "/Applications/AIDT.app/Contents/Resources/sdcpp-runtime",
                    ));
                }
                dirs.push(PathBuf::from("/opt/homebrew/bin"));
                dirs.push(PathBuf::from("/usr/local/bin"));
            }
        }
    }

    let bin_names: &[&str] = if cfg!(windows) {
        &["sd-cli.exe", "sd.exe"]
    } else {
        &["sd-cli", "sd"]
    };

    for dir in dirs {
        for name in bin_names {
            for cand in [dir.join(name), dir.join("bin").join(name)] {
                if cand.is_file() {
                    return Some(cand);
                }
            }
        }
    }

    if !isolated && search_system_paths {
        if let Some(path_os) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_os) {
                for name in bin_names {
                    let cand = dir.join(name);
                    if cand.is_file() {
                        return Some(cand);
                    }
                }
            }
        }
    }

    None
}

fn find_extracted_sd_cli_recursive(dir: &Path, bin_names: &[&str]) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(found) = find_extracted_sd_cli_recursive(&path, bin_names) {
                return Some(found);
            }
        } else if path.is_file() {
            if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
                if bin_names.iter().any(|b| b.eq_ignore_ascii_case(fname)) {
                    return Some(path);
                }
            }
        }
    }
    None
}

async fn resolve_sdcpp_release_download_url(client: &reqwest::Client) -> Result<String, String> {
    if let Ok(override_url) = std::env::var("WORKSPACEX_SDCPP_DOWNLOAD_URL") {
        let trimmed = override_url.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }

    let api_url = "https://api.github.com/repos/leejet/stable-diffusion.cpp/releases/latest";
    if let Ok(resp) = client
        .get(api_url)
        .header("User-Agent", "WorkspaceX-Core/0.3")
        .header("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(rel) = resp.json::<Value>().await {
                if let Some(assets) = rel.get("assets").and_then(|v| v.as_array()) {
                    let target_os = std::env::consts::OS;
                    let target_arch = std::env::consts::ARCH;
                    let matches_platform = |name_lower: &str| -> bool {
                        if !name_lower.ends_with(".zip") {
                            return false;
                        }
                        match (target_os, target_arch) {
                            ("macos", "aarch64") => {
                                (name_lower.contains("macos") || name_lower.contains("darwin"))
                                    && (name_lower.contains("arm64") || name_lower.contains("apple"))
                            }
                            ("macos", "x86_64") => {
                                (name_lower.contains("macos") || name_lower.contains("darwin"))
                                    && (name_lower.contains("x64") || name_lower.contains("x86_64"))
                            }
                            ("windows", _) => {
                                name_lower.contains("win")
                                    && (name_lower.contains("vulkan")
                                        || name_lower.contains("avx2")
                                        || name_lower.contains("noavx"))
                            }
                            ("linux", _) => {
                                name_lower.contains("linux")
                                    && (name_lower.contains("x64") || name_lower.contains("x86_64"))
                            }
                            _ => false,
                        }
                    };
                    for asset in assets {
                        let name = asset
                            .get("name")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_ascii_lowercase();
                        if matches_platform(&name) {
                            if let Some(url) =
                                asset.get("browser_download_url").and_then(|v| v.as_str())
                            {
                                return Ok(url.to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    Err(format!(
        "Unable to resolve official stable-diffusion.cpp (sd-cli) release asset for {}-{}. Set WORKSPACEX_SDCPP_DOWNLOAD_URL or install sd-cli manually.",
        std::env::consts::OS,
        std::env::consts::ARCH
    ))
}

/// Download and install the lightweight `stable-diffusion.cpp` (`sd-cli`) binary into
/// `{data_dir}/runtime/sd-cli` (or `sd-cli.exe` on Windows).
pub async fn install_sdcpp_cli_runtime(
    data_dir: &Path,
    client: &reqwest::Client,
) -> Result<Value, String> {
    let runtime_dir = data_dir.join("runtime");
    fs::create_dir_all(&runtime_dir)
        .map_err(|e| format!("failed to create runtime directory: {e}"))?;

    let target_name = if cfg!(windows) { "sd-cli.exe" } else { "sd-cli" };
    let target_bin = runtime_dir.join(target_name);
    if target_bin.is_file() && fs::metadata(&target_bin).map(|m| m.len() > 0).unwrap_or(false) {
        return Ok(json!({
            "ok": true,
            "runtime_ready": true,
            "runtimeReady": true,
            "alreadyInstalled": true,
            "binaryPath": target_bin.to_string_lossy(),
        }));
    }

    if let Some(existing_bin) = find_sdcpp_cli_binary(data_dir) {
        if existing_bin != target_bin && existing_bin.is_file() {
            let _ = fs::copy(&existing_bin, &target_bin);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(meta) = fs::metadata(&target_bin) {
                    let mut perms = meta.permissions();
                    perms.set_mode(0o755);
                    let _ = fs::set_permissions(&target_bin, perms);
                }
            }
            let resolved = if target_bin.is_file() {
                target_bin
            } else {
                existing_bin
            };
            return Ok(json!({
                "ok": true,
                "runtime_ready": true,
                "runtimeReady": true,
                "reusedLocal": true,
                "binaryPath": resolved.to_string_lossy(),
            }));
        }
    }

    let download_url = resolve_sdcpp_release_download_url(client).await?;
    let resp = client
        .get(&download_url)
        .header("User-Agent", "WorkspaceX-Core/0.3")
        .timeout(std::time::Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| format!("failed to download sd-cli runtime from {download_url}: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "sd-cli runtime download failed with HTTP {}",
            resp.status().as_u16()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("failed to read sd-cli runtime response body: {e}"))?;
    if bytes.is_empty() {
        return Err("downloaded sd-cli runtime payload is empty".to_string());
    }

    let is_zip = bytes.len() >= 4 && &bytes[..4] == b"PK\x03\x04";
    if is_zip {
        let tmp_zip = runtime_dir.join(format!(".sd-cli-{}.zip", uuid::Uuid::new_v4()));
        let extract_dir = runtime_dir.join(format!(".sd-cli-extract-{}", uuid::Uuid::new_v4()));
        fs::write(&tmp_zip, &bytes)
            .map_err(|e| format!("failed to write temporary sd-cli zip: {e}"))?;

        if let Err(e) = validate_zip_archive_entries(&tmp_zip) {
            let _ = fs::remove_file(&tmp_zip);
            return Err(format!("sd-cli zip archive validation failed: {e}"));
        }

        fs::create_dir_all(&extract_dir)
            .map_err(|e| format!("failed to create extraction directory: {e}"))?;

        #[cfg(not(target_os = "windows"))]
        {
            let status = std::process::Command::new("unzip")
                .args(["-oq"])
                .arg(&tmp_zip)
                .arg("-d")
                .arg(&extract_dir)
                .status()
                .map_err(|e| format!("failed to invoke unzip for sd-cli archive: {e}"))?;
            if !status.success() {
                let _ = fs::remove_file(&tmp_zip);
                let _ = fs::remove_dir_all(&extract_dir);
                return Err("unzip failed while extracting sd-cli archive".to_string());
            }
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let status = std::process::Command::new("tar.exe")
                .args(["-xf"])
                .arg(&tmp_zip)
                .arg("-C")
                .arg(&extract_dir)
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("failed to invoke tar.exe for sd-cli archive: {e}"))?;
            if !status.success() {
                let _ = fs::remove_file(&tmp_zip);
                let _ = fs::remove_dir_all(&extract_dir);
                return Err("tar.exe failed while extracting sd-cli archive".to_string());
            }
        }

        let bin_names: &[&str] = if cfg!(windows) {
            &["sd-cli.exe", "sd.exe"]
        } else {
            &["sd-cli", "sd"]
        };
        let extracted_bin = find_extracted_sd_cli_recursive(&extract_dir, bin_names);
        let Some(src_bin) = extracted_bin else {
            let _ = fs::remove_file(&tmp_zip);
            let _ = fs::remove_dir_all(&extract_dir);
            return Err("extracted archive did not contain sd-cli binary".to_string());
        };

        // Copy sibling shared libraries (.dylib / .dll / .so) if bundled alongside sd-cli.
        if let Some(src_parent) = src_bin.parent() {
            if let Ok(entries) = fs::read_dir(src_parent) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_file() || p == src_bin {
                        continue;
                    }
                    if let Some(fname) = p.file_name().and_then(|n| n.to_str()) {
                        let lower = fname.to_ascii_lowercase();
                        if lower.ends_with(".dylib")
                            || lower.ends_with(".dll")
                            || lower.ends_with(".so")
                            || lower.contains(".so.")
                        {
                            let _ = fs::copy(&p, runtime_dir.join(fname));
                        }
                    }
                }
            }
        }

        fs::copy(&src_bin, &target_bin)
            .map_err(|e| format!("failed to install sd-cli binary: {e}"))?;
        let _ = fs::remove_file(&tmp_zip);
        let _ = fs::remove_dir_all(&extract_dir);
    } else {
        let tmp_bin = runtime_dir.join(format!(".sd-cli-{}.tmp", uuid::Uuid::new_v4()));
        fs::write(&tmp_bin, &bytes)
            .map_err(|e| format!("failed to write sd-cli binary: {e}"))?;
        fs::rename(&tmp_bin, &target_bin)
            .map_err(|e| format!("failed to finalize sd-cli binary: {e}"))?;
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(&target_bin) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = fs::set_permissions(&target_bin, perms);
        }
    }

    Ok(json!({
        "ok": true,
        "runtime_ready": true,
        "runtimeReady": true,
        "alreadyInstalled": false,
        "binaryPath": target_bin.to_string_lossy(),
        "sourceUrl": download_url,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_contains_all_four_multimodal_categories_and_forbids_aidt_oss_paths() {
        let cats: Vec<&str> = CATALOG.iter().map(|c| c.category).collect();
        assert!(cats.contains(&"llm"));
        assert!(cats.contains(&"embedding"));
        assert!(cats.contains(&"stt"));
        assert!(cats.contains(&"ocr"));
        assert!(cats.contains(&"vision"));
        assert!(cats.contains(&"tts"));
        assert!(cats.contains(&"image"));

        for item in CATALOG {
            assert!(!item.repo.contains("boardx/aidt"));
            assert!(!item.id.contains("z-image"));
        }

        assert!(find_catalog_item("sensevoice-small-int8").is_some());
        assert!(find_catalog_item("qwen3-asr-0.6b-int8").is_some());
        assert!(find_catalog_item("qwen3-tts-q5-k").is_some());
        assert!(find_catalog_item("qwen3-tts-0.6b-customvoice").is_some());
        assert!(find_catalog_item("flux2-klein-4b").is_some());
        assert_eq!(
            find_catalog_item("flux-2-klein-4b").map(|c| c.id),
            Some("flux2-klein-4b")
        );
        assert!(find_catalog_item("pp-ocrv5-mobile").is_some());
        assert!(find_catalog_item("u2netp").is_some());
        assert!(find_catalog_item("depth-anything-v2-small").is_some());
        assert!(find_catalog_item("qwen3.5:4b").is_some());
        assert!(find_catalog_item("qwen3-embedding:0.6b").is_some());
    }

    #[test]
    fn voice_packs_require_runtime_binary_before_reporting_installed() {
        let dir = std::env::temp_dir().join(format!(
            "wx-models-binary-check-{}",
            uuid::Uuid::new_v4()
        ));
        let sv_dir = dir.join("qwen3-asr-0.6b-int8");
        let tts_dir = dir.join("qwen3-tts-0.6b-customvoice");
        fs::create_dir_all(sv_dir.join("tokenizer")).unwrap();
        fs::create_dir_all(&tts_dir).unwrap();

        // Populate .complete.json and Qwen3-ASR model files WITHOUT sherpa-onnx-offline / speech binaries
        fs::write(sv_dir.join("conv_frontend.onnx"), b"conv").unwrap();
        fs::write(sv_dir.join("encoder.int8.onnx"), b"enc").unwrap();
        fs::write(sv_dir.join("decoder.int8.onnx"), b"dec").unwrap();
        fs::write(sv_dir.join("tokenizer").join("vocab.json"), b"{}").unwrap();
        fs::write(sv_dir.join(".complete.json"), br#"{"completed":true}"#).unwrap();
        fs::write(tts_dir.join("model.gguf"), b"gguf").unwrap();
        fs::write(tts_dir.join(".complete.json"), br#"{"completed":true}"#).unwrap();

        let mut pulls = HashMap::new();
        merge_disk_resumable_pulls(&mut pulls, &dir);

        assert_ne!(
            pulls.get("qwen3-asr-0.6b-int8").map(|p| p.status.as_str()),
            Some("installed"),
            "qwen3-asr-0.6b-int8 must not report installed when sherpa-onnx-offline is missing"
        );
        assert_ne!(
            pulls.get("qwen3-tts-0.6b-customvoice").map(|p| p.status.as_str()),
            Some("installed"),
            "qwen3-tts-0.6b-customvoice must not report installed when speech binary is missing"
        );

        // Once sherpa-onnx-offline is present, Qwen3-ASR layout is recognized as installed
        let bin_dir = sv_dir.join("bin");
        fs::create_dir_all(&bin_dir).unwrap();
        let bin = bin_dir.join(voice::sherpa_binary_name());
        fs::write(&bin, b"bin").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let item = find_catalog_item("qwen3-asr-0.6b-int8").unwrap();
            assert!(!is_model_dir_ready(item, &sv_dir));
            assert_eq!(voice::voice_status(&dir, &dir)["sttReady"], false);
            fs::set_permissions(bin, fs::Permissions::from_mode(0o755)).unwrap();
        }

        let mut pulls2 = HashMap::new();
        merge_disk_resumable_pulls(&mut pulls2, &dir);
        assert_eq!(
            pulls2.get("qwen3-asr-0.6b-int8").map(|p| p.status.as_str()),
            Some("installed")
        );

        // Also verify legacy SenseVoice layout (model.int8.onnx + tokens.txt + binary) is recognized
        let legacy_dir = std::env::temp_dir().join(format!(
            "wx-models-legacy-sv-check-{}",
            uuid::Uuid::new_v4()
        ));
        let legacy_sv = legacy_dir.join("qwen3-asr-0.6b-int8");
        fs::create_dir_all(legacy_sv.join("bin")).unwrap();
        let legacy_bin = legacy_sv.join("bin").join(voice::sherpa_binary_name());
        fs::write(&legacy_bin, b"bin").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(legacy_bin, fs::Permissions::from_mode(0o755)).unwrap();
        }
        fs::write(legacy_sv.join("model.int8.onnx"), b"onnx").unwrap();
        fs::write(legacy_sv.join("tokens.txt"), b"tok 0\n").unwrap();

        let mut pulls3 = HashMap::new();
        merge_disk_resumable_pulls(&mut pulls3, &legacy_dir);
        assert_eq!(
            pulls3.get("qwen3-asr-0.6b-int8").map(|p| p.status.as_str()),
            Some("installed")
        );

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&legacy_dir);
    }

    #[test]
    fn pinned_pack_specs_eliminate_over_download_and_match_catalog_estimates() {
        let ocr = find_catalog_item("pp-ocrv5-mobile").unwrap();
        assert_eq!(ocr.repo, "PaddlePaddle/PP-OCRv5_mobile_det_onnx");
        assert_eq!(ocr.size_label, "21.58 MB");
        assert_eq!(ocr.estimated_bytes, 21_584_560);
        let ocr_sum: u64 = PP_OCRV5_MOBILE_PACK_FILES.iter().map(|s| s.expected_size).sum();
        assert_eq!(PP_OCRV5_MOBILE_PACK_FILES.len(), 5);
        assert_eq!(ocr_sum, ocr.estimated_bytes);

        let u2 = find_catalog_item("u2netp").unwrap();
        assert_eq!(u2.repo, "BritishWerewolf/U-2-Netp");
        assert_eq!(u2.size_label, "4.58 MB");
        assert_eq!(u2.estimated_bytes, 4_575_687);
        let u2_sum: u64 = U2NETP_PACK_FILES.iter().map(|s| s.expected_size).sum();
        assert_eq!(U2NETP_PACK_FILES.len(), 3);
        assert_eq!(u2_sum, u2.estimated_bytes);

        let depth = find_catalog_item("depth-anything-v2-small").unwrap();
        assert_eq!(depth.repo, "onnx-community/depth-anything-v2-small");
        assert_eq!(depth.size_label, "99.06 MB");
        assert_eq!(depth.estimated_bytes, 99_061_338);
        let depth_sum: u64 = DEPTH_ANYTHING_V2_SMALL_PACK_FILES
            .iter()
            .map(|s| s.expected_size)
            .sum();
        assert_eq!(DEPTH_ANYTHING_V2_SMALL_PACK_FILES.len(), 3);
        assert_eq!(depth_sum, depth.estimated_bytes);

        let flux = find_catalog_item("flux2-klein-4b").unwrap();
        assert_eq!(flux.size_label, "5.06 GB");
        assert_eq!(flux.estimated_bytes, 5_437_805_780);
        let flux_sum: u64 = FLUX2_KLEIN_4B_PACK_FILES.iter().map(|s| s.expected_size).sum();
        assert_eq!(flux_sum, flux.estimated_bytes);

        let tts = find_catalog_item("qwen3-tts-0.6b-customvoice").unwrap();
        assert_eq!(tts.repo, "sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF");
        assert_eq!(tts.size_label, "880.69 MB");
        assert_eq!(tts.estimated_bytes, 880_686_079);

        let asr = find_catalog_item("qwen3-asr-0.6b-int8").unwrap();
        assert_eq!(
            asr.repo,
            "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25"
        );
        assert_eq!(QWEN3_ASR_PACK_FILES.len(), 6);
        let asr_hf_sum: u64 = QWEN3_ASR_PACK_FILES.iter().map(|s| s.expected_size).sum();
        assert_eq!(asr_hf_sum, 987_015_347);
    }

    #[test]
    fn pull_progress_serializes_both_snake_and_camel_case_fields() {
        let p = ModelPullProgress {
            model: "qwen3.5:4b".to_string(),
            status: "downloading".to_string(),
            message: "pulling".to_string(),
            downloaded_bytes: 1024,
            total_bytes: 4096,
            percent: 25,
            speed_bps: 512,
            resumable: true,
            error: None,
            error_code: None,
            available_disk_bytes: None,
            required_disk_bytes: None,
            shortfall_bytes: None,
            updated_at: 123456,
        };
        let v = serde_json::to_value(&p).unwrap();
        assert_eq!(v["downloaded_bytes"], 1024);
        assert_eq!(v["downloadedBytes"], 1024);
        assert_eq!(v["completedBytes"], 1024);
        assert_eq!(v["total_bytes"], 4096);
        assert_eq!(v["totalBytes"], 4096);
        assert_eq!(v["speed_bps"], 512);
        assert_eq!(v["speedBps"], 512);

        let disk_err = ModelPullProgress {
            model: "flux2-klein-4b".to_string(),
            status: "error".to_string(),
            message: "INSUFFICIENT_DISK_SPACE".to_string(),
            downloaded_bytes: 0,
            total_bytes: 5_437_805_780,
            percent: 0,
            speed_bps: 0,
            resumable: true,
            error: Some("INSUFFICIENT_DISK_SPACE".to_string()),
            error_code: Some("INSUFFICIENT_DISK_SPACE".to_string()),
            available_disk_bytes: Some(1_000),
            required_disk_bytes: Some(5_000),
            shortfall_bytes: None,
            updated_at: 123456,
        };
        let dv = serde_json::to_value(&disk_err).unwrap();
        assert_eq!(dv["errorCode"], "INSUFFICIENT_DISK_SPACE");
        assert_eq!(dv["availableDiskBytes"], 1_000);
        assert_eq!(dv["availableBytes"], 1_000);
        assert_eq!(dv["requiredDiskBytes"], 5_000);
        assert_eq!(dv["requiredBytes"], 5_000);
        assert_eq!(dv["shortfallBytes"], 4_000);
        assert_eq!(dv["shortfallDiskBytes"], 4_000);
    }

    #[test]
    fn pp_ocrv5_dual_layout_resolver_and_qwen35_4b_mlx_matching() {
        let base = std::env::temp_dir().join(format!(
            "wsx-pp-ocrv5-dual-layout-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let ocr_item = find_catalog_item("pp-ocrv5-mobile").expect("pp-ocrv5-mobile item");

        // 1. Empty dir with ONLY .complete.json (zero .onnx files) must NOT be ready!
        let empty_marker_dir = base.join("empty-marker");
        fs::create_dir_all(&empty_marker_dir).unwrap();
        fs::write(empty_marker_dir.join(".complete.json"), br#"{"completed":true}"#).unwrap();
        assert!(resolve_pp_ocrv5_model_files(&empty_marker_dir).is_none());
        assert!(
            !is_model_dir_ready(ocr_item, &empty_marker_dir),
            ".complete.json-only directory with 0 .onnx files must be rejected"
        );

        // 2. Synthetic backward-compatible test dir (`det.onnx + .complete.json`) stays ready
        let synth_dir = base.join("synthetic");
        fs::create_dir_all(&synth_dir).unwrap();
        fs::write(synth_dir.join("det.onnx"), b"synthetic-det").unwrap();
        fs::write(synth_dir.join(".complete.json"), br#"{"completed":true}"#).unwrap();
        assert!(is_model_dir_ready(ocr_item, &synth_dir));

        // 3. Nested `monkt/paddleocr-onnx` layout (`detection/v5/det.onnx` + `languages/chinese/{rec.onnx,dict.txt}`)
        let nested_dir = base.join("nested-paddleocr");
        fs::create_dir_all(nested_dir.join("detection").join("v5")).unwrap();
        fs::create_dir_all(nested_dir.join("languages").join("chinese")).unwrap();
        fs::write(
            nested_dir.join("detection").join("v5").join("det.onnx"),
            b"v5-det",
        )
        .unwrap();
        fs::write(
            nested_dir.join("languages").join("chinese").join("rec.onnx"),
            b"zh-rec",
        )
        .unwrap();
        fs::write(
            nested_dir.join("languages").join("chinese").join("dict.txt"),
            b"a\nb\n",
        )
        .unwrap();
        let resolved_nested =
            resolve_pp_ocrv5_model_files(&nested_dir).expect("resolve nested pp-ocrv5");
        assert_eq!(
            resolved_nested.det_onnx,
            nested_dir.join("detection").join("v5").join("det.onnx")
        );
        assert_eq!(
            resolved_nested.rec_onnx,
            nested_dir.join("languages").join("chinese").join("rec.onnx")
        );
        assert_eq!(
            resolved_nested.dict_txt,
            nested_dir.join("languages").join("chinese").join("dict.txt")
        );
        assert!(is_model_dir_ready(ocr_item, &nested_dir));

        // 4. Flat layout (`det.onnx`, `rec.onnx`, `dict.txt`) takes precedence over nested files
        fs::write(nested_dir.join("det.onnx"), b"flat-det").unwrap();
        fs::write(nested_dir.join("rec.onnx"), b"flat-rec").unwrap();
        fs::write(nested_dir.join("dict.txt"), b"flat-dict").unwrap();
        let resolved_flat =
            resolve_pp_ocrv5_model_files(&nested_dir).expect("resolve flat pp-ocrv5 first");
        assert_eq!(resolved_flat.det_onnx, nested_dir.join("det.onnx"));
        assert_eq!(resolved_flat.rec_onnx, nested_dir.join("rec.onnx"));
        assert_eq!(resolved_flat.dict_txt, nested_dir.join("dict.txt"));

        // 5. Apple Silicon MLX `qwen3.5:4b-mlx` matches catalog `qwen3.5:4b`
        let llm_item = find_catalog_item("qwen3.5:4b").expect("qwen3.5:4b item");
        assert!(ollama_model_matches("qwen3.5:4b", llm_item));
        assert!(ollama_model_matches("qwen3.5:4b-mlx", llm_item));
        assert!(ollama_model_matches("qwen3.5:4b-mlx:latest", llm_item));
        assert!(!ollama_model_matches("qwen3.5:2b-mlx", llm_item));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn find_sdcpp_cli_binary_and_flux_catalog_runtime_ready() {
        let base = std::env::temp_dir().join(format!("wsx-sdcli-test-{}", uuid::Uuid::new_v4()));
        let data_dir = base.join("wsx-data");
        let models_dir = data_dir.join("models");
        let home_dir = base.join("home");
        fs::create_dir_all(&models_dir).unwrap();
        fs::create_dir_all(&home_dir).unwrap();

        let bin_name = if cfg!(windows) { "sd-cli.exe" } else { "sd-cli" };

        // 1. Not found when empty
        assert!(find_sdcpp_cli_binary_with_options(&data_dir, Some(&home_dir), false, false).is_none());

        // 2. Found in ~/.workspacex/runtime/sd-cli
        let home_bin = home_dir.join(".workspacex").join("runtime").join(bin_name);
        fs::create_dir_all(home_bin.parent().unwrap()).unwrap();
        fs::write(&home_bin, b"stub").unwrap();
        assert_eq!(
            find_sdcpp_cli_binary_with_options(&data_dir, Some(&home_dir), false, false),
            Some(home_bin.clone())
        );
        // Isolated mode ignores ~/.workspacex
        assert!(find_sdcpp_cli_binary_with_options(&data_dir, Some(&home_dir), true, false).is_none());

        // 3. Found in {data_dir}/models/flux2-klein-4b/sdcpp-runtime/sd-cli
        let flux_rt_bin = models_dir
            .join("flux2-klein-4b")
            .join("sdcpp-runtime")
            .join(bin_name);
        fs::create_dir_all(flux_rt_bin.parent().unwrap()).unwrap();
        fs::write(&flux_rt_bin, b"stub").unwrap();
        assert_eq!(
            find_sdcpp_cli_binary_with_options(&data_dir, Some(&home_dir), false, false),
            Some(flux_rt_bin)
        );

        // 4. {data_dir}/runtime/sd-cli takes precedence and marks flux2-klein-4b runtime_ready=true
        let rt_bin = data_dir.join("runtime").join(bin_name);
        fs::create_dir_all(rt_bin.parent().unwrap()).unwrap();
        fs::write(&rt_bin, b"stub").unwrap();
        assert_eq!(
            find_sdcpp_cli_binary_with_options(&data_dir, Some(&home_dir), false, false),
            Some(rt_bin)
        );

        let pulls = HashMap::new();
        let hw = json!({});
        let catalog = build_catalog_status_with_roots(&[], &pulls, &data_dir, &models_dir, &[], &hw);
        let flux = catalog
            .iter()
            .find(|item| item.get("id").and_then(|v| v.as_str()) == Some("flux2-klein-4b"))
            .expect("flux2-klein-4b must exist in catalog");
        assert_eq!(flux.get("runtime_ready").and_then(|v| v.as_bool()), Some(true));
        assert_eq!(flux.get("runtimeReady").and_then(|v| v.as_bool()), Some(true));

        let _ = fs::remove_dir_all(&base);
    }
}
