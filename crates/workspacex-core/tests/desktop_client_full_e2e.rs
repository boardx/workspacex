use std::path::PathBuf;

use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use workspacex_core::{start_gateway, CoreConfig};

/// Full end-to-end desktop client capability suite verifying every core browser/desktop feature
/// inside `workspacex-core`:
/// 1. Health & version parity (`/_core/health`)
/// 2. Hardware detection & model status (`/_core/models/status`)
/// 3. Zero-login Local Chat (`/_core/models/chat` with `think: false`)
/// 4. Zero-login Audio Transcription (`/_core/audio/transcribe`)
/// 5. Local Skills / MCP Tools list & invoke (`/v1/mcp/tools`, `/v1/mcp/invoke`)
/// 6. Static desktop shell-ui serving (`/`)
#[tokio::test]
async fn desktop_client_full_core_capabilities_e2e() {
    // 1. Mock local Ollama + local ASR HTTP server
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let mock_base = format!("http://127.0.0.1:{}", addr.port());

    let mock_services = Router::new()
        .route(
            "/api/tags",
            get(|| async {
                Json(json!({
                    "models": [
                        { "name": "qwen3.5:4b" },
                        { "name": "qwen3-embedding:0.6b" }
                    ]
                }))
            }),
        )
        .route(
            "/api/chat",
            post(|Json(body): Json<Value>| async move {
                assert_eq!(body["think"], false, "core_models_chat must pass think:false for fast replies");
                Json(json!({
                    "model": body["model"].as_str().unwrap_or("qwen3.5:4b"),
                    "message": {
                        "role": "assistant",
                        "content": "WorkspaceX 本地免登录对话正常运行。"
                    }
                }))
            }),
        )
        .route(
            "/transcribe",
            post(|Json(body): Json<Value>| async move {
                assert!(!body["audio_base64"].as_str().unwrap_or("").is_empty());
                Json(json!({
                    "ok": true,
                    "text": "这是一段真实录音转写的会议逐字稿。"
                }))
            }),
        );

    let mock_task = tokio::spawn(async move {
        let _ = axum::serve(listener, mock_services).await;
    });

    let shell_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/desktop-tauri/shell-ui");

    let test_root = std::env::temp_dir().join(format!("wsx-desktop-e2e-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&test_root);
    std::fs::create_dir_all(&test_root).unwrap();

    let gw = start_gateway(CoreConfig {
        ollama_base_url: Some(mock_base.clone()),
        asr_base_url: Some(mock_base.clone()),
        static_web_dir: Some(shell_dir),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(test_root.join("model-routing.json")),
        models_dir: Some(test_root.join("models")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let client = reqwest::Client::new();

    // 1. Shell UI HTML serves cleanly with all 6 views (home, chat, rec, digital-human, skills, models)
    let html = client
        .get(format!("{}/", gw.url))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    for marker in [
        "view-home",
        "view-chat",
        "view-rec",
        "view-digital-human",
        "view-skills",
        "view-models",
    ] {
        assert!(html.contains(marker), "shell-ui missing view marker: {marker}");
    }

    // 2. Health & version parity
    let health: Value = client
        .get(format!("{}/_core/health", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health["ok"], true);
    assert_eq!(health["version"], env!("CARGO_PKG_VERSION"));

    // 3. Zero-login Chat returns real AI reply + elapsed_ms
    let chat: Value = client
        .post(format!("{}/_core/models/chat", gw.url))
        .json(&json!({
            "model": "qwen3.5:4b",
            "messages": [{ "role": "user", "content": "你好" }]
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(chat["ok"], true);
    assert_eq!(chat["reply"], "WorkspaceX 本地免登录对话正常运行。");
    assert!(chat["elapsed_ms"].is_u64());

    // 4. Zero-login Audio Transcription returns transcribed text
    let asr: Value = client
        .post(format!("{}/_core/audio/transcribe", gw.url))
        .json(&json!({
            "audio_base64": "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=",
            "mime_type": "audio/wav",
            "language": "zh"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(asr["ok"], true);
    assert_eq!(asr["text"], "这是一段真实录音转写的会议逐字稿。");

    // 5. Local Skills / MCP Tools list & invoke
    let tools: Value = client
        .get(format!("{}/v1/mcp/tools", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(tools["ok"], true);
    assert!(tools["tools"].as_array().unwrap().len() >= 3);

    let invoke: Value = client
        .post(format!("{}/v1/mcp/invoke", gw.url))
        .json(&json!({
            "toolName": "wx_local_knowledge_search",
            "arguments": { "query": "WorkspaceX", "topK": 5 },
            "securityMode": "local-only"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(invoke["ok"], true);
    assert_eq!(invoke["egressScope"], "local");

    // 6. Multimodal Model Catalog + Voice Status + Runtime Policy
    let models_st: Value = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(models_st["ok"], true);
    assert_eq!(models_st["ollama_running"], true);
    assert!(models_st["catalog"].as_array().unwrap().len() >= 7);

    let voice_st: Value = client
        .get(format!("{}/_core/voice/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(voice_st["ok"], true);

    let policy_st: Value = client
        .get(format!("{}/v1/runtime/policy", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(policy_st["ok"], true);
    assert_eq!(policy_st["policy"]["preset"], "local-only");

    gw.shutdown().await;
    mock_task.abort();
    let _ = std::fs::remove_dir_all(&test_root);
}
