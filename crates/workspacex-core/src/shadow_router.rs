use std::collections::{BTreeSet, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Request, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use bytes::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::Notify;

/// Maximum number of recent mismatch records retained in the bounded ring buffer.
pub const MAX_RECENT_MISMATCHES: usize = 20;

/// Operating mode for the Shadow / Canary router.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RoutingMode {
    /// Serve exclusively from the primary (NestJS) upstream without shadowing.
    PrimaryOnly,
    /// Primary serves the client response; shadow (Rust) runs concurrently with a
    /// bounded timeout and structural JSON diffing, never blocking or degrading primary.
    ShadowCompare,
    /// Rust shadow upstream serves the client response; primary is used transparently
    /// as a fallback on 5xx responses, timeouts, or network errors.
    CanaryRust,
}

/// Configuration for [`ShadowCanaryRouter`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShadowConfig {
    pub primary_base_url: String,
    pub shadow_base_url: String,
    pub mode: RoutingMode,
    /// Sampling probability in `0.0..=1.0` applied in [`RoutingMode::ShadowCompare`].
    pub sample_rate: f64,
    /// Bounded timeout in milliseconds for shadow/canary upstream calls.
    pub shadow_timeout_ms: u64,
    /// Optional list of volatile JSON keys or JSON paths (e.g. `"updatedAt"` or
    /// `"$.meta.requestId"`) ignored during structural comparison.
    #[serde(default)]
    pub ignored_json_fields: Vec<String>,
    /// When `true` in [`RoutingMode::ShadowCompare`], awaits the shadow comparison inline
    /// before returning (useful for deterministic synchronous tests). Defaults to `false`
    /// so production shadow traffic runs asynchronously without adding latency to primary.
    #[serde(default)]
    pub sync_shadow: bool,
}

impl ShadowConfig {
    pub fn new(
        primary_base_url: impl Into<String>,
        shadow_base_url: impl Into<String>,
        mode: RoutingMode,
    ) -> Self {
        Self {
            primary_base_url: primary_base_url.into(),
            shadow_base_url: shadow_base_url.into(),
            mode,
            sample_rate: 1.0,
            shadow_timeout_ms: 500,
            ignored_json_fields: Vec::new(),
            sync_shadow: false,
        }
    }

    pub fn with_sample_rate(mut self, sample_rate: f64) -> Self {
        self.sample_rate = sample_rate.clamp(0.0, 1.0);
        self
    }

    pub fn with_shadow_timeout_ms(mut self, shadow_timeout_ms: u64) -> Self {
        self.shadow_timeout_ms = shadow_timeout_ms;
        self
    }

    pub fn with_ignored_json_fields(mut self, ignored_json_fields: Vec<String>) -> Self {
        self.ignored_json_fields = ignored_json_fields;
        self
    }

    pub fn with_sync_shadow(mut self, sync_shadow: bool) -> Self {
        self.sync_shadow = sync_shadow;
        self
    }
}

/// Classification of a single structural difference between primary and shadow responses.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffKind {
    StatusMismatch,
    MissingInShadow,
    ExtraInShadow,
    TypeMismatch,
    ValueMismatch,
    ArrayLengthMismatch,
    RawBodyMismatch,
}

/// A single discrepancy detected between primary and shadow responses.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffEntry {
    pub path: String,
    pub kind: DiffKind,
    pub primary: Option<String>,
    pub shadow: Option<String>,
}

/// Result of comparing a primary response against a shadow response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffReport {
    pub is_zero_diff: bool,
    pub primary_status: u16,
    pub shadow_status: u16,
    pub diffs: Vec<DiffEntry>,
}

/// A recorded mismatch stored in the router's bounded recent-mismatch ring buffer.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MismatchRecord {
    pub timestamp_ms: u64,
    pub path: String,
    pub query: Option<String>,
    pub report: DiffReport,
}

/// Point-in-time telemetry snapshot exported by `GET /_shadow/metrics`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShadowMetricsSnapshot {
    pub total_requests: u64,
    pub shadow_attempted: u64,
    pub zero_diff_matches: u64,
    pub mismatches: u64,
    pub shadow_errors: u64,
    pub canary_fallbacks: u64,
    pub primary_avg_ms: f64,
    pub shadow_avg_ms: f64,
    pub recent_mismatches: Vec<MismatchRecord>,
}

/// Compare primary and shadow HTTP responses structurally.
///
/// Checks HTTP status code equality first, then parses both bodies as JSON and recursively
/// walks objects and arrays to report exact mismatch paths (missing keys, extra keys,
/// type differences, value differences, and array length/element differences). Any key name
/// or JSON path present in `ignored_fields` is skipped.
///
/// If either body is not valid JSON (and not both empty), falls back to raw byte equality.
pub fn compare_json_responses(
    primary_status: u16,
    primary_body: &[u8],
    shadow_status: u16,
    shadow_body: &[u8],
    ignored_fields: &[String],
) -> DiffReport {
    let mut diffs = Vec::new();

    if primary_status != shadow_status {
        diffs.push(DiffEntry {
            path: "$status".to_string(),
            kind: DiffKind::StatusMismatch,
            primary: Some(primary_status.to_string()),
            shadow: Some(shadow_status.to_string()),
        });
    }

    let primary_empty = primary_body.iter().all(|b| b.is_ascii_whitespace());
    let shadow_empty = shadow_body.iter().all(|b| b.is_ascii_whitespace());

    if !(primary_empty && shadow_empty) {
        match (
            serde_json::from_slice::<Value>(primary_body),
            serde_json::from_slice::<Value>(shadow_body),
        ) {
            (Ok(primary_val), Ok(shadow_val)) => {
                diff_json_values("$", &primary_val, &shadow_val, ignored_fields, &mut diffs);
            }
            _ => {
                if primary_body != shadow_body {
                    diffs.push(DiffEntry {
                        path: "$".to_string(),
                        kind: DiffKind::RawBodyMismatch,
                        primary: Some(preview_bytes(primary_body)),
                        shadow: Some(preview_bytes(shadow_body)),
                    });
                }
            }
        }
    }

    DiffReport {
        is_zero_diff: diffs.is_empty(),
        primary_status,
        shadow_status,
        diffs,
    }
}

fn is_ignored_field(key: &str, full_path: &str, ignored_fields: &[String]) -> bool {
    ignored_fields
        .iter()
        .any(|ignored| ignored == key || ignored == full_path)
}

fn diff_json_values(
    path: &str,
    primary: &Value,
    shadow: &Value,
    ignored_fields: &[String],
    diffs: &mut Vec<DiffEntry>,
) {
    match (primary, shadow) {
        (Value::Object(p_map), Value::Object(s_map)) => {
            let mut all_keys = BTreeSet::new();
            for k in p_map.keys() {
                all_keys.insert(k.as_str());
            }
            for k in s_map.keys() {
                all_keys.insert(k.as_str());
            }

            for key in all_keys {
                let child_path = format!("{path}.{key}");
                if is_ignored_field(key, &child_path, ignored_fields) {
                    continue;
                }
                match (p_map.get(key), s_map.get(key)) {
                    (Some(p_val), Some(s_val)) => {
                        diff_json_values(&child_path, p_val, s_val, ignored_fields, diffs);
                    }
                    (Some(p_val), None) => {
                        diffs.push(DiffEntry {
                            path: child_path,
                            kind: DiffKind::MissingInShadow,
                            primary: Some(summarize_value(p_val)),
                            shadow: None,
                        });
                    }
                    (None, Some(s_val)) => {
                        diffs.push(DiffEntry {
                            path: child_path,
                            kind: DiffKind::ExtraInShadow,
                            primary: None,
                            shadow: Some(summarize_value(s_val)),
                        });
                    }
                    (None, None) => {}
                }
            }
        }
        (Value::Array(p_arr), Value::Array(s_arr)) => {
            if p_arr.len() != s_arr.len() {
                diffs.push(DiffEntry {
                    path: format!("{path}.length"),
                    kind: DiffKind::ArrayLengthMismatch,
                    primary: Some(p_arr.len().to_string()),
                    shadow: Some(s_arr.len().to_string()),
                });
            }

            let common = p_arr.len().min(s_arr.len());
            for idx in 0..common {
                let elem_path = format!("{path}[{idx}]");
                diff_json_values(&elem_path, &p_arr[idx], &s_arr[idx], ignored_fields, diffs);
            }
            for (idx, item) in p_arr.iter().enumerate().skip(common) {
                diffs.push(DiffEntry {
                    path: format!("{path}[{idx}]"),
                    kind: DiffKind::MissingInShadow,
                    primary: Some(summarize_value(item)),
                    shadow: None,
                });
            }
            for (idx, item) in s_arr.iter().enumerate().skip(common) {
                diffs.push(DiffEntry {
                    path: format!("{path}[{idx}]"),
                    kind: DiffKind::ExtraInShadow,
                    primary: None,
                    shadow: Some(summarize_value(item)),
                });
            }
        }
        (Value::Null, Value::Null) => {}
        (Value::Bool(p), Value::Bool(s)) => {
            if p != s {
                diffs.push(DiffEntry {
                    path: path.to_string(),
                    kind: DiffKind::ValueMismatch,
                    primary: Some(p.to_string()),
                    shadow: Some(s.to_string()),
                });
            }
        }
        (Value::Number(p), Value::Number(s)) => {
            if p != s {
                diffs.push(DiffEntry {
                    path: path.to_string(),
                    kind: DiffKind::ValueMismatch,
                    primary: Some(p.to_string()),
                    shadow: Some(s.to_string()),
                });
            }
        }
        (Value::String(p), Value::String(s)) => {
            if p != s {
                diffs.push(DiffEntry {
                    path: path.to_string(),
                    kind: DiffKind::ValueMismatch,
                    primary: Some(p.clone()),
                    shadow: Some(s.clone()),
                });
            }
        }
        _ => {
            diffs.push(DiffEntry {
                path: path.to_string(),
                kind: DiffKind::TypeMismatch,
                primary: Some(summarize_value(primary)),
                shadow: Some(summarize_value(shadow)),
            });
        }
    }
}

fn summarize_value(value: &Value) -> String {
    let raw = value.to_string();
    if raw.len() > 256 {
        format!("{}...(truncated)", &raw[..256])
    } else {
        raw
    }
}

fn preview_bytes(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    if text.len() > 256 {
        format!("{}...(truncated)", &text[..256])
    } else {
        text.into_owned()
    }
}

struct ShadowMetrics {
    total_requests: AtomicU64,
    shadow_attempted: AtomicU64,
    zero_diff_matches: AtomicU64,
    mismatches: AtomicU64,
    shadow_errors: AtomicU64,
    canary_fallbacks: AtomicU64,
    primary_total_us: AtomicU64,
    primary_samples: AtomicU64,
    shadow_total_us: AtomicU64,
    shadow_samples: AtomicU64,
    in_flight_shadows: AtomicU64,
    sample_seq: AtomicU64,
    recent_mismatches: Mutex<VecDeque<MismatchRecord>>,
    shadow_idle_notify: Notify,
}

impl ShadowMetrics {
    fn new() -> Self {
        Self {
            total_requests: AtomicU64::new(0),
            shadow_attempted: AtomicU64::new(0),
            zero_diff_matches: AtomicU64::new(0),
            mismatches: AtomicU64::new(0),
            shadow_errors: AtomicU64::new(0),
            canary_fallbacks: AtomicU64::new(0),
            primary_total_us: AtomicU64::new(0),
            primary_samples: AtomicU64::new(0),
            shadow_total_us: AtomicU64::new(0),
            shadow_samples: AtomicU64::new(0),
            in_flight_shadows: AtomicU64::new(0),
            sample_seq: AtomicU64::new(0),
            recent_mismatches: Mutex::new(VecDeque::with_capacity(MAX_RECENT_MISMATCHES)),
            shadow_idle_notify: Notify::new(),
        }
    }

    fn record_primary_latency(&self, elapsed: Duration) {
        self.primary_total_us
            .fetch_add(elapsed.as_micros() as u64, Ordering::Relaxed);
        self.primary_samples.fetch_add(1, Ordering::Relaxed);
    }

    fn record_shadow_latency(&self, elapsed: Duration) {
        self.shadow_total_us
            .fetch_add(elapsed.as_micros() as u64, Ordering::Relaxed);
        self.shadow_samples.fetch_add(1, Ordering::Relaxed);
    }

    fn push_mismatch(&self, record: MismatchRecord) {
        if let Ok(mut guard) = self.recent_mismatches.lock() {
            if guard.len() >= MAX_RECENT_MISMATCHES {
                guard.pop_front();
            }
            guard.push_back(record);
        }
    }

    fn snapshot(&self) -> ShadowMetricsSnapshot {
        let primary_samples = self.primary_samples.load(Ordering::Relaxed);
        let primary_avg_ms = if primary_samples == 0 {
            0.0
        } else {
            (self.primary_total_us.load(Ordering::Relaxed) as f64 / primary_samples as f64) / 1000.0
        };

        let shadow_samples = self.shadow_samples.load(Ordering::Relaxed);
        let shadow_avg_ms = if shadow_samples == 0 {
            0.0
        } else {
            (self.shadow_total_us.load(Ordering::Relaxed) as f64 / shadow_samples as f64) / 1000.0
        };

        let recent_mismatches = self
            .recent_mismatches
            .lock()
            .map(|guard| guard.iter().cloned().collect())
            .unwrap_or_default();

        ShadowMetricsSnapshot {
            total_requests: self.total_requests.load(Ordering::Relaxed),
            shadow_attempted: self.shadow_attempted.load(Ordering::Relaxed),
            zero_diff_matches: self.zero_diff_matches.load(Ordering::Relaxed),
            mismatches: self.mismatches.load(Ordering::Relaxed),
            shadow_errors: self.shadow_errors.load(Ordering::Relaxed),
            canary_fallbacks: self.canary_fallbacks.load(Ordering::Relaxed),
            primary_avg_ms,
            shadow_avg_ms,
            recent_mismatches,
        }
    }
}

/// Production-grade Shadow / Canary Zero-Diff Router for side-by-side validation of
/// Rust upstreams (`crates/workspacex-pg-pilot`) against NestJS (`apps/api`).
pub struct ShadowCanaryRouter {
    config: ShadowConfig,
    client: reqwest::Client,
    metrics: Arc<ShadowMetrics>,
}

struct UpstreamResponse {
    status: StatusCode,
    headers: HeaderMap,
    body: Bytes,
}

impl ShadowCanaryRouter {
    pub fn new(mut config: ShadowConfig) -> Self {
        config.sample_rate = config.sample_rate.clamp(0.0, 1.0);
        let client = reqwest::Client::builder()
            .no_proxy()
            .build()
            .expect("failed to build reqwest client for ShadowCanaryRouter");
        Self {
            config,
            client,
            metrics: Arc::new(ShadowMetrics::new()),
        }
    }

    pub fn config(&self) -> &ShadowConfig {
        &self.config
    }

    pub fn metrics_snapshot(&self) -> ShadowMetricsSnapshot {
        self.metrics.snapshot()
    }

    pub fn in_flight_shadows(&self) -> u64 {
        self.metrics.in_flight_shadows.load(Ordering::Acquire)
    }

    /// Waits until all in-flight asynchronous shadow comparisons have completed, or until
    /// `timeout` elapses. Returns `true` if all shadow tasks drained before the timeout.
    pub async fn wait_for_shadows(&self, timeout: Duration) -> bool {
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            let notified = self.metrics.shadow_idle_notify.notified();
            if self.metrics.in_flight_shadows.load(Ordering::Acquire) == 0 {
                return true;
            }
            if tokio::time::timeout_at(deadline, notified).await.is_err() {
                return self.metrics.in_flight_shadows.load(Ordering::Acquire) == 0;
            }
        }
    }

    fn should_sample(&self) -> bool {
        let rate = self.config.sample_rate;
        if rate <= 0.0 {
            return false;
        }
        if rate >= 1.0 {
            return true;
        }
        let n = self.metrics.sample_seq.fetch_add(1, Ordering::Relaxed);
        (((n + 1) as f64) * rate).floor() > ((n as f64) * rate).floor()
    }

    async fn proxy_get(
        client: &reqwest::Client,
        base_url: &str,
        path_and_query: &str,
        headers: &HeaderMap,
        timeout: Option<Duration>,
    ) -> Result<UpstreamResponse, String> {
        let target_url = format!("{}{}", base_url.trim_end_matches('/'), path_and_query);
        let mut req = client.get(&target_url);
        for (name, value) in headers.iter() {
            if is_hop_by_hop(name.as_str()) {
                continue;
            }
            req = req.header(name, value);
        }

        let send_fut = async {
            let resp = req.send().await.map_err(|err| err.to_string())?;
            let status = resp.status();
            let resp_headers = resp.headers().clone();
            let body = resp.bytes().await.map_err(|err| err.to_string())?;
            Ok::<UpstreamResponse, String>(UpstreamResponse {
                status,
                headers: resp_headers,
                body,
            })
        };

        match timeout {
            Some(dur) => tokio::time::timeout(dur, send_fut)
                .await
                .map_err(|_| format!("shadow upstream timed out after {}ms", dur.as_millis()))?,
            None => send_fut.await,
        }
    }

    async fn handle_request(&self, path: String, query: Option<String>, headers: HeaderMap) -> Response {
        self.metrics.total_requests.fetch_add(1, Ordering::Relaxed);

        let path_and_query = match &query {
            Some(q) if !q.is_empty() => format!("{path}?{q}"),
            _ => path.clone(),
        };

        match self.config.mode {
            RoutingMode::PrimaryOnly => {
                let start = Instant::now();
                match Self::proxy_get(
                    &self.client,
                    &self.config.primary_base_url,
                    &path_and_query,
                    &headers,
                    None,
                )
                .await
                {
                    Ok(resp) => {
                        self.metrics.record_primary_latency(start.elapsed());
                        build_client_response(resp, "primary")
                    }
                    Err(err) => bad_gateway_response(&err),
                }
            }
            RoutingMode::ShadowCompare => {
                let start = Instant::now();
                let primary_resp = match Self::proxy_get(
                    &self.client,
                    &self.config.primary_base_url,
                    &path_and_query,
                    &headers,
                    None,
                )
                .await
                {
                    Ok(resp) => {
                        self.metrics.record_primary_latency(start.elapsed());
                        resp
                    }
                    Err(err) => return bad_gateway_response(&err),
                };

                if self.should_sample() {
                    let client = self.client.clone();
                    let shadow_base_url = self.config.shadow_base_url.clone();
                    let shadow_timeout = Duration::from_millis(self.config.shadow_timeout_ms);
                    let ignored_fields = self.config.ignored_json_fields.clone();
                    let metrics = Arc::clone(&self.metrics);
                    let primary_status = primary_resp.status.as_u16();
                    let primary_body = primary_resp.body.clone();
                    let req_headers = headers.clone();
                    let req_path = path.clone();
                    let req_query = query.clone();
                    let req_path_and_query = path_and_query.clone();

                    metrics.shadow_attempted.fetch_add(1, Ordering::Relaxed);
                    metrics.in_flight_shadows.fetch_add(1, Ordering::AcqRel);

                    let shadow_fut = async move {
                        let _guard = InFlightGuard {
                            metrics: Arc::clone(&metrics),
                        };
                        let shadow_start = Instant::now();
                        let shadow_res = Self::proxy_get(
                            &client,
                            &shadow_base_url,
                            &req_path_and_query,
                            &req_headers,
                            Some(shadow_timeout),
                        )
                        .await;
                        metrics.record_shadow_latency(shadow_start.elapsed());

                        match shadow_res {
                            Ok(shadow_resp) => {
                                let report = compare_json_responses(
                                    primary_status,
                                    &primary_body,
                                    shadow_resp.status.as_u16(),
                                    &shadow_resp.body,
                                    &ignored_fields,
                                );
                                if report.is_zero_diff {
                                    metrics.zero_diff_matches.fetch_add(1, Ordering::Relaxed);
                                } else {
                                    metrics.mismatches.fetch_add(1, Ordering::Relaxed);
                                    metrics.push_mismatch(MismatchRecord {
                                        timestamp_ms: now_unix_ms(),
                                        path: req_path,
                                        query: req_query,
                                        report,
                                    });
                                }
                            }
                            Err(_) => {
                                metrics.shadow_errors.fetch_add(1, Ordering::Relaxed);
                            }
                        }
                    };

                    if self.config.sync_shadow {
                        shadow_fut.await;
                    } else {
                        tokio::spawn(shadow_fut);
                    }
                }

                build_client_response(primary_resp, "primary")
            }
            RoutingMode::CanaryRust => {
                self.metrics.shadow_attempted.fetch_add(1, Ordering::Relaxed);
                let shadow_timeout = if self.config.shadow_timeout_ms > 0 {
                    Some(Duration::from_millis(self.config.shadow_timeout_ms))
                } else {
                    None
                };

                let shadow_start = Instant::now();
                let shadow_res = Self::proxy_get(
                    &self.client,
                    &self.config.shadow_base_url,
                    &path_and_query,
                    &headers,
                    shadow_timeout,
                )
                .await;
                self.metrics.record_shadow_latency(shadow_start.elapsed());

                match shadow_res {
                    Ok(resp) if !resp.status.is_server_error() => {
                        return build_client_response(resp, "canary-rust");
                    }
                    Ok(_) | Err(_) => {
                        self.metrics.shadow_errors.fetch_add(1, Ordering::Relaxed);
                        self.metrics.canary_fallbacks.fetch_add(1, Ordering::Relaxed);
                    }
                }

                let primary_start = Instant::now();
                match Self::proxy_get(
                    &self.client,
                    &self.config.primary_base_url,
                    &path_and_query,
                    &headers,
                    None,
                )
                .await
                {
                    Ok(resp) => {
                        self.metrics.record_primary_latency(primary_start.elapsed());
                        build_client_response(resp, "primary-fallback")
                    }
                    Err(err) => bad_gateway_response(&err),
                }
            }
        }
    }
}

struct InFlightGuard {
    metrics: Arc<ShadowMetrics>,
}

impl Drop for InFlightGuard {
    fn drop(&mut self) {
        if self.metrics.in_flight_shadows.fetch_sub(1, Ordering::AcqRel) == 1 {
            self.metrics.shadow_idle_notify.notify_waiters();
        }
    }
}

/// Build an Axum [`Router`] exposing `GET /_shadow/metrics` and proxying
/// `GET /canvas/templates` with full header and query-string forwarding.
pub fn build_shadow_router(state: Arc<ShadowCanaryRouter>) -> Router {
    Router::new()
        .route("/_shadow/metrics", get(handle_metrics))
        .route("/canvas/templates", get(handle_canvas_templates))
        .with_state(state)
}

async fn handle_metrics(State(router): State<Arc<ShadowCanaryRouter>>) -> Json<ShadowMetricsSnapshot> {
    Json(router.metrics_snapshot())
}

async fn handle_canvas_templates(
    State(router): State<Arc<ShadowCanaryRouter>>,
    req: Request<Body>,
) -> Response {
    let path = req.uri().path().to_string();
    let query = req.uri().query().map(str::to_string);
    let headers = req.headers().clone();
    router.handle_request(path, query, headers).await
}

fn build_client_response(upstream: UpstreamResponse, served_by: &'static str) -> Response {
    let mut builder = Response::builder().status(upstream.status);
    for (name, value) in upstream.headers.iter() {
        if is_hop_by_hop(name.as_str()) {
            continue;
        }
        builder = builder.header(name, value);
    }
    builder = builder.header(
        HeaderName::from_static("x-shadow-served-by"),
        HeaderValue::from_static(served_by),
    );
    builder
        .body(Body::from(upstream.body))
        .unwrap_or_else(|err| bad_gateway_response(&err.to_string()))
}

fn bad_gateway_response(message: &str) -> Response {
    (
        StatusCode::BAD_GATEWAY,
        Json(serde_json::json!({
            "error": "shadow_router_upstream_error",
            "message": message,
        })),
    )
        .into_response()
}

fn is_hop_by_hop(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "connection"
            | "keep-alive"
            | "proxy-authenticate"
            | "proxy-authorization"
            | "te"
            | "trailers"
            | "transfer-encoding"
            | "upgrade"
            | "host"
            | "content-length"
    )
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn compare_json_zero_diff_with_ignored_volatile_fields() {
        let primary = json!({
            "items": [
                { "id": "tpl-1", "name": "SWOT", "updatedAt": "2026-12-14T00:00:01Z" }
            ],
            "meta": { "total": 1, "requestId": "req-primary" }
        })
        .to_string();
        let shadow = json!({
            "items": [
                { "id": "tpl-1", "name": "SWOT", "updatedAt": "2026-12-14T00:00:09Z" }
            ],
            "meta": { "total": 1, "requestId": "req-shadow" }
        })
        .to_string();

        let report = compare_json_responses(
            200,
            primary.as_bytes(),
            200,
            shadow.as_bytes(),
            &["updatedAt".to_string(), "$.meta.requestId".to_string()],
        );
        assert!(report.is_zero_diff, "expected zero diff, got: {:?}", report.diffs);
    }

    #[test]
    fn compare_json_detects_status_missing_extra_value_and_array_diffs() {
        let primary = json!({
            "items": [
                { "id": "tpl-1", "name": "SWOT", "tags": ["strategy", "core"] },
                { "id": "tpl-2", "name": "Kanban" }
            ],
            "onlyPrimary": true
        })
        .to_string();
        let shadow = json!({
            "items": [
                { "id": "tpl-1", "name": "SWOT v2", "tags": ["strategy"] }
            ],
            "onlyShadow": 42
        })
        .to_string();

        let report = compare_json_responses(200, primary.as_bytes(), 201, shadow.as_bytes(), &[]);
        assert!(!report.is_zero_diff);
        assert!(report
            .diffs
            .iter()
            .any(|d| d.path == "$status" && d.kind == DiffKind::StatusMismatch));
        assert!(report
            .diffs
            .iter()
            .any(|d| d.path == "$.onlyPrimary" && d.kind == DiffKind::MissingInShadow));
        assert!(report
            .diffs
            .iter()
            .any(|d| d.path == "$.onlyShadow" && d.kind == DiffKind::ExtraInShadow));
        assert!(report
            .diffs
            .iter()
            .any(|d| d.path == "$.items.length" && d.kind == DiffKind::ArrayLengthMismatch));
        assert!(report
            .diffs
            .iter()
            .any(|d| d.path == "$.items[0].name" && d.kind == DiffKind::ValueMismatch));
        assert!(report
            .diffs
            .iter()
            .any(|d| d.path == "$.items[0].tags.length" && d.kind == DiffKind::ArrayLengthMismatch));
        assert!(report
            .diffs
            .iter()
            .any(|d| d.path == "$.items[1]" && d.kind == DiffKind::MissingInShadow));
    }

    #[test]
    fn recent_mismatches_ring_buffer_is_bounded_to_20() {
        let metrics = ShadowMetrics::new();
        for i in 0..35u64 {
            metrics.push_mismatch(MismatchRecord {
                timestamp_ms: i,
                path: "/canvas/templates".to_string(),
                query: Some(format!("page={i}")),
                report: DiffReport {
                    is_zero_diff: false,
                    primary_status: 200,
                    shadow_status: 500,
                    diffs: vec![],
                },
            });
        }
        let snap = metrics.snapshot();
        assert_eq!(snap.recent_mismatches.len(), MAX_RECENT_MISMATCHES);
        assert_eq!(snap.recent_mismatches.first().unwrap().timestamp_ms, 15);
        assert_eq!(snap.recent_mismatches.last().unwrap().timestamp_ms, 34);
    }
}
