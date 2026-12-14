use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use serde::{Deserialize, Deserializer, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex_encode(&hasher.finalize())
}

pub fn current_platform_key() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

fn deserialize_notes<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum NotesField {
        Text(String),
        Lines(Vec<String>),
    }

    let opt = Option::<NotesField>::deserialize(deserializer)?;
    Ok(opt.map(|n| match n {
        NotesField::Text(s) => s,
        NotesField::Lines(v) => v.join("\n"),
    }))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlatformAsset {
    pub version: Option<String>,
    pub url: Option<String>,
    pub filename: Option<String>,
    pub sha256: Option<String>,
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlatformsMap {
    pub macos: Option<PlatformAsset>,
    pub windows: Option<PlatformAsset>,
    pub linux: Option<PlatformAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WebBundleAsset {
    pub version: String,
    #[serde(rename = "minAppVersion", alias = "min_app_version")]
    pub min_app_version: Option<String>,
    pub url: String,
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseManifest {
    pub version: String,
    #[serde(rename = "releaseDate", alias = "release_date")]
    pub release_date: Option<String>,
    #[serde(default, deserialize_with = "deserialize_notes")]
    pub notes: Option<String>,
    pub platforms: Option<PlatformsMap>,
    /// AIDT-style top-level platform fallback (used if `platforms` is omitted).
    pub macos: Option<PlatformAsset>,
    pub windows: Option<PlatformAsset>,
    pub linux: Option<PlatformAsset>,
    #[serde(rename = "webBundle", alias = "web_bundle")]
    pub web_bundle: Option<WebBundleAsset>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum UpdateDownloadStatus {
    Idle,
    Downloading,
    Verifying,
    Ready,
    Installing,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UpdateDownloadState {
    pub status: UpdateDownloadStatus,
    pub version: Option<String>,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u64,
    pub file_path: Option<String>,
    pub filename: Option<String>,
    pub sha256: Option<String>,
    pub error: Option<String>,
    pub updated_at: u64,
}

impl Default for UpdateDownloadState {
    fn default() -> Self {
        Self {
            status: UpdateDownloadStatus::Idle,
            version: None,
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            file_path: None,
            filename: None,
            sha256: None,
            error: None,
            updated_at: now_epoch_ms(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub ok: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub download_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filename: Option<String>,
    pub sha256: Option<String>,
    pub size: Option<u64>,
    pub release_date: Option<String>,
    pub notes: Option<String>,
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub web_bundle: Option<WebBundleAsset>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_state: Option<UpdateDownloadState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadUpdateRequest {
    pub url: String,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub filename: Option<String>,
    #[serde(default, alias = "sha256")]
    pub expected_sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct InstallUpdateRequest {
    #[serde(default, alias = "filePath")]
    pub file_path: Option<String>,
    #[serde(default)]
    pub reveal: bool,
    #[serde(default, alias = "dryRun")]
    pub dry_run: bool,
    #[serde(default)]
    pub platform_override: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallUpdateResult {
    pub ok: bool,
    pub auto_install: bool,
    pub dry_run: bool,
    pub platform: String,
    pub file_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_app: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub script_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub script_content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WebHotfixStatus {
    pub active: bool,
    pub active_version: Option<String>,
    pub active_dir: Option<String>,
    pub last_reason: Option<String>,
    pub last_error: Option<String>,
    pub updated_at: u64,
}

impl Default for WebHotfixStatus {
    fn default() -> Self {
        Self {
            active: false,
            active_version: None,
            active_dir: None,
            last_reason: None,
            last_error: None,
            updated_at: now_epoch_ms(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WebHotfixApplyResult {
    pub updated: bool,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_app_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_dir: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let trimmed = v.trim().trim_start_matches('v').trim_start_matches('V');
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

pub fn is_web_hotfix_eligible(app_version: &str, web_version: &str) -> bool {
    let app_clean = app_version.trim().trim_start_matches('v').trim_start_matches('V');
    let web_clean = web_version.trim().trim_start_matches('v').trim_start_matches('V');
    if web_clean.is_empty() {
        return false;
    }
    parse_semver(web_clean) > parse_semver(app_clean)
        || web_clean.starts_with(&format!("{app_clean}-web."))
}

pub fn default_download_dir() -> PathBuf {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(|h| PathBuf::from(h).join("Downloads"))
        .unwrap_or_else(|_| std::env::temp_dir())
}

pub fn default_web_hotfix_data_dir() -> PathBuf {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(|h| PathBuf::from(h).join(".workspacex"))
        .unwrap_or_else(|_| std::env::temp_dir().join("workspacex"))
}

pub fn is_trusted_update_url(raw_url: &str) -> bool {
    let trimmed = raw_url.trim();
    let Ok(parsed) = reqwest::Url::parse(trimmed) else {
        return false;
    };
    let scheme = parsed.scheme();
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let host_lower = host.to_ascii_lowercase();
    if scheme == "http" {
        return host_lower == "127.0.0.1" || host_lower == "localhost" || host_lower == "::1";
    }
    if scheme != "https" {
        return false;
    }
    host_lower == "files.workspacex.cn"
        || host_lower == "workspacex.cn"
        || host_lower.ends_with(".workspacex.cn")
        || host_lower == "github.com"
        || host_lower == "objects.githubusercontent.com"
        || host_lower == "release-assets.githubusercontent.com"
}

fn sanitize_installer_filename(raw: Option<&str>, url: &str) -> String {
    let candidate = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            url.split('?')
                .next()
                .unwrap_or(url)
                .rsplit('/')
                .next()
                .unwrap_or("WorkspaceX-Update")
                .to_string()
        });
    let cleaned = candidate
        .replace(['/', '\\', ':'], "-")
        .replace("..", "-")
        .trim_matches('.')
        .trim()
        .to_string();
    if cleaned.is_empty() {
        "WorkspaceX-Update".to_string()
    } else {
        cleaned
    }
}

pub async fn check_for_update(
    client: &reqwest::Client,
    manifest_url: &str,
    current_version: &str,
) -> UpdateCheckResult {
    let sep = if manifest_url.contains('?') { '&' } else { '?' };
    let cache_busted_url = format!("{manifest_url}{sep}t={}", now_epoch_ms());
    let resp = match client
        .get(&cache_busted_url)
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .timeout(Duration::from_secs(6))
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
                filename: None,
                sha256: None,
                size: None,
                release_date: None,
                notes: None,
                error: Some(format!("HTTP {}", r.status())),
                web_bundle: None,
                download_state: None,
            };
        }
        Err(err) => {
            return UpdateCheckResult {
                ok: false,
                current_version: current_version.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                filename: None,
                sha256: None,
                size: None,
                release_date: None,
                notes: None,
                error: Some(err.to_string()),
                web_bundle: None,
                download_state: None,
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
                filename: None,
                sha256: None,
                size: None,
                release_date: None,
                notes: None,
                error: Some(format!("invalid manifest json: {err}")),
                web_bundle: None,
                download_state: None,
            };
        }
    };

    let platform_asset = manifest
        .platforms
        .as_ref()
        .and_then(|p| {
            if cfg!(target_os = "macos") {
                p.macos.as_ref()
            } else if cfg!(target_os = "windows") {
                p.windows.as_ref()
            } else {
                p.linux.as_ref().or(p.macos.as_ref()).or(p.windows.as_ref())
            }
        })
        .or_else(|| {
            if cfg!(target_os = "macos") {
                manifest.macos.as_ref()
            } else if cfg!(target_os = "windows") {
                manifest.windows.as_ref()
            } else {
                manifest
                    .linux
                    .as_ref()
                    .or(manifest.macos.as_ref())
                    .or(manifest.windows.as_ref())
            }
        });

    let latest_version = platform_asset
        .and_then(|a| a.version.clone())
        .unwrap_or_else(|| manifest.version.clone());

    let download_url = platform_asset.and_then(|a| a.url.clone());
    let filename = platform_asset
        .and_then(|a| a.filename.clone())
        .or_else(|| {
            download_url
                .as_deref()
                .map(|u| sanitize_installer_filename(None, u))
        });

    UpdateCheckResult {
        ok: true,
        current_version: current_version.to_string(),
        latest_version: Some(latest_version.clone()),
        update_available: is_newer_version(current_version, &latest_version),
        download_url,
        filename,
        sha256: platform_asset.and_then(|a| a.sha256.clone()),
        size: platform_asset.and_then(|a| a.size),
        release_date: manifest.release_date,
        notes: manifest.notes,
        error: None,
        web_bundle: manifest.web_bundle,
        download_state: None,
    }
}

fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

pub fn generate_macos_update_script(
    dmg_path: &str,
    target_app: &str,
    target_dir: &str,
) -> String {
    format!(
        r#"#!/bin/sh
trap '' HUP TERM INT
set -u
DMG={dmg}
TARGET_APP={target_app}
TARGET_DIR={target_dir}
MNT="/tmp/workspacex-upd-mnt-$$"
NEW_APP="$TARGET_DIR/.WorkspaceX.app.new.$$"
BACKUP_APP="$TARGET_DIR/.WorkspaceX.app.old.$$"
LOG="/tmp/workspacex-auto-update.log"

log() {{ printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$1" >> "$LOG"; }}
fallback_open() {{
  log "Fallback: opening DMG manually"
  hdiutil detach "$MNT" -force >/dev/null 2>&1 || true
  rmdir "$MNT" >/dev/null 2>&1 || true
  open "$DMG" >/dev/null 2>&1 || true
  rm -f "$0"
  exit 1
}}

log "=== Start WorkspaceX 1-click macOS self-update (detached PID=$$) ==="
log "DMG=$DMG TARGET_APP=$TARGET_APP"
sleep 0.5

mkdir -p "$MNT"
if ! hdiutil attach "$DMG" -nobrowse -readonly -noverify -mountpoint "$MNT" >> "$LOG" 2>&1; then
  log "hdiutil attach failed"
  fallback_open
fi

SRC_APP="$MNT/WorkspaceX.app"
if [ ! -d "$SRC_APP" ]; then
  SRC_APP=$(find "$MNT" -maxdepth 2 -name "*.app" -type d | head -n 1)
fi
if [ -z "$SRC_APP" ] || [ ! -d "$SRC_APP" ]; then
  log "No .app found inside DMG"
  fallback_open
fi

if [ -w "$TARGET_DIR" ]; then
  log "Staging new app with ditto BEFORE quitting old app..."
  rm -rf "$NEW_APP" "$BACKUP_APP"
  if ! ditto "$SRC_APP" "$NEW_APP" >> "$LOG" 2>&1; then
    log "ditto failed"
    rm -rf "$NEW_APP"
    fallback_open
  fi
  xattr -cr "$NEW_APP" >/dev/null 2>&1 || true
  codesign --force --deep --sign - "$NEW_APP" >/dev/null 2>&1 || true

  log "Quitting running WorkspaceX.app gracefully..."
  osascript -e 'tell application "WorkspaceX" to quit' >/dev/null 2>&1 || true
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if ! pgrep -f "WorkspaceX.app/Contents/MacOS/" >/dev/null 2>&1; then
      break
    fi
    sleep 0.4
  done
  pkill -f "WorkspaceX.app/Contents/MacOS/" >/dev/null 2>&1 || true
  pkill -f "workspacex-desktop-tauri" >/dev/null 2>&1 || true
  pkill -f "workspacex-core" >/dev/null 2>&1 || true
  sleep 0.5

  log "Swapping $TARGET_APP atomically..."
  if [ -d "$TARGET_APP" ]; then
    mv "$TARGET_APP" "$BACKUP_APP" >> "$LOG" 2>&1 || {{ rm -rf "$NEW_APP"; fallback_open; }}
  fi
  if mv "$NEW_APP" "$TARGET_APP" >> "$LOG" 2>&1; then
    rm -rf "$BACKUP_APP" >/dev/null 2>&1 || true
  else
    log "Atomic swap failed, restoring backup"
    [ -d "$BACKUP_APP" ] && mv "$BACKUP_APP" "$TARGET_APP" >/dev/null 2>&1 || true
    rm -rf "$NEW_APP"
    fallback_open
  fi
else
  log "Target dir not writable; quitting old app and requesting admin authorization..."
  osascript -e 'tell application "WorkspaceX" to quit' >/dev/null 2>&1 || true
  sleep 1
  pkill -f "WorkspaceX.app/Contents/MacOS/" >/dev/null 2>&1 || true
  pkill -f "workspacex-desktop-tauri" >/dev/null 2>&1 || true
  pkill -f "workspacex-core" >/dev/null 2>&1 || true
  ADMIN_CMD="rm -rf '$NEW_APP' '$BACKUP_APP' && ditto '$SRC_APP' '$NEW_APP' && xattr -cr '$NEW_APP' && ( codesign --force --deep --sign - '$NEW_APP' || true ) && ( [ ! -d '$TARGET_APP' ] || mv '$TARGET_APP' '$BACKUP_APP' ) && mv '$NEW_APP' '$TARGET_APP' && rm -rf '$BACKUP_APP'"
  if ! osascript -e "do shell script \"$ADMIN_CMD\" with administrator privileges" >> "$LOG" 2>&1; then
    log "Admin install cancelled or failed"
    fallback_open
  fi
fi

log "Detaching DMG..."
hdiutil detach "$MNT" -force >> "$LOG" 2>&1 || true
rmdir "$MNT" >/dev/null 2>&1 || true

log "Relaunching updated $TARGET_APP..."
sleep 0.5
open -n "$TARGET_APP" >> "$LOG" 2>&1 || open "$TARGET_APP" >> "$LOG" 2>&1 || true
log "=== Self-update complete! ==="
rm -f "$0"
"#,
        dmg = sh_quote(dmg_path),
        target_app = sh_quote(target_app),
        target_dir = sh_quote(target_dir),
    )
}

pub fn generate_windows_update_script(installer_path: &str, target_exe: &str) -> String {
    format!(
        "@echo off\r\n\
setlocal\r\n\
set \"INSTALLER={installer}\"\r\n\
set \"TARGET_EXE={target_exe}\"\r\n\
set \"LOG=%TEMP%\\workspacex-auto-update.log\"\r\n\
echo [%DATE% %TIME%] Start WorkspaceX Windows silent self-update >> \"%LOG%\"\r\n\
timeout /t 2 /nobreak >nul\r\n\
taskkill /IM workspacex-desktop-tauri.exe /F >nul 2>&1\r\n\
taskkill /IM WorkspaceX.exe /F >nul 2>&1\r\n\
taskkill /IM workspacex-core.exe /F >nul 2>&1\r\n\
timeout /t 1 /nobreak >nul\r\n\
\"%INSTALLER%\" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS /FORCECLOSEAPPLICATIONS /SP-\r\n\
echo [%DATE% %TIME%] Installer exit code: %ERRORLEVEL% >> \"%LOG%\"\r\n\
timeout /t 1 /nobreak >nul\r\n\
if not \"%TARGET_EXE%\"==\"\" if exist \"%TARGET_EXE%\" (\r\n\
  start \"\" \"%TARGET_EXE%\"\r\n\
) else if exist \"%LOCALAPPDATA%\\Programs\\WorkspaceX\\WorkspaceX.exe\" (\r\n\
  start \"\" \"%LOCALAPPDATA%\\Programs\\WorkspaceX\\WorkspaceX.exe\"\r\n\
) else if exist \"%ProgramFiles%\\WorkspaceX\\WorkspaceX.exe\" (\r\n\
  start \"\" \"%ProgramFiles%\\WorkspaceX\\WorkspaceX.exe\"\r\n\
)\r\n\
echo [%DATE% %TIME%] Relaunched WorkspaceX >> \"%LOG%\"\r\n\
del /f /q \"%~f0\" >nul 2>&1\r\n",
        installer = installer_path,
        target_exe = target_exe,
    )
}

fn detect_macos_target_app() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors() {
            if anc.extension().and_then(|e| e.to_str()) == Some("app") {
                return anc.to_path_buf();
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let user_app = PathBuf::from(home).join("Applications/WorkspaceX.app");
        if user_app.is_dir() {
            return user_app;
        }
    }
    PathBuf::from("/Applications/WorkspaceX.app")
}

fn detect_windows_target_exe() -> String {
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(4) {
            for name in ["WorkspaceX.exe", "workspacex-desktop-tauri.exe"] {
                let cand = anc.join(name);
                if cand.is_file() {
                    return cand.to_string_lossy().to_string();
                }
            }
        }
    }
    String::new()
}

pub fn active_web_dist_dir(data_dir: &Path, app_version: &str) -> Option<PathBuf> {
    let dir = data_dir.join("web-dist");
    if !dir.join("index.html").is_file() {
        return None;
    }
    let ver = std::fs::read_to_string(dir.join(".version")).ok()?;
    let ver = ver.trim();
    if is_web_hotfix_eligible(app_version, ver) {
        Some(dir)
    } else {
        None
    }
}

pub async fn check_and_apply_web_hotfix(
    client: &reqwest::Client,
    manifest_url: &str,
    current_app_version: &str,
    data_dir: &Path,
) -> WebHotfixApplyResult {
    let sep = if manifest_url.contains('?') { '&' } else { '?' };
    let url_with_ts = format!("{manifest_url}{sep}t={}", now_epoch_ms());

    let resp = match client
        .get(&url_with_ts)
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        _ => {
            return WebHotfixApplyResult {
                updated: false,
                reason: "manifest_unreachable".to_string(),
                web_version: None,
                min_app_version: None,
                active_dir: None,
                sha256: None,
            };
        }
    };

    let manifest: ReleaseManifest = match resp.json().await {
        Ok(m) => m,
        Err(_) => {
            return WebHotfixApplyResult {
                updated: false,
                reason: "manifest_invalid".to_string(),
                web_version: None,
                min_app_version: None,
                active_dir: None,
                sha256: None,
            };
        }
    };

    let Some(wb) = manifest.web_bundle else {
        return WebHotfixApplyResult {
            updated: false,
            reason: "no_web_bundle".to_string(),
            web_version: None,
            min_app_version: None,
            active_dir: None,
            sha256: None,
        };
    };

    let web_ver = wb.version.trim();
    let web_url = wb.url.trim();
    let min_app = wb
        .min_app_version
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(current_app_version);

    if web_ver.is_empty() || web_url.is_empty() {
        return WebHotfixApplyResult {
            updated: false,
            reason: "incomplete_web_bundle".to_string(),
            web_version: None,
            min_app_version: Some(min_app.to_string()),
            active_dir: None,
            sha256: None,
        };
    }

    if parse_semver(current_app_version) < parse_semver(min_app) {
        return WebHotfixApplyResult {
            updated: false,
            reason: "requires_full_installer".to_string(),
            web_version: Some(web_ver.to_string()),
            min_app_version: Some(min_app.to_string()),
            active_dir: None,
            sha256: None,
        };
    }

    if !is_web_hotfix_eligible(current_app_version, web_ver) {
        return WebHotfixApplyResult {
            updated: false,
            reason: "already_bundled".to_string(),
            web_version: Some(web_ver.to_string()),
            min_app_version: Some(min_app.to_string()),
            active_dir: None,
            sha256: None,
        };
    }

    let target_dir = data_dir.join("web-dist");
    let current_hot = std::fs::read_to_string(target_dir.join(".version")).unwrap_or_default();
    if current_hot.trim() == web_ver && target_dir.join("index.html").is_file() {
        return WebHotfixApplyResult {
            updated: false,
            reason: "already_synced".to_string(),
            web_version: Some(web_ver.to_string()),
            min_app_version: Some(min_app.to_string()),
            active_dir: Some(target_dir.to_string_lossy().to_string()),
            sha256: None,
        };
    }

    let bytes = match client
        .get(web_url)
        .timeout(Duration::from_secs(30))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => match r.bytes().await {
            Ok(b) if !b.is_empty() => b,
            _ => {
                return WebHotfixApplyResult {
                    updated: false,
                    reason: "download_read_failed".to_string(),
                    web_version: Some(web_ver.to_string()),
                    min_app_version: Some(min_app.to_string()),
                    active_dir: None,
                    sha256: None,
                };
            }
        },
        _ => {
            return WebHotfixApplyResult {
                updated: false,
                reason: "download_failed".to_string(),
                web_version: Some(web_ver.to_string()),
                min_app_version: Some(min_app.to_string()),
                active_dir: None,
                sha256: None,
            };
        }
    };

    let computed_sha = sha256_hex(&bytes);
    if let Some(expected) = wb
        .sha256
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if !computed_sha.eq_ignore_ascii_case(expected) {
            return WebHotfixApplyResult {
                updated: false,
                reason: "sha256_mismatch".to_string(),
                web_version: Some(web_ver.to_string()),
                min_app_version: Some(min_app.to_string()),
                active_dir: None,
                sha256: Some(computed_sha),
            };
        }
    }

    let _ = std::fs::create_dir_all(data_dir);
    let archive_path = data_dir.join("web-dist-staging.tar.gz");
    let staging_dir = data_dir.join("web-dist-staging");
    let backup_dir = data_dir.join("web-dist-backup");

    let _ = std::fs::remove_dir_all(&staging_dir);
    if std::fs::create_dir_all(&staging_dir).is_err() || std::fs::write(&archive_path, &bytes).is_err() {
        let _ = std::fs::remove_file(&archive_path);
        let _ = std::fs::remove_dir_all(&staging_dir);
        return WebHotfixApplyResult {
            updated: false,
            reason: "io_write_failed".to_string(),
            web_version: Some(web_ver.to_string()),
            min_app_version: Some(min_app.to_string()),
            active_dir: None,
            sha256: Some(computed_sha),
        };
    }

    let extract_status = tokio::process::Command::new("tar")
        .arg("-xzf")
        .arg(&archive_path)
        .arg("-C")
        .arg(&staging_dir)
        .status()
        .await;
    let _ = std::fs::remove_file(&archive_path);

    if !matches!(extract_status, Ok(s) if s.success()) || !staging_dir.join("index.html").is_file() {
        let _ = std::fs::remove_dir_all(&staging_dir);
        return WebHotfixApplyResult {
            updated: false,
            reason: "extract_failed".to_string(),
            web_version: Some(web_ver.to_string()),
            min_app_version: Some(min_app.to_string()),
            active_dir: None,
            sha256: Some(computed_sha),
        };
    }

    if std::fs::write(staging_dir.join(".version"), web_ver).is_err() {
        let _ = std::fs::remove_dir_all(&staging_dir);
        return WebHotfixApplyResult {
            updated: false,
            reason: "version_write_failed".to_string(),
            web_version: Some(web_ver.to_string()),
            min_app_version: Some(min_app.to_string()),
            active_dir: None,
            sha256: Some(computed_sha),
        };
    }

    // Atomic directory swap with rollback on failure.
    let _ = std::fs::remove_dir_all(&backup_dir);
    let had_existing = target_dir.exists();
    if had_existing {
        if std::fs::rename(&target_dir, &backup_dir).is_err() {
            let _ = std::fs::remove_dir_all(&staging_dir);
            return WebHotfixApplyResult {
                updated: false,
                reason: "backup_failed".to_string(),
                web_version: Some(web_ver.to_string()),
                min_app_version: Some(min_app.to_string()),
                active_dir: None,
                sha256: Some(computed_sha),
            };
        }
    }

    if std::fs::rename(&staging_dir, &target_dir).is_err() {
        if had_existing {
            let _ = std::fs::rename(&backup_dir, &target_dir);
        }
        let _ = std::fs::remove_dir_all(&staging_dir);
        return WebHotfixApplyResult {
            updated: false,
            reason: "swap_failed".to_string(),
            web_version: Some(web_ver.to_string()),
            min_app_version: Some(min_app.to_string()),
            active_dir: None,
            sha256: Some(computed_sha),
        };
    }

    if had_existing {
        let _ = std::fs::remove_dir_all(&backup_dir);
    }

    WebHotfixApplyResult {
        updated: true,
        reason: "updated".to_string(),
        web_version: Some(web_ver.to_string()),
        min_app_version: Some(min_app.to_string()),
        active_dir: Some(target_dir.to_string_lossy().to_string()),
        sha256: Some(computed_sha),
    }
}

#[derive(Debug, Clone)]
pub struct UpdateManager {
    download_state: Arc<Mutex<UpdateDownloadState>>,
    web_hotfix_state: Arc<Mutex<WebHotfixStatus>>,
    active_task: Arc<Mutex<Option<tokio::task::JoinHandle<()>>>>,
    active_part_path: Arc<Mutex<Option<PathBuf>>>,
    download_dir: PathBuf,
    web_hotfix_dir: PathBuf,
}

impl UpdateManager {
    pub fn new(download_dir: Option<PathBuf>, web_hotfix_dir: Option<PathBuf>) -> Self {
        Self {
            download_state: Arc::new(Mutex::new(UpdateDownloadState::default())),
            web_hotfix_state: Arc::new(Mutex::new(WebHotfixStatus::default())),
            active_task: Arc::new(Mutex::new(None)),
            active_part_path: Arc::new(Mutex::new(None)),
            download_dir: download_dir.unwrap_or_else(default_download_dir),
            web_hotfix_dir: web_hotfix_dir.unwrap_or_else(default_web_hotfix_data_dir),
        }
    }

    pub fn cancel_download(&self) -> UpdateDownloadState {
        if let Ok(mut guard) = self.active_task.lock() {
            if let Some(handle) = guard.take() {
                handle.abort();
            }
        }
        if let Ok(mut guard) = self.active_part_path.lock() {
            if let Some(part) = guard.take() {
                let _ = std::fs::remove_file(part);
            }
        }
        let idle = UpdateDownloadState::default();
        self.set_download_state(idle.clone());
        idle
    }

    pub fn download_state(&self) -> UpdateDownloadState {
        self.download_state
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    fn set_download_state(&self, mut next: UpdateDownloadState) {
        next.updated_at = now_epoch_ms();
        if let Ok(mut g) = self.download_state.lock() {
            *g = next;
        }
    }

    pub fn web_hotfix_status(&self, app_version: &str) -> WebHotfixStatus {
        let active_dir = active_web_dist_dir(&self.web_hotfix_dir, app_version);
        let active_version = active_dir.as_ref().and_then(|d| {
            std::fs::read_to_string(d.join(".version"))
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });
        let mut status = self
            .web_hotfix_state
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        status.active = active_dir.is_some();
        status.active_version = active_version;
        status.active_dir = active_dir.map(|d| d.to_string_lossy().to_string());
        status
    }

    pub fn start_download(
        &self,
        client: reqwest::Client,
        req: DownloadUpdateRequest,
    ) -> Result<UpdateDownloadState, String> {
        let raw_url = req.url.trim().to_string();
        if !is_trusted_update_url(&raw_url) {
            return Err(
                "untrusted download url: must be https://files.workspacex.cn, github.com, or loopback"
                    .to_string(),
            );
        }

        let current = self.download_state();
        let active_running = self
            .active_task
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|h| !h.is_finished()))
            .unwrap_or(false);
        let is_fresh = now_epoch_ms().saturating_sub(current.updated_at) < 120_000;
        if active_running
            && is_fresh
            && matches!(
                current.status,
                UpdateDownloadStatus::Downloading | UpdateDownloadStatus::Verifying
            )
        {
            return Ok(current);
        }

        let filename = sanitize_installer_filename(req.filename.as_deref(), &raw_url);

        let _ = std::fs::create_dir_all(&self.download_dir);
        let final_path = self.download_dir.join(&filename);
        let part_path = self.download_dir.join(format!("{filename}.part"));
        let version = req.version.clone();
        let expected_sha256 = req
            .expected_sha256
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_ascii_lowercase());

        // Reuse already-downloaded installer on disk when expected SHA-256 matches.
        if let Some(expected) = expected_sha256.as_deref() {
            if final_path.is_file() {
                if let Ok(existing_bytes) = std::fs::read(&final_path) {
                    if !existing_bytes.is_empty() && sha256_hex(&existing_bytes) == expected {
                        let size = existing_bytes.len() as u64;
                        let ready = UpdateDownloadState {
                            status: UpdateDownloadStatus::Ready,
                            version,
                            downloaded_bytes: size,
                            total_bytes: size,
                            percent: 100,
                            file_path: Some(final_path.to_string_lossy().to_string()),
                            filename: Some(filename),
                            sha256: Some(expected.to_string()),
                            error: None,
                            updated_at: now_epoch_ms(),
                        };
                        self.set_download_state(ready.clone());
                        return Ok(ready);
                    }
                }
            }
        }

        let initial = UpdateDownloadState {
            status: UpdateDownloadStatus::Downloading,
            version: version.clone(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            file_path: Some(final_path.to_string_lossy().to_string()),
            filename: Some(filename.clone()),
            sha256: None,
            error: None,
            updated_at: now_epoch_ms(),
        };
        self.set_download_state(initial.clone());
        if let Ok(mut guard) = self.active_part_path.lock() {
            *guard = Some(part_path.clone());
        }

        let manager = self.clone();
        let handle = tokio::spawn(async move {
            let resp = match client.get(&raw_url).send().await {
                Ok(r) if r.status().is_success() => r,
                Ok(r) => {
                    manager.set_download_state(UpdateDownloadState {
                        status: UpdateDownloadStatus::Error,
                        version,
                        downloaded_bytes: 0,
                        total_bytes: 0,
                        percent: 0,
                        file_path: None,
                        filename: Some(filename),
                        sha256: None,
                        error: Some(format!("download failed with HTTP {}", r.status())),
                        updated_at: now_epoch_ms(),
                    });
                    return;
                }
                Err(e) => {
                    manager.set_download_state(UpdateDownloadState {
                        status: UpdateDownloadStatus::Error,
                        version,
                        downloaded_bytes: 0,
                        total_bytes: 0,
                        percent: 0,
                        file_path: None,
                        filename: Some(filename),
                        sha256: None,
                        error: Some(format!("network error: {e}")),
                        updated_at: now_epoch_ms(),
                    });
                    return;
                }
            };

            let total = resp.content_length().unwrap_or(0);
            let mut file = match tokio::fs::File::create(&part_path).await {
                Ok(f) => f,
                Err(e) => {
                    manager.set_download_state(UpdateDownloadState {
                        status: UpdateDownloadStatus::Error,
                        version,
                        downloaded_bytes: 0,
                        total_bytes: total,
                        percent: 0,
                        file_path: None,
                        filename: Some(filename),
                        sha256: None,
                        error: Some(format!("failed to create part file: {e}")),
                        updated_at: now_epoch_ms(),
                    });
                    return;
                }
            };

            let mut stream = resp.bytes_stream();
            let mut hasher = Sha256::new();
            let mut downloaded: u64 = 0;
            let mut last_update = Instant::now();

            while let Some(chunk_res) = stream.next().await {
                match chunk_res {
                    Ok(chunk) => {
                        if let Err(e) = file.write_all(&chunk).await {
                            let _ = tokio::fs::remove_file(&part_path).await;
                            manager.set_download_state(UpdateDownloadState {
                                status: UpdateDownloadStatus::Error,
                                version,
                                downloaded_bytes: downloaded,
                                total_bytes: total,
                                percent: 0,
                                file_path: None,
                                filename: Some(filename),
                                sha256: None,
                                error: Some(format!("disk write error: {e}")),
                                updated_at: now_epoch_ms(),
                            });
                            return;
                        }
                        hasher.update(&chunk);
                        downloaded += chunk.len() as u64;

                        if last_update.elapsed() >= Duration::from_millis(250) {
                            let pct = if total > 0 {
                                ((downloaded * 100) / total).min(99)
                            } else {
                                0
                            };
                            manager.set_download_state(UpdateDownloadState {
                                status: UpdateDownloadStatus::Downloading,
                                version: version.clone(),
                                downloaded_bytes: downloaded,
                                total_bytes: total,
                                percent: pct,
                                file_path: Some(final_path.to_string_lossy().to_string()),
                                filename: Some(filename.clone()),
                                sha256: None,
                                error: None,
                                updated_at: now_epoch_ms(),
                            });
                            last_update = Instant::now();
                        }
                    }
                    Err(e) => {
                        let _ = tokio::fs::remove_file(&part_path).await;
                        manager.set_download_state(UpdateDownloadState {
                            status: UpdateDownloadStatus::Error,
                            version,
                            downloaded_bytes: downloaded,
                            total_bytes: total,
                            percent: 0,
                            file_path: None,
                            filename: Some(filename),
                            sha256: None,
                            error: Some(format!("download stream interrupted: {e}")),
                            updated_at: now_epoch_ms(),
                        });
                        return;
                    }
                }
            }

            if let Err(e) = file.flush().await {
                let _ = tokio::fs::remove_file(&part_path).await;
                manager.set_download_state(UpdateDownloadState {
                    status: UpdateDownloadStatus::Error,
                    version,
                    downloaded_bytes: downloaded,
                    total_bytes: total,
                    percent: 0,
                    file_path: None,
                    filename: Some(filename),
                    sha256: None,
                    error: Some(format!("flush error: {e}")),
                    updated_at: now_epoch_ms(),
                });
                return;
            }
            drop(file);

            if downloaded == 0 || (total > 0 && downloaded < total) {
                let _ = tokio::fs::remove_file(&part_path).await;
                manager.set_download_state(UpdateDownloadState {
                    status: UpdateDownloadStatus::Error,
                    version,
                    downloaded_bytes: downloaded,
                    total_bytes: total,
                    percent: 0,
                    file_path: None,
                    filename: Some(filename),
                    sha256: None,
                    error: Some(if downloaded == 0 {
                        "empty installer download".to_string()
                    } else {
                        "incomplete installer download".to_string()
                    }),
                    updated_at: now_epoch_ms(),
                });
                return;
            }

            manager.set_download_state(UpdateDownloadState {
                status: UpdateDownloadStatus::Verifying,
                version: version.clone(),
                downloaded_bytes: downloaded,
                total_bytes: total.max(downloaded),
                percent: 99,
                file_path: Some(final_path.to_string_lossy().to_string()),
                filename: Some(filename.clone()),
                sha256: None,
                error: None,
                updated_at: now_epoch_ms(),
            });

            let computed_sha256 = hex_encode(&hasher.finalize());
            if let Some(expected) = expected_sha256 {
                if computed_sha256 != expected {
                    let _ = tokio::fs::remove_file(&part_path).await;
                    manager.set_download_state(UpdateDownloadState {
                        status: UpdateDownloadStatus::Error,
                        version,
                        downloaded_bytes: downloaded,
                        total_bytes: total.max(downloaded),
                        percent: 0,
                        file_path: None,
                        filename: Some(filename),
                        sha256: None,
                        error: Some(format!(
                            "sha256 mismatch: expected {expected}, got {computed_sha256}"
                        )),
                        updated_at: now_epoch_ms(),
                    });
                    return;
                }
            }

            let _ = tokio::fs::remove_file(&final_path).await;
            if let Err(e) = tokio::fs::rename(&part_path, &final_path).await {
                let _ = tokio::fs::remove_file(&part_path).await;
                manager.set_download_state(UpdateDownloadState {
                    status: UpdateDownloadStatus::Error,
                    version,
                    downloaded_bytes: downloaded,
                    total_bytes: total.max(downloaded),
                    percent: 0,
                    file_path: None,
                    filename: Some(filename),
                    sha256: None,
                    error: Some(format!("failed to finalize installer file: {e}")),
                    updated_at: now_epoch_ms(),
                });
                return;
            }

            manager.set_download_state(UpdateDownloadState {
                status: UpdateDownloadStatus::Ready,
                version,
                downloaded_bytes: downloaded,
                total_bytes: total.max(downloaded),
                percent: 100,
                file_path: Some(final_path.to_string_lossy().to_string()),
                filename: Some(filename),
                sha256: Some(computed_sha256),
                error: None,
                updated_at: now_epoch_ms(),
            });
            if let Ok(mut guard) = manager.active_part_path.lock() {
                *guard = None;
            }
        });

        if let Ok(mut guard) = self.active_task.lock() {
            if let Some(prev) = guard.replace(handle) {
                prev.abort();
            }
        }

        Ok(initial)
    }

    pub fn install_update(&self, req: InstallUpdateRequest) -> Result<InstallUpdateResult, String> {
        let state = self.download_state();
        let file_path = req
            .file_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .or(state.file_path.clone())
            .unwrap_or_default();

        if file_path.is_empty() || !Path::new(&file_path).is_file() {
            return Err("downloaded installer file not found".to_string());
        }

        let platform = req
            .platform_override
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| current_platform_key().to_string());

        let pid = std::process::id();

        if platform == "macos" {
            if req.reveal && !req.dry_run {
                #[cfg(target_os = "macos")]
                {
                    std::process::Command::new("open")
                        .arg("-R")
                        .arg(&file_path)
                        .spawn()
                        .map_err(|e| format!("failed to reveal installer: {e}"))?;
                }
                return Ok(InstallUpdateResult {
                    ok: true,
                    auto_install: false,
                    dry_run: false,
                    platform,
                    file_path,
                    target_app: None,
                    script_path: None,
                    script_content: None,
                    error: None,
                });
            }

            let target_app = detect_macos_target_app();
            let target_app_str = target_app.to_string_lossy().to_string();
            let target_dir_str = target_app
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| "/Applications".to_string());
            let script = generate_macos_update_script(&file_path, &target_app_str, &target_dir_str);
            let script_path = std::env::temp_dir().join(format!(
                "workspacex-auto-update-{pid}-{}.sh",
                now_epoch_ms()
            ));
            let script_path_str = script_path.to_string_lossy().to_string();

            if req.dry_run {
                return Ok(InstallUpdateResult {
                    ok: true,
                    auto_install: true,
                    dry_run: true,
                    platform,
                    file_path,
                    target_app: Some(target_app_str),
                    script_path: Some(script_path_str),
                    script_content: Some(script),
                    error: None,
                });
            }

            std::fs::write(&script_path, &script)
                .map_err(|e| format!("failed to write macOS update script: {e}"))?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(
                    &script_path,
                    std::fs::Permissions::from_mode(0o700),
                );
            }

            let mut next_state = state;
            next_state.status = UpdateDownloadStatus::Installing;
            self.set_download_state(next_state);

            // Double-fork + setsid via macOS built-in perl AND process_group(0) so the updater
            // is completely detached in its own session (reparented to PID 1) and survives app quit.
            let mut cmd = std::process::Command::new("/usr/bin/perl");
            cmd.args([
                "-MPOSIX=setsid",
                "-e",
                "my $p = fork(); exit 0 if $p; setsid(); my $p2 = fork(); exit 0 if $p2; open STDIN, '<', '/dev/null'; open STDOUT, '>', '/dev/null'; open STDERR, '>', '/dev/null'; exec @ARGV;",
                "/bin/sh",
                &script_path_str,
            ])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
            #[cfg(unix)]
            {
                use std::os::unix::process::CommandExt;
                cmd.process_group(0);
            }
            cmd.spawn()
                .map_err(|e| format!("failed to spawn detached macOS updater: {e}"))?;

            return Ok(InstallUpdateResult {
                ok: true,
                auto_install: true,
                dry_run: false,
                platform,
                file_path,
                target_app: Some(target_app_str),
                script_path: Some(script_path_str),
                script_content: None,
                error: None,
            });
        }

        if platform == "windows" {
            if req.reveal && !req.dry_run {
                #[cfg(target_os = "windows")]
                {
                    let _ = std::process::Command::new("explorer")
                        .arg(format!("/select,{file_path}"))
                        .spawn();
                }
                return Ok(InstallUpdateResult {
                    ok: true,
                    auto_install: false,
                    dry_run: false,
                    platform,
                    file_path,
                    target_app: None,
                    script_path: None,
                    script_content: None,
                    error: None,
                });
            }

            let target_exe = detect_windows_target_exe();
            let bat_script = generate_windows_update_script(&file_path, &target_exe);
            let bat_path = std::env::temp_dir().join(format!(
                "workspacex-auto-update-{pid}-{}.cmd",
                now_epoch_ms()
            ));
            let bat_path_str = bat_path.to_string_lossy().to_string();

            if req.dry_run {
                return Ok(InstallUpdateResult {
                    ok: true,
                    auto_install: true,
                    dry_run: true,
                    platform,
                    file_path,
                    target_app: if target_exe.is_empty() {
                        None
                    } else {
                        Some(target_exe)
                    },
                    script_path: Some(bat_path_str),
                    script_content: Some(bat_script),
                    error: None,
                });
            }

            std::fs::write(&bat_path, &bat_script)
                .map_err(|e| format!("failed to write Windows update script: {e}"))?;

            let mut next_state = state;
            next_state.status = UpdateDownloadStatus::Installing;
            self.set_download_state(next_state);

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                const DETACHED_PROCESS: u32 = 0x0000_0008;
                const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                std::process::Command::new("cmd.exe")
                    .args(["/C", &bat_path_str])
                    .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW)
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .spawn()
                    .map_err(|e| format!("failed to spawn detached Windows updater: {e}"))?;
            }

            return Ok(InstallUpdateResult {
                ok: true,
                auto_install: true,
                dry_run: false,
                platform,
                file_path,
                target_app: if target_exe.is_empty() {
                    None
                } else {
                    Some(target_exe)
                },
                script_path: Some(bat_path_str),
                script_content: None,
                error: None,
            });
        }

        Err(format!("auto-install is not supported on platform: {platform}"))
    }

    pub async fn apply_web_hotfix(
        &self,
        client: &reqwest::Client,
        manifest_url: &str,
        current_app_version: &str,
    ) -> WebHotfixApplyResult {
        let res = check_and_apply_web_hotfix(
            client,
            manifest_url,
            current_app_version,
            &self.web_hotfix_dir,
        )
        .await;

        if let Ok(mut g) = self.web_hotfix_state.lock() {
            g.last_reason = Some(res.reason.clone());
            g.last_error = if res.updated || res.reason == "already_synced" || res.reason == "already_bundled" || res.reason == "no_web_bundle" {
                None
            } else {
                Some(res.reason.clone())
            };
            g.updated_at = now_epoch_ms();
            if res.updated {
                g.active = true;
                g.active_version = res.web_version.clone();
                g.active_dir = res.active_dir.clone();
            }
        }
        res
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

    #[test]
    fn evaluates_web_hotfix_eligibility() {
        assert!(is_web_hotfix_eligible("0.3.17", "0.3.17-web.2026121401"));
        assert!(is_web_hotfix_eligible("0.3.17", "0.3.18"));
        assert!(!is_web_hotfix_eligible("0.3.17", "0.3.17"));
        assert!(!is_web_hotfix_eligible("0.3.17", "0.3.16-web.1"));
    }

    #[test]
    fn generates_macos_and_windows_scripts() {
        let mac = generate_macos_update_script(
            "/tmp/WorkspaceX-0.4.0.dmg",
            "/Applications/WorkspaceX.app",
            "/Applications",
        );
        assert!(mac.contains("hdiutil attach"));
        assert!(mac.contains("ditto \"$SRC_APP\" \"$NEW_APP\""));
        assert!(mac.contains("mv \"$TARGET_APP\" \"$BACKUP_APP\""));
        assert!(mac.contains("open -n \"$TARGET_APP\""));

        let win = generate_windows_update_script(
            "C:\\Users\\test\\Downloads\\WorkspaceX-Setup-0.4.0.exe",
            "C:\\Program Files\\WorkspaceX\\WorkspaceX.exe",
        );
        assert!(win.contains("/VERYSILENT /SUPPRESSMSGBOXES /NORESTART"));
        assert!(win.contains("taskkill /IM WorkspaceX.exe /F"));
        assert!(win.contains("del /f /q \"%~f0\""));
    }
}
