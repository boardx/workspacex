use std::fs;

use axum::extract::Query;
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use workspacex_core::{start_gateway, CoreConfig};

#[tokio::test]
async fn gateway_serves_static_spa_and_proxies_api_for_desktop_and_browser() {
    // 1. Spin up a mock local API server (simulating apps/api on loopback).
    let api_router = Router::new()
        .route("/healthz", get(|| async { Json(json!({ "ok": true })) }))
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
        );
    let api_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let api_addr = api_listener.local_addr().unwrap();
    let api_task = tokio::spawn(async move {
        let _ = axum::serve(api_listener, api_router).await;
    });

    // 2. Create a temporary static SPA directory (simulating apps/web static export / Vite SPA).
    let temp_dir = std::env::temp_dir().join(format!(
        "wsx-core-spa-test-{}",
        std::process::id()
    ));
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
        ..CoreConfig::default()
    };
    let gw = start_gateway(cfg).await.expect("gateway should start");
    let client = reqwest::Client::new();

    // 4. Verify /_core/health & /_core/status report desktop + browser support & live API.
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

    let status: Value = client
        .get(format!("{}/_core/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(status["api_reachable"], true);
    assert_eq!(status["web_mode"], "static-spa");

    // 5. Verify /api/v1/echo reverse-proxies query + headers to mock API.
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

    // 6. Verify static asset + SPA client-side route fallback.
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

    // 7. Clean shutdown.
    gw.shutdown().await;
    api_task.abort();
    let _ = fs::remove_dir_all(&temp_dir);
}
