//! Desktop speech routing through a real gateway, SQLite and a loopback-only upstream.
use std::{
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    extract::{ws::Message, Request, State, WebSocketUpgrade},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use reqwest::Client;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio_tungstenite::{
    connect_async,
    tungstenite::{client::IntoClientRequest, Error as WsError},
};
use uuid::Uuid;
use workspacex_core::{start_gateway, CoreConfig, GatewayHandle};

const TOKEN: &str = "signed-in-test-session";
const SESSIONS: &str = "/recording/realtime-asr/sessions";
const TAGS: &str = "/recording/realtime-asr/tags";
const CLOUD_ID: &str = "personal-transcription-550e8400-e29b-41d4-a716-446655440000";
type Calls = Arc<Mutex<Vec<String>>>;

async fn upstream(State(calls): State<Calls>, req: Request) -> Response {
    use axum::extract::FromRequestParts;
    let path = req
        .uri()
        .path()
        .strip_prefix("/api")
        .unwrap_or(req.uri().path());
    calls
        .lock()
        .unwrap()
        .push(format!("{} {path}", req.method()));
    let recording = path.ends_with("/stream") || path.ends_with("/asr-stream");
    if recording || path == "/chat/asr-draft" {
        if path.ends_with("/asr-stream") {
            assert_eq!(
                req.uri().query(),
                Some("captureId=cloud-capture&ticket=cloud-ticket")
            );
        } else if recording {
            assert_eq!(req.uri().query(), Some("ticket=cloud-ticket"));
        } else {
            assert_eq!(
                req.headers()["sec-websocket-protocol"],
                format!("bearer.{TOKEN}")
            );
        }
        let (mut parts, _) = req.into_parts();
        let ws = WebSocketUpgrade::from_request_parts(&mut parts, &())
            .await
            .unwrap();
        return ws.protocols([format!("bearer.{TOKEN}")]).on_upgrade(
            move |mut socket| async move {
                // A server that drops an unread start frame resets TCP on Windows.
                if recording {
                    let start = socket.recv().await.unwrap().unwrap().into_text().unwrap();
                    assert_eq!(start, r#"{"type":"start"}"#);
                }
                socket
                    .send(Message::Text("cloud-stream".into()))
                    .await
                    .unwrap();
                let _ = socket.send(Message::Close(None)).await;
            },
        );
    }
    if req
        .headers()
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        != Some(format!("Bearer {TOKEN}").as_str())
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    if let Some(session) = path.strip_suffix("/tickets") {
        // issueRealtimeAsrTicket in personal-transcription-usecases.ts issues this routed alias.
        let stream = if path.ends_with("/routed-session/tickets") {
            "/recording/sessions/routed-session/asr-stream?captureId=cloud-capture".to_string()
        } else {
            format!("{session}/captures/cloud-capture/stream")
        };
        return Json(json!({
            "captureId":"cloud-capture", "ticket":"cloud-ticket",
            "expiresAt":"2099-01-01T00:00:00Z",
            "websocketPath":stream
        }))
        .into_response();
    }
    if path == SESSIONS && req.method() == "GET" {
        return Json(json!({"query":req.uri().query(), "items":[{"sessionId":CLOUD_ID}]}))
            .into_response();
    }
    assert_eq!(req.uri().query(), None, "projectId is desktop-only");
    if path == TAGS {
        return Json(json!({"tags":["cloud"]})).into_response();
    }
    Json(json!({"sessionId":CLOUD_ID, "name":"test"})).into_response()
}

struct Fixture {
    root: PathBuf,
    gateway: GatewayHandle,
    client: Client,
    calls: Calls,
    server: tokio::task::JoinHandle<()>,
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.server.abort();
        let _ = fs::remove_dir_all(&self.root);
    }
}

impl Fixture {
    async fn new(preset: &str, explicit_upstream: bool) -> Self {
        let calls = Calls::default();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new().fallback(upstream).with_state(calls.clone());
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let root = std::env::temp_dir().join(format!("wsx-speech-{}", Uuid::new_v4()));
        let models = root.join("models");
        assert_eq!(
            workspacex_core::config::resolve_workspacex_root_dir(&models),
            root
        );
        // Only the start handshake is needed. Never execute an ASR binary.
        let pack = models.join("sensevoice-small-int8");
        fs::create_dir_all(&pack).unwrap();
        let binary = pack.join(workspacex_core::voice::sherpa_binary_name());
        fs::write(&binary, "fixture").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(binary, fs::Permissions::from_mode(0o755)).unwrap();
        }
        fs::write(pack.join("model.int8.onnx"), "fixture").unwrap();
        fs::write(pack.join("tokens.txt"), "fixture").unwrap();
        // Pin both possible proxy targets to the loopback listener before startup.
        fs::write(
            root.join("runtime-mode.json"),
            json!({
                "mode": "cloud-online", "cloud_origin": origin, "cloud_region": "cn"
            })
            .to_string(),
        )
        .unwrap();
        let gateway = start_gateway(CoreConfig {
            bind_host: "127.0.0.1".into(),
            bind_port: 0,
            api_upstream: if explicit_upstream {
                origin.clone()
            } else {
                String::new()
            },
            models_dir: Some(models),
            knowledge_db_path: Some(root.join("knowledge.sqlite")),
            policy_path: Some(root.join("policy.json")),
            ..CoreConfig::default()
        })
        .await
        .unwrap();
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        let fixture = Self {
            root,
            gateway,
            client,
            calls,
            server,
        };
        let mode = fixture.get("/_core/mode").await;
        assert_eq!(mode["cloud_origin"], origin);
        let mut policy = json!({"preset": preset});
        if preset == "custom" {
            policy["slots"] = json!({"audio.asr":{"target":"cloud","modelId":"cloud-asr"}});
        }
        let saved = fixture.post("/v1/runtime/policy", policy).await;
        assert_eq!(saved["policy"]["preset"], preset);
        fixture
    }

    async fn get(&self, path: &str) -> Value {
        self.client
            .get(format!("{}{path}", self.gateway.url))
            .bearer_auth(TOKEN)
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json()
            .await
            .unwrap()
    }

    async fn post(&self, path: &str, body: Value) -> Value {
        self.client
            .post(format!("{}{path}", self.gateway.url))
            .bearer_auth(TOKEN)
            .json(&body)
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json()
            .await
            .unwrap()
    }

    async fn record(&self, local: bool) {
        let sessions = format!("/api{SESSIONS}");
        let created = self
            .post(&sessions, json!({"name":"test", "tags":[]}))
            .await;
        let id = created["sessionId"].as_str().unwrap();
        let session = format!("{sessions}/{id}");
        let ticket = self.post(&format!("{session}/tickets"), json!({})).await;
        let saved = self.get(&session).await;
        assert_eq!(saved["sessionId"], id);
        if local {
            assert!(
                self.calls.lock().unwrap().is_empty(),
                "local REST was proxied"
            );
            assert!(ticket["ticket"].as_str().unwrap().starts_with("local-asr-"));
        } else {
            assert_eq!(id, CLOUD_ID);
            assert_eq!(ticket["ticket"], "cloud-ticket");
        }
        let path = ticket["websocketPath"].as_str().unwrap();
        let url = format!(
            "ws://{}{path}?ticket={}",
            self.gateway.addr,
            ticket["ticket"].as_str().unwrap()
        );
        let frame = tokio::time::timeout(Duration::from_secs(5), async {
            let (mut ws, _) = connect_async(url).await.unwrap();
            ws.send(r#"{"type":"start"}"#.into()).await.unwrap();
            ws.next().await.unwrap().unwrap().into_text().unwrap()
        })
        .await
        .unwrap();
        if local {
            let event: Value = serde_json::from_str(&frame).unwrap();
            assert_eq!(event["type"], "ready");
            assert!(self.calls.lock().unwrap().is_empty());
        } else {
            assert_eq!(frame, "cloud-stream");
            assert_eq!(
                *self.calls.lock().unwrap(),
                [
                    format!("POST {SESSIONS}"),
                    format!("POST {SESSIONS}/{id}/tickets"),
                    format!("GET {SESSIONS}/{id}"),
                    format!("GET {path}"),
                ]
            );
        }
        let route = self.get("/_core/voice/route").await;
        assert_eq!(route["transport"], if local { "local" } else { "cloud" });
    }
}

#[tokio::test]
async fn signed_in_a_b_c_keep_recording_and_ticket_local_with_an_upstream() {
    for preset in ["local-only", "hybrid-cn", "hybrid-flagship"] {
        Fixture::new(preset, true).await.record(true).await;
    }
}

#[tokio::test]
async fn signed_in_custom_cloud_asr_routes_rest_ticket_and_stream_together() {
    for explicit in [true, false] {
        Fixture::new("custom", explicit).await.record(false).await;
    }
}

#[tokio::test]
async fn hybrid_project_uses_cloud_transcripts_but_local_tickets_and_socket() {
    for (preset, explicit) in [("hybrid-cn", true), ("hybrid-flagship", false)] {
        let f = Fixture::new(preset, explicit).await;
        let list = f
            .get(&format!("/api{SESSIONS}?tag=one&projectId=p1&cursor=a%2Fb"))
            .await;
        assert_eq!(list["query"], "tag=one&cursor=a%2Fb");
        let tags = f.get(&format!("/api{TAGS}?projectId=p1")).await;
        assert_eq!(tags["tags"], json!(["cloud"]));
        let created = f
            .post(
                &format!("/api{SESSIONS}?projectId=p1"),
                json!({"name":"project"}),
            )
            .await;
        assert_eq!(created["sessionId"], CLOUD_ID);
        let session = format!("/api{SESSIONS}/{CLOUD_ID}");
        assert_eq!(f.get(&session).await["sessionId"], CLOUD_ID);
        f.client
            .patch(format!("{}{session}/content", f.gateway.url))
            .bearer_auth(TOKEN)
            .json(&json!({"content":"test"}))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap();
        let ticket = f.post(&format!("{session}/tickets"), json!({})).await;
        assert!(ticket["ticket"].as_str().unwrap().starts_with("local-asr-"));
        start_local(&f, &ticket).await;
        let release = f
            .client
            .post(format!("{}{session}/stop", f.gateway.url))
            .bearer_auth(TOKEN)
            .json(&json!({"captureId":ticket["captureId"]}))
            .send()
            .await
            .unwrap();
        assert_eq!(release.status(), StatusCode::NO_CONTENT);
        assert_eq!(
            *f.calls.lock().unwrap(),
            [
                format!("GET {SESSIONS}"),
                format!("GET {TAGS}"),
                format!("POST {SESSIONS}"),
                format!("GET {SESSIONS}/{CLOUD_ID}"),
                format!("PATCH {SESSIONS}/{CLOUD_ID}/content"),
            ]
        );
    }
}

#[tokio::test]
async fn local_or_isolated_blocks_cloud_transcript_capture_and_project_routing() {
    for preset in ["local-only", "hybrid-cn"] {
        let f = Fixture::new(preset, true).await;
        f.gateway.set_isolated_mode(preset != "local-only");
        let created = f
            .post(
                &format!("/api{SESSIONS}?projectId=p1"),
                json!({"name":"local"}),
            )
            .await;
        assert!(created["sessionId"].as_str().unwrap().starts_with("rec-"));
        let response = f
            .client
            .post(format!(
                "{}/api{SESSIONS}/{CLOUD_ID}/tickets",
                f.gateway.url
            ))
            .bearer_auth(TOKEN)
            .send()
            .await
            .unwrap();
        assert!(!response.status().is_success());
        assert!(f.calls.lock().unwrap().is_empty());
    }
}

#[tokio::test]
async fn project_marker_does_not_enable_cloud_for_a_guest_or_change_custom_cloud_asr() {
    let f = Fixture::new("hybrid-cn", false).await;
    let empty = f
        .post(
            &format!("/api{SESSIONS}?projectId=%20"),
            json!({"name":"personal"}),
        )
        .await;
    assert!(empty["sessionId"].as_str().unwrap().starts_with("rec-"));
    f.client
        .get(format!("{}/api{SESSIONS}?projectId=p1", f.gateway.url))
        .bearer_auth("guest-local-offline")
        .send()
        .await
        .unwrap();
    assert!(f.calls.lock().unwrap().is_empty());
    let f = Fixture::new("custom", false).await;
    let created = f
        .post(
            &format!("/api{SESSIONS}?projectId=p1"),
            json!({"name":"project"}),
        )
        .await;
    assert_eq!(created["sessionId"], CLOUD_ID);
    let ticket = f
        .post(&format!("/api{SESSIONS}/{CLOUD_ID}/tickets"), json!({}))
        .await;
    assert_eq!(ticket["ticket"], "cloud-ticket");
}

#[tokio::test]
async fn cloud_ticket_with_routed_capture_query_uses_the_reserved_upstream_path() {
    for explicit in [false, true] {
        let f = Fixture::new("custom", explicit).await;
        let path = format!("{SESSIONS}/routed-session/tickets");
        let ticket = f.post(&format!("/api{path}"), json!({})).await;
        // BoardxRealtimeAsrClient preserves existing query parameters and adds the ticket.
        let mut url = reqwest::Url::parse(&format!(
            "ws://{}/api{}",
            f.gateway.addr,
            ticket["websocketPath"].as_str().unwrap()
        ))
        .unwrap();
        url.query_pairs_mut()
            .append_pair("ticket", ticket["ticket"].as_str().unwrap());
        let frame = tokio::time::timeout(Duration::from_secs(5), async {
            let (mut ws, _) = connect_async(url.as_str()).await.unwrap();
            ws.send(r#"{"type":"start"}"#.into()).await.unwrap();
            ws.next().await.unwrap().unwrap().into_text().unwrap()
        })
        .await
        .unwrap();
        assert_eq!(frame, "cloud-stream");
        assert_eq!(
            *f.calls.lock().unwrap(),
            [
                format!("POST {path}"),
                "GET /recording/sessions/routed-session/asr-stream".into()
            ]
        );
    }
}

#[tokio::test]
async fn local_transcript_stays_local_after_switching_to_cloud_asr() {
    let f = Fixture::new("local-only", false).await;
    let sessions = format!("/api{SESSIONS}");
    let created = f.post(&sessions, json!({"name":"local", "tags":[]})).await;
    let session = format!("{sessions}/{}", created["sessionId"].as_str().unwrap());
    f.post(
        "/v1/runtime/policy",
        json!({"preset":"custom","slots":{"audio.asr":{"target":"cloud","modelId":"cloud-asr"}}}),
    )
    .await;
    assert_eq!(f.get("/_core/voice/route").await["transport"], "cloud");
    f.client
        .patch(format!("{}{session}/content", f.gateway.url))
        .bearer_auth(TOKEN)
        .json(&json!({"content":"private draft"}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    let saved = f.get(&session).await;
    let ticket = f.post(&format!("{session}/tickets"), json!({})).await;
    assert!(
        f.calls.lock().unwrap().is_empty(),
        "local content reached cloud"
    );
    assert_eq!(saved["content"], "private draft");
    assert!(ticket["ticket"].as_str().unwrap().starts_with("local-asr-"));
    start_local(&f, &ticket).await;
    assert!(f.calls.lock().unwrap().is_empty());
}

async fn start_local(f: &Fixture, ticket: &Value) {
    let url = format!(
        "ws://{}{}?ticket={}",
        f.gateway.addr,
        ticket["websocketPath"].as_str().unwrap(),
        ticket["ticket"].as_str().unwrap()
    );
    let (mut ws, _) = connect_async(url).await.unwrap();
    ws.send(r#"{"type":"start"}"#.into()).await.unwrap();
    let event: Value =
        serde_json::from_str(&ws.next().await.unwrap().unwrap().into_text().unwrap()).unwrap();
    assert_eq!(event["type"], "ready");
}

fn chat_request(f: &Fixture) -> axum::http::Request<()> {
    let mut request = format!("ws://{}/chat/asr-draft", f.gateway.addr)
        .into_client_request()
        .unwrap();
    request.headers_mut().insert(
        "sec-websocket-protocol",
        format!("bearer.{TOKEN}").parse().unwrap(),
    );
    request
}

#[tokio::test]
async fn local_only_blocks_chat_draft_websocket_before_proxying() {
    let f = Fixture::new("local-only", true).await;
    let result = tokio::time::timeout(Duration::from_secs(5), connect_async(chat_request(&f)))
        .await
        .unwrap();
    assert!(
        matches!(result, Err(WsError::Http(r)) if r.status() == StatusCode::SERVICE_UNAVAILABLE)
    );
    assert!(f.calls.lock().unwrap().is_empty());
}

#[tokio::test]
async fn custom_cloud_chat_uses_the_signed_in_websocket_protocol() {
    let f = Fixture::new("custom", false).await;
    let frame = tokio::time::timeout(Duration::from_secs(5), async {
        let (mut socket, _) = connect_async(chat_request(&f)).await.unwrap();
        socket.next().await.unwrap().unwrap().into_text().unwrap()
    })
    .await
    .unwrap();
    assert_eq!(frame, "cloud-stream");
    assert_eq!(*f.calls.lock().unwrap(), ["GET /chat/asr-draft"]);
}

#[tokio::test]
async fn switching_to_a_invalidates_pending_cloud_tickets_even_after_switching_back() {
    let f = Fixture::new("custom", true).await;
    let ticket = f
        .post(&format!("/api{SESSIONS}/cloud-session/tickets"), json!({}))
        .await;
    let url = format!(
        "ws://{}/api{}?ticket={}",
        f.gateway.addr,
        ticket["websocketPath"].as_str().unwrap(),
        ticket["ticket"].as_str().unwrap()
    );
    for policy in [
        json!({"preset":"local-only"}),
        json!({"preset":"custom","slots":{"audio.asr":{"target":"cloud","modelId":"cloud-asr"}}}),
    ] {
        f.post("/v1/runtime/policy", policy).await;
        let result = tokio::time::timeout(Duration::from_secs(5), connect_async(&url))
            .await
            .unwrap();
        assert!(
            matches!(result, Err(WsError::Http(_))),
            "stale ticket must not open a recording"
        );
    }
    assert_eq!(
        *f.calls.lock().unwrap(),
        [format!("POST {SESSIONS}/cloud-session/tickets")]
    );
}
