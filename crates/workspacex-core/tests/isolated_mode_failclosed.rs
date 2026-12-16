use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use reqwest::StatusCode;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig};

static ENV_LOCK: Mutex<()> = Mutex::new(());

struct EnvGuard {
    saved: Vec<(String, Option<String>)>,
}

impl EnvGuard {
    fn new(keys: &[&str]) -> Self {
        let saved = keys
            .iter()
            .map(|k| ((*k).to_string(), std::env::var(k).ok()))
            .collect();
        Self { saved }
    }

    fn set(&self, key: &str, value: &str) {
        std::env::set_var(key, value);
    }

    fn remove(&self, key: &str) {
        std::env::remove_var(key);
    }
}

impl Drop for EnvGuard {
    fn drop(&mut self) {
        for (k, v) in &self.saved {
            match v {
                Some(val) => std::env::set_var(k, val),
                None => std::env::remove_var(k),
            }
        }
    }
}

fn temp_test_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "wsx-isolated-failclosed-{tag}-{}",
        Uuid::new_v4().simple()
    ));
    let _ = std::fs::create_dir_all(&dir);
    dir
}

#[test]
fn core_config_from_env_fails_closed_in_isolated_mode() {
    let _lock = ENV_LOCK.lock().unwrap();
    let guard = EnvGuard::new(&[
        "WORKSPACEX_ISOLATED_MODE",
        "WORKSPACEX_API_UPSTREAM",
        "WORKSPACEX_WEB_UPSTREAM",
        "OLLAMA_HOST",
        "WORKSPACEX_ISOLATED_OLLAMA_URL",
    ]);

    guard.set("WORKSPACEX_ISOLATED_MODE", "1");
    guard.remove("WORKSPACEX_API_UPSTREAM");
    guard.remove("WORKSPACEX_WEB_UPSTREAM");
    guard.remove("WORKSPACEX_ISOLATED_OLLAMA_URL");
    guard.set("OLLAMA_HOST", "http://127.0.0.1:41434");

    let cfg = CoreConfig::from_env();
    assert!(cfg.isolated_mode, "isolated_mode should be true");
    assert_eq!(
        cfg.api_upstream, "",
        "isolated_mode must clear default 127.0.0.1:3200 api_upstream when unset"
    );
    assert_eq!(
        cfg.web_upstream, None,
        "isolated_mode must clear default 127.0.0.1:3100 web_upstream when unset"
    );
    assert_eq!(
        cfg.ollama_base_url, None,
        "isolated_mode must NEVER inherit OLLAMA_HOST"
    );
    assert_eq!(cfg.update_manifest_url, "");

    // Explicit isolated Ollama override is honored while OLLAMA_HOST is still ignored.
    guard.set("WORKSPACEX_ISOLATED_OLLAMA_URL", "http://127.0.0.1:49999/");
    guard.set("WORKSPACEX_API_UPSTREAM", "http://127.0.0.1:43200/");
    guard.set("WORKSPACEX_WEB_UPSTREAM", "http://127.0.0.1:43100/");
    let cfg_override = CoreConfig::from_env();
    assert_eq!(cfg_override.api_upstream, "http://127.0.0.1:43200");
    assert_eq!(
        cfg_override.web_upstream.as_deref(),
        Some("http://127.0.0.1:43100")
    );
    assert_eq!(
        cfg_override.ollama_base_url.as_deref(),
        Some("http://127.0.0.1:49999")
    );
}

#[tokio::test]
async fn isolated_gateway_makes_zero_probes_to_ollama_host_and_fails_closed_on_unconfigured_upstreams()
{
    let _lock = ENV_LOCK.lock().unwrap();

    // Synthetic TCP listener pretending to be host OLLAMA_HOST.
    let ollama_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_addr = ollama_listener.local_addr().unwrap();
    let ollama_accepts = Arc::new(AtomicUsize::new(0));
    let accepts_clone = Arc::clone(&ollama_accepts);
    let ollama_task = tokio::spawn(async move {
        loop {
            match ollama_listener.accept().await {
                Ok((_stream, _)) => {
                    accepts_clone.fetch_add(1, Ordering::SeqCst);
                }
                Err(_) => break,
            }
        }
    });

    let guard = EnvGuard::new(&[
        "OLLAMA_HOST",
        "WORKSPACEX_ISOLATED_MODE",
        "WORKSPACEX_API_UPSTREAM",
        "WORKSPACEX_WEB_UPSTREAM",
        "WORKSPACEX_ISOLATED_OLLAMA_URL",
    ]);
    guard.set("OLLAMA_HOST", &format!("http://{ollama_addr}"));
    guard.set("WORKSPACEX_ISOLATED_MODE", "1");
    guard.remove("WORKSPACEX_API_UPSTREAM");
    guard.remove("WORKSPACEX_WEB_UPSTREAM");
    guard.remove("WORKSPACEX_ISOLATED_OLLAMA_URL");

    let temp_root = temp_test_dir("gateway");
    let models_dir = temp_root.join("models");
    let _ = std::fs::create_dir_all(&models_dir);

    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        web_upstream: None,
        static_web_dir: None,
        ollama_base_url: None,
        isolated_mode: true,
        update_manifest_url: String::new(),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(temp_root.join("policy.json")),
        models_dir: Some(models_dir),
        update_download_dir: Some(temp_root.join("updates")),
        web_hotfix_data_dir: Some(temp_root.join("hotfix")),
        ..CoreConfig::default()
    };

    let gw = start_gateway(cfg).await.unwrap();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    // 1. GET /_core/models/status must return 200 with ollama_running: false and 0 TCP probes.
    let models_resp = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(models_resp.status(), StatusCode::OK);
    let models_body: Value = models_resp.json().await.unwrap();
    assert_eq!(models_body["ok"], json!(true));
    assert_eq!(models_body["isolated_mode"], json!(true));
    assert_eq!(models_body["ollama_running"], json!(false));
    assert_eq!(models_body["ollama_url"], Value::Null);

    // 2. GET /_core/status must return 200 with api_reachable: false, web_reachable: false, 0 probes.
    let status_resp = client
        .get(format!("{}/_core/status", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(status_resp.status(), StatusCode::OK);
    let status_body: Value = status_resp.json().await.unwrap();
    assert_eq!(status_body["api_upstream"], json!(""));
    assert_eq!(status_body["api_reachable"], json!(false));
    assert_eq!(status_body["web_reachable"], json!(false));

    // 3. GET /api/health and GET /api/projects must fail closed (503) with 0 TCP probes.
    for api_path in ["/api/health", "/api/projects"] {
        let resp = client
            .get(format!("{}{}", gw.url, api_path))
            .send()
            .await
            .unwrap();
        assert_eq!(
            resp.status(),
            StatusCode::SERVICE_UNAVAILABLE,
            "{api_path} must fail closed with 503 when api_upstream is unconfigured"
        );
        let body: Value = resp.json().await.unwrap();
        assert_eq!(body["error"], json!("API_UPSTREAM_NOT_CONFIGURED"));
        assert_eq!(body["isolated_mode"], json!(true));
    }

    // 4. POST /_core/models/start-ollama and /_core/models/chat must fail closed with 0 TCP probes.
    let start_resp = client
        .post(format!("{}/_core/models/start-ollama", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(start_resp.status(), StatusCode::FORBIDDEN);

    let chat_resp = client
        .post(format!("{}/_core/models/chat", gw.url))
        .json(&json!({
            "messages": [{ "role": "user", "content": "hello" }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(chat_resp.status(), StatusCode::SERVICE_UNAVAILABLE);

    // Allow any stray async task a brief moment to settle, then assert 0 accepted TCP connections.
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        ollama_accepts.load(Ordering::SeqCst),
        0,
        "isolated_mode must make 0 TCP connections to synthetic OLLAMA_HOST listener"
    );

    gw.shutdown().await;
    ollama_task.abort();
    let _ = std::fs::remove_dir_all(&temp_root);
}

#[tokio::test]
async fn isolated_gateway_rejects_default_ollama_port_11434() {
    let temp_root = temp_test_dir("block-11434");
    let models_dir = temp_root.join("models");
    let _ = std::fs::create_dir_all(&models_dir);

    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        web_upstream: None,
        static_web_dir: None,
        ollama_base_url: Some("http://127.0.0.1:11434".to_string()),
        isolated_mode: true,
        update_manifest_url: String::new(),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(temp_root.join("policy.json")),
        models_dir: Some(models_dir),
        update_download_dir: Some(temp_root.join("updates")),
        web_hotfix_data_dir: Some(temp_root.join("hotfix")),
        ..CoreConfig::default()
    };

    let gw = start_gateway(cfg).await.unwrap();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    let resp = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.unwrap();
    assert_eq!(body["isolated_mode"], json!(true));
    assert_eq!(body["ollama_running"], json!(false));
    assert_eq!(body["ollama_url"], Value::Null);

    gw.shutdown().await;
    let _ = std::fs::remove_dir_all(&temp_root);
}

#[test]
fn macos_seatbelt_template_denies_wildcard_localhost_and_host_default_ports() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let tmpl_path = manifest_dir
        .join("..")
        .join("..")
        .join("apps")
        .join("desktop-tauri")
        .join("scripts")
        .join("isolated-preview.sb.tmpl");
    let content = std::fs::read_to_string(&tmpl_path)
        .unwrap_or_else(|e| panic!("failed to read {}: {e}", tmpl_path.display()));

    assert!(
        !content.contains("localhost:*"),
        "isolated-preview.sb.tmpl must not allow wildcard localhost:*"
    );
    assert!(
        !content.contains("127.0.0.1:*"),
        "isolated-preview.sb.tmpl must not allow wildcard 127.0.0.1:*"
    );
    assert!(
        content.contains("(deny network-outbound)"),
        "isolated-preview.sb.tmpl must deny network-outbound by default"
    );
    for placeholder in [
        "\"localhost:__CORE_GATEWAY_PORT__\"",
        "\"localhost:__AIDT_ENGINE_PORT__\"",
        "\"localhost:__WEB_STANDALONE_PORT__\"",
    ] {
        assert!(
            content.contains(placeholder),
            "isolated-preview.sb.tmpl must contain explicit port placeholder {placeholder}"
        );
    }
    for denied_port in ["localhost:11434", "localhost:3200", "localhost:3100"] {
        assert!(
            content.contains(denied_port),
            "isolated-preview.sb.tmpl must explicitly deny host port {denied_port}"
        );
    }
}

async fn spawn_counting_tcp_listener() -> (
    std::net::SocketAddr,
    Arc<AtomicUsize>,
    tokio::task::JoinHandle<()>,
) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let hits = Arc::new(AtomicUsize::new(0));
    let hits_clone = Arc::clone(&hits);
    let task = tokio::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((_stream, _)) => {
                    hits_clone.fetch_add(1, Ordering::SeqCst);
                }
                Err(_) => break,
            }
        }
    });
    (addr, hits, task)
}

async fn spawn_http_json_mock(
    body_json: &'static str,
) -> (
    std::net::SocketAddr,
    Arc<AtomicUsize>,
    tokio::task::JoinHandle<()>,
) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let hits = Arc::new(AtomicUsize::new(0));
    let hits_clone = Arc::clone(&hits);
    let task = tokio::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((mut stream, _)) => {
                    hits_clone.fetch_add(1, Ordering::SeqCst);
                    let mut buf = [0u8; 2048];
                    let _ = stream.read(&mut buf).await;
                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body_json.len(),
                        body_json
                    );
                    let _ = stream.write_all(response.as_bytes()).await;
                    let _ = stream.shutdown().await;
                }
                Err(_) => break,
            }
        }
    });
    (addr, hits, task)
}

fn isolated_test_config(temp_root: &std::path::Path) -> CoreConfig {
    let models_dir = temp_root.join("models");
    let _ = std::fs::create_dir_all(&models_dir);
    CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        web_upstream: None,
        static_web_dir: None,
        aidt_upstream: None,
        ollama_base_url: None,
        isolated_mode: true,
        isolated_allowed_ollama_port: None,
        isolated_allowed_ollama_urls: Vec::new(),
        isolated_allowed_upstreams: Vec::new(),
        update_manifest_url: String::new(),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(temp_root.join("policy.json")),
        models_dir: Some(models_dir),
        update_download_dir: Some(temp_root.join("updates")),
        web_hotfix_data_dir: Some(temp_root.join("hotfix")),
        ..CoreConfig::default()
    }
}

#[tokio::test]
async fn isolated_direct_config_rejects_unregistered_loopback_ollama_with_zero_hits() {
    let (ollama_addr, ollama_hits, ollama_task) = spawn_counting_tcp_listener().await;
    let temp_root = temp_test_dir("unregistered-ollama");

    let mut cfg = isolated_test_config(&temp_root);
    cfg.ollama_base_url = Some(format!("http://{ollama_addr}"));
    // Explicitly empty allowlist: even loopback ephemeral Ollama MUST fail closed.
    cfg.isolated_allowed_ollama_urls = Vec::new();

    let gw = start_gateway(cfg).await.unwrap();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    let status_resp = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(status_resp.status(), StatusCode::OK);
    let status_body: Value = status_resp.json().await.unwrap();
    assert_eq!(status_body["isolated_mode"], json!(true));
    assert_eq!(status_body["ollama_running"], json!(false));
    assert_eq!(status_body["ollama_url"], Value::Null);
    assert_eq!(
        status_body["ollama_error"],
        json!("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
    );

    let start_resp = client
        .post(format!("{}/_core/models/start-ollama", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(start_resp.status(), StatusCode::FORBIDDEN);
    let start_body: Value = start_resp.json().await.unwrap();
    assert_eq!(
        start_body["errorCode"],
        json!("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
    );

    let chat_resp = client
        .post(format!("{}/_core/models/chat", gw.url))
        .json(&json!({
            "messages": [{ "role": "user", "content": "ping" }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(chat_resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    let chat_body: Value = chat_resp.json().await.unwrap();
    assert_eq!(
        chat_body["errorCode"],
        json!("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
    );

    let invoke_resp = client
        .post(format!("{}/v1/capabilities/invoke", gw.url))
        .json(&json!({
            "capability": "chat",
            "executionMode": "local-only",
            "input": { "prompt": "ping" }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(invoke_resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    let invoke_body: Value = invoke_resp.json().await.unwrap();
    assert_eq!(
        invoke_body["errorCode"],
        json!("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
    );

    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        ollama_hits.load(Ordering::SeqCst),
        0,
        "unregistered loopback Ollama target must receive 0 HTTP/TCP hits in isolated mode"
    );

    gw.shutdown().await;
    ollama_task.abort();
    let _ = std::fs::remove_dir_all(&temp_root);
}

#[tokio::test]
async fn isolated_unreachable_ollama_fails_closed_without_spawning_subprocess() {
    // Bind and drop an ephemeral port so it is guaranteed closed/unreachable.
    let closed_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let closed_addr = closed_listener.local_addr().unwrap();
    drop(closed_listener);

    let closed_url = format!("http://{closed_addr}");
    let temp_root = temp_test_dir("unreachable-ollama-no-spawn");

    let mut cfg = isolated_test_config(&temp_root);
    cfg.ollama_base_url = Some(closed_url);
    // Allowlist the unreachable ephemeral port via isolated_allowed_ollama_port so request-time
    // validation passes and start-ollama reaches the post-probe subprocess spawn guard.
    cfg.isolated_allowed_ollama_port = Some(closed_addr.port());

    let gw = start_gateway(cfg).await.unwrap();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    let resp = client
        .post(format!("{}/_core/models/start-ollama", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    let body: Value = resp.json().await.unwrap();
    assert_eq!(body["ok"], json!(false));
    assert_eq!(body["isolated_mode"], json!(true));
    assert_eq!(body["ollama_running"], json!(false));
    assert_eq!(body["started"], json!(false));
    assert_eq!(body["errorCode"], json!("ISOLATED_SUBPROCESS_BLOCKED"));

    gw.shutdown().await;
    let _ = std::fs::remove_dir_all(&temp_root);
}

#[tokio::test]
async fn isolated_allowed_ollama_port_env_and_field_enforce_exact_non_11434_port() {
    let (allowed_addr, allowed_hits, allowed_task) =
        spawn_http_json_mock(r#"{"models":[{"name":"qwen2.5:7b"}]}"#).await;
    let (other_addr, other_hits, other_task) = spawn_counting_tcp_listener().await;

    let temp_root = temp_test_dir("allowed-ollama-port");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    // 1. Matching non-11434 isolated_allowed_ollama_port succeeds without needing URL allowlist.
    let mut cfg_ok = isolated_test_config(&temp_root.join("ok"));
    cfg_ok.ollama_base_url = Some(format!("http://{allowed_addr}"));
    cfg_ok.isolated_allowed_ollama_port = Some(allowed_addr.port());

    let gw_ok = start_gateway(cfg_ok).await.unwrap();
    let status_ok: Value = client
        .get(format!("{}/_core/models/status", gw_ok.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(status_ok["ollama_running"], json!(true));
    assert_eq!(status_ok["models"], json!(["qwen2.5:7b"]));
    assert!(allowed_hits.load(Ordering::SeqCst) >= 1);
    gw_ok.shutdown().await;

    // 2. Mismatched isolated_allowed_ollama_port fails closed with 0 hits.
    let mut cfg_mismatch = isolated_test_config(&temp_root.join("mismatch"));
    cfg_mismatch.ollama_base_url = Some(format!("http://{other_addr}"));
    cfg_mismatch.isolated_allowed_ollama_port = Some(allowed_addr.port());

    let gw_mismatch = start_gateway(cfg_mismatch).await.unwrap();
    let status_mismatch: Value = client
        .get(format!("{}/_core/models/status", gw_mismatch.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(status_mismatch["ollama_running"], json!(false));
    assert_eq!(status_mismatch["ollama_url"], Value::Null);
    assert_eq!(
        status_mismatch["ollama_error"],
        json!("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
    );
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(other_hits.load(Ordering::SeqCst), 0);
    gw_mismatch.shutdown().await;

    allowed_task.abort();
    other_task.abort();
    let _ = std::fs::remove_dir_all(&temp_root);
}

#[tokio::test]
async fn isolated_direct_config_rejects_unregistered_api_web_aidt_upstreams_with_zero_hits() {
    let (api_addr, api_hits, api_task) = spawn_counting_tcp_listener().await;
    let (web_addr, web_hits, web_task) = spawn_counting_tcp_listener().await;
    let (aidt_addr, aidt_hits, aidt_task) = spawn_counting_tcp_listener().await;
    let temp_root = temp_test_dir("unregistered-upstreams");

    let mut cfg = isolated_test_config(&temp_root);
    cfg.api_upstream = format!("http://{api_addr}");
    cfg.web_upstream = Some(format!("http://{web_addr}"));
    cfg.aidt_upstream = Some(format!("http://{aidt_addr}"));
    cfg.isolated_allowed_upstreams = Vec::new();

    let gw = start_gateway(cfg).await.unwrap();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    // /_core/status must NOT probe unregistered api_upstream or web_upstream.
    let status_resp = client
        .get(format!("{}/_core/status", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(status_resp.status(), StatusCode::OK);
    let status_body: Value = status_resp.json().await.unwrap();
    assert_eq!(status_body["api_reachable"], json!(false));
    assert_eq!(status_body["web_reachable"], json!(false));

    // /api/* proxy must fail closed.
    let api_resp = client
        .get(format!("{}/api/projects", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(api_resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    let api_body: Value = api_resp.json().await.unwrap();
    assert_eq!(
        api_body["errorCode"],
        json!("ISOLATED_UPSTREAM_NOT_ALLOWLISTED")
    );
    assert_eq!(api_body["isolated_mode"], json!(true));

    // Web proxy fallback must fail closed.
    let web_resp = client
        .get(format!("{}/workspace/demo", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(web_resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    let web_body: Value = web_resp.json().await.unwrap();
    assert_eq!(
        web_body["errorCode"],
        json!("ISOLATED_UPSTREAM_NOT_ALLOWLISTED")
    );
    assert_eq!(web_body["isolated_mode"], json!(true));

    // AIDT API proxy must fail closed.
    let aidt_resp = client
        .get(format!("{}/_aidt/api/health", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(aidt_resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    let aidt_body: Value = aidt_resp.json().await.unwrap();
    assert_eq!(
        aidt_body["errorCode"],
        json!("ISOLATED_UPSTREAM_NOT_ALLOWLISTED")
    );
    assert_eq!(aidt_body["isolated_mode"], json!(true));

    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        api_hits.load(Ordering::SeqCst),
        0,
        "unregistered api_upstream must receive 0 hits"
    );
    assert_eq!(
        web_hits.load(Ordering::SeqCst),
        0,
        "unregistered web_upstream must receive 0 hits"
    );
    assert_eq!(
        aidt_hits.load(Ordering::SeqCst),
        0,
        "unregistered aidt_upstream must receive 0 hits"
    );

    gw.shutdown().await;
    api_task.abort();
    web_task.abort();
    aidt_task.abort();
    let _ = std::fs::remove_dir_all(&temp_root);
}

#[tokio::test]
async fn isolated_model_pull_and_status_fail_closed_before_any_http_call() {
    let (ollama_addr, ollama_hits, ollama_task) = spawn_counting_tcp_listener().await;
    let temp_root = temp_test_dir("pull-failclosed");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    // Case A: empty ollama_base_url in isolated_mode.
    let gw_empty = start_gateway(isolated_test_config(&temp_root.join("empty")))
        .await
        .unwrap();
    let pull_empty = client
        .post(format!("{}/_core/models/pull", gw_empty.url))
        .json(&json!({ "model": "qwen2.5:7b" }))
        .send()
        .await
        .unwrap();
    assert_eq!(pull_empty.status(), StatusCode::FORBIDDEN);
    let pull_empty_body: Value = pull_empty.json().await.unwrap();
    assert_eq!(
        pull_empty_body["errorCode"],
        json!("ISOLATED_OLLAMA_UNCONFIGURED")
    );

    let pull_status_empty: Value = client
        .get(format!("{}/_core/models/pull/status", gw_empty.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        pull_status_empty["pulls"]
            .as_object()
            .map(|m| m.is_empty())
            .unwrap_or(false),
        "rejected pull must not mutate pre-download pull state"
    );
    gw_empty.shutdown().await;

    // Case B: unregistered loopback ollama_base_url in isolated_mode.
    let mut cfg_unreg = isolated_test_config(&temp_root.join("unreg"));
    cfg_unreg.ollama_base_url = Some(format!("http://{ollama_addr}"));
    let gw_unreg = start_gateway(cfg_unreg).await.unwrap();

    let pull_unreg = client
        .post(format!("{}/_core/models/pull", gw_unreg.url))
        .json(&json!({ "model": "qwen2.5:7b" }))
        .send()
        .await
        .unwrap();
    assert_eq!(pull_unreg.status(), StatusCode::FORBIDDEN);
    let pull_unreg_body: Value = pull_unreg.json().await.unwrap();
    assert_eq!(
        pull_unreg_body["errorCode"],
        json!("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
    );

    let pull_status_unreg: Value = client
        .get(format!("{}/_core/models/pull/status", gw_unreg.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        pull_status_unreg["pulls"]
            .as_object()
            .map(|m| m.is_empty())
            .unwrap_or(false),
        "rejected pull must not leave phantom downloading entry in pull/status"
    );

    let models_status_unreg: Value = client
        .get(format!("{}/_core/models/status", gw_unreg.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(models_status_unreg["ollama_running"], json!(false));
    assert_eq!(models_status_unreg["ollama_url"], Value::Null);

    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        ollama_hits.load(Ordering::SeqCst),
        0,
        "unregistered Ollama target must receive 0 HTTP hits from pull/status endpoints"
    );

    gw_unreg.shutdown().await;
    ollama_task.abort();
    let _ = std::fs::remove_dir_all(&temp_root);
}

#[tokio::test]
async fn isolated_explicit_allowlist_permits_only_registered_origin_and_blocks_other_ephemeral_ports()
{
    let (allowed_ollama_addr, allowed_ollama_hits, allowed_ollama_task) =
        spawn_http_json_mock(r#"{"models":[{"name":"qwen2.5:7b"}]}"#).await;
    let (allowed_api_addr, allowed_api_hits, allowed_api_task) =
        spawn_http_json_mock(r#"{"ok":true,"source":"isolated-api"}"#).await;
    let (other_addr, other_hits, other_task) = spawn_counting_tcp_listener().await;

    let allowed_ollama_url = format!("http://{allowed_ollama_addr}");
    let allowed_api_url = format!("http://{allowed_api_addr}");
    let other_url = format!("http://{other_addr}");

    let temp_root = temp_test_dir("allowlist-exact-origin");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    // Gateway configured with explicitly allowlisted origins: requests succeed.
    let mut cfg_allowed = isolated_test_config(&temp_root.join("allowed"));
    cfg_allowed.ollama_base_url = Some(allowed_ollama_url.clone());
    cfg_allowed.api_upstream = allowed_api_url.clone();
    cfg_allowed.isolated_allowed_ollama_urls = vec![allowed_ollama_url.clone()];
    cfg_allowed.isolated_allowed_upstreams = vec![allowed_api_url.clone()];

    let gw_allowed = start_gateway(cfg_allowed).await.unwrap();

    let models_resp: Value = client
        .get(format!("{}/_core/models/status", gw_allowed.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(models_resp["ollama_running"], json!(true));
    assert_eq!(models_resp["ollama_url"], json!(allowed_ollama_url));
    assert_eq!(models_resp["models"], json!(["qwen2.5:7b"]));
    assert!(
        allowed_ollama_hits.load(Ordering::SeqCst) >= 1,
        "allowlisted isolated Ollama origin should be probed"
    );

    let api_resp = client
        .get(format!("{}/api/ping", gw_allowed.url))
        .send()
        .await
        .unwrap();
    assert_eq!(api_resp.status(), StatusCode::OK);
    let api_body: Value = api_resp.json().await.unwrap();
    assert_eq!(api_body["source"], json!("isolated-api"));
    assert!(
        allowed_api_hits.load(Ordering::SeqCst) >= 1,
        "allowlisted isolated API origin should be proxied"
    );
    gw_allowed.shutdown().await;

    // Gateway pointing to a DIFFERENT unregistered ephemeral port while keeping the same allowlist:
    // MUST fail closed with 0 hits to the unregistered port.
    let mut cfg_other = isolated_test_config(&temp_root.join("other"));
    cfg_other.ollama_base_url = Some(other_url.clone());
    cfg_other.api_upstream = other_url;
    cfg_other.isolated_allowed_ollama_urls = vec![allowed_ollama_url];
    cfg_other.isolated_allowed_upstreams = vec![allowed_api_url];

    let gw_other = start_gateway(cfg_other).await.unwrap();

    let other_models_resp: Value = client
        .get(format!("{}/_core/models/status", gw_other.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(other_models_resp["ollama_running"], json!(false));
    assert_eq!(other_models_resp["ollama_url"], Value::Null);
    assert_eq!(
        other_models_resp["ollama_error"],
        json!("ISOLATED_OLLAMA_NOT_ALLOWLISTED")
    );

    let other_api_resp = client
        .get(format!("{}/api/ping", gw_other.url))
        .send()
        .await
        .unwrap();
    assert_eq!(other_api_resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    let other_api_body: Value = other_api_resp.json().await.unwrap();
    assert_eq!(
        other_api_body["errorCode"],
        json!("ISOLATED_UPSTREAM_NOT_ALLOWLISTED")
    );

    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        other_hits.load(Ordering::SeqCst),
        0,
        "different unregistered ephemeral port must receive 0 hits"
    );

    gw_other.shutdown().await;
    allowed_ollama_task.abort();
    allowed_api_task.abort();
    other_task.abort();
    let _ = std::fs::remove_dir_all(&temp_root);
}
