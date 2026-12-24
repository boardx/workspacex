//! Resolve speech separately from chat reasoning. A signed-in hybrid desktop
//! still owns its local recordings, even if the account API is online.
use super::{
    cloud_account, has_real_cloud_bearer_token, normalize_logical_api_subpath,
    proxy_request_with_path, realtime_asr, strip_api_prefix_pq, GatewayState, RuntimeModeState,
};
use crate::ws_proxy::{bridge_websocket, WsForwardHeaders};
use axum::{
    extract::{Path, Query, Request, State, WebSocketUpgrade},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode, Uri},
    response::{IntoResponse, Response},
    Json,
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::watch;

// A recording socket has no bearer token. Bind each successful reservation to
// its authenticated API destination and capture. Never replay it across regions.
#[derive(Default)]
pub(super) struct Streams {
    pending: Mutex<HashMap<String, Reservation>>,
    changed: watch::Sender<()>,
}

struct Reservation {
    issued: Instant,
    region: String,
    upstream_alias: Option<String>,
}

impl Streams {
    pub(super) fn reset(&self) {
        self.pending.lock().unwrap().clear();
        self.changed.send_replace(());
    }
}

enum Route {
    Local,
    // B/C: project records belong to the signed-in service but audio stays local.
    Hybrid(RuntimeModeState),
    Cloud(RuntimeModeState),
    Unavailable,
}

async fn route(state: &GatewayState) -> Route {
    let mode = state.runtime_mode.read().await;
    if state.is_isolated() || mode.mode == "local-only" {
        return Route::Local;
    }
    let policy = state.policy.get_policy().await;
    if policy.preset == "local-only" {
        return Route::Local;
    }
    match policy.slots.get("audio.asr").map(|s| s.target.as_str()) {
        Some("local")
            if mode.mode == "cloud-online"
                && matches!(policy.preset.as_str(), "hybrid-cn" | "hybrid-flagship") =>
        {
            Route::Hybrid(mode.clone())
        }
        Some("local") | None => Route::Local,
        Some("cloud") => Route::Cloud(mode.clone()),
        _ => Route::Unavailable,
    }
}

pub(super) async fn use_local_asr(state: &GatewayState) -> bool {
    !matches!(route(state).await, Route::Cloud(_))
}

fn authorized(mode: &RuntimeModeState, headers: &HeaderMap) -> bool {
    has_real_cloud_bearer_token(headers) && mode.permits_session(headers)
}

pub(super) async fn status(
    State(state): State<Arc<GatewayState>>,
    headers: HeaderMap,
) -> Json<Value> {
    let transport = match route(&state).await {
        Route::Local | Route::Hybrid(_) => "local",
        Route::Cloud(mode) if authorized(&mode, &headers) => "cloud",
        _ => "unavailable",
    };
    Json(json!({ "transport": transport }))
}

fn unavailable() -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({"reasonCode":"ASR_NOT_CONFIGURED"})),
    )
        .into_response()
}

async fn upstream(state: &GatewayState) -> Option<&str> {
    let api = state.config.api_upstream.trim().trim_end_matches('/');
    if api.is_empty()
        || (api == "http://127.0.0.1:3200" && !state.is_default_local_api_3200_listening().await)
    {
        None
    } else {
        Some(api)
    }
}

async fn cloud_api(state: &GatewayState, mode: &RuntimeModeState, req: Request) -> Response {
    if !authorized(mode, req.headers()) {
        return cloud_account::sign_in_required();
    }
    let path = req.uri().path_and_query().unwrap().as_str().to_owned();
    let subpath = normalize_logical_api_subpath(req.uri().path()).to_owned();
    let stripped = strip_api_prefix_pq(&path);
    if let Some(api) = upstream(state).await {
        let forward = if state.config.strip_api_prefix {
            &stripped
        } else {
            &path
        };
        return proxy_request_with_path(&state.client, api, req, forward).await;
    }
    cloud_account::proxy_cloud_api_request(state, mode, req, &subpath, &stripped).await
}

fn local_id(id: &str, prefix: &str) -> bool {
    id.strip_prefix(prefix)
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit()))
}

fn cloud_transcript(id: &str) -> bool {
    id.strip_prefix("personal-transcription-")
        .is_some_and(|s| !s.is_empty())
}

// Keep edits and resumed captures on the original device after a policy change.
async fn recording_route(state: &GatewayState, id: &str) -> Route {
    if local_id(id, "rec-") {
        return Route::Local;
    }
    match route(state).await {
        // A local-only recorder could not save back to a cloud-owned transcript.
        Route::Local if cloud_transcript(id) => Route::Unavailable,
        other => other,
    }
}

// projectId describes the entry point, not an API filter. Strip it without
// changing the encoding of any existing search, tag or pagination parameters.
fn take_project_hint(req: &mut Request) -> Result<bool, StatusCode> {
    let Some(query) = req.uri().query() else {
        return Ok(false);
    };
    let Query(fields) = Query::<Vec<(String, String)>>::try_from_uri(req.uri())
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let mut project = false;
    let mut forwarded = req.uri().path().to_owned();
    let mut separator = '?';
    for ((name, value), raw) in fields
        .into_iter()
        .zip(query.split('&').filter(|p| !p.is_empty()))
    {
        if name == "projectId" {
            project |= !value.trim().is_empty();
        } else {
            forwarded.push(separator);
            forwarded.push_str(raw);
            separator = '&';
        }
    }
    *req.uri_mut() = forwarded.parse().map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(project)
}

pub(super) async fn recordings(
    state: &Arc<GatewayState>,
    mut req: Request,
    path: &str,
) -> Response {
    let id = path
        .strip_prefix("/recording/realtime-asr/sessions/")
        .and_then(|rest| rest.split('/').next())
        .unwrap_or_default();
    let project = match take_project_hint(&mut req) {
        Ok(true) => matches!(
            (req.method(), path),
            (
                &Method::GET | &Method::POST,
                "/recording/realtime-asr/sessions"
            ) | (&Method::GET, "/recording/realtime-asr/tags")
        ),
        Ok(false) => false,
        Err(status) => return status.into_response(),
    };
    // Cancelling local mic startup never reserved a remote capture. Do not
    // stop a cloud recording on the same note, even after switching to D.
    if cloud_transcript(id) && req.method() == Method::POST && path.ends_with("/stop") {
        let (parts, body) = req.into_parts();
        let Ok(bytes) = axum::body::to_bytes(body, 16 * 1024).await else {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        };
        if serde_json::from_slice::<Value>(&bytes)
            .ok()
            .and_then(|v| v["captureId"].as_str().map(|c| local_id(c, "cap-")))
            == Some(true)
        {
            return StatusCode::NO_CONTENT.into_response();
        }
        req = Request::from_parts(parts, bytes.into());
    }
    match recording_route(state, id).await {
        Route::Hybrid(mode)
            if cloud_transcript(id) || (project && has_real_cloud_bearer_token(req.headers())) =>
        {
            cloud_api(state, &mode, req).await
        }
        Route::Local | Route::Hybrid(_) => {
            crate::local_api::handle_local_api_request(state, req, path).await
        }
        Route::Cloud(mode) => cloud_api(state, &mode, req).await,
        Route::Unavailable => unavailable(),
    }
}

fn key(path: &str, ticket: &str) -> String {
    crate::updater::sha256_hex(format!("{path}\n{ticket}").as_bytes())
}

pub(super) async fn ticket(
    State(state): State<Arc<GatewayState>>,
    session: Path<String>,
    mut req: Request,
) -> Response {
    let changed = state.speech_routes.changed.subscribe();
    let mode = match recording_route(&state, &session.0).await {
        Route::Hybrid(mode)
            if cloud_transcript(&session.0) && !authorized(&mode, req.headers()) =>
        {
            return cloud_account::sign_in_required()
        }
        Route::Local | Route::Hybrid(_) => {
            return realtime_asr::issue_local_realtime_asr_ticket(session)
                .await
                .into_response()
        }
        Route::Cloud(mode) => mode,
        Route::Unavailable => return unavailable(),
    };
    // This response must be readable before it reaches the webview.
    req.headers_mut().insert(
        header::ACCEPT_ENCODING,
        HeaderValue::from_static("identity"),
    );
    let response = cloud_api(&state, &mode, req).await;
    if !response.status().is_success() {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 64 * 1024).await else {
        return unavailable();
    };
    let Ok(mut payload) = serde_json::from_slice::<Value>(&bytes) else {
        return unavailable();
    };
    let (Some(path), Some(ticket), Some(capture)) = (
        payload["websocketPath"].as_str(),
        payload["ticket"].as_str(),
        payload["captureId"].as_str(),
    ) else {
        return unavailable();
    };
    // The deployed API issues a query-based alias shared with project ASR.
    // Only expose the personal endpoint to the webview so every socket hits
    // our one-use ticket and policy checks, even with an explicit API proxy.
    let path = normalize_logical_api_subpath(path);
    let session = &session.0;
    let canonical = format!("/recording/realtime-asr/sessions/{session}/captures/{capture}/stream");
    let upstream_alias = if path == canonical {
        None
    } else if path == format!("/recording/sessions/{session}/asr-stream?captureId={capture}")
        && [session.as_str(), capture].iter().all(|id| {
            !id.is_empty()
                && id
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        })
    {
        Some(path.to_owned())
    } else {
        return unavailable();
    };
    let key = key(&canonical, ticket);
    let bytes = if upstream_alias.is_some() {
        payload["websocketPath"] = Value::String(canonical);
        parts.headers.remove(header::CONTENT_LENGTH);
        bytes::Bytes::from(payload.to_string())
    } else {
        bytes
    };
    let mut pending = state.speech_routes.pending.lock().unwrap();
    pending.retain(|_, r| r.issued.elapsed() < Duration::from_secs(600));
    if pending.len() >= 256 || changed.has_changed().unwrap_or(true) {
        return unavailable();
    }
    pending.insert(
        key,
        Reservation {
            issued: Instant::now(),
            region: mode.cloud_origin,
            upstream_alias,
        },
    );
    Response::from_parts(parts, bytes.into())
}

async fn connect(
    state: Arc<GatewayState>,
    mode: RuntimeModeState,
    uri: Uri,
    ws: WebSocketUpgrade,
    protocol: Option<String>,
    mut changed: watch::Receiver<()>,
) -> Response {
    let path = uri.path_and_query().unwrap().as_str();
    let stripped = strip_api_prefix_pq(path);
    let (base, target) = if let Some(api) = upstream(&state).await {
        (
            api.to_owned(),
            if state.config.strip_api_prefix {
                stripped
            } else {
                path.to_owned()
            },
        )
    } else {
        (mode.cloud_origin, format!("/api{stripped}"))
    };
    let ws = if let Some(p) = protocol.clone() {
        ws.protocols([p])
    } else {
        ws
    };
    ws.on_upgrade(move |socket| async move {
        // Never forward local cookies. Stop streaming when the active policy or origin changes.
        let headers = WsForwardHeaders {
            protocol,
            ..Default::default()
        };
        tokio::select! {
            biased;
            _ = changed.changed() => {},
            _ = bridge_websocket(socket, &base, &target, headers) => {},
        }
    })
}

pub(super) async fn stream(
    State(state): State<Arc<GatewayState>>,
    ids: Path<(String, String)>,
    uri: Uri,
    Query(query): Query<HashMap<String, String>>,
    ws: WebSocketUpgrade,
) -> Response {
    let changed = state.speech_routes.changed.subscribe();
    let ticket = query.get("ticket").map(String::as_str).unwrap_or("");
    let (session, _) = &ids.0;
    match recording_route(&state, session).await {
        Route::Local | Route::Hybrid(_)
            if ticket.is_empty() || ticket.starts_with("local-asr-") =>
        {
            realtime_asr::ws_local_realtime_asr(ids, State(state), ws).await
        }
        Route::Cloud(mode) => {
            let reservation = state
                .speech_routes
                .pending
                .lock()
                .unwrap()
                .remove(&key(normalize_logical_api_subpath(uri.path()), ticket));
            let Some(reservation) = reservation.filter(|r| {
                r.region == mode.cloud_origin && r.issued.elapsed() < Duration::from_secs(600)
            }) else {
                return StatusCode::UNAUTHORIZED.into_response();
            };
            let uri = if let Some(alias) = reservation.upstream_alias {
                let prefix = if uri.path().starts_with("/api/") {
                    "/api"
                } else {
                    ""
                };
                let Ok(target) = format!("{prefix}{alias}&ticket={ticket}").parse() else {
                    return unavailable();
                };
                target
            } else {
                uri
            };
            connect(state, mode, uri, ws, None, changed).await
        }
        _ => unavailable(),
    }
}

pub(super) async fn draft(
    State(state): State<Arc<GatewayState>>,
    uri: Uri,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let changed = state.speech_routes.changed.subscribe();
    let Route::Cloud(mode) = route(&state).await else {
        return unavailable();
    };
    let protocol = headers
        .get(header::SEC_WEBSOCKET_PROTOCOL)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let Some(token) = protocol
        .strip_prefix("bearer.")
        .filter(|s| !s.contains(','))
    else {
        return cloud_account::sign_in_required();
    };
    let Ok(auth) = HeaderValue::from_str(&format!("Bearer {token}")) else {
        return cloud_account::sign_in_required();
    };
    let mut bearer = HeaderMap::new();
    bearer.insert(header::AUTHORIZATION, auth);
    if !authorized(&mode, &bearer) {
        return cloud_account::sign_in_required();
    }
    connect(state, mode, uri, ws, Some(protocol.to_owned()), changed).await
}
