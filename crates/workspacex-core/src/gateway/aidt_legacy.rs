use std::sync::Arc;

use axum::extract::{Query, Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::Deserialize;

use super::{cloud_account, has_real_cloud_bearer_token, GatewayState};
use crate::local_api::{handle_local_api_request, DEFAULT_LOCAL_ORG_ID};

// A required scalar rejects both missing and repeated keys before the legacy
// handler converts the query to a map. Empty and guest scopes there mean ALL.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct ProjectScope {
    org_id: String,
}

pub(super) async fn list_projects(
    State(state): State<Arc<GatewayState>>,
    Query(scope): Query<ProjectScope>,
    request: Request,
) -> Response {
    let mode = state.runtime_mode.read().await;
    if !state.requires_cloud_account() || mode.mode != "local-only" {
        return StatusCode::FORBIDDEN.into_response();
    }
    if !has_real_cloud_bearer_token(request.headers()) || !mode.permits_session(request.headers()) {
        return cloud_account::sign_in_required();
    }
    if matches!(scope.org_id.trim(), "" | DEFAULT_LOCAL_ORG_ID) {
        return StatusCode::BAD_REQUEST.into_response();
    }

    // Call the built-in SQLite reader directly. This route never enters the
    // gateway's cloud forwarding or external API fallback paths.
    handle_local_api_request(&state, request, "/projects").await
}
