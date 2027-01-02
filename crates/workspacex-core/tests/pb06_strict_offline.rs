use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::{routing::any, Router};
use reqwest::StatusCode;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use workspacex_core::{start_gateway, CoreConfig};

fn temp_pb06_dir(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "wsx-pb06-core-{label}-{}-{nanos}",
        std::process::id()
    ));
    std::fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

async fn spawn_counting_http_server(status: u16, body: Value) -> (String, Arc<AtomicUsize>) {
    let hits = Arc::new(AtomicUsize::new(0));
    let hits_clone = Arc::clone(&hits);
    let app = Router::new().fallback(any(move || {
        let hits_inner = Arc::clone(&hits_clone);
        let body_inner = body.clone();
        async move {
            hits_inner.fetch_add(1, Ordering::SeqCst);
            (
                axum::http::StatusCode::from_u16(status)
                    .unwrap_or(axum::http::StatusCode::OK),
                axum::Json(body_inner),
            )
        }
    }));
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind listener");
    let addr = listener.local_addr().expect("local addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (format!("http://127.0.0.1:{}", addr.port()), hits)
}

#[tokio::test]
async fn pb06_strict_offline_blocks_updates_pulls_and_cloud_egress_with_zero_hits() {
    let temp_dir = temp_pb06_dir("zero-egress");
    let (fake_external_url, external_hits) = spawn_counting_http_server(
        200,
        json!({
            "version": "9.9.9",
            "choices": [{ "message": { "content": "should-never-hit-cloud" } }]
        }),
    )
    .await;
    let (fake_ollama_url, ollama_hits) =
        spawn_counting_http_server(404, json!({ "error": "model not found" })).await;

    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        web_upstream: Some(fake_external_url.clone()),
        update_manifest_url: format!("{fake_external_url}/latest.json"),
        ollama_base_url: Some(fake_ollama_url),
        cloud_base_url: Some(format!("{fake_external_url}/v1")),
        cloud_api_key: Some("sk-fake-cloud-key".to_string()),
        private_ai_base_url: Some(format!("{fake_external_url}/v1")),
        knowledge_db_path: Some(temp_dir.join("knowledge.sqlite")),
        policy_path: Some(temp_dir.join("model-routing.json")),
        models_dir: Some(temp_dir.join("models")),
        update_download_dir: Some(temp_dir.join("updates")),
        web_hotfix_data_dir: Some(temp_dir.join("hotfix")),
        ..CoreConfig::default()
    };

    let gw = start_gateway(cfg).await.expect("start gateway");
    gw.set_strict_offline(true);

    let client = reqwest::Client::new();

    // 1. /_core/mode reports strict_offline: true and disables cloud region selection
    let mode_resp: Value = client
        .get(format!("{}/_core/mode", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(mode_resp["ok"], true);
    assert_eq!(mode_resp["strict_offline"], true);
    assert_eq!(mode_resp["cloud_region_selectable"], false);

    // 2. /_core/update/check returns update_available=false with 0 outbound manifest hits
    let upd_check: Value = client
        .get(format!("{}/_core/update/check", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(upd_check["update_available"], false);
    assert_eq!(upd_check["strict_offline"], true);
    assert_eq!(external_hits.load(Ordering::SeqCst), 0);

    // 3. /_core/update-download, /_core/models/pull, /_core/models/runtime/sd-cli/install all fail-closed 403
    let dl_res = client
        .post(format!("{}/_core/update-download", gw.url))
        .json(&json!({
            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.59-arm64.dmg",
            "version": "0.3.59",
            "expected_sha256": "d5bb7a0b9036b7b9448d19773ad7baebd9ed8a54c54a20622d6ae198c68274e7"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(dl_res.status(), StatusCode::FORBIDDEN);

    let pull_res = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({ "model": "qwen3.5:4b" }))
        .send()
        .await
        .unwrap();
    assert_eq!(pull_res.status(), StatusCode::FORBIDDEN);
    let pull_body: Value = pull_res.json().await.unwrap();
    assert_eq!(pull_body["errorCode"], "STRICT_OFFLINE_BLOCKED");

    let sd_res = client
        .post(format!("{}/_core/models/runtime/sd-cli/install", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(sd_res.status(), StatusCode::FORBIDDEN);
    assert_eq!(external_hits.load(Ordering::SeqCst), 0);

    // 4. Offline local workspace sign-in (`POST /api/auth/login` -> `GET /api/identity/me`) lands in `我的本地工作区`
    let login_res = client
        .post(format!("{}/api/auth/login", gw.url))
        .json(&json!({ "email": "me@local.workspacex", "password": "strict-offline-placeholder" }))
        .send()
        .await
        .unwrap();
    assert_eq!(login_res.status(), StatusCode::OK);
    let login_body: Value = login_res.json().await.unwrap();
    let token = login_body["sessionToken"].as_str().expect("sessionToken");
    assert!(token.starts_with("wsx-offline-"));
    assert_eq!(login_body["orgs"][0], "org-local-workspace");

    let me_res = client
        .get(format!("{}/api/identity/me", gw.url))
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    assert_eq!(me_res.status(), StatusCode::OK);
    let me_body: Value = me_res.json().await.unwrap();
    assert_eq!(me_body["org"]["id"], "org-local-workspace");
    assert_eq!(me_body["org"]["name"], "我的本地工作区");

    // 5. Switch policy to `hybrid-cn` + BYOK and verify strict offline still makes 0 cloud hits
    let pol_res = client
        .post(format!("{}/_core/model-routing-policy", gw.url))
        .json(&json!({
            "preset": "hybrid-cn",
            "byok": {
                "enabled": true,
                "provider": "openai",
                "endpoint": format!("{fake_external_url}/v1"),
                "model": "gpt-4o-mini",
                "apiKey": "sk-test-byok-123456"
            }
        }))
        .send()
        .await
        .unwrap();
    assert!(pol_res.status().is_success());

    let copilot_cloud_sse = client
        .post(format!("{}/api/copilotkit", gw.url))
        .bearer_auth(token)
        .json(&json!({
            "messages": [{ "role": "user", "content": "测试严格离线不外发云端" }]
        }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(
        copilot_cloud_sse.contains("严格离线模式"),
        "expected strict offline notice in SSE, got: {copilot_cloud_sse}"
    );
    assert_eq!(
        external_hits.load(Ordering::SeqCst),
        0,
        "strict offline must make 0 external cloud/update requests"
    );

    // 6. Switch back to `local-only` with missing local model (404): returns actionable import guidance while projects & brain stay readable
    let _ = client
        .post(format!("{}/_core/model-routing-policy", gw.url))
        .json(&json!({ "preset": "local-only" }))
        .send()
        .await
        .unwrap();

    let missing_sse = client
        .post(format!("{}/api/copilotkit", gw.url))
        .bearer_auth(token)
        .json(&json!({
            "messages": [{ "role": "user", "content": "测试缺模型引导" }]
        }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(ollama_hits.load(Ordering::SeqCst) >= 1);
    assert!(missing_sse.contains("LOCAL_CHAT_MODEL_UNAVAILABLE"));
    assert!(
        missing_sse.contains("导入离线模型包"),
        "expected offline model import guidance, got: {missing_sse}"
    );

    let projects_res = client
        .get(format!("{}/api/projects?orgId=org-local-workspace", gw.url))
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    assert_eq!(projects_res.status(), StatusCode::OK);

    let brain_res = client
        .get(format!("{}/api/knowledge-graph/personal", gw.url))
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    assert_eq!(brain_res.status(), StatusCode::OK);
    assert_eq!(external_hits.load(Ordering::SeqCst), 0);

    gw.shutdown().await;
    let _ = std::fs::remove_dir_all(&temp_dir);
}
