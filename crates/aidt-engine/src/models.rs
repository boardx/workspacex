use crate::ollama;
use crate::voice;
use futures_util::StreamExt;
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::fs::OpenOptions;
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;

#[derive(Clone)]
pub struct CatalogItem {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub category_label: &'static str,
    pub provider: &'static str, // "ollama" | "hf-repo" | "bundled"
    pub ollama_model: &'static str,
    pub repo: &'static str,
    pub local_subdir: &'static str,
    pub description: &'static str,
    pub size_label: &'static str,
    pub estimated_bytes: u64,
    pub recommended: bool,
}

pub const CATALOG: &[CatalogItem] = &[
    // AIDT curated local Ollama model list
    CatalogItem {
        id: "ollama:hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M",
        name: "Qwen3.5 9B · Q4_K_M",
        category: "llm",
        category_label: "文本大模型 (Ollama)",
        provider: "ollama",
        ollama_model: "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M",
        repo: "",
        local_subdir: "",
        description: "旗舰均衡推荐（Unsloth GGUF · 8K 上下文）· 约 6.6 GB",
        size_label: "约 6.6 GB",
        estimated_bytes: 7_086_696_038,
        recommended: true,
    },
    CatalogItem {
        id: "ollama:qwen3.5:4b",
        name: "Qwen3.5 4B",
        category: "llm",
        category_label: "文本大模型 (Ollama)",
        provider: "ollama",
        ollama_model: "qwen3.5:4b",
        repo: "",
        local_subdir: "",
        description: "更低的内存和时延（Ollama 官方权重）· 约 3.4 GB",
        size_label: "约 3.4 GB",
        estimated_bytes: 3_650_722_201,
        recommended: true,
    },
    CatalogItem {
        id: "ollama:qwen3.5:4b-mlx",
        name: "Qwen3.5 4B MLX",
        category: "llm",
        category_label: "文本大模型 (Ollama)",
        provider: "ollama",
        ollama_model: "qwen3.5:4b-mlx",
        repo: "",
        local_subdir: "",
        description: "Apple Silicon MLX 加速版 · 约 4.0 GB",
        size_label: "约 4.0 GB",
        estimated_bytes: 4_294_967_296,
        recommended: false,
    },
    // Local voice & 3D & image engines
    CatalogItem {
        id: "sensevoice-small-int8",
        name: "SenseVoice-Small INT8 (内置中英双语实时语音)",
        category: "voice",
        category_label: "实时全双工离线语音",
        provider: "bundled",
        ollama_model: "",
        repo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17",
        local_subdir: "sensevoice-small-int8",
        description: "已随安装包默认内置 · 100% 离线中英双语实时识别与打断 · 纯 CPU 毫秒级响应，无需下载",
        size_label: "已内置 · 约 165 MB",
        estimated_bytes: 173_015_040,
        recommended: true,
    },
    CatalogItem {
        id: "qwen3-tts-q5-k",
        name: "Qwen3-TTS Q5_K (开源神经中文语音 · 默认 TTS)",
        category: "voice",
        category_label: "开源神经语音播报",
        provider: "qwen3-tts-pack",
        ollama_model: "",
        repo: "sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF",
        local_subdir: "qwen3-tts-q5-k",
        description: "需用户按需下载 · 开源离线中英双语神经语音播报（9 款高保真音色 · Apache 2.0，下载后作为默认语音播报引擎）",
        size_label: "约 840 MB",
        estimated_bytes: 880_686_079,
        recommended: true,
    },
    CatalogItem {
        id: "forma-3d-engine",
        name: "Forma + Sand3D (内置 3D 实体建模引擎)",
        category: "image",
        category_label: "本地 3D 实体建模引擎",
        provider: "bundled",
        ollama_model: "",
        repo: "wrong-nebula/forma",
        local_subdir: "forma-3d",
        description: "已随安装包默认内置 · 1.7 MB 纯 Rust 零显卡 3D 建模（内置 8 款 Sand3D 参数化模板 · 支持 GLB 与 3D 打印 STL 导出）",
        size_label: "已内置 · 1.7 MB",
        estimated_bytes: 1_781_760,
        recommended: true,
    },
    CatalogItem {
        id: "flux2-klein-4b",
        name: "FLUX.2 Klein 4B Q4 (stable-diffusion.cpp · 4 步极速高清生图)",
        category: "image",
        category_label: "本地原型图片引擎",
        provider: "flux2-klein-pack",
        ollama_model: "",
        repo: "unsloth/FLUX.2-klein-4B-GGUF",
        local_subdir: "flux2-klein-4b",
        description: "按需可选下载 · Black Forest Labs FLUX.2 Klein 4B Q4_K_M + Qwen3-4B 编码器 + FLUX.2 VAE · 由 stable-diffusion.cpp 4 步极速出图（无需 Python）· 约 5.06 GB",
        size_label: "约 5.06 GB",
        estimated_bytes: 5_437_805_780,
        recommended: true,
    },
];

pub fn detect_hardware_recommendation() -> Value {
    static HW_CACHE: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    HW_CACHE
        .get_or_init(detect_hardware_recommendation_uncached)
        .clone()
}

fn detect_hardware_recommendation_uncached() -> Value {
    let os_name = if cfg!(target_os = "macos") {
        "macOS"
    } else if cfg!(target_os = "windows") {
        "Windows"
    } else {
        "Linux"
    };
    let arch = std::env::consts::ARCH;
    let is_apple_silicon = cfg!(target_os = "macos") && arch == "aarch64";
    let cpu_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);

    let mut memory_gb: u64 = 16;
    let mut cpu_brand = String::new();
    #[allow(unused_mut)]
    let mut gpu_summary = if is_apple_silicon {
        "Apple Silicon 统一内存（Metal / MLX 加速）".to_string()
    } else {
        "本机 CPU / 独立显卡推理".to_string()
    };

    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = std::process::Command::new("sysctl")
            .args(["-n", "hw.memsize"])
            .output()
        {
            if let Ok(s) = String::from_utf8(out.stdout) {
                if let Ok(bytes) = s.trim().parse::<u64>() {
                    memory_gb = ((bytes as f64) / (1024.0 * 1024.0 * 1024.0)).round() as u64;
                }
            }
        }
        if let Ok(out) = std::process::Command::new("sysctl")
            .args(["-n", "machdep.cpu.brand_string"])
            .output()
        {
            if let Ok(s) = String::from_utf8(out.stdout) {
                cpu_brand = s.trim().to_string();
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if let Ok(out) = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-Command",
                "$m=(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory; $c=(Get-CimInstance Win32_Processor | Select-Object -First 1 -ExpandProperty Name); $g=(Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name); Write-Output \"$m|$c|$g\"",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if let Ok(s) = String::from_utf8(out.stdout) {
                let parts: Vec<&str> = s.trim().split('|').collect();
                if let Some(bytes) = parts.first().and_then(|v| v.trim().parse::<u64>().ok()) {
                    memory_gb = ((bytes as f64) / (1024.0 * 1024.0 * 1024.0)).round() as u64;
                }
                if let Some(cpu) = parts.get(1) {
                    cpu_brand = cpu.trim().to_string();
                }
                if let Some(gpu) = parts.get(2) {
                    let g = gpu.trim();
                    if !g.is_empty() {
                        gpu_summary = g.to_string();
                    }
                }
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Ok(content) = fs::read_to_string("/proc/meminfo") {
            for line in content.lines() {
                if let Some(rest) = line.strip_prefix("MemTotal:") {
                    if let Some(kb) = rest.split_whitespace().next().and_then(|v| v.parse::<u64>().ok()) {
                        memory_gb = ((kb as f64) / (1024.0 * 1024.0)).round() as u64;
                        break;
                    }
                }
            }
        }
    }

    if cpu_brand.is_empty() {
        cpu_brand = format!("{os_name} {arch} ({cpu_cores} 核)");
    }

    let (tier, tier_label, rec_id, secondary_id, rec_img_id, rec_llm_reason, rec_img_reason, reason) = if memory_gb >= 24 {
        (
            "high",
            "高配工作站",
            "ollama:hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M",
            if is_apple_silicon { "ollama:qwen3.5:4b-mlx" } else { "ollama:qwen3.5:4b" },
            "flux2-klein-4b",
            "大内存工作站首选 9B 旗舰模型，中文引导与六章报告撰写质量最佳。",
            "内存充裕，推荐 FLUX.2 Klein 4B Q4（4 步极速生成极简线条故事板与原型草图）。",
            format!(
                "检测到本机为 {} · {} GB 内存，算力充裕。推荐安装 Qwen3.5 9B（文本）+ Qwen3-TTS Q5_K（语音播报）+ FLUX.2 Klein 4B Q4（图片）全套旗舰本地模型。",
                cpu_brand, memory_gb
            ),
        )
    } else if memory_gb >= 14 {
        let primary = if is_apple_silicon {
            "ollama:qwen3.5:4b-mlx"
        } else {
            "ollama:qwen3.5:4b"
        };
        let primary_label = if is_apple_silicon {
            "Qwen3.5 4B MLX（约 4.0 GB）"
        } else {
            "Qwen3.5 4B（约 3.4 GB）"
        };
        (
            "balanced",
            "均衡主流配置",
            primary,
            "ollama:qwen3.5:4b",
            "flux2-klein-4b",
            if is_apple_silicon {
                "Apple Silicon 统一内存 MLX 加速版，兼顾流畅响应与高质量中文对话。"
            } else {
                "主流内存黄金档位，流畅响应且保证高质量中文工作坊引导。"
            },
            "16GB 内存黄金搭配，4 步极速生成手绘铅笔原型草图，速度快、占用低。",
            format!(
                "检测到本机为 {} · {} GB 内存，推荐安装 {}（文本）+ Qwen3-TTS Q5_K（语音播报）+ FLUX.2 Klein 4B Q4（图片）均衡组合。",
                cpu_brand, memory_gb, primary_label
            ),
        )
    } else {
        let primary = if is_apple_silicon {
            "ollama:qwen3.5:4b-mlx"
        } else {
            "ollama:qwen3.5:4b"
        };
        let primary_label = if is_apple_silicon {
            "Qwen3.5 4B MLX（约 4.0 GB）"
        } else {
            "Qwen3.5 4B（约 3.4 GB）"
        };
        (
            "light",
            "轻量节能配置",
            primary,
            "ollama:qwen3.5:4b",
            "flux2-klein-4b",
            "推荐 Qwen3.5 4B 轻量高效模型，兼顾流畅响应与高质量中文工作坊引导。",
            "推荐 FLUX.2 Klein 4B Q4（4 步极速出图，支持 CPU 卸载与瓦片解码，低内存也能稳定完成故事板与原型草图）。",
            format!(
                "检测到本机为 {} · {} GB 内存，推荐安装 {}（文本）+ Qwen3-TTS Q5_K（语音播报）+ FLUX.2 Klein 4B Q4（图片）组合。",
                cpu_brand, memory_gb, primary_label
            ),
        )
    };

    let rec_voice_id = "qwen3-tts-q5-k";
    let rec_voice_reason = "开源离线中英双语神经语音播报（9 款高保真音色），作为系统默认 TTS 引擎，需按需下载。";

    let rec_item = CATALOG.iter().find(|c| c.id == rec_id);
    let rec_name = rec_item.map(|c| c.name).unwrap_or("Qwen3.5 4B");
    let rec_size = rec_item.map(|c| c.size_label).unwrap_or("约 3.4 GB");

    let rec_voice_item = CATALOG.iter().find(|c| c.id == rec_voice_id);
    let rec_voice_name = rec_voice_item.map(|c| c.name).unwrap_or("Qwen3-TTS Q5_K");
    let rec_voice_size = rec_voice_item.map(|c| c.size_label).unwrap_or("约 840 MB");

    let rec_img_item = CATALOG.iter().find(|c| c.id == rec_img_id);
    let rec_img_name = rec_img_item.map(|c| c.name).unwrap_or("FLUX.2 Klein 4B Q4");
    let rec_img_size = rec_img_item.map(|c| c.size_label).unwrap_or("约 5.06 GB");

    json!({
        "os": os_name,
        "arch": arch,
        "isAppleSilicon": is_apple_silicon,
        "cpuBrand": cpu_brand,
        "cpuCores": cpu_cores,
        "memoryGb": memory_gb,
        "gpuSummary": gpu_summary,
        "tier": tier,
        "tierLabel": tier_label,
        "recommendedModelId": rec_id,
        "recommendedModelName": rec_name,
        "recommendedModelSize": rec_size,
        "recommendedVoiceModelId": rec_voice_id,
        "recommendedImageModelId": rec_img_id,
        "recommendedModels": [
            {
                "role": "llm",
                "roleLabel": "文本大模型",
                "id": rec_id,
                "name": rec_name,
                "sizeLabel": rec_size,
                "reason": rec_llm_reason
            },
            {
                "role": "voice",
                "roleLabel": "语音模型",
                "id": rec_voice_id,
                "name": rec_voice_name,
                "sizeLabel": rec_voice_size,
                "reason": rec_voice_reason
            },
            {
                "role": "image",
                "roleLabel": "图片模型",
                "id": rec_img_id,
                "name": rec_img_name,
                "sizeLabel": rec_img_size,
                "reason": rec_img_reason
            }
        ],
        "secondaryModelId": secondary_id,
        "reason": reason
    })
}

#[derive(Clone, Default)]
pub struct TaskState {
    pub status: String, // idle | downloading | paused | completed | error
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_bps: u64,
    pub current_file: String,
    pub error: String,
}

pub struct ModelManager {
    tasks: Arc<Mutex<HashMap<String, TaskState>>>,
    handles: Arc<Mutex<HashMap<String, JoinHandle<()>>>>,
}

impl ModelManager {
    pub fn new() -> Self {
        Self {
            tasks: Arc::new(Mutex::new(HashMap::new())),
            handles: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    fn find_item(id: &str) -> Option<&'static CatalogItem> {
        CATALOG.iter().find(|c| c.id == id)
    }

    fn dir_bytes_and_parts(dir: &Path) -> (u64, bool, bool) {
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

    pub async fn get_catalog_status(&self, root_dir: &Path, models_dir: &Path, ollama_port: u16) -> Vec<Value> {
        let installed_ollama: Vec<String> = ollama::list_local_models(ollama_port)
            .await
            .unwrap_or_default()
            .into_iter()
            .filter_map(|m| m.get("name").and_then(|v| v.as_str()).map(String::from))
            .collect();
        let qwen_bundled = voice::find_qwen_runtime(root_dir).is_some();
        let sensevoice_bundled = voice::find_sensevoice_runtime(root_dir).is_some();
        let forma_bundled = crate::forma::find_forma_binary(root_dir).is_some();
        let hw = detect_hardware_recommendation();
        let hw_rec_id = hw
            .get("recommendedModelId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let hw_rec_voice_id = hw
            .get("recommendedVoiceModelId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let hw_rec_img_id = hw
            .get("recommendedImageModelId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let tasks = self.tasks.lock().await;

        let is_apple_silicon = cfg!(target_os = "macos") && std::env::consts::ARCH == "aarch64";

        CATALOG
            .iter()
            .filter(|item| {
                // Hide Apple Silicon MLX-only entries on non-Apple-Silicon platforms (Windows/Linux/Intel Mac)
                if item.id == "ollama:qwen3.5:4b-mlx" && !is_apple_silicon {
                    return false;
                }
                true
            })
            .map(|item| {
                let t = tasks.get(item.id).cloned().unwrap_or_default();
                let mut installed = false;
                let mut resumable = false;
                let mut local_path = String::new();
                let mut downloaded = t.downloaded_bytes;
                let total = if t.total_bytes > 0 { t.total_bytes } else { item.estimated_bytes };
                let mut status = if t.status.is_empty() { "idle".to_string() } else { t.status.clone() };
                let display_name = item.name;
                let display_desc = item.description;
                let display_size = item.size_label;

                if item.provider == "ollama" {
                    installed = installed_ollama.iter().any(|n| n == item.ollama_model);
                    if installed && status != "downloading" {
                        status = "completed".to_string();
                        downloaded = total;
                    }
                } else if item.provider == "bundled" {
                    if item.id == "sensevoice-small-int8" {
                        installed = sensevoice_bundled;
                        if installed {
                            status = "completed".to_string();
                            downloaded = total;
                            local_path = "内置 SenseVoice-Small INT8 运行时".to_string();
                        }
                    } else if item.id == "forma-3d-engine" {
                        installed = forma_bundled;
                        if installed {
                            status = "completed".to_string();
                            downloaded = total;
                            local_path = "内置 Forma 0.4.4 + Sand3D 模板库".to_string();
                        }
                    }
                } else if item.provider == "qwen3-tts-pack" {
                    let dir = models_dir.join(item.local_subdir);
                    local_path = dir.to_string_lossy().to_string();
                    let (bytes, has_part, complete) = Self::dir_bytes_and_parts(&dir);
                    if (complete && qwen_bundled) || qwen_bundled {
                        installed = true;
                        status = "completed".to_string();
                        downloaded = bytes.max(total);
                    } else if status != "downloading" && (has_part || bytes > 0) {
                        resumable = true;
                        downloaded = bytes;
                        if status == "idle" {
                            status = "paused".to_string();
                        }
                    }
                } else {
                    let dir = models_dir.join(item.local_subdir);
                    local_path = dir.to_string_lossy().to_string();
                    let (bytes, has_part, complete) = Self::dir_bytes_and_parts(&dir);
                    if complete {
                        installed = true;
                        status = "completed".to_string();
                        downloaded = bytes.max(total);
                    } else if status != "downloading" && (has_part || bytes > 0) {
                        resumable = true;
                        downloaded = bytes;
                        if status == "idle" {
                            status = "paused".to_string();
                        }
                    }
                }

                let percent = if total > 0 {
                    ((downloaded as f64 / total as f64) * 100.0).min(100.0)
                } else {
                    0.0
                };

                json!({
                    "id": item.id,
                    "name": display_name,
                    "category": item.category,
                    "categoryLabel": item.category_label,
                    "provider": item.provider,
                    "ollamaModel": item.ollama_model,
                    "repo": item.repo,
                    "description": display_desc,
                    "sizeLabel": display_size,
                    "recommended": item.recommended,
                    "hardwareRecommended": item.id == hw_rec_id || item.id == hw_rec_voice_id || item.id == hw_rec_img_id,
                    "installed": installed,
                    "status": status,
                    "downloadedBytes": downloaded,
                    "totalBytes": total,
                    "percent": (percent * 10.0).round() / 10.0,
                    "speedBps": t.speed_bps,
                    "currentFile": t.current_file,
                    "resumable": resumable || status == "paused",
                    "localPath": local_path,
                    "error": t.error
                })
            })
            .collect()
    }

    pub async fn start_download(
        &self,
        id: &str,
        models_dir: PathBuf,
        ollama_port: u16,
        mirror: String,
    ) -> Result<Value, String> {
        let item = Self::find_item(id).ok_or_else(|| format!("未找到模型：{id}"))?;
        if item.provider == "bundled" {
            return Ok(json!({ "id": id, "status": "completed" }));
        }

        // Abort any existing task for this id cleanly
        self.pause_download(id).await;

        let clean_mirror = if mirror == "https://huggingface.co" {
            "https://huggingface.co".to_string()
        } else {
            "https://hf-mirror.com".to_string()
        };

        {
            let mut tasks = self.tasks.lock().await;
            tasks.insert(
                id.to_string(),
                TaskState {
                    status: "downloading".to_string(),
                    downloaded_bytes: 0,
                    total_bytes: item.estimated_bytes,
                    speed_bps: 0,
                    current_file: "准备连接…".to_string(),
                    error: String::new(),
                },
            );
        }

        let tasks_arc = self.tasks.clone();
        let id_str = id.to_string();
        let item_clone = item.clone();

        let handle = tokio::spawn(async move {
            let res = if item_clone.provider == "ollama" {
                let _ = ollama::start_local_engine(ollama_port).await;
                pull_ollama_model(item_clone.ollama_model, ollama_port, &id_str, tasks_arc.clone()).await
            } else if item_clone.provider == "qwen3-tts-pack" {
                download_qwen3_tts_pack_resumable(&item_clone, &models_dir, &clean_mirror, tasks_arc.clone()).await
            } else if item_clone.provider == "z-image-pack" || item_clone.provider == "flux2-klein-pack" {
                download_sdcpp_pack_resumable(&item_clone, &models_dir, &clean_mirror, tasks_arc.clone()).await
            } else {
                download_hf_repo_resumable(&item_clone, &models_dir, &clean_mirror, tasks_arc.clone()).await
            };
            let mut tasks = tasks_arc.lock().await;
            if let Some(st) = tasks.get_mut(&id_str) {
                match res {
                    Ok(()) => {
                        st.status = "completed".to_string();
                        st.speed_bps = 0;
                        st.error.clear();
                    }
                    Err(e) => {
                        st.status = "error".to_string();
                        st.speed_bps = 0;
                        st.error = e;
                    }
                }
            }
        });

        let mut handles = self.handles.lock().await;
        handles.insert(id.to_string(), handle);

        Ok(json!({ "id": id, "status": "downloading" }))
    }

    pub async fn pause_download(&self, id: &str) -> Value {
        if let Some(h) = self.handles.lock().await.remove(id) {
            h.abort();
        }
        let mut tasks = self.tasks.lock().await;
        if let Some(st) = tasks.get_mut(id) {
            if st.status == "downloading" {
                st.status = "paused".to_string();
                st.speed_bps = 0;
            }
        }
        json!({ "id": id, "status": "paused" })
    }

    pub async fn delete_model(&self, id: &str, models_dir: &Path, ollama_port: u16) -> Result<(), String> {
        self.pause_download(id).await;
        let item = Self::find_item(id).ok_or_else(|| format!("未找到模型：{id}"))?;
        if item.provider == "ollama" {
            let client = Client::builder().no_proxy().timeout(Duration::from_secs(15)).build().unwrap_or_else(|_| Client::new());
            let _ = client
                .delete(format!("http://127.0.0.1:{ollama_port}/api/delete"))
                .json(&json!({ "name": item.ollama_model }))
                .send()
                .await;
        } else if item.provider == "hf-repo"
            || item.provider == "qwen3-tts-pack"
            || item.provider == "z-image-pack"
            || item.provider == "flux2-klein-pack"
        {
            let dir = models_dir.join(item.local_subdir);
            if dir.exists() {
                let _ = fs::remove_dir_all(&dir);
            }
        }
        self.tasks.lock().await.remove(id);
        Ok(())
    }
}

const OSS_MODELS_BASE_URL: &str = "https://files.workspacex.cn/aidt/models";
const OSS_OLLAMA_MANIFEST_URL: &str =
    "https://files.workspacex.cn/aidt/models/ollama/models-manifest.json";
const GITHUB_MODELS_MANIFEST_URL: &str =
    "https://github.com/boardx/aidt/releases/download/models-v1/models-manifest.json";

fn format_speed_human(bps: u64) -> String {
    if bps >= 1024 * 1024 {
        format!("{:.1} MB/s", bps as f64 / (1024.0 * 1024.0))
    } else if bps >= 1024 {
        format!("{:.0} KB/s", bps as f64 / 1024.0)
    } else {
        format!("{bps} B/s")
    }
}

/// Measure real download throughput (bytes/sec) by fetching up to 256 KB via HTTP Range.
async fn probe_url_bps(url: &str) -> Option<u64> {
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(6))
        .user_agent("AIDT-SpeedProbe/2.2")
        .build()
        .ok()?;
    let start = Instant::now();
    let resp = client
        .get(url)
        .header("Range", "bytes=0-262143")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let mut stream = resp.bytes_stream();
    let mut got: u64 = 0;
    while let Some(chunk) = stream.next().await {
        let b = chunk.ok()?;
        got = got.saturating_add(b.len() as u64);
        if got >= 262_144 || start.elapsed() >= Duration::from_millis(2500) {
            break;
        }
    }
    if got < 16 * 1024 {
        return None;
    }
    let secs = start.elapsed().as_secs_f64().max(0.05);
    Some((got as f64 / secs) as u64)
}

/// Race GitHub Releases mirror vs Ollama official registry for a mirrored model.
/// Returns (use_github, summary_label).
async fn race_github_vs_ollama(
    model_name: &str,
    base_url: &str,
    entry: &Value,
) -> (bool, String) {
    let blobs = match entry.get("blobs").and_then(|v| v.as_array()) {
        Some(b) if !b.is_empty() => b,
        _ => return (false, "未找到镜像分片，使用 Ollama 官方源".to_string()),
    };
    // Pick the largest blob to probe actual CDN throughput (not tiny config files)
    let largest = blobs
        .iter()
        .max_by_key(|b| b.get("size").and_then(|v| v.as_u64()).unwrap_or(0))
        .unwrap();
    let gh_part = largest
        .get("parts")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let digest = largest.get("digest").and_then(|v| v.as_str()).unwrap_or("");
    if gh_part.is_empty() {
        return (false, "使用 Ollama 官方源".to_string());
    }

    let gh_url = format!("{}/{gh_part}", base_url.trim_end_matches('/'));
    let repo_name = model_name.split(':').next().unwrap_or(model_name);
    let ollama_repo = if repo_name.contains('/') {
        repo_name.to_string()
    } else {
        format!("library/{repo_name}")
    };
    let ollama_url = format!("https://registry.ollama.ai/v2/{ollama_repo}/blobs/{digest}");

    let (gh_bps, ol_bps) = tokio::join!(probe_url_bps(&gh_url), probe_url_bps(&ollama_url));
    match (gh_bps, ol_bps) {
        (Some(g), Some(o)) if g >= o => (
            true,
            format!(
                "⚡ 测速胜出：GitHub ({} vs Ollama {})",
                format_speed_human(g),
                format_speed_human(o)
            ),
        ),
        (Some(g), Some(o)) => (
            false,
            format!(
                "⚡ 测速胜出：Ollama ({} vs GitHub {})",
                format_speed_human(o),
                format_speed_human(g)
            ),
        ),
        (Some(g), None) => (
            true,
            format!("⚡ 测速胜出：GitHub ({} · Ollama 不可达)", format_speed_human(g)),
        ),
        (None, Some(o)) => (
            false,
            format!("⚡ 测速胜出：Ollama ({} · GitHub 不可达)", format_speed_human(o)),
        ),
        (None, None) => (
            false,
            "测速超时，自动回退 Ollama 官方源".to_string(),
        ),
    }
}

fn resolve_ollama_models_dir() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("OLLAMA_MODELS") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()?;
    Some(PathBuf::from(home).join(".ollama").join("models"))
}

async fn try_pull_ollama_from_github(
    model_name: &str,
    port: u16,
    id: &str,
    tasks: Arc<Mutex<HashMap<String, TaskState>>>,
) -> Result<bool, String> {
    let Some(ollama_dir) = resolve_ollama_models_dir() else {
        return Ok(false);
    };
    let meta_client = Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("AIDT-ModelDownloader/2.2")
        .build()
        .map_err(|e| e.to_string())?;
    let resp = match meta_client.get(GITHUB_MODELS_MANIFEST_URL).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return Ok(false),
    };
    let manifest: Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    let Some(entry) = manifest.pointer(&format!("/models/{model_name}")) else {
        return Ok(false);
    };
    let base_url = manifest
        .get("baseUrl")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/boardx/aidt/releases/download/models-v1")
        .trim_end_matches('/');
    let manifest_rel = entry
        .get("manifestPath")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let manifest_asset = entry
        .get("manifestAsset")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let Some(blobs) = entry.get("blobs").and_then(|v| v.as_array()) else {
        return Ok(false);
    };
    if manifest_rel.is_empty() || manifest_asset.is_empty() || blobs.is_empty() {
        return Ok(false);
    }

    // Real-time speed race: benchmark GitHub Releases vs Ollama Registry (~2s, 256 KB probe)
    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(id) {
            st.current_file = format!("正在测速对比 GitHub 加速节点与 Ollama 官方源（{model_name}）…");
        }
    }
    let (use_github, race_summary) = race_github_vs_ollama(model_name, base_url, entry).await;
    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(id) {
            st.current_file = race_summary.clone();
        }
    }
    if !use_github {
        return Ok(false);
    }

    let total_bytes = entry
        .get("totalBytes")
        .and_then(|v| v.as_u64())
        .unwrap_or_else(|| {
            blobs
                .iter()
                .filter_map(|b| b.get("size").and_then(|v| v.as_u64()))
                .sum()
        });

    let blobs_dir = ollama_dir.join("blobs");
    let manifest_file = ollama_dir.join("manifests").join(manifest_rel);
    fs::create_dir_all(&blobs_dir).map_err(|e| format!("无法创建 Ollama blobs 目录：{e}"))?;
    if let Some(parent) = manifest_file.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建 Ollama manifests 目录：{e}"))?;
    }

    let dl_client = Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .user_agent("AIDT-ModelDownloader/2.2")
        .build()
        .map_err(|e| e.to_string())?;

    let mut completed_bytes: u64 = 0;
    let mut last_tick = Instant::now();
    let mut last_bytes: u64 = 0;

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(id) {
            st.total_bytes = total_bytes;
            st.current_file = format!("GitHub 加速节点已连接 · 准备下载 {model_name}…");
        }
    }

    for blob in blobs {
        let digest = blob.get("digest").and_then(|v| v.as_str()).unwrap_or("");
        let expected_size = blob.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        let parts = blob.get("parts").and_then(|v| v.as_array());
        if digest.is_empty() || parts.is_none() {
            return Err("GitHub 模型清单缺少校验摘要或分片信息".to_string());
        }
        let parts = parts.unwrap();
        let blob_filename = digest.replace(':', "-");
        let final_path = blobs_dir.join(&blob_filename);

        // Skip already-downloaded intact blob
        if let Ok(meta) = fs::metadata(&final_path) {
            if expected_size > 0 && meta.len() == expected_size {
                completed_bytes = completed_bytes.saturating_add(expected_size);
                let mut map = tasks.lock().await;
                if let Some(st) = map.get_mut(id) {
                    st.downloaded_bytes = completed_bytes.min(total_bytes);
                }
                continue;
            }
        }

        let part_path = blobs_dir.join(format!("{blob_filename}.aidtpart"));
        let _ = fs::remove_file(&part_path);
        let mut out = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
            .await
            .map_err(|e| format!("无法写入本地模型缓存：{e}"))?;

        let total_parts = parts.len();
        for (pi, part_val) in parts.iter().enumerate() {
            let part_name = part_val.as_str().unwrap_or("");
            if part_name.is_empty() {
                continue;
            }
            {
                let mut map = tasks.lock().await;
                if let Some(st) = map.get_mut(id) {
                    st.current_file = if total_parts > 1 {
                        format!("GitHub 加速下载 · {model_name}（第 {}/{total_parts} 段）", pi + 1)
                    } else {
                        format!("GitHub 加速下载 · {part_name}")
                    };
                }
            }
            let url = format!("{base_url}/{part_name}");
            let r = dl_client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("GitHub 分片下载失败：{e}"))?;
            if !r.status().is_success() {
                return Err(format!("GitHub 分片返回 HTTP {} ({part_name})", r.status()));
            }
            let mut stream = r.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let bytes = chunk.map_err(|e| format!("GitHub 下载流中断：{e}"))?;
                out.write_all(&bytes)
                    .await
                    .map_err(|e| format!("写入本地模型文件失败：{e}"))?;
                completed_bytes = completed_bytes.saturating_add(bytes.len() as u64);

                let elapsed = last_tick.elapsed().as_secs_f64();
                if elapsed >= 0.45 {
                    let delta = completed_bytes.saturating_sub(last_bytes);
                    let speed = (delta as f64 / elapsed) as u64;
                    last_tick = Instant::now();
                    last_bytes = completed_bytes;
                    let mut map = tasks.lock().await;
                    if let Some(st) = map.get_mut(id) {
                        st.downloaded_bytes = completed_bytes.min(total_bytes);
                        st.total_bytes = total_bytes;
                        st.speed_bps = speed;
                    }
                }
            }
        }
        out.flush().await.map_err(|e| format!("刷新模型缓存失败：{e}"))?;
        drop(out);

        if expected_size > 0 {
            let actual_len = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
            if actual_len != expected_size {
                let _ = fs::remove_file(&part_path);
                return Err(format!(
                    "模型文件校验大小不一致（预期 {expected_size} 字节，实际 {actual_len} 字节）"
                ));
            }
        }
        fs::rename(&part_path, &final_path).map_err(|e| format!("保存 Ollama blob 失败：{e}"))?;
    }

    // Download & write Ollama manifest file
    let manifest_url = format!("{base_url}/{manifest_asset}");
    let m_resp = dl_client
        .get(&manifest_url)
        .send()
        .await
        .map_err(|e| format!("下载模型清单失败：{e}"))?;
    if !m_resp.status().is_success() {
        return Err(format!("模型清单返回 HTTP {}", m_resp.status()));
    }
    let m_bytes = m_resp.bytes().await.map_err(|e| e.to_string())?;
    fs::write(&manifest_file, &m_bytes).map_err(|e| format!("写入 Ollama 清单失败：{e}"))?;

    // Refresh Ollama tags so local runtime immediately indexes the new model
    let _ = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap_or_else(|_| Client::new())
        .get(format!("http://127.0.0.1:{port}/api/tags"))
        .send()
        .await;

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(id) {
            st.downloaded_bytes = total_bytes;
            st.total_bytes = total_bytes;
            st.speed_bps = 0;
            st.current_file = format!("✓ 已通过 GitHub 加速安装 {model_name}");
        }
    }
    Ok(true)
}

/// Primary high-speed Ollama model download directly from Aliyun OSS (files.workspacex.cn)
/// with HTTP Range resumable `.aidtpart` support.
async fn try_pull_ollama_from_oss(
    model_name: &str,
    port: u16,
    id: &str,
    tasks: Arc<Mutex<HashMap<String, TaskState>>>,
) -> Result<bool, String> {
    let Some(ollama_dir) = resolve_ollama_models_dir() else {
        return Ok(false);
    };
    let meta_client = Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(15))
        .user_agent("AIDT-ModelDownloader/2.2.78")
        .build()
        .map_err(|e| e.to_string())?;
    let resp = match meta_client.get(OSS_OLLAMA_MANIFEST_URL).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return Ok(false),
    };
    let manifest: Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    let Some(entry) = manifest.get("models").and_then(|m| m.get(model_name)) else {
        return Ok(false);
    };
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
    let Some(blobs) = entry.get("blobs").and_then(|v| v.as_array()) else {
        return Ok(false);
    };
    if manifest_rel.is_empty() || manifest_asset.is_empty() || blobs.is_empty() {
        return Ok(false);
    }

    let total_bytes = entry
        .get("totalBytes")
        .and_then(|v| v.as_u64())
        .unwrap_or_else(|| {
            blobs
                .iter()
                .filter_map(|b| b.get("size").and_then(|v| v.as_u64()))
                .sum()
        });

    let blobs_dir = ollama_dir.join("blobs");
    let manifest_file = ollama_dir.join("manifests").join(manifest_rel);
    fs::create_dir_all(&blobs_dir).map_err(|e| format!("无法创建 Ollama blobs 目录：{e}"))?;
    if let Some(parent) = manifest_file.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建 Ollama manifests 目录：{e}"))?;
    }

    let dl_client = Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .user_agent("AIDT-ModelDownloader/2.2.78")
        .build()
        .map_err(|e| e.to_string())?;

    let mut completed_bytes: u64 = 0;
    let mut last_tick = Instant::now();
    let mut last_bytes: u64 = 0;

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(id) {
            st.total_bytes = total_bytes;
            st.current_file = format!("阿里云 OSS 极速节点已连接 · 准备下载 {model_name}…");
        }
    }

    for blob in blobs {
        let digest = blob.get("digest").and_then(|v| v.as_str()).unwrap_or("");
        let expected_size = blob.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        let parts = blob.get("parts").and_then(|v| v.as_array());
        if digest.is_empty() {
            return Err("OSS 模型清单缺少校验摘要".to_string());
        }
        let blob_filename = digest.replace(':', "-");
        let final_path = blobs_dir.join(&blob_filename);

        if let Ok(meta) = fs::metadata(&final_path) {
            if expected_size > 0 && meta.len() == expected_size {
                completed_bytes = completed_bytes.saturating_add(expected_size);
                let mut map = tasks.lock().await;
                if let Some(st) = map.get_mut(id) {
                    st.downloaded_bytes = completed_bytes.min(total_bytes);
                }
                continue;
            }
        }

        let part_path = blobs_dir.join(format!("{blob_filename}.aidtpart"));
        let part_names: Vec<String> = match parts {
            Some(arr) if !arr.is_empty() => arr
                .iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect(),
            _ => vec![format!("blobs/{blob_filename}")],
        };

        // Single-file blob supports direct HTTP Range resume
        if part_names.len() == 1 {
            let rel = &part_names[0];
            let existing_part = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
            let url = format!("{base_url}/{rel}");
            let mut req = dl_client.get(&url);
            if existing_part > 0 && (expected_size == 0 || existing_part < expected_size) {
                req = req.header("Range", format!("bytes={existing_part}-"));
            }
            let r = req
                .send()
                .await
                .map_err(|e| format!("OSS 下载失败：{e}"))?;
            let status = r.status();
            let append_mode = status == reqwest::StatusCode::PARTIAL_CONTENT && existing_part > 0;
            if !status.is_success() && status != reqwest::StatusCode::PARTIAL_CONTENT {
                return Err(format!("OSS 返回 HTTP {status} ({rel})"));
            }
            let mut out = if append_mode {
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&part_path)
                    .await
                    .map_err(|e| format!("无法写入本地模型缓存：{e}"))?
            } else {
                OpenOptions::new()
                    .create(true)
                    .write(true)
                    .truncate(true)
                    .open(&part_path)
                    .await
                    .map_err(|e| format!("无法写入本地模型缓存：{e}"))?
            };
            if append_mode {
                completed_bytes = completed_bytes.saturating_add(existing_part);
                last_bytes = completed_bytes;
            }
            {
                let mut map = tasks.lock().await;
                if let Some(st) = map.get_mut(id) {
                    st.current_file = format!("阿里云 OSS 极速下载 · {model_name}");
                    st.downloaded_bytes = completed_bytes.min(total_bytes);
                }
            }
            let mut stream = r.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let bytes = chunk.map_err(|e| format!("OSS 下载流中断：{e}"))?;
                out.write_all(&bytes)
                    .await
                    .map_err(|e| format!("写入本地模型文件失败：{e}"))?;
                completed_bytes = completed_bytes.saturating_add(bytes.len() as u64);

                let elapsed = last_tick.elapsed().as_secs_f64();
                if elapsed >= 0.45 {
                    let delta = completed_bytes.saturating_sub(last_bytes);
                    let speed = (delta as f64 / elapsed) as u64;
                    last_tick = Instant::now();
                    last_bytes = completed_bytes;
                    let mut map = tasks.lock().await;
                    if let Some(st) = map.get_mut(id) {
                        st.downloaded_bytes = completed_bytes.min(total_bytes);
                        st.total_bytes = total_bytes;
                        st.speed_bps = speed;
                    }
                }
            }
            out.flush().await.map_err(|e| format!("刷新模型缓存失败：{e}"))?;
            drop(out);
        } else {
            let _ = fs::remove_file(&part_path);
            let mut out = OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&part_path)
                .await
                .map_err(|e| format!("无法写入本地模型缓存：{e}"))?;
            let total_parts = part_names.len();
            for (pi, part_name) in part_names.iter().enumerate() {
                {
                    let mut map = tasks.lock().await;
                    if let Some(st) = map.get_mut(id) {
                        st.current_file = format!("阿里云 OSS 极速下载 · {model_name}（第 {}/{total_parts} 段）", pi + 1);
                    }
                }
                let url = format!("{base_url}/{part_name}");
                let r = dl_client
                    .get(&url)
                    .send()
                    .await
                    .map_err(|e| format!("OSS 分片下载失败：{e}"))?;
                if !r.status().is_success() {
                    return Err(format!("OSS 分片返回 HTTP {} ({part_name})", r.status()));
                }
                let mut stream = r.bytes_stream();
                while let Some(chunk) = stream.next().await {
                    let bytes = chunk.map_err(|e| format!("OSS 下载流中断：{e}"))?;
                    out.write_all(&bytes)
                        .await
                        .map_err(|e| format!("写入本地模型文件失败：{e}"))?;
                    completed_bytes = completed_bytes.saturating_add(bytes.len() as u64);

                    let elapsed = last_tick.elapsed().as_secs_f64();
                    if elapsed >= 0.45 {
                        let delta = completed_bytes.saturating_sub(last_bytes);
                        let speed = (delta as f64 / elapsed) as u64;
                        last_tick = Instant::now();
                        last_bytes = completed_bytes;
                        let mut map = tasks.lock().await;
                        if let Some(st) = map.get_mut(id) {
                            st.downloaded_bytes = completed_bytes.min(total_bytes);
                            st.total_bytes = total_bytes;
                            st.speed_bps = speed;
                        }
                    }
                }
            }
            out.flush().await.map_err(|e| format!("刷新模型缓存失败：{e}"))?;
            drop(out);
        }

        if expected_size > 0 {
            let actual_len = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
            if actual_len != expected_size {
                let _ = fs::remove_file(&part_path);
                return Err(format!(
                    "OSS 模型文件校验大小不一致（预期 {expected_size} 字节，实际 {actual_len} 字节）"
                ));
            }
        }
        fs::rename(&part_path, &final_path).map_err(|e| format!("保存 Ollama blob 失败：{e}"))?;
    }

    let manifest_url = format!("{base_url}/{manifest_asset}");
    let m_resp = dl_client
        .get(&manifest_url)
        .send()
        .await
        .map_err(|e| format!("下载 OSS 模型清单失败：{e}"))?;
    if !m_resp.status().is_success() {
        return Err(format!("OSS 模型清单返回 HTTP {}", m_resp.status()));
    }
    let m_bytes = m_resp.bytes().await.map_err(|e| e.to_string())?;
    fs::write(&manifest_file, &m_bytes).map_err(|e| format!("写入 Ollama 清单失败：{e}"))?;

    let _ = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap_or_else(|_| Client::new())
        .get(format!("http://127.0.0.1:{port}/api/tags"))
        .send()
        .await;

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(id) {
            st.downloaded_bytes = total_bytes;
            st.total_bytes = total_bytes;
            st.speed_bps = 0;
            st.current_file = format!("✓ 已通过阿里云 OSS 极速安装 {model_name}");
        }
    }
    Ok(true)
}

async fn pull_ollama_model(
    model_name: &str,
    port: u16,
    id: &str,
    tasks: Arc<Mutex<HashMap<String, TaskState>>>,
) -> Result<(), String> {
    // Auto-start local Ollama before pulling if installed but not running
    if let Err(start_err) = crate::ollama::start_local_engine(port).await {
        if crate::ollama::find_ollama_binary().is_none() {
            return Err("本机尚未安装 Ollama 引擎：请先点击页面上方「下载并安装 Ollama」，安装完成后点击「下载模型」即可自动拉取。".to_string());
        }
        return Err(format!("自动启动本机 Ollama 失败：{start_err}"));
    }

    // 1. Primary: High-speed Aliyun OSS mirror (files.workspacex.cn/aidt/models/ollama)
    match try_pull_ollama_from_oss(model_name, port, id, tasks.clone()).await {
        Ok(true) => return Ok(()),
        Ok(false) => {}
        Err(e) => {
            eprintln!("[models] OSS Ollama pull failed for {model_name}, falling back: {e}");
            let mut map = tasks.lock().await;
            if let Some(st) = map.get_mut(id) {
                st.current_file = format!("OSS 加速源暂不可用，切换备用源拉取 {model_name}…");
            }
        }
    }

    // 2. Fallback: GitHub Releases mirror -> Ollama official registry
    match try_pull_ollama_from_github(model_name, port, id, tasks.clone()).await {
        Ok(true) => return Ok(()),
        Ok(false) => {}
        Err(_) => {
            let mut map = tasks.lock().await;
            if let Some(st) = map.get_mut(id) {
                st.current_file = format!("GitHub 节点暂不可用，自动切换至 Ollama 官方源拉取 {model_name}…");
            }
        }
    }

    let client = Client::builder()
        .no_proxy()
        .build()
        .map_err(|e| e.to_string())?;
    let res = client
        .post(format!("http://127.0.0.1:{port}/api/pull"))
        .json(&json!({ "name": model_name, "stream": true }))
        .send()
        .await
        .map_err(|e| format!("无法连接本机 Ollama（端口 {port}），请确认 Ollama 已运行：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("Ollama 拉取失败 HTTP {}", res.status()));
    }

    let mut stream = res.bytes_stream();
    let mut buf = String::new();
    let mut last_tick = Instant::now();
    let mut last_bytes = 0u64;

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| e.to_string())?;
        buf.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(pos) = buf.find('\n') {
            let line = buf[..pos].trim().to_string();
            buf = buf[pos + 1..].to_string();
            if line.is_empty() {
                continue;
            }
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if let Some(err) = v.get("error").and_then(|x| x.as_str()) {
                    return Err(err.to_string());
                }
                let status_str = v.get("status").and_then(|x| x.as_str()).unwrap_or("");
                let completed = v.get("completed").and_then(|x| x.as_u64()).unwrap_or(0);
                let total = v.get("total").and_then(|x| x.as_u64()).unwrap_or(0);
                let elapsed = last_tick.elapsed().as_secs_f64();
                let mut speed = 0u64;
                if elapsed >= 0.5 && completed >= last_bytes {
                    speed = ((completed - last_bytes) as f64 / elapsed) as u64;
                    last_tick = Instant::now();
                    last_bytes = completed;
                }
                let mut map = tasks.lock().await;
                if let Some(st) = map.get_mut(id) {
                    st.current_file = status_str.to_string();
                    if total > 0 {
                        st.total_bytes = total;
                        st.downloaded_bytes = completed;
                    }
                    if speed > 0 {
                        st.speed_bps = speed;
                    }
                }
            }
        }
    }
    Ok(())
}

async fn download_hf_repo_resumable(
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    tasks: Arc<Mutex<HashMap<String, TaskState>>>,
) -> Result<(), String> {
    let target_dir = models_dir.join(item.local_subdir);
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;

    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| e.to_string())?;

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
            let keep = p.ends_with(".safetensors")
                || p.ends_with(".json")
                || p.ends_with(".txt")
                || p.ends_with(".model")
                || p.ends_with(".bin");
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
    let mut completed_prefix: u64 = 0;

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(item.id) {
            if total_all > 0 {
                st.total_bytes = total_all;
            }
        }
    }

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

        let part_path = PathBuf::from(format!("{}.part", final_path.display()));
        let existing_part = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);

        let dl_url = format!("{mirror}/{}/resolve/main/{rel_path}", item.repo);
        let mut req = client.get(&dl_url);
        if existing_part > 0 {
            req = req.header("Range", format!("bytes={existing_part}-"));
        }

        let res = req.send().await.map_err(|e| format!("下载 {rel_path} 失败：{e}"))?;
        let status = res.status();
        let append_mode = status == reqwest::StatusCode::PARTIAL_CONTENT && existing_part > 0;
        if !status.is_success() && status != reqwest::StatusCode::PARTIAL_CONTENT {
            return Err(format!("下载 {rel_path} 返回 HTTP {status}"));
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

        while let Some(chunk) = stream.next().await {
            let data = chunk.map_err(|e| format!("读取 {rel_path} 中断：{e}"))?;
            file.write_all(&data).await.map_err(|e| e.to_string())?;
            file_bytes += data.len() as u64;
            tick_bytes += data.len() as u64;

            let elapsed = last_tick.elapsed().as_secs_f64();
            if elapsed >= 0.4 {
                let speed = (tick_bytes as f64 / elapsed) as u64;
                last_tick = Instant::now();
                tick_bytes = 0;
                let mut map = tasks.lock().await;
                if let Some(st) = map.get_mut(item.id) {
                    st.current_file = rel_path.clone();
                    st.downloaded_bytes = completed_prefix + file_bytes;
                    st.speed_bps = speed;
                }
            }
        }
        file.flush().await.map_err(|e| e.to_string())?;
        drop(file);

        fs::rename(&part_path, &final_path).map_err(|e| e.to_string())?;
        completed_prefix += file_bytes;
    }

    fs::write(
        target_dir.join(".complete.json"),
        serde_json::to_string_pretty(&json!({ "id": item.id, "repo": item.repo, "completed": true }))
            .unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Resumably download the 3 open components for stable-diffusion.cpp packs:
/// - z-image-pack: Z-Image-Turbo Q4_K + Qwen3-4B-Instruct-2507-Q4_K_M + ae.safetensors
/// - flux2-klein-pack: FLUX.2-klein-4B-Q4_K_M + Qwen3-4B-Instruct-2507-Q4_K_M + flux2-vae.safetensors
/// Automatically reuses already-downloaded shared Qwen3-4B GGUF between both packs so users never download 2.33 GB twice!
async fn download_sdcpp_pack_resumable(
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    tasks: Arc<Mutex<HashMap<String, TaskState>>>,
) -> Result<(), String> {
    let target_dir = models_dir.join(item.local_subdir);
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;

    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .user_agent("AIDT-ModelManager/2.2.37")
        .build()
        .map_err(|e| e.to_string())?;

    let pack_files: &[(&str, &str, &str, u64)] = if item.provider == "flux2-klein-pack" {
        &[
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
        ]
    } else {
        &[
            (
                "leejet/Z-Image-Turbo-GGUF",
                "z_image_turbo-Q4_K.gguf",
                "z_image_turbo-Q4_K.gguf",
                3_864_250_304,
            ),
            (
                "unsloth/Qwen3-4B-Instruct-2507-GGUF",
                "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
                "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
                2_497_281_120,
            ),
            (
                "Comfy-Org/z_image_turbo",
                "split_files/vae/ae.safetensors",
                "ae.safetensors",
                335_304_388,
            ),
        ]
    };

    let sibling_dir = if item.provider == "flux2-klein-pack" {
        models_dir.join("z-image-turbo")
    } else {
        models_dir.join("flux2-klein-4b")
    };

    let total_all: u64 = pack_files.iter().map(|(_, _, _, sz)| *sz).sum();
    let mut completed_prefix: u64 = 0;

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(item.id) {
            st.total_bytes = total_all;
        }
    }

    for (repo, remote_rel, local_name, expected_size) in pack_files {
        let final_path = target_dir.join(local_name);
        if final_path.is_file() {
            let sz = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
            if sz >= *expected_size {
                completed_prefix += sz;
                continue;
            }
        }
        // Reuse shared Qwen3-4B GGUF if already downloaded in sibling pack (hardlink or copy)
        if local_name.contains("Qwen3-4B") {
            let sibling_file = sibling_dir.join(local_name);
            if sibling_file.is_file() {
                let sz = fs::metadata(&sibling_file).map(|m| m.len()).unwrap_or(0);
                if sz >= *expected_size {
                    let linked = fs::hard_link(&sibling_file, &final_path).is_ok()
                        || fs::copy(&sibling_file, &final_path).is_ok();
                    if linked {
                        completed_prefix += sz;
                        continue;
                    }
                }
            }
        }

        let part_path = PathBuf::from(format!("{}.part", final_path.display()));
        let existing_part = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);

        let oss_url = format!("{OSS_MODELS_BASE_URL}/{}/{local_name}", item.local_subdir);
        let fallback_url = format!("{mirror}/{repo}/resolve/main/{remote_rel}");
        let mut req = client.get(&oss_url);
        if existing_part > 0 {
            req = req.header("Range", format!("bytes={existing_part}-"));
        }
        let res = match req.send().await {
            Ok(r) if r.status().is_success() || r.status() == reqwest::StatusCode::PARTIAL_CONTENT => r,
            _ => {
                let mut fb_req = client.get(&fallback_url);
                if existing_part > 0 {
                    fb_req = fb_req.header("Range", format!("bytes={existing_part}-"));
                }
                fb_req
                    .send()
                    .await
                    .map_err(|e| format!("下载 {local_name} 失败：{e}"))?
            }
        };
        let status = res.status();
        let append_mode = status == reqwest::StatusCode::PARTIAL_CONTENT && existing_part > 0;
        if !status.is_success() && status != reqwest::StatusCode::PARTIAL_CONTENT {
            return Err(format!("下载 {local_name} 返回 HTTP {status}"));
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

        {
            let mut map = tasks.lock().await;
            if let Some(st) = map.get_mut(item.id) {
                st.current_file = (*local_name).to_string();
                st.downloaded_bytes = completed_prefix + file_bytes;
            }
        }

        while let Some(chunk) = stream.next().await {
            let data = chunk.map_err(|e| format!("读取 {local_name} 中断：{e}"))?;
            file.write_all(&data).await.map_err(|e| e.to_string())?;
            file_bytes += data.len() as u64;
            tick_bytes += data.len() as u64;

            let elapsed = last_tick.elapsed().as_secs_f64();
            if elapsed >= 0.4 {
                let speed = (tick_bytes as f64 / elapsed) as u64;
                last_tick = Instant::now();
                tick_bytes = 0;
                let mut map = tasks.lock().await;
                if let Some(st) = map.get_mut(item.id) {
                    st.current_file = (*local_name).to_string();
                    st.downloaded_bytes = completed_prefix + file_bytes;
                    st.speed_bps = speed;
                }
            }
        }
        file.flush().await.map_err(|e| e.to_string())?;
        drop(file);

        fs::rename(&part_path, &final_path).map_err(|e| e.to_string())?;
        completed_prefix += file_bytes;
    }

    fs::write(
        target_dir.join(".complete.json"),
        serde_json::to_string_pretty(&json!({
            "id": item.id,
            "engine": "stable-diffusion.cpp",
            "model": "Z-Image-Turbo-Q4_K",
            "completed": true
        }))
        .unwrap_or_default(),
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Resumably download the Qwen3-TTS Q5_K runtime (`speech.cpp` v0.18.0) and GGUF weights
/// (`Qwen3-TTS-12Hz-0.6B-CustomVoice-Q5_K.gguf`) into `<models_dir>/qwen3-tts-q5-k/`.
async fn download_qwen3_tts_pack_resumable(
    item: &CatalogItem,
    models_dir: &Path,
    mirror: &str,
    tasks: Arc<Mutex<HashMap<String, TaskState>>>,
) -> Result<(), String> {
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

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(item.id) {
            st.total_bytes = total_all;
        }
    }

    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .user_agent("AIDT-ModelManager/2.2.77")
        .build()
        .map_err(|e| e.to_string())?;

    let mut completed_prefix: u64 = 0;

    // Step 1: Download & extract speech.cpp runtime binary if missing
    let speech_bin = target_dir.join(if cfg!(windows) { "speech.exe" } else { "speech" });
    if speech_bin.is_file() {
        completed_prefix += runtime_expected_size;
    } else {
        let zip_path = target_dir.join(runtime_archive);
        let oss_zip_url = format!("{OSS_MODELS_BASE_URL}/qwen3-tts-q5-k/{runtime_archive}");
        let gh_zip_url = format!(
            "https://github.com/nyosegawa/speech.cpp/releases/download/v0.18.0/{runtime_archive}"
        );
        if download_single_file_resumable(
            &client,
            &oss_zip_url,
            &zip_path,
            runtime_archive,
            item.id,
            completed_prefix,
            &tasks,
        )
        .await
        .is_err()
        {
            download_single_file_resumable(
                &client,
                &gh_zip_url,
                &zip_path,
                runtime_archive,
                item.id,
                completed_prefix,
                &tasks,
            )
            .await?;
        }

        {
            let mut map = tasks.lock().await;
            if let Some(st) = map.get_mut(item.id) {
                st.current_file = format!("正在解压 {runtime_archive}…");
                st.speed_bps = 0;
            }
        }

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

    // Step 2: Download Qwen3-TTS-12Hz-0.6B-CustomVoice-Q5_K.gguf -> model.gguf
    let model_path = target_dir.join("model.gguf");
    let model_ready = model_path.is_file()
        && fs::metadata(&model_path).map(|m| m.len()).unwrap_or(0) >= MODEL_EXPECTED_SIZE;
    if !model_ready {
        let oss_model_url = format!("{OSS_MODELS_BASE_URL}/qwen3-tts-q5-k/{MODEL_REMOTE_FILE}");
        let hf_model_url = format!("{mirror}/{}/resolve/main/{MODEL_REMOTE_FILE}", item.repo);
        if download_single_file_resumable(
            &client,
            &oss_model_url,
            &model_path,
            MODEL_REMOTE_FILE,
            item.id,
            completed_prefix,
            &tasks,
        )
        .await
        .is_err()
        {
            download_single_file_resumable(
                &client,
                &hf_model_url,
                &model_path,
                MODEL_REMOTE_FILE,
                item.id,
                completed_prefix,
                &tasks,
            )
            .await?;
        }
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
    Ok(())
}

async fn download_single_file_resumable(
    client: &Client,
    url: &str,
    final_path: &Path,
    display_name: &str,
    task_id: &str,
    completed_prefix: u64,
    tasks: &Arc<Mutex<HashMap<String, TaskState>>>,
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

    {
        let mut map = tasks.lock().await;
        if let Some(st) = map.get_mut(task_id) {
            st.current_file = display_name.to_string();
            st.downloaded_bytes = completed_prefix + file_bytes;
        }
    }

    while let Some(chunk) = stream.next().await {
        let data = chunk.map_err(|e| format!("读取 {display_name} 中断：{e}"))?;
        file.write_all(&data).await.map_err(|e| e.to_string())?;
        file_bytes += data.len() as u64;
        tick_bytes += data.len() as u64;

        let elapsed = last_tick.elapsed().as_secs_f64();
        if elapsed >= 0.4 {
            let speed = (tick_bytes as f64 / elapsed) as u64;
            last_tick = Instant::now();
            tick_bytes = 0;
            let mut map = tasks.lock().await;
            if let Some(st) = map.get_mut(task_id) {
                st.current_file = display_name.to_string();
                st.downloaded_bytes = completed_prefix + file_bytes;
                st.speed_bps = speed;
            }
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    fs::rename(&part_path, final_path).map_err(|e| e.to_string())?;
    Ok(file_bytes)
}
