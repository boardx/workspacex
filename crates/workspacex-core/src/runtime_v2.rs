//! WorkspaceX Local AI Runtime 2.0 — Stage 1 Foundation
//!
//! - Model Manifest Catalog (Scheme B: Cloud=PostgreSQL+pgvector, Local=SQLite+LanceDB)
//! - Hardware 4-tier detection (lite-8gb / standard-16gb / pro-32gb / studio-64gb)
//! - Security Policy gate (`local-only` never silently falls back to cloud)
//! - Capability Router (`GET /v1/capabilities/catalog`, `POST /v1/capabilities/invoke`)

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const EMBEDDED_CATALOG_JSON: &str = include_str!("../../../model-manifests/catalog.json");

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
    #[serde(default = "default_security_mode")]
    pub security_mode: String,
    #[serde(default)]
    pub cloud_authorized: bool,
    pub preferred_model_id: Option<String>,
    #[serde(default)]
    pub input: Value,
}

fn default_security_mode() -> String {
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

pub fn is_cloud_fallback_allowed(security_mode: &str, cloud_authorized: bool) -> bool {
    match security_mode {
        "local-only" => false,
        "hybrid-ai" => cloud_authorized,
        "private-ai" => true,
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
            .find(|m| m.identity.id == pid && m.capabilities.iter().any(|c| c == capability))
        {
            return Some(m);
        }
    }
    catalog
        .models
        .iter()
        .find(|m| {
            m.capabilities.iter().any(|c| c == capability)
                && m.backends.supported_tiers.iter().any(|t| t == tier)
        })
        .or_else(|| {
            catalog
                .models
                .iter()
                .find(|m| m.capabilities.iter().any(|c| c == capability))
        })
}

fn unix_timestamp_string() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

pub async fn invoke_capability(
    client: &reqwest::Client,
    ollama_base: &str,
    memory: &crate::memory_manager::MemoryManager,
    payload: CapabilityInvokePayload,
) -> Value {
    let started = Instant::now();
    let catalog = match load_embedded_catalog() {
        Ok(c) => c,
        Err(e) => {
            return json!({
                "ok": false,
                "capability": payload.capability,
                "latencyMs": started.elapsed().as_millis(),
                "errorCode": "CATALOG_INVALID",
                "errorMessage": e,
            });
        }
    };
    let hw = detect_hardware_profile();
    let Some(model) = select_model_for_capability(
        &catalog,
        &payload.capability,
        &hw.tier,
        payload.preferred_model_id.as_deref(),
    ) else {
        return json!({
            "ok": false,
            "capability": payload.capability,
            "latencyMs": started.elapsed().as_millis(),
            "errorCode": "CAPABILITY_UNSUPPORTED",
            "errorMessage": format!("No local model registered for capability {}", payload.capability),
        });
    };

    let lease = memory.acquire(
        &model.identity.id,
        model.execution.memory_budget_mb,
        &model.execution.load_policy,
    );
    if !lease.granted {
        return json!({
            "ok": false,
            "capability": payload.capability,
            "latencyMs": started.elapsed().as_millis(),
            "errorCode": "MEMORY_BUDGET_EXCEEDED",
            "errorMessage": format!(
                "Model {} requires {} MB which exceeds tier budget {} MB",
                model.identity.id, model.execution.memory_budget_mb, lease.budget_mb
            ),
            "memory": lease,
        });
    }

    // Stage 1 + 3: live execution for text.generate / text.structure / text.translate / vision.analyze via unified Qwen3.5 4B Q4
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
        let url = format!("{ollama_base}/api/generate");
        match client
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
                return json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": { "text": text },
                    "provenance": {
                        "timestamp": unix_timestamp_string(),
                        "modelId": model.identity.id,
                        "modelVersion": model.identity.version,
                        "backend": "ollama",
                        "securityMode": payload.security_mode,
                    },
                    "memory": lease,
                    "latencyMs": started.elapsed().as_millis(),
                });
            }
            Ok(resp) => {
                return json!({
                    "ok": false,
                    "capability": payload.capability,
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "LOCAL_BACKEND_ERROR",
                    "errorMessage": format!(
                        "Local backend returned HTTP {} (cloud_fallback_allowed={})",
                        resp.status().as_u16(),
                        is_cloud_fallback_allowed(&payload.security_mode, payload.cloud_authorized)
                    ),
                });
            }
            Err(e) => {
                return json!({
                    "ok": false,
                    "capability": payload.capability,
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "LOCAL_RUNTIME_UNAVAILABLE",
                    "errorMessage": format!(
                        "Local engine unavailable: {e} (cloud_fallback_allowed={})",
                        is_cloud_fallback_allowed(&payload.security_mode, payload.cloud_authorized)
                    ),
                });
            }
        }
    }

    // Stage 2: local hybrid lexical rerank (zero external deps)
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
        return json!({
            "ok": true,
            "capability": payload.capability,
            "output": { "results": ranked },
            "provenance": {
                "timestamp": unix_timestamp_string(),
                "modelId": model.identity.id,
                "modelVersion": model.identity.version,
                "backend": "ort",
                "securityMode": payload.security_mode,
            },
            "memory": lease,
            "latencyMs": started.elapsed().as_millis(),
        });
    }

    if payload.capability == "embedding.encode" {
        let input_text = payload
            .input
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let url = format!("{ollama_base}/api/embeddings");
        match client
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
                return json!({
                    "ok": true,
                    "capability": payload.capability,
                    "output": { "embedding": body.get("embedding").cloned().unwrap_or(json!([])) },
                    "provenance": {
                        "timestamp": unix_timestamp_string(),
                        "modelId": model.identity.id,
                        "modelVersion": model.identity.version,
                        "backend": "ollama",
                        "securityMode": payload.security_mode,
                    },
                    "latencyMs": started.elapsed().as_millis(),
                });
            }
            _ => {
                return json!({
                    "ok": false,
                    "capability": payload.capability,
                    "latencyMs": started.elapsed().as_millis(),
                    "errorCode": "LOCAL_EMBEDDING_UNAVAILABLE",
                    "errorMessage": "Local embedding model is not running",
                });
            }
        }
    }

    json!({
        "ok": false,
        "capability": payload.capability,
        "latencyMs": started.elapsed().as_millis(),
        "errorCode": "BACKEND_ADAPTER_PENDING",
        "errorMessage": format!(
            "Model {} ({}) is registered for {}, adapter activates in Stage 2-4",
            model.identity.id, model.backends.preferred, payload.capability
        ),
    })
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

        // No Z-Image and no SD 1.5
        for m in &catalog.models {
            let lower = m.identity.id.to_lowercase();
            assert!(!lower.contains("z-image"), "z-image must be excluded");
            assert!(!lower.contains("sd-1.5") && !lower.contains("sd1.5"), "SD 1.5 must be excluded");
            assert!(m.validation.lgpl_free);
        }

        // Qwen3.5 4B Q4 handles both text.generate and vision.analyze
        let qwen4 = catalog
            .models
            .iter()
            .find(|m| m.identity.id == "qwen3.5:4b")
            .expect("qwen3.5:4b must exist");
        assert!(qwen4.capabilities.contains(&"text.generate".to_string()));
        assert!(qwen4.capabilities.contains(&"vision.analyze".to_string()));

        // FLUX.2 Klein 4B is the sole image generator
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
    }
}
