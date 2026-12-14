use std::collections::HashMap;
use std::io;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;

use axum::body::Body;
use axum::extract::{FromRequestParts, Request, State, WebSocketUpgrade};
use axum::http::{HeaderName, HeaderValue, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use http_body_util::BodyExt;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::net::TcpListener;
use tokio::sync::{oneshot, RwLock};
use tower::ServiceExt;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};

use crate::canvas_templates::{
    execute_list_templates, CanvasTemplateReadPort, SqliteCanvasTemplateStore, TemplateApiError,
};
use crate::config::CoreConfig;
use crate::health::CoreStatus;
use crate::knowledge_store::{
    BenchmarkRecordRequest, EvidenceIngestRequest, EvidenceSearchRequest, LocalKnowledgeStore,
};
use crate::memory_manager::MemoryManager;
use crate::updater::{
    check_for_update, DownloadUpdateRequest, InstallUpdateRequest, UpdateManager,
};
use crate::ws_proxy::{bridge_websocket, WsForwardHeaders};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RuntimeModeState {
    mode: String,
    cloud_region: String,
    cloud_origin: String,
}

#[derive(Debug, Deserialize)]
struct UpdateModeRequest {
    mode: Option<String>,
    cloud_region: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ModelPullProgress {
    model: String,
    status: String,
    message: String,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: u64,
    speed_bps: u64,
    resumable: bool,
    error: Option<String>,
    updated_at: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

struct GatewayState {
    config: CoreConfig,
    client: reqwest::Client,
    updater_client: reqwest::Client,
    started_at: Instant,
    gateway_url: String,
    runtime_mode: RwLock<RuntimeModeState>,
    knowledge: Arc<LocalKnowledgeStore>,
    memory: Arc<MemoryManager>,
    updater: Arc<UpdateManager>,
    templates: Arc<dyn CanvasTemplateReadPort>,
    model_pulls: Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    model_pull_tasks: Arc<StdMutex<HashMap<String, tokio::task::JoinHandle<()>>>>,
}

pub struct GatewayHandle {
    pub addr: SocketAddr,
    pub url: String,
    updater: Arc<UpdateManager>,
    shutdown_tx: Option<oneshot::Sender<()>>,
    task: Option<tokio::task::JoinHandle<()>>,
}

impl GatewayHandle {
    pub fn updater(&self) -> Arc<UpdateManager> {
        Arc::clone(&self.updater)
    }

    pub async fn shutdown(mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Some(task) = self.task.take() {
            let _ = task.await;
        }
    }
}

impl Drop for GatewayHandle {
    fn drop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

fn is_hop_by_hop(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "connection"
            | "keep-alive"
            | "proxy-authenticate"
            | "proxy-authorization"
            | "te"
            | "trailers"
            | "transfer-encoding"
            | "upgrade"
            | "host"
    )
}

fn is_aidt_api_path(path: &str) -> bool {
    path == "/_aidt/api" || path.starts_with("/_aidt/api/")
}

fn is_aidt_static_path(path: &str) -> bool {
    path == "/_aidt" || path.starts_with("/_aidt/")
}

fn is_api_path(path: &str) -> bool {
    if path.starts_with("/api/copilotkit") || path.starts_with("/api/aidt") {
        return false;
    }
    path == "/healthz"
        || path == "/api"
        || path.starts_with("/api/")
        || path == "/v1"
        || path.starts_with("/v1/")
        || path.starts_with("/socket.io/")
        || path.starts_with("/ws/")
        || path.starts_with("/yjs/")
        || path.starts_with("/messaging/")
        || path == "/notifications"
        || path.starts_with("/notifications/")
        || path.starts_with("/recording/")
}

fn is_single_segment_between(path: &str, prefix: &str, suffix: &str) -> bool {
    let Some(rest) = path.strip_prefix(prefix) else {
        return false;
    };
    let Some(segment) = rest.strip_suffix(suffix) else {
        return false;
    };
    !segment.is_empty() && !segment.contains('/')
}

/// Returns true if a WebSocket upgrade path belongs to the NestJS API upstream rather than
/// the Next.js web upstream. Covers all 7 API WebSocket gateways in `apps/api/src/interface/ws/`:
/// 1. `/messaging/yjs`
/// 2. `/recording/sessions/:sessionId/asr-stream`
/// 3. `/recording/realtime-asr/sessions/:sessionId/captures/:captureId/stream`
/// 4. `/agent-runs/:runId/events`
/// 5. `/chat/asr-draft`
/// 6. `/chat/realtime-digital-human`
/// 7. `/whiteboards/:boardId/sync`
pub(crate) fn is_api_ws_path(path: &str) -> bool {
    is_api_path(path)
        || path == "/chat/asr-draft"
        || path == "/chat/realtime-digital-human"
        || is_single_segment_between(path, "/agent-runs/", "/events")
        || is_single_segment_between(path, "/whiteboards/", "/sync")
}

fn is_allowed_local_origin(origin: &HeaderValue) -> bool {
    let Ok(s) = origin.to_str() else {
        return false;
    };
    s.starts_with("http://127.0.0.1:")
        || s == "http://127.0.0.1"
        || s.starts_with("http://localhost:")
        || s == "http://localhost"
        || s == "tauri://localhost"
        || s == "http://tauri.localhost"
        || s == "https://tauri.localhost"
}

fn is_websocket_upgrade(req: &Request) -> bool {
    req.headers()
        .get(axum::http::header::UPGRADE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

#[derive(serde::Deserialize)]
struct ModelPullRequest {
    model: String,
}

#[derive(serde::Deserialize)]
struct LocalChatMessage {
    role: String,
    content: String,
}

#[derive(serde::Deserialize)]
struct LocalChatRequest {
    model: Option<String>,
    messages: Vec<LocalChatMessage>,
}

#[derive(serde::Deserialize)]
struct LocalTranscribeRequest {
    audio_base64: String,
    #[serde(default)]
    mime_type: Option<String>,
    #[serde(default)]
    language: Option<String>,
}

const RECOMMENDED_LOCAL_MODEL: &str = "qwen3.5:4b";

fn ollama_base_url() -> String {
    std::env::var("OLLAMA_HOST")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(|s| {
            if s.starts_with("http://") || s.starts_with("https://") {
                s.trim_end_matches('/').to_string()
            } else {
                format!("http://{}", s.trim_end_matches('/'))
            }
        })
        .unwrap_or_else(|| "http://127.0.0.1:11434".to_string())
}

fn detect_hardware() -> serde_json::Value {
    let arch = std::env::consts::ARCH.to_string();
    let os = std::env::consts::OS.to_string();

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
            .args(["-NoProfile", "-Command", "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory"])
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
            "qwen3.5:9b",
            "~6.0 GB",
            "32GB+ 大内存高性能芯片，推荐 9B 主模型以获得接近云端的推理质量",
            "32GB+ RAM detected — 9B model recommended for near-cloud reasoning quality",
        )
    } else if ram_gb >= 16 {
        (
            "standard",
            "qwen3.5:4b",
            "~2.5 GB",
            "16GB 主流内存，推荐 4B 均衡模型（流畅运行不占满内存）",
            "16GB RAM detected — 4B balanced model recommended for smooth local speed",
        )
    } else {
        (
            "light",
            "qwen3.5:2b",
            "~1.4 GB",
            "内存小于 16GB，推荐 2B 超轻量模型保证系统流畅不卡顿",
            "Under 16GB RAM — 2B ultra-light model recommended to keep your machine fast",
        )
    };

    json!({
        "os": os,
        "arch": arch,
        "chip": chip,
        "ram_gb": ram_gb,
        "tier": tier,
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
                "size": "~0.6 GB",
                "reason_zh": "本地知识库与白板/对话语义检索必备向量模型",
                "reason_en": "Required embedding model for local knowledge & whiteboard search"
            }
        ]
    })
}

fn ollama_base_url_for(config: &CoreConfig) -> String {
    config
        .ollama_base_url
        .clone()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim_end_matches('/').to_string())
        .unwrap_or_else(ollama_base_url)
}

async fn core_models_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let base = ollama_base_url_for(&state.config);
    let url = format!("{base}/api/tags");
    let hardware = detect_hardware();
    let pulls = state
        .model_pulls
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    match state
        .client
        .get(&url)
        .timeout(Duration::from_secs(2))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let parsed = resp.json::<serde_json::Value>().await.unwrap_or_else(|_| json!({}));
            let models: Vec<String> = parsed
                .get("models")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            let has_recommended = models
                .iter()
                .any(|m| m == RECOMMENDED_LOCAL_MODEL || m.starts_with("qwen"));
            Json(json!({
                "ok": true,
                "ollama_running": true,
                "ollama_url": base,
                "models": models,
                "pulls": pulls,
                "recommended_model": RECOMMENDED_LOCAL_MODEL,
                "has_recommended": has_recommended,
                "hardware": hardware,
            }))
        }
        _ => Json(json!({
            "ok": true,
            "ollama_running": false,
            "ollama_url": base,
            "models": [],
            "pulls": pulls,
            "recommended_model": RECOMMENDED_LOCAL_MODEL,
            "has_recommended": false,
            "hardware": hardware,
        })),
    }
}

async fn core_models_pull_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let pulls = state
        .model_pulls
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    Json(json!({
        "ok": true,
        "pulls": pulls,
    }))
}

async fn core_models_pull_pause(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<ModelPullRequest>,
) -> impl IntoResponse {
    let model = body.model.trim().to_string();
    if model.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "model is required" })),
        )
            .into_response();
    }
    if let Ok(mut tasks) = state.model_pull_tasks.lock() {
        if let Some(handle) = tasks.remove(&model) {
            handle.abort();
        }
    }
    let updated = {
        let mut guard = state.model_pulls.lock().unwrap();
        let entry = guard.entry(model.clone()).or_insert_with(|| ModelPullProgress {
            model: model.clone(),
            status: "paused".to_string(),
            message: "已暂停 · 支持断点续传".to_string(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            speed_bps: 0,
            resumable: true,
            error: None,
            updated_at: now_ms(),
        });
        entry.status = "paused".to_string();
        entry.message = "已暂停 · 支持断点续传".to_string();
        entry.speed_bps = 0;
        entry.resumable = true;
        entry.error = None;
        entry.updated_at = now_ms();
        entry.clone()
    };
    Json(json!({
        "ok": true,
        "pull": updated,
    }))
    .into_response()
}

async fn core_models_start_ollama(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let base = ollama_base_url_for(&state.config);
    let tags_url = format!("{base}/api/tags");
    if state
        .client
        .get(&tags_url)
        .timeout(Duration::from_secs(1))
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false)
    {
        return Json(json!({
            "ok": true,
            "ollama_running": true,
            "started": false,
        }))
        .into_response();
    }

    let mut candidates: Vec<String> = vec!["ollama".to_string()];
    #[cfg(target_os = "macos")]
    {
        candidates.push("/usr/local/bin/ollama".to_string());
        candidates.push("/opt/homebrew/bin/ollama".to_string());
        candidates.push("/Applications/Ollama.app/Contents/Resources/ollama".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            candidates.push(format!("{local_app_data}\\Programs\\Ollama\\ollama.exe"));
        }
    }

    let mut spawned = false;
    for bin in candidates {
        let res = std::process::Command::new(&bin)
            .arg("serve")
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
        if res.is_ok() {
            spawned = true;
            break;
        }
    }

    if !spawned {
        return Json(json!({
            "ok": false,
            "ollama_running": false,
            "started": false,
            "error": "未找到本机 Ollama 可执行文件，请先下载安装 Ollama"
        }))
        .into_response();
    }

    for _ in 0..10 {
        tokio::time::sleep(Duration::from_millis(250)).await;
        if state
            .client
            .get(&tags_url)
            .timeout(Duration::from_secs(1))
            .send()
            .await
            .map(|r| r.status().is_success())
            .unwrap_or(false)
        {
            return Json(json!({
                "ok": true,
                "ollama_running": true,
                "started": true,
            }))
            .into_response();
        }
    }

    Json(json!({
        "ok": false,
        "ollama_running": false,
        "started": true,
        "error": "Ollama 正在启动中，请稍候点击刷新重试"
    }))
    .into_response()
}

async fn core_models_pull(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<ModelPullRequest>,
) -> impl IntoResponse {
    let model = body.model.trim().to_string();
    if model.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "model is required" })),
        )
            .into_response();
    }

    // Idempotent: if already actively downloading this model, return live progress.
    let already_running = state
        .model_pull_tasks
        .lock()
        .ok()
        .and_then(|g| g.get(&model).map(|h| !h.is_finished()))
        .unwrap_or(false);
    if already_running {
        if let Ok(pulls) = state.model_pulls.lock() {
            if let Some(existing) = pulls.get(&model) {
                return Json(json!({
                    "ok": true,
                    "model": model,
                    "pull": existing,
                }))
                .into_response();
            }
        }
    }

    let previous = state
        .model_pulls
        .lock()
        .ok()
        .and_then(|g| g.get(&model).cloned());
    let initial = ModelPullProgress {
        model: model.clone(),
        status: "downloading".to_string(),
        message: if previous.as_ref().map(|p| p.resumable).unwrap_or(false) {
            "正在从断点续传…".to_string()
        } else {
            "正在连接本地 Ollama 引擎…".to_string()
        },
        downloaded_bytes: previous.as_ref().map(|p| p.downloaded_bytes).unwrap_or(0),
        total_bytes: previous.as_ref().map(|p| p.total_bytes).unwrap_or(0),
        percent: previous.as_ref().map(|p| p.percent).unwrap_or(0),
        speed_bps: 0,
        resumable: true,
        error: None,
        updated_at: now_ms(),
    };
    if let Ok(mut pulls) = state.model_pulls.lock() {
        pulls.insert(model.clone(), initial.clone());
    }

    let client = state.updater_client.clone();
    let url = format!("{}/api/pull", ollama_base_url_for(&state.config));
    let pulls_map = Arc::clone(&state.model_pulls);
    let model_name = model.clone();

    let handle = tokio::spawn(async move {
        let resp = match client
            .post(&url)
            .json(&json!({ "name": model_name, "stream": true }))
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                if let Ok(mut g) = pulls_map.lock() {
                    let prev = g.get(&model_name).cloned();
                    g.insert(
                        model_name.clone(),
                        ModelPullProgress {
                            model: model_name,
                            status: "error".to_string(),
                            message: format!("Ollama 返回 HTTP {}", r.status().as_u16()),
                            downloaded_bytes: prev.as_ref().map(|p| p.downloaded_bytes).unwrap_or(0),
                            total_bytes: prev.as_ref().map(|p| p.total_bytes).unwrap_or(0),
                            percent: prev.as_ref().map(|p| p.percent).unwrap_or(0),
                            speed_bps: 0,
                            resumable: true,
                            error: Some(format!("ollama returned HTTP {}", r.status().as_u16())),
                            updated_at: now_ms(),
                        },
                    );
                }
                return;
            }
            Err(e) => {
                if let Ok(mut g) = pulls_map.lock() {
                    let prev = g.get(&model_name).cloned();
                    g.insert(
                        model_name.clone(),
                        ModelPullProgress {
                            model: model_name,
                            status: "error".to_string(),
                            message: "无法连接本机 Ollama 服务".to_string(),
                            downloaded_bytes: prev.as_ref().map(|p| p.downloaded_bytes).unwrap_or(0),
                            total_bytes: prev.as_ref().map(|p| p.total_bytes).unwrap_or(0),
                            percent: prev.as_ref().map(|p| p.percent).unwrap_or(0),
                            speed_bps: 0,
                            resumable: true,
                            error: Some(format!("无法连接本机 Ollama 服务: {e}")),
                            updated_at: now_ms(),
                        },
                    );
                }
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
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) {
                            if let Some(err_str) = val.get("error").and_then(|v| v.as_str()) {
                                if let Ok(mut g) = pulls_map.lock() {
                                    let prev = g.get(&model_name).cloned();
                                    g.insert(
                                        model_name.clone(),
                                        ModelPullProgress {
                                            model: model_name,
                                            status: "error".to_string(),
                                            message: err_str.to_string(),
                                            downloaded_bytes: prev.as_ref().map(|p| p.downloaded_bytes).unwrap_or(0),
                                            total_bytes: prev.as_ref().map(|p| p.total_bytes).unwrap_or(0),
                                            percent: prev.as_ref().map(|p| p.percent).unwrap_or(0),
                                            speed_bps: 0,
                                            resumable: true,
                                            error: Some(err_str.to_string()),
                                            updated_at: now_ms(),
                                        },
                                    );
                                }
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

                            if let Ok(mut g) = pulls_map.lock() {
                                let prev = g.get(&model_name).cloned();
                                let dl = completed.unwrap_or_else(|| {
                                    prev.as_ref().map(|p| p.downloaded_bytes).unwrap_or(0)
                                });
                                let tot = total.unwrap_or_else(|| {
                                    prev.as_ref().map(|p| p.total_bytes).unwrap_or(0)
                                });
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
                                    prev.as_ref().map(|p| p.percent).unwrap_or(0)
                                };
                                g.insert(
                                    model_name.clone(),
                                    ModelPullProgress {
                                        model: model_name.clone(),
                                        status: if saw_success {
                                            "installed".to_string()
                                        } else {
                                            "downloading".to_string()
                                        },
                                        message: if saw_success {
                                            "已安装就绪".to_string()
                                        } else {
                                            status_msg
                                        },
                                        downloaded_bytes: dl,
                                        total_bytes: tot,
                                        percent: pct,
                                        speed_bps: if saw_success { 0 } else { last_speed },
                                        resumable: !saw_success,
                                        error: None,
                                        updated_at: now_ms(),
                                    },
                                );
                            }
                        }
                    }
                }
                Err(e) => {
                    if let Ok(mut g) = pulls_map.lock() {
                        let prev = g.get(&model_name).cloned();
                        g.insert(
                            model_name.clone(),
                            ModelPullProgress {
                                model: model_name,
                                status: "error".to_string(),
                                message: "下载连接中断，可点击断点续传继续".to_string(),
                                downloaded_bytes: prev.as_ref().map(|p| p.downloaded_bytes).unwrap_or(0),
                                total_bytes: prev.as_ref().map(|p| p.total_bytes).unwrap_or(0),
                                percent: prev.as_ref().map(|p| p.percent).unwrap_or(0),
                                speed_bps: 0,
                                resumable: true,
                                error: Some(format!("download stream interrupted: {e}")),
                                updated_at: now_ms(),
                            },
                        );
                    }
                    return;
                }
            }
        }

        if let Ok(mut g) = pulls_map.lock() {
            if let Some(cur) = g.get_mut(&model_name) {
                if cur.status == "downloading" {
                    cur.status = "installed".to_string();
                    cur.message = "已安装就绪".to_string();
                    cur.percent = 100;
                    cur.speed_bps = 0;
                    cur.resumable = false;
                    cur.updated_at = now_ms();
                }
            }
        }
    });

    if let Ok(mut tasks) = state.model_pull_tasks.lock() {
        if let Some(prev) = tasks.insert(model.clone(), handle) {
            prev.abort();
        }
    }

    Json(json!({
        "ok": true,
        "model": model,
        "pull": initial,
    }))
    .into_response()
}

async fn core_models_chat(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<LocalChatRequest>,
) -> impl IntoResponse {
    let started = Instant::now();
    let model = body
        .model
        .filter(|m| !m.trim().is_empty())
        .unwrap_or_else(|| RECOMMENDED_LOCAL_MODEL.to_string());
    let messages: Vec<serde_json::Value> = body
        .messages
        .into_iter()
        .map(|m| json!({ "role": m.role, "content": m.content }))
        .collect();
    let url = format!("{}/api/chat", ollama_base_url_for(&state.config));
    match state
        .client
        .post(&url)
        .timeout(Duration::from_secs(120))
        .json(&json!({
            "model": model,
            "messages": messages,
            "stream": false,
            "think": false
        }))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let parsed = resp.json::<serde_json::Value>().await.unwrap_or_else(|_| json!({}));
            let reply = parsed
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(|c| c.as_str())
                .unwrap_or("")
                .to_string();
            Json(json!({
                "ok": true,
                "model": model,
                "reply": reply,
                "elapsed_ms": started.elapsed().as_millis() as u64,
            }))
            .into_response()
        }
        Ok(resp) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({
                "ok": false,
                "error": format!("本地模型返回 HTTP {}", resp.status().as_u16())
            })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "ok": false,
                "error": format!("本地模型暂不可用: {e}")
            })),
        )
            .into_response(),
    }
}

async fn core_audio_transcribe(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<LocalTranscribeRequest>,
) -> impl IntoResponse {
    let raw_b64 = body.audio_base64.trim();
    if raw_b64.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "audio_base64 is required" })),
        )
            .into_response();
    }

    let asr_base = state
        .config
        .asr_base_url
        .clone()
        .or_else(|| std::env::var("WORKSPACEX_ASR_URL").ok())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim_end_matches('/').to_string());

    if let Some(base) = asr_base {
        let endpoint = if base.ends_with("/transcribe") || base.ends_with("/transcriptions") {
            base
        } else {
            format!("{base}/transcribe")
        };
        match state
            .client
            .post(&endpoint)
            .timeout(Duration::from_secs(30))
            .json(&json!({
                "audio_base64": raw_b64,
                "mime_type": body.mime_type.as_deref().unwrap_or("audio/webm"),
                "language": body.language.as_deref().unwrap_or("zh"),
            }))
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let parsed = resp.json::<serde_json::Value>().await.unwrap_or_else(|_| json!({}));
                let text = parsed
                    .get("text")
                    .or_else(|| parsed.get("transcript"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                return Json(json!({
                    "ok": true,
                    "engine": "local-asr-http",
                    "text": text,
                }))
                .into_response();
            }
            Ok(resp) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({
                        "ok": false,
                        "engine": "local-asr-http",
                        "error": format!("本地语音转写服务返回 HTTP {}", resp.status().as_u16()),
                    })),
                )
                    .into_response();
            }
            Err(e) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "engine": "local-asr-http",
                        "error": format!("无法连接本地语音转写服务: {e}"),
                    })),
                )
                    .into_response();
            }
        }
    }

    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "ok": false,
            "engine": "unavailable",
            "error": "本机未配置离线语音转写服务（WORKSPACEX_ASR_URL）。录音音频已保存在本机，如需实时转写可开启浏览器语音识别或登录云端同步。",
        })),
    )
        .into_response()
}

async fn v1_knowledge_ingest(
    State(state): State<Arc<GatewayState>>,
    Json(payload): Json<EvidenceIngestRequest>,
) -> impl IntoResponse {
    match state.knowledge.ingest(&payload) {
        Ok(ts) => Json(json!({
            "ok": true,
            "id": payload.id,
            "sourceId": payload.source_id,
            "createdAt": ts,
        }))
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn v1_knowledge_search(
    State(state): State<Arc<GatewayState>>,
    Json(payload): Json<EvidenceSearchRequest>,
) -> impl IntoResponse {
    match state.knowledge.search(&payload) {
        Ok(hits) => Json(json!({
            "ok": true,
            "hits": hits,
        }))
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn v1_knowledge_stats(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    match state.knowledge.stats() {
        Ok(stats) => Json(stats).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn v1_benchmark_record(
    State(state): State<Arc<GatewayState>>,
    Json(payload): Json<BenchmarkRecordRequest>,
) -> impl IntoResponse {
    match state.knowledge.record_benchmark(&payload) {
        Ok(id) => Json(json!({ "ok": true, "id": id })).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn v1_benchmark_summary(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    match state.knowledge.benchmark_summary() {
        Ok(runs) => Json(json!({ "ok": true, "runs": runs })).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn v1_runtime_memory(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(state.memory.snapshot())
}

#[derive(Deserialize)]
struct UnloadRequest {
    model_id: Option<String>,
}

async fn v1_runtime_unload(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<UnloadRequest>,
) -> impl IntoResponse {
    let evicted = state.memory.unload(body.model_id.as_deref());
    Json(json!({
        "ok": true,
        "unloaded": evicted,
        "memory": state.memory.snapshot(),
    }))
}

async fn v1_capabilities_catalog() -> impl IntoResponse {
    let hw = crate::runtime_v2::detect_hardware_profile();
    match crate::runtime_v2::load_embedded_catalog() {
        Ok(catalog) => Json(json!({
            "ok": true,
            "hardware": hw,
            "catalog": catalog,
        }))
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn v1_runtime_policy(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let hw = crate::runtime_v2::detect_hardware_profile();
    Json(json!({
        "ok": true,
        "supportedModes": ["local-only", "hybrid-ai", "private-ai", "cloud-only"],
        "defaultMode": "local-only",
        "cloudEndpointConfigured": state.config.cloud_base_url.is_some(),
        "cloudApiKeyConfigured": state.config.cloud_api_key.is_some(),
        "privateAiEndpointConfigured": state.config.private_ai_base_url.is_some(),
        "hardwareTier": hw.tier,
        "hardware": hw,
    }))
}

async fn v1_capabilities_invoke(
    State(state): State<Arc<GatewayState>>,
    Json(payload): Json<crate::runtime_v2::CapabilityInvokePayload>,
) -> impl IntoResponse {
    let ollama_base = state
        .config
        .ollama_base_url
        .clone()
        .unwrap_or_else(ollama_base_url);
    let res = crate::runtime_v2::invoke_capability(
        &state.client,
        &ollama_base,
        &state.memory,
        &state.config,
        payload,
    )
    .await;
    Json(res)
}

async fn core_health(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "engine": "workspacex-core-rust",
        "version": state.config.app_version,
        "supports_desktop": true,
        "supports_browser": true,
        "supports_websocket_proxy": true,
        "gateway_url": state.gateway_url,
    }))
}

async fn core_update_check(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let mut result = check_for_update(
        &state.updater_client,
        &state.config.update_manifest_url,
        &state.config.app_version,
    )
    .await;
    result.download_state = Some(state.updater.download_state());
    Json(result)
}

async fn core_update_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(state.updater.download_state())
}

async fn core_update_download(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<DownloadUpdateRequest>,
) -> impl IntoResponse {
    match state
        .updater
        .start_download(state.updater_client.clone(), body)
    {
        Ok(dl_state) => Json(dl_state).into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn core_update_install(
    State(state): State<Arc<GatewayState>>,
    body: Option<Json<InstallUpdateRequest>>,
) -> impl IntoResponse {
    let req = body.map(|Json(b)| b).unwrap_or_default();
    match state.updater.install_update(req) {
        Ok(res) => Json(res).into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn core_update_cancel(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(state.updater.cancel_download())
}

async fn core_web_hotfix_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(state.updater.web_hotfix_status(&state.config.app_version))
}

async fn core_web_hotfix_apply(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let res = state
        .updater
        .apply_web_hotfix(
            &state.updater_client,
            &state.config.update_manifest_url,
            &state.config.app_version,
        )
        .await;
    Json(res)
}

async fn core_get_mode(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let current = state.runtime_mode.read().await.clone();
    Json(json!({
        "ok": true,
        "mode": current.mode,
        "cloud_region": current.cloud_region,
        "cloud_origin": current.cloud_origin,
        "regions": {
            "cn": "https://app.workspacex.cn",
            "us": "https://app.workspacex.us"
        }
    }))
}

async fn core_set_mode(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<UpdateModeRequest>,
) -> impl IntoResponse {
    let mut guard = state.runtime_mode.write().await;
    if let Some(m) = body.mode {
        if matches!(m.as_str(), "guest-offline" | "cloud-offline" | "cloud-online") {
            guard.mode = m;
        }
    }
    if let Some(r) = body.cloud_region {
        if r == "us" {
            guard.cloud_region = "us".to_string();
            guard.cloud_origin = "https://app.workspacex.us".to_string();
        } else if r == "cn" {
            guard.cloud_region = "cn".to_string();
            guard.cloud_origin = "https://app.workspacex.cn".to_string();
        }
    }
    Json(json!({
        "ok": true,
        "mode": guard.mode,
        "cloud_region": guard.cloud_region,
        "cloud_origin": guard.cloud_origin,
    }))
}

async fn core_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let api_health_url = format!("{}/healthz", state.config.api_upstream);
    let api_fut = async {
        state
            .client
            .get(&api_health_url)
            .timeout(Duration::from_millis(800))
            .send()
            .await
            .map(|r| r.status().is_success())
            .unwrap_or(false)
    };

    let web_fut = async {
        match (&state.config.static_web_dir, &state.config.web_upstream) {
            (Some(dir), _) if dir.exists() => ("static-spa", true),
            (_, Some(web_url)) => {
                let ok = state
                    .client
                    .get(web_url)
                    .timeout(Duration::from_millis(800))
                    .send()
                    .await
                    .map(|r| r.status().as_u16() < 500)
                    .unwrap_or(false);
                ("upstream-proxy", ok)
            }
            _ => ("api-only", false),
        }
    };

    let (api_reachable, (web_mode, web_reachable)) = tokio::join!(api_fut, web_fut);

    let boot_stage = if api_reachable && web_reachable {
        "ready"
    } else if api_reachable || web_reachable {
        "starting"
    } else {
        "waiting-services"
    };

    Json(CoreStatus {
        ok: true,
        engine: "workspacex-core-rust".to_string(),
        version: state.config.app_version.clone(),
        gateway_url: state.gateway_url.clone(),
        api_upstream: state.config.api_upstream.clone(),
        api_reachable,
        web_reachable,
        boot_stage: boot_stage.to_string(),
        web_mode: web_mode.to_string(),
        supports_desktop: true,
        supports_browser: true,
        supports_websocket_proxy: true,
        update_manifest_url: state.config.update_manifest_url.clone(),
        uptime_secs: state.started_at.elapsed().as_secs(),
    })
}

async fn v1_mcp_tools() -> Json<serde_json::Value> {
    let tools = crate::local_mcp::list_local_mcp_tools();
    Json(json!({
        "ok": true,
        "egressScope": "local",
        "tools": tools
    }))
}

async fn v1_runtime_adapters() -> Json<serde_json::Value> {
    let adapters = crate::native_adapters::native_adapter_registry();
    Json(json!({
        "ok": true,
        "storageScheme": "B",
        "localVectorEngine": "lancedb-columnar-compat",
        "adapters": adapters
    }))
}

async fn v1_canvas_templates_list(
    State(state): State<Arc<GatewayState>>,
    headers: axum::http::HeaderMap,
    axum::extract::Query(raw_query): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> impl IntoResponse {
    let bearer = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer ").or_else(|| s.strip_prefix("bearer ")));

    match execute_list_templates(state.templates.as_ref(), bearer, &raw_query) {
        Ok(resp) => (StatusCode::OK, Json(json!(resp))).into_response(),
        Err(TemplateApiError::BadRequest(code, message)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": code, "message": message })),
        )
            .into_response(),
        Err(TemplateApiError::Unauthorized(code, message)) => (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": code, "message": message })),
        )
            .into_response(),
        Err(TemplateApiError::Forbidden(code, message)) => (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": code, "message": message })),
        )
            .into_response(),
        Err(TemplateApiError::Internal(_)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "INTERNAL_ERROR" })),
        )
            .into_response(),
    }
}

async fn v1_mcp_invoke(
    State(state): State<Arc<GatewayState>>,
    Json(req): Json<crate::local_mcp::LocalMcpInvokeRequest>,
) -> Json<crate::local_mcp::LocalMcpInvokeResponse> {
    Json(crate::local_mcp::invoke_local_mcp_tool(
        &state.knowledge,
        &req,
    ))
}

async fn proxy_request(
    client: &reqwest::Client,
    upstream_base: &str,
    req: Request,
) -> Response {
    let path_and_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());
    proxy_request_with_path(client, upstream_base, req, &path_and_query).await
}

async fn proxy_request_with_path(
    client: &reqwest::Client,
    upstream_base: &str,
    req: Request,
    path_and_query: &str,
) -> Response {
    let method = req.method().clone();
    let target_url = format!("{}{}", upstream_base.trim_end_matches('/'), path_and_query);

    let mut builder = client.request(
        reqwest::Method::from_bytes(method.as_str().as_bytes()).unwrap_or(reqwest::Method::GET),
        &target_url,
    );

    for (name, value) in req.headers() {
        if !is_hop_by_hop(name.as_str()) {
            builder = builder.header(name.as_str(), value.as_bytes());
        }
    }

    let body_bytes = match req.into_body().collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(_) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": "REQUEST_BODY_UNREADABLE" })),
            )
                .into_response();
        }
    };
    if !body_bytes.is_empty() {
        builder = builder.body(body_bytes);
    }

    let upstream_resp = match builder.send().await {
        Ok(resp) => resp,
        Err(_) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": "UPSTREAM_UNAVAILABLE" })),
            )
                .into_response();
        }
    };

    let status =
        StatusCode::from_u16(upstream_resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let headers = upstream_resp.headers().clone();

    let mut out = Response::builder().status(status);
    for (name, value) in headers.iter() {
        if !is_hop_by_hop(name.as_str()) {
            if let (Ok(hn), Ok(hv)) = (
                HeaderName::from_bytes(name.as_str().as_bytes()),
                HeaderValue::from_bytes(value.as_bytes()),
            ) {
                out = out.header(hn, hv);
            }
        }
    }
    // Stream upstream response chunk-by-chunk (preserves SSE chat / research / interview streams).
    let stream = upstream_resp.bytes_stream();
    out.body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn handle_ws_upgrade(
    state: Arc<GatewayState>,
    req: Request,
    upstream: String,
    path_and_query: String,
) -> Response {
    let forward = WsForwardHeaders {
        protocol: req
            .headers()
            .get("sec-websocket-protocol")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string()),
        cookie: req
            .headers()
            .get("cookie")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string()),
        authorization: req
            .headers()
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string()),
        origin: req
            .headers()
            .get("origin")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string()),
    };
    let first_protocol = forward
        .protocol
        .as_deref()
        .and_then(|p| p.split(',').next())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let (mut parts, _body) = req.into_parts();
    match WebSocketUpgrade::from_request_parts(&mut parts, &state).await {
        Ok(mut ws) => {
            if let Some(proto) = first_protocol {
                ws = ws.protocols([proto]);
            }
            ws.on_upgrade(move |socket| async move {
                bridge_websocket(socket, &upstream, &path_and_query, forward).await;
            })
        }
        Err(err) => err.into_response(),
    }
}

async fn dispatch_fallback(
    State(state): State<Arc<GatewayState>>,
    req: Request,
) -> Response {
    let path = req.uri().path().to_string();
    let path_and_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());

    if is_aidt_api_path(&path) {
        let Some(aidt_upstream) = state.config.aidt_upstream.clone() else {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({
                    "ok": false,
                    "error": "AIDT_ENGINE_NOT_CONFIGURED"
                })),
            )
                .into_response();
        };
        let stripped_pq = path_and_query
            .strip_prefix("/_aidt")
            .unwrap_or(&path_and_query)
            .to_string();
        if is_websocket_upgrade(&req) {
            return handle_ws_upgrade(state, req, aidt_upstream, stripped_pq).await;
        }
        return proxy_request_with_path(&state.client, &aidt_upstream, req, &stripped_pq).await;
    }

    if is_aidt_static_path(&path) {
        if let Some(dir) = &state.config.aidt_static_dir {
            if dir.exists() {
                let stripped_pq = match path_and_query.strip_prefix("/_aidt") {
                    Some("") | None => "/".to_string(),
                    Some(rest) if rest.starts_with('?') => format!("/{rest}"),
                    Some(rest) => rest.to_string(),
                };
                let mut req = req;
                if let Ok(new_uri) = stripped_pq.parse::<Uri>() {
                    *req.uri_mut() = new_uri;
                }
                let index = dir.join("index.html");
                let svc = ServeDir::new(dir).not_found_service(ServeFile::new(index));
                return match svc.oneshot(req).await {
                    Ok(resp) => resp.into_response(),
                    Err(err) => (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        format!("aidt static spa error: {err}"),
                    )
                        .into_response(),
                };
            }
        }
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "ok": false,
                "error": "AIDT_STUDIO_NOT_CONFIGURED"
            })),
        )
            .into_response();
    }

    if is_websocket_upgrade(&req) {
        let upstream = if is_api_ws_path(&path) {
            state.config.api_upstream.clone()
        } else if let Some(web) = &state.config.web_upstream {
            web.clone()
        } else {
            state.config.api_upstream.clone()
        };
        return handle_ws_upgrade(state, req, upstream, path_and_query).await;
    }

    if is_api_path(&path) {
        return proxy_request(&state.client, &state.config.api_upstream, req).await;
    }

    if let Some(dir) = &state.config.static_web_dir {
        if dir.exists() {
            let index = dir.join("index.html");
            let svc = ServeDir::new(dir).not_found_service(ServeFile::new(index));
            return match svc.oneshot(req).await {
                Ok(resp) => resp.into_response(),
                Err(err) => (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("static spa error: {err}"),
                )
                    .into_response(),
            };
        }
    }

    if let Some(web_upstream) = &state.config.web_upstream {
        return proxy_request(&state.client, web_upstream, req).await;
    }

    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "error": "WEB_UPSTREAM_NOT_CONFIGURED",
            "hint": "Configure WORKSPACEX_STATIC_WEB_DIR or WORKSPACEX_WEB_UPSTREAM"
        })),
    )
        .into_response()
}

pub async fn start_gateway(config: CoreConfig) -> io::Result<GatewayHandle> {
    let templates = SqliteCanvasTemplateStore::open_in_memory()
        .map(Arc::new)
        .map_err(|e| io::Error::other(format!("failed to initialize template read store: {e}")))?;
    start_gateway_with_template_store(config, templates).await
}

pub async fn start_gateway_with_template_store(
    config: CoreConfig,
    templates: Arc<dyn CanvasTemplateReadPort>,
) -> io::Result<GatewayHandle> {
    let bind_addr = format!("{}:{}", config.bind_host, config.bind_port);
    let listener = TcpListener::bind(&bind_addr).await?;
    let addr = listener.local_addr()?;
    let gateway_url = format!("http://127.0.0.1:{}", addr.port());

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(io::Error::other)?;

    let updater_client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .user_agent(format!("WorkspaceX/{}", config.app_version))
        .build()
        .map_err(io::Error::other)?;

    let updater = Arc::new(UpdateManager::new(
        config.update_download_dir.clone(),
        config.web_hotfix_data_dir.clone(),
    ));

    let env_knowledge_path = std::env::var("WORKSPACEX_KNOWLEDGE_DB")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from);
    let configured_knowledge_path = config.knowledge_db_path.clone().or(env_knowledge_path);
    let default_knowledge_path = crate::config::default_knowledge_db_path();
    let knowledge = LocalKnowledgeStore::open_configured(
        configured_knowledge_path.as_deref(),
        &default_knowledge_path,
    )
    .map(Arc::new)
    .map_err(|err| {
        io::Error::other(format!(
            "failed to initialize persistent local SQLite knowledge store (fail-closed, no silent in-memory fallback): {err}"
        ))
    })?;

    let hw_profile = crate::runtime_v2::detect_hardware_profile();
    let memory = Arc::new(MemoryManager::for_tier(&hw_profile.tier));

    let state = Arc::new(GatewayState {
        config,
        client,
        updater_client,
        started_at: Instant::now(),
        gateway_url: gateway_url.clone(),
        runtime_mode: RwLock::new(RuntimeModeState {
            mode: "cloud-online".to_string(),
            cloud_region: "cn".to_string(),
            cloud_origin: "https://app.workspacex.cn".to_string(),
        }),
        knowledge,
        memory,
        updater: Arc::clone(&updater),
        templates,
        model_pulls: Arc::new(StdMutex::new(HashMap::new())),
        model_pull_tasks: Arc::new(StdMutex::new(HashMap::new())),
    });

    // Restrict CORS strictly to loopback & Tauri origins (prevents localhost hijacking from external websites).
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin, _| {
            is_allowed_local_origin(origin)
        }))
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/_core/health", get(core_health))
        .route("/_core/status", get(core_status))
        .route("/_core/update-check", get(core_update_check))
        .route("/_core/update-status", get(core_update_status))
        .route("/_core/update-download", axum::routing::post(core_update_download))
        .route("/_core/update-install", axum::routing::post(core_update_install))
        .route("/_core/update-cancel", axum::routing::post(core_update_cancel))
        .route("/_core/web-hotfix/status", get(core_web_hotfix_status))
        .route("/_core/web-hotfix/apply", axum::routing::post(core_web_hotfix_apply))
        .route("/_core/mode", get(core_get_mode).post(core_set_mode))
        .route("/_core/models/status", get(core_models_status))
        .route("/_core/models/pull", axum::routing::post(core_models_pull))
        .route("/_core/models/pull/status", get(core_models_pull_status))
        .route("/_core/models/pull/pause", axum::routing::post(core_models_pull_pause))
        .route("/_core/models/start-ollama", axum::routing::post(core_models_start_ollama))
        .route("/_core/models/chat", axum::routing::post(core_models_chat))
        .route("/_core/audio/transcribe", axum::routing::post(core_audio_transcribe))
        .route("/v1/capabilities/catalog", get(v1_capabilities_catalog))
        .route("/v1/capabilities/invoke", axum::routing::post(v1_capabilities_invoke))
        .route("/v1/knowledge/ingest", axum::routing::post(v1_knowledge_ingest))
        .route("/v1/knowledge/search", axum::routing::post(v1_knowledge_search))
        .route("/v1/knowledge/stats", get(v1_knowledge_stats))
        .route("/v1/benchmark/record", axum::routing::post(v1_benchmark_record))
        .route("/v1/benchmark/summary", get(v1_benchmark_summary))
        .route("/v1/runtime/memory", get(v1_runtime_memory))
        .route("/v1/runtime/unload", axum::routing::post(v1_runtime_unload))
        .route("/v1/runtime/adapters", get(v1_runtime_adapters))
        .route("/v1/mcp/tools", get(v1_mcp_tools))
        .route("/v1/mcp/invoke", axum::routing::post(v1_mcp_invoke))
        .route("/v1/runtime/execute", axum::routing::post(v1_capabilities_invoke))
        .route("/v1/runtime/policy", get(v1_runtime_policy))
        .route("/v1/canvas/templates", get(v1_canvas_templates_list))
        .fallback(dispatch_fallback)
        .with_state(state)
        .layer(cors);

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let task = tokio::spawn(async move {
        let server = axum::serve(listener, app).with_graceful_shutdown(async {
            let _ = shutdown_rx.await;
        });
        let _ = server.await;
    });

    Ok(GatewayHandle {
        addr,
        url: gateway_url,
        updater,
        shutdown_tx: Some(shutdown_tx),
        task: Some(task),
    })
}

#[cfg(test)]
mod tests {
    use super::{is_api_path, is_api_ws_path};

    #[test]
    fn routes_all_seven_api_ws_paths_to_api_without_hijacking_web_http_routes() {
        let api_ws_paths = [
            "/messaging/yjs",
            "/recording/sessions/sess-123/asr-stream",
            "/recording/realtime-asr/sessions/sess-123/captures/cap-456/stream",
            "/agent-runs/run-abc-123/events",
            "/chat/asr-draft",
            "/chat/realtime-digital-human",
            "/whiteboards/550e8400-e29b-41d4-a716-446655440000/sync",
        ];

        for path in api_ws_paths {
            assert!(
                is_api_ws_path(path),
                "expected WebSocket path {path} to route to API upstream"
            );
        }

        // WebSocket upgrades for Next.js HMR must still route to web upstream.
        assert!(!is_api_ws_path("/_next/webpack-hmr"));
        assert!(!is_api_ws_path("/agent-runs//events"));
        assert!(!is_api_ws_path("/whiteboards/a/b/sync"));

        // Regular HTTP SPA pages under /chat and /whiteboards must NOT be treated as API HTTP paths.
        assert!(!is_api_path("/chat"));
        assert!(!is_api_path("/chat/session-1"));
        assert!(!is_api_path("/whiteboards/550e8400-e29b-41d4-a716-446655440000"));
    }
}
