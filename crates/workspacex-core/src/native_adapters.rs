//! Round 4 (RT2-401..405): Pluggable Native Multimodal Adapter Registry & Scheme B Vector Engine Seam
//!
//! - Model Matrix (User-Locked):
//!   * Unified Text + Vision: `qwen3.5:4b` (8GB fallback: `qwen3.5:2b`) via `mistral.rs` / `ollama`
//!   * Image Generation & Editing: `flux-2-klein-4b` ONLY (NO Z-Image, NO SD 1.5),
//!     scheduled via `MemoryManager` with `exclusive-gpu` eviction + post-run unload.
//!   * ONNX Runtime (`ort`): `pp-ocrv5-mobile`, `sam-2.1-tiny`, `depth-anything-v2-small`, `chronos-2`
//!   * Voice (`sherpa-onnx`): `qwen3-asr:0.6b` + `silero-vad` + `qwen3-tts:0.6b`
//! - Storage Scheme B:
//!   * Cloud (`apps/api`): PostgreSQL + pgvector (untouched)
//!   * Local: SQLite metadata + `VectorIndexEngine` trait (LanceDB columnar seam + SQLite fallback)

use std::future::Future;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use crate::memory_manager::{AcquireResult, MemoryManager};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NativeBackendKind {
    MistralRs,
    Ort,
    SherpaOnnx,
    DedicatedFlux2,
    Ollama,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAdapterSpec {
    pub model_id: String,
    pub backend: NativeBackendKind,
    pub capabilities: Vec<String>,
    pub memory_budget_mb: u64,
    pub load_policy: String,
    pub lgpl_free: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Flux2ExclusiveExecutionPlan {
    pub model_id: String,
    pub acquired: AcquireResult,
    pub released_after_run: bool,
}

/// Canonical native adapter catalog (strictly LGPL-free, FLUX.2 Klein 4B only for image gen/edit).
pub fn native_adapter_registry() -> Vec<NativeAdapterSpec> {
    vec![
        NativeAdapterSpec {
            model_id: "qwen3.5:4b".to_string(),
            backend: NativeBackendKind::MistralRs,
            capabilities: vec![
                "text.generate".to_string(),
                "text.structure".to_string(),
                "text.translate".to_string(),
                "vision.analyze".to_string(),
            ],
            memory_budget_mb: 3200,
            load_policy: "keep-warm".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "flux-2-klein-4b".to_string(),
            backend: NativeBackendKind::DedicatedFlux2,
            capabilities: vec!["image.generate".to_string(), "image.edit".to_string()],
            memory_budget_mb: 6200,
            load_policy: "exclusive-gpu".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "pp-ocrv5-mobile".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["document.ocr".to_string(), "vision.ocr".to_string()],
            memory_budget_mb: 256,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "sam-2.1-tiny".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["vision.segment".to_string()],
            memory_budget_mb: 512,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "depth-anything-v2-small".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["vision.depth".to_string()],
            memory_budget_mb: 384,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "chronos-2".to_string(),
            backend: NativeBackendKind::Ort,
            capabilities: vec!["forecast.predict".to_string()],
            memory_budget_mb: 512,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "qwen3-asr:0.6b".to_string(),
            backend: NativeBackendKind::SherpaOnnx,
            capabilities: vec!["audio.transcribe".to_string(), "audio.diarize".to_string()],
            memory_budget_mb: 768,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
        NativeAdapterSpec {
            model_id: "qwen3-tts:0.6b".to_string(),
            backend: NativeBackendKind::SherpaOnnx,
            capabilities: vec!["audio.synthesize".to_string(), "audio.tts".to_string()],
            memory_budget_mb: 768,
            load_policy: "on-demand".to_string(),
            lgpl_free: true,
        },
    ]
}

/// RT2-402: Acquires exclusive GPU budget for `flux-2-klein-4b` (evicting LLM KV-cache),
/// executes the supplied closure, and immediately unloads `flux-2-klein-4b` so LLM can warm back up.
pub fn run_flux2_with_exclusive_gpu<F, T>(
    memory: &MemoryManager,
    work: F,
) -> Result<(T, Flux2ExclusiveExecutionPlan), String>
where
    F: FnOnce() -> Result<T, String>,
{
    let acquired = memory.acquire("flux-2-klein-4b", 6200, "exclusive-gpu");
    if !acquired.granted {
        return Err(format!(
            "FLUX.2 Klein 4B requires 6200 MB GPU/RAM budget, host budget is {} MB",
            acquired.budget_mb
        ));
    }
    let output = work();
    let released = !memory.unload(Some("flux-2-klein-4b")).is_empty();
    match output {
        Ok(val) => Ok((
            val,
            Flux2ExclusiveExecutionPlan {
                model_id: "flux-2-klein-4b".to_string(),
                acquired,
                released_after_run: released,
            },
        )),
        Err(err) => Err(err),
    }
}

/// Local HTTP adapter categories for the 4 non-LLM native multimodal capabilities.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LocalAdapterKind {
    Asr,
    Ocr,
    Image,
    Tts,
}

impl LocalAdapterKind {
    pub fn from_capability(capability: &str) -> Option<Self> {
        match capability {
            "audio.transcribe" | "audio.diarize" => Some(Self::Asr),
            "vision.ocr" | "document.ocr" | "document.parse" => Some(Self::Ocr),
            "image.generate" | "image.edit" => Some(Self::Image),
            "audio.tts" | "audio.synthesize" => Some(Self::Tts),
            _ => None,
        }
    }

    pub fn env_var(&self) -> &'static str {
        match self {
            Self::Asr => "WORKSPACEX_LOCAL_ASR_URL",
            Self::Ocr => "WORKSPACEX_LOCAL_OCR_URL",
            Self::Image => "WORKSPACEX_LOCAL_IMAGE_URL",
            Self::Tts => "WORKSPACEX_LOCAL_TTS_URL",
        }
    }

    pub fn default_base_url(&self) -> &'static str {
        match self {
            Self::Asr => "http://127.0.0.1:18101",
            Self::Ocr => "http://127.0.0.1:18102",
            Self::Image => "http://127.0.0.1:18103",
            Self::Tts => "http://127.0.0.1:18104",
        }
    }

    pub fn endpoint_path(&self, capability: &str) -> &'static str {
        match self {
            Self::Asr => "/v1/audio/transcriptions",
            Self::Ocr => "/v1/ocr",
            Self::Image => {
                if capability == "image.edit" {
                    "/v1/images/edits"
                } else {
                    "/v1/images/generations"
                }
            }
            Self::Tts => "/v1/audio/speech",
        }
    }

    pub fn backend_name(&self) -> &'static str {
        match self {
            Self::Asr => "sherpa-onnx-asr",
            Self::Ocr => "ort-pp-ocrv5",
            Self::Image => "flux2-local-http",
            Self::Tts => "sherpa-onnx-tts",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Asr => "ASR",
            Self::Ocr => "OCR",
            Self::Image => "image generation",
            Self::Tts => "TTS",
        }
    }

    pub fn timeout(&self) -> Duration {
        match self {
            Self::Image => Duration::from_secs(180),
            Self::Asr => Duration::from_secs(120),
            Self::Ocr | Self::Tts => Duration::from_secs(60),
        }
    }
}

/// Configurable base URLs for local multimodal HTTP adapter daemons.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAdapterEndpoints {
    pub asr_url: Option<String>,
    pub ocr_url: Option<String>,
    pub image_url: Option<String>,
    pub tts_url: Option<String>,
}

fn clean_url(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.trim_end_matches('/').to_string())
}

impl LocalAdapterEndpoints {
    pub fn from_env() -> Self {
        Self {
            asr_url: std::env::var(LocalAdapterKind::Asr.env_var())
                .ok()
                .and_then(|v| clean_url(Some(&v))),
            ocr_url: std::env::var(LocalAdapterKind::Ocr.env_var())
                .ok()
                .and_then(|v| clean_url(Some(&v))),
            image_url: std::env::var(LocalAdapterKind::Image.env_var())
                .ok()
                .and_then(|v| clean_url(Some(&v))),
            tts_url: std::env::var(LocalAdapterKind::Tts.env_var())
                .ok()
                .and_then(|v| clean_url(Some(&v))),
        }
    }

    pub fn resolve_base_url(
        &self,
        kind: LocalAdapterKind,
        request_override: Option<&str>,
    ) -> String {
        if let Some(url) = clean_url(request_override) {
            return url;
        }
        let configured = match kind {
            LocalAdapterKind::Asr => self.asr_url.as_deref(),
            LocalAdapterKind::Ocr => self.ocr_url.as_deref(),
            LocalAdapterKind::Image => self.image_url.as_deref(),
            LocalAdapterKind::Tts => self.tts_url.as_deref(),
        };
        if let Some(url) = clean_url(configured) {
            return url;
        }
        if let Ok(env_val) = std::env::var(kind.env_var()) {
            if let Some(url) = clean_url(Some(&env_val)) {
                return url;
            }
        }
        kind.default_base_url().to_string()
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAdapterExecutionResult {
    pub output: Value,
    pub backend: String,
    pub endpoint: String,
    pub simulated: bool,
    pub latency_ms: u128,
}

#[derive(Debug, Clone)]
pub struct LocalAdapterError {
    pub error_code: &'static str,
    pub error_message: String,
    pub backend: String,
    pub endpoint: String,
}

/// Async exclusive-GPU runner for `flux-2-klein-4b`.
/// Evicts warm models before invoking the local image adapter and always releases
/// the exclusive GPU slot afterward (even when the adapter call fails).
pub async fn run_flux2_with_exclusive_gpu_async<F, Fut, T>(
    memory: &MemoryManager,
    memory_budget_mb: u64,
    work: F,
) -> Result<(T, Flux2ExclusiveExecutionPlan), LocalAdapterError>
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<T, LocalAdapterError>>,
{
    let acquired = memory.acquire("flux-2-klein-4b", memory_budget_mb, "exclusive-gpu");
    if !acquired.granted {
        return Err(LocalAdapterError {
            error_code: "MEMORY_BUDGET_EXCEEDED",
            error_message: format!(
                "FLUX.2 Klein 4B requires {memory_budget_mb} MB GPU/RAM budget, host budget is {} MB",
                acquired.budget_mb
            ),
            backend: LocalAdapterKind::Image.backend_name().to_string(),
            endpoint: LocalAdapterKind::Image.default_base_url().to_string(),
        });
    }
    let output = work().await;
    let released = !memory.unload(Some("flux-2-klein-4b")).is_empty();
    match output {
        Ok(val) => Ok((
            val,
            Flux2ExclusiveExecutionPlan {
                model_id: "flux-2-klein-4b".to_string(),
                acquired,
                released_after_run: released,
            },
        )),
        Err(err) => Err(err),
    }
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i];
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] } else { 0 };
        let triple = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if i + 1 < bytes.len() {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < bytes.len() {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

fn build_adapter_request_body(
    kind: LocalAdapterKind,
    capability: &str,
    model_id: &str,
    input: &Value,
) -> Value {
    let mut body = match input.as_object() {
        Some(map) => map.clone(),
        None => Map::new(),
    };
    body.remove("adapterEndpoint");
    body.insert("model".to_string(), json!(model_id));
    body.insert("capability".to_string(), json!(capability));

    match kind {
        LocalAdapterKind::Asr => {
            if !body.contains_key("audio") {
                if let Some(v) = input
                    .get("audioBase64")
                    .or_else(|| input.get("audioUrl"))
                    .or_else(|| input.get("audioPath"))
                    .cloned()
                {
                    body.insert("audio".to_string(), v);
                }
            }
        }
        LocalAdapterKind::Ocr => {
            if !body.contains_key("image") {
                if let Some(v) = input
                    .get("imageBase64")
                    .or_else(|| input.get("imageUrl"))
                    .or_else(|| input.get("document"))
                    .cloned()
                {
                    body.insert("image".to_string(), v);
                }
            }
        }
        LocalAdapterKind::Image => {
            if !body.contains_key("prompt") {
                if let Some(v) = input.get("text").cloned() {
                    body.insert("prompt".to_string(), v);
                }
            }
        }
        LocalAdapterKind::Tts => {
            if !body.contains_key("text") {
                if let Some(v) = input
                    .get("input")
                    .or_else(|| input.get("prompt"))
                    .cloned()
                {
                    body.insert("text".to_string(), v);
                }
            }
        }
    }

    Value::Object(body)
}

fn normalize_adapter_output(kind: LocalAdapterKind, body: Value) -> Value {
    let mut out = match body.as_object() {
        Some(map) => map.clone(),
        None => {
            let mut m = Map::new();
            m.insert("raw".to_string(), body);
            m
        }
    };

    match kind {
        LocalAdapterKind::Asr => {
            if !out.contains_key("text") {
                let text = out
                    .get("transcript")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                out.insert("text".to_string(), json!(text));
            }
        }
        LocalAdapterKind::Ocr => {
            if !out.contains_key("text") {
                let joined = out
                    .get("blocks")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|b| b.get("text").and_then(|t| t.as_str()))
                            .collect::<Vec<_>>()
                            .join("\n")
                    })
                    .unwrap_or_default();
                out.insert("text".to_string(), json!(joined));
            }
        }
        LocalAdapterKind::Image => {
            if !out.contains_key("images") {
                if let Some(data) = out.get("data").and_then(|v| v.as_array()) {
                    let images: Vec<Value> = data
                        .iter()
                        .filter_map(|item| {
                            item.get("b64_json")
                                .or_else(|| item.get("imageBase64"))
                                .or_else(|| item.get("url"))
                                .or_else(|| item.get("imageUrl"))
                                .cloned()
                        })
                        .collect();
                    out.insert("images".to_string(), Value::Array(images));
                } else if let Some(single) = out
                    .get("imageBase64")
                    .or_else(|| out.get("imageUrl"))
                    .cloned()
                {
                    out.insert("images".to_string(), json!([single]));
                }
            }
        }
        LocalAdapterKind::Tts => {
            if !out.contains_key("audioBase64") {
                if let Some(audio) = out.get("audio").and_then(|v| v.as_str()) {
                    out.insert("audioBase64".to_string(), json!(audio));
                }
            }
        }
    }

    Value::Object(out)
}

/// Executes a real HTTP call against the configured local multimodal adapter daemon.
/// Never fabricates simulated outputs; returns `ADAPTER_UNAVAILABLE` when unreachable.
pub async fn execute_local_http_adapter(
    client: &reqwest::Client,
    kind: LocalAdapterKind,
    capability: &str,
    model_id: &str,
    input: &Value,
    trace_id: Option<&str>,
    endpoint_override: Option<&str>,
    endpoints: &LocalAdapterEndpoints,
) -> Result<LocalAdapterExecutionResult, LocalAdapterError> {
    let started = Instant::now();
    let base_url = endpoints.resolve_base_url(kind, endpoint_override);
    let url = format!("{base_url}{}", kind.endpoint_path(capability));
    let default_backend = kind.backend_name().to_string();

    let req_body = build_adapter_request_body(kind, capability, model_id, input);
    let mut req = client.post(&url).timeout(kind.timeout()).json(&req_body);
    if let Some(tid) = trace_id.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.header("x-trace-id", tid);
    }

    let resp = req.send().await.map_err(|e| LocalAdapterError {
        error_code: "ADAPTER_UNAVAILABLE",
        error_message: format!("Local {} adapter unreachable at {url}: {e}", kind.label()),
        backend: default_backend.clone(),
        endpoint: url.clone(),
    })?;

    let status = resp.status();
    if !status.is_success() {
        let code = status.as_u16();
        let detail = resp.text().await.unwrap_or_default();
        let error_code = if matches!(code, 502 | 503 | 504) {
            "ADAPTER_UNAVAILABLE"
        } else {
            "LOCAL_BACKEND_ERROR"
        };
        let suffix = if detail.trim().is_empty() {
            String::new()
        } else {
            format!(": {}", detail.trim().chars().take(240).collect::<String>())
        };
        return Err(LocalAdapterError {
            error_code,
            error_message: format!(
                "Local {} adapter at {url} returned HTTP {code}{suffix}",
                kind.label()
            ),
            backend: default_backend,
            endpoint: url,
        });
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if kind == LocalAdapterKind::Tts
        && (content_type.starts_with("audio/") || content_type.starts_with("application/octet-stream"))
    {
        let raw_bytes = resp.bytes().await.map_err(|e| LocalAdapterError {
            error_code: "LOCAL_BACKEND_ERROR",
            error_message: format!("Failed to read TTS audio bytes from {url}: {e}"),
            backend: default_backend.clone(),
            endpoint: url.clone(),
        })?;
        let encoded = encode_base64(&raw_bytes);
        return Ok(LocalAdapterExecutionResult {
            output: json!({
                "audioBase64": encoded,
                "mimeType": content_type,
                "bytes": raw_bytes.len(),
            }),
            backend: default_backend,
            endpoint: url,
            simulated: false,
            latency_ms: started.elapsed().as_millis(),
        });
    }

    let body = resp.json::<Value>().await.map_err(|e| LocalAdapterError {
        error_code: "LOCAL_BACKEND_ERROR",
        error_message: format!(
            "Local {} adapter at {url} returned invalid JSON: {e}",
            kind.label()
        ),
        backend: default_backend.clone(),
        endpoint: url.clone(),
    })?;

    let backend = body
        .get("backend")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or(default_backend);

    let output = normalize_adapter_output(kind, body);
    Ok(LocalAdapterExecutionResult {
        output,
        backend,
        endpoint: url,
        simulated: false,
        latency_ms: started.elapsed().as_millis(),
    })
}

/// RT2-401: Scheme B Local Vector Engine Trait (implemented by LanceDB columnar engine or SQLite fallback).
pub trait LocalVectorEngine: Send + Sync {
    fn engine_name(&self) -> &'static str;
    fn upsert_vector(&self, id: &str, vector: &[f32]) -> Result<(), String>;
    fn search_cosine(&self, query: &[f32], top_k: usize) -> Result<Vec<(String, f32)>, String>;
}

/// In-memory columnar vector table mirroring LanceDB Arrow-columnar cosine recall semantics
/// for fast local benchmarks & feature-gated LanceDB drop-in replacement.
#[derive(Default)]
pub struct ColumnarLanceCompatVectorIndex {
    rows: std::sync::Mutex<Vec<(String, Vec<f32>)>>,
}

impl LocalVectorEngine for ColumnarLanceCompatVectorIndex {
    fn engine_name(&self) -> &'static str {
        "lancedb-columnar-compat"
    }

    fn upsert_vector(&self, id: &str, vector: &[f32]) -> Result<(), String> {
        let mut rows = self.rows.lock().map_err(|_| "vector index lock poisoned")?;
        if let Some(existing) = rows.iter_mut().find(|(k, _)| k == id) {
            existing.1 = vector.to_vec();
        } else {
            rows.push((id.to_string(), vector.to_vec()));
        }
        Ok(())
    }

    fn search_cosine(&self, query: &[f32], top_k: usize) -> Result<Vec<(String, f32)>, String> {
        let rows = self.rows.lock().map_err(|_| "vector index lock poisoned")?;
        let q_norm: f32 = query.iter().map(|v| v * v).sum::<f32>().sqrt();
        if q_norm <= f32::EPSILON {
            return Ok(Vec::new());
        }
        let mut scored: Vec<(String, f32)> = rows
            .iter()
            .filter(|(_, v)| v.len() == query.len())
            .map(|(id, v)| {
                let dot: f32 = query.iter().zip(v.iter()).map(|(a, b)| a * b).sum();
                let v_norm: f32 = v.iter().map(|x| x * x).sum::<f32>().sqrt();
                let score = if v_norm > f32::EPSILON {
                    dot / (q_norm * v_norm)
                } else {
                    0.0
                };
                (id.clone(), score)
            })
            .collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        scored.truncate(top_k);
        Ok(scored)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_excludes_zimage_sd15_and_lgpl() {
        let reg = native_adapter_registry();
        assert!(reg.iter().all(|m| m.lgpl_free));
        assert!(reg.iter().any(|m| m.model_id == "flux-2-klein-4b"));
        assert!(reg.iter().any(|m| m.model_id == "qwen3.5:4b"));
        assert!(!reg.iter().any(|m| m.model_id.contains("z-image")));
        assert!(!reg.iter().any(|m| m.model_id.contains("sd-1.5")));
    }

    #[test]
    fn flux2_evicts_warm_llm_and_releases_gpu_after_run() {
        let mm = MemoryManager::for_tier("standard-16gb");
        let warm = mm.acquire("qwen3.5:4b", 3200, "keep-warm");
        assert!(warm.granted);

        let (img_id, plan) = run_flux2_with_exclusive_gpu(&mm, || Ok("img-001".to_string()))
            .expect("flux2 run succeeds on 16gb");
        assert_eq!(img_id, "img-001");
        assert!(plan.acquired.evicted_models.contains(&"qwen3.5:4b".to_string()));
        assert!(plan.released_after_run);
        assert_eq!(mm.snapshot().allocated_mb, 0);
    }

    #[test]
    fn columnar_vector_engine_ranks_cosine_similarity() {
        let idx = ColumnarLanceCompatVectorIndex::default();
        idx.upsert_vector("doc-a", &[1.0, 0.0, 0.0]).unwrap();
        idx.upsert_vector("doc-b", &[0.0, 1.0, 0.0]).unwrap();
        idx.upsert_vector("doc-c", &[0.9, 0.1, 0.0]).unwrap();

        let hits = idx.search_cosine(&[1.0, 0.0, 0.0], 2).unwrap();
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].0, "doc-a");
        assert_eq!(hits[1].0, "doc-c");
    }
}
