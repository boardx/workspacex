use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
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

pub fn current_arch_key() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "x86_64") {
        "x64"
    } else {
        std::env::consts::ARCH
    }
}

fn normalize_arch_token(raw: &str) -> Option<&'static str> {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower == "universal" || lower == "universal2" || lower == "all" {
        return Some("universal");
    }
    if lower == "arm64" || lower == "aarch64" {
        return Some("arm64");
    }
    if lower == "x64" || lower == "x86_64" || lower == "amd64" || lower == "win64" {
        return Some("x64");
    }
    None
}

fn is_valid_sha256_hex(raw: Option<&str>) -> bool {
    raw.map(str::trim)
        .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
}

fn has_delimited_token(hay: &str, token: &str) -> bool {
    let bytes = hay.as_bytes();
    let tlen = token.len();
    let mut start = 0;
    while let Some(pos) = hay[start..].find(token) {
        let abs = start + pos;
        let left_ok = abs == 0 || !bytes[abs - 1].is_ascii_alphanumeric();
        let right = abs + tlen;
        let right_ok = right == bytes.len() || !bytes[right].is_ascii_alphanumeric();
        if left_ok && right_ok {
            return true;
        }
        start = abs + 1;
    }
    false
}

fn contains_unsupported_arch_token(hay: &str) -> bool {
    const BAD_TOKENS: &[&str] = &[
        "ia32", "i386", "i686", "x86", "armv7", "arm32", "mips", "mips64", "riscv", "riscv64",
        "ppc", "ppc64", "s390", "s390x",
    ];
    BAD_TOKENS.iter().any(|tok| has_delimited_token(hay, tok))
}

fn is_valid_installer_ext(os: &str, name_or_path: &str) -> bool {
    let clean = name_or_path
        .split('?')
        .next()
        .unwrap_or("")
        .split('#')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    match os {
        "macos" => clean.ends_with(".dmg") || clean.ends_with(".pkg"),
        "windows" => clean.ends_with(".exe") || clean.ends_with(".msi"),
        _ => false,
    }
}

fn extract_url_basename(raw_url: &str) -> String {
    let without_query = raw_url
        .split('?')
        .next()
        .unwrap_or("")
        .split('#')
        .next()
        .unwrap_or("");
    without_query
        .rsplit('/')
        .next()
        .unwrap_or("")
        .trim()
        .to_string()
}

fn validate_platform_asset(
    asset: &PlatformAsset,
    norm_os: &str,
    norm_arch: &str,
    matched_via_exact_key: bool,
) -> Result<(), String> {
    if norm_os != "macos" && norm_os != "windows" {
        return Err(format!(
            "当前平台/架构 ({norm_os}-{norm_arch}) 暂不支持客户端自动更新"
        ));
    }
    if norm_arch != "arm64" && norm_arch != "x64" {
        return Err(format!("无法识别当前 CPU 架构 ({norm_arch})，已拒绝更新"));
    }

    let raw_url = asset.url.as_deref().map(str::trim).unwrap_or("");
    if raw_url.is_empty() {
        return Err(format!(
            "当前平台/架构 ({norm_os}-{norm_arch}) 缺少更新包下载地址"
        ));
    }
    let url_base = extract_url_basename(raw_url);
    let explicit_name = asset.filename.as_deref().map(str::trim).unwrap_or("");
    let effective_name = if !explicit_name.is_empty() {
        explicit_name
    } else {
        url_base.as_str()
    };
    if effective_name.is_empty() || !is_valid_installer_ext(norm_os, effective_name) {
        return Err(format!(
            "安装包格式与当前平台 ({norm_os}) 不匹配：{effective_name}"
        ));
    }
    if !explicit_name.is_empty() && !url_base.is_empty() && !is_valid_installer_ext(norm_os, &url_base)
    {
        return Err(format!(
            "更新包下载链接格式与当前平台 ({norm_os}) 不匹配：{url_base}"
        ));
    }

    // Declared arch validation
    let mut declared_arch: Option<&'static str> = None;
    if let Some(raw_arch) = asset.arch.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let Some(norm_decl) = normalize_arch_token(raw_arch) else {
            return Err(format!("更新清单包含不支持的未知架构声明：{raw_arch}"));
        };
        if norm_decl == "universal" && norm_os != "macos" {
            return Err(format!("平台 {norm_os} 不支持 universal 安装包"));
        }
        if norm_decl != "universal" && norm_decl != norm_arch {
            return Err(format!(
                "当前平台/架构 ({norm_os}-{norm_arch}) 与安装包声明架构 ({norm_decl}) 冲突"
            ));
        }
        declared_arch = Some(norm_decl);
    }

    // Inspect explicit filename and URL basename SEPARATELY so contradicting arch clues
    // (e.g., filename="...arm64.dmg" with url=".../x64.dmg") fail closed on all platforms.
    let inspect_arch_clue = |label: &str, raw_text: &str| -> Result<Option<&'static str>, String> {
        let lower = raw_text.trim().to_ascii_lowercase();
        if lower.is_empty() {
            return Ok(None);
        }
        if contains_unsupported_arch_token(&lower) {
            return Err(format!("安装包{label}包含不支持的 CPU 架构：{raw_text}"));
        }
        let has_universal =
            has_delimited_token(&lower, "universal") || has_delimited_token(&lower, "universal2");
        let has_arm64 =
            has_delimited_token(&lower, "arm64") || has_delimited_token(&lower, "aarch64");
        let has_x64 = has_delimited_token(&lower, "x64")
            || has_delimited_token(&lower, "x86_64")
            || has_delimited_token(&lower, "amd64")
            || has_delimited_token(&lower, "win64");
        if has_universal && norm_os != "macos" {
            return Err(format!("平台 {norm_os} 不支持 universal 安装包"));
        }
        if has_universal && (has_arm64 || has_x64) {
            return Err(format!("安装包{label}同时包含冲突的架构标识：{raw_text}"));
        }
        if has_arm64 && has_x64 {
            return Err(format!(
                "安装包{label}同时包含冲突的架构标识 (arm64/x64)：{raw_text}"
            ));
        }
        if has_universal {
            Ok(Some("universal"))
        } else if has_arm64 {
            Ok(Some("arm64"))
        } else if has_x64 {
            Ok(Some("x64"))
        } else {
            Ok(None)
        }
    };

    let explicit_arch = inspect_arch_clue("文件名", explicit_name)?;
    let url_arch = inspect_arch_clue("下载链接", &url_base)?;

    let mut arch_clues: Vec<(&'static str, &'static str)> = Vec::new();
    if let Some(decl) = declared_arch {
        arch_clues.push(("声明架构", decl));
    }
    if let Some(a) = explicit_arch {
        arch_clues.push(("文件名", a));
    }
    if let Some(a) = url_arch {
        arch_clues.push(("下载链接", a));
    }

    for (source, value) in &arch_clues {
        if *value != "universal" && *value != norm_arch {
            return Err(format!(
                "当前平台/架构 ({norm_os}-{norm_arch}) 与安装包{source}架构 ({value}) 冲突"
            ));
        }
    }
    for i in 0..arch_clues.len() {
        for j in (i + 1)..arch_clues.len() {
            if arch_clues[i].1 != arch_clues[j].1 {
                return Err(format!(
                    "安装包{} ({}) 与{} ({}) 架构矛盾",
                    arch_clues[i].0, arch_clues[i].1, arch_clues[j].0, arch_clues[j].1
                ));
            }
        }
    }

    if !matched_via_exact_key && arch_clues.is_empty() {
        return Err(format!(
            "当前平台/架构 ({norm_os}-{norm_arch}) 无法确认通用更新包的适用架构，已拒绝匹配"
        ));
    }

    if !is_valid_sha256_hex(asset.sha256.as_deref()) {
        return Err(format!(
            "当前平台/架构 ({norm_os}-{norm_arch}) 更新清单缺少或包含无效的 SHA-256 校验摘要"
        ));
    }

    Ok(())
}

fn arch_aliases_for(os: &str, arch: &str) -> Vec<String> {
    let norm_os = os.trim().to_ascii_lowercase();
    let norm_arch = normalize_arch_token(arch).unwrap_or(arch);
    let os_names: &[&str] = match norm_os.as_str() {
        "macos" | "darwin" => &["macos", "darwin"],
        "windows" | "win32" | "win" => &["windows", "win32", "win"],
        "linux" => &["linux"],
        other => return vec![format!("{other}-{norm_arch}")],
    };
    let arch_names: &[&str] = match norm_arch {
        "arm64" => &["arm64", "aarch64"],
        "x64" => &["x64", "x86_64", "amd64"],
        other => return vec![format!("{norm_os}-{other}")],
    };
    let mut keys = Vec::new();
    for o in os_names {
        for a in arch_names {
            keys.push(format!("{o}-{a}"));
            keys.push(format!("{o}_{a}"));
        }
    }
    keys
}

/// Select and strictly validate the release asset matching `(os, arch)`.
///
/// Enforces: supported OS/arch, platform-appropriate installer extension (`.dmg`/`.pkg` on macOS,
/// `.exe`/`.msi` on Windows), zero conflict between exact key / declared `arch` / filename arch,
/// rejection of unknown/unsupported archs, and mandatory 64-hex SHA-256 digest.
pub fn select_platform_asset<'a>(
    manifest: &'a ReleaseManifest,
    os: &str,
    arch: &str,
) -> Result<Option<&'a PlatformAsset>, String> {
    let norm_os = match os.trim().to_ascii_lowercase().as_str() {
        "macos" | "darwin" => "macos",
        "windows" | "win32" | "win" => "windows",
        other => {
            return Err(format!(
                "当前平台/架构 ({other}-{arch}) 暂不支持客户端自动更新"
            ));
        }
    };
    let Some(norm_arch) = normalize_arch_token(arch).filter(|a| *a == "arm64" || *a == "x64")
    else {
        return Err(format!("无法识别当前 CPU 架构 ({arch})，已拒绝更新"));
    };

    if let Some(ref platforms) = manifest.platforms {
        let candidates = arch_aliases_for(norm_os, norm_arch);
        for candidate in &candidates {
            if let Some((_, asset)) = platforms
                .extra
                .iter()
                .find(|(k, _)| k.trim().to_ascii_lowercase() == *candidate)
            {
                validate_platform_asset(asset, norm_os, norm_arch, true)?;
                return Ok(Some(asset));
            }
        }
    }

    let generic = manifest
        .platforms
        .as_ref()
        .and_then(|p| match norm_os {
            "macos" => p.macos.as_ref(),
            "windows" => p.windows.as_ref(),
            _ => None,
        })
        .or_else(|| match norm_os {
            "macos" => manifest.macos.as_ref(),
            "windows" => manifest.windows.as_ref(),
            _ => None,
        });

    let Some(asset) = generic else {
        return Ok(None);
    };

    validate_platform_asset(asset, norm_os, norm_arch, false)?;
    Ok(Some(asset))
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlatformsMap {
    pub macos: Option<PlatformAsset>,
    pub windows: Option<PlatformAsset>,
    pub linux: Option<PlatformAsset>,
    #[serde(flatten, default)]
    pub extra: BTreeMap<String, PlatformAsset>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arch: Option<String>,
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
    let host_os = current_platform_key();
    let host_arch = current_arch_key();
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
                platform: Some(host_os.to_string()),
                arch: Some(host_arch.to_string()),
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
                platform: Some(host_os.to_string()),
                arch: Some(host_arch.to_string()),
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
                platform: Some(host_os.to_string()),
                arch: Some(host_arch.to_string()),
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

    let platform_asset = match select_platform_asset(&manifest, host_os, host_arch) {
        Ok(asset) => asset,
        Err(arch_err) => {
            return UpdateCheckResult {
                ok: false,
                current_version: current_version.to_string(),
                latest_version: Some(manifest.version.clone()),
                update_available: false,
                platform: Some(host_os.to_string()),
                arch: Some(host_arch.to_string()),
                download_url: None,
                filename: None,
                sha256: None,
                size: None,
                release_date: manifest.release_date,
                notes: manifest.notes,
                error: Some(arch_err),
                web_bundle: manifest.web_bundle,
                download_state: None,
            };
        }
    };

    let latest_version = platform_asset
        .and_then(|a| a.version.clone())
        .unwrap_or_else(|| manifest.version.clone());

    let download_url = platform_asset
        .and_then(|a| a.url.clone())
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty());
    let filename = platform_asset
        .and_then(|a| a.filename.clone())
        .or_else(|| {
            download_url
                .as_deref()
                .map(|u| sanitize_installer_filename(None, u))
        });

    let newer = is_newer_version(current_version, &latest_version);
    if newer && download_url.is_none() {
        return UpdateCheckResult {
            ok: false,
            current_version: current_version.to_string(),
            latest_version: Some(latest_version),
            update_available: false,
            platform: Some(host_os.to_string()),
            arch: Some(host_arch.to_string()),
            download_url: None,
            filename: None,
            sha256: None,
            size: None,
            release_date: manifest.release_date,
            notes: manifest.notes,
            error: Some(format!(
                "当前平台/架构 ({host_os}-{host_arch}) 暂无可用的更新安装包"
            )),
            web_bundle: manifest.web_bundle,
            download_state: None,
        };
    }

    UpdateCheckResult {
        ok: true,
        current_version: current_version.to_string(),
        latest_version: Some(latest_version),
        update_available: newer,
        platform: Some(host_os.to_string()),
        arch: Some(host_arch.to_string()),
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
  if ! codesign --verify --deep --strict "$NEW_APP" >> "$LOG" 2>&1; then
    log "Signature verification failed for staged app; refusing to overwrite existing app"
    rm -rf "$NEW_APP"
    fallback_open
  fi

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

  log "Swapping $TARGET_APP atomically (preserving $BACKUP_APP until launch verification)..."
  if [ -d "$TARGET_APP" ]; then
    mv "$TARGET_APP" "$BACKUP_APP" >> "$LOG" 2>&1 || {{ rm -rf "$NEW_APP"; fallback_open; }}
  fi
  if ! mv "$NEW_APP" "$TARGET_APP" >> "$LOG" 2>&1; then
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
  ADMIN_CMD="rm -rf '$NEW_APP' '$BACKUP_APP' && ditto '$SRC_APP' '$NEW_APP' && codesign --verify --deep --strict '$NEW_APP' && ( [ ! -d '$TARGET_APP' ] || mv '$TARGET_APP' '$BACKUP_APP' ) && mv '$NEW_APP' '$TARGET_APP'"
  if ! osascript -e "do shell script \"$ADMIN_CMD\" with administrator privileges" >> "$LOG" 2>&1; then
    log "Admin install cancelled or failed"
    fallback_open
  fi
fi

log "Detaching DMG..."
hdiutil detach "$MNT" -force >> "$LOG" 2>&1 || true
rmdir "$MNT" >/dev/null 2>&1 || true

log "Relaunching updated $TARGET_APP and verifying startup health..."
sleep 0.5
LAUNCH_OK=0
if open -n "$TARGET_APP" >> "$LOG" 2>&1; then
  for i in 1 2 3 4 5 6; do
    sleep 0.5
    if pgrep -f "WorkspaceX.app/Contents/MacOS/" >/dev/null 2>&1; then
      LAUNCH_OK=1
      break
    fi
  done
fi

if [ "$LAUNCH_OK" -eq 1 ]; then
  log "New app launched cleanly; removing backup $BACKUP_APP"
  rm -rf "$BACKUP_APP" >/dev/null 2>&1 || true
  log "=== Self-update complete! ==="
else
  log "New app failed startup health check; rolling back $BACKUP_APP -> $TARGET_APP"
  if [ -d "$BACKUP_APP" ]; then
    rm -rf "$TARGET_APP" >/dev/null 2>&1 || true
    mv "$BACKUP_APP" "$TARGET_APP" >> "$LOG" 2>&1 || true
    open "$TARGET_APP" >> "$LOG" 2>&1 || true
  fi
  rm -f "$0"
  exit 1
fi
rm -f "$0"
"#,
        dmg = sh_quote(dmg_path),
        target_app = sh_quote(target_app),
        target_dir = sh_quote(target_dir),
    )
}

fn strip_windows_verbatim_prefix_str(raw: &str) -> String {
    if let Some(unc_rest) = raw.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{unc_rest}");
    }
    if let Some(rest) = raw.strip_prefix(r"\\?\") {
        return rest.to_string();
    }
    raw.to_string()
}

fn ps_single_quote(raw: &str) -> String {
    raw.replace('\'', "''")
}

/// Generates a 100% hidden, zero-terminal PowerShell (`.ps1`) Windows self-update script.
///
/// Key guarantees:
/// - Launched via `powershell.exe -WindowStyle Hidden` with `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP`
///   (and NEVER `DETACHED_PROCESS`, which causes Windows to ignore `CREATE_NO_WINDOW` and flash a console).
/// - Written with UTF-8 BOM so non-ASCII (e.g. Chinese) Windows usernames/paths work cleanly.
/// - Cleanly terminates any residual app/sidecar processes (`workspacex-desktop-tauri`, `WorkspaceX`,
///   `workspacex-core`, `aidt-engine`, and bundled `web-standalone` `node.exe`) before running NSIS `/S`.
/// - Waits up to 15s for the newly installed `.exe` (including Uninstall Registry lookup for custom dirs)
///   and launches it into the foreground via `Start-Process` (`ShellExecuteExW`).
pub fn generate_windows_update_script(installer_path: &str, target_exe: &str) -> String {
    let clean_installer = ps_single_quote(&strip_windows_verbatim_prefix_str(installer_path));
    let clean_target = ps_single_quote(&strip_windows_verbatim_prefix_str(target_exe));
    format!(
        "\u{FEFF}$ErrorActionPreference = 'SilentlyContinue'\r\n\
$installer = '{installer}'\r\n\
$targetExe = '{target_exe}'\r\n\
$logPath = Join-Path $env:TEMP 'workspacex-auto-update.log'\r\n\
function Write-Log([string]$msg) {{\r\n\
  Add-Content -Path $logPath -Value \"[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg\" -Encoding UTF8\r\n\
}}\r\n\
Write-Log \"Start WorkspaceX Windows NSIS self-update (installer=$installer target=$targetExe)\"\r\n\
Start-Sleep -Seconds 2\r\n\
foreach ($name in @('workspacex-desktop-tauri', 'WorkspaceX', 'workspacex-core', 'aidt-engine')) {{\r\n\
  Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue\r\n\
}}\r\n\
try {{\r\n\
  Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\" -ErrorAction SilentlyContinue | Where-Object {{ $_.CommandLine -like '*web-standalone*' }} | ForEach-Object {{\r\n\
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue\r\n\
  }}\r\n\
}} catch {{}}\r\n\
Start-Sleep -Milliseconds 1500\r\n\
if (-not (Test-Path -LiteralPath $installer)) {{\r\n\
  Write-Log \"Installer missing: $installer\"\r\n\
  if ($targetExe -and (Test-Path -LiteralPath $targetExe)) {{\r\n\
    Start-Process -FilePath $targetExe -WorkingDirectory (Split-Path -Parent $targetExe)\r\n\
  }}\r\n\
  Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue\r\n\
  exit 1\r\n\
}}\r\n\
$proc = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden\r\n\
$exitCode = if ($null -ne $proc) {{ $proc.ExitCode }} else {{ 1 }}\r\n\
Write-Log \"Silent NSIS installer exit code: $exitCode\"\r\n\
if ($exitCode -ne 0) {{\r\n\
  Write-Log \"Silent install failed (exit=$exitCode); launching interactive installer\"\r\n\
  Start-Process -FilePath $installer\r\n\
  Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue\r\n\
  exit $exitCode\r\n\
}}\r\n\
function Find-WorkspaceXExe {{\r\n\
  $cands = New-Object System.Collections.Generic.List[string]\r\n\
  if ($targetExe) {{ $cands.Add($targetExe) }}\r\n\
  foreach ($base in @(\r\n\
    (Join-Path $env:LOCALAPPDATA 'WorkspaceX'),\r\n\
    (Join-Path $env:LOCALAPPDATA 'Programs\\WorkspaceX'),\r\n\
    (Join-Path $env:ProgramFiles 'WorkspaceX')\r\n\
  )) {{\r\n\
    $cands.Add((Join-Path $base 'workspacex-desktop-tauri.exe'))\r\n\
    $cands.Add((Join-Path $base 'WorkspaceX.exe'))\r\n\
  }}\r\n\
  foreach ($regRoot in @(\r\n\
    'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',\r\n\
    'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'\r\n\
  )) {{\r\n\
    try {{\r\n\
      Get-ItemProperty -Path $regRoot -ErrorAction SilentlyContinue | Where-Object {{ $_.DisplayName -like '*WorkspaceX*' -and $_.InstallLocation }} | ForEach-Object {{\r\n\
        $cands.Add((Join-Path $_.InstallLocation 'workspacex-desktop-tauri.exe'))\r\n\
        $cands.Add((Join-Path $_.InstallLocation 'WorkspaceX.exe'))\r\n\
      }}\r\n\
    }} catch {{}}\r\n\
  }}\r\n\
  foreach ($c in $cands) {{\r\n\
    if ($c -and (Test-Path -LiteralPath $c)) {{ return $c }}\r\n\
  }}\r\n\
  return $null\r\n\
}}\r\n\
$launchExe = $null\r\n\
for ($i = 0; $i -lt 30; $i++) {{\r\n\
  Start-Sleep -Milliseconds 500\r\n\
  $launchExe = Find-WorkspaceXExe\r\n\
  if ($launchExe) {{ break }}\r\n\
}}\r\n\
if ($launchExe) {{\r\n\
  Write-Log \"Relaunching WorkspaceX: $launchExe\"\r\n\
  Start-Process -FilePath $launchExe -WorkingDirectory (Split-Path -Parent $launchExe)\r\n\
}} else {{\r\n\
  Write-Log \"ERROR: Could not locate WorkspaceX executable after install\"\r\n\
}}\r\n\
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue\r\n",
        installer = clean_installer,
        target_exe = clean_target,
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
            for name in ["workspacex-desktop-tauri.exe", "WorkspaceX.exe"] {
                let cand = anc.join(name);
                if cand.is_file() {
                    return strip_windows_verbatim_prefix_str(&cand.to_string_lossy());
                }
            }
        }
        if exe.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("exe")).unwrap_or(false) {
            return strip_windows_verbatim_prefix_str(&exe.to_string_lossy());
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

    let mut tar_cmd = tokio::process::Command::new("tar");
    tar_cmd
        .arg("-xzf")
        .arg(&archive_path)
        .arg("-C")
        .arg(&staging_dir);
    #[cfg(windows)]
    {
        tar_cmd.creation_flags(0x0800_0000);
    }
    let extract_status = tar_cmd.status().await;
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
    install_launch_count: Arc<AtomicUsize>,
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
            install_launch_count: Arc::new(AtomicUsize::new(0)),
            download_dir: download_dir.unwrap_or_else(default_download_dir),
            web_hotfix_dir: web_hotfix_dir.unwrap_or_else(default_web_hotfix_data_dir),
        }
    }

    /// Number of real OS installer/reveal processes actually launched by this manager
    /// (excludes `dry_run` and rejected pre-install checks).
    pub fn install_launch_count(&self) -> usize {
        self.install_launch_count.load(Ordering::SeqCst)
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
            .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            .map(|s| s.to_ascii_lowercase());

        let Some(expected_sha256) = expected_sha256 else {
            let err_msg =
                "missing or invalid expected_sha256: 64-character hex digest required".to_string();
            self.set_download_state(UpdateDownloadState {
                status: UpdateDownloadStatus::Error,
                version,
                downloaded_bytes: 0,
                total_bytes: 0,
                percent: 0,
                file_path: None,
                filename: Some(filename),
                sha256: None,
                error: Some(err_msg.clone()),
                updated_at: now_epoch_ms(),
            });
            return Err(err_msg);
        };

        // Reuse already-downloaded installer on disk ONLY when expected SHA-256 matches.
        if final_path.is_file() {
            if let Ok(existing_bytes) = std::fs::read(&final_path) {
                if !existing_bytes.is_empty() && sha256_hex(&existing_bytes) == expected_sha256 {
                    let size = existing_bytes.len() as u64;
                    let ready = UpdateDownloadState {
                        status: UpdateDownloadStatus::Ready,
                        version,
                        downloaded_bytes: size,
                        total_bytes: size,
                        percent: 100,
                        file_path: Some(final_path.to_string_lossy().to_string()),
                        filename: Some(filename),
                        sha256: Some(expected_sha256),
                        error: None,
                        updated_at: now_epoch_ms(),
                    };
                    self.set_download_state(ready.clone());
                    return Ok(ready);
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
            if computed_sha256 != expected_sha256 {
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
                        "sha256 mismatch: expected {expected_sha256}, got {computed_sha256}"
                    )),
                    updated_at: now_epoch_ms(),
                });
                return;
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

        // Security guardrail: refuse install unless download reached Ready with a valid
        // SHA-256 digest and the target file matches that verified path & digest on disk.
        if state.status != UpdateDownloadStatus::Ready {
            return Err("installer has not completed SHA-256 verification".to_string());
        }
        let verified_sha = state
            .sha256
            .as_deref()
            .map(str::trim)
            .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            .map(|s| s.to_ascii_lowercase())
            .ok_or_else(|| "missing verified SHA-256 digest for installer".to_string())?;

        let canonical_target = std::fs::canonicalize(&file_path)
            .map_err(|e| format!("failed to resolve installer path: {e}"))?;
        let matches_verified_state = state
            .file_path
            .as_deref()
            .and_then(|p| std::fs::canonicalize(p).ok())
            .is_some_and(|verified| verified == canonical_target);
        let inside_download_dir = std::fs::canonicalize(&self.download_dir)
            .ok()
            .is_some_and(|dl_dir| canonical_target.starts_with(&dl_dir));
        if !matches_verified_state || !inside_download_dir {
            return Err(
                "installer file_path must match the verified update package inside download_dir"
                    .to_string(),
            );
        }
        let disk_bytes = std::fs::read(&canonical_target)
            .map_err(|e| format!("failed to read installer for pre-install verification: {e}"))?;
        if sha256_hex(&disk_bytes) != verified_sha {
            return Err("pre-install SHA-256 verification failed".to_string());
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
                self.install_launch_count.fetch_add(1, Ordering::SeqCst);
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
            self.install_launch_count.fetch_add(1, Ordering::SeqCst);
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
                self.install_launch_count.fetch_add(1, Ordering::SeqCst);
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
            let ps1_script = generate_windows_update_script(&file_path, &target_exe);
            let ps1_path = std::env::temp_dir().join(format!(
                "workspacex-auto-update-{pid}-{}.ps1",
                now_epoch_ms()
            ));
            let ps1_path_str = ps1_path.to_string_lossy().to_string();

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
                    script_path: Some(ps1_path_str),
                    script_content: Some(ps1_script),
                    error: None,
                });
            }

            std::fs::write(&ps1_path, &ps1_script)
                .map_err(|e| format!("failed to write Windows update script: {e}"))?;

            let mut next_state = state;
            next_state.status = UpdateDownloadStatus::Installing;
            self.set_download_state(next_state);

            self.install_launch_count.fetch_add(1, Ordering::SeqCst);
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                // IMPORTANT: Do NOT combine DETACHED_PROCESS with CREATE_NO_WINDOW;
                // Windows CreateProcessW ignores CREATE_NO_WINDOW when DETACHED_PROCESS is set,
                // which caused a visible black terminal window to flash during updates.
                const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                std::process::Command::new("powershell.exe")
                    .args([
                        "-NoProfile",
                        "-NonInteractive",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-WindowStyle",
                        "Hidden",
                        "-File",
                        &ps1_path_str,
                    ])
                    .creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW)
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .spawn()
                    .map_err(|e| format!("failed to spawn hidden Windows updater: {e}"))?;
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
                script_path: Some(ps1_path_str),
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
        assert!(mac.contains("codesign --verify --deep --strict \"$NEW_APP\""));
        assert!(!mac.contains("codesign --force --deep --sign -"));
        assert!(mac.contains("mv \"$TARGET_APP\" \"$BACKUP_APP\""));
        assert!(mac.contains("open -n \"$TARGET_APP\""));
        assert!(mac.contains("rolling back $BACKUP_APP -> $TARGET_APP"));

        let win = generate_windows_update_script(
            r"\\?\C:\Users\测试\Downloads\WorkspaceX-Setup-0.4.0.exe",
            r"\\?\C:\Users\测试\AppData\Local\WorkspaceX\workspacex-desktop-tauri.exe",
        );
        assert!(win.starts_with('\u{FEFF}'));
        assert!(!win.contains(r"\\?\"));
        assert!(win.contains("Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden"));
        assert!(!win.contains("/VERYSILENT"));
        assert!(win.contains("if ($exitCode -ne 0)"));
        assert!(win.contains("workspacex-desktop-tauri"));
        assert!(win.contains("aidt-engine"));
        assert!(win.contains("Find-WorkspaceXExe"));
        assert!(win.contains("Start-Process -FilePath $launchExe -WorkingDirectory"));
        assert!(win.contains("Remove-Item -LiteralPath $MyInvocation.MyCommand.Path"));
    }

    #[test]
    fn selects_platform_and_arch_asset_strictly_without_cross_arch_or_cross_os_mismatch() {
        let valid_sha = "a".repeat(64);
        let manifest: ReleaseManifest = serde_json::from_value(serde_json::json!({
            "version": "0.3.23",
            "platforms": {
                "macos": {
                    "version": "0.3.23",
                    "filename": "WorkspaceX-0.3.23-arm64.dmg",
                    "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-arm64.dmg",
                    "sha256": valid_sha
                },
                "macos-x64": {
                    "version": "0.3.23",
                    "filename": "WorkspaceX-0.3.23-x64.dmg",
                    "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-x64.dmg",
                    "sha256": valid_sha
                },
                "windows": {
                    "version": "0.3.23",
                    "filename": "WorkspaceX-Setup-0.3.23-x64.exe",
                    "url": "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.23-x64.exe",
                    "sha256": valid_sha
                }
            }
        }))
        .unwrap();

        let mac_arm = select_platform_asset(&manifest, "macos", "arm64").unwrap().unwrap();
        assert_eq!(mac_arm.filename.as_deref(), Some("WorkspaceX-0.3.23-arm64.dmg"));

        let mac_x64 = select_platform_asset(&manifest, "macos", "x64").unwrap().unwrap();
        assert_eq!(mac_x64.filename.as_deref(), Some("WorkspaceX-0.3.23-x64.dmg"));

        let win_x64 = select_platform_asset(&manifest, "windows", "x64").unwrap().unwrap();
        assert_eq!(win_x64.filename.as_deref(), Some("WorkspaceX-Setup-0.3.23-x64.exe"));

        // Windows arm64 must reject x64-only installer instead of silently downloading x64
        let win_arm_err = select_platform_asset(&manifest, "windows", "arm64").unwrap_err();
        assert!(win_arm_err.contains("windows-arm64"));

        // Linux must fail closed rather than falling back to macOS DMG
        assert!(select_platform_asset(&manifest, "linux", "x64").is_err());

        // Arm64-only macOS manifest rejects x64 macOS cleanly
        let arm_only: ReleaseManifest = serde_json::from_value(serde_json::json!({
            "version": "0.3.23",
            "platforms": {
                "macos": {
                    "version": "0.3.23",
                    "filename": "WorkspaceX-0.3.23-arm64.dmg",
                    "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-arm64.dmg",
                    "sha256": valid_sha
                }
            }
        }))
        .unwrap();
        assert!(select_platform_asset(&arm_only, "macos", "x64").is_err());

        // BL-018 (P1-02): exact key conflicts with asset arch, unknown arch, cross-OS ext, missing sha256
        let bad_cases = [
            // Exact key macos-arm64 pointing to x64 dmg
            (
                "macos",
                "arm64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "macos-arm64": {
                            "filename": "WorkspaceX-0.3.23-x64.dmg",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-x64.dmg",
                            "sha256": valid_sha,
                            "arch": "x64"
                        }
                    }
                }),
            ),
            // Unknown arch declared
            (
                "macos",
                "arm64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "macos-arm64": {
                            "filename": "WorkspaceX-0.3.23-arm64.dmg",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-arm64.dmg",
                            "sha256": valid_sha,
                            "arch": "riscv64"
                        }
                    }
                }),
            ),
            // Windows pointing to DMG
            (
                "windows",
                "x64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "windows-x64": {
                            "filename": "WorkspaceX-0.3.23-x64.dmg",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-x64.dmg",
                            "sha256": valid_sha,
                            "arch": "x64"
                        }
                    }
                }),
            ),
            // macOS pointing to EXE
            (
                "macos",
                "arm64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "macos-arm64": {
                            "filename": "WorkspaceX-Setup-0.3.23-arm64.exe",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.23-arm64.exe",
                            "sha256": valid_sha,
                            "arch": "arm64"
                        }
                    }
                }),
            ),
            // Missing SHA-256
            (
                "windows",
                "arm64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "windows-arm64": {
                            "filename": "WorkspaceX-Setup-0.3.23-arm64.exe",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.23-arm64.exe",
                            "sha256": "",
                            "arch": "arm64"
                        }
                    }
                }),
            ),
            // BL-020: Contradicting explicit filename vs URL filename arch across all 4 OS/arch pairs
            (
                "macos",
                "arm64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "macos-arm64": {
                            "filename": "WorkspaceX-0.3.23-arm64.dmg",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-x64.dmg",
                            "sha256": valid_sha,
                            "arch": "arm64"
                        }
                    }
                }),
            ),
            (
                "macos",
                "x64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "macos-x64": {
                            "filename": "WorkspaceX-0.3.23-x64.dmg",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.23-arm64.dmg",
                            "sha256": valid_sha,
                            "arch": "x64"
                        }
                    }
                }),
            ),
            (
                "windows",
                "arm64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "windows-arm64": {
                            "filename": "WorkspaceX-Setup-0.3.23-arm64.exe",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.23-x64.exe",
                            "sha256": valid_sha,
                            "arch": "arm64"
                        }
                    }
                }),
            ),
            (
                "windows",
                "x64",
                serde_json::json!({
                    "version": "0.3.23",
                    "platforms": {
                        "windows-x64": {
                            "filename": "WorkspaceX-Setup-0.3.23-x64.exe",
                            "url": "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.23-arm64.exe",
                            "sha256": valid_sha,
                            "arch": "x64"
                        }
                    }
                }),
            ),
        ];
        for (os, arch, raw) in bad_cases {
            let m: ReleaseManifest = serde_json::from_value(raw).unwrap();
            assert!(
                select_platform_asset(&m, os, arch).is_err(),
                "expected rejection for ({os}, {arch})"
            );
        }
    }
}
