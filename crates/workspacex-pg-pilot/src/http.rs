//! Axum 0.8 HTTP layer for `workspacex-pg-pilot`:
//! - `GET /healthz`
//! - `GET /canvas/templates`
//!
//! Enforces exact HTTP status codes (200 / 400 / 401 / 403 / 503) and JSON contract
//! parity with `apps/api/src/interface/controllers/canvas-template.controller.ts`.

use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::{RawQuery, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde::Serialize;

use crate::domain::{
    is_template_visible, parse_list_templates_query, statuses_for, CanvasTemplateListing,
    ListTemplatesResponse, OrgId,
};
use crate::pg_repo::TemplateRepo;

/// Authenticated caller identity extracted from `Authorization: Bearer <token>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Principal {
    pub user_id: String,
    pub org_id: OrgId,
}

/// Pluggable authentication hook resolving a bearer token into a `Principal`.
pub trait PrincipalResolver: Send + Sync {
    fn resolve(&self, bearer_token: &str) -> Option<Principal>;
}

/// Simple token-map resolver for tests and local pilot runs.
#[derive(Clone, Default)]
pub struct StaticTokenResolver {
    tokens: HashMap<String, Principal>,
}

impl StaticTokenResolver {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert(mut self, token: impl Into<String>, principal: Principal) -> Self {
        self.tokens.insert(token.into(), principal);
        self
    }
}

impl PrincipalResolver for StaticTokenResolver {
    fn resolve(&self, bearer_token: &str) -> Option<Principal> {
        self.tokens.get(bearer_token).cloned()
    }
}

/// Dev/pilot bearer resolver accepting `dev:<user_id>:<org_id>` tokens when explicitly enabled.
#[derive(Clone, Default)]
pub struct DevTokenResolver;

impl PrincipalResolver for DevTokenResolver {
    fn resolve(&self, bearer_token: &str) -> Option<Principal> {
        let rest = bearer_token.strip_prefix("dev:")?;
        let (user_id, org_id_raw) = rest.split_once(':')?;
        if user_id.is_empty() {
            return None;
        }
        let org_id = OrgId::parse(org_id_raw).ok()?;
        Some(Principal {
            user_id: user_id.to_string(),
            org_id,
        })
    }
}

#[derive(Clone)]
pub struct AppState {
    pub repo: Arc<dyn TemplateRepo>,
    pub resolver: Arc<dyn PrincipalResolver>,
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/canvas/templates", get(list_canvas_templates))
        .with_state(state)
}

#[derive(Serialize)]
struct HealthzResponse {
    status: &'static str,
    service: &'static str,
}

async fn healthz() -> Json<HealthzResponse> {
    Json(HealthzResponse {
        status: "ok",
        service: "workspacex-pg-pilot",
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReasonCodeErrorBody {
    reason_code: &'static str,
}

#[derive(Serialize)]
struct SimpleErrorBody {
    error: String,
}

fn extract_bearer_token(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let token = raw.strip_prefix("Bearer ")?.trim();
    if token.is_empty() {
        None
    } else {
        Some(token)
    }
}

async fn list_canvas_templates(
    State(state): State<AppState>,
    headers: HeaderMap,
    RawQuery(raw_query): RawQuery,
) -> Response {
    // 1. Authenticate caller via `Authorization: Bearer <token>`.
    let Some(token) = extract_bearer_token(&headers) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(SimpleErrorBody {
                error: "unauthorized".into(),
            }),
        )
            .into_response();
    };
    let Some(principal) = state.resolver.resolve(token) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(SimpleErrorBody {
                error: "unauthorized".into(),
            }),
        )
            .into_response();
    };

    // 2. Strict query validation (`listTemplates.in.strict()`).
    let query = match parse_list_templates_query(raw_query.as_deref()) {
        Ok(q) => q,
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(SimpleErrorBody {
                    error: err.to_string(),
                }),
            )
                .into_response();
        }
    };

    // 3. Compute effective statuses via single-source `statuses_for` (I-5 & #2366).
    let statuses = statuses_for(query.filter, query.for_binding);

    // 4. Fetch membership + candidate rows inside RLS transaction.
    let fetched = match state
        .repo
        .fetch_member_and_templates(&principal.user_id, &query.org_id, &statuses)
        .await
    {
        Ok(f) => f,
        Err(_) => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(ReasonCodeErrorBody {
                    reason_code: "DEPENDENCY_UNAVAILABLE",
                }),
            )
                .into_response();
        }
    };

    // 5. Require membership in the requested org (`requireOrgMember` -> `NO_PROJECT_ROLE`, 403).
    let Some(membership) = fetched.membership else {
        return (
            StatusCode::FORBIDDEN,
            Json(ReasonCodeErrorBody {
                reason_code: "NO_PROJECT_ROLE",
            }),
        )
            .into_response();
    };

    // 6. Filter by capability visibility (`decideCapabilityVisibility` / `is_template_visible`).
    let visible: Vec<CanvasTemplateListing> = fetched
        .templates
        .into_iter()
        .filter(|row| {
            is_template_visible(
                Some(&membership),
                row.facts.scope,
                row.facts.owner_team_id.as_deref(),
            )
        })
        .map(|row| row.listing)
        .collect();

    (
        StatusCode::OK,
        Json(ListTemplatesResponse { templates: visible }),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{
        CanvasTemplateScopeFacts, GuardedCanvasTemplate, OrgMembership, OrgRole, PaperSize,
        SectionDef, SectionFieldType, TemplateLayoutSource, TemplateStatus, TemplateVisibility,
        PLATFORM_ORG_ID,
    };
    use crate::pg_repo::InMemoryTemplateRepo;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use serde_json::Value;
    use tower::ServiceExt;

    fn sample_template(
        key: &str,
        version: i32,
        status: TemplateStatus,
        visibility: TemplateVisibility,
        owner_team_id: Option<&str>,
    ) -> GuardedCanvasTemplate {
        GuardedCanvasTemplate {
            facts: CanvasTemplateScopeFacts {
                key: key.into(),
                version,
                scope: visibility,
                owner_team_id: owner_team_id.map(str::to_owned),
            },
            listing: CanvasTemplateListing {
                key: key.into(),
                display_name: format!("Template {key}"),
                version,
                status,
                builtin: false,
                visibility,
                underlying_type: "canvas".into(),
                sections: vec![SectionDef {
                    section_id: "s1".into(),
                    key: Some("goals".into()),
                    name: "目标".into(),
                    field_type: Some(SectionFieldType::StickyList),
                    ai_hint: None,
                    order: 0,
                    required: false,
                    capacity: None,
                    layout: None,
                    content: None,
                    color: None,
                    font_size: None,
                    font_weight: None,
                    hide_field_title: None,
                    align: None,
                    valign: None,
                }],
                usage_count: 2,
                tags: vec!["workshop".into()],
                title: "".into(),
                footer: "".into(),
                prompt_text: "".into(),
                recommend_after: vec![],
                size: PaperSize::A1,
                grid_cols: 12,
                grid_rows: 8,
                platform: false,
                layout_source: TemplateLayoutSource::UserEdited,
                created_at: "2026-08-26T00:00:00.000Z".into(),
                updated_at: "2026-08-26T00:00:00.000Z".into(),
            },
        }
    }

    fn build_test_app() -> (Router, InMemoryTemplateRepo) {
        let repo = InMemoryTemplateRepo::new();
        repo.add_membership(
            "user-a",
            "org-acme",
            OrgMembership {
                org_role: OrgRole::Consultant,
                team_id: Some("team-alpha".into()),
            },
        );
        repo.add_membership(
            "user-b",
            "org-other",
            OrgMembership {
                org_role: OrgRole::Admin,
                team_id: None,
            },
        );

        // Org-acme templates across statuses & visibility scopes
        repo.add_template(
            "org-acme",
            sample_template(
                "pub-org",
                1,
                TemplateStatus::Published,
                TemplateVisibility::OrgWide,
                None,
            ),
        );
        repo.add_template(
            "org-acme",
            sample_template(
                "pub-team-alpha",
                1,
                TemplateStatus::Published,
                TemplateVisibility::TeamOnly,
                Some("team-alpha"),
            ),
        );
        repo.add_template(
            "org-acme",
            sample_template(
                "pub-team-beta",
                1,
                TemplateStatus::Published,
                TemplateVisibility::TeamOnly,
                Some("team-beta"),
            ),
        );
        repo.add_template(
            "org-acme",
            sample_template(
                "pub-team-null",
                1,
                TemplateStatus::Published,
                TemplateVisibility::TeamOnly,
                None,
            ),
        );
        repo.add_template(
            "org-acme",
            sample_template(
                "draft-org",
                1,
                TemplateStatus::Draft,
                TemplateVisibility::OrgWide,
                None,
            ),
        );
        repo.add_template(
            "org-acme",
            sample_template(
                "archived-org",
                1,
                TemplateStatus::Archived,
                TemplateVisibility::OrgWide,
                None,
            ),
        );
        // Platform master template (visible to all orgs with platform=true)
        repo.add_template(
            PLATFORM_ORG_ID,
            sample_template(
                "platform-swot",
                1,
                TemplateStatus::Published,
                TemplateVisibility::OrgWide,
                None,
            ),
        );
        // Another tenant's template (isolated by RLS)
        repo.add_template(
            "org-other",
            sample_template(
                "other-secret",
                1,
                TemplateStatus::Published,
                TemplateVisibility::OrgWide,
                None,
            ),
        );

        let resolver = StaticTokenResolver::new()
            .insert(
                "tok-a",
                Principal {
                    user_id: "user-a".into(),
                    org_id: OrgId::parse("org-acme").unwrap(),
                },
            )
            .insert(
                "tok-b",
                Principal {
                    user_id: "user-b".into(),
                    org_id: OrgId::parse("org-other").unwrap(),
                },
            );

        let app = router(AppState {
            repo: Arc::new(repo.clone()),
            resolver: Arc::new(resolver),
        });
        (app, repo)
    }

    async fn json_body(res: Response) -> Value {
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn healthz_returns_200() {
        let (app, _) = build_test_app();
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/healthz")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = json_body(res).await;
        assert_eq!(body["status"], "ok");
        assert_eq!(body["service"], "workspacex-pg-pilot");
    }

    #[tokio::test]
    async fn unauthorized_when_missing_or_invalid_bearer() {
        let (app, _) = build_test_app();
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-acme")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        let res2 = app
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-acme")
                    .header(header::AUTHORIZATION, "Bearer unknown-token")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res2.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn bad_request_on_strict_query_violations() {
        let (app, _) = build_test_app();
        for uri in [
            "/canvas/templates",
            "/canvas/templates?orgId=org-acme&forBinding=1",
            "/canvas/templates?orgId=org-acme&filter=trial",
            "/canvas/templates?orgId=org-acme&unknown=1",
            "/canvas/templates?orgId=BAD_ORG",
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(uri)
                        .header(header::AUTHORIZATION, "Bearer tok-a")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::BAD_REQUEST, "failed for {uri}");
        }
    }

    #[tokio::test]
    async fn forbidden_when_user_is_not_member_of_requested_org() {
        let (app, _) = build_test_app();
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-other")
                    .header(header::AUTHORIZATION, "Bearer tok-a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::FORBIDDEN);
        let body = json_body(res).await;
        assert_eq!(body["reasonCode"], "NO_PROJECT_ROLE");
    }

    #[tokio::test]
    async fn service_unavailable_when_repo_errors() {
        let (app, repo) = build_test_app();
        repo.set_failure(Some("pg down".into()));
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-acme")
                    .header(header::AUTHORIZATION, "Bearer tok-a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
        let body = json_body(res).await;
        assert_eq!(body["reasonCode"], "DEPENDENCY_UNAVAILABLE");
    }

    #[tokio::test]
    async fn list_templates_enforces_visibility_rls_and_issue_2366() {
        let (app, _) = build_test_app();
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-acme")
                    .header(header::AUTHORIZATION, "Bearer tok-a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = json_body(res).await;
        let keys: Vec<&str> = body["templates"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["key"].as_str().unwrap())
            .collect();

        // Visible: draft-org, platform-swot (platform=true), pub-org, pub-team-alpha
        // Excluded:
        // - archived-org (#2366 default excludes archived)
        // - pub-team-beta (wrong team)
        // - pub-team-null (fail-closed)
        // - other-secret (other tenant isolated by RLS)
        assert_eq!(
            keys,
            vec!["draft-org", "platform-swot", "pub-org", "pub-team-alpha"]
        );

        let platform_row = body["templates"]
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["key"] == "platform-swot")
            .unwrap();
        assert_eq!(platform_row["platform"], true);
        // Ensure ownerTeamId is NEVER leaked in response payload
        assert!(platform_row.get("ownerTeamId").is_none());
    }

    #[tokio::test]
    async fn list_templates_for_binding_enforces_i5() {
        let (app, _) = build_test_app();
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-acme&forBinding=true")
                    .header(header::AUTHORIZATION, "Bearer tok-a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = json_body(res).await;
        let keys: Vec<&str> = body["templates"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["key"].as_str().unwrap())
            .collect();
        // Draft and archived excluded; only published + visible returned
        assert_eq!(keys, vec!["platform-swot", "pub-org", "pub-team-alpha"]);

        // forBinding=true + filter=archived => empty array
        let res_empty = app
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-acme&forBinding=true&filter=archived")
                    .header(header::AUTHORIZATION, "Bearer tok-a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_empty.status(), StatusCode::OK);
        let empty_body = json_body(res_empty).await;
        assert_eq!(empty_body["templates"].as_array().unwrap().len(), 0);
    }

    #[tokio::test]
    async fn list_templates_archived_tab_returns_archived() {
        let (app, _) = build_test_app();
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/canvas/templates?orgId=org-acme&filter=archived")
                    .header(header::AUTHORIZATION, "Bearer tok-a")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = json_body(res).await;
        let keys: Vec<&str> = body["templates"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["key"].as_str().unwrap())
            .collect();
        assert_eq!(keys, vec!["archived-org"]);
    }
}
