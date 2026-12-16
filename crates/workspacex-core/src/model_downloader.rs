//! Hardened Resumable Model Downloader
//!
//! Provides disk-space preflight checks (with structured `requiredBytes` / `availableBytes` /
//! `shortfallBytes` reporting), streaming SHA-256 verification, HTTP Range edge-case handling
//! (`206` span + final length / `416` reset / `200` reset), archive & marker path-traversal /
//! symlink-escape guards, and concurrent cancel / delete primitives.

use crate::models::{canonical_model_key, find_catalog_item, legacy_subdirs_for, ModelPullProgress};
use futures_util::StreamExt;
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt;
use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex as StdMutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tokio::task::JoinHandle;

/// Environment variable override for deterministic synthetic disk-space testing.
pub const ENV_TEST_FREE_BYTES: &str = "WORKSPACEX_TEST_FREE_BYTES";
/// Environment variable enforcing trusted SHA-256 verification on production pack downloads.
pub const ENV_REQUIRE_TRUSTED_MODEL_SHA256: &str = "WORKSPACEX_REQUIRE_TRUSTED_MODEL_SHA256";

/// Safety margin numerator/denominator (1.15x required bytes).
pub const DISK_SPACE_SAFETY_MARGIN_NUM: u128 = 115;
pub const DISK_SPACE_SAFETY_MARGIN_DEN: u128 = 100;

pub const ERR_INSUFFICIENT_DISK_SPACE: &str = "INSUFFICIENT_DISK_SPACE";
pub const ERR_SHA256_MISMATCH: &str = "SHA256_MISMATCH";
pub const ERR_INVALID_SHA256_FORMAT: &str = "INVALID_SHA256_FORMAT";
pub const ERR_MISSING_TRUSTED_SHA256: &str = "MISSING_TRUSTED_SHA256";
pub const ERR_INVALID_CONTENT_RANGE: &str = "INVALID_CONTENT_RANGE";
pub const ERR_SIZE_MISMATCH: &str = "SIZE_MISMATCH";
pub const ERR_UNKNOWN_MODEL: &str = "UNKNOWN_MODEL";
pub const ERR_INVALID_MODEL_PATH: &str = "INVALID_MODEL_PATH";
pub const ERR_CANCELLED: &str = "DOWNLOAD_CANCELLED";
pub const ERR_TASK_STOP_TIMEOUT: &str = "TASK_STOP_TIMEOUT";
pub const ERR_CLEANUP_FAILED: &str = "CLEANUP_FAILED";
pub const ERR_OLLAMA_DELETE_UNSUPPORTED: &str = "OLLAMA_DELETE_UNSUPPORTED";
pub const ERR_HTTP_STATUS: &str = "HTTP_STATUS";
pub const ERR_NETWORK: &str = "NETWORK_ERROR";
pub const ERR_IO: &str = "IO_ERROR";

/// Returns `true` when `WORKSPACEX_REQUIRE_TRUSTED_MODEL_SHA256` is enabled (`1`/`true`/`yes`/`on`).
pub fn require_trusted_sha256_from_env() -> bool {
    std::env::var(ENV_REQUIRE_TRUSTED_MODEL_SHA256)
        .ok()
        .map(|v| {
            matches!(
                v.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            )
        })
        .unwrap_or(false)
}

/// Per-model filesystem critical-section lock synchronizing `.part` writes / atomic rename
/// against concurrent `cancel_pull` and `delete_model` operations.
static MODEL_FS_LOCKS: LazyLock<StdMutex<HashMap<String, Arc<StdMutex<()>>>>> =
    LazyLock::new(|| StdMutex::new(HashMap::new()));

/// Per-model monotonic cancellation generation bumped by `cancel_pull` and `delete_model`.
static MODEL_CANCEL_GEN: LazyLock<StdMutex<HashMap<String, Arc<AtomicU64>>>> =
    LazyLock::new(|| StdMutex::new(HashMap::new()));

fn model_fs_lock(model_id: &str) -> Arc<StdMutex<()>> {
    let key = canonical_model_key(model_id);
    let mut guard = MODEL_FS_LOCKS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    Arc::clone(
        guard
            .entry(key)
            .or_insert_with(|| Arc::new(StdMutex::new(()))),
    )
}

fn model_cancel_counter(model_id: &str) -> Arc<AtomicU64> {
    let key = canonical_model_key(model_id);
    let mut guard = MODEL_CANCEL_GEN
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    Arc::clone(
        guard
            .entry(key)
            .or_insert_with(|| Arc::new(AtomicU64::new(0))),
    )
}

pub fn current_cancel_generation(model_id: &str) -> u64 {
    model_cancel_counter(model_id).load(Ordering::SeqCst)
}

pub fn bump_cancel_generation(model_id: &str) -> u64 {
    model_cancel_counter(model_id).fetch_add(1, Ordering::SeqCst) + 1
}

fn is_download_cancelled(
    task_id: &str,
    start_gen: u64,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
) -> bool {
    if current_cancel_generation(task_id) != start_gen {
        return true;
    }
    let canonical = canonical_model_key(task_id);
    if let Ok(g) = pulls_map.lock() {
        if g.get(task_id)
            .or_else(|| g.get(&canonical))
            .map(|st| st.status == "cancelled")
            .unwrap_or(false)
        {
            return true;
        }
    }
    false
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModelDownloadError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub available_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub required_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortfall_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual_bytes: Option<u64>,
}

impl ModelDownloadError {
    fn base(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            available_bytes: None,
            required_bytes: None,
            shortfall_bytes: None,
            expected_sha256: None,
            actual_sha256: None,
            expected_bytes: None,
            actual_bytes: None,
        }
    }

    pub fn insufficient_disk_space(available_bytes: u64, required_bytes: u64) -> Self {
        let shortfall_bytes = required_bytes.saturating_sub(available_bytes);
        let mut e = Self::base(
            ERR_INSUFFICIENT_DISK_SPACE,
            format!(
                "Insufficient disk space: available {available_bytes} bytes, required {required_bytes} bytes (shortfall {shortfall_bytes} bytes, including 15% safety margin)"
            ),
        );
        e.available_bytes = Some(available_bytes);
        e.required_bytes = Some(required_bytes);
        e.shortfall_bytes = Some(shortfall_bytes);
        e
    }

    pub fn sha256_mismatch(expected: impl Into<String>, actual: impl Into<String>) -> Self {
        let (exp, act) = (expected.into(), actual.into());
        let mut e = Self::base(
            ERR_SHA256_MISMATCH,
            format!("SHA-256 verification failed: expected {exp}, got {act}"),
        );
        e.expected_sha256 = Some(exp);
        e.actual_sha256 = Some(act);
        e
    }

    pub fn invalid_sha256_format(raw: impl Into<String>) -> Self {
        let raw_s = raw.into();
        let mut e = Self::base(
            ERR_INVALID_SHA256_FORMAT,
            format!("Invalid SHA-256 digest format (expected 64 hex chars): {raw_s}"),
        );
        e.expected_sha256 = Some(raw_s);
        e
    }

    pub fn missing_trusted_sha256() -> Self {
        Self::base(
            ERR_MISSING_TRUSTED_SHA256,
            "Trusted SHA-256 digest is required but was not provided",
        )
    }

    pub fn invalid_content_range(reason: impl Into<String>) -> Self {
        Self::base(ERR_INVALID_CONTENT_RANGE, reason)
    }

    pub fn size_mismatch(expected_bytes: u64, actual_bytes: u64) -> Self {
        let mut e = Self::base(
            ERR_SIZE_MISMATCH,
            format!(
                "Byte length verification failed: expected {expected_bytes} bytes, got {actual_bytes} bytes"
            ),
        );
        e.expected_bytes = Some(expected_bytes);
        e.actual_bytes = Some(actual_bytes);
        e
    }

    pub fn unknown_model(model_id: &str) -> Self {
        Self::base(ERR_UNKNOWN_MODEL, format!("Unknown model id: {model_id}"))
    }

    pub fn invalid_model_path(reason: impl Into<String>) -> Self {
        Self::base(ERR_INVALID_MODEL_PATH, reason)
    }

    pub fn cancelled(model_id: &str) -> Self {
        Self::base(
            ERR_CANCELLED,
            format!("Download cancelled for model: {model_id}"),
        )
    }

    pub fn task_stop_timeout(model_id: &str) -> Self {
        Self::base(
            ERR_TASK_STOP_TIMEOUT,
            format!("Timed out waiting for active download task to stop for model: {model_id}"),
        )
    }

    pub fn cleanup_failed(msg: impl Into<String>) -> Self {
        Self::base(ERR_CLEANUP_FAILED, msg)
    }

    pub fn ollama_delete_unsupported(model_id: &str) -> Self {
        Self::base(
            ERR_OLLAMA_DELETE_UNSUPPORTED,
            format!(
                "Ollama model deletion is not supported via local filesystem delete: {model_id}"
            ),
        )
    }

    pub fn http_status(display_name: &str, status: u16) -> Self {
        Self::base(
            ERR_HTTP_STATUS,
            format!("下载 {display_name} 返回 HTTP {status}"),
        )
    }

    pub fn network(msg: impl Into<String>) -> Self {
        Self::base(ERR_NETWORK, msg)
    }

    pub fn io(msg: impl Into<String>) -> Self {
        Self::base(ERR_IO, msg)
    }
}

impl fmt::Display for ModelDownloadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for ModelDownloadError {}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiskPreflightResult {
    pub available_bytes: u64,
    pub required_bytes: u64,
}

#[derive(Debug, Clone, Default)]
pub struct DownloadFileOptions {
    /// Optional expected SHA-256 hex digest (case-insensitive, exact 64 hex chars).
    pub expected_sha256: Option<String>,
    /// Optional explicit byte size required for this file (used for disk-space preflight).
    pub required_bytes: Option<u64>,
    /// Optional exact expected byte size of the complete file (enforced on existing files & downloads).
    pub expected_size_bytes: Option<u64>,
    /// When true, `expected_sha256` MUST be provided (valid 64-char hex) before any HTTP request or file write.
    pub require_trusted_sha256: bool,
    /// Optional root directory boundary that `final_path` and `part_path` must strictly reside within.
    pub allowed_root_dir: Option<PathBuf>,
    /// When true, if `final_path` already exists and fails verification, fail closed instead of deleting & re-downloading.
    pub verify_existing_only: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifiedDownloadResult {
    pub bytes_written: u64,
    pub sha256: String,
    pub resumed_from_bytes: u64,
    pub reset_due_to_416: bool,
    pub reset_due_to_200: bool,
    pub skipped_existing_verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CancelPullResult {
    pub model: String,
    pub progress: ModelPullProgress,
    pub removed_part_files: usize,
    pub aborted_active_task: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeleteModelResult {
    pub model: String,
    pub deleted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub removed_path: Option<String>,
    pub removed_bytes: u64,
}

/// Manages active pull progress, task handles, cancel, and safe deletion for `models_dir`.
#[derive(Clone)]
pub struct ModelPullManager {
    pub models_dir: PathBuf,
    pub pulls: Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    pub tasks: Arc<StdMutex<HashMap<String, JoinHandle<()>>>>,
}

impl ModelPullManager {
    pub fn new(
        models_dir: PathBuf,
        pulls: Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
        tasks: Arc<StdMutex<HashMap<String, JoinHandle<()>>>>,
    ) -> Self {
        Self {
            models_dir,
            pulls,
            tasks,
        }
    }

    pub async fn cancel_pull(&self, model_id: &str) -> Result<CancelPullResult, ModelDownloadError> {
        cancel_pull(&self.models_dir, model_id, &self.pulls, &self.tasks).await
    }

    pub async fn delete_model(
        &self,
        model_id: &str,
    ) -> Result<DeleteModelResult, ModelDownloadError> {
        delete_model_with_state(&self.models_dir, model_id, &self.pulls, &self.tasks).await
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Computes `ceil(raw_required_bytes * 1.15)` using `u128` arithmetic to avoid overflow.
pub fn required_bytes_with_margin(raw_required_bytes: u64) -> u64 {
    if raw_required_bytes == 0 {
        return 0;
    }
    let scaled = ((raw_required_bytes as u128) * DISK_SPACE_SAFETY_MARGIN_NUM
        + (DISK_SPACE_SAFETY_MARGIN_DEN - 1))
        / DISK_SPACE_SAFETY_MARGIN_DEN;
    scaled.min(u64::MAX as u128) as u64
}

fn nearest_existing_dir(path: &Path) -> Option<PathBuf> {
    let mut cur = Some(path);
    while let Some(p) = cur {
        if p.exists() {
            return Some(if p.is_dir() {
                p.to_path_buf()
            } else {
                p.parent().unwrap_or(p).to_path_buf()
            });
        }
        cur = p.parent();
    }
    None
}

/// Parses POSIX `df -k -P` stdout and returns available bytes.
fn parse_df_k_posix_available_bytes(stdout: &str) -> Option<u64> {
    let data_line = stdout
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())?;
    let tokens: Vec<&str> = data_line.split_whitespace().collect();
    // POSIX `df -k -P`: <Filesystem> <1024-blocks> <Used> <Available> <Capacity%> <Mounted on>
    // Locating the `<Capacity%>` token handles spaces in both Filesystem and Mounted-on columns.
    let cap_idx = tokens.iter().position(|t| {
        t.ends_with('%') && t.len() >= 2 && t[..t.len() - 1].chars().all(|c| c.is_ascii_digit())
    })?;
    if cap_idx == 0 {
        return None;
    }
    let avail_kib: u64 = tokens[cap_idx - 1].parse().ok()?;
    Some(avail_kib.saturating_mul(1024))
}

/// Returns available disk bytes for `path`, respecting `WORKSPACEX_TEST_FREE_BYTES` if set.
pub fn available_disk_bytes(path: &Path) -> Result<u64, ModelDownloadError> {
    if let Ok(raw) = std::env::var(ENV_TEST_FREE_BYTES) {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            if let Ok(bytes) = trimmed.parse::<u64>() {
                return Ok(bytes);
            }
        }
    }

    let probe_dir = nearest_existing_dir(path).unwrap_or_else(|| PathBuf::from("."));

    #[cfg(unix)]
    {
        let output = std::process::Command::new("df")
            .args(["-k", "-P"])
            .arg(&probe_dir)
            .output()
            .map_err(|e| ModelDownloadError::io(format!("failed to invoke df -k -P: {e}")))?;
        if !output.status.success() {
            return Err(ModelDownloadError::io(format!(
                "df -k -P exited with status {}",
                output.status
            )));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        parse_df_k_posix_available_bytes(&stdout).ok_or_else(|| {
            ModelDownloadError::io(format!(
                "failed to parse available disk bytes from df output: {}",
                stdout.trim()
            ))
        })
    }

    #[cfg(target_os = "windows")]
    {
        let abs = fs::canonicalize(&probe_dir).unwrap_or(probe_dir);
        let drive = abs
            .to_string_lossy()
            .chars()
            .next()
            .filter(|c| c.is_ascii_alphabetic())
            .unwrap_or('C');
        let ps = format!("(Get-PSDrive -Name '{drive}').Free");
        let output = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps])
            .output()
            .map_err(|e| ModelDownloadError::io(format!("failed to query disk space: {e}")))?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        stdout
            .trim()
            .parse::<u64>()
            .map_err(|e| ModelDownloadError::io(format!("failed to parse free disk bytes: {e}")))
    }

    #[cfg(not(any(unix, target_os = "windows")))]
    {
        let _ = probe_dir;
        Err(ModelDownloadError::io(
            "disk space detection is not supported on this platform",
        ))
    }
}

/// Preflight check ensuring `models_dir` has at least `required_bytes * 1.15` free.
/// Must be called BEFORE creating `.part` files or issuing HTTP requests.
pub fn check_disk_space_preflight(
    models_dir: &Path,
    required_bytes: u64,
) -> Result<DiskPreflightResult, ModelDownloadError> {
    let needed = required_bytes_with_margin(required_bytes);
    if needed == 0 {
        return Ok(DiskPreflightResult {
            available_bytes: available_disk_bytes(models_dir).unwrap_or(u64::MAX),
            required_bytes: 0,
        });
    }

    let available = available_disk_bytes(models_dir)?;
    if available < needed {
        return Err(ModelDownloadError::insufficient_disk_space(
            available, needed,
        ));
    }

    Ok(DiskPreflightResult {
        available_bytes: available,
        required_bytes: needed,
    })
}

fn hex_encode_lower(bytes: &[u8]) -> String {
    const LUT: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(LUT[(b >> 4) as usize] as char);
        out.push(LUT[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn normalize_sha256_hex(expected: &str) -> Option<String> {
    let trimmed = expected.trim().to_ascii_lowercase();
    if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(trimmed)
    } else {
        None
    }
}

/// Computes lowercase hex SHA-256 of a file using streaming 64 KiB reads.
pub fn compute_file_sha256(path: &Path) -> Result<String, ModelDownloadError> {
    let mut file = fs::File::open(path).map_err(|e| {
        ModelDownloadError::io(format!("failed to open {} for hashing: {e}", path.display()))
    })?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| {
            ModelDownloadError::io(format!("failed to read {} for hashing: {e}", path.display()))
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex_encode_lower(&hasher.finalize()))
}

fn feed_existing_part_into_hasher(
    part_path: &Path,
    hasher: &mut Sha256,
) -> Result<u64, ModelDownloadError> {
    let mut file = fs::File::open(part_path).map_err(|e| {
        ModelDownloadError::io(format!("failed to open existing .part for hashing: {e}"))
    })?;
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let n = file.read(&mut buf).map_err(|e| {
            ModelDownloadError::io(format!("failed to read existing .part for hashing: {e}"))
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    Ok(total)
}

fn update_progress<F>(
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    model_id: &str,
    f: F,
) where
    F: FnOnce(&mut ModelPullProgress),
{
    if let Ok(mut g) = pulls_map.lock() {
        let entry = g
            .entry(model_id.to_string())
            .or_insert_with(|| ModelPullProgress {
                model: model_id.to_string(),
                status: "downloading".to_string(),
                message: String::new(),
                downloaded_bytes: 0,
                total_bytes: 0,
                percent: 0,
                speed_bps: 0,
                resumable: true,
                error: None,
                error_code: None,
                available_disk_bytes: None,
                required_disk_bytes: None,
                shortfall_bytes: None,
                updated_at: now_ms(),
            });
        f(entry);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParsedContentRange {
    pub start: u64,
    pub end: u64,
    pub total: Option<u64>,
}

/// Strictly parses `Content-Range: bytes <start>-<end>/<total>` (where `<total>` is numeric or `*`).
/// Rejects malformed values, `end < start`, and `end + 1 > total`.
pub fn parse_content_range(header_val: &str) -> Option<ParsedContentRange> {
    let trimmed = header_val.trim();
    if trimmed.len() <= 6 || !trimmed[..6].eq_ignore_ascii_case("bytes ") {
        return None;
    }
    let rest = &trimmed[6..];
    let mut slash_parts = rest.split('/');
    let range_part = slash_parts.next()?;
    let total_part = slash_parts.next()?;
    if slash_parts.next().is_some() {
        return None;
    }

    let mut dash_parts = range_part.split('-');
    let start_str = dash_parts.next()?;
    let end_str = dash_parts.next()?;
    if dash_parts.next().is_some() {
        return None;
    }

    if start_str.is_empty()
        || end_str.is_empty()
        || !start_str.bytes().all(|b| b.is_ascii_digit())
        || !end_str.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }

    let start: u64 = start_str.parse().ok()?;
    let end: u64 = end_str.parse().ok()?;
    if end < start {
        return None;
    }

    let total = if total_part == "*" {
        None
    } else {
        if total_part.is_empty() || !total_part.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let t: u64 = total_part.parse().ok()?;
        let end_plus_one = end.checked_add(1)?;
        if end_plus_one > t {
            return None;
        }
        Some(t)
    };

    Some(ParsedContentRange { start, end, total })
}

fn validate_expected_sha256_option(
    options: &DownloadFileOptions,
) -> Result<Option<String>, ModelDownloadError> {
    match options.expected_sha256.as_deref() {
        Some(raw) => match normalize_sha256_hex(raw) {
            Some(norm) => Ok(Some(norm)),
            None => Err(ModelDownloadError::invalid_sha256_format(raw.trim())),
        },
        None => {
            if options.require_trusted_sha256 {
                Err(ModelDownloadError::missing_trusted_sha256())
            } else {
                Ok(None)
            }
        }
    }
}

fn check_single_path_lexical_and_leaf(path: &Path, label: &str) -> Result<(), ModelDownloadError> {
    let raw = path.to_string_lossy();
    if raw.is_empty() || raw.contains('\0') {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "empty or NUL-containing {label} path rejected"
        )));
    }
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "path traversal ('..') rejected in {label}: {}",
                path.display()
            )));
        }
    }
    if path.file_name().is_none() {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "{label} must point to a file: {}",
            path.display()
        )));
    }
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "symlink rejected at {label}: {}",
                    path.display()
                )));
            }
            if meta.is_dir() {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "directory rejected at {label}: {}",
                    path.display()
                )));
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => {
            return Err(ModelDownloadError::io(format!(
                "failed to stat {label} {}: {e}",
                path.display()
            )));
        }
    }
    Ok(())
}

fn check_path_under_allowed_root(
    path: &Path,
    allowed_root: &Path,
    label: &str,
) -> Result<(), ModelDownloadError> {
    let parent = path.parent().ok_or_else(|| {
        ModelDownloadError::invalid_model_path(format!(
            "{label} has no parent directory: {}",
            path.display()
        ))
    })?;

    if !allowed_root.exists() {
        // Root does not exist yet: require lexical containment and check no existing ancestor
        // between `allowed_root` and `path` is a symlink.
        let rel = path.strip_prefix(allowed_root).map_err(|_| {
            ModelDownloadError::invalid_model_path(format!(
                "{label} {} is outside allowed_root_dir {}",
                path.display(),
                allowed_root.display()
            ))
        })?;
        let mut cur = allowed_root.to_path_buf();
        for comp in rel.components() {
            cur.push(comp);
            if let Ok(meta) = fs::symlink_metadata(&cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected along {label} path: {}",
                        cur.display()
                    )));
                }
            }
        }
        return Ok(());
    }

    let canon_root = fs::canonicalize(allowed_root).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to canonicalize allowed_root_dir {}: {e}",
            allowed_root.display()
        ))
    })?;

    // Check every intermediate component strictly under `allowed_root` (or `canon_root`) for symlinks.
    if let Ok(rel) = path.strip_prefix(allowed_root) {
        let mut cur = allowed_root.to_path_buf();
        for comp in rel.components() {
            cur.push(comp);
            if let Ok(meta) = fs::symlink_metadata(&cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected in intermediate path component for {label}: {}",
                        cur.display()
                    )));
                }
            }
        }
    } else if let Ok(rel) = path.strip_prefix(&canon_root) {
        let mut cur = canon_root.clone();
        for comp in rel.components() {
            cur.push(comp);
            if let Ok(meta) = fs::symlink_metadata(&cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected in intermediate path component for {label}: {}",
                        cur.display()
                    )));
                }
            }
        }
    } else {
        // Walk upward from `path` until reaching `canon_root`; reject any symlink before `canon_root`.
        let mut cursor = Some(path);
        let mut reached_root = false;
        while let Some(cur) = cursor {
            if let Ok(meta) = fs::symlink_metadata(cur) {
                if meta.file_type().is_symlink() {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "symlink rejected along {label}: {}",
                        cur.display()
                    )));
                }
            }
            if let Ok(canon_cur) = fs::canonicalize(cur) {
                if canon_cur == canon_root {
                    reached_root = true;
                    break;
                }
                if !canon_cur.starts_with(&canon_root) {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "{label} {} escapes allowed_root_dir {}",
                        path.display(),
                        canon_root.display()
                    )));
                }
            }
            cursor = cur.parent();
        }
        if !reached_root {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "{label} {} is outside allowed_root_dir {}",
                path.display(),
                canon_root.display()
            )));
        }
    }

    // Verify the deepest existing ancestor of `parent` (or `parent` itself when it exists)
    // canonicalizes strictly inside `canon_root`.
    let existing_parent = nearest_existing_dir(parent).ok_or_else(|| {
        ModelDownloadError::invalid_model_path(format!(
            "{label} parent {} has no existing ancestor",
            parent.display()
        ))
    })?;
    let canon_existing_parent = fs::canonicalize(&existing_parent).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to canonicalize parent {} for {label}: {e}",
            existing_parent.display()
        ))
    })?;
    if !canon_existing_parent.starts_with(&canon_root) {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "{label} parent {} escapes allowed_root_dir {}",
            canon_existing_parent.display(),
            canon_root.display()
        )));
    }

    Ok(())
}

/// Validates both `final_path` and `part_path` BEFORE any read/write/rename:
/// - Rejects `..` components lexically;
/// - Rejects symlinks (and directories) at `final_path`, `part_path`, and every intermediate
///   path component under `allowed_root_dir`;
/// - Verifies canonicalized parent directory is strictly inside canonicalized `allowed_root_dir`.
pub fn validate_target_file_boundary(
    final_path: &Path,
    part_path: &Path,
    allowed_root_dir: Option<&Path>,
) -> Result<(), ModelDownloadError> {
    check_single_path_lexical_and_leaf(final_path, "final_path")?;
    check_single_path_lexical_and_leaf(part_path, "part_path")?;

    if let Some(root) = allowed_root_dir {
        check_path_under_allowed_root(final_path, root, "final_path")?;
        check_path_under_allowed_root(part_path, root, "part_path")?;
    }
    Ok(())
}

/// Safely writes `.complete.json` inside `target_dir` after validating both `.complete.json`
/// and its staging `.complete.json.part` against `allowed_root_dir` via `validate_target_file_boundary`.
pub fn write_complete_marker_safe(
    target_dir: &Path,
    allowed_root_dir: &Path,
    payload: &str,
) -> Result<PathBuf, ModelDownloadError> {
    let marker_path = target_dir.join(".complete.json");
    let marker_part = target_dir.join(".complete.json.part");
    validate_target_file_boundary(&marker_path, &marker_part, Some(allowed_root_dir))?;
    fs::write(&marker_part, payload).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to write staging marker {}: {e}",
            marker_part.display()
        ))
    })?;
    if let Err(e) = validate_target_file_boundary(&marker_path, &marker_part, Some(allowed_root_dir))
    {
        let _ = fs::remove_file(&marker_part);
        return Err(e);
    }
    fs::rename(&marker_part, &marker_path).map_err(|e| {
        let _ = fs::remove_file(&marker_part);
        ModelDownloadError::io(format!(
            "failed to finalize marker {}: {e}",
            marker_path.display()
        ))
    })?;
    Ok(marker_path)
}

/// Pure-Rust archive entry path boundary validator (zip-slip / tar-slip defense).
/// Rejects empty names, NUL bytes, backslashes, absolute paths, Windows drive prefixes,
/// and `..` parent traversal segments.
pub fn validate_archive_entry_paths(entries: &[&str]) -> Result<(), ModelDownloadError> {
    for &raw_entry in entries {
        if raw_entry.is_empty() {
            return Err(ModelDownloadError::invalid_model_path(
                "empty archive entry path rejected",
            ));
        }
        if raw_entry.contains('\0') {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "NUL byte rejected in archive entry path: {raw_entry:?}"
            )));
        }
        if raw_entry.contains('\\') {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "backslash rejected in archive entry path: {raw_entry}"
            )));
        }
        if raw_entry.starts_with('/') {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "absolute archive entry path rejected: {raw_entry}"
            )));
        }
        let bytes = raw_entry.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "Windows drive prefix rejected in archive entry path: {raw_entry}"
            )));
        }
        for segment in raw_entry.split('/') {
            if segment == ".." {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "parent traversal ('..') rejected in archive entry path: {raw_entry}"
                )));
            }
        }
        let p = Path::new(raw_entry);
        if p.is_absolute() {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "absolute archive entry path rejected: {raw_entry}"
            )));
        }
        for comp in p.components() {
            match comp {
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err(ModelDownloadError::invalid_model_path(format!(
                        "unsafe path component rejected in archive entry path: {raw_entry}"
                    )));
                }
                Component::Normal(_) | Component::CurDir => {}
            }
        }
    }
    Ok(())
}

/// Pure-Rust `.zip` Central Directory inspector (reads EOCD + CDFH entries without extracting).
pub fn inspect_zip_central_directory_entries(
    zip_path: &Path,
) -> Result<Vec<String>, ModelDownloadError> {
    const EOCD_SIG: [u8; 4] = [0x50, 0x4b, 0x05, 0x06];
    const CDFH_SIG: [u8; 4] = [0x50, 0x4b, 0x01, 0x02];

    let mut file = fs::File::open(zip_path).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to open zip archive {} for inspection: {e}",
            zip_path.display()
        ))
    })?;
    let file_len = file
        .metadata()
        .map_err(|e| ModelDownloadError::io(format!("failed to stat zip archive: {e}")))?
        .len();
    if file_len < 22 {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "invalid zip archive (too small: {file_len} bytes): {}",
            zip_path.display()
        )));
    }

    let search_len = file_len.min(22 + 65_535) as usize;
    let search_start = file_len - (search_len as u64);
    file.seek(SeekFrom::Start(search_start))
        .map_err(|e| ModelDownloadError::io(format!("failed to seek zip EOCD: {e}")))?;
    let mut tail = vec![0u8; search_len];
    file.read_exact(&mut tail)
        .map_err(|e| ModelDownloadError::io(format!("failed to read zip EOCD window: {e}")))?;

    let mut eocd_pos: Option<usize> = None;
    for i in (0..=search_len - 22).rev() {
        if tail[i..i + 4] == EOCD_SIG {
            let comment_len = u16::from_le_bytes([tail[i + 20], tail[i + 21]]) as usize;
            if i + 22 + comment_len == search_len {
                eocd_pos = Some(i);
                break;
            }
        }
    }
    let eocd = eocd_pos.ok_or_else(|| {
        ModelDownloadError::invalid_model_path(format!(
            "zip End of Central Directory not found: {}",
            zip_path.display()
        ))
    })?;

    let total_entries = u16::from_le_bytes([tail[eocd + 10], tail[eocd + 11]]);
    let cd_size = u32::from_le_bytes([
        tail[eocd + 12],
        tail[eocd + 13],
        tail[eocd + 14],
        tail[eocd + 15],
    ]) as u64;
    let cd_offset = u32::from_le_bytes([
        tail[eocd + 16],
        tail[eocd + 17],
        tail[eocd + 18],
        tail[eocd + 19],
    ]) as u64;

    if total_entries == u16::MAX || cd_size == u32::MAX as u64 || cd_offset == u32::MAX as u64 {
        return Err(ModelDownloadError::invalid_model_path(
            "ZIP64 central directory is not supported by archive boundary validator",
        ));
    }
    let cd_end = cd_offset.checked_add(cd_size).ok_or_else(|| {
        ModelDownloadError::invalid_model_path("zip central directory bounds overflow")
    })?;
    if cd_end > file_len {
        return Err(ModelDownloadError::invalid_model_path(
            "zip central directory exceeds archive file length",
        ));
    }

    file.seek(SeekFrom::Start(cd_offset))
        .map_err(|e| ModelDownloadError::io(format!("failed to seek zip central directory: {e}")))?;
    let mut cd_buf = vec![0u8; cd_size as usize];
    file.read_exact(&mut cd_buf)
        .map_err(|e| ModelDownloadError::io(format!("failed to read zip central directory: {e}")))?;

    let mut entries = Vec::with_capacity(total_entries as usize);
    let mut pos = 0usize;
    for _ in 0..total_entries {
        if pos + 46 > cd_buf.len() || cd_buf[pos..pos + 4] != CDFH_SIG {
            return Err(ModelDownloadError::invalid_model_path(
                "corrupted or truncated zip central directory file header",
            ));
        }
        let version_made_by = cd_buf[pos + 5];
        let name_len = u16::from_le_bytes([cd_buf[pos + 28], cd_buf[pos + 29]]) as usize;
        let extra_len = u16::from_le_bytes([cd_buf[pos + 30], cd_buf[pos + 31]]) as usize;
        let comment_len = u16::from_le_bytes([cd_buf[pos + 32], cd_buf[pos + 33]]) as usize;
        let ext_attr = u32::from_le_bytes([
            cd_buf[pos + 38],
            cd_buf[pos + 39],
            cd_buf[pos + 40],
            cd_buf[pos + 41],
        ]);
        let next_pos = pos
            .checked_add(46)
            .and_then(|v| v.checked_add(name_len))
            .and_then(|v| v.checked_add(extra_len))
            .and_then(|v| v.checked_add(comment_len))
            .ok_or_else(|| ModelDownloadError::invalid_model_path("zip entry length overflow"))?;
        if next_pos > cd_buf.len() {
            return Err(ModelDownloadError::invalid_model_path(
                "zip central directory entry exceeds central directory bounds",
            ));
        }
        let name_bytes = &cd_buf[pos + 46..pos + 46 + name_len];
        if name_bytes.contains(&0) {
            return Err(ModelDownloadError::invalid_model_path(
                "NUL byte rejected in zip archive entry name",
            ));
        }
        if version_made_by == 3 && ((ext_attr >> 16) & 0o170000) == 0o120000 {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "symlink entry rejected in zip archive: {}",
                String::from_utf8_lossy(name_bytes)
            )));
        }
        entries.push(String::from_utf8_lossy(name_bytes).into_owned());
        pos = next_pos;
    }

    Ok(entries)
}

/// Inspects a `.zip` archive's Central Directory and validates all entry paths BEFORE extraction.
pub fn validate_zip_archive_entries(zip_path: &Path) -> Result<Vec<String>, ModelDownloadError> {
    let entries = inspect_zip_central_directory_entries(zip_path)?;
    let refs: Vec<&str> = entries.iter().map(String::as_str).collect();
    validate_archive_entry_paths(&refs)?;
    Ok(entries)
}

/// Lists entries inside a `.tar` / `.tar.bz2` / `.tar.gz` archive via `tar -tf` without extracting.
pub fn inspect_tar_archive_entries(
    archive_path: &Path,
) -> Result<Vec<String>, ModelDownloadError> {
    let tar_cmd = if cfg!(target_os = "windows") {
        "tar.exe"
    } else {
        "tar"
    };
    let mut cmd = std::process::Command::new(tar_cmd);
    cmd.args(["-tf"]).arg(archive_path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to inspect tar archive {} with {tar_cmd} -tf: {e}",
            archive_path.display()
        ))
    })?;
    if !output.status.success() {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "failed to list tar archive {} (exit status {}): {}",
            archive_path.display(),
            output.status,
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let entries: Vec<String> = stdout
        .lines()
        .map(|l| l.trim_end_matches('\r'))
        .filter(|l| !l.is_empty())
        .map(ToString::to_string)
        .collect();
    Ok(entries)
}

/// Lists and validates all entry paths in a `.tar` / `.tar.bz2` / `.tar.gz` archive BEFORE extraction.
pub fn validate_tar_archive_entries(
    archive_path: &Path,
) -> Result<Vec<String>, ModelDownloadError> {
    let entries = inspect_tar_archive_entries(archive_path)?;
    let refs: Vec<&str> = entries.iter().map(String::as_str).collect();
    validate_archive_entry_paths(&refs)?;
    Ok(entries)
}

/// Hardened single-file resumable downloader with:
/// - Strict SHA-256 format & trusted digest enforcement BEFORE any FS or HTTP action
/// - Target path boundary & symlink escape defense on `final_path`, `part_path`, and intermediates
/// - Pre-existing `final_path` verification (never blindly trusting unverified files on disk)
/// - Disk-space preflight BEFORE creating `.part` or issuing any HTTP request
/// - Strict HTTP `206` `Content-Range` parsing, `416` stale `.part` truncate + single byte-0 retry,
///   and `200` truncate reset
/// - Exact final byte length & streaming SHA-256 verification before atomic `fs::rename(&part_path, final_path)`
#[allow(clippy::too_many_arguments)]
pub async fn download_file_resumable_hardened(
    client: &Client,
    url: &str,
    final_path: &Path,
    display_name: &str,
    task_id: &str,
    completed_prefix: u64,
    total_all: u64,
    pulls_map: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    options: &DownloadFileOptions,
) -> Result<VerifiedDownloadResult, ModelDownloadError> {
    // 0. Validate expected SHA-256 format & trusted digest requirement BEFORE any FS/HTTP work.
    let normalized_expected_sha256 = validate_expected_sha256_option(options)?;
    let cancel_start_gen = current_cancel_generation(task_id);
    let fs_lock = model_fs_lock(task_id);

    // 1. Validate BOTH `final_path` and `part_path` BEFORE any read/write/rename.
    let part_path = PathBuf::from(format!("{}.part", final_path.display()));
    validate_target_file_boundary(final_path, &part_path, options.allowed_root_dir.as_deref())?;

    // 2. Verify ALREADY-EXISTING `final_path` (never blindly trust pre-existing files on disk).
    match fs::symlink_metadata(final_path) {
        Ok(meta) => {
            // `validate_target_file_boundary` already rejected symlinks and directories.
            let existing_len = meta.len();
            let actual_sha256 = compute_file_sha256(final_path)?;

            let size_ok = match options.expected_size_bytes {
                Some(exp_len) => existing_len == exp_len,
                None => true,
            };
            let sha_ok = match normalized_expected_sha256.as_deref() {
                Some(exp_sha) => actual_sha256 == exp_sha,
                None => true,
            };
            let has_verifiable_constraint =
                options.expected_size_bytes.is_some() || normalized_expected_sha256.is_some();

            if (has_verifiable_constraint && size_ok && sha_ok)
                || (!has_verifiable_constraint && options.verify_existing_only)
            {
                return Ok(VerifiedDownloadResult {
                    bytes_written: existing_len,
                    sha256: actual_sha256,
                    resumed_from_bytes: 0,
                    reset_due_to_416: false,
                    reset_due_to_200: false,
                    skipped_existing_verified: true,
                });
            }

            if options.verify_existing_only {
                if let Some(exp_len) = options.expected_size_bytes {
                    if !size_ok {
                        return Err(ModelDownloadError::size_mismatch(exp_len, existing_len));
                    }
                }
                if let Some(exp_sha) = normalized_expected_sha256 {
                    return Err(ModelDownloadError::sha256_mismatch(exp_sha, actual_sha256));
                }
            }

            // Corrupted / size-mismatched / SHA-256-mismatched / unverifiable pre-existing file:
            // quarantine/delete before re-downloading cleanly.
            fs::remove_file(final_path).map_err(|e| {
                ModelDownloadError::io(format!(
                    "failed to remove corrupted existing file {}: {e}",
                    final_path.display()
                ))
            })?;
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if options.verify_existing_only {
                return Err(ModelDownloadError::io(format!(
                    "existing file not found for verification: {}",
                    final_path.display()
                )));
            }
        }
        Err(e) => {
            return Err(ModelDownloadError::io(format!(
                "failed to stat existing file {}: {e}",
                final_path.display()
            )));
        }
    }

    let existing_part = fs::symlink_metadata(&part_path)
        .map(|m| m.len())
        .unwrap_or(0);

    // 3. Disk-space preflight BEFORE touching `.part` or issuing any HTTP request.
    let effective_required = options.expected_size_bytes.or(options.required_bytes);
    let preflight_required = match effective_required {
        Some(req) => req.saturating_sub(existing_part),
        None if total_all > completed_prefix => {
            total_all.saturating_sub(completed_prefix.saturating_add(existing_part))
        }
        None => 0,
    };
    let preflight_dir = final_path.parent().unwrap_or_else(|| Path::new("."));
    check_disk_space_preflight(preflight_dir, preflight_required)?;

    // 4. Issue initial HTTP request (with Range header if resuming from `.part`).
    let sent_range = existing_part > 0;
    let mut req = client.get(url);
    if sent_range {
        req = req.header("Range", format!("bytes={existing_part}-"));
    }

    let mut res = req
        .send()
        .await
        .map_err(|e| ModelDownloadError::network(format!("下载 {display_name} 失败：{e}")))?;

    let mut status = res.status();
    let mut reset_due_to_416 = false;
    let mut reset_due_to_200 = false;

    // 5. Handle HTTP 416 Range Not Satisfiable -> delete stale `.part` and retry ONCE from byte 0.
    if status == StatusCode::RANGE_NOT_SATISFIABLE && sent_range {
        {
            let _fs_guard = fs_lock
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let _ = fs::remove_file(&part_path);
        }
        reset_due_to_416 = true;
        // WP2-04: Re-run disk-space preflight for full payload before retrying from byte 0.
        if let Some(known_full) = options.expected_size_bytes.or(options.required_bytes) {
            check_disk_space_preflight(preflight_dir, known_full)?;
        }
        res = client
            .get(url)
            .send()
            .await
            .map_err(|e| ModelDownloadError::network(format!("重试下载 {display_name} 失败：{e}")))?;
        status = res.status();
    }

    if !status.is_success() && status != StatusCode::PARTIAL_CONTENT {
        return Err(ModelDownloadError::http_status(
            display_name,
            status.as_u16(),
        ));
    }

    // 6. Strict Content-Range & resume offset validation on HTTP 206 Partial Content.
    let mut content_range_total: Option<u64> = None;
    let mut expected_206_chunk_len: Option<u64> = None;
    if status == StatusCode::PARTIAL_CONTENT {
        let expected_offset = if sent_range && !reset_due_to_416 {
            existing_part
        } else {
            0
        };
        let raw_cr = match res
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
        {
            Some(v) => v,
            None => {
                let _ = fs::remove_file(&part_path);
                return Err(ModelDownloadError::invalid_content_range(
                    "HTTP 206 Partial Content response is missing Content-Range header",
                ));
            }
        };
        let parsed = match parse_content_range(raw_cr) {
            Some(p) => p,
            None => {
                let _ = fs::remove_file(&part_path);
                return Err(ModelDownloadError::invalid_content_range(format!(
                    "Malformed or invalid Content-Range header on HTTP 206: {raw_cr}"
                )));
            }
        };
        if parsed.start != expected_offset {
            let _ = fs::remove_file(&part_path);
            return Err(ModelDownloadError::invalid_content_range(format!(
                "Content-Range start offset {} does not match existing .part offset {}",
                parsed.start, expected_offset
            )));
        }
        if let (Some(cr_total), Some(exp_size)) = (parsed.total, options.expected_size_bytes) {
            if cr_total != exp_size {
                let _ = fs::remove_file(&part_path);
                return Err(ModelDownloadError::invalid_content_range(format!(
                    "Content-Range total {cr_total} conflicts with expected_size_bytes {exp_size}"
                )));
            }
        }
        content_range_total = parsed.total;
        expected_206_chunk_len = (parsed.end - parsed.start).checked_add(1);
    }

    // 7. Determine append vs truncate mode.
    // If server answered 200 OK to a ranged request, truncate `.part` from byte 0 instead of appending!
    let append_mode = if reset_due_to_416 {
        false
    } else if sent_range && status == StatusCode::PARTIAL_CONTENT {
        true
    } else {
        if sent_range && status == StatusCode::OK {
            reset_due_to_200 = true;
        }
        false
    };

    // WP2-04: When 416 or 200 forces a full restart from byte 0 (or response reveals a larger
    // Content-Length than initial preflight), re-run disk-space preflight BEFORE writing the body.
    let response_content_len = res.content_length();
    if reset_due_to_416 || reset_due_to_200 || !append_mode {
        let full_required = options
            .expected_size_bytes
            .or(content_range_total)
            .or(response_content_len)
            .or(options.required_bytes)
            .unwrap_or(0);
        if reset_due_to_416 || reset_due_to_200 || full_required > preflight_required {
            check_disk_space_preflight(preflight_dir, full_required)?;
        }
    }

    let mut hasher = Sha256::new();
    let (resumed_from_bytes, mut file_opt) = {
        let _fs_guard = fs_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if is_download_cancelled(task_id, cancel_start_gen, pulls_map) {
            let _ = fs::remove_file(&part_path);
            return Err(ModelDownloadError::cancelled(task_id));
        }
        if let Some(parent) = final_path.parent() {
            fs::create_dir_all(parent).map_err(|e| {
                ModelDownloadError::io(format!("failed to create dir {}: {e}", parent.display()))
            })?;
        }
        // Re-validate boundary now that parent directory definitely exists on disk.
        validate_target_file_boundary(final_path, &part_path, options.allowed_root_dir.as_deref())?;

        let resumed = if append_mode {
            feed_existing_part_into_hasher(&part_path, &mut hasher)?
        } else {
            0
        };

        let opened = if append_mode {
            fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&part_path)
                .map_err(|e| ModelDownloadError::io(e.to_string()))?
        } else {
            fs::OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&part_path)
                .map_err(|e| ModelDownloadError::io(e.to_string()))?
        };
        (resumed, Some(opened))
    };

    let expected_total = options.expected_size_bytes.or(content_range_total);
    let mut file_bytes = resumed_from_bytes;
    let mut streamed_bytes = 0u64;
    let mut stream = res.bytes_stream();
    let mut last_tick = Instant::now();
    let mut tick_bytes = 0u64;

    update_progress(pulls_map, task_id, |st| {
        st.message = display_name.to_string();
        st.downloaded_bytes = completed_prefix + file_bytes;
        if total_all > 0 {
            st.total_bytes = total_all;
            st.percent = (((completed_prefix + file_bytes) * 100) / total_all).min(99);
        }
        st.resumable = true;
        st.updated_at = now_ms();
    });

    while let Some(chunk) = stream.next().await {
        let data = chunk
            .map_err(|e| ModelDownloadError::network(format!("读取 {display_name} 中断：{e}")))?;
        let next_total = file_bytes.saturating_add(data.len() as u64);
        let next_streamed = streamed_bytes.saturating_add(data.len() as u64);

        {
            let _fs_guard = fs_lock
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if is_download_cancelled(task_id, cancel_start_gen, pulls_map) {
                drop(file_opt.take());
                let _ = fs::remove_file(&part_path);
                return Err(ModelDownloadError::cancelled(task_id));
            }
            if let Some(exp_chunk) = expected_206_chunk_len {
                if next_streamed > exp_chunk {
                    drop(file_opt.take());
                    let _ = fs::remove_file(&part_path);
                    return Err(ModelDownloadError::size_mismatch(exp_chunk, next_streamed));
                }
            }
            if let Some(exp_total) = expected_total {
                if next_total > exp_total {
                    drop(file_opt.take());
                    let _ = fs::remove_file(&part_path);
                    return Err(ModelDownloadError::size_mismatch(exp_total, next_total));
                }
            }
            if let Some(f) = file_opt.as_mut() {
                f.write_all(&data)
                    .map_err(|e| ModelDownloadError::io(e.to_string()))?;
                f.flush()
                    .map_err(|e| ModelDownloadError::io(e.to_string()))?;
            }
        }

        hasher.update(&data);
        file_bytes = next_total;
        streamed_bytes = next_streamed;
        tick_bytes += data.len() as u64;

        let elapsed = last_tick.elapsed().as_secs_f64();
        let speed = if elapsed >= 0.25 {
            let s = (tick_bytes as f64 / elapsed) as u64;
            last_tick = Instant::now();
            tick_bytes = 0;
            Some(s)
        } else {
            None
        };
        update_progress(pulls_map, task_id, |st| {
            if st.status == "cancelled" {
                return;
            }
            st.message = display_name.to_string();
            st.downloaded_bytes = completed_prefix + file_bytes;
            if total_all > 0 {
                st.total_bytes = total_all;
                st.percent = (((completed_prefix + file_bytes) * 100) / total_all).min(99);
            }
            if let Some(s) = speed {
                st.speed_bps = s;
            }
            st.resumable = true;
            st.updated_at = now_ms();
        });
    }

    // 8 & 9. Synchronized finalization under per-model FS lock:
    // check active cancellation, enforce BOTH 206 range-length AND final-length,
    // verify SHA-256, re-validate boundary, and atomically rename `.part` -> `final_path`.
    let actual_sha256 = {
        let _fs_guard = fs_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(mut f) = file_opt.take() {
            let _ = f.flush();
        }
        if is_download_cancelled(task_id, cancel_start_gen, pulls_map) {
            let _ = fs::remove_file(&part_path);
            return Err(ModelDownloadError::cancelled(task_id));
        }

        let actual_part_len = fs::symlink_metadata(&part_path)
            .map(|m| m.len())
            .map_err(|e| {
                ModelDownloadError::io(format!("failed to stat .part after download: {e}"))
            })?;

        // WP2-02: Enforce BOTH (a) HTTP 206 range-length AND (b) final total length independently.
        if let Some(exp_chunk) = expected_206_chunk_len {
            if streamed_bytes != exp_chunk {
                let _ = fs::remove_file(&part_path);
                return Err(ModelDownloadError::size_mismatch(exp_chunk, streamed_bytes));
            }
        }
        if let Some(exp_total) = expected_total {
            if file_bytes != exp_total || actual_part_len != exp_total {
                let _ = fs::remove_file(&part_path);
                return Err(ModelDownloadError::size_mismatch(exp_total, actual_part_len));
            }
        }

        let digest = hex_encode_lower(&hasher.finalize());
        if let Some(exp_sha) = normalized_expected_sha256 {
            if exp_sha != digest {
                // Quarantine / immediately delete corrupted `.part`, NEVER create `final_path`.
                let _ = fs::remove_file(&part_path);
                return Err(ModelDownloadError::sha256_mismatch(exp_sha, digest));
            }
        }

        // Re-validate boundary immediately before atomic rename.
        validate_target_file_boundary(final_path, &part_path, options.allowed_root_dir.as_deref())?;
        fs::rename(&part_path, final_path).map_err(|e| ModelDownloadError::io(e.to_string()))?;
        digest
    };

    Ok(VerifiedDownloadResult {
        bytes_written: file_bytes,
        sha256: actual_sha256,
        resumed_from_bytes,
        reset_due_to_416,
        reset_due_to_200,
        skipped_existing_verified: false,
    })
}

fn validate_safe_subdir_name(subdir: &str) -> Result<(), ModelDownloadError> {
    if subdir.is_empty()
        || subdir.contains("..")
        || subdir.contains('/')
        || subdir.contains('\\')
        || subdir.contains('\0')
    {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "invalid model local_subdir: {subdir}"
        )));
    }
    Ok(())
}

async fn abort_and_await_task(
    model_id: &str,
    handle: JoinHandle<()>,
) -> Result<bool, ModelDownloadError> {
    let was_active = !handle.is_finished();
    handle.abort();
    match tokio::time::timeout(std::time::Duration::from_secs(2), handle).await {
        Ok(_join_result) => Ok(was_active),
        Err(_elapsed) => Err(ModelDownloadError::task_stop_timeout(model_id)),
    }
}

/// Computes total regular-file bytes inside `dir` using `symlink_metadata` exclusively
/// (never follows symlinks). Must ONLY be invoked after target path canonical containment
/// and symlink-escape validation succeed inside `models_dir`.
fn dir_size_bytes(dir: &Path) -> u64 {
    let mut total = 0u64;
    fn walk(p: &Path, total: &mut u64) {
        if let Ok(entries) = fs::read_dir(p) {
            for e in entries.flatten() {
                let ep = e.path();
                if let Ok(meta) = fs::symlink_metadata(&ep) {
                    if meta.file_type().is_symlink() {
                        continue;
                    }
                    if meta.is_dir() {
                        walk(&ep, total);
                    } else if meta.is_file() {
                        *total = total.saturating_add(meta.len());
                    }
                }
            }
        }
    }
    if let Ok(meta) = fs::symlink_metadata(dir) {
        if !meta.file_type().is_symlink() && meta.is_dir() {
            walk(dir, &mut total);
        }
    }
    total
}

fn remove_part_files_in_dir(dir: &Path) -> Result<usize, ModelDownloadError> {
    let mut removed = 0usize;
    fn walk(p: &Path, removed: &mut usize) -> Result<(), ModelDownloadError> {
        let entries = fs::read_dir(p).map_err(|e| {
            ModelDownloadError::cleanup_failed(format!(
                "failed to read directory {} during cancel cleanup: {e}",
                p.display()
            ))
        })?;
        for entry_res in entries {
            let entry = entry_res.map_err(|e| {
                ModelDownloadError::cleanup_failed(format!(
                    "failed to iterate directory {} during cancel cleanup: {e}",
                    p.display()
                ))
            })?;
            let ep = entry.path();
            let meta = fs::symlink_metadata(&ep).map_err(|e| {
                ModelDownloadError::cleanup_failed(format!(
                    "failed to stat {} during cancel cleanup: {e}",
                    ep.display()
                ))
            })?;
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                walk(&ep, removed)?;
            } else if ep.extension().and_then(|x| x.to_str()) == Some("part") {
                fs::remove_file(&ep).map_err(|e| {
                    ModelDownloadError::cleanup_failed(format!(
                        "failed to remove partial file {}: {e}",
                        ep.display()
                    ))
                })?;
                *removed += 1;
            }
        }
        Ok(())
    }
    match fs::symlink_metadata(dir) {
        Ok(meta) => {
            if !meta.file_type().is_symlink() && meta.is_dir() {
                walk(dir, &mut removed)?;
            }
            Ok(removed)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(0),
        Err(e) => Err(ModelDownloadError::cleanup_failed(format!(
            "failed to stat model directory {} during cancel cleanup: {e}",
            dir.display()
        ))),
    }
}

/// Aborts any active pull for `model_id`, awaits task termination before removing `.part` files,
/// and marks progress as `"cancelled"` ONLY when an active task was aborted or `.part` files were removed.
/// When neither occurred, leaves `pulls` untouched so `"cancelled"` is never falsely recorded (`R03`).
pub async fn cancel_pull(
    models_dir: &Path,
    model_id: &str,
    pulls: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    tasks: &Arc<StdMutex<HashMap<String, JoinHandle<()>>>>,
) -> Result<CancelPullResult, ModelDownloadError> {
    let trimmed = model_id.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "invalid model id: {model_id}"
        )));
    }

    let canonical = canonical_model_key(trimmed);

    // R05: Signal active download tasks and await termination BEFORE touching `.part` files.
    bump_cancel_generation(&canonical);
    let active_handle = {
        let mut guard = tasks
            .lock()
            .map_err(|_| ModelDownloadError::io("failed to lock tasks state"))?;
        guard
            .remove(&canonical)
            .or_else(|| (canonical != trimmed).then(|| guard.remove(trimmed)).flatten())
    };
    let aborted_active_task = match active_handle {
        Some(handle) => abort_and_await_task(&canonical, handle).await?,
        None => false,
    };

    let removed_part_files = {
        let fs_lock = model_fs_lock(&canonical);
        let _fs_guard = fs_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let mut removed = 0usize;
        if let Some(item) = find_catalog_item(&canonical) {
            let subdirs = std::iter::once(item.local_subdir)
                .chain(legacy_subdirs_for(item.id).iter().copied());
            for sub in subdirs {
                if !sub.is_empty() && validate_safe_subdir_name(sub).is_ok() {
                    let target_dir = models_dir.join(sub);
                    removed += remove_part_files_in_dir(&target_dir)?;
                }
            }
        }
        removed
    };

    let did_cancel = aborted_active_task || removed_part_files > 0;
    let progress = if did_cancel {
        let mut guard = pulls
            .lock()
            .map_err(|_| ModelDownloadError::io("failed to lock pulls state"))?;
        if canonical != trimmed {
            guard.remove(trimmed);
        }
        let entry = guard
            .entry(canonical.clone())
            .or_insert_with(|| ModelPullProgress {
                model: canonical.clone(),
                status: "cancelled".to_string(),
                message: "已取消下载".to_string(),
                downloaded_bytes: 0,
                total_bytes: 0,
                percent: 0,
                speed_bps: 0,
                resumable: false,
                error: None,
                error_code: None,
                available_disk_bytes: None,
                required_disk_bytes: None,
                shortfall_bytes: None,
                updated_at: now_ms(),
            });
        entry.status = "cancelled".to_string();
        entry.message = "已取消下载".to_string();
        entry.speed_bps = 0;
        entry.resumable = false;
        entry.error = None;
        entry.error_code = None;
        entry.available_disk_bytes = None;
        entry.required_disk_bytes = None;
        entry.shortfall_bytes = None;
        entry.updated_at = now_ms();
        entry.clone()
    } else {
        // R03: Do NOT write "cancelled" into `model_pulls` when nothing was running or cleaned.
        let guard = pulls
            .lock()
            .map_err(|_| ModelDownloadError::io("failed to lock pulls state"))?;
        guard.get(&canonical).cloned().unwrap_or(ModelPullProgress {
            model: canonical.clone(),
            status: "not_running".to_string(),
            message: String::new(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0,
            speed_bps: 0,
            resumable: false,
            error: None,
            error_code: None,
            available_disk_bytes: None,
            required_disk_bytes: None,
            shortfall_bytes: None,
            updated_at: now_ms(),
        })
    };

    Ok(CancelPullResult {
        model: canonical,
        progress,
        removed_part_files,
        aborted_active_task,
    })
}

fn ensure_no_escaping_symlinks(dir: &Path, canon_root: &Path) -> Result<(), ModelDownloadError> {
    let entries = fs::read_dir(dir)
        .map_err(|e| ModelDownloadError::io(format!("failed to inspect {}: {e}", dir.display())))?;
    for entry in entries {
        let entry = entry.map_err(|e| ModelDownloadError::io(e.to_string()))?;
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)
            .map_err(|e| ModelDownloadError::io(format!("failed to stat {}: {e}", path.display())))?;
        if meta.file_type().is_symlink() {
            // Reject any symlink inside model dir that escapes `canon_root` (or is dangling).
            let resolved = fs::canonicalize(&path).map_err(|_| {
                ModelDownloadError::invalid_model_path(format!(
                    "symlink escape or dangling symlink rejected: {}",
                    path.display()
                ))
            })?;
            if !resolved.starts_with(canon_root) {
                return Err(ModelDownloadError::invalid_model_path(format!(
                    "symlink escape rejected: {} -> {}",
                    path.display(),
                    resolved.display()
                )));
            }
        } else if meta.is_dir() {
            ensure_no_escaping_symlinks(&path, canon_root)?;
        }
    }
    Ok(())
}

/// Validates `model_id` against the known catalog and safely deletes its installed directory
/// strictly inside `models_dir`, rejecting unknown IDs, path traversal, and symlink escapes.
/// Validates path/symlink safety (`R04`) BEFORE byte-counting or deletion, and returns
/// `deleted: false` (`R01`) when no installed model directory exists on disk.
pub fn delete_model(
    models_dir: &Path,
    model_id: &str,
) -> Result<DeleteModelResult, ModelDownloadError> {
    let trimmed = model_id.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "path traversal or invalid model id rejected: {model_id}"
        )));
    }

    let item =
        find_catalog_item(trimmed).ok_or_else(|| ModelDownloadError::unknown_model(trimmed))?;
    if item.provider == "ollama" || item.local_subdir.is_empty() {
        return Err(ModelDownloadError::ollama_delete_unsupported(item.id));
    }
    validate_safe_subdir_name(item.local_subdir)?;

    let mut candidate_subdirs: Vec<&str> = vec![item.local_subdir];
    for &legacy in legacy_subdirs_for(item.id) {
        if !legacy.is_empty() && !candidate_subdirs.contains(&legacy) {
            validate_safe_subdir_name(legacy)?;
            candidate_subdirs.push(legacy);
        }
    }

    bump_cancel_generation(item.id);
    let fs_lock = model_fs_lock(item.id);
    let _fs_guard = fs_lock
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    if !models_dir.exists() {
        return Ok(DeleteModelResult {
            model: item.id.to_string(),
            deleted: false,
            removed_path: None,
            removed_bytes: 0,
        });
    }

    let canon_root = fs::canonicalize(models_dir).map_err(|e| {
        ModelDownloadError::io(format!(
            "failed to canonicalize models_dir {}: {e}",
            models_dir.display()
        ))
    })?;

    // R04 Phase 1: Validate ALL existing candidate directories (canonical containment + symlink safety)
    // BEFORE counting bytes or deleting any files.
    let mut validated_targets: Vec<(PathBuf, fs::Metadata)> = Vec::new();
    for sub in candidate_subdirs {
        let target = models_dir.join(sub);
        let target_meta = match fs::symlink_metadata(&target) {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => {
                return Err(ModelDownloadError::io(format!(
                    "failed to stat {}: {e}",
                    target.display()
                )));
            }
        };

        if target_meta.file_type().is_symlink() {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "symlink escape rejected for model directory: {}",
                target.display()
            )));
        }

        let canon_target = fs::canonicalize(&target).map_err(|e| {
            ModelDownloadError::io(format!(
                "failed to canonicalize target {}: {e}",
                target.display()
            ))
        })?;

        if !canon_target.starts_with(&canon_root) || canon_target == canon_root {
            return Err(ModelDownloadError::invalid_model_path(format!(
                "target path {} escapes models_dir {}",
                canon_target.display(),
                canon_root.display()
            )));
        }

        if target_meta.is_dir() {
            ensure_no_escaping_symlinks(&canon_target, &canon_root)?;
        }

        if !validated_targets.iter().any(|(p, _)| p == &canon_target) {
            validated_targets.push((canon_target, target_meta));
        }
    }

    if validated_targets.is_empty() {
        return Ok(DeleteModelResult {
            model: item.id.to_string(),
            deleted: false,
            removed_path: None,
            removed_bytes: 0,
        });
    }

    // R04 Phase 2: Count bytes and delete ONLY after every target passed containment & symlink checks.
    let mut removed_bytes = 0u64;
    let mut first_removed_path: Option<String> = None;
    for (canon_target, target_meta) in validated_targets {
        if first_removed_path.is_none() {
            first_removed_path = Some(canon_target.to_string_lossy().to_string());
        }
        if target_meta.is_dir() {
            let bytes = dir_size_bytes(&canon_target);
            fs::remove_dir_all(&canon_target).map_err(|e| {
                ModelDownloadError::io(format!(
                    "failed to delete model dir {}: {e}",
                    canon_target.display()
                ))
            })?;
            removed_bytes = removed_bytes.saturating_add(bytes);
        } else {
            let bytes = target_meta.len();
            fs::remove_file(&canon_target).map_err(|e| {
                ModelDownloadError::io(format!(
                    "failed to delete model file {}: {e}",
                    canon_target.display()
                ))
            })?;
            removed_bytes = removed_bytes.saturating_add(bytes);
        }
    }

    Ok(DeleteModelResult {
        model: item.id.to_string(),
        deleted: true,
        removed_path: first_removed_path,
        removed_bytes,
    })
}

/// Validates `model_id` (rejecting invalid IDs, unknown models, and Ollama models BEFORE
/// aborting any active pull task), awaits active task termination (`R05`), safely deletes the
/// model directory under `models_dir` (`R01`/`R04`), and removes its entry from `pulls`.
pub async fn delete_model_with_state(
    models_dir: &Path,
    model_id: &str,
    pulls: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    tasks: &Arc<StdMutex<HashMap<String, JoinHandle<()>>>>,
) -> Result<DeleteModelResult, ModelDownloadError> {
    let trimmed = model_id.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(ModelDownloadError::invalid_model_path(format!(
            "path traversal or invalid model id rejected: {model_id}"
        )));
    }

    let item =
        find_catalog_item(trimmed).ok_or_else(|| ModelDownloadError::unknown_model(trimmed))?;
    if item.provider == "ollama" || item.local_subdir.is_empty() {
        return Err(ModelDownloadError::ollama_delete_unsupported(item.id));
    }
    validate_safe_subdir_name(item.local_subdir)?;

    let canonical = item.id.to_string();
    bump_cancel_generation(&canonical);
    let active_handle = {
        let mut guard = tasks
            .lock()
            .map_err(|_| ModelDownloadError::io("failed to lock tasks state"))?;
        guard
            .remove(&canonical)
            .or_else(|| (canonical != trimmed).then(|| guard.remove(trimmed)).flatten())
    };
    if let Some(handle) = active_handle {
        abort_and_await_task(&canonical, handle).await?;
    }

    let result = delete_model(models_dir, &canonical)?;

    if let Ok(mut guard) = pulls.lock() {
        guard.remove(&canonical);
        if canonical != trimmed {
            guard.remove(trimmed);
        }
    }

    Ok(result)
}

/// Alias for `delete_model_with_state` used by gateway lifecycle handlers.
pub async fn delete_local_model_pack(
    models_dir: &Path,
    model_id: &str,
    pulls: &Arc<StdMutex<HashMap<String, ModelPullProgress>>>,
    tasks: &Arc<StdMutex<HashMap<String, JoinHandle<()>>>>,
) -> Result<DeleteModelResult, ModelDownloadError> {
    delete_model_with_state(models_dir, model_id, pulls, tasks).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn required_bytes_with_margin_applies_15_percent_ceil() {
        assert_eq!(required_bytes_with_margin(0), 0);
        assert_eq!(required_bytes_with_margin(100), 115);
        assert_eq!(required_bytes_with_margin(1000), 1150);
        assert_eq!(required_bytes_with_margin(1), 2);
    }

    #[test]
    fn insufficient_disk_space_computes_shortfall_bytes() {
        let err = ModelDownloadError::insufficient_disk_space(1024, 4711);
        assert_eq!(err.code, ERR_INSUFFICIENT_DISK_SPACE);
        assert_eq!(err.available_bytes, Some(1024));
        assert_eq!(err.required_bytes, Some(4711));
        assert_eq!(err.shortfall_bytes, Some(3687));
    }

    #[test]
    fn parse_df_posix_handles_standard_and_spaced_mount_paths() {
        let mac_out = "\
Filesystem   1024-blocks      Used Available Capacity  Mounted on
/dev/disk3s1   971350180 412345678 559004502    43%    /Volumes/My Disk
";
        assert_eq!(
            parse_df_k_posix_available_bytes(mac_out),
            Some(559_004_502u64 * 1024)
        );
    }

    #[test]
    fn normalize_sha256_accepts_uppercase_and_rejects_invalid() {
        let upper = "E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855";
        assert_eq!(
            normalize_sha256_hex(upper).as_deref(),
            Some("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        );
        assert_eq!(normalize_sha256_hex("not-a-hash"), None);
        assert_eq!(normalize_sha256_hex(&"z".repeat(64)), None);
    }

    #[test]
    fn compute_file_sha256_matches_known_vector() {
        let tmp = std::env::temp_dir().join(format!(
            "wsx-sha256-unit-{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&tmp).unwrap();
        let f = tmp.join("hello.bin");
        fs::write(&f, b"hello world").unwrap();
        let digest = compute_file_sha256(&f).unwrap();
        assert_eq!(
            digest,
            "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9"
        );
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn parse_content_range_valid_and_invalid_cases() {
        assert_eq!(
            parse_content_range("bytes 100-199/200"),
            Some(ParsedContentRange {
                start: 100,
                end: 199,
                total: Some(200),
            })
        );
        assert_eq!(
            parse_content_range("bytes 0-0/*"),
            Some(ParsedContentRange {
                start: 0,
                end: 0,
                total: None,
            })
        );
        // Reject malformed, reversed, out-of-bounds, or non-bytes units
        assert_eq!(parse_content_range(""), None);
        assert_eq!(parse_content_range("items 0-10/20"), None);
        assert_eq!(parse_content_range("bytes 200-100/300"), None);
        assert_eq!(parse_content_range("bytes 0-100/100"), None); // end + 1 > total
        assert_eq!(parse_content_range("bytes */100"), None);
        assert_eq!(parse_content_range("bytes 0-10/abc"), None);
        assert_eq!(parse_content_range("bytes 0-10/20/30"), None);
    }

    #[test]
    fn validate_expected_sha256_option_enforces_format_and_trusted_flag() {
        let missing_err = validate_expected_sha256_option(&DownloadFileOptions {
            require_trusted_sha256: true,
            ..Default::default()
        })
        .expect_err("missing trusted sha256 must fail closed");
        assert_eq!(missing_err.code, ERR_MISSING_TRUSTED_SHA256);

        let malformed_err = validate_expected_sha256_option(&DownloadFileOptions {
            expected_sha256: Some("short-not-hex".to_string()),
            require_trusted_sha256: false,
            ..Default::default()
        })
        .expect_err("malformed sha256 must fail closed even when require_trusted_sha256 is false");
        assert_eq!(malformed_err.code, ERR_INVALID_SHA256_FORMAT);

        let valid = "A".repeat(64);
        assert_eq!(
            validate_expected_sha256_option(&DownloadFileOptions {
                expected_sha256: Some(valid),
                require_trusted_sha256: true,
                ..Default::default()
            })
            .unwrap()
            .as_deref(),
            Some("a".repeat(64).as_str())
        );
    }

    #[test]
    fn validate_target_file_boundary_rejects_traversal_outside_root_and_symlinks() {
        let tmp = std::env::temp_dir().join(format!(
            "wsx-boundary-unit-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let root = tmp.join("models");
        let outside = tmp.join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();

        // Lexical `..` rejected
        let traversal = root.join("..").join("outside").join("evil.bin");
        let traversal_part = PathBuf::from(format!("{}.part", traversal.display()));
        let err = validate_target_file_boundary(&traversal, &traversal_part, Some(&root))
            .expect_err("lexical traversal must be rejected");
        assert_eq!(err.code, ERR_INVALID_MODEL_PATH);

        // Outside root rejected
        let out_file = outside.join("evil.bin");
        let out_part = PathBuf::from(format!("{}.part", out_file.display()));
        let err = validate_target_file_boundary(&out_file, &out_part, Some(&root))
            .expect_err("path outside allowed_root_dir must be rejected");
        assert_eq!(err.code, ERR_INVALID_MODEL_PATH);

        // Inside root accepted
        let ok_file = root.join("sub").join("model.gguf");
        let ok_part = PathBuf::from(format!("{}.part", ok_file.display()));
        validate_target_file_boundary(&ok_file, &ok_part, Some(&root))
            .expect("valid path inside allowed_root_dir must be accepted");

        // Intermediate symlink rejected
        #[cfg(unix)]
        {
            let link_dir = root.join("sym_sub");
            std::os::unix::fs::symlink(&outside, &link_dir).unwrap();
            let via_sym = link_dir.join("model.gguf");
            let via_sym_part = PathBuf::from(format!("{}.part", via_sym.display()));
            let err = validate_target_file_boundary(&via_sym, &via_sym_part, Some(&root))
                .expect_err("intermediate symlink must be rejected");
            assert_eq!(err.code, ERR_INVALID_MODEL_PATH);
        }

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn validate_archive_entry_paths_rejects_zip_slip_tar_slip_and_unsafe_paths() {
        validate_archive_entry_paths(&[
            "bin/sherpa-onnx-offline",
            "models/model.int8.onnx",
            "./tokens.txt",
        ])
        .expect("safe relative archive entries must be accepted");

        let bad_cases: &[&str] = &[
            "../../evil.sh",
            "sub/../../../etc/cron.d/pwn",
            "/etc/passwd",
            "C:/Windows/System32/evil.dll",
            "C:evil.dll",
            r"dir\..\evil.sh",
            r"nested\file.bin",
            "good/name\0evil",
            "",
        ];
        for bad in bad_cases {
            let err = validate_archive_entry_paths(&[*bad])
                .expect_err(&format!("unsafe archive entry {bad:?} must be rejected"));
            assert_eq!(err.code, ERR_INVALID_MODEL_PATH);
        }
    }

    #[test]
    fn write_complete_marker_safe_writes_atomically_and_rejects_symlink_escape() {
        let tmp = std::env::temp_dir().join(format!(
            "wsx-marker-unit-{}",
            uuid::Uuid::new_v4().simple()
        ));
        let root = tmp.join("models");
        let target_dir = root.join("qwen3-asr-0.6b-int8");
        let outside = tmp.join("outside");
        fs::create_dir_all(&target_dir).unwrap();
        fs::create_dir_all(&outside).unwrap();

        let written = write_complete_marker_safe(&target_dir, &root, r#"{"completed":true}"#)
            .expect("safe marker write should succeed");
        assert_eq!(
            fs::read_to_string(&written).unwrap(),
            r#"{"completed":true}"#
        );

        #[cfg(unix)]
        {
            let _ = fs::remove_file(&written);
            let outside_secret = outside.join("secret.txt");
            fs::write(&outside_secret, b"keep-me").unwrap();
            std::os::unix::fs::symlink(&outside_secret, &written).unwrap();
            let err = write_complete_marker_safe(&target_dir, &root, r#"{"pwned":true}"#)
                .expect_err("symlink at .complete.json must fail closed");
            assert_eq!(err.code, ERR_INVALID_MODEL_PATH);
            assert_eq!(fs::read(&outside_secret).unwrap(), b"keep-me");
        }

        let _ = fs::remove_dir_all(&tmp);
    }
}
