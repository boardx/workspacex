//! Local Ollama execution for embedding and trial response checks.
use super::{build_provenance, CapabilityInvokePayload, LocalExecFailure, ModelManifestEntry};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

fn response_matches(body: &Value, expected: &str) -> bool {
    body.get("remote_host").is_none()
        && body.get("remote_model").is_none()
        && body
            .get("model")
            .is_none_or(|id| id.as_str() == Some(expected))
}

pub(super) fn check_trial_response(
    body: &Value,
    payload: &CapabilityInvokePayload,
    model: &ModelManifestEntry,
) -> Result<(), LocalExecFailure> {
    if let Some(expected) = &payload.trial_ollama_model {
        if !response_matches(body, expected) {
            return Err(LocalExecFailure {
                error_code: "LOCAL_MODEL_MISMATCH",
                error_message: "Ollama did not use the selected local model".into(),
                model_id: expected.clone(),
                model_version: model.identity.version.clone(),
                backend: "ollama".into(),
                memory: None,
            });
        }
    }
    Ok(())
}

pub(super) async fn embed(
    client: &reqwest::Client,
    ollama_base: &str,
    payload: &CapabilityInvokePayload,
    model: &ModelManifestEntry,
    started: Instant,
    lease_json: Option<Value>,
) -> Result<Value, LocalExecFailure> {
    // The first cold load can take longer than the standard 30s request.
    let embedding_model = payload
        .trial_ollama_model
        .as_ref()
        .unwrap_or(&model.identity.id);
    let input_text = payload
        .input
        .get("text")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let url = format!("{}/api/embeddings", ollama_base.trim_end_matches('/'));
    match client
        .post(&url)
        .timeout(Duration::from_secs(
            if payload.trial_ollama_model.is_some() {
                120
            } else {
                30
            },
        ))
        .json(&json!({
            "model": embedding_model,
            "prompt": input_text
        }))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let body = resp.json::<Value>().await.unwrap_or_else(|_| json!({}));
            check_trial_response(&body, payload, model)?;
            Ok(json!({
                "ok": true,
                "capability": payload.capability,
                "output": { "embedding": body.get("embedding").cloned().unwrap_or(json!([])) },
                "provenance": build_provenance(
                    &payload.execution_mode,
                    "local",
                    false,
                    payload.cloud_authorized,
                    embedding_model,
                    &model.identity.version,
                    "ollama",
                ),
                "memory": lease_json,
                "latencyMs": started.elapsed().as_millis(),
            }))
        }
        Ok(resp) => Err(LocalExecFailure {
            error_code: "LOCAL_BACKEND_ERROR",
            error_message: format!(
                "Local embedding backend returned HTTP {}",
                resp.status().as_u16()
            ),
            model_id: embedding_model.clone(),
            model_version: model.identity.version.clone(),
            backend: "ollama".to_string(),
            memory: lease_json,
        }),
        Err(e) => Err(LocalExecFailure {
            error_code: "LOCAL_RUNTIME_UNAVAILABLE",
            error_message: format!("Local embedding model is not running: {e}"),
            model_id: embedding_model.clone(),
            model_version: model.identity.version.clone(),
            backend: "ollama".to_string(),
            memory: lease_json,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_substituted_or_relayed_models() {
        let id = "qwen2.5:1.5b";
        assert!(response_matches(&json!({"model":id}), id));
        assert!(!response_matches(&json!({"model":"other"}), id));
        assert!(!response_matches(
            &json!({"model":id, "remote_host":"example.org"}),
            id
        ));
        // /api/embeddings returns only the vector on older Ollama releases.
        assert!(response_matches(&json!({"embedding":[1, 2]}), id));
    }
}
