use std::time::Duration;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
struct PlatformAsset {
    version: Option<String>,
    url: Option<String>,
    sha256: Option<String>,
    size: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
struct PlatformsMap {
    macos: Option<PlatformAsset>,
    windows: Option<PlatformAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct ReleaseManifest {
    version: String,
    #[serde(rename = "releaseDate")]
    release_date: Option<String>,
    notes: Option<String>,
    platforms: Option<PlatformsMap>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub ok: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub size: Option<u64>,
    pub release_date: Option<String>,
    pub notes: Option<String>,
    pub error: Option<String>,
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let trimmed = v.trim().trim_start_matches('v');
    let core = trimmed.split('-').next().unwrap_or(trimmed);
    let mut parts = core.split('.');
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    parse_semver(candidate) > parse_semver(current)
}

pub async fn check_for_update(
    client: &reqwest::Client,
    manifest_url: &str,
    current_version: &str,
) -> UpdateCheckResult {
    let resp = match client
        .get(manifest_url)
        .timeout(Duration::from_secs(5))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            return UpdateCheckResult {
                ok: false,
                current_version: current_version.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                sha256: None,
                size: None,
                release_date: None,
                notes: None,
                error: Some(format!("HTTP {}", r.status())),
            };
        }
        Err(err) => {
            return UpdateCheckResult {
                ok: false,
                current_version: current_version.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                sha256: None,
                size: None,
                release_date: None,
                notes: None,
                error: Some(err.to_string()),
            };
        }
    };

    let manifest: ReleaseManifest = match resp.json().await {
        Ok(m) => m,
        Err(err) => {
            return UpdateCheckResult {
                ok: false,
                current_version: current_version.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                sha256: None,
                size: None,
                release_date: None,
                notes: None,
                error: Some(format!("invalid manifest json: {err}")),
            };
        }
    };

    let platform_asset = manifest.platforms.as_ref().and_then(|p| {
        if cfg!(target_os = "macos") {
            p.macos.as_ref()
        } else if cfg!(target_os = "windows") {
            p.windows.as_ref()
        } else {
            p.macos.as_ref().or(p.windows.as_ref())
        }
    });

    let latest_version = platform_asset
        .and_then(|a| a.version.clone())
        .unwrap_or_else(|| manifest.version.clone());

    UpdateCheckResult {
        ok: true,
        current_version: current_version.to_string(),
        latest_version: Some(latest_version.clone()),
        update_available: is_newer_version(current_version, &latest_version),
        download_url: platform_asset.and_then(|a| a.url.clone()),
        sha256: platform_asset.and_then(|a| a.sha256.clone()),
        size: platform_asset.and_then(|a| a.size),
        release_date: manifest.release_date,
        notes: manifest.notes,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_correctly() {
        assert!(is_newer_version("0.3.14", "0.3.15"));
        assert!(is_newer_version("0.3.14", "v0.4.0"));
        assert!(!is_newer_version("0.3.14", "0.3.14"));
        assert!(!is_newer_version("0.3.14", "0.3.13"));
    }
}
