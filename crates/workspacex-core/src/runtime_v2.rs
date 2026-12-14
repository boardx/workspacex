//! WorkspaceX Local AI Runtime 2.0 — Unified Execution Layer
//!
//! - Model Manifest Catalog (Scheme B: Cloud=PostgreSQL+pgvector, Local=SQLite+LanceDB)
//! - Hardware 4-tier detection (lite-8gb / standard-16gb / pro-32gb / studio-64gb)
//! - Security Policy gate (`local-only` never silently falls back to cloud)
//! - Unified Execution Router (`POST /v1/runtime/execute`, `POST /v1/capabilities/invoke`, `GET /v1/runtime/policy`)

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
const DEFAULT_CLOUD_MODEL: &str = "gpt-4o-mini";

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
        let chip_str = std::env::var("PROCESSOR_IDENTIFIER")
            .unwrap_or_else(|_| format!("Windows CPU ({arch})"));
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

fn canonical_catalog_capability(capability: &str) -> &str {
    match capability {
        "vision.ocr" => "document.ocr",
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
    model
        .capabilities
        .iter()
        .any(|c| c == capability || c == canonical)
}

pub fn select_model_for_capability<'a>(
    catalog: &'a ModelCatalog,
    capability: &str,
    tier: &str,
    preferred_id: Option<&str>,
) -> Option<&'a ModelManifestEntry> {
    if let Some(pid) = preferred_id {
        if let Some(m) = catalog
            .models
            .iter()
            .find(|m| m.identity.id == pid && model_supports_capability(m, capability))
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

fn non_empty_trimmed<'a>(value: Option<&'a str>) -> Option<&'a str> {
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
    let hw = detect_hardware_profile();
    let model = select_model_for_capability(
        &catalog,
        &payload.capability,
        &hw.tier,
        payload.preferred_model_id.as_deref(),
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
            Err(err) => Err(LocalExecFailure {
                error_code: err.error_code,
                error_message: err.error_message,
                model_id: model.identity.id.clone(),
                model_version: model.identity.version.clone(),
                backend: err.backend,
                memory: lease_json,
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
        let ollama_model = non_empty_trimmed(payload.preferred_model_id.as_deref())
            .filter(|m| {
                !m.starts_with("claude-")
                    && !m.starts_with("gpt-")
                    && !m.starts_with("gemini-")
                    && *m != "qwen-max"
                    && *m != "deepseek-r1"
            })
            .unwrap_or(&model.identity.id);
        let prompt = payload
            .input
            .get("prompt")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let mut req_body = json!({
            "model": ollama_model,
            "prompt": prompt,
            "stream": false
        });
        if payload.capability == "vision.analyze" {
            if let Some(images) = payload.input.get("images").and_then(|v| v.as_array()) {
                req_body["images"] = json!(images);
            }
        }
        let url = format!("{}/api/generate", ollama_base.trim_end_matches('/'));
        return match client
            .post(&url)
            .timeout(Duration::from_secs(120))
            .json(&req_body)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let body = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
                let text = strip_think_blocks(
                    body.get("response")
                        .and_then(|v| v.as_str())
                        .unwrap_or(""),
                );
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
                non_system.push(json!({
                    "role": norm_role,
                    "content": content_val,
                }));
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
        .timeout(Duration::from_secs(120))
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
        .or_else(|| non_empty_trimmed(payload.preferred_model_id.as_deref()))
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
            .json(&json!({
                "model": model_name,
                "input": input_text,
            }));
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
    let mut req = client
        .post(&url)
        .timeout(Duration::from_secs(120))
        .json(&json!({
            "model": model_name,
            "messages": messages,
            "stream": false,
        }));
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
    mut payload: CapabilityInvokePayload,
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
        .unwrap_or(false);

    let requested_mode = payload.execution_mode.clone();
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

    if privacy_locked {
        if payload.execution_mode == "auto" || payload.execution_mode == "policy" {
            payload.execution_mode = "local-only".to_string();
        }
        let mut resp = match invoke_local_capability(client, ollama_base, memory, &payload, started).await {
            Ok(ok_resp) => ok_resp,
            Err(failure) => format_local_failure(
                &payload,
                &payload.execution_mode,
                "PRIVACY_LOCK_CLOUD_BLOCKED",
                failure,
                started,
            ),
        };
        if let Some(ref p) = policy_opt {
            annotate_policy_provenance(&mut resp, p, &slot_id, "free", false, true);
        }
        return resp;
    }

    let byok_enabled = policy_opt.as_ref().map(|p| p.byok.enabled).unwrap_or(false);
    let cloud_endpoint = non_empty_trimmed(payload.cloud_endpoint.as_deref())
        .map(String::from)
        .or_else(|| {
            if byok_enabled {
                policy_opt
                    .as_ref()
                    .and_then(|p| non_empty_trimmed(p.byok.endpoint.as_deref()).map(String::from))
            } else {
                None
            }
        })
        .or_else(|| non_empty_trimmed(config.cloud_base_url.as_deref()).map(String::from));

    let cloud_api_key = non_empty_trimmed(payload.cloud_api_key.as_deref())
        .map(String::from)
        .or_else(|| {
            if byok_enabled {
                policy_opt
                    .as_ref()
                    .and_then(|p| non_empty_trimmed(p.byok.api_key.as_deref()).map(String::from))
            } else {
                None
            }
        })
        .or_else(|| non_empty_trimmed(config.cloud_api_key.as_deref()).map(String::from));

    let cloud_provider = non_empty_trimmed(payload.cloud_provider.as_deref())
        .map(String::from)
        .or_else(|| {
            if byok_enabled {
                policy_opt
                    .as_ref()
                    .map(|p| p.byok.provider.clone())
                    .filter(|s| !s.trim().is_empty())
            } else {
                None
            }
        });

    let slot_cfg_opt = policy_opt.as_ref().and_then(|p| p.slots.get(&slot_id)).cloned();
    let budget_exhausted = policy_opt
        .as_ref()
        .map(|p| p.is_budget_exhausted())
        .unwrap_or(false);
    let auto_downgrade = policy_opt
        .as_ref()
        .map(|p| p.budget.auto_downgrade_to_local)
        .unwrap_or(true);

    let effective_mode: String = if is_auto_mode {
        if let Some(ref policy) = policy_opt {
            if policy.preset == "local-only" {
                "local-only".to_string()
            } else if let Some(ref slot_cfg) = slot_cfg_opt {
                match slot_cfg.target.as_str() {
                    "cloud" => {
                        if slot_cfg.fallback_to_local
                            && policy.fallback_rules.on_cloud_unavailable == "fallback-local"
                        {
                            "policy-cloud-with-local-fallback".to_string()
                        } else {
                            "cloud-only".to_string()
                        }
                    }
                    "private" => "private-ai".to_string(),
                    _ => {
                        if slot_cfg.fallback_to_cloud
                            && policy.fallback_rules.on_local_unavailable == "fallback-cloud"
                        {
                            "hybrid-ai".to_string()
                        } else {
                            "local-only".to_string()
                        }
                    }
                }
            } else {
                policy.legacy_default_mode().to_string()
            }
        } else {
            "local-only".to_string()
        }
    } else {
        requested_mode.clone()
    };

    let provenance_mode_label = if effective_mode == "policy-cloud-with-local-fallback" {
        "hybrid-ai".to_string()
    } else {
        effective_mode.clone()
    };
    payload.execution_mode = provenance_mode_label.clone();

    if is_auto_mode {
        if let Some(ref slot_cfg) = slot_cfg_opt {
            if slot_cfg.target == "local" && payload.preferred_model_id.is_none() {
                payload.preferred_model_id = Some(slot_cfg.model_id.clone());
            } else if slot_cfg.target == "cloud" && payload.cloud_model.is_none() {
                let byok_model = if byok_enabled {
                    policy_opt
                        .as_ref()
                        .and_then(|p| non_empty_trimmed(p.byok.model.as_deref()).map(String::from))
                } else {
                    None
                };
                payload.cloud_model = byok_model.or_else(|| Some(slot_cfg.model_id.clone()));
            }
        }
    } else if byok_enabled && payload.cloud_model.is_none() {
        if let Some(m) = policy_opt
            .as_ref()
            .and_then(|p| non_empty_trimmed(p.byok.model.as_deref()).map(String::from))
        {
            payload.cloud_model = Some(m);
        }
    }

    let effective_cloud_authorized = if payload.cloud_authorized {
        true
    } else if is_auto_mode {
        policy_opt
            .as_ref()
            .map(|p| {
                p.preset != "local-only"
                    && (p.byok.enabled || !p.fallback_rules.require_cloud_authorization)
            })
            .unwrap_or(false)
    } else {
        false
    };
    payload.cloud_authorized = effective_cloud_authorized;

    let slot_cost_tier = slot_cfg_opt
        .as_ref()
        .map(|s| s.cost_tier.as_str())
        .unwrap_or("free");

    match effective_mode.as_str() {
        "private-ai" => {
            let endpoint = non_empty_trimmed(payload.cloud_endpoint.as_deref())
                .or_else(|| non_empty_trimmed(config.private_ai_base_url.as_deref()));
            let Some(endpoint) = endpoint else {
                let mut out = json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        "private-ai",
                        "private",
                        false,
                        payload.cloud_authorized,
                        "none",
                        "none",
                        "private-ai",
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "CLOUD_ENDPOINT_UNCONFIGURED",
                    "errorMessage": "No private-ai endpoint configured (set cloudEndpoint or WORKSPACEX_PRIVATE_AI_BASE_URL)",
                });
                if let Some(ref p) = policy_opt {
                    annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
                }
                return out;
            };
            let api_key = non_empty_trimmed(payload.cloud_api_key.as_deref())
                .or_else(|| non_empty_trimmed(config.cloud_api_key.as_deref()));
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
                } else {
                    let mut out = json!({
                        "ok": false,
                        "capability": payload.capability,
                        "provenance": build_provenance(
                            &payload.execution_mode,
                            "cloud",
                            false,
                            effective_cloud_authorized,
                            "none",
                            "none",
                            "cloud-openai-compat",
                        ),
                        "latencyMs": started.elapsed().as_millis(),
                        "errorCode": "MONTHLY_TOKEN_BUDGET_EXCEEDED",
                        "errorMessage": "Monthly token budget exceeded and autoDowngradeToLocal is disabled",
                    });
                    if let Some(ref p) = policy_opt {
                        annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
                    }
                    return out;
                }
            }

            if !effective_cloud_authorized {
                if effective_mode == "policy-cloud-with-local-fallback" {
                    if let Ok(mut ok_resp) =
                        invoke_local_capability(client, ollama_base, memory, &payload, started).await
                    {
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut ok_resp, p, &slot_id, "free", false, false);
                        }
                        return ok_resp;
                    }
                }
                let mut out = json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        "cloud",
                        false,
                        false,
                        "none",
                        "none",
                        "cloud-openai-compat",
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "CLOUD_AUTHORIZATION_REQUIRED",
                    "errorMessage": "cloud-only mode requires explicit cloudAuthorized=true",
                });
                if let Some(ref p) = policy_opt {
                    annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
                }
                return out;
            }

            let Some(ref endpoint) = cloud_endpoint else {
                if effective_mode == "policy-cloud-with-local-fallback" {
                    if let Ok(mut ok_resp) =
                        invoke_local_capability(client, ollama_base, memory, &payload, started).await
                    {
                        if let Some(ref p) = policy_opt {
                            annotate_policy_provenance(&mut ok_resp, p, &slot_id, "free", false, false);
                        }
                        return ok_resp;
                    }
                }
                let mut out = json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        &payload.execution_mode,
                        "cloud",
                        false,
                        true,
                        "none",
                        "none",
                        "cloud-openai-compat",
                    ),
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "CLOUD_ENDPOINT_UNCONFIGURED",
                    "errorMessage": "No cloud endpoint configured (set cloudEndpoint or WORKSPACEX_CLOUD_BASE_URL)",
                });
                if let Some(ref p) = policy_opt {
                    annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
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
                return out;
            }

            if effective_mode == "policy-cloud-with-local-fallback" {
                if let Ok(mut local_ok) =
                    invoke_local_capability(client, ollama_base, memory, &payload, started).await
                {
                    if let Some(prov) = local_ok.get_mut("provenance").and_then(|v| v.as_object_mut()) {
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
            out
        }

        "local-only" => {
            let mut out = match invoke_local_capability(client, ollama_base, memory, &payload, started).await {
                Ok(resp) => resp,
                Err(failure) => {
                    let error_code = if payload.cloud_authorized {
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
            match invoke_local_capability(client, ollama_base, memory, &payload, started).await {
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
                        } else {
                            let mut out = format_local_failure(
                                &payload,
                                "hybrid-ai",
                                "MONTHLY_TOKEN_BUDGET_EXCEEDED",
                                failure,
                                started,
                            );
                            if let Some(ref p) = policy_opt {
                                annotate_policy_provenance(&mut out, p, &slot_id, slot_cost_tier, false, false);
                            }
                            return out;
                        }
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
        assert!(qwen4.capabilities.contains(&"text.generate".to_string()));
        assert!(qwen4.capabilities.contains(&"vision.analyze".to_string()));

        let image_models: Vec<&str> = catalog
            .models
            .iter()
            .filter(|m| m.capabilities.contains(&"image.generate".to_string()))
            .map(|m| m.identity.id.as_str())
            .collect();
        assert_eq!(image_models, vec!["flux-2-klein-4b"]);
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
        assert_eq!(
            strip_think_blocks("prefix <think>unclosed"),
            "prefix"
        );
        assert!(is_anthropic_provider(Some("anthropic"), "custom-model"));
        assert!(is_anthropic_provider(None, "claude-sonnet-4"));
        assert!(!is_anthropic_provider(Some("openai"), "gpt-4o"));
    }
}
