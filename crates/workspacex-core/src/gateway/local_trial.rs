//! Trial requests must use an on-device backend, even when normal local
//! routing has been configured to reach a shared server.
use crate::config::normalize_isolated_http_loopback_origin;
use crate::native_adapters::{LocalAdapterEndpoints, LocalAdapterKind};
use crate::runtime_v2::CapabilityInvokePayload;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value};

pub(super) const HEADER: &str = "x-workspacex-local-trial";

pub(super) fn rejection(
    headers: &HeaderMap,
    ollama: &Result<String, &'static str>,
    invocation: Option<&mut CapabilityInvokePayload>,
) -> Option<Response> {
    if !headers.get(HEADER).is_some_and(|value| value == "1") {
        return None;
    }
    let local_ollama = || {
        ollama
            .as_ref()
            .is_ok_and(|url| normalize_isolated_http_loopback_origin(url).is_ok())
    };
    let allowed = match invocation {
        None => local_ollama(), // /_core/models/status queries Ollama's /api/tags.
        Some(request) if !local_only(request) => false,
        Some(request) => match request.capability.as_str() {
            "text.generate" | "embedding.encode" => {
                local_ollama() && request.preferred_model_id.as_deref().is_some_and(safe_tag)
            }
            "document.ocr" if request.preferred_model_id.as_deref() == Some("pp-ocrv5-mobile") => {
                prepare_ocr(request, &LocalAdapterEndpoints::from_env())
            }
            _ => false,
        },
    };
    (!allowed).then(|| {
        (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "errorCode": "LOCAL_TRIAL_BLOCKED",
                "errorMessage": "试运行只允许本机模型服务，请检查本地模型地址和运行方式。",
            })),
        )
            .into_response()
    })
}

pub(super) async fn validate_invocation(
    headers: &HeaderMap,
    ollama: &Result<String, &'static str>,
    client: &reqwest::Client,
    request: &mut CapabilityInvokePayload,
) -> Option<Response> {
    if !headers.get(HEADER).is_some_and(|value| value == "1") {
        return None;
    }
    if let Some(error) = rejection(headers, ollama, Some(request)) {
        return Some(error);
    }
    if !matches!(
        request.capability.as_str(),
        "text.generate" | "embedding.encode"
    ) {
        return None;
    }
    // Check even built-in tags: an Ollama tag may have been replaced by a
    // relay. Never send test content to /api/show, or pull a missing model.
    let blocked = || {
        (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false, "errorCode": "LOCAL_TRIAL_MODEL_UNAVAILABLE",
                "errorMessage": "未找到匹配试运行类型的本机模型，请检查模型及试运行类型。",
            })),
        )
            .into_response()
    };
    let (Ok(base), Some(model)) = (ollama, request.preferred_model_id.as_deref()) else {
        return Some(blocked());
    };
    let Ok(response) = client
        .post(format!("{}/api/show", base.trim_end_matches('/')))
        .timeout(std::time::Duration::from_secs(8))
        .json(&json!({"model": model}))
        .send()
        .await
    else {
        return Some(blocked());
    };
    if !response.status().is_success()
        || !response
            .json::<Value>()
            .await
            .is_ok_and(|meta| local_weights(&meta, &request.capability))
    {
        return Some(blocked());
    }
    request.trial_ollama_model = Some(model.to_owned());
    None
}

pub(super) fn visible_tag(headers: &HeaderMap, tag: &Value) -> bool {
    !headers.get(HEADER).is_some_and(|v| v == "1")
        || (tag.get("remote_host").is_none()
            && tag.get("remote_model").is_none()
            && tag["name"].as_str().is_some_and(safe_tag))
}

fn safe_tag(model: &str) -> bool {
    !model.is_empty()
        && model.len() <= 255
        && !model.to_ascii_lowercase().contains("cloud")
        // gpt-oss is distributed as local weights despite the "gpt-" prefix.
        // The local /api/show check still applies.
        && (!crate::runtime_v2::is_cloud_model_id(model) || model.starts_with("gpt-oss:"))
        && model.split('/').all(|s| !matches!(s, "" | "." | ".."))
        && model
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-:/".contains(&c))
}

fn local_weights(meta: &Value, capability: &str) -> bool {
    let expected = if capability == "embedding.encode" {
        "embedding"
    } else {
        "completion"
    };
    meta.get("remote_host").is_none()
        && meta.get("remote_model").is_none()
        && matches!(
            meta.pointer("/details/format").and_then(Value::as_str),
            Some("gguf" | "safetensors")
        )
        && meta["capabilities"]
            .as_array()
            .is_some_and(|items| items.iter().any(|item| item == expected))
}

fn local_only(request: &CapabilityInvokePayload) -> bool {
    request.execution_mode == "local-only"
        && !request.cloud_authorized
        && request.cloud_endpoint.is_none()
        && request.cloud_provider.is_none()
        && request.cloud_model.is_none()
        && request.cloud_api_key.is_none()
        && request.explicit_user_cloud_consent != Some(true)
        && request.adapter_endpoint.is_none()
        && request.input.get("adapterEndpoint").is_none()
        && request.input.get("adapter_endpoint").is_none()
}

fn prepare_ocr(request: &mut CapabilityInvokePayload, endpoints: &LocalAdapterEndpoints) -> bool {
    // Only the uploaded image goes to OCR. Do not forward imageUrl/document
    // parameters which could ask the adapter to fetch an external document.
    if !request.input.as_object().is_some_and(|image| {
        image.len() == 1 && image.get("imageBase64").is_some_and(|v| v.is_string())
    }) {
        return false;
    }
    let base = endpoints.resolve_base_url(LocalAdapterKind::Ocr, None);
    if normalize_isolated_http_loopback_origin(&base).is_err() {
        return false;
    }
    // Pin the validated endpoint so dispatch cannot re-read a different URL.
    request.adapter_endpoint = Some(base);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_locally_backed_ollama_tags_with_matching_capabilities_are_eligible() {
        assert!(safe_tag("library/qwen2.5:1.5b"));
        assert!(safe_tag("gpt-oss:20b"));
        assert!(!safe_tag("gpt-oss:120b-cloud"));
        let relay = json!({"name":"custom:latest","remote_host":"example.org"});
        assert!(!visible_tag(&headers(), &relay));
        assert!(visible_tag(&HeaderMap::new(), &relay));
        for name in [
            "x:cloud",
            "x-Cloud",
            "../model",
            "qwen-plus",
            "http://server",
        ] {
            assert!(!safe_tag(name));
        }
        let mut info = json!({"details":{"format":"gguf"}, "capabilities":["embedding"]});
        assert!(local_weights(&info, "embedding.encode"));
        assert!(!local_weights(&info, "text.generate"));
        info["remote_host"] = json!("https://example.org");
        assert!(!local_weights(&info, "embedding.encode"));
        let injected: CapabilityInvokePayload = serde_json::from_value(json!({
            "capability":"embedding.encode", "trialOllamaModel":"untrusted"
        }))
        .unwrap();
        assert!(injected.trial_ollama_model.is_none());
    }

    fn headers() -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(HEADER, "1".parse().unwrap());
        headers
    }

    fn request(capability: &str, model: &str) -> CapabilityInvokePayload {
        serde_json::from_value(json!({
            "capability": capability, "preferredModelId": model,
            "executionMode": "local-only", "cloudAuthorized": false,
            "input": { "text": "test" },
        }))
        .unwrap()
    }

    #[test]
    fn trial_guards_status_and_inference_without_changing_regular_requests() {
        let remote = Ok("http://192.0.2.5:11434".to_owned());
        let mut text = request("text.generate", "qwen3.5:4b");
        assert!(rejection(&HeaderMap::new(), &remote, None).is_none());
        assert!(rejection(&HeaderMap::new(), &remote, Some(&mut text)).is_none());
        assert_eq!(
            rejection(&headers(), &remote, None).unwrap().status(),
            StatusCode::FORBIDDEN
        );
        assert!(rejection(&headers(), &remote, Some(&mut text)).is_some());
        assert!(rejection(&headers(), &Err("ISOLATED_OLLAMA_NOT_ALLOWLISTED"), None).is_some());
        let local = Ok("http://127.0.0.1:11434".to_owned());
        assert!(rejection(&headers(), &local, None).is_none());
        assert!(rejection(&headers(), &local, Some(&mut text)).is_none());
        let mut embed = request("embedding.encode", "qwen3-embedding:0.6b");
        assert!(rejection(&headers(), &local, Some(&mut embed)).is_none());
    }

    #[test]
    fn trial_rejects_model_substitution_and_caller_routing() {
        let local = Ok("http://localhost:11434".to_owned());
        let text = request("text.generate", "qwen3.5:4b");
        for mut unsafe_request in [
            request("text.structure", "qwen3.5:4b"),
            request("text.generate", "unknown:cloud"),
            CapabilityInvokePayload {
                execution_mode: "auto".into(),
                ..text.clone()
            },
            CapabilityInvokePayload {
                cloud_authorized: true,
                ..text.clone()
            },
            CapabilityInvokePayload {
                cloud_endpoint: Some("http://localhost:1001".into()),
                ..text.clone()
            },
            CapabilityInvokePayload {
                adapter_endpoint: Some("http://localhost:1002".into()),
                ..text.clone()
            },
            CapabilityInvokePayload {
                input: json!({"adapterEndpoint": "http://localhost:1003"}),
                ..text
            },
        ] {
            assert!(rejection(&headers(), &local, Some(&mut unsafe_request)).is_some());
        }
    }

    #[test]
    fn ocr_pins_the_checked_adapter_and_never_uses_a_remote_image() {
        let mut ocr = request("document.ocr", "pp-ocrv5-mobile");
        ocr.input = json!({"imageBase64": "dGVzdA=="});
        let mut endpoints = LocalAdapterEndpoints {
            ocr_url: Some("http://192.0.2.5:18102".into()),
            ..LocalAdapterEndpoints::default()
        };
        assert!(!prepare_ocr(&mut ocr, &endpoints));
        endpoints.ocr_url = Some("http://[::1]:18102/".into());
        ocr.input["imageUrl"] = json!("https://example.invalid/a.png");
        assert!(!prepare_ocr(&mut ocr, &endpoints));
        ocr.input.as_object_mut().unwrap().remove("imageUrl");
        assert!(prepare_ocr(&mut ocr, &endpoints));
        assert_eq!(ocr.adapter_endpoint.as_deref(), Some("http://[::1]:18102"));
    }
}
