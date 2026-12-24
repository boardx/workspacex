use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use reqwest::StatusCode;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;
use workspacex_core::models::{
    find_catalog_item, required_bytes_with_margin, ModelPullProgress, ENV_TEST_FREE_BYTES,
};
use workspacex_core::{start_gateway, CoreConfig, GatewayHandle};

static ENV_RW_LOCK: std::sync::LazyLock<tokio::sync::RwLock<()>> =
    std::sync::LazyLock::new(|| tokio::sync::RwLock::new(()));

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

struct TempTestSandbox {
    root: PathBuf,
    models_dir: PathBuf,
    policy_path: PathBuf,
}

impl TempTestSandbox {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-gw-model-lifecycle-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        let models_dir = root.join("models");
        let policy_path = root.join("policy.json");
        fs::create_dir_all(&models_dir).expect("create temp models_dir");
        Self {
            root,
            models_dir,
            policy_path,
        }
    }

    fn new_without_models_dir(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!(
            "wsx-gw-model-lifecycle-{tag}-{}",
            Uuid::new_v4().simple()
        ));
        let models_dir = root.join("missing-models-root");
        let policy_path = root.join("policy.json");
        fs::create_dir_all(&root).expect("create temp sandbox root");
        Self {
            root,
            models_dir,
            policy_path,
        }
    }
}

impl Drop for TempTestSandbox {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

async fn boot_test_gateway_with_ollama(
    sandbox: &TempTestSandbox,
    isolated_mode: bool,
    ollama_base_url: Option<String>,
) -> GatewayHandle {
    let cfg = CoreConfig {
        bind_host: "127.0.0.1".to_string(),
        bind_port: 0,
        api_upstream: "http://127.0.0.1:9".to_string(),
        web_upstream: None,
        static_web_dir: None,
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(sandbox.policy_path.clone()),
        models_dir: Some(sandbox.models_dir.clone()),
        ollama_base_url,
        ..CoreConfig::default()
    };
    let gw = start_gateway(cfg).await.expect("gateway should start");
    gw.set_isolated_mode(isolated_mode);
    gw
}

async fn boot_test_gateway(sandbox: &TempTestSandbox, isolated_mode: bool) -> GatewayHandle {
    boot_test_gateway_with_ollama(sandbox, isolated_mode, None).await
}

#[tokio::test]
async fn cancel_pull_valid_model_returns_structured_receipt_and_cleans_part_files() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("cancel-valid");
    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    // 1. R03: No active download and no .part files -> status: "not_running", cancelled: false,
    // and model_pulls does NOT contain "cancelled".
    let resp = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "u2netp" }))
        .send()
        .await
        .expect("cancel request should succeed");
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.expect("valid json receipt");
    assert_eq!(body["ok"], true);
    assert_eq!(body["modelId"], "u2netp");
    assert_eq!(body["status"], "not_running");
    assert_eq!(body["cancelled"], false);
    assert_eq!(body["abortedActiveTask"], false);
    assert_eq!(body["removedPartFiles"], 0);
    assert!(
        gw.model_pulls()
            .lock()
            .unwrap()
            .get("u2netp")
            .map(|p| p.status.as_str())
            != Some("cancelled"),
        "R03: idle cancel must never write 'cancelled' into model_pulls"
    );

    // 2. Synthetic .part file present -> removed and status: "cancelled", abortedActiveTask: false
    let model_dir = sandbox.models_dir.join("u2netp");
    fs::create_dir_all(&model_dir).unwrap();
    let part_file = model_dir.join("u2netp.onnx.part");
    fs::write(&part_file, b"synthetic-partial-bytes").unwrap();
    assert!(part_file.exists());

    let resp2 = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "u2netp" }))
        .send()
        .await
        .expect("cancel request with part file should succeed");
    assert_eq!(resp2.status(), StatusCode::OK);
    let body2: Value = resp2.json().await.expect("valid json receipt");
    assert_eq!(body2["ok"], true);
    assert_eq!(body2["modelId"], "u2netp");
    assert_eq!(body2["status"], "cancelled");
    assert_eq!(body2["cancelled"], true);
    assert_eq!(body2["abortedActiveTask"], false);
    assert_eq!(body2["removedPartFiles"], 1);
    assert!(!part_file.exists(), ".part file must be removed on cancel");

    gw.shutdown().await;
}

#[tokio::test]
async fn delete_installed_synthetic_model_dir_and_repeat_delete_returns_404_not_installed() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("delete-installed-repeat");
    let model_dir = sandbox.models_dir.join("pp-ocrv5-mobile");
    fs::create_dir_all(&model_dir).unwrap();
    let payload = vec![0x42u8; 4096];
    fs::write(model_dir.join("det.onnx"), &payload).unwrap();
    fs::write(model_dir.join(".complete.json"), br#"{"ok":true}"#).unwrap();
    let expected_bytes = (payload.len() + br#"{"ok":true}"#.len()) as u64;

    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    // 1st delete on installed synthetic model -> 200 OK, deleted: true
    let resp = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "pp-ocrv5-mobile" }))
        .send()
        .await
        .expect("delete request should succeed");
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.expect("valid json receipt");
    assert_eq!(body["ok"], true);
    assert_eq!(body["modelId"], "pp-ocrv5-mobile");
    assert_eq!(body["status"], "deleted");
    assert_eq!(body["deleted"], true);
    assert_eq!(body["removedBytes"], expected_bytes);
    assert!(
        !model_dir.exists(),
        "installed model directory must be removed after delete"
    );

    // R01 Repeat delete on same model -> 404 NOT_FOUND, ok: false, deleted: false, MODEL_NOT_INSTALLED
    let resp2 = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "pp-ocrv5-mobile" }))
        .send()
        .await
        .expect("repeat delete request should return HTTP 404");
    assert_eq!(resp2.status(), StatusCode::NOT_FOUND);
    let body2: Value = resp2.json().await.expect("valid json error receipt");
    assert_eq!(body2["ok"], false);
    assert_eq!(body2["modelId"], "pp-ocrv5-mobile");
    assert_eq!(body2["deleted"], false);
    assert_eq!(body2["status"], "not_installed");
    assert_eq!(body2["errorCode"], "MODEL_NOT_INSTALLED");

    gw.shutdown().await;
}

#[tokio::test]
async fn r01_delete_missing_model_dir_returns_404_model_not_installed() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("r01-missing-dir");
    assert!(sandbox.models_dir.exists());
    assert!(!sandbox.models_dir.join("qwen3-asr-0.6b-int8").exists());

    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    let resp = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "qwen3-asr-0.6b-int8" }))
        .send()
        .await
        .expect("delete request should complete");
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    let body: Value = resp.json().await.expect("valid json error receipt");
    assert_eq!(body["ok"], false);
    assert_eq!(body["modelId"], "qwen3-asr-0.6b-int8");
    assert_eq!(body["deleted"], false);
    assert_eq!(body["status"], "not_installed");
    assert_eq!(body["errorCode"], "MODEL_NOT_INSTALLED");

    gw.shutdown().await;
}

#[tokio::test]
async fn r01_delete_when_models_dir_root_missing_returns_404_model_not_installed() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new_without_models_dir("r01-missing-root");
    assert!(
        !sandbox.models_dir.exists(),
        "models_dir root must not exist for this negative test"
    );

    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    let resp = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "u2netp" }))
        .send()
        .await
        .expect("delete request with missing root should complete");
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    let body: Value = resp.json().await.expect("valid json error receipt");
    assert_eq!(body["ok"], false);
    assert_eq!(body["modelId"], "u2netp");
    assert_eq!(body["deleted"], false);
    assert_eq!(body["status"], "not_installed");
    assert_eq!(body["errorCode"], "MODEL_NOT_INSTALLED");

    gw.shutdown().await;
}

#[tokio::test]
async fn r02_cancel_aborts_active_synthetic_task_under_canonical_key_with_whitespace_and_legacy_alias(
) {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("r02-synthetic-task");
    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    struct AbortProbe(Arc<AtomicBool>);
    impl Drop for AbortProbe {
        fn drop(&mut self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }

    let aborted_flag = Arc::new(AtomicBool::new(false));
    let probe = AbortProbe(Arc::clone(&aborted_flag));
    let handle = tokio::spawn(async move {
        let _keep_probe = probe;
        std::future::pending::<()>().await;
    });

    {
        let tasks = gw.model_pull_tasks();
        let mut guard = tasks.lock().unwrap();
        guard.insert("qwen3-asr-0.6b-int8".to_string(), handle);
    }

    // Cancel using legacy alias + leading/trailing whitespace -> resolves via find_catalog_item to canonical "qwen3-asr-0.6b-int8"!
    let resp = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "  sensevoice-small-int8  " }))
        .send()
        .await
        .expect("cancel request should succeed");
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.expect("valid json receipt");
    assert_eq!(body["ok"], true);
    assert_eq!(body["modelId"], "qwen3-asr-0.6b-int8");
    assert_eq!(body["status"], "cancelled");
    assert_eq!(body["cancelled"], true);
    assert_eq!(body["abortedActiveTask"], true);
    assert_eq!(body["removedPartFiles"], 0);

    // R05: Task must ALREADY be aborted & dropped BEFORE HTTP 200 returns (no sleep needed).
    assert!(
        aborted_flag.load(Ordering::SeqCst),
        "R05: active pull task must be awaited to Drop completion before HTTP 200 returns"
    );

    assert!(
        !gw.model_pull_tasks()
            .lock()
            .unwrap()
            .contains_key("qwen3-asr-0.6b-int8"),
        "canonical task key must be removed from model_pull_tasks"
    );

    gw.shutdown().await;
}

#[tokio::test]
async fn r02_pull_pause_and_cancel_align_canonical_key_for_ollama_alias_and_whitespace() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("r02-alias-alignment");

    // Local loopback TCP listener that accepts connections and holds them open so
    // `core_models_pull` keeps an active in-flight task without touching the internet.
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mock_addr = listener.local_addr().unwrap();
    let mock_server = tokio::spawn(async move {
        let mut held_sockets = Vec::new();
        while let Ok((socket, _)) = listener.accept().await {
            held_sockets.push(socket);
        }
    });

    let gw = boot_test_gateway_with_ollama(
        &sandbox,
        false,
        Some(format!("http://{}", mock_addr)),
    )
    .await;
    let client = reqwest::Client::new();

    // 1. Pull with whitespace + `ollama:` alias -> stored under canonical key `"qwen3.5:4b"`
    let pull_resp = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({ "modelId": "  ollama:qwen3.5:4b  " }))
        .send()
        .await
        .expect("pull request should succeed");
    assert_eq!(pull_resp.status(), StatusCode::OK);
    let pull_body: Value = pull_resp.json().await.unwrap();
    assert_eq!(pull_body["ok"], true);
    assert_eq!(pull_body["model"], "qwen3.5:4b");

    {
        let tasks = gw.model_pull_tasks();
        let guard = tasks.lock().unwrap();
        assert!(
            guard.contains_key("qwen3.5:4b"),
            "pull must insert task under canonical key 'qwen3.5:4b'"
        );
        assert!(
            !guard.contains_key("ollama:qwen3.5:4b"),
            "pull must never store raw alias key 'ollama:qwen3.5:4b'"
        );
    }

    // 2. Cancel using whitespace + alias -> finds & aborts `"qwen3.5:4b"`
    let cancel_resp = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "  ollama:qwen3.5:4b  " }))
        .send()
        .await
        .expect("cancel request should succeed");
    assert_eq!(cancel_resp.status(), StatusCode::OK);
    let cancel_body: Value = cancel_resp.json().await.unwrap();
    assert_eq!(cancel_body["ok"], true);
    assert_eq!(cancel_body["modelId"], "qwen3.5:4b");
    assert_eq!(cancel_body["status"], "cancelled");
    assert_eq!(cancel_body["abortedActiveTask"], true);
    assert!(
        !gw.model_pull_tasks()
            .lock()
            .unwrap()
            .contains_key("qwen3.5:4b"),
        "cancel must remove canonical key from model_pull_tasks"
    );

    // 3. Pull again with canonical ID, then pause with `ollama:` alias -> aborts & pauses canonical key
    let pull_resp2 = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({ "model": "qwen3.5:4b" }))
        .send()
        .await
        .expect("second pull request should succeed");
    assert_eq!(pull_resp2.status(), StatusCode::OK);
    assert!(gw
        .model_pull_tasks()
        .lock()
        .unwrap()
        .contains_key("qwen3.5:4b"));

    let pause_resp = client
        .post(format!("{}/_core/models/pull/pause", gw.url))
        .json(&json!({ "modelId": "  ollama:qwen3.5:4b  " }))
        .send()
        .await
        .expect("pause request should succeed");
    assert_eq!(pause_resp.status(), StatusCode::OK);
    let pause_body: Value = pause_resp.json().await.unwrap();
    assert_eq!(pause_body["ok"], true);
    assert_eq!(pause_body["pull"]["model"], "qwen3.5:4b");
    assert_eq!(pause_body["pull"]["status"], "paused");
    assert!(
        !gw.model_pull_tasks()
            .lock()
            .unwrap()
            .contains_key("qwen3.5:4b"),
        "pause must abort and remove canonical key from model_pull_tasks"
    );

    mock_server.abort();
    gw.shutdown().await;
}

#[tokio::test]
async fn delete_and_cancel_reject_unknown_model_and_path_traversal() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("validation");
    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    // Unknown catalog model on delete -> 404 MODEL_NOT_FOUND
    let resp_unknown = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "nonexistent-model-xyz" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_unknown.status(), StatusCode::NOT_FOUND);
    let body_unknown: Value = resp_unknown.json().await.unwrap();
    assert_eq!(body_unknown["ok"], false);
    assert_eq!(body_unknown["errorCode"], "MODEL_NOT_FOUND");

    // Path traversal on delete -> 400 INVALID_MODEL_ID
    let resp_traversal = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "../escape" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_traversal.status(), StatusCode::BAD_REQUEST);
    let body_traversal: Value = resp_traversal.json().await.unwrap();
    assert_eq!(body_traversal["ok"], false);
    assert_eq!(body_traversal["errorCode"], "INVALID_MODEL_ID");

    // Empty/whitespace on cancel -> 400 INVALID_MODEL_ID
    let resp_empty = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "   " }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_empty.status(), StatusCode::BAD_REQUEST);
    let body_empty: Value = resp_empty.json().await.unwrap();
    assert_eq!(body_empty["ok"], false);
    assert_eq!(body_empty["errorCode"], "INVALID_MODEL_ID");

    // Unknown catalog model on cancel -> 404 MODEL_NOT_FOUND
    let resp_cancel_unknown = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "unknown-catalog-id" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_cancel_unknown.status(), StatusCode::NOT_FOUND);
    let body_cancel_unknown: Value = resp_cancel_unknown.json().await.unwrap();
    assert_eq!(body_cancel_unknown["ok"], false);
    assert_eq!(body_cancel_unknown["errorCode"], "MODEL_NOT_FOUND");

    gw.shutdown().await;
}

#[tokio::test]
async fn isolated_mode_blocks_both_cancel_and_delete_with_403() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("isolated-mode");
    let model_dir = sandbox.models_dir.join("u2netp");
    fs::create_dir_all(&model_dir).unwrap();
    fs::write(model_dir.join("keep.bin"), b"do-not-delete").unwrap();

    let gw = boot_test_gateway(&sandbox, true).await;
    let client = reqwest::Client::new();

    let resp_cancel = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "u2netp" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_cancel.status(), StatusCode::FORBIDDEN);
    let body_cancel: Value = resp_cancel.json().await.unwrap();
    assert_eq!(body_cancel["ok"], false);
    assert_eq!(body_cancel["errorCode"], "ISOLATED_MODE_BLOCKED");

    let resp_delete = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "u2netp" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_delete.status(), StatusCode::FORBIDDEN);
    let body_delete: Value = resp_delete.json().await.unwrap();
    assert_eq!(body_delete["ok"], false);
    assert_eq!(body_delete["errorCode"], "ISOLATED_MODE_BLOCKED");

    assert!(
        model_dir.join("keep.bin").exists(),
        "isolated mode must not modify or delete model files"
    );

    gw.shutdown().await;
}

#[cfg(unix)]
#[tokio::test]
async fn r04_delete_symlink_escaping_models_dir_fails_closed_with_400_and_leaves_external_file_untouched(
) {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("r04-symlink-escape");
    let outside_dir = sandbox.root.join("outside-secret");
    fs::create_dir_all(&outside_dir).unwrap();
    let outside_file = outside_dir.join("do-not-touch.txt");
    fs::write(&outside_file, b"protected-external-content").unwrap();

    // Case 1: model subdir itself is a symlink pointing outside models_dir
    let model_symlink = sandbox.models_dir.join("qwen3-asr-0.6b-int8");
    std::os::unix::fs::symlink(&outside_dir, &model_symlink).unwrap();

    // Case 2: model subdir is a real directory containing a symlink escaping models_dir
    let tts_dir = sandbox.models_dir.join("qwen3-tts-0.6b-customvoice");
    fs::create_dir_all(&tts_dir).unwrap();
    std::os::unix::fs::symlink(&outside_file, tts_dir.join("escape-link.bin")).unwrap();

    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    let resp1 = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "qwen3-asr-0.6b-int8" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp1.status(), StatusCode::BAD_REQUEST);
    let body1: Value = resp1.json().await.unwrap();
    assert_eq!(body1["ok"], false);
    assert_eq!(body1["errorCode"], "INVALID_MODEL_ID");

    let resp2 = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "qwen3-tts-0.6b-customvoice" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp2.status(), StatusCode::BAD_REQUEST);
    let body2: Value = resp2.json().await.unwrap();
    assert_eq!(body2["ok"], false);
    assert_eq!(body2["errorCode"], "INVALID_MODEL_ID");

    // External file must remain completely untouched
    assert_eq!(
        fs::read(&outside_file).expect("external file must still exist"),
        b"protected-external-content"
    );

    gw.shutdown().await;
}

#[tokio::test]
async fn r05_cancel_awaits_task_drop_completion_immediately_before_http_200() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("r05-await-drop");
    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    struct DropGuard(Arc<AtomicBool>);
    impl Drop for DropGuard {
        fn drop(&mut self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }

    let dropped = Arc::new(AtomicBool::new(false));
    let guard = DropGuard(Arc::clone(&dropped));
    let handle = tokio::spawn(async move {
        let _keep = guard;
        std::future::pending::<()>().await;
    });

    {
        let tasks = gw.model_pull_tasks();
        tasks
            .lock()
            .unwrap()
            .insert("qwen3-tts-0.6b-customvoice".to_string(), handle);
    }

    let resp = client
        .post(format!("{}/_core/models/pull/cancel", gw.url))
        .json(&json!({ "modelId": "qwen3-tts-0.6b-customvoice" }))
        .send()
        .await
        .expect("cancel request should succeed");

    // Immediately upon receiving the HTTP 200 response (zero sleep!), Drop must have already run.
    assert_eq!(resp.status(), StatusCode::OK);
    assert!(
        dropped.load(Ordering::SeqCst),
        "R05: Drop must have completed before HTTP 200 response is returned"
    );
    let body: Value = resp.json().await.unwrap();
    assert_eq!(body["ok"], true);
    assert_eq!(body["status"], "cancelled");
    assert_eq!(body["cancelled"], true);
    assert_eq!(body["abortedActiveTask"], true);

    gw.shutdown().await;
}

#[tokio::test]
async fn x02_isolated_mode_blocks_pull_and_pause_with_403_and_status_skips_ollama_probe() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("x02-isolated-guards");
    let gw = boot_test_gateway(&sandbox, true).await;
    let client = reqwest::Client::new();

    // 1. POST /_core/models/pull blocked with 403 ISOLATED_MODE_BLOCKED and 0 spawned tasks
    let resp_pull = client
        .post(format!("{}/_core/models/pull", gw.url))
        .json(&json!({ "modelId": "u2netp" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_pull.status(), StatusCode::FORBIDDEN);
    let body_pull: Value = resp_pull.json().await.unwrap();
    assert_eq!(body_pull["ok"], false);
    assert_eq!(body_pull["errorCode"], "ISOLATED_MODE_BLOCKED");
    assert!(
        gw.model_pull_tasks().lock().unwrap().is_empty(),
        "isolated mode pull must spawn 0 background tasks"
    );

    // 2. POST /_core/models/pull/pause blocked with 403 ISOLATED_MODE_BLOCKED and 0 tasks
    let resp_pause = client
        .post(format!("{}/_core/models/pull/pause", gw.url))
        .json(&json!({ "modelId": "u2netp" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_pause.status(), StatusCode::FORBIDDEN);
    let body_pause: Value = resp_pause.json().await.unwrap();
    assert_eq!(body_pause["ok"], false);
    assert_eq!(body_pause["errorCode"], "ISOLATED_MODE_BLOCKED");
    assert!(
        gw.model_pull_tasks().lock().unwrap().is_empty(),
        "isolated mode pause must not spawn any tasks"
    );

    // 3. GET /_core/models/status returns isolated_mode: true, ollama_running: false with 0 HTTP probes
    let resp_status = client
        .get(format!("{}/_core/models/status", gw.url))
        .send()
        .await
        .unwrap();
    assert_eq!(resp_status.status(), StatusCode::OK);
    let body_status: Value = resp_status.json().await.unwrap();
    assert_eq!(body_status["ok"], true);
    assert_eq!(body_status["isolated_mode"], true);
    assert_eq!(body_status["ollama_running"], false);

    gw.shutdown().await;
}

#[tokio::test]
async fn x02_delete_ollama_model_returns_501_and_leaves_active_task_untouched() {
    let _env_guard = ENV_RW_LOCK.read().await;
    let sandbox = TempTestSandbox::new("x02-ollama-delete");
    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    struct DropProbe(Arc<AtomicBool>);
    impl Drop for DropProbe {
        fn drop(&mut self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }

    let dropped = Arc::new(AtomicBool::new(false));
    let probe = DropProbe(Arc::clone(&dropped));
    let handle = tokio::spawn(async move {
        let _keep = probe;
        std::future::pending::<()>().await;
    });

    {
        let tasks = gw.model_pull_tasks();
        tasks
            .lock()
            .unwrap()
            .insert("qwen3.5:4b".to_string(), handle);
    }

    let resp = client
        .post(format!("{}/_core/models/delete", gw.url))
        .json(&json!({ "modelId": "qwen3.5:4b" }))
        .send()
        .await
        .expect("ollama delete request should complete");
    assert_eq!(resp.status(), StatusCode::NOT_IMPLEMENTED);
    let body: Value = resp.json().await.unwrap();
    assert_eq!(body["ok"], false);
    assert_eq!(body["modelId"], "qwen3.5:4b");
    assert_eq!(body["deleted"], false);
    assert_eq!(body["errorCode"], "OLLAMA_DELETE_UNSUPPORTED");

    // Active task in model_pull_tasks must remain untouched and unaborted!
    assert!(
        !dropped.load(Ordering::SeqCst),
        "X02: rejected Ollama delete must NOT abort an active pull task"
    );
    {
        let tasks = gw.model_pull_tasks();
        let mut guard = tasks.lock().unwrap();
        let active = guard
            .remove("qwen3.5:4b")
            .expect("X02: active Ollama task must remain registered in model_pull_tasks");
        assert!(
            !active.is_finished(),
            "X02: active Ollama task must still be running"
        );
        active.abort();
    }

    gw.shutdown().await;
}

#[tokio::test]
async fn x02_pull_status_and_pull_precheck_serialize_structured_disk_space_error_fields() {
    let _env_write = ENV_RW_LOCK.write().await;
    let sandbox = TempTestSandbox::new("x02-disk-space-fields");
    let gw = boot_test_gateway(&sandbox, false).await;
    let client = reqwest::Client::new();

    // 1. Seeded ModelPullProgress entry serializes both DiskBytes and Bytes + shortfallBytes
    {
        let pulls = gw.model_pulls();
        pulls.lock().unwrap().insert(
            "flux2-klein-4b".to_string(),
            ModelPullProgress {
                model: "flux2-klein-4b".to_string(),
                status: "error".to_string(),
                message: "INSUFFICIENT_DISK_SPACE: Insufficient disk space".to_string(),
                downloaded_bytes: 0,
                total_bytes: 5_437_805_780,
                percent: 0,
                speed_bps: 0,
                resumable: true,
                error: Some("INSUFFICIENT_DISK_SPACE: Insufficient disk space".to_string()),
                error_code: Some("INSUFFICIENT_DISK_SPACE".to_string()),
                available_disk_bytes: Some(500_000_000),
                required_disk_bytes: Some(6_253_476_647),
                shortfall_bytes: Some(5_753_476_647),
                updated_at: 1_700_000_000_000,
            },
        );
    }

    let resp = client
        .get(format!("{}/_core/models/pull/status", gw.url))
        .send()
        .await
        .expect("pull status request should succeed");
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.unwrap();
    assert_eq!(body["ok"], true);
    let entry = &body["pulls"]["flux2-klein-4b"];
    assert_eq!(entry["status"], "error");
    assert_eq!(entry["errorCode"], "INSUFFICIENT_DISK_SPACE");
    assert_eq!(entry["availableDiskBytes"], 500_000_000u64);
    assert_eq!(entry["requiredDiskBytes"], 6_253_476_647u64);
    assert_eq!(entry["availableBytes"], 500_000_000u64);
    assert_eq!(entry["requiredBytes"], 6_253_476_647u64);
    assert_eq!(entry["shortfallBytes"], 5_753_476_647u64);

    // 2. Synchronous POST /_core/models/pull disk-space precheck returns HTTP 507 with structured fields
    //    and spawns 0 background tasks!
    {
        let _free_override = EnvVarGuard::set(ENV_TEST_FREE_BYTES, "1000");
        let u2_item = find_catalog_item("u2netp").expect("u2netp catalog item");
        let expected_req = required_bytes_with_margin(u2_item.estimated_bytes);
        let expected_shortfall = expected_req - 1000;

        let pull_resp = client
            .post(format!("{}/_core/models/pull", gw.url))
            .json(&json!({ "modelId": "u2netp" }))
            .send()
            .await
            .expect("pull request should return 507");
        assert_eq!(pull_resp.status(), StatusCode::INSUFFICIENT_STORAGE);
        let pull_err: Value = pull_resp.json().await.unwrap();
        assert_eq!(pull_err["ok"], false);
        assert_eq!(pull_err["modelId"], "u2netp");
        assert_eq!(pull_err["errorCode"], "INSUFFICIENT_DISK_SPACE");
        assert_eq!(pull_err["availableBytes"], 1000u64);
        assert_eq!(pull_err["requiredBytes"], expected_req);
        assert_eq!(pull_err["shortfallBytes"], expected_shortfall);
        assert!(
            gw.model_pull_tasks().lock().unwrap().is_empty(),
            "X02 preflight failure must spawn 0 background tasks"
        );
    }

    gw.shutdown().await;
}

#[tokio::test]
async fn sdcpp_install_follows_release_redirect_only_outside_isolated_preview() {
    use axum::{response::Redirect, routing::get, Router};
    let _env_write = ENV_RW_LOCK.write().await;
    let sandbox = TempTestSandbox::new("sdcpp-redirect");
    let root = sandbox.root.to_str().unwrap();
    let _data = EnvVarGuard::set("WORKSPACEX_DATA_DIR", root);
    let _home = EnvVarGuard::set("HOME", root);
    let _runtime = EnvVarGuard::set("AIDT_SDCPP_RUNTIME", root);
    let _path = EnvVarGuard::set("PATH", root);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/release", listener.local_addr().unwrap());
    let _url = EnvVarGuard::set("WORKSPACEX_SDCPP_DOWNLOAD_URL", &url);
    let app = Router::new()
        .route("/release", get(|| async { Redirect::temporary("/asset") }))
        .route("/asset", get(|| async { "test-executable" }));
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let gw = boot_test_gateway(&sandbox, true).await;
    let endpoint = format!("{}/_core/models/runtime/sd-cli/install", gw.url);
    let client = reqwest::Client::new();
    let res = client.post(&endpoint).send().await.unwrap();
    assert_eq!(res.status(), StatusCode::FORBIDDEN);
    gw.set_isolated_mode(false);
    let res = client.post(&endpoint).send().await.unwrap();
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["runtimeReady"], true, "{body}");
    assert_eq!(body["alreadyInstalled"], false, "{body}");
    let binary = PathBuf::from(body["binaryPath"].as_str().unwrap());
    assert!(binary.starts_with(&sandbox.root));
    assert_eq!(fs::read(binary).unwrap(), b"test-executable");
    server.abort();
    let res = client.post(endpoint).send().await.unwrap();
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["alreadyInstalled"], true);
    gw.shutdown().await;
}
