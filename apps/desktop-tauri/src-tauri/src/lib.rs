use serde::Serialize;
use std::sync::Mutex;
use tauri::{Manager, State};
use tauri_plugin_opener::OpenerExt;
use workspacex_core::{start_gateway, CoreConfig, GatewayHandle};

struct AppCoreState {
    gateway_url: String,
    _handle: Mutex<Option<GatewayHandle>>,
}

#[derive(Serialize)]
struct DesktopBridgeInfo {
    version: String,
    engine: String,
    gateway_url: String,
    supports_desktop: bool,
    supports_browser: bool,
}

#[tauri::command]
fn get_desktop_info(state: State<'_, AppCoreState>) -> DesktopBridgeInfo {
    DesktopBridgeInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        engine: "tauri2+workspacex-core-rust".to_string(),
        gateway_url: state.gateway_url.clone(),
        supports_desktop: true,
        supports_browser: true,
    }
}

#[tauri::command]
fn open_in_browser(app: tauri::AppHandle, state: State<'_, AppCoreState>) -> Result<String, String> {
    app.opener()
        .open_url(&state.gateway_url, None::<&str>)
        .map_err(|e| format!("failed to open browser: {e}"))?;
    Ok(state.gateway_url.clone())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let rt = tokio::runtime::Runtime::new().expect("failed to create tokio runtime");
    let config = CoreConfig::from_env();
    let handle = rt
        .block_on(start_gateway(config))
        .expect("failed to start workspacex-core local gateway");
    let gateway_url = handle.url.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppCoreState {
            gateway_url: gateway_url.clone(),
            _handle: Mutex::new(Some(handle)),
        })
        .invoke_handler(tauri::generate_handler![get_desktop_info, open_in_browser])
        .setup(move |app| {
            // If an explicit live web upstream or static SPA is configured, navigate the main window directly.
            if std::env::var("WORKSPACEX_STATIC_WEB_DIR").is_ok()
                || std::env::var("WORKSPACEX_WEB_UPSTREAM").is_ok()
            {
                if let Some(win) = app.get_webview_window("main") {
                    if let Ok(parsed) = gateway_url.parse() {
                        let _ = win.navigate(parsed);
                    }
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running WorkspaceX Tauri application");
}
