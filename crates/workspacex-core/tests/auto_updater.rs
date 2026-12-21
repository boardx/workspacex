use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::extract::State;
use axum::http::header;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use workspacex_core::{
    check_and_apply_web_hotfix, sha256_hex, start_gateway, CoreConfig, UpdateDownloadStatus,
};

fn unique_temp_dir(prefix: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("{prefix}-{}-{nanos}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn create_tar_gz_bundle(dir: &std::path::Path, html: &str) -> Vec<u8> {
    let src = dir.join("bundle-src");
    fs::create_dir_all(&src).unwrap();
    fs::write(src.join("index.html"), html).unwrap();
    fs::write(src.join("app.js"), "console.log('hotfix-loaded');").unwrap();

    let archive = dir.join("bundle.tar.gz");
    let status = Command::new("tar")
        .arg("-czf")
        .arg(&archive)
        .arg("-C")
        .arg(&src)
        .arg(".")
        .status()
        .expect("tar command should succeed");
    assert!(status.success(), "tar failed to create test bundle");
    fs::read(&archive).unwrap()
}

#[derive(Clone)]
struct MockServerState {
    manifest: Value,
    installer_bytes: Vec<u8>,
    web_bundle_bytes: Vec<u8>,
}

async fn spawn_mock_release_server(
    installer_bytes: Vec<u8>,
    web_bundle_bytes: Vec<u8>,
    build_manifest: impl FnOnce(&str) -> Value,
) -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let base_url = format!("http://127.0.0.1:{}", addr.port());
    let manifest = build_manifest(&base_url);

    let state = Arc::new(MockServerState {
        manifest,
        installer_bytes,
        web_bundle_bytes,
    });

    let app = Router::new()
        .route(
            "/latest.json",
            get(|State(st): State<Arc<MockServerState>>| async move { Json(st.manifest.clone()) }),
        )
        .route(
            "/installer.dmg",
            get(|State(st): State<Arc<MockServerState>>| async move {
                (
                    [(header::CONTENT_TYPE, "application/octet-stream")],
                    st.installer_bytes.clone(),
                )
                    .into_response()
            }),
        )
        .route(
            "/installer.exe",
            get(|State(st): State<Arc<MockServerState>>| async move {
                (
                    [(header::CONTENT_TYPE, "application/octet-stream")],
                    st.installer_bytes.clone(),
                )
                    .into_response()
            }),
        )
        .route(
            "/web-dist.tar.gz",
            get(|State(st): State<Arc<MockServerState>>| async move {
                (
                    [(header::CONTENT_TYPE, "application/gzip")],
                    st.web_bundle_bytes.clone(),
                )
                    .into_response()
            }),
        )
        .with_state(state);

    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    (base_url, handle)
}

async fn poll_until_terminal_download_state(client: &reqwest::Client, gw_url: &str) -> Value {
    for _ in 0..80 {
        let st: Value = client
            .get(format!("{gw_url}/_core/update-status"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let status = st["status"].as_str().unwrap_or("");
        if status == "ready" || status == "error" {
            return st;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("timed out waiting for download to reach ready or error");
}

#[tokio::test]
async fn full_check_download_status_and_dry_run_install_flow() {
    let work_dir = unique_temp_dir("wsx-auto-upd-ok");
    let dl_dir = work_dir.join("downloads");
    let hotfix_dir = work_dir.join("hotfix");
    let payload = b"mock-workspacex-installer-dmg-binary-payload-0.4.0".repeat(256);
    let expected_sha = sha256_hex(&payload);
    let expected_size = payload.len() as u64;

    let (base_url, server_task) =
        spawn_mock_release_server(payload.clone(), Vec::new(), |base| {
            json!({
                "version": "0.4.0",
                "releaseDate": "2026-12-14T00:00:00Z",
                "notes": "AIDT-style one-click auto upgrade",
                "platforms": {
                    "macos": {
                        "version": "0.4.0",
                        "filename": format!("WorkspaceX-0.4.0-{}.dmg", workspacex_core::current_arch_key()),
                        "url": format!("{base}/installer.dmg"),
                        "arch": workspacex_core::current_arch_key(),
                        "sha256": expected_sha,
                        "size": expected_size
                    },
                    "windows": {
                        "version": "0.4.0",
                        "filename": format!("WorkspaceX-Setup-0.4.0-{}.exe", workspacex_core::current_arch_key()),
                        "url": format!("{base}/installer.exe"),
                        "arch": workspacex_core::current_arch_key(),
                        "sha256": expected_sha,
                        "size": expected_size
                    }
                }
            })
        })
        .await;

    let gw = start_gateway(CoreConfig {
        update_manifest_url: format!("{base_url}/latest.json"),
        app_version: "0.3.17".to_string(),
        update_download_dir: Some(dl_dir.clone()),
        web_hotfix_data_dir: Some(hotfix_dir),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(work_dir.join("policy.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let client = reqwest::Client::new();

    // 1. Check update: verifies backwards-compatible fields + download_state.
    let check: Value = client
        .get(format!("{}/_core/update-check", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(check["ok"], true);
    assert_eq!(check["current_version"], "0.3.17");
    assert_eq!(check["latest_version"], "0.4.0");
    assert_eq!(check["update_available"], true);
    assert_eq!(check["sha256"], expected_sha);
    assert_eq!(check["download_state"]["status"], "idle");

    // 2. Trigger background download using the platform-resolved filename & url.
    let expected_filename = check["filename"].as_str().unwrap().to_string();
    let dl_resp = client
        .post(format!("{}/_core/update-download", gw.url))
        .json(&json!({
            "url": check["download_url"],
            "version": "0.4.0",
            "filename": expected_filename,
            "expected_sha256": expected_sha
        }))
        .send()
        .await
        .unwrap();
    assert!(dl_resp.status().is_success());

    // 3. Poll status until ready.
    let final_st = poll_until_terminal_download_state(&client, &gw.url).await;
    assert_eq!(final_st["status"], "ready");
    assert_eq!(final_st["percent"], 100);
    assert_eq!(final_st["downloaded_bytes"], expected_size);
    assert_eq!(final_st["sha256"], expected_sha);

    let file_path = final_st["file_path"].as_str().unwrap();
    assert!(PathBuf::from(file_path).is_file());
    assert!(!dl_dir.join(format!("{expected_filename}.part")).exists());
    assert_eq!(fs::read(file_path).unwrap(), payload);

    // 4. Dry-run macOS install script generation (never modifies /Applications).
    let mac_install: Value = client
        .post(format!("{}/_core/update-install", gw.url))
        .json(&json!({
            "dry_run": true,
            "platform_override": "macos"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(mac_install["ok"], true);
    assert_eq!(mac_install["dry_run"], true);
    assert_eq!(mac_install["auto_install"], true);
    assert_eq!(mac_install["platform"], "macos");
    let mac_script = mac_install["script_content"].as_str().unwrap();
    assert!(mac_script.contains("hdiutil attach"));
    assert!(mac_script.contains("ditto \"$SRC_APP\" \"$NEW_APP\""));
    assert!(mac_script.contains("codesign --verify --deep --strict \"$NEW_APP\""));
    assert!(!mac_script.contains("codesign --force --deep --sign -"));
    assert!(mac_script.contains("BACKUP_APP"));
    assert!(mac_script.contains("open -n \"$TARGET_APP\""));
    assert!(mac_script.contains("rolling back $BACKUP_APP -> $TARGET_APP"));

    // 5. Dry-run Windows silent installer script generation.
    let win_install: Value = client
        .post(format!("{}/_core/update-install", gw.url))
        .json(&json!({
            "dry_run": true,
            "platform_override": "windows"
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(win_install["ok"], true);
    assert_eq!(win_install["dry_run"], true);
    assert_eq!(win_install["platform"], "windows");
    let win_script = win_install["script_content"].as_str().unwrap();
    assert!(win_script.starts_with('\u{FEFF}'));
    assert!(win_script.contains("Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden"));
    assert!(!win_script.contains("/VERYSILENT"));
    assert!(win_script.contains("if ($exitCode -ne 0)"));
    assert!(win_script.contains("Start-Process -FilePath $launchExe -WorkingDirectory"));

    gw.shutdown().await;
    server_task.abort();
    let _ = fs::remove_dir_all(&work_dir);
}

#[tokio::test]
async fn sha256_mismatch_fails_closed_and_removes_part_file() {
    let work_dir = unique_temp_dir("wsx-auto-upd-badsha");
    let dl_dir = work_dir.join("downloads");
    let payload = b"corrupted-or-tampered-installer-bytes".to_vec();

    let (base_url, server_task) =
        spawn_mock_release_server(payload, Vec::new(), |base| {
            json!({
                "version": "0.4.1",
                "platforms": {
                    "macos": { "url": format!("{base}/installer.dmg") },
                    "windows": { "url": format!("{base}/installer.dmg") }
                }
            })
        })
        .await;

    let gw = start_gateway(CoreConfig {
        update_manifest_url: format!("{base_url}/latest.json"),
        app_version: "0.3.17".to_string(),
        update_download_dir: Some(dl_dir.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(work_dir.join("policy.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let client = reqwest::Client::new();
    let dl_resp = client
        .post(format!("{}/_core/update-download", gw.url))
        .json(&json!({
            "url": format!("{base_url}/installer.dmg"),
            "version": "0.4.1",
            "filename": "tampered.dmg",
            "expected_sha256": "deadbeef00000000000000000000000000000000000000000000000000000000"
        }))
        .send()
        .await
        .unwrap();
    assert!(dl_resp.status().is_success());

    let final_st = poll_until_terminal_download_state(&client, &gw.url).await;
    assert_eq!(final_st["status"], "error");
    assert!(
        final_st["error"]
            .as_str()
            .unwrap_or("")
            .contains("sha256 mismatch"),
        "expected sha256 mismatch error, got {:?}",
        final_st["error"]
    );
    assert!(final_st["file_path"].is_null());
    assert!(!dl_dir.join("tampered.dmg").exists());
    assert!(!dl_dir.join("tampered.dmg.part").exists());
    assert_eq!(gw.updater().download_state().status, UpdateDownloadStatus::Error);

    gw.shutdown().await;
    server_task.abort();
    let _ = fs::remove_dir_all(&work_dir);
}

#[tokio::test]
async fn web_hotfix_applies_verifies_sha256_and_enforces_min_app_version() {
    let work_dir = unique_temp_dir("wsx-web-hotfix");
    let hotfix_dir = work_dir.join("data");
    let bundle_bytes = create_tar_gz_bundle(&work_dir, "<!doctype html><h1>Hotfix v1</h1>");
    let bundle_sha = sha256_hex(&bundle_bytes);

    let (base_url, server_task) =
        spawn_mock_release_server(Vec::new(), bundle_bytes.clone(), |base| {
            json!({
                "version": "0.3.17",
                "webBundle": {
                    "version": "0.3.17-web.20261214",
                    "minAppVersion": "0.3.17",
                    "url": format!("{base}/web-dist.tar.gz"),
                    "sha256": bundle_sha
                }
            })
        })
        .await;

    // 1. minAppVersion guard: older app 0.3.16 must be rejected with requires_full_installer.
    let client = reqwest::Client::new();
    let guarded = check_and_apply_web_hotfix(
        &client,
        &format!("{base_url}/latest.json"),
        "0.3.16",
        &hotfix_dir,
    )
    .await;
    assert!(!guarded.updated);
    assert_eq!(guarded.reason, "requires_full_installer");
    assert_eq!(guarded.min_app_version.as_deref(), Some("0.3.17"));
    assert!(!hotfix_dir.join("web-dist").exists());

    // 2. Compatible app 0.3.17 via HTTP gateway endpoints.
    let gw = start_gateway(CoreConfig {
        update_manifest_url: format!("{base_url}/latest.json"),
        app_version: "0.3.17".to_string(),
        web_hotfix_data_dir: Some(hotfix_dir.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(work_dir.join("policy.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let status_before: Value = client
        .get(format!("{}/_core/web-hotfix/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(status_before["active"], false);

    let apply_res: Value = client
        .post(format!("{}/_core/web-hotfix/apply", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(apply_res["updated"], true);
    assert_eq!(apply_res["reason"], "updated");
    assert_eq!(apply_res["web_version"], "0.3.17-web.20261214");
    assert_eq!(apply_res["sha256"], bundle_sha);

    let status_after: Value = client
        .get(format!("{}/_core/web-hotfix/status", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(status_after["active"], true);
    assert_eq!(status_after["active_version"], "0.3.17-web.20261214");
    assert_eq!(
        fs::read_to_string(hotfix_dir.join("web-dist").join("index.html")).unwrap(),
        "<!doctype html><h1>Hotfix v1</h1>"
    );

    // 3. Second apply is idempotent (already_synced).
    let apply_again: Value = client
        .post(format!("{}/_core/web-hotfix/apply", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(apply_again["updated"], false);
    assert_eq!(apply_again["reason"], "already_synced");

    gw.shutdown().await;
    server_task.abort();
    let _ = fs::remove_dir_all(&work_dir);
}

#[tokio::test]
async fn web_hotfix_rejects_sha256_mismatch_without_corrupting_existing_bundle() {
    let work_dir = unique_temp_dir("wsx-web-hotfix-badsha");
    let hotfix_dir = work_dir.join("data");
    let existing = hotfix_dir.join("web-dist");
    fs::create_dir_all(&existing).unwrap();
    fs::write(existing.join("index.html"), "<h1>Existing Good</h1>").unwrap();
    fs::write(existing.join(".version"), "0.3.17-web.1").unwrap();

    let bundle_bytes = create_tar_gz_bundle(&work_dir, "<h1>Tampered</h1>");
    let (base_url, server_task) =
        spawn_mock_release_server(Vec::new(), bundle_bytes, |base| {
            json!({
                "version": "0.3.17",
                "webBundle": {
                    "version": "0.3.17-web.2",
                    "minAppVersion": "0.3.17",
                    "url": format!("{base}/web-dist.tar.gz"),
                    "sha256": "0000000000000000000000000000000000000000000000000000000000000000"
                }
            })
        })
        .await;

    let client = reqwest::Client::new();
    let res = check_and_apply_web_hotfix(
        &client,
        &format!("{base_url}/latest.json"),
        "0.3.17",
        &hotfix_dir,
    )
    .await;
    assert!(!res.updated);
    assert_eq!(res.reason, "sha256_mismatch");
    // Existing good bundle remains untouched!
    assert_eq!(
        fs::read_to_string(existing.join("index.html")).unwrap(),
        "<h1>Existing Good</h1>"
    );
    assert_eq!(
        fs::read_to_string(existing.join(".version")).unwrap(),
        "0.3.17-web.1"
    );

    server_task.abort();
    let _ = fs::remove_dir_all(&work_dir);
}

#[tokio::test]
async fn round3_rejects_untrusted_url_reuses_verified_file_and_supports_cancel() {
    let work_dir = unique_temp_dir("wsx-auto-upd-r3");
    let dl_dir = work_dir.join("downloads");
    let payload = b"verified-installer-payload-round3".repeat(128);
    let expected_sha = sha256_hex(&payload);

    let (base_url, server_task) =
        spawn_mock_release_server(payload.clone(), Vec::new(), |base| {
            json!({
                "version": "0.4.2",
                "platforms": {
                    "macos": {
                        "version": "0.4.2",
                        "filename": "WorkspaceX-0.4.2-arm64.dmg",
                        "url": format!("{base}/installer.dmg"),
                        "sha256": expected_sha
                    },
                    "windows": {
                        "version": "0.4.2",
                        "filename": "WorkspaceX-Setup-0.4.2-x64.exe",
                        "url": format!("{base}/installer.dmg"),
                        "sha256": expected_sha
                    }
                }
            })
        })
        .await;

    let gw = start_gateway(CoreConfig {
        update_manifest_url: format!("{base_url}/latest.json"),
        app_version: "0.3.18".to_string(),
        update_download_dir: Some(dl_dir.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(work_dir.join("policy.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let client = reqwest::Client::new();

    // 1. Untrusted external host must be rejected with 400.
    let bad_resp = client
        .post(format!("{}/_core/update-download", gw.url))
        .json(&json!({
            "url": "https://evil.example.com/payload.dmg",
            "version": "0.4.2"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_resp.status(), reqwest::StatusCode::BAD_REQUEST);

    // 2. Pre-place verified installer on disk -> start_download reuses it immediately as Ready!
    fs::create_dir_all(&dl_dir).unwrap();
    let existing_path = dl_dir.join("WorkspaceX-0.4.2-arm64.dmg");
    fs::write(&existing_path, &payload).unwrap();

    let reuse_resp: Value = client
        .post(format!("{}/_core/update-download", gw.url))
        .json(&json!({
            "url": format!("{base_url}/installer.dmg"),
            "version": "0.4.2",
            "filename": "WorkspaceX-0.4.2-arm64.dmg",
            "expected_sha256": expected_sha
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(reuse_resp["status"], "ready");
    assert_eq!(reuse_resp["percent"], 100);
    assert_eq!(reuse_resp["sha256"], expected_sha);

    // 3. POST /_core/update-cancel resets state to idle cleanly.
    let cancel_resp: Value = client
        .post(format!("{}/_core/update-cancel", gw.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(cancel_resp["status"], "idle");

    gw.shutdown().await;
    server_task.abort();
    let _ = fs::remove_dir_all(&work_dir);
}

#[tokio::test]
async fn update_check_reports_platform_arch_handles_up_to_date_and_fails_closed_on_missing_or_mismatched_arch() {
    let work_dir = unique_temp_dir("wsx-auto-upd-arch");
    let host_os = workspacex_core::current_platform_key();
    let host_arch = workspacex_core::current_arch_key();
    let wrong_arch = if host_arch == "arm64" { "x64" } else { "arm64" };
    let exact_key = format!("{host_os}-{host_arch}");

    // 1. Exact platform-arch key preferred + up-to-date state when current == latest
    let (base_exact, task_exact) = spawn_mock_release_server(Vec::new(), Vec::new(), move |base| {
        json!({
            "version": "0.3.23",
            "platforms": {
                exact_key: {
                    "version": "0.3.23",
                    "filename": format!(
                        "WorkspaceX-0.3.23-{host_arch}.{}",
                        if host_os == "windows" { "exe" } else { "dmg" }
                    ),
                    "url": format!(
                        "{base}/WorkspaceX-0.3.23-{host_arch}.{}",
                        if host_os == "windows" { "exe" } else { "dmg" }
                    ),
                    "sha256": "b".repeat(64)
                }
            }
        })
    })
    .await;

    let gw_exact = start_gateway(CoreConfig {
        update_manifest_url: format!("{base_exact}/latest.json"),
        app_version: "0.3.23".to_string(),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(work_dir.join("policy-1.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();
    let client = reqwest::Client::new();
    let up_to_date: Value = client
        .get(format!("{}/_core/update-check", gw_exact.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let host_ext = if host_os == "windows" { "exe" } else { "dmg" };
    assert_eq!(up_to_date["ok"], true);
    assert_eq!(up_to_date["update_available"], false);
    assert_eq!(up_to_date["platform"], host_os);
    assert_eq!(up_to_date["arch"], host_arch);
    assert_eq!(
        up_to_date["filename"],
        format!("WorkspaceX-0.3.23-{host_arch}.{host_ext}")
    );
    gw_exact.shutdown().await;
    task_exact.abort();

    // 2. Wrong-arch-only manifest fails closed with explicit error & no download_url
    let (base_wrong, task_wrong) = spawn_mock_release_server(Vec::new(), Vec::new(), move |base| {
        json!({
            "version": "0.4.0",
            "platforms": {
                host_os: {
                    "version": "0.4.0",
                    "filename": format!("WorkspaceX-0.4.0-{wrong_arch}.{host_ext}"),
                    "url": format!("{base}/WorkspaceX-0.4.0-{wrong_arch}.{host_ext}")
                }
            }
        })
    })
    .await;

    let gw_wrong = start_gateway(CoreConfig {
        update_manifest_url: format!("{base_wrong}/latest.json"),
        app_version: "0.3.22".to_string(),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(work_dir.join("policy-2.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();
    let mismatch: Value = client
        .get(format!("{}/_core/update-check", gw_wrong.url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(mismatch["ok"], false);
    assert_eq!(mismatch["update_available"], false);
    assert!(mismatch["download_url"].is_null());
    assert!(mismatch["error"]
        .as_str()
        .unwrap_or("")
        .contains(&format!("{host_os}-{host_arch}")));
    gw_wrong.shutdown().await;
    task_wrong.abort();

    let _ = fs::remove_dir_all(&work_dir);
}

#[tokio::test]
async fn missing_or_malformed_sha256_fails_closed_and_forbids_install() {
    let work_dir = unique_temp_dir("wsx-auto-upd-nosha");
    let dl_dir = work_dir.join("downloads");
    let payload = b"synthetic-23-byte-probe".to_vec();

    let (base_url, server_task) =
        spawn_mock_release_server(payload, Vec::new(), |base| {
            json!({
                "version": "0.4.3",
                "platforms": {
                    "macos": {
                        "version": "0.4.3",
                        "url": format!("{base}/installer.dmg"),
                        "sha256": ""
                    }
                }
            })
        })
        .await;

    let gw = start_gateway(CoreConfig {
        update_manifest_url: format!("{base_url}/latest.json"),
        app_version: "0.3.22".to_string(),
        update_download_dir: Some(dl_dir.clone()),
        knowledge_db_path: Some(PathBuf::from(":memory:")),
        policy_path: Some(work_dir.join("policy.json")),
        ..CoreConfig::default()
    })
    .await
    .unwrap();

    let client = reqwest::Client::new();
    for bad_sha in [Value::Null, json!(""), json!("short-invalid-sha")] {
        let dl_resp = client
            .post(format!("{}/_core/update-download", gw.url))
            .json(&json!({
                "url": format!("{base_url}/installer.dmg"),
                "version": "0.4.3",
                "filename": "WorkspaceX-0.4.3-arm64.dmg",
                "expected_sha256": bad_sha
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(dl_resp.status(), reqwest::StatusCode::BAD_REQUEST);

        let st: Value = client
            .get(format!("{}/_core/update-status", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(st["status"], "error");
        assert!(st["file_path"].is_null());
        assert!(st["sha256"].is_null());

        let inst_resp = client
            .post(format!("{}/_core/update-install", gw.url))
            .json(&json!({ "dry_run": true }))
            .send()
            .await
            .unwrap();
        assert!(!inst_resp.status().is_success());
    }

    gw.shutdown().await;
    server_task.abort();
    let _ = fs::remove_dir_all(&work_dir);
}
