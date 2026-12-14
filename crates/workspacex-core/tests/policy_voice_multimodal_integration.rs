use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;
use workspacex_core::policy::current_yyyy_mm;
use workspacex_core::voice::wrap_pcm16_16k_mono;
use workspacex_core::{start_gateway, CoreConfig};

fn temp_test_dir(prefix: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("{prefix}-{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[tokio::test]
async fn policy_persists_across_restart_masks_byok_and_supports_all_4_presets_and_6_slots() {
    let base_dir = temp_test_dir("wsx-policy-gw");
    let policy_path = base_dir.join("model-routing.json");
    let models_dir = base_dir.join("models");

    let cfg1 = CoreConfig {
        policy_path: Some(policy_path.clone()),
        models_dir: Some(models_dir.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    };
    let gw1 = start_gateway(cfg1).await.expect("gateway 1 should start");
    let client = reqwest::Client::new();

    // 1. Default fresh install is local-only with all 6 slots + 3 cost tier definitions
    let initial: Value = client
        .get(format!("{}/v1/runtime/policy", gw1.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(initial["ok"], true);
    assert_eq!(initial["defaultMode"], "local-only");
    assert_eq!(initial["policy"]["preset"], "local-only");
    for slot in [
        "chat.fast",
        "chat.reasoning",
        "audio.asr",
        "embedding",
        "vision.ocr",
        "image.generate",
    ] {
        assert!(
            initial["policy"]["slots"][slot].is_object(),
            "missing slot {slot}"
        );
        assert_eq!(initial["policy"]["slots"][slot]["target"], "local");
        assert_eq!(initial["policy"]["slots"][slot]["costTier"], "free");
        assert_eq!(initial["policy"]["slots"][slot]["costBadge"], "本机免费");
    }
    assert_eq!(
        initial["policy"]["slots"]["vision.ocr"]["modelId"],
        "qwen3.5:4b"
    );
    assert_eq!(
        initial["policy"]["slots"]["image.generate"]["modelId"],
        "flux2-klein-4b"
    );

    // 2. Reject invalid local-only cloud fallback & negative budget
    let bad_local = client
        .post(format!("{}/v1/runtime/policy", gw1.url))
        .json(&json!({
            "preset": "local-only",
            "fallbackRules": { "onLocalUnavailable": "fallback-cloud" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_local.status(), StatusCode::BAD_REQUEST);

    let bad_budget = client
        .post(format!("{}/v1/runtime/policy", gw1.url))
        .json(&json!({
            "budget": { "limitTokens": -100 }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_budget.status(), StatusCode::BAD_REQUEST);

    // 3. Switch to hybrid-cn (verifies standard cost tier badge)
    let cn_resp: Value = client
        .post(format!("{}/v1/runtime/policy", gw1.url))
        .json(&json!({ "preset": "hybrid-cn" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(cn_resp["ok"], true);
    assert_eq!(cn_resp["defaultMode"], "hybrid-ai");
    assert_eq!(cn_resp["policy"]["preset"], "hybrid-cn");
    assert_eq!(
        cn_resp["policy"]["slots"]["chat.reasoning"]["costTier"],
        "standard"
    );
    assert_eq!(
        cn_resp["policy"]["slots"]["chat.reasoning"]["costBadge"],
        "标准计费 1x-2x"
    );
    assert_eq!(
        cn_resp["policy"]["slots"]["image.generate"]["modelId"],
        "wanx2.1-t2i-turbo"
    );

    // 4. Switch to hybrid-flagship + BYOK key + budget + privacyLock
    let flagship_resp: Value = client
        .post(format!("{}/v1/runtime/policy", gw1.url))
        .json(&json!({
            "preset": "hybrid-flagship",
            "byok": {
                "enabled": true,
                "provider": "anthropic",
                "endpoint": "https://api.anthropic.com",
                "model": "claude-sonnet-4",
                "apiKey": "sk-byok-super-secret-9876"
            },
            "budget": {
                "limitTokens": 50000,
                "autoDowngradeToLocal": true
            },
            "privacyLock": {
                "lockLocalAttachments": true,
                "blockCloudForSensitiveDocs": true
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(flagship_resp["ok"], true);
    assert_eq!(flagship_resp["cloudEndpointConfigured"], true);
    assert_eq!(flagship_resp["cloudApiKeyConfigured"], true);
    assert_eq!(
        flagship_resp["policy"]["slots"]["chat.reasoning"]["costTier"],
        "flagship"
    );
    assert_eq!(
        flagship_resp["policy"]["slots"]["chat.reasoning"]["costBadge"],
        "旗舰计费 8x-15x"
    );
    assert_eq!(flagship_resp["policy"]["byok"]["apiKeyConfigured"], true);
    assert_eq!(
        flagship_resp["policy"]["byok"]["apiKeyMasked"],
        "sk-****9876"
    );
    assert!(!flagship_resp
        .to_string()
        .contains("sk-byok-super-secret-9876"));

    // 5. Partial update (custom slot override without passing apiKey preserves existing key!)
    let custom_resp: Value = client
        .post(format!("{}/v1/runtime/policy", gw1.url))
        .json(&json!({
            "preset": "custom",
            "slots": {
                "vision.ocr": {
                    "target": "local",
                    "modelId": "pp-ocrv5-mobile",
                    "costTier": "free"
                }
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(custom_resp["policy"]["preset"], "custom");
    assert_eq!(
        custom_resp["policy"]["slots"]["vision.ocr"]["modelId"],
        "pp-ocrv5-mobile"
    );
    assert_eq!(custom_resp["policy"]["byok"]["apiKeyConfigured"], true);
    assert!(!custom_resp
        .to_string()
        .contains("sk-byok-super-secret-9876"));

    gw1.shutdown().await;

    // 6. Restart gateway pointing to same policy_path and verify persistence + non-leakage
    assert!(policy_path.is_file(), "model-routing.json must exist on disk");
    let gw2 = start_gateway(CoreConfig {
        policy_path: Some(policy_path.clone()),
        models_dir: Some(models_dir),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway 2 should start");

    let reloaded: Value = client
        .get(format!("{}/v1/runtime/policy", gw2.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(reloaded["policy"]["preset"], "custom");
    assert_eq!(reloaded["policy"]["budget"]["limitTokens"], 50000);
    assert_eq!(reloaded["policy"]["byok"]["apiKeyConfigured"], true);
    assert_eq!(reloaded["policy"]["byok"]["apiKeyMasked"], "sk-****9876");
    assert_eq!(
        reloaded["policy"]["slots"]["vision.ocr"]["modelId"],
        "pp-ocrv5-mobile"
    );
    assert!(!reloaded.to_string().contains("sk-byok-super-secret-9876"));

    // 7. Clear API key explicitly
    let cleared: Value = client
        .post(format!("{}/v1/runtime/policy", gw2.url))
        .json(&json!({
            "byok": { "clearApiKey": true }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(cleared["policy"]["byok"]["apiKeyConfigured"], false);
    assert!(cleared["policy"]["byok"]["apiKeyMasked"].is_null());

    gw2.shutdown().await;
    let _ = fs::remove_dir_all(&base_dir);
}

#[tokio::test]
async fn runtime_links_byok_anthropic_openai_privacy_lock_and_budget_auto_downgrade() {
    let base_dir = temp_test_dir("wsx-runtime-policy");
    let policy_path = base_dir.join("model-routing.json");
    let models_dir = base_dir.join("models");

    // 1. Mock local Ollama server
    let local_hits = Arc::new(AtomicUsize::new(0));
    let local_hits_gen = local_hits.clone();
    let local_hits_chat = local_hits.clone();
    let ollama_router = Router::new()
        .route(
            "/api/generate",
            post(move |Json(body): Json<Value>| {
                let c = local_hits_gen.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    let prompt = body.get("prompt").and_then(|v| v.as_str()).unwrap_or("");
                    Json(json!({
                        "response": format!("<think>hidden chain</think>local-gen:{prompt}")
                    }))
                }
            }),
        )
        .route(
            "/api/chat",
            post(move |Json(body): Json<Value>| {
                let c = local_hits_chat.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    assert_eq!(body["think"], false);
                    Json(json!({
                        "model": body["model"].as_str().unwrap_or("qwen3.5:4b"),
                        "message": {
                            "role": "assistant",
                            "content": "<think>reasoning</think>本地安全回答"
                        }
                    }))
                }
            }),
        );
    let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!("http://127.0.0.1:{}", ollama_listener.local_addr().unwrap().port());
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_router).await;
    });

    // 2. Mock Cloud Server supporting BOTH Anthropic `/v1/messages` AND OpenAI `/v1/chat/completions`
    let anthropic_hits = Arc::new(AtomicUsize::new(0));
    let openai_hits = Arc::new(AtomicUsize::new(0));
    let ant_c = anthropic_hits.clone();
    let oai_c = openai_hits.clone();

    let cloud_router = Router::new()
        .route(
            "/v1/messages",
            post(move |headers: HeaderMap, Json(body): Json<Value>| {
                let c = ant_c.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    assert_eq!(
                        headers.get("x-api-key").and_then(|v| v.to_str().ok()),
                        Some("sk-ant-byok-7788")
                    );
                    assert_eq!(
                        headers.get("anthropic-version").and_then(|v| v.to_str().ok()),
                        Some("2023-06-01")
                    );
                    Json(json!({
                        "model": body["model"].as_str().unwrap_or("claude-sonnet-4"),
                        "content": [{ "type": "text", "text": "anthropic-flagship-ok" }],
                        "usage": { "input_tokens": 60, "output_tokens": 90 }
                    }))
                }
            }),
        )
        .route(
            "/v1/chat/completions",
            post(move |headers: HeaderMap, Json(body): Json<Value>| {
                let c = oai_c.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    assert_eq!(
                        headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()),
                        Some("Bearer sk-oai-byok-5566")
                    );
                    Json(json!({
                        "model": body["model"].as_str().unwrap_or("qwen-max"),
                        "choices": [{
                            "message": { "role": "assistant", "content": "openai-compat-ok" }
                        }],
                        "usage": { "total_tokens": 42 }
                    }))
                }
            }),
        );
    let cloud_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let cloud_url = format!("http://127.0.0.1:{}", cloud_listener.local_addr().unwrap().port());
    let cloud_task = tokio::spawn(async move {
        let _ = axum::serve(cloud_listener, cloud_router).await;
    });

    // Seed stale-month policy to verify automatic monthly rollover reset on gateway startup!
    fs::write(
        &policy_path,
        serde_json::to_string_pretty(&json!({
            "version": 1,
            "preset": "hybrid-flagship",
            "slots": {
                "chat.fast": { "target": "local", "modelId": "qwen3.5:4b", "costTier": "free", "costBadge": "本机免费", "fallbackToLocal": true, "fallbackToCloud": true },
                "chat.reasoning": { "target": "cloud", "modelId": "claude-sonnet-4", "costTier": "flagship", "costBadge": "旗舰计费 8x-15x", "fallbackToLocal": true, "fallbackToCloud": false },
                "audio.asr": { "target": "local", "modelId": "sensevoice-small-int8", "costTier": "free", "costBadge": "本机免费", "fallbackToLocal": true, "fallbackToCloud": false },
                "embedding": { "target": "local", "modelId": "qwen3-embedding:0.6b", "costTier": "free", "costBadge": "本机免费", "fallbackToLocal": true, "fallbackToCloud": false },
                "vision.ocr": { "target": "cloud", "modelId": "gpt-4o", "costTier": "flagship", "costBadge": "旗舰计费 8x-15x", "fallbackToLocal": true, "fallbackToCloud": false },
                "image.generate": { "target": "cloud", "modelId": "gpt-image-1", "costTier": "flagship", "costBadge": "旗舰计费 8x-15x", "fallbackToLocal": true, "fallbackToCloud": false }
            },
            "byok": {
                "enabled": true,
                "provider": "anthropic",
                "endpoint": cloud_url,
                "model": "claude-sonnet-4",
                "apiKey": "sk-ant-byok-7788"
            },
            "budget": {
                "limitTokens": 100,
                "usedTokens": 99999,
                "resetMonth": "2020-01",
                "autoDowngradeToLocal": true
            },
            "privacyLock": {
                "lockLocalAttachments": true,
                "blockCloudForSensitiveDocs": true
            },
            "fallbackRules": {
                "onLocalUnavailable": "fallback-cloud",
                "onCloudUnavailable": "fallback-local",
                "requireCloudAuthorization": true
            }
        }))
        .unwrap(),
    )
    .unwrap();

    let gw = start_gateway(CoreConfig {
        ollama_base_url: Some(ollama_url),
        policy_path: Some(policy_path.clone()),
        models_dir: Some(models_dir),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway should start");
    let client = reqwest::Client::new();

    // Verify monthly rollover reset usedTokens from 99999 -> 0 on startup
    let rolled: Value = client
        .get(format!("{}/v1/runtime/policy", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(rolled["policy"]["budget"]["usedTokens"], 0);
    assert_eq!(rolled["policy"]["budget"]["resetMonth"], current_yyyy_mm());

    // 1. First call to chat.reasoning (omitting executionMode) routes to Anthropic BYOK and records 150 tokens (> limit 100)
    let r1: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "input": { "prompt": "analyze architecture" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(r1["ok"], true, "anthropic call failed: {r1}");
    assert_eq!(r1["output"]["text"], "anthropic-flagship-ok");
    assert_eq!(r1["provenance"]["actualTarget"], "cloud");
    assert_eq!(r1["provenance"]["backend"], "cloud-anthropic");
    assert_eq!(r1["provenance"]["policyPreset"], "hybrid-flagship");
    assert_eq!(r1["provenance"]["slotId"], "chat.reasoning");
    assert_eq!(r1["provenance"]["costTier"], "flagship");
    assert_eq!(r1["provenance"]["budgetDowngraded"], false);
    assert_eq!(anthropic_hits.load(Ordering::SeqCst), 1);

    // 2. Budget is now 150 >= 100 -> next chat.reasoning call auto-downgrades to local Ollama & strips <think>
    let r2: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "input": { "prompt": "budget exceeded" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(r2["ok"], true);
    assert_eq!(r2["output"]["text"], "local-gen:budget exceeded");
    assert_eq!(r2["provenance"]["actualTarget"], "local");
    assert_eq!(r2["provenance"]["budgetDowngraded"], true);
    assert_eq!(r2["provenance"]["costTier"], "free");
    assert_eq!(anthropic_hits.load(Ordering::SeqCst), 1);

    // 3. /_core/models/chat also respects budget downgrade & strips <think> blocks
    let chat_downgraded: Value = client
        .post(format!("{}/_core/models/chat", gw.url))
        .json(&json!({
            "reasoning": true,
            "messages": [{ "role": "user", "content": "hi" }]
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(chat_downgraded["ok"], true);
    assert_eq!(chat_downgraded["reply"], "本地安全回答");
    assert_eq!(chat_downgraded["target"], "local");
    assert_eq!(chat_downgraded["budgetDowngraded"], true);
    assert_eq!(anthropic_hits.load(Ordering::SeqCst), 1);

    // 4. Switch to hybrid-cn with OpenAI-compat BYOK & higher budget, then verify Privacy Lock blocks cloud egress
    let _: Value = client
        .post(format!("{}/v1/runtime/policy", gw.url))
        .json(&json!({
            "preset": "hybrid-cn",
            "byok": {
                "enabled": true,
                "provider": "qwen",
                "endpoint": cloud_url,
                "model": "qwen-max",
                "apiKey": "sk-oai-byok-5566"
            },
            "budget": { "limitTokens": 100000 }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    // Local attachment forces local execution even on cloud slot + explicit cloud-only!
    let priv_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "executionMode": "cloud-only",
            "cloudAuthorized": true,
            "hasLocalAttachment": true,
            "input": { "prompt": "confidential attachment" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(priv_res["ok"], true);
    assert_eq!(priv_res["output"]["text"], "local-gen:confidential attachment");
    assert_eq!(priv_res["provenance"]["actualTarget"], "local");
    assert_eq!(priv_res["provenance"]["privacyLocked"], true);
    assert_eq!(openai_hits.load(Ordering::SeqCst), 0);

    // Without local attachment, hybrid-cn chat.reasoning routes to OpenAI-compat BYOK
    let oai_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "input": { "prompt": "public reasoning" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(oai_res["ok"], true);
    assert_eq!(oai_res["output"]["text"], "openai-compat-ok");
    assert_eq!(oai_res["provenance"]["actualTarget"], "cloud");
    assert_eq!(oai_res["provenance"]["policyPreset"], "hybrid-cn");
    assert_eq!(openai_hits.load(Ordering::SeqCst), 1);

    gw.shutdown().await;
    ollama_task.abort();
    cloud_task.abort();
    let _ = fs::remove_dir_all(&base_dir);
}

#[tokio::test]
async fn voice_status_stt_sensevoice_and_tts_endpoints_work_end_to_end() {
    let base_dir = temp_test_dir("wsx-voice-test");
    let models_dir = base_dir.join("models");
    let policy_path = base_dir.join("model-routing.json");
    fs::create_dir_all(&models_dir).unwrap();

    // 1. Fresh gateway with empty models_dir -> TTS returns 503 QWEN_TTS_NOT_INSTALLED
    let gw_empty = start_gateway(CoreConfig {
        models_dir: Some(models_dir.clone()),
        policy_path: Some(policy_path.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();
    let client = reqwest::Client::new();

    let tts_missing = client
        .post(format!("{}/_core/audio/tts", gw_empty.url))
        .json(&json!({ "text": "你好世界" }))
        .send()
        .await
        .unwrap();
    assert_eq!(tts_missing.status(), StatusCode::SERVICE_UNAVAILABLE);
    let tts_missing_body: Value = tts_missing.json().await.unwrap();
    assert_eq!(tts_missing_body["code"], "QWEN_TTS_NOT_INSTALLED");
    gw_empty.shutdown().await;

    // 2. Unix mock sherpa-onnx-offline & speech runtimes inside models_dir (no global env mutation!)
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        let sv_dir = models_dir.join("sensevoice-small-int8");
        fs::create_dir_all(&sv_dir).unwrap();
        fs::write(sv_dir.join("model.int8.onnx"), b"mock-onnx").unwrap();
        fs::write(sv_dir.join("tokens.txt"), b"a 0\n").unwrap();
        let sv_bin = sv_dir.join("sherpa-onnx-offline");
        fs::write(
            &sv_bin,
            "#!/bin/sh\necho '{\"text\":\"<|zh|><|NEUTRAL|><|withitn|>离线 SenseVoice 识别结果\"}'\n",
        )
        .unwrap();
        let mut perms = fs::metadata(&sv_bin).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&sv_bin, perms).unwrap();

        let tts_dir = models_dir.join("qwen3-tts-q5-k");
        fs::create_dir_all(&tts_dir).unwrap();
        let gguf = fs::File::create(tts_dir.join("model.gguf")).unwrap();
        gguf.set_len(100 * 1024 * 1024).unwrap();
        let sample_wav = wrap_pcm16_16k_mono(&vec![0x02u8; 3200]);
        let template_wav = tts_dir.join("sample.wav");
        fs::write(&template_wav, &sample_wav).unwrap();
        let speech_bin = tts_dir.join("speech");
        fs::write(
            &speech_bin,
            format!(
                "#!/bin/sh\nout=\"\"\nwhile [ $# -gt 0 ]; do\n  if [ \"$1\" = \"-o\" ]; then out=\"$2\"; shift 2; continue; fi\n  shift\ndone\ncp \"{}\" \"$out\"\n",
                template_wav.display()
            ),
        )
        .unwrap();
        let mut tperms = fs::metadata(&speech_bin).unwrap().permissions();
        tperms.set_mode(0o755);
        fs::set_permissions(&speech_bin, tperms).unwrap();

        let gw_ready = start_gateway(CoreConfig {
            models_dir: Some(models_dir.clone()),
            policy_path: Some(policy_path),
            knowledge_db_path: Some(PathBuf::from(":memory:")),
            ..CoreConfig::default()
        })
        .await
        .unwrap();

        let vst: Value = client
            .get(format!("{}/_core/voice/status", gw_ready.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(vst["ok"], true);
        assert_eq!(vst["sttReady"], true);
        assert_eq!(vst["ttsReady"], true);
        assert_eq!(vst["sttEngine"], "sensevoice-small-int8");
        assert_eq!(vst["ttsEngine"], "qwen3-tts-q5-k");

        // Transcribe 16kHz PCM16 WAV via local SenseVoice pipeline (JSON base64)
        let input_wav = wrap_pcm16_16k_mono(&vec![0x10u8; 6400]);
        let b64 = base64::engine::general_purpose::STANDARD.encode(&input_wav);
        let stt_res: Value = client
            .post(format!("{}/_core/audio/transcribe", gw_ready.url))
            .json(&json!({
                "audio_base64": b64,
                "mime_type": "audio/wav",
                "language": "zh"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(stt_res["ok"], true, "STT failed: {stt_res}");
        assert_eq!(stt_res["engine"], "sensevoice-small-int8");
        assert_eq!(stt_res["text"], "离线 SenseVoice 识别结果");

        // Transcribe via multipart/form-data (`file` + `language`)
        let boundary = "----wsxTestBoundary987654";
        let mut multipart_body = Vec::new();
        multipart_body.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\nzh\r\n")
                .as_bytes(),
        );
        multipart_body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"recording.wav\"\r\nContent-Type: audio/wav\r\n\r\n"
            )
            .as_bytes(),
        );
        multipart_body.extend_from_slice(&input_wav);
        multipart_body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let mp_res: Value = client
            .post(format!("{}/_core/audio/transcribe", gw_ready.url))
            .header(
                header::CONTENT_TYPE,
                format!("multipart/form-data; boundary={boundary}"),
            )
            .body(multipart_body)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(mp_res["ok"], true, "multipart STT failed: {mp_res}");
        assert_eq!(mp_res["engine"], "sensevoice-small-int8");
        assert_eq!(mp_res["text"], "离线 SenseVoice 识别结果");

        // Synthesize TTS via local Qwen3-TTS pipeline (both `speaker` and `voice` alias)
        let tts_res: Value = client
            .post(format!("{}/_core/audio/tts", gw_ready.url))
            .json(&json!({ "text": "测试本地语音播报", "speaker": "vivian" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(tts_res["ok"], true, "TTS failed: {tts_res}");
        assert_eq!(tts_res["engine"], "qwen3-tts-q5-k");
        assert_eq!(tts_res["mimeType"], "audio/wav");
        assert!(!tts_res["audioBase64"].as_str().unwrap().is_empty());

        let tts_alias_res: Value = client
            .post(format!("{}/_core/audio/tts", gw_ready.url))
            .json(&json!({ "text": "测试 voice 字段别名", "voice": "dylan" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(tts_alias_res["ok"], true, "TTS voice alias failed: {tts_alias_res}");
        assert_eq!(tts_alias_res["engine"], "qwen3-tts-q5-k");

        gw_ready.shutdown().await;
    }

    let _ = fs::remove_dir_all(&base_dir);
}

#[tokio::test]
async fn multimodal_catalog_and_http_range_part_resumable_download() {
    let base_dir = temp_test_dir("wsx-multimodal-dl");
    let models_dir = base_dir.join("models");
    let policy_path = base_dir.join("model-routing.json");

    let payload_bytes: Vec<u8> = (0..16_384).map(|i| (i % 251) as u8).collect();
    let payload_arc = Arc::new(payload_bytes.clone());
    let range_requests = Arc::new(AtomicUsize::new(0));
    let attempts = Arc::new(AtomicUsize::new(0));

    let p_clone = payload_arc.clone();
    let r_clone = range_requests.clone();
    let a_clone = attempts.clone();

    let stt_archive_name: &'static str = {
        #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
        {
            "sherpa-onnx-v2.0.4-osx-arm64-static.tar.bz2"
        }
        #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
        {
            "sherpa-onnx-v2.0.4-osx-x64-static.tar.bz2"
        }
        #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
        {
            "sherpa-onnx-v2.0.4-win-x64-shared-MT-Release-no-tts.tar.bz2"
        }
        #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
        {
            "sherpa-onnx-v2.0.4-linux-x64-static.tar.bz2"
        }
    };
    let archive_stage = base_dir.join("archive_stage");
    let archive_bin_dir = archive_stage.join("sherpa-onnx-v2.0.4").join("bin");
    fs::create_dir_all(&archive_bin_dir).unwrap();
    let mock_sherpa_bin = archive_bin_dir.join(if cfg!(windows) {
        "sherpa-onnx-offline.exe"
    } else {
        "sherpa-onnx-offline"
    });
    fs::write(&mock_sherpa_bin, b"#!/bin/sh\necho ok\n").unwrap();
    let archive_file = base_dir.join(stt_archive_name);
    let tar_status = std::process::Command::new(if cfg!(windows) { "tar.exe" } else { "tar" })
        .args(["-cjf"])
        .arg(&archive_file)
        .arg("-C")
        .arg(&archive_stage)
        .arg("sherpa-onnx-v2.0.4")
        .status()
        .unwrap();
    assert!(tar_status.success(), "tar -cjf failed");
    let stt_archive_bytes = Arc::new(fs::read(&archive_file).unwrap());
    let stt_archive_route = format!("/k2-fsa/sherpa-onnx/releases/download/v2.0.4/{stt_archive_name}");
    let arch_clone = stt_archive_bytes.clone();

    let mock_hf = Router::new()
        .route(
            "/api/models/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/tree/main",
            get(|| async {
                Json(json!([
                    { "type": "file", "path": "model.int8.onnx", "size": 16384 },
                    { "type": "file", "path": "tokens.txt", "size": 8 }
                ]))
            }),
        )
        .route(
            "/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/model.int8.onnx",
            get(move |headers: HeaderMap| {
                let bytes = p_clone.clone();
                let range_counter = r_clone.clone();
                let att_counter = a_clone.clone();
                async move {
                    let att = att_counter.fetch_add(1, Ordering::SeqCst);
                    if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
                        if let Some(start_str) = range_val.strip_prefix("bytes=").and_then(|s| s.strip_suffix('-')) {
                            if let Ok(start) = start_str.parse::<usize>() {
                                range_counter.fetch_add(1, Ordering::SeqCst);
                                let slice = bytes[start.min(bytes.len())..].to_vec();
                                return (
                                    StatusCode::PARTIAL_CONTENT,
                                    [(
                                        header::CONTENT_RANGE,
                                        format!("bytes {}-{}/{}", start, bytes.len() - 1, bytes.len()),
                                    )],
                                    Body::from(slice),
                                )
                                    .into_response();
                            }
                        }
                    }

                    // Attempt 0: stream first 4096 bytes then pause long enough for client to pause
                    let first_half = bytes[..4096].to_vec();
                    let rest = bytes[4096..].to_vec();
                    let stream = futures_util::stream::unfold((att, 0u8, first_half, rest), |(att, step, fh, rs)| async move {
                        match step {
                            0 => Some((Ok::<_, std::io::Error>(axum::body::Bytes::from(fh)), (att, 1, Vec::new(), rs))),
                            1 if att == 0 => {
                                tokio::time::sleep(Duration::from_secs(5)).await;
                                None
                            }
                            1 => Some((Ok(axum::body::Bytes::from(rs)), (att, 2, Vec::new(), Vec::new()))),
                            _ => None,
                        }
                    });
                    (StatusCode::OK, Body::from_stream(stream)).into_response()
                }
            }),
        )
        .route(
            "/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/tokens.txt",
            get(|| async { (StatusCode::OK, "tok 0\n") }),
        )
        .route(
            &stt_archive_route,
            get(move || {
                let bytes = arch_clone.clone();
                async move { (StatusCode::OK, (*bytes).clone()) }
            }),
        );

    let hf_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let hf_url = format!("http://127.0.0.1:{}", hf_listener.local_addr().unwrap().port());
    let hf_task = tokio::spawn(async move {
        let _ = axum::serve(hf_listener, mock_hf).await;
    });

    let gw = start_gateway(CoreConfig {
        models_dir: Some(models_dir.clone()),
        policy_path: Some(policy_path),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();
    let client = reqwest::Client::new();

    // 1. Catalog includes all multimodal categories (llm, embedding, stt, tts, image)
    let st: Value = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let catalog = st["catalog"].as_array().unwrap();
    for id in [
        "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M",
        "qwen3.5:4b",
        "qwen3.5:2b",
        "qwen3-embedding:0.6b",
        "sensevoice-small-int8",
        "qwen3-tts-q5-k",
        "flux2-klein-4b",
    ] {
        assert!(
            catalog.iter().any(|item| item["id"] == id),
            "catalog missing {id}"
        );
    }

    // 2. Start downloading sensevoice-small-int8 from mock HF mirror
    let start_res: Value = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({
            "model": "sensevoice-small-int8",
            "mirror": hf_url
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(start_res["ok"], true);

    // Wait until partial bytes (>= 4096) are flushed to .part on disk
    let part_path = models_dir
        .join("sensevoice-small-int8")
        .join("model.int8.onnx.part");
    let mut saw_part = false;
    for _ in 0..40 {
        if fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0) >= 4096 {
            saw_part = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    assert!(saw_part, "expected .part file with >= 4096 bytes on disk");

    // 3. Pause mid-download -> aborts task and keeps .part resumable
    let pause_res: Value = client
        .post(format!("{}/_core/models/pull/pause", gw.url))
        .json(&json!({ "model": "sensevoice-small-int8" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(pause_res["ok"], true);
    assert_eq!(pause_res["pull"]["status"], "paused");
    assert_eq!(pause_res["pull"]["resumable"], true);
    assert!(pause_res["pull"]["downloaded_bytes"].as_u64().unwrap() >= 4096);

    // 4. Resume download -> sends HTTP Range header & completes!
    let resume_res: Value = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({
            "model": "sensevoice-small-int8",
            "mirror": hf_url
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(resume_res["ok"], true);

    let mut installed = false;
    for _ in 0..40 {
        let pstat: Value = client
            .get(format!("{}/_core/models/pull/status", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let entry = &pstat["pulls"]["sensevoice-small-int8"];
        if entry["status"].as_str() == Some("installed") && entry["percent"].as_u64() == Some(100)
        {
            assert!(
                entry["completedBytes"].as_u64().unwrap_or(0) >= 16384,
                "expected completedBytes in pull status: {entry}"
            );
            installed = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    assert!(installed, "expected resumed HF pack download to complete");
    assert!(
        range_requests.load(Ordering::SeqCst) >= 1,
        "expected HTTP Range resume request on second attempt"
    );

    let final_onnx = models_dir
        .join("sensevoice-small-int8")
        .join("model.int8.onnx");
    assert_eq!(fs::read(&final_onnx).unwrap(), payload_bytes);
    assert!(models_dir
        .join("sensevoice-small-int8")
        .join(".complete.json")
        .is_file());

    // Verify /_core/models/status shows sensevoice-small-int8 installed: true
    let st_after: Value = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let sv_entry = st_after["catalog"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == "sensevoice-small-int8")
        .unwrap();
    assert_eq!(sv_entry["installed"], true);
    assert!(
        models_dir
            .join("sensevoice-small-int8")
            .join("bin")
            .join(if cfg!(windows) {
                "sherpa-onnx-offline.exe"
            } else {
                "sherpa-onnx-offline"
            })
            .is_file(),
        "expected extracted sherpa-onnx-offline runtime binary"
    );

    gw.shutdown().await;
    hf_task.abort();
    let _ = fs::remove_dir_all(&base_dir);
}

#[tokio::test]
async fn mcp_name_alias_strip_api_prefix_and_chat_private_no_fallback_work() {
    let base_dir = temp_test_dir("wsx-f2-f3-f7");
    let policy_path = base_dir.join("model-routing.json");
    let models_dir = base_dir.join("models");

    // Mock upstream API server to capture forwarded path + query
    let seen_paths = Arc::new(tokio::sync::Mutex::new(Vec::<String>::new()));
    let sp_clone = seen_paths.clone();
    let mock_api = Router::new().fallback(move |uri: axum::http::Uri| {
        let seen = sp_clone.clone();
        async move {
            let pq = uri
                .path_and_query()
                .map(|x| x.as_str().to_string())
                .unwrap_or_else(|| uri.path().to_string());
            seen.lock().await.push(pq.clone());
            Json(json!({ "ok": true, "upstreamUri": pq }))
        }
    });
    let api_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let api_url = format!("http://127.0.0.1:{}", api_listener.local_addr().unwrap().port());
    let api_task = tokio::spawn(async move {
        let _ = axum::serve(api_listener, mock_api).await;
    });

    // Mock private AI server
    let private_calls = Arc::new(AtomicUsize::new(0));
    let pc_clone = private_calls.clone();
    let mock_private = Router::new().route(
        "/v1/chat/completions",
        post(move |Json(body): Json<Value>| {
            let calls = pc_clone.clone();
            async move {
                calls.fetch_add(1, Ordering::SeqCst);
                Json(json!({
                    "choices": [{ "message": { "content": format!("private-ok:{}", body["model"].as_str().unwrap_or("")) } }],
                    "usage": { "total_tokens": 12 }
                }))
            }
        }),
    );
    let priv_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let priv_url = format!(
        "http://127.0.0.1:{}",
        priv_listener.local_addr().unwrap().port()
    );
    let priv_task = tokio::spawn(async move {
        let _ = axum::serve(priv_listener, mock_private).await;
    });

    // Start gateway with strip_api_prefix = true and private_ai_base_url
    let gw = start_gateway(CoreConfig {
        api_upstream: api_url,
        private_ai_base_url: Some(priv_url),
        strip_api_prefix: true,
        models_dir: Some(models_dir),
        policy_path: Some(policy_path),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();
    let client = reqwest::Client::new();

    // F2: /v1/mcp/invoke accepts { "name": ..., "arguments": ... }
    let mcp_res = client
        .post(format!("{}/v1/mcp/invoke", gw.url))
        .json(&json!({
            "name": "wx_local_knowledge_search",
            "arguments": { "query": "WorkspaceX" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(mcp_res.status(), StatusCode::OK);
    let mcp_json: Value = mcp_res.json().await.unwrap();
    assert_eq!(mcp_json["ok"], true);
    assert_eq!(mcp_json["toolName"], "wx_local_knowledge_search");

    // F3: strip_api_prefix = true strips leading /api before forwarding to api_upstream
    let proxy_res: Value = client
        .get(format!("{}/api/auth/login?from=web", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(proxy_res["upstreamUri"], "/auth/login?from=web");
    assert_eq!(seen_paths.lock().await.as_slice(), &["/auth/login?from=web"]);

    // F7a: Configure chat.fast -> target: "private", fallbackToLocal: false and verify private AI routing
    let _: Value = client
        .post(format!("{}/v1/runtime/policy", gw.url))
        .json(&json!({
            "preset": "custom",
            "slots": {
                "chat.fast": {
                    "target": "private",
                    "modelId": "private-7b",
                    "fallbackToLocal": false
                }
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    let priv_chat: Value = client
        .post(format!("{}/_core/models/chat", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "messages": [{ "role": "user", "content": "hi private" }]
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(priv_chat["ok"], true, "private chat failed: {priv_chat}");
    assert_eq!(priv_chat["target"], "private");
    assert_eq!(priv_chat["reply"], "private-ok:private-7b");
    assert_eq!(private_calls.load(Ordering::SeqCst), 1);

    // F7b: Configure chat.reasoning -> target: "cloud", fallbackToLocal: false without authorization
    let _: Value = client
        .post(format!("{}/v1/runtime/policy", gw.url))
        .json(&json!({
            "preset": "custom",
            "slots": {
                "chat.reasoning": {
                    "target": "cloud",
                    "modelId": "qwen-max",
                    "fallbackToLocal": false
                }
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    let no_auth_chat = client
        .post(format!("{}/_core/models/chat", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "messages": [{ "role": "user", "content": "hi cloud" }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(no_auth_chat.status(), StatusCode::FORBIDDEN);
    let err_json: Value = no_auth_chat.json().await.unwrap();
    assert_eq!(err_json["errorCode"], "CLOUD_AUTHORIZATION_REQUIRED");

    gw.shutdown().await;
    api_task.abort();
    priv_task.abort();
    let _ = fs::remove_dir_all(&base_dir);
}
