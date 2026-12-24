use super::normalize_sha256_hex;
use bytes::{Bytes, BytesMut};
use futures_util::{stream, StreamExt, TryStreamExt};
use reqwest::{header, Client, StatusCode};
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
    size: Option<usize>,
}

impl Release {
    pub fn custom(url: &str) -> Self {
        Self {
            url: url.to_owned(),
            api_url: None,
            sha256: None,
            size: None,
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
            size: asset["size"].as_u64().and_then(|n| n.try_into().ok()),
        })
    }

    pub async fn download(&self, client: &Client) -> Result<Bytes, String> {
        // A single uninterrupted connection to a release host can stall for minutes.
        // Resolve the redirect once, then retry only incomplete ranges of that same file.
        tokio::time::timeout(Duration::from_secs(1200), self.download_verified(client))
            .await
            .map_err(|_| "sd-cli download timed out".to_owned())?
    }

    async fn download_verified(&self, client: &Client) -> Result<Bytes, String> {
        let mut result = self.fetch(client, &self.url).await;
        if result.is_err() {
            if let Some(url) = &self.api_url {
                result = self.fetch(client, url).await;
            }
        }
        let bytes = result?;
        self.verify(&bytes)?;
        Ok(bytes)
    }

    async fn fetch(&self, client: &Client, url: &str) -> Result<Bytes, String> {
        const PART: usize = 1024 * 1024;
        let size = self.size.filter(|size| *size > PART);
        let (resolved, first) = fetch_part(client, url, 0, PART, size).await?;
        let Some(total) = size.filter(|total| first.len() < *total) else {
            return Ok(first);
        };
        let mut result = BytesMut::with_capacity(total.min(64 * 1024 * 1024));
        result.extend_from_slice(&first);
        let starts = (first.len()..total).step_by(PART);
        let resolved = &resolved;
        let mut parts = stream::iter(starts)
            .map(|start| async move {
                let end = (start + PART).min(total);
                let mut attempt = 0;
                loop {
                    match fetch_part(client, resolved, start, end, Some(total)).await {
                        Ok((_, bytes)) => return Ok(bytes),
                        Err(err) if attempt >= 3 => return Err(err),
                        Err(_) => {
                            tokio::time::sleep(Duration::from_millis(250 << attempt)).await;
                            attempt += 1;
                        }
                    }
                }
            })
            .buffered(6);
        while let Some(part) = parts.try_next().await? {
            result.extend_from_slice(&part);
        }
        Ok(result.freeze())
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

async fn fetch_part(
    client: &Client,
    url: &str,
    start: usize,
    end: usize,
    total: Option<usize>,
) -> Result<(String, Bytes), String> {
    let mut request = client
        .get(url)
        .header(header::ACCEPT, "application/octet-stream");
    if total.is_some() {
        request = request.header(header::RANGE, format!("bytes={start}-{}", end - 1));
    }
    let response = request
        .timeout(Duration::from_secs(if total.is_some() { 65 } else { 600 }))
        .send()
        .await
        .map_err(|e| format!("failed to download sd-cli: {}", e.without_url()))?;
    let expected = match response.status() {
        StatusCode::OK if start == 0 => total,
        StatusCode::PARTIAL_CONTENT if total.is_some() => {
            let range = response
                .headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(super::parse_content_range)
                .ok_or("invalid sd-cli Content-Range")?;
            if range.start != start as u64
                || range.end != (end - 1) as u64
                || range.total != total.map(|n| n as u64)
            {
                return Err("unexpected sd-cli byte range".into());
            }
            Some(end - start)
        }
        status => return Err(format!("sd-cli download failed with HTTP {status}")),
    };
    let resolved = response.url().to_string();
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("failed to read sd-cli: {}", e.without_url()))?;
    if expected.is_some_and(|size| size != bytes.len()) {
        return Err("incomplete sd-cli download".into());
    }
    Ok((resolved, bytes))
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

    #[tokio::test]
    async fn sdcpp_retries_an_invalid_range_and_verifies_the_final_release() {
        use axum::{http::HeaderMap, response::Redirect, routing::get, Router};
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;

        let mut archive = vec![7; 2 * 1024 * 1024 + 13];
        archive[..4].copy_from_slice(b"PK\x03\x04");
        archive[1024 * 1024..].fill(42);
        let archive = Bytes::from(archive);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/release", listener.local_addr().unwrap());
        let asset = json!({
            "size": archive.len(),
            "digest": format!("sha256:{:x}", Sha256::digest(&archive)),
        });
        let release = Release::official(&url, &asset).unwrap();
        let calls = Arc::new(AtomicUsize::new(0));
        let requests = calls.clone();
        let data = archive.clone();
        let app = Router::new()
            .route("/release", get(|| async { Redirect::temporary("/asset") }))
            .route(
                "/asset",
                get(move |headers: HeaderMap| {
                    let data = data.clone();
                    let requests = requests.clone();
                    async move {
                        let range = headers[header::RANGE].to_str().unwrap();
                        let (start, end) = range
                            .strip_prefix("bytes=")
                            .unwrap()
                            .split_once('-')
                            .unwrap();
                        let start = start.parse::<usize>().unwrap();
                        let end = end.parse::<usize>().unwrap();
                        let wrong =
                            start == 1024 * 1024 && requests.fetch_add(1, Ordering::Relaxed) == 0;
                        let content_range = if wrong {
                            format!("bytes 0-1048575/{}", data.len())
                        } else {
                            format!("bytes {start}-{end}/{}", data.len())
                        };
                        (
                            StatusCode::PARTIAL_CONTENT,
                            [(header::CONTENT_RANGE, content_range)],
                            data.slice(start..=end),
                        )
                    }
                }),
            );
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let result = release.download(&Client::new()).await.unwrap();
        task.abort();
        assert_eq!(calls.load(Ordering::Relaxed), 2);
        assert!(archive == result);
    }
}
