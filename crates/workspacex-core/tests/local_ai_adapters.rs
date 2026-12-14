use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use axum::http::{header, HeaderMap, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use workspacex_core::memory_manager::MemoryManager;
use workspacex_core::native_adapters::{LocalAdapterEndpoints, LocalAdapterKind};
use workspacex_core::runtime_v2::{invoke_capability, CapabilityInvokePayload};
use workspacex_core::{start_gateway, CoreConfig};

async fn allocate_closed_loopback_url() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    format!("http://127.0.0.1:{port}")
}

#[tokio::test]
async fn all_four_local_ai_adapters_execute_real_http_requests_with_provenance() {
    // 1. Mock Local ASR server (Qwen3-ASR / sherpa-onnx)
    let asr_hits = Arc::new(AtomicUsize::new(0));
    let asr_hits_c = asr_hits.clone();
    let asr_router = Router::new().route(
        "/v1/audio/transcriptions",
        post(move |headers: HeaderMap, Json(body): Json<Value>| {
            let hits = asr_hits_c.clone();
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                let trace = headers
                    .get("x-trace-id")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                let model = body
                    .get("model")
                    .and_then(|v| v.as_str())
                    .unwrap_or("unknown");
                Json(json!({
                    "text": format!("transcribed by {model} (trace={trace})"),
                    "language": "zh",
                    "segments": [{ "start": 0.0, "end": 1.2, "text": "hello workspacex" }]
                }))
            }
        }),
    );
    let asr_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let asr_url = format!("http://127.0.0.1:{}", asr_listener.local_addr().unwrap().port());
    let asr_task = tokio::spawn(async move {
        let _ = axum::serve(asr_listener, asr_router).await;
    });

    // 2. Mock Local OCR server (PP-OCRv5 / ONNX Runtime)
    let ocr_hits = Arc::new(AtomicUsize::new(0));
    let ocr_hits_c = ocr_hits.clone();
    let ocr_router = Router::new().route(
        "/v1/ocr",
        post(move |Json(body): Json<Value>| {
            let hits = ocr_hits_c.clone();
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                let model = body
                    .get("model")
                    .and_then(|v| v.as_str())
                    .unwrap_or("unknown");
                Json(json!({
                    "blocks": [
                        { "text": format!("OCR line 1 ({model})"), "confidence": 0.99 },
                        { "text": "OCR line 2", "confidence": 0.97 }
                    ]
                }))
            }
        }),
    );
    let ocr_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ocr_url = format!("http://127.0.0.1:{}", ocr_listener.local_addr().unwrap().port());
    let ocr_task = tokio::spawn(async move {
        let _ = axum::serve(ocr_listener, ocr_router).await;
    });

    // 3. Mock Local Image Generation server (FLUX.2 Klein 4B)
    let img_hits = Arc::new(AtomicUsize::new(0));
    let img_hits_c = img_hits.clone();
    let img_router = Router::new().route(
        "/v1/images/generations",
        post(move |Json(body): Json<Value>| {
            let hits = img_hits_c.clone();
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                let prompt = body.get("prompt").and_then(|v| v.as_str()).unwrap_or("");
                Json(json!({
                    "data": [{ "b64_json": format!("PNG_BYTES_FOR:{prompt}") }]
                }))
            }
        }),
    );
    let img_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let img_url = format!("http://127.0.0.1:{}", img_listener.local_addr().unwrap().port());
    let img_task = tokio::spawn(async move {
        let _ = axum::serve(img_listener, img_router).await;
    });

    // 4. Mock Local TTS server (Qwen3-TTS / sherpa-onnx — returns raw audio/wav bytes)
    let tts_hits = Arc::new(AtomicUsize::new(0));
    let tts_hits_c = tts_hits.clone();
    let tts_router = Router::new().route(
        "/v1/audio/speech",
        post(move |Json(_body): Json<Value>| {
            let hits = tts_hits_c.clone();
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                (
                    StatusCode::OK,
                    [(header::CONTENT_TYPE, "audio/wav")],
                    b"RIFF\x24\x00\x00\x00WAVEfmt ".to_vec(),
                )
            }
        }),
    );
    let tts_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let tts_url = format!("http://127.0.0.1:{}", tts_listener.local_addr().unwrap().port());
    let tts_task = tokio::spawn(async move {
        let _ = axum::serve(tts_listener, tts_router).await;
    });

    let policy_path = std::env::temp_dir().join(format!(
        "wsx-local-ai-adapters-policy-{}.json",
        uuid::Uuid::new_v4().simple()
    ));
    let models_dir = std::env::temp_dir().join(format!(
        "wsx-local-ai-adapters-models-{}",
        uuid::Uuid::new_v4().simple()
    ));
    let gw = start_gateway(CoreConfig {
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(policy_path.clone()),
        models_dir: Some(models_dir.clone()),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway should start");
    let client = reqwest::Client::new();

    // --- Test 1: ASR (audio.transcribe) ---
    let asr_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "audio.transcribe",
            "executionMode": "local-only",
            "adapterEndpoint": asr_url,
            "traceId": "trace-asr-01",
            "input": { "audioBase64": "UklGRg==", "language": "zh" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(asr_res["ok"], true, "ASR failed: {asr_res}");
    assert_eq!(
        asr_res["output"]["text"],
        "transcribed by qwen3-asr:0.6b (trace=trace-asr-01)"
    );
    assert_eq!(asr_res["provenance"]["simulated"], false);
    assert_eq!(asr_res["provenance"]["actualTarget"], "local");
    assert_eq!(asr_res["provenance"]["backend"], "sherpa-onnx-asr");
    assert_eq!(asr_res["provenance"]["modelId"], "qwen3-asr:0.6b");
    assert!(asr_res["latencyMs"].is_u64());
    assert_eq!(asr_hits.load(Ordering::SeqCst), 1);

    // --- Test 2: OCR (vision.ocr alias -> pp-ocrv5-mobile) ---
    let ocr_res: Value = client
        .post(format!("{}/v1/capabilities/invoke", gw.url))
        .json(&json!({
            "capability": "vision.ocr",
            "executionMode": "local-only",
            "adapterEndpoint": ocr_url,
            "input": { "imageBase64": "iVBORw0KGgo=" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(ocr_res["ok"], true, "OCR failed: {ocr_res}");
    assert_eq!(
        ocr_res["output"]["text"],
        "OCR line 1 (pp-ocrv5-mobile)\nOCR line 2"
    );
    assert_eq!(ocr_res["provenance"]["simulated"], false);
    assert_eq!(ocr_res["provenance"]["actualTarget"], "local");
    assert_eq!(ocr_res["provenance"]["backend"], "ort-pp-ocrv5");
    assert_eq!(ocr_res["provenance"]["modelId"], "pp-ocrv5-mobile");
    assert!(ocr_res["latencyMs"].is_u64());
    assert_eq!(ocr_hits.load(Ordering::SeqCst), 1);

    // --- Test 3: Image Generation (image.generate -> FLUX.2 Klein 4B with exclusive GPU) ---
    // Use an explicit `standard-16gb` MemoryManager (9500 MB budget) so this test is
    // 100% deterministic even on 14 GB CI runners where host-detected tier is `lite-8gb` (4500 MB).
    let standard_memory = MemoryManager::for_tier("standard-16gb");
    let img_payload: CapabilityInvokePayload = serde_json::from_value(json!({
        "capability": "image.generate",
        "executionMode": "local-only",
        "adapterEndpoint": img_url,
        "input": { "prompt": "minimalist whiteboard architecture diagram", "width": 1024, "height": 1024 }
    }))
    .unwrap();
    let img_res = invoke_capability(
        &client,
        "http://127.0.0.1:11434",
        &standard_memory,
        &CoreConfig::default(),
        img_payload,
    )
    .await;
    assert_eq!(img_res["ok"], true, "Image gen failed: {img_res}");
    assert_eq!(
        img_res["output"]["images"][0],
        "PNG_BYTES_FOR:minimalist whiteboard architecture diagram"
    );
    assert_eq!(img_res["provenance"]["simulated"], false);
    assert_eq!(img_res["provenance"]["actualTarget"], "local");
    assert_eq!(img_res["provenance"]["backend"], "flux2-local-http");
    assert_eq!(img_res["provenance"]["modelId"], "flux-2-klein-4b");
    assert_eq!(img_res["memory"]["releasedAfterRun"], true);
    assert!(img_res["latencyMs"].is_u64());
    assert_eq!(img_hits.load(Ordering::SeqCst), 1);

    // On `lite-8gb` (4500 MB budget), FLUX.2 Klein 4B (5200 MB) must fail closed with
    // MEMORY_BUDGET_EXCEEDED before making any HTTP call.
    let lite_memory = MemoryManager::for_tier("lite-8gb");
    let lite_img_payload: CapabilityInvokePayload = serde_json::from_value(json!({
        "capability": "image.generate",
        "executionMode": "local-only",
        "adapterEndpoint": img_url,
        "input": { "prompt": "should exceed lite-8gb budget" }
    }))
    .unwrap();
    let lite_img_res = invoke_capability(
        &client,
        "http://127.0.0.1:11434",
        &lite_memory,
        &CoreConfig::default(),
        lite_img_payload,
    )
    .await;
    assert_eq!(lite_img_res["ok"], false);
    assert_eq!(lite_img_res["errorCode"], "MEMORY_BUDGET_EXCEEDED");
    assert_eq!(img_hits.load(Ordering::SeqCst), 1);

    // --- Test 4: TTS (audio.tts alias -> qwen3-tts:0.6b, raw audio/wav bytes) ---
    let tts_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "audio.tts",
            "executionMode": "local-only",
            "adapterEndpoint": tts_url,
            "input": { "text": "WorkspaceX local voice synthesis", "voice": "zh-female-1" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(tts_res["ok"], true, "TTS failed: {tts_res}");
    assert_eq!(tts_res["output"]["mimeType"], "audio/wav");
    assert_eq!(tts_res["output"]["bytes"], 16);
    assert!(!tts_res["output"]["audioBase64"].as_str().unwrap().is_empty());
    assert_eq!(tts_res["provenance"]["simulated"], false);
    assert_eq!(tts_res["provenance"]["actualTarget"], "local");
    assert_eq!(tts_res["provenance"]["backend"], "sherpa-onnx-tts");
    assert_eq!(tts_res["provenance"]["modelId"], "qwen3-tts:0.6b");
    assert!(tts_res["latencyMs"].is_u64());
    assert_eq!(tts_hits.load(Ordering::SeqCst), 1);

    gw.shutdown().await;
    asr_task.abort();
    ocr_task.abort();
    img_task.abort();
    tts_task.abort();
    let _ = std::fs::remove_file(&policy_path);
    let _ = std::fs::remove_dir_all(&models_dir);
}

#[tokio::test]
async fn flux2_image_generation_evicts_warm_llm_and_releases_gpu_after_run() {
    let img_router = Router::new().route(
        "/v1/images/generations",
        post(|| async {
            Json(json!({
                "images": ["base64-rendered-frame"]
            }))
        }),
    );
    let img_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let img_url = format!("http://127.0.0.1:{}", img_listener.local_addr().unwrap().port());
    let img_task = tokio::spawn(async move {
        let _ = axum::serve(img_listener, img_router).await;
    });

    let memory = MemoryManager::for_tier("standard-16gb");
    let warm = memory.acquire("qwen3.5:4b", 3800, "keep-warm");
    assert!(warm.granted);
    assert_eq!(memory.snapshot().allocated_mb, 3800);

    let client = reqwest::Client::new();
    let cfg = CoreConfig::default();
    let payload: CapabilityInvokePayload = serde_json::from_value(json!({
        "capability": "image.generate",
        "executionMode": "local-only",
        "adapterEndpoint": img_url,
        "input": { "prompt": "studio lighting prototype" }
    }))
    .unwrap();

    let res = invoke_capability(&client, "http://127.0.0.1:11434", &memory, &cfg, payload).await;
    assert_eq!(res["ok"], true, "expected flux2 success: {res}");
    assert_eq!(res["provenance"]["simulated"], false);
    assert_eq!(res["memory"]["releasedAfterRun"], true);
    let evicted = res["memory"]["acquired"]["evictedModels"]
        .as_array()
        .expect("evictedModels should be an array");
    assert!(
        evicted.iter().any(|m| m.as_str() == Some("qwen3.5:4b")),
        "expected qwen3.5:4b to be evicted, got: {evicted:?}"
    );
    // GPU slot must be released after run so warm LLM can reload cleanly
    assert_eq!(memory.snapshot().allocated_mb, 0);

    img_task.abort();
}

#[tokio::test]
async fn offline_adapters_fail_closed_with_adapter_unavailable_and_support_authorized_hybrid_fallback()
{
    let offline_url = allocate_closed_loopback_url().await;

    // Mock cloud server to verify local-only never leaks and hybrid-ai + cloudAuthorized falls back
    let cloud_hits = Arc::new(AtomicUsize::new(0));
    let cloud_hits_c = cloud_hits.clone();
    let cloud_router = Router::new().route(
        "/v1/chat/completions",
        post(move |_body: Json<Value>| {
            let hits = cloud_hits_c.clone();
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                Json(json!({
                    "model": "gpt-4o-mini",
                    "choices": [{
                        "message": { "role": "assistant", "content": "cloud-fallback-result" }
                    }]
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
        let _ = axum::serve(cloud_listener, cloud_router).await;
    });

    let memory = MemoryManager::for_tier("standard-16gb");
    let client = reqwest::Client::new();
    let cfg = CoreConfig {
        cloud_base_url: Some(cloud_url),
        ..CoreConfig::default()
    };

    // All 4 capabilities fail closed with ADAPTER_UNAVAILABLE in local-only mode
    for cap in ["audio.transcribe", "vision.ocr", "image.generate", "audio.tts"] {
        let payload: CapabilityInvokePayload = serde_json::from_value(json!({
            "capability": cap,
            "executionMode": "local-only",
            "cloudAuthorized": false,
            "adapterEndpoint": offline_url,
            "input": { "prompt": "offline check", "text": "offline check" }
        }))
        .unwrap();
        let res = invoke_capability(&client, "http://127.0.0.1:11434", &memory, &cfg, payload).await;
        assert_eq!(res["ok"], false, "capability {cap} must fail when offline");
        assert_eq!(
            res["errorCode"], "ADAPTER_UNAVAILABLE",
            "capability {cap} must return ADAPTER_UNAVAILABLE, got: {res}"
        );
        assert_eq!(res["provenance"]["simulated"], false);
        assert_eq!(res["provenance"]["actualTarget"], "local");
        assert_eq!(res["provenance"]["fallbackTriggered"], false);
        assert!(res.get("output").is_none(), "offline error must not return stub output");
    }
    // Flux2 must have released its GPU slot even after offline failure
    assert!(
        !memory
            .snapshot()
            .loaded_models
            .iter()
            .any(|m| m.model_id == "flux-2-klein-4b"),
        "flux-2-klein-4b must be unloaded even on adapter failure"
    );
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // local-only with cloudAuthorized=true still blocks cloud egress
    let blocked_payload: CapabilityInvokePayload = serde_json::from_value(json!({
        "capability": "vision.ocr",
        "executionMode": "local-only",
        "cloudAuthorized": true,
        "adapterEndpoint": offline_url,
        "input": { "imageBase64": "abc" }
    }))
    .unwrap();
    let blocked = invoke_capability(
        &client,
        "http://127.0.0.1:11434",
        &memory,
        &cfg,
        blocked_payload,
    )
    .await;
    assert_eq!(blocked["ok"], false);
    assert_eq!(blocked["errorCode"], "LOCAL_ONLY_CLOUD_BLOCKED");
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // hybrid-ai with cloudAuthorized=false denies fallback
    let hybrid_denied_payload: CapabilityInvokePayload = serde_json::from_value(json!({
        "capability": "audio.transcribe",
        "executionMode": "hybrid-ai",
        "cloudAuthorized": false,
        "adapterEndpoint": offline_url,
        "input": { "audioBase64": "abc" }
    }))
    .unwrap();
    let hybrid_denied = invoke_capability(
        &client,
        "http://127.0.0.1:11434",
        &memory,
        &cfg,
        hybrid_denied_payload,
    )
    .await;
    assert_eq!(hybrid_denied["ok"], false);
    assert_eq!(hybrid_denied["errorCode"], "CLOUD_AUTHORIZATION_REQUIRED");
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // hybrid-ai with cloudAuthorized=true falls back cleanly to authorized cloud endpoint
    let hybrid_ok_payload: CapabilityInvokePayload = serde_json::from_value(json!({
        "capability": "audio.transcribe",
        "executionMode": "hybrid-ai",
        "cloudAuthorized": true,
        "adapterEndpoint": offline_url,
        "input": { "prompt": "transcribe fallback" }
    }))
    .unwrap();
    let hybrid_ok = invoke_capability(
        &client,
        "http://127.0.0.1:11434",
        &memory,
        &cfg,
        hybrid_ok_payload,
    )
    .await;
    assert_eq!(hybrid_ok["ok"], true, "authorized hybrid fallback failed: {hybrid_ok}");
    assert_eq!(hybrid_ok["provenance"]["actualTarget"], "cloud");
    assert_eq!(hybrid_ok["provenance"]["fallbackTriggered"], true);
    assert_eq!(hybrid_ok["provenance"]["simulated"], false);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 1);

    cloud_task.abort();
}

#[test]
fn adapter_endpoint_resolution_respects_override_config_and_loopback_defaults() {
    let endpoints = LocalAdapterEndpoints {
        asr_url: Some("http://127.0.0.1:19101/".to_string()),
        ocr_url: None,
        image_url: Some("http://127.0.0.1:19103".to_string()),
        tts_url: None,
    };

    // Request override wins over configured endpoint
    assert_eq!(
        endpoints.resolve_base_url(LocalAdapterKind::Asr, Some("http://127.0.0.1:29999/")),
        "http://127.0.0.1:29999"
    );
    // Configured endpoint wins over loopback default
    assert_eq!(
        endpoints.resolve_base_url(LocalAdapterKind::Asr, None),
        "http://127.0.0.1:19101"
    );
    assert_eq!(
        endpoints.resolve_base_url(LocalAdapterKind::Image, None),
        "http://127.0.0.1:19103"
    );
    // Unconfigured falls back to sensible loopback default (unless env var is set)
    if std::env::var(LocalAdapterKind::Ocr.env_var()).is_err() {
        assert_eq!(
            endpoints.resolve_base_url(LocalAdapterKind::Ocr, None),
            "http://127.0.0.1:18102"
        );
    }
    if std::env::var(LocalAdapterKind::Tts.env_var()).is_err() {
        assert_eq!(
            endpoints.resolve_base_url(LocalAdapterKind::Tts, None),
            "http://127.0.0.1:18104"
        );
    }
}
