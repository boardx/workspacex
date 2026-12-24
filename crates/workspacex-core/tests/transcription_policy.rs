//! An ASR URL in the environment must not override the desktop's local speech policy.
use axum::{routing::post, Json, Router};
use serde_json::{json, Value};
use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
};
use workspacex_core::{start_gateway, CoreConfig};

struct Sandbox(PathBuf);
impl Drop for Sandbox {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[tokio::test]
async fn ordinary_transcription_respects_the_speech_slot_across_policy_changes() {
    let root =
        Sandbox(std::env::temp_dir().join(format!("wsx-asr-policy-{}", uuid::Uuid::new_v4())));
    fs::create_dir_all(root.0.join("models")).unwrap();
    // The only test in this process. Never inherit real credentials or model packs.
    for key in [
        "WORKSPACEX_STT_RUNTIME",
        "WORKSPACEX_ISOLATED_MODE",
        "AIDT_ISOLATED_MODE",
        "DASHSCOPE_API_KEY",
        "ALIYUN_DASHSCOPE_API_KEY",
    ] {
        std::env::remove_var(key);
    }
    std::env::set_var("WORKSPACEX_DATA_DIR", &root.0);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    // A credentialed URL fails the strict local-origin check, but even a regression
    // sends only to our loopback canary. No DNS or external provider is involved.
    let address = listener.local_addr().unwrap();
    std::env::set_var("WORKSPACEX_ASR_URL", format!("http://fixture@{address}"));
    let hits = Arc::new(AtomicUsize::new(0));
    let counter = hits.clone();
    let app = Router::new().route(
        "/transcribe",
        post(move || async move {
            counter.fetch_add(1, Ordering::SeqCst);
            Json(json!({"text": "canary"}))
        }),
    );
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let gateway = start_gateway(CoreConfig {
        bind_port: 0,
        models_dir: Some(root.0.join("models")),
        policy_path: Some(root.0.join("policy.json")),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .unwrap();
    let update = |patch: Value| {
        client
            .post(format!("{}/v1/runtime/policy", gateway.url))
            .json(&patch)
    };
    let transcribe = || {
        client
            .post(format!("{}/_core/audio/transcribe", gateway.url))
            .json(&json!({"audio_base64": "AA==", "language": "zh"}))
    };

    for preset in ["local-only", "hybrid-cn", "hybrid-flagship", "custom"] {
        update(json!({"preset": preset}))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap();
        let result: Value = transcribe().send().await.unwrap().json().await.unwrap();
        assert_eq!(hits.load(Ordering::SeqCst), 0, "{preset}: {result}");
        assert_eq!(
            result["code"], "SENSEVOICE_NOT_INSTALLED",
            "{preset}: {result}"
        );
    }
    update(json!({"slots":{"audio.asr":{"target":"cloud","modelId":"qwen3-asr-flash"}}}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    let result: Value = transcribe().send().await.unwrap().json().await.unwrap();
    assert_eq!(result["text"], "canary", "{result}");
    assert_eq!(hits.load(Ordering::SeqCst), 1);

    // The desktop can go offline independently of the configured cloud slot.
    client
        .post(format!("{}/_core/mode", gateway.url))
        .json(&json!({"mode": "local-only"}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    let result: Value = transcribe().send().await.unwrap().json().await.unwrap();
    assert_eq!(result["code"], "SENSEVOICE_NOT_INSTALLED", "{result}");
    assert_eq!(hits.load(Ordering::SeqCst), 1);

    gateway.shutdown().await;
    server.abort();
}
