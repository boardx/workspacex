//! Multimodal Local Model Catalog & HTTP-Range Resumable Download Manager
//!
//! Ported from `crates/aidt-engine/src/models.rs` into WorkSpaceX with:
//! - Text LLMs (Ollama): `hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M`, `qwen3.5:4b`, `qwen3.5:4b-mlx`, `qwen3.5:2b`
//! - Embedding (Ollama): `qwen3-embedding:0.6b`
//! - Speech Recognition (STT): `sensevoice-small-int8`
//! - Speech Synthesis (TTS): `qwen3-tts-q5-k`
//! - Image Generation: `flux2-klein-4b`
//!
//! Hard R3 constraint: WorkSpaceX downloads strictly target `~/.workspacex/models/<subdir>/`
//! (`WORKSPACEX_DATA_DIR/models/`) and NEVER write to `~/.aidt/` or reference `oss://cn-boardx/aidt/`.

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

#[derive(Clone, Debug)]
pub struct CatalogItem {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,       // "llm" | "embedding" | "stt" | "tts" | "image"
    pub category_label: &'static str,
    pub provider: &'static str,       // "ollama" | "hf-repo" | "qwen3-tts-pack" | "flux2-klein-pack"
    pub ollama_model: &'static str,
    pub repo: &'static str,
    pub local_subdir: &'static str,
    pub description: &'static str,
    pub size_label: &'static str,
    pub estimated_bytes: u64,
    pub recommended: bool,
    pub install_tier: &'static str,       // "default" | "recommended" | "optional"
    pub install_tier_label: &'static str, // "默认必装" | "建议下载" | "可选按需"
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
        repo: "csukuangfj/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        local_subdir: "qwen3-asr-0.6b-int8",
        description: "中文增强，sherpa-onnx 压缩包。复转结果与原音可对照",
        size_label: "878.70 MB",
        estimated_bytes: 921_380_000,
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
        repo: "monkt/paddleocr-onnx",
        local_subdir: "pp-ocrv5-mobile",
        description: "中文增强，包含检测、识别及配置。保留页码和文字位置",
        size_label: "21.75 MB",
        estimated_bytes: 22_806_528,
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
        repo: "skytnt/u2netp-onnx",
        local_subdir: "u2netp",
        description: "ONNX Runtime，保留原图和可撤销掩膜",
        size_label: "4.57 MB",
        estimated_bytes: 4_791_992,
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
        size_label: "5.21 GB",
        estimated_bytes: 5_594_194_903,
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
        repo: "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice",
        local_subdir: "qwen3-tts-0.6b-customvoice",
        description: "按需下载，包含主模型和语音 tokenizer",
        size_label: "2.49 GB",
        estimated_bytes: 2_673_617_142,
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
        size_label: "99.17 MB",
        estimated_bytes: 103_987_282,
        recommended: false,
        install_tier: "optional",
        install_tier_label: "按需下载",
    },
];

#[derive(Debug, Clone, Deserialize)]
pub struct ModelPullProgress {
    pub model: String,
    pub status: String, // "idle" | "downloading" | "paused" | "installed" | "error"
    pub message: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u64,
    pub speed_bps: u64,
    pub resumable: bool,
    pub error: Option<String>,
    pub updated_at: u64,
}

impl Serialize for ModelPullProgress {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        use serde::ser::SerializeStruct;
        let mut s = serializer.serialize_struct("ModelPullProgress", 14)?;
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
        other => other,
    };
    CATALOG
        .iter()
        .find(|c| c.id == trimmed || c.id == normalized || (!c.ollama_model.is_empty() && c.ollama_model == normalized))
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
        let chip_str = std::env::var("PROCESSOR_IDENTIFIER")
            .unwrap_or_else(|_| format!("Windows CPU ({})", arch));
        let mem_bytes: u64 = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory",
            ])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(16 * 1024 * 1024 * 1024);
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
                "size": "878.70 MB",
                "reason_zh": "中文增强，sherpa-onnx 压缩包。复转结果与原音可对照",
                "reason_en": "Chinese enhancement: Qwen3-ASR 0.6B INT8 via sherpa-onnx"
            },
            {
                "id": "pp-ocrv5-mobile",
                "role": "ocr",
                "required": false,
                "size": "21.75 MB",
                "reason_zh": "中文增强，包含检测、识别及配置。保留页码和文字位置",
                "reason_en": "Chinese enhancement: PP-OCRv5 mobile detection & recognition"
            },
            {
                "id": "u2netp",
                "role": "vision",
                "required": false,
                "size": "4.57 MB",
                "reason_zh": "ONNX Runtime，保留原图和可撤销掩膜",
                "reason_en": "One-click background removal via ONNX Runtime"
            },
            {
                "id": "flux2-klein-4b",
                "role": "image",
                "required": false,
                "size": "5.21 GB",
                "reason_zh": "按设备选装，包含扩散模型、文本编码器和解码器",
                "reason_en": "Optional by device: FLUX.2 Klein 4B Q4 storyboard & editing"
            },
            {
                "id": "qwen3-tts-0.6b-customvoice",
                "role": "tts",
                "required": false,
                "size": "2.49 GB",
                "reason_zh": "按需下载，包含主模型和语音 tokenizer",
                "reason_en": "On-demand: Qwen3-TTS 0.6B CustomVoice"
            },
            {
                "id": "depth-anything-v2-small",
                "role": "vision",
                "required": false,
                "size": "99.17 MB",
                "reason_zh": "按需下载，推断相对深度，分层结果由用户调整",
                "reason_en": "On-demand: Depth Anything V2 Small spatial layering"
            }
        ]
    })
}

/// Inspects a model pack directory on disk: returns `(total_bytes_on_disk, has_part_file, has_complete_marker)`.
pub fn dir_bytes_and_parts(dir: &Path) -> (u64, bool, bool) {
    let mut total = 0u64;
    let mut has_part = false;
    let complete = dir.join(".complete.json").is_file();
    fn walk(p: &Path, total: &mut u64, has_part: &mut bool) {
        if let Ok(entries) = fs::read_dir(p) {
            for e in entries.flatten() {
                let ep = e.path();
                if ep.is_dir() {
                    walk(&ep, total, has_part);
                } else if let Ok(meta) = e.metadata() {
                    *total += meta.len();
                    if ep.extension().and_then(|x| x.to_str()) == Some("part") {
                        *has_part = true;
                    }
                }
            }
        }
    }
    if dir.is_dir() {
        walk(dir, &mut total, &mut has_part);
    }
    (total, has_part, complete)
}

pub fn build_catalog_status(
    installed_ollama: &[String],
    pulls: &HashMap<String, ModelPullProgress>,
    root_dir: &Path,
    models_dir: &Path,
    hw: &Value,
) -> Vec<Value> {
    let is_apple_silicon = cfg!(target_os = "macos") && std::env::consts::ARCH == "aarch64";
    let sensevoice_ready = voice::find_sensevoice_runtime(root_dir, models_dir).is_some();
    let qwen_tts_ready = voice::find_qwen_runtime(root_dir, models_dir).is_some();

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
                installed = installed_ollama.iter().any(|n| {
                    n == item.ollama_model
                        || (item.id == "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M" && n == "qwen3.5:9b")
                });
                if installed && status != "downloading" {
                    status = "installed".to_string();
                    downloaded = total;
                    percent_f64 = 100.0;
                    resumable = false;
                }
            } else {
                let dir = models_dir.join(item.local_subdir);
                local_path = dir.to_string_lossy().to_string();
                let (disk_bytes, has_part, complete) = dir_bytes_and_parts(&dir);

                let is_item_installed = match item.id {
                    "sensevoice-small-int8" => sensevoice_ready,
                    "qwen3-tts-q5-k" => qwen_tts_ready,
                    _ => complete,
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

            json!({
                "id": item.id,
                "name": item.name,
                "category": item.category,
                "categoryLabel": item.category_label,
                "provider": item.provider,
                "ollamaModel": item.ollama_model,
                "repo": item.repo,
                "localSubdir": item.local_subdir,
                "description": item.description,
                "sizeLabel": item.size_label,
                "recommended": item.recommended,
                "installTier": item.install_tier,
                "installTierLabel": item.install_tier_label,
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
            })
        })
        .collect()
}

pub fn merge_disk_resumable_pulls(
    pulls: &mut HashMap<String, ModelPullProgress>,
    models_dir: &Path,
) {
    for item in CATALOG {
        if item.provider == "ollama" || item.local_subdir.is_empty() {
            continue;
        }
        if pulls.contains_key(item.id) {
            continue;
        }
        let dir = models_dir.join(item.local_subdir);
        let (bytes, has_part, complete) = dir_bytes_and_parts(&dir);
        let pack_ready = match item.id {
            "qwen3-asr-0.6b-int8" | "sensevoice-small-int8" => {
                voice::find_sensevoice_binary_in_dir(&dir).is_some()
                    && ((dir.join("model.int8.onnx").is_file() && dir.join("tokens.txt").is_file())
                        || (dir.join("sensevoice").join("model.int8.onnx").is_file()
                            && dir.join("sensevoice").join("tokens.txt").is_file()))
            }
            "qwen3-tts-0.6b-customvoice" | "qwen3-tts-q5-k" => {
                let bin = dir.join(if cfg!(windows) { "speech.exe" } else { "speech" });
                let model = dir.join("model.gguf");
                bin.is_file()
                    && model.is_file()
                    && fs::metadata(&model).map(|m| m.len()).unwrap_or(0) >= 100 * 1024 * 1024
            }
            _ => complete,
        };
        if pack_ready {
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
                    updated_at: now_ms(),
                },
            );
        } else if has_part || bytes > 0 {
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
    let catalog_opt = find_catalog_item(&model_id);

    tokio::spawn(async move {
        if let Some(item) = catalog_opt {
            if item.provider != "ollama" {
                let res = match item.provider {
                    "sensevoice-pack" => {
                        download_sensevoice_pack_resumable(
                            &client,
                            item,
                            &models_dir,
                            &clean_mirror,
                            &model_id,
                            &pulls_map,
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
                        )
                        .await
                    }
                };
                match res {
                    Ok(total_done) => {
                        update_pull_progress(&pulls_map, &model_id, |st| {
                            st.status = "installed".to_string();
                            st.message = "已安装就绪".to_string();
                            st.downloaded_bytes = total_done.max(st.downloaded_bytes);
                            st.total_bytes = total_done.max(st.total_bytes);
                            st.percent = 100;
                            st.speed_bps = 0;
                            st.resumable = false;
                            st.error = None;
                            st.updated_at = now_ms();
                        });
                    }
                    Err(e) => {
                        update_pull_progress(&pulls_map, &model_id, |st| {
                            st.status = "error".to_string();
                            st.message = e.clone();
                            st.speed_bps = 0;
                            st.resumable = true;
                            st.error = Some(e);
                            st.updated_at = now_ms();
                        });
                    }
                }
                return;
            }
        }

        // Ollama pull path (streaming `/api/pull`)
        let ollama_name = catalog_opt
            .map(|c| c.ollama_model.to_string())
            .unwrap_or_else(|| model_id.strip_prefix("ollama:").unwrap_or(&model_id).to_string());
        pull_ollama_streaming(&client, &ollama_base, &model_id, &ollama_name, &pulls_map).await;
    })
}

fn normalize_mirror(mirror: Option<&str>) -> String {
    if let Some(m) = mirror.map(str::trim).filter(|s| !s.is_empty()) {
        return m.trim_end_matches('/').to_string();
    }
    if let Ok(env_m) = std::env::var("WORKSPACEX_HF_MIRROR") {
        let t = env_m.trim().trim_end_matches('/');
        if !t.is_empty() {
            return t.to_string();
        }
    }
    "https://hf-mirror.com".to_string()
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
            updated_at: now_ms(),
        });
        f(entry);
    }
}

async fn pull_ollama_streaming(
    client: &Client,
    ollama_base: &str,
    model_id: &str,
    ollama_name: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) {
    let url = format!("{}/api/pull", ollama_base.trim_end_matches('/'));
    let resp = match client
        .post(&url)
        .json(&json!({ "name": ollama_name, "stream": true }))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            let code = r.status().as_u16();
            update_pull_progress(pulls_map, model_id, |st| {
                st.status = "error".to_string();
                st.message = format!("Ollama 返回 HTTP {code}");
                st.speed_bps = 0;
                st.resumable = true;
                st.error = Some(format!("ollama returned HTTP {code}"));
                st.updated_at = now_ms();
            });
            return;
        }
        Err(e) => {
            update_pull_progress(pulls_map, model_id, |st| {
                st.status = "error".to_string();
                st.message = "无法连接本机 Ollama 服务".to_string();
                st.speed_bps = 0;
                st.resumable = true;
                st.error = Some(format!("无法连接本机 Ollama 服务: {e}"));
                st.updated_at = now_ms();
            });
            return;
        }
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

async fn download_hf_repo_files(
    client: &Client,
    item: &CatalogItem,
    target_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<(u64, u64), String> {
    fs::create_dir_all(target_dir).map_err(|e| e.to_string())?;

    let tree_url = format!("{mirror}/api/models/{}/tree/main?recursive=true", item.repo);
    let tree_res = client
        .get(&tree_url)
        .send()
        .await
        .map_err(|e| format!("获取模型清单失败：{e}"))?;
    if !tree_res.status().is_success() {
        return Err(format!("获取模型清单失败 HTTP {}", tree_res.status()));
    }
    let tree: Vec<Value> = tree_res.json().await.map_err(|e| e.to_string())?;

    let files: Vec<(String, u64)> = tree
        .into_iter()
        .filter(|e| e.get("type").and_then(|v| v.as_str()) == Some("file"))
        .filter_map(|e| {
            let p = e.get("path").and_then(|v| v.as_str())?.to_string();
            let sz = e.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
            let keep = p.ends_with(".onnx")
                || p.ends_with(".safetensors")
                || p.ends_with(".json")
                || p.ends_with(".txt")
                || p.ends_with(".model")
                || p.ends_with(".bin")
                || p.ends_with(".gguf");
            if keep && !p.starts_with('.') {
                Some((p, sz))
            } else {
                None
            }
        })
        .collect();

    if files.is_empty() {
        return Err("模型仓库未返回可下载文件。".to_string());
    }

    let total_all: u64 = files.iter().map(|(_, s)| *s).sum();
    let total_est = if total_all > 0 {
        total_all
    } else {
        item.estimated_bytes
    };
    update_pull_progress(pulls_map, model_id, |st| {
        st.total_bytes = total_est;
    });

    let mut completed_prefix: u64 = 0;
    for (rel_path, expected_size) in &files {
        let final_path = target_dir.join(rel_path);
        if let Some(parent) = final_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if final_path.is_file() {
            let sz = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
            if *expected_size == 0 || sz >= *expected_size {
                completed_prefix += sz;
                continue;
            }
        }

        let dl_url = format!("{mirror}/{}/resolve/main/{rel_path}", item.repo);
        let written = download_single_file_resumable(
            client,
            &dl_url,
            &final_path,
            rel_path,
            model_id,
            completed_prefix,
            total_est,
            pulls_map,
        )
        .await?;
        completed_prefix += written;
    }

    Ok((completed_prefix, total_est))
}

async fn download_hf_repo_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    let target_dir = models_dir.join(item.local_subdir);
    let (completed_prefix, _) =
        download_hf_repo_files(client, item, &target_dir, mirror, model_id, pulls_map).await?;

    fs::write(
        target_dir.join(".complete.json"),
        serde_json::to_string_pretty(&json!({
            "id": item.id,
            "repo": item.repo,
            "completed": true
        }))
        .unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;

    Ok(completed_prefix)
}

fn is_custom_mirror(mirror: &str) -> bool {
    let trimmed = mirror.trim().trim_end_matches('/');
    !trimmed.is_empty()
        && trimmed != "https://hf-mirror.com"
        && trimmed != "https://huggingface.co"
}

async fn download_sensevoice_pack_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    let target_dir = models_dir.join(item.local_subdir);
    let (mut completed_prefix, total_est) =
        download_hf_repo_files(client, item, &target_dir, mirror, model_id, pulls_map).await?;

    if voice::find_sensevoice_binary_in_dir(&target_dir).is_none() {
        let archive_name: &str = {
            #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
            {
                "sherpa-onnx-v2.0.4-osx-arm64-static.tar.bz2"
            }
            #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
            {
                "sherpa-onnx-v2.0.4-osx-x64-static.tar.bz2"
            }
            #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
            {
                "sherpa-onnx-v2.0.4-win-x64-shared-MT-Release-no-tts.tar.bz2"
            }
            #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
            {
                "sherpa-onnx-v2.0.4-linux-x64-static.tar.bz2"
            }
            #[cfg(not(any(
                all(target_os = "macos", target_arch = "aarch64"),
                all(target_os = "macos", target_arch = "x86_64"),
                all(target_os = "windows", target_arch = "x86_64"),
                all(target_os = "linux", target_arch = "x86_64"),
            )))]
            {
                return Err("当前系统架构暂不支持预编译 sherpa-onnx 运行时".to_string());
            }
        };

        let archive_url = std::env::var("WORKSPACEX_STT_RUNTIME_ARCHIVE_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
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

        let archive_path = target_dir.join(archive_name);
        let written = download_single_file_resumable(
            client,
            &archive_url,
            &archive_path,
            archive_name,
            model_id,
            completed_prefix,
            total_est,
            pulls_map,
        )
        .await?;
        completed_prefix += written;

        update_pull_progress(pulls_map, model_id, |st| {
            st.message = format!("正在解压 {archive_name}…");
            st.speed_bps = 0;
        });

        let tar_cmd = if cfg!(target_os = "windows") { "tar.exe" } else { "tar" };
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
        if !strip_ok || voice::find_sensevoice_binary_in_dir(&target_dir).is_none() {
            let mut cmd_flat = std::process::Command::new(tar_cmd);
            cmd_flat.args(["-xf"]).arg(&archive_path).arg("-C").arg(&target_dir);
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd_flat.creation_flags(CREATE_NO_WINDOW);
            }
            let flat_ok = cmd_flat.status().map(|s| s.success()).unwrap_or(false);
            if !flat_ok {
                let _ = fs::remove_file(&archive_path);
                return Err(format!("解压 sherpa-onnx 运行时失败 ({archive_name})"));
            }
        }
        let _ = fs::remove_file(&archive_path);

        let bin_path = voice::find_sensevoice_binary_in_dir(&target_dir)
            .ok_or_else(|| "解压完成但未找到 sherpa-onnx-offline 可执行文件".to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&bin_path) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = fs::set_permissions(&bin_path, perms);
            }
        }
        #[cfg(not(unix))]
        let _ = bin_path;
    }

    fs::write(
        target_dir.join(".complete.json"),
        serde_json::to_string_pretty(&json!({
            "id": item.id,
            "repo": item.repo,
            "engine": "sherpa-onnx",
            "completed": true
        }))
        .unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;

    Ok(completed_prefix)
}

async fn download_flux2_pack_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    let target_dir = models_dir.join(item.local_subdir);
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;

    let pack_files: &[(&str, &str, &str, u64)] = &[
        (
            "unsloth/FLUX.2-klein-4B-GGUF",
            "flux-2-klein-4b-Q4_K_M.gguf",
            "flux-2-klein-4b-Q4_K_M.gguf",
            2_604_311_104,
        ),
        (
            "unsloth/Qwen3-4B-Instruct-2507-GGUF",
            "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
            "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
            2_497_281_120,
        ),
        (
            "Comfy-Org/flux2-dev",
            "split_files/vae/flux2-vae.safetensors",
            "flux2-vae.safetensors",
            336_213_556,
        ),
    ];

    let total_all: u64 = pack_files.iter().map(|(_, _, _, sz)| *sz).sum();
    update_pull_progress(pulls_map, model_id, |st| {
        st.total_bytes = total_all;
    });

    let mut completed_prefix: u64 = 0;
    for (repo, remote_rel, local_name, expected_size) in pack_files {
        let final_path = target_dir.join(local_name);
        if final_path.is_file() {
            let sz = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
            if sz >= *expected_size {
                completed_prefix += sz;
                continue;
            }
        }
        let dl_url = format!("{mirror}/{repo}/resolve/main/{remote_rel}");
        let written = download_single_file_resumable(
            client,
            &dl_url,
            &final_path,
            local_name,
            model_id,
            completed_prefix,
            total_all,
            pulls_map,
        )
        .await?;
        completed_prefix += written;
    }

    fs::write(
        target_dir.join(".complete.json"),
        serde_json::to_string_pretty(&json!({
            "id": item.id,
            "engine": "stable-diffusion.cpp",
            "model": "FLUX.2-klein-4B-Q4_K_M",
            "completed": true
        }))
        .unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;

    Ok(completed_prefix)
}

async fn download_qwen3_tts_pack_resumable(
    client: &Client,
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    model_id: &str,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    let target_dir = models_dir.join(item.local_subdir);
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;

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
            return Err("当前系统架构暂不支持预编译 speech.cpp 运行时（需要 Apple Silicon macOS / Windows x64 / Linux x64）".to_string());
        }
    };

    const MODEL_REMOTE_FILE: &str = "Qwen3-TTS-12Hz-0.6B-CustomVoice-Q5_K.gguf";
    const MODEL_EXPECTED_SIZE: u64 = 873_894_144;
    let total_all = runtime_expected_size + MODEL_EXPECTED_SIZE;

    update_pull_progress(pulls_map, model_id, |st| {
        st.total_bytes = total_all;
    });

    let mut completed_prefix: u64 = 0;
    let speech_bin = target_dir.join(if cfg!(windows) { "speech.exe" } else { "speech" });
    if speech_bin.is_file() {
        completed_prefix += runtime_expected_size;
    } else {
        let zip_path = target_dir.join(runtime_archive);
        let gh_zip_url = std::env::var("WORKSPACEX_SPEECH_RUNTIME_ARCHIVE_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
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
        download_single_file_resumable(
            client,
            &gh_zip_url,
            &zip_path,
            runtime_archive,
            model_id,
            completed_prefix,
            total_all,
            pulls_map,
        )
        .await?;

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
                .map_err(|e| format!("解压 speech.cpp 运行时失败（缺少 unzip）：{e}"))?;
            if !status.success() {
                return Err("解压 speech.cpp 运行时压缩包失败".to_string());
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
                    return Err("解压 Windows speech.cpp 运行时失败".to_string());
                }
            }
        }
        let _ = fs::remove_file(&zip_path);
        if !speech_bin.is_file() {
            return Err("解压完成但未找到 speech 可执行文件".to_string());
        }
        completed_prefix += runtime_expected_size;
    }

    let model_path = target_dir.join("model.gguf");
    let model_ready = model_path.is_file()
        && fs::metadata(&model_path).map(|m| m.len()).unwrap_or(0) >= MODEL_EXPECTED_SIZE;
    if !model_ready {
        let hf_model_url = format!("{mirror}/{}/resolve/main/{MODEL_REMOTE_FILE}", item.repo);
        let written = download_single_file_resumable(
            client,
            &hf_model_url,
            &model_path,
            MODEL_REMOTE_FILE,
            model_id,
            completed_prefix,
            total_all,
            pulls_map,
        )
        .await?;
        completed_prefix += written;
    } else {
        completed_prefix += MODEL_EXPECTED_SIZE;
    }

    fs::write(
        target_dir.join(".complete.json"),
        serde_json::to_string_pretty(&json!({
            "id": item.id,
            "engine": "speech.cpp",
            "version": "0.18.0",
            "model": MODEL_REMOTE_FILE,
            "completed": true
        }))
        .unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;

    Ok(completed_prefix)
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
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> Result<u64, String> {
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    let existing_part = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);

    let mut req = client.get(url);
    if existing_part > 0 {
        req = req.header("Range", format!("bytes={existing_part}-"));
    }

    let res = req.send().await.map_err(|e| format!("下载 {display_name} 失败：{e}"))?;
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

    fs::rename(&part_path, final_path).map_err(|e| e.to_string())?;
    Ok(file_bytes)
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
        assert!(cats.contains(&"tts"));
        assert!(cats.contains(&"image"));

        for item in CATALOG {
            assert!(!item.repo.contains("boardx/aidt"));
            assert!(!item.id.contains("z-image"));
        }

        assert!(find_catalog_item("sensevoice-small-int8").is_some());
        assert!(find_catalog_item("qwen3-tts-q5-k").is_some());
        assert!(find_catalog_item("flux2-klein-4b").is_some());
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
        fs::create_dir_all(&sv_dir).unwrap();
        fs::create_dir_all(&tts_dir).unwrap();

        // Populate .complete.json and model files WITHOUT sherpa-onnx-offline / speech binaries
        fs::write(sv_dir.join("model.int8.onnx"), b"onnx").unwrap();
        fs::write(sv_dir.join("tokens.txt"), b"tok 0\n").unwrap();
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

        // Once sherpa-onnx-offline is present, merge_disk_resumable_pulls recognizes installed
        let bin_dir = sv_dir.join("bin");
        fs::create_dir_all(&bin_dir).unwrap();
        fs::write(bin_dir.join(voice::sherpa_binary_name()), b"bin").unwrap();

        let mut pulls2 = HashMap::new();
        merge_disk_resumable_pulls(&mut pulls2, &dir);
        assert_eq!(
            pulls2.get("qwen3-asr-0.6b-int8").map(|p| p.status.as_str()),
            Some("installed")
        );

        let _ = fs::remove_dir_all(&dir);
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
    }
}
