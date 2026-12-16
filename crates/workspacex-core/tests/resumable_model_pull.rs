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

/// Coordinates tests that read/write `WORKSPACEX_TEST_FREE_BYTES` or
/// `WORKSPACEX_REQUIRE_TRUSTED_MODEL_SHA256` so parallel cargo test threads
/// never observe another test's env override.
static ENV_RW_LOCK: std::sync::LazyLock<tokio::sync::RwLock<()>> =
    std::sync::LazyLock::new(|| tokio::sync::RwLock::new(()));

#[tokio::test]
async fn streaming_model_pull_supports_live_progress_pause_and_resume() {
    let _env_guard = ENV_RW_LOCK.read().await;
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

// ============================================================================
// WP2-A Hardened Model Downloader Synthetic Integration Tests
// ============================================================================

struct TestTempDir {
    path: PathBuf,
}

impl TestTempDir {
    fn new(prefix: &str) -> Self {
        let path = std::env::temp_dir().join(format!(
            "wsx-{}-{}",
            prefix,
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&path).unwrap();
        Self { path }
    }
}

impl Drop for TestTempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

struct EnvVarGuard {
    key: &'static str,
    prev: Option<String>,
}

impl EnvVarGuard {
    fn set(key: &'static str, value: &str) -> Self {
        let prev = std::env::var(key).ok();
        std::env::set_var(key, value);
        Self { key, prev }
    }
}

impl Drop for EnvVarGuard {
    fn drop(&mut self) {
        if let Some(v) = &self.prev {
            std::env::set_var(self.key, v);
        } else {
            std::env::remove_var(self.key);
        }
    }
}

fn sha256_of_bytes(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(data);
    let digest = h.finalize();
    const LUT: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push(LUT[(b >> 4) as usize] as char);
        out.push(LUT[(b & 0x0f) as usize] as char);
    }
    out
}

#[derive(Clone)]
struct RangeServerState {
    payload: Arc<Vec<u8>>,
    hits: Arc<AtomicUsize>,
    force_200_on_range: bool,
}

async fn start_mock_range_server(
    payload: Vec<u8>,
    force_200_on_range: bool,
) -> (String, Arc<AtomicUsize>, tokio::task::JoinHandle<()>) {
    use axum::http::{header, HeaderMap, StatusCode};

    let hits = Arc::new(AtomicUsize::new(0));
    let state = RangeServerState {
        payload: Arc::new(payload),
        hits: Arc::clone(&hits),
        force_200_on_range,
    };

    let app = Router::new()
        .route(
            "/weights.bin",
            get(|State(st): State<RangeServerState>, headers: HeaderMap| async move {
                st.hits.fetch_add(1, Ordering::SeqCst);
                let total = st.payload.len();
                if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
                    if let Some(spec) = range_val.strip_prefix("bytes=") {
                        let start: usize = spec
                            .split('-')
                            .next()
                            .and_then(|s| s.parse().ok())
                            .unwrap_or(0);
                        if st.force_200_on_range {
                            return (StatusCode::OK, st.payload.as_ref().clone()).into_response();
                        }
                        if start >= total {
                            return (
                                StatusCode::RANGE_NOT_SATISFIABLE,
                                [(header::CONTENT_RANGE, format!("bytes */{total}"))],
                                Vec::<u8>::new(),
                            )
                                .into_response();
                        }
                        let slice = st.payload[start..].to_vec();
                        return (
                            StatusCode::PARTIAL_CONTENT,
                            [(
                                header::CONTENT_RANGE,
                                format!("bytes {}-{}/{total}", start, total - 1),
                            )],
                            slice,
                        )
                            .into_response();
                    }
                }
                (StatusCode::OK, st.payload.as_ref().clone()).into_response()
            }),
        )
        .with_state(state);

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let url = format!("http://127.0.0.1:{}/weights.bin", addr.port());
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (url, hits, handle)
}

#[tokio::test]
async fn range_206_resume_from_existing_part_produces_exact_payload_and_verified_sha256() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let payload: Vec<u8> = (0u8..=255).cycle().take(16 * 1024).collect();
    let expected_sha = sha256_of_bytes(&payload);
    let (url, hits, server) = start_mock_range_server(payload.clone(), false).await;

    let tmp = TestTempDir::new("range-206");
    let final_path = tmp.path.join("conv_frontend.onnx");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    // Seed first 5000 bytes as an existing partial download.
    std::fs::write(&part_path, &payload[..5000]).unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let res = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "conv_frontend.onnx",
        "qwen3-asr-0.6b-int8",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some(expected_sha.to_uppercase()), // verify case-insensitive match
            required_bytes: Some(payload.len() as u64),
            expected_size_bytes: Some(payload.len() as u64),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect("206 resume should succeed");

    assert_eq!(res.bytes_written, payload.len() as u64);
    assert_eq!(res.resumed_from_bytes, 5000);
    assert_eq!(res.sha256, expected_sha);
    assert!(!res.reset_due_to_416);
    assert!(!res.reset_due_to_200);
    assert_eq!(hits.load(Ordering::SeqCst), 1);
    assert!(!part_path.exists(), ".part should be renamed atomically");
    assert_eq!(std::fs::read(&final_path).unwrap(), payload);

    server.abort();
}

#[tokio::test]
async fn range_416_stale_oversized_part_truncates_and_retries_from_byte_zero() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let payload: Vec<u8> = (0u8..=250).cycle().take(8 * 1024).collect();
    let expected_sha = sha256_of_bytes(&payload);
    let (url, hits, server) = start_mock_range_server(payload.clone(), false).await;

    let tmp = TestTempDir::new("range-416");
    let final_path = tmp.path.join("encoder.int8.onnx");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    // Seed a stale oversized .part larger than remote file -> server returns 416.
    std::fs::write(&part_path, vec![0xAAu8; payload.len() + 2048]).unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let res = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "encoder.int8.onnx",
        "qwen3-asr-0.6b-int8",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some(expected_sha.clone()),
            required_bytes: Some(payload.len() as u64),
            expected_size_bytes: Some(payload.len() as u64),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect("416 retry from byte 0 should succeed");

    assert!(res.reset_due_to_416);
    assert_eq!(res.resumed_from_bytes, 0);
    assert_eq!(res.bytes_written, payload.len() as u64);
    assert_eq!(res.sha256, expected_sha);
    assert_eq!(hits.load(Ordering::SeqCst), 2, "expected initial 416 + 1 retry");
    assert_eq!(std::fs::read(&final_path).unwrap(), payload);

    server.abort();
}

#[tokio::test]
async fn range_200_ok_response_truncates_instead_of_corrupting_by_appending() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let payload: Vec<u8> = b"EXACT-FULL-PAYLOAD-0123456789".repeat(256);
    let expected_sha = sha256_of_bytes(&payload);
    // Server ignores Range header and returns 200 OK with full payload.
    let (url, hits, server) = start_mock_range_server(payload.clone(), true).await;

    let tmp = TestTempDir::new("range-200");
    let final_path = tmp.path.join("dict.txt");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    std::fs::write(&part_path, b"STALE-PREFIX-THAT-MUST-BE-TRUNCATED").unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let res = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "dict.txt",
        "pp-ocrv5-mobile",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some(expected_sha.clone()),
            required_bytes: Some(payload.len() as u64),
            expected_size_bytes: Some(payload.len() as u64),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect("200 reset should truncate and succeed");

    assert!(res.reset_due_to_200);
    assert!(!res.reset_due_to_416);
    assert_eq!(res.resumed_from_bytes, 0);
    assert_eq!(res.bytes_written, payload.len() as u64);
    assert_eq!(res.sha256, expected_sha);
    assert_eq!(hits.load(Ordering::SeqCst), 1);
    assert_eq!(std::fs::read(&final_path).unwrap(), payload);

    server.abort();
}

#[tokio::test]
async fn tampered_byte_fails_closed_with_sha256_mismatch_and_deletes_part() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let payload: Vec<u8> = b"authentic-model-weights-block-".repeat(200);
    let mut tampered = payload.clone();
    tampered[123] ^= 0xFF;
    let expected_sha = sha256_of_bytes(&payload);
    let (url, _hits, server) = start_mock_range_server(tampered, false).await;

    let tmp = TestTempDir::new("sha256-mismatch");
    let final_path = tmp.path.join("model.gguf");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let err = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "model.gguf",
        "qwen3-tts-0.6b-customvoice",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some(expected_sha.clone()),
            required_bytes: Some(payload.len() as u64),
            expected_size_bytes: Some(payload.len() as u64),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("tampered payload must fail closed");

    assert_eq!(err.code, workspacex_core::models::ERR_SHA256_MISMATCH);
    assert_eq!(err.expected_sha256.as_deref(), Some(expected_sha.as_str()));
    assert!(err.actual_sha256.is_some());
    assert!(!part_path.exists(), "corrupted .part must be deleted immediately");
    assert!(
        !final_path.exists(),
        "final file must never be created on SHA-256 mismatch"
    );

    server.abort();
}

#[tokio::test]
async fn insufficient_disk_space_preflight_rejects_with_zero_http_hits() {
    let _env_write = ENV_RW_LOCK.write().await;
    let _free_override = EnvVarGuard::set(workspacex_core::models::ENV_TEST_FREE_BYTES, "1024");

    let payload = vec![0x42u8; 4096];
    let (url, hits, server) = start_mock_range_server(payload.clone(), false).await;

    let tmp = TestTempDir::new("disk-preflight");
    let final_path = tmp.path.join("flux2-klein-4b").join("weights.gguf");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let err = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "weights.gguf",
        "flux2-klein-4b",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: None,
            required_bytes: Some(4096),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("preflight must reject when available < required * 1.15");

    let expected_req = workspacex_core::models::required_bytes_with_margin(4096);
    assert_eq!(err.code, workspacex_core::models::ERR_INSUFFICIENT_DISK_SPACE);
    assert_eq!(err.available_bytes, Some(1024));
    assert_eq!(err.required_bytes, Some(expected_req));
    assert_eq!(err.shortfall_bytes, Some(expected_req - 1024));
    assert_eq!(
        hits.load(Ordering::SeqCst),
        0,
        "must issue 0 HTTP requests on preflight failure"
    );
    assert!(!part_path.exists(), "must not create .part on preflight failure");
    assert!(!final_path.exists());

    server.abort();
}

#[tokio::test]
async fn cancel_pull_aborts_task_marks_cancelled_and_removes_part_files() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let tmp = TestTempDir::new("cancel-pull");
    let models_dir = tmp.path.join("models");
    let asr_dir = models_dir.join("qwen3-asr-0.6b-int8");
    let nested_dir = asr_dir.join("tokenizer");
    std::fs::create_dir_all(&nested_dir).unwrap();

    let part1 = asr_dir.join("conv_frontend.onnx.part");
    let part2 = nested_dir.join("vocab.json.part");
    let keep_file = asr_dir.join("keep.txt");
    std::fs::write(&part1, b"partial-1").unwrap();
    std::fs::write(&part2, b"partial-2").unwrap();
    std::fs::write(&keep_file, b"keep").unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let tasks = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let dummy_task = tokio::spawn(async {
        tokio::time::sleep(Duration::from_secs(60)).await;
    });
    tasks
        .lock()
        .unwrap()
        .insert("qwen3-asr-0.6b-int8".to_string(), dummy_task);

    let mgr = workspacex_core::models::ModelPullManager::new(
        models_dir,
        Arc::clone(&pulls),
        Arc::clone(&tasks),
    );
    let res = mgr
        .cancel_pull("qwen3-asr-0.6b-int8")
        .await
        .expect("cancel_pull should succeed");

    assert_eq!(res.progress.status, "cancelled");
    assert!(!res.progress.resumable);
    assert!(res.aborted_active_task);
    assert_eq!(res.removed_part_files, 2);
    assert!(!part1.exists());
    assert!(!part2.exists());
    assert!(
        keep_file.exists(),
        "non-.part files should remain untouched by cancel"
    );
    assert!(tasks.lock().unwrap().is_empty());
}

#[tokio::test]
async fn delete_model_removes_installed_dir_and_rejects_unknown_traversal_and_symlink_escape() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let tmp = TestTempDir::new("delete-model");
    let models_dir = tmp.path.join("models");
    let external_dir = tmp.path.join("external-secret");
    std::fs::create_dir_all(&models_dir).unwrap();
    std::fs::create_dir_all(&external_dir).unwrap();
    let external_file = external_dir.join("do-not-delete.txt");
    std::fs::write(&external_file, b"precious-user-data").unwrap();

    // 1. Valid installed synthetic model dir is deleted cleanly.
    let u2_dir = models_dir.join("u2netp");
    std::fs::create_dir_all(&u2_dir).unwrap();
    std::fs::write(u2_dir.join("u2netp.onnx"), b"synthetic").unwrap();
    let deleted = workspacex_core::models::delete_model(&models_dir, "u2netp")
        .expect("valid catalog model should delete cleanly");
    assert!(deleted.deleted);
    assert_eq!(deleted.removed_bytes, 9);
    assert!(!u2_dir.exists());

    // 2. Unknown model ID rejected.
    let err_unknown = workspacex_core::models::delete_model(&models_dir, "not-a-real-model")
        .expect_err("unknown model id must be rejected");
    assert_eq!(err_unknown.code, workspacex_core::models::ERR_UNKNOWN_MODEL);

    // 3. Path traversal rejected without touching external files.
    let err_traversal = workspacex_core::models::delete_model(&models_dir, "../external-secret")
        .expect_err("path traversal must be rejected");
    assert_eq!(
        err_traversal.code,
        workspacex_core::models::ERR_INVALID_MODEL_PATH
    );
    assert!(external_file.exists());

    // 4. Symlink escape (top-level model dir symlink pointing outside models_dir) rejected.
    #[cfg(unix)]
    {
        let symlink_target = models_dir.join("flux2-klein-4b");
        std::os::unix::fs::symlink(&external_dir, &symlink_target).unwrap();
        let err_symlink = workspacex_core::models::delete_model(&models_dir, "flux2-klein-4b")
            .expect_err("top-level symlink escape must be rejected");
        assert_eq!(
            err_symlink.code,
            workspacex_core::models::ERR_INVALID_MODEL_PATH
        );
        assert!(
            external_file.exists(),
            "external file must NEVER be deleted via symlink"
        );
        let _ = std::fs::remove_file(&symlink_target);

        // Also test nested symlink inside model dir pointing outside models_dir.
        let nested_model_dir = models_dir.join("qwen3-tts-0.6b-customvoice");
        std::fs::create_dir_all(&nested_model_dir).unwrap();
        let nested_link = nested_model_dir.join("escape-link");
        std::os::unix::fs::symlink(&external_dir, &nested_link).unwrap();
        let err_nested =
            workspacex_core::models::delete_model(&models_dir, "qwen3-tts-0.6b-customvoice")
                .expect_err("nested symlink escape must be rejected");
        assert_eq!(
            err_nested.code,
            workspacex_core::models::ERR_INVALID_MODEL_PATH
        );
        assert!(
            external_file.exists(),
            "external file must NEVER be deleted via nested symlink"
        );
    }
}

// ============================================================================
// WP2-A-v2 Remediation Negative-Regression Tests
// ============================================================================

#[tokio::test]
async fn range_206_missing_content_range_fails_closed_and_deletes_part() {
    use axum::http::StatusCode;

    let _env_guard = ENV_RW_LOCK.read().await;
    let payload: Vec<u8> = b"0123456789abcdef".repeat(64);
    let body_slice = payload[256..].to_vec();

    let app = Router::new().route(
        "/weights.bin",
        get(move || {
            let b = body_slice.clone();
            async move {
                // Intentionally omit Content-Range header on 206 Partial Content
                (StatusCode::PARTIAL_CONTENT, b).into_response()
            }
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let url = format!("http://127.0.0.1:{}/weights.bin", addr.port());
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let tmp = TestTempDir::new("missing-cr");
    let final_path = tmp.path.join("u2netp.onnx");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    std::fs::write(&part_path, &payload[..256]).unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let err = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "u2netp.onnx",
        "u2netp",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_size_bytes: Some(payload.len() as u64),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("206 without Content-Range must fail closed");

    assert_eq!(err.code, workspacex_core::models::ERR_INVALID_CONTENT_RANGE);
    assert!(
        !part_path.exists(),
        ".part must be deleted on invalid Content-Range"
    );
    assert!(!final_path.exists(), "final_path must never be created");

    server.abort();
}

#[tokio::test]
async fn range_206_mismatched_start_offset_fails_closed_and_deletes_part() {
    use axum::http::{header, StatusCode};

    let _env_guard = ENV_RW_LOCK.read().await;
    let payload: Vec<u8> = b"0123456789abcdef".repeat(64);
    let total = payload.len();
    // Existing .part is 256 bytes, but server lies and sends Content-Range starting at 128!
    let body_slice = payload[128..].to_vec();

    let app = Router::new().route(
        "/weights.bin",
        get(move || {
            let b = body_slice.clone();
            async move {
                (
                    StatusCode::PARTIAL_CONTENT,
                    [(
                        header::CONTENT_RANGE,
                        format!("bytes 128-{}/{total}", total - 1),
                    )],
                    b,
                )
                    .into_response()
            }
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let url = format!("http://127.0.0.1:{}/weights.bin", addr.port());
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let tmp = TestTempDir::new("mismatched-cr");
    let final_path = tmp.path.join("u2netp.onnx");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    std::fs::write(&part_path, &payload[..256]).unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let err = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "u2netp.onnx",
        "u2netp",
        0,
        total as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_size_bytes: Some(total as u64),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("206 with mismatched Content-Range start must fail closed");

    assert_eq!(err.code, workspacex_core::models::ERR_INVALID_CONTENT_RANGE);
    assert!(
        !part_path.exists(),
        ".part must be deleted on start offset mismatch"
    );
    assert!(!final_path.exists(), "final_path must never be created");

    server.abort();
}

#[tokio::test]
async fn truncated_and_oversized_body_fail_closed_with_size_mismatch_and_delete_part() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let expected_len: u64 = 1024;

    // 1. Truncated body (512 bytes when expected_size_bytes == 1024)
    let (trunc_url, _hits1, trunc_server) =
        start_mock_range_server(vec![0x11u8; 512], false).await;
    let tmp = TestTempDir::new("size-mismatch");
    let final_trunc = tmp.path.join("trunc.bin");
    let part_trunc = PathBuf::from(format!("{}.part", final_trunc.display()));
    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();

    let err_trunc = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &trunc_url,
        &final_trunc,
        "trunc.bin",
        "flux2-klein-4b",
        0,
        expected_len,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_size_bytes: Some(expected_len),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("truncated body must fail closed with SIZE_MISMATCH");

    assert_eq!(err_trunc.code, workspacex_core::models::ERR_SIZE_MISMATCH);
    assert_eq!(err_trunc.expected_bytes, Some(expected_len));
    assert_eq!(err_trunc.actual_bytes, Some(512));
    assert!(
        !part_trunc.exists(),
        ".part must be deleted on truncated body"
    );
    assert!(!final_trunc.exists());
    trunc_server.abort();

    // 2. Oversized body (2048 bytes when expected_size_bytes == 1024)
    let (over_url, _hits2, over_server) =
        start_mock_range_server(vec![0x22u8; 2048], false).await;
    let final_over = tmp.path.join("over.bin");
    let part_over = PathBuf::from(format!("{}.part", final_over.display()));

    let err_over = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &over_url,
        &final_over,
        "over.bin",
        "flux2-klein-4b",
        0,
        expected_len,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_size_bytes: Some(expected_len),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("oversized body must fail closed with SIZE_MISMATCH");

    assert_eq!(err_over.code, workspacex_core::models::ERR_SIZE_MISMATCH);
    assert_eq!(err_over.expected_bytes, Some(expected_len));
    assert!(
        !part_over.exists(),
        ".part must be deleted on oversized body"
    );
    assert!(!final_over.exists());
    over_server.abort();
}

#[tokio::test]
async fn require_trusted_sha256_rejects_missing_and_malformed_digest_with_zero_http_hits() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let payload = vec![0x55u8; 512];
    let (url, hits, server) = start_mock_range_server(payload.clone(), false).await;

    let tmp = TestTempDir::new("trusted-sha256");
    let final_path = tmp.path.join("weights.gguf");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();

    // 1. Missing trusted SHA-256 -> MISSING_TRUSTED_SHA256, 0 HTTP hits
    let err_missing = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "weights.gguf",
        "qwen3-tts-0.6b-customvoice",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: None,
            require_trusted_sha256: true,
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("missing trusted sha256 must fail closed before HTTP");
    assert_eq!(
        err_missing.code,
        workspacex_core::models::ERR_MISSING_TRUSTED_SHA256
    );
    assert_eq!(hits.load(Ordering::SeqCst), 0);
    assert!(!part_path.exists());
    assert!(!final_path.exists());

    // 2. Malformed SHA-256 -> INVALID_SHA256_FORMAT, 0 HTTP hits
    let err_malformed = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "weights.gguf",
        "qwen3-tts-0.6b-customvoice",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some("not-a-valid-64-char-hex-digest".to_string()),
            require_trusted_sha256: true,
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("malformed sha256 must fail closed before HTTP");
    assert_eq!(
        err_malformed.code,
        workspacex_core::models::ERR_INVALID_SHA256_FORMAT
    );
    assert_eq!(hits.load(Ordering::SeqCst), 0);
    assert!(!part_path.exists());
    assert!(!final_path.exists());

    server.abort();
}

#[tokio::test]
async fn preexisting_corrupted_final_path_is_replaced_and_valid_final_path_skips_with_zero_http_hits(
) {
    let _env_guard = ENV_RW_LOCK.read().await;
    let valid_payload: Vec<u8> = b"authentic-verified-weights-data!".repeat(64);
    let expected_sha = sha256_of_bytes(&valid_payload);
    let (url, hits, server) = start_mock_range_server(valid_payload.clone(), false).await;

    let tmp = TestTempDir::new("existing-verify");
    let final_path = tmp.path.join("model.gguf");
    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();

    // 1. Pre-existing corrupted file of the SAME length (flips 1 byte) -> must NEVER be trusted!
    let mut corrupted = valid_payload.clone();
    corrupted[42] ^= 0xFF;
    std::fs::write(&final_path, &corrupted).unwrap();

    // With verify_existing_only: true -> fails closed with SHA256_MISMATCH and 0 HTTP hits.
    let err_only = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "model.gguf",
        "qwen3-tts-0.6b-customvoice",
        0,
        valid_payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some(expected_sha.clone()),
            expected_size_bytes: Some(valid_payload.len() as u64),
            require_trusted_sha256: true,
            allowed_root_dir: Some(tmp.path.clone()),
            verify_existing_only: true,
            ..Default::default()
        },
    )
    .await
    .expect_err("verify_existing_only must fail closed on corrupted existing file");
    assert_eq!(err_only.code, workspacex_core::models::ERR_SHA256_MISMATCH);
    assert_eq!(hits.load(Ordering::SeqCst), 0);

    // With verify_existing_only: false -> deletes corrupted file and re-downloads cleanly!
    let redownloaded = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "model.gguf",
        "qwen3-tts-0.6b-customvoice",
        0,
        valid_payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some(expected_sha.clone()),
            expected_size_bytes: Some(valid_payload.len() as u64),
            require_trusted_sha256: true,
            allowed_root_dir: Some(tmp.path.clone()),
            verify_existing_only: false,
            ..Default::default()
        },
    )
    .await
    .expect("corrupted existing file should be replaced cleanly");

    assert!(!redownloaded.skipped_existing_verified);
    assert_eq!(redownloaded.sha256, expected_sha);
    assert_eq!(redownloaded.bytes_written, valid_payload.len() as u64);
    assert_eq!(hits.load(Ordering::SeqCst), 1);
    assert_eq!(std::fs::read(&final_path).unwrap(), valid_payload);

    // 2. Now final_path is valid -> calling again skips re-download with 0 additional HTTP hits!
    let skipped = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "model.gguf",
        "qwen3-tts-0.6b-customvoice",
        0,
        valid_payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_sha256: Some(expected_sha.clone()),
            expected_size_bytes: Some(valid_payload.len() as u64),
            require_trusted_sha256: true,
            allowed_root_dir: Some(tmp.path.clone()),
            verify_existing_only: false,
            ..Default::default()
        },
    )
    .await
    .expect("valid pre-existing file should verify and skip download");

    assert!(skipped.skipped_existing_verified);
    assert_eq!(skipped.sha256, expected_sha);
    assert_eq!(skipped.bytes_written, valid_payload.len() as u64);
    assert_eq!(
        hits.load(Ordering::SeqCst),
        1,
        "must issue 0 additional HTTP requests when existing file is already verified"
    );

    server.abort();
}

#[cfg(unix)]
#[tokio::test]
async fn symlink_at_final_path_or_part_path_rejects_with_invalid_model_path_and_leaves_external_untouched(
) {
    let _env_guard = ENV_RW_LOCK.read().await;
    let payload: Vec<u8> = b"attacker-overwrite-payload".repeat(16);
    let (url, hits, server) = start_mock_range_server(payload.clone(), false).await;

    let tmp = TestTempDir::new("symlink-target");
    let models_dir = tmp.path.join("models");
    let external_dir = tmp.path.join("external");
    std::fs::create_dir_all(&models_dir).unwrap();
    std::fs::create_dir_all(&external_dir).unwrap();

    let external_secret = external_dir.join("precious.txt");
    let original_secret = b"DO-NOT-OVERWRITE-EXTERNAL-DATA";
    std::fs::write(&external_secret, original_secret).unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();

    // 1. Symlink at final_path pointing outside allowed_root_dir
    let sym_final = models_dir.join("model.gguf");
    std::os::unix::fs::symlink(&external_secret, &sym_final).unwrap();

    let err_final = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &sym_final,
        "model.gguf",
        "flux2-klein-4b",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            allowed_root_dir: Some(models_dir.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("symlink at final_path must be rejected");

    assert_eq!(
        err_final.code,
        workspacex_core::models::ERR_INVALID_MODEL_PATH
    );
    assert_eq!(hits.load(Ordering::SeqCst), 0);
    assert_eq!(
        std::fs::read(&external_secret).unwrap(),
        original_secret,
        "external target must remain untouched"
    );
    let _ = std::fs::remove_file(&sym_final);

    // 2. Symlink at .part pointing outside allowed_root_dir
    let normal_final = models_dir.join("conv_frontend.onnx");
    let sym_part = PathBuf::from(format!("{}.part", normal_final.display()));
    std::os::unix::fs::symlink(&external_secret, &sym_part).unwrap();

    let err_part = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &normal_final,
        "conv_frontend.onnx",
        "qwen3-asr-0.6b-int8",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            allowed_root_dir: Some(models_dir.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("symlink at .part must be rejected");

    assert_eq!(
        err_part.code,
        workspacex_core::models::ERR_INVALID_MODEL_PATH
    );
    assert_eq!(hits.load(Ordering::SeqCst), 0);
    assert_eq!(
        std::fs::read(&external_secret).unwrap(),
        original_secret,
        "external target must remain untouched"
    );

    server.abort();
}

// ============================================================================
// WP2-A-v3 Closure Tests (Codex WP2-01 .. WP2-05)
// ============================================================================

#[tokio::test]
async fn wp2_01_production_pack_and_hf_repo_enforce_trusted_sha256_fail_closed() {
    let _env_write = ENV_RW_LOCK.write().await;

    let tree_hits = Arc::new(AtomicUsize::new(0));
    let file_hits = Arc::new(AtomicUsize::new(0));
    let th = Arc::clone(&tree_hits);
    let fh = Arc::clone(&file_hits);

    let payload = b"synthetic-onnx-weights-data".to_vec();
    let mut tampered = payload.clone();
    tampered[0] ^= 0xFF;
    let valid_sha = sha256_of_bytes(&payload);
    let valid_sha_for_route = valid_sha.clone();
    let tampered_for_route = tampered.clone();

    let app = Router::new()
        .route(
            "/api/models/org/no-digest-repo/tree/main",
            get(move || {
                let th = Arc::clone(&th);
                async move {
                    th.fetch_add(1, Ordering::SeqCst);
                    Json(json!([
                        { "type": "file", "path": "model.onnx", "size": 27 }
                    ]))
                }
            }),
        )
        .route(
            "/api/models/org/lfs-repo/tree/main",
            get(move || {
                let sha = valid_sha_for_route.clone();
                async move {
                    Json(json!([
                        {
                            "type": "file",
                            "path": "model.onnx",
                            "size": 27,
                            "lfs": { "oid": sha }
                        }
                    ]))
                }
            }),
        )
        .route(
            "/org/no-digest-repo/resolve/main/model.onnx",
            get(move || {
                let fh = Arc::clone(&fh);
                async move {
                    fh.fetch_add(1, Ordering::SeqCst);
                    b"synthetic-onnx-weights-data".to_vec()
                }
            }),
        )
        .route(
            "/org/lfs-repo/resolve/main/model.onnx",
            get(move || {
                let body = tampered_for_route.clone();
                async move { body }
            }),
        );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let mirror = format!("http://127.0.0.1:{}", addr.port());
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let tmp = TestTempDir::new("wp2-01");
    let models_dir = tmp.path.join("models");
    std::fs::create_dir_all(&models_dir).unwrap();
    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();

    // A. Production pack entry (`download_flux2_pack_resumable`) with env flag set -> 0 HTTP hits.
    {
        let _trusted_env = EnvVarGuard::set(
            workspacex_core::models::ENV_REQUIRE_TRUSTED_MODEL_SHA256,
            "1",
        );
        let flux_item = workspacex_core::models::find_catalog_item("flux2-klein-4b").unwrap();
        let err = workspacex_core::models::download_flux2_pack_resumable(
            &client,
            flux_item,
            &models_dir,
            &mirror,
            flux_item.id,
            &pulls,
            false,
        )
        .await
        .expect_err("flux2 pack must fail closed when WORKSPACEX_REQUIRE_TRUSTED_MODEL_SHA256=1");
        assert_eq!(
            err.code,
            workspacex_core::models::ERR_MISSING_TRUSTED_SHA256
        );
        assert_eq!(tree_hits.load(Ordering::SeqCst), 0);
        assert_eq!(file_hits.load(Ordering::SeqCst), 0);
    }

    // B. `download_hf_repo_resumable` with missing `lfs.oid` and `require_trusted_sha256=true`
    //    fails closed with `MISSING_TRUSTED_SHA256` and 0 file download HTTP hits.
    let no_digest_item = workspacex_core::models::CatalogItem {
        id: "test-hf-no-digest",
        name: "Test HF No Digest",
        category: "vision",
        category_label: "Vision",
        provider: "hf-repo",
        ollama_model: "",
        repo: "org/no-digest-repo",
        local_subdir: "test-hf-no-digest",
        description: "synthetic",
        size_label: "27 B",
        estimated_bytes: 27,
        recommended: false,
        install_tier: "optional",
        install_tier_label: "按需下载",
    };
    let err_hf = workspacex_core::models::download_hf_repo_resumable(
        &client,
        &no_digest_item,
        &models_dir,
        &mirror,
        no_digest_item.id,
        &pulls,
        true,
    )
    .await
    .expect_err("HF repo without lfs.oid must fail closed when require_trusted_sha256 is true");
    assert_eq!(
        err_hf.code,
        workspacex_core::models::ERR_MISSING_TRUSTED_SHA256
    );
    assert_eq!(
        file_hits.load(Ordering::SeqCst),
        0,
        "must make 0 file download HTTP hits when trusted digest is missing"
    );

    // C. `download_hf_repo_resumable` enforces `lfs.oid` whenever present even if require_trusted_sha256=false.
    let lfs_item = workspacex_core::models::CatalogItem {
        id: "test-hf-lfs",
        name: "Test HF LFS",
        category: "vision",
        category_label: "Vision",
        provider: "hf-repo",
        ollama_model: "",
        repo: "org/lfs-repo",
        local_subdir: "test-hf-lfs",
        description: "synthetic",
        size_label: "27 B",
        estimated_bytes: 27,
        recommended: false,
        install_tier: "optional",
        install_tier_label: "按需下载",
    };
    let err_tampered = workspacex_core::models::download_hf_repo_resumable(
        &client,
        &lfs_item,
        &models_dir,
        &mirror,
        lfs_item.id,
        &pulls,
        false,
    )
    .await
    .expect_err("tampered LFS payload must fail closed with SHA256_MISMATCH");
    assert_eq!(
        err_tampered.code,
        workspacex_core::models::ERR_SHA256_MISMATCH
    );
    assert!(!models_dir.join("test-hf-lfs").join("model.onnx").exists());

    server.abort();
}

#[tokio::test]
async fn wp2_02_range_206_enforces_simultaneous_range_length_and_final_length() {
    use axum::http::{header, StatusCode};

    let _env_guard = ENV_RW_LOCK.read().await;
    let client = reqwest::Client::new();
    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));

    // Content-Range claims `bytes 10-19/30` (range length = 10, total = 30).
    for bad_body_len in [8usize, 12, 20, 10] {
        let body = vec![0x5Au8; bad_body_len];
        let app = Router::new().route(
            "/weights.bin",
            get(move || {
                let b = body.clone();
                async move {
                    (
                        StatusCode::PARTIAL_CONTENT,
                        [(header::CONTENT_RANGE, "bytes 10-19/30")],
                        b,
                    )
                        .into_response()
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let url = format!("http://127.0.0.1:{}/weights.bin", addr.port());
        let server = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let tmp = TestTempDir::new(&format!("wp2-02-{bad_body_len}"));
        let final_path = tmp.path.join("det.onnx");
        let part_path = PathBuf::from(format!("{}.part", final_path.display()));
        std::fs::write(&part_path, vec![0x11u8; 10]).unwrap();

        let err = workspacex_core::models::download_file_resumable_hardened(
            &client,
            &url,
            &final_path,
            "det.onnx",
            "pp-ocrv5-mobile",
            0,
            30,
            &pulls,
            &workspacex_core::models::DownloadFileOptions {
                expected_size_bytes: Some(30),
                allowed_root_dir: Some(tmp.path.clone()),
                ..Default::default()
            },
        )
        .await
        .expect_err(&format!(
            "206 with Content-Range bytes 10-19/30 and body len {bad_body_len} must fail closed"
        ));

        assert_eq!(err.code, workspacex_core::models::ERR_SIZE_MISMATCH);
        assert!(
            !part_path.exists(),
            ".part must be deleted on 206 length violation"
        );
        assert!(!final_path.exists(), "final_path must never be created");
        server.abort();
    }
}

fn build_synthetic_zip(entry_name: &str, content: &[u8]) -> Vec<u8> {
    let name_bytes = entry_name.as_bytes();
    let name_len = name_bytes.len() as u16;
    let data_len = content.len() as u32;

    let mut buf = Vec::new();
    let lfh_offset = 0u32;
    buf.extend_from_slice(&[0x50, 0x4b, 0x03, 0x04]);
    buf.extend_from_slice(&20u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u32.to_le_bytes());
    buf.extend_from_slice(&data_len.to_le_bytes());
    buf.extend_from_slice(&data_len.to_le_bytes());
    buf.extend_from_slice(&name_len.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(name_bytes);
    buf.extend_from_slice(content);

    let cd_offset = buf.len() as u32;
    buf.extend_from_slice(&[0x50, 0x4b, 0x01, 0x02]);
    buf.extend_from_slice(&0x0314u16.to_le_bytes());
    buf.extend_from_slice(&20u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u32.to_le_bytes());
    buf.extend_from_slice(&data_len.to_le_bytes());
    buf.extend_from_slice(&data_len.to_le_bytes());
    buf.extend_from_slice(&name_len.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&(0o100644u32 << 16).to_le_bytes());
    buf.extend_from_slice(&lfh_offset.to_le_bytes());
    buf.extend_from_slice(name_bytes);

    let cd_size = (buf.len() as u32) - cd_offset;
    buf.extend_from_slice(&[0x50, 0x4b, 0x05, 0x06]);
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&1u16.to_le_bytes());
    buf.extend_from_slice(&1u16.to_le_bytes());
    buf.extend_from_slice(&cd_size.to_le_bytes());
    buf.extend_from_slice(&cd_offset.to_le_bytes());
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf
}

fn build_synthetic_tar(entry_name: &str, content: &[u8]) -> Vec<u8> {
    let mut header = [0u8; 512];
    let name_bytes = entry_name.as_bytes();
    header[..name_bytes.len().min(100)].copy_from_slice(&name_bytes[..name_bytes.len().min(100)]);
    header[100..108].copy_from_slice(b"0000644\0");
    header[108..116].copy_from_slice(b"0000000\0");
    header[116..124].copy_from_slice(b"0000000\0");
    let size_oct = format!("{:011o}\0", content.len());
    header[124..136].copy_from_slice(size_oct.as_bytes());
    header[136..148].copy_from_slice(b"00000000000\0");
    header[148..156].copy_from_slice(b"        ");
    header[156] = b'0';
    header[257..263].copy_from_slice(b"ustar\0");
    header[263..265].copy_from_slice(b"00");
    let checksum: u32 = header.iter().map(|&b| b as u32).sum();
    let chk_str = format!("{checksum:06o}\0 ");
    header[148..156].copy_from_slice(chk_str.as_bytes());

    let mut out = Vec::new();
    out.extend_from_slice(&header);
    out.extend_from_slice(content);
    let pad = (512 - (content.len() % 512)) % 512;
    out.resize(out.len() + pad + 1024, 0u8);
    out
}

#[tokio::test]
async fn wp2_03_zip_slip_tar_slip_and_complete_marker_symlink_fail_closed() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let tmp = TestTempDir::new("wp2-03");

    // 1. Zip-slip entry (`../../evil.sh`) rejected fail-closed by Central Directory validator.
    let bad_zip = tmp.path.join("evil.zip");
    std::fs::write(&bad_zip, build_synthetic_zip("../../evil.sh", b"#!/bin/sh\n")).unwrap();
    let err_zip = workspacex_core::models::validate_zip_archive_entries(&bad_zip)
        .expect_err("zip-slip entry must fail closed");
    assert_eq!(err_zip.code, workspacex_core::models::ERR_INVALID_MODEL_PATH);

    // Safe zip entry accepted.
    let good_zip = tmp.path.join("good.zip");
    std::fs::write(&good_zip, build_synthetic_zip("bin/speech", b"ELF")).unwrap();
    let ok_entries = workspacex_core::models::validate_zip_archive_entries(&good_zip)
        .expect("safe zip entry should pass");
    assert_eq!(ok_entries, vec!["bin/speech".to_string()]);

    // 2. Tar-slip entries (`../../evil.sh` and `/etc/passwd`) rejected fail-closed.
    let bad_tar_rel = tmp.path.join("evil-rel.tar");
    std::fs::write(&bad_tar_rel, build_synthetic_tar("../../evil.sh", b"bad")).unwrap();
    let err_tar_rel = workspacex_core::models::validate_tar_archive_entries(&bad_tar_rel)
        .expect_err("relative traversal tar-slip must fail closed");
    assert_eq!(
        err_tar_rel.code,
        workspacex_core::models::ERR_INVALID_MODEL_PATH
    );

    let bad_tar_abs = tmp.path.join("evil-abs.tar");
    std::fs::write(&bad_tar_abs, build_synthetic_tar("/etc/passwd", b"bad")).unwrap();
    let err_tar_abs = workspacex_core::models::validate_tar_archive_entries(&bad_tar_abs)
        .expect_err("absolute path tar-slip must fail closed");
    assert_eq!(
        err_tar_abs.code,
        workspacex_core::models::ERR_INVALID_MODEL_PATH
    );

    // 3. `.complete.json` symlink escape rejected by `write_complete_marker_safe`.
    #[cfg(unix)]
    {
        let models_dir = tmp.path.join("models");
        let target_dir = models_dir.join("qwen3-asr-0.6b-int8");
        let outside = tmp.path.join("outside");
        std::fs::create_dir_all(&target_dir).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        let outside_secret = outside.join("protected.json");
        std::fs::write(&outside_secret, b"DO-NOT-TOUCH").unwrap();
        std::os::unix::fs::symlink(&outside_secret, target_dir.join(".complete.json")).unwrap();

        let err_marker = workspacex_core::models::write_complete_marker_safe(
            &target_dir,
            &models_dir,
            r#"{"completed":true}"#,
        )
        .expect_err("symlink at .complete.json must fail closed");
        assert_eq!(
            err_marker.code,
            workspacex_core::models::ERR_INVALID_MODEL_PATH
        );
        assert_eq!(std::fs::read(&outside_secret).unwrap(), b"DO-NOT-TOUCH");
    }
}

#[tokio::test]
async fn wp2_04_range_416_full_fallback_rechecks_disk_preflight_and_propagates_structured_error() {
    let _env_write = ENV_RW_LOCK.write().await;
    // Free bytes = 4000: enough for 0-byte delta preflight, but insufficient for full 8000-byte fallback
    // (which requires 9200 bytes with 15% safety margin).
    let _free_override = EnvVarGuard::set(workspacex_core::models::ENV_TEST_FREE_BYTES, "4000");

    let payload = vec![0x77u8; 8000];
    let (url, hits, server) = start_mock_range_server(payload.clone(), false).await;

    let tmp = TestTempDir::new("wp2-04");
    let final_path = tmp.path.join("det.onnx");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    // Stale oversized .part (9000 bytes > 8000) passes initial delta preflight (0 bytes) and triggers 416!
    std::fs::write(&part_path, vec![0xAAu8; 9000]).unwrap();

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();
    let err = workspacex_core::models::download_file_resumable_hardened(
        &client,
        &url,
        &final_path,
        "det.onnx",
        "pp-ocrv5-mobile",
        0,
        payload.len() as u64,
        &pulls,
        &workspacex_core::models::DownloadFileOptions {
            expected_size_bytes: Some(payload.len() as u64),
            required_bytes: Some(payload.len() as u64),
            allowed_root_dir: Some(tmp.path.clone()),
            ..Default::default()
        },
    )
    .await
    .expect_err("416 full fallback must fail closed when disk space is insufficient for full payload");

    let expected_8k = workspacex_core::models::required_bytes_with_margin(8000);
    assert_eq!(err.code, workspacex_core::models::ERR_INSUFFICIENT_DISK_SPACE);
    assert_eq!(err.available_bytes, Some(4000));
    assert_eq!(err.required_bytes, Some(expected_8k));
    assert_eq!(err.shortfall_bytes, Some(expected_8k - 4000));
    assert_eq!(
        hits.load(Ordering::SeqCst),
        1,
        "must fail closed after 416 before issuing full retry download"
    );
    assert!(!part_path.exists(), "stale .part must be removed on 416");
    assert!(!final_path.exists());

    // Also verify structured ModelDownloadError propagation out of `download_hf_repo_resumable`.
    let models_dir = tmp.path.join("models");
    std::fs::create_dir_all(&models_dir).unwrap();
    let item = workspacex_core::models::find_catalog_item("pp-ocrv5-mobile").unwrap();
    let pack_err = workspacex_core::models::download_hf_repo_resumable(
        &client,
        item,
        &models_dir,
        "http://127.0.0.1:1",
        item.id,
        &pulls,
        false,
    )
    .await
    .expect_err("pack downloader must propagate structured INSUFFICIENT_DISK_SPACE error");
    let expected_pack_req =
        workspacex_core::models::required_bytes_with_margin(item.estimated_bytes);
    assert_eq!(
        pack_err.code,
        workspacex_core::models::ERR_INSUFFICIENT_DISK_SPACE
    );
    assert_eq!(pack_err.available_bytes, Some(4000));
    assert_eq!(pack_err.required_bytes, Some(expected_pack_req));
    assert_eq!(pack_err.shortfall_bytes, Some(expected_pack_req - 4000));

    server.abort();
}

#[tokio::test]
async fn wp2_05_concurrent_cancel_pull_mid_stream_aborts_without_rename_or_stray_part() {
    let _env_guard = ENV_RW_LOCK.read().await;

    let first_chunk_sent = Arc::new(tokio::sync::Notify::new());
    let first_chunk_for_server = Arc::clone(&first_chunk_sent);

    let app = Router::new().route(
        "/slow.bin",
        get(move || {
            let notify = Arc::clone(&first_chunk_for_server);
            async move {
                let stream = futures_util::stream::unfold(0u8, move |step| {
                    let notify = Arc::clone(&notify);
                    async move {
                        if step >= 6 {
                            return None;
                        }
                        if step == 1 {
                            notify.notify_one();
                        }
                        if step > 0 {
                            tokio::time::sleep(Duration::from_millis(80)).await;
                        }
                        Some((
                            Ok::<_, std::io::Error>(axum::body::Bytes::from(vec![0x33u8; 4096])),
                            step + 1,
                        ))
                    }
                });
                Body::from_stream(stream).into_response()
            }
        }),
    );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let url = format!("http://127.0.0.1:{}/slow.bin", addr.port());
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let tmp = TestTempDir::new("wp2-05");
    let models_dir = tmp.path.join("models");
    let asr_dir = models_dir.join("qwen3-asr-0.6b-int8");
    std::fs::create_dir_all(&asr_dir).unwrap();
    let final_path = asr_dir.join("conv_frontend.onnx");
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));

    let pulls = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let tasks = Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
    let client = reqwest::Client::new();

    // Deliberately do NOT insert this JoinHandle into `tasks` so we prove that even if
    // `handle.abort()` does not fire before the next write/rename, the per-model FS lock
    // and cancel-generation guard abort cleanly and NEVER rename `.part` to `final_path`.
    let dl_pulls = Arc::clone(&pulls);
    let dl_final = final_path.clone();
    let dl_root = models_dir.clone();
    let dl_url = url.clone();
    let dl_handle = tokio::spawn(async move {
        workspacex_core::models::download_file_resumable_hardened(
            &client,
            &dl_url,
            &dl_final,
            "conv_frontend.onnx",
            "qwen3-asr-0.6b-int8",
            0,
            6 * 4096,
            &dl_pulls,
            &workspacex_core::models::DownloadFileOptions {
                expected_size_bytes: Some(6 * 4096),
                allowed_root_dir: Some(dl_root),
                ..Default::default()
            },
        )
        .await
    });

    // Wait until the first chunk is written to `.part` on disk.
    first_chunk_sent.notified().await;
    for _ in 0..40 {
        if part_path.exists() && std::fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0) > 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }

    // Invoke `cancel_pull` mid-stream!
    let mgr = workspacex_core::models::ModelPullManager::new(
        models_dir.clone(),
        Arc::clone(&pulls),
        Arc::clone(&tasks),
    );
    let cancel_res = mgr
        .cancel_pull("qwen3-asr-0.6b-int8")
        .await
        .expect("cancel_pull mid-stream should succeed");
    assert_eq!(cancel_res.progress.status, "cancelled");

    // Wait for the download task to observe cancellation and exit cleanly.
    let dl_result = dl_handle.await.expect("download task should not panic");
    let dl_err =
        dl_result.expect_err("mid-stream cancelled download must abort with DOWNLOAD_CANCELLED");
    assert_eq!(dl_err.code, workspacex_core::models::ERR_CANCELLED);

    assert!(
        !final_path.exists(),
        "cancelled download must NEVER rename .part to final_path"
    );
    assert!(
        !part_path.exists(),
        "cancelled download must leave 0 stray .part files"
    );
    assert_eq!(
        pulls
            .lock()
            .unwrap()
            .get("qwen3-asr-0.6b-int8")
            .map(|p| p.status.as_str()),
        Some("cancelled")
    );

    server.abort();
}
