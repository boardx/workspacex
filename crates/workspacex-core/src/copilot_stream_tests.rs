use crate::config::CoreConfig;
use crate::gateway::start_gateway;
use axum::body::Body;
use axum::http::{header, StatusCode};
use axum::response::Response;
use axum::routing::post;
use axum::Router;
use bytes::Bytes;
use futures_util::stream;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;

fn parse_sse_events(body: &str) -> Vec<Value> {
    body.lines()
        .filter_map(|line| line.trim().strip_prefix("data:"))
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "[DONE]")
        .filter_map(|s| serde_json::from_str::<Value>(s).ok())
        .collect()
}

#[test]
fn fallback_thread_title_strips_attachment_grounding_and_newlines() {
    let raw = "提取附件里的 Revenue 和 YoY Growth 数字\n\n【附件内容：financial.pdf】\nRevenue: 8,420";
    assert_eq!(
        super::sanitize_fallback_thread_title(raw),
        "提取附件里的 Revenue 和 YoY Growth 数字"
    );
}

#[tokio::test]
async fn copilotkit_streams_multiple_deltas_from_ollama_and_persists_sqlite_history() {
    let ollama_app = Router::new().route(
        "/api/chat",
        post(|axum::Json(body): axum::Json<Value>| async move {
            assert_eq!(body["think"], false);
            assert_eq!(body["options"]["num_ctx"], super::local_chat_context());
            assert!(body["options"]["num_predict"].as_u64().unwrap_or(0) >= 4096);
            let chunks: Vec<Result<Bytes, std::io::Error>> = vec![
                Ok(Bytes::from(
                    "{\"message\":{\"role\":\"assistant\",\"content\":\"Hello \"},\"done\":false}\n",
                )),
                Ok(Bytes::from(
                    "{\"message\":{\"role\":\"assistant\",\"content\":\"streaming \"},\"done\":false}\n",
                )),
                Ok(Bytes::from(
                    "{\"message\":{\"role\":\"assistant\",\"content\":\"world!\"},\"done_reason\":\"stop\",\"done\":true}",
                )),
            ];
            let s = stream::iter(chunks);
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/x-ndjson")
                .body(Body::from_stream(s))
                .unwrap()
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_port = listener.local_addr().unwrap().port();
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(listener, ollama_app).await;
    });

    let policy_path =
        std::env::temp_dir().join(format!("wsx-stream-ollama-{}.json", Uuid::new_v4().simple()));
    let gw = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        ollama_base_url: Some(format!("http://127.0.0.1:{ollama_port}")),
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(policy_path.clone()),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let thread_id = format!("thr-stream-{}", Uuid::new_v4().simple());
    let resp = reqwest::Client::new()
        .post(format!("{}/api/copilotkit", gw.url))
        .header("x-workspacex-model-policy", "local-only")
        .json(&json!({
            "threadId": thread_id,
            "runId": "run-ollama-1",
            "messages": [{ "role": "user", "content": "Say hello" }],
            "forwardedProps": { "chatThreadId": thread_id }
        }))
        .send()
        .await
        .unwrap();

    assert_eq!(resp.status(), StatusCode::OK);
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(ct.contains("text/event-stream"), "expected SSE content-type, got {ct}");

    let raw_sse = resp.text().await.unwrap();
    let events = parse_sse_events(&raw_sse);
    assert_eq!(events.first().and_then(|e| e["type"].as_str()), Some("RUN_STARTED"));
    assert_eq!(events.last().and_then(|e| e["type"].as_str()), Some("RUN_FINISHED"));

    let deltas: Vec<&str> = events
        .iter()
        .filter(|e| e["type"] == "TEXT_MESSAGE_CONTENT")
        .filter_map(|e| e["delta"].as_str())
        .collect();
    assert!(
        deltas.len() >= 3,
        "expected multiple streamed deltas, got {deltas:?}"
    );
    assert_eq!(deltas.concat(), "Hello streaming world!");

    let msgs_resp: Value = reqwest::Client::new()
        .get(format!("{}/api/chat/threads/{}/messages", gw.url, thread_id))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let persisted = msgs_resp["messages"].as_array().cloned().unwrap_or_default();
    assert!(
        persisted.iter().any(|m| m["text"] == "Hello streaming world!"),
        "expected persisted assistant reply in SQLite history, got {persisted:?}"
    );

    gw.shutdown().await;
    ollama_task.abort();
    let _ = std::fs::remove_file(&policy_path);
}

#[tokio::test]
async fn aidt_inference_leaves_personal_history_and_draft_attachments_alone() {
    let app = Router::new().route(
        "/api/chat",
        post(|axum::Json(body): axum::Json<Value>| async move {
            // Let the test observe what actually reached the model.
            let reply = if body["messages"].to_string().contains("personal-draft-only") {
                "with draft"
            } else {
                "without draft"
            };
            format!("{}\n", json!({"message":{"content":reply},"done":true}))
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let policy = std::env::temp_dir().join(format!("wsx-aidt-stream-{}.json", Uuid::new_v4()));
    let gw = start_gateway(CoreConfig {
        api_upstream: String::new(),
        ollama_base_url: Some(base),
        knowledge_db_path: Some(":memory:".into()),
        policy_path: Some(policy.clone()),
        ..CoreConfig::default()
    }).await.unwrap();
    let client = reqwest::Client::new();
    let threads = format!("{}/api/chat/threads", gw.url);
    let draft = format!("{threads}/draft-current-chat/attachments");
    let file: Value = client.post(&draft)
        .header(header::CONTENT_TYPE, "multipart/form-data; boundary=wsx")
        .body(concat!(
            "--wsx\r\nContent-Disposition: form-data; name=\"file\"; filename=\"note.txt\"\r\n",
            "Content-Type: text/plain\r\n\r\npersonal-draft-only\r\n--wsx--\r\n",
        ))
        .send().await.unwrap().error_for_status().unwrap().json().await.unwrap();
    assert_eq!(file["extractionStatus"], "extracted");

    let stream = |body: Value| client.post(format!("{}/_core/models/chat/stream", gw.url))
        .header("x-workspacex-model-policy", "local-only")
        .header("x-workspacex-selected-model", "qwen3.5:4b")
        .json(&body);
    // The previous engine sent the same policy envelope without a correlation id.
    let legacy = json!({
        "model":"qwen3.5:4b",
        "messages":[{"role":"user","content":"请为设计思维共情访谈拟定两栏访谈提纲："}],
        "forwardedProps":{"policyPreset":"local-only","modelRoutingPolicy":"local-only"}
    });
    let marked = json!({
        "threadId": format!("aidt-{}", Uuid::new_v4()),
        "messages":[{"role":"user","content":"Generate an interview outline."}]
    });
    for body in [marked, legacy] {
        let raw = stream(body).send().await.unwrap().text().await.unwrap();
        let events = parse_sse_events(&raw);
        assert_eq!(events.last().unwrap()["type"], "RUN_FINISHED", "{raw}");
        assert!(events.iter().any(|e| e["delta"] == "without draft"), "{raw}");
        assert!(!events.iter().any(|e| e["name"] == "chat_thread_id"));
        let id = events[0]["threadId"].as_str().unwrap();
        assert!(id.starts_with("aidt-"));
        let history = client.get(format!("{threads}/{id}/messages")).send().await.unwrap();
        assert_eq!(history.status(), StatusCode::NOT_FOUND);
    }
    let list: Value = client.get(&threads).send().await.unwrap().json().await.unwrap();
    assert_eq!(list["groups"], json!([]));
    let remaining: Value = client.get(&draft).send().await.unwrap().json().await.unwrap();
    assert_eq!(remaining["items"][0]["id"], file["id"]);

    // Human input may begin with the old workshop prefix. It still owns the draft.
    let prompt = "当前环节：请帮我检查附件";
    let raw = stream(json!({
        "threadId":"personal", "runId":"personal-run",
        "messages":[{"role":"user", "content":prompt}],
        "forwardedProps":{"chatThreadId":"personal","clientMessageId":Uuid::new_v4().to_string()}
    })).send().await.unwrap().text().await.unwrap();
    assert!(raw.contains("RUN_FINISHED"), "{raw}");
    assert!(parse_sse_events(&raw).iter().any(|e| e["name"] == "chat_thread_id" && e["value"] == "personal"));
    let history: Value = client.get(format!("{threads}/personal/messages"))
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(history["messages"][0]["text"], prompt);
    assert_eq!(history["messages"][1]["text"], "with draft");
    gw.shutdown().await;
    server.abort();
    let _ = std::fs::remove_file(policy);
}

#[tokio::test]
async fn plan_b_routes_to_workspacex_cloud_server_without_byok_and_streams_sse() {
    let ollama_hits = Arc::new(AtomicUsize::new(0));
    let ollama_hits_clone = Arc::clone(&ollama_hits);
    let ollama_app = Router::new().route(
        "/api/chat",
        post(move || {
            let hits = Arc::clone(&ollama_hits_clone);
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                Response::builder()
                    .status(StatusCode::OK)
                    .body(Body::from(
                        "{\"message\":{\"content\":\"WRONG_LOCAL_FALLBACK\"},\"done\":true}\n",
                    ))
                    .unwrap()
            }
        }),
    );
    let ollama_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_port = ollama_listener.local_addr().unwrap().port();
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_app).await;
    });

    let cloud_app = Router::new().route(
        "/v1/chat/completions",
        post(|| async move {
            let chunks: Vec<Result<Bytes, std::io::Error>> = vec![
                Ok(Bytes::from(
                    "data: {\"choices\":[{\"delta\":{\"content\":\"Cloud \"}}]}\n\n",
                )),
                Ok(Bytes::from(
                    "data: {\"choices\":[{\"delta\":{\"content\":\"Plan B OK\"}}]}\n\n",
                )),
                Ok(Bytes::from("data: [DONE]\n\n")),
            ];
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "text/event-stream")
                .body(Body::from_stream(stream::iter(chunks)))
                .unwrap()
        }),
    );
    let cloud_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let cloud_port = cloud_listener.local_addr().unwrap().port();
    let cloud_task = tokio::spawn(async move {
        let _ = axum::serve(cloud_listener, cloud_app).await;
    });

    let policy_path =
        std::env::temp_dir().join(format!("wsx-plan-b-cloud-{}.json", Uuid::new_v4().simple()));
    let gw = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        ollama_base_url: Some(format!("http://127.0.0.1:{ollama_port}")),
        cloud_base_url: Some(format!("http://127.0.0.1:{cloud_port}/v1")),
        cloud_api_key: None,
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(policy_path.clone()),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let put_resp = reqwest::Client::new()
        .put(format!("{}/_core/model-routing-policy", gw.url))
        .json(&json!({ "preset": "china-balanced" }))
        .send()
        .await
        .unwrap();
    assert_eq!(put_resp.status(), StatusCode::OK);

    let resp = reqwest::Client::new()
        .post(format!("{}/api/copilotkit", gw.url))
        .json(&json!({
            "threadId": "thr-plan-b-1",
            "runId": "run-plan-b-1",
            "messages": [{ "role": "user", "content": "Hello cloud" }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let events = parse_sse_events(&resp.text().await.unwrap());

    let model_ev = events
        .iter()
        .find(|e| e["type"] == "CUSTOM" && e["name"] == "model_resolved")
        .expect("expected model_resolved custom event");
    assert_eq!(model_ev["value"]["provider"], "workspacex-cloud");
    assert_eq!(model_ev["value"]["preset"], "china-balanced");

    let deltas: Vec<&str> = events
        .iter()
        .filter(|e| e["type"] == "TEXT_MESSAGE_CONTENT")
        .filter_map(|e| e["delta"].as_str())
        .collect();
    assert_eq!(deltas.len(), 2);
    assert_eq!(deltas.concat(), "Cloud Plan B OK");
    assert_eq!(
        ollama_hits.load(Ordering::SeqCst),
        0,
        "Plan B must not silently invoke local Ollama"
    );

    gw.shutdown().await;
    cloud_task.abort();
    ollama_task.abort();
    let _ = std::fs::remove_file(&policy_path);
}

#[tokio::test]
async fn plan_b_never_silently_falls_back_to_local_ollama_when_cloud_unavailable() {
    let ollama_hits = Arc::new(AtomicUsize::new(0));
    let ollama_hits_clone = Arc::clone(&ollama_hits);
    let ollama_app = Router::new().route(
        "/api/chat",
        post(move || {
            let hits = Arc::clone(&ollama_hits_clone);
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                Response::builder()
                    .status(StatusCode::OK)
                    .body(Body::from(
                        "{\"message\":{\"content\":\"SILENT_LOCAL_FALLBACK\"},\"done\":true}\n",
                    ))
                    .unwrap()
            }
        }),
    );
    let ollama_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_port = ollama_listener.local_addr().unwrap().port();
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_app).await;
    });

    let policy_path = std::env::temp_dir().join(format!(
        "wsx-plan-b-no-fallback-{}.json",
        Uuid::new_v4().simple()
    ));
    let gw = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        ollama_base_url: Some(format!("http://127.0.0.1:{ollama_port}")),
        cloud_base_url: None,
        cloud_api_key: None,
        isolated_mode: true,
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(policy_path.clone()),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let resp = reqwest::Client::new()
        .post(format!("{}/api/copilotkit", gw.url))
        .header("x-workspacex-model-policy", "china-balanced")
        .json(&json!({
            "threadId": "thr-plan-b-blocked",
            "runId": "run-plan-b-blocked",
            "messages": [{ "role": "user", "content": "Hello" }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let events = parse_sse_events(&resp.text().await.unwrap());
    let text: String = events
        .iter()
        .filter(|e| e["type"] == "TEXT_MESSAGE_CONTENT")
        .filter_map(|e| e["delta"].as_str())
        .collect();

    assert!(
        text.contains("请先登录 WorkspaceX 账号"),
        "expected WorkspaceX Cloud sign-in notice, got: {text}"
    );
    assert!(
        !text.contains("SILENT_LOCAL_FALLBACK"),
        "must not silently fall back to local Ollama"
    );
    assert_eq!(ollama_hits.load(Ordering::SeqCst), 0);

    gw.shutdown().await;
    ollama_task.abort();
    let _ = std::fs::remove_file(&policy_path);
}

#[tokio::test]
async fn plan_d_uses_byok_and_blocks_silent_local_fallback_when_unconfigured() {
    let cloud_app = Router::new().route(
        "/v1/chat/completions",
        post(|headers: axum::http::HeaderMap| async move {
            let auth = headers
                .get(header::AUTHORIZATION)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let chunk = format!(
                "data: {{\"choices\":[{{\"delta\":{{\"content\":\"BYOK:{auth}\"}}}}]}}\n\ndata: [DONE]\n\n"
            );
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "text/event-stream")
                .body(Body::from(chunk))
                .unwrap()
        }),
    );
    let cloud_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let cloud_port = cloud_listener.local_addr().unwrap().port();
    let cloud_task = tokio::spawn(async move {
        let _ = axum::serve(cloud_listener, cloud_app).await;
    });

    let policy_path =
        std::env::temp_dir().join(format!("wsx-plan-d-byok-{}.json", Uuid::new_v4().simple()));
    let gw = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        cloud_base_url: None,
        cloud_api_key: None,
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(policy_path.clone()),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let put_resp = reqwest::Client::new()
        .put(format!("{}/_core/model-routing-policy", gw.url))
        .json(&json!({
            "preset": "custom",
            "byok": {
                "enabled": true,
                "provider": "openai",
                "endpoint": format!("http://127.0.0.1:{cloud_port}/v1"),
                "model": "gpt-4o-mini",
                "apiKey": "sk-test-byok-12345"
            }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(put_resp.status(), StatusCode::OK);

    let resp = reqwest::Client::new()
        .post(format!("{}/api/copilotkit", gw.url))
        .json(&json!({
            "threadId": "thr-plan-d-1",
            "runId": "run-plan-d-1",
            "messages": [{ "role": "user", "content": "Test BYOK" }]
        }))
        .send()
        .await
        .unwrap();
    let events = parse_sse_events(&resp.text().await.unwrap());
    let text: String = events
        .iter()
        .filter(|e| e["type"] == "TEXT_MESSAGE_CONTENT")
        .filter_map(|e| e["delta"].as_str())
        .collect();
    assert_eq!(text, "BYOK:Bearer sk-test-byok-12345");

    gw.shutdown().await;
    cloud_task.abort();
    let _ = std::fs::remove_file(&policy_path);
}

#[tokio::test]
async fn thread_title_generation_stays_local_first_even_under_plan_b() {
    let ollama_app = Router::new().route(
        "/api/chat",
        post(|| async move {
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    "{\"message\":{\"role\":\"assistant\",\"content\":\"Q3 Roadmap Summary\"}}",
                ))
                .unwrap()
        }),
    );
    let ollama_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let ollama_port = ollama_listener.local_addr().unwrap().port();
    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(ollama_listener, ollama_app).await;
    });

    let policy_path =
        std::env::temp_dir().join(format!("wsx-title-local-{}.json", Uuid::new_v4().simple()));
    let gw = start_gateway(CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: String::new(),
        ollama_base_url: Some(format!("http://127.0.0.1:{ollama_port}")),
        knowledge_db_path: Some(std::path::PathBuf::from(":memory:")),
        policy_path: Some(policy_path.clone()),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let _ = reqwest::Client::new()
        .put(format!("{}/_core/model-routing-policy", gw.url))
        .json(&json!({ "preset": "china-balanced" }))
        .send()
        .await
        .unwrap();

    let title_resp: Value = reqwest::Client::new()
        .post(format!("{}/_core/models/title", gw.url))
        .timeout(Duration::from_secs(10))
        .json(&json!({ "text": "Let us plan the Q3 roadmap and milestones" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    assert_eq!(title_resp["ok"], true);
    assert_eq!(title_resp["target"], "local");
    assert_eq!(title_resp["provider"], "ollama");
    assert_eq!(title_resp["title"], "Q3 Roadmap Summary");

    gw.shutdown().await;
    ollama_task.abort();
    let _ = std::fs::remove_file(&policy_path);
}

#[tokio::test]
async fn local_chat_failure_ends_the_run_without_saving_a_fake_reply() {
    let app = Router::new()
        .route("/api/tags", axum::routing::get(|| async {
            axum::Json(json!({"models":[{"name":"qwen3-embedding:0.6b"},{"name":"qwen2.5:1.5b"}]}))
        }))
        .route("/api/chat", post(|axum::Json(body): axum::Json<Value>| async move {
            match body["messages"][0]["content"].as_str() {
                Some("interrupted") => (StatusCode::OK, "{\"message\":{\"content\":\"partial\"}}\n{\"error\":\"failed\"}"),
                Some("eof") => (StatusCode::OK, "{\"message\":{\"content\":\"partial\"},\"done\":false}\n"),
                Some("length") => (StatusCode::OK, "{\"message\":{\"content\":\"partial\"},\"done\":true,\"done_reason\":\"length\"}"),
                _ => (StatusCode::NOT_FOUND, ""),
            }
        }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let dir = std::env::temp_dir().join(format!("wsx-offline-chat-{}", Uuid::new_v4()));
    let gw = start_gateway(CoreConfig {
        api_upstream: String::new(),
        web_upstream: None, // standalone offline Core, without a bundled desktop login
        ollama_base_url: Some(base),
        knowledge_db_path: Some(":memory:".into()),
        policy_path: Some(dir.join("policy.json")),
        models_dir: Some(dir.join("models")),
        ..CoreConfig::default()
    }).await.unwrap();
    let client = reqwest::Client::new();
    let status: Value = client.get(format!("{}/_core/models/status", gw.url))
        .send().await.unwrap().json().await.unwrap();
    assert_eq!(status["has_recommended"], false);

    for id in ["missing-model", "interrupted", "eof", "length", "unreachable"] {
        if id == "unreachable" {
            server.abort();
            tokio::task::yield_now().await;
        }
        let raw = client.post(format!("{}/api/copilotkit", gw.url))
            .header("x-workspacex-model-policy", "local-only")
            .json(&json!({
                "threadId": id, "runId": id,
                "messages": [{"role":"user", "content":id}],
                "forwardedProps":{"chatThreadId":id}
            }))
            .send().await.unwrap().text().await.unwrap();
        let events = parse_sse_events(&raw);
        let last = events.last().unwrap();
        assert_eq!(last["type"], "RUN_ERROR", "{raw}");
        let expected = match id {
            "missing-model" => "LOCAL_CHAT_MODEL_UNAVAILABLE",
            "eof" => "LOCAL_STREAM_INTERRUPTED",
            "length" => "LOCAL_CHAT_OUTPUT_LIMIT",
            _ => "LOCAL_RUNTIME_UNAVAILABLE",
        };
        assert_eq!(last["code"], expected);
        assert!(!raw.contains("127.0.0.1") && !raw.contains("RUN_FINISHED"));
        if matches!(id, "interrupted" | "eof" | "length") {
            assert!(events.iter().any(|e| e["delta"] == "partial"), "{raw}");
            assert_eq!(events[events.len()-2]["type"], "TEXT_MESSAGE_END");
        } else {
            assert!(!raw.contains("TEXT_MESSAGE_CONTENT"), "{raw}");
        }
        let history: Value = client.get(format!("{}/api/chat/threads/{id}/messages", gw.url))
            .send().await.unwrap().json().await.unwrap();
        assert!(!history["messages"].as_array().is_some_and(|items|
            items.iter().any(|m| m["authorKind"] == "agent")));
    }
    gw.shutdown().await;
    let _ = std::fs::remove_dir_all(dir);
}
