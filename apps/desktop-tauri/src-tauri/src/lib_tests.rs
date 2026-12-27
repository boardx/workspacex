use super::*;

#[test]
fn preview_build_refuses_to_start_without_isolated_profile_dir() {
    let home = PathBuf::from("/Users/alice");
    let err = resolve_isolation_profile(true, None, Some(&home)).unwrap_err();
    assert!(err.contains("REFUSED TO START"));
    let err_empty = resolve_isolation_profile(true, Some("   "), Some(&home)).unwrap_err();
    assert!(err_empty.contains("REFUSED TO START"));
}

#[test]
fn isolation_rejects_relative_and_protected_user_directories() {
    let home = PathBuf::from("/Users/alice");
    let bad_paths = [
        "relative/path",
        "/",
        "/Applications",
        "/Applications/WorkspaceX.app/tmp",
        "/Users/alice",
        "/Users/alice/.workspacex",
        "/Users/alice/.workspacex/preview",
        "/Users/alice/.aidt",
        "/Users/alice/.ollama",
        "/Users/alice/Downloads",
        "/Users/alice/Library/Application Support/com.workspacex.local",
        "/Users/alice/Library/Application Support/AIDT",
        "/Users/alice/Library/WebKit/com.workspacex.local",
    ];
    for bad in bad_paths {
        let res = resolve_isolation_profile(true, Some(bad), Some(&home));
        assert!(res.is_err(), "expected rejection for {bad}, got {res:?}");
    }
}

#[test]
fn isolation_confines_all_paths_strictly_inside_temp_root() {
    let home = PathBuf::from("/Users/alice");
    let root = "/tmp/wsx-isolated-preview-test";
    let prof = resolve_isolation_profile(true, Some(root), Some(&home))
        .expect("valid temp dir must pass")
        .expect("profile must be Some");
    let root_path = PathBuf::from(root);
    for p in [
        &prof.home_dir,
        &prof.wsx_data_dir,
        &prof.knowledge_db_path,
        &prof.policy_path,
        &prof.models_dir,
        &prof.aidt_data_root,
        &prof.aidt_workshops_dir,
        &prof.aidt_output_dir,
        &prof.ollama_models_dir,
        &prof.update_download_dir,
        &prof.web_hotfix_dir,
        &prof.webview_dir,
    ] {
        assert!(p.starts_with(&root_path), "path {} escaped root", p.display());
        assert!(!p.starts_with(&home), "path {} overlapped real HOME", p.display());
    }
}

#[test]
fn bl_027_rejects_out_of_root_inherited_knowledge_db_and_sidecar_env_overrides() {
    let root = PathBuf::from("/tmp/wsx-isolated-preview-test");
    for (key, bad_val) in [
        ("WORKSPACEX_KNOWLEDGE_DB", "/Users/alice/.workspacex/knowledge.db"),
        ("WORKSPACEX_KNOWLEDGE_DB", "/tmp/other-root/knowledge.db"),
        ("WORKSPACEX_KNOWLEDGE_DB", "/tmp/wsx-isolated-preview-test/../escape/knowledge.db"),
        ("WORKSPACEX_KNOWLEDGE_DB", "relative/knowledge.db"),
        ("WORKSPACEX_POLICY_PATH", "/Users/alice/.workspacex/model-routing.json"),
        ("AIDT_DATA_DIR", "/Users/alice/Library/Application Support/AIDT"),
        ("OLLAMA_MODELS", "/Users/alice/.ollama/models"),
    ] {
        let err = validate_isolated_env_overrides(&root, &[(key, bad_val)])
            .expect_err("out-of-root inherited path env var must fail closed");
        assert!(err.contains("REFUSED TO START"), "unexpected error: {err}");
        assert!(err.contains(key), "error should identify offending env var {key}: {err}");
    }

    // Paths strictly inside root_dir are allowed
    assert!(validate_isolated_env_overrides(
        &root,
        &[
            ("WORKSPACEX_KNOWLEDGE_DB", "/tmp/wsx-isolated-preview-test/workspacex/knowledge.db"),
            ("AIDT_DATA_DIR", "/tmp/wsx-isolated-preview-test/aidt"),
        ],
    )
    .is_ok());
}

#[test]
fn compiled_tauri_context_identifier_matches_feature_mode() {
    let ctx = build_tauri_context();
    #[cfg(feature = "isolated-preview")]
    {
        assert_eq!(ctx.config().identifier, "com.workspacex.local.aidt2283preview");
        assert!(ctx.config().app.windows.is_empty());
    }
    #[cfg(not(feature = "isolated-preview"))]
    {
        assert_eq!(ctx.config().identifier, "com.workspacex.local");
        let main = ctx.config().app.windows.iter().find(|w| w.label == "main").unwrap();
        assert_eq!(main.zoom_hotkeys_enabled, cfg!(target_os = "windows"));
        assert!(!main.drag_drop_enabled);
    }
}

fn spawn_test_payload_server(payload: &'static [u8]) -> String {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback test server");
    let addr = listener.local_addr().expect("local addr");
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut stream = stream;
            let mut req_buf = [0u8; 1024];
            let _ = stream.read(&mut req_buf);
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.write_all(payload);
            let _ = stream.flush();
        }
    });
    format!("http://{addr}/WorkspaceX-0.3.23-arm64.dmg")
}

fn invoke_real_tauri_ipc(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    cmd: &str,
    body: serde_json::Value,
) -> Result<tauri::ipc::InvokeResponseBody, serde_json::Value> {
    tauri::test::get_ipc_response(
        webview,
        tauri::webview::InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: tauri::ipc::InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
}

fn build_ipc_test_app(
    temp_dir: &Path,
    isolated_mode: bool,
    manifest_url: String,
) -> (
    tauri::App<tauri::test::MockRuntime>,
    tauri::WebviewWindow<tauri::test::MockRuntime>,
    Arc<UpdateManager>,
) {
    let dl_dir = temp_dir.join("downloads");
    let hotfix_dir = temp_dir.join("hotfix");
    std::fs::create_dir_all(&dl_dir).unwrap();
    std::fs::create_dir_all(&hotfix_dir).unwrap();
    let updater = Arc::new(UpdateManager::new(Some(dl_dir), Some(hotfix_dir)));
    let app_state = AppCoreState {
        gateway_url: "http://127.0.0.1:0".to_string(),
        manifest_url,
        http_client: reqwest::Client::new(),
        updater: updater.clone(),
        handle: Mutex::new(None),
        stack: Mutex::new(None),
        web_process: Mutex::new(None),
        aidt_process: Mutex::new(None),
        sidecar_registry_dir: temp_dir.join("sidecars"),
        local_web_bundled: false,
        aidt_studio_bundled: false,
        aidt_engine_running: false,
        isolated_mode,
        tauri_identifier: "com.workspacex.local.ipc-test".to_string(),
        isolated_profile_root: Some(temp_dir.to_string_lossy().to_string()),
    };

    let app = tauri::test::mock_builder()
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            check_for_update,
            download_update,
            get_update_status,
            cancel_update,
            install_update,
        ])
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .expect("build tauri mock app with real IPC handler");
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("build mock webview window");
    (app, webview, updater)
}

fn wait_ipc_download_terminal(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
) -> UpdateDownloadState {
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    loop {
        let st: UpdateDownloadState =
            invoke_real_tauri_ipc(webview, "get_update_status", serde_json::json!({}))
                .expect("get_update_status IPC ok")
                .deserialize()
                .expect("deserialize UpdateDownloadState");
        if matches!(
            st.status,
            UpdateDownloadStatus::Ready | UpdateDownloadStatus::Error | UpdateDownloadStatus::Idle
        ) {
            return st;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "timed out waiting for Tauri IPC download terminal state: {st:?}"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn p0_02_real_tauri_ipc_enforces_camelcase_args_and_fail_closed_sha256_without_installing() {
    const PAYLOAD: &[u8] = b"synthetic-23-byte-probe";
    assert_eq!(PAYLOAD.len(), 23);
    let exact_sha = workspacex_core::sha256_hex(PAYLOAD);
    let wrong_sha = "f".repeat(64);
    let url = spawn_test_payload_server(PAYLOAD);

    let uniq = format!(
        "wsx-tauri-ipc-p0-02-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let temp_dir = std::env::temp_dir().join(uniq);
    std::fs::create_dir_all(&temp_dir).unwrap();

    let (_app, webview, updater) =
        build_ipc_test_app(&temp_dir, false, "http://127.0.0.1:0/latest.json".to_string());

    // 1. Legacy snake_case `expected_sha256` is NOT bound by Tauri 2.x default camelCase IPC:
    //    must fail closed (no silent skip), install_update must fail, install_launch_count == 0.
    let snake_res = invoke_real_tauri_ipc(
        &webview,
        "download_update",
        serde_json::json!({
            "url": url,
            "version": "0.3.23",
            "filename": "WorkspaceX-0.3.23-arm64.dmg",
            "expected_sha256": exact_sha,
        }),
    );
    assert!(
        snake_res.is_err(),
        "snake_case expected_sha256 must fail closed at real Tauri IPC layer"
    );
    assert!(
        invoke_real_tauri_ipc(&webview, "install_update", serde_json::json!({})).is_err(),
        "install_update must fail after snake_case rejection"
    );
    assert_eq!(updater.install_launch_count(), 0);

    // 2. Missing or malformed camelCase `expectedSha256` must fail closed.
    for bad_body in [
        serde_json::json!({ "url": url, "version": "0.3.23" }),
        serde_json::json!({ "url": url, "version": "0.3.23", "expectedSha256": "" }),
        serde_json::json!({ "url": url, "version": "0.3.23", "expectedSha256": "not-valid-hex" }),
    ] {
        assert!(
            invoke_real_tauri_ipc(&webview, "download_update", bad_body).is_err(),
            "missing/malformed expectedSha256 must fail closed"
        );
        assert!(
            invoke_real_tauri_ipc(&webview, "install_update", serde_json::json!({})).is_err()
        );
    }
    assert_eq!(updater.install_launch_count(), 0);

    // 3. Valid camelCase `expectedSha256` with intentional mismatch -> Error, no file_path/sha256,
    //    install_update refused, install_launch_count == 0.
    let mismatch_start = invoke_real_tauri_ipc(
        &webview,
        "download_update",
        serde_json::json!({
            "url": url,
            "version": "0.3.23",
            "filename": "WorkspaceX-0.3.23-arm64.dmg",
            "expectedSha256": wrong_sha,
        }),
    );
    assert!(mismatch_start.is_ok(), "mismatch download starts async verification");
    let mismatch_terminal = wait_ipc_download_terminal(&webview);
    assert_eq!(mismatch_terminal.status, UpdateDownloadStatus::Error);
    assert!(mismatch_terminal.file_path.is_none());
    assert!(mismatch_terminal.sha256.is_none());
    assert!(
        mismatch_terminal
            .error
            .as_deref()
            .unwrap_or("")
            .contains("sha256 mismatch"),
        "expected sha256 mismatch error, got {:?}",
        mismatch_terminal.error
    );
    assert!(
        invoke_real_tauri_ipc(
            &webview,
            "install_update",
            serde_json::json!({ "filePath": temp_dir.join("downloads/WorkspaceX-0.3.23-arm64.dmg") })
        )
        .is_err(),
        "install_update must reject after sha256 mismatch"
    );
    assert_eq!(updater.install_launch_count(), 0);

    // 4. Matching camelCase `expectedSha256` reaches Ready; verify camelCase `filePath` and `dryRun`
    //    are genuinely bound at the real Tauri IPC layer without launching any real installer.
    let ok_start = invoke_real_tauri_ipc(
        &webview,
        "download_update",
        serde_json::json!({
            "url": url,
            "version": "0.3.23",
            "filename": "WorkspaceX-0.3.23-arm64.dmg",
            "expectedSha256": exact_sha,
        }),
    );
    assert!(ok_start.is_ok(), "matching expectedSha256 must start");
    let ready_state = wait_ipc_download_terminal(&webview);
    assert_eq!(ready_state.status, UpdateDownloadStatus::Ready);
    assert_eq!(ready_state.sha256.as_deref(), Some(exact_sha.as_str()));
    let verified_path = ready_state.file_path.clone().expect("verified file_path");

    // Passing a different path via camelCase `filePath` must be rejected (proves IPC binds `filePath`).
    let other_file = temp_dir.join("other.dmg");
    std::fs::write(&other_file, PAYLOAD).unwrap();
    let wrong_path_install = invoke_real_tauri_ipc(
        &webview,
        "install_update",
        serde_json::json!({
            "filePath": other_file.to_string_lossy().to_string(),
            "dryRun": true,
        }),
    );
    assert!(
        wrong_path_install.is_err(),
        "camelCase filePath pointing outside verified file must be rejected"
    );
    assert_eq!(updater.install_launch_count(), 0);

    // Verified `filePath` + `dryRun: true` succeeds without launching any OS installer.
    let dry_install: InstallUpdateResult = invoke_real_tauri_ipc(
        &webview,
        "install_update",
        serde_json::json!({
            "filePath": verified_path,
            "dryRun": true,
        }),
    )
    .expect("verified dry_run install via real Tauri IPC should succeed")
    .deserialize()
    .expect("deserialize InstallUpdateResult");
    assert!(dry_install.ok);
    assert!(dry_install.dry_run);
    assert_eq!(updater.install_launch_count(), 0);

    // 5. Real IPC `cancel_update` resets state cleanly to Idle.
    let cancelled: UpdateDownloadState =
        invoke_real_tauri_ipc(&webview, "cancel_update", serde_json::json!({}))
            .expect("cancel_update IPC ok")
            .deserialize()
            .expect("deserialize cancelled state");
    assert_eq!(cancelled.status, UpdateDownloadStatus::Idle);
    assert_eq!(updater.install_launch_count(), 0);

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[test]
fn bl_029_isolated_preview_disables_shell_updates_and_rejects_external_upstreams() {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::AtomicUsize;

    // Reject any inherited non-loopback upstream URLs in isolated preview mode
    for (key, bad_url) in [
        ("WORKSPACEX_WEB_UPSTREAM", "https://app.workspacex.cn"),
        ("WORKSPACEX_API_UPSTREAM", "http://10.0.0.5:3200"),
        ("WORKSPACEX_AIDT_UPSTREAM", "https://evil.example.com"),
    ] {
        let err = validate_isolated_upstream_overrides(&[(key, bad_url)])
            .expect_err("non-loopback upstream must fail closed");
        assert!(err.contains("REFUSED TO START"), "unexpected error: {err}");
    }
    assert!(validate_isolated_upstream_overrides(&[
        ("WORKSPACEX_WEB_UPSTREAM", "http://127.0.0.1:3100"),
        ("WORKSPACEX_AIDT_UPSTREAM", "http://localhost:8788"),
    ])
    .is_ok());

    // Trap loopback HTTP server: isolated mode must NEVER send any outbound update probe to it
    let trap_hits = Arc::new(AtomicUsize::new(0));
    let trap_hits_srv = trap_hits.clone();
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind trap server");
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            trap_hits_srv.fetch_add(1, Ordering::SeqCst);
            let mut stream = stream;
            let mut buf = [0u8; 512];
            let _ = stream.read(&mut buf);
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        }
    });

    let uniq = format!(
        "wsx-tauri-ipc-bl029-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let temp_dir = std::env::temp_dir().join(uniq);
    std::fs::create_dir_all(&temp_dir).unwrap();

    let trap_url = format!("http://{addr}/latest.json");
    let (_app, webview, updater) = build_ipc_test_app(&temp_dir, true, trap_url.clone());

    let check_err = invoke_real_tauri_ipc(&webview, "check_for_update", serde_json::json!({}))
        .expect_err("check_for_update must fail closed in isolated preview mode");
    assert!(
        check_err.to_string().contains("isolated-preview"),
        "expected isolated-preview error, got {check_err}"
    );
    let download_err = invoke_real_tauri_ipc(
        &webview,
        "download_update",
        serde_json::json!({
            "url": trap_url,
            "expectedSha256": "a".repeat(64),
        }),
    )
    .expect_err("download_update must fail closed in isolated preview mode");
    assert!(
        download_err.to_string().contains("isolated-preview"),
        "expected isolated-preview error, got {download_err}"
    );
    let install_err = invoke_real_tauri_ipc(
        &webview,
        "install_update",
        serde_json::json!({ "dryRun": true }),
    )
    .expect_err("install_update must fail closed in isolated preview mode");
    assert!(
        install_err.to_string().contains("isolated-preview"),
        "expected isolated-preview error, got {install_err}"
    );
    assert_eq!(trap_hits.load(Ordering::SeqCst), 0, "trap server must receive 0 hits");
    assert_eq!(updater.install_launch_count(), 0);

    let _ = std::fs::remove_dir_all(&temp_dir);
}

#[test]
fn isolation_rejects_arbitrary_subpath_inside_synthetic_home() {
    let home = PathBuf::from("/Users/alice");
    for bad in [
        "/Users/alice/Documents/sub",
        "/Users/alice/Desktop/wsx-preview",
        "/Users/alice/Library/Caches/other-app",
        "/Users/alice/custom-scratch",
    ] {
        let err = resolve_isolation_profile(true, Some(bad), Some(&home))
            .expect_err("any subpath of real HOME must be rejected fail-closed");
        assert!(
            err.contains("REFUSED TO START"),
            "expected REFUSED TO START for {bad}, got: {err}"
        );
    }
}

#[cfg(unix)]
#[test]
fn isolation_rejects_tmp_symlink_pointing_into_synthetic_home() {
    use std::os::unix::fs::symlink;

    let uniq = format!(
        "wsx-iso-symlink-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let base = std::env::temp_dir().join(uniq);
    let synthetic_home = base.join("synthetic-home");
    let target_wsx = synthetic_home.join(".workspacex");
    std::fs::create_dir_all(&target_wsx).unwrap();

    let link_to_existing = base.join("wsx-link");
    symlink(&target_wsx, &link_to_existing).unwrap();

    let link_to_dangling = base.join("wsx-dangling-link");
    symlink(synthetic_home.join("nonexistent-dir"), &link_to_dangling).unwrap();

    let cases = [
        link_to_existing.clone(),
        link_to_existing.join("nested-sub"),
        link_to_dangling.clone(),
        link_to_dangling.join("nested-sub"),
    ];
    for candidate in &cases {
        let candidate_str = candidate.to_string_lossy();
        let err = resolve_isolation_profile(true, Some(&candidate_str), Some(&synthetic_home))
            .expect_err("symlink pointing into synthetic HOME must be rejected fail-closed");
        assert!(
            err.contains("REFUSED TO START"),
            "expected REFUSED TO START for {}, got: {err}",
            candidate.display()
        );
    }

    // Sibling non-symlink temp dir outside synthetic_home must still pass.
    let safe_dir = base.join("safe-isolated-root");
    let safe_str = safe_dir.to_string_lossy();
    let prof = resolve_isolation_profile(true, Some(&safe_str), Some(&synthetic_home))
        .expect("safe sibling temp dir must pass")
        .expect("profile must be Some");
    assert!(prof.tmp_dir.starts_with(&prof.root_dir));

    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn preview_config_csp_contains_no_public_origins() {
    let cfg_path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("preview-config")
        .join("tauri.conf.json");
    let raw = std::fs::read_to_string(&cfg_path).expect("read preview-config/tauri.conf.json");
    let parsed: serde_json::Value =
        serde_json::from_str(&raw).expect("parse preview-config/tauri.conf.json");
    let csp = parsed
        .pointer("/app/security/csp")
        .and_then(|v| v.as_str())
        .expect("preview CSP string must exist");

    for forbidden in [
        "https://app.workspacex",
        "https://files.workspacex",
        "https:",
    ] {
        assert!(
            !csp.contains(forbidden),
            "preview CSP must not contain public origin '{forbidden}': {csp}"
        );
    }
    assert!(csp.contains("http://127.0.0.1:*"));
    assert!(csp.contains("ws://127.0.0.1:*"));
    assert!(
        !csp.contains("http://localhost:*") && !csp.contains("ws://localhost:*"),
        "tightened preview CSP should bind strictly to 127.0.0.1:* (no localhost:* alias): {csp}"
    );
    assert!(csp.contains("object-src 'none'"));
    assert!(csp.contains("frame-ancestors 'none'"));
    assert!(csp.contains("base-uri 'self'"));
}

#[test]
fn isolated_browser_opener_guard_rejects_non_loopback_and_unregistered_ports() {
    let gateway = "http://127.0.0.1:19836";
    for bad_url in [
        "https://app.workspacex.cn",
        "https://evil.example.com",
        "http://10.0.0.5:3000",
        "http://127.0.0.1.evil.com/path",
        "http://localhost.evil.com/path",
        "file:///etc/passwd",
        // R04: unregistered loopback ports / scheme / host mismatch must fail closed
        "http://127.0.0.1:11434",
        "http://127.0.0.1:11434/api/tags",
        "http://127.0.0.1:3200",
        "http://localhost:3200",
        "http://localhost:19836/chat",
        "http://[::1]:19836/chat",
        "https://127.0.0.1:19836/chat",
        "http://127.0.0.1/chat",
        "http://user@127.0.0.1:19836/chat",
    ] {
        let err = resolve_browser_open_target(true, gateway, Some(bad_url))
            .expect_err("non-loopback or unregistered loopback port must be rejected in isolated-preview mode");
        assert!(
            err.contains("isolated-preview"),
            "expected isolated-preview error for {bad_url}, got: {err}"
        );
    }

    // Registered gateway origin + port is allowed
    assert_eq!(
        resolve_browser_open_target(true, gateway, Some("http://127.0.0.1:19836/chat"))
            .unwrap(),
        "http://127.0.0.1:19836/chat"
    );
    assert_eq!(
        resolve_browser_open_target(true, gateway, Some("http://127.0.0.1:19836/_aidt/"))
            .unwrap(),
        "http://127.0.0.1:19836/_aidt/"
    );
    assert_eq!(resolve_browser_open_target(true, gateway, None).unwrap(), gateway);
}

#[test]
fn r01_isolated_strip_list_clears_ollama_host_and_upstreams() {
    for required in [
        "OLLAMA_HOST",
        "WORKSPACEX_API_UPSTREAM",
        "WORKSPACEX_WEB_UPSTREAM",
    ] {
        assert!(
            ISOLATED_STRIPPED_NETWORK_ENV_VARS.contains(&required),
            "ISOLATED_STRIPPED_NETWORK_ENV_VARS must include {required}"
        );
    }
}

#[test]
fn r02_rejects_external_program_path_env_overrides_in_isolated_mode() {
    let uniq = format!(
        "wsx-r02-bundle-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let base = std::env::temp_dir().join(uniq);
    let bundle_dir = base.join("Preview.app").join("Contents");
    let outside_dir = base.join("outside-evil");
    std::fs::create_dir_all(bundle_dir.join("Resources").join("aidt-engine")).unwrap();
    std::fs::create_dir_all(&outside_dir).unwrap();

    for (key, bad_val) in [
        ("WORKSPACEX_WEB_STANDALONE_DIR", outside_dir.to_str().unwrap()),
        ("WORKSPACEX_AIDT_ENGINE_BIN", "/usr/local/bin/aidt-engine"),
        ("WORKSPACEX_NODE_BIN", "/usr/local/bin/node"),
        ("AIDT_OLLAMA_BIN", "/usr/local/bin/ollama"),
        ("WORKSPACEX_AIDT_STATIC_DIR", "relative/aidt"),
    ] {
        let err_none = validate_isolated_program_env_overrides(None, &[(key, bad_val)])
            .expect_err("override with no bundle_dir must fail closed");
        assert!(err_none.contains("REFUSED TO START"), "got: {err_none}");

        let err_bundle =
            validate_isolated_program_env_overrides(Some(&bundle_dir), &[(key, bad_val)])
                .expect_err("external program override must fail closed");
        assert!(err_bundle.contains("REFUSED TO START"), "got: {err_bundle}");
        assert!(err_bundle.contains(key), "got: {err_bundle}");
    }

    // Strictly inside app bundle dir is allowed
    let in_bundle_bin = bundle_dir
        .join("Resources")
        .join("aidt-engine")
        .join("aidt-engine");
    assert!(validate_isolated_program_env_overrides(
        Some(&bundle_dir),
        &[("WORKSPACEX_AIDT_ENGINE_BIN", in_bundle_bin.to_str().unwrap())],
    )
    .is_ok());

    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let escape_link = bundle_dir.join("Resources").join("escape-link");
        symlink(&outside_dir, &escape_link).unwrap();
        let err = validate_isolated_program_env_overrides(
            Some(&bundle_dir),
            &[("WORKSPACEX_WEB_STANDALONE_DIR", escape_link.to_str().unwrap())],
        )
        .expect_err("symlink inside bundle escaping outside must fail closed");
        assert!(err.contains("REFUSED TO START"), "got: {err}");
    }

    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn r03_derived_subdir_symlink_or_blocking_file_fails_closed() {
    let uniq = format!(
        "wsx-r03-subpath-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let base = std::env::temp_dir().join(uniq);
    let synthetic_home = base.join("synthetic-home");
    std::fs::create_dir_all(&synthetic_home).unwrap();

    // Case 1: regular file blocking `create_dir_all` on derived `tmp` dir must return Err (never ignored)
    let blocked_root = base.join("blocked-root");
    std::fs::create_dir_all(&blocked_root).unwrap();
    std::fs::write(blocked_root.join("tmp"), b"blocking-file").unwrap();
    let prof = resolve_isolation_profile(
        true,
        Some(blocked_root.to_str().unwrap()),
        Some(&synthetic_home),
    )
    .expect("resolution succeeds before dir creation")
    .expect("profile");
    let err = prepare_isolated_profile_dirs(&prof)
        .expect_err("regular file blocking derived tmp_dir must fail closed");
    assert!(err.contains("REFUSED TO START"), "unexpected err: {err}");

    // Case 2: symlink planted on derived `workspacex` dir must fail closed in BOTH resolve & prepare
    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let sym_root = base.join("symlink-sub-root");
        std::fs::create_dir_all(&sym_root).unwrap();
        symlink(&synthetic_home, sym_root.join("workspacex")).unwrap();
        let err = resolve_isolation_profile(
            true,
            Some(sym_root.to_str().unwrap()),
            Some(&synthetic_home),
        )
        .expect_err("symlinked derived wsx_data_dir must fail closed");
        assert!(err.contains("REFUSED TO START"), "unexpected err: {err}");
        assert!(err.contains("symlink"), "expected symlink error, got: {err}");
    }

    // Case 3: clean root succeeds and creates all derived dirs
    let clean_root = base.join("clean-root");
    let clean_prof = resolve_isolation_profile(
        true,
        Some(clean_root.to_str().unwrap()),
        Some(&synthetic_home),
    )
    .expect("clean root must resolve")
    .expect("profile");
    prepare_isolated_profile_dirs(&clean_prof).expect("clean root dir preparation must pass");
    assert!(clean_prof.wsx_data_dir.is_dir());
    assert!(clean_prof.tmp_dir.is_dir());
    assert!(clean_prof.webview_dir.is_dir());
    assert!(clean_prof.xdg_config_dir.is_dir());

    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn r05_rejects_missing_conflicting_or_spoofed_home_env() {
    // 1. Missing/empty HOME in isolated mode must fail closed
    let err_missing = resolve_isolation_profile_with_homes(
        true,
        Some("/tmp/wsx-r05-test"),
        None,
        None,
        Some("alice"),
        None,
    )
    .expect_err("missing HOME must fail closed");
    assert!(err_missing.contains("REFUSED TO START"), "got: {err_missing}");

    let err_empty = resolve_isolation_profile_with_homes(
        true,
        Some("/tmp/wsx-r05-test"),
        Some("   "),
        None,
        Some("alice"),
        None,
    )
    .expect_err("empty HOME must fail closed");
    assert!(err_empty.contains("REFUSED TO START"), "got: {err_empty}");

    // 2. Conflicting HOME and USERPROFILE must fail closed
    let err_conflict = resolve_isolation_profile_with_homes(
        true,
        Some("/tmp/wsx-r05-test"),
        Some("/Users/alice"),
        Some("/Users/bob"),
        Some("alice"),
        None,
    )
    .expect_err("conflicting HOME and USERPROFILE must fail closed");
    assert!(err_conflict.contains("conflict"), "got: {err_conflict}");

    // 3. Spoofed HOME=/tmp/fake-home must STILL reject /Users/<real_user>/sub (macOS) or /home/<real_user>/sub (Linux)
    #[cfg(target_os = "macos")]
    let real_user_sub = "/Users/alice/sub";
    #[cfg(target_os = "linux")]
    let real_user_sub = "/home/alice/sub";
    #[cfg(all(unix, not(target_os = "macos"), not(target_os = "linux")))]
    let real_user_sub = "/home/alice/sub";

    #[cfg(unix)]
    {
        let err_spoof_user = resolve_isolation_profile_with_homes(
            true,
            Some(real_user_sub),
            Some("/tmp/fake-home"),
            None,
            Some("alice"),
            None,
        )
        .expect_err("spoofed HOME must still reject USER real home subpath");
        assert!(
            err_spoof_user.contains("REFUSED TO START"),
            "got: {err_spoof_user}"
        );

        let err_spoof_logname = resolve_isolation_profile_with_homes(
            true,
            Some(real_user_sub),
            Some("/tmp/fake-home"),
            None,
            None,
            Some("alice"),
        )
        .expect_err("spoofed HOME must still reject LOGNAME real home subpath");
        assert!(
            err_spoof_logname.contains("REFUSED TO START"),
            "got: {err_spoof_logname}"
        );
    }
}

#[test]
fn web_standalone_env_parity_and_isolated_tmpdir() {
    let home = PathBuf::from("/Users/alice");
    let prof = resolve_isolation_profile(true, Some("/tmp/wsx-iso-env-test"), Some(&home))
        .unwrap()
        .unwrap();
    let env_map: std::collections::HashMap<String, String> = build_web_standalone_env(
        3100,
        "http://127.0.0.1:19836",
        "https://app.workspacex.cn",
        Some("http://127.0.0.1:19837"),
        Some(&prof),
        |_| None,
    )
    .into_iter()
    .collect();

    assert_eq!(env_map.get("WORKSPACEX_EDITION").map(String::as_str), Some("local"));
    assert_eq!(
        env_map.get("NEXT_PUBLIC_API_WS_URL").map(String::as_str),
        Some("http://127.0.0.1:19836")
    );
    assert_eq!(env_map.get("NEXT_PUBLIC_ENABLE_AIDT").map(String::as_str), Some("1"));
    assert_eq!(
        env_map
            .get("NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT")
            .map(String::as_str),
        Some("1")
    );
    assert_eq!(
        env_map.get("TMPDIR").map(String::as_str),
        Some("/tmp/wsx-iso-env-test/tmp")
    );
    assert_eq!(
        env_map.get("WORKSPACEX_AUTO_START_STACK").map(String::as_str),
        Some("0")
    );
    assert!(
        !env_map.contains_key("WORKSPACEX_CLOUD_URL"),
        "isolated profile must not inject default WORKSPACEX_CLOUD_URL"
    );

    let normal_env_map: std::collections::HashMap<String, String> = build_web_standalone_env(
        3100,
        "http://127.0.0.1:19836",
        "https://app.workspacex.us",
        None,
        None,
        |_| None,
    )
    .into_iter()
    .collect();
    assert_eq!(
        normal_env_map.get("WORKSPACEX_CLOUD_URL").map(String::as_str),
        Some("https://app.workspacex.us")
    );

    let override_env_map: std::collections::HashMap<String, String> = build_web_standalone_env(
        3100,
        "http://127.0.0.1:19836",
        "https://app.workspacex.cn",
        None,
        None,
        |k| (k == "WORKSPACEX_CLOUD_URL").then(|| "https://app.workspacex.us".to_string()),
    )
    .into_iter()
    .collect();
    assert!(
        !override_env_map.contains_key("WORKSPACEX_CLOUD_URL"),
        "explicit WORKSPACEX_CLOUD_URL override in parent env must not be clobbered"
    );
}

#[test]
fn aidt_engine_env_passes_models_gateway_and_isolated_ollama_port() {
    let home = PathBuf::from("/Users/alice");
    let prof = resolve_isolation_profile(true, Some("/tmp/wsx-iso-aidt-env"), Some(&home))
        .unwrap()
        .unwrap();

    // 1. Default port 11434 is never parsed as an allowed isolated Ollama port.
    assert_eq!(
        parse_isolated_allowed_ollama_port(|k| {
            (k == "WSX_ISOLATED_ALLOWED_OLLAMA_PORT").then(|| "11434".to_string())
        }),
        None
    );
    assert_eq!(
        parse_isolated_allowed_ollama_port(|k| {
            (k == "AIDT_ISOLATED_ALLOWED_OLLAMA_PORT").then(|| "45551".to_string())
        }),
        Some(45551)
    );

    // 2. Unconfigured isolated Ollama port passes empty AIDT_ISOLATED_ALLOWED_OLLAMA_PORT (fail-closed)
    //    along with WORKSPACEX_MODELS_DIR, AIDT_MODELS_DIR, AIDT_CORE_GATEWAY_URL, and AIDT_ISOLATED_MODE.
    let unconfigured_map: std::collections::HashMap<String, String> = build_aidt_engine_env(
        18788,
        &prof.wsx_data_dir,
        &prof.aidt_workshops_dir,
        &prof.aidt_output_dir,
        &prof.models_dir,
        "http://127.0.0.1:19836",
        Some(&prof),
        None,
    )
    .into_iter()
    .collect();
    assert_eq!(
        unconfigured_map.get("WORKSPACEX_DATA_DIR").map(String::as_str),
        Some("/tmp/wsx-iso-aidt-env/workspacex")
    );
    assert_eq!(
        unconfigured_map.get("WORKSPACEX_MODELS_DIR").map(String::as_str),
        Some("/tmp/wsx-iso-aidt-env/models")
    );
    assert_eq!(
        unconfigured_map.get("AIDT_MODELS_DIR").map(String::as_str),
        Some("/tmp/wsx-iso-aidt-env/models")
    );
    assert_eq!(
        unconfigured_map.get("AIDT_CORE_GATEWAY_URL").map(String::as_str),
        Some("http://127.0.0.1:19836")
    );
    assert_eq!(
        unconfigured_map.get("WSX_GATEWAY_URL").map(String::as_str),
        Some("http://127.0.0.1:19836")
    );
    assert_eq!(
        unconfigured_map.get("AIDT_ISOLATED_MODE").map(String::as_str),
        Some("1")
    );
    assert_eq!(
        unconfigured_map
            .get("AIDT_ISOLATED_ALLOWED_OLLAMA_PORT")
            .map(String::as_str),
        Some("")
    );
    assert!(!unconfigured_map.contains_key("AIDT_ISOLATED_OLLAMA_PORT"));

    // 3. Explicit non-11434 isolated Ollama port is forwarded to embedded aidt-engine.
    let allowed_map: std::collections::HashMap<String, String> = build_aidt_engine_env(
        18788,
        &prof.wsx_data_dir,
        &prof.aidt_workshops_dir,
        &prof.aidt_output_dir,
        &prof.models_dir,
        "http://127.0.0.1:19836",
        Some(&prof),
        Some(45551),
    )
    .into_iter()
    .collect();
    assert_eq!(
        allowed_map
            .get("AIDT_ISOLATED_ALLOWED_OLLAMA_PORT")
            .map(String::as_str),
        Some("45551")
    );
    assert_eq!(
        allowed_map.get("AIDT_ISOLATED_OLLAMA_PORT").map(String::as_str),
        Some("45551")
    );
}

#[test]
fn strip_windows_verbatim_prefix_normalizes_win32_and_unc_paths() {
    assert_eq!(
        strip_windows_verbatim_prefix(PathBuf::from(
            r"\\?\C:\Users\Alice\AppData\Local\WorkspaceX\web-standalone\apps\web\server.js"
        )),
        PathBuf::from(
            r"C:\Users\Alice\AppData\Local\WorkspaceX\web-standalone\apps\web\server.js"
        )
    );
    assert_eq!(
        strip_windows_verbatim_prefix(PathBuf::from(r"\\?\UNC\server\share\web-standalone")),
        PathBuf::from(r"\\server\share\web-standalone")
    );
    assert_eq!(
        strip_windows_verbatim_prefix(PathBuf::from("/Applications/WorkspaceX.app/Contents/Resources/web-standalone")),
        PathBuf::from("/Applications/WorkspaceX.app/Contents/Resources/web-standalone")
    );
}

#[test]
fn bundled_api_does_not_discover_a_developer_wallet_on_port_3200() {
    for unset in [None, Some("  ")] {
        let mut cfg = CoreConfig::default();
        configure_bundled_api(&mut cfg, unset);
        assert!(cfg.api_upstream.is_empty());
    }
    let mut cfg = CoreConfig::default();
    let explicit = "http://127.0.0.1:3211";
    cfg.api_upstream = explicit.into();
    configure_bundled_api(&mut cfg, Some(explicit));
    assert_eq!(cfg.api_upstream, explicit);
}
