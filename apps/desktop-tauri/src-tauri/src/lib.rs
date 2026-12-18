use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Manager, State, WebviewUrl, WebviewWindowBuilder};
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
    aidt_process: Mutex<Option<ManagedProcess>>,
    local_web_bundled: bool,
    aidt_studio_bundled: bool,
    aidt_engine_running: bool,
    isolated_mode: bool,
    tauri_identifier: String,
    isolated_profile_root: Option<String>,
}

#[derive(Serialize)]
struct DesktopBridgeInfo {
    version: String,
    build_id: String,
    engine: String,
    platform: String,
    arch: String,
    gateway_url: String,
    runtime_execute_url: String,
    supports_desktop: bool,
    supports_browser: bool,
    supports_websocket_proxy: bool,
    supports_unified_runtime: bool,
    local_web_bundled: bool,
    aidt_studio_bundled: bool,
    aidt_engine_running: bool,
    aidt_studio_url: Option<String>,
    aidt_version: String,
    isolated_mode: bool,
    tauri_identifier: String,
    isolated_profile_root: Option<String>,
}

#[tauri::command]
fn get_desktop_info(state: State<'_, AppCoreState>) -> DesktopBridgeInfo {
    let aidt_studio_url = if state.aidt_studio_bundled {
        Some(format!("{}/_aidt/", state.gateway_url))
    } else {
        None
    };
    let build_id = std::env::var("WORKSPACEX_BUILD_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| option_env!("WORKSPACEX_BUILD_ID").map(str::to_string))
        .unwrap_or_else(|| format!("{}+aidt-2.2.83", env!("CARGO_PKG_VERSION")));
    DesktopBridgeInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        build_id,
        engine: "tauri2+workspacex-core-rust".to_string(),
        platform: workspacex_core::current_platform_key().to_string(),
        arch: workspacex_core::current_arch_key().to_string(),
        gateway_url: state.gateway_url.clone(),
        runtime_execute_url: format!("{}/v1/runtime/execute", state.gateway_url),
        supports_desktop: true,
        supports_browser: true,
        supports_websocket_proxy: true,
        supports_unified_runtime: true,
        local_web_bundled: state.local_web_bundled,
        aidt_studio_bundled: state.aidt_studio_bundled,
        aidt_engine_running: state.aidt_engine_running,
        aidt_studio_url,
        aidt_version: "2.2.83".to_string(),
        isolated_mode: state.isolated_mode,
        tauri_identifier: state.tauri_identifier.clone(),
        isolated_profile_root: state.isolated_profile_root.clone(),
    }
}

fn parse_registered_loopback_origin(raw: &str) -> Result<(String, String, u16), String> {
    let parsed = reqwest::Url::parse(raw.trim())
        .map_err(|_| format!("invalid URL '{}'", raw.trim()))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(format!("URL with userinfo is disallowed: '{}'", raw.trim()));
    }
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "http" {
        return Err(format!("non-http scheme '{scheme}' is disallowed"));
    }
    let host = parsed
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .ok_or_else(|| "missing host".to_string())?;
    if !matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1" | "[::1]") {
        return Err(format!("non-loopback host '{host}' is disallowed"));
    }
    let port = parsed
        .port()
        .filter(|&p| p > 0)
        .ok_or_else(|| "explicit non-zero loopback port is required".to_string())?;
    Ok((scheme, host, port))
}

fn resolve_browser_open_target(
    isolated_mode: bool,
    allowed_gateway_url: &str,
    url: Option<&str>,
) -> Result<String, String> {
    let trimmed = url.map(str::trim).filter(|u| !u.is_empty());
    if isolated_mode {
        let allowed_origin = parse_registered_loopback_origin(allowed_gateway_url).map_err(|e| {
            format!(
                "isolated-preview: invalid registered gateway origin '{allowed_gateway_url}': {e}"
            )
        })?;
        let target = trimmed.unwrap_or(allowed_gateway_url);
        let target_origin = parse_registered_loopback_origin(target).map_err(|e| {
            format!(
                "isolated-preview: URL '{target}' is disabled in isolated-preview mode ({e})"
            )
        })?;
        if target_origin != allowed_origin {
            return Err(format!(
                "isolated-preview: unregistered loopback origin/port '{target}' is disabled in isolated-preview mode (allowed: '{}://{}:{}')",
                allowed_origin.0, allowed_origin.1, allowed_origin.2
            ));
        }
        return Ok(target.to_string());
    }
    let target = trimmed
        .filter(|u| {
            u.starts_with("https://")
                || u.starts_with("http://127.0.0.1")
                || u.starts_with("http://localhost")
        })
        .unwrap_or(allowed_gateway_url);
    Ok(target.to_string())
}

#[tauri::command]
fn open_in_browser(
    app: tauri::AppHandle,
    state: State<'_, AppCoreState>,
    url: Option<String>,
) -> Result<String, String> {
    let target =
        resolve_browser_open_target(state.isolated_mode, &state.gateway_url, url.as_deref())?;
    app.opener()
        .open_url(&target, None::<&str>)
        .map_err(|e| format!("failed to open browser: {e}"))?;
    Ok(target)
}

#[tauri::command]
async fn check_for_update(state: State<'_, AppCoreState>) -> Result<UpdateCheckResult, String> {
    if state.isolated_mode {
        return Err("isolated-preview: update check is disabled in isolated-preview mode".to_string());
    }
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
    if state.isolated_mode {
        return Err(
            "isolated-preview: update download is disabled in isolated-preview mode".to_string(),
        );
    }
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
    if state.isolated_mode {
        return Err(
            "isolated-preview: update install is disabled in isolated-preview mode".to_string(),
        );
    }
    state.updater.install_update(InstallUpdateRequest {
        file_path,
        reveal: reveal.unwrap_or(false),
        dry_run: dry_run.unwrap_or(false),
        platform_override: None,
    })
}

fn resolve_web_standalone_dir(isolated_mode: bool) -> Option<(PathBuf, PathBuf, PathBuf)> {
    let node_bin_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };
    let mut candidates: Vec<PathBuf> = Vec::new();
    if !isolated_mode {
        if let Ok(explicit) = std::env::var("WORKSPACEX_WEB_STANDALONE_DIR") {
            let trimmed = explicit.trim();
            if !trimmed.is_empty() {
                candidates.push(PathBuf::from(trimmed));
            }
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

fn resolve_aidt_studio_dir(isolated_mode: bool) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if !isolated_mode {
        if let Ok(explicit) = std::env::var("WORKSPACEX_AIDT_STATIC_DIR") {
            let trimmed = explicit.trim();
            if !trimmed.is_empty() {
                candidates.push(PathBuf::from(trimmed));
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("..").join("Resources").join("aidt-studio"));
            candidates.push(exe_dir.join("aidt-studio"));
            candidates.push(exe_dir.join("resources").join("aidt-studio"));
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("aidt-studio"),
    );
    if !isolated_mode {
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("..")
                .join("..")
                .join("aidt-studio")
                .join("dist"),
        );
    }

    candidates
        .into_iter()
        .find(|dir| dir.join("index.html").is_file())
}

fn resolve_aidt_engine_bin(isolated_mode: bool) -> Option<PathBuf> {
    let bin_name = if cfg!(target_os = "windows") {
        "aidt-engine.exe"
    } else {
        "aidt-engine"
    };
    let mut candidates: Vec<PathBuf> = Vec::new();
    if !isolated_mode {
        if let Ok(explicit) = std::env::var("WORKSPACEX_AIDT_ENGINE_BIN") {
            let trimmed = explicit.trim();
            if !trimmed.is_empty() {
                candidates.push(PathBuf::from(trimmed));
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(
                exe_dir
                    .join("..")
                    .join("Resources")
                    .join("aidt-engine")
                    .join(bin_name),
            );
            candidates.push(exe_dir.join("aidt-engine").join(bin_name));
            candidates.push(exe_dir.join("resources").join("aidt-engine").join(bin_name));
            candidates.push(exe_dir.join(bin_name));
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("aidt-engine")
            .join(bin_name),
    );
    if !isolated_mode {
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("..")
                .join("..")
                .join("..")
                .join("crates")
                .join("aidt-engine")
                .join("target")
                .join("release")
                .join(bin_name),
        );
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("..")
                .join("..")
                .join("..")
                .join("crates")
                .join("aidt-engine")
                .join("target")
                .join("debug")
                .join(bin_name),
        );
    }

    candidates.into_iter().find(|p| p.is_file())
}

/// Isolated writable user-data directory for embedded AIDT inside WorkspaceX.
/// Never writes inside macOS `.app` bundles / Windows Program Files, and never
/// overwrites standalone AIDT's own `~/Library/Application Support/AIDT` data.
fn resolve_aidt_user_data_root() -> PathBuf {
    if let Ok(explicit) = std::env::var("WORKSPACEX_AIDT_DATA_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    home.join(".workspacex").join("aidt")
}

fn resolve_workspacex_data_dir() -> PathBuf {
    if let Ok(explicit) = std::env::var("WORKSPACEX_DATA_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    home.join(".workspacex")
}

fn resolve_workspacex_models_dir() -> PathBuf {
    if let Ok(explicit) = std::env::var("WORKSPACEX_MODELS_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    home.join(".workspacex").join("models")
}

fn shutdown_core_resources(rt: &tokio::runtime::Runtime, state: &AppCoreState) {
    // 0. Abort any in-flight installer download so no .part file lingers (keep Ready/Installing intact).
    if matches!(
        state.updater.download_state().status,
        UpdateDownloadStatus::Downloading | UpdateDownloadStatus::Verifying
    ) {
        let _ = state.updater.cancel_download();
    }

    // 1. Stop embedded aidt-engine sidecar (if started) so no loopback listener lingers.
    let aidt_proc = state.aidt_process.lock().ok().and_then(|mut guard| guard.take());
    if let Some(mut proc) = aidt_proc {
        let _ = rt.block_on(proc.stop_with_timeout(DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT));
    }

    // 2. Stop bundled Next.js standalone server (if started) so no Node listener lingers.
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

#[derive(Debug, Clone, Serialize)]
pub struct IsolatedRuntimeProfile {
    pub root_dir: PathBuf,
    pub home_dir: PathBuf,
    pub tmp_dir: PathBuf,
    pub wsx_data_dir: PathBuf,
    pub knowledge_db_path: PathBuf,
    pub policy_path: PathBuf,
    pub models_dir: PathBuf,
    pub aidt_data_root: PathBuf,
    pub aidt_workshops_dir: PathBuf,
    pub aidt_output_dir: PathBuf,
    pub ollama_models_dir: PathBuf,
    pub update_download_dir: PathBuf,
    pub web_hotfix_dir: PathBuf,
    pub webview_dir: PathBuf,
    pub xdg_config_dir: PathBuf,
    pub xdg_data_dir: PathBuf,
    pub xdg_cache_dir: PathBuf,
}

const ISOLATED_CONFINED_PATH_ENV_VARS: &[&str] = &[
    "WORKSPACEX_KNOWLEDGE_DB",
    "WORKSPACEX_DATA_DIR",
    "WORKSPACEX_POLICY_PATH",
    "WORKSPACEX_MODELS_DIR",
    "WORKSPACEX_AIDT_DATA_DIR",
    "WORKSPACEX_UPDATE_DOWNLOAD_DIR",
    "WORKSPACEX_WEB_HOTFIX_DIR",
    "AIDT_DATA_DIR",
    "AIDT_WORKSHOPS_DIR",
    "AIDT_OUTPUT_DIR",
    "AIDT_MODELS_DIR",
    "OLLAMA_MODELS",
];

const ISOLATED_STRIPPED_NETWORK_ENV_VARS: &[&str] = &[
    "WORKSPACEX_CLOUD_API_KEY",
    "WORKSPACEX_CLOUD_BASE_URL",
    "WORKSPACEX_PRIVATE_AI_BASE_URL",
    "WORKSPACEX_UPDATE_MANIFEST_URL",
    "WORKSPACEX_ASR_URL",
    "WORKSPACEX_HF_MIRROR",
    "OLLAMA_HOST",
    "WORKSPACEX_API_UPSTREAM",
    "WORKSPACEX_WEB_UPSTREAM",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "DASHSCOPE_API_KEY",
    "GEMINI_API_KEY",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
];

const ISOLATED_FORBIDDEN_PROGRAM_ENV_VARS: &[&str] = &[
    "WORKSPACEX_WEB_STANDALONE_DIR",
    "WORKSPACEX_AIDT_STATIC_DIR",
    "WORKSPACEX_AIDT_ENGINE_BIN",
    "WORKSPACEX_NODE_BIN",
    "WORKSPACEX_STATIC_WEB_DIR",
    "WORKSPACEX_RUNTIME_ROOT",
    "AIDT_PDF_BIN",
    "AIDT_FORMA_BIN",
    "AIDT_SDCPP_RUNTIME",
    "AIDT_STT_RUNTIME",
    "AIDT_OLLAMA_BIN",
];

const ISOLATED_LOOPBACK_ONLY_UPSTREAM_ENV_VARS: &[&str] = &[
    "WORKSPACEX_WEB_UPSTREAM",
    "WORKSPACEX_API_UPSTREAM",
    "WORKSPACEX_AIDT_UPSTREAM",
    "WORKSPACEX_ISOLATED_OLLAMA_URL",
];

fn parse_isolated_allowed_ollama_port<F>(get_env: F) -> Option<u16>
where
    F: Fn(&str) -> Option<String>,
{
    for key in [
        "WSX_ISOLATED_ALLOWED_OLLAMA_PORT",
        "WORKSPACEX_ISOLATED_ALLOWED_OLLAMA_PORT",
        "AIDT_ISOLATED_ALLOWED_OLLAMA_PORT",
        "AIDT_ISOLATED_OLLAMA_PORT",
    ] {
        if let Some(raw) = get_env(key) {
            if let Ok(port) = raw.trim().parse::<u16>() {
                if port != 0 && port != 11434 {
                    return Some(port);
                }
            }
        }
    }
    None
}

fn is_loopback_http_url(raw: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(raw.trim()) else {
        return false;
    };
    if parsed.scheme() != "http" {
        return false;
    }
    matches!(
        parsed.host_str().map(|h| h.to_ascii_lowercase()).as_deref(),
        Some("127.0.0.1") | Some("localhost") | Some("::1") | Some("[::1]")
    )
}

/// Fail-closed check ensuring no inherited upstream URL in isolated preview mode points outside loopback.
pub fn validate_isolated_upstream_overrides(overrides: &[(&str, &str)]) -> Result<(), String> {
    for (key, raw_val) in overrides {
        let trimmed = raw_val.trim();
        if trimmed.is_empty() {
            continue;
        }
        if !is_loopback_http_url(trimmed) {
            return Err(format!(
                "REFUSED TO START: inherited {key} ('{trimmed}') points outside loopback in isolated preview mode."
            ));
        }
    }
    Ok(())
}
fn strip_macos_private_prefix(path: &Path) -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        if let Ok(rest) = path.strip_prefix("/private/var") {
            return PathBuf::from("/var").join(rest);
        }
        if let Ok(rest) = path.strip_prefix("/private/tmp") {
            return PathBuf::from("/tmp").join(rest);
        }
    }
    path.to_path_buf()
}

/// Fail-closed check ensuring no inherited path-bearing env var (such as `WORKSPACEX_KNOWLEDGE_DB`)
/// escapes `root_dir` in isolated preview mode.
pub fn validate_isolated_env_overrides(
    root_dir: &Path,
    overrides: &[(&str, &str)],
) -> Result<(), String> {
    let norm_root = strip_macos_private_prefix(&normalize_lexical(root_dir));
    for (key, raw_val) in overrides {
        let trimmed = raw_val.trim();
        if trimmed.is_empty() {
            continue;
        }
        let candidate = Path::new(trimmed);
        if !candidate.is_absolute() {
            return Err(format!(
                "REFUSED TO START: inherited {key} ('{trimmed}') must be an absolute path inside isolated root '{}'.",
                root_dir.display()
            ));
        }
        let norm_candidate = strip_macos_private_prefix(&normalize_lexical(candidate));
        if !norm_candidate.starts_with(&norm_root) {
            return Err(format!(
                "REFUSED TO START: inherited {key} ('{trimmed}') escapes isolated root '{}'.",
                root_dir.display()
            ));
        }
    }
    Ok(())
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn paths_overlap(a: &Path, b: &Path) -> bool {
    a == b || a.starts_with(b) || b.starts_with(a)
}

/// Canonicalizes `path` if it exists, or canonicalizes its nearest existing ancestor
/// (and follows dangling symlinks up to a bounded depth) so symlink escapes like
/// `/tmp/wsx-link -> $HOME/.workspacex` are resolved and rejected fail-closed.
fn resolve_canonical_or_ancestor(path: &Path) -> Result<PathBuf, String> {
    let mut current = normalize_lexical(path);
    for _ in 0..16 {
        if let Ok(canon) = std::fs::canonicalize(&current) {
            return Ok(canon);
        }
        let mut probe = current.as_path();
        let mut tail: Vec<std::ffi::OsString> = Vec::new();
        let next = loop {
            if let Ok(canon) = std::fs::canonicalize(probe) {
                let mut resolved = canon;
                for part in tail.into_iter().rev() {
                    resolved.push(part);
                }
                return Ok(resolved);
            }
            if let Ok(target) = std::fs::read_link(probe) {
                let resolved_target = if target.is_absolute() {
                    target
                } else {
                    probe.parent().unwrap_or_else(|| Path::new("/")).join(target)
                };
                let mut next = normalize_lexical(&resolved_target);
                for part in tail.into_iter().rev() {
                    next.push(part);
                }
                break next;
            }
            match probe.parent() {
                Some(parent) if parent != probe => {
                    if let Some(name) = probe.file_name() {
                        tail.push(name.to_os_string());
                    }
                    probe = parent;
                }
                _ => return Ok(current),
            }
        };
        current = next;
    }
    Err(format!(
        "REFUSED TO START: WORKSPACEX_ISOLATED_PROFILE_DIR ('{}') contains a symlink loop.",
        path.display()
    ))
}

/// Fail-closed check ensuring no inherited program/binary path override (e.g.
/// `WORKSPACEX_WEB_STANDALONE_DIR`, `WORKSPACEX_AIDT_ENGINE_BIN`, `WORKSPACEX_NODE_BIN`,
/// `AIDT_OLLAMA_BIN`) escapes the app's own bundle directory in isolated mode.
pub fn validate_isolated_program_env_overrides(
    bundle_dir: Option<&Path>,
    overrides: &[(&str, &str)],
) -> Result<(), String> {
    let resolved_bundle = match bundle_dir {
        Some(dir) => {
            let norm = strip_macos_private_prefix(&normalize_lexical(dir));
            let canon = strip_macos_private_prefix(&resolve_canonical_or_ancestor(dir)?);
            Some((norm, canon))
        }
        None => None,
    };
    for (key, raw_val) in overrides {
        let trimmed = raw_val.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some((ref norm_bundle, ref canon_bundle)) = resolved_bundle else {
            return Err(format!(
                "REFUSED TO START: inherited {key} ('{trimmed}') program override is forbidden in isolated preview mode."
            ));
        };
        let candidate = Path::new(trimmed);
        if !candidate.is_absolute() {
            return Err(format!(
                "REFUSED TO START: inherited {key} ('{trimmed}') must be an absolute path inside app bundle dir '{}'.",
                norm_bundle.display()
            ));
        }
        let norm_candidate = strip_macos_private_prefix(&normalize_lexical(candidate));
        let canon_candidate =
            strip_macos_private_prefix(&resolve_canonical_or_ancestor(candidate)?);
        if !norm_candidate.starts_with(norm_bundle) || !canon_candidate.starts_with(canon_bundle) {
            return Err(format!(
                "REFUSED TO START: inherited {key} ('{trimmed}') overrides binary/bundle path outside app bundle dir '{}' in isolated preview mode.",
                norm_bundle.display()
            ));
        }
    }
    Ok(())
}

fn current_app_bundle_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let exe_dir = exe.parent()?;
    // On macOS `.app` bundles, `exe_dir` is `.../Foo.app/Contents/MacOS`; parent is `Contents`.
    if exe_dir.file_name().and_then(|n| n.to_str()) == Some("MacOS") {
        if let Some(contents) = exe_dir.parent() {
            if contents.file_name().and_then(|n| n.to_str()) == Some("Contents") {
                return Some(contents.to_path_buf());
            }
        }
    }
    Some(exe_dir.to_path_buf())
}

/// Validates that `path` (and every intermediate component from `root_dir` down to `path`)
/// is NOT a symlink and resolves canonically inside `canon_root`.
fn validate_derived_subpath(root_dir: &Path, canon_root: &Path, path: &Path) -> Result<(), String> {
    let norm_root = strip_macos_private_prefix(&normalize_lexical(root_dir));
    let norm_path = strip_macos_private_prefix(&normalize_lexical(path));
    if !norm_path.starts_with(&norm_root) {
        return Err(format!(
            "REFUSED TO START: isolated derived path '{}' escapes root '{}'.",
            path.display(),
            root_dir.display()
        ));
    }

    // Check root_dir itself and every path component below root_dir for symlinks.
    if let Ok(meta) = std::fs::symlink_metadata(root_dir) {
        if meta.file_type().is_symlink() {
            return Err(format!(
                "REFUSED TO START: isolated root '{}' is a symlink.",
                root_dir.display()
            ));
        }
    }
    if let Ok(rel) = path.strip_prefix(root_dir) {
        let mut cur = root_dir.to_path_buf();
        for comp in rel.components() {
            cur.push(comp.as_os_str());
            if let Ok(meta) = std::fs::symlink_metadata(&cur) {
                if meta.file_type().is_symlink() {
                    return Err(format!(
                        "REFUSED TO START: isolated derived subpath '{}' is a symlink.",
                        cur.display()
                    ));
                }
            }
        }
    }

    let canon_path = strip_macos_private_prefix(&resolve_canonical_or_ancestor(path)?);
    let canon_root_norm = strip_macos_private_prefix(canon_root);
    if !canon_path.starts_with(&canon_root_norm) {
        return Err(format!(
            "REFUSED TO START: isolated derived subpath '{}' (resolved '{}') escapes canonical root '{}'.",
            path.display(),
            canon_path.display(),
            canon_root_norm.display()
        ));
    }
    Ok(())
}

/// Validates EVERY derived path in `IsolatedRuntimeProfile` for non-symlink and canonical
/// containment inside `profile.root_dir`.
pub fn validate_isolated_profile_subpaths(profile: &IsolatedRuntimeProfile) -> Result<(), String> {
    let canon_root = resolve_canonical_or_ancestor(&profile.root_dir)?;
    for path in [
        &profile.home_dir,
        &profile.tmp_dir,
        &profile.wsx_data_dir,
        &profile.knowledge_db_path,
        &profile.policy_path,
        &profile.models_dir,
        &profile.aidt_data_root,
        &profile.aidt_workshops_dir,
        &profile.aidt_output_dir,
        &profile.ollama_models_dir,
        &profile.update_download_dir,
        &profile.web_hotfix_dir,
        &profile.webview_dir,
        &profile.xdg_config_dir,
        &profile.xdg_data_dir,
        &profile.xdg_cache_dir,
    ] {
        validate_derived_subpath(&profile.root_dir, &canon_root, path)?;
    }
    Ok(())
}

/// Creates and verifies every directory in `IsolatedRuntimeProfile`, failing closed on ANY
/// symlink, non-directory collision, canonical escape, or `create_dir_all` error.
pub fn prepare_isolated_profile_dirs(profile: &IsolatedRuntimeProfile) -> Result<(), String> {
    validate_isolated_profile_subpaths(profile)?;

    std::fs::create_dir_all(&profile.root_dir).map_err(|e| {
        format!(
            "REFUSED TO START: failed to create isolated root directory '{}': {e}",
            profile.root_dir.display()
        )
    })?;
    let canon_root = std::fs::canonicalize(&profile.root_dir).map_err(|e| {
        format!(
            "REFUSED TO START: failed to canonicalize isolated root '{}': {e}",
            profile.root_dir.display()
        )
    })?;
    let canon_root_norm = strip_macos_private_prefix(&canon_root);

    let dirs = [
        &profile.home_dir,
        &profile.tmp_dir,
        &profile.wsx_data_dir,
        &profile.models_dir,
        &profile.aidt_data_root,
        &profile.aidt_workshops_dir,
        &profile.aidt_output_dir,
        &profile.ollama_models_dir,
        &profile.update_download_dir,
        &profile.web_hotfix_dir,
        &profile.webview_dir,
        &profile.xdg_config_dir,
        &profile.xdg_data_dir,
        &profile.xdg_cache_dir,
    ];
    for dir in dirs {
        validate_derived_subpath(&profile.root_dir, &canon_root, dir)?;
        if let Ok(meta) = std::fs::symlink_metadata(dir) {
            if meta.file_type().is_symlink() {
                return Err(format!(
                    "REFUSED TO START: isolated directory '{}' is a symlink.",
                    dir.display()
                ));
            }
            if !meta.is_dir() {
                return Err(format!(
                    "REFUSED TO START: isolated directory path '{}' exists and is not a directory.",
                    dir.display()
                ));
            }
        }
        std::fs::create_dir_all(dir).map_err(|e| {
            format!(
                "REFUSED TO START: failed to create isolated directory '{}': {e}",
                dir.display()
            )
        })?;
        let post_meta = std::fs::symlink_metadata(dir).map_err(|e| {
            format!(
                "REFUSED TO START: failed to stat isolated directory '{}': {e}",
                dir.display()
            )
        })?;
        if post_meta.file_type().is_symlink() || !post_meta.is_dir() {
            return Err(format!(
                "REFUSED TO START: isolated path '{}' is not a real directory after creation.",
                dir.display()
            ));
        }
        let canon_dir = std::fs::canonicalize(dir).map_err(|e| {
            format!(
                "REFUSED TO START: failed to canonicalize isolated directory '{}': {e}",
                dir.display()
            )
        })?;
        let canon_dir_norm = strip_macos_private_prefix(&canon_dir);
        if !canon_dir_norm.starts_with(&canon_root_norm) {
            return Err(format!(
                "REFUSED TO START: isolated directory '{}' (canonical '{}') escapes root '{}'.",
                dir.display(),
                canon_dir_norm.display(),
                canon_root_norm.display()
            ));
        }
    }
    Ok(())
}

/// Fail-closed isolation resolver for preview builds (`--features isolated-preview`) and
/// explicit isolated test runs (`WORKSPACEX_ISOLATED_PROFILE_DIR`).
///
/// Guarantees:
/// 1. Preview builds REFUSE to start unless `WORKSPACEX_ISOLATED_PROFILE_DIR` is explicitly set.
/// 2. Rejects missing/empty `HOME`, conflicting `HOME`/`USERPROFILE`, relative paths, filesystem
///    roots, `/Applications`, and ANY path (lexical or canonicalized via `std::fs::canonicalize` /
///    ancestor resolution) that overlaps ANY candidate real user home (`HOME`, `USERPROFILE`,
///    `/Users/<USER|LOGNAME>` on macOS, `/home/<USER|LOGNAME>` on Linux).
/// 3. Validates every derived subpath for non-symlink and canonical containment inside `root_dir`.
pub fn resolve_isolation_profile(
    is_preview_build: bool,
    isolated_dir_env: Option<&str>,
    real_home: Option<&Path>,
) -> Result<Option<IsolatedRuntimeProfile>, String> {
    let home_str = real_home.map(|p| p.to_string_lossy().to_string());
    resolve_isolation_profile_with_homes(
        is_preview_build,
        isolated_dir_env,
        home_str.as_deref(),
        None,
        None,
        None,
    )
}

pub fn resolve_isolation_profile_with_homes(
    is_preview_build: bool,
    isolated_dir_env: Option<&str>,
    home_env: Option<&str>,
    userprofile_env: Option<&str>,
    user_env: Option<&str>,
    logname_env: Option<&str>,
) -> Result<Option<IsolatedRuntimeProfile>, String> {
    let raw = isolated_dir_env.map(str::trim).filter(|s| !s.is_empty());
    let Some(raw_dir) = raw else {
        if is_preview_build {
            return Err(
                "REFUSED TO START: isolated-preview build requires WORKSPACEX_ISOLATED_PROFILE_DIR \
                 to point to a dedicated temporary directory so real WorkspaceX/AIDT user data is never touched."
                    .to_string(),
            );
        }
        return Ok(None);
    };

    let clean_home = home_env.map(str::trim).filter(|s| !s.is_empty());
    let clean_userprofile = userprofile_env.map(str::trim).filter(|s| !s.is_empty());

    #[cfg(windows)]
    if clean_home.is_none() && clean_userprofile.is_none() {
        return Err(
            "REFUSED TO START: HOME and USERPROFILE are both missing or empty in isolated mode; cannot verify user home isolation."
                .to_string(),
        );
    }
    #[cfg(not(windows))]
    if clean_home.is_none() {
        return Err(
            "REFUSED TO START: HOME is missing or empty in isolated mode; cannot verify user home isolation."
                .to_string(),
        );
    }

    if let (Some(h), Some(up)) = (clean_home, clean_userprofile) {
        let norm_h = strip_macos_private_prefix(&normalize_lexical(Path::new(h)));
        let norm_up = strip_macos_private_prefix(&normalize_lexical(Path::new(up)));
        if norm_h != norm_up {
            return Err(format!(
                "REFUSED TO START: HOME ('{h}') and USERPROFILE ('{up}') conflict in isolated mode."
            ));
        }
    }

    let mut candidate_homes: Vec<PathBuf> = Vec::new();
    if let Some(h) = clean_home {
        candidate_homes.push(PathBuf::from(h));
    }
    if let Some(up) = clean_userprofile {
        candidate_homes.push(PathBuf::from(up));
    }
    for user_raw in [user_env, logname_env].into_iter().flatten() {
        let u = user_raw.trim();
        if u.is_empty() || u.contains('/') || u.contains('\\') || u == "." || u == ".." {
            continue;
        }
        #[cfg(target_os = "macos")]
        {
            candidate_homes.push(PathBuf::from("/Users").join(u));
        }
        #[cfg(target_os = "linux")]
        {
            candidate_homes.push(PathBuf::from("/home").join(u));
        }
        #[cfg(all(unix, not(target_os = "macos"), not(target_os = "linux")))]
        {
            candidate_homes.push(PathBuf::from("/home").join(u));
            candidate_homes.push(PathBuf::from("/Users").join(u));
        }
    }

    let candidate = PathBuf::from(raw_dir);
    if !candidate.is_absolute() {
        return Err(format!(
            "REFUSED TO START: WORKSPACEX_ISOLATED_PROFILE_DIR must be an absolute path (got '{raw_dir}')."
        ));
    }
    let normalized = normalize_lexical(&candidate);
    let canonical_raw = resolve_canonical_or_ancestor(&candidate)?;
    if normalized.parent().is_none() || canonical_raw.parent().is_none() {
        return Err("REFUSED TO START: WORKSPACEX_ISOLATED_PROFILE_DIR cannot be filesystem root.".to_string());
    }

    let norm_candidate = strip_macos_private_prefix(&normalized);
    let canon_candidate = strip_macos_private_prefix(&canonical_raw);

    // Never allow writing inside macOS /Applications or system bundles.
    let apps_dir = PathBuf::from("/Applications");
    if paths_overlap(&norm_candidate, &apps_dir) || paths_overlap(&canon_candidate, &apps_dir) {
        return Err(format!(
            "REFUSED TO START: WORKSPACEX_ISOLATED_PROFILE_DIR ('{}') overlaps /Applications.",
            normalized.display()
        ));
    }

    for home in &candidate_homes {
        let norm_home = strip_macos_private_prefix(&normalize_lexical(home));
        let canon_home = strip_macos_private_prefix(
            &resolve_canonical_or_ancestor(home).unwrap_or_else(|_| normalize_lexical(home)),
        );
        if paths_overlap(&norm_candidate, &norm_home)
            || paths_overlap(&canon_candidate, &norm_home)
            || paths_overlap(&norm_candidate, &canon_home)
            || paths_overlap(&canon_candidate, &canon_home)
        {
            return Err(format!(
                "REFUSED TO START: WORKSPACEX_ISOLATED_PROFILE_DIR ('{}', resolved '{}') falls inside or overlaps real user home ('{}').",
                normalized.display(),
                canonical_raw.display(),
                norm_home.display()
            ));
        }
    }

    let aidt_data_root = normalized.join("aidt");
    let wsx_data_dir = normalized.join("workspacex");
    let profile = IsolatedRuntimeProfile {
        root_dir: normalized.clone(),
        home_dir: normalized.join("home"),
        tmp_dir: normalized.join("tmp"),
        knowledge_db_path: wsx_data_dir.join("knowledge.db"),
        policy_path: wsx_data_dir.join("model-routing.json"),
        wsx_data_dir,
        models_dir: normalized.join("models"),
        aidt_workshops_dir: aidt_data_root.join("workshops"),
        aidt_output_dir: aidt_data_root.join("output"),
        aidt_data_root,
        ollama_models_dir: normalized.join("ollama-models"),
        update_download_dir: normalized.join("downloads"),
        web_hotfix_dir: normalized.join("web-hotfix"),
        webview_dir: normalized.join("webview"),
        xdg_config_dir: normalized.join("xdg-config"),
        xdg_data_dir: normalized.join("xdg-data"),
        xdg_cache_dir: normalized.join("xdg-cache"),
    };
    validate_isolated_profile_subpaths(&profile)?;
    Ok(Some(profile))
}

fn build_web_standalone_env<F>(
    web_port: u16,
    gateway_url: &str,
    aidt_engine_url_for_web: Option<&str>,
    isolated_profile: Option<&IsolatedRuntimeProfile>,
    get_env: F,
) -> Vec<(String, String)>
where
    F: Fn(&str) -> Option<String>,
{
    let mut web_env = vec![
        ("PORT".to_string(), web_port.to_string()),
        ("HOSTNAME".to_string(), "127.0.0.1".to_string()),
        ("NODE_ENV".to_string(), "production".to_string()),
        ("WORKSPACEX_CORE_URL".to_string(), gateway_url.to_string()),
        ("API_INTERNAL_URL".to_string(), format!("{gateway_url}/api")),
        ("NEXT_PUBLIC_API_URL".to_string(), "/api".to_string()),
        ("NEXT_TELEMETRY_DISABLED".to_string(), "1".to_string()),
    ];
    let has_override = |key: &str| get_env(key).is_some_and(|v| !v.trim().is_empty());
    if !has_override("WORKSPACEX_EDITION") {
        web_env.push(("WORKSPACEX_EDITION".to_string(), "local".to_string()));
    }
    if isolated_profile.is_none() && !has_override("WORKSPACEX_CLOUD_URL") {
        web_env.push((
            "WORKSPACEX_CLOUD_URL".to_string(),
            "https://app.workspacex.cn".to_string(),
        ));
    }
    if isolated_profile.is_some() || !has_override("NEXT_PUBLIC_API_WS_URL") {
        web_env.push(("NEXT_PUBLIC_API_WS_URL".to_string(), gateway_url.to_string()));
    }
    if !has_override("NEXT_PUBLIC_ENABLE_AIDT") {
        web_env.push(("NEXT_PUBLIC_ENABLE_AIDT".to_string(), "1".to_string()));
    }
    if !has_override("NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT") {
        web_env.push((
            "NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT".to_string(),
            "1".to_string(),
        ));
    }
    if let Some(aidt_url) = aidt_engine_url_for_web {
        web_env.push(("AIDT_ENGINE_URL".to_string(), aidt_url.to_string()));
    }
    if let Some(iso) = isolated_profile {
        let iso_tmp_str = iso.tmp_dir.to_string_lossy().to_string();
        web_env.push(("HOME".to_string(), iso.home_dir.to_string_lossy().to_string()));
        web_env.push((
            "USERPROFILE".to_string(),
            iso.home_dir.to_string_lossy().to_string(),
        ));
        web_env.push(("TMPDIR".to_string(), iso_tmp_str.clone()));
        web_env.push(("TMP".to_string(), iso_tmp_str.clone()));
        web_env.push(("TEMP".to_string(), iso_tmp_str));
        web_env.push((
            "XDG_CONFIG_HOME".to_string(),
            iso.xdg_config_dir.to_string_lossy().to_string(),
        ));
        web_env.push((
            "XDG_DATA_HOME".to_string(),
            iso.xdg_data_dir.to_string_lossy().to_string(),
        ));
        web_env.push((
            "XDG_CACHE_HOME".to_string(),
            iso.xdg_cache_dir.to_string_lossy().to_string(),
        ));
        web_env.push(("WORKSPACEX_ISOLATED_MODE".to_string(), "1".to_string()));
        web_env.push(("WORKSPACEX_AUTO_START_STACK".to_string(), "0".to_string()));
    }
    web_env
}

fn build_aidt_engine_env(
    aidt_port: u16,
    wsx_data_dir: &Path,
    workshops_dir: &Path,
    output_dir: &Path,
    models_dir: &Path,
    gateway_url: &str,
    isolated_profile: Option<&IsolatedRuntimeProfile>,
    isolated_allowed_ollama_port: Option<u16>,
) -> Vec<(String, String)> {
    let models_dir_str = models_dir.to_string_lossy().to_string();
    let wsx_data_dir_str = wsx_data_dir.to_string_lossy().to_string();
    let mut aidt_env = vec![
        ("AIDT_PORT".to_string(), aidt_port.to_string()),
        ("WORKSPACEX_DATA_DIR".to_string(), wsx_data_dir_str),
        (
            "AIDT_DATA_DIR".to_string(),
            workshops_dir.to_string_lossy().to_string(),
        ),
        (
            "AIDT_OUTPUT_DIR".to_string(),
            output_dir.to_string_lossy().to_string(),
        ),
        ("AIDT_MODELS_DIR".to_string(), models_dir_str.clone()),
        ("WORKSPACEX_MODELS_DIR".to_string(), models_dir_str),
        (
            "AIDT_CORE_GATEWAY_URL".to_string(),
            gateway_url.to_string(),
        ),
        ("WSX_GATEWAY_URL".to_string(), gateway_url.to_string()),
        ("AIDT_EMBEDDED_MODE".to_string(), "1".to_string()),
        ("AIDT_DISABLE_WEB_HOTFIX".to_string(), "1".to_string()),
    ];
    if let Some(iso) = isolated_profile {
        let iso_tmp_str = iso.tmp_dir.to_string_lossy().to_string();
        let valid_ollama_port =
            isolated_allowed_ollama_port.filter(|&p| p != 0 && p != 11434);
        aidt_env.push(("AIDT_ISOLATED_MODE".to_string(), "1".to_string()));
        aidt_env.push(("WORKSPACEX_ISOLATED_MODE".to_string(), "1".to_string()));
        aidt_env.push((
            "AIDT_ISOLATED_ALLOWED_OLLAMA_PORT".to_string(),
            valid_ollama_port
                .map(|p| p.to_string())
                .unwrap_or_default(),
        ));
        if let Some(port) = valid_ollama_port {
            aidt_env.push(("AIDT_ISOLATED_OLLAMA_PORT".to_string(), port.to_string()));
        }
        aidt_env.push(("HOME".to_string(), iso.home_dir.to_string_lossy().to_string()));
        aidt_env.push((
            "USERPROFILE".to_string(),
            iso.home_dir.to_string_lossy().to_string(),
        ));
        aidt_env.push(("TMPDIR".to_string(), iso_tmp_str.clone()));
        aidt_env.push(("TMP".to_string(), iso_tmp_str.clone()));
        aidt_env.push(("TEMP".to_string(), iso_tmp_str));
        aidt_env.push((
            "XDG_CONFIG_HOME".to_string(),
            iso.xdg_config_dir.to_string_lossy().to_string(),
        ));
        aidt_env.push((
            "XDG_DATA_HOME".to_string(),
            iso.xdg_data_dir.to_string_lossy().to_string(),
        ));
        aidt_env.push((
            "XDG_CACHE_HOME".to_string(),
            iso.xdg_cache_dir.to_string_lossy().to_string(),
        ));
        aidt_env.push((
            "OLLAMA_MODELS".to_string(),
            iso.ollama_models_dir.to_string_lossy().to_string(),
        ));
    }
    aidt_env
}

fn build_tauri_context() -> tauri::Context {
    #[cfg(feature = "isolated-preview")]
    {
        tauri::generate_context!("preview-config/tauri.conf.json")
    }
    #[cfg(not(feature = "isolated-preview"))]
    {
        tauri::generate_context!()
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let is_preview_build = cfg!(feature = "isolated-preview");
    let home_env = std::env::var("HOME").ok();
    let userprofile_env = std::env::var("USERPROFILE").ok();
    let user_env = std::env::var("USER").ok();
    let logname_env = std::env::var("LOGNAME").ok();
    let isolated_env = std::env::var("WORKSPACEX_ISOLATED_PROFILE_DIR").ok();
    let isolated_profile = match resolve_isolation_profile_with_homes(
        is_preview_build,
        isolated_env.as_deref(),
        home_env.as_deref(),
        userprofile_env.as_deref(),
        user_env.as_deref(),
        logname_env.as_deref(),
    ) {
        Ok(profile) => profile,
        Err(reason) => {
            eprintln!("[tauri-isolation] {reason}");
            std::process::exit(2);
        }
    };

    let context = build_tauri_context();
    let compiled_identifier = context.config().identifier.clone();
    if is_preview_build && compiled_identifier == "com.workspacex.local" {
        eprintln!(
            "[tauri-isolation] REFUSED TO START: isolated-preview build compiled with production identifier com.workspacex.local"
        );
        std::process::exit(2);
    }

    // Fail-closed check: refuse to start if ANY inherited path, upstream, or program env var
    // escapes the isolated boundary. Checked BEFORE --verify-isolation-only or any I/O.
    if let Some(ref iso) = isolated_profile {
        let collected: Vec<(&str, String)> = ISOLATED_CONFINED_PATH_ENV_VARS
            .iter()
            .filter_map(|key| std::env::var(key).ok().map(|v| (*key, v)))
            .collect();
        let override_refs: Vec<(&str, &str)> = collected
            .iter()
            .map(|(k, v)| (*k, v.as_str()))
            .collect();
        if let Err(reason) = validate_isolated_env_overrides(&iso.root_dir, &override_refs) {
            eprintln!("[tauri-isolation] {reason}");
            std::process::exit(2);
        }
        let upstream_collected: Vec<(&str, String)> = ISOLATED_LOOPBACK_ONLY_UPSTREAM_ENV_VARS
            .iter()
            .filter_map(|key| std::env::var(key).ok().map(|v| (*key, v)))
            .collect();
        let upstream_refs: Vec<(&str, &str)> = upstream_collected
            .iter()
            .map(|(k, v)| (*k, v.as_str()))
            .collect();
        if let Err(reason) = validate_isolated_upstream_overrides(&upstream_refs) {
            eprintln!("[tauri-isolation] {reason}");
            std::process::exit(2);
        }
        let program_collected: Vec<(&str, String)> = ISOLATED_FORBIDDEN_PROGRAM_ENV_VARS
            .iter()
            .filter_map(|key| std::env::var(key).ok().map(|v| (*key, v)))
            .collect();
        let program_refs: Vec<(&str, &str)> = program_collected
            .iter()
            .map(|(k, v)| (*k, v.as_str()))
            .collect();
        let bundle_dir = current_app_bundle_dir();
        if let Err(reason) =
            validate_isolated_program_env_overrides(bundle_dir.as_deref(), &program_refs)
        {
            eprintln!("[tauri-isolation] {reason}");
            std::process::exit(2);
        }
    }

    let verify_isolation_only = std::env::args().any(|a| a == "--verify-isolation-only")
        || std::env::var("WORKSPACEX_VERIFY_ISOLATION_ONLY")
            .ok()
            .is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"));
    if verify_isolation_only {
        let report = serde_json::json!({
            "ok": true,
            "isPreviewBuild": is_preview_build,
            "compiledIdentifier": compiled_identifier,
            "isolatedMode": isolated_profile.is_some(),
            "webviewIncognito": isolated_profile.is_some(),
            "profile": isolated_profile,
        });
        println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
        std::process::exit(0);
    }

    let isolated_allowed_ollama_port =
        parse_isolated_allowed_ollama_port(|k| std::env::var(k).ok());

    if let Some(ref iso) = isolated_profile {
        // Apply strict process-wide isolation env BEFORE starting Tokio, CoreConfig, or child sidecars.
        // Fail closed on ANY symlink, canonical escape, or directory creation error.
        if let Err(reason) = prepare_isolated_profile_dirs(iso) {
            eprintln!("[tauri-isolation] {reason}");
            std::process::exit(2);
        }
        for key in ISOLATED_STRIPPED_NETWORK_ENV_VARS {
            std::env::remove_var(key);
        }
        for key in [
            "WSX_ISOLATED_ALLOWED_OLLAMA_PORT",
            "WORKSPACEX_ISOLATED_ALLOWED_OLLAMA_PORT",
            "AIDT_ISOLATED_ALLOWED_OLLAMA_PORT",
            "AIDT_ISOLATED_OLLAMA_PORT",
        ] {
            std::env::remove_var(key);
        }
        if let Some(port) = isolated_allowed_ollama_port {
            std::env::set_var("WSX_ISOLATED_ALLOWED_OLLAMA_PORT", port.to_string());
        }
        // Explicitly blank WORKSPACEX_API_UPSTREAM and keep OLLAMA_HOST / WORKSPACEX_WEB_UPSTREAM removed.
        std::env::set_var("WORKSPACEX_API_UPSTREAM", "");
        std::env::set_var("WORKSPACEX_AUTO_START_STACK", "0");
        std::env::set_var("HOME", &iso.home_dir);
        std::env::set_var("USERPROFILE", &iso.home_dir);
        std::env::set_var("XDG_CONFIG_HOME", &iso.xdg_config_dir);
        std::env::set_var("XDG_DATA_HOME", &iso.xdg_data_dir);
        std::env::set_var("XDG_CACHE_HOME", &iso.xdg_cache_dir);
        std::env::set_var("TMPDIR", &iso.tmp_dir);
        std::env::set_var("WORKSPACEX_ISOLATED_MODE", "1");
        std::env::set_var("WORKSPACEX_DATA_DIR", &iso.wsx_data_dir);
        std::env::set_var("WORKSPACEX_KNOWLEDGE_DB", &iso.knowledge_db_path);
        std::env::set_var("WORKSPACEX_POLICY_PATH", &iso.policy_path);
        std::env::set_var("WORKSPACEX_MODELS_DIR", &iso.models_dir);
        std::env::set_var("WORKSPACEX_AIDT_DATA_DIR", &iso.aidt_data_root);
        std::env::set_var("WORKSPACEX_UPDATE_DOWNLOAD_DIR", &iso.update_download_dir);
        std::env::set_var("WORKSPACEX_WEB_HOTFIX_DIR", &iso.web_hotfix_dir);
        std::env::set_var("AIDT_DATA_DIR", &iso.aidt_data_root);
        std::env::set_var("AIDT_WORKSHOPS_DIR", &iso.aidt_workshops_dir);
        std::env::set_var("AIDT_OUTPUT_DIR", &iso.aidt_output_dir);
        std::env::set_var("AIDT_MODELS_DIR", &iso.models_dir);
        std::env::set_var("OLLAMA_MODELS", &iso.ollama_models_dir);
    }

    let rt = tokio::runtime::Runtime::new().expect("failed to create tokio runtime");
    let mut config = CoreConfig::from_env();
    // Use a stable preferred loopback port for standard desktop sessions so WebView origin
    // (`http://127.0.0.1:39120`) and its localStorage/session state survive restarts & updates (UB-17).
    if isolated_profile.is_none() && config.bind_port == 0 {
        config.bind_port = 39120;
    }
    if let Some(ref iso) = isolated_profile {
        config.isolated_mode = true;
        config.isolated_allowed_ollama_port = isolated_allowed_ollama_port;
        config.api_upstream.clear();
        config.web_upstream = None;
        if config.validated_isolated_ollama_url().is_err() {
            config.ollama_base_url = None;
        }
        config.cloud_base_url = None;
        config.cloud_api_key = None;
        config.private_ai_base_url = None;
        config.hf_mirror = None;
        config.update_manifest_url.clear();
        config.knowledge_db_path = Some(iso.knowledge_db_path.clone());
        config.models_dir = Some(iso.models_dir.clone());
        config.policy_path = Some(iso.policy_path.clone());
        config.update_download_dir = Some(iso.update_download_dir.clone());
        config.web_hotfix_data_dir = Some(iso.web_hotfix_dir.clone());
    }
    let manifest_url = config.update_manifest_url.clone();

    let is_isolated_mode = isolated_profile.is_some();
    let has_explicit_web_upstream = !is_isolated_mode
        && std::env::var("WORKSPACEX_WEB_UPSTREAM")
            .ok()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);

    // If static_web_dir override is not active and bundled web-standalone is present,
    // reserve a free loopback port P and point gateway web_upstream at it.
    let bundled_web = if config.static_web_dir.is_none() && !has_explicit_web_upstream {
        resolve_web_standalone_dir(is_isolated_mode).and_then(|(dir, node_bin, server_js)| {
            allocate_loopback_port()
                .ok()
                .map(|port| (dir, node_bin, server_js, port))
        })
    } else {
        None
    };

    if let Some((_, _, _, web_port)) = &bundled_web {
        let web_url = format!("http://127.0.0.1:{web_port}");
        if is_isolated_mode && !config.isolated_allowed_upstreams.contains(&web_url) {
            config.isolated_allowed_upstreams.push(web_url.clone());
        }
        config.web_upstream = Some(web_url);
        if std::env::var("WORKSPACEX_STRIP_API_PREFIX").is_err() {
            config.strip_api_prefix = true;
        }
    } else if !has_explicit_web_upstream {
        config.web_upstream = None;
    }

    // Auto-mount bundled/dev AIDT Studio static frontend (v2.2.83 single-source + 351 teaching assets)
    if config.aidt_static_dir.is_none() {
        config.aidt_static_dir = resolve_aidt_studio_dir(is_isolated_mode);
    }
    let aidt_studio_bundled = config
        .aidt_static_dir
        .as_ref()
        .is_some_and(|d| d.join("index.html").is_file());

    // Reserve a loopback port and auto-spawn embedded aidt-engine unless caller supplied WORKSPACEX_AIDT_UPSTREAM
    let bundled_aidt_engine = if config.aidt_upstream.is_none() {
        resolve_aidt_engine_bin(is_isolated_mode).and_then(|bin_path| {
            allocate_loopback_port()
                .ok()
                .map(|port| (bin_path, port))
        })
    } else {
        None
    };
    if let Some((_, aidt_port)) = &bundled_aidt_engine {
        let aidt_url = format!("http://127.0.0.1:{aidt_port}");
        if is_isolated_mode && !config.isolated_allowed_upstreams.contains(&aidt_url) {
            config.isolated_allowed_upstreams.push(aidt_url.clone());
        }
        config.aidt_upstream = Some(aidt_url);
    }
    let aidt_engine_url_for_web = config.aidt_upstream.clone();
    let aidt_static_cwd = config.aidt_static_dir.clone();

    let handle = rt
        .block_on(start_gateway(config))
        .expect("failed to start workspacex-core local gateway");
    let gateway_url = handle.url.clone();
    let updater = handle.updater();

    let spawn_attempted = bundled_aidt_engine.is_some();
    let aidt_process = if let Some((aidt_bin, aidt_port)) = bundled_aidt_engine {
        let _rt_guard = rt.enter();
        let (wsx_data_dir, workshops_dir, output_dir, models_dir) = if let Some(ref iso) = isolated_profile {
            if let Err(reason) = prepare_isolated_profile_dirs(iso) {
                eprintln!("[tauri-isolation] {reason}");
                std::process::exit(2);
            }
            (
                iso.wsx_data_dir.clone(),
                iso.aidt_workshops_dir.clone(),
                iso.aidt_output_dir.clone(),
                iso.models_dir.clone(),
            )
        } else {
            let wsx_data_dir = resolve_workspacex_data_dir();
            let data_root = resolve_aidt_user_data_root();
            let workshops_dir = data_root.join("workshops");
            let output_dir = data_root.join("output");
            let models_dir = resolve_workspacex_models_dir();
            let _ = std::fs::create_dir_all(&wsx_data_dir);
            let _ = std::fs::create_dir_all(&workshops_dir);
            let _ = std::fs::create_dir_all(&output_dir);
            let _ = std::fs::create_dir_all(&models_dir);
            (wsx_data_dir, workshops_dir, output_dir, models_dir)
        };
        let engine_cwd = aidt_static_cwd
            .as_ref()
            .and_then(|d| {
                // If static dir is .../aidt-studio/dist, parent has public/ & dist/
                if d.file_name().and_then(|n| n.to_str()) == Some("dist") {
                    d.parent().map(PathBuf::from)
                } else {
                    Some(d.clone())
                }
            })
            .or_else(|| aidt_bin.parent().map(PathBuf::from));
        let mut aidt_env = build_aidt_engine_env(
            aidt_port,
            &wsx_data_dir,
            &workshops_dir,
            &output_dir,
            &models_dir,
            &gateway_url,
            isolated_profile.as_ref(),
            isolated_allowed_ollama_port,
        );
        if let Some(engine_dir) = aidt_bin.parent() {
            aidt_env.push((
                "AIDT_ENGINE_DIR".to_string(),
                engine_dir.to_string_lossy().to_string(),
            ));
            let pdf_bin = engine_dir.join("runtime").join("aidt-pdf");
            if (is_isolated_mode || std::env::var("AIDT_PDF_BIN").is_err()) && pdf_bin.is_file() {
                aidt_env.push((
                    "AIDT_PDF_BIN".to_string(),
                    pdf_bin.to_string_lossy().to_string(),
                ));
            }
            let forma_name = if cfg!(target_os = "windows") {
                "forma.exe"
            } else {
                "forma"
            };
            let forma_bin = engine_dir.join("runtime").join(forma_name);
            if (is_isolated_mode || std::env::var("AIDT_FORMA_BIN").is_err()) && forma_bin.is_file() {
                aidt_env.push((
                    "AIDT_FORMA_BIN".to_string(),
                    forma_bin.to_string_lossy().to_string(),
                ));
            }
            let sdcpp_dir = engine_dir.join("sdcpp-runtime");
            if (is_isolated_mode || std::env::var("AIDT_SDCPP_RUNTIME").is_err())
                && sdcpp_dir.is_dir()
            {
                aidt_env.push((
                    "AIDT_SDCPP_RUNTIME".to_string(),
                    sdcpp_dir.to_string_lossy().to_string(),
                ));
            }
            let stt_dir = engine_dir.join("stt-runtime");
            if (is_isolated_mode || std::env::var("AIDT_STT_RUNTIME").is_err()) && stt_dir.is_dir()
            {
                aidt_env.push((
                    "AIDT_STT_RUNTIME".to_string(),
                    stt_dir.to_string_lossy().to_string(),
                ));
            }
            let ollama_name = if cfg!(target_os = "windows") {
                "ollama.exe"
            } else {
                "ollama"
            };
            let ollama_bin = engine_dir.join("ollama-runtime").join(ollama_name);
            if (is_isolated_mode || std::env::var("AIDT_OLLAMA_BIN").is_err())
                && ollama_bin.is_file()
            {
                aidt_env.push((
                    "AIDT_OLLAMA_BIN".to_string(),
                    ollama_bin.to_string_lossy().to_string(),
                ));
            }
        }
        let spec = ProcessSpec {
            name: "workspacex-aidt-engine".to_string(),
            program: aidt_bin.to_string_lossy().to_string(),
            args: Vec::new(),
            cwd: engine_cwd,
            env: aidt_env,
            clear_inherited_env: is_isolated_mode,
        };
        match ManagedProcess::spawn_with_policy(&spec, RestartPolicy::default()) {
            Ok(proc) => Some(proc),
            Err(err) => {
                eprintln!("[tauri] failed to start embedded aidt-engine: {err}");
                None
            }
        }
    } else {
        None
    };
    let aidt_engine_running =
        aidt_process.is_some() || (!spawn_attempted && aidt_engine_url_for_web.is_some());

    let web_process = if let Some((web_dir, node_bin, server_js, web_port)) = bundled_web {
        let _rt_guard = rt.enter();
        let web_env = build_web_standalone_env(
            web_port,
            &gateway_url,
            aidt_engine_url_for_web.as_deref(),
            isolated_profile.as_ref(),
            |key| std::env::var(key).ok(),
        );
        let spec = ProcessSpec {
            name: "workspacex-web-standalone".to_string(),
            program: node_bin.to_string_lossy().to_string(),
            args: vec![server_js.to_string_lossy().to_string()],
            cwd: Some(web_dir),
            env: web_env,
            clear_inherited_env: is_isolated_mode,
        };
        match ManagedProcess::spawn_with_policy(&spec, RestartPolicy::default()) {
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

    let stack = if isolated_profile.is_none()
        && std::env::var("WORKSPACEX_AUTO_START_STACK").ok().as_deref() == Some("1")
    {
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

    let isolated_mode = isolated_profile.is_some();
    let isolated_profile_root = isolated_profile
        .as_ref()
        .map(|p| p.root_dir.to_string_lossy().to_string());
    let setup_isolated_webview = isolated_profile.as_ref().map(|p| p.webview_dir.clone());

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
            aidt_process: Mutex::new(aidt_process),
            local_web_bundled,
            aidt_studio_bundled,
            aidt_engine_running,
            isolated_mode,
            tauri_identifier: compiled_identifier,
            isolated_profile_root,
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
            let main_win = if let Some(win) = app.get_webview_window("main") {
                Some(win)
            } else {
                let title = if is_preview_build {
                    "WorkspaceX AIDT 2.2.83 Preview (Isolated)"
                } else {
                    "WorkspaceX"
                };
                let mut builder =
                    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                        .title(title)
                        .inner_size(1360.0, 880.0)
                        .min_inner_size(960.0, 640.0)
                        .center()
                        .resizable(true);
                if let Some(webview_dir) = setup_isolated_webview.clone() {
                    // Use non-persistent ephemeral WebView data store + explicit isolated directory
                    // so preview runs never write cookies/localStorage/cache into host user dirs.
                    builder = builder.incognito(true).data_directory(webview_dir);
                }
                builder.build().ok()
            };
            if std::env::var("WORKSPACEX_STATIC_WEB_DIR").is_ok() {
                if let Some(win) = main_win {
                    if let Ok(parsed) = gateway_url.parse() {
                        let _ = win.navigate(parsed);
                    }
                }
            }
            Ok(())
        })
        .build(context)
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

#[cfg(test)]
mod tests {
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
            None,
            None,
            |_| None,
        )
        .into_iter()
        .collect();
        assert_eq!(
            normal_env_map.get("WORKSPACEX_CLOUD_URL").map(String::as_str),
            Some("https://app.workspacex.cn")
        );

        let override_env_map: std::collections::HashMap<String, String> = build_web_standalone_env(
            3100,
            "http://127.0.0.1:19836",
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
}
