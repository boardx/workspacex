use std::collections::HashMap;
use std::io;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::{DefaultBodyLimit, FromRequest, FromRequestParts, Multipart, Request, State, WebSocketUpgrade};
use axum::http::{HeaderName, HeaderValue, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use http_body_util::BodyExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, RwLock};
use tower::ServiceExt;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};

use crate::canvas_templates::{
    execute_list_templates, CanvasTemplateReadPort, SqliteCanvasTemplateStore, TemplateApiError,
};
use crate::config::{
    resolve_models_dir, resolve_policy_path, resolve_workspacex_root_dir, CoreConfig,
};
use crate::health::CoreStatus;
use crate::knowledge_store::{
    BenchmarkRecordRequest, EvidenceIngestRequest, EvidenceSearchRequest, LocalKnowledgeStore,
};
use crate::memory_manager::MemoryManager;
use crate::models::{
    build_catalog_status, detect_hardware_json, dir_bytes_and_parts, find_catalog_item,
    merge_disk_resumable_pulls, spawn_model_pull_task, ModelPullProgress, RECOMMENDED_LOCAL_MODEL,
};
use crate::policy::{
    slot_for_capability, PolicyError, PolicyStore, PolicyUpdateRequest, RoutingPolicy,
};
use crate::runtime_v2::{
    extract_openai_usage_tokens, invoke_remote_anthropic, is_anthropic_provider, strip_think_blocks,
};
use crate::updater::{
    check_for_update, DownloadUpdateRequest, InstallUpdateRequest, UpdateManager,
};
use crate::voice;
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
    policy: Arc<PolicyStore>,
    models_dir: PathBuf,
    data_root_dir: PathBuf,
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
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    mirror: Option<String>,
}

impl ModelPullRequest {
    fn model_id(&self) -> String {
        self.model
            .as_deref()
            .or(self.id.as_deref())
            .unwrap_or("")
            .trim()
            .to_string()
    }
}

#[derive(serde::Deserialize)]
struct LocalChatMessage {
    role: String,
    content: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalChatRequest {
    model: Option<String>,
    messages: Vec<LocalChatMessage>,
    #[serde(default, alias = "capability")]
    slot: Option<String>,
    #[serde(default)]
    reasoning: Option<bool>,
    #[serde(default, alias = "has_local_attachment")]
    has_local_attachment: Option<bool>,
    #[serde(default)]
    sensitive: Option<bool>,
    #[serde(default, alias = "cloud_authorized")]
    cloud_authorized: Option<bool>,
}

#[derive(serde::Deserialize)]
struct LocalTranscribeRequest {
    audio_base64: String,
    #[serde(default)]
    mime_type: Option<String>,
    #[serde(default)]
    language: Option<String>,
}

#[derive(serde::Deserialize)]
struct LocalTtsRequest {
    text: String,
    #[serde(default, alias = "voice")]
    speaker: Option<String>,
}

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
    let hardware = detect_hardware_json();
    let mut pulls = state
        .model_pulls
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    merge_disk_resumable_pulls(&mut pulls, &state.models_dir);

    let (ollama_running, models) = match state
        .client
        .get(&url)
        .timeout(Duration::from_secs(2))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let parsed = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
            let models: Vec<String> = parsed
                .get("models")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            (true, models)
        }
        _ => (false, Vec::new()),
    };

    let has_recommended = models
        .iter()
        .any(|m| m == RECOMMENDED_LOCAL_MODEL || m.starts_with("qwen"));
    let catalog = build_catalog_status(
        &models,
        &pulls,
        &state.data_root_dir,
        &state.models_dir,
        &hardware,
    );
    let voice_st = voice::voice_status(&state.data_root_dir, &state.models_dir);

    Json(json!({
        "ok": true,
        "ollama_running": ollama_running,
        "ollama_url": base,
        "models": models,
        "pulls": pulls,
        "recommended_model": RECOMMENDED_LOCAL_MODEL,
        "has_recommended": has_recommended,
        "hardware": hardware,
        "catalog": catalog,
        "modelsDir": state.models_dir.to_string_lossy(),
        "voice": voice_st,
    }))
}

async fn core_models_pull_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let mut pulls = state
        .model_pulls
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    merge_disk_resumable_pulls(&mut pulls, &state.models_dir);
    Json(json!({
        "ok": true,
        "pulls": pulls,
    }))
}

async fn core_models_pull_pause(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<ModelPullRequest>,
) -> impl IntoResponse {
    let model = body.model_id();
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
    let disk_state = find_catalog_item(&model)
        .filter(|item| item.provider != "ollama" && !item.local_subdir.is_empty())
        .map(|item| {
            let dir = state.models_dir.join(item.local_subdir);
            let (bytes, _, _) = dir_bytes_and_parts(&dir);
            (bytes, item.estimated_bytes)
        });
    let updated = {
        let mut guard = state.model_pulls.lock().unwrap();
        let entry = guard.entry(model.clone()).or_insert_with(|| {
            let (dl, tot) = disk_state.unwrap_or((0, 0));
            let pct = if tot > 0 { ((dl * 100) / tot).min(99) } else { 0 };
            ModelPullProgress {
                model: model.clone(),
                status: "paused".to_string(),
                message: "已暂停 · 支持断点续传".to_string(),
                downloaded_bytes: dl,
                total_bytes: tot,
                percent: pct,
                speed_bps: 0,
                resumable: true,
                error: None,
                updated_at: now_ms(),
            }
        });
        if let Some((disk_bytes, est_total)) = disk_state {
            if disk_bytes > entry.downloaded_bytes {
                entry.downloaded_bytes = disk_bytes;
            }
            if entry.total_bytes == 0 && est_total > 0 {
                entry.total_bytes = est_total;
            }
            if entry.total_bytes > 0 && entry.downloaded_bytes > 0 {
                entry.percent = ((entry.downloaded_bytes * 100) / entry.total_bytes).min(99);
            }
        }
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
    let model = body.model_id();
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
    let disk_state = find_catalog_item(&model)
        .filter(|item| item.provider != "ollama" && !item.local_subdir.is_empty())
        .map(|item| {
            let dir = state.models_dir.join(item.local_subdir);
            let (bytes, _, _) = dir_bytes_and_parts(&dir);
            (bytes, item.estimated_bytes)
        });
    let prev_dl = previous
        .as_ref()
        .map(|p| p.downloaded_bytes)
        .unwrap_or(0)
        .max(disk_state.map(|(b, _)| b).unwrap_or(0));
    let prev_tot = previous
        .as_ref()
        .map(|p| p.total_bytes)
        .filter(|&t| t > 0)
        .unwrap_or_else(|| disk_state.map(|(_, e)| e).unwrap_or(0));
    let prev_pct = if prev_tot > 0 && prev_dl > 0 {
        ((prev_dl * 100) / prev_tot).min(99)
    } else {
        previous.as_ref().map(|p| p.percent).unwrap_or(0)
    };

    let is_resuming = previous.as_ref().map(|p| p.resumable).unwrap_or(false) || prev_dl > 0;
    let is_non_ollama = find_catalog_item(&model)
        .map(|item| item.provider != "ollama")
        .unwrap_or(false);
    let initial = ModelPullProgress {
        model: model.clone(),
        status: "downloading".to_string(),
        message: if is_resuming {
            "正在从断点续传…".to_string()
        } else if is_non_ollama {
            "正在连接模型仓库（支持断点续传）…".to_string()
        } else {
            "正在连接本地 Ollama 引擎…".to_string()
        },
        downloaded_bytes: prev_dl,
        total_bytes: prev_tot,
        percent: prev_pct,
        speed_bps: 0,
        resumable: true,
        error: None,
        updated_at: now_ms(),
    };
    if let Ok(mut pulls) = state.model_pulls.lock() {
        pulls.insert(model.clone(), initial.clone());
    }

    let handle = spawn_model_pull_task(
        model.clone(),
        body.mirror,
        ollama_base_url_for(&state.config),
        state.models_dir.clone(),
        state.updater_client.clone(),
        Arc::clone(&state.model_pulls),
    );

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
    let policy = state.policy.get_policy().await;
    let slot_id = match body.slot.as_deref() {
        Some("chat.reasoning") => "chat.reasoning",
        Some("chat.fast") => "chat.fast",
        _ if body.reasoning == Some(true) => "chat.reasoning",
        _ => slot_for_capability("chat.fast", None),
    };
    let slot_cfg = policy.slots.get(slot_id).cloned();

    let has_local_attachment = body.has_local_attachment.unwrap_or(false);
    let is_sensitive = body.sensitive.unwrap_or(false);
    let privacy_locked = (policy.privacy_lock.lock_local_attachments && has_local_attachment)
        || (policy.privacy_lock.block_cloud_for_sensitive_docs && is_sensitive);

    let messages: Vec<Value> = body
        .messages
        .into_iter()
        .map(|m| json!({ "role": m.role, "content": m.content }))
        .collect();
    let messages_val = Value::Array(messages.clone());

    let local_model = body
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .filter(|m| {
            !m.starts_with("claude-")
                && !m.starts_with("gpt-")
                && !m.starts_with("gemini-")
                && *m != "qwen-max"
                && *m != "deepseek-r1"
        })
        .map(String::from)
        .or_else(|| {
            slot_cfg
                .as_ref()
                .filter(|s| s.target == "local")
                .map(|s| s.model_id.clone())
        })
        .unwrap_or_else(|| RECOMMENDED_LOCAL_MODEL.to_string());

    let slot_target = slot_cfg
        .as_ref()
        .map(|s| s.target.as_str())
        .unwrap_or("local");
    let wants_private = !privacy_locked && slot_target == "private";
    let wants_cloud = !privacy_locked
        && policy.preset != "local-only"
        && slot_target == "cloud";
    let allow_local_fallback = slot_cfg
        .as_ref()
        .map(|s| s.fallback_to_local)
        .unwrap_or(true)
        && policy.fallback_rules.on_cloud_unavailable == "fallback-local";

    let mut budget_downgraded = false;
    if wants_private {
        let endpoint = state.config.private_ai_base_url.clone();
        let api_key = state.config.cloud_api_key.clone().or_else(|| {
            if policy.byok.enabled {
                policy.byok.api_key.clone()
            } else {
                None
            }
        });
        let private_model = body
            .model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .or_else(|| slot_cfg.as_ref().map(|s| s.model_id.clone()))
            .unwrap_or_else(|| "org-private-llm".to_string());
        let cost_tier = slot_cfg
            .as_ref()
            .map(|s| s.cost_tier.as_str())
            .unwrap_or("standard");

        if let Some(base_ep) = endpoint {
            let trimmed_ep = base_ep.trim_end_matches('/');
            let chat_url = if trimmed_ep.ends_with("/v1") {
                format!("{trimmed_ep}/chat/completions")
            } else {
                format!("{trimmed_ep}/v1/chat/completions")
            };
            let mut req = state
                .client
                .post(&chat_url)
                .timeout(Duration::from_secs(120))
                .json(&json!({
                    "model": private_model,
                    "messages": messages,
                    "stream": false,
                }));
            if let Some(k) = api_key.as_deref().filter(|s| !s.trim().is_empty()) {
                req = req.bearer_auth(k);
            }
            if let Ok(resp) = req.send().await {
                if resp.status().is_success() {
                    let parsed = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
                    let raw_reply = parsed
                        .get("choices")
                        .and_then(|c| c.as_array())
                        .and_then(|a| a.first())
                        .and_then(|f| f.get("message"))
                        .and_then(|m| m.get("content"))
                        .and_then(|c| c.as_str())
                        .unwrap_or("");
                    let reply = strip_think_blocks(raw_reply);
                    let resolved = parsed
                        .get("model")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(&private_model);
                    return Json(json!({
                        "ok": true,
                        "model": resolved,
                        "reply": reply,
                        "elapsed_ms": started.elapsed().as_millis() as u64,
                        "target": "private",
                        "slotId": slot_id,
                        "costTier": cost_tier,
                        "budgetDowngraded": false,
                        "privacyLocked": false,
                    }))
                    .into_response();
                }
            }
            if !allow_local_fallback {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({
                        "ok": false,
                        "errorCode": "CLOUD_BACKEND_ERROR",
                        "error": "私有 AI 模型调用失败，且未开启本地回退",
                    })),
                )
                    .into_response();
            }
        } else if !allow_local_fallback {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({
                    "ok": false,
                    "errorCode": "CLOUD_ENDPOINT_UNCONFIGURED",
                    "error": "未配置私有 AI 服务端点，且未开启本地回退",
                })),
            )
                .into_response();
        }
    } else if wants_cloud {
        let budget_exhausted = policy.is_budget_exhausted();
        if budget_exhausted {
            if policy.budget.auto_downgrade_to_local {
                budget_downgraded = true;
            } else {
                return (
                    StatusCode::TOO_MANY_REQUESTS,
                    Json(json!({
                        "ok": false,
                        "errorCode": "MONTHLY_TOKEN_BUDGET_EXCEEDED",
                        "error": "月度 Token 预算已达上限，且未开启自动降级回本地",
                    })),
                )
                    .into_response();
            }
        } else {
            let cloud_auth = body.cloud_authorized.unwrap_or_else(|| {
                policy.byok.enabled || !policy.fallback_rules.require_cloud_authorization
            });
            let endpoint = if policy.byok.enabled {
                policy
                    .byok
                    .endpoint
                    .clone()
                    .or_else(|| state.config.cloud_base_url.clone())
            } else {
                state.config.cloud_base_url.clone()
            };
            let api_key = if policy.byok.enabled {
                policy
                    .byok
                    .api_key
                    .clone()
                    .or_else(|| state.config.cloud_api_key.clone())
            } else {
                state.config.cloud_api_key.clone()
            };
            let cloud_model = body
                .model
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .or_else(|| {
                    if policy.byok.enabled {
                        policy.byok.model.clone()
                    } else {
                        None
                    }
                })
                .or_else(|| slot_cfg.as_ref().map(|s| s.model_id.clone()))
                .unwrap_or_else(|| "gpt-4o-mini".to_string());
            let provider = if policy.byok.enabled {
                Some(policy.byok.provider.as_str())
            } else {
                None
            };

            if !cloud_auth {
                if !allow_local_fallback {
                    return (
                        StatusCode::FORBIDDEN,
                        Json(json!({
                            "ok": false,
                            "errorCode": "CLOUD_AUTHORIZATION_REQUIRED",
                            "error": "需要显式云端授权 (cloudAuthorized=true)，且未开启本地回退",
                        })),
                    )
                        .into_response();
                }
            } else if let Some(base_ep) = endpoint {
                let cost_tier = slot_cfg
                    .as_ref()
                    .map(|s| s.cost_tier.as_str())
                    .unwrap_or("standard");
                if is_anthropic_provider(provider, &cloud_model) {
                    if let Ok((reply, resolved_model, tokens)) = invoke_remote_anthropic(
                        &state.client,
                        &base_ep,
                        api_key.as_deref(),
                        &cloud_model,
                        &messages_val,
                        None,
                    )
                    .await
                    {
                        if tokens > 0 {
                            let _ = state.policy.record_token_usage(tokens).await;
                        }
                        return Json(json!({
                            "ok": true,
                            "model": resolved_model,
                            "reply": reply,
                            "elapsed_ms": started.elapsed().as_millis() as u64,
                            "target": "cloud",
                            "slotId": slot_id,
                            "costTier": cost_tier,
                            "budgetDowngraded": false,
                            "privacyLocked": false,
                        }))
                        .into_response();
                    }
                } else {
                    let trimmed_ep = base_ep.trim_end_matches('/');
                    let chat_url = if trimmed_ep.ends_with("/v1") {
                        format!("{trimmed_ep}/chat/completions")
                    } else {
                        format!("{trimmed_ep}/v1/chat/completions")
                    };
                    let mut req = state
                        .client
                        .post(&chat_url)
                        .timeout(Duration::from_secs(120))
                        .json(&json!({
                            "model": cloud_model,
                            "messages": messages,
                            "stream": false,
                        }));
                    if let Some(k) = api_key.as_deref().filter(|s| !s.trim().is_empty()) {
                        req = req.bearer_auth(k);
                    }
                    if let Ok(resp) = req.send().await {
                        if resp.status().is_success() {
                            let parsed = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
                            let raw_reply = parsed
                                .get("choices")
                                .and_then(|c| c.as_array())
                                .and_then(|a| a.first())
                                .and_then(|f| f.get("message"))
                                .and_then(|m| m.get("content"))
                                .and_then(|c| c.as_str())
                                .unwrap_or("");
                            let reply = strip_think_blocks(raw_reply);
                            let tokens = extract_openai_usage_tokens(&parsed, reply.len());
                            if tokens > 0 {
                                let _ = state.policy.record_token_usage(tokens).await;
                            }
                            let resolved = parsed
                                .get("model")
                                .and_then(|v| v.as_str())
                                .filter(|s| !s.is_empty())
                                .unwrap_or(&cloud_model);
                            return Json(json!({
                                "ok": true,
                                "model": resolved,
                                "reply": reply,
                                "elapsed_ms": started.elapsed().as_millis() as u64,
                                "target": "cloud",
                                "slotId": slot_id,
                                "costTier": cost_tier,
                                "budgetDowngraded": false,
                                "privacyLocked": false,
                            }))
                            .into_response();
                        }
                    }
                }
                if !allow_local_fallback {
                    return (
                        StatusCode::BAD_GATEWAY,
                        Json(json!({
                            "ok": false,
                            "errorCode": "CLOUD_BACKEND_ERROR",
                            "error": "云端模型调用失败，且未开启本地回退",
                        })),
                    )
                        .into_response();
                }
            } else if !allow_local_fallback {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "errorCode": "CLOUD_ENDPOINT_UNCONFIGURED",
                        "error": "未配置云端模型端点，且未开启本地回退",
                    })),
                )
                    .into_response();
            }
        }
    }

    let url = format!("{}/api/chat", ollama_base_url_for(&state.config));
    match state
        .client
        .post(&url)
        .timeout(Duration::from_secs(120))
        .json(&json!({
            "model": local_model,
            "messages": messages,
            "stream": false,
            "think": false
        }))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let parsed = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
            let raw_reply = parsed
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(|c| c.as_str())
                .unwrap_or("");
            let reply = strip_think_blocks(raw_reply);
            Json(json!({
                "ok": true,
                "model": local_model,
                "reply": reply,
                "elapsed_ms": started.elapsed().as_millis() as u64,
                "target": "local",
                "slotId": slot_id,
                "costTier": "free",
                "budgetDowngraded": budget_downgraded,
                "privacyLocked": privacy_locked,
            }))
            .into_response()
        }
        Ok(resp) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({
                "ok": false,
                "errorCode": if privacy_locked { "PRIVACY_LOCK_CLOUD_BLOCKED" } else { "LOCAL_BACKEND_ERROR" },
                "error": format!("本地模型返回 HTTP {}", resp.status().as_u16())
            })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "ok": false,
                "errorCode": if privacy_locked { "PRIVACY_LOCK_CLOUD_BLOCKED" } else { "LOCAL_RUNTIME_UNAVAILABLE" },
                "error": format!("本地模型暂不可用: {e}")
            })),
        )
            .into_response(),
    }
}

async fn core_audio_transcribe(
    State(state): State<Arc<GatewayState>>,
    req: Request,
) -> impl IntoResponse {
    let content_type = req
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let body: LocalTranscribeRequest = if content_type.contains("multipart/form-data") {
        let mut multipart = match Multipart::from_request(req, &state).await {
            Ok(m) => m,
            Err(e) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "ok": false, "error": format!("Invalid multipart form: {e}") })),
                )
                    .into_response();
            }
        };
        let mut audio_b64 = String::new();
        let mut mime_type: Option<String> = None;
        let mut language: Option<String> = None;
        while let Ok(Some(field)) = multipart.next_field().await {
            let name = field.name().unwrap_or("").to_string();
            if name == "file" || name == "audio" {
                if mime_type.is_none() {
                    mime_type = field.content_type().map(|s| s.to_string());
                }
                match field.bytes().await {
                    Ok(bytes) => {
                        use base64::Engine;
                        audio_b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                    }
                    Err(e) => {
                        return (
                            StatusCode::BAD_REQUEST,
                            Json(json!({ "ok": false, "error": format!("Failed to read uploaded audio field: {e}") })),
                        )
                            .into_response();
                    }
                }
            } else if name == "language" || name == "lang" {
                if let Ok(txt) = field.text().await {
                    let t = txt.trim().to_string();
                    if !t.is_empty() {
                        language = Some(t);
                    }
                }
            } else if name == "mime_type" || name == "mimeType" {
                if let Ok(txt) = field.text().await {
                    let t = txt.trim().to_string();
                    if !t.is_empty() {
                        mime_type = Some(t);
                    }
                }
            }
        }
        LocalTranscribeRequest {
            audio_base64: audio_b64,
            mime_type,
            language,
        }
    } else {
        let collected = match req.into_body().collect().await {
            Ok(c) => c.to_bytes(),
            Err(e) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "ok": false, "error": format!("Failed to read request body: {e}") })),
                )
                    .into_response();
            }
        };
        match serde_json::from_slice::<LocalTranscribeRequest>(&collected) {
            Ok(parsed) => parsed,
            Err(e) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "ok": false, "error": format!("Invalid JSON body: {e}") })),
                )
                    .into_response();
            }
        }
    };

    let raw_b64 = body.audio_base64.trim();
    if raw_b64.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "audio_base64 or multipart file is required" })),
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
                let parsed = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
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

    let lang = body.language.as_deref().unwrap_or("auto");
    match voice::transcribe_local_audio_with_lang(
        &state.data_root_dir,
        &state.models_dir,
        raw_b64,
        lang,
    )
    .await
    {
        Ok(text) => Json(json!({
            "ok": true,
            "engine": voice::STT_ENGINE_ID,
            "text": text,
        }))
        .into_response(),
        Err(err) => {
            let status = if err.is_unavailable {
                StatusCode::SERVICE_UNAVAILABLE
            } else if err.code == "INVALID_AUDIO_BASE64"
                || err.code == "AUDIO_TOO_LARGE"
                || err.code == "AUDIO_FORMAT_UNSUPPORTED"
            {
                StatusCode::BAD_REQUEST
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            (
                status,
                Json(json!({
                    "ok": false,
                    "code": err.code,
                    "engine": voice::STT_ENGINE_ID,
                    "error": err.message,
                })),
            )
                .into_response()
        }
    }
}

async fn core_audio_tts(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<LocalTtsRequest>,
) -> impl IntoResponse {
    let text = body.text;
    let speaker = body.speaker.unwrap_or_else(|| "vivian".to_string());
    let root_dir = state.data_root_dir.clone();
    let models_dir = state.models_dir.clone();

    let res = tokio::task::spawn_blocking(move || {
        voice::synthesize_local_speech(&root_dir, &models_dir, &text, &speaker)
    })
    .await;

    match res {
        Ok(Ok(audio_b64)) => Json(json!({
            "ok": true,
            "engine": voice::TTS_ENGINE_ID,
            "audioBase64": audio_b64,
            "mimeType": "audio/wav",
        }))
        .into_response(),
        Ok(Err(err)) => {
            let status = if err.is_unavailable {
                StatusCode::SERVICE_UNAVAILABLE
            } else if err.code == "EMPTY_TEXT" {
                StatusCode::BAD_REQUEST
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            (
                status,
                Json(json!({
                    "ok": false,
                    "code": err.code,
                    "engine": voice::TTS_ENGINE_ID,
                    "error": err.message,
                })),
            )
                .into_response()
        }
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "ok": false,
                "code": "TTS_JOIN_ERROR",
                "error": format!("TTS 任务执行异常: {e}"),
            })),
        )
            .into_response(),
    }
}

async fn core_voice_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(voice::voice_status(&state.data_root_dir, &state.models_dir))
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

fn build_policy_response(state: &GatewayState, policy: &RoutingPolicy) -> Value {
    let view = policy.to_public_view();
    let hw = crate::runtime_v2::detect_hardware_profile();
    let cloud_endpoint_configured = state.config.cloud_base_url.is_some()
        || (view.byok.enabled && view.byok.endpoint.is_some());
    let cloud_api_key_configured =
        state.config.cloud_api_key.is_some() || view.byok.api_key_configured;
    let private_ai_endpoint_configured = state.config.private_ai_base_url.is_some();

    json!({
        "ok": true,
        "supportedModes": ["local-only", "hybrid-ai", "private-ai", "cloud-only"],
        "defaultMode": policy.legacy_default_mode(),
        "cloudEndpointConfigured": cloud_endpoint_configured,
        "cloudApiKeyConfigured": cloud_api_key_configured,
        "privateAiEndpointConfigured": private_ai_endpoint_configured,
        "hardwareTier": hw.tier,
        "hardware": hw,
        "policy": view,
    })
}

async fn v1_runtime_policy(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let policy = state.policy.get_policy().await;
    Json(build_policy_response(&state, &policy))
}

async fn v1_runtime_policy_post(
    State(state): State<Arc<GatewayState>>,
    Json(raw): Json<Value>,
) -> impl IntoResponse {
    let req: PolicyUpdateRequest = match serde_json::from_value(raw) {
        Ok(r) => r,
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "ok": false,
                    "errorCode": "INVALID_POLICY",
                    "error": format!("Invalid policy update payload: {e}"),
                })),
            )
                .into_response();
        }
    };
    match state.policy.update_policy(req).await {
        Ok(updated) => {
            {
                let mut mode_guard = state.runtime_mode.write().await;
                mode_guard.mode = if updated.preset == "local-only" {
                    "local-only".to_string()
                } else {
                    "cloud-online".to_string()
                };
            }
            Json(build_policy_response(&state, &updated)).into_response()
        }
        Err(PolicyError::Validation(msg)) => (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "ok": false,
                "errorCode": "INVALID_POLICY",
                "error": msg,
            })),
        )
            .into_response(),
        Err(PolicyError::Io(msg)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "ok": false,
                "errorCode": "POLICY_PERSISTENCE_FAILED",
                "error": msg,
            })),
        )
            .into_response(),
    }
}

async fn v1_capabilities_invoke(
    State(state): State<Arc<GatewayState>>,
    Json(payload): Json<crate::runtime_v2::CapabilityInvokePayload>,
) -> impl IntoResponse {
    let ollama_base = ollama_base_url_for(&state.config);
    let res = crate::runtime_v2::invoke_capability_with_policy(
        &state.client,
        &ollama_base,
        &state.memory,
        &state.config,
        Some(&state.policy),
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
        if matches!(
            m.as_str(),
            "local-only" | "guest-offline" | "cloud-offline" | "cloud-online"
        ) {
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

fn strip_api_prefix_pq(path_and_query: &str) -> String {
    if path_and_query == "/api" {
        return "/".to_string();
    }
    if let Some(rest) = path_and_query.strip_prefix("/api") {
        if rest.starts_with('?') {
            return format!("/{rest}");
        }
        if rest.starts_with('/') {
            return rest.to_string();
        }
    }
    path_and_query.to_string()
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
        let is_api_ws = is_api_ws_path(&path);
        let upstream = if is_api_ws {
            state.config.api_upstream.clone()
        } else if let Some(web) = &state.config.web_upstream {
            web.clone()
        } else {
            state.config.api_upstream.clone()
        };
        let forward_pq = if is_api_ws && state.config.strip_api_prefix {
            strip_api_prefix_pq(&path_and_query)
        } else {
            path_and_query
        };
        return handle_ws_upgrade(state, req, upstream, forward_pq).await;
    }

    if is_api_path(&path) {
        if state.config.strip_api_prefix {
            let stripped = strip_api_prefix_pq(&path_and_query);
            return proxy_request_with_path(&state.client, &state.config.api_upstream, req, &stripped).await;
        }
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

    let policy_path = resolve_policy_path(config.policy_path.as_deref());
    let policy = Arc::new(PolicyStore::open(policy_path).map_err(|err| {
        io::Error::other(format!("failed to initialize model-routing policy store: {err}"))
    })?);
    let initial_policy = policy.get_policy().await;
    let initial_runtime_mode = if initial_policy.preset == "local-only" {
        "local-only".to_string()
    } else {
        "cloud-online".to_string()
    };

    let models_dir = resolve_models_dir(config.models_dir.as_deref());
    let data_root_dir = resolve_workspacex_root_dir(&models_dir);

    let state = Arc::new(GatewayState {
        config,
        client,
        updater_client,
        started_at: Instant::now(),
        gateway_url: gateway_url.clone(),
        runtime_mode: RwLock::new(RuntimeModeState {
            mode: initial_runtime_mode,
            cloud_region: "cn".to_string(),
            cloud_origin: "https://app.workspacex.cn".to_string(),
        }),
        knowledge,
        memory,
        policy,
        models_dir,
        data_root_dir,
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
        .route(
            "/_core/audio/transcribe",
            axum::routing::post(core_audio_transcribe).layer(DefaultBodyLimit::max(64 * 1024 * 1024)),
        )
        .route("/_core/audio/tts", axum::routing::post(core_audio_tts))
        .route("/_core/voice/status", get(core_voice_status))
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
        .route(
            "/v1/runtime/policy",
            get(v1_runtime_policy).post(v1_runtime_policy_post),
        )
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
