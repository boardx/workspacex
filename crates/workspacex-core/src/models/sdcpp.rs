use super::normalize_sha256_hex;
use reqwest::Client;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub(super) fn is_executable(path: &Path) -> bool {
    let Ok(meta) = path.metadata() else {
        return false;
    };
    if !meta.is_file() || meta.len() == 0 {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 == 0 {
            return false;
        }
    }
    true
}

pub(super) struct Release {
    pub url: String,
    api_url: Option<String>,
    sha256: Option<String>,
}

impl Release {
    pub fn custom(url: &str) -> Self {
        Self {
            url: url.to_owned(),
            api_url: None,
            sha256: None,
        }
    }

    pub fn official(url: &str, asset: &Value) -> Result<Self, String> {
        let digest = asset["digest"]
            .as_str()
            .and_then(|d| d.strip_prefix("sha256:"))
            .and_then(normalize_sha256_hex)
            .ok_or("missing or invalid sd-cli release SHA-256")?;
        Ok(Self {
            url: url.to_owned(),
            api_url: asset["url"].as_str().map(str::to_owned),
            sha256: Some(digest),
        })
    }

    pub async fn download(&self, client: &Client) -> Result<bytes::Bytes, String> {
        // Both URLs identify the same release asset. Never fall back to an unofficial mirror.
        let mut result = self.fetch(client, &self.url).await;
        if result.is_err() {
            if let Some(url) = &self.api_url {
                result = self.fetch(client, url).await;
            }
        }
        result
    }

    async fn fetch(&self, client: &Client, url: &str) -> Result<bytes::Bytes, String> {
        let response = client
            .get(url)
            .header("Accept", "application/octet-stream")
            .timeout(Duration::from_secs(600))
            .send()
            .await
            .map_err(|e| format!("failed to download sd-cli: {}", e.without_url()))?;
        if response.status() != reqwest::StatusCode::OK {
            return Err(format!(
                "sd-cli download failed with HTTP {}",
                response.status()
            ));
        }
        let bytes = response
            .bytes()
            .await
            .map_err(|e| format!("failed to read sd-cli: {}", e.without_url()))?;
        self.verify(&bytes)?;
        Ok(bytes)
    }

    fn verify(&self, bytes: &[u8]) -> Result<(), String> {
        if let Some(expected) = &self.sha256 {
            if !bytes.starts_with(b"PK\x03\x04") {
                return Err("expected a ZIP archive for sd-cli".into());
            }
            if format!("{:x}", Sha256::digest(bytes)) != *expected {
                return Err("sd-cli release SHA-256 mismatch".into());
            }
        } else if matches!(
            bytes.iter().find(|b| !b.is_ascii_whitespace()),
            None | Some(&b'<')
        ) {
            // Custom URLs support a standalone executable as well as ZIPs.
            return Err("invalid sd-cli download".into());
        }
        Ok(())
    }
}

fn find_extracted_sd_cli_recursive(dir: &Path, bin_names: &[&str]) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(found) = find_extracted_sd_cli_recursive(&path, bin_names) {
                return Some(found);
            }
        } else if path.is_file() {
            if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
                if bin_names.iter().any(|b| b.eq_ignore_ascii_case(fname)) {
                    return Some(path);
                }
            }
        }
    }
    None
}

pub(super) fn install(runtime_dir: &Path, target_bin: &Path, bytes: &[u8]) -> Result<(), String> {
    // Publish the executable last. Readers must never discover a partial download.
    let stage = runtime_dir.join(format!(".sd-cli-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&stage).map_err(|e| format!("failed to stage sd-cli: {e}"))?;
    let result = install_staged(runtime_dir, target_bin, &stage, bytes);
    let _ = fs::remove_dir_all(&stage);
    result
}

fn install_staged(
    runtime_dir: &Path,
    target_bin: &Path,
    stage: &Path,
    bytes: &[u8],
) -> Result<(), String> {
    let binary = if bytes.starts_with(b"PK\x03\x04") {
        let tmp_zip = stage.join("release.zip");
        let extract_dir = stage.join("extracted");
        fs::write(&tmp_zip, bytes).map_err(|e| format!("failed to write sd-cli zip: {e}"))?;
        super::validate_zip_archive_entries(&tmp_zip)
            .map_err(|e| format!("sd-cli zip archive validation failed: {e}"))?;
        fs::create_dir(&extract_dir)
            .map_err(|e| format!("failed to create extraction directory: {e}"))?;

        #[cfg(not(target_os = "windows"))]
        {
            let status = std::process::Command::new("unzip")
                .args(["-oq"])
                .arg(&tmp_zip)
                .arg("-d")
                .arg(&extract_dir)
                .status()
                .map_err(|e| format!("failed to invoke unzip for sd-cli archive: {e}"))?;
            if !status.success() {
                return Err("unzip failed while extracting sd-cli archive".to_string());
            }
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let status = std::process::Command::new("tar.exe")
                .args(["-xf"])
                .arg(&tmp_zip)
                .arg("-C")
                .arg(&extract_dir)
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("failed to invoke tar.exe for sd-cli archive: {e}"))?;
            if !status.success() {
                return Err("tar.exe failed while extracting sd-cli archive".to_string());
            }
        }

        let bin_names: &[&str] = if cfg!(windows) {
            &["sd-cli.exe", "sd.exe"]
        } else {
            &["sd-cli", "sd"]
        };
        let bin = find_extracted_sd_cli_recursive(&extract_dir, bin_names)
            .ok_or("extracted archive did not contain sd-cli binary")?;
        let parent = bin.parent().ok_or("invalid sd-cli path")?;
        let entries =
            fs::read_dir(parent).map_err(|e| format!("failed to read sd-cli archive: {e}"))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("failed to inspect sd-cli library: {e}"))?;
            let name = entry.file_name();
            let lower = name.to_string_lossy().to_ascii_lowercase();
            if lower.ends_with(".dylib")
                || lower.ends_with(".dll")
                || lower.ends_with(".so")
                || lower.contains(".so.")
            {
                fs::rename(entry.path(), runtime_dir.join(name))
                    .map_err(|e| format!("failed to install sd-cli library {lower}: {e}"))?;
            }
        }
        bin
    } else {
        let bin = stage.join("sd-cli");
        fs::write(&bin, bytes).map_err(|e| format!("failed to write sd-cli binary: {e}"))?;
        bin
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&binary, fs::Permissions::from_mode(0o755))
            .map_err(|e| format!("failed to set sd-cli permissions: {e}"))?;
    }
    if !is_executable(&binary) {
        return Err("sd-cli is empty or not executable".into());
    }
    fs::rename(&binary, target_bin).map_err(|e| format!("failed to install sd-cli executable: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sdcpp_release_checks_archive_and_digest_before_install() {
        let bytes = b"PK\x03\x04example";
        let info = json!({ "digest": format!("sha256:{:x}", Sha256::digest(bytes)) });
        let release = Release::official("https://example.invalid/sd.zip", &info).unwrap();
        assert!(release.verify(bytes).is_ok());
        assert!(release.verify(b"PK\x03\x04truncated").is_err());
        assert!(release.verify(b"<html>error</html>").is_err());
        assert!(Release::official("", &json!({})).is_err());
        assert!(Release::custom("").verify(b"  <html>").is_err());
    }
}
