use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use axum::extract::ws::{Message as AxumMsg, WebSocketUpgrade};
use axum::extract::Query;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig, ManagedProcess, ProcessSpec};

fn isolated_test_policy_path(tag: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "wsx-gw-test-policy-{tag}-{}.json",
        Uuid::new_v4().simple()
    ))
}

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
                            "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                            "size": 123456
                        },
                        "windows": {
                            "version": "0.3.15",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.15-x64.exe",
                            "sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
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
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(isolated_test_policy_path("spa")),
        ..CoreConfig::default()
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
            clear_inherited_env: false,
        }
    } else {
        ProcessSpec {
            name: "true-test".to_string(),
            program: "sh".to_string(),
            args: vec!["-c".to_string(), "exit 0".to_string()],
            cwd: None,
            env: Vec::new(),
            clear_inherited_env: false,
        }
    };
    let mut proc = ManagedProcess::spawn(&spec).expect("should spawn child");
    assert!(proc.id().is_some());
    let status = proc.wait().await.expect("should wait child");
    assert!(status.success());
}

#[tokio::test]
async fn unified_execution_router_enforces_local_only_hybrid_and_private_policies() {
    // Mock healthy local Ollama server
    let local_ok_hits = Arc::new(AtomicUsize::new(0));
    let local_ok_hits_clone = local_ok_hits.clone();
    let local_ok_router = Router::new().route(
        "/api/generate",
        post(move |Json(body): Json<Value>| {
            let counter = local_ok_hits_clone.clone();
            async move {
                counter.fetch_add(1, Ordering::SeqCst);
                let prompt = body.get("prompt").and_then(|v| v.as_str()).unwrap_or("");
                Json(json!({ "response": format!("local-ok:{prompt}") }))
            }
        }),
    );
    let local_ok_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let local_ok_port = local_ok_listener.local_addr().unwrap().port();
    let local_ok_task = tokio::spawn(async move {
        let _ = axum::serve(local_ok_listener, local_ok_router).await;
    });

    // Mock broken local Ollama server (HTTP 503)
    let local_broken_router = Router::new()
        .route(
            "/api/generate",
            post(|| async { (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "down" }))) }),
        )
        .route(
            "/api/embeddings",
            post(|| async { (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "down" }))) }),
        );
    let local_broken_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let local_broken_port = local_broken_listener.local_addr().unwrap().port();
    let local_broken_task = tokio::spawn(async move {
        let _ = axum::serve(local_broken_listener, local_broken_router).await;
    });

    // Mock OpenAI-compatible cloud server with AtomicUsize hit counter
    let cloud_hits = Arc::new(AtomicUsize::new(0));
    let cloud_hits_chat = cloud_hits.clone();
    let cloud_hits_embed = cloud_hits.clone();
    let cloud_router = Router::new()
        .route(
            "/v1/chat/completions",
            post(move |Json(body): Json<Value>| {
                let counter = cloud_hits_chat.clone();
                async move {
                    counter.fetch_add(1, Ordering::SeqCst);
                    let model = body
                        .get("model")
                        .and_then(|v| v.as_str())
                        .unwrap_or("gpt-4o-mini");
                    Json(json!({
                        "model": model,
                        "choices": [{
                            "message": { "role": "assistant", "content": "cloud-fallback-ok" }
                        }]
                    }))
                }
            }),
        )
        .route(
            "/v1/embeddings",
            post(move |_body: Json<Value>| {
                let counter = cloud_hits_embed.clone();
                async move {
                    counter.fetch_add(1, Ordering::SeqCst);
                    Json(json!({
                        "data": [{ "embedding": [0.1, 0.2, 0.3] }]
                    }))
                }
            }),
        );
    let cloud_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let cloud_port = cloud_listener.local_addr().unwrap().port();
    let cloud_task = tokio::spawn(async move {
        let _ = axum::serve(cloud_listener, cloud_router).await;
    });

    // Mock Private AI org server with AtomicUsize hit counter
    let private_hits = Arc::new(AtomicUsize::new(0));
    let private_hits_clone = private_hits.clone();
    let private_router = Router::new().route(
        "/v1/chat/completions",
        post(move |_body: Json<Value>| {
            let counter = private_hits_clone.clone();
            async move {
                counter.fetch_add(1, Ordering::SeqCst);
                Json(json!({
                    "model": "org-private-llm",
                    "choices": [{
                        "message": { "role": "assistant", "content": "private-ai-ok" }
                    }]
                }))
            }
        }),
    );
    let private_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let private_port = private_listener.local_addr().unwrap().port();
    let private_task = tokio::spawn(async move {
        let _ = axum::serve(private_listener, private_router).await;
    });

    let cloud_url = format!("http://127.0.0.1:{cloud_port}");
    let private_url = format!("http://127.0.0.1:{private_port}");

    // Gateway A: broken local + configured cloud & private endpoints
    let gw_broken = start_gateway(CoreConfig {
        ollama_base_url: Some(format!("http://127.0.0.1:{local_broken_port}")),
        cloud_base_url: Some(cloud_url.clone()),
        cloud_api_key: Some("sk-secret-do-not-leak".to_string()),
        private_ai_base_url: Some(private_url.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(isolated_test_policy_path("router-broken")),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway A should start");

    // Gateway B: healthy local + configured cloud endpoint
    let gw_healthy = start_gateway(CoreConfig {
        ollama_base_url: Some(format!("http://127.0.0.1:{local_ok_port}")),
        cloud_base_url: Some(cloud_url.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(isolated_test_policy_path("router-healthy")),
        ..CoreConfig::default()
    })
    .await
    .expect("gateway B should start");

    let client = reqwest::Client::new();

    // Verify GET /v1/runtime/policy reports flags without leaking API key
    let policy: Value = client
        .get(format!("{}/v1/runtime/policy", gw_broken.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(policy["ok"], true);
    assert_eq!(policy["cloudEndpointConfigured"], true);
    assert_eq!(policy["cloudApiKeyConfigured"], true);
    assert_eq!(policy["privateAiEndpointConfigured"], true);
    assert!(!policy.to_string().contains("sk-secret-do-not-leak"));

    // Case 1: local-only with broken local + cloudAuthorized=true -> 0 requests hit mock cloud!
    let res1: Value = client
        .post(format!("{}/v1/runtime/execute", gw_broken.url))
        .json(&json!({
            "capability": "text.generate",
            "executionMode": "local-only",
            "cloudAuthorized": true,
            "input": { "prompt": "secret local note" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(res1["ok"], false);
    assert_eq!(res1["errorCode"], "LOCAL_ONLY_CLOUD_BLOCKED");
    assert_eq!(res1["provenance"]["actualTarget"], "local");
    assert_eq!(res1["provenance"]["fallbackTriggered"], false);
    assert_eq!(res1["provenance"]["cloudAuthorized"], false);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // Case 1b: default preset is local-only -> per-request escalation (cloud-only / hybrid-ai / private-ai)
    // MUST be blocked with 0 cloud/private hits!
    for mode in ["cloud-only", "hybrid-ai", "private-ai"] {
        let esc: Value = client
            .post(format!("{}/v1/runtime/execute", gw_broken.url))
            .json(&json!({
                "capability": "text.generate",
                "executionMode": mode,
                "cloudAuthorized": true,
                "input": { "prompt": "cannot bypass preset A" }
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(esc["ok"], false, "preset A must block {mode}: {esc}");
        assert_eq!(esc["errorCode"], "LOCAL_ONLY_CLOUD_BLOCKED", "mode={mode}: {esc}");
        assert_eq!(esc["provenance"]["executionMode"], "local-only");
        assert_eq!(esc["provenance"]["actualTarget"], "local");
        assert_eq!(esc["provenance"]["cloudAuthorized"], false);
    }
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);
    assert_eq!(private_hits.load(Ordering::SeqCst), 0);

    // Explicitly switch both gateways to hybrid-cn before testing hybrid-ai routing
    for url in [&gw_broken.url, &gw_healthy.url] {
        let switched: Value = client
            .post(format!("{url}/v1/runtime/policy"))
            .json(&json!({ "preset": "hybrid-cn" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(switched["ok"], true);
        assert_eq!(switched["policy"]["preset"], "hybrid-cn");
    }

    // Case 2: hybrid-ai with healthy local -> succeeds locally, 0 requests hit mock cloud!
    let res2: Value = client
        .post(format!("{}/v1/runtime/execute", gw_healthy.url))
        .json(&json!({
            "capability": "text.generate",
            "executionMode": "hybrid-ai",
            "cloudAuthorized": true,
            "input": { "prompt": "hello local" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(res2["ok"], true);
    assert_eq!(res2["output"]["text"], "local-ok:hello local");
    assert_eq!(res2["provenance"]["actualTarget"], "local");
    assert_eq!(res2["provenance"]["fallbackTriggered"], false);
    assert_eq!(local_ok_hits.load(Ordering::SeqCst), 1);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // Case 3: hybrid-ai with broken local + cloudAuthorized=false -> CLOUD_AUTHORIZATION_REQUIRED, 0 cloud hits!
    let res3: Value = client
        .post(format!("{}/v1/runtime/execute", gw_broken.url))
        .json(&json!({
            "capability": "text.generate",
            "executionMode": "hybrid-ai",
            "cloudAuthorized": false,
            "input": { "prompt": "needs approval" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(res3["ok"], false);
    assert_eq!(res3["errorCode"], "CLOUD_AUTHORIZATION_REQUIRED");
    assert_eq!(res3["provenance"]["actualTarget"], "local");
    assert_eq!(res3["provenance"]["fallbackTriggered"], false);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // Case 3b: hybrid-ai with broken local + cloudAuthorized=true WITHOUT explicitUserCloudConsent=true
    // under active hybrid-cn PolicyStore fails closed locally with 0 cloud hits (B-01)!
    let res3b: Value = client
        .post(format!("{}/v1/runtime/execute", gw_broken.url))
        .json(&json!({
            "capability": "text.generate",
            "executionMode": "hybrid-ai",
            "cloudAuthorized": true,
            "cloudModel": "gpt-4o-mini",
            "input": { "prompt": "unconsented fallback blocked" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(res3b["ok"], false);
    assert_eq!(res3b["provenance"]["actualTarget"], "local");
    assert_eq!(res3b["provenance"]["fallbackTriggered"], false);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 0);

    // Case 4: hybrid-ai with broken local + cloudAuthorized=true + explicitUserCloudConsent=true -> falls back to mock cloud, cloud hits == 1!
    let res4: Value = client
        .post(format!("{}/v1/runtime/execute", gw_broken.url))
        .json(&json!({
            "capability": "text.generate",
            "executionMode": "hybrid-ai",
            "cloudAuthorized": true,
            "explicitUserCloudConsent": true,
            "cloudModel": "gpt-4o-mini",
            "input": { "prompt": "approved fallback" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(res4["ok"], true);
    assert_eq!(res4["output"]["text"], "cloud-fallback-ok");
    assert_eq!(res4["provenance"]["actualTarget"], "cloud");
    assert_eq!(res4["provenance"]["fallbackTriggered"], true);
    assert_eq!(res4["provenance"]["cloudAuthorized"], true);
    assert_eq!(res4["provenance"]["backend"], "cloud-openai-compat");
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 1);

    // Case 5: Configure chat.fast slot as private -> private-ai routes directly to mock private server
    let priv_policy: Value = client
        .post(format!("{}/v1/runtime/policy", gw_broken.url))
        .json(&json!({
            "preset": "custom",
            "slots": {
                "chat.fast": {
                    "target": "private",
                    "modelId": "org-private-llm"
                }
            }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(priv_policy["ok"], true);

    let res5: Value = client
        .post(format!("{}/v1/runtime/execute", gw_broken.url))
        .json(&json!({
            "capability": "text.generate",
            "executionMode": "private-ai",
            "input": { "prompt": "enterprise doc" }
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(res5["ok"], true);
    assert_eq!(res5["output"]["text"], "private-ai-ok");
    assert_eq!(res5["provenance"]["actualTarget"], "private");
    assert_eq!(res5["provenance"]["backend"], "private-ai");
    assert_eq!(res5["provenance"]["fallbackTriggered"], false);
    assert_eq!(private_hits.load(Ordering::SeqCst), 1);
    assert_eq!(cloud_hits.load(Ordering::SeqCst), 1);

    gw_broken.shutdown().await;
    gw_healthy.shutdown().await;
    local_ok_task.abort();
    local_broken_task.abort();
    cloud_task.abort();
    private_task.abort();
}

#[tokio::test]
async fn dual_upstream_routes_api_and_web_paths_and_handles_realtime_asr_locally() {
    use axum::extract::Request;

    async fn first_ws_frame(
        addr: std::net::SocketAddr,
        path: &str,
        request: Option<TungMsg>,
    ) -> TungMsg {
        tokio::time::timeout(std::time::Duration::from_secs(5), async {
            let (mut stream, _) = tokio_tungstenite::connect_async(format!("ws://{addr}{path}"))
                .await
                .unwrap_or_else(|e| panic!("WS connect failed for {path}: {e}"));
            if let Some(msg) = request {
                stream
                    .send(msg)
                    .await
                    .unwrap_or_else(|e| panic!("WS send failed for {path}: {e}"));
            }
            stream
                .next()
                .await
                .unwrap_or_else(|| panic!("WS closed before first frame for {path}"))
                .unwrap_or_else(|e| panic!("WS receive failed for {path}: {e}"))
        })
        .await
        .unwrap_or_else(|_| panic!("WS timed out waiting for first frame for {path}"))
    }

    async fn echo_ws_with_tag(tag: &'static str, req: Request) -> axum::response::Response {
        use axum::extract::FromRequestParts;
        use axum::response::IntoResponse;

        let path = req.uri().path().to_string();
        let (mut parts, _body) = req.into_parts();
        match WebSocketUpgrade::from_request_parts(&mut parts, &()).await {
            Ok(ws) => ws.on_upgrade(move |mut socket| async move {
                let _ = socket
                    .send(AxumMsg::Text(format!("{tag}:{path}").into()))
                    .await;
                let _ = socket.close().await;
            }),
            Err(_) => (StatusCode::OK, format!("{tag}-http:{path}")).into_response(),
        }
    }

    let api_router = Router::new()
        .route("/healthz", get(|| async { Json(json!({ "ok": true })) }))
        .fallback(|req: Request| async move { echo_ws_with_tag("api", req).await });
    let api_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let api_addr = api_listener.local_addr().unwrap();
    let api_task = tokio::spawn(async move {
        let _ = axum::serve(api_listener, api_router).await;
    });

    let web_router = Router::new()
        .fallback(|req: Request| async move { echo_ws_with_tag("web", req).await });
    let web_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let web_addr = web_listener.local_addr().unwrap();
    let web_task = tokio::spawn(async move {
        let _ = axum::serve(web_listener, web_router).await;
    });

    // This only checks the start handshake. Use a self-contained runtime layout
    // instead of relying on the developer's installed models.
    let root = std::env::temp_dir().join(format!("wsx-dual-ws-{}", Uuid::new_v4().simple()));
    let pack = root.join("models/sensevoice-small-int8");
    fs::create_dir_all(&pack).unwrap();
    let binary = pack.join(workspacex_core::voice::sherpa_binary_name());
    fs::write(&binary, "fixture").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&binary, fs::Permissions::from_mode(0o755)).unwrap();
    }
    fs::write(pack.join("model.int8.onnx"), "fixture").unwrap();
    fs::write(pack.join("tokens.txt"), "fixture").unwrap();
    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: format!("http://127.0.0.1:{}", api_addr.port()),
        web_upstream: Some(format!("http://127.0.0.1:{}", web_addr.port())),
        static_web_dir: None,
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(root.join("policy.json")),
        models_dir: Some(root.join("models")),
        ..CoreConfig::default()
    };
    let gw = start_gateway(cfg).await.expect("gateway should start");

    let proxied_api_ws_paths = [
        "/messaging/yjs",
        "/recording/sessions/sess-1/asr-stream",
        "/agent-runs/run-1/events",
        "/chat/asr-draft",
        "/chat/realtime-digital-human",
        "/whiteboards/550e8400-e29b-41d4-a716-446655440000/sync",
    ];

    for path in proxied_api_ws_paths {
        assert_eq!(
            first_ws_frame(gw.addr, path, None).await,
            TungMsg::Text(format!("api:{path}").into()),
            "WS path {path} must route to API upstream, not Web upstream"
        );
    }

    // Local ASR waits for the client to start even when a cloud upstream is configured.
    let asr_path = "/recording/realtime-asr/sessions/sess-1/captures/cap-1/stream";
    let start = TungMsg::Text(json!({ "type": "start" }).to_string().into());
    let frame = first_ws_frame(gw.addr, asr_path, Some(start)).await;
    let TungMsg::Text(text) = frame else {
        panic!("Expected ASR ready text frame for {asr_path}, got {frame:?}");
    };
    let ready: Value = serde_json::from_str(&text)
        .unwrap_or_else(|e| panic!("Invalid ASR response for {asr_path}: {text:?} ({e})"));
    assert_eq!(ready["type"], "ready");
    assert_eq!(ready["captureId"], "cap-1");

    // Next.js HMR WebSocket still routes to Web upstream.
    assert_eq!(
        first_ws_frame(gw.addr, "/_next/webpack-hmr", None).await,
        TungMsg::Text("web:/_next/webpack-hmr".into()),
        "Next.js HMR WS must stay on Web upstream"
    );

    // Regular HTTP pages under /chat and /whiteboards still route to Web upstream.
    let client = reqwest::Client::new();
    let chat_http = client
        .get(format!("{}/chat", gw.url))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert_eq!(chat_http, "web-http:/chat");

    let board_http = client
        .get(format!(
            "{}/whiteboards/550e8400-e29b-41d4-a716-446655440000",
            gw.url
        ))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert_eq!(
        board_http,
        "web-http:/whiteboards/550e8400-e29b-41d4-a716-446655440000"
    );

    gw.shutdown().await;
    api_task.abort();
    web_task.abort();
    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn knowledge_store_persists_across_gateway_restart_and_fails_closed_on_invalid_path() {
    let base_dir = std::env::temp_dir().join(format!(
        "wsx-core-knowledge-restart-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&base_dir);
    let db_path = base_dir.join("knowledge.sqlite");

    // 1. Start gateway #1 with persistent DB path and ingest a record.
    let cfg1 = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        knowledge_db_path: Some(db_path.clone()),
        policy_path: Some(base_dir.join("model-routing.json")),
        ..CoreConfig::default()
    };
    let gw1 = start_gateway(cfg1).await.expect("gateway #1 should start");
    let client = reqwest::Client::new();

    let ingest_res: Value = client
        .post(format!("{}/v1/knowledge/ingest", gw1.url))
        .json(&json!({
            "id": "ev-restart-1",
            "sourceId": "note-42",
            "modality": "text",
            "content": "Rust SQLite persistence survives restart",
            "vector": [1.0, 0.0]
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(ingest_res["ok"], true);

    let stats1: Value = client
        .get(format!("{}/v1/knowledge/stats", gw1.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(stats1["storageMode"], "file");
    assert_eq!(stats1["evidenceCount"], 1);
    gw1.shutdown().await;

    // 2. Restart gateway #2 pointing at the same DB file and verify the record still exists.
    let cfg2 = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        knowledge_db_path: Some(db_path.clone()),
        policy_path: Some(base_dir.join("model-routing.json")),
        ..CoreConfig::default()
    };
    let gw2 = start_gateway(cfg2).await.expect("gateway #2 should start");
    let stats2: Value = client
        .get(format!("{}/v1/knowledge/stats", gw2.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(stats2["storageMode"], "file");
    assert_eq!(stats2["evidenceCount"], 1);

    let search2: Value = client
        .post(format!("{}/v1/knowledge/search", gw2.url))
        .json(&json!({
            "queryText": "survives restart",
            "queryVector": [1.0, 0.0],
            "topK": 5
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(search2["ok"], true);
    assert_eq!(search2["hits"][0]["id"], "ev-restart-1");
    gw2.shutdown().await;

    // 3. Invalid DB path (parent is a regular file) must fail closed, never fall back to memory.
    let blocking_file = base_dir.join("blocking-file");
    fs::write(&blocking_file, b"not-a-directory").unwrap();
    let cfg_bad = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        knowledge_db_path: Some(blocking_file.join("knowledge.sqlite")),
        policy_path: Some(base_dir.join("model-routing.json")),
        ..CoreConfig::default()
    };
    let err = match start_gateway(cfg_bad).await {
        Ok(gw) => {
            gw.shutdown().await;
            panic!("gateway must fail closed when knowledge DB path cannot be opened");
        }
        Err(e) => e,
    };
    assert!(
        err.to_string().contains("fail-closed"),
        "expected fail-closed error, got: {err}"
    );

    let _ = fs::remove_dir_all(&base_dir);
}

#[tokio::test]
async fn rust_readonly_canvas_templates_enforces_auth_org_team_scope_and_contract_parity() {
    use workspacex_core::{
        start_gateway_with_template_store, CanvasTemplateListing, CanvasTemplateRecord,
        OrgMembership, OrgRole, PrincipalSession, SectionDef, SqliteCanvasTemplateStore,
        TemplateStatus, TemplateVisibility,
    };

    let store = Arc::new(SqliteCanvasTemplateStore::open_in_memory().unwrap());
    store
        .upsert_session(
            "tok-alice",
            &PrincipalSession {
                user_id: "u-alice".to_string(),
                org_id: "org-a".to_string(),
            },
        )
        .unwrap();
    store
        .upsert_membership(&OrgMembership {
            user_id: "u-alice".to_string(),
            org_id: "org-a".to_string(),
            org_role: OrgRole::Member,
            team_id: Some("team-design".to_string()),
        })
        .unwrap();

    let make_listing =
        |key: &str, status: TemplateStatus, visibility: TemplateVisibility, platform: bool| {
            CanvasTemplateListing {
                key: key.to_string(),
                display_name: format!("Template {key}"),
                version: 1,
                status,
                builtin: platform,
                visibility,
                underlying_type: "canvas".to_string(),
                sections: vec![SectionDef {
                    section_id: "sec-1".to_string(),
                    key: Some("summary".to_string()),
                    name: "Summary".to_string(),
                    field_type: Some("短文本".to_string()),
                    ai_hint: Some("Summarize key points".to_string()),
                    order: 0,
                    required: true,
                    capacity: Some(5),
                    layout: None,
                    content: None,
                    color: None,
                    font_size: None,
                }],
                usage_count: 3,
                tags: vec!["pilot".to_string()],
                title: "Pilot Title".to_string(),
                footer: "".to_string(),
                prompt_text: "".to_string(),
                recommend_after: vec![],
                size: "A1".to_string(),
                grid_cols: 12,
                grid_rows: 8,
                platform,
            }
        };

    // Org A: published org-wide, draft org-wide, archived org-wide, published team-design, published team-other.
    store
        .upsert_template(
            "t1",
            &CanvasTemplateRecord {
                org_id: Some("org-a".to_string()),
                owner_team_id: None,
                listing: make_listing(
                    "org-a-pub",
                    TemplateStatus::Published,
                    TemplateVisibility::OrgWide,
                    false,
                ),
            },
        )
        .unwrap();
    store
        .upsert_template(
            "t2",
            &CanvasTemplateRecord {
                org_id: Some("org-a".to_string()),
                owner_team_id: None,
                listing: make_listing(
                    "org-a-draft",
                    TemplateStatus::Draft,
                    TemplateVisibility::OrgWide,
                    false,
                ),
            },
        )
        .unwrap();
    store
        .upsert_template(
            "t3",
            &CanvasTemplateRecord {
                org_id: Some("org-a".to_string()),
                owner_team_id: None,
                listing: make_listing(
                    "org-a-archived",
                    TemplateStatus::Archived,
                    TemplateVisibility::OrgWide,
                    false,
                ),
            },
        )
        .unwrap();
    store
        .upsert_template(
            "t4",
            &CanvasTemplateRecord {
                org_id: Some("org-a".to_string()),
                owner_team_id: Some("team-design".to_string()),
                listing: make_listing(
                    "org-a-team-design",
                    TemplateStatus::Published,
                    TemplateVisibility::TeamOnly,
                    false,
                ),
            },
        )
        .unwrap();
    store
        .upsert_template(
            "t5",
            &CanvasTemplateRecord {
                org_id: Some("org-a".to_string()),
                owner_team_id: Some("team-secret".to_string()),
                listing: make_listing(
                    "org-a-team-secret",
                    TemplateStatus::Published,
                    TemplateVisibility::TeamOnly,
                    false,
                ),
            },
        )
        .unwrap();
    // Org B: must never leak to Org A member.
    store
        .upsert_template(
            "t6",
            &CanvasTemplateRecord {
                org_id: Some("org-b".to_string()),
                owner_team_id: None,
                listing: make_listing(
                    "org-b-secret",
                    TemplateStatus::Published,
                    TemplateVisibility::OrgWide,
                    false,
                ),
            },
        )
        .unwrap();
    // Platform read-only template: visible to any authenticated org member.
    store
        .upsert_template(
            "t7",
            &CanvasTemplateRecord {
                org_id: None,
                owner_team_id: None,
                listing: make_listing(
                    "platform-persona",
                    TemplateStatus::Published,
                    TemplateVisibility::OrgWide,
                    true,
                ),
            },
        )
        .unwrap();

    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(isolated_test_policy_path("canvas-templates")),
        ..CoreConfig::default()
    };
    let gw = start_gateway_with_template_store(cfg, store)
        .await
        .expect("gateway with template store should start");
    let client = reqwest::Client::new();

    // 1. Missing bearer -> 401
    let res_unauth = client
        .get(format!("{}/v1/canvas/templates?orgId=org-a", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(res_unauth.status(), StatusCode::UNAUTHORIZED);

    // 2. Non-member org -> 403
    let res_forbid = client
        .get(format!("{}/v1/canvas/templates?orgId=org-b", gw.url))
        .bearer_auth("tok-alice")
        .send()
        .await
        .unwrap();
    assert_eq!(res_forbid.status(), StatusCode::FORBIDDEN);

    // 3. Invalid forBinding literal ("1") -> 400
    let res_bad = client
        .get(format!(
            "{}/v1/canvas/templates?orgId=org-a&forBinding=1",
            gw.url
        ))
        .bearer_auth("tok-alice")
        .send()
        .await
        .unwrap();
    assert_eq!(res_bad.status(), StatusCode::BAD_REQUEST);

    // 4. Default listing excludes archived, excludes other org, excludes other team's team-only, includes own team + platform.
    let res_default: Value = client
        .get(format!("{}/v1/canvas/templates?orgId=org-a", gw.url))
        .bearer_auth("tok-alice")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let keys: Vec<&str> = res_default["templates"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["key"].as_str().unwrap())
        .collect();
    assert_eq!(
        keys,
        vec![
            "org-a-draft",
            "org-a-pub",
            "org-a-team-design",
            "platform-persona"
        ]
    );
    // Verify camelCase contract fields on returned listing.
    let first = &res_default["templates"][0];
    assert_eq!(first["displayName"], "Template org-a-draft");
    assert_eq!(first["gridCols"], 12);
    assert_eq!(first["gridRows"], 8);
    assert_eq!(first["size"], "A1");
    assert_eq!(first["sections"][0]["sectionId"], "sec-1");

    // 5. forBinding=true returns ONLY published templates (excludes draft & archived).
    let res_bind: Value = client
        .get(format!(
            "{}/v1/canvas/templates?orgId=org-a&forBinding=true",
            gw.url
        ))
        .bearer_auth("tok-alice")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let bind_keys: Vec<&str> = res_bind["templates"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["key"].as_str().unwrap())
        .collect();
    assert_eq!(
        bind_keys,
        vec!["org-a-pub", "org-a-team-design", "platform-persona"]
    );

    // 6. forBinding=true & filter=archived -> empty [] (I-5 wins).
    let res_conflict: Value = client
        .get(format!(
            "{}/v1/canvas/templates?orgId=org-a&forBinding=true&filter=archived",
            gw.url
        ))
        .bearer_auth("tok-alice")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(res_conflict["templates"].as_array().unwrap().len(), 0);

    // 7. filter=archived returns ONLY archived.
    let res_arch: Value = client
        .get(format!(
            "{}/v1/canvas/templates?orgId=org-a&filter=archived",
            gw.url
        ))
        .bearer_auth("tok-alice")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let arch_keys: Vec<&str> = res_arch["templates"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["key"].as_str().unwrap())
        .collect();
    assert_eq!(arch_keys, vec!["org-a-archived"]);

    gw.shutdown().await;
}

#[tokio::test]
async fn gateway_mounts_aidt_studio_static_and_proxies_aidt_engine_http_and_ws() {
    let client = reqwest::Client::new();

    // 1. Unconfigured gateway returns 503 with specific error codes for /_aidt and /_aidt/api.
    let gw_unconfigured = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(isolated_test_policy_path("aidt-unconfigured")),
        ..CoreConfig::default()
    })
    .await
    .expect("unconfigured gateway should start");

    let api_503 = client
        .get(format!("{}/_aidt/api/health", gw_unconfigured.url))
        .send()
        .await
        .unwrap();
    assert_eq!(api_503.status(), StatusCode::SERVICE_UNAVAILABLE);
    let api_503_body: Value = api_503.json().await.unwrap();
    assert_eq!(api_503_body["ok"], false);
    assert_eq!(api_503_body["error"], "AIDT_ENGINE_NOT_CONFIGURED");

    let studio_503 = client
        .get(format!("{}/_aidt/index.html", gw_unconfigured.url))
        .send()
        .await
        .unwrap();
    assert_eq!(studio_503.status(), StatusCode::SERVICE_UNAVAILABLE);
    let studio_503_body: Value = studio_503.json().await.unwrap();
    assert_eq!(studio_503_body["ok"], false);
    assert_eq!(studio_503_body["error"], "AIDT_STUDIO_NOT_CONFIGURED");
    gw_unconfigured.shutdown().await;

    // 2. Spin up mock AIDT Engine upstream (HTTP /api/health + WS /api/voice-duplex).
    let aidt_router = Router::new()
        .route(
            "/api/health",
            get(
                |Query(q): Query<std::collections::HashMap<String, String>>| async move {
                    Json(json!({
                        "ok": true,
                        "service": "aidt-engine",
                        "stripped_path": "/api/health",
                        "query": q
                    }))
                },
            ),
        )
        .route(
            "/api/voice-duplex",
            get(|ws: WebSocketUpgrade| async move {
                ws.on_upgrade(|mut socket| async move {
                    while let Some(Ok(msg)) = socket.recv().await {
                        match msg {
                            AxumMsg::Text(t) => {
                                let _ = socket
                                    .send(AxumMsg::Text(format!("aidt-duplex:{t}").into()))
                                    .await;
                            }
                            AxumMsg::Close(_) => break,
                            _ => {}
                        }
                    }
                })
            }),
        );
    let aidt_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let aidt_addr = aidt_listener.local_addr().unwrap();
    let aidt_task = tokio::spawn(async move {
        let _ = axum::serve(aidt_listener, aidt_router).await;
    });

    // 3. Create temporary AIDT Studio static directory.
    let aidt_dir =
        std::env::temp_dir().join(format!("wsx-core-aidt-studio-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&aidt_dir);
    fs::create_dir_all(aidt_dir.join("assets")).unwrap();
    fs::create_dir_all(aidt_dir.join("academy-audio")).unwrap();
    fs::write(
        aidt_dir.join("index.html"),
        "<!doctype html><html><body>AIDT Studio SPA</body></html>",
    )
    .unwrap();
    fs::write(
        aidt_dir.join("assets").join("studio.js"),
        "console.log('aidt-studio-ok');",
    )
    .unwrap();
    fs::write(
        aidt_dir.join("academy-audio").join("vid-diamond-0-zh.m4a"),
        b"fake-m4a-bytes",
    )
    .unwrap();

    // 4. Start gateway with both aidt_upstream and aidt_static_dir configured.
    let gw = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        aidt_upstream: Some(format!("http://127.0.0.1:{}", aidt_addr.port())),
        aidt_static_dir: Some(aidt_dir.clone()),
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(isolated_test_policy_path("aidt-configured")),
        ..CoreConfig::default()
    })
    .await
    .expect("configured gateway should start");

    // 5. Verify /_aidt redirect, /_aidt/index.html, static asset, media 200/404, and SPA fallback.
    let no_redirect_client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap();
    let bare_redir = no_redirect_client
        .get(format!("{}/_aidt?view=academy", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(bare_redir.status(), StatusCode::PERMANENT_REDIRECT);
    assert_eq!(
        bare_redir
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok()),
        Some("/_aidt/?view=academy")
    );

    let index_resp = client
        .get(format!("{}/_aidt/index.html", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(index_resp.status(), StatusCode::OK);
    let index_html = index_resp.text().await.unwrap();
    assert!(index_html.contains("AIDT Studio SPA"));

    let media_ok = client
        .get(format!("{}/_aidt/academy-audio/vid-diamond-0-zh.m4a", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(media_ok.status(), StatusCode::OK);
    assert_eq!(media_ok.bytes().await.unwrap().as_ref(), b"fake-m4a-bytes");

    let media_404 = client
        .get(format!("{}/_aidt/academy-audio/missing.m4a", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(media_404.status(), StatusCode::NOT_FOUND);

    let asset_js = client
        .get(format!("{}/_aidt/assets/studio.js", gw.url))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(asset_js.contains("aidt-studio-ok"));

    let spa_fallback = client
        .get(format!("{}/_aidt/sessions/live-1", gw.url))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(spa_fallback.contains("AIDT Studio SPA"));

    // 6. Verify /_aidt/api/health reverse-proxy with /_aidt prefix stripping.
    let health_resp: Value = client
        .get(format!("{}/_aidt/api/health?probe=1", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health_resp["ok"], true);
    assert_eq!(health_resp["service"], "aidt-engine");
    assert_eq!(health_resp["stripped_path"], "/api/health");
    assert_eq!(health_resp["query"]["probe"], "1");

    // 7. Verify /_aidt/api/voice-duplex WebSocket proxy with /_aidt prefix stripping.
    let ws_url = format!("ws://127.0.0.1:{}/_aidt/api/voice-duplex", gw.addr.port());
    let (mut ws_stream, _) = tokio_tungstenite::connect_async(&ws_url)
        .await
        .expect("AIDT WS upgrade should succeed");
    ws_stream
        .send(TungMsg::Text("ping-voice".into()))
        .await
        .unwrap();
    let reply = ws_stream.next().await.unwrap().unwrap();
    assert_eq!(reply, TungMsg::Text("aidt-duplex:ping-voice".into()));
    let _ = ws_stream.close(None).await;

    gw.shutdown().await;
    aidt_task.abort();
    let _ = fs::remove_dir_all(&aidt_dir);
}

#[tokio::test]
async fn bl_029_isolated_mode_blocks_update_network_and_confines_knowledge_db_to_temp_root() {
    let trap_hits = Arc::new(AtomicUsize::new(0));
    let trap_hits_srv = trap_hits.clone();
    let trap_router = Router::new().route(
        "/latest.json",
        get(move || {
            let counter = trap_hits_srv.clone();
            async move {
                counter.fetch_add(1, Ordering::SeqCst);
                Json(json!({ "version": "9.9.9" }))
            }
        }),
    );
    let trap_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let trap_addr = trap_listener.local_addr().unwrap();
    let trap_task = tokio::spawn(async move {
        let _ = axum::serve(trap_listener, trap_router).await;
    });

    let uniq = format!(
        "wsx-core-bl029-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let tmp_root = std::env::temp_dir().join(uniq);
    let iso_root = tmp_root.join("iso");
    let outside_dir = tmp_root.join("outside-synth");
    fs::create_dir_all(iso_root.join("workspacex")).unwrap();
    fs::create_dir_all(&outside_dir).unwrap();
    let iso_kb_path = iso_root.join("workspacex").join("knowledge.db");

    let gw = start_gateway(CoreConfig {
        isolated_mode: true,
        update_manifest_url: format!("http://{trap_addr}/latest.json"),
        knowledge_db_path: Some(iso_kb_path.clone()),
        policy_path: Some(iso_root.join("workspacex").join("model-routing.json")),
        models_dir: Some(iso_root.join("models")),
        update_download_dir: Some(iso_root.join("downloads")),
        web_hotfix_data_dir: Some(iso_root.join("web-hotfix")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let client = reqwest::Client::new();

    // 1. Health reports isolated_mode = true
    let health: Value = client
        .get(format!("{}/_core/health", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health["isolated_mode"], true);

    // 2. All update & hotfix routes must return 403 Forbidden with ZERO hits on trap manifest server
    let chk = client
        .get(format!("{}/_core/update-check", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(chk.status(), reqwest::StatusCode::FORBIDDEN);

    let dl = client
        .post(format!("{}/_core/update-download", gw.url))
        .json(&json!({
            "url": format!("http://{trap_addr}/WorkspaceX-0.3.24-arm64.dmg"),
            "expected_sha256": "a".repeat(64)
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(dl.status(), reqwest::StatusCode::FORBIDDEN);

    let inst = client
        .post(format!("{}/_core/update-install", gw.url))
        .json(&json!({ "dry_run": true }))
        .send()
        .await
        .unwrap();
    assert_eq!(inst.status(), reqwest::StatusCode::FORBIDDEN);

    let hotfix = client
        .post(format!("{}/_core/web-hotfix/apply", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(hotfix.status(), reqwest::StatusCode::FORBIDDEN);

    assert_eq!(trap_hits.load(Ordering::SeqCst), 0, "isolated mode must send 0 manifest requests");

    // 3. Dynamic knowledge DB write stays strictly inside iso_root/workspacex/knowledge.db
    let ingest = client
        .post(format!("{}/v1/knowledge/ingest", gw.url))
        .json(&json!({
            "id": "synth-bl029-1",
            "sourceId": "synth-src-1",
            "modality": "text",
            "content": "Synthetic isolated knowledge verification payload",
            "simulated": true
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(ingest.status(), reqwest::StatusCode::OK);
    assert!(iso_kb_path.is_file(), "isolated knowledge.db must be created inside temp iso root");
    assert_eq!(
        fs::read_dir(&outside_dir).unwrap().count(),
        0,
        "zero files may be created outside isolated root"
    );

    gw.shutdown().await;
    trap_task.abort();
    let _ = fs::remove_dir_all(&tmp_root);
}
