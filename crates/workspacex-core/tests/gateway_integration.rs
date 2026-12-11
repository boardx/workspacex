use std::fs;

use axum::extract::ws::{Message as AxumMsg, WebSocketUpgrade};
use axum::extract::Query;
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use workspacex_core::{start_gateway, CoreConfig, ManagedProcess, ProcessSpec};

#[tokio::test]
async fn gateway_serves_static_spa_proxies_http_ws_and_checks_updates() {
    // 1. Spin up a mock local API server (HTTP + WebSocket echo + mock latest.json).
    let api_router = Router::new()
        .route("/healthz", get(|| async { Json(json!({ "ok": true })) }))
        .route(
            "/latest.json",
            get(|| async {
                Json(json!({
                    "version": "0.3.15",
                    "releaseDate": "2026-12-12T00:00:00Z",
                    "notes": "Rust Hybrid Core test release",
                    "platforms": {
                        "macos": {
                            "version": "0.3.15",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.15-arm64.dmg",
                            "sha256": "abc123",
                            "size": 123456
                        },
                        "windows": {
                            "version": "0.3.15",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.15-x64.exe",
                            "sha256": "def456",
                            "size": 234567
                        }
                    }
                }))
            }),
        )
        .route(
            "/api/v1/echo",
            get(
                |Query(q): Query<std::collections::HashMap<String, String>>,
                 headers: HeaderMap| async move {
                    let custom = headers
                        .get("x-workspacex-client")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string();
                    Json(json!({ "ok": true, "query": q, "client": custom }))
                },
            ),
        )
        .route(
            "/ws/yjs",
            get(|ws: WebSocketUpgrade| async move {
                ws.on_upgrade(|mut socket| async move {
                    while let Some(Ok(msg)) = socket.recv().await {
                        match msg {
                            AxumMsg::Text(t) => {
                                let _ = socket.send(AxumMsg::Text(format!("echo:{t}").into())).await;
                            }
                            AxumMsg::Binary(b) => {
                                let mut out = vec![0xAA];
                                out.extend_from_slice(&b);
                                let _ = socket.send(AxumMsg::Binary(out.into())).await;
                            }
                            AxumMsg::Close(_) => break,
                            _ => {}
                        }
                    }
                })
            }),
        );

    let api_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let api_addr = api_listener.local_addr().unwrap();
    let api_task = tokio::spawn(async move {
        let _ = axum::serve(api_listener, api_router).await;
    });

    // 2. Create a temporary static SPA directory.
    let temp_dir = std::env::temp_dir().join(format!("wsx-core-spa-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&temp_dir);
    fs::create_dir_all(temp_dir.join("assets")).unwrap();
    fs::write(
        temp_dir.join("index.html"),
        "<!doctype html><html><body>WorkspaceX Hybrid SPA</body></html>",
    )
    .unwrap();
    fs::write(
        temp_dir.join("assets").join("app.js"),
        "console.log('workspacex-spa-ok');",
    )
    .unwrap();

    // 3. Boot workspacex-core gateway.
    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: format!("http://127.0.0.1:{}", api_addr.port()),
        web_upstream: None,
        static_web_dir: Some(temp_dir.clone()),
        update_manifest_url: format!("http://127.0.0.1:{}/latest.json", api_addr.port()),
        app_version: "0.3.14".to_string(),
    };
    let gw = start_gateway(cfg).await.expect("gateway should start");
    let client = reqwest::Client::new();

    // 4. Verify /_core/health & /_core/status.
    let health: Value = client
        .get(format!("{}/_core/health", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health["ok"], true);
    assert_eq!(health["engine"], "workspacex-core-rust");
    assert_eq!(health["supports_desktop"], true);
    assert_eq!(health["supports_browser"], true);
    assert_eq!(health["supports_websocket_proxy"], true);

    let status: Value = client
        .get(format!("{}/_core/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(status["api_reachable"], true);
    assert_eq!(status["web_reachable"], true);
    assert_eq!(status["boot_stage"], "ready");
    assert_eq!(status["web_mode"], "static-spa");

    // 5. Verify /_core/update-check detects 0.3.15 > 0.3.14.
    let upd: Value = client
        .get(format!("{}/_core/update-check", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(upd["ok"], true);
    assert_eq!(upd["update_available"], true);
    assert_eq!(upd["latest_version"], "0.3.15");
    assert!(upd["download_url"].as_str().unwrap().contains("0.3.15"));

    // 6. Verify HTTP API reverse proxy.
    let echo: Value = client
        .get(format!("{}/api/v1/echo?mode=browser", gw.url))
        .header("x-workspacex-client", "tauri-or-browser")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(echo["ok"], true);
    assert_eq!(echo["query"]["mode"], "browser");
    assert_eq!(echo["client"], "tauri-or-browser");

    // 7. Verify bidirectional WebSocket proxy (Text + Binary Yjs frames).
    let ws_url = format!("ws://127.0.0.1:{}/ws/yjs", gw.addr.port());
    let (mut ws_stream, _) = tokio_tungstenite::connect_async(&ws_url)
        .await
        .expect("WS connect through gateway should succeed");
    ws_stream
        .send(TungMsg::Text("hello-yjs".into()))
        .await
        .unwrap();
    let txt_reply = ws_stream.next().await.unwrap().unwrap();
    assert_eq!(txt_reply, TungMsg::Text("echo:hello-yjs".into()));

    ws_stream
        .send(TungMsg::Binary(vec![1, 2, 3].into()))
        .await
        .unwrap();
    let bin_reply = ws_stream.next().await.unwrap().unwrap();
    assert_eq!(bin_reply, TungMsg::Binary(vec![0xAA, 1, 2, 3].into()));
    let _ = ws_stream.close(None).await;

    // 8. Verify static asset + SPA client-side route fallback.
    let js_body = client
        .get(format!("{}/assets/app.js", gw.url))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(js_body.contains("workspacex-spa-ok"));

    let spa_html = client
        .get(format!("{}/workspace/messages", gw.url))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(spa_html.contains("WorkspaceX Hybrid SPA"));

    // 9. Clean shutdown.
    gw.shutdown().await;
    api_task.abort();
    let _ = fs::remove_dir_all(&temp_dir);
}

#[tokio::test]
async fn managed_process_spawns_and_exits_cleanly() {
    let spec = if cfg!(target_os = "windows") {
        ProcessSpec {
            name: "echo-test".to_string(),
            program: "cmd".to_string(),
            args: vec!["/C".to_string(), "exit".to_string(), "0".to_string()],
            cwd: None,
            env: Vec::new(),
        }
    } else {
        ProcessSpec {
            name: "true-test".to_string(),
            program: "sh".to_string(),
            args: vec!["-c".to_string(), "exit 0".to_string()],
            cwd: None,
            env: Vec::new(),
        }
    };
    let mut proc = ManagedProcess::spawn(&spec).expect("should spawn child");
    assert!(proc.id().is_some());
    let status = proc.wait().await.expect("should wait child");
    assert!(status.success());
}
