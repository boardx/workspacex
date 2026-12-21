//! Finder-launched apps do not inherit the user's shell PATH.
use crate::models::{download_file_resumable_hardened, DownloadFileOptions, ModelPullProgress};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

// Immutable universal archive from the Ollama release. The digest is pinned here,
// never supplied by the download response or by the model catalog.
const ARCHIVE_URL: &str =
    "https://github.com/ollama/ollama/releases/download/v0.40.25/ollama-darwin.tgz";
const ARCHIVE_SHA256: &str = "156f23311c9c6fe4c103f9f8dcbb9333856993d670991ab77205cfe23eadd988";
const ARCHIVE_BYTES: u64 = 195_338_844;
const MANAGED_PATH: &str = ".workspacex/runtime/ollama";

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
}

fn complete_runtime(dir: &Path) -> bool {
    dir.join("ollama").is_file()
        && (dir.join("llama-server").is_file() || dir.join("lib/ollama/llama-server").is_file())
}

// Some Apple Silicon installations ship only Ollama's MLX runner. It can serve
// a tensor model, but cannot load the GGUF supplied by the model mirror.
fn has_mlx_model(models: &Path) -> bool {
    let Some((model, tag)) = crate::models::RECOMMENDED_LOCAL_MODEL.split_once(':') else {
        return false;
    };
    let manifest = models
        .join("manifests/registry.ollama.ai/library")
        .join(model)
        .join(tag);
    let Some(meta) = std::fs::read(manifest)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
    else {
        return false;
    };
    meta["layers"][0]["mediaType"] == "application/vnd.ollama.image.tensor"
}

fn mlx_runner(dir: &Path) -> bool {
    dir.join("ollama").is_file()
        && ["mlx_metal_v4", "mlx_metal_v3"].iter().any(|variant| {
            ["libmlx.dylib", "libmlxc.dylib", "mlx.metallib"]
                .iter()
                .all(|file| dir.join(variant).join(file).is_file())
        })
}

fn portable_candidates(home: &Path, allow_mlx: bool) -> Vec<String> {
    [
        home.join(MANAGED_PATH),
        home.join("Library/Application Support/WorkspaceX/local-aidt/ollama"),
        PathBuf::from("/Applications/AIDT.app/Contents/Resources/ollama-runtime"),
    ]
    .into_iter()
    // An incomplete legacy bundle can serve /api/tags but fails every /api/chat.
    .filter(|dir| complete_runtime(dir) || (allow_mlx && mlx_runner(dir)))
    .map(|dir| dir.join("ollama").to_string_lossy().into_owned())
    .collect()
}

pub(super) fn candidates() -> Vec<String> {
    let Some(home) = home_dir() else {
        return Vec::new();
    };
    let mut bins = vec![
        home.join("Applications/Ollama.app/Contents/Resources/ollama")
            .to_string_lossy()
            .into_owned(),
        home.join(".local/bin/ollama")
            .to_string_lossy()
            .into_owned(),
    ];
    let allow_mlx = cfg!(target_arch = "aarch64")
        && crate::models::resolve_ollama_models_root().is_some_and(|root| has_mlx_model(&root));
    bins.extend(portable_candidates(&home, allow_mlx));
    bins
}

/// Only a model download can provision a missing engine. Opening a conversation,
/// cold startup and the model status probe must all remain offline.
pub(crate) async fn prepare_for_pull(
    client: &reqwest::Client,
    base: &str,
    model_id: &str,
    pulls: &Arc<Mutex<HashMap<String, ModelPullProgress>>>,
) -> Result<(), String> {
    let _guard = super::OLLAMA_BOOTSTRAP_LOCK.lock().await;
    match super::ensure_ollama_running_silent(client, base, 40).await {
        Ok(_) => return Ok(()),
        Err(code)
            if code == "OLLAMA_NOT_INSTALLED" && super::ollama_chat::is_default_daemon(base) => {}
        Err(code) => return Err(code),
    }
    let dest = home_dir()
        .ok_or("OLLAMA_INSTALL_DIR_FAILED")?
        .join(MANAGED_PATH);
    let root = dest.parent().ok_or("OLLAMA_INSTALL_DIR_FAILED")?;
    std::fs::create_dir_all(root).map_err(|_| "OLLAMA_INSTALL_DIR_FAILED")?;
    let archive = root.join(format!("ollama-{ARCHIVE_SHA256}.tgz"));
    let options = DownloadFileOptions {
        expected_sha256: Some(ARCHIVE_SHA256.into()),
        required_bytes: Some(ARCHIVE_BYTES),
        expected_size_bytes: Some(ARCHIVE_BYTES),
        require_trusted_sha256: true,
        allowed_root_dir: Some(root.to_owned()),
        ..Default::default()
    };
    download_file_resumable_hardened(
        client,
        ARCHIVE_URL,
        &archive,
        "Ollama",
        model_id,
        0,
        ARCHIVE_BYTES,
        pulls,
        &options,
    )
    .await
    .map_err(|e| e.code)?;

    tokio::task::spawn_blocking(move || install_archive(&archive, &dest))
        .await
        .map_err(|_| "OLLAMA_AUTO_EXTRACT_FAILED")??;
    super::ensure_ollama_running_silent(client, base, 40)
        .await
        .map(|_| ())
}

fn install_archive(archive: &Path, dest: &Path) -> Result<(), &'static str> {
    let staging = dest.with_file_name(format!("ollama-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&staging).map_err(|_| "OLLAMA_INSTALL_DIR_FAILED")?;
    let extracted = std::process::Command::new("/usr/bin/tar")
        .arg("-xzf")
        .arg(archive)
        .arg("-C")
        .arg(&staging)
        .status()
        .is_ok_and(|s| s.success());
    if !extracted || !complete_runtime(&staging) || std::fs::rename(&staging, dest).is_err() {
        let _ = std::fs::remove_dir_all(staging);
        return Err("OLLAMA_AUTO_EXTRACT_FAILED");
    }
    let _ = std::fs::remove_file(archive);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mlx_only_can_serve_an_installed_tensor_model_but_not_gguf() {
        let home = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let dir = home.join("Library/Application Support/WorkspaceX/local-aidt/ollama");
        let bin = dir.join("ollama").to_string_lossy().into_owned();
        std::fs::create_dir_all(dir.join("mlx_metal_v4")).unwrap();
        for file in [
            "ollama",
            "mlx_metal_v4/libmlx.dylib",
            "mlx_metal_v4/libmlxc.dylib",
            "mlx_metal_v4/mlx.metallib",
        ] {
            std::fs::write(dir.join(file), b"stub").unwrap();
        }
        let manifest = home.join("manifests/registry.ollama.ai/library/qwen3.5/4b");
        std::fs::create_dir_all(manifest.parent().unwrap()).unwrap();
        for (kind, expected) in [("model", false), ("tensor", true)] {
            let meta = serde_json::json!({"layers":[{"mediaType":format!("application/vnd.ollama.image.{kind}")}]});
            std::fs::write(&manifest, meta.to_string()).unwrap();
            assert_eq!(
                portable_candidates(&home, has_mlx_model(&home)).contains(&bin),
                expected
            );
        }
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn installer_publishes_only_complete_archives_without_overwriting_existing_files() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let src = root.join("source");
        let dest = root.join("dest");
        let archive = root.join("engine.tgz");
        std::fs::create_dir_all(&src).unwrap();
        let pack = || {
            assert!(std::process::Command::new("/usr/bin/tar")
                .arg("-czf")
                .arg(&archive)
                .arg("-C")
                .arg(&src)
                .arg(".")
                .status()
                .unwrap()
                .success())
        };
        std::fs::write(src.join("ollama"), b"stub").unwrap();
        pack();
        assert!(install_archive(&archive, &dest).is_err());
        assert!(!dest.exists());
        std::fs::write(src.join("llama-server"), b"server").unwrap();
        pack();
        install_archive(&archive, &dest).unwrap();
        assert!(complete_runtime(&dest));
        assert!(!archive.exists());
        pack();
        assert!(install_archive(&archive, &dest).is_err());
        assert!(complete_runtime(&dest));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn portable_runtime_needs_the_inference_server() {
        let home = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let dir = home.join("Library/Application Support/WorkspaceX/local-aidt/ollama");
        let path = dir.join("ollama");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path, b"stub").unwrap();
        let bin = path.to_string_lossy().into_owned();
        assert!(!portable_candidates(&home, false).contains(&bin));
        std::fs::write(dir.join("llama-server"), b"stub").unwrap();
        assert!(portable_candidates(&home, false).contains(&bin));
        std::fs::remove_dir_all(home).unwrap();
    }
}
