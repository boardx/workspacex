//! The login service, wallet and authenticated AI calls share a single gateway origin.
use super::{is_hop_by_hop, GatewayState, RuntimeModeState, UpdateModeRequest};
use crate::policy::{PolicyError, PolicyUpdateRequest, RoutingPolicy};
use axum::{
    body::Body,
    extract::Request,
    http::{HeaderMap, HeaderName, HeaderValue},
    response::Response,
};
use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use http_body_util::BodyExt;
use serde_json::json;
use serde_json::Value;
use std::{collections::BTreeMap, io, path::Path, sync::Arc};

mod default_region;

pub(super) const DEFAULT_ORIGIN: &str = "https://app.workspacex.cn";

fn regions() -> BTreeMap<&'static str, &'static str> {
    BTreeMap::from([
        ("cn", DEFAULT_ORIGIN),
        ("us", "https://app.workspacex.us"),
        ("devapp", "https://devapp.boardx.us"),
    ])
}

pub(super) fn initial_mode(
    isolated: bool,
    persisted: Option<&Path>,
    fresh_desktop: bool,
) -> RuntimeModeState {
    initial_mode_with(
        isolated,
        persisted,
        fresh_desktop,
        std::env::var("WORKSPACEX_CLOUD_URL").ok().as_deref(),
        default_region::recommended,
    )
}

fn initial_mode_with(
    isolated: bool,
    persisted: Option<&Path>,
    fresh_desktop: bool,
    deployment: Option<&str>,
    recommend: impl FnOnce() -> &'static str,
) -> RuntimeModeState {
    let mut current = RuntimeModeState {
        mode: if isolated {
            "local-only"
        } else {
            "cloud-online"
        }
        .into(),
        cloud_region: "cn".into(),
        cloud_origin: DEFAULT_ORIGIN.into(),
        session_digests: None,
    };
    if isolated {
        return current;
    }
    let path = persisted.map(|dir| dir.join("runtime-mode.json"));
    if let Some(saved) = path
        .as_ref()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|raw| serde_json::from_slice::<RuntimeModeState>(&raw).ok())
        .filter(|saved| !saved.mode.trim().is_empty() && !saved.cloud_origin.trim().is_empty())
    {
        current = saved;
    } else {
        let damaged = path
            .as_ref()
            .is_some_and(|p| !matches!(p.try_exists(), Ok(false)));
        if damaged {
            // A corrupt or inaccessible file gives no evidence of the old origin.
            current.session_digests = Some(Vec::new());
        }
        if let Some(origin) = deployment.map(str::trim).filter(|url| !url.is_empty()) {
            let origin = origin.trim_end_matches('/');
            if origin.starts_with("http://") || origin.starts_with("https://") {
                current.cloud_origin = origin.into();
            }
        } else if let Some(path) = path.filter(|_| fresh_desktop && !damaged) {
            // Pin even an automatic choice before use. A surviving WebView token
            // must never reach a service inferred from the device's settings.
            current.session_digests = Some(Vec::new());
            let region = recommend();
            let recommended = RuntimeModeState {
                cloud_region: region.into(),
                cloud_origin: regions()[region].into(),
                ..current.clone()
            };
            if crate::policy::write_json_atomic(&path, &recommended).is_ok() {
                current = recommended;
            }
        }
    }
    // Older saved configurations and explicit deployment URLs can have a stale region label.
    if let Some((region, _)) = regions()
        .into_iter()
        .find(|(_, url)| *url == current.cloud_origin)
    {
        current.cloud_region = region.into();
    }
    current
}

pub(super) async fn update_policy(
    state: &GatewayState,
    req: PolicyUpdateRequest,
) -> Result<RoutingPolicy, PolicyError> {
    // Serialize policy and account switches so a slow save cannot restore another service.
    let mut guard = state.runtime_mode.write().await;
    state
        .policy
        .update_policy_with(req, |updated| {
            if !state.is_isolated() && !state.is_strict_offline() {
                let mut next = guard.clone();
                next.mode = if updated.preset == "local-only" {
                    "local-only"
                } else {
                    "cloud-online"
                }
                .into();
                persist(state, &next)?;
                *guard = next;
                state.speech_routes.reset();
            }
            Ok(())
        })
        .await
}

fn persist(state: &GatewayState, next: &RuntimeModeState) -> io::Result<()> {
    if !state.is_isolated() && state.persist_runtime_mode {
        crate::policy::write_json_atomic(&state.data_root_dir.join("runtime-mode.json"), next)?;
    }
    Ok(())
}

fn is_loopback_origin(origin: &str) -> bool {
    reqwest::Url::parse(origin).is_ok_and(|url| {
        matches!(url.scheme(), "http" | "https")
            && matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"))
            && url.origin().ascii_serialization() == origin
    })
}

// A test server can outlive its process in runtime-mode.json. Offer an explicit
// region choice without redirecting credentials or replacing a fixed deployment.
fn is_temporary_loopback(origin: &str, deployment: Option<&str>) -> bool {
    is_loopback_origin(origin)
        && !deployment
            .and_then(|value| reqwest::Url::parse(value.trim()).ok())
            .is_some_and(|url| url.origin().ascii_serialization() == origin)
}

pub(super) async fn core_get_mode(State(state): State<Arc<GatewayState>>) -> impl IntoResponse {
    let current = state.runtime_mode.read().await;
    let available = regions();
    let strict_offline = state.is_strict_offline();
    let selectable = !strict_offline
        && state.config.api_upstream.trim().is_empty()
        && available.get(current.cloud_region.as_str()).copied()
            == Some(current.cloud_origin.as_str());
    let desktop = state.requires_cloud_account();
    let recoverable = desktop
        && is_temporary_loopback(
            &current.cloud_origin,
            std::env::var("WORKSPACEX_CLOUD_URL").ok().as_deref(),
        );
    let effective_mode = if strict_offline {
        "local-only"
    } else {
        current.mode.as_str()
    };
    Json(json!({
        "ok": true,
        "mode": effective_mode,
        "strict_offline": strict_offline,
        "cloud_region": current.cloud_region,
        "cloud_origin": current.cloud_origin,
        "regions": available,
        "cloud_region_selectable": selectable,
        "cloud_region_recoverable": recoverable,
        "aidt_legacy_import": desktop && effective_mode == "local-only",
    }))
}

pub(super) async fn core_set_mode(
    State(state): State<Arc<GatewayState>>,
    Json(body): Json<UpdateModeRequest>,
) -> impl IntoResponse {
    let mut guard = state.runtime_mode.write().await;
    let mut next = guard.clone();
    if let Some(mode) = body.mode {
        if matches!(
            mode.as_str(),
            "local-only" | "guest-offline" | "cloud-offline" | "cloud-online"
        ) {
            next.mode = mode;
        }
    }
    if let Some(region) = body.cloud_region {
        let Some(&origin) = regions().get(region.as_str()) else {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"ok": false, "error": "INVALID_CLOUD_REGION"})),
            )
                .into_response();
        };
        next.cloud_region = region;
        next.cloud_origin = origin.into();
    }
    if let Some(origin) = body.cloud_origin {
        let trimmed = origin.trim().trim_end_matches('/');
        // Public service changes only take a region. Retain the explicit loopback
        // test server and deployment-configured origin, never a form-supplied remote host.
        if !is_loopback_origin(trimmed) && trimmed != next.cloud_origin {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"ok": false, "error": "INVALID_CLOUD_ORIGIN"})),
            )
                .into_response();
        }
        next.cloud_origin = trimmed.into();
    }
    if next.cloud_origin != guard.cloud_origin {
        next.session_digests = Some(Vec::new());
    }
    if persist(&state, &next).is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": "MODE_PERSIST_FAILED"})),
        )
            .into_response();
    }
    *guard = next;
    state.speech_routes.reset();
    Json(json!({
        "ok": true,
        "mode": guard.mode,
        "cloud_region": guard.cloud_region,
        "cloud_origin": guard.cloud_origin,
    }))
    .into_response()
}

// A switch affects every window using the gateway. After it, only accept sessions
// actually issued by the new service, even for clients with separate localStorage.
// Older installs without a binding keep their signed-in session until the first service change.
impl RuntimeModeState {
    pub(crate) fn is_official_cloud_origin(&self) -> bool {
        regions().get(self.cloud_region.as_str()).copied() == Some(self.cloud_origin.as_str())
    }

    pub(crate) fn permits_session(&self, headers: &HeaderMap) -> bool {
        let Some(known) = &self.session_digests else {
            return true;
        };
        let Some(auth) = headers.get(axum::http::header::AUTHORIZATION) else {
            return true;
        };
        let Some((kind, token)) = auth.to_str().ok().and_then(|s| s.trim().split_once(' ')) else {
            return false;
        };
        kind.eq_ignore_ascii_case("bearer")
            && known.contains(&crate::updater::sha256_hex(token.trim().as_bytes()))
    }
}

pub(super) fn sign_in_required() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({"error": "SIGN_IN_REQUIRED", "reasonCode": "SESSION_EXPIRED"})),
    )
        .into_response()
}

async fn remember_session(state: &GatewayState, origin: &str, bytes: &[u8]) -> bool {
    let Ok(body) = serde_json::from_slice::<Value>(bytes) else {
        return false;
    };
    let Some(token) = body
        .get("sessionToken")
        .or_else(|| body.pointer("/session/sessionToken"))
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
    else {
        return true; // successful verification without automatic sign-in
    };
    let mut guard = state.runtime_mode.write().await;
    if guard.cloud_origin != origin {
        return false;
    }
    let mut next = guard.clone();
    let sessions = next.session_digests.get_or_insert_with(Vec::new);
    let digest = crate::updater::sha256_hex(token.as_bytes());
    sessions.retain(|hash| hash != &digest);
    sessions.insert(0, digest);
    sessions.truncate(16);
    if persist(state, &next).is_err() {
        return false;
    }
    *guard = next;
    true
}

pub(super) async fn proxy_cloud_api_request(
    state: &GatewayState,
    mode: &RuntimeModeState,
    req: Request,
    api_subpath: &str,
    api_subpath_with_query: &str,
) -> Response {
    const EXPECTED_ACCOUNT_ORIGIN: &str = "x-wsx-expected-account-origin";
    let cloud_origin = &mode.cloud_origin;
    // Another window may switch regions after the form's last check. Compare
    // against the routing snapshot only. The header never chooses the target.
    if req
        .headers()
        .get_all(EXPECTED_ACCOUNT_ORIGIN)
        .iter()
        .any(|value| value.as_bytes() != cloud_origin.as_bytes())
    {
        return (
            StatusCode::CONFLICT,
            Json(json!({
                "error": "ACCOUNT_SERVICE_CHANGED",
                "reasonCode": "ACCOUNT_SERVICE_CHANGED",
            })),
        )
            .into_response();
    }
    let method = req.method().clone();
    let bind_session = mode.session_digests.is_some()
        && method == axum::http::Method::POST
        && matches!(
            api_subpath,
            "/auth/login"
                | "/auth/wechat/login"
                | "/auth/email-verifications/confirm"
                | "/org-invites/activate"
                | "/org-invites/activate-via-link"
                | "/org-invites/accept"
                | "/org-invites/accept-via-link"
                | "/project-invitations/activate"
        );
    let target_url = format!(
        "{}/api{}",
        cloud_origin.trim_end_matches('/'),
        api_subpath_with_query
    );

    let mut builder = state.updater_client.request(
        reqwest::Method::from_bytes(method.as_str().as_bytes()).unwrap_or(reqwest::Method::GET),
        &target_url,
    );
    for (name, value) in req.headers() {
        if name != EXPECTED_ACCOUNT_ORIGIN
            && !is_hop_by_hop(name.as_str())
            && !(bind_session && name == axum::http::header::ACCEPT_ENCODING)
        {
            builder = builder.header(name.as_str(), value.as_bytes());
        }
    }

    if bind_session {
        builder = builder.header(axum::http::header::ACCEPT_ENCODING, "identity");
    }
    let body_bytes = match req.into_body().collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(_) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": "REQUEST_BODY_UNREADABLE", "traceId": "local-core" })),
            )
                .into_response();
        }
    };
    if !body_bytes.is_empty() {
        builder = builder.body(body_bytes);
    }

    let upstream_resp = match builder.send().await {
        Ok(resp) => resp,
        Err(_) => {
            if method == axum::http::Method::GET && api_subpath.starts_with("/sync/") {
                return Json(json!({
                    "ok": true,
                    "orgId": "guest-local-org",
                    "storageAuthority": "offline-recovery-staging",
                    "workshops": [],
                    "claimedCount": 0,
                    "deviceCount": 0,
                    "syncedAt": null,
                    "lastSyncedAt": null
                }))
                .into_response();
            }
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({
                    "error": "CLOUD_UPSTREAM_UNAVAILABLE",
                    "reasonCode": "DEPENDENCY_UNAVAILABLE",
                    "traceId": "local-core"
                })),
            )
                .into_response();
        }
    };

    let status =
        StatusCode::from_u16(upstream_resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let headers = upstream_resp.headers().clone();
    let mut out = Response::builder().status(status);
    for (name, value) in headers.iter() {
        if !is_hop_by_hop(name.as_str()) {
            if let (Ok(hn), Ok(hv)) = (
                HeaderName::from_bytes(name.as_str().as_bytes()),
                HeaderValue::from_bytes(value.as_bytes()),
            ) {
                out = out.header(hn, hv);
            }
        }
    }
    if bind_session && status.is_success() {
        let Ok(bytes) = upstream_resp.bytes().await else {
            return StatusCode::BAD_GATEWAY.into_response();
        };
        if !remember_session(state, cloud_origin, &bytes).await {
            return sign_in_required();
        }
        return out
            .body(Body::from(bytes))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }
    let stream = upstream_resp.bytes_stream();
    out.body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[cfg(test)]
mod startup_tests {
    use super::*;
    use std::fs;

    fn no_lookup() -> &'static str {
        panic!("the device region must not be consulted")
    }

    fn old_session() -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(
            "authorization",
            HeaderValue::from_static("Bearer old-token"),
        );
        headers
    }

    #[test]
    fn desktop_login_service_preserves_explicit_loopback_deployments() {
        let origin = "http://localhost:42187";
        assert!(!is_temporary_loopback(origin, Some(origin)));
        assert!(!is_temporary_loopback(
            origin,
            Some(" http://LOCALHOST:42187/ ")
        ));
        assert!(is_temporary_loopback(
            origin,
            Some("http://localhost:42188")
        ));
        assert!(is_temporary_loopback("https://[::1]:42187", None));
        assert!(!is_temporary_loopback("http://localhost:42187/path", None));
        assert!(!is_temporary_loopback("https://custom.example", None));
    }

    #[test]
    fn first_recommendation_is_pinned_and_rejects_unbound_tokens() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let mode = initial_mode_with(false, Some(&dir), true, None, || "us");
        assert_eq!(mode.cloud_origin, regions()["us"]);
        assert!(!mode.permits_session(&old_session()));
        assert!(mode.permits_session(&HeaderMap::new()));

        let restored = initial_mode_with(false, Some(&dir), true, Some(DEFAULT_ORIGIN), no_lookup);
        assert_eq!(restored.cloud_region, "us");
        assert!(!restored.permits_session(&old_session()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn legacy_profile_deployment_and_isolation_skip_recommendation() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let legacy = initial_mode_with(false, Some(&dir), false, None, no_lookup);
        assert_eq!(legacy.cloud_origin, DEFAULT_ORIGIN);
        assert!(legacy.permits_session(&old_session()));
        let deployed = initial_mode_with(false, Some(&dir), true, Some(regions()["us"]), no_lookup);
        assert_eq!(deployed.cloud_region, "us");
        let isolated = initial_mode_with(true, Some(&dir), true, Some(regions()["us"]), no_lookup);
        assert_eq!(isolated.mode, "local-only");
        assert_eq!(isolated.cloud_origin, DEFAULT_ORIGIN);
        assert!(!dir.exists());
    }

    #[test]
    fn save_failure_or_corruption_never_activates_a_different_region() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let file = dir.join("runtime-mode.json");
        let failed = initial_mode_with(false, Some(&dir), true, None, || {
            fs::create_dir_all(&file).unwrap(); // atomic rename onto a directory must fail
            "us"
        });
        assert_eq!(failed.cloud_origin, DEFAULT_ORIGIN);
        assert!(!failed.permits_session(&old_session()));
        fs::remove_dir(&file).unwrap();
        fs::write(&file, "{").unwrap();
        let damaged = initial_mode_with(false, Some(&dir), true, None, no_lookup);
        assert_eq!(damaged.cloud_origin, DEFAULT_ORIGIN);
        assert!(!damaged.permits_session(&old_session()));
        assert_eq!(fs::read_to_string(file).unwrap(), "{");
        fs::remove_dir_all(dir).unwrap();
    }
}
