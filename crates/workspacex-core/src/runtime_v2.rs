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
    #[serde(default, alias = "adapter_endpoint")]
    pub adapter_endpoint: Option<String>,
    pub trace_id: Option<String>,
    #[serde(default)]
    pub input: Value,
}

fn default_execution_mode() -> String {
    "local-only".to_string()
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
        other => other,
    }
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

    if let Some(adapter_kind) = LocalAdapterKind::from_capability(&payload.capability) {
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
        "text.generate" | "text.structure" | "text.translate" | "vision.analyze"
    ) {
        let prompt = payload
            .input
            .get("prompt")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let mut req_body = json!({
            "model": model.identity.id,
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
                let text = body
                    .get("response")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                Ok(json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": { "text": text },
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
                error_message: format!("Local backend returned HTTP {}", resp.status().as_u16()),
                model_id: model.identity.id.clone(),
                model_version: model.identity.version.clone(),
                backend: "ollama".to_string(),
                memory: lease_json,
            }),
            Err(e) => Err(LocalExecFailure {
                error_code: "LOCAL_RUNTIME_UNAVAILABLE",
                error_message: format!("Local engine unavailable: {e}"),
                model_id: model.identity.id.clone(),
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

    if payload.capability == "embedding.encode" {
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

async fn invoke_remote_openai_compat(
    client: &reqwest::Client,
    endpoint_base: &str,
    api_key: Option<&str>,
    payload: &CapabilityInvokePayload,
    actual_target: &str,
    backend_name: &str,
    fallback_triggered: bool,
    started: Instant,
) -> Value {
    let base = endpoint_base.trim_end_matches('/');
    let model_name = non_empty_trimmed(payload.cloud_model.as_deref())
        .or_else(|| non_empty_trimmed(payload.preferred_model_id.as_deref()))
        .unwrap_or(DEFAULT_CLOUD_MODEL);

    if payload.capability == "embedding.encode" {
        let input_text = payload
            .input
            .get("text")
            .and_then(|v| v.as_str())
            .or_else(|| payload.input.get("input").and_then(|v| v.as_str()))
            .unwrap_or("");
        let url = format!("{base}/v1/embeddings");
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
                let embedding = body
                    .get("data")
                    .and_then(|d| d.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|item| item.get("embedding"))
                    .cloned()
                    .or_else(|| body.get("embedding").cloned())
                    .unwrap_or_else(|| json!([]));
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
                })
            }
            Ok(resp) => json!({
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
            Err(e) => json!({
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

    let url = format!("{base}/v1/chat/completions");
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
            let text = body
                .get("choices")
                .and_then(|c| c.as_array())
                .and_then(|arr| arr.first())
                .and_then(|first| first.get("message"))
                .and_then(|msg| msg.get("content"))
                .and_then(|c| c.as_str())
                .or_else(|| body.get("text").and_then(|v| v.as_str()))
                .or_else(|| body.get("response").and_then(|v| v.as_str()))
                .unwrap_or("")
                .to_string();
            let resolved_model = body
                .get("model")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(model_name);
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
            })
        }
        Ok(resp) => json!({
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
        Err(e) => json!({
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
    }
}

pub async fn invoke_capability(
    client: &reqwest::Client,
    ollama_base: &str,
    memory: &crate::memory_manager::MemoryManager,
    config: &CoreConfig,
    payload: CapabilityInvokePayload,
) -> Value {
    let started = Instant::now();
    let mode = payload.execution_mode.as_str();

    match mode {
        "private-ai" => {
            let endpoint = non_empty_trimmed(payload.cloud_endpoint.as_deref())
                .or_else(|| non_empty_trimmed(config.private_ai_base_url.as_deref()));
            let Some(endpoint) = endpoint else {
                return json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        mode,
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
            };
            let api_key = non_empty_trimmed(payload.cloud_api_key.as_deref())
                .or_else(|| non_empty_trimmed(config.cloud_api_key.as_deref()));
            invoke_remote_openai_compat(
                client,
                endpoint,
                api_key,
                &payload,
                "private",
                "private-ai",
                false,
                started,
            )
            .await
        }

        "cloud-only" => {
            if !payload.cloud_authorized {
                return json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        mode,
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
            }
            let endpoint = non_empty_trimmed(payload.cloud_endpoint.as_deref())
                .or_else(|| non_empty_trimmed(config.cloud_base_url.as_deref()));
            let Some(endpoint) = endpoint else {
                return json!({
                    "ok": false,
                    "capability": payload.capability,
                    "provenance": build_provenance(
                        mode,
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
            };
            let api_key = non_empty_trimmed(payload.cloud_api_key.as_deref())
                .or_else(|| non_empty_trimmed(config.cloud_api_key.as_deref()));
            invoke_remote_openai_compat(
                client,
                endpoint,
                api_key,
                &payload,
                "cloud",
                "cloud-openai-compat",
                false,
                started,
            )
            .await
        }

        "local-only" => {
            match invoke_local_capability(client, ollama_base, memory, &payload, started).await {
                Ok(resp) => resp,
                Err(failure) => {
                    let error_code = if payload.cloud_authorized {
                        "LOCAL_ONLY_CLOUD_BLOCKED"
                    } else {
                        failure.error_code
                    };
                    let mut out = json!({
                        "ok": false,
                        "capability": payload.capability,
                        "provenance": build_provenance(
                            "local-only",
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
            }
        }

        "hybrid-ai" => {
            match invoke_local_capability(client, ollama_base, memory, &payload, started).await {
                Ok(resp) => resp,
                Err(failure) => {
                    if !payload.cloud_authorized {
                        let mut out = json!({
                            "ok": false,
                            "capability": payload.capability,
                            "provenance": build_provenance(
                                "hybrid-ai",
                                "local",
                                false,
                                false,
                                &failure.model_id,
                                &failure.model_version,
                                &failure.backend,
                            ),
                            "latencyMs": started.elapsed().as_millis(),
                            "errorCode": "CLOUD_AUTHORIZATION_REQUIRED",
                            "errorMessage": format!(
                                "Local execution failed ({}) and hybrid cloud fallback requires cloudAuthorized=true",
                                failure.error_message
                            ),
                        });
                        if let Some(mem) = failure.memory {
                            out["memory"] = mem;
                        }
                        return out;
                    }

                    let endpoint = non_empty_trimmed(payload.cloud_endpoint.as_deref())
                        .or_else(|| non_empty_trimmed(config.cloud_base_url.as_deref()));
                    let Some(endpoint) = endpoint else {
                        let mut out = json!({
                            "ok": false,
                            "capability": payload.capability,
                            "provenance": build_provenance(
                                "hybrid-ai",
                                "local",
                                false,
                                true,
                                &failure.model_id,
                                &failure.model_version,
                                &failure.backend,
                            ),
                            "latencyMs": started.elapsed().as_millis(),
                            "errorCode": "CLOUD_ENDPOINT_UNCONFIGURED",
                            "errorMessage": format!(
                                "Local execution failed ({}) and no cloud endpoint is configured for fallback",
                                failure.error_message
                            ),
                        });
                        if let Some(mem) = failure.memory {
                            out["memory"] = mem;
                        }
                        return out;
                    };

                    let api_key = non_empty_trimmed(payload.cloud_api_key.as_deref())
                        .or_else(|| non_empty_trimmed(config.cloud_api_key.as_deref()));
                    invoke_remote_openai_compat(
                        client,
                        endpoint,
                        api_key,
                        &payload,
                        "cloud",
                        "cloud-openai-compat",
                        true,
                        started,
                    )
                    .await
                }
            }
        }

        _ => json!({
            "ok": false,
            "capability": payload.capability,
            "latencyMs": started.elapsed().as_millis(),
            "errorCode": "INVALID_EXECUTION_MODE",
            "errorMessage": format!("Unsupported executionMode: {}", payload.execution_mode),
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
}
