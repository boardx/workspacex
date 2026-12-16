//! Integration tests for Rounds E11-E16: Gateway isolation parity, contract
//! fixes (D01-D04, D14), and SQLite-backed local API modules (D05-D10).

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig};

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-e11-e16-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(root.join("models")).expect("create temp models dir");
        Self { root }
    }

    fn base_config(&self, ollama_url: Option<String>) -> CoreConfig {
        CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            web_upstream: None,
            static_web_dir: None,
            models_dir: Some(self.root.join("models")),
            knowledge_db_path: Some(self.root.join("knowledge.sqlite")),
            policy_path: Some(self.root.join("model-routing.json")),
            ollama_base_url: ollama_url,
            ..CoreConfig::default()
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn assert_exact_keys(obj: &Value, expected: &[&str], label: &str) {
    let map = obj
        .as_object()
        .unwrap_or_else(|| panic!("{label} must be an object, got: {obj}"));
    let actual: BTreeSet<&str> = map.keys().map(String::as_str).collect();
    let want: BTreeSet<&str> = expected.iter().copied().collect();
    assert_eq!(actual, want, "{label} strict key mismatch");
}

#[tokio::test]
async fn d01_isolated_mode_with_trusted_web_upstream_serves_local_api() {
    let ws = TempWorkspace::new("d01-iso");
    let mut cfg = ws.base_config(None);
    cfg.isolated_mode = true;
    cfg.api_upstream = String::new();
    let web_url = "http://127.0.0.1:49876".to_string();
    cfg.web_upstream = Some(web_url.clone());
    cfg.isolated_allowed_upstreams = vec![web_url];

    let gw = start_gateway(cfg).await.expect("start isolated gateway");
    let client = reqwest::Client::new();

    for path in ["/api/skills", "/api/identity/local-org", "/api/whiteboards", "/api/surveys"] {
        let resp = client.get(format!("{}{path}", gw.url)).send().await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK, "expected 200 on {path}");
    }

    let rt: Value = client
        .get(format!("{}/api/identity/local-org/runtime", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(rt["available"], json!(false));
    assert!(rt["failure"].is_string());

    gw.shutdown().await;
}

#[tokio::test]
async fn d02_d03_d04_d14_identity_notifications_and_live_ollama_probe() {
    let ws = TempWorkspace::new("d02-d14");

    // 1. Unreachable Ollama port -> available: false + helpful failure message
    let dead_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let dead_port = dead_listener.local_addr().unwrap().port();
    drop(dead_listener);

    let gw_down = start_gateway(ws.base_config(Some(format!("http://127.0.0.1:{dead_port}"))))
        .await
        .expect("start gateway with down ollama");
    let client = reqwest::Client::new();

    // D02: LocalOrgGuaranteeId enum values
    let local_org: Value = client
        .get(format!("{}/api/identity/local-org", gw_down.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let ids: Vec<&str> = local_org["guarantees"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|g| g["id"].as_str())
        .collect();
    assert_eq!(ids, vec!["local-model-only", "no-mcp-egress", "no-shared-storage"]);

    // D03: PATCH /identity/me
    let patch_resp: Value = client
        .patch(format!("{}/api/identity/me", gw_down.url))
        .json(&json!({ "displayName": "Alice Local" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(patch_resp["displayName"], json!("Alice Local"));

    let me_resp: Value = client
        .get(format!("{}/api/identity/me", gw_down.url))
        .header("Authorization", "Bearer guest-local-offline")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(me_resp["displayName"], json!("Alice Local"));

    // D04: POST /notifications/read & GET /notifications/:id
    let read_resp: Value = client
        .post(format!("{}/api/notifications/read", gw_down.url))
        .json(&json!({}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(&read_resp, &["read"], "notifications.read");
    assert_eq!(read_resp["read"], json!(0));

    let notif_get = client
        .get(format!("{}/api/notifications/00000000-0000-0000-0000-000000000000", gw_down.url))
        .send()
        .await
        .unwrap();
    assert_eq!(notif_get.status(), StatusCode::NOT_FOUND);

    // D14: Ollama down -> available: false
    let rt_down: Value = client
        .get(format!("{}/api/identity/local-org/runtime?locale=en", gw_down.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(rt_down["available"], json!(false));
    assert!(rt_down["failure"].as_str().unwrap_or("").contains("not reachable"));

    // Verify /_core/update/check alias is wired
    let upd_status = client
        .get(format!("{}/_core/update/check", gw_down.url))
        .send()
        .await
        .unwrap()
        .status();
    assert_ne!(upd_status, StatusCode::NOT_FOUND);

    gw_down.shutdown().await;

    // 2. Live mock Ollama /api/tags -> available: true
    let ollama_router = Router::new().route("/api/tags", get(|| async { Json(json!({ "models": [] })) }));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_url = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let task = tokio::spawn(async move {
        let _ = axum::serve(listener, ollama_router).await;
    });

    let gw_up = start_gateway(ws.base_config(Some(ollama_url))).await.expect("start gateway up");
    let rt_up: Value = client
        .get(format!("{}/api/identity/local-org/runtime", gw_up.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(rt_up["available"], json!(true));
    assert!(rt_up["failure"].is_null());

    gw_up.shutdown().await;
    task.abort();
}

#[tokio::test]
async fn d05_digital_interview_progression_and_quick_interview() {
    let ws = TempWorkspace::new("d05-interview");
    let gw = start_gateway(ws.base_config(None)).await.expect("start gateway");
    let client = reqwest::Client::new();

    // Quick interview create + get
    let quick: Value = client
        .post(format!("{}/api/interviews/digital/quick", gw.url))
        .json(&json!({ "topic": "Local desktop onboarding friction" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let qid = quick["interviewId"].as_str().unwrap();
    let quick_get: Value = client
        .get(format!("{}/api/interviews/digital/quick/{qid}", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(quick_get["interviewId"], json!(qid));

    // Batch interview full progression
    let created: Value = client
        .post(format!("{}/api/interviews/digital", gw.url))
        .json(&json!({ "name": "E11 Digital Interview" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = created["interviewId"].as_str().unwrap();

    let patched: Value = client
        .patch(format!("{}/api/interviews/digital/{id}", gw.url))
        .json(&json!({ "name": "Renamed Digital Interview" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(patched["name"], json!("Renamed Digital Interview"));

    for (subpath, payload) in [
        ("topic/confirm", json!({ "topic": "Enterprise AI governance" })),
        ("brief/confirm", json!({ "researchBrief": { "goal": "Validate controls" } })),
        ("quality/preview", json!({})),
        ("experts/confirm", json!({ "expertIds": ["agent-d001", "agent-d002"] })),
        ("questions/confirm", json!({ "questions": [{ "id": "q1", "text": "What blocks adoption?" }] })),
        ("readiness/decide", json!({ "decision": "proceed" })),
        ("skill/messages", json!({ "message": "Tighten question 1" })),
        ("report/generate", json!({})),
        ("report/review", json!({ "status": "reviewed", "notes": "Looks solid" })),
    ] {
        let resp = client
            .post(format!("{}/api/interviews/digital/{id}/{subpath}", gw.url))
            .json(&payload)
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK, "failed on {subpath}");
    }

    let stream_resp = client
        .post(format!("{}/api/interviews/digital/{id}/report/generate/stream", gw.url))
        .json(&json!({}))
        .send()
        .await
        .unwrap();
    assert_eq!(stream_resp.status(), StatusCode::OK);
    let ct = stream_resp.headers().get("content-type").unwrap().to_str().unwrap().to_string();
    assert!(ct.contains("text/event-stream"), "expected SSE, got {ct}");
    let body_text = stream_resp.text().await.unwrap();
    assert!(body_text.contains("\"type\":\"result\""));

    gw.shutdown().await;
}

#[tokio::test]
async fn d06_d07_d08_d09_d10_local_modules_sqlite_crud_parity() {
    let ws = TempWorkspace::new("d06-d10");
    let gw = start_gateway(ws.base_config(None)).await.expect("start gateway");
    let client = reqwest::Client::new();

    // D06: Surveys & templates
    let tpls: Value = client.get(format!("{}/api/surveys/templates", gw.url)).send().await.unwrap().json().await.unwrap();
    assert!(tpls["items"].as_array().unwrap().len() >= 2);
    let created_tpl = client.post(format!("{}/api/surveys/templates", gw.url)).json(&json!({ "title": "Custom Tpl" })).send().await.unwrap();
    assert_eq!(created_tpl.status(), StatusCode::CREATED);

    let srv: Value = client.post(format!("{}/api/surveys", gw.url)).json(&json!({ "title": "Local NPS" })).send().await.unwrap().json().await.unwrap();
    let sid = srv["id"].as_str().unwrap();
    assert_eq!(client.put(format!("{}/api/surveys/{sid}", gw.url)).json(&json!({ "title": "Local NPS v2" })).send().await.unwrap().status(), StatusCode::OK);
    assert_eq!(client.put(format!("{}/api/surveys/{sid}/source", gw.url)).json(&json!({ "source": "# Updated" })).send().await.unwrap().status(), StatusCode::OK);
    for action in ["prepare", "publish", "withdraw", "close"] {
        assert_eq!(client.post(format!("{}/api/surveys/{sid}/{action}", gw.url)).json(&json!({})).send().await.unwrap().status(), StatusCode::OK);
    }
    assert_eq!(client.delete(format!("{}/api/surveys/{sid}", gw.url)).send().await.unwrap().status(), StatusCode::OK);

    // D07: Personal Realtime Recording
    let rec: Value = client
        .post(format!("{}/api/recording/realtime-asr/sessions", gw.url))
        .json(&json!({ "name": "Standup Note", "tags": ["daily"] }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let rid = rec["sessionId"].as_str().unwrap();
    let tags: Value = client.get(format!("{}/api/recording/realtime-asr/tags", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(tags["tags"], json!(["daily"]));
    let content_res: Value = client
        .patch(format!("{}/api/recording/realtime-asr/sessions/{rid}/content", gw.url))
        .json(&json!({ "content": "Hello transcript" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(content_res["content"], json!("Hello transcript"));
    assert_eq!(client.post(format!("{}/api/recording/realtime-asr/sessions/{rid}/stop", gw.url)).json(&json!({})).send().await.unwrap().status(), StatusCode::OK);
    assert_eq!(client.delete(format!("{}/api/recording/realtime-asr/sessions/{rid}", gw.url)).send().await.unwrap().status(), StatusCode::OK);

    // D08: Whiteboards, tags & canvas templates
    let wb_tag: Value = client.post(format!("{}/api/whiteboard-tags", gw.url)).json(&json!({ "name": "Arch" })).send().await.unwrap().json().await.unwrap();
    let tid = wb_tag["id"].as_str().unwrap();
    let wb: Value = client.post(format!("{}/api/whiteboards", gw.url)).json(&json!({ "name": "System Map" })).send().await.unwrap().json().await.unwrap();
    let bid = wb["id"].as_str().unwrap();
    let wb_patched: Value = client.patch(format!("{}/api/whiteboards/{bid}", gw.url)).json(&json!({ "name": "System Map v2", "tagIds": [tid] })).send().await.unwrap().json().await.unwrap();
    assert_eq!(wb_patched["name"], json!("System Map v2"));
    let canvas_tpls: Value = client.get(format!("{}/api/canvas/templates?orgId=guest-local-org", gw.url)).send().await.unwrap().json().await.unwrap();
    assert!(canvas_tpls["templates"].as_array().unwrap().len() >= 3);
    assert_eq!(client.delete(format!("{}/api/whiteboards/{bid}", gw.url)).send().await.unwrap().status(), StatusCode::OK);
    assert_eq!(client.delete(format!("{}/api/whiteboard-tags/{tid}", gw.url)).send().await.unwrap().status(), StatusCode::OK);

    // D09: Chat thread persistence, messages, artifacts & plan control
    let thr: Value = client
        .post(format!("{}/api/chat/threads/mutate", gw.url))
        .json(&json!({ "op": "create", "projectId": null, "threadId": null, "groupId": null, "title": "My Local Thread", "visibilityScope": "private", "expectedVersion": null, "reason": null }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let thread_id = thr["threadId"].as_str().unwrap();
    assert_eq!(
        client
            .post(format!("{}/api/chat/threads/mutate", gw.url))
            .json(&json!({ "op": "pin", "projectId": null, "threadId": thread_id, "groupId": null, "title": null, "visibilityScope": null, "expectedVersion": 1, "reason": null }))
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::OK
    );
    let threads_list: Value = client.get(format!("{}/api/chat/threads", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(threads_list["groups"][0]["label"], json!("置顶"));
    assert_eq!(threads_list["groups"][0]["cards"][0]["id"], json!(thread_id));

    let msg_res: Value = client
        .post(format!("{}/api/chat/threads/{thread_id}/messages", gw.url))
        .json(&json!({ "text": "Ping local chat", "agentId": "agent-d001" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(msg_res["runStatus"], json!("queued"));
    let msgs: Value = client.get(format!("{}/api/chat/threads/{thread_id}/messages", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(msgs["messages"].as_array().unwrap().len(), 1);

    let arts: Value = client.get(format!("{}/api/agent-artifacts/threads/{thread_id}", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(arts["artifacts"], json!([]));
    let plan: Value = client.get(format!("{}/api/plan-control/threads/{thread_id}/state", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(plan["phase"], json!("preparing"));

    // D10: Home, tasks, inbox, feedback & org home-config
    assert_eq!(client.get(format!("{}/api/tasks/today", gw.url)).send().await.unwrap().status(), StatusCode::OK);
    let _proj = client.post(format!("{}/api/projects", gw.url)).json(&json!({ "name": "Alpha Local", "kind": "general" })).send().await.unwrap();
    let previews: Value = client.get(format!("{}/api/home/project-previews", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(previews["items"].as_array().unwrap().len(), 1);
    assert_eq!(client.get(format!("{}/api/inbox", gw.url)).send().await.unwrap().status(), StatusCode::OK);
    assert_eq!(client.get(format!("{}/api/inbox/counts", gw.url)).send().await.unwrap().status(), StatusCode::OK);

    assert_eq!(client.post(format!("{}/api/feedback", gw.url)).json(&json!({ "kind": "requirement", "detail": "Add dark theme" })).send().await.unwrap().status(), StatusCode::CREATED);
    let fb_counts: Value = client.get(format!("{}/api/feedback/counts", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(fb_counts["total"], json!(1));
    assert_eq!(fb_counts["待处理"], json!(1));

    let draft: Value = client.post(format!("{}/api/feedback/drafts", gw.url)).json(&json!({ "kind": "bug", "detail": "Draft text" })).send().await.unwrap().json().await.unwrap();
    let did = draft["draftId"].as_str().unwrap();
    assert_eq!(client.patch(format!("{}/api/feedback/drafts/{did}", gw.url)).json(&json!({ "detail": "Updated draft" })).send().await.unwrap().status(), StatusCode::OK);
    assert_eq!(client.delete(format!("{}/api/feedback/drafts/{did}", gw.url)).send().await.unwrap().status(), StatusCode::OK);

    let home_cfg: Value = client.get(format!("{}/api/organizations/guest-local-org/home-config", gw.url)).send().await.unwrap().json().await.unwrap();
    assert_eq!(home_cfg["orgId"], json!("guest-local-org"));
    assert_eq!(home_cfg["bannerPreset"], json!("ocean"));

    gw.shutdown().await;
}
