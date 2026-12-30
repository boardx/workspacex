//! WorkspaceX Local AI Runtime 2.0 — Unified Execution Layer
//!
//! - Model Manifest Catalog (Scheme B: Cloud=PostgreSQL+pgvector, Local=SQLite+LanceDB)
//! - Hardware 4-tier detection (lite-8gb / standard-16gb / pro-32gb / studio-64gb)
//! - Security Policy gate (`local-only` never silently falls back to cloud; zero `silent-fallback`)
//! - Unified Execution Router (`POST /v1/runtime/execute`, `POST /v1/capabilities/invoke`, `GET /v1/runtime/policy`)

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::config::CoreConfig;
use crate::native_adapters::{
    execute_local_http_adapter, run_flux2_with_exclusive_gpu_async, LocalAdapterEndpoints,
    LocalAdapterKind,
};
use crate::policy::{is_valid_slot, slot_for_capability, PolicyStore, RoutingPolicy};

const EMBEDDED_CATALOG_JSON: &str = include_str!("../../../model-manifests/catalog.json");
mod managed_aidt;
mod managed_plan;
pub(crate) mod managed_prompt;

const DEFAULT_CLOUD_MODEL: &str = "gpt-4o-mini";
const DEFAULT_LOCAL_FALLBACK_MODEL: &str = "qwen3.5:4b";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelIdentity {
    pub id: String,
    pub display_name: String,
    pub version: String,
    pub source: String,
    pub quantization: String,
    pub sha256: String,
    pub size_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelBackends {
    pub preferred: String,
    pub fallbacks: Vec<String>,
    pub min_ram_gb: u64,
    pub supported_tiers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelExecution {
    pub memory_budget_mb: u64,
    pub load_policy: String,
    pub allow_network: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelValidation {
    pub license: String,
    pub lgpl_free: bool,
    pub macos_tested: bool,
    pub windows_tested: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelManifestEntry {
    pub identity: ModelIdentity,
    pub capabilities: Vec<String>,
    pub backends: ModelBackends,
    pub execution: ModelExecution,
    pub validation: ModelValidation,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageEngineConfig {
    pub cloud: String,
    pub local_metadata: String,
    pub local_vector: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCatalog {
    pub schema_version: String,
    pub storage_engine: StorageEngineConfig,
    pub models: Vec<ModelManifestEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareProfile {
    pub os: String,
    pub arch: String,
    pub chip: String,
    pub ram_gb: u64,
    pub tier: String,
    pub preferred_accelerator: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityInvokePayload {
    pub capability: String,
    #[serde(
        default = "default_execution_mode",
        alias = "securityMode",
        alias = "security_mode"
    )]
    pub execution_mode: String,
    #[serde(default)]
    pub cloud_authorized: bool,
    pub preferred_model_id: Option<String>,
    pub cloud_endpoint: Option<String>,
    pub cloud_api_key: Option<String>,
    pub cloud_model: Option<String>,
    pub cloud_provider: Option<String>,
    pub slot_id: Option<String>,
    #[serde(default, alias = "has_local_attachment")]
    pub has_local_attachment: Option<bool>,
    #[serde(default)]
    pub sensitive: Option<bool>,
    #[serde(default, alias = "adapter_endpoint")]
    pub adapter_endpoint: Option<String>,
    #[serde(default, alias = "explicit_user_cloud_consent")]
    pub explicit_user_cloud_consent: Option<bool>,
    #[serde(default, alias = "selection_mode")]
    pub selection_mode: Option<String>,
    pub trace_id: Option<String>,
    #[serde(default)]
    pub input: Value,
}

fn default_execution_mode() -> String {
    "auto".to_string()
}

pub fn load_embedded_catalog() -> Result<ModelCatalog, String> {
    let catalog: ModelCatalog =
        serde_json::from_str(EMBEDDED_CATALOG_JSON).map_err(|e| format!("invalid catalog: {e}"))?;
    for m in &catalog.models {
        if !m.validation.lgpl_free || m.validation.license.to_uppercase().contains("LGPL") {
            return Err(format!("LGPL dependency forbidden: {}", m.identity.id));
        }
    }
    Ok(catalog)
}

pub fn resolve_hardware_tier(ram_gb: u64) -> &'static str {
    if ram_gb >= 64 {
        "studio-64gb"
    } else if ram_gb >= 32 {
        "pro-32gb"
    } else if ram_gb >= 16 {
        "standard-16gb"
    } else {
        "lite-8gb"
    }
}

pub fn is_cloud_fallback_allowed(execution_mode: &str, cloud_authorized: bool) -> bool {
    match execution_mode {
        "local-only" => false,
        "hybrid-ai" => cloud_authorized,
        "private-ai" => true,
        "cloud-only" => cloud_authorized,
        _ => false,
    }
}

pub fn detect_hardware_profile() -> HardwareProfile {
    let os = std::env::consts::OS.to_string();
    let arch = std::env::consts::ARCH.to_string();

    #[cfg(target_os = "macos")]
    let (chip, ram_gb, accel) = {
        let chip_str = std::process::Command::new("sysctl")
            .args(["-n", "machdep.cpu.brand_string"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Apple Silicon ({arch})"));
        let mem_bytes: u64 = std::process::Command::new("sysctl")
            .args(["-n", "hw.memsize"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(16 * 1024 * 1024 * 1024);
        let gb = ((mem_bytes as f64) / (1024.0 * 1024.0 * 1024.0)).round() as u64;
        (chip_str, gb, "metal".to_string())
    };

    #[cfg(target_os = "windows")]
    let (chip, ram_gb, accel) = {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        static CACHED_WIN_RAM_BYTES: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
        let chip_str = std::env::var("PROCESSOR_IDENTIFIER")
            .unwrap_or_else(|_| format!("Windows CPU ({arch})"));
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
        (chip_str, gb, "directml-or-cuda".to_string())
    };

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let (chip, ram_gb, accel) = (format!("{os} ({arch})"), 16u64, "cpu".to_string());

    HardwareProfile {
        os,
        arch,
        chip,
        ram_gb,
        tier: resolve_hardware_tier(ram_gb).to_string(),
        preferred_accelerator: accel,
    }
}

/// Normalizes local model aliases to v0.3.22's 8-model canonical IDs:
/// `qwen3.5:4b`, `qwen3-embedding:0.6b`, `qwen3-asr-0.6b-int8`, `pp-ocrv5-mobile`,
/// `u2netp`, `flux2-klein-4b`, `qwen3-tts-0.6b-customvoice`, `depth-anything-v2-small`.
pub fn canonical_local_model_id(id: &str) -> &str {
    let trimmed = id.trim();
    let stripped = trimmed.strip_prefix("ollama:").unwrap_or(trimmed);
    match stripped {
        "flux-2-klein-4b" | "flux2-klein-4b" => "flux2-klein-4b",
        "qwen3-asr:0.6b" | "sensevoice-small-int8" | "qwen3-asr-0.6b-int8" => {
            "qwen3-asr-0.6b-int8"
        }
        "qwen3-tts:0.6b" | "qwen3-tts-q5-k" | "qwen3-tts-0.6b-customvoice" => {
            "qwen3-tts-0.6b-customvoice"
        }
        other => other,
    }
}

fn local_model_ids_match(a: &str, b: &str) -> bool {
    a == b || canonical_local_model_id(a) == canonical_local_model_id(b)
}

/// Returns `true` when `model_id` identifies a remote/cloud model (including Dec 2026
/// DashScope / DeepSeek / OpenAI / Anthropic / Gemini / Nano-Banana / cloud embedding IDs)
/// that must NEVER leak into local Ollama `/api/chat`, `/api/generate`, or `/api/embeddings`.
pub fn is_cloud_model_id(model_id: &str) -> bool {
    let lower = model_id.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    lower == managed_aidt::MODEL || lower.starts_with("qwen4-")
        || lower.starts_with("qwen3.8-")
        || matches!(
            lower.as_str(),
            "qwen3.5-plus" | "qwen3.5-max" | "qwen3.5-turbo" | "qwen3.5-flash"
        )
        || lower.starts_with("qwen3-omni-")
        || lower.starts_with("qwen-image-")
        || lower == "qwen-max"
        || lower.starts_with("qwen-max-")
        || lower == "qwen-plus"
        || lower.starts_with("qwen-plus-")
        || lower == "qwen-turbo"
        || lower.starts_with("qwen-turbo-")
        || lower.starts_with("qwen-vl-")
        || lower.starts_with("deepseek-v4")
        || matches!(
            lower.as_str(),
            "deepseek-r1" | "deepseek-chat" | "deepseek-reasoner"
        )
        || lower.starts_with("nano-banana")
        || lower.starts_with("text-embedding-v")
        || lower.starts_with("text-embedding-3-")
        || lower.starts_with("claude-")
        || lower.starts_with("gpt-")
        || lower.starts_with("gemini-")
}

fn canonical_catalog_capability(capability: &str) -> &str {
    match capability {
        "vision.ocr" => "document.ocr",
        "vision.remove_bg" | "image.remove_bg" => "vision.segment",
        "audio.tts" => "audio.synthesize",
        "audio.asr" => "audio.transcribe",
        "chat.fast" | "chat.reasoning" => "text.generate",
        "embedding" => "embedding.encode",
        other => other,
    }
}

pub fn strip_think_blocks(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("<think>") {
        out.push_str(&rest[..start]);
        if let Some(end) = rest[start + 7..].find("</think>") {
            rest = &rest[start + 7 + end + 8..];
        } else {
            rest = "";
            break;
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

fn model_supports_capability(model: &ModelManifestEntry, capability: &str) -> bool {
    let canonical = canonical_catalog_capability(capability);
    model.capabilities.iter().any(|c| {
        c == capability || c == canonical || canonical_catalog_capability(c) == canonical
    })
}

pub fn select_model_for_capability<'a>(
    catalog: &'a ModelCatalog,
    capability: &str,
    tier: &str,
    preferred_id: Option<&str>,
) -> Option<&'a ModelManifestEntry> {
    if let Some(pid) = preferred_id.filter(|m| !is_cloud_model_id(m)) {
        if let Some(m) = catalog
            .models
            .iter()
            .find(|m| local_model_ids_match(&m.identity.id, pid) && model_supports_capability(m, capability))
        {
            return Some(m);
        }
    }
    catalog
        .models
        .iter()
        .find(|m| {
            model_supports_capability(m, capability)
                && m.backends.supported_tiers.iter().any(|t| t == tier)
        })
        .or_else(|| {
            catalog
                .models
                .iter()
                .find(|m| model_supports_capability(m, capability))
        })
}

fn unix_timestamp_string() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

fn build_provenance(
    execution_mode: &str,
    actual_target: &str,
    fallback_triggered: bool,
    cloud_authorized: bool,
    model_id: &str,
    model_version: &str,
    backend: &str,
) -> Value {
    json!({
        "timestamp": unix_timestamp_string(),
        "executionMode": execution_mode,
        "actualTarget": actual_target,
        "fallbackTriggered": fallback_triggered,
        "cloudAuthorized": cloud_authorized,
        "modelId": model_id,
        "modelVersion": model_version,
        "backend": backend,
        "simulated": false,
    })
}

fn build_provenance_with_endpoint(
    execution_mode: &str,
    actual_target: &str,
    fallback_triggered: bool,
    cloud_authorized: bool,
    model_id: &str,
    model_version: &str,
    backend: &str,
    endpoint: &str,
    simulated: bool,
) -> Value {
    json!({
        "timestamp": unix_timestamp_string(),
        "executionMode": execution_mode,
        "actualTarget": actual_target,
        "fallbackTriggered": fallback_triggered,
        "cloudAuthorized": cloud_authorized,
        "modelId": model_id,
        "modelVersion": model_version,
        "backend": backend,
        "endpoint": endpoint,
        "simulated": simulated,
    })
}

fn non_empty_trimmed(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|s| !s.is_empty())
}

struct LocalExecFailure {
    error_code: &'static str,
    error_message: String,
    model_id: String,
    model_version: String,
    backend: String,
    memory: Option<Value>,
}

async fn invoke_local_capability(
    client: &reqwest::Client,
    ollama_base: &str,
    memory: &crate::memory_manager::MemoryManager,
    config: &CoreConfig,
    payload: &CapabilityInvokePayload,
    started: Instant,
) -> Result<Value, LocalExecFailure> {
    let catalog = load_embedded_catalog().map_err(|e| LocalExecFailure {
        error_code: "CATALOG_INVALID",
        error_message: e,
        model_id: "none".to_string(),
        model_version: "none".to_string(),
        backend: "local".to_string(),
        memory: None,
    })?;
    let raw_preferred = non_empty_trimmed(payload.preferred_model_id.as_deref());
    let cloud_model_on_local_path = raw_preferred.map(is_cloud_model_id).unwrap_or(false)
        || non_empty_trimmed(payload.cloud_model.as_deref())
            .map(is_cloud_model_id)
            .unwrap_or(false);
    let sanitized_preferred = raw_preferred.filter(|m| !is_cloud_model_id(m));
    let effective_preferred_for_catalog = if sanitized_preferred.is_some() {
        sanitized_preferred
    } else if cloud_model_on_local_path {
        Some(DEFAULT_LOCAL_FALLBACK_MODEL)
    } else {
        None
    };

    let hw = detect_hardware_profile();
    let model = select_model_for_capability(
        &catalog,
        &payload.capability,
        &hw.tier,
        effective_preferred_for_catalog,
    )
    .ok_or_else(|| LocalExecFailure {
        error_code: "CAPABILITY_UNSUPPORTED",
        error_message: format!("No local model registered for capability {}", payload.capability),
        model_id: "none".to_string(),
        model_version: "none".to_string(),
        backend: "local".to_string(),
        memory: None,
    })?;

    let canonical_cap = canonical_catalog_capability(&payload.capability);
    if let Some(adapter_kind) = LocalAdapterKind::from_capability(canonical_cap) {
        let request_override = non_empty_trimmed(payload.adapter_endpoint.as_deref()).or_else(
            || {
                non_empty_trimmed(
                    payload
                        .input
                        .get("adapterEndpoint")
                        .and_then(|v| v.as_str()),
                )
            },
        );
        let endpoints = LocalAdapterEndpoints::from_env();

        if adapter_kind == LocalAdapterKind::Image && model.execution.load_policy == "exclusive-gpu"
        {
            let run = run_flux2_with_exclusive_gpu_async(
                memory,
                model.execution.memory_budget_mb,
                || {
                    execute_local_http_adapter(
                        client,
                        adapter_kind,
                        &payload.capability,
                        &model.identity.id,
                        &payload.input,
                        payload.trace_id.as_deref(),
                        request_override,
                        &endpoints,
                    )
                },
            )
            .await;

            return match run {
                Ok((res, plan)) => Ok(json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": res.output,
                    "provenance": build_provenance_with_endpoint(
                        &payload.execution_mode,
                        "local",
                        false,
                        payload.cloud_authorized,
                        &model.identity.id,
                        &model.identity.version,
                        &res.backend,
                        &res.endpoint,
                        res.simulated,
                    ),
                    "memory": plan,
                    "latencyMs": started.elapsed().as_millis(),
                })),
                Err(err) => Err(LocalExecFailure {
                    error_code: err.error_code,
                    error_message: err.error_message,
                    model_id: model.identity.id.clone(),
                    model_version: model.identity.version.clone(),
                    backend: err.backend,
                    memory: None,
                }),
            };
        }

        let lease = memory.acquire(
            &model.identity.id,
            model.execution.memory_budget_mb,
            &model.execution.load_policy,
        );
        let lease_json = serde_json::to_value(&lease).ok();
        if !lease.granted {
            return Err(LocalExecFailure {
                error_code: "MEMORY_BUDGET_EXCEEDED",
                error_message: format!(
                    "Model {} requires {} MB which exceeds tier budget {} MB",
                    model.identity.id, model.execution.memory_budget_mb, lease.budget_mb
                ),
                model_id: model.identity.id.clone(),
                model_version: model.identity.version.clone(),
                backend: adapter_kind.backend_name().to_string(),
                memory: lease_json,
            });
        }

        return match execute_local_http_adapter(
            client,
            adapter_kind,
            &payload.capability,
            &model.identity.id,
            &payload.input,
            payload.trace_id.as_deref(),
            request_override,
            &endpoints,
        )
        .await
        {
            Ok(res) => Ok(json!({
                "ok": true,
                "capability": payload.capability,
                "output": res.output,
                "provenance": build_provenance_with_endpoint(
                    &payload.execution_mode,
                    "local",
                    false,
                    payload.cloud_authorized,
                    &model.identity.id,
                    &model.identity.version,
                    &res.backend,
                    &res.endpoint,
                    res.simulated,
                ),
                "memory": lease,
                "latencyMs": started.elapsed().as_millis(),
            })),
            Err(err) => {
                if adapter_kind == LocalAdapterKind::Tts
                    && err.error_code == "ADAPTER_UNAVAILABLE"
                    && request_override.is_none()
                    && (!config.isolated_mode || config.models_dir.is_some())
                {
                    let tts_text = payload
                        .input
                        .get("text")
                        .or_else(|| payload.input.get("input"))
                        .or_else(|| payload.input.get("prompt"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let speaker = payload
                        .input
                        .get("voice")
                        .or_else(|| payload.input.get("speaker"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("vivian")
                        .to_string();
                    let language = payload
                        .input
                        .get("language")
                        .or_else(|| payload.input.get("lang"))
                        .and_then(|v| v.as_str())
                        .map(String::from);
                    let models_dir = crate::config::resolve_models_dir(config.models_dir.as_deref());
                    let root_dir = crate::config::resolve_workspacex_root_dir(&models_dir);
                    let isolated = config.isolated_mode || crate::voice::is_isolated_mode();

                    if let Ok(inproc_res) = tokio::task::spawn_blocking(move || {
                        crate::voice::synthesize_local_speech_with_options(
                            &root_dir,
                            &models_dir,
                            &tts_text,
                            &speaker,
                            language.as_deref(),
                            isolated,
                        )
                    })
                    .await
                    {
                        match inproc_res {
                            Ok(audio_b64) => {
                                let raw_bytes_len = base64::engine::general_purpose::STANDARD
                                    .decode(&audio_b64)
                                    .map(|b| b.len())
                                    .unwrap_or(0);
                                return Ok(json!({
                                    "ok": true,
                                    "capability": payload.capability,
                                    "output": {
                                        "audioBase64": audio_b64,
                                        "mimeType": "audio/wav",
                                        "bytes": raw_bytes_len,
                                    },
                                    "provenance": build_provenance(
                                        &payload.execution_mode,
                                        "local",
                                        false,
                                        payload.cloud_authorized,
                                        crate::voice::QWEN3_TTS_CUSTOMVOICE_ID,
                                        &model.identity.version,
                                        "speech.cpp",
                                    ),
                                    "memory": lease,
                                    "latencyMs": started.elapsed().as_millis(),
                                }));
                            }
                            Err(voice_err) if !voice_err.is_unavailable => {
                                return Err(LocalExecFailure {
                                    error_code: voice_err.code,
                                    error_message: voice_err.message,
                                    model_id: crate::voice::QWEN3_TTS_CUSTOMVOICE_ID.to_string(),
                                    model_version: model.identity.version.clone(),
                                    backend: "speech.cpp".to_string(),
                                    memory: lease_json,
                                });
                            }
                            Err(_) => {}
                        }
                    }
                }

                Err(LocalExecFailure {
                    error_code: err.error_code,
                    error_message: err.error_message,
                    model_id: model.identity.id.clone(),
                    model_version: model.identity.version.clone(),
                    backend: err.backend,
                    memory: lease_json,
                })
            }
        };
    }

    let lease = memory.acquire(
        &model.identity.id,
        model.execution.memory_budget_mb,
        &model.execution.load_policy,
    );
    let lease_json = serde_json::to_value(&lease).ok();
    if !lease.granted {
        return Err(LocalExecFailure {
            error_code: "MEMORY_BUDGET_EXCEEDED",
            error_message: format!(
                "Model {} requires {} MB which exceeds tier budget {} MB",
                model.identity.id, model.execution.memory_budget_mb, lease.budget_mb
            ),
            model_id: model.identity.id.clone(),
            model_version: model.identity.version.clone(),
            backend: model.backends.preferred.clone(),
            memory: lease_json,
        });
    }

    if matches!(
        payload.capability.as_str(),
        "text.generate"
            | "text.structure"
            | "text.translate"
            | "vision.analyze"
            | "chat.fast"
            | "chat.reasoning"
    ) {
        let ollama_model: &str = match sanitized_preferred {
            Some(m) => m,
            None if cloud_model_on_local_path => DEFAULT_LOCAL_FALLBACK_MODEL,
            None => model.identity.id.as_str(),
        };
        let (url, req_body, is_chat) = if let Some(messages) = payload
            .input
            .get("messages")
            .and_then(|v| v.as_array())
            .filter(|arr| !arr.is_empty())
        {
            let mut chat_messages = messages.clone();
            if payload.capability == "vision.analyze" {
                if let Some(images) = payload.input.get("images").and_then(|v| v.as_array()) {
                    if let Some(last_user) = chat_messages
                        .iter_mut()
                        .rev()
                        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("user"))
                    {
                        if let Some(obj) = last_user.as_object_mut() {
                            obj.entry("images").or_insert_with(|| json!(images));
                        }
                    }
                }
            }
            let options = payload
                .input
                .get("options")
                .filter(|v| v.is_object())
                .cloned()
                .unwrap_or_else(|| json!({}));
            (
                format!("{}/api/chat", ollama_base.trim_end_matches('/')),
                json!({
                    "model": ollama_model,
                    "messages": chat_messages,
                    "stream": false,
                    "think": false,
                    "options": options,
                }),
                true,
            )
        } else {
            let prompt = payload
                .input
                .get("prompt")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let mut req_body = json!({
                "model": ollama_model,
                "prompt": prompt,
                "stream": false,
                "think": false
            });
            if payload.capability == "vision.analyze" {
                if let Some(images) = payload.input.get("images").and_then(|v| v.as_array()) {
                    req_body["images"] = json!(images);
                }
            }
            (
                format!("{}/api/generate", ollama_base.trim_end_matches('/')),
                req_body,
                false,
            )
        };
        return match client
            .post(&url)
            .timeout(Duration::from_secs(120))
            .json(&req_body)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let body = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
                let raw_text = if is_chat {
                    body.get("message")
                        .and_then(|m| m.get("content"))
                        .and_then(|v| v.as_str())
                        .or_else(|| body.get("response").and_then(|v| v.as_str()))
                        .unwrap_or("")
                } else {
                    body.get("response")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                };
                let text = strip_think_blocks(raw_text);
                Ok(json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": { "text": text },
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        "local",
                        false,
                        payload.cloud_authorized,
                        ollama_model,
                        &model.identity.version,
                        "ollama",
                    ),
                    "memory": lease,
                    "latencyMs": started.elapsed().as_millis(),
                }))
            }
            Ok(resp) => Err(LocalExecFailure {
                error_code: "LOCAL_BACKEND_ERROR",
                error_message: format!("Local backend returned HTTP {}", resp.status().as_u16()),
                model_id: ollama_model.to_string(),
                model_version: model.identity.version.clone(),
                backend: "ollama".to_string(),
                memory: lease_json,
            }),
            Err(e) => Err(LocalExecFailure {
                error_code: "LOCAL_RUNTIME_UNAVAILABLE",
                error_message: format!("Local engine unavailable: {e}"),
                model_id: ollama_model.to_string(),
                model_version: model.identity.version.clone(),
                backend: "ollama".to_string(),
                memory: lease_json,
            }),
        };
    }

    if payload.capability == "search.rerank" {
        let query = payload
            .input
            .get("query")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_lowercase();
        let terms: Vec<&str> = query.split_whitespace().filter(|t| !t.is_empty()).collect();
        let docs = payload
            .input
            .get("documents")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let mut ranked: Vec<Value> = docs
            .into_iter()
            .enumerate()
            .map(|(idx, doc)| {
                let text = doc
                    .as_str()
                    .or_else(|| doc.get("text").and_then(|t| t.as_str()))
                    .unwrap_or("");
                let lower = text.to_lowercase();
                let score = if !query.is_empty() && lower.contains(&query) {
                    1.0f64
                } else if terms.is_empty() {
                    0.0f64
                } else {
                    (terms.iter().filter(|t| lower.contains(*t)).count() as f64)
                        / (terms.len() as f64)
                };
                json!({ "index": idx, "text": text, "score": score })
            })
            .collect();
        ranked.sort_by(|a, b| {
            let sa = a.get("score").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let sb = b.get("score").and_then(|v| v.as_f64()).unwrap_or(0.0);
            sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
        });
        return Ok(json!({
            "ok": true,
            "capability": payload.capability,
            "output": { "results": ranked },
            "provenance": build_provenance(
                &payload.execution_mode,
                "local",
                false,
                payload.cloud_authorized,
                &model.identity.id,
                &model.identity.version,
                "ort",
            ),
            "memory": lease,
            "latencyMs": started.elapsed().as_millis(),
        }));
    }

    if matches!(payload.capability.as_str(), "embedding.encode" | "embedding") {
        let input_text = payload
            .input
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let url = format!("{}/api/embeddings", ollama_base.trim_end_matches('/'));
        return match client
            .post(&url)
            .timeout(Duration::from_secs(30))
            .json(&json!({
                "model": model.identity.id,
                "prompt": input_text
            }))
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let body = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
                Ok(json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": { "embedding": body.get("embedding").cloned().unwrap_or(json!([])) },
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        "local",
                        false,
                        payload.cloud_authorized,
                        &model.identity.id,
                        &model.identity.version,
                        "ollama",
                    ),
                    "memory": lease,
                    "latencyMs": started.elapsed().as_millis(),
                }))
            }
            Ok(resp) => Err(LocalExecFailure {
                error_code: "LOCAL_BACKEND_ERROR",
                error_message: format!(
                    "Local embedding backend returned HTTP {}",
                    resp.status().as_u16()
                ),
                model_id: model.identity.id.clone(),
                model_version: model.identity.version.clone(),
                backend: "ollama".to_string(),
                memory: lease_json,
            }),
            Err(e) => Err(LocalExecFailure {
                error_code: "LOCAL_RUNTIME_UNAVAILABLE",
                error_message: format!("Local embedding model is not running: {e}"),
                model_id: model.identity.id.clone(),
                model_version: model.identity.version.clone(),
                backend: "ollama".to_string(),
                memory: lease_json,
            }),
        };
    }

    Err(LocalExecFailure {
        error_code: "BACKEND_ADAPTER_PENDING",
        error_message: format!(
            "Model {} ({}) is registered for {}, adapter activates in Stage 2-4",
            model.identity.id, model.backends.preferred, payload.capability
        ),
        model_id: model.identity.id.clone(),
        model_version: model.identity.version.clone(),
        backend: model.backends.preferred.clone(),
        memory: lease_json,
    })
}

fn endpoint_with_v1_path(base: &str, v1_suffix: &str) -> String {
    let trimmed = base.trim_end_matches('/');
    if trimmed.ends_with("/v1") {
        format!("{trimmed}/{v1_suffix}")
    } else {
        format!("{trimmed}/v1/{v1_suffix}")
    }
}

pub fn is_aliyun_dashscope_endpoint(endpoint_base: &str) -> bool {
    let lower = endpoint_base.trim().to_ascii_lowercase();
    lower.contains("aliyuncs.com") || lower.contains("dashscope")
}

pub fn build_openai_compat_chat_body(
    endpoint_base: &str,
    model_name: &str,
    messages: &Value,
    input: &Value,
) -> Value {
    let mut body = json!({
        "model": model_name,
        "messages": messages,
        "stream": false,
    });
    let explicit_enable_thinking = input
        .get("enableThinking")
        .or_else(|| input.get("enable_thinking"))
        .and_then(|v| v.as_bool())
        == Some(true);
    if is_aliyun_dashscope_endpoint(endpoint_base) && !explicit_enable_thinking {
        body["enable_thinking"] = json!(false);
    }
    body
}

pub fn is_anthropic_provider(provider: Option<&str>, model_name: &str) -> bool {
    provider
        .map(|p| p.trim().eq_ignore_ascii_case("anthropic"))
        .unwrap_or(false)
        || model_name.trim().to_ascii_lowercase().starts_with("claude-")
}

pub fn extract_openai_usage_tokens(body: &Value, fallback_text_len: usize) -> u64 {
    if let Some(total) = body
        .get("usage")
        .and_then(|u| u.get("total_tokens"))
        .and_then(|v| v.as_u64())
    {
        return total;
    }
    let prompt = body
        .get("usage")
        .and_then(|u| u.get("prompt_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let completion = body
        .get("usage")
        .and_then(|u| u.get("completion_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    if prompt + completion > 0 {
        return prompt + completion;
    }
    ((fallback_text_len as u64) / 4).max(1)
}

pub fn extract_anthropic_usage_tokens(body: &Value, fallback_text_len: usize) -> u64 {
    let input = body
        .get("usage")
        .and_then(|u| u.get("input_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let output = body
        .get("usage")
        .and_then(|u| u.get("output_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    if input + output > 0 {
        return input + output;
    }
    ((fallback_text_len as u64) / 4).max(1)
}

pub async fn invoke_remote_anthropic(
    client: &reqwest::Client,
    endpoint_base: &str,
    api_key: Option<&str>,
    model_name: &str,
    messages_val: &Value,
    trace_id: Option<&str>,
) -> Result<(String, String, u64), (&'static str, String)> {
    let url = endpoint_with_v1_path(endpoint_base, "messages");
    let mut system_parts: Vec<String> = Vec::new();
    let mut non_system: Vec<Value> = Vec::new();

    if let Some(arr) = messages_val.as_array() {
        for msg in arr {
            let role = msg.get("role").and_then(|v| v.as_str()).unwrap_or("user");
            let content_val = msg.get("content").cloned().unwrap_or(json!(""));
            if role == "system" {
                if let Some(s) = content_val.as_str() {
                    if !s.trim().is_empty() {
                        system_parts.push(s.to_string());
                    }
                }
            } else {
                let norm_role = if role == "assistant" { "assistant" } else { "user" };
                non_system.push(json!({ "role": norm_role, "content": content_val }));
            }
        }
    }
    if non_system.is_empty() {
        non_system.push(json!({ "role": "user", "content": "" }));
    }

    let mut req_body = json!({
        "model": model_name,
        "max_tokens": 4096,
        "messages": non_system,
    });
    if !system_parts.is_empty() {
        req_body["system"] = json!(system_parts.join("\n"));
    }

    let mut req = client
        .post(&url)
        .timeout(Duration::from_secs(210))
        .header("anthropic-version", "2023-06-01")
        .header("content-type", "application/json")
        .json(&req_body);
    if let Some(key) = non_empty_trimmed(api_key) {
        req = req.header("x-api-key", key);
    }
    if let Some(tid) = non_empty_trimmed(trace_id) {
        req = req.header("x-trace-id", tid);
    }

    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let body = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
            let text = body
                .get("content")
                .and_then(|c| c.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|block| {
                            if block.get("type").and_then(|t| t.as_str()) == Some("text")
                                || block.get("text").is_some()
                            {
                                block.get("text").and_then(|t| t.as_str())
                            } else {
                                None
                            }
                        })
                        .collect::<Vec<_>>()
                        .join("")
                })
                .filter(|s| !s.is_empty())
                .or_else(|| body.get("text").and_then(|v| v.as_str()).map(String::from))
                .unwrap_or_default();
            let resolved_model = body
                .get("model")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(model_name)
                .to_string();
            let tokens = extract_anthropic_usage_tokens(&body, text.len());
            Ok((strip_think_blocks(&text), resolved_model, tokens))
        }
        Ok(resp) => Err((
            "CLOUD_BACKEND_ERROR",
            format!("Anthropic endpoint returned HTTP {}", resp.status().as_u16()),
        )),
        Err(e) => Err((
            "CLOUD_RUNTIME_UNAVAILABLE",
            format!("Anthropic endpoint unreachable: {e}"),
        )),
    }
}

async fn invoke_remote_cloud(
    client: &reqwest::Client,
    endpoint_base: &str,
    api_key: Option<&str>,
    provider: Option<&str>,
    payload: &CapabilityInvokePayload,
    actual_target: &str,
    backend_name: &str,
    fallback_triggered: bool,
    started: Instant,
) -> (Value, u64) {
    let model_name = non_empty_trimmed(payload.cloud_model.as_deref())
        .or_else(|| {
            non_empty_trimmed(payload.preferred_model_id.as_deref())
                .filter(|m| !fallback_triggered || is_cloud_model_id(m))
        })
        .unwrap_or(DEFAULT_CLOUD_MODEL);

    if matches!(payload.capability.as_str(), "embedding.encode" | "embedding") {
        let input_text = payload
            .input
            .get("text")
            .and_then(|v| v.as_str())
            .or_else(|| payload.input.get("input").and_then(|v| v.as_str()))
            .unwrap_or("");
        let url = endpoint_with_v1_path(endpoint_base, "embeddings");
        let mut req = client
            .post(&url)
            .timeout(Duration::from_secs(60))
            .json(&json!({ "model": model_name, "input": input_text }));
        if let Some(key) = non_empty_trimmed(api_key) {
            req = req.bearer_auth(key);
        }
        if let Some(trace_id) = non_empty_trimmed(payload.trace_id.as_deref()) {
            req = req.header("x-trace-id", trace_id);
        }
        return match req.send().await {
            Ok(resp) if resp.status().is_success() => {
                let body = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
                let tokens = extract_openai_usage_tokens(&body, input_text.len());
                let embedding = body
                    .get("data")
                    .and_then(|d| d.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|item| item.get("embedding"))
                    .cloned()
                    .or_else(|| body.get("embedding").cloned())
                    .unwrap_or_else(|| json!([]));
                (
                    json!({
                        "ok": true,
                        "capability": payload.capability,
                        "output": { "embedding": embedding },
                        "provenance": build_provenance(
                            &payload.execution_mode,
                            actual_target,
                            fallback_triggered,
                            payload.cloud_authorized,
                            model_name,
                            actual_target,
                            backend_name,
                        ),
                        "latencyMs": started.elapsed().as_millis(),
                    }),
                    tokens,
                )
            }
            Ok(resp) => (
                json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        actual_target,
                        fallback_triggered,
                        payload.cloud_authorized,
                        model_name,
                        actual_target,
                        backend_name,
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "CLOUD_BACKEND_ERROR",
                    "errorMessage": format!("Remote embedding endpoint returned HTTP {}", resp.status().as_u16()),
                }),
                0,
            ),
            Err(e) => (
                json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        actual_target,
                        fallback_triggered,
                        payload.cloud_authorized,
                        model_name,
                        actual_target,
                        backend_name,
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "CLOUD_RUNTIME_UNAVAILABLE",
                    "errorMessage": format!("Remote embedding endpoint unreachable: {e}"),
                }),
                0,
            ),
        };
    }

    let messages = if let Some(msgs) = payload.input.get("messages").and_then(|v| v.as_array()) {
        Value::Array(msgs.clone())
    } else {
        let prompt = payload
            .input
            .get("prompt")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if payload.capability == "vision.analyze" {
            if let Some(images) = payload.input.get("images").and_then(|v| v.as_array()) {
                let mut parts = vec![json!({ "type": "text", "text": prompt })];
                for img in images {
                    if let Some(s) = img.as_str() {
                        let url = if s.starts_with("http://")
                            || s.starts_with("https://")
                            || s.starts_with("data:")
                        {
                            s.to_string()
                        } else {
                            format!("data:image/png;base64,{s}")
                        };
                        parts.push(json!({ "type": "image_url", "image_url": { "url": url } }));
                    }
                }
                json!([{ "role": "user", "content": parts }])
            } else {
                json!([{ "role": "user", "content": prompt }])
            }
        } else {
            json!([{ "role": "user", "content": prompt }])
        }
    };

    if actual_target == "cloud" && is_anthropic_provider(provider, model_name) {
        return match invoke_remote_anthropic(
            client,
            endpoint_base,
            api_key,
            model_name,
            &messages,
            payload.trace_id.as_deref(),
        )
        .await
        {
            Ok((text, resolved_model, tokens)) => (
                json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": { "text": text },
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        actual_target,
                        fallback_triggered,
                        payload.cloud_authorized,
                        &resolved_model,
                        actual_target,
                        "cloud-anthropic",
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                }),
                tokens,
            ),
            Err((code, msg)) => (
                json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        actual_target,
                        fallback_triggered,
                        payload.cloud_authorized,
                        model_name,
                        actual_target,
                        "cloud-anthropic",
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": code,
                    "errorMessage": msg,
                }),
                0,
            ),
        };
    }

    let url = endpoint_with_v1_path(endpoint_base, "chat/completions");
    let chat_req_body =
        build_openai_compat_chat_body(endpoint_base, model_name, &messages, &payload.input);
    let mut req = client
        .post(&url)
        .timeout(Duration::from_secs(210))
        .json(&chat_req_body);
    if let Some(key) = non_empty_trimmed(api_key) {
        req = req.bearer_auth(key);
    }
    if let Some(trace_id) = non_empty_trimmed(payload.trace_id.as_deref()) {
        req = req.header("x-trace-id", trace_id);
    }

    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let body = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
            let raw_text = body
                .get("choices")
                .and_then(|c| c.as_array())
                .and_then(|arr| arr.first())
                .and_then(|first| first.get("message"))
                .and_then(|msg| msg.get("content"))
                .and_then(|c| c.as_str())
                .or_else(|| body.get("text").and_then(|v| v.as_str()))
                .or_else(|| body.get("response").and_then(|v| v.as_str()))
                .unwrap_or("");
            let text = strip_think_blocks(raw_text);
            let resolved_model = body
                .get("model")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(model_name);
            let tokens = extract_openai_usage_tokens(&body, text.len());
            (
                json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": { "text": text },
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        actual_target,
                        fallback_triggered,
                        payload.cloud_authorized,
                        resolved_model,
                        actual_target,
                        backend_name,
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                }),
                tokens,
            )
        }
        Ok(resp) => (
            json!({
                "ok": false,
                "capability": payload.capability,
                "provenance": build_provenance(
                    &payload.execution_mode,
                    actual_target,
                    fallback_triggered,
                    payload.cloud_authorized,
                    model_name,
                    actual_target,
                    backend_name,
                ),
                "latencyMs": started.elapsed().as_millis(),
                "errorCode": "CLOUD_BACKEND_ERROR",
                "errorMessage": format!("Remote chat endpoint returned HTTP {}", resp.status().as_u16()),
            }),
            0,
        ),
        Err(e) => (
            json!({
                "ok": false,
                "capability": payload.capability,
                "provenance": build_provenance(
                    &payload.execution_mode,
                    actual_target,
                    fallback_triggered,
                    payload.cloud_authorized,
                    model_name,
                    actual_target,
                    backend_name,
                ),
                "latencyMs": started.elapsed().as_millis(),
                "errorCode": "CLOUD_RUNTIME_UNAVAILABLE",
                "errorMessage": format!("Remote chat endpoint unreachable: {e}"),
            }),
            0,
        ),
    }
}

fn annotate_policy_provenance(
    resp: &mut Value,
    policy: &RoutingPolicy,
    slot_id: &str,
    cost_tier: &str,
    budget_downgraded: bool,
    privacy_locked: bool,
) {
    if let Some(prov) = resp.get_mut("provenance").and_then(|v| v.as_object_mut()) {
        prov.insert("policyPreset".to_string(), json!(policy.preset));
        prov.insert("slotId".to_string(), json!(slot_id));
        prov.insert("costTier".to_string(), json!(cost_tier));
        prov.insert("budgetDowngraded".to_string(), json!(budget_downgraded));
        prov.insert("privacyLocked".to_string(), json!(privacy_locked));
    }
}

fn annotate_explicit_preset_a_override(resp: &mut Value, enabled: bool) {
    if !enabled {
        return;
    }
    if let Some(prov) = resp.get_mut("provenance").and_then(|v| v.as_object_mut()) {
        prov.insert(
            "visibilityBadge".to_string(),
            json!("explicit-cloud-overriding-preset-a"),
        );
        prov.insert("overridesPresetALocalOnly".to_string(), json!(true));
    }
}

#[allow(clippy::too_many_arguments)]
fn build_policy_rejection(
    capability: &str,
    execution_mode: &str,
    actual_target: &str,
    cloud_authorized: bool,
    backend: &str,
    error_code: &str,
    error_message: &str,
    policy_opt: Option<&RoutingPolicy>,
    slot_id: &str,
    cost_tier: &str,
    privacy_locked: bool,
    started: Instant,
) -> Value {
    let mut out = json!({
        "ok": false,
        "capability": capability,
        "provenance": build_provenance(
            execution_mode,
            actual_target,
            false,
            cloud_authorized,
            "none",
            "none",
            backend,
        ),
        "latencyMs": started.elapsed().as_millis(),
        "errorCode": error_code,
        "errorMessage": error_message,
    });
    if let Some(p) = policy_opt {
        annotate_policy_provenance(&mut out, p, slot_id, cost_tier, false, privacy_locked);
    }
    out
}

fn format_local_failure(
    payload: &CapabilityInvokePayload,
    execution_mode: &str,
    error_code: &str,
    failure: LocalExecFailure,
    started: Instant,
) -> Value {
    let mut out = json!({
        "ok": false,
        "capability": payload.capability,
        "provenance": build_provenance(
            execution_mode,
            "local",
            false,
            payload.cloud_authorized,
            &failure.model_id,
            &failure.model_version,
            &failure.backend,
        ),
        "latencyMs": started.elapsed().as_millis(),
        "errorCode": error_code,
        "errorMessage": failure.error_message,
    });
    if let Some(mem) = failure.memory {
        out["memory"] = mem;
    }
    out
}

pub async fn invoke_capability(
    client: &reqwest::Client,
    ollama_base: &str,
    memory: &crate::memory_manager::MemoryManager,
    config: &CoreConfig,
    payload: CapabilityInvokePayload,
) -> Value {
    invoke_capability_with_policy(client, ollama_base, memory, config, None, payload).await
}

pub async fn invoke_capability_with_policy(
    client: &reqwest::Client,
    ollama_base: &str,
    memory: &crate::memory_manager::MemoryManager,
    config: &CoreConfig,
    policy_store: Option<&PolicyStore>,
    payload: CapabilityInvokePayload,
) -> Value {
    invoke_capability_with_session(client, ollama_base, memory, config, policy_store, payload, None).await
}

pub(crate) async fn invoke_capability_with_session(
    client: &reqwest::Client,
    ollama_base: &str,
    memory: &crate::memory_manager::MemoryManager,
    config: &CoreConfig,
    policy_store: Option<&PolicyStore>,
    mut payload: CapabilityInvokePayload,
    session: Option<(&crate::gateway::GatewayState, &axum::http::HeaderMap)>,
) -> Value {
    let started = Instant::now();
    let policy_opt = match policy_store {
        Some(store) => Some(store.get_policy().await),
        None => None,
    };

    let slot_id = payload
        .slot_id
        .as_deref()
        .map(str::trim)
        .filter(|s| is_valid_slot(s))
        .unwrap_or_else(|| slot_for_capability(&payload.capability, Some(&payload.input)))
        .to_string();

    let has_local_attachment = payload.has_local_attachment.unwrap_or(false)
        || payload
            .input
            .get("hasLocalAttachment")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        || payload
            .input
            .get("attachments")
            .and_then(|v| v.as_array())
            .map(|a| !a.is_empty())
            .unwrap_or(false);
    let is_sensitive = payload.sensitive.unwrap_or(false)
        || payload
            .input
            .get("sensitive")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

    let privacy_locked = policy_opt
        .as_ref()
        .map(|p| {
            (p.privacy_lock.lock_local_attachments && has_local_attachment)
                || (p.privacy_lock.block_cloud_for_sensitive_docs && is_sensitive)
        })
        .unwrap_or(has_local_attachment || is_sensitive);

    let requested_mode = payload.execution_mode.clone();
    let requested_cloud_authorized = payload.cloud_authorized;
    let requested_remote_mode = matches!(
        requested_mode.as_str(),
        "hybrid-ai" | "private-ai" | "cloud-only"
    );
    let is_auto_mode = requested_mode == "auto" || requested_mode == "policy";

    if !is_auto_mode
        && !matches!(
            requested_mode.as_str(),
            "local-only" | "hybrid-ai" | "private-ai" | "cloud-only"
        )
    {
        return json!({
            "ok": false,
            "capability": payload.capability,
            "latencyMs": started.elapsed().as_millis(),
            "errorCode": "INVALID_EXECUTION_MODE",
            "errorMessage": format!("Unsupported executionMode: {}", requested_mode),
        });
    }

    let selection_mode = payload
        .selection_mode
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if selection_mode == Some("silent-fallback") {
        return build_policy_rejection(
            &payload.capability,
            &requested_mode,
            "blocked",
            false,
            "policy-gate",
            "SILENT_FALLBACK_FORBIDDEN",
            "Silent fallback to remote or alternate models is forbidden across all presets",
            policy_opt.as_ref(),
            &slot_id,
            "free",
            privacy_locked,
            started,
        );
    }

    let is_explicit_user_cloud_only =
        requested_mode == "cloud-only" && selection_mode == Some("explicit-user");

    if privacy_locked {
        if is_explicit_user_cloud_only {
            return build_policy_rejection(
                &payload.capability,
                "cloud-only",
                "blocked",
                false,
                "policy-gate",
                "PRIVACY_LOCK_CLOUD_BLOCKED",
                "Privacy lock blocks explicit cloud invocation when sensitive documents or local attachments are present",
                policy_opt.as_ref(),
                &slot_id,
                "free",
                true,
                started,
            );
        }
        payload.execution_mode = "local-only".to_string();
        payload.cloud_authorized = false;
        let mut resp = match invoke_local_capability(
            client,
            ollama_base,
            memory,
            config,
            &payload,
            started,
        )
        .await
        {
            Ok(ok_resp) => ok_resp,
            Err(failure) => format_local_failure(
                &payload,
                "local-only",
                "PRIVACY_LOCK_CLOUD_BLOCKED",
                failure,
                started,
            ),
        };
        if let Some(ref p) = policy_opt {
            annotate_policy_provenance(&mut resp, p, &slot_id, "free", false, true);
        } else if let Some(prov) = resp.get_mut("provenance").and_then(|v| v.as_object_mut()) {
            prov.insert("privacyLocked".to_string(), json!(true));
        }
        return resp;
    }

    let byok_enabled = policy_opt.as_ref().map(|p| p.byok.enabled).unwrap_or(false);
    let byok_endpoint = if byok_enabled {
        policy_opt
            .as_ref()
            .and_then(|p| non_empty_trimmed(p.byok.endpoint.as_deref()).map(String::from))
    } else {
        None
    };
    let config_cloud_endpoint =
        non_empty_trimmed(config.cloud_base_url.as_deref()).map(String::from);
    let config_private_endpoint =
        non_empty_trimmed(config.private_ai_base_url.as_deref()).map(String::from);
    let endpoint_override = non_empty_trimmed(payload.cloud_endpoint.as_deref()).map(String::from);

    let slot_cfg_opt = policy_opt.as_ref().and_then(|p| p.slots.get(&slot_id)).cloned();
    let slot_target = slot_cfg_opt.as_ref().map(|s| s.target.as_str());

    let configured_remote_endpoint =
        if slot_target == Some("private") || requested_mode == "private-ai" {
            config_private_endpoint
                .clone()
                .or_else(|| byok_endpoint.clone())
        } else {
            byok_endpoint
                .clone()
                .or_else(|| config_cloud_endpoint.clone())
        };
    let policy_grant_applies = match (
        endpoint_override.as_deref(),
        configured_remote_endpoint.as_deref(),
    ) {
        (None, _) => true,
        (Some(ov), Some(cfg_ep)) => ov.trim_end_matches('/') == cfg_ep.trim_end_matches('/'),
        (Some(_), None) => false,
    };
    let byok_endpoint_matches = match (endpoint_override.as_deref(), byok_endpoint.as_deref()) {
        (None, Some(_)) => true,
        (Some(ov), Some(be)) => ov.trim_end_matches('/') == be.trim_end_matches('/'),
        _ => false,
    };

    let cloud_endpoint = endpoint_override
        .clone()
        .or_else(|| byok_endpoint.clone())
        .or_else(|| config_cloud_endpoint.clone());

    let cloud_api_key = non_empty_trimmed(payload.cloud_api_key.as_deref())
        .map(String::from)
        .or_else(|| {
            if byok_enabled && byok_endpoint_matches {
                policy_opt
                    .as_ref()
                    .and_then(|p| non_empty_trimmed(p.byok.api_key.as_deref()).map(String::from))
            } else {
                None
            }
        })
        .or_else(|| {
            let config_endpoint_matches = match (
                endpoint_override.as_deref(),
                config_cloud_endpoint.as_deref(),
            ) {
                (None, _) => true,
                (Some(ov), Some(ce)) => ov.trim_end_matches('/') == ce.trim_end_matches('/'),
                (Some(_), None) => false,
            };
            if config_endpoint_matches {
                non_empty_trimmed(config.cloud_api_key.as_deref()).map(String::from)
            } else {
                None
            }
        });

    let cloud_provider = non_empty_trimmed(payload.cloud_provider.as_deref())
        .map(String::from)
        .or_else(|| {
            if byok_enabled && byok_endpoint_matches {
                policy_opt
                    .as_ref()
                    .map(|p| p.byok.provider.clone())
                    .filter(|s| !s.trim().is_empty())
            } else {
                None
            }
        });

    let budget_exhausted = policy_opt
        .as_ref()
        .map(|p| p.is_budget_exhausted())
        .unwrap_or(false);
    let auto_downgrade = policy_opt
        .as_ref()
        .map(|p| p.budget.auto_downgrade_to_local)
        .unwrap_or(true);

    let has_configured_byok_key = byok_enabled
        && byok_endpoint_matches
        && policy_opt
            .as_ref()
            .and_then(|p| non_empty_trimmed(p.byok.api_key.as_deref()))
            .is_some();
    let verified_cloud_auth = requested_cloud_authorized || has_configured_byok_key;
    let is_preset_a = policy_opt
        .as_ref()
        .map(|p| p.preset == "local-only")
        .unwrap_or(false);
    let slot_cost_tier = slot_cfg_opt
        .as_ref()
        .map(|s| s.cost_tier.as_str())
        .unwrap_or("free");

    let strict_offline_active = config.isolated_mode
        || crate::config::is_strict_offline_env()
        || session.is_some_and(|(st, _)| st.is_strict_offline());
    if strict_offline_active && !config.isolated_mode && is_explicit_user_cloud_only {
        return build_policy_rejection(
            &payload.capability,
            "local-only",
            "local",
            false,
            "strict-offline-gate",
            "STRICT_OFFLINE_CLOUD_BLOCKED",
            "严格离线模式下已禁止云端模型调用与外网回退，请使用本机模型。",
            policy_opt.as_ref(),
            &slot_id,
            "free",
            false,
            started,
        );
    }

    if is_explicit_user_cloud_only {
        if payload.explicit_user_cloud_consent != Some(true) {
            let (code, mode_label, target_label, msg) = if is_preset_a {
                (
                    "LOCAL_ONLY_CLOUD_BLOCKED",
                    "local-only",
                    "local",
                    "Preset A (local-only) blocks cloud invocation without explicitUserCloudConsent=true and selectionMode=explicit-user",
                )
            } else {
                (
                    "CLOUD_AUTHORIZATION_REQUIRED",
                    "cloud-only",
                    "cloud",
                    "Explicit user cloud-only invocation requires explicitUserCloudConsent=true",
                )
            };
            return build_policy_rejection(
                &payload.capability,
                mode_label,
                target_label,
                false,
                "policy-gate",
                code,
                msg,
                policy_opt.as_ref(),
                &slot_id,
                if is_preset_a { "free" } else { slot_cost_tier },
                false,
                started,
            );
        }
        if !verified_cloud_auth {
            return build_policy_rejection(
                &payload.capability,
                "cloud-only",
                "cloud",
                false,
                "policy-gate",
                "CLOUD_AUTHORIZATION_REQUIRED",
                "Explicit user cloud-only invocation requires cloudAuthorized=true or configured BYOK credentials",
                policy_opt.as_ref(),
                &slot_id,
                slot_cost_tier,
                false,
                started,
            );
        }
        if budget_exhausted {
            return build_policy_rejection(
                &payload.capability,
                "cloud-only",
                "cloud",
                true,
                "cloud-openai-compat",
                "MONTHLY_TOKEN_BUDGET_EXCEEDED",
                "Monthly token budget exceeded for explicit user cloud invocation",
                policy_opt.as_ref(),
                &slot_id,
                slot_cost_tier,
                false,
                started,
            );
        }
    }

    // The organization-managed model uses the signed-in cloud service. Never
    // pass its bearer to an OpenAI-compatible/BYOK endpoint or a local fallback.
    if payload.cloud_model.as_deref() == Some(managed_aidt::MODEL) {
        let denied = |code| build_policy_rejection(
            &payload.capability, "cloud-only", "blocked", false, "workspacex-agui",
            code, code, policy_opt.as_ref(), &slot_id, slot_cost_tier, false, started,
        );
        if !is_explicit_user_cloud_only || !requested_cloud_authorized || strict_offline_active
            || payload.cloud_provider.as_deref() != Some("WorkspaceX")
            || payload.cloud_endpoint.is_some() || payload.cloud_api_key.is_some()
        {
            return denied("CLOUD_AUTHORIZATION_REQUIRED");
        }
        let Some((state, headers)) = session else { return denied("SIGN_IN_REQUIRED"); };
        let (text, tokens, estimated) = match managed_aidt::invoke(state, headers, &payload).await {
            Ok(t) => t,
            Err(code) => return denied(code),
        };
        let mut result = json!({
            "ok": true, "capability": payload.capability, "output": {"text": text},
            "usage": {"total_tokens": tokens, "estimated": estimated},
            "provenance": build_provenance("cloud-only", "cloud", false, true,
                managed_aidt::MODEL, "managed", "workspacex-agui"),
            "latencyMs": started.elapsed().as_millis(),
        });
        if let Some(policy) = &policy_opt {
            annotate_policy_provenance(&mut result, policy, &slot_id, slot_cost_tier, false, false);
        }
        annotate_explicit_preset_a_override(&mut result, is_preset_a);
        return result;
    }

    let has_explicit_cloud_model = non_empty_trimmed(payload.cloud_model.as_deref()).is_some()
        || non_empty_trimmed(payload.preferred_model_id.as_deref())
            .map(is_cloud_model_id)
            .unwrap_or(false);
    let explicit_user_cloud_override = requested_mode != "local-only"
        && selection_mode == Some("explicit-user")
        && payload.explicit_user_cloud_consent == Some(true)
        && verified_cloud_auth
        && !privacy_locked
        && !budget_exhausted
        && (is_explicit_user_cloud_only || is_preset_a || has_explicit_cloud_model);
    let explicit_preset_a_cloud_override = is_preset_a && explicit_user_cloud_override;

    // Enforce the persisted 4-preset routing policy as a non-bypassable security boundary:
    // - Explicit user cloud selection (`executionMode="cloud-only"`, `selectionMode="explicit-user"`,
    //   `explicitUserCloudConsent=true`, `verified_cloud_auth`, `!privacy_locked`, `!budget_exhausted`)
    //   executes on cloud across ALL 4 presets (A/B/C/D) even when the default slot target is `"local"`.
    // - `local-only` (Preset A) can never be widened without explicit user consent + verified auth.
    // - Local slots with `fallbackToCloud=false` or `onLocalUnavailable="fail"` fail closed locally.
    // - Private overrides on local/cloud slots and cloud overrides on private slots cannot escalate.
    let (effective_mode, effective_cloud_authorized): (String, bool) =
        if strict_offline_active && !config.isolated_mode {
            ("local-only".to_string(), false)
        } else if requested_mode == "local-only" {
            ("local-only".to_string(), false)
        } else if explicit_user_cloud_override {
            ("cloud-only".to_string(), true)
        } else if let Some(ref policy) = policy_opt {
            if policy.preset == "local-only" {
                ("local-only".to_string(), false)
            } else if let Some(ref slot_cfg) = slot_cfg_opt {
                // B-02: policy_implicit_auth MUST NOT grant authorization merely from
                // policy.byok.enabled when !has_configured_byok_key, nor from
                // !policy.fallback_rules.require_cloud_authorization without
                // payload.cloud_authorized || has_configured_byok_key.
                let policy_implicit_auth = policy_grant_applies && has_configured_byok_key;
                let authorized = requested_cloud_authorized || policy_implicit_auth;
                match slot_cfg.target.as_str() {
                    "cloud" => {
                        if requested_mode == "private-ai" {
                            ("local-only".to_string(), false)
                        } else if is_auto_mode {
                            let mode = if slot_cfg.fallback_to_local
                                && policy.fallback_rules.on_cloud_unavailable == "fallback-local"
                            {
                                "policy-cloud-with-local-fallback"
                            } else {
                                "cloud-only"
                            };
                            (mode.to_string(), authorized)
                        } else if requested_mode == "hybrid-ai" {
                            ("hybrid-ai".to_string(), authorized)
                        } else {
                            ("cloud-only".to_string(), authorized)
                        }
                    }
                    "private" => {
                        if requested_mode == "cloud-only" {
                            ("local-only".to_string(), false)
                        } else {
                            ("private-ai".to_string(), authorized)
                        }
                    }
                    _ => {
                        let can_fallback_cloud = slot_cfg.fallback_to_cloud
                            && policy.fallback_rules.on_local_unavailable == "fallback-cloud";
                        if requested_mode == "private-ai" || !can_fallback_cloud {
                            ("local-only".to_string(), false)
                        } else {
                            ("hybrid-ai".to_string(), authorized)
                        }
                    }
                }
            } else if is_auto_mode {
                let mode = policy.legacy_default_mode().to_string();
                let policy_implicit_auth = policy_grant_applies && has_configured_byok_key;
                let auth =
                    mode != "local-only" && (requested_cloud_authorized || policy_implicit_auth);
                (mode, auth)
            } else {
                (requested_mode.clone(), requested_cloud_authorized)
            }
        } else if is_auto_mode {
            ("local-only".to_string(), false)
        } else {
            (requested_mode.clone(), requested_cloud_authorized)
        };

    let provenance_mode_label = if effective_mode == "policy-cloud-with-local-fallback" {
        "hybrid-ai".to_string()
    } else {
        effective_mode.clone()
    };
    payload.execution_mode = provenance_mode_label;

    if is_auto_mode && !explicit_user_cloud_override {
        if let Some(ref slot_cfg) = slot_cfg_opt {
            if slot_cfg.target == "local" && payload.preferred_model_id.is_none() {
                let candidate =
                    if matches!(payload.capability.as_str(), "audio.tts" | "audio.synthesize") {
                        slot_cfg
                            .tts_model
                            .as_deref()
                            .unwrap_or(slot_cfg.model_id.as_str())
                    } else {
                        slot_cfg.model_id.as_str()
                    };
                let local_slot_model = if is_cloud_model_id(candidate) {
                    DEFAULT_LOCAL_FALLBACK_MODEL.to_string()
                } else {
                    candidate.to_string()
                };
                payload.preferred_model_id = Some(local_slot_model);
            } else if slot_cfg.target == "cloud" && payload.cloud_model.is_none() {
                let byok_model = if byok_enabled && byok_endpoint_matches {
                    policy_opt
                        .as_ref()
                        .and_then(|p| non_empty_trimmed(p.byok.model.as_deref()).map(String::from))
                } else {
                    None
                };
                payload.cloud_model = byok_model.or_else(|| Some(slot_cfg.model_id.clone()));
            }
        }
    } else if byok_enabled
        && byok_endpoint_matches
        && payload.cloud_model.is_none()
        && non_empty_trimmed(payload.preferred_model_id.as_deref()).is_none()
    {
        if let Some(m) = policy_opt
            .as_ref()
            .and_then(|p| non_empty_trimmed(p.byok.model.as_deref()).map(String::from))
        {
            payload.cloud_model = Some(m);
        }
    }

    payload.cloud_authorized = effective_cloud_authorized;

    match effective_mode.as_str() {
        "private-ai" => {
            if budget_exhausted {
                if auto_downgrade {
                    let mut out = match invoke_local_capability(
                        client,
                        ollama_base,
                        memory,
                        config,
                        &payload,
                        started,
                    )
                    .await
                    {
                        Ok(ok_resp) => ok_resp,
                        Err(failure) => format_local_failure(
                            &payload,
                            &payload.execution_mode,
                            "BUDGET_EXCEEDED_LOCAL_UNAVAILABLE",
                            failure,
                            started,
                        ),
                    };
                    if let Some(ref p) = policy_opt {
                        annotate_policy_provenance(&mut out, p, &slot_id, "free", true, false);
                    }
                    return out;
                }
                return build_policy_rejection(
                    &payload.capability,
                    &payload.execution_mode,
                    "private",
                    effective_cloud_authorized,
                    "private-ai",
                    "MONTHLY_TOKEN_BUDGET_EXCEEDED",
                    "Monthly token budget exceeded and autoDowngradeToLocal is disabled",
                    policy_opt.as_ref(),
                    &slot_id,
                    slot_cost_tier,
                    false,
                    started,
                );
            }
            let endpoint = endpoint_override
                .as_deref()
                .or(config_private_endpoint.as_deref())
                .or(byok_endpoint.as_deref());
            let Some(endpoint) = endpoint else {
                return build_policy_rejection(
                    &payload.capability,
                    "private-ai",
                    "private",
                    payload.cloud_authorized,
                    "private-ai",
                    "CLOUD_ENDPOINT_UNCONFIGURED",
                    "No private-ai endpoint configured (set cloudEndpoint or WORKSPACEX_PRIVATE_AI_BASE_URL)",
                    policy_opt.as_ref(),
                    &slot_id,
                    slot_cost_tier,
                    false,
                    started,
                );
            };
            let api_key = non_empty_trimmed(payload.cloud_api_key.as_deref()).or_else(|| {
                let private_matches = match (
                    endpoint_override.as_deref(),
                    config_private_endpoint.as_deref(),
                ) {
                    (None, _) => true,
                    (Some(ov), Some(pe)) => ov.trim_end_matches('/') == pe.trim_end_matches('/'),
                    (Some(_), None) => false,
                };
                if private_matches {
                    non_empty_trimmed(config.cloud_api_key.as_deref())
                } else {
                    None
                }
            });
            let (mut out, _) = invoke_remote_cloud(
                client,
                endpoint,
                api_key,
                None,
                &payload,
                "private",
                "private-ai",
                false,
                started,
            )
            .await;
            if let Some(ref p) = policy_opt {
                annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
            }
            out
        }

        "cloud-only" | "policy-cloud-with-local-fallback" => {
            if budget_exhausted {
                if auto_downgrade {
                    let mut out = match invoke_local_capability(
                        client,
                        ollama_base,
                        memory,
                        config,
                        &payload,
                        started,
                    )
                    .await
                    {
                        Ok(ok_resp) => ok_resp,
                        Err(failure) => format_local_failure(
                            &payload,
                            &payload.execution_mode,
                            "BUDGET_EXCEEDED_LOCAL_UNAVAILABLE",
                            failure,
                            started,
                        ),
                    };
                    if let Some(ref p) = policy_opt {
                        annotate_policy_provenance(&mut out, p, &slot_id, "free", true, false);
                    }
                    return out;
                }
                return build_policy_rejection(
                    &payload.capability,
                    &payload.execution_mode,
                    "cloud",
                    effective_cloud_authorized,
                    "cloud-openai-compat",
                    "MONTHLY_TOKEN_BUDGET_EXCEEDED",
                    "Monthly token budget exceeded and autoDowngradeToLocal is disabled",
                    policy_opt.as_ref(),
                    &slot_id,
                    slot_cost_tier,
                    false,
                    started,
                );
            }

            if !effective_cloud_authorized {
                if effective_mode == "policy-cloud-with-local-fallback" {
                    if let Ok(mut ok_resp) = invoke_local_capability(
                        client,
                        ollama_base,
                        memory,
                        config,
                        &payload,
                        started,
                    )
                    .await
                    {
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut ok_resp, p, &slot_id, "free", false, false);
                        }
                        return ok_resp;
                    }
                }
                return build_policy_rejection(
                    &payload.capability,
                    &payload.execution_mode,
                    "cloud",
                    false,
                    "cloud-openai-compat",
                    "CLOUD_AUTHORIZATION_REQUIRED",
                    "cloud-only mode requires explicit cloudAuthorized=true",
                    policy_opt.as_ref(),
                    &slot_id,
                    slot_cost_tier,
                    false,
                    started,
                );
            }

            let Some(ref endpoint) = cloud_endpoint else {
                if effective_mode == "policy-cloud-with-local-fallback" {
                    if let Ok(mut ok_resp) = invoke_local_capability(
                        client,
                        ollama_base,
                        memory,
                        config,
                        &payload,
                        started,
                    )
                    .await
                    {
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut ok_resp, p, &slot_id, "free", false, false);
                        }
                        return ok_resp;
                    }
                }
                return build_policy_rejection(
                    &payload.capability,
                    &payload.execution_mode,
                    "cloud",
                    true,
                    "cloud-openai-compat",
                    "CLOUD_ENDPOINT_UNCONFIGURED",
                    "No cloud endpoint configured (set cloudEndpoint or WORKSPACEX_CLOUD_BASE_URL)",
                    policy_opt.as_ref(),
                    &slot_id,
                    slot_cost_tier,
                    false,
                    started,
                );
            };

            let (mut out, tokens) = invoke_remote_cloud(
                client,
                endpoint,
                cloud_api_key.as_deref(),
                cloud_provider.as_deref(),
                &payload,
                "cloud",
                "cloud-openai-compat",
                false,
                started,
            )
            .await;

            if out.get("ok").and_then(|v| v.as_bool()) == Some(true) {
                if let (Some(store), true) = (policy_store, tokens > 0) {
                    let _ = store.record_token_usage(tokens).await;
                }
                if let Some(ref p) = policy_opt {
                    annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
                }
                annotate_explicit_preset_a_override(&mut out, explicit_preset_a_cloud_override);
                return out;
            }

            if effective_mode == "policy-cloud-with-local-fallback" {
                if let Ok(mut local_ok) = invoke_local_capability(
                    client,
                    ollama_base,
                    memory,
                    config,
                    &payload,
                    started,
                )
                .await
                {
                    if let Some(prov) = local_ok.get_mut("provenance").and_then(|v| v.as_object_mut())
                    {
                        prov.insert("fallbackTriggered".to_string(), json!(true));
                    }
                    if let Some(ref p) = policy_opt {
                        annotate_policy_provenance(&mut local_ok, p, &slot_id, "free", false, false);
                    }
                    return local_ok;
                }
            }

            if let Some(ref p) = policy_opt {
                annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
            }
            annotate_explicit_preset_a_override(&mut out, explicit_preset_a_cloud_override);
            out
        }

        "local-only" => {
            let block_explicit_cloud_under_preset_a = policy_opt
                .as_ref()
                .map(|p| p.preset == "local-only")
                .unwrap_or(false)
                && (requested_mode == "cloud-only"
                    || (selection_mode == Some("explicit-user")
                        && (requested_remote_mode || requested_cloud_authorized)));
            if block_explicit_cloud_under_preset_a {
                return build_policy_rejection(
                    &payload.capability,
                    "local-only",
                    "local",
                    false,
                    "policy-gate",
                    "LOCAL_ONLY_CLOUD_BLOCKED",
                    "Preset A (local-only) blocks cloud invocation without explicitUserCloudConsent=true and selectionMode=explicit-user",
                    policy_opt.as_ref(),
                    &slot_id,
                    "free",
                    false,
                    started,
                );
            }
            let mut out = match invoke_local_capability(
                client,
                ollama_base,
                memory,
                config,
                &payload,
                started,
            )
            .await
                {
                    Ok(resp) => resp,
                    Err(failure) => {
                        let error_code = if requested_cloud_authorized || requested_remote_mode {
                            "LOCAL_ONLY_CLOUD_BLOCKED"
                        } else {
                            failure.error_code
                        };
                        format_local_failure(&payload, "local-only", error_code, failure, started)
                    }
                };
            if let Some(ref p) = policy_opt {
                annotate_policy_provenance(&mut out, p, &slot_id, "free", false, false);
            }
            out
        }

        "hybrid-ai" => {
            match invoke_local_capability(client, ollama_base, memory, config, &payload, started)
                .await
            {
                Ok(mut resp) => {
                    if let Some(ref p) = policy_opt {
                        annotate_policy_provenance(&mut resp, p, &slot_id, "free", false, false);
                    }
                    resp
                }
                Err(failure) => {
                    if budget_exhausted {
                        if auto_downgrade {
                            let mut out = format_local_failure(
                                &payload,
                                "hybrid-ai",
                                "BUDGET_EXCEEDED_LOCAL_UNAVAILABLE",
                                failure,
                                started,
                            );
                            if let Some(ref p) = policy_opt {
                                annotate_policy_provenance(&mut out, p, &slot_id, "free", true, false);
                            }
                            return out;
                        }
                        let mut out = format_local_failure(
                            &payload,
                            "hybrid-ai",
                            "MONTHLY_TOKEN_BUDGET_EXCEEDED",
                            failure,
                            started,
                        );
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(
                                &mut out,
                                p,
                                &slot_id,
                                slot_cost_tier,
                                false,
                                false,
                            );
                        }
                        return out;
                    }

                    // B-01: Under any active PolicyStore policy (Preset A/B/C/D), a local-slot
                    // failure (slot_cfg.target == "local", e.g. chat.fast) MUST NOT silently
                    // fall back to cloud unless explicit_user_cloud_consent == Some(true).
                    let is_policy_local_slot = policy_opt.is_some()
                        && slot_cfg_opt
                            .as_ref()
                            .map(|s| s.target == "local")
                            .unwrap_or(true);
                    let unconsented_policy_local_fallback =
                        is_policy_local_slot && payload.explicit_user_cloud_consent != Some(true);

                    if is_auto_mode && unconsented_policy_local_fallback {
                        payload.cloud_authorized = false;
                        let mut out = format_local_failure(
                            &payload,
                            "hybrid-ai",
                            failure.error_code,
                            failure,
                            started,
                        );
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut out, p, &slot_id, "free", false, false);
                        }
                        return out;
                    }

                    if !effective_cloud_authorized {
                        let mut out = format_local_failure(
                            &payload,
                            "hybrid-ai",
                            "CLOUD_AUTHORIZATION_REQUIRED",
                            LocalExecFailure {
                                error_message: format!(
                                    "Local execution failed ({}) and hybrid cloud fallback requires cloudAuthorized=true",
                                    failure.error_message
                                ),
                                ..failure
                            },
                            started,
                        );
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut out, p, &slot_id, "free", false, false);
                        }
                        return out;
                    }

                    if unconsented_policy_local_fallback {
                        payload.cloud_authorized = false;
                        let mut out = format_local_failure(
                            &payload,
                            "hybrid-ai",
                            failure.error_code,
                            failure,
                            started,
                        );
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut out, p, &slot_id, "free", false, false);
                        }
                        return out;
                    }

                    if payload.cloud_model.is_none() && byok_enabled && byok_endpoint_matches {
                        if let Some(m) = policy_opt
                            .as_ref()
                            .and_then(|p| non_empty_trimmed(p.byok.model.as_deref()).map(String::from))
                        {
                            payload.cloud_model = Some(m);
                        }
                    }

                    let Some(ref endpoint) = cloud_endpoint else {
                        let mut out = format_local_failure(
                            &payload,
                            "hybrid-ai",
                            "CLOUD_ENDPOINT_UNCONFIGURED",
                            LocalExecFailure {
                                error_message: format!(
                                    "Local execution failed ({}) and no cloud endpoint is configured for fallback",
                                    failure.error_message
                                ),
                                ..failure
                            },
                            started,
                        );
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut out, p, &slot_id, "free", false, false);
                        }
                        return out;
                    };

                    let (mut out, tokens) = invoke_remote_cloud(
                        client,
                        endpoint,
                        cloud_api_key.as_deref(),
                        cloud_provider.as_deref(),
                        &payload,
                        "cloud",
                        "cloud-openai-compat",
                        true,
                        started,
                    )
                    .await;
                    if out.get("ok").and_then(|v| v.as_bool()) == Some(true) {
                        if let (Some(store), true) = (policy_store, tokens > 0) {
                            let _ = store.record_token_usage(tokens).await;
                        }
                    }
                    if let Some(ref p) = policy_opt {
                        annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
                    }
                    out
                }
            }
        }

        _ => json!({
            "ok": false,
            "capability": payload.capability,
            "latencyMs": started.elapsed().as_millis(),
            "errorCode": "INVALID_EXECUTION_MODE",
            "errorMessage": format!("Unsupported executionMode: {}", requested_mode),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_enforces_user_model_decisions_and_no_lgpl() {
        let catalog = load_embedded_catalog().expect("embedded catalog should parse cleanly");
        assert_eq!(catalog.schema_version, "2.0");
        assert_eq!(catalog.storage_engine.cloud, "postgresql+pgvector");
        assert_eq!(catalog.storage_engine.local_metadata, "sqlite");
        assert_eq!(catalog.storage_engine.local_vector, "lancedb");

        for m in &catalog.models {
            let lower = m.identity.id.to_lowercase();
            assert!(!lower.contains("z-image"), "z-image must be excluded");
            assert!(
                !lower.contains("sd-1.5") && !lower.contains("sd1.5"),
                "SD 1.5 must be excluded"
            );
            assert!(m.validation.lgpl_free);
        }

        let qwen4 = catalog
            .models
            .iter()
            .find(|m| m.identity.id == "qwen3.5:4b")
            .expect("qwen3.5:4b must exist");
        assert!(model_supports_capability(qwen4, "text.generate"));
        assert!(
            model_supports_capability(qwen4, "vision.analyze")
                || model_supports_capability(qwen4, "vision.ocr")
        );

        let image_models: Vec<&str> = catalog
            .models
            .iter()
            .filter(|m| model_supports_capability(m, "image.generate"))
            .map(|m| canonical_local_model_id(m.identity.id.as_str()))
            .collect();
        assert_eq!(image_models, vec!["flux2-klein-4b"]);

        for v0322_cap in [
            "text.generate",
            "embedding.encode",
            "audio.transcribe",
            "document.ocr",
            "vision.segment",
            "image.generate",
            "audio.synthesize",
            "vision.depth",
        ] {
            assert!(
                catalog
                    .models
                    .iter()
                    .any(|m| model_supports_capability(m, v0322_cap)),
                "catalog must cover v0.3.22 capability {v0322_cap}"
            );
        }
    }

    #[test]
    fn cloud_model_exclusion_filter_covers_dec_2026_cloud_ids_and_allows_v0322_local_ids() {
        for cloud_id in [
            "qwen4-max",
            "qwen4-plus",
            "qwen3.8-max",
            "qwen3.8-plus",
            "qwen3-omni-flash",
            "qwen-image-3.0-pro",
            "qwen-max",
            "qwen-turbo",
            "qwen-vl-max",
            "deepseek-v4",
            "deepseek-v4-pro",
            "deepseek-r1",
            "nano-banana",
            "nano-banana-pro",
            "text-embedding-v3",
            "text-embedding-v4",
            "text-embedding-3-small",
            "text-embedding-3-large",
            "claude-opus-5-5",
            "claude-sonnet-4",
            "gpt-6.1-terra",
            "gpt-image-2.6",
            "gpt-4o-mini",
            "gemini-4-pro",
        ] {
            assert!(
                is_cloud_model_id(cloud_id),
                "expected {cloud_id} to be classified as cloud model ID"
            );
        }

        for local_id in [
            "qwen3.5:4b",
            "qwen3-embedding:0.6b",
            "qwen3-asr-0.6b-int8",
            "pp-ocrv5-mobile",
            "u2netp",
            "flux2-klein-4b",
            "qwen3-tts-0.6b-customvoice",
            "depth-anything-v2-small",
            "qwen3.5:2b",
            "flux-2-klein-4b",
            "qwen3-asr:0.6b",
            "qwen3-tts:0.6b",
        ] {
            assert!(
                !is_cloud_model_id(local_id),
                "expected v0.3.22 local model {local_id} NOT to be classified as cloud model ID"
            );
        }
    }

    #[test]
    fn hardware_tiers_and_security_policy_behave_strictly() {
        assert_eq!(resolve_hardware_tier(8), "lite-8gb");
        assert_eq!(resolve_hardware_tier(16), "standard-16gb");
        assert_eq!(resolve_hardware_tier(32), "pro-32gb");
        assert_eq!(resolve_hardware_tier(64), "studio-64gb");

        assert!(!is_cloud_fallback_allowed("local-only", true));
        assert!(!is_cloud_fallback_allowed("local-only", false));
        assert!(!is_cloud_fallback_allowed("hybrid-ai", false));
        assert!(is_cloud_fallback_allowed("hybrid-ai", true));
        assert!(is_cloud_fallback_allowed("private-ai", false));
        assert!(!is_cloud_fallback_allowed("cloud-only", false));
        assert!(is_cloud_fallback_allowed("cloud-only", true));
    }

    #[test]
    fn payload_accepts_both_execution_mode_and_legacy_security_mode() {
        let modern: CapabilityInvokePayload = serde_json::from_value(json!({
            "capability": "text.generate",
            "executionMode": "hybrid-ai",
            "cloudAuthorized": true,
            "cloudEndpoint": "http://127.0.0.1:9999",
            "cloudModel": "gpt-4o-mini",
            "traceId": "trace-123",
            "input": { "prompt": "hi" }
        }))
        .expect("modern payload should parse");
        assert_eq!(modern.execution_mode, "hybrid-ai");
        assert!(modern.cloud_authorized);
        assert_eq!(modern.trace_id.as_deref(), Some("trace-123"));

        let legacy: CapabilityInvokePayload = serde_json::from_value(json!({
            "capability": "text.generate",
            "securityMode": "private-ai",
            "input": { "prompt": "hi" }
        }))
        .expect("legacy payload should parse");
        assert_eq!(legacy.execution_mode, "private-ai");
        assert!(!legacy.cloud_authorized);
    }

    #[test]
    fn strip_think_blocks_and_anthropic_detection_work_cleanly() {
        assert_eq!(
            strip_think_blocks("<think>\nstep 1\nstep 2\n</think>\n\n最终答案"),
            "最终答案"
        );
        assert_eq!(strip_think_blocks("prefix <think>unclosed"), "prefix");
        assert!(is_anthropic_provider(Some("anthropic"), "custom-model"));
        assert!(is_anthropic_provider(None, "claude-sonnet-4"));
        assert!(!is_anthropic_provider(Some("openai"), "gpt-4o"));
    }

    #[test]
    fn aliyun_dashscope_chat_body_injects_enable_thinking_false_and_omits_for_openai() {
        let msgs = json!([{ "role": "user", "content": "generate 6-chapter workshop report" }]);

        // 1. Aliyun Bailian / DashScope compatible-mode defaults to enable_thinking: false
        for aliyun_ep in [
            "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
            "https://bailian.aliyuncs.com/v1",
        ] {
            let body = build_openai_compat_chat_body(aliyun_ep, "qwen3.8-max", &msgs, &json!({}));
            assert_eq!(body["model"], "qwen3.8-max");
            assert_eq!(body["stream"], false);
            assert_eq!(
                body["enable_thinking"],
                json!(false),
                "expected enable_thinking=false for {aliyun_ep}: {body}"
            );
        }

        // 2. Explicit input.enableThinking=true suppresses forced enable_thinking=false
        let opted_in = build_openai_compat_chat_body(
            "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "qwen3.8-max",
            &msgs,
            &json!({ "enableThinking": true }),
        );
        assert!(
            opted_in.get("enable_thinking").is_none(),
            "explicit enableThinking=true must not force enable_thinking=false: {opted_in}"
        );

        // 3. Non-Aliyun / non-DashScope OpenAI-compatible endpoints NEVER receive enable_thinking
        for strict_ep in [
            "https://api.openai.com/v1",
            "https://generativelanguage.googleapis.com/v1beta/openai",
            "http://127.0.0.1:8080",
        ] {
            let body = build_openai_compat_chat_body(strict_ep, "gpt-5.4", &msgs, &json!({}));
            assert!(
                body.get("enable_thinking").is_none(),
                "non-DashScope endpoint {strict_ep} must never receive enable_thinking: {body}"
            );
        }
    }

    #[test]
    fn qwen3_tts_and_u2netp_support_16gb_and_8gb_tiers_in_embedded_catalog() {
        let catalog = load_embedded_catalog().expect("embedded catalog parses");

        let tts = catalog
            .models
            .iter()
            .find(|m| canonical_local_model_id(&m.identity.id) == "qwen3-tts-0.6b-customvoice")
            .expect("qwen3-tts entry present");
        assert_eq!(tts.backends.min_ram_gb, 8);
        assert!(tts.backends.supported_tiers.contains(&"lite-8gb".to_string()));
        assert!(tts
            .backends
            .supported_tiers
            .contains(&"standard-16gb".to_string()));
        assert!(
            tts.execution.memory_budget_mb <= 1024,
            "speech.cpp Q5_K TTS budget should fit comfortably on 8GB/16GB Macs"
        );

        let selected_16 =
            select_model_for_capability(&catalog, "audio.synthesize", "standard-16gb", None)
                .expect("16GB Mac TTS model");
        assert_eq!(
            canonical_local_model_id(&selected_16.identity.id),
            "qwen3-tts-0.6b-customvoice"
        );

        let selected_u2 =
            select_model_for_capability(&catalog, "vision.segment", "standard-16gb", None)
                .expect("16GB Mac segmentation model");
        assert_eq!(selected_u2.identity.id, "u2netp");
    }

    #[tokio::test]
    async fn preset_bc_policy_store_blocks_unconsented_cloud_fallback_and_enforces_verified_byok_key() {
        use axum::http::StatusCode;
        use axum::routing::post;
        use axum::{Json, Router};
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;
        use tokio::net::TcpListener;

        let broken_ollama = Router::new()
            .route("/api/chat", post(|| async { StatusCode::SERVICE_UNAVAILABLE }))
            .route("/api/generate", post(|| async { StatusCode::SERVICE_UNAVAILABLE }));
        let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let ollama_url = format!(
            "http://127.0.0.1:{}",
            ollama_listener.local_addr().unwrap().port()
        );
        let ollama_task = tokio::spawn(async move {
            let _ = axum::serve(ollama_listener, broken_ollama).await;
        });

        let cloud_hits = Arc::new(AtomicUsize::new(0));
        let cloud_hits_c = Arc::clone(&cloud_hits);
        let mock_cloud = Router::new().route(
            "/v1/chat/completions",
            post(move |Json(body): Json<Value>| {
                let c = Arc::clone(&cloud_hits_c);
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    Json(json!({
                        "model": body["model"].as_str().unwrap_or("qwen4-max"),
                        "choices": [{
                            "message": { "role": "assistant", "content": "consented-cloud-fallback-ok" }
                        }],
                        "usage": { "total_tokens": 12 }
                    }))
                }
            }),
        );
        let cloud_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cloud_url = format!(
            "http://127.0.0.1:{}",
            cloud_listener.local_addr().unwrap().port()
        );
        let cloud_task = tokio::spawn(async move {
            let _ = axum::serve(cloud_listener, mock_cloud).await;
        });

        let tmp_dir = std::env::temp_dir().join(format!(
            "wsx-r20-4b-unit-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        let policy_store = PolicyStore::open(tmp_dir.join("model-routing.json")).unwrap();
        let memory = crate::memory_manager::MemoryManager::for_tier("standard-16gb");
        let client = reqwest::Client::new();
        let cfg = CoreConfig {
            ollama_base_url: Some(ollama_url.clone()),
            cloud_base_url: Some(cloud_url.clone()),
            ..CoreConfig::default()
        };

        // 1. B-02: byok.enabled=true WITHOUT apiKey AND requireCloudAuthorization=false WITHOUT
        //    cloudAuthorized/BYOK key MUST NOT grant policy_implicit_auth on cloud slot!
        policy_store
            .update_policy(serde_json::from_value(json!({
                "preset": "hybrid-cn",
                "slots": {
                    "chat.reasoning": {
                        "target": "cloud",
                        "modelId": "qwen4-max",
                        "fallbackToLocal": false
                    }
                },
                "byok": {
                    "enabled": true,
                    "provider": "openai",
                    "endpoint": cloud_url
                },
                "fallbackRules": {
                    "onLocalUnavailable": "fallback-cloud",
                    "onCloudUnavailable": "fail",
                    "requireCloudAuthorization": false
                }
            })).unwrap())
            .await
            .unwrap();

        let b02_payload: CapabilityInvokePayload = serde_json::from_value(json!({
            "capability": "chat.reasoning",
            "input": { "prompt": "unverified byok without key must fail closed" }
        }))
        .unwrap();
        let b02_res = invoke_capability_with_policy(
            &client,
            &ollama_url,
            &memory,
            &cfg,
            Some(&policy_store),
            b02_payload,
        )
        .await;
        assert_eq!(b02_res["ok"], false, "B-02 must block keyless BYOK: {b02_res}");
        assert_eq!(b02_res["errorCode"], "CLOUD_AUTHORIZATION_REQUIRED");
        assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

        // 2. B-01: Across Preset B (hybrid-cn) and Preset C (hybrid-flagship) EVEN WITH a configured
        //    BYOK key and cloudAuthorized=true, local-slot failure on chat.fast MUST fail closed locally
        //    with fallbackTriggered=false and 0 cloud hits unless explicitUserCloudConsent=true!
        for preset in ["hybrid-cn", "hybrid-flagship"] {
            policy_store
                .update_policy(serde_json::from_value(json!({
                    "preset": preset,
                    "byok": {
                        "enabled": true,
                        "provider": "openai",
                        "endpoint": cloud_url,
                        "model": "qwen4-max",
                        "apiKey": "sk-verified-byok-key-9999"
                    },
                    "fallbackRules": {
                        "onLocalUnavailable": "fallback-cloud",
                        "requireCloudAuthorization": false
                    }
                })).unwrap())
                .await
                .unwrap();

            for req_body in [
                json!({
                    "capability": "chat.fast",
                    "input": { "prompt": "auto mode without consent" }
                }),
                json!({
                    "capability": "chat.fast",
                    "executionMode": "hybrid-ai",
                    "cloudAuthorized": true,
                    "explicitUserCloudConsent": false,
                    "input": { "prompt": "hybrid-ai with explicit false consent" }
                }),
                json!({
                    "capability": "text.generate",
                    "executionMode": "hybrid-ai",
                    "cloudAuthorized": true,
                    "input": { "prompt": "hybrid-ai with omitted consent" }
                }),
            ] {
                let p: CapabilityInvokePayload = serde_json::from_value(req_body).unwrap();
                let res = invoke_capability_with_policy(
                    &client,
                    &ollama_url,
                    &memory,
                    &cfg,
                    Some(&policy_store),
                    p,
                )
                .await;
                assert_eq!(
                    res["ok"], false,
                    "B-01 must block unconsented cloud fallback on {preset}: {res}"
                );
                assert_eq!(res["provenance"]["actualTarget"], "local");
                assert_eq!(res["provenance"]["fallbackTriggered"], false);
                assert_eq!(res["provenance"]["cloudAuthorized"], false);
                assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);
            }
        }

        // 3. Consented fallback under Preset C WITH explicitUserCloudConsent=true succeeds
        let consented: CapabilityInvokePayload = serde_json::from_value(json!({
            "capability": "chat.fast",
            "executionMode": "hybrid-ai",
            "cloudAuthorized": true,
            "explicitUserCloudConsent": true,
            "input": { "prompt": "user explicitly consented to fallback" }
        }))
        .unwrap();
        let consented_res = invoke_capability_with_policy(
            &client,
            &ollama_url,
            &memory,
            &cfg,
            Some(&policy_store),
            consented,
        )
        .await;
        assert_eq!(consented_res["ok"], true, "consented fallback failed: {consented_res}");
        assert_eq!(consented_res["provenance"]["actualTarget"], "cloud");
        assert_eq!(consented_res["provenance"]["fallbackTriggered"], true);
        assert_eq!(cloud_hits.load(Ordering::SeqCst), 1);

        ollama_task.abort();
        cloud_task.abort();
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
