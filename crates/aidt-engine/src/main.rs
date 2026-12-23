mod forma;
mod image;
mod isolation_guard;
mod model_aliases;
mod models;
mod ollama;
mod cloud_hydration;
mod cloud_llm;
mod cloud_tts;
mod pdf;
mod report_provenance;
mod store;
mod voice;
mod workflow;
mod wsx_policy;

use axum::{
    extract::{DefaultBodyLimit, Path as AxumPath, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use base64::Engine;
use models::ModelManager;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use store::Store;

pub(crate) struct AppState {
    pub(crate) store: Store,
    pub(crate) models: ModelManager,
    pub(crate) port: u16,
    pub(crate) started_at: std::time::Instant,
}

fn vision_semaphore() -> &'static tokio::sync::Semaphore {
    static SEM: std::sync::OnceLock<tokio::sync::Semaphore> = std::sync::OnceLock::new();
    SEM.get_or_init(|| tokio::sync::Semaphore::new(1))
}

async fn api_health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let wsx_policy = wsx_policy::load_active_policy();
    let wsx_gw = wsx_policy::resolve_wsx_gateway_url();
    Json(json!({
        "ok": true,
        "server": "aidt-rust",
        "version": env!("CARGO_PKG_VERSION"),
        "uptimeSecs": state.started_at.elapsed().as_secs(),
        "sttReady": voice::find_sensevoice_runtime(&state.store.root_dir).is_some(),
        "qwenReady": voice::find_qwen_runtime_with_models_dir(&state.store.root_dir, Some(&state.store.models_dir)).is_some(),
        "formaReady": forma::find_forma_binary(&state.store.root_dir).is_some(),
        "preset": wsx_policy.preset,
        "useCloud": wsx_policy.use_cloud,
        "effectiveModel": wsx_policy.effective_model,
        "managedByWorkspaceX": true,
        "workspaceXPolicy": wsx_policy.to_status_json(wsx_gw.as_deref()),
    }))
}

async fn api_status(
    State(state): State<Arc<AppState>>,
    Query(q): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    let port: u16 = q.get("port").and_then(|s| s.parse().ok()).unwrap_or(11434);
    let model = q.get("model").map(|s| s.as_str()).unwrap_or("");
    let engine = ollama::check_engine(port, model).await;
    let wsx_policy = wsx_policy::load_active_policy();
    let wsx_gw = wsx_policy::resolve_wsx_gateway_url();
    Json(json!({
        "ok": true,
        "server": "aidt-rust",
        "version": env!("CARGO_PKG_VERSION"),
        "uptimeSecs": state.started_at.elapsed().as_secs(),
        "preset": wsx_policy.preset,
        "useCloud": wsx_policy.use_cloud,
        "effectiveModel": wsx_policy.effective_model,
        "managedByWorkspaceX": true,
        "workspaceXPolicy": wsx_policy.to_status_json(wsx_gw.as_deref()),
        "engine": engine,
        "sttReady": voice::find_sensevoice_runtime(&state.store.root_dir).is_some(),
        "qwenReady": voice::find_qwen_runtime_with_models_dir(&state.store.root_dir, Some(&state.store.models_dir)).is_some(),
        "sdcppReady": image::find_sdcpp_binary(&state.store.root_dir).is_some(),
        "formaReady": forma::find_forma_binary(&state.store.root_dir).is_some(),
    }))
}

fn json_err(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

fn cloud_blocked_response(status: StatusCode, msg: impl Into<String>) -> Response {
    (
        status,
        Json(json!({
            "ok": false,
            "error": "cloud_execution_blocked",
            "message": msg.into()
        })),
    )
        .into_response()
}

fn spawn_with_active_cloud<F>(fut: F) -> tokio::task::JoinHandle<F::Output>
where
    F: std::future::Future + Send + 'static,
    F::Output: Send + 'static,
{
    let ctx = cloud_llm::active_context();
    tokio::spawn(cloud_llm::ACTIVE_CLOUD_LLM.scope(ctx, fut))
}

fn persist_workshop(store: &Store, ws: &mut Value) -> Result<(), Response> {
    ws["updatedAt"] = json!(chrono::Utc::now().to_rfc3339());
    report_provenance::save_workshop_checked(store, ws).map_err(IntoResponse::into_response)
}

fn extract_engine(body: &Value, ws: &Value) -> (String, u16) {
    let model = if let Some(ctx) = cloud_llm::active_context() {
        ctx.model_id
    } else {
        body.pointer("/engine/model")
            .and_then(|v| v.as_str())
            .or_else(|| ws.pointer("/engine/model").and_then(|v| v.as_str()))
            .unwrap_or("")
            .to_string()
    };
    let port = body
        .pointer("/engine/port")
        .and_then(|v| v.as_u64())
        .or_else(|| ws.pointer("/engine/port").and_then(|v| v.as_u64()))
        .unwrap_or(11434) as u16;
    (model, port)
}

async fn api_engine_status(Query(q): Query<HashMap<String, String>>) -> impl IntoResponse {
    let port: u16 = q.get("port").and_then(|s| s.parse().ok()).unwrap_or(11434);
    let model = q.get("model").map(|s| s.as_str()).unwrap_or("");
    Json(ollama::check_engine(port, model).await)
}

async fn api_engine_start(Json(body): Json<Value>) -> Response {
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(11434) as u16;
    match ollama::start_local_engine(port).await {
        Ok(st) => Json(st).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn api_voice_status(
    State(state): State<Arc<AppState>>,
    Query(q): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    let port: u16 = q.get("port").and_then(|s| s.parse().ok()).unwrap_or(8088);
    Json(voice::check_voice_engine(&state.store.root_dir, port).await)
}

async fn api_voice_start(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(8088) as u16;
    match voice::start_minicpm_voice(&state.store.root_dir, port).await {
        Ok(st) => Json(st).into_response(),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn api_voice_tts(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let text = body.get("text").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let raw_voice = body.get("voice").and_then(|v| v.as_str()).unwrap_or("uncle_fu").trim().to_lowercase();
    let speaker = match raw_voice.as_str() {
        "uncle_fu" | "eric" | "dylan" | "vivian" | "serena" | "ryan" | "aiden" | "ono_anna" | "sohee" => raw_voice.clone(),
        _ => "uncle_fu".to_string(),
    };
    if text.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少朗读文本");
    }
    // Alibaba Cloud Bailian (Qwen3-TTS) narrator: "bl:<voice>"
    if raw_voice.starts_with("bl:") {
        let clean = voice::clean_tts_text(&text, 560);
        if !clean.trim().is_empty() {
            let english = voice::is_english_text(&clean);
            match cloud_tts::synthesize(&state.store.data_dir, &clean, &raw_voice, english).await {
                Ok(bytes) => {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                    return Json(json!({ "audioBase64": b64, "mimeType": "audio/wav", "engine": "bailian" })).into_response();
                }
                Err(e) => eprintln!("[tts] Bailian failed, falling back to local voice: {e}"),
            }
        }
    }
    let speaker = if raw_voice.starts_with("bl:") { "uncle_fu".to_string() } else { speaker };
    let root = state.store.root_dir.clone();
    match tokio::task::spawn_blocking(move || voice::synthesize_local_speech(&root, &text, &speaker)).await {
        Ok(Ok(b64)) => Json(json!({ "audioBase64": b64, "mimeType": "audio/wav", "engine": "qwen3-tts-q5-k" })).into_response(),
        Ok(Err(e)) if e.starts_with("QWEN_TTS_NOT_INSTALLED:") => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "code": "QWEN_TTS_NOT_INSTALLED",
                "error": e.trim_start_matches("QWEN_TTS_NOT_INSTALLED:").trim()
            })),
        )
            .into_response(),
        Ok(Err(e)) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn api_voice_cloud_status(State(state): State<Arc<AppState>>) -> Response {
    Json(cloud_tts::status(&state.store.data_dir)).into_response()
}

async fn api_voice_cloud_save(State(state): State<Arc<AppState>>, Json(body): Json<Value>) -> Response {
    let key = body.get("apiKey").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if key.is_empty() {
        let _ = cloud_tts::save_key(&state.store.data_dir, "");
        return Json(cloud_tts::status(&state.store.data_dir)).into_response();
    }
    let prev = cloud_tts::load_key(&state.store.data_dir);
    if let Err(e) = cloud_tts::save_key(&state.store.data_dir, &key) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, e);
    }
    match cloud_tts::synthesize(&state.store.data_dir, "你好，我是你的设计思维引导师。", "bl:cherry", false).await {
        Ok(_) => Json(cloud_tts::status(&state.store.data_dir)).into_response(),
        Err(e) => {
            let _ = cloud_tts::save_key(&state.store.data_dir, prev.filter(|(_, s)| *s == "settings").map(|(k, _)| k).as_deref().unwrap_or(""));
            json_err(StatusCode::BAD_REQUEST, format!("API Key 校验失败：{e}"))
        }
    }
}

async fn api_voice_stt(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let audio_b64 = body
        .get("audioBase64")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    if audio_b64.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少音频数据");
    }
    let lang = body
        .get("lang")
        .and_then(|v| v.as_str())
        .unwrap_or("zh");
    match voice::transcribe_local_audio_with_lang(&state.store.root_dir, audio_b64, lang).await {
        Ok(text) => Json(json!({ "ok": true, "text": text })).into_response(),
        Err(e) if e.contains("Base64") || e.contains("解码失败") => json_err(StatusCode::BAD_REQUEST, e),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn api_voice_extract_doc(Json(body): Json<Value>) -> Response {
    let file_b64 = body.get("fileBase64").and_then(|v| v.as_str()).unwrap_or("").trim();
    let filename = body.get("filename").and_then(|v| v.as_str()).unwrap_or("document.txt").trim();
    if file_b64.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少文档内容");
    }
    let payload = file_b64
        .split_once(";base64,")
        .map(|(_, b)| b)
        .unwrap_or(file_b64);
    let raw_bytes = match base64::engine::general_purpose::STANDARD.decode(payload) {
        Ok(b) => b,
        Err(e) => return json_err(StatusCode::BAD_REQUEST, format!("文档 Base64 解码失败：{e}")),
    };
    if raw_bytes.len() > 25 * 1024 * 1024 {
        return json_err(StatusCode::BAD_REQUEST, "单个文档请控制在 25 MB 以内");
    }
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("txt")
        .to_lowercase();

    // Fast path for plain UTF-8 text files
    if matches!(ext.as_str(), "txt" | "md" | "markdown" | "csv" | "json" | "log") {
        let text = String::from_utf8_lossy(&raw_bytes).trim().to_string();
        return Json(json!({ "ok": true, "text": text })).into_response();
    }

    let tmp_path = std::env::temp_dir().join(format!("aidt-doc-{}.{}", uuid::Uuid::new_v4().simple(), ext));
    if let Err(e) = fs::write(&tmp_path, &raw_bytes) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, format!("写入临时文档失败：{e}"));
    }

    let path_for_task = tmp_path.clone();
    let ext_for_task = ext.clone();
    let extracted = tokio::task::spawn_blocking(move || -> Result<String, String> {
        // 1) macOS native `textutil` handles .docx, .doc, .rtf, .rtfd, .odt, .html, .webarchive cleanly!
        #[cfg(target_os = "macos")]
        {
            if matches!(ext_for_task.as_str(), "docx" | "doc" | "rtf" | "odt" | "html" | "htm")
                && Path::new("/usr/bin/textutil").is_file()
            {
                if let Ok(out) = std::process::Command::new("/usr/bin/textutil")
                    .args(["-convert", "txt", "-stdout"])
                    .arg(&path_for_task)
                    .output()
                {
                    if out.status.success() {
                        let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        if !txt.is_empty() {
                            return Ok(txt);
                        }
                    }
                }
            }
        }
        // 2) Cross-platform Python zipfile XML extractor for .docx
        if ext_for_task == "docx" {
            let py_code = r#"
import sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
    xml_bytes = z.read('word/document.xml')
root = ET.fromstring(xml_bytes)
ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
lines = []
for p in root.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p'):
    txt = ''.join(t.text or '' for t in p.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')).strip()
    if txt:
        lines.append(txt)
print('\n'.join(lines))
"#;
            if let Ok(out) = std::process::Command::new("python3")
                .args(["-c", py_code])
                .arg(&path_for_task)
                .output()
            {
                if out.status.success() {
                    let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    if !txt.is_empty() {
                        return Ok(txt);
                    }
                }
            }
        }
        // 3) PDF text extraction (pdftotext or macOS Python Quartz/PDFKit)
        if ext_for_task == "pdf" {
            if let Ok(out) = std::process::Command::new("pdftotext")
                .arg(&path_for_task)
                .arg("-")
                .output()
            {
                if out.status.success() {
                    let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    if !txt.is_empty() {
                        return Ok(txt);
                    }
                }
            }
            #[cfg(target_os = "macos")]
            {
                let swift_code = r#"
import Foundation
import PDFKit
let path = CommandLine.arguments[1]
if let doc = PDFDocument(url: URL(fileURLWithPath: path)) {
    var out = ""
    for i in 0..<doc.pageCount {
        if let s = doc.page(at: i)?.string { out += s + "\n" }
    }
    print(out)
}
"#;
                if let Ok(out) = std::process::Command::new("swift")
                    .args(["-e", swift_code])
                    .arg(&path_for_task)
                    .output()
                {
                    if out.status.success() {
                        let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        if !txt.is_empty() {
                            return Ok(txt);
                        }
                    }
                }
            }
        }
        Err(format!("暂无法自动解析 .{ext_for_task} 文档，请另存为 Word (.docx) / TXT / MD 后上传。"))
    })
    .await
    .map_err(|e| format!("文档解析异常：{e}"));

    let _ = fs::remove_file(&tmp_path);
    match extracted {
        Ok(Ok(text)) => Json(json!({ "ok": true, "text": text })).into_response(),
        Ok(Err(e)) | Err(e) => json_err(StatusCode::UNPROCESSABLE_ENTITY, e),
    }
}

async fn api_forma_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let mut status = forma::check_forma_engine(&state.store.root_dir);
    status["templates"] = forma::sand3d_prototype_templates();
    Json(status)
}

async fn api_forma_sand3d_search(Json(body): Json<Value>) -> Response {
    let query = body.get("query").and_then(|v| v.as_str()).unwrap_or("").trim();
    let context = body.get("context").and_then(|v| v.as_str()).unwrap_or("").trim();
    let limit = body.get("limit").and_then(|v| v.as_u64()).unwrap_or(8) as usize;
    let model = body
        .pointer("/engine/model")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let port = body
        .pointer("/engine/port")
        .and_then(|v| v.as_u64())
        .unwrap_or(11434) as u16;
    match forma::search_sand3d_hf(query, context, limit, model, port).await {
        Ok(res) => Json(res).into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
    }
}

async fn api_forma_sand3d_object(AxumPath(id): AxumPath<String>) -> Response {
    match forma::fetch_sand3d_object(&id).await {
        Ok(res) => Json(res).into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
    }
}

async fn api_forma_sand3d_asset(Query(params): Query<HashMap<String, String>>) -> Response {
    let path = params.get("path").map(|s| s.as_str()).unwrap_or("");
    match forma::proxy_sand3d_asset(path).await {
        Ok((bytes, mime)) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, HeaderValue::from_str(&mime).unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream"))),
                (header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=86400")),
            ],
            bytes,
        )
            .into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e),
    }
}

async fn api_engine_test(Json(body): Json<Value>) -> Response {
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(11434) as u16;
    let requested_model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let status = ollama::check_engine(port, &requested_model).await;
    if !status.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        let msg = status
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("本地 Ollama 服务未就绪");
        return json_err(StatusCode::BAD_GATEWAY, msg);
    }
    let model = if !requested_model.is_empty() {
        requested_model
    } else {
        status
            .get("activeModel")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string()
    };
    if model.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "未找到可用的本地模型，请先在「模型管理」下载模型。");
    }
    let started = std::time::Instant::now();
    match ollama::generate_text(
        &model,
        port,
        "You are a concise health-check assistant. Reply in one short sentence.",
        "请简短回复：AIDT 本地模型连接正常。",
        None,
        0.1,
        40,
    )
    .await
    {
        Ok(reply) => Json(json!({
            "ok": true,
            "model": model,
            "port": port,
            "elapsedMs": started.elapsed().as_millis() as u64,
            "reply": reply.trim()
        }))
        .into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, format!("模型推理测试失败：{e}")),
    }
}

async fn api_image_cancel() -> Response {
    let n = image::cancel_running_generations();
    Json(json!({ "ok": true, "cancelled": n })).into_response()
}

async fn api_image_test(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    if body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false) {
        let job_id = uuid::Uuid::new_v4().to_string();
        set_async_job(&job_id, json!({ "status": "running", "stage": "正在加载本地生图模型并生成 512×512 测试图…" }));
        let job_id_bg = job_id.clone();
        tokio::spawn(async move {
            let resp = api_image_test_sync(state, body).await;
            let status = resp.status();
            let bytes = axum::body::to_bytes(resp.into_body(), 40 * 1024 * 1024)
                .await
                .unwrap_or_default();
            let parsed: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
            if status.is_success() {
                set_async_job(&job_id_bg, json!({ "status": "done", "result": parsed }));
            } else {
                let err_msg = parsed
                    .get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("生图测试失败")
                    .to_string();
                set_async_job(&job_id_bg, json!({ "status": "error", "error": err_msg }));
            }
        });
        return Json(json!({ "async": true, "jobId": job_id })).into_response();
    }
    api_image_test_sync(state, body).await
}

async fn api_image_test_sync(
    state: Arc<AppState>,
    body: Value,
) -> Response {
    let custom_prompt = body
        .get("prompt")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let project_name = body
        .get("projectName")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let project_tags: Vec<String> = body
        .get("projectTags")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let ollama_port = body
        .get("ollamaPort")
        .and_then(|v| v.as_u64())
        .map(|p| p as u16)
        .unwrap_or(11434);
    let ollama_model_raw = body
        .get("ollamaModel")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let models_dir = &state.store.models_dir;

    let translated_cover_prompt: Option<String> = if !project_name.is_empty() {
        let model = if !ollama_model_raw.is_empty() {
            ollama_model_raw
        } else {
            ollama::check_engine(ollama_port, "")
                .await
                .get("activeModel")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string()
        };
        let tags_line = if project_tags.is_empty() {
            String::new()
        } else {
            format!("Tags: {}. ", project_tags.join(", "))
        };
        let mut built = None;
        if !model.is_empty() {
            let sys = "You are a visual art director for FLUX.2 image generation. Convert the given design-thinking project title into ONE concise English editorial illustration prompt (35-65 words). Concrete visual subjects, environment, objects, and people MUST directly depict the project title's real-world domain. Style: modern colorful editorial illustration, warm natural lighting, clean composition, full-bleed artwork, strictly NO text, NO letters, NO logos. Output ONLY the English prompt.";
            let user_msg = format!("Project title: {project_name}\n{tags_line}Write the English visual illustration prompt:");
            if let Ok(Ok(en)) = tokio::time::timeout(
                std::time::Duration::from_secs(18),
                ollama::generate_text(&model, ollama_port, sys, &user_msg, None, 0.35, 160),
            )
            .await
            {
                let cleaned = en.trim().trim_matches('"').trim_matches('\'').to_string();
                if cleaned.len() >= 25 {
                    built = Some(format!(
                        "{cleaned}, modern colorful editorial illustration, rich vibrant scene, full-bleed cover artwork, warm natural lighting, no text, no watermark"
                    ));
                }
            }
        }
        Some(built.unwrap_or_else(|| {
            format!(
                "Modern colorful editorial illustration vividly depicting the real-world scene of \"{project_name}\" ({tags_line}concrete subject matter and environment matching \"{project_name}\"), warm natural lighting, full-bleed design portfolio cover artwork, edge-to-edge color, no text, no watermark"
            )
        }))
    } else {
        None
    };

    let prompt_owned = if let Some(p) = translated_cover_prompt {
        p
    } else if !custom_prompt.is_empty() {
        custom_prompt.to_string()
    } else {
        "A clean minimalist outline illustration drawn entirely with thin, uniform black ink lines on a pure white background. All outlined shapes have plain white interiors, with broad white negative space. A ceramic coffee cup and an open sketchbook resting on a simple wooden table beside a window, clean contours and open white space.".to_string()
    };
    let prompt_prefix = body
        .get("promptPrefix")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let negative_prompt = body
        .get("negativePrompt")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let final_prompt = if !prompt_prefix.is_empty() && project_name.is_empty() {
        format!("{prompt_prefix}, {prompt_owned}")
    } else {
        prompt_owned
    };
    let prompt = final_prompt.as_str();
    let body_seed = body.get("seed").and_then(|v| v.as_i64()).filter(|&s| s >= 0);
    let seed_opt = if body_seed.is_some() {
        body_seed
    } else if custom_prompt.is_empty() && project_name.is_empty() {
        Some(42)
    } else {
        None
    };
    let steps = body
        .get("steps")
        .and_then(|v| v.as_u64())
        .map(|s| s.clamp(1, 20) as i64)
        .unwrap_or(4);
    let cfg_scale = body
        .get("guidanceScale")
        .or_else(|| body.get("cfgScale"))
        .and_then(|v| v.as_f64())
        .map(|c| c.clamp(0.5, 15.0))
        .unwrap_or(1.0);
    let width = body
        .get("width")
        .and_then(|v| v.as_u64())
        .map(|w| ((w.clamp(256, 1280) / 64) * 64) as i64)
        .unwrap_or(512);
    let height = body
        .get("height")
        .and_then(|v| v.as_u64())
        .map(|h| ((h.clamp(256, 1280) / 64) * 64) as i64)
        .unwrap_or(512);
    match image::generate_with_flux2_klein(
        &state.store.root_dir,
        models_dir,
        prompt,
        negative_prompt,
        width,
        height,
        steps,
        cfg_scale,
        seed_opt,
        None,
        0.75,
    )
    .await
    {
        Ok(val) => {
            let model_name = val.get("model").and_then(|v| v.as_str()).unwrap_or("FLUX.2 Klein 4B Q4 (stable-diffusion.cpp)");
            Json(json!({
                "ok": true,
                "isBlack": false,
                "dataUrl": val.get("dataUrl").and_then(|v| v.as_str()).unwrap_or(""),
                "elapsedMs": val.get("elapsedMs").and_then(|v| v.as_u64()).unwrap_or(0),
                "model": model_name,
                "device": val.get("device").and_then(|v| v.as_str()).unwrap_or("Local GPU/CPU"),
                "message": format!("{model_name} 生图测试通过（{width}×{height} · {steps}步 · CFG {cfg_scale:.1}）")
            }))
            .into_response()
        }
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
    }
}

async fn api_image_status(
    State(state): State<Arc<AppState>>,
    Query(q): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    let port: u16 = q.get("port").and_then(|s| s.parse().ok()).unwrap_or(8090);
    Json(image::check_image_engine_full(&state.store.root_dir, &state.store.models_dir, port).await)
}

async fn api_image_start(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(8090) as u16;
    if let Err(e) = isolation_guard::ensure_isolated_image_port_allowed(port) {
        return json_err(StatusCode::FORBIDDEN, e);
    }
    Json(image::check_image_engine_full(&state.store.root_dir, &state.store.models_dir, port).await).into_response()
}

async fn api_models_catalog(
    State(state): State<Arc<AppState>>,
    Query(q): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    let port: u16 = q.get("port").and_then(|s| s.parse().ok()).unwrap_or(11434);
    let models = state
        .models
        .get_catalog_status(&state.store.root_dir, &state.store.models_dir, port)
        .await;
    let hardware = models::detect_hardware_recommendation();
    Json(json!({
        "ok": true,
        "models": models,
        "modelsDir": state.store.models_dir.to_string_lossy(),
        "hardware": hardware
    }))
}

async fn api_models_download(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let id = body.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(11434) as u16;
    let mirror = body
        .get("mirror")
        .and_then(|v| v.as_str())
        .unwrap_or("https://hf-mirror.com")
        .to_string();
    match state
        .models
        .start_download(id, state.store.models_dir.clone(), port, mirror)
        .await
    {
        Ok(task) => Json(json!({ "ok": true, "task": task })).into_response(),
        Err(e) => json_err(StatusCode::BAD_REQUEST, e),
    }
}

async fn api_models_pause(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let id = body.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let task = state.models.pause_download(id).await;
    Json(json!({ "ok": true, "task": task }))
}

async fn api_models_delete(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let id = body.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(11434) as u16;
    match state
        .models
        .delete_model(id, &state.store.models_dir, port)
        .await
    {
        Ok(()) => Json(json!({ "ok": true, "id": id, "deleted": true })).into_response(),
        Err(e)
            if e.starts_with("isolated_mode_")
                || e == "model_delete_outside_models_root"
                || e == "model_delete_symlink_rejected" =>
        {
            json_err(StatusCode::FORBIDDEN, e)
        }
        Err(e) => json_err(StatusCode::BAD_REQUEST, e),
    }
}

async fn api_export_pdf(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    let html = body.get("html").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if html.trim().is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少要导出的 HTML 内容");
    }
    let format = body
        .get("format")
        .and_then(|v| v.as_str())
        .unwrap_or("a4-landscape")
        .to_string();
    let raw_name = body
        .get("filename")
        .and_then(|v| v.as_str())
        .unwrap_or("aidt-export.pdf")
        .trim()
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let safe_name = if raw_name.is_empty() {
        "aidt-export.pdf".to_string()
    } else if raw_name.to_lowercase().ends_with(".pdf") {
        raw_name
    } else {
        format!("{raw_name}.pdf")
    };
    let workshop_id = body.get("workshopId").and_then(|v| v.as_str()).map(String::from);
    let base_url = format!("http://127.0.0.1:{}/", state.port);
    let root = state.store.root_dir.clone();

    let res = tokio::task::spawn_blocking(move || {
        pdf::render_html_to_pdf_bytes(&root, &html, &format, &base_url)
    })
    .await;

    match res {
        Ok(Ok(bytes)) => {
            if let Some(ws_id) = workshop_id {
                let safe_ws: String = ws_id
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .collect();
                if !safe_ws.is_empty() {
                    let dir = state.store.output_dir.join(safe_ws);
                    let _ = fs::create_dir_all(&dir);
                    let _ = fs::write(dir.join(&safe_name), &bytes);
                }
            }
            let encoded = utf8_percent_encode(&safe_name, NON_ALPHANUMERIC).to_string();
            let mut headers = HeaderMap::new();
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/pdf"));
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            if let Ok(cd) = HeaderValue::from_str(&format!(
                "attachment; filename=\"aidt-export.pdf\"; filename*=UTF-8''{encoded}"
            )) {
                headers.insert(header::CONTENT_DISPOSITION, cd);
            }
            (StatusCode::OK, headers, bytes).into_response()
        }
        Ok(Err(e)) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn api_list_workshops(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let active = state.store.get_or_create_default();
    let workshops = state.store.list_workshops();
    Json(json!({ "workshops": workshops, "active": active }))
}

fn hydration_result_to_response(
    store: &Store,
    res: Result<Value, (StatusCode, String)>,
) -> Response {
    match res {
        Ok(ws) => Json(json!({
            "ok": true,
            "hydrated": true,
            "workshop": ws,
            "workshops": store.list_workshops()
        }))
        .into_response(),
        Err((status, msg)) => (
            status,
            Json(json!({
                "ok": false,
                "error": "hydration_failed",
                "message": msg
            })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_create_workshop(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Value>,
) -> Response {
    if cloud_hydration::should_route_post_to_hydration(&body) {
        return hydration_result_to_response(
            &state.store,
            state.store.upsert_hydrated_workshop(&body, None),
        );
    }
    let team_name = body.get("teamName").and_then(|v| v.as_str()).unwrap_or("").trim();
    let members = body.get("members").and_then(|v| v.as_str()).unwrap_or("").trim();
    let raw_title = body.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
    let title = if !raw_title.is_empty() {
        raw_title.to_string()
    } else if !team_name.is_empty() {
        format!("{team_name} · 设计思维工作坊")
    } else {
        format!("设计思维工作坊 · 第 {} 轮", state.store.list_workshops().len() + 1)
    };
    let mut ws = state.store.create_empty_workshop(&title, team_name, members);
    if let Some(tags) = body.get("tags").and_then(|v| v.as_array()) {
        ws["tags"] = json!(normalize_tags(tags));
    }
    if let Some(port) = body.pointer("/engine/port").and_then(|v| v.as_u64()) {
        ws["engine"]["port"] = json!(port);
    }
    if let Some(model) = body.pointer("/engine/model").and_then(|v| v.as_str()) {
        ws["engine"]["model"] = json!(model);
    }
    if let Some(cover) = body.get("coverImage").and_then(|v| v.as_str()).map(str::trim).filter(|s| s.starts_with("data:image")) {
        let id = ws.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        match state.store.save_cover_data_url(&id, cover) {
            Ok(ver) => ws["coverVersion"] = json!(ver),
            Err(e) => return json_err(StatusCode::BAD_REQUEST, e),
        }
    }
    if let Err(resp) = persist_workshop(&state.store, &mut ws) {
        return resp;
    }
    Json(json!({ "workshop": ws, "workshops": state.store.list_workshops() })).into_response()
}

fn normalize_tags(tags: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        if let Some(s) = t.as_str() {
            let clean: String = s.trim().trim_start_matches('#').chars().take(16).collect();
            if !clean.is_empty() && !out.iter().any(|x| x == &clean) {
                out.push(clean);
            }
        }
        if out.len() >= 8 {
            break;
        }
    }
    out
}

async fn api_get_workshop_cover(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.store.find_cover(&id) {
        Some((path, mime)) => match fs::read(&path) {
            Ok(bytes) => (
                [
                    (axum::http::header::CONTENT_TYPE, mime),
                    (axum::http::header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
                ],
                bytes,
            )
                .into_response(),
            Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        },
        None => json_err(StatusCode::NOT_FOUND, "暂无封面"),
    }
}

async fn api_get_workshop(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.store.load_workshop(&id) {
        Some(ws) => Json(json!({ "workshop": ws })).into_response(),
        None => json_err(StatusCode::NOT_FOUND, "未找到对应的工作坊"),
    }
}

pub(crate) async fn api_put_hydrated_workshop(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Value>,
) -> Response {
    hydration_result_to_response(
        &state.store,
        state.store.upsert_hydrated_workshop(&body, Some(&id)),
    )
}

async fn api_patch_workshop(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Value>,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到对应的工作坊");
    };
    if let Some(title) = body.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
        ws["title"] = json!(title);
    }
    if let Some(team) = body.get("teamName").and_then(|v| v.as_str()) {
        ws["teamName"] = json!(team.trim());
    }
    if let Some(mem) = body.get("members").and_then(|v| v.as_str()) {
        ws["members"] = json!(mem.trim());
    }
    if let Some(tags) = body.get("tags").and_then(|v| v.as_array()) {
        ws["tags"] = json!(normalize_tags(tags));
    }
    if let Some(cover) = body.get("coverImage").and_then(|v| v.as_str()).map(str::trim) {
        if cover.is_empty() {
            state.store.remove_cover(&id);
            ws["coverVersion"] = json!("");
        } else if cover.starts_with("data:image") {
            match state.store.save_cover_data_url(&id, cover) {
                Ok(ver) => ws["coverVersion"] = json!(ver),
                Err(e) => return json_err(StatusCode::BAD_REQUEST, e),
            }
        }
    }
    if let Some(port) = body.pointer("/engine/port").and_then(|v| v.as_u64()) {
        ws["engine"]["port"] = json!(port);
    }
    if let Some(model) = body.pointer("/engine/model").and_then(|v| v.as_str()) {
        ws["engine"]["model"] = json!(model);
    }
    if let Err(resp) = persist_workshop(&state.store, &mut ws) {
        return resp;
    }
    Json(json!({ "workshop": ws, "workshops": state.store.list_workshops() })).into_response()
}

async fn api_delete_workshop(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
) -> impl IntoResponse {
    state.store.delete_workshop(&id);
    let active = state.store.get_or_create_default();
    let workshops = state.store.list_workshops();
    Json(json!({ "active": active, "workshops": workshops }))
}

async fn api_step_enter(
    State(state): State<Arc<AppState>>,
    AxumPath((id, idx)): AxumPath<(String, usize)>,
    headers: HeaderMap,
    raw_body: axum::body::Bytes,
) -> Response {
    let body: Value = if raw_body.is_empty() {
        json!({})
    } else {
        serde_json::from_slice(&raw_body).unwrap_or_else(|_| json!({}))
    };
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, async move {
            if idx >= 6 {
                return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
            }
            let Some(mut ws) = state.store.load_workshop(&id) else {
                return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
            };
            if !workflow::is_unlocked(&ws, idx) {
                return (StatusCode::FORBIDDEN, Json(json!({ "error": "前序步骤尚未确认，当前步骤已锁定。", "unlocked": false }))).into_response();
            }
            workflow::sync_step_handoff(&mut ws, idx);
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            if let Err(resp) = persist_workshop(&state.store, &mut ws) {
                return resp;
            }
            Json(json!({ "workshop": ws, "unlocked": true })).into_response()
        })
        .await
}

async fn api_step_message(
    State(state): State<Arc<AppState>>,
    AxumPath((id, idx)): AxumPath<(String, usize)>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, api_step_message_inner(state, id, idx, body))
        .await
}

async fn api_step_message_inner(
    state: Arc<AppState>,
    id: String,
    idx: usize,
    body: Value,
) -> Response {
    if idx >= 6 {
        return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
    }
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    let raw_msg = body.get("message").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let (model, port) = extract_engine(&body, &ws);
    if let Some(lang) = body.pointer("/engine/lang").and_then(|v| v.as_str()) {
        ws["engine"]["lang"] = json!(lang);
    }

    // Handle optional attached images sent together with the message!
    // Never discard images beyond model's single-call limit: accept up to 24 images
    // and process them in sequential batches of `batch_size` (e.g. 3 for 4B models).
    let mut attached_urls: Vec<String> = Vec::new();
    let mut attached_names: Vec<String> = Vec::new();
    let mut batch_size: usize = 3;
    if let Some(imgs) = body.get("images").and_then(|v| v.as_array()) {
        let (_, max_imgs) = ollama::inspect_model_vision(port, &model).await;
        batch_size = if max_imgs > 0 { max_imgs.min(6) } else { 3 };
        for (i, item) in imgs.iter().take(24).enumerate() {
            let durl = item.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").trim();
            if durl.is_empty() || durl.len() > 16 * 1024 * 1024 {
                continue;
            }
            let name = item
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("附件图片.jpg")
                .trim()
                .to_string();
            attached_urls.push(durl.to_string());
            attached_names.push(if name.is_empty() { format!("附件图片{}.jpg", i + 1) } else { name });
        }
    }

    let async_job = body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false);
    if !attached_urls.is_empty() && idx < 6 && async_job {
        let total_images = attached_urls.len();
        let total_batches = total_images.div_ceil(batch_size.max(1));
        let job_id = uuid::Uuid::new_v4().to_string();
        set_async_job(
            &job_id,
            json!({
                "status": "running",
                "progress": 5,
                "message": if total_batches > 1 {
                    format!("已收到 {total_images} 张图片，将自动分 {total_batches} 批识别（每批最多 {batch_size} 张）…")
                } else {
                    format!("正在识别 {total_images} 张附件图片…")
                },
                "totalImages": total_images,
                "batchSize": batch_size,
                "totalBatches": total_batches
            }),
        );
        let bg_state = state.clone();
        let bg_ws_id = id.clone();
        let bg_job_id = job_id.clone();
        let bg_model = model.clone();
        let bg_raw_msg = raw_msg.clone();
        let bg_lang = body.pointer("/engine/lang").and_then(|v| v.as_str()).map(|s| s.to_string());
        spawn_with_active_cloud(async move {
            let _permit = vision_semaphore().acquire().await;
            let vision_prompt = match idx {
                0 => "请仔细识别所有附件图片中的白板与便利贴文字，逐条完整转写，重点提取「目标用户」「具体场景」「遇到的问题」。",
                1 => "请识别所有附件图片中的访谈笔记、用户原话与关键行为。",
                2 => "请识别所有附件图片中的用户画像、核心需求、阻碍与 HMW 草稿。",
                3 => "请识别所有附件图片中的创意点子、草图说明与投票标记。",
                4 => "请识别所有附件图片中的原型草图、分镜与交互说明。",
                _ => "请识别所有附件图片中的测试反馈、问题与改进建议。",
            };
            let ocr_text = ollama::analyze_images_batched(
                &bg_model,
                port,
                "你是设计思维工作坊的视觉助教。请准确、完整地识别所有附件图片中的便利贴或白板文字，按条目输出中文纯文本，不要编造图片中没有的内容。",
                vision_prompt,
                &attached_urls,
                batch_size,
                700,
                |b_idx, b_total, start_n, end_n, tot| {
                    let pct = 10 + ((b_idx.saturating_sub(1)) * 75) / b_total.max(1);
                    let msg = if b_total > 1 {
                        format!("正在分批识别第 {b_idx}/{b_total} 批图片（第 {start_n}–{end_n} 张 / 共 {tot} 张）…")
                    } else {
                        format!("正在识别第 {start_n}–{end_n} 张图片（共 {tot} 张）…")
                    };
                    set_async_job(
                        &bg_job_id,
                        json!({
                            "status": "running",
                            "progress": pct,
                            "message": msg,
                            "currentBatch": b_idx,
                            "totalBatches": b_total,
                            "totalImages": tot
                        }),
                    );
                },
            )
            .await
            .unwrap_or_default();

            set_async_job(
                &bg_job_id,
                json!({
                    "status": "running",
                    "progress": 88,
                    "message": format!("全部 {total_images} 张图片识别完成，正在综合整理回复…"),
                    "totalImages": total_images,
                    "totalBatches": total_batches
                }),
            );

            let Some(mut latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                set_async_job(&bg_job_id, json!({ "status": "error", "error": "未找到工作坊" }));
                return;
            };
            if let Some(lang) = bg_lang {
                latest_ws["engine"]["lang"] = json!(lang);
            }
            if latest_ws["steps"][idx].get("boardPhotos").and_then(|v| v.as_array()).is_none() {
                latest_ws["steps"][idx]["boardPhotos"] = json!([]);
            }
            if let Some(arr) = latest_ws["steps"][idx]["boardPhotos"].as_array_mut() {
                for (durl, name) in attached_urls.iter().zip(attached_names.iter()) {
                    arr.push(json!({
                        "id": uuid::Uuid::new_v4().to_string(),
                        "dataUrl": durl,
                        "name": name,
                        "caption": bg_raw_msg,
                        "ocrText": ocr_text,
                        "uploadedAt": chrono::Utc::now().to_rfc3339()
                    }));
                }
            }
            let effective_msg = if !ocr_text.trim().is_empty() {
                if bg_raw_msg.is_empty() {
                    format!("📷 已发送 {total_images} 张附件图片（分 {total_batches} 批识别），识别内容如下：\n{ocr_text}")
                } else {
                    format!("{bg_raw_msg}\n\n【附件图片识别内容（共 {total_images} 张，分 {total_batches} 批）】\n{ocr_text}")
                }
            } else if bg_raw_msg.is_empty() {
                format!("📷 已上传 {total_images} 张附件图片（当前模型不支持识图或未识别到文字）")
            } else {
                bg_raw_msg.clone()
            };

            match workflow::process_step_message(&mut latest_ws, idx, &effective_msg, &bg_model, port).await {
                Ok(mut extra) => {
                    if let Some(msg) = cloud_llm::active_block_error() {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": msg }));
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut latest_ws) {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": format!("保存工作坊数据失败: {e}") }));
                        return;
                    }
                    if let Some(obj) = extra.as_object_mut() {
                        obj.insert("workshop".to_string(), latest_ws);
                    }
                    set_async_job(&bg_job_id, json!({ "status": "done", "progress": 100, "result": extra }));
                }
                Err(e) if e.contains("cloud_execution_blocked") => {
                    set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": e }));
                }
                Err(e) => {
                    set_async_job(&bg_job_id, json!({ "status": "error", "error": e }));
                }
            }
        });
        return Json(json!({
            "jobId": job_id,
            "async": true,
            "totalImages": total_images,
            "batchSize": batch_size,
            "totalBatches": total_batches
        }))
        .into_response();
    }

    let mut effective_msg = raw_msg.clone();
    if !attached_urls.is_empty() && idx < 6 {
        let vision_prompt = match idx {
            0 => "请仔细识别所有附件图片中的白板与便利贴文字，逐条完整转写，重点提取「目标用户」「具体场景」「遇到的问题」。",
            1 => "请识别所有附件图片中的访谈笔记、用户原话与关键行为。",
            2 => "请识别所有附件图片中的用户画像、核心需求、阻碍与 HMW 草稿。",
            3 => "请识别所有附件图片中的创意点子、草图说明与投票标记。",
            4 => "请识别所有附件图片中的原型草图、分镜与交互说明。",
            _ => "请识别所有附件图片中的测试反馈、问题与改进建议。",
        };
        let ocr_text = ollama::analyze_images_batched(
            &model,
            port,
            "你是设计思维工作坊的视觉助教。请准确、完整地识别所有附件图片中的便利贴或白板文字，按条目输出中文纯文本，不要编造图片中没有的内容。",
            vision_prompt,
            &attached_urls,
            batch_size,
            650,
            |_, _, _, _, _| {},
        )
        .await
        .unwrap_or_default();

        if ws["steps"][idx].get("boardPhotos").and_then(|v| v.as_array()).is_none() {
            ws["steps"][idx]["boardPhotos"] = json!([]);
        }
        if let Some(arr) = ws["steps"][idx]["boardPhotos"].as_array_mut() {
            for (durl, name) in attached_urls.iter().zip(attached_names.iter()) {
                arr.push(json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "dataUrl": durl,
                    "name": name,
                    "caption": raw_msg,
                    "ocrText": ocr_text,
                    "uploadedAt": chrono::Utc::now().to_rfc3339()
                }));
            }
        }

        if !ocr_text.trim().is_empty() {
            effective_msg = if raw_msg.is_empty() {
                format!("📷 已发送 {} 张附件图片，识别内容如下：\n{ocr_text}", attached_urls.len())
            } else {
                format!("{raw_msg}\n\n【附件图片识别内容（共 {} 张）】\n{ocr_text}", attached_urls.len())
            };
        } else if raw_msg.is_empty() {
            effective_msg = format!("📷 已上传 {} 张附件图片（当前模型不支持识图或未识别到文字）", attached_urls.len());
        }
    }

    match workflow::process_step_message(&mut ws, idx, &effective_msg, &model, port).await {
        Ok(mut extra) => {
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            if let Err(resp) = persist_workshop(&state.store, &mut ws) {
                return resp;
            }
            if let Some(obj) = extra.as_object_mut() {
                obj.insert("workshop".to_string(), ws);
            }
            Json(extra).into_response()
        }
        Err(e) if e.contains("cloud_execution_blocked") => {
            cloud_blocked_response(StatusCode::FORBIDDEN, e)
        }
        Err(e) => {
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            json_err(StatusCode::BAD_REQUEST, e)
        }
    }
}

async fn api_step_voice_duplex(
    State(state): State<Arc<AppState>>,
    AxumPath((id, idx)): AxumPath<(String, usize)>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, api_step_voice_duplex_inner(state, id, idx, body))
        .await
}

async fn api_step_voice_duplex_inner(
    state: Arc<AppState>,
    id: String,
    idx: usize,
    body: Value,
) -> Response {
    if idx >= 6 {
        return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
    }
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    if !workflow::is_unlocked(&ws, idx) {
        return json_err(StatusCode::FORBIDDEN, "前序步骤尚未确认，无法操作当前步骤。");
    }
    let voice_port = body.get("voicePort").and_then(|v| v.as_u64()).unwrap_or(8088) as u16;
    let audio_b64 = body.get("audioBase64").and_then(|v| v.as_str()).unwrap_or("");
    let fields = ws.pointer(&format!("/steps/{idx}/fields")).cloned().unwrap_or_else(|| json!({}));
    let ctx = format!("当前步骤：第 0{} 步\n已收集字段：{fields}", idx + 1);
    match voice::duplex_turn_minicpm(
        voice_port,
        audio_b64,
        "你是中国传媒大学设计思维学院 AIDT 工作坊的现场语音引导师。小组围坐在摆满便利贴和大白板的桌旁，请用亲切、清晰、简短的中文口语引导他们一步步完成任务。",
        &ctx,
    )
    .await
    {
        Ok(duplex) => {
            let user_text = duplex.get("transcript").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or("（现场语音发言）");
            let reply_text = duplex.get("replyText").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or("已收到小组发言，请继续讨论并把关键点贴到白板上。");
            if let Some(notes) = ws.pointer_mut(&format!("/steps/{idx}/notes")).and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": format!("🎙️ {user_text}"),
                    "reply": reply_text,
                    "aiPowered": true,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
            if let Err(resp) = persist_workshop(&state.store, &mut ws) {
                return resp;
            }
            Json(json!({
                "workshop": ws,
                "transcript": user_text,
                "reply": reply_text,
                "replyAudioBase64": duplex.get("replyAudioBase64").and_then(|v| v.as_str()).unwrap_or(""),
                "mimeType": duplex.get("mimeType").and_then(|v| v.as_str()).unwrap_or("audio/wav"),
                "model": duplex.get("model").and_then(|v| v.as_str()).unwrap_or("MiniCPM-o 4.5 (4-bit)")
            }))
            .into_response()
        }
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

static ASYNC_JOBS: std::sync::OnceLock<std::sync::Mutex<HashMap<String, Value>>> = std::sync::OnceLock::new();
static UPDATE_STATE: std::sync::OnceLock<std::sync::Mutex<Value>> = std::sync::OnceLock::new();

fn update_state_map() -> &'static std::sync::Mutex<Value> {
    UPDATE_STATE.get_or_init(|| {
        std::sync::Mutex::new(json!({
            "status": "idle",
            "downloadedBytes": 0u64,
            "totalBytes": 0u64,
            "percent": 0u64,
            "filePath": "",
            "filename": "",
            "error": ""
        }))
    })
}

fn set_update_state(val: Value) {
    if let Ok(mut g) = update_state_map().lock() {
        *g = val;
    }
}

fn get_update_state() -> Value {
    update_state_map()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| json!({ "status": "idle", "downloadedBytes": 0, "totalBytes": 0, "percent": 0, "filePath": "", "filename": "", "error": "" }))
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
    let mut parts = clean.split('.').map(|s| s.split('-').next().unwrap_or("0").parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

fn is_embedded_mode() -> bool {
    std::env::var("AIDT_EMBEDDED_MODE")
        .ok()
        .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
}

fn current_platform_key() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

async fn api_update_check() -> impl IntoResponse {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let platform = current_platform_key();
    if is_embedded_mode() || isolation_guard::is_isolated_mode() {
        let source = match (is_embedded_mode(), isolation_guard::is_isolated_mode()) {
            (true, true) => "embedded-isolated",
            (true, false) => "embedded-host",
            (false, true) => "isolated-mode",
            (false, false) => "oss",
        };
        return Json(json!({
            "ok": true,
            "currentVersion": current,
            "latestVersion": env!("CARGO_PKG_VERSION"),
            "hasUpdate": false,
            "managedByHost": true,
            "isolatedMode": isolation_guard::is_isolated_mode(),
            "platform": platform,
            "notes": [],
            "downloadUrl": "",
            "filename": "",
            "downloadPageUrl": "",
            "source": source,
            "downloadState": get_update_state(),
        }));
    }
    let manifest_url = "https://files.workspacex.cn/aidt/latest.json";
    let download_page = "https://workspacex.cn/zh/aidt/";

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .user_agent(format!("AIDT/{current}"))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut latest = current.clone();
    let mut notes: Vec<String> = Vec::new();
    let mut download_url = String::new();
    let mut filename = String::new();
    let mut page_url = download_page.to_string();
    let mut source = "oss";

    if let Ok(resp) = client.get(manifest_url).send().await {
        if resp.status().is_success() {
            if let Ok(m) = resp.json::<Value>().await {
                if let Some(v) = m.get("version").and_then(|x| x.as_str()) {
                    latest = v.trim().trim_start_matches('v').to_string();
                }
                if let Some(arr) = m.get("notes").and_then(|x| x.as_array()) {
                    notes = arr.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect();
                } else if let Some(s) = m.get("notes").and_then(|x| x.as_str()) {
                    notes = s
                        .lines()
                        .map(|l| l.trim())
                        .filter(|l| !l.is_empty())
                        .map(|l| l.to_string())
                        .collect();
                }
                if let Some(p) = m.get("downloadPageUrl").and_then(|x| x.as_str()) {
                    if !p.trim().is_empty() {
                        page_url = p.trim().to_string();
                    }
                }
                if let Some(plat) = m.get(platform) {
                    download_url = plat.get("url").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
                    filename = plat.get("filename").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
                }
                if filename.is_empty() {
                    filename = if platform == "windows" {
                        format!("AIDT-Setup-{latest}-x64.exe")
                    } else {
                        format!("AIDT-{latest}-arm64.dmg")
                    };
                }
                if download_url.is_empty() || download_url.contains("github.com/boardx/aidt/releases/download/") {
                    download_url = format!("https://files.workspacex.cn/aidt/{filename}");
                }
            }
        }
    }

    // Fallback to GitHub Releases latest API if OSS manifest didn't return a version
    if latest == current && download_url.is_empty() {
        source = "github";
        if let Ok(resp) = client.get("https://api.github.com/repos/boardx/aidt/releases/latest").send().await {
            if resp.status().is_success() {
                if let Ok(rel) = resp.json::<Value>().await {
                    if let Some(tag) = rel.get("tag_name").and_then(|x| x.as_str()) {
                        latest = tag.trim().trim_start_matches('v').to_string();
                    }
                    if let Some(body) = rel.get("body").and_then(|x| x.as_str()) {
                        notes = body
                            .lines()
                            .map(|l| l.trim().trim_start_matches('-').trim())
                            .filter(|l| !l.is_empty() && !l.starts_with('#') && !l.starts_with("http"))
                            .take(5)
                            .map(|s| s.to_string())
                            .collect();
                    }
                    if platform == "macos" {
                        filename = format!("AIDT-{latest}-arm64.dmg");
                        download_url = format!("https://files.workspacex.cn/aidt/{filename}");
                    } else if platform == "windows" {
                        filename = format!("AIDT-Setup-{latest}-x64.exe");
                        download_url = format!("https://files.workspacex.cn/aidt/{filename}");
                    }
                }
            }
        }
    }

    let has_update = parse_semver(&latest) > parse_semver(&current);
    Json(json!({
        "currentVersion": current,
        "latestVersion": latest,
        "hasUpdate": has_update,
        "platform": platform,
        "downloadUrl": download_url,
        "filename": filename,
        "notes": notes,
        "downloadPageUrl": page_url,
        "source": source,
        "downloadState": get_update_state()
    }))
}

async fn api_update_status() -> impl IntoResponse {
    Json(get_update_state())
}

async fn api_update_download(Json(body): Json<Value>) -> Response {
    if is_embedded_mode() || isolation_guard::is_isolated_mode() {
        return json_err(
            StatusCode::FORBIDDEN,
            "内嵌或隔离模式下由宿主统一管理更新，已禁用独立 AIDT 下载覆盖",
        );
    }
    let raw_url = body.get("url").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let filename_raw = body.get("filename").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if raw_url.is_empty() || (!raw_url.starts_with("https://") && !raw_url.starts_with("http://")) {
        return json_err(StatusCode::BAD_REQUEST, "无效的安装包下载地址");
    }
    let cur = get_update_state();
    if cur.get("status").and_then(|v| v.as_str()) == Some("downloading") {
        return Json(cur).into_response();
    }

    let filename = if !filename_raw.is_empty() {
        filename_raw.replace(['/', '\\', ':'], "-")
    } else {
        raw_url.rsplit('/').next().unwrap_or("AIDT-Update").to_string()
    };
    // Always accelerate in-app installer downloads via Aliyun OSS (Hangzhou) instead of slow GitHub Releases
    let url = if raw_url.contains("github.com/boardx/aidt/releases/download/") {
        format!("https://files.workspacex.cn/aidt/{filename}")
    } else {
        raw_url
    };

    let downloads_dir = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(|h| std::path::PathBuf::from(h).join("Downloads"))
        .unwrap_or_else(|_| std::env::temp_dir());
    let _ = std::fs::create_dir_all(&downloads_dir);
    let final_path = downloads_dir.join(&filename);
    let part_path = downloads_dir.join(format!("{filename}.part"));

    set_update_state(json!({
        "status": "downloading",
        "downloadedBytes": 0u64,
        "totalBytes": 0u64,
        "percent": 0u64,
        "filePath": final_path.to_string_lossy().to_string(),
        "filename": filename,
        "error": ""
    }));

    tokio::spawn(async move {
        let client = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .user_agent(format!("AIDT/{}", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let resp = match client.get(&url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                set_update_state(json!({
                    "status": "error",
                    "downloadedBytes": 0,
                    "totalBytes": 0,
                    "percent": 0,
                    "filePath": "",
                    "filename": filename,
                    "error": format!("下载安装包失败（HTTP {}），请点击下方前往官网下载", r.status())
                }));
                return;
            }
            Err(e) => {
                set_update_state(json!({
                    "status": "error",
                    "downloadedBytes": 0,
                    "totalBytes": 0,
                    "percent": 0,
                    "filePath": "",
                    "filename": filename,
                    "error": format!("网络连接失败：{e}")
                }));
                return;
            }
        };

        let total = resp.content_length().unwrap_or(0);
        let mut file = match tokio::fs::File::create(&part_path).await {
            Ok(f) => f,
            Err(e) => {
                set_update_state(json!({
                    "status": "error",
                    "downloadedBytes": 0,
                    "totalBytes": total,
                    "percent": 0,
                    "filePath": "",
                    "filename": filename,
                    "error": format!("无法创建下载文件：{e}")
                }));
                return;
            }
        };

        use futures_util::StreamExt;
        use tokio::io::AsyncWriteExt;
        let mut stream = resp.bytes_stream();
        let mut downloaded: u64 = 0;
        let mut last_update = std::time::Instant::now();

        while let Some(chunk_res) = stream.next().await {
            match chunk_res {
                Ok(chunk) => {
                    if let Err(e) = file.write_all(&chunk).await {
                        let _ = tokio::fs::remove_file(&part_path).await;
                        set_update_state(json!({
                            "status": "error",
                            "downloadedBytes": downloaded,
                            "totalBytes": total,
                            "percent": 0,
                            "filePath": "",
                            "filename": filename,
                            "error": format!("写入磁盘失败：{e}")
                        }));
                        return;
                    }
                    downloaded += chunk.len() as u64;
                    if last_update.elapsed().as_millis() >= 250 {
                        let pct = if total > 0 { ((downloaded * 100) / total).min(99) } else { 0 };
                        set_update_state(json!({
                            "status": "downloading",
                            "downloadedBytes": downloaded,
                            "totalBytes": total,
                            "percent": pct,
                            "filePath": final_path.to_string_lossy().to_string(),
                            "filename": filename,
                            "error": ""
                        }));
                        last_update = std::time::Instant::now();
                    }
                }
                Err(e) => {
                    let _ = tokio::fs::remove_file(&part_path).await;
                    set_update_state(json!({
                        "status": "error",
                        "downloadedBytes": downloaded,
                        "totalBytes": total,
                        "percent": 0,
                        "filePath": "",
                        "filename": filename,
                        "error": format!("下载中断：{e}")
                    }));
                    return;
                }
            }
        }
        let _ = file.flush().await;
        drop(file);

        if total > 0 && downloaded < total {
            let _ = tokio::fs::remove_file(&part_path).await;
            set_update_state(json!({
                "status": "error",
                "downloadedBytes": downloaded,
                "totalBytes": total,
                "percent": 0,
                "filePath": "",
                "filename": filename,
                "error": "安装包下载不完整，请重试或前往官网下载"
            }));
            return;
        }

        let _ = tokio::fs::remove_file(&final_path).await;
        if let Err(e) = tokio::fs::rename(&part_path, &final_path).await {
            set_update_state(json!({
                "status": "error",
                "downloadedBytes": downloaded,
                "totalBytes": total,
                "percent": 0,
                "filePath": "",
                "filename": filename,
                "error": format!("保存安装包失败：{e}")
            }));
            return;
        }

        set_update_state(json!({
            "status": "ready",
            "downloadedBytes": downloaded,
            "totalBytes": total.max(downloaded),
            "percent": 100u64,
            "filePath": final_path.to_string_lossy().to_string(),
            "filename": filename,
            "error": ""
        }));
    });

    Json(get_update_state()).into_response()
}

async fn api_update_install(Json(body): Json<Value>) -> Response {
    if is_embedded_mode() || isolation_guard::is_isolated_mode() {
        return json_err(
            StatusCode::FORBIDDEN,
            "内嵌或隔离模式下由宿主统一管理更新，已禁用独立 AIDT 安装覆盖",
        );
    }
    let reveal_only = body.get("reveal").and_then(|v| v.as_bool()).unwrap_or(false);
    let state_val = get_update_state();
    let file_path = body
        .get("filePath")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .or_else(|| state_val.get("filePath").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .unwrap_or_default();

    if file_path.is_empty() || !std::path::Path::new(&file_path).is_file() {
        return json_err(StatusCode::BAD_REQUEST, "未找到已下载的安装包，请先下载新版本");
    }

    #[cfg(target_os = "macos")]
    {
        if reveal_only {
            if let Err(e) = std::process::Command::new("open").arg("-R").arg(&file_path).spawn() {
                return json_err(StatusCode::INTERNAL_SERVER_ERROR, format!("无法打开所在文件夹：{e}"));
            }
            return Json(json!({ "ok": true, "autoInstall": false, "filePath": file_path, "platform": current_platform_key() })).into_response();
        }

        // Detect currently running .app bundle (e.g. /Applications/AIDT.app), fallback to /Applications/AIDT.app
        let mut target_app = std::path::PathBuf::from("/Applications/AIDT.app");
        if let Ok(exe) = std::env::current_exe() {
            for anc in exe.ancestors() {
                if anc.extension().and_then(|e| e.to_str()) == Some("app") {
                    target_app = anc.to_path_buf();
                    break;
                }
            }
        }
        let target_app_str = target_app.to_string_lossy().to_string();
        let target_dir_str = target_app
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| "/Applications".to_string());
        let pid = std::process::id();
        let script_path = format!("/tmp/aidt-auto-update-{pid}.sh");

        let sh_quote = |s: &str| format!("'{}'", s.replace('\'', "'\\''"));
        let script = format!(
r#"#!/bin/sh
trap '' HUP TERM INT
set -u
DMG={dmg}
TARGET_APP={target_app}
TARGET_DIR={target_dir}
MNT="/tmp/aidt-upd-mnt-$$"
NEW_APP="$TARGET_DIR/.AIDT.app.new.$$"
BACKUP_APP="$TARGET_DIR/.AIDT.app.old.$$"
LOG="/tmp/aidt-auto-update.log"

log() {{ printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$1" >> "$LOG"; }}
fallback_open() {{
  log "Fallback: opening DMG manually"
  hdiutil detach "$MNT" -force >/dev/null 2>&1 || true
  rmdir "$MNT" >/dev/null 2>&1 || true
  open "$DMG" >/dev/null 2>&1 || true
  rm -f "$0"
  exit 1
}}

log "=== Start AIDT 1-click macOS self-update (detached PID=$$) ==="
log "DMG=$DMG TARGET_APP=$TARGET_APP"
sleep 0.5

mkdir -p "$MNT"
if ! hdiutil attach "$DMG" -nobrowse -readonly -noverify -mountpoint "$MNT" >> "$LOG" 2>&1; then
  log "hdiutil attach failed"
  fallback_open
fi

SRC_APP="$MNT/AIDT.app"
if [ ! -d "$SRC_APP" ]; then
  SRC_APP=$(find "$MNT" -maxdepth 2 -name "*.app" -type d | head -n 1)
fi
if [ -z "$SRC_APP" ] || [ ! -d "$SRC_APP" ]; then
  log "No .app found inside DMG"
  fallback_open
fi

if [ -w "$TARGET_DIR" ]; then
  log "Staging new app with ditto BEFORE quitting old app..."
  rm -rf "$NEW_APP" "$BACKUP_APP"
  if ! ditto "$SRC_APP" "$NEW_APP" >> "$LOG" 2>&1; then
    log "ditto failed"
    rm -rf "$NEW_APP"
    fallback_open
  fi
  xattr -cr "$NEW_APP" >/dev/null 2>&1 || true

  log "Quitting running AIDT.app gracefully..."
  osascript -e 'tell application id "cn.edu.cuc.aidt.workshop" to quit' >/dev/null 2>&1 || true
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if ! pgrep -f "AIDT.app/Contents/MacOS/AIDT" >/dev/null 2>&1; then
      break
    fi
    sleep 0.4
  done
  pkill -f "AIDT.app/Contents/MacOS/AIDT" >/dev/null 2>&1 || true
  pkill -f "AIDT.app/Contents/Resources/runtime/aidt-server" >/dev/null 2>&1 || true
  sleep 0.5

  log "Swapping $TARGET_APP atomically..."
  if [ -d "$TARGET_APP" ]; then
    mv "$TARGET_APP" "$BACKUP_APP" >> "$LOG" 2>&1 || {{ rm -rf "$NEW_APP"; fallback_open; }}
  fi
  if mv "$NEW_APP" "$TARGET_APP" >> "$LOG" 2>&1; then
    rm -rf "$BACKUP_APP" >/dev/null 2>&1 || true
  else
    log "Atomic swap failed, restoring backup"
    [ -d "$BACKUP_APP" ] && mv "$BACKUP_APP" "$TARGET_APP" >/dev/null 2>&1 || true
    rm -rf "$NEW_APP"
    fallback_open
  fi
else
  log "Target dir not writable; quitting old app and requesting admin authorization..."
  osascript -e 'tell application id "cn.edu.cuc.aidt.workshop" to quit' >/dev/null 2>&1 || true
  sleep 1
  pkill -f "AIDT.app/Contents/MacOS/AIDT" >/dev/null 2>&1 || true
  pkill -f "AIDT.app/Contents/Resources/runtime/aidt-server" >/dev/null 2>&1 || true
  ADMIN_CMD="rm -rf '$NEW_APP' '$BACKUP_APP' && ditto '$SRC_APP' '$NEW_APP' && xattr -cr '$NEW_APP' && ( [ ! -d '$TARGET_APP' ] || mv '$TARGET_APP' '$BACKUP_APP' ) && mv '$NEW_APP' '$TARGET_APP' && rm -rf '$BACKUP_APP'"
  if ! osascript -e "do shell script \"$ADMIN_CMD\" with administrator privileges" >> "$LOG" 2>&1; then
    log "Admin install cancelled or failed"
    fallback_open
  fi
fi

log "Detaching DMG..."
hdiutil detach "$MNT" -force >> "$LOG" 2>&1 || true
rmdir "$MNT" >/dev/null 2>&1 || true

log "Relaunching updated $TARGET_APP..."
sleep 0.5
open -n "$TARGET_APP" >> "$LOG" 2>&1 || open "$TARGET_APP" >> "$LOG" 2>&1 || true
log "=== Self-update complete! ==="
rm -f "$0"
"#,
            dmg = sh_quote(&file_path),
            target_app = sh_quote(&target_app_str),
            target_dir = sh_quote(&target_dir_str),
        );

        if let Err(e) = std::fs::write(&script_path, script) {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, format!("无法创建自动更新脚本：{e}"));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&script_path, std::fs::Permissions::from_mode(0o700));
        }

        // Double-fork + setsid via macOS built-in perl AND process_group(0) so the updater
        // is completely detached in its own session (reparented to PID 1) and survives AIDT.app quitting!
        let mut cmd = std::process::Command::new("/usr/bin/perl");
        cmd.args([
            "-MPOSIX=setsid",
            "-e",
            "my $p = fork(); exit 0 if $p; setsid(); my $p2 = fork(); exit 0 if $p2; open STDIN, '<', '/dev/null'; open STDOUT, '>', '/dev/null'; open STDERR, '>', '/dev/null'; exec @ARGV;",
            "/bin/sh",
            &script_path,
        ])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }
        let spawn_res = cmd.spawn();

        if let Err(e) = spawn_res {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, format!("无法启动自动更新进程：{e}"));
        }

        return Json(json!({
            "ok": true,
            "autoInstall": true,
            "targetApp": target_app_str,
            "filePath": file_path,
            "platform": current_platform_key()
        })).into_response();
    }

    #[cfg(target_os = "windows")]
    {
        if reveal_only {
            let _ = std::process::Command::new("explorer")
                .arg(format!("/select,{}", file_path))
                .spawn();
            return Json(json!({ "ok": true, "autoInstall": false, "filePath": file_path, "platform": current_platform_key() })).into_response();
        }

        // Detect installed aidt-launcher.exe path so we can automatically relaunch after silent Inno Setup upgrade
        let mut target_exe = String::new();
        if let Ok(exe) = std::env::current_exe() {
            for anc in exe.ancestors().take(4) {
                for name in ["aidt-launcher.exe", "AIDT.exe"] {
                    let cand = anc.join(name);
                    if cand.is_file() {
                        target_exe = cand.to_string_lossy().to_string();
                        break;
                    }
                }
                if !target_exe.is_empty() {
                    break;
                }
            }
        }
        let pid = std::process::id();
        let bat_path = std::env::temp_dir().join(format!("aidt-auto-update-{pid}.cmd"));
        let bat_script = format!(
"@echo off\r\n\
setlocal\r\n\
set \"INSTALLER={installer}\"\r\n\
set \"TARGET_EXE={target_exe}\"\r\n\
set \"LOG=%TEMP%\\aidt-auto-update.log\"\r\n\
echo [%DATE% %TIME%] Start AIDT Windows silent self-update >> \"%LOG%\"\r\n\
timeout /t 2 /nobreak >nul\r\n\
taskkill /IM aidt-launcher.exe /F >nul 2>&1\r\n\
taskkill /IM aidt-server.exe /F >nul 2>&1\r\n\
taskkill /IM ollama.exe /F >nul 2>&1\r\n\
timeout /t 1 /nobreak >nul\r\n\
\"%INSTALLER%\" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS /FORCECLOSEAPPLICATIONS /SP-\r\n\
echo [%DATE% %TIME%] Installer exit code: %ERRORLEVEL% >> \"%LOG%\"\r\n\
timeout /t 1 /nobreak >nul\r\n\
if not \"%TARGET_EXE%\"==\"\" if exist \"%TARGET_EXE%\" (\r\n\
  start \"\" \"%TARGET_EXE%\"\r\n\
) else if exist \"%LOCALAPPDATA%\\Programs\\AIDT\\aidt-launcher.exe\" (\r\n\
  start \"\" \"%LOCALAPPDATA%\\Programs\\AIDT\\aidt-launcher.exe\"\r\n\
) else if exist \"%ProgramFiles%\\AIDT\\aidt-launcher.exe\" (\r\n\
  start \"\" \"%ProgramFiles%\\AIDT\\aidt-launcher.exe\"\r\n\
)\r\n\
echo [%DATE% %TIME%] Relaunched AIDT >> \"%LOG%\"\r\n\
del /f /q \"%~f0\" >nul 2>&1\r\n",
            installer = file_path,
            target_exe = target_exe,
        );
        if let Err(e) = std::fs::write(&bat_path, bat_script) {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, format!("无法创建 Windows 自动升级脚本：{e}"));
        }
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let res = std::process::Command::new("cmd.exe")
            .args(["/C", &bat_path.to_string_lossy()])
            .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
        if let Err(e) = res {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, format!("无法启动静默自动升级：{e}"));
        }
        return Json(json!({
            "ok": true,
            "autoInstall": true,
            "filePath": file_path,
            "platform": current_platform_key()
        })).into_response();
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    return Json(json!({ "ok": true, "filePath": file_path, "platform": current_platform_key() })).into_response();
}

fn async_jobs_map() -> &'static std::sync::Mutex<HashMap<String, Value>> {
    ASYNC_JOBS.get_or_init(|| std::sync::Mutex::new(HashMap::new()))
}

fn set_async_job(job_id: &str, val: Value) {
    if let Ok(mut map) = async_jobs_map().lock() {
        if map.len() > 64 {
            let done_keys: Vec<String> = map
                .iter()
                .filter(|(_, v)| v.get("status").and_then(|s| s.as_str()) != Some("running"))
                .map(|(k, _)| k.clone())
                .take(32)
                .collect();
            for k in done_keys {
                map.remove(&k);
            }
        }
        map.insert(job_id.to_string(), val);
    }
}

async fn api_get_job(AxumPath(job_id): AxumPath<String>) -> Response {
    let entry = {
        if let Ok(mut map) = async_jobs_map().lock() {
            let is_done = map
                .get(&job_id)
                .and_then(|v| v.get("status"))
                .and_then(|s| s.as_str())
                .map(|s| s != "running")
                .unwrap_or(false);
            if is_done {
                map.remove(&job_id)
            } else {
                map.get(&job_id).cloned()
            }
        } else {
            None
        }
    };
    match entry {
        Some(v) => Json(v).into_response(),
        None => json_err(StatusCode::NOT_FOUND, "任务不存在或已过期"),
    }
}

async fn api_step4_generate_image(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, async move {
            if body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false) {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let job_id_bg = job_id.clone();
                spawn_with_active_cloud(async move {
                    let resp = api_step4_generate_image_sync(state, id, body).await;
                    let status = resp.status();
                    let bytes = axum::body::to_bytes(resp.into_body(), 40 * 1024 * 1024)
                        .await
                        .unwrap_or_default();
                    let parsed: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
                    if status.is_success() {
                        set_async_job(&job_id_bg, json!({ "status": "done", "result": parsed }));
                    } else {
                        let err_msg = parsed
                            .get("error")
                            .and_then(|v| v.as_str())
                            .unwrap_or("生图任务执行失败")
                            .to_string();
                        set_async_job(&job_id_bg, json!({ "status": "error", "error": err_msg }));
                    }
                });
                return (StatusCode::ACCEPTED, Json(json!({ "jobId": job_id, "status": "running" }))).into_response();
            }
            api_step4_generate_image_sync(state, id, body).await
        })
        .await
}

async fn api_step4_generate_image_sync(
    state: Arc<AppState>,
    id: String,
    body: Value,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    if !workflow::is_unlocked(&ws, 4) {
        return json_err(StatusCode::FORBIDDEN, "请先完成前四步，再生成原型主图。");
    }
    let img_port = body.get("imagePort").and_then(|v| v.as_u64()).unwrap_or(8090) as u16;
    let p_type = body
        .get("prototypeType")
        .and_then(|v| v.as_i64())
        .or_else(|| ws.pointer("/steps/4/prototypeImage").and_then(|v| v.as_i64()))
        .unwrap_or(0);
    let scenario = body
        .get("scenario")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/4/prototypeScenario").and_then(|v| v.as_str()))
        .unwrap_or("app")
        .to_string();
    let style = body
        .get("style")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/4/prototypeStyle").and_then(|v| v.as_str()))
        .unwrap_or("modern-ui")
        .to_string();
    let iteration_note = body
        .get("iterationNote")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let sd_obj = body.get("sdParams");
    let steps = sd_obj
        .and_then(|p| p.get("steps"))
        .and_then(|v| v.as_i64())
        .or_else(|| body.get("steps").and_then(|v| v.as_i64()))
        .unwrap_or(6);
    let guidance_scale = sd_obj
        .and_then(|p| p.get("guidanceScale"))
        .and_then(|v| v.as_f64())
        .unwrap_or(2.0);
    let width = sd_obj
        .and_then(|p| p.get("width"))
        .and_then(|v| v.as_i64())
        .filter(|&w| w > 0);
    let height = sd_obj
        .and_then(|p| p.get("height"))
        .and_then(|v| v.as_i64())
        .filter(|&h| h > 0);
    let existing_gallery_len = ws
        .pointer("/steps/4/prototypeGallery")
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    let raw_seed = sd_obj
        .and_then(|p| p.get("seed"))
        .and_then(|v| v.as_i64())
        .filter(|&s| s >= 0);
    let seed = match raw_seed {
        Some(s) if existing_gallery_len == 0 || s != 42 => Some(s),
        _ if existing_gallery_len > 0 => Some(
            ((chrono::Utc::now().timestamp_millis() as i64).abs() % 900_000)
                + 1000
                + (existing_gallery_len as i64) * 7919,
        ),
        other => other,
    };
    let prompt_prefix = sd_obj
        .and_then(|p| p.get("promptPrefix"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let negative_prompt = sd_obj
        .and_then(|p| p.get("negativePrompt"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let backend = body
        .get("imageBackend")
        .or_else(|| sd_obj.and_then(|p| p.get("backend")))
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .trim()
        .to_string();
    let sd_params = image::SdParams {
        steps,
        guidance_scale,
        width,
        height,
        seed,
        prompt_prefix,
        negative_prompt,
        backend,
    };
    let (model, port) = extract_engine(&body, &ws);
    if let Some(lang) = body.pointer("/engine/lang").and_then(|v| v.as_str()) {
        ws["engine"]["lang"] = json!(lang);
    }
    let models_dir = state.store.models_dir.clone();

    let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let desc = ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").to_string();

    match image::generate_prototype_image(
        &state.store.root_dir,
        &models_dir,
        img_port,
        p_type,
        &purpose,
        &desc,
        &idea,
        &scenario,
        &style,
        &iteration_note,
        &sd_params,
        &model,
        port,
    )
    .await
    {
        Ok(res) => {
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            if let Some(latest) = state.store.load_workshop(&id) {
                ws = latest;
            }
            let data_url = res.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let prompt = res.get("englishPrompt").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let elapsed = res.get("elapsedMs").and_then(|v| v.as_u64()).unwrap_or(0);
            let ver_id = uuid::Uuid::new_v4().to_string();
            if ws["steps"][4].get("prototypeGallery").and_then(|v| v.as_array()).is_none() {
                ws["steps"][4]["prototypeGallery"] = json!([]);
            }
            let next_ver = ws["steps"][4]["prototypeGallery"]
                .as_array()
                .map(|a| a.len() + 1)
                .unwrap_or(1);
            if let Some(arr) = ws["steps"][4]["prototypeGallery"].as_array_mut() {
                arr.push(json!({
                    "id": ver_id,
                    "version": next_ver,
                    "dataUrl": data_url,
                    "englishPrompt": prompt,
                    "scenario": scenario,
                    "style": style,
                    "note": iteration_note,
                    "elapsedMs": elapsed,
                    "createdAt": chrono::Utc::now().to_rfc3339()
                }));
            }
            ws["steps"][4]["prototypeScenario"] = json!(scenario);
            ws["steps"][4]["prototypeStyle"] = json!(style);
            ws["steps"][4]["prototypeImage"] = json!(p_type);
            ws["steps"][4]["customPrototypeImage"] = json!(data_url);
            ws["steps"][4]["selectedPrototypeId"] = json!(ver_id);
            ws["steps"][4]["generatedPrompt"] = json!(prompt);
            if ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").is_empty() && !idea.is_empty() {
                ws["steps"][4]["fields"]["原型用途"] = json!(format!("验证「{idea}」核心交互与体验"));
            }
            if ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                let desc_auto = if !iteration_note.is_empty() {
                    format!("FLUX.2 Klein 4B 生成原型 V{next_ver}（{scenario} / {style}）：{iteration_note}")
                } else {
                    format!("FLUX.2 Klein 4B 生成原型 V{next_ver}（场景：{scenario} · 风格：{style}）")
                };
                ws["steps"][4]["fields"]["展示图说明"] = json!(desc_auto);
            }
            ws["steps"][4]["canConfirm"] = json!(true);
            if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                let user_label = if !iteration_note.is_empty() {
                    format!("🎨 FLUX.2 迭代原型 V{next_ver}：{iteration_note}")
                } else {
                    format!("🎨 使用本地 FLUX.2 Klein 4B 生成原型 V{next_ver}（{scenario} · {style}）")
                };
                notes.push(json!({
                    "value": user_label,
                    "reply": format!("已由本机 FLUX.2 Klein 4B 生成原型 V{next_ver}（耗时 {:.1} 秒），右侧原型展示板（5-1）已自动更新！你可以在下方继续发消息微调画面（如改风格、加模块），或在版本画廊中选择最满意的一版作为最终产物。", elapsed as f64 / 1000.0),
                    "aiPowered": true,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
            if let Err(resp) = persist_workshop(&state.store, &mut ws) {
                return resp;
            }
            Json(json!({
                "workshop": ws,
                "dataUrl": res.get("dataUrl"),
                "englishPrompt": res.get("englishPrompt"),
                "elapsedMs": elapsed,
                "version": next_ver,
                "model": res.get("model"),
                "params": res.get("params")
            }))
            .into_response()
        }
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
    }
}

fn trim_chars(s: &str, max_chars: usize) -> String {
    let clean = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let count = clean.chars().count();
    if count <= max_chars {
        clean
    } else {
        format!("{}…", clean.chars().take(max_chars).collect::<String>())
    }
}

fn default_storyboard_frames(ws: &Value, count: usize) -> Vec<Value> {
    let is_en = workflow::ws_is_en(ws);
    let target_count = count.clamp(3, 12);
    let who = ws
        .pointer("/steps/2/personaDetails/姓名")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/0/fields/目标用户").and_then(|v| v.as_str()))
        .unwrap_or(if is_en { "the protagonist" } else { "主人公" })
        .trim();
    let scene = ws
        .pointer("/steps/0/fields/具体场景")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/2/fields/具体场景").and_then(|v| v.as_str()))
        .unwrap_or(if is_en { "daily work and community setting" } else { "日常社区与生活场景" })
        .trim();
    let pain = ws
        .pointer("/steps/1/fields/发现")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/0/fields/遇到的问题").and_then(|v| v.as_str()))
        .unwrap_or(if is_en { "core friction between real constraints and user needs" } else { "现实环境与需求之间的核心阻碍" })
        .trim();
    let idea = ws
        .pointer("/steps/3/fields/一句话点子")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()))
        .unwrap_or(if is_en { "the selected solution" } else { "创新解决方案" })
        .trim();
    let outcome = ws
        .pointer("/steps/2/fields/期望结果")
        .and_then(|v| v.as_str())
        .unwrap_or(if is_en { "a calmer, more confident everyday workflow" } else { "更加从容、有尊严且充满活力的日常生活" })
        .trim();

    if is_en {
        let who_s = trim_chars(who, 36);
        let scene_s = trim_chars(scene, 56);
        let pain_s = trim_chars(pain, 72);
        let idea_s = trim_chars(idea, 64);
        let outcome_s = trim_chars(outcome, 64);
        let templates_en: Vec<(&str, String)> = if target_count <= 6 {
            vec![
                ("Story Context", format!("In {scene_s}, {who_s} begins the day aiming for a smooth, dependable routine.")),
                ("Trigger Event", format!("An unexpected shift disrupts the flow, forcing {who_s} to confront \"{pain_s}\" firsthand.")),
                ("Rising Conflict", format!("{who_s} tries existing workarounds, but repeated friction and uncertainty build frustration.")),
                ("Climax & Insight", format!("At peak pressure, {who_s} faces a critical choice and recognizes the real underlying need.")),
                ("Action & Turning Point", format!("{who_s} puts \"{idea_s}\" into action, resolving the bottleneck step by step.")),
                ("Outcome & Closure", format!("With the obstacle cleared, {who_s} experiences {outcome_s} in a warm return to the opening setting.")),
            ]
        } else {
            vec![
                ("Character & Setting", format!("Establish the world: inside {scene_s}, showing {who_s}'s authentic environment and daily rhythm.")),
                ("Needs & Goals", format!("Through concrete everyday details, reveal {who_s}'s desire for {outcome_s}.")),
                ("Problem Emerges", format!("A concrete trigger exposes the sharp gap between \"{pain_s}\" and user expectations.")),
                ("Trial & Setback", format!("{who_s} attempts familiar workarounds, only to hit compounding obstacles and delays.")),
                ("Climax & Crisis", format!("Tension peaks as {who_s} stands at a frustrating crossroads between giving up and finding a new way.")),
                ("Key Insight", format!("Pausing to reflect, {who_s} realizes what is truly missing is clear, human-centered support.")),
                ("Solution in Action", format!("{who_s} engages \"{idea_s}\", taking the first confident step with clear cues and teamwork.")),
                ("Visible Change", format!("The new concept delivers immediate relief, transforming the experience for {who_s} and peers.")),
                ("Growth & Future", format!("{who_s} regains calm and agency, enjoying {outcome_s} in resonance with the opening scene.")),
                ("Extended Scenario", format!("In a neighboring daily situation, {who_s} naturally reuses \"{idea_s}\" with effortless flow.")),
                ("Peer Co-Creation", format!("{who_s} shares tips and fine-tunes details with teammates, spreading the benefit.")),
                ("Lasting Impact", format!("\"{idea_s}\" becomes a trusted everyday habit creating durable value for the community.")),
            ]
        };
        let shots_en = [
            "Wide establishing shot showing architecture and authentic spatial props",
            "Medium-wide shot framing environment, key objects, and character gestures",
            "Medium scene shot with foreground obstacle and clear spatial depth",
            "Wide dramatic composition showing full-body posture and environmental tension",
            "Medium-wide interaction shot capturing hands-on use of the new solution in context",
            "Warm wide two-shot showing the improved setting and relaxed human connection",
        ];
        return templates_en
            .into_iter()
            .take(target_count)
            .enumerate()
            .map(|(i, (title, desc))| {
                let num = format!("{:02}", i + 1);
                let shot = shots_en[i % shots_en.len()];
                json!({
                    "index": i,
                    "title": format!("{num} · {title}"),
                    "desc": desc,
                    "imagePrompt": format!("{shot}, set in {scene_s}, showing {who_s} interacting with props for \"{idea_s}\", clean minimalist black ink line art on white paper, generous whitespace, no text or speech bubbles")
                })
            })
            .collect();
    }

    let who_s = trim_chars(who, 14);
    let scene_s = trim_chars(scene, 24);
    let pain_s = trim_chars(pain, 32);
    let idea_s = trim_chars(idea, 28);
    let outcome_s = trim_chars(outcome, 28);

    // Dramatic pyramid structure: 6-step mode vs 9-step mode (adaptive for 3-12)
    let templates: Vec<(&str, String)> = if target_count <= 6 {
        vec![
            ("故事背景", format!("在{scene_s}中，{who_s}怀着对美好日常的期待，开始新的一天。")),
            ("触发事件", format!("突发情境打破原有平静，{who_s}直面「{pain_s}」带来的现实困扰。")),
            ("冲突升级", format!("{who_s}尝试沿用旧方式应对，却屡屡受阻，挫败与无力感不断升级。")),
            ("高潮与危机", format!("矛盾到达顶点，{who_s}陷入关键抉择，也由此看清问题背后的真实需求。")),
            ("行动与转折", format!("{who_s}主动体验「{idea_s}」，通过具体行动一步步化解核心难题。")),
            ("结局与升华", format!("问题迎刃而解，{who_s}收获{outcome_s}，与开篇形成温暖前后呼应。")),
        ]
    } else {
        vec![
            ("人物与环境", format!("建立故事世界：在{scene_s}中，展现{who_s}的真实日常状态与空间氛围。")),
            ("需求与目标", format!("通过具体生活细节，呈现{who_s}内心渴望实现{outcome_s}的真实愿望。")),
            ("问题出现", format!("一次具体触发事件打破平衡，暴露出「{pain_s}」与期待之间的巨大落差。")),
            ("尝试与失败", format!("{who_s}试图用现有办法自行克服，但障碍接踵而至，阻力越来越大。")),
            ("高潮与危机", format!("困境升至最高点，{who_s}遭遇明显挫折与焦虑，站在放弃或改变的十字路口。")),
            ("关键洞察", format!("在停顿与交流中，{who_s}意识到真正缺少的并非忍耐，而是更贴合需求的支撑。")),
            ("解决方案与行动", format!("{who_s}开始使用「{idea_s}」，在清晰互动与同伴协作中迈出改变第一步。")),
            ("结果与改变", format!("新方案发挥真实作用，{who_s}与身边人的体验发生直观而温暖的正向转变。")),
            ("成长与未来", format!("{who_s}重拾从容与自信，享受{outcome_s}，与开篇场景形成动人呼应。")),
            ("延伸场景", format!("在新的社区日常情境中，{who_s}自然复用「{idea_s}」，体验稳定流畅。")),
            ("邻里共创", format!("{who_s}与同伴分享心得并共同微调细节，让好体验在社区持续扩散。")),
            ("长期价值", format!("「{idea_s}」沉淀为可复制的温暖习惯，为更多人带来长久改变。")),
        ]
    };

    let shots_zh = [
        "远景建立镜头，完整展现建筑空间与真实环境陈设",
        "中全景镜头，清晰呈现周围环境、关键物品与人物半身动作",
        "过肩中全景镜头，前景是遭遇阻碍的现场物体，背景交代空间纵深",
        "广角戏剧镜头，展现人物全身处境、环境光影反差与空间压迫感",
        "中全景互动镜头，清晰拍出人物使用新方案时的动作与周边场景细节",
        "温暖全景双人镜头，展现焕新后的真实环境与人与人之间的微笑互动",
    ];
    templates
        .into_iter()
        .take(target_count)
        .enumerate()
        .map(|(i, (title, desc))| {
            let num = format!("{:02}", i + 1);
            let shot = shots_zh[i % shots_zh.len()];
            json!({
                "index": i,
                "title": format!("{num} · {title}"),
                "desc": desc,
                "imagePrompt": format!("{shot}，真实地点在{scene_s}，画面中可见{who_s}的全身或半身动态与「{idea_s}」相关现场道具，自然环境光影，丰富背景层次，禁止大头照或画面文字")
            })
        })
        .collect()
}

fn collect_step_iteration_context(ws: &Value, idx: usize, feedback: &str) -> String {
    let mut parts: Vec<String> = Vec::new();
    let fb = feedback.trim();
    if !fb.is_empty() {
        parts.push(format!("【本次补充的新想法/调整要求】{fb}"));
    }
    if let Some(notes) = ws.pointer(&format!("/steps/{idx}/notes")).and_then(|v| v.as_array()) {
        let recent_user: Vec<String> = notes
            .iter()
            .rev()
            .filter_map(|n| n.get("value").and_then(|v| v.as_str()).map(|s| s.trim().to_string()))
            .filter(|s| {
                !s.is_empty()
                    && !s.starts_with("重新生成")
                    && !s.starts_with("🔄")
                    && !s.starts_with("📷")
                    && !s.starts_with("🔍")
            })
            .take(6)
            .collect();
        if !recent_user.is_empty() {
            let mut rev = recent_user;
            rev.reverse();
            parts.push(format!("【本步最近提交的消息上下文】\n{}", rev.join("\n")));
        }
    }
    if let Some(tx) = ws.pointer(&format!("/steps/{idx}/liveTranscript")).and_then(|v| v.as_str()) {
        let trimmed = tx.trim();
        if !trimmed.is_empty() {
            let snippet: String = trimmed.chars().rev().take(400).collect::<Vec<_>>().into_iter().rev().collect();
            parts.push(format!("【小组语音讨论摘录】{snippet}"));
        }
    }
    parts.join("\n")
}

async fn generate_storyboard_frames_llm(
    ws: &Value,
    count: usize,
    extra_context: &str,
    model: &str,
    port: u16,
) -> (String, Vec<Value>) {
    let target_count = count.clamp(3, 12);
    let fallback = default_storyboard_frames(ws, target_count);
    if model.trim().is_empty() {
        return (String::new(), fallback);
    }

    // Gather comprehensive workshop context across Steps 01-05 (inferring missing fields naturally)
    let theme = ws.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
    let audience = ws.pointer("/steps/0/fields/目标用户").and_then(|v| v.as_str()).unwrap_or("").trim();
    let scenario = ws
        .pointer("/steps/0/fields/具体场景")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/2/fields/具体场景").and_then(|v| v.as_str()))
        .unwrap_or("")
        .trim();
    let persona_name = ws.pointer("/steps/2/personaDetails/姓名").and_then(|v| v.as_str()).unwrap_or("").trim();
    let persona_age = ws.pointer("/steps/2/personaDetails/年龄").and_then(|v| v.as_str()).unwrap_or("").trim();
    let persona_job = ws.pointer("/steps/2/personaDetails/职位").and_then(|v| v.as_str()).unwrap_or("").trim();
    let persona_summary = format!(
        "{}{}{}",
        persona_name,
        if persona_age.is_empty() { String::new() } else { format!("，{persona_age}") },
        if persona_job.is_empty() { String::new() } else { format!("，{persona_job}") }
    );
    let user_needs = ws.pointer("/steps/2/fields/核心需求").and_then(|v| v.as_str()).unwrap_or("").trim();
    let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").trim();
    let pain = ws
        .pointer("/steps/1/fields/发现")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/0/fields/遇到的问题").and_then(|v| v.as_str()))
        .unwrap_or("")
        .trim();
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").trim();
    let usage = ws.pointer("/steps/3/fields/使用过程").and_then(|v| v.as_str()).unwrap_or("").trim();
    let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").trim();
    let expected_outcome = ws.pointer("/steps/2/fields/期望结果").and_then(|v| v.as_str()).unwrap_or("").trim();
    let raw_style = ws.pointer("/steps/4/prototypeStyle").and_then(|v| v.as_str()).unwrap_or("illustration").trim();
    let visual_style = match raw_style {
        "photorealistic" => "电影感真实场景摄影风格（24mm/35mm 电影广角镜头，完整展现建筑/房间/街道等真实空间纵深、自然光影与人物动作互动，绝非大头照）",
        _ => "设计思维工作坊手绘铅笔概念草图风格（温暖米白纹理素描本纸面、单色石墨铅笔表达性笔触与排线阴影、简笔人物与真实环境构图、手绘交互箭头与充足留白，低保真概念手稿，绝非写实照片或大头照）",
    };

    let structure_guide = if target_count == 6 {
        "严格采用【6 步戏剧金字塔结构】：\n\
        01 · 故事背景（远景/全景：交代主人公所处的真实生活或工作环境、日常目标与潜在需求）\n\
        02 · 触发事件（中全景：具体事件打破平衡，展现环境中的变化与主人公面临的核心问题）\n\
        03 · 冲突升级（过肩/中景：主人公在现场尝试现有办法却遇阻，展现周围环境阻碍与焦虑情绪）\n\
        04 · 高潮与危机（广角戏剧镜头：困境达到顶点，展现人物全身处境与环境压迫感，产生关键洞察）\n\
        05 · 行动与转折（中全景互动镜头：主人公启用新方案，在真实场景中展开具体操作或与他人协作）\n\
        06 · 结局与升华（温暖全景：展示问题解决后的焕新场景、人与人之间的温暖互动与开篇呼应）"
    } else if target_count == 9 {
        "严格采用【9 步戏剧金字塔结构】：\n\
        01 · 人物与环境（远景/全景建立故事世界与主人公生活空间）\n\
        02 · 需求与目标（中全景展示主人公具体行为与真实目标）\n\
        03 · 问题出现（中景触发事件揭示现实与期待落差）\n\
        04 · 尝试与失败（中全景展现尝试旧办法遇阻的过程）\n\
        05 · 高潮与危机（广角镜头表现最大挫折与艰难处境）\n\
        06 · 关键洞察（中景展现关键观察或启发，重新理解问题）\n\
        07 · 解决方案与行动（中全景展示在现场使用新方案及与他人协作）\n\
        08 · 结果与改变（全景呈现新方案带来的具体结果与环境变化）\n\
        09 · 成长与未来（温暖远景/全景展现长期价值并与开头呼应）"
    } else {
        "采用完整【戏剧金字塔结构】（开篇人物与环境 → 触发冲突 → 尝试遇阻 → 高潮危机与洞察 → 新方案行动转折 → 解决改变与开篇呼应），按目标场景数自然分配每一幕，并全程以全景/中全景场景镜头为主。"
    };

    let extra_block = if extra_context.trim().is_empty() {
        String::new()
    } else {
        format!("\n- additional_context（用户最新补充想法，请务必融入故事）：{}\n", extra_context.trim())
    };

    let schema = json!({
        "type": "object",
        "required": ["visualBible", "frames"],
        "additionalProperties": false,
        "properties": {
            "visualBible": { "type": "string" },
            "frames": {
                "type": "array",
                "items": {
                    "type": "object",
                    "required": ["title", "desc", "imagePrompt"],
                    "additionalProperties": false,
                    "properties": {
                        "title": { "type": "string" },
                        "desc": { "type": "string" },
                        "imagePrompt": { "type": "string" }
                    }
                }
            }
        }
    });

    let is_en = workflow::ws_is_en(ws);
    let (sys_prompt, prompt) = if is_en {
        let visual_style_en = match raw_style {
            "photorealistic" => "cinematic wide-angle live-action photography (24mm/35mm lens, authentic spatial depth, natural lighting, character interaction, never a close-up headshot)",
            _ => "Design Thinking minimalist pencil/ink concept storyboard sketch on clean white paper (single-scene composition, expressive black linework, clear props and human posture, generous whitespace, no text)",
        };
        let extra_en = if extra_context.trim().is_empty() {
            String::new()
        } else {
            format!("\n- additional_context (incorporate these latest team requests): {}\n", extra_context.trim())
        };
        (
            "You are a professional screenplay writer and Design Thinking storyboard director. Output strict JSON matching the schema in natural English.",
            format!(
                "Create a cohesive {target_count}-frame protagonist-perspective storyboard in English following the dramatic pyramid arc (opening setting -> trigger -> rising friction -> climax & insight -> solution in action -> outcome & closure) based on these workshop inputs:\n\
                - story_theme: {theme}\n\
                - step_count: {target_count}\n\
                - target_audience: {audience}\n\
                - user_persona: {persona_summary}\n\
                - scenario: {scenario}\n\
                - user_needs: {user_needs}\n\
                - design_challenge (HMW): {hmw}\n\
                - pain_points: {pain}\n\
                - solution: {idea}; usage: {usage}; purpose: {purpose}\n\
                - expected_outcome: {expected_outcome}\n\
                - visual_style: {visual_style_en}{extra_en}\n\n\
                Strict output rules:\n\
                1. `visualBible` (25-45 words): lock protagonist appearance, recurring setting, and unified art style.\n\
                2. `frames` length MUST equal {target_count}:\n\
                   - `title`: format strictly as \"01 · Short Scene Title\" (3-6 words).\n\
                   - `desc`: 1-2 vivid English sentences (22-45 words) describing the protagonist's concrete action, environment, and emotional shift without repeating the title prefix.\n\
                   - `imagePrompt`: concise single-shot English visual description (18-35 words) specifying protagonist, one clear full/half-body action, and 1-2 key physical props in the setting (no text, no speech bubbles, no multi-panel grids)."
            ),
        )
    } else {
        (
            "你是专业电影编剧与视觉故事板导演。严格输出符合 JSON Schema 的中文结果，确保 desc 以主人公视角生动叙事、imagePrompt 专注广角/全景真实场景画面且不重复文案。",
            format!(
                "你是一位专业电影编剧、戏剧叙事专家与视觉故事板分镜导演。\n\
                请根据以下设计思维工作坊输入（缺失字段请基于已有信息合理推理补全，不得将虚构情节表述为已验证真实测试事实），生成恰好 {target_count} 格以主人公视角展开、有细腻情绪与真实场景画面的连贯故事板。\n\n\
                【输入参数】\n\
                - story_theme：{theme}\n\
                - step_count：{target_count}\n\
                - target_audience：{audience}\n\
                - user_persona：{persona_summary}\n\
                - scenario：{scenario}\n\
                - user_needs：{user_needs}\n\
                - design_challenge（HMW）：{hmw}\n\
                - pain_points：{pain}\n\
                - solution：{idea}；使用过程：{usage}；原型用途：{purpose}\n\
                - expected_outcome：{expected_outcome}\n\
                - visual_style：{visual_style}\n\
                - image_aspect_ratio：16:9{extra_block}\n\n\
                【叙事结构要求】\n\
                {structure_guide}\n\n\
                【严格输出规范】\n\
                1. visualBible（35-60字）：简洁锁定主人公（姓名/身份、年龄、发型与服装颜色）、核心地点环境（如老旧小区楼道与客厅、高校图书馆、社区医院大厅等）与统一艺术风格。\n\
                2. frames 长度必须严格等于 {target_count}：\n\
                   - title：格式严格为「01 · 简短画面标题」（如「01 · 暮色空巷」，4-8个字，不要写成「01 · 故事背景：xxx」）。\n\
                   - desc：以主人公的亲历视角讲述这一幕的真实故事（45-80 个中文字），写清楚主人公此刻身处什么具体环境、做了什么动作、心里有什么感受、如何承上启下；绝对禁止以「01 · 」「故事背景：」等序号或标题开头！\n\
                   - imagePrompt：专门用于 AI 简化钢笔画的**单镜头画面描述**（25-45 个中文字，严禁复制照抄 title 或 desc！）。必须只写清：①统一的主人公（全程保持同一性别与身份，绝不中途换人）+ ②1 个自然符合常识的全身/半身动作（例如「扶着墙面扶手站稳」而非「站在凳子上」）+ ③1-2 个最核心的物理道具与极简地点轮廓。严禁出现「屏幕大字」「汉字」「语音气泡」「图标」「暖色调/彩色」「阴影排线」「多格分镜」或「过肩双人镜头」，保持单场景、白底纯黑简化钢笔线稿与大面积留白。"
            ),
        )
    };

    if let Ok(res) = ollama::generate_json(
        model,
        port,
        sys_prompt,
        &prompt,
        schema,
        0.55,
        2400,
    )
    .await
    {
        let visual_bible = res
            .get("visualBible")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if let Some(arr) = res.get("frames").and_then(|v| v.as_array()) {
            if !arr.is_empty() {
                let mut out = Vec::with_capacity(target_count);
                for i in 0..target_count {
                    let num = format!("{:02}", i + 1);
                    if let Some(item) = arr.get(i) {
                        let raw_title = item.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let desc = item.get("desc").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let img_p = item.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let title = if raw_title.is_empty() {
                            fallback[i]["title"].as_str().unwrap_or(&num).to_string()
                        } else if raw_title.starts_with(&num) {
                            raw_title.to_string()
                        } else {
                            format!("{num} · {raw_title}")
                        };
                        let mut clean_desc = desc.to_string();
                        // Strip duplicated title, step number, or stage-name prefix (e.g. "01 · 故事背景：" or "故事背景：")
                        let bare_title = title
                            .trim_start_matches(|c: char| c.is_ascii_digit() || c == '·' || c == '.' || c == '、' || c == '-' || c == ' ')
                            .trim();
                        let stage_part = bare_title
                            .split(|c| matches!(c, '：' | ':' | '—' | '-'))
                            .next()
                            .unwrap_or("")
                            .trim();
                        let stage_keywords = [
                            "故事背景", "触发事件", "冲突升级", "高潮与危机", "行动与转折", "结局与升华",
                            "人物与环境", "需求与目标", "问题出现", "尝试与失败", "关键洞察", "解决方案与行动",
                            "结果与改变", "成长与未来",
                        ];
                        // First strip leading number like "01 · " if followed by title/stage
                        let trimmed_num_prefix = if clean_desc.starts_with(&num) {
                            let rest = clean_desc[num.len()..]
                                .trim_start_matches(|c: char| matches!(c, ' ' | '·' | '.' | '、' | '-' | '—' | ':' | '：'));
                            Some(rest.to_string())
                        } else {
                            None
                        };
                        if let Some(rest) = trimmed_num_prefix {
                            clean_desc = rest;
                        }
                        let mut prefixes: Vec<&str> = vec![title.as_str(), raw_title, bare_title, stage_part];
                        prefixes.extend_from_slice(&stage_keywords);
                        for prefix in prefixes {
                            if !prefix.is_empty() && clean_desc.starts_with(prefix) {
                                let after = &clean_desc[prefix.len()..];
                                let has_sep = after.starts_with(|c: char| matches!(c, ' ' | ':' | '：' | '-' | '—' | '·' | '.' | '、' | ',' | '，'));
                                if has_sep || prefix == title.as_str() || prefix == bare_title {
                                    clean_desc = after
                                        .trim_start_matches(|c: char| matches!(c, ' ' | ':' | '：' | '-' | '—' | '·' | '.' | '、' | ',' | '，'))
                                        .trim()
                                        .to_string();
                                }
                            }
                        }
                        let final_desc = if clean_desc.is_empty() {
                            fallback[i]["desc"].as_str().unwrap_or("").to_string()
                        } else {
                            trim_chars(&clean_desc, 120)
                        };
                        // Ensure imagePrompt does not repeat title or desc verbatim
                        let mut clean_prompt = img_p.to_string();
                        for dup in [title.as_str(), raw_title] {
                            if !dup.is_empty() && clean_prompt.starts_with(dup) {
                                clean_prompt = clean_prompt[dup.len()..]
                                    .trim_start_matches(|c: char| matches!(c, ' ' | ':' | '：' | '-' | '—' | '·' | '.' | '、' | ',' | '，'))
                                    .trim()
                                    .to_string();
                            }
                        }
                        let final_prompt = if clean_prompt.is_empty() {
                            fallback[i]["imagePrompt"].as_str().unwrap_or("").to_string()
                        } else {
                            clean_prompt
                        };
                        out.push(json!({
                            "index": i,
                            "title": title,
                            "desc": final_desc,
                            "imagePrompt": final_prompt
                        }));
                    } else {
                        out.push(fallback[i].clone());
                    }
                }
                return (visual_bible, out);
            }
        }
    }
    (String::new(), fallback)
}

fn upsert_storyboard_gallery_entry(ws: &mut Value, create_new: bool, title_override: Option<&str>) {
    let frames = ws
        .pointer("/steps/4/storyboardFrames")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if frames.is_empty() {
        return;
    }
    let style = ws
        .pointer("/steps/4/prototypeStyle")
        .and_then(|v| v.as_str())
        .unwrap_or("illustration")
        .to_string();
    let anchor = ws
        .pointer("/steps/4/storyboardAnchor")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let idea = ws
        .pointer("/steps/3/fields/一句话点子")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if ws["steps"][4].get("storyboardGallery").and_then(|v| v.as_array()).is_none() {
        ws["steps"][4]["storyboardGallery"] = json!([]);
    }
    let active_id = ws
        .pointer("/steps/4/activeStoryboardId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    if !create_new && !active_id.is_empty() {
        if let Some(arr) = ws["steps"][4]["storyboardGallery"].as_array_mut() {
            if let Some(item) = arr.iter_mut().find(|v| v.get("id").and_then(|s| s.as_str()) == Some(active_id.as_str())) {
                item["frames"] = json!(frames);
                item["style"] = json!(style);
                if !anchor.is_empty() {
                    item["anchor"] = json!(anchor);
                }
                return;
            }
        }
    }

    let next_ver = ws["steps"][4]["storyboardGallery"]
        .as_array()
        .map(|a| a.iter().filter_map(|v| v.get("version").and_then(|n| n.as_u64())).max().unwrap_or(0) + 1)
        .unwrap_or(1);
    let new_id = format!("sb-v{}-{}", next_ver, chrono::Utc::now().timestamp_millis());
    let is_en = workflow::ws_is_en(ws);
    let title = title_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if is_en {
                if !idea.is_empty() {
                    format!("Storyboard V{next_ver} · {}", idea.chars().take(32).collect::<String>())
                } else {
                    format!("Storyboard V{next_ver} ({} frames)", frames.len())
                }
            } else if !idea.is_empty() {
                format!("故事板 V{next_ver} · {}", idea.chars().take(24).collect::<String>())
            } else {
                format!("故事板 V{next_ver}（{} 格）", frames.len())
            }
        });
    if let Some(arr) = ws["steps"][4]["storyboardGallery"].as_array_mut() {
        arr.push(json!({
            "id": new_id,
            "version": next_ver,
            "title": title,
            "style": style,
            "anchor": anchor,
            "frames": frames,
            "createdAt": chrono::Utc::now().to_rfc3339()
        }));
    }
    ws["steps"][4]["activeStoryboardId"] = json!(new_id);
}

fn upsert_ppt_gallery_entry(ws: &mut Value, create_new: bool) {
    let slides = ws
        .pointer("/steps/4/pptSlides")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if slides.is_empty() {
        return;
    }
    let style = ws
        .pointer("/steps/4/pptStyle")
        .and_then(|v| v.as_str())
        .unwrap_or("modern-deck")
        .to_string();
    let title = ws
        .pointer("/steps/4/pptTitle")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let subtitle = ws
        .pointer("/steps/4/pptSubtitle")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if ws["steps"][4].get("pptGallery").and_then(|v| v.as_array()).is_none() {
        ws["steps"][4]["pptGallery"] = json!([]);
    }
    let active_id = ws
        .pointer("/steps/4/activePptId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    if !create_new && !active_id.is_empty() {
        if let Some(arr) = ws["steps"][4]["pptGallery"].as_array_mut() {
            if let Some(item) = arr.iter_mut().find(|v| v.get("id").and_then(|s| s.as_str()) == Some(active_id.as_str())) {
                item["slides"] = json!(slides);
                item["style"] = json!(style);
                if !title.is_empty() {
                    item["title"] = json!(title);
                }
                item["subtitle"] = json!(subtitle);
                return;
            }
        }
    }

    let next_ver = ws["steps"][4]["pptGallery"]
        .as_array()
        .map(|a| a.iter().filter_map(|v| v.get("version").and_then(|n| n.as_u64())).max().unwrap_or(0) + 1)
        .unwrap_or(1);
    let new_id = format!("ppt-v{}-{}", next_ver, chrono::Utc::now().timestamp_millis());
    let deck_title = if !title.is_empty() {
        title
    } else if workflow::ws_is_en(ws) {
        format!("Project Pitch Deck V{next_ver}")
    } else {
        format!("项目提案 PPT V{next_ver}")
    };
    if let Some(arr) = ws["steps"][4]["pptGallery"].as_array_mut() {
        arr.push(json!({
            "id": new_id,
            "version": next_ver,
            "title": deck_title,
            "subtitle": subtitle,
            "style": style,
            "slides": slides,
            "createdAt": chrono::Utc::now().to_rfc3339()
        }));
    }
    ws["steps"][4]["activePptId"] = json!(new_id);
}

fn default_ppt_slides(ws: &Value, count: usize) -> (String, String, Vec<Value>) {
    let is_en = workflow::ws_is_en(ws);
    let target = count.clamp(4, 12);
    let theme = ws
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or(if is_en { "Design Thinking Concept" } else { "创新产品方案" })
        .trim();
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").trim();
    let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").trim();
    let persona = ws
        .pointer("/steps/2/personaDetails/姓名")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/0/fields/目标用户").and_then(|v| v.as_str()))
        .unwrap_or(if is_en { "Core Users" } else { "核心用户" })
        .trim();
    let pain = ws
        .pointer("/steps/1/fields/发现")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/0/fields/遇到的问题").and_then(|v| v.as_str()))
        .unwrap_or(if is_en {
            "Fragmented workflows and missing real-time guidance at critical moments"
        } else {
            "现有流程繁琐、信息割裂，缺乏及时可靠的协助"
        })
        .trim();

    if is_en {
        let deck_title = if !idea.is_empty() {
            idea.chars().take(56).collect::<String>()
        } else {
            format!("{theme} · Prototype Pitch Deck")
        };
        let deck_subtitle = if !hmw.is_empty() {
            hmw.to_string()
        } else {
            "Design Thinking Workshop · Concept Prototype Deck".to_string()
        };
        let base_en: Vec<(&str, Vec<String>, &str, &str, &str)> = vec![
            (
                "01 · Cover & Core Vision",
                vec![
                    format!("Core Concept: {}", if idea.is_empty() { theme } else { idea }),
                    format!("Target Audience: {persona} & high-frequency scenario users"),
                    "Design Goal: Reimagine critical user journeys with low friction and high trust".to_string(),
                ],
                "Open with a crisp one-sentence statement of our solution and the real human need it addresses.",
                "cover",
                "Modern minimalist keynote hero visual showing an innovative product concept inside a warm, bright real-world space, soft natural daylight, editorial illustration quality, no text",
            ),
            (
                "02 · User Pain Points & Insights",
                vec![
                    format!("Representative Persona: {persona}"),
                    format!("Core Friction: {}", pain.chars().take(96).collect::<String>()),
                    "Current Gap: Existing tools remain siloed and leave users uncertain at decisive moments".to_string(),
                ],
                "Ground the audience in first-hand observations and verbatim insights from our empathy interviews.",
                "problem",
                "Wide documentary scene of an everyday user hesitating before a fragmented workflow in a realistic environment, warm natural lighting, rich spatial context, no text",
            ),
            (
                "03 · Solution & Core Mechanism",
                vec![
                    format!("HMW Focus: {}", if hmw.is_empty() { "How might we make the critical experience effortless and reassuring?" } else { hmw }),
                    format!("Winning Concept: {}", if idea.is_empty() { "Coordinated human-centered smart assistant workflow" } else { idea }),
                    "Key Differentiator: Proactive clarity and shared confirmation instead of passive trial-and-error".to_string(),
                ],
                "Present the winning concept from ideation and explain why it outperforms current workarounds.",
                "solution",
                "Clean industrial and product design showcase presenting the prototype in an authentic workspace, soft studio daylight, generous negative space, no text",
            ),
            (
                "04 · End-to-End User Journey",
                vec![
                    "Step 1 Trigger: Enter naturally at the exact moment of need".to_string(),
                    "Step 2 Guidance: Receive clear visual/tactile cues that cut cognitive load".to_string(),
                    "Step 3 Closure: Complete the task confidently with traceable confirmation".to_string(),
                ],
                "Walk listeners through a 30-second real-world user flow highlighting speed, clarity, and reassurance.",
                "flow",
                "Medium-wide interaction shot of a user smoothly operating the new solution alongside a teammate in a bright modern space, natural sunlight, cinematic 16:9 framing, no text",
            ),
            (
                "05 · Expected Value & Impact",
                vec![
                    "User Value: Cuts hesitation time while boosting confidence and autonomy".to_string(),
                    "Scenario Fit: Accessible for first-time newcomers and efficient for daily operators".to_string(),
                    "Feasibility: Built on proven components ready for rapid field piloting".to_string(),
                ],
                "Highlight tangible user outcomes and broader community or organizational value.",
                "impact",
                "Vibrant panoramic community and workspace scene where people collaborate seamlessly with thoughtful technology, warm sunlight, editorial illustration aesthetic, no text",
            ),
            (
                "06 · Validation & Next-Sprint Plan",
                vec![
                    "Core Hypothesis: Verify whether entry cues and feedback feel immediately intuitive".to_string(),
                    "Field Testing: Run task walkthroughs with 3–5 target participants using the Feedback Grid".to_string(),
                    "Next Iteration: Prioritize top friction fixes for the next prototype revision".to_string(),
                ],
                "Close with our concrete testing plan and invite critique from reviewers and participants.",
                "closing",
                "Design thinking studio scene with teammates gathered around prototype boards and sticky notes planning the next iteration, bright daylight, no text",
            ),
        ];
        let mut slides = Vec::new();
        for i in 0..target {
            let (title, bullets, notes, layout, prompt): (String, Vec<String>, String, String, String) =
                if i < base_en.len() {
                    let b = &base_en[i];
                    (b.0.to_string(), b.1.clone(), b.2.to_string(), b.3.to_string(), b.4.to_string())
                } else {
                    let num = format!("{:02}", i + 1);
                    (
                        format!("{num} · Extended Scenarios & Refinement"),
                        vec![
                            "Extended Coverage: Support high-frequency edge cases and secondary roles".to_string(),
                            "Accessibility Polish: Strengthen error recovery and inclusive cues".to_string(),
                            "Workflow Integration: Connect cleanly with surrounding team processes".to_string(),
                        ],
                        "Outline how the concept scales across extended scenarios and future iterations.".to_string(),
                        "solution".to_string(),
                        "Panoramic modern product application scene under warm natural light, editorial illustration texture, no text".to_string(),
                    )
                };
            slides.push(json!({
                "index": i,
                "title": title,
                "bullets": bullets,
                "speakerNotes": notes,
                "layout": layout,
                "imagePrompt": prompt
            }));
        }
        return (deck_title, deck_subtitle, slides);
    }

    let deck_title = if !idea.is_empty() {
        idea.chars().take(28).collect::<String>()
    } else {
        format!("{theme} · 原型提案")
    };
    let deck_subtitle = if !hmw.is_empty() {
        hmw.to_string()
    } else {
        "设计思维工作坊 · 概念原型演示文稿".to_string()
    };

    let base: Vec<(&str, Vec<String>, &str, &str, &str)> = vec![
        (
            "01 · 方案封面与核心愿景",
            vec![
                format!("核心方案：{}", if idea.is_empty() { theme } else { idea }),
                format!("面向群体：{persona} 及同类高频场景用户"),
                "设计目标：以低门槛、高信任感的新体验重构关键旅程".to_string(),
            ],
            "开场用一句话点明我们的核心创新方案以及它要解决的真实人类需求。",
            "cover",
            "现代极简科技发布会主视觉，温暖明亮的真实生活空间中展现创新产品概念全景，柔和自然光，高级编辑插画质感，无文字",
        ),
        (
            "02 · 真实痛点与用户洞察",
            vec![
                format!("典型用户：{persona}"),
                format!("核心痛点：{}", pain.chars().take(48).collect::<String>()),
                "现状落差：传统工具停留在单点功能，未解决关键时刻的无助感".to_string(),
            ],
            "结合我们在共情访谈中收集的一线观察，还原用户最真实、最迫切的困境。",
            "problem",
            "真实生活场景广角镜头，一位普通用户在日常环境中面对繁琐流程显得困惑犹豫，温暖纪实摄影光线，场景细节丰富，无文字",
        ),
        (
            "03 · 创新方案与核心机制",
            vec![
                format!("HMW 聚焦：{}", if hmw.is_empty() { "如何让关键体验更简单、更有温度？" } else { hmw }),
                format!("核心解法：{}", if idea.is_empty() { "软硬协同的一站式智能陪伴方案" } else { idea }),
                "差异化亮点：化繁为简，在关键节点主动响应而非被动等待".to_string(),
            ],
            "介绍我们从头脑风暴收敛出的最优方案，重点讲清它为什么比现有办法更好。",
            "solution",
            "现代产品设计展示场景，桌面与空间中优雅呈现核心创新产品原型，干净柔和的工业设计摄影光线，留白构图，无文字",
        ),
        (
            "04 · 典型使用旅程与交互体验",
            vec![
                "第 1 步触发：用户在真实场景中一键唤醒或自然进入服务".to_string(),
                "第 2 步协同：系统提供清晰直观的反馈，降低理解与操作负担".to_string(),
                "第 3 步闭环：快速完成任务并形成持续可信赖的正向体验".to_string(),
            ],
            "带领听众走一遍典型用户的 30 秒真实使用流程，突出流畅度与情绪价值。",
            "flow",
            "中全景真实互动场景，用户在明亮舒适的室内或社区空间中轻松操作新产品并与同伴微笑交流，自然日光，电影感广角，无文字",
        ),
        (
            "05 · 核心价值与预期成效",
            vec![
                "用户价值：显著缩短操作耗时，减少焦虑并提升掌控感".to_string(),
                "场景适配：兼顾首次使用的新手与高频使用的核心人群".to_string(),
                "落地可行性：依托现有成熟技术，可快速进入小范围试点".to_string(),
            ],
            "用清晰可感知的改变说明方案对用户与社会带来的长期价值。",
            "impact",
            "充满生机与希望的现代社区与生活空间全景，人们和谐高效地享受科技带来的便利，温暖阳光，高级杂志插画风，无文字",
        ),
        (
            "06 · 下一步测试与迭代计划",
            vec![
                "验证假设：核心交互入口是否足够直观、反馈是否令人安心".to_string(),
                "用户测试：邀请 3–5 位目标用户进行真实任务走查与反馈收集".to_string(),
                "快速迭代：基于测试反馈网格优化细节，准备下一轮原型".to_string(),
            ],
            "明确下一步用户测试的关键问题，邀请评审与用户提出宝贵建议。",
            "closing",
            "创意设计工作室场景，团队成员围绕原型展示板和便利贴热烈讨论迭代方案，明亮自然光，现代设计思维氛围，无文字",
        ),
    ];

    let mut slides = Vec::new();
    for i in 0..target {
        let (title, bullets, notes, layout, prompt): (String, Vec<String>, String, String, String) = if i < base.len() {
            let b = &base[i];
            (b.0.to_string(), b.1.clone(), b.2.to_string(), b.3.to_string(), b.4.to_string())
        } else {
            let num = format!("{:02}", i + 1);
            (
                format!("{num} · 扩展场景与深化设计"),
                vec![
                    "延伸应用：覆盖更多高频子场景与边缘需求".to_string(),
                    "体验打磨：针对特殊人群增强无障碍与容错设计".to_string(),
                    "生态协同：与现有服务流程自然衔接".to_string(),
                ],
                "补充方案在扩展场景下的延展潜力与细节打磨方向。".to_string(),
                "solution".to_string(),
                "现代创新设计场景全景，温暖自然光下展示多元化的产品应用环境，高级编辑插画质感，无文字".to_string(),
            )
        };
        slides.push(json!({
            "index": i,
            "title": title,
            "bullets": bullets,
            "speakerNotes": notes,
            "layout": layout,
            "imagePrompt": prompt
        }));
    }
    (deck_title, deck_subtitle, slides)
}

pub(crate) async fn generate_ppt_slides_llm(
    ws: &Value,
    count: usize,
    extra_context: &str,
    style: &str,
    model: &str,
    port: u16,
) -> (String, String, Vec<Value>) {
    let target_count = count.clamp(4, 12);
    let fallback = default_ppt_slides(ws, target_count);
    if model.trim().is_empty()
        || (cloud_llm::active_context().is_none()
            && isolation_guard::ensure_isolated_ollama_port_allowed(port).is_err())
    {
        return fallback;
    }

    let theme = ws.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
    let audience = ws.pointer("/steps/0/fields/目标用户").and_then(|v| v.as_str()).unwrap_or("").trim();
    let scenario = ws
        .pointer("/steps/0/fields/具体场景")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/2/fields/具体场景").and_then(|v| v.as_str()))
        .unwrap_or("")
        .trim();
    let persona_name = ws.pointer("/steps/2/personaDetails/姓名").and_then(|v| v.as_str()).unwrap_or("").trim();
    let user_needs = ws.pointer("/steps/2/fields/核心需求").and_then(|v| v.as_str()).unwrap_or("").trim();
    let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").trim();
    let pain = ws
        .pointer("/steps/1/fields/发现")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/0/fields/遇到的问题").and_then(|v| v.as_str()))
        .unwrap_or("")
        .trim();
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").trim();
    let usage = ws.pointer("/steps/3/fields/使用过程").and_then(|v| v.as_str()).unwrap_or("").trim();
    let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").trim();

    let style_desc = match style {
        "editorial-warm" => "温暖人文手绘插画风（水彩/水粉绘本编辑插画、16:9 横幅宽景构图、干净留白、温暖自然光、画面中不要出现任何文字或字母）",
        _ => "现代商务科技发布会主视觉风（极简高级概念摄影/3D产品场景渲染、16:9 横幅宽景构图、明亮自然光影、构图大气留白、画面中不要出现任何文字或字母）",
    };

    let extra_block = if extra_context.trim().is_empty() {
        String::new()
    } else {
        format!("\n- 用户最新补充要求（请务必体现到 PPT 大纲与每页内容中）：{}\n", extra_context.trim())
    };

    let schema = json!({
        "type": "object",
        "required": ["deckTitle", "deckSubtitle", "slides"],
        "additionalProperties": false,
        "properties": {
            "deckTitle": { "type": "string" },
            "deckSubtitle": { "type": "string" },
            "slides": {
                "type": "array",
                "items": {
                    "type": "object",
                    "required": ["title", "bullets", "speakerNotes", "layout", "imagePrompt"],
                    "additionalProperties": false,
                    "properties": {
                        "title": { "type": "string" },
                        "bullets": {
                            "type": "array",
                            "items": { "type": "string" }
                        },
                        "speakerNotes": { "type": "string" },
                        "layout": { "type": "string" },
                        "imagePrompt": { "type": "string" }
                    }
                }
            }
        }
    });

    let is_en = workflow::ws_is_en(ws);
    let (sys_prompt, prompt) = if is_en {
        let style_en = match style {
            "editorial-warm" => "warm human-centered editorial illustration (watercolor/gouache picture-book aesthetic, 16:9 widescreen composition, clean negative space, warm daylight, strictly no text or letters)",
            _ => "modern keynote product launch visual (clean high-craft concept photography / 3D scene rendering, 16:9 widescreen framing, natural lighting, generous whitespace, strictly no text or letters)",
        };
        let extra_en = if extra_context.trim().is_empty() {
            String::new()
        } else {
            format!("\n- Latest team requests (incorporate into the outline and slides): {}\n", extra_context.trim())
        };
        (
            "You are a Design Thinking advisor and Keynote/PPT strategist. Output strict JSON matching the schema in natural English.",
            format!(
                "Generate a cohesive {target_count}-slide Design Thinking prototype pitch deck in English based on this workshop context:\n\
                - Theme: {theme}\n\
                - Target Users: {audience} (Persona: {persona_name})\n\
                - Specific Context: {scenario}\n\
                - Core Pain Points: {pain}\n\
                - User Needs: {user_needs}\n\
                - HMW Challenge: {hmw}\n\
                - Selected Concept: {idea}\n\
                - User Flow: {usage}\n\
                - Prototype Purpose: {purpose}\n\
                - Visual Style: {style_en}{extra_en}\n\
                Requirements:\n\
                1. `slides` must contain exactly {target_count} slides progressing logically (Cover & Vision -> User Pain & Insights -> Core Solution -> User Journey -> Impact & Value -> Testing & Next Steps).\n\
                2. Each `title` uses \"01 · Crisp Point-of-View Heading\" (4-9 words).\n\
                3. `bullets`: 3-4 specific, concrete English bullets (8-20 words each).\n\
                4. `speakerNotes`: 1-2 natural spoken sentences (20-45 words).\n\
                5. `layout`: one of cover / problem / solution / flow / impact / closing.\n\
                6. `imagePrompt`: 16:9 English visual scene description (25-50 words) matching the visual style with zero text or watermarks."
            ),
        )
    } else {
        (
            "你是专业设计思维与演示文稿策划专家，严格输出符合 JSON Schema 的中文内容。",
            format!(
                "你是一位顶级设计思维顾问与 Keynote/PPT 提案设计师。请根据以下工作坊项目资料，严格推理并生成一套共 {target_count} 页的高质量项目提案 PPT 大纲、每页核心内容与配图提示词。\n\
                项目上下文：\n\
                - 主题：{theme}\n\
                - 目标用户：{audience}（典型画像：{persona_name}）\n\
                - 具体场景：{scenario}\n\
                - 核心痛点：{pain}\n\
                - 用户需求：{user_needs}\n\
                - HMW 挑战：{hmw}\n\
                - 选定核心点子：{idea}\n\
                - 使用过程：{usage}\n\
                - 原型用途：{purpose}\n\
                - 视觉风格：{style_desc}{extra_block}\n\
                严格要求：\n\
                1. slides 数组必须正好包含 {target_count} 页，逻辑严密递进（封面愿景 → 用户痛点洞察 → 核心创新方案 → 关键体验/使用流程 → 方案亮点与价值 → 测试与落地计划；页数更多时自然展开细分功能/商业或社会价值/原型验证）。\n\
                2. 每页 title 使用「01 · 简明有力的观点标题」格式（10-18字）。\n\
                3. 每页 bullets 包含 3 到 4 条精炼要点（每条 12-30 字），信息具体、紧扣本项目，拒绝空泛套话。\n\
                4. speakerNotes 为 1-2 句流畅的口头演讲提示词（35-70 字）。\n\
                5. layout 取值之一：cover / problem / solution / flow / impact / closing。\n\
                6. imagePrompt 为该页 16:9 幻灯片配图的中文画面描述（35-75 字）：必须描绘具体环境、产品或人物互动场景，严格符合上述视觉风格，并明确要求「纯视觉画面、无文字无水印」，绝不要生成纯大头照。\n\
                只输出合法 JSON，不要输出任何额外解释。"
            ),
        )
    };

    let parsed_opt = ollama::generate_json(
        model,
        port,
        sys_prompt,
        &prompt,
        schema,
        0.6,
        2400,
    )
    .await
    .ok();
            if let Some(parsed) = parsed_opt {
                if let Some(arr) = parsed.get("slides").and_then(|v| v.as_array()) {
                    if !arr.is_empty() {
                        let deck_title = parsed
                            .get("deckTitle")
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| fallback.0.clone());
                        let deck_subtitle = parsed
                            .get("deckSubtitle")
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim().to_string())
                            .unwrap_or_else(|| fallback.1.clone());
                        let mut out = Vec::new();
                        for (i, item) in arr.iter().take(target_count).enumerate() {
                            let num = format!("{:02}", i + 1);
                            let raw_t = item.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
                            let title = if raw_t.is_empty() {
                                if is_en { format!("{num} · Key Slide") } else { format!("{num} · 核心页") }
                            } else if raw_t.starts_with(&num) {
                                raw_t.to_string()
                            } else {
                                format!("{num} · {}", raw_t.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c == '·' || c == ' '))
                            };
                            let bullets: Vec<String> = item
                                .get("bullets")
                                .and_then(|v| v.as_array())
                                .map(|b| {
                                    b.iter()
                                        .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                                        .filter(|s| !s.is_empty())
                                        .take(5)
                                        .collect()
                                })
                                .unwrap_or_default();
                            let notes = item.get("speakerNotes").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                            let layout = item.get("layout").and_then(|v| v.as_str()).unwrap_or("solution").trim().to_string();
                            let img_prompt = item.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                            out.push(json!({
                                "index": i,
                                "title": title,
                                "bullets": if bullets.is_empty() { vec![notes.clone()] } else { bullets },
                                "speakerNotes": notes,
                                "layout": layout,
                                "imagePrompt": img_prompt
                            }));
                        }
                        if !out.is_empty() {
                            // If LLM returned fewer than target_count slides, pad cleanly from structured fallback
                            while out.len() < target_count {
                                let idx_pad = out.len();
                                if let Some(mut fb_slide) = fallback.2.get(idx_pad).cloned() {
                                    fb_slide["index"] = json!(idx_pad);
                                    out.push(fb_slide);
                                } else {
                                    break;
                                }
                            }
                            return (deck_title, deck_subtitle, out);
                        }
                    }
                }
            }
    fallback
}

async fn api_step4_generate_ppt_slide(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, async move {
            if body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false) {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let job_id_bg = job_id.clone();
                spawn_with_active_cloud(async move {
                    let resp = api_step4_generate_ppt_slide_sync(state, id, body).await;
                    let status = resp.status();
                    let bytes = axum::body::to_bytes(resp.into_body(), 40 * 1024 * 1024)
                        .await
                        .unwrap_or_default();
                    let parsed: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
                    if status.is_success() {
                        set_async_job(&job_id_bg, json!({ "status": "done", "result": parsed }));
                    } else {
                        let err_msg = parsed
                            .get("error")
                            .and_then(|v| v.as_str())
                            .unwrap_or("PPT 配图生成失败")
                            .to_string();
                        set_async_job(&job_id_bg, json!({ "status": "error", "error": err_msg }));
                    }
                });
                return (StatusCode::ACCEPTED, Json(json!({ "jobId": job_id, "status": "running" }))).into_response();
            }
            api_step4_generate_ppt_slide_sync(state, id, body).await
        })
        .await
}

async fn api_step4_generate_ppt_slide_sync(
    state: Arc<AppState>,
    id: String,
    body: Value,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到该工作坊");
    };
    let slide_index = body.get("slideIndex").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    if slide_index >= 12 {
        return json_err(StatusCode::BAD_REQUEST, "PPT 页码超出范围（0-11）");
    }
    let total_slides = body.get("totalSlides").and_then(|v| v.as_u64()).unwrap_or(6).clamp(1, 12) as usize;
    let ppt_style = body
        .get("style")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/4/pptStyle").and_then(|v| v.as_str()))
        .unwrap_or("modern-deck")
        .to_string();
    let mapped_render_style = if ppt_style == "editorial-warm" {
        "illustration"
    } else {
        "photorealistic"
    };
    let img_port = body.get("imagePort").and_then(|v| v.as_u64()).unwrap_or(8090) as u16;
    let sd_obj = body.get("sdParams");
    let steps = sd_obj.and_then(|p| p.get("steps")).and_then(|v| v.as_i64()).unwrap_or(8);
    let guidance_scale = sd_obj.and_then(|p| p.get("guidanceScale")).and_then(|v| v.as_f64()).unwrap_or(2.0);
    let width = sd_obj.and_then(|p| p.get("width")).and_then(|v| v.as_i64());
    let height = sd_obj.and_then(|p| p.get("height")).and_then(|v| v.as_i64());
    let seed = sd_obj.and_then(|p| p.get("seed")).and_then(|v| v.as_i64());
    let prompt_prefix = sd_obj.and_then(|p| p.get("promptPrefix")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let negative_prompt = sd_obj.and_then(|p| p.get("negativePrompt")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let backend = body
        .get("imageBackend")
        .or_else(|| sd_obj.and_then(|p| p.get("backend")))
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .trim()
        .to_string();
    let sd_params = image::SdParams {
        steps,
        guidance_scale,
        width,
        height,
        seed,
        prompt_prefix,
        negative_prompt,
        backend,
    };
    let (model, port) = extract_engine(&body, &ws);
    let models_dir = state.store.models_dir.clone();

    if ws["steps"][4].get("pptSlides").and_then(|v| v.as_array()).map(|a| a.is_empty()).unwrap_or(true) {
        let (dt, ds, def_slides) = default_ppt_slides(&ws, total_slides);
        ws["steps"][4]["pptTitle"] = json!(dt);
        ws["steps"][4]["pptSubtitle"] = json!(ds);
        ws["steps"][4]["pptSlides"] = json!(def_slides);
    }

    let existing_slide = ws.pointer(&format!("/steps/4/pptSlides/{slide_index}")).cloned().unwrap_or_else(|| json!({}));
    let slide_title = body
        .get("slideTitle")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| existing_slide.get("title").and_then(|v| v.as_str()).unwrap_or("幻灯片").to_string());
    let bullets: Vec<String> = body
        .get("bullets")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
        .filter(|v: &Vec<String>| !v.is_empty())
        .unwrap_or_else(|| {
            existing_slide
                .get("bullets")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default()
        });
    let speaker_notes = body
        .get("speakerNotes")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| existing_slide.get("speakerNotes").and_then(|v| v.as_str()).unwrap_or("").to_string());
    let layout = body
        .get("layout")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| existing_slide.get("layout").and_then(|v| v.as_str()).unwrap_or("solution").to_string());
    let image_prompt = body
        .get("imagePrompt")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| existing_slide.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").to_string());

    let desc_for_img = if !bullets.is_empty() {
        bullets.join("；")
    } else {
        speaker_notes.clone()
    };
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let deck_title = ws.pointer("/steps/4/pptTitle").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let anchor = format!(
        "16:9 presentation slide key visual for '{}', clean modern editorial composition, wide scenic frame, no text, no letters, no watermark",
        if deck_title.is_empty() { &idea } else { &deck_title }
    );

    match image::generate_storyboard_frame_image(
        &state.store.root_dir,
        &models_dir,
        img_port,
        slide_index,
        total_slides,
        &slide_title,
        &desc_for_img,
        &image_prompt,
        &anchor,
        None,
        0.74,
        &idea,
        &purpose,
        mapped_render_style,
        "presentation slide key visual, clean composition, no text",
        &sd_params,
        &model,
        port,
    )
    .await
    {
        Ok(rendered) => {
            let mut updated_slide = json!({
                "index": slide_index,
                "title": slide_title,
                "bullets": bullets,
                "speakerNotes": speaker_notes,
                "layout": layout,
                "imagePrompt": image_prompt,
                "dataUrl": rendered.get("dataUrl").cloned().unwrap_or(json!("")),
                "englishPrompt": rendered.get("englishPrompt").cloned().unwrap_or(json!("")),
                "elapsedMs": rendered.get("elapsedMs").cloned().unwrap_or(json!(0)),
            });
            if let Some(arr) = ws["steps"][4]["pptSlides"].as_array_mut() {
                while arr.len() <= slide_index {
                    let i = arr.len();
                    arr.push(json!({ "index": i, "title": format!("{:02} · 幻灯片", i + 1), "bullets": [] }));
                }
                arr[slide_index] = updated_slide.clone();
            }
            ws["steps"][4]["prototypeScenario"] = json!("ppt");
            ws["steps"][4]["pptStyle"] = json!(ppt_style);
            ws["steps"][4]["canConfirm"] = json!(true);
            if ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").is_empty() && !idea.is_empty() {
                ws["steps"][4]["fields"]["原型用途"] = json!(format!("通过项目提案 PPT 与多类型原型全面呈现「{idea}」"));
            }
            upsert_ppt_gallery_entry(&mut ws, false);
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            if let Err(resp) = persist_workshop(&state.store, &mut ws) {
                return resp;
            }
            updated_slide["index"] = json!(slide_index);
            Json(json!({ "workshop": ws, "slide": updated_slide })).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
    }
}

async fn api_step4_generate_storyboard_frame(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, async move {
            if body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false) {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let job_id_bg = job_id.clone();
                spawn_with_active_cloud(async move {
                    let resp = api_step4_generate_storyboard_frame_sync(state, id, body).await;
                    let status = resp.status();
                    let bytes = axum::body::to_bytes(resp.into_body(), 40 * 1024 * 1024)
                        .await
                        .unwrap_or_default();
                    let parsed: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({}));
                    if status.is_success() {
                        set_async_job(&job_id_bg, json!({ "status": "done", "result": parsed }));
                    } else {
                        let err_msg = parsed
                            .get("error")
                            .and_then(|v| v.as_str())
                            .unwrap_or("分镜生图任务执行失败")
                            .to_string();
                        set_async_job(&job_id_bg, json!({ "status": "error", "error": err_msg }));
                    }
                });
                return (StatusCode::ACCEPTED, Json(json!({ "jobId": job_id, "status": "running" }))).into_response();
            }
            api_step4_generate_storyboard_frame_sync(state, id, body).await
        })
        .await
}

async fn api_step4_generate_storyboard_frame_sync(
    state: Arc<AppState>,
    id: String,
    body: Value,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到该工作坊");
    };
    let frame_index = body.get("frameIndex").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    if frame_index >= 12 {
        return json_err(StatusCode::BAD_REQUEST, "分镜序号超出范围（0-11）");
    }
    let total_frames = body.get("totalFrames").and_then(|v| v.as_u64()).unwrap_or(6).clamp(1, 12) as usize;
    let use_prev_ref = body.get("usePrevRef").and_then(|v| v.as_bool()).unwrap_or(false);
    let img2img_strength = body.get("strength").and_then(|v| v.as_f64()).unwrap_or(0.74);
    let style = body
        .get("style")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/4/prototypeStyle").and_then(|v| v.as_str()))
        .unwrap_or("storyboard")
        .to_string();
    let iteration_note = body
        .get("iterationNote")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let img_port = body.get("imagePort").and_then(|v| v.as_u64()).unwrap_or(8090) as u16;
    let sd_obj = body.get("sdParams");
    let steps = sd_obj
        .and_then(|p| p.get("steps"))
        .or_else(|| body.get("steps"))
        .and_then(|v| v.as_i64())
        .unwrap_or(8);
    let guidance_scale = sd_obj
        .and_then(|p| p.get("guidanceScale"))
        .and_then(|v| v.as_f64())
        .unwrap_or(2.0);
    let width = sd_obj.and_then(|p| p.get("width")).and_then(|v| v.as_i64());
    let height = sd_obj.and_then(|p| p.get("height")).and_then(|v| v.as_i64());
    let seed = sd_obj.and_then(|p| p.get("seed")).and_then(|v| v.as_i64());
    let prompt_prefix = sd_obj
        .and_then(|p| p.get("promptPrefix"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let negative_prompt = sd_obj
        .and_then(|p| p.get("negativePrompt"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let backend = body
        .get("imageBackend")
        .or_else(|| sd_obj.and_then(|p| p.get("backend")))
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .trim()
        .to_string();
    let sd_params = image::SdParams {
        steps,
        guidance_scale,
        width,
        height,
        seed,
        prompt_prefix,
        negative_prompt,
        backend,
    };
    let (model, port) = extract_engine(&body, &ws);
    let models_dir = state.store.models_dir.clone();

    // Ensure storyboardFrames exists
    if ws["steps"][4]
        .get("storyboardFrames")
        .and_then(|v| v.as_array())
        .map(|a| a.is_empty())
        .unwrap_or(true)
    {
        ws["steps"][4]["storyboardFrames"] = json!(default_storyboard_frames(&ws, 9));
    }

    let existing_title = ws
        .pointer(&format!("/steps/4/storyboardFrames/{frame_index}/title"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let existing_desc = ws
        .pointer(&format!("/steps/4/storyboardFrames/{frame_index}/desc"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let frame_title = body
        .get("frameTitle")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if !existing_title.is_empty() {
                existing_title
            } else {
                format!("第 {} 步", frame_index + 1)
            }
        });
    let frame_desc = body
        .get("frameDesc")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing_desc);

    let existing_prompt = ws
        .pointer(&format!("/steps/4/storyboardFrames/{frame_index}/imagePrompt"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let explicit_image_prompt = body
        .get("imagePrompt")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing_prompt);
    let story_anchor = body
        .get("storyAnchor")
        .and_then(|v| v.as_str())
        .or_else(|| ws.pointer("/steps/4/storyboardAnchor").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    let prev_frame_data_url: Option<String> = if use_prev_ref && frame_index > 0 {
        ws.pointer(&format!("/steps/4/storyboardFrames/{}/dataUrl", frame_index - 1))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").to_string();

    match image::generate_storyboard_frame_image(
        &state.store.root_dir,
        &models_dir,
        img_port,
        frame_index,
        total_frames,
        &frame_title,
        &frame_desc,
        &explicit_image_prompt,
        &story_anchor,
        prev_frame_data_url.as_deref(),
        img2img_strength,
        &idea,
        &purpose,
        &style,
        &iteration_note,
        &sd_params,
        &model,
        port,
    )
    .await
    {
        Ok(frame) => {
            if let Some(latest) = state.store.load_workshop(&id) {
                ws = latest;
            }
            if ws["steps"][4].get("storyboardFrames").and_then(|v| v.as_array()).is_none() {
                ws["steps"][4]["storyboardFrames"] = json!([]);
            }
            if let Some(arr) = ws["steps"][4]["storyboardFrames"].as_array_mut() {
                while arr.len() <= frame_index {
                    let i = arr.len();
                    arr.push(json!({ "index": i, "title": format!("第 {} 步", i + 1), "desc": "" }));
                }
                arr[frame_index] = frame.clone();
            }
            ws["steps"][4]["prototypeScenario"] = json!("storyboard");
            ws["steps"][4]["prototypeStyle"] = json!(style);
            ws["steps"][4]["prototypeImage"] = json!(2);
            ws["steps"][4]["storyApproved"] = json!(true);
            if ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").is_empty() && !idea.is_empty() {
                ws["steps"][4]["fields"]["原型用途"] = json!(format!("用逐格分镜故事板验证「{idea}」的完整用户旅程"));
            }
            if ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                let engine_name = frame.get("model").and_then(|v| v.as_str()).unwrap_or("本地图片引擎");
                ws["steps"][4]["fields"]["展示图说明"] = json!(format!("逐格极简手绘分镜故事板（共 {total_frames} 步 · {engine_name} 单场景渲染）"));
            }
            ws["steps"][4]["canConfirm"] = json!(true);
            upsert_storyboard_gallery_entry(&mut ws, false, None);
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            if frame_index + 1 >= total_frames {
                if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                    notes.push(json!({
                        "value": format!("🎞️ 逐格生成分镜故事板（共 {total_frames} 步单场景图）"),
                        "reply": format!("已完成全部 {total_frames} 格高清单场景故事板并同步至右侧原型卡（5-1）！可对任意单格微调文案并单独重绘。"),
                        "aiPowered": true,
                        "timestamp": chrono::Utc::now().to_rfc3339()
                    }));
                }
            }
            if let Err(resp) = persist_workshop(&state.store, &mut ws) {
                return resp;
            }
            Json(json!({ "workshop": ws, "frame": frame })).into_response()
        }
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
    }
}

async fn api_step4_forma_options(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, api_step4_forma_options_inner(state, id, body))
        .await
}

async fn api_step4_forma_options_inner(
    state: Arc<AppState>,
    id: String,
    body: Value,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到该工作坊");
    };
    let force = body.get("force").and_then(|v| v.as_bool()).unwrap_or(false);
    if !force {
        if let Some(existing) = ws["steps"][4].get("forma3dOptions").and_then(|v| v.as_array()) {
            if !existing.is_empty() {
                return Json(json!({ "workshop": ws, "options": existing })).into_response();
            }
        }
    }
    let (model, port) = extract_engine(&body, &ws);
    let title = ws.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let base_desc = ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim();
    let extra = collect_step_iteration_context(&ws, 4, feedback);
    let desc = if extra.is_empty() {
        base_desc
    } else {
        format!("{base_desc}\n{extra}")
    };

    let options = forma::generate_contextual_3d_options(&title, &hmw, &idea, &purpose, &desc, &model, port).await;
    ws["steps"][4]["forma3dOptions"] = json!(options);
    if !feedback.is_empty() {
        if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
            notes.push(json!({
                "value": format!("🔄 迭代 3D 原型方向：{feedback}"),
                "reply": "已结合你的新想法重新生成 3D 原型构想选项，请在下方挑选并生成模型。",
                "aiPowered": true,
                "timestamp": chrono::Utc::now().to_rfc3339()
            }));
        }
    }
    if let Some(msg) = cloud_llm::active_block_error() {
        return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
    }
    if let Err(resp) = persist_workshop(&state.store, &mut ws) {
        return resp;
    }
    Json(json!({ "workshop": ws, "options": options })).into_response()
}

async fn api_step4_generate_3d(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, api_step4_generate_3d_inner(state, id, body))
        .await
}

async fn api_step4_generate_3d_inner(
    state: Arc<AppState>,
    id: String,
    body: Value,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到该工作坊");
    };
    let template_id = body
        .get("templateId")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let sand3d_ref_id = body
        .get("sand3dRefId")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let custom_script = body
        .get("customScript")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let iteration_note = body
        .get("iterationNote")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let (model, port) = extract_engine(&body, &ws);
    let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let base_desc = ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").to_string();

    let opt_name = body.pointer("/selectedOption/name").and_then(|v| v.as_str()).unwrap_or("").trim();
    let opt_desc = body.pointer("/selectedOption/description").and_then(|v| v.as_str()).unwrap_or("").trim();
    let opt_dims = body.pointer("/selectedOption/dimensions").and_then(|v| v.as_str()).unwrap_or("").trim();
    let desc = if !opt_name.is_empty() {
        format!("选定3D方案：{opt_name}；结构特征：{opt_desc}；建议尺寸：{opt_dims}；补充说明：{base_desc}")
    } else {
        base_desc
    };

    // When iterating on an existing 3D model (no new Sand3D base / template selected), automatically reuse the currently selected version's structured parts JSON!
    let prev_parts: Option<Value> = if sand3d_ref_id.is_none() && template_id.is_none() && !iteration_note.is_empty() {
        let sel_id = ws.pointer("/steps/4/selectedForma3dId").and_then(|v| v.as_str()).unwrap_or("");
        ws.pointer("/steps/4/forma3dGallery")
            .and_then(|v| v.as_array())
            .and_then(|arr| {
                arr.iter()
                    .find(|e| !sel_id.is_empty() && e.get("id").and_then(|x| x.as_str()) == Some(sel_id))
                    .or_else(|| arr.last())
            })
            .and_then(|e| e.get("parts"))
            .filter(|p| p.is_array() && !p.as_array().unwrap().is_empty())
            .cloned()
    } else {
        None
    };

    let Ok(safe_id) = store::Store::sanitize_id(&id) else {
        return json_err(StatusCode::BAD_REQUEST, "无效的工作坊编号");
    };
    let out_dir = state.store.data_dir.join(&safe_id).join("3d");
    match forma::generate_3d_prototype(
        &state.store.root_dir,
        &out_dir,
        &idea,
        &purpose,
        &desc,
        &iteration_note,
        custom_script,
        template_id,
        sand3d_ref_id,
        prev_parts.as_ref(),
        &model,
        port,
    )
    .await
    {
        Ok(res) => {
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            let preview = res.get("previewDataUrl").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let script = res.get("script").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let glb_file = res.get("glbFile").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let stl_file = res.get("stlFile").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let blueprint_file = res.get("blueprintFile").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let elapsed = res.get("elapsedMs").and_then(|v| v.as_u64()).unwrap_or(0);
            let repaired = res.get("repaired").and_then(|v| v.as_bool()).unwrap_or(false);
            let used_tpl = res.get("templateId").and_then(|v| v.as_str()).unwrap_or("").to_string();

            if ws["steps"][4].get("forma3dGallery").and_then(|v| v.as_array()).is_none() {
                ws["steps"][4]["forma3dGallery"] = json!([]);
            }
            let next_ver = ws["steps"][4]["forma3dGallery"]
                .as_array()
                .map(|a| a.len() + 1)
                .unwrap_or(1);
            let ver_id = uuid::Uuid::new_v4().to_string();
            let entry = json!({
                "id": ver_id,
                "version": next_ver,
                "templateId": used_tpl,
                "sand3dRef": res.get("sand3dRef").cloned().unwrap_or(Value::Null),
                "parts": res.get("parts").cloned().unwrap_or(Value::Null),
                "fallback": res.get("fallback").and_then(|v| v.as_bool()).unwrap_or(false),
                "note": iteration_note,
                "script": script,
                "previewDataUrl": preview,
                "glbFile": glb_file,
                "stlFile": stl_file,
                "blueprintFile": blueprint_file,
                "elapsedMs": elapsed,
                "repaired": repaired,
                "createdAt": chrono::Utc::now().to_rfc3339()
            });
            if let Some(arr) = ws["steps"][4]["forma3dGallery"].as_array_mut() {
                arr.push(entry.clone());
            }
            ws["steps"][4]["prototypeScenario"] = json!("3d-forma");
            ws["steps"][4]["selectedForma3dId"] = json!(ver_id);
            ws["steps"][4]["customPrototypeImage"] = json!(preview);
            ws["steps"][4]["prototypeImage"] = json!(1);
            ws["steps"][4]["canConfirm"] = json!(true);
            if ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").is_empty() && !idea.is_empty() {
                ws["steps"][4]["fields"]["原型用途"] = json!(format!("用 3D 实体模型验证「{idea}」的造型结构与人机尺度"));
            }
            if ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                ws["steps"][4]["fields"]["展示图说明"] = json!(format!("Forma + Sand3D 参数化 3D 原型 V{next_ver}（含四视图渲染、GLB 交互模型与 STL 3D 打印文件）"));
            }
            if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if !iteration_note.is_empty() { format!("🧊 3D 原型 V{next_ver}：{iteration_note}") } else { format!("🧊 生成 3D 实体原型 V{next_ver}（Forma + Sand3D）") },
                    "reply": format!("已由内置 Forma 引擎生成 3D 实体原型 V{next_ver}（耗时 {elapsed} ms，零显卡），右侧原型板（5-1）已更新四视图！支持下载 .STL 直接 3D 打印或 .GLB 展示。"),
                    "aiPowered": true,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
            if let Err(resp) = persist_workshop(&state.store, &mut ws) {
                return resp;
            }
            Json(json!({ "workshop": ws, "model": entry })).into_response()
        }
        Err(e) if e.contains("语法错误") => json_err(StatusCode::BAD_REQUEST, e),
        Err(e) => {
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            json_err(StatusCode::BAD_GATEWAY, e)
        }
    }
}

async fn api_step4_get_3d_asset(
    State(state): State<Arc<AppState>>,
    AxumPath((id, filename)): AxumPath<(String, String)>,
) -> Response {
    if filename.contains("..") || filename.contains('/') || filename.contains('\\') {
        return json_err(StatusCode::BAD_REQUEST, "无效的文件名");
    }
    let Ok(safe_id) = store::Store::sanitize_id(&id) else {
        return json_err(StatusCode::BAD_REQUEST, "无效的工作坊编号");
    };
    let path = state.store.data_dir.join(&safe_id).join("3d").join(&filename);
    let Ok(bytes) = fs::read(&path) else {
        return json_err(StatusCode::NOT_FOUND, "未找到该 3D 文件");
    };
    let mime = if filename.ends_with(".glb") {
        "model/gltf-binary"
    } else if filename.ends_with(".stl") {
        "model/stl"
    } else if filename.ends_with(".svg") {
        "image/svg+xml; charset=utf-8"
    } else if filename.ends_with(".png") {
        "image/png"
    } else {
        "application/octet-stream"
    };
    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=86400"));
    if !filename.ends_with(".svg") {
        if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")) {
            headers.insert(header::CONTENT_DISPOSITION, disp);
        }
    }
    (StatusCode::OK, headers, bytes).into_response()
}

fn sync_active_interview_from_step2(ws: &mut Value, override_interviewee: Option<&str>) {
    if ws["steps"][1].get("interviews").and_then(|v| v.as_array()).is_none() {
        ws["steps"][1]["interviews"] = json!([]);
    }
    let mut active_id = ws["steps"][1]
        .get("activeInterviewId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let default_who = ws
        .pointer("/steps/1/fields/访谈对象")
        .and_then(|v| v.as_str())
        .unwrap_or("受访者 1")
        .trim()
        .to_string();
    let transcript = ws["steps"][1]
        .get("interviewTranscript")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let quotes = ws["steps"][1]
        .get("interviewQuotes")
        .cloned()
        .unwrap_or_else(|| json!([]));
    let selected_quote = ws
        .pointer("/steps/1/fields/一句原话")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let context = ws
        .pointer("/steps/1/fields/当时情境")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let behavior = ws
        .pointer("/steps/1/fields/观察到的行为")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let photo = ws["steps"][1]
        .get("discoveryPhoto")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    if let Some(arr) = ws["steps"][1]["interviews"].as_array_mut() {
        if active_id.is_empty() || !arr.iter().any(|r| r.get("id").and_then(|v| v.as_str()) == Some(active_id.as_str())) {
            if let Some(first_id) = arr.first().and_then(|r| r.get("id")).and_then(|v| v.as_str()) {
                active_id = first_id.to_string();
            } else {
                active_id = format!("int-{}", uuid::Uuid::new_v4());
                let who = override_interviewee
                    .map(|s| s.to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| if default_who.is_empty() { "受访者 1".to_string() } else { default_who.clone() });
                arr.push(json!({
                    "id": active_id,
                    "index": 1,
                    "interviewee": who,
                    "transcript": transcript,
                    "quoteOptions": quotes,
                    "selectedQuote": selected_quote,
                    "context": context,
                    "behavior": behavior,
                    "photoDataUrl": photo,
                    "createdAt": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        for rec in arr.iter_mut() {
            if rec.get("id").and_then(|v| v.as_str()) == Some(active_id.as_str()) {
                if let Some(who) = override_interviewee {
                    if !who.trim().is_empty() {
                        rec["interviewee"] = json!(who.trim());
                    }
                }
                rec["transcript"] = json!(transcript);
                rec["quoteOptions"] = quotes.clone();
                rec["selectedQuote"] = json!(selected_quote);
                rec["context"] = json!(context);
                rec["behavior"] = json!(behavior);
                rec["photoDataUrl"] = json!(photo);
                break;
            }
        }
    }
    ws["steps"][1]["activeInterviewId"] = json!(active_id);
}

fn load_interview_into_step2(ws: &mut Value, interview_id: &str) {
    let found = ws["steps"][1]
        .get("interviews")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.iter().find(|r| r.get("id").and_then(|v| v.as_str()) == Some(interview_id)))
        .cloned();
    if let Some(rec) = found {
        ws["steps"][1]["activeInterviewId"] = json!(interview_id);
        if let Some(who) = rec.get("interviewee").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
            ws["steps"][1]["fields"]["访谈对象"] = json!(who);
        }
        ws["steps"][1]["interviewTranscript"] = rec.get("transcript").cloned().unwrap_or_else(|| json!(""));
        ws["steps"][1]["interviewQuotes"] = rec.get("quoteOptions").cloned().unwrap_or_else(|| json!([]));
        ws["steps"][1]["fields"]["一句原话"] = rec.get("selectedQuote").cloned().unwrap_or_else(|| json!(""));
        ws["steps"][1]["fields"]["当时情境"] = rec.get("context").cloned().unwrap_or_else(|| json!(""));
        ws["steps"][1]["fields"]["观察到的行为"] = rec.get("behavior").cloned().unwrap_or_else(|| json!(""));
        ws["steps"][1]["discoveryPhoto"] = rec.get("photoDataUrl").cloned().unwrap_or_else(|| json!(""));
    }
}

fn has_any_complete_interview(ws: &Value) -> bool {
    ws["steps"][1]
        .get("interviews")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter().any(|r| {
                let q = r.get("selectedQuote").and_then(|v| v.as_str()).unwrap_or("").trim();
                let c = r.get("context").and_then(|v| v.as_str()).unwrap_or("").trim();
                let b = r.get("behavior").and_then(|v| v.as_str()).unwrap_or("").trim();
                !q.is_empty() && (!c.is_empty() || !b.is_empty())
            })
        })
        .unwrap_or(false)
}

async fn api_step_action(
    State(state): State<Arc<AppState>>,
    AxumPath((id, idx)): AxumPath<(String, usize)>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, api_step_action_inner(state, id, idx, body))
        .await
}

// A successful JSON response can be an exact copy of the original persona.
// Compare the fields the workshop actually displays, not the response or metadata.
async fn apply_persona_iteration(
    ws: &mut Value,
    index: usize,
    feedback: &str,
    revision: Option<&Value>,
    is_en: bool,
    port: u16,
) {
    let step = &ws["steps"][2];
    let original = &step["personaCandidates"][index];
    let mut next = original.clone();
    let mut visible = false;
    let mut details_only = false;
    if let Some(changes) = revision.filter(|_| step["confirmed"] != true) {
        let field = |key: &str| changes[key].as_str().map(str::trim).filter(|v| !v.is_empty());
        let (name, tag) = workflow::split_persona_name(original["name"].as_str().unwrap_or(""));
        let tag = original["tagline"].as_str().filter(|t| !t.is_empty()).unwrap_or(&tag);
        let (new_name, new_tag) = workflow::split_persona_name(field("name").unwrap_or(&name));
        let new_tag = field("tagline").unwrap_or(if new_tag.is_empty() { tag } else { &new_tag });
        if !new_name.is_empty() && (new_name != name || new_tag != tag) {
            next["personName"] = json!(new_name);
            next["tagline"] = json!(new_tag);
            next["name"] = json!(if new_tag.is_empty() { new_name } else { format!("{new_name} · {new_tag}") });
            visible = true;
        }
        let mut detail_changed = false;
        for key in ["role", "summary", "coreNeed", "scene", "barrier", "age", "gender", "outcome"] {
            if let Some(value) = field(key) {
                if original[key].as_str().unwrap_or("").split_whitespace().eq(value.split_whitespace()) {
                    continue;
                }
                next[key] = json!(value);
                if matches!(key, "age" | "gender" | "outcome") {
                    detail_changed = true;
                } else {
                    visible = true;
                }
            }
        }
        if visible || detail_changed {
            // The empty model selects deterministic layout only. Keep unrelated custom details.
            let (before, _) = workflow::generate_persona_details_for(ws, "", Some(original), "", port).await;
            let (after, _) = workflow::generate_persona_details_for(ws, "", Some(&next), "", port).await;
            details_only = !visible && (before != after || original["outcome"] != next["outcome"]);
            if let (Some(details), Some(updated)) = (next["details"].as_object_mut(), after.as_object()) {
                for (key, value) in updated {
                    if before[key] != *value || !details.contains_key(key) {
                        details.insert(key.clone(), value.clone());
                    }
                }
            } else {
                next["details"] = after;
            }
        }
    }
    let changed = visible || details_only;
    let version = original["version"].as_u64().unwrap_or(1).saturating_add(u64::from(changed));
    let step = &mut ws["steps"][2];
    if changed {
        next["version"] = json!(version);
        if step["activePersonaId"] == next["id"] {
            step["personaChosen"] = next["name"].clone();
            step["personaDetails"] = next["details"].clone();
            for (field, key) in [
                ("画像名称", "personName"), ("目标用户", "role"), ("核心需求", "coreNeed"),
                ("具体场景", "scene"), ("核心阻碍", "barrier"), ("期望结果", "outcome"),
            ] {
                if next[key] != step["personaCandidates"][index][key] {
                    step["fields"][field] = next[key].clone();
                }
            }
        }
        step["personaCandidates"][index] = next;
    }
    let persona = &mut step["personaCandidates"][index];
    persona["discussionNotes"] = json!(feedback);
    let name = persona["name"].as_str().unwrap_or("");
    let label = if is_en { format!("Team feedback for {name}: {feedback}") } else { format!("画像「{name}」讨论意见：{feedback}") };
    let reply = match (is_en, visible, details_only) {
        (true, true, _) => format!("Persona card updated to V{version}. Please review the changes."),
        (false, true, _) => format!("画像卡已更新至 V{version}，请核对修改后的内容。"),
        (true, _, true) => format!("Only persona details changed in V{version}. The list summary is unchanged."),
        (false, _, true) => format!("V{version} 仅更新了画像详情，列表摘要未变化。"),
        (true, _, _) => "Discussion saved. The persona was not changed.".to_string(),
        (false, _, _) => "已记录讨论意见，画像未更新。".to_string(),
    };
    if let Some(notes) = step["notes"].as_array_mut() {
        notes.push(json!({
            "value": label, "reply": reply, "aiPowered": changed,
            "timestamp": chrono::Utc::now().to_rfc3339()
        }));
    }
}

async fn api_step_action_inner(
    state: Arc<AppState>,
    id: String,
    idx: usize,
    body: Value,
) -> Response {
    if idx >= 6 {
        return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
    }
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    if !workflow::is_unlocked(&ws, idx) {
        return json_err(StatusCode::FORBIDDEN, "前序步骤尚未确认，无法操作当前步骤。");
    }
    let action = body.get("action").and_then(|v| v.as_str()).unwrap_or("");
    let (model, port) = extract_engine(&body, &ws);
    if let Some(lang) = body
        .pointer("/engine/lang")
        .or_else(|| body.get("lang"))
        .and_then(|v| v.as_str())
    {
        ws["engine"]["lang"] = json!(lang);
    }
    let is_en = workflow::ws_is_en(&ws);
    let active_ws_lang = ws
        .pointer("/engine/lang")
        .and_then(|v| v.as_str())
        .unwrap_or("zh")
        .to_string();

    match (action, idx) {
        ("rechoose_topic", 0) => {
            let was_confirmed = ws.pointer("/steps/0/confirmed").and_then(|v| v.as_bool()).unwrap_or(false);
            ws["steps"][0]["ready"] = json!(false);
            ws["steps"][0]["confirmed"] = json!(false);
            ws["steps"][0]["chosen"] = Value::Null;
            if was_confirmed {
                workflow::invalidate_downstream(&mut ws, 0);
            }
        }
        ("choose_topic", 0) => {
            let i = body.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let chosen = ws.pointer(&format!("/steps/0/candidates/{i}")).and_then(|v| v.as_str()).map(String::from);
            let Some(topic) = chosen else {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    if is_en { "Candidate proposition not found" } else { "候选命题不存在" },
                );
            };
            let was_confirmed = ws.pointer("/steps/0/confirmed").and_then(|v| v.as_bool()).unwrap_or(false);
            ws["steps"][0]["chosen"] = json!(topic);
            ws["steps"][0]["fields"]["本轮命题"] = json!(topic);
            ws["steps"][0]["ready"] = json!(true);
            ws["steps"][0]["confirmed"] = json!(true);
            ws["steps"][0]["needsReview"] = json!(false);
            if was_confirmed {
                workflow::invalidate_downstream(&mut ws, 0);
            }
            if let Some(notes) = ws.pointer_mut("/steps/0/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Selected Proposition {}", i + 1) } else { format!("选用命题 {}", i + 1) },
                    "reply": if is_en {
                        "Confirmed your research proposition — Problem Direction Card (1-1) is ready on the right, and Step 02 Empathize with Users is ready."
                    } else {
                        "已确认本轮命题，右侧已生成问题方向卡（1-1），并解锁第 02 步「共情用户」。"
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("confirm_guide", 1) => {
            let draft = ws.pointer("/steps/1/guideDraft").cloned().unwrap_or(Value::Null);
            if draft.is_null() {
                return json_err(StatusCode::BAD_REQUEST, "尚未生成访谈提纲草稿");
            }
            if let (Some(fields), Some(d_obj)) = (ws.pointer_mut("/steps/1/fields").and_then(|v| v.as_object_mut()), draft.as_object()) {
                for (k, v) in d_obj {
                    fields.insert(k.clone(), v.clone());
                }
            }
            ws["steps"][1]["ready"] = json!(true);
            // Auto-split multi-group interviewees (e.g. "在校大学生、学校管理层" or "第一类采访用户：A；第二类采访用户：B") into separate interview records
            let raw_who = ws
                .pointer("/steps/1/fields/访谈对象")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let existing_len = ws["steps"][1]
                .get("interviews")
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            let mut split_names: Vec<String> = Vec::new();
            if existing_len == 0 && !raw_who.is_empty() {
                let normalized = raw_who
                    .replace("以及", "\n")
                    .replace('、', "\n")
                    .replace('，', "\n")
                    .replace(',', "\n")
                    .replace('；', "\n")
                    .replace(';', "\n")
                    .replace('/', "\n");
                for part in normalized.lines() {
                    let mut s = part.trim().to_string();
                    // Strip leading numbering or "第一类采访用户：" prefixes
                    if let Some((_, after)) = s.split_once('：') {
                        if !after.trim().is_empty() {
                            s = after.trim().to_string();
                        }
                    } else if let Some((_, after)) = s.split_once(':') {
                        if !after.trim().is_empty() {
                            s = after.trim().to_string();
                        }
                    }
                    let s = s
                        .trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c == ')' || c == '）' || c == ' ')
                        .trim()
                        .to_string();
                    if !s.is_empty() && !split_names.contains(&s) && split_names.len() < 8 {
                        split_names.push(s);
                    }
                }
                if !split_names.is_empty() {
                    let mut created = Vec::new();
                    let mut first_id = String::new();
                    for (i, who_name) in split_names.iter().enumerate() {
                        let nid = format!("int-{}", uuid::Uuid::new_v4());
                        if i == 0 {
                            first_id = nid.clone();
                        }
                        created.push(json!({
                            "id": nid,
                            "index": i + 1,
                            "interviewee": who_name,
                            "transcript": "",
                            "quoteOptions": [],
                            "selectedQuote": "",
                            "context": "",
                            "behavior": "",
                            "photoDataUrl": "",
                            "createdAt": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    ws["steps"][1]["interviews"] = json!(created);
                    ws["steps"][1]["activeInterviewId"] = json!(first_id);
                }
            }
            let ver = ws.pointer("/steps/1/guideVersion").and_then(|v| v.as_i64()).unwrap_or(1);
            let confirm_reply = if is_en {
                if split_names.len() > 1 {
                    format!(
                        "Interview Guide (2-1) confirmed! Automatically split {} interviewees ({}). Click the tabs above to record/upload notes and build each Participant Discovery Card.",
                        split_names.len(),
                        split_names.join(", ")
                    )
                } else {
                    "Interview Guide (2-1) confirmed! Click \"+ Add Interviewee\" to record or upload interview notes and craft each Participant Discovery Card.".to_string()
                }
            } else if split_names.len() > 1 {
                format!(
                    "访谈提纲（2-1）已确认！已自动为你拆分出 {} 位访谈对象（{}），点击上方标签即可逐位录音/上传资料并制作对应的用户发现卡。",
                    split_names.len(),
                    split_names.join("、")
                )
            } else {
                "访谈提纲（2-1）已确认！现在可以点击「+ 新建访谈对象」，为每位受访者录音或上传访谈资料，并制作对应的用户发现卡。".to_string()
            };
            if let Some(notes) = ws.pointer_mut("/steps/1/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Confirm Interview Guide V{ver}") } else { format!("确认访谈提纲 V{ver}") },
                    "reply": confirm_reply,
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("save_interview_transcript", 1) => {
            let transcript = body.get("transcript").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let interviewee = body
                .get("interviewee")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());
            let target_id = body
                .get("interviewId")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            let active_id = ws["steps"][1]
                .get("activeInterviewId")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if !target_id.is_empty() && target_id != active_id {
                // Late debounced save for an interviewee that is no longer active: write ONLY into that record,
                // never into the currently active interviewee's mirror (prevents cross-interview transcript leakage!)
                if let Some(arr) = ws["steps"][1].get_mut("interviews").and_then(|v| v.as_array_mut()) {
                    for rec in arr.iter_mut() {
                        if rec.get("id").and_then(|v| v.as_str()) == Some(target_id.as_str()) {
                            rec["transcript"] = json!(transcript);
                            break;
                        }
                    }
                }
            } else {
                ws["steps"][1]["interviewTranscript"] = json!(transcript);
                ws["steps"][1]["liveTranscript"] = json!(transcript);
                sync_active_interview_from_step2(&mut ws, interviewee);
            }
        }
        ("delete_discovery_photo", 1) => {
            ws["steps"][1]["discoveryPhoto"] = json!("");
            sync_active_interview_from_step2(&mut ws, None);
        }
        ("delete_persona_photo", 2) => {
            let pid = body
                .get("personaId")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| ws["steps"][2].get("activePersonaId").and_then(|v| v.as_str()).unwrap_or("").to_string());
            ws["steps"][2]["personaPhoto"] = json!("");
            if let Some(arr) = ws["steps"][2].get_mut("personaCandidates").and_then(|v| v.as_array_mut()) {
                for item in arr.iter_mut() {
                    if item.get("id").and_then(|x| x.as_str()) == Some(pid.as_str()) {
                        item["photoDataUrl"] = json!("");
                        break;
                    }
                }
            }
        }
        ("suggest_quote_hint", 1) => {
            let transcript = body
                .get("transcript")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    ws.pointer("/steps/1/interviewTranscript")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string()
                });
            if transcript.is_empty() {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    if is_en {
                        "Please record or paste an interview transcript first before requesting a quote hint."
                    } else {
                        "请先为当前受访者录音，或上传/粘贴访谈录音文本，再点魔法棒获取灵感提示。"
                    },
                );
            }
            let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let interviewee = body
                .get("interviewee")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    ws.pointer("/steps/1/fields/访谈对象")
                        .and_then(|v| v.as_str())
                        .unwrap_or(if is_en { "Participant" } else { "受访者" })
                        .to_string()
                });

            let prompt = if is_en {
                format!(
                    "You are a Design Thinking empathy coach. Students are building a Participant Discovery Card for \"{interviewee}\" (Topic: {topic}).\n\
                    Raw interview transcript:\n\"\"\"\n{transcript}\n\"\"\"\n\n\
                    Pick the ONE verbatim quote that best reveals the user's authentic emotion, friction point, or underlying need, and explain in Socratic, beginner-friendly English WHY this quote matters (2-3 sentences guiding them to uncover the deeper need without writing the whole card for them).\n\
                    Return strict JSON: {{\"quote\":\"exact verbatim quote\",\"reason\":\"coaching explanation\"}}"
                )
            } else {
                format!(
                    "你是设计思维共情教练。学生正在给受访者「{interviewee}」制作用户发现卡（主题：{topic}）。\n\
                    以下是访谈原始记录：\n\"\"\"\n{transcript}\n\"\"\"\n\n\
                    请帮学生挑出【最能反映用户真实情绪、卡点或深层需求的 1 句受访者原话】，并用启发式的语气向零基础学生解释【为什么这句话最重要】（60-100字，引导他思考背后的需求，不要直接替他写完整发现卡）。\n\
                    请严格返回 JSON：{{\"quote\":\"受访者原话\",\"reason\":\"为什么选这一句的启发式解释\"}}"
                )
            };
            let sys_hint = if is_en {
                "You are a Design Thinking empathy coach. Return valid JSON with keys `quote` and `reason` in English."
            } else {
                "You are a Design Thinking empathy coach. Return valid JSON with keys `quote` and `reason` in Chinese."
            };
            let mut suggested_quote = String::new();
            let mut reason = String::new();
            let mut ai_powered = false;
            if let Ok(raw) = ollama::generate_text(
                &model,
                port,
                sys_hint,
                &prompt,
                None,
                0.35,
                320,
            )
            .await
            {
                let parsed_opt: Option<Value> = serde_json::from_str::<Value>(raw.trim()).ok().or_else(|| {
                    let s = raw.find('{')?;
                    let e = raw.rfind('}')?;
                    if e > s { serde_json::from_str::<Value>(&raw[s..=e]).ok() } else { None }
                });
                if let Some(parsed) = parsed_opt {
                    suggested_quote = parsed
                        .get("quote")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .trim_matches(|c| matches!(c, '「' | '」' | '"' | '\'' | '“' | '”'))
                        .to_string();
                    reason = parsed
                        .get("reason")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    if !suggested_quote.is_empty() {
                        ai_powered = true;
                    }
                }
            }
            if suggested_quote.is_empty() {
                let first_sent = transcript
                    .split(|c| matches!(c, '。' | '！' | '？' | '\n' | '!' | '?' | '.'))
                    .map(|s| s.trim())
                    .find(|s| s.chars().count() >= 6)
                    .unwrap_or(transcript.trim());
                suggested_quote = first_sent.chars().take(120).collect();
            }
            if reason.is_empty() {
                reason = if is_en {
                    "This quote directly reveals a concrete friction point or emotional tension in a real moment — ask yourself: why did they react this way, and what underlying job were they really trying to get done?".to_string()
                } else {
                    "这句话直接暴露了用户在真实情境里的具体困扰或情绪波动——你可以顺着这句话追问：他当时为什么会这样说？背后真正想完成什么事？".to_string()
                };
            }
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            return Json(json!({
                "ok": true,
                "quote": suggested_quote,
                "reason": reason,
                "aiPowered": ai_powered
            }))
            .into_response();
        }
        ("save_discovery_card", 1) => {
            let quote = body.get("quote").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let observation = body
                .get("observation")
                .or_else(|| body.get("context"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let interviewee = body
                .get("interviewee")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let transcript = body
                .get("transcript")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string());
            let photo_opt = body
                .get("photoDataUrl")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string());

            if quote.is_empty() && observation.is_empty() {
                return json_err(StatusCode::BAD_REQUEST, "请至少填写「用户引言」和「学生的观察」后再保存发现卡。");
            }
            if !quote.is_empty() {
                ws["steps"][1]["fields"]["一句原话"] = json!(quote);
            }
            if !observation.is_empty() {
                ws["steps"][1]["fields"]["观察到的行为"] = json!(observation);
                // Keep `当时情境` populated cleanly so existing templates/exports stay rich
                ws["steps"][1]["fields"]["当时情境"] = json!(observation);
            }
            if let Some(tr) = transcript {
                if !tr.is_empty() {
                    ws["steps"][1]["interviewTranscript"] = json!(tr);
                }
            }
            if let Some(ph) = photo_opt {
                if !ph.is_empty() {
                    ws["steps"][1]["discoveryPhoto"] = json!(ph);
                }
            }
            sync_active_interview_from_step2(&mut ws, interviewee.as_deref());
            let any_complete = has_any_complete_interview(&ws);
            ws["steps"][1]["canConfirm"] = json!(any_complete);
            let done_count = ws["steps"][1]
                .get("interviews")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter(|r| {
                            !r.get("selectedQuote").and_then(|v| v.as_str()).unwrap_or("").trim().is_empty()
                                && (!r.get("behavior").and_then(|v| v.as_str()).unwrap_or("").trim().is_empty()
                                    || !r.get("context").and_then(|v| v.as_str()).unwrap_or("").trim().is_empty())
                        })
                        .count()
                })
                .unwrap_or(0);
            let who_lbl = interviewee.unwrap_or_else(|| if is_en { "Current Participant".to_string() } else { "当前受访者".to_string() });
            if let Some(notes) = ws.pointer_mut("/steps/1/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Save Participant Discovery Card ({who_lbl})") } else { format!("保存用户发现卡（{who_lbl}）") },
                    "reply": if is_en {
                        format!("Saved the Participant Discovery Card for \"{who_lbl}\" on the right! ({done_count} completed so far — add another interviewee or confirm all discovery cards to continue to Step 03.)")
                    } else {
                        format!("已保存「{who_lbl}」的用户发现卡并同步到右侧！目前共完成 {done_count} 张用户发现卡，你可以继续「+ 新建访谈对象」，或直接确认全部发现卡进入第 03 步。")
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("submit_interview_recording", 1) => {
            let transcript = body.get("transcript").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if transcript.is_empty() {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    if is_en { "Interview transcript cannot be empty" } else { "访谈录音记录不能为空" },
                );
            }
            let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let interviewee = body
                .get("interviewee")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| ws.pointer("/steps/1/fields/访谈对象").and_then(|v| v.as_str()).unwrap_or("").to_string());
            let (quotes, ai) =
                workflow::extract_interview_quotes_with_lang(&transcript, &topic, &interviewee, &model, port, is_en).await;
            let quote_count = quotes.len();
            ws["steps"][1]["interviewTranscript"] = json!(transcript);
            ws["steps"][1]["interviewQuotes"] = json!(quotes);
            sync_active_interview_from_step2(&mut ws, Some(&interviewee));
            if let Some(notes) = ws.pointer_mut("/steps/1/notes").and_then(|v| v.as_array_mut()) {
                let who_disp = if interviewee.is_empty() {
                    if is_en { "Current Participant".to_string() } else { "当前受访者".to_string() }
                } else {
                    interviewee
                };
                notes.push(json!({
                    "value": if is_en { format!("Submit Interview Transcript ({who_disp})") } else { format!("提交访谈录音记录（{who_disp}）") },
                    "reply": if is_en {
                        format!("Extracted {quote_count} representative verbatim quotes from the transcript. Pick the most compelling quote below and add the interview context.")
                    } else {
                        format!("已从访谈记录中提炼出 {quote_count} 条代表性受访者原话。请在下方点选最打动你的一句引言，再补充当时情境描述。")
                    },
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("select_interview_quote", 1) => {
            let quote = body.get("quote").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if quote.is_empty() {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    if is_en { "Please select a valid interviewee quote" } else { "请选择一句有效的受访者引言" },
                );
            }
            ws["steps"][1]["fields"]["一句原话"] = json!(quote);
            sync_active_interview_from_step2(&mut ws, None);
            let has_scene = !ws.pointer("/steps/1/fields/当时情境").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            let any_complete = has_any_complete_interview(&ws);
            ws["steps"][1]["canConfirm"] = json!(has_scene || any_complete);
            if let Some(notes) = ws.pointer_mut("/steps/1/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Selected Quote: \"{quote}\"") } else { format!("选用受访者引言：「{quote}」") },
                    "reply": if is_en {
                        "Added this quote to the Participant Discovery Card (2-2) on the right. Add or verify \"What Happened\" and any field photos next."
                    } else {
                        "已将该引言填入右侧人物发现卡（2-2）。请继续补充或核对「当时情境」与现场照片。"
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("submit_discovery_description", 1) => {
            let scene = body.get("scene").and_then(|v| v.as_str()).unwrap_or("").trim();
            let behavior = body.get("behavior").and_then(|v| v.as_str()).unwrap_or("").trim();
            let interviewee = body.get("interviewee").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty());
            if !scene.is_empty() {
                ws["steps"][1]["fields"]["当时情境"] = json!(scene);
            }
            if !behavior.is_empty() {
                ws["steps"][1]["fields"]["观察到的行为"] = json!(behavior);
            }
            sync_active_interview_from_step2(&mut ws, interviewee);
            let has_q = !ws.pointer("/steps/1/fields/一句原话").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            let has_s = !ws.pointer("/steps/1/fields/当时情境").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            ws["steps"][1]["canConfirm"] = json!((has_q && has_s) || has_any_complete_interview(&ws));
            if let Some(notes) = ws.pointer_mut("/steps/1/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { "Update interview context & observed behavior" } else { "更新当时情境与行为描述" },
                    "reply": if is_en {
                        "Participant Discovery Card (2-2) updated! Click \"+ Add Interview\" to interview another participant, or click \"Confirm Step\"."
                    } else {
                        "右侧人物发现卡（2-2）已实时更新！你可以继续点击「+ 新增一场访谈」采访下一位受访者，或点击「确认本步成果」。"
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("upload_discovery_photo", 1) => {
            let data_url = body.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(q) = body.get("quote").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                ws["steps"][1]["fields"]["一句原话"] = json!(q);
            }
            if let Some(obs) = body.get("observation").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                ws["steps"][1]["fields"]["观察到的行为"] = json!(obs);
            }
            ws["steps"][1]["discoveryPhoto"] = json!(data_url);
            sync_active_interview_from_step2(&mut ws, None);
        }
        ("add_interview", 1) => {
            // Save current active interview first, then append a brand-new blank interview!
            sync_active_interview_from_step2(&mut ws, None);
            let next_num = ws["steps"][1]
                .get("interviews")
                .and_then(|v| v.as_array())
                .map(|a| a.len() + 1)
                .unwrap_or(1);
            let custom_name = body
                .get("interviewee")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| if is_en { format!("Participant {next_num}") } else { format!("受访者 {next_num}") });
            let new_id = format!("int-{}", uuid::Uuid::new_v4());
            let new_rec = json!({
                "id": new_id,
                "index": next_num,
                "interviewee": custom_name,
                "transcript": "",
                "quoteOptions": [],
                "selectedQuote": "",
                "context": "",
                "behavior": "",
                "photoDataUrl": "",
                "createdAt": chrono::Utc::now().to_rfc3339()
            });
            if ws["steps"][1].get("interviews").and_then(|v| v.as_array()).is_none() {
                ws["steps"][1]["interviews"] = json!([]);
            }
            if let Some(arr) = ws["steps"][1]["interviews"].as_array_mut() {
                // Always preserve existing participants when adding a new one (never overwrite arr[0])
                arr.push(new_rec);
            }
            load_interview_into_step2(&mut ws, &new_id);
            ws["steps"][1]["fields"]["访谈对象"] = json!(custom_name);
            ws["steps"][1]["liveTranscript"] = json!("");
            if let Some(notes) = ws.pointer_mut("/steps/1/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Add Interview #{next_num} ({custom_name})") } else { format!("新增第 {next_num} 场访谈（{custom_name}）") },
                    "reply": if is_en {
                        format!("Opened Interview #{next_num} ({custom_name}) with a fresh recording workspace while preserving all previous interviews and discovery cards.")
                    } else {
                        format!("已开启第 {next_num} 场访谈（{custom_name}），录音区与发现卡已重置为空白，原有访谈与发现卡已完整保留。")
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("select_interview", 1) => {
            let target_id = body.get("interviewId").and_then(|v| v.as_str()).unwrap_or("").trim();
            if target_id.is_empty() {
                return json_err(StatusCode::BAD_REQUEST, "缺少访谈 ID");
            }
            sync_active_interview_from_step2(&mut ws, None);
            load_interview_into_step2(&mut ws, target_id);
        }
        ("update_interview_meta", 1) => {
            sync_active_interview_from_step2(&mut ws, None);
            let active_id_srv = ws["steps"][1]
                .get("activeInterviewId")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let target_id = body
                .get("interviewId")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| active_id_srv.clone());
            let name = body.get("interviewee").and_then(|v| v.as_str()).unwrap_or("").trim();
            if !name.is_empty() {
                if let Some(arr) = ws["steps"][1]["interviews"].as_array_mut() {
                    let mut matched = false;
                    for rec in arr.iter_mut() {
                        if rec.get("id").and_then(|v| v.as_str()) == Some(target_id.as_str()) {
                            rec["interviewee"] = json!(name);
                            matched = true;
                        }
                    }
                    if !matched && !arr.is_empty() {
                        let fallback_idx = arr
                            .iter()
                            .position(|r| r.get("id").and_then(|v| v.as_str()) == Some(active_id_srv.as_str()))
                            .unwrap_or(0);
                        arr[fallback_idx]["interviewee"] = json!(name);
                    }
                }
                ws["steps"][1]["fields"]["访谈对象"] = json!(name);
            }
        }
        ("delete_interview", 1) => {
            let target_id = body.get("interviewId").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if let Some(arr) = ws["steps"][1].get_mut("interviews").and_then(|v| v.as_array_mut()) {
                if arr.len() > 1 {
                    arr.retain(|r| r.get("id").and_then(|v| v.as_str()) != Some(target_id.as_str()));
                    for (idx_i, r) in arr.iter_mut().enumerate() {
                        r["index"] = json!(idx_i + 1);
                    }
                }
            }
            let first_id = ws["steps"][1]
                .pointer("/interviews/0/id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if !first_id.is_empty() {
                load_interview_into_step2(&mut ws, &first_id);
            }
        }
        ("synthesize_personas", 2) => {
            let count = body.get("count").and_then(|v| v.as_u64()).unwrap_or(3).clamp(1, 6) as usize;
            let append = body.get("append").and_then(|v| v.as_bool()).unwrap_or(false);
            let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let who_base = ws.pointer("/steps/0/fields/目标用户").and_then(|v| v.as_str()).unwrap_or("核心用户").to_string();
            let prob_base = ws.pointer("/steps/0/fields/遇到的问题").and_then(|v| v.as_str()).unwrap_or("日常痛点").to_string();

            let mut interview_evidence: Vec<String> = Vec::new();
            if let Some(arr) = ws.pointer("/steps/1/interviews").and_then(|v| v.as_array()) {
                for (i, rec) in arr.iter().enumerate() {
                    let who_i = rec.get("interviewee").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let q = rec.get("selectedQuote").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let ctx = rec.get("context").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let beh = rec.get("behavior").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if !q.is_empty() || !ctx.is_empty() || !who_i.is_empty() {
                        interview_evidence.push(format!(
                            "受访者{}（{}）：原话「{}」；情境：{}；行为：{}",
                            i + 1,
                            if who_i.is_empty() { "匿名" } else { who_i },
                            q,
                            ctx,
                            beh
                        ));
                    }
                }
            }
            if interview_evidence.is_empty() {
                let q = ws.pointer("/steps/1/fields/一句原话").and_then(|v| v.as_str()).unwrap_or("");
                let ctx = ws.pointer("/steps/1/fields/当时情境").and_then(|v| v.as_str()).unwrap_or("");
                if !q.is_empty() || !ctx.is_empty() {
                    interview_evidence.push(format!("受访者1：原话「{q}」；情境：{ctx}"));
                }
            }
            let evidence_block = if interview_evidence.is_empty() {
                format!("项目主题：{topic}；目标用户：{who_base}；问题：{prob_base}")
            } else {
                interview_evidence.join("\n")
            };

            let existing_names: Vec<String> = ws["steps"][2]
                .get("personaCandidates")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.get("name").and_then(|s| s.as_str()).map(|s| s.to_string())).collect())
                .unwrap_or_default();

            let req_count = if append { 1 } else { count };
            let schema = json!({
                "type": "object",
                "required": ["personas"],
                "properties": {
                    "personas": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["name", "tagline", "gender", "age", "role", "summary", "coreNeed", "scene", "barrier", "outcome"],
                            "properties": {
                                "name": { "type": "string" },
                                "tagline": { "type": "string" },
                                "gender": { "type": "string" },
                                "age": { "type": "string" },
                                "role": { "type": "string" },
                                "summary": { "type": "string" },
                                "coreNeed": { "type": "string" },
                                "scene": { "type": "string" },
                                "barrier": { "type": "string" },
                                "outcome": { "type": "string" }
                            }
                        }
                    }
                }
            });
            let avoid_str = if append && !existing_names.is_empty() {
                if is_en {
                    format!("\nNote: Generate 1 distinct sub-segment user persona from a completely different angle than existing personas ({}).", existing_names.join(", "))
                } else {
                    format!("\n注意：请生成 1 个与已有画像（{}）完全不同角度的细分典型用户画像。", existing_names.join("、"))
                }
            } else {
                String::new()
            };
            let prompt = if is_en {
                format!(
                    "Based on the Design Thinking project definition and interview evidence below, synthesize {req_count} authentic, distinct candidate user personas in English strictly within the core target user group:\n\
                    [Project Topic] {topic}\n\
                    [Core Target Users (Hard Constraint: ALL {req_count} personas must belong to this group)] {who_base}\n\
                    [Core Problem] {prob_base}\n\
                    [Interview Evidence]\n{evidence_block}{avoid_str}\n\
                    Rules:\n\
                    1. Every persona's role, age, and scene must genuinely belong to \"{who_base}\" while highlighting different habits, frequencies, or friction angles.\n\
                    2. Return JSON {{\"personas\": [...]}} with exactly {req_count} items, each containing: name (first name or realistic name without tag), tagline (2-5 word archetype tag), gender (Female or Male), age (realistic age matching \"{who_base}\", e.g. \"22\" or \"35\"), role (specific role within \"{who_base}\"), summary (concise 1-sentence positioning), coreNeed, scene, barrier, outcome."
                )
            } else {
                format!(
                    "请基于以下设计思维项目定义与访谈证据，综合提炼 {req_count} 个真实可信、且**全部严格属于【核心目标用户】群体内部**的细分候选用户画像（中文，每个画像侧重不同细分场景或痛点）：\n\
                    【项目主题】{topic}\n\
                    【核心目标用户（硬性约束：全部 {req_count} 个画像都必须属于此人群，禁止偏离到无关人群）】{who_base}\n\
                    【核心待解决问题】{prob_base}\n\
                    【访谈证据】\n{evidence_block}{avoid_str}\n\
                    重要规则：\n\
                    1. 全部 {req_count} 个候选画像的身份（role）、年龄（age）和场景（scene）必须严格符合「{who_base}」这一目标群体，只是在该群体内部体现不同的行为习惯、使用频次或痛点侧重。\n\
                    2. 请返回 JSON 对象 {{\"personas\": [...]}}，严格包含 {req_count} 项，每项包含：name（只写中国人的姓名或称呼，不要带标签）、tagline（4-8 字细分特征标签）、gender（男或女）、age（与目标用户「{who_base}」相符的真实年龄，如「22岁」「35岁」）、role（具体身份与职业，必须属于「{who_base}」）、summary（40字以内一句话定位）、coreNeed、scene、barrier、outcome。每个画像必须是不同的中国人。"
                )
            };

            let mut generated: Vec<Value> = Vec::new();
            let mut ai_powered = false;
            if !model.trim().is_empty() {
                let sys_p = workflow::system_prompt_for_lang(&active_ws_lang);
                if let Ok(res) = ollama::generate_json(&model, port, &sys_p, &prompt, schema, 0.4, 1800).await {
                    if let Some(arr) = res.get("personas").and_then(|v| v.as_array()) {
                        for item in arr.iter().take(req_count) {
                            let raw_name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
                            let (person_name, tag_from_name) = workflow::split_persona_name(raw_name);
                            let tagline_s = {
                                let t = item.get("tagline").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                                if t.is_empty() { tag_from_name } else { t }
                            };
                            let display_name = if tagline_s.is_empty() { person_name.clone() } else { format!("{person_name} · {tagline_s}") };
                            let name = display_name.as_str();
                            if !person_name.is_empty() {
                                generated.push(json!({
                                    "id": format!("per-{}", uuid::Uuid::new_v4()),
                                    "personName": person_name,
                                    "tagline": tagline_s,
                                    "gender": item.get("gender").and_then(|v| v.as_str()).unwrap_or("").trim(),
                                    "age": item.get("age").and_then(|v| v.as_str()).unwrap_or("").trim(),
                                    "name": name,
                                    "role": item.get("role").and_then(|v| v.as_str()).unwrap_or(&who_base).trim(),
                                    "summary": item.get("summary").and_then(|v| v.as_str()).unwrap_or("").trim(),
                                    "coreNeed": item.get("coreNeed").and_then(|v| v.as_str()).unwrap_or("").trim(),
                                    "scene": item.get("scene").and_then(|v| v.as_str()).unwrap_or("").trim(),
                                    "barrier": item.get("barrier").and_then(|v| v.as_str()).unwrap_or(&prob_base).trim(),
                                    "outcome": item.get("outcome").and_then(|v| v.as_str()).unwrap_or("").trim(),
                                    "version": 1,
                                    "discussionNotes": ""
                                }));
                            }
                        }
                        if !generated.is_empty() {
                            ai_powered = true;
                        }
                    }
                }
            }
            // Guarantee exact req_count personas (pad with distinct archetypes if LLM returned fewer)
            let archetypes_zh = [
                ("高频刚需核心型", "每天都会遇到该痛点，最渴望省心直接的解决方式", "降低操作门槛并快速完成核心任务", "日常高频使用场景", "现有工具步骤繁琐且缺少即时反馈", "3步内轻松完成目标并获得安心感"),
                ("谨慎观望痛点型", "曾多次尝试现有方案但受挫，对信任感和容错率要求高", "获得清晰引导与可信赖的同伴/家人支持", "遇到突发困扰或不确定情境时", "信息不透明导致犹豫不敢下手", "每一步都有明确反馈与兜底保障"),
                ("深度协同拓展型", "不仅自己使用，还希望带动身边人共同参与或长期坚持", "建立持续激励机制与社区/团队协同体验", "多人互动或长期养成习惯场景", "缺乏持续动力与协同工具", "形成正向循环并乐于分享推荐"),
                ("边缘特殊情境型", "在时间紧、光线差或行动不便等极限条件下需要无障碍支持", "单手/语音极简操作与零学习成本体验", "外出、夜间或紧急突发场景", "传统交互在特殊场景下完全失效", "任何环境下都能 1 秒触发有效帮助"),
            ];
            let archetypes_en = [
                ("High-Frequency Core", "Encounters this friction daily and wants a direct, low-effort workflow", "Reduce friction and complete core tasks reliably", "Daily high-frequency routine scenario", "Existing tools require too many steps and lack instant feedback", "Finish the task within 3 clear steps with confidence"),
                ("Cautious Trust-Seeker", "Has been frustrated by existing workarounds and values clarity and error recovery", "Receive step-by-step guidance and trustworthy peer support", "Uncertain or unexpected high-stress moments", "Opaque information causes hesitation and fear of mistakes", "Clear feedback and a safety net at every step"),
                ("Collaborative Champion", "Wants not only personal utility but also seamless collaboration with peers", "Build sustainable momentum and shared team/community workflows", "Multi-person coordination or long-term habit-building", "Lack of shared visibility and collaborative momentum", "Create a positive loop that peers enjoy adopting together"),
                ("Edge-Case Responder", "Needs accessible, zero-friction support under tight time or constrained conditions", "One-tap or voice-first operation with zero learning curve", "On-the-go, low-attention, or urgent moments", "Conventional interfaces fail under real-world constraints", "Trigger effective help within seconds anywhere"),
            ];
            let archetypes = if is_en { &archetypes_en } else { &archetypes_zh };
            let start_idx = if append { existing_names.len() } else { 0 };
            while generated.len() < req_count {
                let k = generated.len();
                let (tag, sum, need, sc, bar, out) = archetypes[(start_idx + k) % archetypes.len()];
                let p_name = if is_en {
                    format!("Persona {}", start_idx + k + 1)
                } else {
                    format!("典型用户{}", start_idx + k + 1)
                };
                let summary_str = if is_en {
                    format!("{tag} user around \"{}\": {sum}", if topic.is_empty() { &who_base } else { &topic })
                } else {
                    format!("围绕「{}」的{}典型用户：{}", if topic.is_empty() { &who_base } else { &topic }, tag, sum)
                };
                generated.push(json!({
                    "id": format!("per-{}", uuid::Uuid::new_v4()),
                    "personName": p_name,
                    "tagline": tag,
                    "gender": "",
                    "age": "",
                    "name": format!("{p_name} · {tag}"),
                    "role": who_base,
                    "summary": summary_str,
                    "coreNeed": need,
                    "scene": sc,
                    "barrier": if prob_base.is_empty() { bar } else { &prob_base },
                    "outcome": out,
                    "version": 1,
                    "discussionNotes": ""
                }));
            }

            // Populate structured card details for every newly generated persona so ALL personas display cleanly on the right!
            for cand in generated.iter_mut() {
                let cname = cand.get("name").and_then(|v| v.as_str()).unwrap_or("典型用户").to_string();
                let (det, _) = workflow::generate_persona_details_for(&ws, &cname, Some(cand), "", port).await;
                cand["details"] = det;
            }

            if append {
                if ws["steps"][2].get("personaCandidates").and_then(|v| v.as_array()).is_none() {
                    ws["steps"][2]["personaCandidates"] = json!([]);
                }
                if let Some(arr) = ws["steps"][2]["personaCandidates"].as_array_mut() {
                    arr.extend(generated);
                }
            } else {
                ws["steps"][2]["personaCandidates"] = json!(generated);
                ws["steps"][2]["personaConfirmed"] = json!(false);
            }
            if let Some(first) = ws["steps"][2].pointer("/personaCandidates/0").cloned() {
                let fname = first.get("name").and_then(|v| v.as_str()).unwrap_or("典型用户");
                let fpname = first.get("personName").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or(fname);
                ws["steps"][2]["activePersonaId"] = first.get("id").cloned().unwrap_or(Value::Null);
                ws["steps"][2]["personaChosen"] = json!(fname);
                ws["steps"][2]["fields"]["画像名称"] = json!(fpname);
                ws["steps"][2]["fields"]["目标用户"] = first.get("role").cloned().unwrap_or_else(|| json!(""));
                ws["steps"][2]["fields"]["核心需求"] = first.get("coreNeed").cloned().unwrap_or_else(|| json!(""));
                ws["steps"][2]["fields"]["具体场景"] = first.get("scene").cloned().unwrap_or_else(|| json!(""));
                ws["steps"][2]["fields"]["核心阻碍"] = first.get("barrier").cloned().unwrap_or_else(|| json!(""));
                ws["steps"][2]["fields"]["期望结果"] = first.get("outcome").cloned().unwrap_or_else(|| json!(""));
                if let Some(det) = first.get("details") {
                    ws["steps"][2]["personaDetails"] = det.clone();
                }
            }
            let total_now = ws["steps"][2].get("personaCandidates").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
            if let Some(notes) = ws.pointer_mut("/steps/2/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en {
                        if append { "Add 1 additional user persona".to_string() } else { format!("Synthesize {total_now} user personas from interviews") }
                    } else if append {
                        "追加 1 个细分候选用户画像".to_string()
                    } else {
                        format!("基于访谈综合生成 {total_now} 个候选用户画像")
                    },
                    "reply": if is_en {
                        format!("Synthesized {total_now} user persona(s) from your interview evidence! Generate/upload portraits or click \"Iterate Persona\" to refine details, then click \"Confirm Personas\".")
                    } else {
                        format!("已综合前序访谈证据生成共 {total_now} 个用户画像并全部平铺展示！可在每张画像卡内生成/上传照片或点击「迭代此画像」打磨细节，满意后点击「确认用户画像」。")
                    },
                    "aiPowered": ai_powered,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("confirm_personas_stage", 2) => {
            ws["steps"][2]["personaConfirmed"] = json!(true);
            if ws["steps"][2].get("personaChosen").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                if let Some(first) = ws["steps"][2].pointer("/personaCandidates/0").cloned() {
                    let fname = first.get("name").and_then(|v| v.as_str()).unwrap_or("典型用户");
                    let fpname = first.get("personName").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or(fname);
                    ws["steps"][2]["activePersonaId"] = first.get("id").cloned().unwrap_or(Value::Null);
                    ws["steps"][2]["personaChosen"] = json!(fname);
                    ws["steps"][2]["fields"]["画像名称"] = json!(fpname);
                    ws["steps"][2]["fields"]["目标用户"] = first.get("role").cloned().unwrap_or_else(|| json!(""));
                    ws["steps"][2]["fields"]["核心需求"] = first.get("coreNeed").cloned().unwrap_or_else(|| json!(""));
                    ws["steps"][2]["fields"]["具体场景"] = first.get("scene").cloned().unwrap_or_else(|| json!(""));
                    ws["steps"][2]["fields"]["核心阻碍"] = first.get("barrier").cloned().unwrap_or_else(|| json!(""));
                    ws["steps"][2]["fields"]["期望结果"] = first.get("outcome").cloned().unwrap_or_else(|| json!(""));
                    if let Some(det) = first.get("details") {
                        ws["steps"][2]["personaDetails"] = det.clone();
                    }
                }
            }
            if let Some(notes) = ws.pointer_mut("/steps/2/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { "Confirm User Personas -> Enter HMW Framing" } else { "确认用户画像，进入 HMW 问题定义" },
                    "reply": if is_en {
                        "User personas confirmed! Next, write an open-ended \"How might we...\" draft based on your persona, and I will generate 3 HMW rewrites for your team to compare."
                    } else {
                        "用户画像已确认！现在进入第二阶段：请基于以上用户画像，用「我们如何能够……」写下一条 HMW 问题原稿，我会提供 3 个开放式改写供小组定稿。"
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("reopen_personas_stage", 2) => {
            ws["steps"][2]["personaConfirmed"] = json!(false);
        }
        ("select_persona_candidate", 2) => {
            let pid = body.get("personaId").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let found = ws["steps"][2]
                .get("personaCandidates")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().find(|p| p.get("id").and_then(|x| x.as_str()) == Some(pid.as_str())))
                .cloned();
            if let Some(mut p) = found {
                let name = p.get("name").and_then(|v| v.as_str()).unwrap_or("典型用户").to_string();
                let person_name = p
                    .get("personName")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| workflow::split_persona_name(&name).0);
                let role = p.get("role").and_then(|v| v.as_str()).unwrap_or(&name).to_string();
                let need = p.get("coreNeed").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let scene = p.get("scene").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let barrier = p.get("barrier").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let outcome = p.get("outcome").and_then(|v| v.as_str()).unwrap_or("").to_string();
                ws["steps"][2]["activePersonaId"] = json!(pid);
                ws["steps"][2]["personaChosen"] = json!(name);
                ws["steps"][2]["fields"]["画像名称"] = json!(person_name);
                ws["steps"][2]["fields"]["目标用户"] = json!(role);
                ws["steps"][2]["fields"]["核心需求"] = json!(need);
                ws["steps"][2]["fields"]["具体场景"] = json!(scene);
                ws["steps"][2]["fields"]["核心阻碍"] = json!(barrier);
                ws["steps"][2]["fields"]["期望结果"] = json!(outcome);
                ws["steps"][2]["personaPhoto"] = p.get("photoDataUrl").cloned().unwrap_or_else(|| json!(""));
                let has_details = p.get("details").and_then(|v| v.as_object()).map(|o| !o.is_empty()).unwrap_or(false);
                if has_details {
                    ws["steps"][2]["personaDetails"] = p.get("details").cloned().unwrap_or(Value::Null);
                } else {
                    let (details, _) = workflow::generate_persona_details_for(&ws, &name, Some(&p), &model, port).await;
                    ws["steps"][2]["personaDetails"] = details.clone();
                    p["details"] = details;
                    if let Some(arr) = ws["steps"][2]["personaCandidates"].as_array_mut() {
                        for item in arr.iter_mut() {
                            if item.get("id").and_then(|x| x.as_str()) == Some(pid.as_str()) {
                                *item = p.clone();
                                break;
                            }
                        }
                    }
                }
            }
        }
        ("upload_persona_photo", 2) => {
            let data_url = body.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let pid = body
                .get("personaId")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| ws["steps"][2].get("activePersonaId").and_then(|v| v.as_str()).unwrap_or("").to_string());
            ws["steps"][2]["personaPhoto"] = json!(data_url);
            if let Some(arr) = ws["steps"][2].get_mut("personaCandidates").and_then(|v| v.as_array_mut()) {
                for item in arr.iter_mut() {
                    if item.get("id").and_then(|x| x.as_str()) == Some(pid.as_str()) {
                        item["photoDataUrl"] = json!(data_url);
                        break;
                    }
                }
            }
        }
        ("generate_persona_photo", 2) => {
            let pid = body
                .get("personaId")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| ws["steps"][2].get("activePersonaId").and_then(|v| v.as_str()).unwrap_or("").to_string());
            let target_cand = ws["steps"][2]
                .get("personaCandidates")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().find(|p| p.get("id").and_then(|x| x.as_str()) == Some(pid.as_str())))
                .cloned();
            let name = target_cand.as_ref().and_then(|p| p.get("personName").or_else(|| p.get("name"))).and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/2/personaDetails/姓名").and_then(|v| v.as_str()))
                .or_else(|| ws.pointer("/steps/2/fields/画像名称").and_then(|v| v.as_str()))
                .unwrap_or("典型用户")
                .to_string();
            let role = target_cand.as_ref().and_then(|p| p.get("role")).and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/2/fields/目标用户").and_then(|v| v.as_str()))
                .unwrap_or(&name)
                .to_string();
            let scene = target_cand.as_ref().and_then(|p| p.get("scene")).and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/2/fields/具体场景").and_then(|v| v.as_str()))
                .unwrap_or("")
                .to_string();
            let gender_raw = target_cand.as_ref().and_then(|p| p.get("gender").or_else(|| p.pointer("/details/性别"))).and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/2/personaDetails/性别").and_then(|v| v.as_str()))
                .unwrap_or("")
                .to_string();
            let age_raw = target_cand.as_ref().and_then(|p| p.get("age").or_else(|| p.pointer("/details/年龄"))).and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/2/personaDetails/年龄").and_then(|v| v.as_str()))
                .unwrap_or("")
                .to_string();
            let job = target_cand.as_ref().and_then(|p| p.pointer("/details/职位").or_else(|| p.get("role"))).and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/2/personaDetails/职位").and_then(|v| v.as_str()))
                .unwrap_or(&role)
                .to_string();

            let gender_inferred = if gender_raw.contains('女') {
                "女"
            } else if gender_raw.contains('男') {
                "男"
            } else {
                workflow::infer_gender(&format!("{name}{role}{job}"))
            };
            let g_en = if gender_inferred == "女" {
                "modern Chinese woman"
            } else if gender_inferred == "男" {
                "modern Chinese man"
            } else {
                "modern Chinese person"
            };
            let age_en = workflow::parse_age(&age_raw)
                .or_else(|| workflow::parse_age(&role))
                .map(|a| format!("{a}-year-old "))
                .unwrap_or_default();

            let models_dir = &state.store.models_dir;
            let seed = (uuid::Uuid::new_v4().as_u128() % 2_000_000_000) as u64;
            let portrait_prompt = format!(
                "Realistic candid editorial portrait photograph of a {age_en}{g_en} living in modern China (role: {job}, setting: {scene}), wearing modern everyday casual or workplace attire, warm authentic expression, natural indoor daylight, 35mm DSLR photography, realistic skin texture, shallow depth of field, strictly no hanfu, no traditional costume, no cartoon, no text."
            );
            match image::generate_with_flux2_klein(
                &state.store.root_dir,
                models_dir,
                &portrait_prompt,
                "",
                512,
                512,
                4,
                1.0,
                Some(seed as i64),
                None,
                0.75,
            )
            .await
            {
                Ok(val) => {
                    if let Some(data_url) = val.get("dataUrl").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                        ws["steps"][2]["personaPhoto"] = json!(data_url);
                        if let Some(arr) = ws["steps"][2].get_mut("personaCandidates").and_then(|v| v.as_array_mut()) {
                            for item in arr.iter_mut() {
                                if item.get("id").and_then(|x| x.as_str()) == Some(pid.as_str()) {
                                    item["photoDataUrl"] = json!(data_url);
                                    break;
                                }
                            }
                        }
                    } else {
                        return json_err(StatusCode::BAD_GATEWAY, "FLUX.2 Klein 4B 未返回有效肖像数据");
                    }
                }
                Err(e) => return json_err(StatusCode::BAD_GATEWAY, e),
            }
        }
        ("iterate_single_persona", 2) => {
            let pid = body.get("personaId").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if pid.is_empty() || feedback.is_empty() {
                return json_err(StatusCode::BAD_REQUEST, "请先选择要迭代的用户画像并输入或录音讨论意见");
            }
            let found = ws["steps"][2]
                .get("personaCandidates")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().position(|p| p.get("id").and_then(|x| x.as_str()) == Some(pid.as_str())));
            let Some(index) = found else {
                return json_err(StatusCode::NOT_FOUND, "未找到该候选用户画像");
            };
            let step = &ws["steps"][2];
            let p = &step["personaCandidates"][index];
            let schema = json!({
                "type": "object",
                "required": ["name", "tagline", "gender", "age", "role", "summary", "coreNeed", "scene", "barrier", "outcome"],
                "properties": {
                    "name": { "type": "string" },
                    "tagline": { "type": "string" },
                    "gender": { "type": "string" },
                    "age": { "type": "string" },
                    "role": { "type": "string" },
                    "summary": { "type": "string" },
                    "coreNeed": { "type": "string" },
                    "scene": { "type": "string" },
                    "barrier": { "type": "string" },
                    "outcome": { "type": "string" }
                }
            });
            let persona_brief = json!({
                "name": p.get("personName").or_else(|| p.get("name")).and_then(|v| v.as_str()).unwrap_or(""),
                "tagline": p.get("tagline").and_then(|v| v.as_str()).unwrap_or(""),
                "gender": p.get("gender").and_then(|v| v.as_str()).unwrap_or(""),
                "age": p.get("age").and_then(|v| v.as_str()).unwrap_or(""),
                "role": p.get("role").and_then(|v| v.as_str()).unwrap_or(""),
                "summary": p.get("summary").and_then(|v| v.as_str()).unwrap_or(""),
                "coreNeed": p.get("coreNeed").and_then(|v| v.as_str()).unwrap_or(""),
                "scene": p.get("scene").and_then(|v| v.as_str()).unwrap_or(""),
                "barrier": p.get("barrier").and_then(|v| v.as_str()).unwrap_or(""),
                "outcome": p.get("outcome").and_then(|v| v.as_str()).unwrap_or(""),
            });
            let prompt = if is_en {
                format!(
                    "Revise only the fields supported by specific corrections. Team suggestions are not interview facts. Leave unsupported fields unchanged. Reply in English.\n\
                    [Current Persona] {persona_brief}\n\
                    [Team Feedback]\n{feedback}\n\
                    Output updated JSON (name without tag, tagline of 2-5 words, plus gender, age, role, summary, coreNeed, scene, barrier, outcome)."
                )
            } else {
                format!(
                    "仅依据明确的更正修改对应画像字段。小组建议不能当作受访者事实，缺少依据时保留原值。中文输出。\n\
                    【原画像】{}\n\
                    【小组讨论与迭代意见】\n{}\n\
                    请输出更新后的 JSON（name 只写中国人姓名或称呼，tagline 为 4-8 字类型标签，另含 gender, age, role, summary, coreNeed, scene, barrier, outcome）。",
                    persona_brief, feedback
                )
            };
            let revision = if model.trim().is_empty() || step["confirmed"] == true {
                None
            } else {
                let sys_p = workflow::system_prompt_for_lang(&active_ws_lang);
                ollama::generate_json(&model, port, &sys_p, &prompt, schema, 0.35, 700).await.ok()
            };
            apply_persona_iteration(&mut ws, index, &feedback, revision.as_ref(), is_en, port).await;
        }
        ("choose_persona_focus", 2) => {
            let focus = body.get("focus").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let (details, ai) = workflow::generate_persona_details(&ws, &focus, &model, port).await;
            ws["steps"][2]["personaChosen"] = json!(focus);
            ws["steps"][2]["personaDetails"] = details;
            if let Some(notes) = ws.pointer_mut("/steps/2/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Confirm Persona Focus · {focus}") } else { format!("确认画像侧重点 · {focus}") },
                    "reply": if is_en {
                        "Generated the A1 Landscape User Persona Card (3-1). Review the fields and send \"HMW Draft: How might we...\"."
                    } else {
                        "已生成 A1 横版用户画像卡（3-1）。请继续核对字段并发送「HMW 原稿：……」。"
                    },
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("choose_hmw", 2) => {
            let raw_text = body
                .get("text")
                .or_else(|| body.get("value"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let text = if !raw_text.is_empty() {
                raw_text
            } else {
                ws.pointer("/steps/2/hmwRewrites/0")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string()
            };
            if text.is_empty() {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    if is_en { "Please select or enter a valid HMW question" } else { "请先选择或输入一条有效的 HMW 问题定义" },
                );
            }
            ws["steps"][2]["hmwChoice"] = json!(text);
            let has_persona = ws.pointer("/steps/2/personaChosen").and_then(|v| v.as_str()).is_some();
            if has_persona && !text.is_empty() {
                ws["steps"][2]["ready"] = json!(true);
                ws["steps"][2]["canConfirm"] = json!(true);
            }
            if let Some(notes) = ws.pointer_mut("/steps/2/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Selected HMW: {text}") } else { format!("选定本轮 HMW：{text}") },
                    "reply": if is_en {
                        format!("Finalized HMW: \"{text}\". HMW Card (3-2) is updated on the right — click \"Confirm Step\" to proceed to Step 04 Ideation!")
                    } else {
                        format!("已定稿本轮 HMW：「{text}」。右侧已同步 HMW 卡（3-2），核对无误后点击「确认本步成果」解锁第 04 步创意发散！")
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("ideas_phase", 3) => {
            let phase = body.get("phase").and_then(|v| v.as_str()).unwrap_or("start");
            ws["steps"][3]["ideas"]["phase"] = json!(phase);
        }
        ("ideas_seed", 3) => {
            let seed = body.get("seed").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let method = ws.pointer("/steps/3/ideas/method").and_then(|v| v.as_str()).unwrap_or("S · 替换").to_string();
            let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let (q, _) = workflow::generate_scamper_question_with_lang(&seed, &method, &hmw, &model, port, is_en).await;
            ws["steps"][3]["ideas"]["seed"] = json!(seed);
            ws["steps"][3]["ideas"]["phase"] = json!("scamper");
            ws["steps"][3]["ideas"]["scamperQuestion"] = json!(q);
        }
        ("ideas_scamper_method", 3) => {
            let method = body.get("method").and_then(|v| v.as_str()).unwrap_or("S · 替换").to_string();
            let seed = ws.pointer("/steps/3/ideas/seed").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let (q, _) = workflow::generate_scamper_question_with_lang(&seed, &method, &hmw, &model, port, is_en).await;
            ws["steps"][3]["ideas"]["method"] = json!(method);
            ws["steps"][3]["ideas"]["scamperQuestion"] = json!(q);
        }
        ("ideas_vote", 3) => {
            let text = body.get("text").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let delta = body.get("delta").and_then(|v| v.as_i64()).unwrap_or(1);
            if let Some(votes) = ws.pointer_mut("/steps/3/ideas/votes").and_then(|v| v.as_object_mut()) {
                let cur = votes.get(&text).and_then(|v| v.as_i64()).unwrap_or(0);
                votes.insert(text, json!((cur + delta).max(0)));
            }
        }
        ("ideas_select_winner", 3) => {
            let text = body.get("text").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            ws["steps"][3]["fields"]["一句话点子"] = json!(text);
            ws["steps"][3]["ideas"]["phase"] = json!("usage");
            if let Some(notes) = ws.pointer_mut("/steps/3/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("Selected Winning Idea: {text}") } else { format!("选定胜出点子：{text}") },
                    "reply": if is_en {
                        format!("Selected \"{text}\" as your winning concept! Next, describe in plain words how a user interacts with it step by step (3–4 steps: trigger -> action -> feedback/outcome).")
                    } else {
                        format!("已选定「{text}」作为本轮收敛方案！接下来请用大白话写下「用户怎么一步步用这个方案」——例如：第 1 步怎么打开或遇到什么 → 第 2 步点哪里或怎么操作 → 第 3 步得到什么结果（写 3–4 步即可）。")
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("set_prototype_config", 4) => {
            if let Some(sc) = body.get("scenario").and_then(|v| v.as_str()) {
                ws["steps"][4]["prototypeScenario"] = json!(sc);
            }
            if let Some(st_val) = body.get("style").and_then(|v| v.as_str()) {
                ws["steps"][4]["prototypeStyle"] = json!(st_val);
            }
        }
        ("update_storyboard_frames", 4) => {
            if let Some(frames) = body.get("frames").and_then(|v| v.as_array()) {
                if !frames.is_empty() && frames.len() <= 12 {
                    let existing = ws["steps"][4]
                        .get("storyboardFrames")
                        .and_then(|v| v.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let merged: Vec<Value> = frames
                        .iter()
                        .enumerate()
                        .map(|(i, incoming)| {
                            let mut item = incoming.clone();
                            let incoming_has_img = item
                                .get("dataUrl")
                                .and_then(|v| v.as_str())
                                .map(|s| !s.trim().is_empty())
                                .unwrap_or(false);
                            if !incoming_has_img && existing.len() == frames.len() {
                                if let Some(prev_img) = existing
                                    .get(i)
                                    .and_then(|e| e.get("dataUrl"))
                                    .and_then(|v| v.as_str())
                                    .filter(|s| !s.trim().is_empty())
                                {
                                    if let Some(obj) = item.as_object_mut() {
                                        obj.insert("dataUrl".to_string(), json!(prev_img));
                                    }
                                }
                            }
                            item
                        })
                        .collect();
                    ws["steps"][4]["storyboardFrames"] = json!(merged);
                    upsert_storyboard_gallery_entry(&mut ws, false, None);
                }
            }
        }
        ("select_storyboard_version", 4) => {
            let vid = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("").trim();
            if let Some(found) = ws["steps"][4]
                .get("storyboardGallery")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().find(|item| item.get("id").and_then(|s| s.as_str()) == Some(vid)))
                .cloned()
            {
                ws["steps"][4]["activeStoryboardId"] = json!(vid);
                if let Some(frames) = found.get("frames").cloned() {
                    ws["steps"][4]["storyboardFrames"] = frames;
                }
                if let Some(anchor) = found.get("anchor").and_then(|v| v.as_str()) {
                    ws["steps"][4]["storyboardAnchor"] = json!(anchor);
                }
                if let Some(st_v) = found.get("style").and_then(|v| v.as_str()) {
                    ws["steps"][4]["prototypeStyle"] = json!(st_v);
                }
                ws["steps"][4]["prototypeScenario"] = json!("storyboard");
            }
        }
        ("delete_storyboard_version", 4) => {
            let vid = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let was_active = ws.pointer("/steps/4/activeStoryboardId").and_then(|v| v.as_str()) == Some(vid.as_str());
            let mut next_active: Option<Value> = None;
            if let Some(arr) = ws["steps"][4].get_mut("storyboardGallery").and_then(|v| v.as_array_mut()) {
                arr.retain(|item| item.get("id").and_then(|s| s.as_str()) != Some(vid.as_str()));
                if was_active {
                    next_active = arr.last().cloned();
                }
            }
            if was_active {
                if let Some(last) = next_active {
                    ws["steps"][4]["activeStoryboardId"] = last.get("id").cloned().unwrap_or(json!(""));
                    ws["steps"][4]["storyboardFrames"] = last.get("frames").cloned().unwrap_or(json!([]));
                } else {
                    ws["steps"][4]["activeStoryboardId"] = json!("");
                    ws["steps"][4]["storyboardFrames"] = json!([]);
                }
            }
        }
        ("update_ppt_slides", 4) => {
            if let Some(slides) = body.get("slides").and_then(|v| v.as_array()) {
                if !slides.is_empty() && slides.len() <= 12 {
                    ws["steps"][4]["pptSlides"] = json!(slides);
                }
            }
            if let Some(t) = body.get("pptTitle").and_then(|v| v.as_str()) {
                ws["steps"][4]["pptTitle"] = json!(t.trim());
            }
            if let Some(sub) = body.get("pptSubtitle").and_then(|v| v.as_str()) {
                ws["steps"][4]["pptSubtitle"] = json!(sub.trim());
            }
            if let Some(st_v) = body.get("pptStyle").and_then(|v| v.as_str()) {
                ws["steps"][4]["pptStyle"] = json!(st_v.trim());
            }
            upsert_ppt_gallery_entry(&mut ws, false);
        }
        ("select_ppt_version", 4) => {
            let vid = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("").trim();
            if let Some(found) = ws["steps"][4]
                .get("pptGallery")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().find(|item| item.get("id").and_then(|s| s.as_str()) == Some(vid)))
                .cloned()
            {
                ws["steps"][4]["activePptId"] = json!(vid);
                ws["steps"][4]["pptSlides"] = found.get("slides").cloned().unwrap_or(json!([]));
                ws["steps"][4]["pptTitle"] = found.get("title").cloned().unwrap_or(json!(""));
                ws["steps"][4]["pptSubtitle"] = found.get("subtitle").cloned().unwrap_or(json!(""));
                if let Some(st_v) = found.get("style").and_then(|v| v.as_str()) {
                    ws["steps"][4]["pptStyle"] = json!(st_v);
                }
                ws["steps"][4]["prototypeScenario"] = json!("ppt");
            }
        }
        ("delete_ppt_version", 4) => {
            let vid = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let was_active = ws.pointer("/steps/4/activePptId").and_then(|v| v.as_str()) == Some(vid.as_str());
            let mut next_active: Option<Value> = None;
            if let Some(arr) = ws["steps"][4].get_mut("pptGallery").and_then(|v| v.as_array_mut()) {
                arr.retain(|item| item.get("id").and_then(|s| s.as_str()) != Some(vid.as_str()));
                if was_active {
                    next_active = arr.last().cloned();
                }
            }
            if was_active {
                if let Some(last) = next_active {
                    ws["steps"][4]["activePptId"] = last.get("id").cloned().unwrap_or(json!(""));
                    ws["steps"][4]["pptSlides"] = last.get("slides").cloned().unwrap_or(json!([]));
                    ws["steps"][4]["pptTitle"] = last.get("title").cloned().unwrap_or(json!(""));
                    ws["steps"][4]["pptSubtitle"] = last.get("subtitle").cloned().unwrap_or(json!(""));
                } else {
                    ws["steps"][4]["activePptId"] = json!("");
                    ws["steps"][4]["pptSlides"] = json!([]);
                }
            }
        }
        ("delete_prototype_version", 4) => {
            let vid = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("").trim();
            if let Some(arr) = ws["steps"][4].get_mut("prototypeGallery").and_then(|v| v.as_array_mut()) {
                arr.retain(|item| item.get("id").and_then(|s| s.as_str()) != Some(vid));
            }
        }
        ("delete_forma_version", 4) => {
            let vid = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("").trim();
            if let Some(arr) = ws["steps"][4].get_mut("forma3dGallery").and_then(|v| v.as_array_mut()) {
                arr.retain(|item| item.get("id").and_then(|s| s.as_str()) != Some(vid));
            }
        }
        ("regenerate_ppt_slides", 4) => {
            let count = body.get("count").and_then(|v| v.as_u64()).unwrap_or(6) as usize;
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let ppt_style = body
                .get("style")
                .and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/4/pptStyle").and_then(|v| v.as_str()))
                .unwrap_or("modern-deck")
                .to_string();
            let async_job = body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false);

            if async_job {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let bg_state = state.clone();
                let bg_ws_id = id.clone();
                let bg_job_id = job_id.clone();
                let bg_model = model.clone();
                let bg_lang = active_ws_lang.clone();
                let bg_is_en = is_en;
                spawn_with_active_cloud(async move {
                    let Some(mut latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": if bg_is_en { "Workshop not found" } else { "未找到该工作坊" } }));
                        return;
                    };
                    latest_ws["engine"]["lang"] = json!(bg_lang);
                    // Preserve any existing active PPT into gallery before creating a new version
                    if latest_ws["steps"][4].get("pptGallery").and_then(|v| v.as_array()).map(|a| a.is_empty()).unwrap_or(true) {
                        upsert_ppt_gallery_entry(&mut latest_ws, true);
                    }
                    let extra = collect_step_iteration_context(&latest_ws, 4, &feedback);
                    let (deck_title, deck_subtitle, slides) =
                        generate_ppt_slides_llm(&latest_ws, count, &extra, &ppt_style, &bg_model, port).await;
                    let n = slides.len();
                    latest_ws["steps"][4]["pptTitle"] = json!(deck_title);
                    latest_ws["steps"][4]["pptSubtitle"] = json!(deck_subtitle);
                    latest_ws["steps"][4]["pptStyle"] = json!(ppt_style);
                    latest_ws["steps"][4]["pptSlides"] = json!(slides);
                    latest_ws["steps"][4]["prototypeScenario"] = json!("ppt");
                    latest_ws["steps"][4]["canConfirm"] = json!(true);
                    upsert_ppt_gallery_entry(&mut latest_ws, true);
                    if let Some(notes) = latest_ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                        let label = if bg_is_en {
                            if feedback.is_empty() {
                                format!("📊 AI generated {n}-slide project pitch deck")
                            } else {
                                format!("📊 AI generated {n}-slide project pitch deck: {feedback}")
                            }
                        } else if feedback.is_empty() {
                            format!("📊 AI 推理生成 {n} 页项目提案 PPT 大纲")
                        } else {
                            format!("📊 AI 推理生成 {n} 页项目提案 PPT：{feedback}")
                        };
                        notes.push(json!({
                            "value": label,
                            "reply": if bg_is_en {
                                format!("Generated a {n}-slide presentation outline with key takeaways, speaker notes, and visual prompts, saved as a new version on the Prototype Board.")
                            } else {
                                format!("已推理生成 {n} 页 PPT 大纲、核心要点、演讲备注与配图提示词，并保存为新版本，可在右侧原型展示板随时浏览。")
                            },
                            "aiPowered": true,
                            "timestamp": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    if let Some(msg) = cloud_llm::active_block_error() {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": msg }));
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut latest_ws) {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": format!("保存工作坊数据失败: {e}") }));
                        return;
                    }
                    set_async_job(&bg_job_id, json!({ "status": "done", "result": { "workshop": latest_ws } }));
                });
                return (StatusCode::ACCEPTED, Json(json!({ "jobId": job_id, "status": "running" }))).into_response();
            }

            if ws["steps"][4].get("pptGallery").and_then(|v| v.as_array()).map(|a| a.is_empty()).unwrap_or(true) {
                upsert_ppt_gallery_entry(&mut ws, true);
            }
            let extra = collect_step_iteration_context(&ws, 4, &feedback);
            let (deck_title, deck_subtitle, slides) =
                generate_ppt_slides_llm(&ws, count, &extra, &ppt_style, &model, port).await;
            ws["steps"][4]["pptTitle"] = json!(deck_title);
            ws["steps"][4]["pptSubtitle"] = json!(deck_subtitle);
            ws["steps"][4]["pptStyle"] = json!(ppt_style);
            ws["steps"][4]["pptSlides"] = json!(slides);
            ws["steps"][4]["prototypeScenario"] = json!("ppt");
            ws["steps"][4]["canConfirm"] = json!(true);
            upsert_ppt_gallery_entry(&mut ws, true);
        }
        ("infer_storyboard_frame", 4) => {
            let frame_index = body.get("frameIndex").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let live_frames = body.get("frames").and_then(|v| v.as_array()).cloned();
            let async_job = body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false);
            let frame_is_en = is_en;
            let frame_lang = active_ws_lang.clone();

            let run_infer = move |mut target_ws: Value, bg_model: String, bg_port: u16, live_opt: Option<Vec<Value>>| async move {
                target_ws["engine"]["lang"] = json!(frame_lang);
                if let Some(arr) = live_opt {
                    if !arr.is_empty() {
                        target_ws["steps"][4]["storyboardFrames"] = json!(arr);
                    }
                }
                let frames_snapshot = target_ws
                    .pointer("/steps/4/storyboardFrames")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let total = frames_snapshot.len().max(1);
                let idx_clamped = frame_index.min(total - 1);
                let num_label = format!("{:02}", idx_clamped + 1);

                let idea = target_ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let hmw = target_ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let persona = target_ws.pointer("/steps/2/fields/画像名称").and_then(|v| v.as_str())
                    .or_else(|| target_ws.pointer("/steps/0/fields/目标用户").and_then(|v| v.as_str()))
                    .unwrap_or(if frame_is_en { "Target User" } else { "目标用户" })
                    .trim()
                    .to_string();
                let anchor = target_ws.pointer("/steps/4/storyboardAnchor").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();

                let fmt_frame = |i: usize| -> String {
                    let f = &frames_snapshot[i];
                    let ft = f.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let fd = f.get("desc").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let fp = f.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if frame_is_en {
                        format!("Frame {:02} [{}]: {} (Visual: {})", i + 1, ft, fd, fp)
                    } else {
                        format!("第 {:02} 格 [{}]：{}（画面：{}）", i + 1, ft, fd, fp)
                    }
                };
                let prev_ctx = if idx_clamped > 0 {
                    fmt_frame(idx_clamped - 1)
                } else if frame_is_en {
                    "(None — opening frame)".to_string()
                } else {
                    "（无上一格，本格为开篇第 1 格）".to_string()
                };
                let next_ctx = if idx_clamped + 1 < total {
                    fmt_frame(idx_clamped + 1)
                } else if frame_is_en {
                    "(None — closing resolution frame)".to_string()
                } else {
                    "（无下一格，本格为结尾收束格）".to_string()
                };
                let cur_f = &frames_snapshot[idx_clamped];
                let cur_title = cur_f.get("title").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let cur_desc = cur_f.get("desc").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let outline_all: String = (0..total)
                    .map(|i| {
                        let mark = if i == idx_clamped {
                            if frame_is_en { "[<- TARGET FRAME]" } else { "【← 待推演本格】" }
                        } else {
                            ""
                        };
                        let ft = frames_snapshot[i].get("title").and_then(|v| v.as_str()).unwrap_or("");
                        let fd = frames_snapshot[i].get("desc").and_then(|v| v.as_str()).unwrap_or("");
                        format!("{:02}. {}: {} {}", i + 1, ft, fd, mark)
                    })
                    .collect::<Vec<_>>()
                    .join("\n");

                let schema = json!({
                    "type": "object",
                    "required": ["title", "desc", "imagePrompt"],
                    "properties": {
                        "title": { "type": "string" },
                        "desc": { "type": "string" },
                        "imagePrompt": { "type": "string" }
                    }
                });
                let has_existing_desc = cur_desc.chars().count() >= 10;
                let (sys_p, prompt, mut new_title, mut new_desc, mut new_prompt) = if frame_is_en {
                    let task_instruction = if has_existing_desc {
                        format!(
                            "[Expand & Continue] Current draft: \"{cur_desc}\". Keep this opening and genuinely expand the action with concrete user interactions, real-time product/service feedback, and emotional shift (40-75 words, bridging smoothly to the next frame)."
                        )
                    } else {
                        "[Draft New Frame] Currently blank — bridge naturally from the previous frame into the next frame from the protagonist's perspective (35-65 words with concrete actions).".to_string()
                    };
                    let p = format!(
                        "Complete the storyboard scene & visual prompt in English for [Frame {num_label} of {total}].\n\n\
                        [Project Context]\n- Protagonist: {persona}\n- HMW: {hmw}\n- Winning Concept: {idea}\n- Visual Bible: {anchor}\n\n\
                        [Adjacent Frames]\n- Previous: {prev_ctx}\n- Next: {next_ctx}\n- Current Frame: Title \"{cur_title}\", Desc \"{cur_desc}\"\n\n\
                        {task_instruction}\n\n\
                        [Full Outline]\n{outline_all}\n\n\
                        [Strict Output]\n1. title: \"{num_label} · 2-5 word title\".\n2. desc: concrete English scene description.\n3. imagePrompt: 20-40 word clean single-shot black-and-white pencil line-art sketch description."
                    );
                    (
                        "You are an expert Design Thinking storyboard writer. Return strict JSON in English with concrete action and product interaction details.",
                        p,
                        format!("{num_label} · Key Transition"),
                        format!("As {persona} experiences \"{idea}\", this step bridges smoothly from the prior moment into the next action with clear, reassuring feedback."),
                        format!("Medium-wide single shot, {persona} interacting naturally with the core product touchpoint, clean minimal black-and-white pencil line sketch"),
                    )
                } else {
                    let task_instruction = if has_existing_desc {
                        format!(
                            "【续写扩充任务（重要）】本格已有开头内容：「{cur_desc}」。请在此基础上**真正向后续写与扩充情节**（严禁仅仅替换同义词或改动形容词！）：\n\
                            - 保留原有开端，并往后新增具体的用户操作动作、产品/服务的实时反馈细节、以及这一步带来的情绪或结果变化；\n\
                            - 续写后的 desc 长度为 70-110 个中文字，必须比原文明显更具体、更有画面动作感，并与下一格自然衔接。"
                        )
                    } else {
                        "【新写推演任务】本格目前为空，请自然衔接上一格的起因并平滑过渡到下一格，以主人公亲历视角撰写 55-85 个中文字的具体场景与交互动作。".to_string()
                    };
                    let p = format!(
                        "请根据以下设计思维故事板的完整上下文，为【第 {num_label} 格（共 {total} 格）】完成分镜续写与画面描述。\n\n\
                        【项目上下文】\n\
                        - 主人公/用户：{persona}\n\
                        - HMW 挑战：{hmw}\n\
                        - 选定核心创意：{idea}\n\
                        - 视觉锚点：{anchor}\n\n\
                        【紧邻上下文】\n\
                        - 上一格：{prev_ctx}\n\
                        - 下一格：{next_ctx}\n\
                        - 本格当前内容：标题「{cur_title}」，内容「{cur_desc}」\n\n\
                        {task_instruction}\n\n\
                        【完整故事板大纲】\n{outline_all}\n\n\
                        【严格输出规范】\n\
                        1. title：严格格式「{num_label} · 4-7字简短标题」（如「{num_label} · 安心启程」）。\n\
                        2. desc：严格按上述任务要求输出有实质推进与交互细节的中文描述，禁止只是改写形容词，也不要重复前后格文案。\n\
                        3. imagePrompt：30-55 个中文字的极简铅笔线条单镜头画面描述（必须准确对应续写后的具体动作与核心道具，锁定同一主人公，严禁屏幕汉字、语音气泡、多格分镜或暖色调描述）。"
                    );
                    (
                        "你是专业设计思维故事板编剧。严格输出符合 JSON Schema 的中文结果，续写时必须新增具体情节动作与产品交互细节，严禁只替换形容词。",
                        p,
                        format!("{num_label} · 关键过渡"),
                        format!("{persona}在体验「{idea}」的这一步中，顺畅衔接上一环节并做好进入下一步的准备，整体操作自然安心。"),
                        format!("中全景，{persona}自然操作核心产品装置，简洁环境轮廓，极简黑白铅笔线条速写留白"),
                    )
                };

                if let Ok(res) = ollama::generate_json(
                    &bg_model,
                    bg_port,
                    sys_p,
                    &prompt,
                    schema,
                    0.68,
                    800,
                ).await {
                    if let Some(t) = res.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                        let stripped = t.trim_start_matches(|c: char| c.is_ascii_digit() || c == '·' || c == '.' || c == ' ' || c == '-');
                        new_title = format!("{num_label} · {}", if stripped.is_empty() { t } else { stripped });
                    }
                    if let Some(d) = res.get("desc").and_then(|v| v.as_str()).map(str::trim).filter(|s| s.chars().count() >= 8) {
                        new_desc = d.to_string();
                    }
                    if let Some(p) = res.get("imagePrompt").and_then(|v| v.as_str()).map(str::trim).filter(|s| s.chars().count() >= 8) {
                        new_prompt = p.to_string();
                    }
                }

                let existing_data_url = frames_snapshot[idx_clamped].get("dataUrl").cloned();
                let mut updated_frame = json!({
                    "index": idx_clamped,
                    "title": new_title,
                    "desc": new_desc,
                    "imagePrompt": new_prompt
                });
                if let Some(du) = existing_data_url {
                    updated_frame["dataUrl"] = du;
                }
                if let Some(arr) = target_ws["steps"][4]["storyboardFrames"].as_array_mut() {
                    if idx_clamped < arr.len() {
                        arr[idx_clamped] = updated_frame.clone();
                    }
                }
                upsert_storyboard_gallery_entry(&mut target_ws, false, None);
                (target_ws, updated_frame)
            };

            if async_job {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let bg_state = state.clone();
                let bg_ws_id = id.clone();
                let bg_job_id = job_id.clone();
                let bg_model = model.clone();
                let bg_is_en = is_en;
                spawn_with_active_cloud(async move {
                    let Some(latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": if bg_is_en { "Workshop not found" } else { "未找到该工作坊" } }));
                        return;
                    };
                    let (mut updated_ws, frame) = run_infer(latest_ws, bg_model, port, live_frames).await;
                    if let Some(msg) = cloud_llm::active_block_error() {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": msg }));
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut updated_ws) {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": format!("保存工作坊数据失败: {e}") }));
                        return;
                    }
                    set_async_job(&bg_job_id, json!({
                        "status": "done",
                        "result": { "workshop": updated_ws, "frame": frame }
                    }));
                });
                return Json(json!({ "jobId": job_id, "status": "running" })).into_response();
            } else {
                let (updated_ws, _frame) = run_infer(ws, model.clone(), port, live_frames).await;
                ws = updated_ws;
            }
        }
        ("regenerate_storyboard_frames", 4) => {
            let count = body
                .get("count")
                .and_then(|v| v.as_u64())
                .unwrap_or(6) as usize;
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let lang = body
                .get("lang")
                .and_then(|v| v.as_str())
                .unwrap_or(if is_en { "en" } else { "zh" })
                .to_string();
            let async_job = body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false);

            if async_job {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let bg_state = state.clone();
                let bg_ws_id = id.clone();
                let bg_job_id = job_id.clone();
                let bg_model = model.clone();
                let bg_ws_lang = active_ws_lang.clone();
                let bg_is_en = is_en;
                spawn_with_active_cloud(async move {
                    let Some(mut latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": if bg_is_en { "Workshop not found" } else { "未找到该工作坊" } }));
                        return;
                    };
                    latest_ws["engine"]["lang"] = json!(bg_ws_lang);
                    let extra = collect_step_iteration_context(&latest_ws, 4, &feedback);
                    let (visual_bible, mut frames) = generate_storyboard_frames_llm(&latest_ws, count, &extra, &bg_model, port).await;
                    if !visual_bible.is_empty() {
                        latest_ws["steps"][4]["storyboardAnchor"] = json!(visual_bible);
                    }
                    let needs_prompt_fill = lang == "en"
                        || frames.iter().any(|f| f.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").trim().is_empty());
                    if needs_prompt_fill {
                        let pairs: Vec<(String, String)> = frames
                            .iter()
                            .map(|f| (
                                f.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                f.get("desc").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            ))
                            .collect();
                        let idea = latest_ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("");
                        let purpose = latest_ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("");
                        let hmw = latest_ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("");
                        let style = latest_ws.pointer("/steps/4/prototypeStyle").and_then(|v| v.as_str()).unwrap_or("illustration");
                        let (anchor, prompts) = image::translate_storyboard_prompts(&pairs, idea, purpose, hmw, style, &lang, &bg_model, port).await;
                        for (i, f) in frames.iter_mut().enumerate() {
                            if let Some(p) = prompts.get(i) {
                                if lang == "en" || f.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").trim().is_empty() {
                                    f["imagePrompt"] = json!(p);
                                }
                            }
                        }
                        if !anchor.is_empty() {
                            latest_ws["steps"][4]["storyboardAnchor"] = json!(anchor);
                        }
                    }
                    // Preserve any previous storyboard into gallery before creating the new version
                    if latest_ws["steps"][4].get("storyboardGallery").and_then(|v| v.as_array()).map(|a| a.is_empty()).unwrap_or(true) {
                        upsert_storyboard_gallery_entry(&mut latest_ws, true, None);
                    }
                    let n = frames.len();
                    latest_ws["steps"][4]["storyboardFrames"] = json!(frames);
                    latest_ws["steps"][4]["prototypeScenario"] = json!("storyboard");
                    latest_ws["steps"][4]["fields"]["展示图说明"] = json!(if bg_is_en {
                        format!("Frame-by-frame storyboard ({n} dramatic arc frames, individually rendered)")
                    } else {
                        format!("逐格高清分镜故事板（共 {n} 步 · 戏剧结构分镜，每步独立单场景渲染）")
                    });
                    upsert_storyboard_gallery_entry(&mut latest_ws, true, if feedback.is_empty() { None } else { Some(&feedback) });
                    if let Some(notes) = latest_ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                        let label = if bg_is_en {
                            if feedback.is_empty() {
                                format!("🔄 Regenerated {n}-frame dramatic storyboard")
                            } else {
                                format!("🔄 Iterated {n}-frame dramatic storyboard: {feedback}")
                            }
                        } else if feedback.is_empty() {
                            format!("🔄 按戏剧结构重新生成 {n} 步分镜故事线")
                        } else {
                            format!("🔄 按戏剧结构迭代 {n} 步分镜故事线：{feedback}")
                        };
                        notes.push(json!({
                            "value": label,
                            "reply": if bg_is_en {
                                format!("Replanned {n} storyboard frames and unified visual prompts following a dramatic story arc.")
                            } else {
                                format!("已按戏剧金字塔结构重新规划了 {n} 格故事板分镜与统一视觉生图提示词。")
                            },
                            "aiPowered": true,
                            "timestamp": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    if let Some(msg) = cloud_llm::active_block_error() {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": msg }));
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut latest_ws) {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": format!("保存工作坊数据失败: {e}") }));
                        return;
                    }
                    set_async_job(&bg_job_id, json!({ "status": "done", "result": { "workshop": latest_ws } }));
                });
                return (StatusCode::ACCEPTED, Json(json!({ "jobId": job_id, "status": "running" }))).into_response();
            }

            let extra = collect_step_iteration_context(&ws, 4, &feedback);
            let (visual_bible, mut frames) = generate_storyboard_frames_llm(&ws, count, &extra, &model, port).await;
            if !visual_bible.is_empty() {
                ws["steps"][4]["storyboardAnchor"] = json!(visual_bible);
            }
            let needs_prompt_fill = lang == "en"
                || frames.iter().any(|f| f.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").trim().is_empty());
            if needs_prompt_fill {
                let pairs: Vec<(String, String)> = frames
                    .iter()
                    .map(|f| {
                        (
                            f.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            f.get("desc").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        )
                    })
                    .collect();
                let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("");
                let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("");
                let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("");
                let style = ws.pointer("/steps/4/prototypeStyle").and_then(|v| v.as_str()).unwrap_or("illustration");
                let (anchor, prompts) = image::translate_storyboard_prompts(&pairs, idea, purpose, hmw, style, &lang, &model, port).await;
                for (i, f) in frames.iter_mut().enumerate() {
                    if let Some(p) = prompts.get(i) {
                        if lang == "en" || f.get("imagePrompt").and_then(|v| v.as_str()).unwrap_or("").trim().is_empty() {
                            f["imagePrompt"] = json!(p);
                        }
                    }
                }
                if !anchor.is_empty() {
                    ws["steps"][4]["storyboardAnchor"] = json!(anchor);
                }
            }
            if ws["steps"][4].get("storyboardGallery").and_then(|v| v.as_array()).map(|a| a.is_empty()).unwrap_or(true) {
                upsert_storyboard_gallery_entry(&mut ws, true, None);
            }
            let n = frames.len();
            ws["steps"][4]["storyboardFrames"] = json!(frames);
            ws["steps"][4]["prototypeScenario"] = json!("storyboard");
            ws["steps"][4]["fields"]["展示图说明"] = json!(if is_en {
                format!("Frame-by-frame storyboard ({n} dramatic arc frames, individually rendered)")
            } else {
                format!("逐格高清分镜故事板（共 {n} 步 · 戏剧结构分镜，每步独立单场景渲染）")
            });
            upsert_storyboard_gallery_entry(&mut ws, true, if feedback.is_empty() { None } else { Some(&feedback) });
            if !feedback.is_empty() {
                if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                    notes.push(json!({
                        "value": if is_en { format!("🔄 Iterated {n}-frame storyboard: {feedback}") } else { format!("🔄 迭代 {n} 步分镜故事线：{feedback}") },
                        "reply": if is_en { format!("Replanned {n} storyboard frames and visual prompts with your feedback.") } else { format!("已结合你的新想法重新规划了 {n} 格故事板分镜与生图提示词。") },
                        "aiPowered": true,
                        "timestamp": chrono::Utc::now().to_rfc3339()
                    }));
                }
            }
        }
        ("translate_storyboard_prompts", 4) => {
            if let Some(incoming) = body.get("frames").and_then(|v| v.as_array()) {
                if !incoming.is_empty() && incoming.len() <= 12 {
                    ws["steps"][4]["storyboardFrames"] = json!(incoming);
                }
            }
            if ws["steps"][4].get("storyboardFrames").and_then(|v| v.as_array()).map(|a| a.is_empty()).unwrap_or(true) {
                ws["steps"][4]["storyboardFrames"] = json!(default_storyboard_frames(&ws, 9));
            }
            let pairs: Vec<(String, String)> = ws["steps"][4]["storyboardFrames"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .map(|f| {
                            (
                                f.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                f.get("desc").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                            )
                        })
                        .collect()
                })
                .unwrap_or_default();
            let idea = ws.pointer("/steps/3/fields/一句话点子").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let purpose = ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let style = body
                .get("style")
                .and_then(|v| v.as_str())
                .or_else(|| ws.pointer("/steps/4/prototypeStyle").and_then(|v| v.as_str()))
                .unwrap_or("storyboard")
                .to_string();
            let lang = body.get("lang").and_then(|v| v.as_str()).unwrap_or("zh");
            let (anchor, prompts) = image::translate_storyboard_prompts(&pairs, &idea, &purpose, &hmw, &style, lang, &model, port).await;
            ws["steps"][4]["storyboardAnchor"] = json!(anchor);
            if let Some(arr) = ws["steps"][4]["storyboardFrames"].as_array_mut() {
                for (i, f) in arr.iter_mut().enumerate() {
                    if let Some(p) = prompts.get(i) {
                        f["imagePrompt"] = json!(p);
                    }
                }
            }
        }
        ("regenerate_hmw", 2) => {
            let mut fields = ws["steps"][2]["fields"].clone();
            fields["__lang"] = json!(active_ws_lang.clone());
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim();
            let extra = collect_step_iteration_context(&ws, 2, feedback);
            let orig = ws["steps"][2]
                .get("hmwOriginal")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let seed_hmw = if !orig.is_empty() {
                orig
            } else if is_en {
                format!(
                    "How might we help {} overcome {} in {} so that {}?",
                    fields.get("目标用户").and_then(|v| v.as_str()).unwrap_or("target users"),
                    fields.get("核心阻碍").and_then(|v| v.as_str()).unwrap_or("their core barrier"),
                    fields.get("具体场景").and_then(|v| v.as_str()).unwrap_or("their key scenario"),
                    fields.get("期望结果").and_then(|v| v.as_str()).unwrap_or("they achieve their desired outcome")
                )
            } else {
                format!(
                    "我们如何帮助{}在{}克服{}，从而{}？",
                    fields.get("目标用户").and_then(|v| v.as_str()).unwrap_or("目标用户"),
                    fields.get("具体场景").and_then(|v| v.as_str()).unwrap_or("具体场景"),
                    fields.get("核心阻碍").and_then(|v| v.as_str()).unwrap_or("核心阻碍"),
                    fields.get("期望结果").and_then(|v| v.as_str()).unwrap_or("期望结果")
                )
            };
            let (rewrites, ai) = workflow::generate_hmw_rewrites_with_context(&fields, &seed_hmw, &extra, &model, port).await;
            ws["steps"][2]["hmwOriginal"] = json!(seed_hmw);
            ws["steps"][2]["hmwRewrites"] = json!(rewrites);
            if let Some(notes) = ws.pointer_mut("/steps/2/notes").and_then(|v| v.as_array_mut()) {
                let user_label = if is_en {
                    if feedback.is_empty() {
                        "🔄 Regenerate 3 HMW rewrites".to_string()
                    } else {
                        format!("🔄 Iterate 3 HMW options: {feedback}")
                    }
                } else if feedback.is_empty() {
                    "🔄 重新生成三个 HMW 改写选项".to_string()
                } else {
                    format!("🔄 结合新想法迭代三个 HMW 选项：{feedback}")
                };
                notes.push(json!({
                    "value": user_label,
                    "reply": if is_en {
                        "Regenerated 3 open-ended HMW rewrites from distinct angles — pick the strongest framing above (or keep your original draft)."
                    } else {
                        "已结合最新上下文为你重新生成 3 个不同切入角度的开放式 HMW 改写版本，请在上方挑选最贴合的一条（或保留学生原稿）。"
                    },
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("regenerate_interview_guide", 1) => {
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim();
            let extra = collect_step_iteration_context(&ws, 1, feedback);
            let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("");
            let interviewee = ws.pointer("/steps/1/fields/访谈对象").and_then(|v| v.as_str()).unwrap_or("");
            let goal = ws.pointer("/steps/1/fields/想了解什么").and_then(|v| v.as_str()).unwrap_or("");
            let student_q = ws.pointer("/steps/1/fields/想问的问题").and_then(|v| v.as_str()).unwrap_or("");
            let cur_main = ws.pointer("/steps/1/guideDraft/主要问题")
                .or_else(|| ws.pointer("/steps/1/fields/主要问题"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let cur_ext = ws.pointer("/steps/1/guideDraft/扩展问题")
                .or_else(|| ws.pointer("/steps/1/fields/扩展问题"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();

            let regenerate = || workflow::generate_step2_guide_with_lang(
                topic, interviewee, goal, student_q, &model, port, is_en,
                Some(workflow::GuideRevision { feedback, context: &extra }),
            );
            let (guide, ai) = if !feedback.is_empty() && (!cur_main.is_empty() || !cur_ext.is_empty()) && !model.trim().is_empty() {
                let rev_schema = json!({
                    "type": "object",
                    "required": ["main_questions", "followup_questions"],
                    "properties": {
                        "main_questions": { "type": "array", "items": { "type": "string" } },
                        "followup_questions": { "type": "array", "items": { "type": "string" } }
                    }
                });
                let rev_prompt = if is_en {
                    format!(
                        "You are helping a Design Thinking team revise their existing Interview Guide in English.\n\
                        [Project Topic] {topic}\n\
                        [Target Interviewee] {interviewee}\n\
                        [Current Main Questions]\n{cur_main}\n\n\
                        [Current Follow-up Questions]\n{cur_ext}\n\n\
                        [User's Revision Instructions (Must follow strictly)]\n{feedback}\n\n\
                        Return complete revised `main_questions` and `followup_questions` string arrays without numbering prefixes."
                    )
                } else {
                    format!(
                        "你正在协助设计思维小组修订现有的访谈提纲。\n\
                        【项目主题】{topic}\n\
                        【受访对象】{interviewee}\n\
                        【当前主要问题】\n{cur_main}\n\n\
                        【当前扩展问题】\n{cur_ext}\n\n\
                        【用户的明确修改/增删要求（必须严格执行）】\n{feedback}\n\n\
                        要求：\n\
                        1. 严格按用户要求修订（例如用户说「主要问题再加两题」，就在保留原有全部主要问题的基础上，在 main_questions 里严格新增 2 条高质量开放式问题；用户未要求改动的那一栏保持原样完整输出）。\n\
                        2. 不要受限于 3 题上限，返回完整修订后的 main_questions 和 followup_questions 字符串数组（每条不带序号前缀）。"
                    )
                };
                let sys_p = workflow::system_prompt_for_lang(&active_ws_lang);
                if let Ok(res) = ollama::generate_json(&model, port, &sys_p, &rev_prompt, rev_schema, 0.35, 1100).await {
                    let main_arr: Vec<String> = res.get("main_questions").and_then(|v| v.as_array())
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
                        .unwrap_or_default();
                    let ext_arr: Vec<String> = res.get("followup_questions").and_then(|v| v.as_array())
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
                        .unwrap_or_default();
                    if !main_arr.is_empty() || !ext_arr.is_empty() {
                        let main_str = if main_arr.is_empty() { cur_main.clone() } else { main_arr.join("\n") };
                        let ext_str = if ext_arr.is_empty() { cur_ext.clone() } else { ext_arr.join("\n") };
                        (json!({ "主要问题": main_str, "扩展问题": ext_str }), true)
                    } else {
                        regenerate().await
                    }
                } else {
                    regenerate().await
                }
            } else {
                regenerate().await
            };

            if let Some(m_str) = guide.get("主要问题").and_then(|v| v.as_str()) {
                ws["steps"][1]["fields"]["主要问题"] = json!(m_str);
            }
            if let Some(e_str) = guide.get("扩展问题").and_then(|v| v.as_str()) {
                ws["steps"][1]["fields"]["扩展问题"] = json!(e_str);
            }
            ws["steps"][1]["guideDraft"] = guide;
            let ver = ws["steps"][1].get("guideVersion").and_then(|v| v.as_u64()).unwrap_or(1);
            ws["steps"][1]["guideVersion"] = json!(ver + 1);
            if let Some(notes) = ws.pointer_mut("/steps/1/notes").and_then(|v| v.as_array_mut()) {
                let user_label = if is_en {
                    if feedback.is_empty() {
                        "🔄 Regenerate Interview Guide questions".to_string()
                    } else {
                        format!("🔄 Iterate Interview Guide: {feedback}")
                    }
                } else if feedback.is_empty() {
                    "🔄 重新生成访谈提纲问题".to_string()
                } else {
                    format!("🔄 结合新想法迭代访谈提纲：{feedback}")
                };
                notes.push(json!({
                    "value": user_label,
                    "reply": if is_en {
                        "Refined the Interview Guide (Main & Follow-up Questions) — Card 2-1 on the right has been updated."
                    } else {
                        "已结合你的新想法与上下文重新优化访谈提纲（主要问题与扩展问题），右侧 2-1 访谈提纲已同步更新。"
                    },
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("upload_crazy8_sheet", 3) => {
            let data_url = body.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let name = body.get("name").and_then(|v| v.as_str()).unwrap_or("Crazy8s八宫格速写纸.jpg").trim().to_string();
            if data_url.is_empty() {
                return json_err(StatusCode::BAD_REQUEST, if is_en { "Missing Crazy 8s image data" } else { "缺少 Crazy 8s 照片数据" });
            }
            let async_job = body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false);
            let sheet_id = uuid::Uuid::new_v4().to_string();

            if async_job {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let bg_state = state.clone();
                let bg_ws_id = id.clone();
                let bg_job_id = job_id.clone();
                let bg_model = model.clone();
                let bg_lang = active_ws_lang.clone();
                let bg_is_en = is_en;
                spawn_with_active_cloud(async move {
                    let vision_prompt = if bg_is_en {
                        "This is a Crazy 8s 8-panel sketch sheet (4x2 grid). Read from left to right, top to bottom, and extract all 8 distinct ideas (1 concise English line per panel: Idea Title + Core Mechanism). Output strictly 1 item per line, up to 8 lines; mark empty cells as 'Blank'."
                    } else {
                        "这是一张 Crazy 8s 八宫格速写纸（4列×2行，共8个独立格子）。请按从左到右、从上到下的顺序，仔细识别并提取出全部 8 个独立创意（每格提炼为一句简明中文：创意标题 + 核心做法）。严格每行输出 1 条，共 8 行，不要编造不存在的内容；若某格为空白可标注「空白格」。"
                    };
                    let raw = if !bg_model.trim().is_empty() {
                        ollama::analyze_image(
                            &bg_model,
                            port,
                            "你是设计思维工作坊视觉助教，擅长准确识别 A4 八宫格手绘草图与手写便利贴。",
                            vision_prompt,
                            &data_url,
                            650,
                        )
                        .await
                        .unwrap_or_default()
                    } else {
                        String::new()
                    };
                    let mut extracted: Vec<String> = raw
                        .lines()
                        .map(|l| l.trim().trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c == '、' || c == '-' || c == '•' || c == ' ').trim().to_string())
                        .filter(|l| !l.is_empty() && !l.contains("空白格") && !l.eq_ignore_ascii_case("blank"))
                        .take(8)
                        .collect();
                    if extracted.is_empty() {
                        extracted = (1..=8)
                            .map(|n| {
                                if bg_is_en {
                                    format!("Panel {n} Idea (original sketch archived — click to add notes)")
                                } else {
                                    format!("第 {n} 格创意（已存档原图，可点击补充说明）")
                                }
                            })
                            .collect();
                    }
                    let Some(mut latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": if bg_is_en { "Workshop not found" } else { "未找到该工作坊" } }));
                        return;
                    };
                    latest_ws["engine"]["lang"] = json!(bg_lang);
                    if latest_ws["steps"][3].get("crazy8Sheets").and_then(|v| v.as_array()).is_none() {
                        latest_ws["steps"][3]["crazy8Sheets"] = json!([]);
                    }
                    if let Some(arr) = latest_ws["steps"][3]["crazy8Sheets"].as_array_mut() {
                        arr.push(json!({
                            "id": sheet_id,
                            "name": name,
                            "dataUrl": data_url,
                            "ideas": extracted,
                            "uploadedAt": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    // Also preserve all recognized ideas in ideas.sketches without losing any existing ideas
                    if latest_ws["steps"][3]["ideas"].get("sketches").and_then(|v| v.as_array()).is_none() {
                        latest_ws["steps"][3]["ideas"]["sketches"] = json!([]);
                    }
                    if let Some(sk) = latest_ws["steps"][3]["ideas"]["sketches"].as_array_mut() {
                        for idea in &extracted {
                            if !idea.contains("可点击补充说明") && !idea.contains("click to add notes") {
                                let exists = sk.iter().any(|x| x.as_str() == Some(idea.as_str()));
                                if !exists {
                                    sk.push(json!(idea));
                                }
                            }
                        }
                    }
                    if let Some(notes) = latest_ws.pointer_mut("/steps/3/notes").and_then(|v| v.as_array_mut()) {
                        notes.push(json!({
                            "value": if bg_is_en { format!("📷 Uploaded Crazy 8s Sketch Sheet: {name}") } else { format!("📷 上传 Crazy 8s 八宫格速写纸：{name}") },
                            "reply": if bg_is_en {
                                format!("Recognized {} ideas from your Crazy 8s sketch sheet and added them to the idea pool:\n{}", extracted.len(), extracted.iter().enumerate().map(|(i, s)| format!("{}. {s}", i + 1)).collect::<Vec<_>>().join("\n"))
                            } else {
                                format!("已从八宫格速写纸中识别并保留 {} 个独立创意，并同步加入创意池：\n{}", extracted.len(), extracted.iter().enumerate().map(|(i, s)| format!("{}. {s}", i + 1)).collect::<Vec<_>>().join("\n"))
                            },
                            "aiPowered": !raw.trim().is_empty(),
                            "timestamp": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    if let Some(msg) = cloud_llm::active_block_error() {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": msg }));
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut latest_ws) {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": format!("保存工作坊数据失败: {e}") }));
                        return;
                    }
                    set_async_job(&bg_job_id, json!({ "status": "done", "result": { "workshop": latest_ws, "count": extracted.len() } }));
                });
                return (StatusCode::ACCEPTED, Json(json!({ "jobId": job_id, "status": "running" }))).into_response();
            }
        }
        ("upload_top3_photo", 3) => {
            let rank = body.get("rank").and_then(|v| v.as_u64()).unwrap_or(1).clamp(1, 3) as usize;
            let data_url = body.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let photo_name = body.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let raw_input = body.get("rawInput").and_then(|v| v.as_str()).map(|s| s.trim().to_string());
            if ws["steps"][3].get("top3Cards").and_then(|v| v.as_array()).map(|a| a.len() < 3).unwrap_or(true) {
                ws["steps"][3]["top3Cards"] = json!([
                    { "id": "top-1", "rank": 1, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" },
                    { "id": "top-2", "rank": 2, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" },
                    { "id": "top-3", "rank": 3, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" }
                ]);
            }
            let slot = rank - 1;
            if !data_url.is_empty() {
                ws["steps"][3]["top3Cards"][slot]["photoDataUrl"] = json!(data_url);
                ws["steps"][3]["top3Cards"][slot]["photoName"] = json!(photo_name);
            }
            if let Some(txt) = raw_input {
                ws["steps"][3]["top3Cards"][slot]["rawInput"] = json!(txt);
            }
        }
        ("upload_top3_combined_photo", 3) => {
            let data_url = body.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let photo_name = body.get("name").and_then(|v| v.as_str()).unwrap_or("Top3最佳创意合照.jpg").trim().to_string();
            if data_url.is_empty() {
                return json_err(StatusCode::BAD_REQUEST, "缺少 Top 3 合照数据");
            }
            ws["steps"][3]["top3CombinedPhoto"] = json!({
                "dataUrl": data_url,
                "name": photo_name,
                "uploadedAt": chrono::Utc::now().to_rfc3339()
            });
            if ws["steps"][3].get("top3Cards").and_then(|v| v.as_array()).map(|a| a.len() < 3).unwrap_or(true) {
                ws["steps"][3]["top3Cards"] = json!([
                    { "id": "top-1", "rank": 1, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" },
                    { "id": "top-2", "rank": 2, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" },
                    { "id": "top-3", "rank": 3, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" }
                ]);
            }
            for slot in 0..3 {
                if ws["steps"][3]["top3Cards"][slot]["photoDataUrl"].as_str().unwrap_or("").is_empty() {
                    ws["steps"][3]["top3Cards"][slot]["photoDataUrl"] = json!(data_url);
                    ws["steps"][3]["top3Cards"][slot]["photoName"] = json!(photo_name);
                }
            }
        }
        ("generate_top3_idea_cards", 3) => {
            let mut raw_inputs: Vec<String> = body
                .get("rawInputs")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().map(|x| x.as_str().unwrap_or("").trim().to_string()).collect())
                .unwrap_or_default();
            if raw_inputs.is_empty() {
                if let Some(single) = body.get("rawInput").and_then(|v| v.as_str()) {
                    raw_inputs = single
                        .lines()
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect();
                }
            }
            let async_job = body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false);
            if async_job {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(&job_id, json!({ "status": "running" }));
                let bg_state = state.clone();
                let bg_ws_id = id.clone();
                let bg_job_id = job_id.clone();
                let bg_model = model.clone();
                let bg_lang = active_ws_lang.clone();
                let bg_is_en = is_en;
                spawn_with_active_cloud(async move {
                    let Some(mut latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": if bg_is_en { "Workshop not found" } else { "未找到该工作坊" } }));
                        return;
                    };
                    latest_ws["engine"]["lang"] = json!(bg_lang.clone());
                    if latest_ws["steps"][3].get("top3Cards").and_then(|v| v.as_array()).map(|a| a.len() < 3).unwrap_or(true) {
                        latest_ws["steps"][3]["top3Cards"] = json!([
                            { "id": "top-1", "rank": 1, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" },
                            { "id": "top-2", "rank": 2, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" },
                            { "id": "top-3", "rank": 3, "photoDataUrl": "", "photoName": "", "rawInput": "", "title": "", "source": "", "description": "", "usageScenario": "", "hmwFit": "", "validationGoal": "" }
                        ]);
                    }
                    let mut slot_ocr: Vec<String> = Vec::with_capacity(4);
                    // Support 1 combined photo containing all 3 voted best ideas!
                    let combined_photo = latest_ws
                        .pointer("/steps/3/top3CombinedPhoto/dataUrl")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    if !combined_photo.is_empty() && !bg_model.trim().is_empty() {
                        let comb_ocr = ollama::analyze_image(
                            &bg_model,
                            port,
                            "你是设计思维助教。这张照片是小组线下投票选出的 3 个最佳创意便利贴/草图放在一起拍的合照。请分别准确识别出照片里的全部 3 个独立创意（编号 1、2、3），逐条写出每个创意的名称、做法和关键细节。",
                            "请识别这张合照中并排摆放的 3 个投票胜出创意，按 1 / 2 / 3 分别清晰转写（每条 60-120 字）。",
                            &combined_photo,
                            520,
                        )
                        .await
                        .unwrap_or_default();
                        if !comb_ocr.trim().is_empty() {
                            slot_ocr.push(format!("【Top 3 最佳创意合照识别结果】\n{comb_ocr}"));
                        }
                    }
                    for i in 0..3 {
                        if let Some(txt) = raw_inputs.get(i) {
                            if !txt.is_empty() {
                                latest_ws["steps"][3]["top3Cards"][i]["rawInput"] = json!(txt);
                            }
                        }
                        let photo = latest_ws["steps"][3]["top3Cards"][i]
                            .get("photoDataUrl")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        let ocr = if !photo.is_empty() && photo != combined_photo && !bg_model.trim().is_empty() {
                            ollama::analyze_image(
                                &bg_model,
                                port,
                                "你是设计思维助教，请识别这张线下投票胜出创意的便利贴/手绘照片文字与草图要点。",
                                "请简明转写图片中的创意名称、做法和关键细节（120字以内）。",
                                &photo,
                                260,
                            )
                            .await
                            .unwrap_or_default()
                        } else {
                            String::new()
                        };
                        let raw = latest_ws["steps"][3]["top3Cards"][i]
                            .get("rawInput")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        if !raw.is_empty() || !ocr.is_empty() {
                            slot_ocr.push(format!("第 {} 名创意：文字说明=「{}」；照片识别=「{}」", i + 1, raw, ocr));
                        }
                    }

                    let hmw = latest_ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let title = latest_ws.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let ctx = collect_step_iteration_context(&latest_ws, 3, "");
                    let sketches: Vec<String> = latest_ws
                        .pointer("/steps/3/ideas/sketches")
                        .and_then(|v| v.as_array())
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).take(16).collect())
                        .unwrap_or_default();
                    let round_reports: Vec<String> = latest_ws
                        .pointer("/steps/3/activityLogs")
                        .and_then(|v| v.as_array())
                        .map(|a| {
                            a.iter()
                                .enumerate()
                                .map(|(ri, log)| {
                                    let t = log.get("title").and_then(|v| v.as_str()).unwrap_or("头脑风暴");
                                    let s = log.get("summary").and_then(|v| v.as_str()).unwrap_or("");
                                    format!("【第 {} 轮 · {}】\n{}", ri + 1, t, s)
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    let round_reports_block = if round_reports.is_empty() {
                        String::new()
                    } else {
                        format!("\n各轮次录音总结报告：\n{}\n", round_reports.join("\n\n"))
                    };

                    let schema = json!({
                        "type": "object",
                        "required": ["cards"],
                        "additionalProperties": false,
                        "properties": {
                            "cards": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "required": ["title", "source", "description", "usageScenario", "hmwFit", "validationGoal"],
                                    "additionalProperties": false,
                                    "properties": {
                                        "title": { "type": "string" },
                                        "source": { "type": "string" },
                                        "description": { "type": "string" },
                                        "usageScenario": { "type": "string" },
                                        "hmwFit": { "type": "string" },
                                        "validationGoal": { "type": "string" }
                                    }
                                }
                            }
                        }
                    });
                    let prompt = if bg_is_en {
                        format!(
                            "Based on the brainstorming discussion summaries, offline voted Top 3 materials, current HMW, and idea pool, synthesize 3 distinct, concrete Candidate Idea Prototype Cards in English (for comparison and selection before Step 05 Prototyping):\n\
                            - Project Topic: {title}\n\
                            - HMW Question: {hmw}\n\
                            {round_reports_block}\
                            - Top 3 Raw Submissions:\n{}\n\
                            - Full Idea Pool:\n{}\n\
                            - Discussion Context: {ctx}\n\n\
                            Return strictly 3 cards, each with: title (concise concept name), source (e.g. \"Round 1 Crazy 8s + Team Brainstorm\"), description (core concept & prototype form), usageScenario (concrete step-by-step user flow), hmwFit (how it addresses the HMW), validationGoal (key hypothesis to test).",
                            slot_ocr.join("\n"),
                            sketches.join("; ")
                        )
                    } else {
                        format!(
                            "请根据本步各轮次头脑风暴录音总结报告、小组线下投票 Top 3 材料、本轮 HMW 与全部创意池，提炼并生成 3 个方向清晰、差异明显的「候选创意原型卡」（每张清晰具体、可供用户在右侧对比并挑选 1 个直接进入第 05 步原型制作）：\n\
                            - 项目主题：{title}\n\
                            - HMW 命题：{hmw}\n\
                            {round_reports_block}\
                            - Top 3 原始提交：\n{}\n\
                            - 全部创意池参考：{}\n\
                            - 讨论上下文：{ctx}\n\n\
                            严格输出 3 张卡片，每张必须包含：title（创意原型名称，10-24字）、source（创意来源，如「第1轮 Crazy 8s + 第2轮集体风暴」）、description（核心创意概念与原型形态描述，45-90字）、usageScenario（具体使用场景与分步使用过程，50-100字）、hmwFit（如何回应本轮 HMW，25-50字）、validationGoal（最想验证什么，20-45字）。",
                            slot_ocr.join("\n"),
                            sketches.join("；")
                        )
                    };
                    let sys_p = workflow::system_prompt_for_lang(&bg_lang);
                    let parsed_cards = if !bg_model.trim().is_empty() {
                        ollama::generate_json(&bg_model, port, &sys_p, &prompt, schema, 0.45, 1600)
                            .await
                            .ok()
                            .and_then(|v| v.get("cards").and_then(|c| c.as_array()).cloned())
                    } else {
                        None
                    };

                    for i in 0..3 {
                        let c = parsed_cards.as_ref().and_then(|a| a.get(i));
                        let raw_fallback = latest_ws["steps"][3]["top3Cards"][i]
                            .get("rawInput")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim()
                            .to_string();
                        let t_str = c.and_then(|x| x.get("title")).and_then(|v| v.as_str()).unwrap_or("").trim();
                        let s_str = c.and_then(|x| x.get("source")).and_then(|v| v.as_str()).unwrap_or("").trim();
                        let d_str = c.and_then(|x| x.get("description")).and_then(|v| v.as_str()).unwrap_or("").trim();
                        let u_str = c.and_then(|x| x.get("usageScenario")).and_then(|v| v.as_str()).unwrap_or("").trim();
                        let h_str = c.and_then(|x| x.get("hmwFit")).and_then(|v| v.as_str()).unwrap_or("").trim();
                        let v_str = c.and_then(|x| x.get("validationGoal")).and_then(|v| v.as_str()).unwrap_or("").trim();

                        latest_ws["steps"][3]["top3Cards"][i]["title"] = json!(if !t_str.is_empty() {
                            t_str.to_string()
                        } else if !raw_fallback.is_empty() {
                            raw_fallback.clone()
                        } else if bg_is_en {
                            format!("Top {} Candidate Concept", i + 1)
                        } else {
                            format!("Top {} 优选创意方案", i + 1)
                        });
                        latest_ws["steps"][3]["top3Cards"][i]["source"] = json!(if !s_str.is_empty() {
                            s_str
                        } else if bg_is_en {
                            "Team Vote Top 3 (Crazy 8s + Brainstorming)"
                        } else {
                            "线下小组投票 Top 3（Crazy 8s + 集体风暴）"
                        });
                        latest_ws["steps"][3]["top3Cards"][i]["description"] = json!(if !d_str.is_empty() {
                            d_str.to_string()
                        } else if !raw_fallback.is_empty() {
                            raw_fallback
                        } else if bg_is_en {
                            "A low-barrier, testable experience concept designed around the core user pain point.".to_string()
                        } else {
                            "围绕核心痛点设计的低门槛、可验证的创新体验方案。".to_string()
                        });
                        latest_ws["steps"][3]["top3Cards"][i]["usageScenario"] = json!(if !u_str.is_empty() {
                            u_str
                        } else if bg_is_en {
                            "1. User discovers the entry point at the moment of friction; 2. Completes the core action in clear steps; 3. Receives immediate feedback."
                        } else {
                            "1. 用户在日常痛点场景中快速发现入口；2. 按清晰步骤完成核心操作；3. 即时获得直观反馈并解决困扰。"
                        });
                        latest_ws["steps"][3]["top3Cards"][i]["hmwFit"] = json!(if !h_str.is_empty() {
                            h_str.to_string()
                        } else if bg_is_en {
                            format!("Directly addresses HMW: {hmw}")
                        } else {
                            format!("直接回应本轮 HMW：{hmw}")
                        });
                        latest_ws["steps"][3]["top3Cards"][i]["validationGoal"] = json!(if !v_str.is_empty() {
                            v_str
                        } else if bg_is_en {
                            "Verify whether target users immediately understand the workflow and are willing to adopt it in real scenarios."
                        } else {
                            "验证目标用户是否容易理解并愿意在真实场景中持续使用。"
                        });
                    }

                    if let Some(notes) = latest_ws.pointer_mut("/steps/3/notes").and_then(|v| v.as_array_mut()) {
                        notes.push(json!({
                            "value": if bg_is_en { "✨ AI synthesized Top 3 Candidate Idea Cards" } else { "✨ AI 优化生成 3 张独立创意描述卡（Top 3）" },
                            "reply": if bg_is_en {
                                "Generated 3 structured Top 3 Idea Cards from your voted photos and discussion notes! Compare them as a team and select 1 concept to carry into Step 05 Prototyping."
                            } else {
                                "已根据小组线下投票的 Top 3 照片与讨论记录，生成 3 张结构化创意描述卡！请小组自主比较并选定其中 1 个创意进入第 05 步原型制作。"
                            },
                            "aiPowered": parsed_cards.is_some(),
                            "timestamp": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    if let Some(msg) = cloud_llm::active_block_error() {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": msg }));
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut latest_ws) {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": format!("保存工作坊数据失败: {e}") }));
                        return;
                    }
                    set_async_job(&bg_job_id, json!({ "status": "done", "result": { "workshop": latest_ws } }));
                });
                return (StatusCode::ACCEPTED, Json(json!({ "jobId": job_id, "status": "running" }))).into_response();
            }
        }
        ("update_top3_card", 3) => {
            let card_id = body.get("cardId").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(arr) = ws["steps"][3].get_mut("top3Cards").and_then(|v| v.as_array_mut()) {
                for item in arr.iter_mut() {
                    if item.get("id").and_then(|v| v.as_str()) == Some(card_id) {
                        for k in ["title", "source", "description", "usageScenario", "hmwFit", "validationGoal", "rawInput"] {
                            if let Some(val) = body.get(k).and_then(|v| v.as_str()) {
                                item[k] = json!(val.trim());
                            }
                        }
                        break;
                    }
                }
            }
        }
        ("select_top3_idea_card", 3) => {
            let card_id = body.get("cardId").and_then(|v| v.as_str()).unwrap_or("");
            let found = ws["steps"][3]
                .get("top3Cards")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().find(|it| it.get("id").and_then(|v| v.as_str()) == Some(card_id)))
                .cloned();
            if let Some(card) = found {
                let title = card.get("title").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let desc = card.get("description").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let usage = card.get("usageScenario").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let val_goal = card.get("validationGoal").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let one_liner = if !desc.is_empty() { format!("{title}：{desc}") } else { title.clone() };
                ws["steps"][3]["selectedTop3Id"] = json!(card_id);
                ws["steps"][3]["fields"]["一句话点子"] = json!(one_liner);
                ws["steps"][3]["fields"]["使用过程"] = json!(usage);
                ws["steps"][3]["fields"]["怎么测试"] = json!(val_goal);
                ws["steps"][3]["fields"]["最想验证什么"] = json!(val_goal);
                ws["steps"][3]["ideas"]["selected"] = json!(title);
                ws["steps"][3]["ideas"]["phase"] = json!("ready");
                ws["steps"][3]["ready"] = json!(true);
                ws["steps"][3]["canConfirm"] = json!(true);
                // Auto-import chosen idea into Step 05 Prototyping (always sync when student picks/switches card!)
                ws["steps"][4]["fields"]["原型用途"] = json!(if is_en {
                    format!("Validate \"{title}\": {val_goal}")
                } else {
                    format!("围绕「{title}」验证：{val_goal}")
                });
                if !desc.is_empty() {
                    ws["steps"][4]["fields"]["展示图说明"] = json!(if is_en {
                        format!("{title}: {desc}")
                    } else {
                        format!("{title}：{desc}")
                    });
                }
                // Clear stale 3D options so Step 05 generates fresh options matching the newly chosen idea
                ws["steps"][4]["forma3dOptions"] = json!([]);
                if let Some(notes) = ws.pointer_mut("/steps/3/notes").and_then(|v| v.as_array_mut()) {
                    notes.push(json!({
                        "value": if is_en { format!("✓ Selected Idea \"{title}\" for Prototyping") } else { format!("✓ 选定创意「{title}」进入原型制作") },
                        "reply": if is_en {
                            format!("Finalized \"{title}\" onto Idea Concept Card (4-1) on the right and synced it directly into Step 05 Prototyping!")
                        } else {
                            format!("已将「{title}」定稿至右侧点子描述单（4-1），并自动同步导入至第 05 步原型制作！")
                        },
                        "aiPowered": false,
                        "timestamp": chrono::Utc::now().to_rfc3339()
                    }));
                }
            }
        }
        ("regenerate_idea_suggestions", 3) => {
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim();
            let extra = collect_step_iteration_context(&ws, 3, feedback);
            let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("");
            let sketches: Vec<String> = ws
                .pointer("/steps/3/ideas/sketches")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let fallback = if is_en {
                vec![
                    format!("Lightweight peer-assisted service: low-barrier physical/digital touchpoint tailored to \"{hmw}\""),
                    "Guided hybrid digital + physical companion: break the complex workflow into 3 intuitive steps with immediate feedback".to_string(),
                    "Collaborative co-creation loop: invite peers or family volunteers to participate with visible progress".to_string(),
                ]
            } else {
                vec![
                    format!("轻量化社区互助服务：围绕「{hmw}」设计低门槛的线下触点与明确指引"),
                    format!("陪伴式数字+实体融合工具：把复杂流程拆成 3 步直观反馈"),
                    format!("邻里共创激励机制：让用户与家人/志愿者共同参与并实时可见进展"),
                ]
            };
            let (proposals, ai) = if model.trim().is_empty() {
                (fallback, false)
            } else {
                let schema = json!({
                    "type": "object",
                    "required": ["proposals"],
                    "additionalProperties": false,
                    "properties": { "proposals": { "type": "array", "items": { "type": "string" } } }
                });
                let prompt = if is_en {
                    format!(
                        "Around the HMW question and existing sketches below, incorporate the user's new thoughts to propose 3 differentiated, actionable solution ideas in English (15-35 words each, explaining who it helps and how):\n- HMW: {hmw}\n- Existing Sketches: {}\n- Additional Context & Feedback: {extra}",
                        sketches.join("; ")
                    )
                } else {
                    format!(
                        "请围绕以下 HMW 问题与已有创意草图，结合用户补充的新想法，提出 3 个差异化的、落地可执行的创新方案点子（每条 20-55 字，说明帮谁、怎么做）：\n- HMW：{hmw}\n- 已有草图：{}\n- 补充上下文与新想法：{extra}",
                        sketches.join("；")
                    )
                };
                let sys_p = workflow::system_prompt_for_lang(&active_ws_lang);
                if let Ok(res) = ollama::generate_json(&model, port, &sys_p, &prompt, schema, 0.65, 500).await {
                    let list: Vec<String> = res
                        .get("proposals")
                        .and_then(|v| v.as_array())
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).take(3).collect())
                        .unwrap_or_default();
                    if list.len() == 3 { (list, true) } else { (fallback, false) }
                } else {
                    (fallback, false)
                }
            };
            ws["steps"][3]["ideaProposals"] = json!(proposals);
            if let Some(notes) = ws.pointer_mut("/steps/3/notes").and_then(|v| v.as_array_mut()) {
                let user_label = if is_en {
                    if feedback.is_empty() {
                        "🔄 Generate 3 idea concept options".to_string()
                    } else {
                        format!("🔄 Iterate 3 idea concepts: {feedback}")
                    }
                } else if feedback.is_empty() {
                    "🔄 生成三个创意方案选项".to_string()
                } else {
                    format!("🔄 结合新想法迭代三个创意方案：{feedback}")
                };
                notes.push(json!({
                    "value": user_label,
                    "reply": if is_en {
                        "Generated 3 distinct idea directions — add your favorites to the sketch pool or iterate further."
                    } else {
                        "已结合最新想法生成 3 个不同方向的创意方案选项，你可以一键加入速写池或继续迭代。"
                    },
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("select_forma_version", 4) => {
            let ver_id = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("");
            let found = ws["steps"][4]
                .get("forma3dGallery")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().find(|it| it.get("id").and_then(|v| v.as_str()) == Some(ver_id)))
                .cloned();
            if let Some(item) = found {
                let preview = item.get("previewDataUrl").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let ver_num = item.get("version").and_then(|v| v.as_u64()).unwrap_or(1);
                let note_str = item.get("note").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                ws["steps"][4]["prototypeScenario"] = json!("3d-forma");
                ws["steps"][4]["customPrototypeImage"] = json!(preview);
                ws["steps"][4]["selectedForma3dId"] = json!(ver_id);
                ws["steps"][4]["prototypeImage"] = json!(1);
                ws["steps"][4]["ready"] = json!(true);
                ws["steps"][4]["canConfirm"] = json!(true);
                if !note_str.is_empty() {
                    ws["steps"][4]["fields"]["展示图说明"] = json!(if is_en {
                        format!("3D Physical Prototype V{ver_num} (Forma + Sand3D · GLB / 3D-printable STL): {note_str}")
                    } else {
                        format!("3D 实体建模原型 V{ver_num}（Forma + Sand3D · 含 GLB / STL 可 3D 打印文件）：{note_str}")
                    });
                } else {
                    ws["steps"][4]["fields"]["展示图说明"] = json!(if is_en {
                        format!("3D Physical Prototype V{ver_num} (Forma + Sand3D · 4-view blueprint & GLB / STL assets)")
                    } else {
                        format!("3D 实体建模原型 V{ver_num}（Forma + Sand3D · 含四视图工程预览与 GLB / STL 交付文件）")
                    });
                }
                if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                    notes.push(json!({
                        "value": if is_en { format!("Selected 3D Physical Prototype V{ver_num} as final deliverable") } else { format!("选定 3D 实体原型 V{ver_num} 作为最终交付产物") },
                        "reply": if is_en {
                            format!("Locked 3D Physical Prototype V{ver_num} onto Prototype Card (5-1)! Review and click \"Confirm Step\" to advance to Step 06 Testing.")
                        } else {
                            format!("已将 3D 实体原型 V{ver_num} 锁定至右侧原型展示板（5-1）！核对无误后即可点击「确认本步成果」进入第 06 步测试。")
                        },
                        "aiPowered": false,
                        "timestamp": chrono::Utc::now().to_rfc3339()
                    }));
                }
            }
        }
        ("select_prototype_version", 4) => {
            let ver_id = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("");
            let found = ws["steps"][4]
                .get("prototypeGallery")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.iter().find(|it| it.get("id").and_then(|v| v.as_str()) == Some(ver_id)))
                .cloned();
            if let Some(item) = found {
                let data_url = item.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let ver_num = item.get("version").and_then(|v| v.as_u64()).unwrap_or(1);
                let prompt = item.get("englishPrompt").and_then(|v| v.as_str()).unwrap_or("").to_string();
                ws["steps"][4]["customPrototypeImage"] = json!(data_url);
                ws["steps"][4]["selectedPrototypeId"] = json!(ver_id);
                ws["steps"][4]["generatedPrompt"] = json!(prompt);
                ws["steps"][4]["prototypeImage"] = json!(0);
                ws["steps"][4]["canConfirm"] = json!(true);
                if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                    notes.push(json!({
                        "value": if is_en { format!("Selected Prototype V{ver_num} as final deliverable") } else { format!("选定原型版本 V{ver_num} 作为最终输出产物") },
                        "reply": if is_en {
                            format!("Locked Prototype V{ver_num} onto Prototype Card (5-1)! Review and click \"Confirm Step\" to advance to Step 06 Testing.")
                        } else {
                            format!("已将原型 V{ver_num} 锁定至右侧原型说明卡（5-1）！核对无误后即可点击「确认本步成果」进入第 06 步测试。")
                        },
                        "aiPowered": false,
                        "timestamp": chrono::Utc::now().to_rfc3339()
                    }));
                }
            }
        }
        ("select_prototype_type", 4) => {
            let t_idx = body.get("typeIndex").and_then(|v| v.as_i64()).unwrap_or(0);
            ws["steps"][4]["prototypeImage"] = json!(t_idx);
            ws["steps"][4]["storyApproved"] = json!(false);
            let type_label = if is_en {
                match t_idx {
                    0 => "UI Sketch Prototype",
                    1 => "Physical / Service Flow Prototype",
                    _ => "9-Panel Storyboard Prototype",
                }
            } else {
                match t_idx {
                    0 => "界面草图原型",
                    1 => "实物/服务流程原型",
                    _ => "九宫格故事板原型",
                }
            };
            if t_idx == 2 {
                let (panels, _) = workflow::generate_storyboard_panels(&ws, &model, port).await;
                ws["steps"][4]["storyboardPanels"] = json!(panels);
            }
            let has_use = !ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            let has_desc = !ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            if has_use && has_desc {
                ws["steps"][4]["canConfirm"] = json!(true);
            }
            if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                let hint = if is_en {
                    if t_idx == 2 {
                        "Generated a 9-panel storyboard draft — review and click \"Approve Storyboard\" or render frames locally."
                    } else {
                        "Generate a prototype hero image or upload a hand-drawn sketch photo, then confirm this step."
                    }
                } else if t_idx == 2 {
                    "已生成九宫格故事板分镜草稿，请核对并点击「确认故事板」或用本地 SD 1.5 + LCM 生成分镜图。"
                } else {
                    "可点击「用本地 SD 1.5 + LCM 生成原型主图」或上传手绘原型照片，完成后点击确认本步。"
                };
                notes.push(json!({
                    "value": if is_en { format!("Selected Prototype Format: {type_label}") } else { format!("选定原型形式：{type_label}") },
                    "reply": if is_en { format!("Selected \"{type_label}\". {hint}") } else { format!("已选定「{type_label}」。{hint}") },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("upload_prototype_image", 4) => {
            let data_url = body.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("");
            ws["steps"][4]["customPrototypeImage"] = json!(data_url);
            if !data_url.is_empty() {
                if ws["steps"][4].get("boardPhotos").and_then(|v| v.as_array()).is_none() {
                    ws["steps"][4]["boardPhotos"] = json!([]);
                }
                if let Some(arr) = ws["steps"][4]["boardPhotos"].as_array_mut() {
                    arr.push(json!({
                        "id": uuid::Uuid::new_v4().to_string(),
                        "dataUrl": data_url,
                        "name": "第05步-原型草图.jpg",
                        "caption": "原型展示图",
                        "uploadedAt": chrono::Utc::now().to_rfc3339()
                    }));
                }
                if ws["steps"][4].get("prototypeGallery").and_then(|v| v.as_array()).is_none() {
                    ws["steps"][4]["prototypeGallery"] = json!([]);
                }
                let ver_id = format!("upload-{}", uuid::Uuid::new_v4());
                if let Some(gal) = ws["steps"][4]["prototypeGallery"].as_array_mut() {
                    let ver_num = gal.len() + 1;
                    gal.push(json!({
                        "id": ver_id,
                        "version": ver_num,
                        "dataUrl": data_url,
                        "prompt": "用户上传原型草图",
                        "note": "手工上传草图",
                        "model": "本地上传",
                        "createdAt": chrono::Utc::now().to_rfc3339()
                    }));
                }
                ws["steps"][4]["selectedPrototypeId"] = json!(ver_id);
            }
        }
        ("approve_storyboard", 4) => {
            ws["steps"][4]["storyApproved"] = json!(true);
            let has_use = !ws.pointer("/steps/4/fields/原型用途").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            let has_desc = !ws.pointer("/steps/4/fields/展示图说明").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            if has_use && has_desc {
                ws["steps"][4]["canConfirm"] = json!(true);
            }
            if let Some(notes) = ws.pointer_mut("/steps/4/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { "Approve 9-Panel Storyboard" } else { "确认九宫格故事板" },
                    "reply": if is_en {
                        "9-Panel Storyboard finalized and synced to Prototype Card (5-1)! Review and click \"Confirm Step\" to advance to Step 06 Testing."
                    } else {
                        "九宫格故事板已定稿并同步至右侧原型说明卡（5-1），核对无误后即可点击「确认本步成果」进入第 06 步测试！"
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("confirm_test_materials", 5) => {
            if ws.pointer("/steps/5/fields/测试目标").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    if is_en { "Please confirm the Testing Goal first" } else { "请先确认测试目标" },
                );
            }
            ws["steps"][5]["ready"] = json!(true);
            if let Some(notes) = ws.pointer_mut("/steps/5/notes").and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { "Confirm & Export Test Materials" } else { "确认并导出测试材料" },
                    "reply": if is_en {
                        "Test Question List (6-1) and blank 4-Quadrant Feedback Grid (6-2) are ready on the right. After user testing, submit \"Live Feedback\" and \"Key Improvements\"."
                    } else {
                        "右侧已生成测试问题清单（6-1）与空白四格反馈表（6-2）。完成现场测试后，请提交「现场反馈」与「本轮改进」。"
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("upload_board_photo", _) => {
            if idx >= 6 {
                return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
            }
            let data_url = body.get("dataUrl").and_then(|v| v.as_str()).unwrap_or("").trim();
            if data_url.is_empty() {
                return json_err(StatusCode::BAD_REQUEST, "缺少照片数据");
            }
            if data_url.len() > 16 * 1024 * 1024 {
                return json_err(StatusCode::PAYLOAD_TOO_LARGE, "照片体积超过 16 MB，请压缩后重试");
            }
            let name = body
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("线下白板与便利贴照片.jpg")
                .trim()
                .to_string();
            let caption = body
                .get("caption")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let photo_id = uuid::Uuid::new_v4().to_string();

            let photo_entry = json!({
                "id": photo_id,
                "dataUrl": data_url,
                "name": name,
                "caption": caption,
                "ocrText": "",
                "uploadedAt": chrono::Utc::now().to_rfc3339()
            });
            if ws["steps"][idx].get("boardPhotos").and_then(|v| v.as_array()).is_none() {
                ws["steps"][idx]["boardPhotos"] = json!([]);
            }
            if let Some(arr) = ws["steps"][idx]["boardPhotos"].as_array_mut() {
                arr.push(photo_entry);
            }
            if idx == 1 && ws["steps"][1].get("discoveryPhoto").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                ws["steps"][1]["discoveryPhoto"] = json!(data_url);
            }
            if idx == 4 && ws["steps"][4].get("customPrototypeImage").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                ws["steps"][4]["customPrototypeImage"] = json!(data_url);
            }

            if let Some(notes) = ws.pointer_mut(&format!("/steps/{idx}/notes")).and_then(|v| v.as_array_mut()) {
                notes.push(json!({
                    "value": if is_en { format!("📷 Uploaded whiteboard / sticky-note photo: {name}") } else { format!("📷 已上传线下白板/便利贴照片：{name}") },
                    "reply": if is_en {
                        "Archived your team's whiteboard & sticky-note photo! AI is recognizing text and key points in the background — feel free to upload more or continue."
                    } else {
                        "已归档小组线下白板与便利贴照片！AI 正在后台识别照片中的文字与便利贴要点，你可以继续上传或进入下一步。"
                    },
                    "aiPowered": false,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }

            // Run Vision OCR + field backfill asynchronously in the background so photo upload
            // returns immediately (<200ms) and never hits macOS WKWebView's 60s request timeout.
            if !model.trim().is_empty() {
                let bg_state = state.clone();
                let bg_ws_id = id.clone();
                let bg_photo_id = photo_id.clone();
                let bg_name = name.clone();
                let bg_data_url = data_url.to_string();
                let bg_model = model.clone();
                let bg_lang = active_ws_lang.clone();
                let bg_is_en = is_en;
                let vision_prompt = match idx {
                    0 => "请仔细识别这张白板或便利贴照片中的所有手写或打印文字，逐条完整转写出来。重点提取其中关于「目标用户」「具体场景」「遇到的问题」的三要素信息，不要遗漏任何一张便利贴。",
                    1 => "请仔细识别这张访谈笔记/白板便利贴照片中的所有文字，提取访谈发现、用户原话与关键行为。",
                    2 => "请仔细识别这张白板照片中的用户画像、核心需求、阻碍与 HMW 问题草稿文字。",
                    3 => "请仔细识别这张头脑风暴/Crazy 8s/便利贴照片中的所有创意点子与投票标记。",
                    4 => "请仔细识别这张手绘原型/故事板草图照片中的界面元素、步骤文字与交互说明。",
                    _ => "请仔细识别这张测试反馈网格/白板照片中的所有正面反馈、负面问题、疑问与新点子。",
                };
                spawn_with_active_cloud(async move {
                    let _permit = vision_semaphore().acquire().await;
                    let ocr_text = ollama::analyze_image(
                        &bg_model,
                        port,
                        "你是设计思维工作坊的视觉助教。请准确、完整地识别图片中的每一张便利贴或白板手写文字，按条目清晰输出纯文本，不要编造图片中没有的内容。",
                        vision_prompt,
                        &bg_data_url,
                        500,
                    )
                    .await
                    .unwrap_or_default();
                    if ocr_text.trim().is_empty() {
                        return;
                    }
                    let Some(mut latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                        return;
                    };
                    latest_ws["engine"]["lang"] = json!(bg_lang);
                    if let Some(arr) = latest_ws["steps"][idx].get_mut("boardPhotos").and_then(|v| v.as_array_mut()) {
                        for item in arr.iter_mut() {
                            if item.get("id").and_then(|v| v.as_str()) == Some(bg_photo_id.as_str()) {
                                item["ocrText"] = json!(ocr_text);
                                break;
                            }
                        }
                    }
                    let filled_keys = workflow::backfill_fields_from_activity_transcript(
                        &mut latest_ws,
                        idx,
                        &ocr_text,
                        &bg_model,
                        port,
                    )
                    .await;
                    if let Some(notes) = latest_ws.pointer_mut(&format!("/steps/{idx}/notes")).and_then(|v| v.as_array_mut()) {
                        let fill_hint = if !filled_keys.is_empty() {
                            if bg_is_en {
                                let en_labels: Vec<&str> = filled_keys.iter().map(|k| workflow::field_label_en(k)).collect();
                                format!("\n\n✓ Auto-extracted and populated fields: {}", en_labels.join(", "))
                            } else {
                                format!("\n\n✓ 已自动根据照片内容提取并回填字段：{}", filled_keys.join("、"))
                            }
                        } else {
                            String::new()
                        };
                        notes.push(json!({
                            "value": if bg_is_en { format!("🔍 Recognized whiteboard photo text: {bg_name}") } else { format!("🔍 已自动识别白板照片文字：{bg_name}") },
                            "reply": if bg_is_en {
                                format!("Recognized text from your whiteboard / sticky-note photo:\n\n{ocr_text}{fill_hint}")
                            } else {
                                format!("已识别白板/便利贴照片中的文字内容：\n\n{ocr_text}{fill_hint}")
                            },
                            "aiPowered": true,
                            "timestamp": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    if cloud_llm::active_block_error().is_some() {
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut latest_ws) {
                        eprintln!("[store] background OCR save failed: {e}");
                    }
                });
            }
        }
        ("delete_board_photo", _) => {
            if idx >= 6 {
                return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
            }
            let photo_id = body.get("photoId").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(arr) = ws["steps"][idx].get_mut("boardPhotos").and_then(|v| v.as_array_mut()) {
                arr.retain(|item| item.get("id").and_then(|v| v.as_str()) != Some(photo_id));
            }
        }
        ("save_activity_transcript", _) => {
            if idx >= 6 {
                return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
            }
            let transcript = body
                .get("transcript")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            ws["steps"][idx]["liveTranscript"] = json!(transcript);
            ws["steps"][idx]["liveTranscriptUpdatedAt"] = json!(chrono::Utc::now().to_rfc3339());
        }
        ("summarize_activity", _) => {
            if idx >= 6 {
                return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
            }
            let transcript = body
                .get("transcript")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let duration_secs = body
                .get("durationSeconds")
                .and_then(|v| v.as_u64())
                .unwrap_or(300);
            let activity_title = body
                .get("activityTitle")
                .and_then(|v| v.as_str())
                .unwrap_or("小组限时讨论")
                .trim()
                .to_string();
            let filter_photos = body.get("filterPhotos").and_then(|v| v.as_bool()).unwrap_or(false);
            let round_photo_ids: Vec<String> = body
                .get("roundPhotoIds")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let async_job = body.get("asyncJob").and_then(|v| v.as_bool()).unwrap_or(false);

            if async_job {
                let job_id = uuid::Uuid::new_v4().to_string();
                set_async_job(
                    &job_id,
                    json!({
                        "status": "running",
                        "progress": 5,
                        "message": if is_en { "Organizing discussion transcript & whiteboard photos..." } else { "正在整理讨论录音与白板照片…" }
                    }),
                );
                let bg_state = state.clone();
                let bg_ws_id = id.clone();
                let bg_job_id = job_id.clone();
                let bg_model = model.clone();
                let bg_filter_photos = filter_photos;
                let bg_round_photo_ids = round_photo_ids.clone();
                let bg_lang = active_ws_lang.clone();
                let bg_is_en = is_en;
                spawn_with_active_cloud(async move {
                    let _permit = vision_semaphore().acquire().await;
                    let Some(mut latest_ws) = bg_state.store.load_workshop(&bg_ws_id) else {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": if bg_is_en { "Workshop not found" } else { "未找到工作坊" } }));
                        return;
                    };
                    latest_ws["engine"]["lang"] = json!(bg_lang);
                    let (_, max_imgs) = ollama::inspect_model_vision(port, &bg_model).await;
                    let batch_size = if max_imgs > 0 { max_imgs.min(6) } else { 3 };

                    let mut photo_texts: Vec<String> = Vec::new();
                    let mut pending_indices: Vec<usize> = Vec::new();
                    let mut pending_urls: Vec<String> = Vec::new();
                    let photo_count = latest_ws["steps"][idx]
                        .get("boardPhotos")
                        .and_then(|v| v.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0);
                    for pi in 0..photo_count {
                        if bg_filter_photos {
                            let pid = latest_ws
                                .pointer(&format!("/steps/{idx}/boardPhotos/{pi}/id"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            if !bg_round_photo_ids.iter().any(|x| x == pid) {
                                continue;
                            }
                        }
                        let existing_ocr = latest_ws
                            .pointer(&format!("/steps/{idx}/boardPhotos/{pi}/ocrText"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim()
                            .to_string();
                        if !existing_ocr.is_empty() {
                            photo_texts.push(existing_ocr);
                        } else {
                            let durl = latest_ws
                                .pointer(&format!("/steps/{idx}/boardPhotos/{pi}/dataUrl"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();
                            if !durl.is_empty() && !bg_model.trim().is_empty() {
                                pending_indices.push(pi);
                                pending_urls.push(durl);
                            }
                        }
                    }

                    if !pending_urls.is_empty() {
                        let total_pending = pending_urls.len();
                        let total_batches = total_pending.div_ceil(batch_size.max(1));
                        for (bi, chunk) in pending_urls.chunks(batch_size.max(1)).enumerate() {
                            let start_n = bi * batch_size + 1;
                            let end_n = (bi * batch_size + chunk.len()).min(total_pending);
                            let pct = 10 + (bi * 65) / total_batches.max(1);
                            set_async_job(
                                &bg_job_id,
                                json!({
                                    "status": "running",
                                    "progress": pct,
                                    "message": if total_batches > 1 {
                                        format!("正在分批识别第 {}/{total_batches} 批白板照片（第 {start_n}–{end_n} 张 / 共 {total_pending} 张）…", bi + 1)
                                    } else {
                                        format!("正在识别白板照片（共 {total_pending} 张）…")
                                    }
                                }),
                            );
                            let batch_prompt = format!(
                                "请准确识别这批白板/便利贴照片（第 {start_n}–{end_n} 张，共 {total_pending} 张）中的所有手写或打印文字，按条目输出中文纯文本，不要遗漏任何便利贴。"
                            );
                            if let Ok(ocr) = ollama::analyze_images(
                                &bg_model,
                                port,
                                "你是设计思维工作坊的视觉助教。请准确识别图片中每一张便利贴或白板手写文字，按条目输出中文纯文本。",
                                &batch_prompt,
                                chunk,
                                700,
                            )
                            .await
                            {
                                if !ocr.trim().is_empty() {
                                    for &orig_pi in &pending_indices[bi * batch_size..(bi * batch_size + chunk.len()).min(total_pending)] {
                                        latest_ws["steps"][idx]["boardPhotos"][orig_pi]["ocrText"] = json!(ocr);
                                    }
                                    photo_texts.push(ocr);
                                }
                            }
                        }
                    }

                    set_async_job(
                        &bg_job_id,
                        json!({
                            "status": "running",
                            "progress": 80,
                            "message": "正在结合讨论录音与全部白板照片生成 AI 总结…"
                        }),
                    );

                    let combined_input = match (transcript.is_empty(), photo_texts.is_empty()) {
                        (false, false) => format!(
                            "【语音讨论记录】\n{transcript}\n\n【已上传白板/便利贴照片识别内容】\n{}",
                            photo_texts.join("\n---\n")
                        ),
                        (true, false) => format!("【已上传白板/便利贴照片识别内容】\n{}", photo_texts.join("\n---\n")),
                        _ => transcript.clone(),
                    };

                    let (mut summary, ai) = workflow::summarize_activity_discussion(
                        &latest_ws,
                        idx,
                        &combined_input,
                        duration_secs,
                        &activity_title,
                        &bg_model,
                        port,
                    )
                    .await;
                    set_async_job(
                        &bg_job_id,
                        json!({
                            "status": "running",
                            "progress": 92,
                            "message": "正在自动提取并回填本步字段…"
                        }),
                    );
                    let filled_keys = workflow::backfill_fields_from_activity_transcript(
                        &mut latest_ws,
                        idx,
                        &combined_input,
                        &bg_model,
                        port,
                    )
                    .await;
                    if !filled_keys.is_empty() {
                        if bg_is_en {
                            let en_labels: Vec<&str> = filled_keys.iter().map(|k| workflow::field_label_en(k)).collect();
                            summary.push_str(&format!("\n\n✓ Auto-extracted and populated fields: {}", en_labels.join(", ")));
                        } else {
                            summary.push_str(&format!("\n\n✓ 已自动从讨论中提取并回填字段：{}", filled_keys.join("、")));
                        }
                    }
                    latest_ws["steps"][idx]["liveTranscript"] = json!(transcript);
                    if latest_ws["steps"][idx].get("activityLogs").and_then(|v| v.as_array()).is_none() {
                        latest_ws["steps"][idx]["activityLogs"] = json!([]);
                    }
                    if let Some(arr) = latest_ws["steps"][idx]["activityLogs"].as_array_mut() {
                        arr.push(json!({
                            "id": uuid::Uuid::new_v4().to_string(),
                            "title": activity_title,
                            "durationSeconds": duration_secs,
                            "transcript": transcript,
                            "summary": summary,
                            "photoIds": bg_round_photo_ids,
                            "aiPowered": ai,
                            "timestamp": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    if let Some(notes) = latest_ws.pointer_mut(&format!("/steps/{idx}/notes")).and_then(|v| v.as_array_mut()) {
                        let user_msg = if bg_is_en {
                            if transcript.is_empty() {
                                format!("⏱ Completed \"{activity_title}\" (Timer ended)")
                            } else {
                                format!("🎙 \"{activity_title}\" team discussion transcript:\n{transcript}")
                            }
                        } else if transcript.is_empty() {
                            format!("⏱ 完成「{activity_title}」（计时结束）")
                        } else {
                            format!("🎙 「{activity_title}」小组讨论录音转录：\n{transcript}")
                        };
                        notes.push(json!({
                            "value": user_msg,
                            "reply": summary,
                            "aiPowered": ai,
                            "timestamp": chrono::Utc::now().to_rfc3339()
                        }));
                    }
                    if let Some(msg) = cloud_llm::active_block_error() {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": "cloud_execution_blocked", "message": msg }));
                        return;
                    }
                    if let Err(e) = bg_state.store.save_workshop(&mut latest_ws) {
                        set_async_job(&bg_job_id, json!({ "status": "error", "error": format!("保存工作坊数据失败: {e}") }));
                        return;
                    }
                    set_async_job(
                        &bg_job_id,
                        json!({
                            "status": "done",
                            "progress": 100,
                            "result": { "workshop": latest_ws, "summary": summary }
                        }),
                    );
                });
                return Json(json!({ "jobId": job_id, "async": true })).into_response();
            }

            // Synchronous fallback (if asyncJob not requested)
            let mut photo_texts: Vec<String> = Vec::new();
            let photo_count = ws["steps"][idx]
                .get("boardPhotos")
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            for pi in 0..photo_count {
                let existing_ocr = ws
                    .pointer(&format!("/steps/{idx}/boardPhotos/{pi}/ocrText"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if !existing_ocr.is_empty() {
                    photo_texts.push(existing_ocr);
                } else {
                    let durl = ws
                        .pointer(&format!("/steps/{idx}/boardPhotos/{pi}/dataUrl"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    if !durl.is_empty() && !model.trim().is_empty() {
                        if let Ok(ocr) = ollama::analyze_image(
                            &model,
                            port,
                            "你是设计思维工作坊的视觉助教。请准确识别图片中每一张便利贴或白板手写文字，按条目输出中文纯文本。",
                            "请识别这张白板/便利贴照片中的所有文字内容，重点提取关键要点，不要遗漏任何一张便利贴。",
                            &durl,
                            500,
                        )
                        .await
                        {
                            if !ocr.trim().is_empty() {
                                ws["steps"][idx]["boardPhotos"][pi]["ocrText"] = json!(ocr);
                                photo_texts.push(ocr);
                            }
                        }
                    }
                }
            }
            let combined_input = match (transcript.is_empty(), photo_texts.is_empty()) {
                (false, false) => format!(
                    "【语音讨论记录】\n{transcript}\n\n【已上传白板/便利贴照片识别内容】\n{}",
                    photo_texts.join("\n---\n")
                ),
                (true, false) => format!("【已上传白板/便利贴照片识别内容】\n{}", photo_texts.join("\n---\n")),
                _ => transcript.clone(),
            };

            let (mut summary, ai) = workflow::summarize_activity_discussion(
                &ws,
                idx,
                &combined_input,
                duration_secs,
                &activity_title,
                &model,
                port,
            )
            .await;
            let filled_keys = workflow::backfill_fields_from_activity_transcript(
                &mut ws,
                idx,
                &combined_input,
                &model,
                port,
            )
            .await;
            if !filled_keys.is_empty() {
                if is_en {
                    let en_labels: Vec<&str> = filled_keys.iter().map(|k| workflow::field_label_en(k)).collect();
                    summary.push_str(&format!("\n\n✓ Auto-extracted and populated fields: {}", en_labels.join(", ")));
                } else {
                    summary.push_str(&format!("\n\n✓ 已自动从讨论中提取并回填字段：{}", filled_keys.join("、")));
                }
            }
            ws["steps"][idx]["liveTranscript"] = json!(transcript);
            if ws["steps"][idx].get("activityLogs").and_then(|v| v.as_array()).is_none() {
                ws["steps"][idx]["activityLogs"] = json!([]);
            }
            if let Some(arr) = ws["steps"][idx]["activityLogs"].as_array_mut() {
                arr.push(json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "title": activity_title,
                    "durationSeconds": duration_secs,
                    "transcript": transcript,
                    "summary": summary,
                    "photoIds": round_photo_ids,
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
            if let Some(notes) = ws.pointer_mut(&format!("/steps/{idx}/notes")).and_then(|v| v.as_array_mut()) {
                let user_msg = if is_en {
                    if transcript.is_empty() {
                        format!("⏱ Completed \"{activity_title}\" (Timer ended)")
                    } else {
                        format!("🎙 \"{activity_title}\" team discussion transcript:\n{transcript}")
                    }
                } else if transcript.is_empty() {
                    format!("⏱ 完成「{activity_title}」（计时结束）")
                } else {
                    format!("🎙 「{activity_title}」小组讨论录音转录：\n{transcript}")
                };
                notes.push(json!({
                    "value": user_msg,
                    "reply": summary,
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("confirm_step", _) => {
            ws["steps"][idx]["ready"] = json!(true);
            ws["steps"][idx]["confirmed"] = json!(true);
            ws["steps"][idx]["needsReview"] = json!(false);
            if let Some(arr) = body.get("artifacts").and_then(|v| v.as_array()) {
                for item in arr {
                    if let (Some(ci), Some(html)) = (
                        item.get("index").and_then(|v| v.as_u64()).map(|n| n as usize),
                        item.get("html").and_then(|v| v.as_str()),
                    ) {
                        if ci < 10 {
                            ws["artifacts"]["drafts"][ci] = json!(html);
                            ws["artifacts"]["saved"][ci] = json!(html);
                        }
                    }
                }
            }
            for next_i in (idx + 1)..6 {
                workflow::sync_step_handoff(&mut ws, next_i);
            }
        }
        ("update_field", _) => {
            if idx >= 6 {
                return json_err(StatusCode::BAD_REQUEST, "无效的步骤编号");
            }
            let key = body.get("key").and_then(|v| v.as_str()).unwrap_or("").trim();
            if key.is_empty() {
                return json_err(StatusCode::BAD_REQUEST, "缺少字段名称");
            }
            let value = body.get("value").and_then(|v| v.as_str()).unwrap_or("").trim();
            if let Some(fields) = ws
                .pointer_mut(&format!("/steps/{idx}/fields"))
                .and_then(|v| v.as_object_mut())
            {
                if value.is_empty() {
                    fields.remove(key);
                } else {
                    fields.insert(key.to_string(), json!(value));
                }
            }
            let can_confirm = if idx == 1 {
                let ready = ws.pointer("/steps/1/ready").and_then(|v| v.as_bool()).unwrap_or(false);
                let has_q = !ws
                    .pointer("/steps/1/fields/一句原话")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .is_empty();
                let has_s = !ws
                    .pointer("/steps/1/fields/当时情境")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .is_empty();
                ready && has_q && has_s
            } else {
                workflow::STEP_REQUIRED[idx].iter().all(|req_k| {
                    !ws.pointer(&format!("/steps/{idx}/fields/{req_k}"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .is_empty()
                })
            };
            ws["steps"][idx]["canConfirm"] = json!(can_confirm);
            let was_confirmed = ws
                .pointer(&format!("/steps/{idx}/confirmed"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if was_confirmed {
                ws["steps"][idx]["confirmed"] = json!(false);
                workflow::invalidate_downstream(&mut ws, idx);
            }
        }
        ("regenerate_candidates", 0) => {
            let mut fields = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
            fields["__lang"] = json!(active_ws_lang.clone());
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim();
            let extra = collect_step_iteration_context(&ws, 0, feedback);
            let (cands, ai) = workflow::generate_step1_candidates_with_context(&fields, &extra, &model, port).await;
            ws["steps"][0]["candidates"] = json!(cands);
            if let Some(notes) = ws.pointer_mut("/steps/0/notes").and_then(|v| v.as_array_mut()) {
                let user_label = if is_en {
                    if feedback.is_empty() {
                        "🔄 Regenerate 3 candidate propositions".to_string()
                    } else {
                        format!("🔄 Iterate 3 candidate propositions: {feedback}")
                    }
                } else if feedback.is_empty() {
                    "🔄 重新生成三个候选命题".to_string()
                } else {
                    format!("🔄 结合新想法迭代三个候选命题：{feedback}")
                };
                let reply = if is_en {
                    if ai {
                        "Regenerated 3 candidate propositions based on your latest context and feedback — select one below or iterate further."
                    } else {
                        "Regenerated 3 candidate propositions from your current inputs — select one below or enter your own custom proposition."
                    }
                } else if ai {
                    "已结合最新上下文与你的想法重新生成 3 个候选命题，请从下方挑选或继续迭代。"
                } else {
                    "已根据当前信息重新生成 3 个候选命题，请从下方重新挑选或继续补充自拟命题。"
                };
                notes.push(json!({
                    "value": user_label,
                    "reply": reply,
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("update_storyboard_panels", 4) => {
            let Some(arr) = body.get("panels").and_then(|v| v.as_array()) else {
                return json_err(StatusCode::BAD_REQUEST, "缺少故事板分镜数组");
            };
            let panels: Vec<Value> = arr
                .iter()
                .take(9)
                .map(|item| {
                    let title = item.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let desc = item.get("desc").and_then(|v| v.as_str()).unwrap_or("").trim();
                    json!({ "title": title, "desc": desc })
                })
                .collect();
            ws["steps"][4]["storyboardPanels"] = json!(panels);
            ws["steps"][4]["storyApproved"] = json!(false);
        }
        ("save_feedback_grid", 5) => {
            let pos = body.get("positive").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let neg = body.get("negative").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let ask = body.get("question").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let new_idea = body.get("newIdea").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let improvements = body.get("improvements").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let test_goal = body.get("testGoal").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();

            if !test_goal.is_empty() {
                ws["steps"][5]["fields"]["测试目标"] = json!(test_goal);
            }
            ws["steps"][5]["feedbackGrid"] = json!({
                "positive": pos,
                "negative": neg,
                "question": ask,
                "newIdea": new_idea
            });
            let mut summary_parts: Vec<String> = Vec::new();
            if is_en {
                if !pos.is_empty() { summary_parts.push(format!("What Worked: {pos}")); }
                if !neg.is_empty() { summary_parts.push(format!("Friction Points: {neg}")); }
                if !ask.is_empty() { summary_parts.push(format!("User Questions: {ask}")); }
                if !new_idea.is_empty() { summary_parts.push(format!("New Ideas: {new_idea}")); }
            } else {
                if !pos.is_empty() { summary_parts.push(format!("有效亮点：{pos}")); }
                if !neg.is_empty() { summary_parts.push(format!("痛点卡点：{neg}")); }
                if !ask.is_empty() { summary_parts.push(format!("用户疑问：{ask}")); }
                if !new_idea.is_empty() { summary_parts.push(format!("新想法：{new_idea}")); }
            }
            if !summary_parts.is_empty() {
                let joined = summary_parts.join(if is_en { "; " } else { "；" });
                ws["steps"][5]["fields"]["现场反馈"] = json!(joined.clone());
                ws["steps"][5]["fields"]["测试发现"] = json!(joined);
            }
            if !improvements.is_empty() {
                ws["steps"][5]["fields"]["本轮改进"] = json!(improvements.clone());
                ws["steps"][5]["fields"]["优先改进项"] = json!(improvements);
            }
            ws["steps"][5]["ready"] = json!(true);
            ws["steps"][5]["canConfirm"] = json!(true);
        }
        ("resynthesize_feedback", 5) => {
            let feedback = body.get("feedback").and_then(|v| v.as_str()).unwrap_or("").trim();
            if !feedback.is_empty() {
                if let Some(notes) = ws.pointer_mut("/steps/5/notes").and_then(|v| v.as_array_mut()) {
                    notes.push(json!({
                        "value": if is_en { format!("Added testing feedback notes: {feedback}") } else { format!("补充测试反馈想法：{feedback}") },
                        "reply": if is_en {
                            "Recorded your additional notes — re-synthesizing the 4-Quadrant Feedback Grid."
                        } else {
                            "已记录你的补充想法，正在重新归纳四格测试反馈表。"
                        },
                        "aiPowered": false,
                        "timestamp": chrono::Utc::now().to_rfc3339()
                    }));
                }
            }
            let (grid, ai) = workflow::generate_feedback_synthesis(&ws, &model, port).await;
            ws["steps"][5]["feedbackGrid"] = grid;
            if let Some(notes) = ws.pointer_mut("/steps/5/notes").and_then(|v| v.as_array_mut()) {
                let reply = if is_en {
                    if ai {
                        "Re-synthesized the 4-Quadrant Feedback Grid with your latest observations — Card 6-2 on the right is updated."
                    } else {
                        "Re-organized the 4-Quadrant Feedback Grid from current live feedback — Card 6-2 on the right is updated."
                    }
                } else if ai {
                    "已结合最新想法与现场反馈重新整理四格反馈表，右侧卡片已同步更新。"
                } else {
                    "已根据当前现场反馈重新整理四格反馈表，右侧卡片已同步更新。"
                };
                notes.push(json!({
                    "value": if is_en { "🔄 Re-synthesize 4-Quadrant Feedback Grid" } else { "🔄 重新整理四格反馈表" },
                    "reply": reply,
                    "aiPowered": ai,
                    "timestamp": chrono::Utc::now().to_rfc3339()
                }));
            }
        }
        ("sync_artifacts", _) => {
            if let Some(arr) = body.get("artifacts").and_then(|v| v.as_array()) {
                for item in arr {
                    if let (Some(ci), Some(html)) = (
                        item.get("index").and_then(|v| v.as_u64()).map(|n| n as usize),
                        item.get("html").and_then(|v| v.as_str()),
                    ) {
                        if ci < 10 {
                            ws["artifacts"]["drafts"][ci] = json!(html);
                            ws["artifacts"]["saved"][ci] = json!(html);
                        }
                    }
                }
            }
            for next_i in (idx + 1)..6 {
                workflow::sync_step_handoff(&mut ws, next_i);
            }
        }
        _ => return json_err(StatusCode::BAD_REQUEST, format!("不支持的操作：{action}")),
    }

    if let Some(msg) = cloud_llm::active_block_error() {
        return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
    }
    if let Err(resp) = persist_workshop(&state.store, &mut ws) {
        return resp;
    }
    state.store.export_outputs(&ws);
    Json(json!({ "workshop": ws })).into_response()
}

async fn api_put_artifact(
    State(state): State<Arc<AppState>>,
    AxumPath((id, card_idx)): AxumPath<(String, usize)>,
    Json(body): Json<Value>,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    let html = body.get("html").and_then(|v| v.as_str()).unwrap_or("");
    if card_idx < 10 {
        if !html.is_empty() {
            ws["artifacts"]["drafts"][card_idx] = json!(html);
            ws["artifacts"]["saved"][card_idx] = json!(html);
        }
        if let Some(md) = body.get("canvasMarkdown").and_then(|v| v.as_str()) {
            if ws["artifacts"].get("canvasMarkdown").and_then(|v| v.as_object()).is_none() {
                ws["artifacts"]["canvasMarkdown"] = json!({});
            }
            ws["artifacts"]["canvasMarkdown"][card_idx.to_string()] = json!(md);
        }
    }
    let owner_step = workflow::STEP_ARTIFACT_INDEXES
        .iter()
        .position(|list| list.contains(&card_idx));
    if let Some(owner) = owner_step {
        ws["steps"][owner]["confirmed"] = json!(false);
        workflow::invalidate_downstream(&mut ws, owner);
    }
    if let Err(resp) = persist_workshop(&state.store, &mut ws) {
        return resp;
    }
    Json(json!({
        "ok": true,
        "workshop": ws,
        "ownerStep": owner_step.map(|i| i as i64).unwrap_or(-1)
    }))
    .into_response()
}

async fn api_report_fact(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Value>,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    if !workflow::is_unlocked(&ws, 7) {
        return json_err(StatusCode::FORBIDDEN, "请先确认前六步。");
    }
    let fid = body.get("id").and_then(|v| v.as_str()).unwrap_or("").trim();
    if fid.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少报告补充项编号");
    }
    let val = body.get("value").and_then(|v| v.as_str()).unwrap_or("待补");
    if !ws.get("report").is_some_and(|v| v.is_object()) {
        ws["report"] = json!({ "facts": {} });
    }
    if !ws["report"].get("facts").is_some_and(|v| v.is_object()) {
        ws["report"]["facts"] = json!({});
    }
    ws["report"]["facts"][fid] = json!(val);
    if let Err(resp) = persist_workshop(&state.store, &mut ws) {
        return resp;
    }
    Json(json!({ "ok": true, "report": ws["report"], "workshop": ws })).into_response()
}

async fn api_report_generate(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let cloud_ctx = match cloud_llm::parse_cloud_context_from_request(&headers, &body) {
        Ok(c) => c,
        Err((status, msg)) => return cloud_blocked_response(status, msg),
    };
    cloud_llm::ACTIVE_CLOUD_LLM
        .scope(cloud_ctx, async move {
            let Some(mut ws) = state.store.load_workshop(&id) else {
                return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
            };
            if !workflow::is_unlocked(&ws, 7) {
                return json_err(StatusCode::FORBIDDEN, "请先完成并确认前六步，再生成项目报告。");
            }
            let fast_mode = body
                .get("fastMode")
                .or_else(|| body.get("fast_mode"))
                .or_else(|| body.get("fast"))
                .and_then(|v| v.as_bool())
                .or_else(|| {
                    body.get("mode")
                        .and_then(|v| v.as_str())
                        .map(|m| m.eq_ignore_ascii_case("fast") || m.eq_ignore_ascii_case("template-fast"))
                })
                .unwrap_or_else(|| !body.get("useLocalModel").and_then(|v| v.as_bool()).unwrap_or(true));
            let (model, port) = extract_engine(&body, &ws);
            if let Some(lang) = body.pointer("/engine/lang").and_then(|v| v.as_str()) {
                ws["engine"]["lang"] = json!(lang);
            }
            let outcome = workflow::generate_report_with_provenance(&ws, &model, port, fast_mode).await;
            if outcome.source == "blocked-fail-closed" {
                let msg = outcome.fallback_reason.unwrap_or_else(|| "cloud_execution_blocked".to_string());
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            if let Some(msg) = cloud_llm::active_block_error() {
                return cloud_blocked_response(StatusCode::FORBIDDEN, msg);
            }
            let ai_powered = outcome.is_ai_powered();
            report_provenance::apply_outcome_to_workshop_report(&mut ws, &outcome);
            ws["updatedAt"] = json!(chrono::Utc::now().to_rfc3339());
            if let Err(err_resp) = report_provenance::save_workshop_checked(&state.store, &ws) {
                return err_resp.into_response();
            }
            state.store.export_outputs(&ws);
            Json(json!({
                "ok": true,
                "aiPowered": ai_powered,
                "report": ws["report"],
                "workshop": ws
            }))
            .into_response()
        })
        .await
}

async fn api_report_put(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Value>,
) -> Response {
    let Some(mut ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    if !workflow::is_unlocked(&ws, 7) {
        return json_err(StatusCode::FORBIDDEN, "请先确认前六步。");
    }
    if !ws.get("report").is_some_and(|v| v.is_object()) {
        ws["report"] = json!({ "facts": {} });
    }
    let confirming_only = body.get("confirmed").and_then(|v| v.as_bool()) == Some(true);
    if let Some(md) = body.get("markdown").and_then(|v| v.as_str()) {
        let md_changed = ws.pointer("/report/markdown").and_then(|v| v.as_str()) != Some(md);
        ws["report"]["markdown"] = json!(md);
        if md_changed || !confirming_only {
            ws["report"]["userEdited"] = json!(true);
        }
    }
    if let Some(conf) = body.get("confirmed").and_then(|v| v.as_bool()) {
        ws["report"]["confirmed"] = json!(conf);
    }
    if let Err(resp) = persist_workshop(&state.store, &mut ws) {
        return resp;
    }
    let out_dir = state.store.export_outputs(&ws);
    Json(json!({
        "ok": true,
        "report": ws["report"],
        "workshop": ws,
        "outputDir": out_dir.to_string_lossy()
    }))
    .into_response()
}

async fn api_report_markdown(
    State(state): State<Arc<AppState>>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    let Some(ws) = state.store.load_workshop(&id) else {
        return json_err(StatusCode::NOT_FOUND, "未找到工作坊");
    };
    let Some(md) = ws
        .pointer("/report/markdown")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
    else {
        return json_err(StatusCode::NOT_FOUND, "尚未生成项目报告");
    };
    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/markdown; charset=utf-8"),
    );
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_static("attachment; filename=\"project-report.md\""),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    (StatusCode::OK, headers, md.to_string()).into_response()
}

fn mime_for(path: &std::path::Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "mp3" => "audio/mpeg",
        _ => "application/octet-stream",
    }
}

fn active_web_dist_dir(data_dir: &Path) -> Option<PathBuf> {
    let dir = data_dir.join("web-dist");
    if !dir.join("index.html").is_file() {
        return None;
    }
    let ver = fs::read_to_string(dir.join(".version")).ok()?;
    let ver = ver.trim();
    if ver.is_empty() {
        return None;
    }
    let app_ver = env!("CARGO_PKG_VERSION");
    let newer_semver = parse_semver(ver) > parse_semver(app_ver);
    let same_base_hotfix = ver.starts_with(&format!("{app_ver}-web."));
    if newer_semver || same_base_hotfix {
        Some(dir)
    } else {
        None
    }
}

async fn sync_web_bundle_if_needed(data_dir: PathBuf) -> Value {
    let app_ver = env!("CARGO_PKG_VERSION");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent(format!("AIDT/{app_ver}"))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let manifest_url = format!(
        "https://files.workspacex.cn/aidt/latest.json?t={}",
        chrono::Utc::now().timestamp()
    );
    let resp = match client.get(&manifest_url).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return json!({ "updated": false, "reason": "manifest_unreachable" }),
    };
    let m = match resp.json::<Value>().await {
        Ok(v) => v,
        Err(_) => return json!({ "updated": false, "reason": "manifest_invalid" }),
    };
    let Some(wb) = m.get("webBundle") else {
        return json!({ "updated": false, "reason": "no_web_bundle" });
    };
    let web_ver = wb.get("version").and_then(|x| x.as_str()).unwrap_or("").trim();
    let web_url = wb.get("url").and_then(|x| x.as_str()).unwrap_or("").trim();
    let min_app = wb.get("minAppVersion").and_then(|x| x.as_str()).unwrap_or(app_ver).trim();
    if web_ver.is_empty() || web_url.is_empty() {
        return json!({ "updated": false, "reason": "incomplete_web_bundle" });
    }
    if parse_semver(app_ver) < parse_semver(min_app) {
        return json!({ "updated": false, "reason": "requires_full_installer", "minAppVersion": min_app });
    }
    let eligible = parse_semver(web_ver) > parse_semver(app_ver)
        || web_ver.starts_with(&format!("{app_ver}-web."));
    if !eligible {
        return json!({ "updated": false, "reason": "already_bundled" });
    }
    let current_hot = fs::read_to_string(data_dir.join("web-dist").join(".version"))
        .unwrap_or_default();
    if current_hot.trim() == web_ver {
        return json!({ "updated": false, "reason": "already_synced", "webVersion": web_ver });
    }

    let dl_client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent(format!("AIDT/{app_ver}"))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    let bytes = match dl_client.get(web_url).send().await {
        Ok(r) if r.status().is_success() => match r.bytes().await {
            Ok(b) if !b.is_empty() => b,
            _ => return json!({ "updated": false, "reason": "download_read_failed" }),
        },
        _ => return json!({ "updated": false, "reason": "download_failed" }),
    };

    let archive_path = data_dir.join("web-dist-staging.tar.gz");
    let staging_dir = data_dir.join("web-dist-staging");
    let target_dir = data_dir.join("web-dist");
    let _ = fs::remove_dir_all(&staging_dir);
    if fs::create_dir_all(&staging_dir).is_err() || fs::write(&archive_path, &bytes).is_err() {
        return json!({ "updated": false, "reason": "io_write_failed" });
    }

    let status = tokio::process::Command::new("tar")
        .arg("-xzf")
        .arg(&archive_path)
        .arg("-C")
        .arg(&staging_dir)
        .status()
        .await;
    let _ = fs::remove_file(&archive_path);
    if !matches!(status, Ok(s) if s.success()) || !staging_dir.join("index.html").is_file() {
        let _ = fs::remove_dir_all(&staging_dir);
        return json!({ "updated": false, "reason": "extract_failed" });
    }
    let _ = fs::write(staging_dir.join(".version"), web_ver);
    let _ = fs::remove_dir_all(&target_dir);
    if fs::rename(&staging_dir, &target_dir).is_err() {
        let _ = fs::remove_dir_all(&staging_dir);
        return json!({ "updated": false, "reason": "swap_failed" });
    }
    println!("[web-hot-update] 前端热更新已就绪: {web_ver}");
    json!({ "updated": true, "webVersion": web_ver })
}

async fn api_update_web_sync(State(state): State<Arc<AppState>>) -> Response {
    if is_embedded_mode()
        || isolation_guard::is_isolated_mode()
        || std::env::var("AIDT_DISABLE_WEB_HOTFIX")
            .ok()
            .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
    {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "updated": false,
                "reason": if isolation_guard::is_isolated_mode() {
                    "disabled_in_isolated_mode"
                } else {
                    "disabled_in_embedded_mode"
                }
            })),
        )
            .into_response();
    }
    Json(sync_web_bundle_if_needed(state.store.data_dir.clone()).await).into_response()
}

async fn static_handler(
    State(state): State<Arc<AppState>>,
    req_headers: HeaderMap,
    uri: Uri,
) -> Response {
    let raw_path = uri.path();
    let rel = if raw_path == "/" { "index.html" } else { raw_path.trim_start_matches('/') };
    if rel.contains("..") {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let hot_dist = active_web_dist_dir(&state.store.data_dir);
    let mut candidates: Vec<PathBuf> = Vec::with_capacity(4);
    if let Some(ref hd) = hot_dist {
        candidates.push(hd.join(rel));
    }
    candidates.push(state.store.root_dir.join("dist").join(rel));
    candidates.push(state.store.root_dir.join("public").join(rel));
    // Also support flat staged layout (e.g. Tauri Resources/aidt-studio where assets/ sits directly under root_dir)
    candidates.push(state.store.root_dir.join(rel));
    for p in candidates {
        if p.is_file() {
            if let Ok(bytes) = fs::read(&p) {
                let total = bytes.len();
                let mime = mime_for(&p);
                let cache_val = if rel.starts_with("assets/index-") {
                    "public, max-age=31536000, immutable"
                } else if rel.starts_with("academy-audio/") || rel.starts_with("assets/") {
                    "public, max-age=86400"
                } else {
                    "no-cache"
                };

                // Full HTTP 206 Partial Content Range support (REQUIRED by Safari/WKWebView AVFoundation for .m4a audio!)
                if let Some(range_hdr) = req_headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
                    if let Some(spec) = range_hdr.strip_prefix("bytes=") {
                        if let Some((start_s, end_s)) = spec.split_once('-') {
                            let start: usize = start_s.trim().parse().unwrap_or(0);
                            let end: usize = if end_s.trim().is_empty() {
                                total.saturating_sub(1)
                            } else {
                                end_s.trim().parse().unwrap_or(total.saturating_sub(1)).min(total.saturating_sub(1))
                            };
                            if start <= end && start < total {
                                let slice = bytes[start..=end].to_vec();
                                let mut headers = HeaderMap::new();
                                headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
                                headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                                headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache_val));
                                headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
                                if let Ok(cr) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")) {
                                    headers.insert(header::CONTENT_RANGE, cr);
                                }
                                if let Ok(cl) = HeaderValue::from_str(&slice.len().to_string()) {
                                    headers.insert(header::CONTENT_LENGTH, cl);
                                }
                                return (StatusCode::PARTIAL_CONTENT, headers, slice).into_response();
                            }
                        }
                    }
                }

                let mut headers = HeaderMap::new();
                headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
                headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache_val));
                headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
                return (StatusCode::OK, headers, bytes).into_response();
            }
        }
    }
    // Do not serve SPA index.html for missing binary/media/static asset files!
    let lower_rel = rel.to_ascii_lowercase();
    if [
        ".m4a", ".mp3", ".wav", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".js", ".css",
        ".glb", ".stl", ".pdf", ".json", ".woff2",
    ]
    .iter()
    .any(|ext| lower_rel.ends_with(ext))
    {
        return (StatusCode::NOT_FOUND, "Asset Not Found").into_response();
    }
    let index_html = hot_dist
        .map(|d| d.join("index.html"))
        .filter(|p| p.is_file())
        .unwrap_or_else(|| state.store.root_dir.join("dist").join("index.html"));
    if let Ok(bytes) = fs::read(&index_html) {
        let mut headers = HeaderMap::new();
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8"));
        return (StatusCode::OK, headers, bytes).into_response();
    }
    (StatusCode::NOT_FOUND, "Not Found (请先运行 npm run build)").into_response()
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            sig.recv().await;
        } else {
            std::future::pending::<()>().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    println!("收到退出信号，正在优雅关闭 AIDT 服务...");
}

pub(crate) fn build_app_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/api/health", get(api_health))
        .route("/api/status", get(api_status))
        .route("/api/update/check", get(api_update_check))
        .route("/api/update/status", get(api_update_status))
        .route("/api/update/download", post(api_update_download))
        .route("/api/update/install", post(api_update_install))
        .route("/api/update/web-sync", post(api_update_web_sync))
        .route("/api/engine/status", get(api_engine_status))
        .route("/api/engine/start", post(api_engine_start))
        .route("/api/engine/test", post(api_engine_test))
        .route("/api/voice/status", get(api_voice_status))
        .route("/api/voice/start", post(api_voice_start))
        .route("/api/voice/tts", post(api_voice_tts))
        .route("/api/voice/cloud", get(api_voice_cloud_status).post(api_voice_cloud_save))
        .route("/api/voice/stt", post(api_voice_stt))
        .route("/api/voice/transcribe", post(api_voice_stt))
        .route("/api/voice/extract-doc", post(api_voice_extract_doc))
        .route("/api/forma/status", get(api_forma_status))
        .route("/api/forma/sand3d/search", post(api_forma_sand3d_search))
        .route("/api/forma/sand3d/object/:id", get(api_forma_sand3d_object))
        .route("/api/forma/sand3d/asset", get(api_forma_sand3d_asset))
        .route("/api/image/status", get(api_image_status))
        .route("/api/image/start", post(api_image_start))
        .route("/api/image/test", post(api_image_test))
        .route("/api/image/cancel", post(api_image_cancel))
        .route("/api/jobs/:job_id", get(api_get_job))
        .route("/api/models", get(api_models_catalog))
        .route("/api/models/catalog", get(api_models_catalog))
        .route("/api/models/download", post(api_models_download))
        .route("/api/models/pause", post(api_models_pause))
        .route("/api/models/delete", post(api_models_delete))
        .route("/api/export/pdf", post(api_export_pdf))
        .route("/api/workshops", get(api_list_workshops).post(api_create_workshop))
        .route("/api/workshops/:id/cover", get(api_get_workshop_cover))
        .route(
            "/api/workshops/:id",
            get(api_get_workshop)
                .put(api_put_hydrated_workshop)
                .patch(api_patch_workshop)
                .delete(api_delete_workshop),
        )
        .route("/api/workshops/:id/steps/:idx/enter", post(api_step_enter))
        .route("/api/workshops/:id/steps/:idx/message", post(api_step_message))
        .route("/api/workshops/:id/steps/:idx/action", post(api_step_action))
        .route("/api/workshops/:id/steps/:idx/voice-duplex", post(api_step_voice_duplex))
        .route("/api/workshops/:id/steps/4/generate-image", post(api_step4_generate_image))
        .route("/api/workshops/:id/steps/4/generate-storyboard-frame", post(api_step4_generate_storyboard_frame))
        .route("/api/workshops/:id/steps/4/generate-ppt-slide", post(api_step4_generate_ppt_slide))
        .route("/api/workshops/:id/steps/4/forma-options", post(api_step4_forma_options))
        .route("/api/workshops/:id/steps/4/generate-3d", post(api_step4_generate_3d))
        .route("/api/workshops/:id/steps/4/3d/:filename", get(api_step4_get_3d_asset))
        .route("/api/workshops/:id/artifacts/:card_idx", put(api_put_artifact))
        .route("/api/workshops/:id/report/fact", post(api_report_fact))
        .route("/api/workshops/:id/report/generate", post(api_report_generate))
        .route("/api/workshops/:id/report/markdown", get(api_report_markdown))
        .route("/api/workshops/:id/report", put(api_report_put))
        .fallback(get(static_handler))
        .layer(DefaultBodyLimit::max(80 * 1024 * 1024))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("AIDT_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(3456);

    let state = Arc::new(AppState {
        store: Store::new(),
        models: ModelManager::new(),
        port,
        started_at: std::time::Instant::now(),
    });

    // Auto-start local engines only in standalone non-isolated mode; when embedded inside
    // WorkspaceX or running in isolated mode, never auto-start default host ports or web hotfix sync.
    if !is_embedded_mode() && !isolation_guard::is_isolated_mode() {
        let root_for_voice = state.store.root_dir.clone();
        let models_for_voice = state.store.models_dir.clone();
        tokio::spawn(async move {
            let _ = ollama::start_local_engine(11434).await;
        });
        tokio::spawn(async move {
            let minicpm_dir = models_for_voice.join("minicpm-o-4_5");
            if minicpm_dir.join(".complete.json").is_file() || minicpm_dir.is_dir() {
                let _ = voice::start_minicpm_voice(&root_for_voice, 8088).await;
            }
        });
        let disable_web_hotfix = std::env::var("AIDT_DISABLE_WEB_HOTFIX")
            .ok()
            .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"));
        if !disable_web_hotfix {
            let data_for_web_sync = state.store.data_dir.clone();
            tokio::spawn(async move {
                let _ = sync_web_bundle_if_needed(data_for_web_sync).await;
            });
        }
    }

    let app = build_app_router(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    println!("AIDT Rust 本地工作坊服务已启动：http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind failed");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("serve failed");
}

#[cfg(test)]
mod bilingual_main_tests {
    use super::*;

    fn persona_iteration_fixture(is_en: bool) -> Value {
        json!({"engine": {"lang": if is_en { "en" } else { "zh" }}, "steps": [{}, {}, {
            "activePersonaId": "example", "notes": [], "fields": {"核心需求": "Clear signs"},
            "personaCandidates": [{
                "id": "example", "version": 1, "name": "Lee · Visitor", "personName": "Lee",
                "tagline": "Visitor", "role": "Visitor", "summary": "Visits on weekends",
                "coreNeed": "Clear signs", "scene": "Station", "barrier": "Crowds",
                "age": "31", "gender": "Female", "outcome": "Find the platform",
                "details": {"区域": "Custom", "年龄": "31岁"}
            }]
        }]})
    }

    #[tokio::test]
    async fn persona_iteration_records_feedback_without_promoting_echo_or_failure_to_fact() {
        for is_en in [false, true] {
            let mut ws = persona_iteration_fixture(is_en);
            let mut echo = ws["steps"][2]["personaCandidates"][0].clone();
            echo["name"] = json!("Lee");
            echo["summary"] = json!(" Visits  on weekends ");
            let normalized_age = json!({"age": "31岁"});
            for result in [Some(&echo), Some(&normalized_age), None] {
                let mut expected = ws["steps"][2].clone();
                let feedback = "Check wheelchair access";
                apply_persona_iteration(&mut ws, 0, feedback, result, is_en, 0).await;
                let note = ws["steps"][2]["notes"].as_array_mut().unwrap().pop().unwrap();
                assert_eq!(note["aiPowered"], false);
                assert!(note["reply"].as_str().unwrap().contains(if is_en { "not changed" } else { "未更新" }));
                expected["personaCandidates"][0]["discussionNotes"] = json!(feedback);
                assert_eq!(ws["steps"][2], expected);
            }
        }
    }

    #[tokio::test]
    async fn persona_iteration_distinguishes_visible_and_detail_changes_and_protects_confirmed_cards() {
        for is_en in [false, true] {
            let mut ws = persona_iteration_fixture(is_en);
            // Returning to edit a persona may leave the previous HMW choice in the workshop.
            ws["steps"][2]["hmwChoice"] = json!("How might we improve navigation?");
            ws["steps"][2]["personaConfirmed"] = json!(false);
            let revise = json!({"coreNeed": "Readable signs", "summary": "  "});
            apply_persona_iteration(&mut ws, 0, "Signage", Some(&revise), is_en, 0).await;
            let step = &ws["steps"][2];
            assert_eq!(step["personaCandidates"][0]["version"], 2);
            assert_eq!(step["fields"]["核心需求"], "Readable signs");
            assert_eq!(step["notes"][0]["aiPowered"], true);
            assert!(step["notes"][0]["reply"].as_str().unwrap().contains("V2"));
            apply_persona_iteration(&mut ws, 0, "Age correction", Some(&json!({"age":"32"})), is_en, 0).await;
            let step = &ws["steps"][2];
            assert!(step["notes"][1]["reply"].as_str().unwrap().contains(if is_en { "Only persona details" } else { "仅更新" }));
            assert_eq!(step["personaDetails"]["年龄"], if is_en { "32" } else { "32岁" });
            assert_eq!(step["personaDetails"]["区域"], "Custom");
            assert_eq!(step["personaCandidates"][0]["summary"], "Visits on weekends");
            ws["steps"][2]["confirmed"] = json!(true);
            apply_persona_iteration(&mut ws, 0, "New suggestion", Some(&json!({"role":"Manager"})), is_en, 0).await;
            let persona = &ws["steps"][2]["personaCandidates"][0];
            assert_eq!(persona["role"], "Visitor");
            assert_eq!(persona["version"], 3);
            assert_eq!(persona["discussionNotes"], "New suggestion");
        }
    }

    #[tokio::test]
    async fn persona_iteration_does_not_reselect_an_inactive_candidate() {
        let mut ws = persona_iteration_fixture(false);
        let mut other = ws["steps"][2]["personaCandidates"][0].clone();
        other["id"] = json!("other");
        ws["steps"][2]["personaCandidates"].as_array_mut().unwrap().push(other);
        apply_persona_iteration(&mut ws, 1, "Revisit", Some(&json!({"coreNeed":"Shaded seating"})), false, 0).await;
        let step = &ws["steps"][2];
        assert_eq!(step["activePersonaId"], "example");
        assert_eq!(step["fields"]["核心需求"], "Clear signs");
        assert_eq!(step["personaCandidates"][1]["coreNeed"], "Shaded seating");
    }

    #[tokio::test]
    async fn offline_guide_revision_keeps_history_out_of_questions() {
        let ws = json!({ "steps": [{}, {
            "notes": [{ "value": "之前的讨论消息" }],
            "liveTranscript": "之前的录音内容"
        }] });
        let goal = "等候时如何决定离开";
        let feedback = "追加追问：\n后来你向谁确认？";
        let context = collect_step_iteration_context(&ws, 1, feedback);
        assert!(context.contains("之前的讨论消息") && context.contains("之前的录音内容"));
        for is_en in [false, true] {
            let (initial, _) = workflow::generate_step2_guide_with_lang(
                "等候体验", "旅客", goal, "", "", 11434, is_en, None,
            ).await;
            let (revised, ai) = workflow::generate_step2_guide_with_lang(
                "等候体验", "旅客", goal, "", "", 11434, is_en,
                Some(workflow::GuideRevision { feedback, context: &context }),
            ).await;
            assert!(!ai);
            assert_eq!(revised["主要问题"], initial["主要问题"]);
            assert!(revised["主要问题"].as_str().unwrap().contains(goal));
            let followups = revised["扩展问题"].as_str().unwrap();
            assert_eq!(followups.lines().count(), 4);
            assert!(followups.contains("后来你向谁确认？"));
            assert!(!followups.contains('【') && !followups.contains("之前的"));
        }
    }

    #[test]
    fn default_storyboard_and_ppt_respect_engine_lang() {
        let ws_en = json!({
            "title": "Campus Dining Improvement",
            "engine": { "lang": "en" },
            "steps": [
                { "fields": { "目标用户": "Freshman commuters", "遇到的问题": "Long cafeteria queues" }, "chosen": "Reducing peak-hour dining wait times" },
                { "fields": { "一句原话": "I only have 20 minutes between classes." } },
                { "fields": { "画像名称": "Alex" }, "hmwChoice": "How might we help commuters grab lunch in under 5 minutes?" },
                { "fields": { "一句话点子": "Smart Locker Pre-Order Pickup" } },
                { "fields": { "原型用途": "Test 3-tap locker pickup" } },
                { "fields": {} }
            ]
        });

        let frames_en = default_storyboard_frames(&ws_en, 6);
        assert_eq!(frames_en.len(), 6);
        let first_title_en = frames_en[0]["title"].as_str().unwrap_or("");
        assert!(first_title_en.contains("01 · Story Context"), "expected English storyboard frame title, got: {first_title_en}");
        assert!(
            !first_title_en.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)),
            "expected zero CJK in English storyboard title, got: {first_title_en}"
        );

        let (deck_title_en, _, slides_en) = default_ppt_slides(&ws_en, 6);
        assert_eq!(slides_en.len(), 6);
        assert!(deck_title_en.contains("Smart Locker Pre-Order Pickup"), "expected English deck title, got: {deck_title_en}");
        let slide_title_en = slides_en[0]["title"].as_str().unwrap_or("");
        assert!(slide_title_en.contains("01 · Cover"), "expected English slide title, got: {slide_title_en}");
        assert!(
            !slides_en[1]["title"].as_str().unwrap_or("").chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)),
            "expected zero CJK in English slide 2 title"
        );

        let mut ws_zh = ws_en.clone();
        ws_zh["engine"]["lang"] = json!("zh");
        let frames_zh = default_storyboard_frames(&ws_zh, 6);
        assert!(frames_zh[0]["title"].as_str().unwrap_or("").contains("故事背景"));
        let (_, _, slides_zh) = default_ppt_slides(&ws_zh, 6);
        assert!(slides_zh[1]["title"].as_str().unwrap_or("").contains("痛点"));
    }
}
