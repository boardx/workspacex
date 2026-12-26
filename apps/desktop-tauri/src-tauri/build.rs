const APP_COMMANDS: &[&str] = &[
    "get_desktop_info",
    "open_in_browser",
    "wechat_login_code",
    "check_for_update",
    "get_update_status",
    "download_update",
    "cancel_update",
    "install_update",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(APP_COMMANDS);
    #[cfg(feature = "isolated-preview")]
    {
        println!("cargo:rerun-if-changed=preview-config/tauri.conf.json");
        tauri_build::try_build(
            tauri_build::Attributes::new()
                .config_path("preview-config/tauri.conf.json")
                .app_manifest(manifest),
        )
        .expect("failed to run tauri-build for isolated-preview");
    }
    #[cfg(not(feature = "isolated-preview"))]
    {
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
            .expect("failed to run tauri-build");
    }
}
