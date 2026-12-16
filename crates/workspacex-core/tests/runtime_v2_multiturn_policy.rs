use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;
use workspacex_core::voice::wrap_pcm16_16k_mono;
use workspacex_core::{start_gateway, CoreConfig};

fn temp_test_dir(prefix: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("{prefix}-{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[tokio::test]
async fn runtime_v2_multiturn_uses_ollama_chat_and_preserves_single_prompt_generate_fallback() {
    let base_dir = temp_test_dir("wsx-rtv2-multiturn");
    let policy_path = base_dir.join("model-routing.json");
    let models_dir = base_dir.join("models");

    let chat_hits = Arc::new(AtomicUsize::new(0));
    let generate_hits = Arc::new(AtomicUsize::new(0));
    let captured_chat_body: Arc<Mutex<Option<Value>>> = Arc::new(Mutex::new(None));
    let captured_gen_body: Arc<Mutex<Option<Value>>> = Arc::new(Mutex::new(None));

    let chat_hits_c = chat_hits.clone();
    let gen_hits_c = generate_hits.clone();
    let captured_c = captured_chat_body.clone();
    let captured_g = captured_gen_body.clone();

    let ollama_router = Router::new()
        .route(
            "/api/chat",
            post(move |Json(body): Json<Value>| {
                let c = chat_hits_c.clone();
                let cap = captured_c.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    *cap.lock().unwrap() = Some(body.clone());
                    let msg_count = body
                        .get("messages")
                        .and_then(|v| v.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0);
                    Json(json!({
                        "model": body["model"].as_str().unwrap_or("qwen3.5:4b"),
                        "message": {
                            "role": "assistant",
                            "content": format!("<think>calc</think>84 (turns={msg_count})")
                        }
                    }))
                }
            }),
        )
        .route(
            "/api/generate",
            post(move |Json(body): Json<Value>| {
                let c = gen_hits_c.clone();
                let cap_g = captured_g.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    *cap_g.lock().unwrap() = Some(body.clone());
                    let prompt = body.get("prompt").and_then(|v| v.as_str()).unwrap_or("");
                    Json(json!({
                        "response": format!("single-prompt:{prompt}")
                    }))
                }
            }),
        );

    let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!(
        "http://127.0.0.1:{}",
        ollama_listener.local_addr().unwrap().port()
    );
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_router).await;
    });

    let gw = start_gateway(CoreConfig {
        ollama_base_url: Some(ollama_url),
        policy_path: Some(policy_path),
        models_dir: Some(models_dir),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway should start");

    let client = reqwest::Client::new();

    // 1. Multi-turn `messages` MUST dispatch to Ollama `/api/chat` with full history preserved
    let multi_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "input": {
                "messages": [
                    { "role": "user", "content": "17+25 等于多少？" },
                    { "role": "assistant", "content": "42" },
                    { "role": "user", "content": "把结果乘以 2" }
                ],
                "options": { "temperature": 0.2 }
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    assert_eq!(multi_res["ok"], true, "multi-turn chat failed: {multi_res}");
    assert_eq!(multi_res["output"]["text"], "84 (turns=3)");
    assert_eq!(multi_res["provenance"]["actualTarget"], "local");
    assert_eq!(multi_res["provenance"]["backend"], "ollama");
    assert_eq!(chat_hits.load(Ordering::SeqCst), 1);
    assert_eq!(generate_hits.load(Ordering::SeqCst), 0);

    let captured = captured_chat_body
        .lock()
        .unwrap()
        .clone()
        .expect("ollama /api/chat should have received request body");
    assert_eq!(captured["stream"], false);
    assert_eq!(captured["think"], false);
    assert_eq!(captured["options"]["temperature"], 0.2);
    let sent_msgs = captured["messages"].as_array().expect("messages array");
    assert_eq!(sent_msgs.len(), 3);
    assert_eq!(sent_msgs[0]["role"], "user");
    assert_eq!(sent_msgs[0]["content"], "17+25 等于多少？");
    assert_eq!(sent_msgs[1]["role"], "assistant");
    assert_eq!(sent_msgs[1]["content"], "42");
    assert_eq!(sent_msgs[2]["role"], "user");
    assert_eq!(sent_msgs[2]["content"], "把结果乘以 2");

    // 2. Single-prompt (no `messages`) MUST keep `/api/generate` fallback compatibility
    let single_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "text.generate",
            "input": { "prompt": "hello single turn" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    assert_eq!(single_res["ok"], true, "single prompt failed: {single_res}");
    assert_eq!(single_res["output"]["text"], "single-prompt:hello single turn");
    assert_eq!(chat_hits.load(Ordering::SeqCst), 1);
    assert_eq!(generate_hits.load(Ordering::SeqCst), 1);
    let gen_body = captured_gen_body
        .lock()
        .unwrap()
        .clone()
        .expect("captured /api/generate body");
    assert_eq!(
        gen_body["think"], false,
        "Ollama /api/generate must pass think:false to prevent slow hidden thinking"
    );

    // 3. Dec 2026 cloud model IDs (`qwen4-max`, `deepseek-v4-pro`, `qwen3.8-plus`, `nano-banana-pro`)
    //    MUST NEVER leak into local Ollama `/api/chat` (defaulting to `"qwen3.5:4b"`).
    for cloud_id in ["qwen4-max", "deepseek-v4-pro", "qwen3.8-plus", "nano-banana-pro"] {
        let excluded_res: Value = client
            .post(format!("{}/v1/runtime/execute", gw.url))
            .json(&json!({
                "capability": "chat.reasoning",
                "executionMode": "local-only",
                "preferredModelId": cloud_id,
                "input": {
                    "messages": [
                        { "role": "user", "content": "verify dec 2026 cloud exclusion" }
                    ]
                }
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            excluded_res["ok"], true,
            "local execution with filtered cloud ID {cloud_id} failed: {excluded_res}"
        );
        assert_eq!(excluded_res["provenance"]["actualTarget"], "local");
        assert_eq!(excluded_res["provenance"]["modelId"], "qwen3.5:4b");
        let last_chat = captured_chat_body
            .lock()
            .unwrap()
            .clone()
            .expect("captured /api/chat body");
        assert_eq!(
            last_chat["model"], "qwen3.5:4b",
            "Dec 2026 cloud ID {cloud_id} leaked into Ollama /api/chat: {last_chat}"
        );
    }

    // 4. Preset B (`hybrid-cn`) configures `chat.reasoning` -> `qwen4-max` (`target: "cloud"`).
    //    When downgraded to local (e.g. exhausted monthly token budget with `autoDowngradeToLocal=true`),
    //    Ollama `/api/chat` MUST receive `"qwen3.5:4b"` and NEVER `"qwen4-max"`.
    let set_hybrid_cn: Value = client
        .post(format!("{}/v1/runtime/policy", gw.url))
        .json(&json!({
            "preset": "hybrid-cn",
            "budget": {
                "limitTokens": 10,
                "usedTokens": 10,
                "autoDowngradeToLocal": true
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(set_hybrid_cn["ok"], true);
    assert_eq!(
        set_hybrid_cn["policy"]["slots"]["chat.reasoning"]["modelId"],
        "qwen4-max"
    );

    let downgraded_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "input": {
                "messages": [
                    { "role": "user", "content": "downgraded qwen4-max slot" }
                ]
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(downgraded_res["ok"], true, "downgraded chat failed: {downgraded_res}");
    assert_eq!(downgraded_res["provenance"]["actualTarget"], "local");
    assert_eq!(downgraded_res["provenance"]["budgetDowngraded"], true);
    assert_eq!(downgraded_res["provenance"]["modelId"], "qwen3.5:4b");
    let downgraded_body = captured_chat_body
        .lock()
        .unwrap()
        .clone()
        .expect("captured downgraded /api/chat body");
    assert_eq!(
        downgraded_body["model"], "qwen3.5:4b",
        "qwen4-max must never leak into local Ollama /api/chat on downgraded path"
    );

    gw.shutdown().await;
    ollama_task.abort();
    let _ = fs::remove_dir_all(&base_dir);
}

#[tokio::test]
async fn runtime_v2_enforces_zero_silent_fallback_across_abcd_and_explicit_preset_a_consent() {
    let base_dir = temp_test_dir("wsx-rtv2-policy-abcd");
    let policy_path = base_dir.join("model-routing.json");
    let models_dir = base_dir.join("models");

    let ollama_hits = Arc::new(AtomicUsize::new(0));
    let ollama_hits_chat = ollama_hits.clone();
    let ollama_hits_gen = ollama_hits.clone();
    let ollama_router = Router::new()
        .route(
            "/api/chat",
            post(move |Json(body): Json<Value>| {
                let c = ollama_hits_chat.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    Json(json!({
                        "model": body["model"].as_str().unwrap_or("qwen3.5:4b"),
                        "message": { "role": "assistant", "content": "local-chat-reply" }
                    }))
                }
            }),
        )
        .route(
            "/api/generate",
            post(move |Json(_body): Json<Value>| {
                let c = ollama_hits_gen.clone();
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    Json(json!({ "response": "local-gen-reply" }))
                }
            }),
        );
    let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!(
        "http://127.0.0.1:{}",
        ollama_listener.local_addr().unwrap().port()
    );
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_router).await;
    });

    let cloud_hits = Arc::new(AtomicUsize::new(0));
    let cloud_hits_c = cloud_hits.clone();
    let cloud_router = Router::new().route(
        "/v1/chat/completions",
        post(move |Json(body): Json<Value>| {
            let c = cloud_hits_c.clone();
            async move {
                c.fetch_add(1, Ordering::SeqCst);
                let turns = body
                    .get("messages")
                    .and_then(|v| v.as_array())
                    .map(|a| a.len())
                    .unwrap_or(0);
                Json(json!({
                    "model": body["model"].as_str().unwrap_or("gpt-4o-mini"),
                    "choices": [{
                        "message": {
                            "role": "assistant",
                            "content": format!("explicit-cloud-ok(turns={turns})")
                        }
                    }],
                    "usage": { "total_tokens": 25 }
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

    let gw = start_gateway(CoreConfig {
        ollama_base_url: Some(ollama_url),
        cloud_base_url: Some(cloud_url.clone()),
        policy_path: Some(policy_path),
        models_dir: Some(models_dir),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway should start");
    let client = reqwest::Client::new();

    // 1. `selectionMode: "silent-fallback"` MUST ALWAYS fail closed with 0 remote hits across A/B/C/D
    for preset in ["local-only", "hybrid-cn", "hybrid-flagship", "custom"] {
        let set_policy: Value = client
            .post(format!("{}/v1/runtime/policy", gw.url))
            .json(&json!({ "preset": preset }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(set_policy["ok"], true, "failed to set preset {preset}");

        let silent_http = client
            .post(format!("{}/v1/runtime/execute", gw.url))
            .json(&json!({
                "capability": "chat.reasoning",
                "executionMode": "cloud-only",
                "selectionMode": "silent-fallback",
                "explicitUserCloudConsent": true,
                "cloudAuthorized": true,
                "cloudEndpoint": cloud_url,
                "input": { "prompt": "must never silently fallback" }
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(
            silent_http.status(),
            StatusCode::FORBIDDEN,
            "policy gate rejection must return HTTP 403 FORBIDDEN on preset {preset}"
        );
        let silent_res: Value = silent_http.json().await.unwrap();

        assert_eq!(
            silent_res["ok"], false,
            "silent-fallback must fail closed on preset {preset}: {silent_res}"
        );
        assert_eq!(silent_res["errorCode"], "SILENT_FALLBACK_FORBIDDEN");
        assert_eq!(silent_res["provenance"]["policyPreset"], preset);
    }
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // 2. Switch back to Preset A (`local-only`) and verify missing/false explicitUserCloudConsent fails closed
    let _: Value = client
        .post(format!("{}/v1/runtime/policy", gw.url))
        .json(&json!({ "preset": "local-only" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    let blocked_omitted_http = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "executionMode": "cloud-only",
            "cloudAuthorized": true,
            "cloudEndpoint": cloud_url,
            "input": { "prompt": "no explicit consent" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(blocked_omitted_http.status(), StatusCode::FORBIDDEN);
    let blocked_omitted: Value = blocked_omitted_http.json().await.unwrap();
    assert_eq!(blocked_omitted["ok"], false);
    assert_eq!(blocked_omitted["errorCode"], "LOCAL_ONLY_CLOUD_BLOCKED");
    assert_eq!(blocked_omitted["provenance"]["policyPreset"], "local-only");
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    let blocked_false_http = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "executionMode": "cloud-only",
            "selectionMode": "explicit-user",
            "explicitUserCloudConsent": false,
            "cloudAuthorized": true,
            "cloudEndpoint": cloud_url,
            "input": { "prompt": "explicit consent is false" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(blocked_false_http.status(), StatusCode::FORBIDDEN);
    let blocked_false: Value = blocked_false_http.json().await.unwrap();
    assert_eq!(blocked_false["ok"], false);
    assert_eq!(blocked_false["errorCode"], "LOCAL_ONLY_CLOUD_BLOCKED");
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // 3. Preset A WITH selectionMode="explicit-user" + explicitUserCloudConsent=true + cloudAuthorized=true
    //    routes to mock cloud server and attaches override provenance!
    let explicit_ok: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "selectionMode": "explicit-user",
            "explicitUserCloudConsent": true,
            "cloudAuthorized": true,
            "cloudEndpoint": cloud_url,
            "cloudModel": "gpt-4o-mini",
            "input": {
                "messages": [
                    { "role": "user", "content": "17+25" },
                    { "role": "assistant", "content": "42" },
                    { "role": "user", "content": "add 8" }
                ]
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        explicit_ok["ok"], true,
        "explicit user cloud override on Preset A should succeed: {explicit_ok}"
    );
    assert_eq!(explicit_ok["output"]["text"], "explicit-cloud-ok(turns=3)");
    assert_eq!(explicit_ok["provenance"]["actualTarget"], "cloud");
    assert_eq!(explicit_ok["provenance"]["policyPreset"], "local-only");
    assert_eq!(
        explicit_ok["provenance"]["visibilityBadge"],
        "explicit-cloud-overriding-preset-a"
    );
    assert_eq!(explicit_ok["provenance"]["overridesPresetALocalOnly"], true);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 1);

    // 4. Privacy lock still overrides explicit consent and keeps 0 extra cloud hits
    let privacy_locked_res: Value = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.reasoning",
            "selectionMode": "explicit-user",
            "explicitUserCloudConsent": true,
            "cloudAuthorized": true,
            "cloudEndpoint": cloud_url,
            "sensitive": true,
            "input": {
                "messages": [{ "role": "user", "content": "confidential doc" }]
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(privacy_locked_res["ok"], true);
    assert_eq!(privacy_locked_res["provenance"]["actualTarget"], "local");
    assert_eq!(privacy_locked_res["provenance"]["privacyLocked"], true);
    assert!(privacy_locked_res["provenance"]
        .get("overridesPresetALocalOnly")
        .is_none());
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 1);

    gw.shutdown().await;
    ollama_task.abort();
    cloud_task.abort();
    let _ = fs::remove_dir_all(&base_dir);
}

#[tokio::test]
async fn preset_bcd_explicit_user_cloud_override_on_local_chat_fast_slot_and_403_gates_and_tts_fallback(
) {
    let base_dir = temp_test_dir("wsx-r18-bcd-cloud-tts");
    let policy_path = base_dir.join("model-routing.json");
    let models_dir = base_dir.join("models");
    fs::create_dir_all(&models_dir).unwrap();

    // Seed synthetic Qwen3-TTS 0.6B CustomVoice runtime for in-process speech.cpp fallback verification
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let tts_dir = models_dir.join("qwen3-tts-0.6b-customvoice");
        fs::create_dir_all(&tts_dir).unwrap();
        let gguf = fs::File::create(tts_dir.join("model.gguf")).unwrap();
        gguf.set_len(100 * 1024 * 1024).unwrap();
        let sample_wav = wrap_pcm16_16k_mono(&vec![0x14u8; 3200]);
        let sample_path = tts_dir.join("sample.wav");
        fs::write(&sample_path, &sample_wav).unwrap();
        let speech_bin = tts_dir.join("speech");
        fs::write(
            &speech_bin,
            format!(
                "#!/bin/sh\nout=\"\"\nwhile [ $# -gt 0 ]; do\n  if [ \"$1\" = \"-o\" ]; then out=\"$2\"; shift 2; continue; fi\n  shift\ndone\ncp \"{}\" \"$out\"\n",
                sample_path.display()
            ),
        )
        .unwrap();
        let mut perms = fs::metadata(&speech_bin).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&speech_bin, perms).unwrap();
    }

    let ollama_hits = Arc::new(AtomicUsize::new(0));
    let ollama_hits_c = ollama_hits.clone();
    let ollama_router = Router::new().route(
        "/api/chat",
        post(move |Json(_body): Json<Value>| {
            let c = ollama_hits_c.clone();
            async move {
                c.fetch_add(1, Ordering::SeqCst);
                Json(json!({
                    "model": "qwen3.5:4b",
                    "message": { "role": "assistant", "content": "local-ollama-should-not-run" }
                }))
            }
        }),
    );
    let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!(
        "http://127.0.0.1:{}",
        ollama_listener.local_addr().unwrap().port()
    );
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_router).await;
    });

    let cloud_hits = Arc::new(AtomicUsize::new(0));
    let captured_cloud_model: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let cloud_hits_c = cloud_hits.clone();
    let captured_model_c = captured_cloud_model.clone();
    let cloud_router = Router::new().route(
        "/v1/chat/completions",
        post(move |Json(body): Json<Value>| {
            let c = cloud_hits_c.clone();
            let cm = captured_model_c.clone();
            async move {
                c.fetch_add(1, Ordering::SeqCst);
                let model = body["model"].as_str().unwrap_or("").to_string();
                *cm.lock().unwrap() = Some(model.clone());
                Json(json!({
                    "model": model,
                    "choices": [{
                        "message": { "role": "assistant", "content": format!("cloud-exec:{model}") }
                    }],
                    "usage": { "total_tokens": 18 }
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

    let gw = start_gateway(CoreConfig {
        ollama_base_url: Some(ollama_url),
        cloud_base_url: Some(cloud_url.clone()),
        policy_path: Some(policy_path),
        models_dir: Some(models_dir),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway should start");
    let client = reqwest::Client::new();

    // 1. Across ALL 4 presets (`local-only`, `hybrid-cn`, `hybrid-flagship`, `custom`),
    //    `chat.fast` defaults to `target: "local"` (`qwen3.5:4b`), yet an explicit user cloud request
    //    (`executionMode: "cloud-only"`, `selectionMode: "explicit-user"`, `explicitUserCloudConsent: true`,
    //    `cloudAuthorized: true`) MUST execute `qwen3.8-max` on cloud (`actualTarget: "cloud"`) with 0 local hits!
    for (idx, preset) in ["local-only", "hybrid-cn", "hybrid-flagship", "custom"]
        .into_iter()
        .enumerate()
    {
        let pol: Value = client
            .post(format!("{}/v1/runtime/policy", gw.url))
            .json(&json!({
                "preset": preset,
                "budget": { "limitTokens": 100000, "usedTokens": 0, "autoDowngradeToLocal": true }
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(pol["ok"], true);
        assert_eq!(pol["policy"]["slots"]["chat.fast"]["target"], "local");

        let resp = client
            .post(format!("{}/v1/runtime/execute", gw.url))
            .json(&json!({
                "capability": "chat.fast",
                "executionMode": "cloud-only",
                "selectionMode": "explicit-user",
                "explicitUserCloudConsent": true,
                "cloudAuthorized": true,
                "cloudEndpoint": cloud_url,
                "cloudModel": "qwen3.8-max",
                "input": {
                    "messages": [{ "role": "user", "content": format!("explicit cloud on {preset}") }]
                }
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body: Value = resp.json().await.unwrap();
        assert_eq!(body["ok"], true, "explicit cloud failed on {preset}: {body}");
        assert_eq!(body["provenance"]["actualTarget"], "cloud");
        assert_eq!(body["provenance"]["modelId"], "qwen3.8-max");
        assert_eq!(body["provenance"]["policyPreset"], preset);
        assert_eq!(body["output"]["text"], "cloud-exec:qwen3.8-max");
        assert_eq!(cloud_hits.load(Ordering::SeqCst), idx + 1);
        assert_eq!(
            ollama_hits.load(Ordering::SeqCst),
            0,
            "explicit user cloud request on {preset} must never silently route to local Ollama"
        );
    }

    // 2. Missing consent, missing auth, privacy lock, and budget exhaustion on explicit user cloud-only
    //    MUST ALL fail closed with HTTP 403 FORBIDDEN on both /v1/runtime/execute and /v1/capabilities/invoke!
    let no_consent = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "executionMode": "cloud-only",
            "selectionMode": "explicit-user",
            "explicitUserCloudConsent": false,
            "cloudAuthorized": true,
            "cloudEndpoint": cloud_url,
            "cloudModel": "qwen3.8-max",
            "input": { "messages": [{ "role": "user", "content": "no consent" }] }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(no_consent.status(), StatusCode::FORBIDDEN);
    let no_consent_json: Value = no_consent.json().await.unwrap();
    assert_eq!(no_consent_json["ok"], false);
    assert_eq!(no_consent_json["errorCode"], "CLOUD_AUTHORIZATION_REQUIRED");

    let no_auth = client
        .post(format!("{}/v1/capabilities/invoke", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "executionMode": "cloud-only",
            "selectionMode": "explicit-user",
            "explicitUserCloudConsent": true,
            "cloudAuthorized": false,
            "cloudEndpoint": cloud_url,
            "cloudModel": "qwen3.8-max",
            "input": { "messages": [{ "role": "user", "content": "no auth" }] }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(no_auth.status(), StatusCode::FORBIDDEN);
    let no_auth_json: Value = no_auth.json().await.unwrap();
    assert_eq!(no_auth_json["ok"], false);
    assert_eq!(no_auth_json["errorCode"], "CLOUD_AUTHORIZATION_REQUIRED");

    let priv_block = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "executionMode": "cloud-only",
            "selectionMode": "explicit-user",
            "explicitUserCloudConsent": true,
            "cloudAuthorized": true,
            "sensitive": true,
            "cloudEndpoint": cloud_url,
            "cloudModel": "qwen3.8-max",
            "input": { "messages": [{ "role": "user", "content": "secret doc" }] }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(priv_block.status(), StatusCode::FORBIDDEN);
    let priv_json: Value = priv_block.json().await.unwrap();
    assert_eq!(priv_json["ok"], false);
    assert_eq!(priv_json["errorCode"], "PRIVACY_LOCK_CLOUD_BLOCKED");

    let _: Value = client
        .post(format!("{}/v1/runtime/policy", gw.url))
        .json(&json!({
            "preset": "hybrid-cn",
            "budget": { "limitTokens": 10, "usedTokens": 10, "autoDowngradeToLocal": true }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let budget_block = client
        .post(format!("{}/v1/runtime/execute", gw.url))
        .json(&json!({
            "capability": "chat.fast",
            "executionMode": "cloud-only",
            "selectionMode": "explicit-user",
            "explicitUserCloudConsent": true,
            "cloudAuthorized": true,
            "cloudEndpoint": cloud_url,
            "cloudModel": "qwen3.8-max",
            "input": { "messages": [{ "role": "user", "content": "over budget" }] }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(budget_block.status(), StatusCode::FORBIDDEN);
    let budget_json: Value = budget_block.json().await.unwrap();
    assert_eq!(budget_json["ok"], false);
    assert_eq!(budget_json["errorCode"], "MONTHLY_TOKEN_BUDGET_EXCEEDED");
    assert_eq!(ollama_hits.load(Ordering::SeqCst), 0);

    // 3. In-process speech.cpp TTS fallback when port 18104 HTTP adapter is unreachable
    #[cfg(unix)]
    {
        let tts_resp = client
            .post(format!("{}/v1/runtime/execute", gw.url))
            .json(&json!({
                "capability": "audio.synthesize",
                "executionMode": "local-only",
                "input": {
                    "text": "Round 18 语音合成进程内直调验证",
                    "voice": "vivian",
                    "language": "zh"
                }
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(tts_resp.status(), StatusCode::OK);
        let tts_json: Value = tts_resp.json().await.unwrap();
        assert_eq!(tts_json["ok"], true, "in-process TTS fallback failed: {tts_json}");
        assert_eq!(tts_json["output"]["mimeType"], "audio/wav");
        assert!(tts_json["output"]["bytes"].as_u64().unwrap_or(0) > 44);
        assert!(!tts_json["output"]["audioBase64"].as_str().unwrap_or("").is_empty());
        assert_eq!(tts_json["provenance"]["actualTarget"], "local");
        assert_eq!(tts_json["provenance"]["backend"], "speech.cpp");
        assert_eq!(tts_json["provenance"]["modelId"], "qwen3-tts-0.6b-customvoice");
        assert_eq!(tts_json["provenance"]["simulated"], false);
    }

    gw.shutdown().await;
    ollama_task.abort();
    cloud_task.abort();
    let _ = fs::remove_dir_all(&base_dir);
}
