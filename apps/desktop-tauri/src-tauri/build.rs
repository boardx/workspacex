fn main() {
    #[cfg(feature = "isolated-preview")]
    {
        println!("cargo:rerun-if-changed=preview-config/tauri.conf.json");
        tauri_build::try_build(
            tauri_build::Attributes::new().config_path("preview-config/tauri.conf.json"),
        )
        .expect("failed to run tauri-build for isolated-preview");
    }
    #[cfg(not(feature = "isolated-preview"))]
    {
        tauri_build::build();
    }
}
