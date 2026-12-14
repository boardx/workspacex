use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Manager, State};
use tauri_plugin_opener::OpenerExt;
use workspacex_core::{
    allocate_loopback_port, start_gateway, CoreConfig, DownloadUpdateRequest, GatewayHandle,
    InstallUpdateRequest, InstallUpdateResult, LocalStackOrchestrator, ManagedProcess, ProcessSpec,
    RestartPolicy, UpdateCheckResult, UpdateDownloadState, UpdateDownloadStatus, UpdateManager,
    DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT,
};

const GATEWAY_SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(3);

struct AppCoreState {
    gateway_url: String,
    manifest_url: String,
    http_client: reqwest::Client,
    updater: Arc<UpdateManager>,
    handle: Mutex<Option<GatewayHandle>>,
    stack: Mutex<Option<LocalStackOrchestrator>>,
    web_process: Mutex<Option<ManagedProcess>>,
    local_web_bundled: bool,
}

#[derive(Serialize)]
struct DesktopBridgeInfo {
    version: String,
    engine: String,
    gateway_url: String,
    runtime_execute_url: String,
    supports_desktop: bool,
    supports_browser: bool,
    supports_websocket_proxy: bool,
    supports_unified_runtime: bool,
    local_web_bundled: bool,
}

#[tauri::command]
fn get_desktop_info(state: State<'_, AppCoreState>) -> DesktopBridgeInfo {
    DesktopBridgeInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        engine: "tauri2+workspacex-core-rust".to_string(),
        gateway_url: state.gateway_url.clone(),
        runtime_execute_url: format!("{}/v1/runtime/execute", state.gateway_url),
        supports_desktop: true,
        supports_browser: true,
        supports_websocket_proxy: true,
        supports_unified_runtime: true,
        local_web_bundled: state.local_web_bundled,
    }
}

#[tauri::command]
fn open_in_browser(
    app: tauri::AppHandle,
    state: State<'_, AppCoreState>,
    url: Option<String>,
) -> Result<String, String> {
    let target = url
        .filter(|u| u.starts_with("https://") || u.starts_with("http://127.0.0.1"))
        .unwrap_or_else(|| state.gateway_url.clone());
    app.opener()
        .open_url(&target, None::<&str>)
        .map_err(|e| format!("failed to open browser: {e}"))?;
    Ok(target)
}

#[tauri::command]
async fn check_for_update(state: State<'_, AppCoreState>) -> Result<UpdateCheckResult, String> {
    let mut res = workspacex_core::check_for_update(
        &state.http_client,
        &state.manifest_url,
        env!("CARGO_PKG_VERSION"),
    )
    .await;
    res.download_state = Some(state.updater.download_state());
    Ok(res)
}

#[tauri::command]
fn get_update_status(state: State<'_, AppCoreState>) -> UpdateDownloadState {
    state.updater.download_state()
}

#[tauri::command]
async fn download_update(
    state: State<'_, AppCoreState>,
    url: String,
    version: Option<String>,
    filename: Option<String>,
    expected_sha256: Option<String>,
) -> Result<UpdateDownloadState, String> {
    state.updater.start_download(
        state.http_client.clone(),
        DownloadUpdateRequest {
            url,
            version,
            filename,
            expected_sha256,
        },
    )
}

#[tauri::command]
fn cancel_update(state: State<'_, AppCoreState>) -> UpdateDownloadState {
    state.updater.cancel_download()
}

#[tauri::command]
fn install_update(
    state: State<'_, AppCoreState>,
    file_path: Option<String>,
    reveal: Option<bool>,
    dry_run: Option<bool>,
) -> Result<InstallUpdateResult, String> {
    state.updater.install_update(InstallUpdateRequest {
        file_path,
        reveal: reveal.unwrap_or(false),
        dry_run: dry_run.unwrap_or(false),
        platform_override: None,
    })
}

fn resolve_web_standalone_dir() -> Option<(PathBuf, PathBuf, PathBuf)> {
    let node_bin_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(explicit) = std::env::var("WORKSPACEX_WEB_STANDALONE_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("..").join("Resources").join("web-standalone"));
            candidates.push(exe_dir.join("web-standalone"));
            candidates.push(exe_dir.join("resources").join("web-standalone"));
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("web-standalone"),
    );

    for dir in candidates {
        let server_js = dir.join("apps").join("web").join("server.js");
        let node_bin = dir.join(node_bin_name);
        if server_js.is_file() && node_bin.is_file() {
            return Some((dir, node_bin, server_js));
        }
    }
    None
}

fn shutdown_core_resources(rt: &tokio::runtime::Runtime, state: &AppCoreState) {
    // 0. Abort any in-flight installer download so no .part file lingers (keep Ready/Installing intact).
    if matches!(
        state.updater.download_state().status,
        UpdateDownloadStatus::Downloading | UpdateDownloadStatus::Verifying
    ) {
        let _ = state.updater.cancel_download();
    }

    // 1. Stop bundled Next.js standalone server (if started) so no Node listener lingers.
    let web_proc = state.web_process.lock().ok().and_then(|mut guard| guard.take());
    if let Some(mut proc) = web_proc {
        let _ = rt.block_on(proc.stop_with_timeout(DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT));
    }

    // 2. Stop supervised local service stack first with bounded graceful timeout -> SIGKILL fallback.
    let stack = state.stack.lock().ok().and_then(|mut guard| guard.take());
    if let Some(stack) = stack {
        let _ = rt.block_on(stack.stop_with_timeout(DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT));
    }

    // 3. Stop the embedded Axum loopback HTTP gateway so no listener lingers after quit.
    let handle = state.handle.lock().ok().and_then(|mut guard| guard.take());
    if let Some(handle) = handle {
        rt.block_on(async {
            let _ = tokio::time::timeout(GATEWAY_SHUTDOWN_TIMEOUT, handle.shutdown()).await;
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let rt = tokio::runtime::Runtime::new().expect("failed to create tokio runtime");
    let mut config = CoreConfig::from_env();
    let manifest_url = config.update_manifest_url.clone();

    let has_explicit_web_upstream = std::env::var("WORKSPACEX_WEB_UPSTREAM")
        .ok()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    // If static_web_dir override is not active and bundled web-standalone is present,
    // reserve a free loopback port P and point gateway web_upstream at it.
    let bundled_web = if config.static_web_dir.is_none() && !has_explicit_web_upstream {
        resolve_web_standalone_dir().and_then(|(dir, node_bin, server_js)| {
            allocate_loopback_port()
                .ok()
                .map(|port| (dir, node_bin, server_js, port))
        })
    } else {
        None
    };

    if let Some((_, _, _, web_port)) = &bundled_web {
        config.web_upstream = Some(format!("http://127.0.0.1:{web_port}"));
        if std::env::var("WORKSPACEX_STRIP_API_PREFIX").is_err() {
            config.strip_api_prefix = true;
        }
    } else if !has_explicit_web_upstream {
        config.web_upstream = None;
    }

    let handle = rt
        .block_on(start_gateway(config))
        .expect("failed to start workspacex-core local gateway");
    let gateway_url = handle.url.clone();
    let updater = handle.updater();

    let web_process = if let Some((web_dir, node_bin, server_js, web_port)) = bundled_web {
        let _rt_guard = rt.enter();
        let spec = ProcessSpec {
            name: "workspacex-web-standalone".to_string(),
            program: node_bin.to_string_lossy().to_string(),
            args: vec![server_js.to_string_lossy().to_string()],
            cwd: Some(web_dir),
            env: vec![
                ("PORT".to_string(), web_port.to_string()),
                ("HOSTNAME".to_string(), "127.0.0.1".to_string()),
                ("NODE_ENV".to_string(), "production".to_string()),
                ("WORKSPACEX_CORE_URL".to_string(), gateway_url.clone()),
                ("API_INTERNAL_URL".to_string(), format!("{gateway_url}/api")),
                ("NEXT_PUBLIC_API_URL".to_string(), "/api".to_string()),
                ("NEXT_TELEMETRY_DISABLED".to_string(), "1".to_string()),
            ],
        };
        match ManagedProcess::spawn_with_policy(&spec, RestartPolicy::disabled()) {
            Ok(proc) => Some(proc),
            Err(err) => {
                eprintln!("[tauri] failed to start bundled web-standalone: {err}");
                None
            }
        }
    } else {
        None
    };
    let local_web_bundled = web_process.is_some();

    let stack = if std::env::var("WORKSPACEX_AUTO_START_STACK").ok().as_deref() == Some("1") {
        let _rt_guard = rt.enter();
        std::env::var("WORKSPACEX_RUNTIME_ROOT")
            .ok()
            .map(PathBuf::from)
            .and_then(|root| {
                let web_mode =
                    std::env::var("WORKSPACEX_WEB_MODE").unwrap_or_else(|_| "start".to_string());
                LocalStackOrchestrator::start(root, &web_mode).ok()
            })
    } else {
        None
    };

    let http_client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .user_agent(format!("WorkspaceX/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppCoreState {
            gateway_url: gateway_url.clone(),
            manifest_url,
            http_client,
            updater,
            handle: Mutex::new(Some(handle)),
            stack: Mutex::new(stack),
            web_process: Mutex::new(web_process),
            local_web_bundled,
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_info,
            open_in_browser,
            check_for_update,
            get_update_status,
            download_update,
            cancel_update,
            install_update
        ])
        .setup(move |app| {
            if std::env::var("WORKSPACEX_STATIC_WEB_DIR").is_ok() {
                if let Some(win) = app.get_webview_window("main") {
                    if let Ok(parsed) = gateway_url.parse() {
                        let _ = win.navigate(parsed);
                    }
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building WorkspaceX Tauri application");

    let shutdown_done = Arc::new(AtomicBool::new(false));
    app.run(move |app_handle, event| match event {
        tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
            if !shutdown_done.swap(true, Ordering::SeqCst) {
                let state = app_handle.state::<AppCoreState>();
                shutdown_core_resources(&rt, &state);
            }
        }
        _ => {}
    });
}
