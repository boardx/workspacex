use std::collections::HashMap;
use std::io;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering as AtomicOrdering};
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
    build_catalog_status, cancel_pull, canonical_model_key, check_disk_space_preflight,
    delete_local_model_pack, detect_hardware_json, dir_bytes_and_parts, find_catalog_item,
    localize_catalog_status_for_locale, localize_pull_status_message_en,
    merge_disk_resumable_pulls, required_bytes_with_margin, resolve_existing_model_dir_in_roots,
    spawn_model_pull_task, ModelPullProgress, ERR_INSUFFICIENT_DISK_SPACE, ERR_INVALID_MODEL_PATH,
    ERR_OLLAMA_DELETE_UNSUPPORTED, ERR_UNKNOWN_MODEL, RECOMMENDED_LOCAL_MODEL,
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
pub(crate) struct RuntimeModeState {
    pub(crate) mode: String,
    pub(crate) cloud_region: String,
    pub(crate) cloud_origin: String,
}

#[derive(Debug, Deserialize)]
struct UpdateModeRequest {
    mode: Option<String>,
    #[serde(default, alias = "cloudRegion")]
    cloud_region: Option<String>,
    #[serde(default, alias = "cloudOrigin")]
    cloud_origin: Option<String>,
}

fn load_persisted_runtime_mode(data_root_dir: &std::path::Path) -> Option<RuntimeModeState> {
    let path = data_root_dir.join("runtime-mode.json");
    let raw = std::fs::read_to_string(path).ok()?;
    let parsed: RuntimeModeState = serde_json::from_str(&raw).ok()?;
    if parsed.mode.trim().is_empty() || parsed.cloud_origin.trim().is_empty() {
        return None;
    }
    Some(parsed)
}

fn save_persisted_runtime_mode(data_root_dir: &std::path::Path, state: &RuntimeModeState) {
    if let Err(e) = std::fs::create_dir_all(data_root_dir) {
        let _ = e;
        return;
    }
    if let Ok(serialized) = serde_json::to_string_pretty(state) {
        let _ = std::fs::write(data_root_dir.join("runtime-mode.json"), serialized);
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub(crate) struct GatewayState {
    pub(crate) config: CoreConfig,
    pub(crate) client: reqwest::Client,
    updater_client: reqwest::Client,
    started_at: Instant,
    pub(crate) started_at_iso: String,
    gateway_url: String,
    pub(crate) runtime_mode: RwLock<RuntimeModeState>,
    pub(crate) knowledge: Arc<LocalKnowledgeStore>,
    pub(crate) memory: Arc<MemoryManager>,
    pub(crate) policy: Arc<PolicyStore>,
    pub(crate) local_workspace: Arc<crate::local_api::LocalWorkspaceStore>,
    models_dir: PathBuf,
    pub(crate) data_root_dir: PathBuf,
    persist_runtime_mode: bool,
    updater: Arc<UpdateManager>,
    templates: Arc<dyn CanvasTemplateReadPort>,
    isolated_mode: Arc<AtomicBool>,
    default_api_probe_at_ms: AtomicU64,
    default_api_probe_ok: AtomicBool,
    model_pulls: Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    model_pull_tasks: Arc<StdMutex<HashMap<String, tokio::task::JoinHandle<()>>>>,
}

impl GatewayState {
    pub(crate) fn is_isolated(&self) -> bool {
        self.config.isolated_mode
            || self.isolated_mode.load(AtomicOrdering::SeqCst)
            || voice::is_isolated_mode()
    }

    pub(crate) fn resolve_ollama_base_url(&self) -> Result<String, &'static str> {
        if self.is_isolated() {
            return self
                .config
                .validated_isolated_ollama_url_for_mode(true)
                .map(|url| url.trim_end_matches('/').to_string());
        }
        Ok(ollama_base_url_for(&self.config))
    }

    pub(crate) async fn is_default_local_api_3200_listening(&self) -> bool {
        let now = now_ms();
        let last = self.default_api_probe_at_ms.load(AtomicOrdering::Relaxed);
        if last > 0 && now.saturating_sub(last) < 3_000 {
            return self.default_api_probe_ok.load(AtomicOrdering::Relaxed);
        }
        let ok = tokio::time::timeout(
            Duration::from_millis(80),
            tokio::net::TcpStream::connect("127.0.0.1:3200"),
        )
        .await
        .map(|res| res.is_ok())
        .unwrap_or(false);
        self.default_api_probe_ok.store(ok, AtomicOrdering::Relaxed);
        self.default_api_probe_at_ms.store(now.max(1), AtomicOrdering::Relaxed);
        ok
    }
}

pub struct GatewayHandle {
    pub addr: SocketAddr,
    pub url: String,
    updater: Arc<UpdateManager>,
    isolated_mode: Arc<AtomicBool>,
    model_pulls: Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    model_pull_tasks: Arc<StdMutex<HashMap<String, tokio::task::JoinHandle<()>>>>,
    shutdown_tx: Option<oneshot::Sender<()>>,
    task: Option<tokio::task::JoinHandle<()>>,
}

impl GatewayHandle {
    pub fn updater(&self) -> Arc<UpdateManager> {
        Arc::clone(&self.updater)
    }

    pub fn model_pulls(&self) -> Arc<StdMutex<HashMap<String, ModelPullProgress>>> {
        Arc::clone(&self.model_pulls)
    }

    pub fn model_pull_tasks(&self) -> Arc<StdMutex<HashMap<String, tokio::task::JoinHandle<()>>>> {
        Arc::clone(&self.model_pull_tasks)
    }

    pub fn set_isolated_mode(&self, isolated: bool) {
        self.isolated_mode.store(isolated, AtomicOrdering::SeqCst);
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

const CORE_GATEWAY_BACKCHANNEL_HEADER: &str = "x-workspacex-core-gateway";

fn parse_strict_loopback_host_port(host_hdr: &str) -> Option<u16> {
    let trimmed = host_hdr.trim();
    let port_str = if let Some(p) = trimmed.strip_prefix("127.0.0.1:") {
        p
    } else if trimmed.len() > "localhost:".len()
        && trimmed[.."localhost:".len()].eq_ignore_ascii_case("localhost:")
    {
        &trimmed["localhost:".len()..]
    } else {
        return None;
    };
    if port_str.is_empty() || !port_str.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    port_str.parse::<u16>().ok().filter(|&p| p > 0)
}

fn resolve_trusted_core_gateway_url(req: &Request, state: &GatewayState) -> Option<String> {
    let port = req
        .headers()
        .get(axum::http::header::HOST)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_strict_loopback_host_port)
        .or_else(|| (state.config.bind_port > 0).then_some(state.config.bind_port))
        .or_else(|| {
            state
                .gateway_url
                .strip_prefix("http://")
                .and_then(parse_strict_loopback_host_port)
        });
    port.map(|p| format!("http://127.0.0.1:{p}"))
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
        || path == "/knowledge-graph/briefing"
        || path.starts_with("/knowledge-graph/briefing/")
}

fn resolve_request_gateway_origin(req: &Request, state: &GatewayState) -> String {
    if let Some(raw_host) = req
        .headers()
        .get(axum::http::header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
    {
        if let Some(port) = parse_strict_loopback_host_port(raw_host) {
            let host_name = if raw_host.to_ascii_lowercase().starts_with("localhost:") {
                "localhost"
            } else {
                "127.0.0.1"
            };
            return format!("http://{host_name}:{port}");
        }
    }
    state.gateway_url.clone()
}

fn rewrite_web_sidecar_location(
    raw_location: &str,
    web_upstream: &str,
    gateway_origin: &str,
) -> Option<String> {
    let web_port = web_upstream
        .trim()
        .trim_end_matches('/')
        .strip_prefix("http://")
        .and_then(parse_strict_loopback_host_port)?;
    let loc = raw_location.trim();
    for host in ["localhost", "127.0.0.1"] {
        let prefix = format!("http://{host}:{web_port}");
        if loc.len() >= prefix.len() && loc[..prefix.len()].eq_ignore_ascii_case(&prefix) {
            let rest = &loc[prefix.len()..];
            if rest.is_empty()
                || rest.starts_with('/')
                || rest.starts_with('?')
                || rest.starts_with('#')
            {
                return Some(format!("{}{rest}", gateway_origin.trim_end_matches('/')));
            }
        }
    }
    None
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
    #[serde(default, rename = "modelId")]
    model_id: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    mirror: Option<String>,
}

impl ModelPullRequest {
    fn model_id(&self) -> String {
        self.model_id
            .as_deref()
            .or(self.model.as_deref())
            .or(self.id.as_deref())
            .unwrap_or("")
            .trim()
            .to_string()
    }
}

#[derive(serde::Deserialize)]
struct ModelLifecycleRequest {
    #[serde(default, rename = "modelId")]
    model_id: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    id: Option<String>,
}

impl ModelLifecycleRequest {
    fn raw_model_id(&self) -> &str {
        self.model_id
            .as_deref()
            .or(self.model.as_deref())
            .or(self.id.as_deref())
            .unwrap_or("")
    }
}

fn is_invalid_model_id(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.contains('\0')
        || trimmed.starts_with('/')
        || trimmed.chars().any(|c| c.is_whitespace())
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

fn request_prefers_english(uri: &Uri, headers: &axum::http::HeaderMap) -> bool {
    if let Some(q) = uri.query() {
        for pair in q.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k == "locale" || k == "lang" {
                    let low = v.trim().to_ascii_lowercase();
                    return low == "en" || low.starts_with("en-") || low.starts_with("en_");
                }
            }
        }
    }
    if let Some(cookie) = headers
        .get(axum::http::header::COOKIE)
        .and_then(|v| v.to_str().ok())
    {
        for part in cookie.split(';') {
            if let Some((k, v)) = part.trim().split_once('=') {
                if k.trim() == "workspacex-locale" {
                    let low = v.trim().to_ascii_lowercase();
                    return low == "en" || low.starts_with("en-");
                }
            }
        }
    }
    if let Some(accept_lang) = headers
        .get(axum::http::header::ACCEPT_LANGUAGE)
        .and_then(|v| v.to_str().ok())
    {
        let first = accept_lang
            .split(',')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if first == "en" || first.starts_with("en-") || first.starts_with("en;") {
            return true;
        }
    }
    false
}

async fn core_models_status(
    State(state): State<Arc<GatewayState>>,
    uri: Uri,
    headers: axum::http::HeaderMap,
) -> impl IntoResponse {
    let is_en = request_prefers_english(&uri, &headers);
    let isolated = state.is_isolated();
    let resolved_base = state.resolve_ollama_base_url();
    let hardware = detect_hardware_json();
    let mut pulls = state
        .model_pulls
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    merge_disk_resumable_pulls(&mut pulls, &state.models_dir);

    let (ollama_running, models) = match &resolved_base {
        Ok(base) => {
            let url = format!("{base}/api/tags");
            match state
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
                                .filter_map(|m| {
                                    m.get("name").and_then(|n| n.as_str()).map(|s| s.to_string())
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    (true, models)
                }
                _ => (false, Vec::new()),
            }
        }
        Err(_) => (false, Vec::new()),
    };

    let has_recommended = models
        .iter()
        .any(|m| m == RECOMMENDED_LOCAL_MODEL || m.starts_with("qwen"));
    let mut catalog = build_catalog_status(
        &models,
        &pulls,
        &state.data_root_dir,
        &state.models_dir,
        &hardware,
    );
    if is_en {
        localize_catalog_status_for_locale(&mut catalog, true);
        for progress in pulls.values_mut() {
            if let Some(en_msg) = localize_pull_status_message_en(&progress.message) {
                progress.message = en_msg.to_string();
            }
        }
    }
    let voice_st = voice::voice_status(&state.data_root_dir, &state.models_dir);

    let ollama_url_opt = resolved_base.as_ref().ok().cloned();
    let ollama_error_opt = resolved_base.as_ref().err().copied();
    let sd_cli_path = crate::models::find_sdcpp_cli_binary(&state.data_root_dir);

    let ollama_bootstrap = current_ollama_bootstrap_status();

    Json(json!({
        "ok": true,
        "isolated_mode": isolated,
        "ollama_running": ollama_running,
        "ollama_bootstrap": ollama_bootstrap,
        "ollama_url": ollama_url_opt,
        "ollama_error": ollama_error_opt,
        "models": models,
        "pulls": pulls,
        "recommended_model": RECOMMENDED_LOCAL_MODEL,
        "has_recommended": has_recommended,
        "hardware": hardware,
        "catalog": catalog,
        "modelsDir": state.models_dir.to_string_lossy(),
        "voice": voice_st,
        "sd_cli_ready": sd_cli_path.is_some(),
        "sdCliReady": sd_cli_path.is_some(),
        "sdCliPath": sd_cli_path.as_ref().map(|p| p.to_string_lossy().to_string()),
    }))
}

async fn core_models_install_sd_cli(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "isolated_mode": true,
                "errorCode": "ISOLATED_MODE_BLOCKED",
                "error": "sd-cli runtime download is disabled in isolated preview mode",
            })),
        )
            .into_response();
    }
    match crate::models::install_sdcpp_cli_runtime(&state.data_root_dir, &state.client).await {
        Ok(payload) => Json(payload).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({
                "ok": false,
                "runtime_ready": false,
                "runtimeReady": false,
                "errorCode": "SD_CLI_INSTALL_FAILED",
                "error": err,
            })),
        )
            .into_response(),
    }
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
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "errorCode": "ISOLATED_MODE_BLOCKED",
                "error": "model pull pause is disabled in isolated preview mode",
            })),
        )
            .into_response();
    }

    let raw_model = body.model_id();
    if raw_model.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "model is required" })),
        )
            .into_response();
    }
    let model = canonical_model_key(&raw_model);
    let active_handle = state
        .model_pull_tasks
        .lock()
        .ok()
        .and_then(|mut tasks| {
            tasks
                .remove(&model)
                .or_else(|| (model != raw_model).then(|| tasks.remove(&raw_model)).flatten())
        });
    if let Some(handle) = active_handle {
        handle.abort();
        let _ = tokio::time::timeout(Duration::from_secs(2), handle).await;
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
        if model != raw_model {
            guard.remove(&raw_model);
        }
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
                error_code: None,
                available_disk_bytes: None,
                required_disk_bytes: None,
                shortfall_bytes: None,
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
        entry.error_code = None;
        entry.available_disk_bytes = None;
        entry.required_disk_bytes = None;
        entry.shortfall_bytes = None;
        entry.updated_at = now_ms();
        entry.clone()
    };
    Json(json!({
        "ok": true,
        "pull": updated,
    }))
    .into_response()
}

async fn core_models_pull_cancel(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<ModelLifecycleRequest>,
) -> impl IntoResponse {
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "errorCode": "ISOLATED_MODE_BLOCKED",
                "error": "model pull cancel is disabled in isolated preview mode",
            })),
        )
            .into_response();
    }

    let raw = body.raw_model_id();
    if is_invalid_model_id(raw) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "ok": false,
                "errorCode": "INVALID_MODEL_ID",
                "error": "modelId must be a non-empty valid model identifier without path traversal",
            })),
        )
            .into_response();
    }

    let trimmed = raw.trim();
    let Some(item) = find_catalog_item(trimmed) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({
                "ok": false,
                "errorCode": "MODEL_NOT_FOUND",
                "error": format!("Unknown catalog model: {trimmed}"),
            })),
        )
            .into_response();
    };

    match cancel_pull(
        &state.models_dir,
        item.id,
        &state.model_pulls,
        &state.model_pull_tasks,
    )
    .await
    {
        Ok(res) => {
            let did_cancel = res.aborted_active_task || res.removed_part_files > 0;
            let status = if did_cancel {
                "cancelled"
            } else {
                "not_running"
            };
            Json(json!({
                "ok": true,
                "modelId": res.model,
                "status": status,
                "cancelled": did_cancel,
                "abortedActiveTask": res.aborted_active_task,
                "removedPartFiles": res.removed_part_files,
            }))
            .into_response()
        }
        Err(err) => {
            let (http_status, error_code) = match err.code.as_str() {
                ERR_INVALID_MODEL_PATH => (StatusCode::BAD_REQUEST, "INVALID_MODEL_ID"),
                ERR_UNKNOWN_MODEL => (StatusCode::NOT_FOUND, "MODEL_NOT_FOUND"),
                _ => (StatusCode::INTERNAL_SERVER_ERROR, err.code.as_str()),
            };
            (
                http_status,
                Json(json!({
                    "ok": false,
                    "errorCode": error_code,
                    "error": err.message,
                })),
            )
                .into_response()
        }
    }
}

async fn core_models_delete(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<ModelLifecycleRequest>,
) -> impl IntoResponse {
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "errorCode": "ISOLATED_MODE_BLOCKED",
                "error": "model deletion is disabled in isolated preview mode",
            })),
        )
            .into_response();
    }

    let raw = body.raw_model_id();
    if is_invalid_model_id(raw) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "ok": false,
                "errorCode": "INVALID_MODEL_ID",
                "error": "modelId must be a non-empty valid model identifier without path traversal",
            })),
        )
            .into_response();
    }

    let trimmed = raw.trim();
    let Some(item) = find_catalog_item(trimmed) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({
                "ok": false,
                "errorCode": "MODEL_NOT_FOUND",
                "error": format!("Unknown catalog model: {trimmed}"),
            })),
        )
            .into_response();
    };

    if item.provider == "ollama" || item.local_subdir.is_empty() {
        return (
            StatusCode::NOT_IMPLEMENTED,
            Json(json!({
                "ok": false,
                "modelId": item.id,
                "deleted": false,
                "errorCode": ERR_OLLAMA_DELETE_UNSUPPORTED,
                "error": format!(
                    "Ollama model deletion is not supported via local filesystem delete: {}",
                    item.id
                ),
            })),
        )
            .into_response();
    }

    match delete_local_model_pack(
        &state.models_dir,
        item.id,
        &state.model_pulls,
        &state.model_pull_tasks,
    )
    .await
    {
        Ok(res) => {
            if !res.deleted {
                return (
                    StatusCode::NOT_FOUND,
                    Json(json!({
                        "ok": false,
                        "modelId": res.model,
                        "deleted": false,
                        "status": "not_installed",
                        "errorCode": "MODEL_NOT_INSTALLED",
                        "error": "模型未安装或目录不存在",
                    })),
                )
                    .into_response();
            }
            Json(json!({
                "ok": true,
                "modelId": res.model,
                "deleted": true,
                "status": "deleted",
                "removedBytes": res.removed_bytes,
            }))
            .into_response()
        }
        Err(err) => {
            if err.code == ERR_OLLAMA_DELETE_UNSUPPORTED {
                return (
                    StatusCode::NOT_IMPLEMENTED,
                    Json(json!({
                        "ok": false,
                        "modelId": item.id,
                        "deleted": false,
                        "errorCode": ERR_OLLAMA_DELETE_UNSUPPORTED,
                        "error": err.message,
                    })),
                )
                    .into_response();
            }
            let (http_status, error_code) = match err.code.as_str() {
                ERR_INVALID_MODEL_PATH => (StatusCode::BAD_REQUEST, "INVALID_MODEL_ID"),
                ERR_UNKNOWN_MODEL => (StatusCode::NOT_FOUND, "MODEL_NOT_FOUND"),
                _ => (StatusCode::INTERNAL_SERVER_ERROR, err.code.as_str()),
            };
            (
                http_status,
                Json(json!({
                    "ok": false,
                    "errorCode": error_code,
                    "error": err.message,
                })),
            )
                .into_response()
        }
    }
}

pub fn ollama_binary_candidates() -> Vec<String> {
    let mut candidates: Vec<String> = Vec::new();
    for env_key in ["WORKSPACEX_OLLAMA_BIN", "AIDT_OLLAMA_BIN"] {
        if let Ok(val) = std::env::var(env_key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                candidates.push(trimmed.to_string());
            }
        }
    }
    candidates.push("ollama".to_string());
    #[cfg(target_os = "macos")]
    {
        candidates.push("/usr/local/bin/ollama".to_string());
        candidates.push("/opt/homebrew/bin/ollama".to_string());
        candidates.push("/Applications/Ollama.app/Contents/Resources/ollama".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(user_profile) = std::env::var("USERPROFILE") {
            let trimmed = user_profile.trim();
            if !trimmed.is_empty() {
                candidates.push(format!("{trimmed}\\.workspacex\\runtime\\ollama\\ollama.exe"));
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let trimmed = local_app_data.trim();
            if !trimmed.is_empty() {
                candidates.push(format!("{trimmed}\\Programs\\Ollama\\ollama.exe"));
                candidates.push(format!("{trimmed}\\Ollama\\ollama.exe"));
            }
        }
        if let Ok(program_files) = std::env::var("ProgramFiles") {
            let trimmed = program_files.trim();
            if !trimmed.is_empty() {
                candidates.push(format!("{trimmed}\\Ollama\\ollama.exe"));
            }
        }
        if let Ok(user_profile) = std::env::var("USERPROFILE") {
            let trimmed = user_profile.trim();
            if !trimmed.is_empty() {
                candidates.push(format!("{trimmed}\\AppData\\Local\\Programs\\Ollama\\ollama.exe"));
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                for rel in [
                    exe_dir.join("aidt-engine").join("ollama-runtime").join("ollama.exe"),
                    exe_dir
                        .join("resources")
                        .join("aidt-engine")
                        .join("ollama-runtime")
                        .join("ollama.exe"),
                ] {
                    if rel.is_file() {
                        candidates.push(rel.to_string_lossy().to_string());
                    }
                }
            }
        }
    }
    candidates
}

#[derive(Clone, Debug, Serialize)]
pub struct OllamaBootstrapStatus {
    pub status: String, // "idle" | "downloading" | "extracting" | "starting" | "ready" | "error"
    pub percent: u8,
    pub message: String,
    pub error: Option<String>,
}

impl Default for OllamaBootstrapStatus {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            percent: 0,
            message: String::new(),
            error: None,
        }
    }
}

fn ollama_bootstrap_state() -> &'static std::sync::Mutex<OllamaBootstrapStatus> {
    static STATE: std::sync::OnceLock<std::sync::Mutex<OllamaBootstrapStatus>> =
        std::sync::OnceLock::new();
    STATE.get_or_init(|| std::sync::Mutex::new(OllamaBootstrapStatus::default()))
}

fn set_ollama_bootstrap_status(status: &str, percent: u8, message: &str, error: Option<String>) {
    if let Ok(mut g) = ollama_bootstrap_state().lock() {
        g.status = status.to_string();
        g.percent = percent;
        g.message = message.to_string();
        g.error = error;
    }
}

pub fn current_ollama_bootstrap_status() -> OllamaBootstrapStatus {
    ollama_bootstrap_state()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

pub const OLLAMA_WINDOWS_OSS_URL: &str =
    "https://files.workspacex.cn/workspacex/runtime/ollama-windows-amd64.zip";

/// Transparently checks whether local Ollama is reachable and, if not, silently launches
/// `ollama serve` in the background (with `CREATE_NO_WINDOW` on Windows so no CMD window flashes).
/// Returns `Ok(true)` if Ollama was newly started and became ready, `Ok(false)` if it was already
/// running, or `Err(reason)` if Ollama is not installed or exited early.
pub async fn ensure_ollama_running_silent(
    client: &reqwest::Client,
    base_url: &str,
    max_wait_polls: usize,
) -> Result<bool, String> {
    let tags_url = format!("{}/api/tags", base_url.trim_end_matches('/'));
    if client
        .get(&tags_url)
        .timeout(Duration::from_secs(1))
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false)
    {
        set_ollama_bootstrap_status("ready", 100, "本地 AI 引擎已就绪", None);
        return Ok(false);
    }

    set_ollama_bootstrap_status("starting", 95, "正在后台启动本地 AI 引擎…", None);
    let mut spawned_child: Option<std::process::Child> = None;
    for bin in ollama_binary_candidates() {
        let bin_path = std::path::Path::new(&bin);
        if (bin.contains('/') || bin.contains('\\')) && !bin_path.is_file() {
            continue;
        }
        let mut cmd = std::process::Command::new(&bin);
        cmd.arg("serve")
            .env("OLLAMA_HOST", "127.0.0.1:11434")
            .env("OLLAMA_NO_CLOUD", "1")
            .env("OLLAMA_NOPRUNE", "1")
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        if let Some(parent) = bin_path.parent().filter(|p| p.is_dir()) {
            cmd.current_dir(parent);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP keeps background Ollama invisible & detached.
            cmd.creation_flags(0x0800_0000 | 0x0000_0200);
        }
        if let Ok(child) = cmd.spawn() {
            spawned_child = Some(child);
            break;
        }
    }

    let Some(mut child) = spawned_child else {
        return Err("OLLAMA_NOT_INSTALLED".to_string());
    };

    for _ in 0..max_wait_polls {
        tokio::time::sleep(Duration::from_millis(250)).await;
        if client
            .get(&tags_url)
            .timeout(Duration::from_secs(1))
            .send()
            .await
            .map(|r| r.status().is_success())
            .unwrap_or(false)
        {
            set_ollama_bootstrap_status("ready", 100, "本地 AI 引擎已就绪", None);
            return Ok(true);
        }
        if let Ok(Some(exit_status)) = child.try_wait() {
            let reason = format!("OLLAMA_EXITED_EARLY:{}", exit_status.code().unwrap_or(-1));
            set_ollama_bootstrap_status(
                "error",
                0,
                "本地 AI 引擎启动异常退出，请重试",
                Some(reason.clone()),
            );
            return Err(reason);
        }
    }

    set_ollama_bootstrap_status(
        "error",
        0,
        "本地 AI 引擎启动超时，请点击刷新重试",
        Some("OLLAMA_START_TIMEOUT".to_string()),
    );
    Err("OLLAMA_START_TIMEOUT".to_string())
}

#[cfg(target_os = "windows")]
fn managed_windows_ollama_dir() -> Option<std::path::PathBuf> {
    std::env::var("USERPROFILE")
        .ok()
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty())
        .map(|p| std::path::PathBuf::from(p).join(".workspacex").join("runtime").join("ollama"))
}

/// Ensures local Ollama is installed and running silently with zero user intervention.
/// Guarded by a single-flight mutex so startup hook, UI retry, and model pulls never race
/// on the portable zip file. Downloads from Aliyun OSS (`files.workspacex.cn`) first.
pub async fn ensure_ollama_installed_and_running_silent(
    client: &reqwest::Client,
    base_url: &str,
    max_wait_polls: usize,
) -> Result<bool, String> {
    static BOOTSTRAP_LOCK: std::sync::OnceLock<tokio::sync::Mutex<()>> =
        std::sync::OnceLock::new();
    let _guard = BOOTSTRAP_LOCK
        .get_or_init(|| tokio::sync::Mutex::new(()))
        .lock()
        .await;

    match ensure_ollama_running_silent(client, base_url, max_wait_polls).await {
        Ok(started) => return Ok(started),
        Err(err) if err != "OLLAMA_NOT_INSTALLED" => return Err(err),
        Err(_) => {}
    }

    #[cfg(target_os = "windows")]
    {
        use futures_util::StreamExt;
        use std::os::windows::process::CommandExt;
        use tokio::io::AsyncWriteExt;

        let Some(install_dir) = managed_windows_ollama_dir() else {
            return Err("OLLAMA_NOT_INSTALLED".to_string());
        };
        let exe_path = install_dir.join("ollama.exe");
        if !exe_path.is_file() {
            if tokio::fs::create_dir_all(&install_dir).await.is_err() {
                return Err("OLLAMA_INSTALL_DIR_FAILED".to_string());
            }
            let zip_part = install_dir.join("ollama-windows-amd64.zip.part");
            let zip_final = install_dir.join("ollama-windows-amd64.zip");
            let download_urls = [
                OLLAMA_WINDOWS_OSS_URL,
                "https://gh-proxy.com/https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip",
                "https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip",
            ];
            let dl_client = reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .timeout(Duration::from_secs(900))
                .build()
                .unwrap_or_else(|_| client.clone());

            set_ollama_bootstrap_status("downloading", 1, "正在从高速 OSS 镜像自动准备本地 AI 引擎…", None);
            let mut downloaded = false;
            for url in download_urls {
                let existing_len = tokio::fs::metadata(&zip_part)
                    .await
                    .map(|m| m.len())
                    .unwrap_or(0);
                let mut req = dl_client.get(url);
                if existing_len > 0 {
                    req = req.header("Range", format!("bytes={existing_len}-"));
                }
                let Ok(resp) = req.send().await else {
                    continue;
                };
                let status = resp.status();
                if !status.is_success() {
                    continue;
                }
                let is_partial = status == reqwest::StatusCode::PARTIAL_CONTENT;
                let total_bytes = resp
                    .content_length()
                    .map(|cl| if is_partial { existing_len + cl } else { cl })
                    .unwrap_or(0);
                let mut written: u64 = if is_partial { existing_len } else { 0 };
                let file_res = if is_partial {
                    tokio::fs::OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(&zip_part)
                        .await
                } else {
                    tokio::fs::File::create(&zip_part).await
                };
                let Ok(mut file) = file_res else {
                    continue;
                };
                let mut stream = resp.bytes_stream();
                let mut write_ok = true;
                while let Some(chunk_res) = stream.next().await {
                    match chunk_res {
                        Ok(chunk) => {
                            if file.write_all(&chunk).await.is_err() {
                                write_ok = false;
                                break;
                            }
                            written += chunk.len() as u64;
                            if total_bytes > 0 {
                                let pct = ((written.saturating_mul(90)) / total_bytes).min(90) as u8;
                                set_ollama_bootstrap_status(
                                    "downloading",
                                    pct,
                                    &format!("正在从 OSS 下载本地 AI 引擎（{pct}%）…"),
                                    None,
                                );
                            }
                        }
                        Err(_) => {
                            write_ok = false;
                            break;
                        }
                    }
                }
                let _ = file.flush().await;
                drop(file);
                if write_ok && written > 10_000_000 && tokio::fs::rename(&zip_part, &zip_final).await.is_ok() {
                    downloaded = true;
                    break;
                }
            }

            if !downloaded {
                set_ollama_bootstrap_status(
                    "error",
                    0,
                    "本地 AI 引擎下载失败，请检查网络后重试",
                    Some("OLLAMA_AUTO_DOWNLOAD_FAILED".to_string()),
                );
                return Err("OLLAMA_AUTO_DOWNLOAD_FAILED".to_string());
            }

            set_ollama_bootstrap_status("extracting", 92, "正在解压本地 AI 引擎…", None);
            let ps_script = format!(
                "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                zip_final.to_string_lossy().replace('\'', "''"),
                install_dir.to_string_lossy().replace('\'', "''"),
            );
            let extract_ok = tokio::task::spawn_blocking(move || {
                std::process::Command::new("powershell")
                    .args([
                        "-NoProfile",
                        "-NonInteractive",
                        "-WindowStyle",
                        "Hidden",
                        "-Command",
                        &ps_script,
                    ])
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .creation_flags(0x0800_0000)
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false)
            })
            .await
            .unwrap_or(false);
            let _ = tokio::fs::remove_file(&zip_final).await;

            if !extract_ok || !exe_path.is_file() {
                set_ollama_bootstrap_status(
                    "error",
                    0,
                    "本地 AI 引擎解压失败，请检查磁盘空间后重试",
                    Some("OLLAMA_AUTO_EXTRACT_FAILED".to_string()),
                );
                return Err("OLLAMA_AUTO_EXTRACT_FAILED".to_string());
            }
        }

        return ensure_ollama_running_silent(client, base_url, max_wait_polls.max(60)).await;
    }

    #[cfg(not(target_os = "windows"))]
    {
        set_ollama_bootstrap_status(
            "error",
            0,
            "未检测到本地 AI 引擎",
            Some("OLLAMA_NOT_INSTALLED".to_string()),
        );
        Err("OLLAMA_NOT_INSTALLED".to_string())
    }
}

async fn core_models_start_ollama(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let isolated = state.is_isolated();
    let base = match state.resolve_ollama_base_url() {
        Ok(base) => base,
        Err(reason) => {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({
                    "ok": false,
                    "isolated_mode": isolated,
                    "ollama_running": false,
                    "started": false,
                    "errorCode": reason,
                    "error": "host ollama startup is disabled in isolated mode",
                })),
            )
                .into_response();
        }
    };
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

    // Never spawn host subprocesses (e.g. `ollama serve`) in isolated mode under any condition.
    if isolated {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "isolated_mode": true,
                "ollama_running": false,
                "started": false,
                "errorCode": "ISOLATED_SUBPROCESS_BLOCKED",
                "error": "host subprocess launch (ollama serve) is disabled in isolated mode; configured isolated Ollama target is unreachable",
            })),
        )
            .into_response();
    }

    match ensure_ollama_installed_and_running_silent(&state.client, &base, 40).await {
        Ok(started) => Json(json!({
            "ok": true,
            "ollama_running": true,
            "started": started,
        }))
        .into_response(),
        Err(code) if code == "OLLAMA_NOT_INSTALLED" || code == "OLLAMA_AUTO_DOWNLOAD_FAILED" => Json(json!({
            "ok": false,
            "ollama_running": false,
            "ollama_installed": false,
            "started": false,
            "errorCode": code,
            "error": "本地 AI 引擎自动准备未完成，请检查网络连接后重试"
        }))
        .into_response(),
        Err(_) => Json(json!({
            "ok": false,
            "ollama_running": false,
            "ollama_installed": true,
            "started": true,
            "errorCode": "OLLAMA_STARTING",
            "error": "本地推理引擎正在后台启动，请稍候片刻"
        }))
        .into_response(),
    }
}

async fn core_models_pull(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<ModelPullRequest>,
) -> impl IntoResponse {
    let raw_model = body.model_id();
    if raw_model.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "model is required" })),
        )
            .into_response();
    }
    let model = canonical_model_key(&raw_model);
    let catalog_item = find_catalog_item(&model);
    let is_non_ollama = catalog_item
        .map(|item| item.provider != "ollama")
        .unwrap_or(false);

    // Fail closed BEFORE any pre-download state mutation or outbound HTTP request.
    if state.is_isolated() && is_non_ollama {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "isolated_mode": true,
                "errorCode": "ISOLATED_MODE_BLOCKED",
                "error": "model pull is disabled in isolated preview mode",
            })),
        )
            .into_response();
    }

    let ollama_base = match state.resolve_ollama_base_url() {
        Ok(base) => base,
        Err(reason) => {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({
                    "ok": false,
                    "isolated_mode": state.is_isolated(),
                    "errorCode": reason,
                    "error": "model pulls are disabled in isolated mode without an allowlisted isolated Ollama URL",
                })),
            )
                .into_response();
        }
    };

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
    let disk_state = catalog_item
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

    // X02: Synchronous disk-space preflight for local filesystem model packs BEFORE spawning task.
    if let Some(item) = catalog_item.filter(|i| i.provider != "ollama") {
        let extra_roots = crate::config::legacy_models_search_dirs(&state.models_dir);
        let already_installed =
            resolve_existing_model_dir_in_roots(item, &state.models_dir, &extra_roots).is_some();
        if !already_installed {
            let remaining_raw = item.estimated_bytes.saturating_sub(prev_dl);
            if let Err(err) = check_disk_space_preflight(&state.models_dir, remaining_raw) {
                if err.code == ERR_INSUFFICIENT_DISK_SPACE {
                    let avail = err.available_bytes.unwrap_or(0);
                    let req = err
                        .required_bytes
                        .unwrap_or_else(|| required_bytes_with_margin(remaining_raw));
                    let shortfall = err
                        .shortfall_bytes
                        .unwrap_or_else(|| req.saturating_sub(avail));
                    let err_text = err.to_string();
                    let failed_progress = ModelPullProgress {
                        model: model.clone(),
                        status: "error".to_string(),
                        message: err_text.clone(),
                        downloaded_bytes: prev_dl,
                        total_bytes: if prev_tot > 0 {
                            prev_tot
                        } else {
                            item.estimated_bytes
                        },
                        percent: prev_pct,
                        speed_bps: 0,
                        resumable: true,
                        error: Some(err_text),
                        error_code: Some(ERR_INSUFFICIENT_DISK_SPACE.to_string()),
                        available_disk_bytes: Some(avail),
                        required_disk_bytes: Some(req),
                        shortfall_bytes: Some(shortfall),
                        updated_at: now_ms(),
                    };
                    if let Ok(mut pulls) = state.model_pulls.lock() {
                        pulls.insert(model.clone(), failed_progress.clone());
                    }
                    return (
                        StatusCode::INSUFFICIENT_STORAGE,
                        Json(json!({
                            "ok": false,
                            "model": model,
                            "modelId": model,
                            "errorCode": ERR_INSUFFICIENT_DISK_SPACE,
                            "error": err.message,
                            "requiredBytes": req,
                            "availableBytes": avail,
                            "shortfallBytes": shortfall,
                            "requiredDiskBytes": req,
                            "availableDiskBytes": avail,
                            "shortfallDiskBytes": shortfall,
                            "pull": failed_progress,
                        })),
                    )
                        .into_response();
                }
            }
        }
    }

    // Transparently ensure local Ollama is installed & running before pulling an Ollama model
    // so Windows/macOS users never have to manually install or launch Ollama first.
    if !is_non_ollama && !state.is_isolated() {
        let _ = ensure_ollama_running_silent(&state.client, &ollama_base, 8).await;
    }

    let is_resuming = previous.as_ref().map(|p| p.resumable).unwrap_or(false) || prev_dl > 0;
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
        error_code: None,
        available_disk_bytes: None,
        required_disk_bytes: None,
        shortfall_bytes: None,
        updated_at: now_ms(),
    };
    if let Ok(mut pulls) = state.model_pulls.lock() {
        pulls.insert(model.clone(), initial.clone());
    }

    let handle = spawn_model_pull_task(
        model.clone(),
        body.mirror,
        ollama_base,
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

    let isolated = state.is_isolated();
    let slot_target = slot_cfg
        .as_ref()
        .map(|s| s.target.as_str())
        .unwrap_or("local");
    let wants_private = !isolated
        && !privacy_locked
        && policy.preset != "local-only"
        && slot_target == "private";
    let wants_cloud = !isolated
        && !privacy_locked
        && policy.preset != "local-only"
        && slot_target == "cloud";
    let allow_local_fallback = slot_cfg
        .as_ref()
        .map(|s| s.fallback_to_local)
        .unwrap_or(true)
        && policy.fallback_rules.on_cloud_unavailable == "fallback-local";

    if isolated
        && !allow_local_fallback
        && (slot_target == "private" || slot_target == "cloud")
    {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "isolated_mode": true,
                "errorCode": "ISOLATED_CLOUD_BLOCKED",
                "error": "remote cloud/private AI calls are disabled in isolated mode",
            })),
        )
            .into_response();
    }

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
                    let chat_body = crate::runtime_v2::build_openai_compat_chat_body(
                        trimmed_ep,
                        &cloud_model,
                        &json!(messages),
                        &json!({}),
                    );
                    let mut req = state
                        .client
                        .post(&chat_url)
                        .timeout(Duration::from_secs(210))
                        .json(&chat_body);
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

    let ollama_base = match state.resolve_ollama_base_url() {
        Ok(base) => base,
        Err(reason) => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({
                    "ok": false,
                    "isolated_mode": isolated,
                    "errorCode": reason,
                    "error": "isolated mode has no allowlisted local Ollama endpoint",
                })),
            )
                .into_response();
        }
    };
    let url = format!("{ollama_base}/api/chat");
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

    let isolated = state.is_isolated();
    let asr_base = state
        .config
        .asr_base_url
        .clone()
        .or_else(|| {
            if isolated {
                None
            } else {
                std::env::var("WORKSPACEX_ASR_URL").ok()
            }
        })
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim_end_matches('/').to_string());

    if let Some(base) = asr_base {
        let base = match state.config.validated_isolated_upstream_for_mode(isolated, &base, "asr") {
            Ok(valid) => valid.to_string(),
            Err(reason) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "isolated_mode": isolated,
                        "errorCode": reason,
                        "error": "ASR upstream blocked in isolated mode",
                    })),
                )
                    .into_response();
            }
        };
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
    match transcribe_audio_local_first_with_aliyun_fallback(&state, raw_b64, lang).await {
        Ok((engine, text)) => Json(json!({
            "ok": true,
            "engine": engine,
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

/// Local-first STT (`qwen3-asr-0.6b-int8` / `sensevoice-small-int8` via `sherpa-onnx-offline`)
/// with automatic fallback to Aliyun DashScope (`qwen-audio-turbo`) when local ASR is unavailable
/// and a DashScope API key is configured (never falls back to cloud in isolated mode).
async fn transcribe_audio_local_first_with_aliyun_fallback(
    state: &Arc<GatewayState>,
    raw_b64: &str,
    lang: &str,
) -> Result<(&'static str, String), voice::VoiceError> {
    match voice::transcribe_local_audio_with_lang(
        &state.data_root_dir,
        &state.models_dir,
        raw_b64,
        lang,
    )
    .await
    {
        Ok(text) => return Ok((voice::STT_ENGINE_ID, text)),
        Err(local_err) => {
            if state.is_isolated() {
                return Err(local_err);
            }
            let api_key = std::env::var("DASHSCOPE_API_KEY")
                .ok()
                .or_else(|| std::env::var("ALIYUN_DASHSCOPE_API_KEY").ok())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let Some(key) = api_key else {
                return Err(local_err);
            };
            let data_uri = format!("data:audio/wav;base64,{raw_b64}");
            let payload = json!({
                "model": "qwen-audio-turbo",
                "messages": [{
                    "role": "user",
                    "content": [
                        { "type": "input_audio", "input_audio": { "data": data_uri, "format": "wav" } },
                        { "type": "text", "text": "请将这段语音准确转写为纯文本，不要添加任何解释或前后缀。" }
                    ]
                }]
            });
            match state
                .updater_client
                .post("https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions")
                .bearer_auth(key)
                .timeout(Duration::from_secs(30))
                .json(&payload)
                .send()
                .await
            {
                Ok(resp) if resp.status().is_success() => {
                    let body: Value = resp.json().await.unwrap_or_else(|_| json!({}));
                    let text = body
                        .pointer("/choices/0/message/content")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    Ok(("aliyun-dashscope-asr", text))
                }
                _ => Err(local_err),
            }
        }
    }
}

fn pcm16le_to_wav(pcm: &[u8], sample_rate: u32, channels: u16) -> Vec<u8> {
    let data_len = pcm.len() as u32;
    let byte_rate = sample_rate * (channels as u32) * 2;
    let block_align = channels * 2;
    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36u32.saturating_add(data_len)).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());
    wav.extend_from_slice(&channels.to_le_bytes());
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    wav.extend_from_slice(pcm);
    wav
}

fn persist_local_realtime_segment(state: &Arc<GatewayState>, session_id: &str, segment_text: &str, duration_ms: u64, mark_idle: bool) {
    let Some(mut rec) = state.local_workspace.query_json_one(
        "SELECT record_json FROM local_realtime_transcriptions WHERE session_id = ?1",
        session_id,
    ) else {
        return;
    };
    let trimmed = segment_text.trim();
    if !trimmed.is_empty() {
        let existing = rec.get("content").and_then(|v| v.as_str()).unwrap_or("");
        let next_content = if existing.trim().is_empty() {
            trimmed.to_string()
        } else {
            format!("{existing}\n{trimmed}")
        };
        rec["content"] = json!(next_content);
    }
    let prev_dur = rec.get("durationMs").and_then(|v| v.as_u64()).unwrap_or(0);
    rec["durationMs"] = json!(prev_dur.max(duration_ms));
    if mark_idle {
        rec["status"] = json!("idle");
    }
    let now = crate::local_api::now_iso8601();
    rec["updatedAt"] = json!(now);
    if let Ok(conn) = state.local_workspace.conn.lock() {
        let _ = conn.execute(
            "UPDATE local_realtime_transcriptions SET record_json = ?1, updated_at = ?2 WHERE session_id = ?3",
            rusqlite::params![rec.to_string(), now, session_id],
        );
    }
}

async fn run_local_flux2_image_generate(
    data_root_dir: &std::path::Path,
    prompt: &str,
    out_path: &std::path::Path,
) -> Result<(), String> {
    let sd_cli = crate::models::find_sdcpp_cli_binary(data_root_dir).ok_or_else(|| {
        "本机未安装 stable-diffusion.cpp (sd-cli) 生图运行时，请在「模型管理」点击安装 sd-cli（~10 MB）。"
            .to_string()
    })?;
    let primary_models_dir = data_root_dir.join("models");
    let mut model_dirs = vec![primary_models_dir.join("flux2-klein-4b")];
    for extra_root in crate::config::legacy_models_search_dirs(&primary_models_dir) {
        model_dirs.push(extra_root.join("flux2-klein-4b"));
        model_dirs.push(extra_root.join("flux-2-klein-4b"));
    }
    if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            let home_path = std::path::PathBuf::from(trimmed);
            model_dirs.push(home_path.join(".workspacex").join("models").join("flux2-klein-4b"));
            model_dirs.push(
                home_path
                    .join("Library")
                    .join("Application Support")
                    .join("AIDT")
                    .join("models")
                    .join("flux2-klein-4b"),
            );
        }
    }
    let found_dir = model_dirs.into_iter().find(|d| {
        d.join("flux-2-klein-4b-Q4_K_M.gguf").exists()
            && d.join("flux2-vae.safetensors").exists()
            && d.join("Qwen3-4B-Instruct-2507-Q4_K_M.gguf").exists()
    });
    let Some(dir) = found_dir else {
        return Err(
            "本机尚未下载完整的 FLUX.2 Klein 4B 模型包，请在「模型管理 → 多模态本地模型管理」下载 flux2-klein-4b。"
                .to_string(),
        );
    };

    let diffusion = dir.join("flux-2-klein-4b-Q4_K_M.gguf");
    let vae = dir.join("flux2-vae.safetensors");
    let llm = dir.join("Qwen3-4B-Instruct-2507-Q4_K_M.gguf");
    let out_owned = out_path.to_path_buf();
    let prompt_owned = prompt.to_string();

    let output = tokio::task::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(&sd_cli);
        cmd.arg("--diffusion-model")
            .arg(&diffusion)
            .arg("--vae")
            .arg(&vae)
            .arg("--llm")
            .arg(&llm)
            .arg("-p")
            .arg(&prompt_owned)
            .arg("-W")
            .arg("512")
            .arg("-H")
            .arg("512")
            .arg("--steps")
            .arg("4")
            .arg("--cfg-scale")
            .arg("1.0")
            .arg("--diffusion-fa")
            .arg("-o")
            .arg(&out_owned);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        cmd.output()
    })
    .await
    .map_err(|e| format!("sd-cli 任务异常: {e}"))?
    .map_err(|e| format!("无法启动 sd-cli: {e}"))?;

    if !output.status.success() || !out_path.exists() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail: String = stderr.chars().rev().take(240).collect::<String>().chars().rev().collect();
        return Err(format!("FLUX.2 本地生图执行失败: {}", tail.trim()));
    }
    Ok(())
}

async fn core_models_image_generate(
    State(state): State<Arc<GatewayState>>,
    headers: axum::http::HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let prompt = body
        .get("prompt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("");
    if prompt.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "prompt is required" })),
        )
            .into_response();
    }

    let policy = state.policy.get_policy().await;
    let effective_preset = body
        .get("policyPreset")
        .and_then(|v| v.as_str())
        .or_else(|| headers.get("x-workspacex-model-policy").and_then(|v| v.to_str().ok()))
        .unwrap_or(&policy.preset)
        .to_string();
    let slot = policy.slots.get("image.generate");
    let prefer_local = effective_preset == "local-only"
        || slot.map(|s| s.target == "local").unwrap_or(true);
    let allow_cloud_fallback_to_local =
        policy.fallback_rules.on_cloud_unavailable == "fallback-local"
            || policy.fallback_rules.on_cloud_unavailable == "fallback_local";

    let images_dir = state.data_root_dir.join("generated-images");
    let _ = std::fs::create_dir_all(&images_dir);
    let filename = format!("img-{}.png", uuid::Uuid::new_v4().simple());
    let out_path = images_dir.join(&filename);

    if prefer_local {
        match run_local_flux2_image_generate(&state.data_root_dir, prompt, &out_path).await {
            Ok(()) => {
                return Json(json!({
                    "ok": true,
                    "imageUrl": format!("/_core/generated-images/{filename}"),
                    "model": "flux2-klein-4b",
                    "provider": "sd-cli",
                    "target": "local",
                    "policyPreset": effective_preset,
                    "fallbackUsed": false
                }))
                .into_response();
            }
            Err(err) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "error": err,
                        "model": "flux2-klein-4b",
                        "target": "local",
                        "policyPreset": effective_preset
                    })),
                )
                    .into_response();
            }
        }
    }

    let mut cloud_error = "云端生图服务未配置或未登录（Plan B/C 需登录云端账号或配置 API Key）".to_string();
    if !state.config.isolated_mode {
        if let Ok(openai_key) = std::env::var("OPENAI_API_KEY") {
            let key = openai_key.trim();
            if !key.is_empty() {
                let model = slot
                    .map(|s| s.model_id.as_str())
                    .filter(|m| !m.is_empty())
                    .unwrap_or("gpt-image-1");
                if let Ok(resp) = state
                    .client
                    .post("https://api.openai.com/v1/images/generations")
                    .bearer_auth(key)
                    .timeout(Duration::from_secs(90))
                    .json(&json!({ "model": model, "prompt": prompt, "size": "1024x1024", "response_format": "b64_json" }))
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(parsed) = resp.json::<Value>().await {
                            if let Some(b64) = parsed
                                .get("data")
                                .and_then(|d| d.as_array())
                                .and_then(|a| a.first())
                                .and_then(|item| item.get("b64_json"))
                                .and_then(|v| v.as_str())
                            {
                                use base64::Engine as _;
                                if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                                    if std::fs::write(&out_path, &bytes).is_ok() {
                                        return Json(json!({
                                            "ok": true,
                                            "imageUrl": format!("/_core/generated-images/{filename}"),
                                            "model": model,
                                            "provider": "openai",
                                            "target": "cloud",
                                            "policyPreset": effective_preset,
                                            "fallbackUsed": false
                                        }))
                                        .into_response();
                                    }
                                }
                            }
                        }
                    } else {
                        cloud_error = format!("云端生图接口返回 HTTP {}", resp.status().as_u16());
                    }
                }
            }
        }
    }

    if allow_cloud_fallback_to_local {
        if run_local_flux2_image_generate(&state.data_root_dir, prompt, &out_path)
            .await
            .is_ok()
        {
            return Json(json!({
                "ok": true,
                "imageUrl": format!("/_core/generated-images/{filename}"),
                "model": "flux2-klein-4b",
                "provider": "sd-cli",
                "target": "local",
                "policyPreset": effective_preset,
                "fallbackUsed": true,
                "fallbackReason": cloud_error
            }))
            .into_response();
        }
    }

    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "ok": false,
            "error": cloud_error,
            "policyPreset": effective_preset
        })),
    )
        .into_response()
}

async fn core_serve_generated_image(
    State(state): State<Arc<GatewayState>>,
    axum::extract::Path(filename): axum::extract::Path<String>,
) -> impl IntoResponse {
    if !filename.ends_with(".png")
        || !filename
            .trim_end_matches(".png")
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let path = state.data_root_dir.join("generated-images").join(&filename);
    match tokio::fs::read(&path).await {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(axum::http::header::CONTENT_TYPE, "image/png")
            .header(axum::http::header::CACHE_CONTROL, "public, max-age=86400")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

/// Desktop Client (`workspacex-core`) ALWAYS issues local realtime ASR tickets
/// so realtime transcription runs on the local model (`qwen3-asr-0.6b-int8`)
/// without failing on cloud network/ASR unavailability.
/// Web browsers bypass `workspacex-core` and use the cloud ASR model directly.
async fn issue_local_realtime_asr_ticket(
    axum::extract::Path(session_id): axum::extract::Path<String>,
    State(state): State<Arc<GatewayState>>,
) -> Response {
    let capture_id = format!("cap-{}", uuid::Uuid::new_v4().simple());
    let ticket = format!("local-asr-{}", uuid::Uuid::new_v4().simple());
    let now = crate::local_api::now_iso8601();
    let expires_at = crate::local_api::iso8601_after_secs(600);
    if let Some(mut rec) = state.local_workspace.query_json_one(
        "SELECT record_json FROM local_realtime_transcriptions WHERE session_id = ?1",
        &session_id,
    ) {
        rec["status"] = json!("recording");
        rec["updatedAt"] = json!(now);
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let _ = conn.execute(
                "UPDATE local_realtime_transcriptions SET record_json = ?1, updated_at = ?2 WHERE session_id = ?3",
                rusqlite::params![rec.to_string(), now, session_id],
            );
        }
    }
    Json(json!({
        "captureId": capture_id,
        "ticket": ticket,
        "expiresAt": expires_at,
        "websocketPath": format!("/recording/realtime-asr/sessions/{session_id}/captures/{capture_id}/stream")
    }))
    .into_response()
}

async fn ws_local_realtime_asr(
    axum::extract::Path((session_id, capture_id)): axum::extract::Path<(String, String)>,
    State(state): State<Arc<GatewayState>>,
    req: Request,
) -> Response {
    // WorkspaceX Desktop Client ALWAYS runs realtime ASR via the local model
    // (`qwen3-asr-0.6b-int8`); standard browsers hit the cloud API directly.
    let (mut parts, _body) = req.into_parts();
    match WebSocketUpgrade::from_request_parts(&mut parts, &state).await {
        Ok(ws) => ws
            .on_upgrade(move |socket| {
                handle_local_realtime_asr_socket(socket, state, session_id, capture_id)
            })
            .into_response(),
        Err(rej) => rej.into_response(),
    }
}

async fn handle_local_realtime_asr_socket(
    mut socket: axum::extract::ws::WebSocket,
    state: Arc<GatewayState>,
    session_id: String,
    capture_id: String,
) {
    use axum::extract::ws::Message as WsMsg;
    use base64::Engine;

    const CHUNK_BYTES_3S: usize = 96_000; // 16kHz * 2 bytes * 3s
    const MIN_FLUSH_BYTES: usize = 3_200; // 100ms minimum audio
    let mut pcm_buf: Vec<u8> = Vec::with_capacity(CHUNK_BYTES_3S + 8192);
    let mut total_pcm_bytes: u64 = 0;
    let mut seg_start_ms: u64 = 0;
    let mut ordinal: u64 = 0;
    let mut started = false;

    while let Some(Ok(msg)) = socket.recv().await {
        match msg {
            WsMsg::Text(txt) => {
                let parsed: Value = serde_json::from_str(&txt).unwrap_or_else(|_| json!({}));
                match parsed.get("type").and_then(|v| v.as_str()) {
                    Some("start") => {
                        started = true;
                        let ready = json!({ "type": "ready", "captureId": capture_id }).to_string();
                        if socket.send(WsMsg::Text(ready.into())).await.is_err() {
                            break;
                        }
                    }
                    Some("stop") => {
                        let stopping = json!({ "type": "stopping", "captureId": capture_id }).to_string();
                        let _ = socket.send(WsMsg::Text(stopping.into())).await;
                        let end_ms = (total_pcm_bytes * 1000) / 32_000;
                        if pcm_buf.len() >= MIN_FLUSH_BYTES {
                            let wav = pcm16le_to_wav(&pcm_buf, 16_000, 1);
                            pcm_buf.clear();
                            let b64 = base64::engine::general_purpose::STANDARD.encode(&wav);
                            match voice::transcribe_local_audio_with_lang(
                                &state.data_root_dir,
                                &state.models_dir,
                                &b64,
                                "auto",
                            )
                            .await
                            {
                                Ok(text) => {
                                    let clean = text.trim();
                                    if !clean.is_empty() {
                                        ordinal += 1;
                                        let seg_id = format!("seg-{capture_id}-{ordinal}");
                                        persist_local_realtime_segment(&state, &session_id, clean, end_ms, false);
                                        let ev = json!({
                                            "type": "final",
                                            "captureId": capture_id,
                                            "segmentId": seg_id,
                                            "ordinal": ordinal,
                                            "text": clean,
                                            "startMs": seg_start_ms,
                                            "endMs": end_ms.max(seg_start_ms)
                                        })
                                        .to_string();
                                        let _ = socket.send(WsMsg::Text(ev.into())).await;
                                    }
                                }
                                Err(_) => {
                                    let err_ev = json!({
                                        "type": "error",
                                        "captureId": capture_id,
                                        "reason": "ASR_PROVIDER_UNAVAILABLE"
                                    })
                                    .to_string();
                                    let _ = socket.send(WsMsg::Text(err_ev.into())).await;
                                    break;
                                }
                            }
                        }
                        persist_local_realtime_segment(&state, &session_id, "", end_ms, true);
                        let done = json!({ "type": "completed", "captureId": capture_id }).to_string();
                        let _ = socket.send(WsMsg::Text(done.into())).await;
                        break;
                    }
                    _ => {}
                }
            }
            WsMsg::Binary(bytes) => {
                if !started {
                    continue;
                }
                pcm_buf.extend_from_slice(&bytes);
                total_pcm_bytes = total_pcm_bytes.saturating_add(bytes.len() as u64);
                if pcm_buf.len() >= CHUNK_BYTES_3S {
                    let end_ms = (total_pcm_bytes * 1000) / 32_000;
                    let wav = pcm16le_to_wav(&pcm_buf, 16_000, 1);
                    pcm_buf.clear();
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&wav);
                    match voice::transcribe_local_audio_with_lang(
                        &state.data_root_dir,
                        &state.models_dir,
                        &b64,
                        "auto",
                    )
                    .await
                    {
                        Ok(text) => {
                            let clean = text.trim();
                            if !clean.is_empty() {
                                ordinal += 1;
                                let seg_id = format!("seg-{capture_id}-{ordinal}");
                                persist_local_realtime_segment(&state, &session_id, clean, end_ms, false);
                                let ev = json!({
                                    "type": "final",
                                    "captureId": capture_id,
                                    "segmentId": seg_id,
                                    "ordinal": ordinal,
                                    "text": clean,
                                    "startMs": seg_start_ms,
                                    "endMs": end_ms.max(seg_start_ms)
                                })
                                .to_string();
                                if socket.send(WsMsg::Text(ev.into())).await.is_err() {
                                    break;
                                }
                            }
                        }
                        Err(_) => {
                            let err_ev = json!({
                                "type": "error",
                                "captureId": capture_id,
                                "reason": "ASR_PROVIDER_UNAVAILABLE"
                            })
                            .to_string();
                            let _ = socket.send(WsMsg::Text(err_ev.into())).await;
                            break;
                        }
                    }
                    seg_start_ms = end_ms;
                }
            }
            WsMsg::Close(_) => {
                let end_ms = (total_pcm_bytes * 1000) / 32_000;
                persist_local_realtime_segment(&state, &session_id, "", end_ms, true);
                break;
            }
            _ => {}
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
    Json(mut raw): Json<Value>,
) -> impl IntoResponse {
    if let Some(preset_val) = raw.get("preset").and_then(|v| v.as_str()).map(String::from) {
        if let Some(canonical) = crate::copilot_stream::normalize_preset_alias(&preset_val) {
            if let Some(obj) = raw.as_object_mut() {
                obj.insert("preset".to_string(), json!(canonical));
            }
        }
    }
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

fn is_policy_or_security_gate_rejection(res: &Value) -> bool {
    res.get("ok").and_then(|v| v.as_bool()) == Some(false)
        && matches!(
            res.get("errorCode").and_then(|v| v.as_str()),
            Some(
                "SILENT_FALLBACK_FORBIDDEN"
                    | "LOCAL_ONLY_CLOUD_BLOCKED"
                    | "CLOUD_AUTHORIZATION_REQUIRED"
                    | "PRIVACY_LOCK_CLOUD_BLOCKED"
                    | "MONTHLY_TOKEN_BUDGET_EXCEEDED"
                    | "ISOLATED_CLOUD_BLOCKED"
                    | "ISOLATED_UPSTREAM_BLOCKED"
                    | "ISOLATED_SUBPROCESS_BLOCKED"
            )
        )
}

async fn v1_capabilities_invoke(
    State(state): State<Arc<GatewayState>>,
    Json(mut payload): Json<crate::runtime_v2::CapabilityInvokePayload>,
) -> impl IntoResponse {
    if state.is_isolated() {
        if matches!(
            payload.execution_mode.as_str(),
            "cloud-only" | "private-ai"
        ) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({
                    "ok": false,
                    "isolated_mode": true,
                    "errorCode": "ISOLATED_CLOUD_BLOCKED",
                    "errorMessage": "cloud and private-ai execution modes are disabled in isolated mode",
                })),
            )
                .into_response();
        }
        let ollama_base = match state.resolve_ollama_base_url() {
            Ok(base) => base,
            Err(reason) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "isolated_mode": true,
                        "errorCode": reason,
                        "errorMessage": "isolated mode rejected unvalidated Ollama target",
                    })),
                )
                    .into_response();
            }
        };
        let mut isolated_cfg = state.config.clone();
        isolated_cfg.isolated_mode = true;
        isolated_cfg.cloud_base_url = None;
        isolated_cfg.cloud_api_key = None;
        isolated_cfg.private_ai_base_url = None;
        payload.execution_mode = "local-only".to_string();
        let res = crate::runtime_v2::invoke_capability_with_policy(
            &state.client,
            &ollama_base,
            &state.memory,
            &isolated_cfg,
            Some(&state.policy),
            payload,
        )
        .await;
        if is_policy_or_security_gate_rejection(&res) {
            return (StatusCode::FORBIDDEN, Json(res)).into_response();
        }
        return Json(res).into_response();
    }

    let ollama_base = state.resolve_ollama_base_url().unwrap_or_default();
    let res = crate::runtime_v2::invoke_capability_with_policy(
        &state.client,
        &ollama_base,
        &state.memory,
        &state.config,
        Some(&state.policy),
        payload,
    )
    .await;
    if is_policy_or_security_gate_rejection(&res) {
        return (StatusCode::FORBIDDEN, Json(res)).into_response();
    }
    Json(res).into_response()
}

async fn core_health(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "engine": "workspacex-core-rust",
        "version": state.config.app_version,
        "supports_desktop": true,
        "supports_browser": true,
        "supports_websocket_proxy": true,
        "isolated_mode": state.is_isolated(),
        "gateway_url": state.gateway_url,
    }))
}

async fn core_update_check(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "current_version": state.config.app_version,
                "update_available": false,
                "error": "updates and external manifest probes are disabled in isolated preview mode",
            })),
        )
            .into_response();
    }
    let mut result = check_for_update(
        &state.updater_client,
        &state.config.update_manifest_url,
        &state.config.app_version,
    )
    .await;
    result.download_state = Some(state.updater.download_state());
    Json(result).into_response()
}

async fn core_update_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    Json(state.updater.download_state())
}

async fn core_update_download(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<DownloadUpdateRequest>,
) -> impl IntoResponse {
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "error": "update downloads are disabled in isolated preview mode",
            })),
        )
            .into_response();
    }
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
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "error": "update installs are disabled in isolated preview mode",
            })),
        )
            .into_response();
    }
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
    if state.is_isolated() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "updated": false,
                "reason": "disabled_in_isolated_preview",
            })),
        )
            .into_response();
    }
    let res = state
        .updater
        .apply_web_hotfix(
            &state.updater_client,
            &state.config.update_manifest_url,
            &state.config.app_version,
        )
        .await;
    Json(res).into_response()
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
            "us": "https://app.workspacex.us",
            "devapp": "https://devapp.boardx.us"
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
        } else if r == "devapp" {
            guard.cloud_region = "devapp".to_string();
            guard.cloud_origin = "https://devapp.boardx.us".to_string();
        } else if r == "cn" {
            guard.cloud_region = "cn".to_string();
            guard.cloud_origin = "https://app.workspacex.cn".to_string();
        }
    }
    if let Some(origin) = body.cloud_origin {
        let trimmed = origin.trim().trim_end_matches('/');
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            guard.cloud_origin = trimmed.to_string();
        }
    }
    let snapshot = guard.clone();
    drop(guard);
    if !state.is_isolated() && state.persist_runtime_mode {
        save_persisted_runtime_mode(&state.data_root_dir, &snapshot);
    }
    Json(json!({
        "ok": true,
        "mode": snapshot.mode,
        "cloud_region": snapshot.cloud_region,
        "cloud_origin": snapshot.cloud_origin,
    }))
}

async fn core_status(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let isolated = state.is_isolated();
    let api_upstream = state.config.api_upstream.trim();
    let api_fut = async {
        let Ok(validated_api) = state
            .config
            .validated_isolated_upstream_for_mode(isolated, api_upstream, "api")
        else {
            return false;
        };
        let api_health_url = format!("{}/healthz", validated_api.trim_end_matches('/'));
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
            (_, Some(web_url)) if !web_url.trim().is_empty() => {
                let Ok(validated_web) = state
                    .config
                    .validated_isolated_upstream_for_mode(isolated, web_url, "web")
                else {
                    return ("upstream-proxy", false);
                };
                let ok = state
                    .client
                    .get(validated_web)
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

    let local_core_api_builtin = state.config.api_upstream.trim().is_empty()
        || state.config.api_upstream.contains("127.0.0.1:3200")
        || state.config.api_upstream.contains("localhost:3200");
    let effective_api_ready = api_reachable || local_core_api_builtin;

    let boot_stage = if effective_api_ready && web_reachable {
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

fn normalize_logical_api_subpath(path: &str) -> &str {
    if path == "/api" {
        "/"
    } else if let Some(rest) = path.strip_prefix("/api/") {
        // Keep leading slash by slicing from index 4 ("/api".len())
        let _ = rest;
        &path[4..]
    } else {
        path
    }
}

pub(crate) fn has_real_cloud_bearer_token(headers: &axum::http::HeaderMap) -> bool {
    let Some(raw) = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let trimmed = raw.trim();
    let Some(tok) = trimmed
        .strip_prefix("Bearer ")
        .or_else(|| trimmed.strip_prefix("bearer "))
        .map(str::trim)
    else {
        return false;
    };
    !tok.is_empty() && tok != "guest-local-offline" && !tok.starts_with("local-")
}

fn is_cloud_auth_or_sync_subpath(api_subpath: &str) -> bool {
    api_subpath == "/auth"
        || api_subpath.starts_with("/auth/")
        || api_subpath.starts_with("/sync/")
        || api_subpath.starts_with("/org-invites")
        || api_subpath.starts_with("/project-invites")
        || api_subpath.starts_with("/project-invitations")
}

async fn proxy_cloud_api_request(
    client: &reqwest::Client,
    cloud_origin: &str,
    req: Request,
    api_subpath: &str,
    api_subpath_with_query: &str,
) -> Response {
    let method = req.method().clone();
    let target_url = format!("{}/api{}", cloud_origin.trim_end_matches('/'), api_subpath_with_query);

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
                Json(json!({ "error": "REQUEST_BODY_UNREADABLE", "traceId": "local-core" })),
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
            if method == axum::http::Method::GET && api_subpath.starts_with("/sync/") {
                return Json(json!({
                    "ok": true,
                    "orgId": "guest-local-org",
                    "storageAuthority": "offline-recovery-staging",
                    "workshops": [],
                    "claimedCount": 0,
                    "deviceCount": 0,
                    "syncedAt": null,
                    "lastSyncedAt": null
                }))
                .into_response();
            }
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({
                    "error": "CLOUD_UPSTREAM_UNAVAILABLE",
                    "reasonCode": "DEPENDENCY_UNAVAILABLE",
                    "traceId": "local-core"
                })),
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
    let stream = upstream_resp.bytes_stream();
    out.body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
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
    let accepts_html = req
        .headers()
        .get(axum::http::header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|a| a.contains("text/html"));
    let forward_headers: Vec<(String, Vec<u8>)> = req
        .headers()
        .iter()
        .filter(|(name, _)| !is_hop_by_hop(name.as_str()))
        .map(|(name, value)| (name.as_str().to_string(), value.as_bytes().to_vec()))
        .collect();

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

    let is_idempotent_read = matches!(method, axum::http::Method::GET | axum::http::Method::HEAD);
    let max_attempts: usize = if is_idempotent_read { 4 } else { 1 };
    let req_method =
        reqwest::Method::from_bytes(method.as_str().as_bytes()).unwrap_or(reqwest::Method::GET);

    let mut last_resp = None;
    for attempt in 0..max_attempts {
        let mut builder = client.request(req_method.clone(), &target_url);
        for (name, val) in &forward_headers {
            builder = builder.header(name.as_str(), val.as_slice());
        }
        if !body_bytes.is_empty() {
            builder = builder.body(body_bytes.clone());
        }
        match builder.send().await {
            Ok(resp) => {
                last_resp = Some(resp);
                break;
            }
            Err(_) => {
                if attempt + 1 < max_attempts {
                    tokio::time::sleep(Duration::from_millis(220)).await;
                }
            }
        }
    }

    let Some(upstream_resp) = last_resp else {
        if accepts_html && is_idempotent_read {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                [(axum::http::header::CONTENT_TYPE, "text/html; charset=utf-8")],
                crate::recovery_splash::RECOVERY_SPLASH_HTML,
            )
                .into_response();
        }
        return (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": "UPSTREAM_UNAVAILABLE" })),
        )
            .into_response();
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
    let isolated = state.is_isolated();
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
        let validated_aidt = match state
            .config
            .validated_isolated_upstream_for_mode(isolated, &aidt_upstream, "aidt")
        {
            Ok(valid) => valid.to_string(),
            Err(reason) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "error": reason,
                        "errorCode": reason,
                        "isolated_mode": isolated,
                    })),
                )
                    .into_response();
            }
        };
        let stripped_pq = path_and_query
            .strip_prefix("/_aidt")
            .unwrap_or(&path_and_query)
            .to_string();
        let trusted_gw = resolve_trusted_core_gateway_url(&req, &state);
        let mut req = req;
        req.headers_mut().remove(CORE_GATEWAY_BACKCHANNEL_HEADER);
        if let Some(gw_url) = trusted_gw {
            if let Ok(hv) = HeaderValue::from_str(&gw_url) {
                req.headers_mut().insert(
                    HeaderName::from_static(CORE_GATEWAY_BACKCHANNEL_HEADER),
                    hv,
                );
            }
        }
        if is_websocket_upgrade(&req) {
            return handle_ws_upgrade(state, req, validated_aidt, stripped_pq).await;
        }
        return proxy_request_with_path(&state.client, &validated_aidt, req, &stripped_pq).await;
    }

    if is_aidt_static_path(&path) {
        if path == "/_aidt" {
            let target = match path_and_query.strip_prefix("/_aidt") {
                Some(rest) if rest.starts_with('?') => format!("/_aidt/{rest}"),
                _ => "/_aidt/".to_string(),
            };
            return (
                StatusCode::PERMANENT_REDIRECT,
                [(axum::http::header::LOCATION, target)],
            )
                .into_response();
        }
        if let Some(dir) = &state.config.aidt_static_dir {
            if dir.exists() {
                let stripped_pq = match path_and_query.strip_prefix("/_aidt") {
                    Some("") | None => "/".to_string(),
                    Some(rest) if rest.starts_with('?') => format!("/{rest}"),
                    Some(rest) => rest.to_string(),
                };
                let stripped_path = stripped_pq.split('?').next().unwrap_or("/");
                let rel_path = stripped_path.trim_start_matches('/');
                let has_static_ext = rel_path
                    .rsplit('/')
                    .next()
                    .and_then(|seg| seg.rsplit_once('.'))
                    .map(|(_, ext)| {
                        matches!(
                            ext.to_ascii_lowercase().as_str(),
                            "m4a" | "wav" | "mp3" | "ogg" | "mp4" | "webm"
                                | "jpg" | "jpeg" | "png" | "gif" | "svg" | "webp" | "ico"
                                | "js" | "mjs" | "css" | "map" | "json" | "woff" | "woff2"
                                | "glb" | "gltf" | "stl" | "pdf"
                        )
                    })
                    .unwrap_or(false);
                if has_static_ext && !rel_path.contains("..") && !dir.join(rel_path).is_file() {
                    return (
                        StatusCode::NOT_FOUND,
                        Json(json!({
                            "ok": false,
                            "error": "AIDT_ASSET_NOT_FOUND",
                            "path": stripped_path
                        })),
                    )
                        .into_response();
                }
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
        let (upstream, upstream_kind) = if is_api_ws {
            (state.config.api_upstream.clone(), "api")
        } else if let Some(web) = &state.config.web_upstream {
            (web.clone(), "web")
        } else {
            (state.config.api_upstream.clone(), "api")
        };
        if upstream.trim().is_empty() {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({
                    "ok": false,
                    "error": "API_UPSTREAM_NOT_CONFIGURED",
                    "isolated_mode": isolated,
                })),
            )
                .into_response();
        }
        let validated_ws = match state
            .config
            .validated_isolated_upstream_for_mode(isolated, &upstream, upstream_kind)
        {
            Ok(valid) => valid.to_string(),
            Err(reason) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "error": reason,
                        "errorCode": reason,
                        "isolated_mode": isolated,
                    })),
                )
                    .into_response();
            }
        };
        let forward_pq = if is_api_ws && state.config.strip_api_prefix {
            strip_api_prefix_pq(&path_and_query)
        } else {
            path_and_query
        };
        return handle_ws_upgrade(state, req, validated_ws, forward_pq).await;
    }

    if is_api_path(&path) {
        if isolated {
            if state.config.api_upstream.trim().is_empty() {
                // When bundled web-standalone is running as a validated isolated loopback
                // upstream, serve `/api/*` via the 100% local SQLite backend with zero egress.
                let has_trusted_isolated_web =
                    state.config.web_upstream.as_deref().is_some_and(|u| {
                        state
                            .config
                            .validated_isolated_upstream_for_mode(true, u, "web")
                            .is_ok()
                    });
                if has_trusted_isolated_web {
                    let api_subpath = normalize_logical_api_subpath(&path).to_string();
                    return crate::local_api::handle_local_api_request(&state, req, &api_subpath)
                        .await;
                }
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "ok": false,
                        "error": "API_UPSTREAM_NOT_CONFIGURED",
                        "isolated_mode": true,
                    })),
                )
                    .into_response();
            }
            let validated_api = match state
                .config
                .validated_isolated_upstream_for_mode(true, &state.config.api_upstream, "api")
            {
                Ok(valid) => valid.to_string(),
                Err(reason) => {
                    return (
                        StatusCode::SERVICE_UNAVAILABLE,
                        Json(json!({
                            "ok": false,
                            "error": reason,
                            "errorCode": reason,
                            "isolated_mode": true,
                        })),
                    )
                        .into_response();
                }
            };
            if state.config.strip_api_prefix {
                let stripped = strip_api_prefix_pq(&path_and_query);
                return proxy_request_with_path(&state.client, &validated_api, req, &stripped).await;
            }
            return proxy_request(&state.client, &validated_api, req).await;
        }

        let trimmed_api = state.config.api_upstream.trim().trim_end_matches('/');
        let should_proxy_local_api = if trimmed_api.is_empty() {
            false
        } else if trimmed_api == "http://127.0.0.1:3200" {
            state.is_default_local_api_3200_listening().await
        } else {
            true
        };

        if should_proxy_local_api {
            let upstream = state.config.api_upstream.trim().to_string();
            if state.config.strip_api_prefix {
                let stripped = strip_api_prefix_pq(&path_and_query);
                return proxy_request_with_path(&state.client, &upstream, req, &stripped).await;
            }
            return proxy_request(&state.client, &upstream, req).await;
        }

        let api_subpath = normalize_logical_api_subpath(&path).to_string();
        let api_subpath_with_query = strip_api_prefix_pq(&path_and_query);
        let has_real_cloud_token = has_real_cloud_bearer_token(req.headers());
        let is_cloud_route = is_cloud_auth_or_sync_subpath(&api_subpath);
        let mode_snapshot = state.runtime_mode.read().await.clone();

        // Explicit user cloud auth/sync requests (/auth/login, /auth/register, /sync/*, invites)
        // AND any request carrying a real authenticated cloud Bearer token (e.g. /identity/me,
        // /organizations/*, /billing/*) must reach the configured cloud_origin so signed-in desktop
        // users immediately see their real profile & organizations instead of "本地访客" (UB-28).
        let has_cloud_origin =
            !state.config.isolated_mode && !mode_snapshot.cloud_origin.trim().is_empty();
        let is_identity_or_org_route = api_subpath == "/identity/me"
            || api_subpath.starts_with("/identity/")
            || api_subpath == "/organizations"
            || api_subpath.starts_with("/organizations/")
            || api_subpath.starts_with("/billing/");
        let allow_cloud_proxy = if mode_snapshot.mode == "local-only" {
            api_subpath.starts_with("/auth/")
                || (has_real_cloud_token && is_identity_or_org_route)
        } else {
            is_cloud_route || has_real_cloud_token
        };
        if has_cloud_origin && allow_cloud_proxy {
            return proxy_cloud_api_request(
                &state.updater_client,
                &mode_snapshot.cloud_origin,
                req,
                &api_subpath,
                &api_subpath_with_query,
            )
            .await;
        }

        return crate::local_api::handle_local_api_request(&state, req, &api_subpath).await;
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
        if !web_upstream.trim().is_empty() {
            let validated_web = match state
                .config
                .validated_isolated_upstream_for_mode(isolated, web_upstream, "web")
            {
                Ok(valid) => valid.to_string(),
                Err(reason) => {
                    return (
                        StatusCode::SERVICE_UNAVAILABLE,
                        Json(json!({
                            "ok": false,
                            "error": reason,
                            "errorCode": reason,
                            "isolated_mode": isolated,
                        })),
                    )
                        .into_response();
                }
            };
            let gw_origin = resolve_request_gateway_origin(&req, &state);
            let mut resp = proxy_request(&state.client, &validated_web, req).await;
            if let Some(rewritten) = resp
                .headers()
                .get(axum::http::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .and_then(|loc| rewrite_web_sidecar_location(loc, &validated_web, &gw_origin))
            {
                if let Ok(hv) = HeaderValue::from_str(&rewritten) {
                    resp.headers_mut().insert(axum::http::header::LOCATION, hv);
                }
            }
            return resp;
        }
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
    let listener = match TcpListener::bind(&bind_addr).await {
        Ok(l) => l,
        Err(err) if config.bind_port > 0 && err.kind() == io::ErrorKind::AddrInUse => {
            TcpListener::bind(format!("{}:0", config.bind_host)).await?
        }
        Err(err) => return Err(err),
    };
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

    let models_dir = resolve_models_dir(config.models_dir.as_deref());
    let data_root_dir = resolve_workspacex_root_dir(&models_dir);

    let is_isolated_boot = config.isolated_mode || voice::is_isolated_mode();
    let isolated_mode = Arc::new(AtomicBool::new(is_isolated_boot));

    let use_in_memory_workspace = is_isolated_boot
        || (config.models_dir.is_none()
            && configured_knowledge_path.as_deref() == Some(std::path::Path::new(":memory:")));
    let workspace_db_path = (!use_in_memory_workspace)
        .then(|| data_root_dir.join("local_workspace.sqlite"));
    let local_workspace = Arc::new(
        crate::local_api::LocalWorkspaceStore::open(workspace_db_path.as_deref()).map_err(
            |err| io::Error::other(format!("failed to initialize local workspace sqlite store: {err}")),
        )?,
    );

    let default_cloud_origin = std::env::var("WORKSPACEX_CLOUD_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
        .unwrap_or_else(|| "https://app.workspacex.cn".to_string());

    let initial_mode_state = if is_isolated_boot {
        RuntimeModeState {
            mode: "local-only".to_string(),
            cloud_region: "cn".to_string(),
            cloud_origin: "https://app.workspacex.cn".to_string(),
        }
    } else if let Some(persisted) = (!use_in_memory_workspace)
        .then(|| load_persisted_runtime_mode(&data_root_dir))
        .flatten()
    {
        persisted
    } else {
        RuntimeModeState {
            mode: "cloud-online".to_string(),
            cloud_region: "cn".to_string(),
            cloud_origin: default_cloud_origin,
        }
    };

    let state = Arc::new(GatewayState {
        config,
        client,
        updater_client,
        started_at: Instant::now(),
        started_at_iso: crate::local_api::now_iso8601(),
        gateway_url: gateway_url.clone(),
        runtime_mode: RwLock::new(initial_mode_state),
        knowledge,
        memory,
        policy,
        local_workspace,
        models_dir,
        data_root_dir,
        persist_runtime_mode: !use_in_memory_workspace,
        updater: Arc::clone(&updater),
        templates,
        isolated_mode: Arc::clone(&isolated_mode),
        default_api_probe_at_ms: AtomicU64::new(0),
        default_api_probe_ok: AtomicBool::new(false),
        model_pulls: Arc::new(StdMutex::new(HashMap::new())),
        model_pull_tasks: Arc::new(StdMutex::new(HashMap::new())),
    });
    let handle_model_pulls = Arc::clone(&state.model_pulls);
    let handle_model_pull_tasks = Arc::clone(&state.model_pull_tasks);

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
        .route("/_core/update/check", get(core_update_check))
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
        .route("/_core/models/pull/cancel", axum::routing::post(core_models_pull_cancel))
        .route("/_core/models/delete", axum::routing::post(core_models_delete))
        .route("/_core/models/start-ollama", axum::routing::post(core_models_start_ollama))
        .route(
            "/_core/models/runtime/sd-cli/install",
            axum::routing::post(core_models_install_sd_cli),
        )
        .route("/_core/models/chat", axum::routing::post(core_models_chat))
        .route(
            "/_core/models/chat/stream",
            axum::routing::post(crate::copilot_stream::core_models_chat_stream),
        )
        .route(
            "/_core/models/title",
            axum::routing::post(crate::copilot_stream::core_generate_thread_title),
        )
        .route(
            "/_core/models/image/generate",
            axum::routing::post(core_models_image_generate),
        )
        .route(
            "/_core/generated-images/{filename}",
            axum::routing::get(core_serve_generated_image),
        )
        .route(
            "/_core/model-routing-policy",
            get(v1_runtime_policy)
                .put(v1_runtime_policy_post)
                .post(v1_runtime_policy_post),
        )
        .route(
            "/api/copilotkit",
            axum::routing::post(crate::copilot_stream::core_copilotkit_stream),
        )
        .route(
            "/_core/audio/transcribe",
            axum::routing::post(core_audio_transcribe).layer(DefaultBodyLimit::max(64 * 1024 * 1024)),
        )
        .route(
            "/_core/asr/transcribe",
            axum::routing::post(core_audio_transcribe).layer(DefaultBodyLimit::max(64 * 1024 * 1024)),
        )
        .route(
            "/api/local-asr/transcribe",
            axum::routing::post(core_audio_transcribe).layer(DefaultBodyLimit::max(64 * 1024 * 1024)),
        )
        .route(
            "/recording/realtime-asr/sessions/{session_id}/tickets",
            axum::routing::post(issue_local_realtime_asr_ticket),
        )
        .route(
            "/api/recording/realtime-asr/sessions/{session_id}/tickets",
            axum::routing::post(issue_local_realtime_asr_ticket),
        )
        .route(
            "/recording/realtime-asr/sessions/{session_id}/captures/{capture_id}/stream",
            get(ws_local_realtime_asr),
        )
        .route(
            "/api/recording/realtime-asr/sessions/{session_id}/captures/{capture_id}/stream",
            get(ws_local_realtime_asr),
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
        isolated_mode,
        model_pulls: handle_model_pulls,
        model_pull_tasks: handle_model_pull_tasks,
        shutdown_tx: Some(shutdown_tx),
        task: Some(task),
    })
}

#[cfg(test)]
mod tests {
    use super::{is_api_path, is_api_ws_path, parse_strict_loopback_host_port, start_gateway, CORE_GATEWAY_BACKCHANNEL_HEADER};
    use crate::config::CoreConfig;
    use axum::{http::HeaderMap, routing::post, Json, Router};
    use serde_json::{json, Value};

    #[test]
    fn parses_only_strict_loopback_host_ports() {
        assert_eq!(parse_strict_loopback_host_port("127.0.0.1:4310"), Some(4310));
        assert_eq!(parse_strict_loopback_host_port("LOCALHOST:65535"), Some(65535));
        assert_eq!(parse_strict_loopback_host_port("127.0.0.1:0"), None);
        assert_eq!(parse_strict_loopback_host_port("127.0.0.1:70000"), None);
        assert_eq!(parse_strict_loopback_host_port("evil.example.com:4310"), None);
        assert_eq!(parse_strict_loopback_host_port("127.0.0.1:4310/evil"), None);
    }

    #[tokio::test]
    async fn aidt_proxy_strips_spoofed_backchannel_header_and_injects_trusted_loopback_url() {
        let aidt_app = Router::new().route(
            "/api/workshops/w1/report/generate",
            post(|headers: HeaderMap| async move {
                let vals: Vec<String> = headers
                    .get_all(CORE_GATEWAY_BACKCHANNEL_HEADER)
                    .iter()
                    .filter_map(|v| v.to_str().ok().map(String::from))
                    .collect();
                Json(json!({ "gateways": vals }))
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let aidt_port = listener.local_addr().unwrap().port();
        let aidt_task = tokio::spawn(async move { let _ = axum::serve(listener, aidt_app).await; });
        let policy_path = std::env::temp_dir().join(format!("wsx-aidt-hdr-{}.json", uuid::Uuid::new_v4().simple()));
        let gw = start_gateway(CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            aidt_upstream: Some(format!("http://127.0.0.1:{aidt_port}")),
            knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
            policy_path: Some(policy_path.clone()),
            ..CoreConfig::default()
        })
        .await
        .unwrap();
        let resp: Value = reqwest::Client::new()
            .post(format!("{}/_aidt/api/workshops/w1/report/generate", gw.url))
            .header(CORE_GATEWAY_BACKCHANNEL_HEADER, "https://evil.example.com")
            .json(&json!({}))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(resp["gateways"], json!([format!("http://127.0.0.1:{}", gw.addr.port())]));
        gw.shutdown().await;
        aidt_task.abort();
        let _ = std::fs::remove_file(&policy_path);
    }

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

    #[tokio::test]
    async fn desktop_gateway_issues_local_realtime_asr_ticket_even_for_cloud_session_ids() {
        let policy_path = std::env::temp_dir().join(format!(
            "wsx-local-asr-ticket-{}.json",
            uuid::Uuid::new_v4().simple()
        ));
        let gw = start_gateway(CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            // Even when cloud api_upstream is configured (hybrid desktop mode),
            // Desktop Client must issue local realtime ASR tickets without hitting cloud.
            api_upstream: "http://127.0.0.1:1".to_string(),
            knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
            policy_path: Some(policy_path.clone()),
            ..CoreConfig::default()
        })
        .await
        .unwrap();

        let cloud_session_id = "550e8400-e29b-41d4-a716-446655440000";
        let resp = reqwest::Client::new()
            .post(format!(
                "{}/api/recording/realtime-asr/sessions/{cloud_session_id}/tickets",
                gw.url
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), axum::http::StatusCode::OK);
        let body: Value = resp.json().await.unwrap();
        let capture_id = body["captureId"].as_str().unwrap_or("");
        let ticket = body["ticket"].as_str().unwrap_or("");
        let expires_at = body["expiresAt"].as_str().unwrap_or("");
        let ws_path = body["websocketPath"].as_str().unwrap_or("");

        assert!(capture_id.starts_with("cap-"));
        assert!(ticket.starts_with("local-asr-"));
        assert!(expires_at.contains('T') && expires_at.ends_with('Z'));
        assert_eq!(
            ws_path,
            format!("/recording/realtime-asr/sessions/{cloud_session_id}/captures/{capture_id}/stream")
        );

        gw.shutdown().await;
        let _ = std::fs::remove_file(&policy_path);
    }
}
