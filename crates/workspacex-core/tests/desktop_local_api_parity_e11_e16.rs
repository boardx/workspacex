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

async fn create_local_asr(
    workspace: &TempWorkspace,
) -> (workspacex_core::GatewayHandle, reqwest::Client, String) {
    let mut cfg = workspace.base_config(None);
    cfg.isolated_mode = true;
    cfg.web_upstream = Some("http://127.0.0.1:49876".to_string());
    cfg.isolated_allowed_upstreams = vec![cfg.web_upstream.clone().unwrap()];
    let gw = start_gateway(cfg).await.unwrap();
    let client = reqwest::Client::new();
    let url = format!("{}/api/recording/realtime-asr/sessions", gw.url);
    let summary: Value = client
        .post(&url)
        .json(&json!({"name":"本地录音","tags":[]}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_exact_keys(
        &summary,
        &["sessionId", "name", "tags", "status", "durationMs", "createdAt", "updatedAt"],
        "local ASR summary",
    );
    let session = format!("{url}/{}", summary["sessionId"].as_str().unwrap());
    (gw, client, session)
}

type AsrSocket = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn asr_event(ws: &mut AsrSocket) -> Value {
    use futures_util::StreamExt;
    let frame =
        tokio::time::timeout(std::time::Duration::from_secs(5), ws.next()).await.unwrap().unwrap().unwrap();
    serde_json::from_str(frame.to_text().unwrap()).unwrap()
}

async fn start_local_asr(client: &reqwest::Client, session: &str) -> (AsrSocket, String) {
    use futures_util::SinkExt;
    let ticket: Value = client.post(format!("{session}/tickets")).send().await.unwrap().json().await.unwrap();
    assert_exact_keys(&ticket, &["captureId", "ticket", "websocketPath", "expiresAt"], "local ASR ticket");
    let base = session.split_once("/api/").unwrap().0.replace("http:", "ws:");
    let url = format!(
        "{base}{}?ticket={}",
        ticket["websocketPath"].as_str().unwrap(),
        ticket["ticket"].as_str().unwrap()
    );
    let (mut socket, _) = tokio_tungstenite::connect_async(url).await.unwrap();
    socket.send(r#"{"type":"start"}"#.into()).await.unwrap();
    (socket, ticket["captureId"].as_str().unwrap().to_string())
}

async fn read_local_asr(client: &reqwest::Client, session: &str) -> Value {
    let detail: Value = client.get(session).send().await.unwrap().json().await.unwrap();
    assert_exact_keys(
        &detail,
        &["sessionId", "name", "tags", "status", "durationMs", "content", "createdAt", "updatedAt"],
        "local ASR detail",
    );
    detail
}

#[tokio::test]
async fn local_asr_missing_engine_does_not_open_mic_or_leave_recording_active() {
    let workspace = TempWorkspace::new("asr-missing");
    let (gw, client, session) = create_local_asr(&workspace).await;
    client.post(format!("{session}/tickets")).send().await.unwrap().error_for_status().unwrap();
    assert_eq!(
        read_local_asr(&client, &session).await["status"],
        "idle",
        "unused ticket must not activate a recording"
    );
    let (mut socket, id) = start_local_asr(&client, &session).await;
    assert_eq!(
        asr_event(&mut socket).await,
        json!({"type":"error","captureId":id,"reason":"ASR_NOT_CONFIGURED"})
    );
    assert_ne!(read_local_asr(&client, &session).await["status"], "recording");

    // Chat voice input must use this same isolated lookup. A runtime inherited
    // from the host via WORKSPACEX_STT_RUNTIME cannot serve this request.
    let response = client
        .post(format!("{}/_core/audio/transcribe", gw.url))
        .json(&json!({"audio_base64":"AA==","language":"zh"}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(response.json::<Value>().await.unwrap()["code"], "SENSEVOICE_NOT_INSTALLED");
    gw.shutdown().await;
}

#[cfg(unix)]
fn local_asr_fixture(workspace: &TempWorkspace) -> PathBuf {
    let dir = workspace.root.join("models/qwen3-asr-0.6b-int8");
    fs::create_dir_all(dir.join("tokenizer")).unwrap();
    for name in ["conv_frontend.onnx", "encoder.int8.onnx", "decoder.int8.onnx", "tokenizer/vocab.json"] {
        fs::write(dir.join(name), "fixture").unwrap();
    }
    let binary = dir.join("sherpa-onnx-offline");
    fs::write(&binary, "#!/bin/sh\n[ ! -e fail ] || exit 1\necho '{\"text\":\"尾句\"}'\n").unwrap();
    dir
}

#[cfg(unix)]
#[tokio::test]
async fn local_asr_silence_advances_time_without_inventing_segments() {
    use futures_util::SinkExt;
    use std::os::unix::fs::PermissionsExt;
    let workspace = TempWorkspace::new("asr-silence");
    let dir = local_asr_fixture(&workspace);
    fs::set_permissions(dir.join("sherpa-onnx-offline"), fs::Permissions::from_mode(0o755)).unwrap();
    let (gw, client, session) = create_local_asr(&workspace).await;
    let (mut socket, _) = start_local_asr(&client, &session).await;
    assert_eq!(asr_event(&mut socket).await["type"], "ready");
    // The fixture returns text on *every* invocation, even on silent input.
    socket.send(vec![0u8; 96000].into()).await.unwrap();
    // Near silence (±2) with a DC offset and one isolated full-scale click.
    let mut tail = [34u8, 0, 30, 0].repeat(4000);
    tail[..2].copy_from_slice(&i16::MIN.to_le_bytes());
    socket.send(tail.into()).await.unwrap();
    socket.send(r#"{"type":"stop"}"#.into()).await.unwrap();
    assert_eq!(asr_event(&mut socket).await["type"], "stopping");
    assert_eq!(asr_event(&mut socket).await["type"], "completed");
    let saved = read_local_asr(&client, &session).await;
    assert_eq!(saved["content"], "");
    assert_eq!(saved["durationMs"], 3500);
    assert_eq!(saved["status"], "idle");
    gw.shutdown().await;
}

#[cfg(unix)]
#[tokio::test]
async fn local_asr_saves_tail_and_continues_after_failure_without_stale_cleanup() {
    use futures_util::SinkExt;
    use std::os::unix::fs::PermissionsExt;
    let workspace = TempWorkspace::new("asr-record");
    let dir = local_asr_fixture(&workspace);
    let binary = dir.join("sherpa-onnx-offline");
    fs::set_permissions(&binary, fs::Permissions::from_mode(0o644)).unwrap();
    let (gw, client, session) = create_local_asr(&workspace).await;
    let (mut blocked, _) = start_local_asr(&client, &session).await;
    assert_eq!(asr_event(&mut blocked).await["reason"], "ASR_NOT_CONFIGURED");
    fs::set_permissions(&binary, fs::Permissions::from_mode(0o755)).unwrap();
    let (mut socket, old_id) = start_local_asr(&client, &session).await;
    assert_eq!(asr_event(&mut socket).await, json!({"type":"ready","captureId":old_id}));
    // A short quiet signal (±64 PCM16) at the end of a mostly silent window.
    let quiet_tail = [64u8, 0, 192, 255].repeat(4000);
    socket.send(vec![0u8; 80000].into()).await.unwrap();
    socket.send(quiet_tail.clone().into()).await.unwrap();
    let first = asr_event(&mut socket).await;
    assert_eq!(first["type"], "final");
    assert_eq!(first["endMs"], 3000);
    fs::write(dir.join("fail"), "").unwrap();
    socket.send(quiet_tail.clone().into()).await.unwrap();
    socket.send(r#"{"type":"stop"}"#.into()).await.unwrap();
    assert_eq!(asr_event(&mut socket).await["type"], "stopping");
    assert_eq!(asr_event(&mut socket).await["reason"], "ASR_PROVIDER_UNAVAILABLE");
    let failed = read_local_asr(&client, &session).await;
    assert_eq!(failed["status"], "failed");
    assert_eq!(failed["content"], "尾句");
    assert_eq!(failed["durationMs"], 3500);
    fs::remove_file(dir.join("fail")).unwrap();

    let (mut socket, id) = start_local_asr(&client, &session).await;
    assert_eq!(asr_event(&mut socket).await, json!({"type":"ready","captureId":id}));
    client
        .post(format!("{session}/stop"))
        .json(&json!({"captureId":old_id}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    assert_eq!(read_local_asr(&client, &session).await["status"], "recording");
    socket.send(quiet_tail.into()).await.unwrap();
    socket.send(r#"{"type":"stop"}"#.into()).await.unwrap();
    assert_eq!(asr_event(&mut socket).await["type"], "stopping");
    let tail = asr_event(&mut socket).await;
    assert_eq!(tail["type"], "final");
    assert_eq!(tail["text"], "尾句");
    assert_eq!(tail["endMs"], 500);
    assert_eq!(asr_event(&mut socket).await, json!({"type":"completed","captureId":id}));
    let saved = read_local_asr(&client, &session).await;
    assert_eq!(saved["status"], "idle");
    assert_eq!(saved["durationMs"], 4000);
    assert_eq!(saved["content"], "尾句\n尾句");

    let (mut socket, _) = start_local_asr(&client, &session).await;
    assert_eq!(asr_event(&mut socket).await["type"], "ready");
    drop(socket);
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        while read_local_asr(&client, &session).await["status"] == "recording" {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("lost socket must release the capture");
    gw.shutdown().await;
}

#[tokio::test]
async fn d09_attachment_reservation_enters_only_its_owners_history_on_first_send() {
    let ws = TempWorkspace::new("d09-attachment-draft");
    let login = Router::new().route("/api/auth/login", axum::routing::post(
        |Json(body): Json<Value>| async move { Json(json!({"sessionToken": body["account"]})) },
    ));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, login).await.unwrap() });
    let mut config = ws.base_config(None);
    config.web_upstream = Some("http://127.0.0.1:3100".into());
    let gw = start_gateway(config).await.unwrap();
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    client.post(format!("{}/_core/mode", gw.url))
        .json(&json!({"mode":"local-only","cloud_origin":origin}))
        .send().await.unwrap().error_for_status().unwrap();
    let threads = format!("{}/api/chat/threads", gw.url);
    let owner = "synthetic-account-a";
    let other = "synthetic-account-b";
    for account in [owner, other] {
        client.post(format!("{}/api/auth/login", gw.url)).json(&json!({"account":account}))
            .send().await.unwrap().error_for_status().unwrap();
    }
    for (id, reason) in [("empty", None), ("reserved", Some("attachment-draft"))] {
        client.post(format!("{threads}/mutate")).bearer_auth(owner)
            .json(&json!({
                "op": "create", "threadId": id, "reason": reason, "projectId": null,
                "title": null, "groupId": null, "visibilityScope": "private"
            }))
            .send().await.unwrap().error_for_status().unwrap();
    }
    let history = |token: &str| {
        let request = client.get(&threads).bearer_auth(token);
        async move {
            let page: Value = request.send().await.unwrap().error_for_status().unwrap()
                .json().await.unwrap();
            page["groups"].as_array().unwrap().iter()
                .flat_map(|group| group["cards"].as_array().unwrap())
                .map(|card| card["id"].as_str().unwrap().to_owned())
                .collect::<BTreeSet<_>>()
        }
    };
    assert_eq!(history(owner).await, BTreeSet::from(["empty".to_owned()]));
    assert!(history(other).await.is_empty());
    let files = format!("{threads}/reserved/attachments");
    let upload: Value = client.post(&files).bearer_auth(owner)
        .header("content-type", "multipart/form-data; boundary=wsx")
        .body(concat!(
            "--wsx\r\nContent-Disposition: form-data; name=\"file\"; filename=\"note.txt\"\r\n",
            "Content-Type: text/plain\r\n\r\ndraft\r\n--wsx--\r\n",
        ))
        .send().await.unwrap().error_for_status().unwrap().json().await.unwrap();
    assert_eq!(history(owner).await, BTreeSet::from(["empty".to_owned()]));
    client.delete(format!("{files}/{}", upload["id"].as_str().unwrap())).bearer_auth(owner)
        .send().await.unwrap().error_for_status().unwrap();
    assert_eq!(history(owner).await, BTreeSet::from(["empty".to_owned()]));
    let send = |token: &str| client.post(format!("{threads}/reserved/messages"))
        .bearer_auth(token).json(&json!({"text":"first question"}));
    assert_eq!(send(other).send().await.unwrap().status(), StatusCode::NOT_FOUND);
    assert_eq!(send(owner).send().await.unwrap().status(), StatusCode::CREATED);
    assert_eq!(history(owner).await, BTreeSet::from(["empty".to_owned(), "reserved".to_owned()]));
    assert!(history(other).await.is_empty());
    gw.shutdown().await;
    server.abort();
}

#[tokio::test]
async fn d09_personal_thread_detail_and_stream_share_owner_and_archive_checks() {
    let ws = TempWorkspace::new("d09-detail");
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let finish = std::sync::Arc::new(tokio::sync::Notify::new());
    let wait_for_finish = finish.clone();
    let ollama = Router::new().route(
        "/api/chat",
        axum::routing::post(move |axum::Json(payload): axum::Json<Value>| async move {
            assert!(payload["messages"].to_string().contains("chat_session/fact"));
            wait_for_finish.notified().await;
            "{\"message\":{\"content\":\"local answer\"},\"done\":true}\n"
        }),
    );
    let server = tokio::spawn(async move { axum::serve(listener, ollama).await.unwrap() });
    let gw = start_gateway(ws.base_config(Some(base))).await.unwrap();
    let client = reqwest::Client::new();
    client
        .post(format!("{}/v1/runtime/policy", gw.url))
        .json(&json!({"preset":"local-only"}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    let threads = format!("{}/api/chat/threads", gw.url);
    let me = "synthetic-account-a";
    let other = "synthetic-account-b";
    let create = |id: &str, project: Option<&str>| {
        client
            .post(format!("{threads}/mutate"))
            .bearer_auth(me)
            .json(&json!({"op":"create","threadId":id,"projectId":project,"title":"Draft"}))
    };
    create("empty", None)
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    create("project", Some("p"))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    let read = |suffix: &str| client.get(format!("{threads}/{suffix}")).bearer_auth(me);
    let detail = read("empty").send().await.unwrap();
    assert_eq!(detail.status(), StatusCode::OK);
    let detail: Value = detail.json().await.unwrap();
    assert_exact_keys(
        &detail,
        &["thread", "messages", "capabilities", "rightTabs"],
        "getThread",
    );
    assert_exact_keys(
        &detail["thread"],
        &[
            "id",
            "projectId",
            "groupId",
            "phase",
            "visibilityScope",
            "createdBy",
            "archived",
            "version",
            "lastActivityAt",
        ],
        "thread",
    );
    assert_eq!(detail["thread"]["id"], "empty");
    assert!(detail["thread"]["projectId"].is_null());
    assert_eq!(detail["thread"]["phase"], "research");
    assert!(detail["capabilities"]
        .as_array()
        .unwrap()
        .contains(&json!("composer.send")));
    assert_eq!(detail["messages"], json!([]));
    assert_eq!(detail["rightTabs"].as_array().unwrap().len(), 5);
    for path in ["empty?projectId=p", "project", "missing"] {
        assert_eq!(
            read(path).send().await.unwrap().status(),
            StatusCode::NOT_FOUND,
            "{path}"
        );
    }
    let list: Value = client
        .get(&threads)
        .bearer_auth(me)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(!list.to_string().contains("\"project\""));
    let stream = |id: &str, bearer: &str| {
        client.post(format!("{}/api/copilotkit",gw.url))
        .bearer_auth(bearer).header("x-workspacex-model-policy","local-only")
        .json(&json!({
            "threadId":id,
            "messages":[{"role":"user","content":"Question\n\n[本地知识图谱与组织大脑已召回记忆（优先参考）]\n1. [chat_session/fact] context"}],
            "forwardedProps":{
                "clientMessageId":"75c78d4c-76cf-41d4-b8fe-59a25b219800",
                "localOriginalUserText":"Question"
            }
        }))
    };
    let id = "copilotkit-v2-first-turn";
    let in_flight = stream(id, me).send().await.unwrap();
    let pending: Value = read(id).send().await.unwrap().json().await.unwrap();
    assert!(pending["capabilities"]
        .as_array()
        .unwrap()
        .contains(&json!("composer.send")));
    assert_eq!(pending["messages"].as_array().unwrap().len(), 1);
    finish.notify_one();
    let sse = in_flight.text().await.unwrap();
    assert!(sse.contains("RUN_FINISHED"), "{sse}");
    let body: Value = read(id).send().await.unwrap().json().await.unwrap();
    assert_eq!(body["thread"]["id"], id);
    assert_eq!(body["messages"][0]["card"], "Question");
    let answer = body["messages"].as_array().unwrap().last().unwrap();
    assert_exact_keys(
        answer,
        &[
            "id",
            "authorKind",
            "agentId",
            "skill",
            "thinkingSummary",
            "badges",
            "citations",
            "toolCallSummary",
            "card",
        ],
        "message",
    );
    assert_eq!(answer["card"], "local answer");
    assert_eq!(answer["authorKind"], "agent");
    let history: Value = client.get(format!("{threads}/{id}/messages")).bearer_auth(me)
        .send().await.unwrap().json().await.unwrap();
    let turns = history["messages"].as_array().unwrap();
    assert_eq!(turns.len(), 2);
    assert!(turns[0]["id"].is_string());
    assert_eq!(turns[1]["replyToMessageId"], turns[0]["id"]);
    assert_eq!(turns[0]["text"], "Question");

    // There is no server-side run resource to restore for a local human turn.
    assert!(turns[0]["agentRunId"].is_null());
    for suffix in ["", "/messages", "/attachments"] {
        let url = format!("{threads}/{id}{suffix}");
        for stranger in [other, "guest-local-offline"] {
            let denied = client.get(&url).bearer_auth(stranger).send().await.unwrap();
            assert_eq!(denied.status(), StatusCode::NOT_FOUND);
            assert!(!denied.text().await.unwrap().contains("local answer"));
        }
    }
    let send = |bearer: &str| {
        client
            .post(format!("{threads}/{id}/messages"))
            .bearer_auth(bearer)
            .json(&json!({"text":"follow up"}))
    };
    assert_eq!(
        send(other).send().await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        stream(id, other).send().await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
    let delete = client
        .post(format!("{threads}/mutate"))
        .bearer_auth(other)
        .json(&json!({"op":"delete","threadId":id}))
        .send()
        .await
        .unwrap();
    assert_eq!(delete.status(), StatusCode::NOT_FOUND);
    assert_eq!(send(me).send().await.unwrap().status(), StatusCode::CREATED);
    let db = rusqlite::Connection::open(ws.root.join("local_workspace.sqlite")).unwrap();
    // A repeated client message must not duplicate the original turn. Archive
    // while the model is still running, after its first permission check.
    let retry = stream(id, me).send().await.unwrap();
    db.execute(
        "UPDATE local_chat_threads SET archived=1 WHERE thread_id=?1",
        [id],
    )
    .unwrap();
    finish.notify_one();
    let failed = retry.text().await.unwrap();
    assert!(
        failed.contains("RUN_ERROR") && !failed.contains("RUN_FINISHED"),
        "{failed}"
    );
    let archived: Value = read(id).send().await.unwrap().json().await.unwrap();
    assert_eq!(archived["thread"]["archived"], true);
    assert_eq!(archived["messages"].as_array().unwrap().len(), 3);
    assert!(!archived["capabilities"]
        .as_array()
        .unwrap()
        .contains(&json!("composer.send")));
    assert_eq!(
        archived["messages"].as_array().unwrap().last().unwrap()["card"],
        "follow up"
    );
    assert_eq!(
        send(me).send().await.unwrap().status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        stream(id, me).send().await.unwrap().status(),
        StatusCode::CONFLICT
    );
    gw.shutdown().await;
    server.abort();
}
