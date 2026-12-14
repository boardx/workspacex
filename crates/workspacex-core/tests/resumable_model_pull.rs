use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::State;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use workspacex_core::{start_gateway, CoreConfig};

#[tokio::test]
async fn streaming_model_pull_supports_live_progress_pause_and_resume() {
    let pull_attempts = Arc::new(AtomicUsize::new(0));
    let attempts_clone = Arc::clone(&pull_attempts);

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let ollama_url = format!("http://127.0.0.1:{}", addr.port());

    let mock_ollama = Router::new()
        .route(
            "/api/tags",
            get(|| async { Json(json!({ "models": [] })) }),
        )
        .route(
            "/api/pull",
            post(|State(counter): State<Arc<AtomicUsize>>| async move {
                let attempt = counter.fetch_add(1, Ordering::SeqCst);
                let stream = futures_util::stream::unfold((attempt, 0u8), |(att, step)| async move {
                    match step {
                        0 => Some((
                            Ok::<_, std::io::Error>(axum::body::Bytes::from(
                                "{\"status\":\"pulling manifest\"}\n",
                            )),
                            (att, 1),
                        )),
                        1 => Some((
                            Ok(axum::body::Bytes::from(
                                "{\"status\":\"downloading\",\"completed\":50000000,\"total\":100000000}\n",
                            )),
                            (att, 2),
                        )),
                        2 if att == 0 => {
                            // Hold open so the client can test Pause mid-download.
                            tokio::time::sleep(Duration::from_secs(5)).await;
                            None
                        }
                        2 => {
                            tokio::time::sleep(Duration::from_millis(30)).await;
                            Some((
                                Ok(axum::body::Bytes::from(
                                    "{\"status\":\"downloading\",\"completed\":100000000,\"total\":100000000}\n",
                                )),
                                (att, 3),
                            ))
                        }
                        3 => Some((
                            Ok(axum::body::Bytes::from("{\"status\":\"success\"}\n")),
                            (att, 4),
                        )),
                        _ => None,
                    }
                });
                Body::from_stream(stream).into_response()
            }),
        )
        .with_state(attempts_clone);

    let ollama_task = tokio::spawn(async move {
        let _ = axum::serve(listener, mock_ollama).await;
    });

    let test_dir = std::env::temp_dir().join(format!(
        "wsx-resumable-pull-{}",
        uuid::Uuid::new_v4().simple()
    ));
    std::fs::create_dir_all(&test_dir).unwrap();
    let gw = start_gateway(CoreConfig {
        ollama_base_url: Some(ollama_url),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(test_dir.join("model-routing.json")),
        models_dir: Some(test_dir.join("models")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let client = reqwest::Client::new();

    // 1. Start streaming pull
    let start_resp: Value = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({ "model": "qwen3.5:4b" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(start_resp["ok"], true);
    assert_eq!(start_resp["pull"]["status"], "downloading");

    // 2. Wait for 50% progress
    let mut saw_half = false;
    for _ in 0..40 {
        let st: Value = client
            .get(format!("{}/_core/models/pull/status", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pull = &st["pulls"]["qwen3.5:4b"];
        if pull["percent"].as_u64() == Some(50) {
            saw_half = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    assert!(saw_half, "expected streaming pull to report 50% progress");

    // 3. Pause mid-download -> preserves progress & marks resumable: true
    let pause_resp: Value = client
        .post(format!("{}/_core/models/pull/pause", gw.url))
        .json(&json!({ "model": "qwen3.5:4b" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(pause_resp["ok"], true);
    assert_eq!(pause_resp["pull"]["status"], "paused");
    assert_eq!(pause_resp["pull"]["resumable"], true);
    assert_eq!(pause_resp["pull"]["percent"], 50);

    // 4. Resume download -> finishes to installed 100%
    let resume_resp: Value = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({ "model": "qwen3.5:4b" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(resume_resp["ok"], true);
    assert_eq!(resume_resp["pull"]["status"], "downloading");

    let mut installed = false;
    for _ in 0..40 {
        let st: Value = client
            .get(format!("{}/_core/models/pull/status", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pull = &st["pulls"]["qwen3.5:4b"];
        if pull["status"].as_str() == Some("installed") && pull["percent"].as_u64() == Some(100) {
            installed = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    assert!(installed, "expected resumed pull to finish as installed 100%");
    assert_eq!(pull_attempts.load(Ordering::SeqCst), 2);

    gw.shutdown().await;
    ollama_task.abort();
    let _ = std::fs::remove_dir_all(&test_dir);
}
