//! P0 Rust Pilot: Read-only `GET /v1/canvas/templates` contract & permission parity module.
//!
//! Mirrors the exact business semantics and response contract of
//! `apps/api/src/application/canvas/list-templates.ts`,
//! `apps/api/src/domain/canvas/template-lifecycle.ts`,
//! `apps/api/src/domain/identity/permission-decision.ts`, and
//! `packages/contracts/src/canvas.ts` (`operations.listTemplates`).

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TemplateStatus {
    Draft,
    Trial,
    Published,
    Archived,
}

impl TemplateStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Trial => "trial",
            Self::Published => "published",
            Self::Archived => "archived",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw {
            "draft" => Ok(Self::Draft),
            "trial" => Ok(Self::Trial),
            "published" => Ok(Self::Published),
            "archived" => Ok(Self::Archived),
            other => Err(format!("unknown template status: {other}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TemplateFilter {
    All,
    Published,
    Draft,
    Archived,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TemplateVisibility {
    #[serde(rename = "org-wide")]
    OrgWide,
    #[serde(rename = "team-only")]
    TeamOnly,
}

impl TemplateVisibility {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::OrgWide => "org-wide",
            Self::TeamOnly => "team-only",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw {
            "org-wide" => Ok(Self::OrgWide),
            "team-only" => Ok(Self::TeamOnly),
            other => Err(format!("unknown template visibility: {other}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OrgRole {
    Admin,
    Lead,
    Member,
    Compliance,
}

impl OrgRole {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Admin => "admin",
            Self::Lead => "lead",
            Self::Member => "member",
            Self::Compliance => "compliance",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw {
            "admin" => Ok(Self::Admin),
            "lead" => Ok(Self::Lead),
            "member" => Ok(Self::Member),
            "compliance" => Ok(Self::Compliance),
            other => Err(format!("unknown org role: {other}")),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrincipalSession {
    pub user_id: String,
    pub org_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrgMembership {
    pub user_id: String,
    pub org_id: String,
    pub org_role: OrgRole,
    pub team_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionDef {
    pub section_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub name: String,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub field_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ai_hint: Option<String>,
    pub order: u32,
    pub required: bool,
    pub capacity: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasTemplateListing {
    pub key: String,
    pub display_name: String,
    pub version: u32,
    pub status: TemplateStatus,
    pub builtin: bool,
    pub visibility: TemplateVisibility,
    pub underlying_type: String,
    pub sections: Vec<SectionDef>,
    pub usage_count: u32,
    pub tags: Vec<String>,
    pub title: String,
    pub footer: String,
    pub prompt_text: String,
    pub recommend_after: Vec<String>,
    pub size: String,
    pub grid_cols: u32,
    pub grid_rows: u32,
    pub platform: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CanvasTemplateRecord {
    pub org_id: Option<String>,
    pub owner_team_id: Option<String>,
    pub listing: CanvasTemplateListing,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListTemplatesQuery {
    pub org_id: String,
    pub filter: Option<TemplateFilter>,
    pub for_binding: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListTemplatesResponse {
    pub templates: Vec<CanvasTemplateListing>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TemplateApiError {
    BadRequest(&'static str, String),
    Unauthorized(&'static str, String),
    Forbidden(&'static str, String),
    Internal(String),
}

const ALL_STATUSES: [TemplateStatus; 4] = [
    TemplateStatus::Draft,
    TemplateStatus::Trial,
    TemplateStatus::Published,
    TemplateStatus::Archived,
];

/// Invariant I-5: only `published` templates may be bound to new agenda segments.
pub fn can_create_new_binding(status: TemplateStatus) -> bool {
    status == TemplateStatus::Published
}

/// Exact Rust port of `statusesFor()` in `apps/api/src/application/canvas/list-templates.ts`.
///
/// - `for_binding == Some(true)` restricts to `can_create_new_binding` (`[Published]`).
/// - `filter == None` or `Some(All)` excludes `Archived` (#2366).
/// - Result is the intersection, so `forBinding=true&filter=archived` returns empty `[]`.
pub fn statuses_for(
    filter: Option<TemplateFilter>,
    for_binding: Option<bool>,
) -> Vec<TemplateStatus> {
    let by_binding: Vec<TemplateStatus> = if for_binding == Some(true) {
        ALL_STATUSES
            .into_iter()
            .filter(|s| can_create_new_binding(*s))
            .collect()
    } else {
        ALL_STATUSES.to_vec()
    };

    let by_filter: Vec<TemplateStatus> = match filter {
        None | Some(TemplateFilter::All) => ALL_STATUSES
            .into_iter()
            .filter(|s| *s != TemplateStatus::Archived)
            .collect(),
        Some(TemplateFilter::Published) => vec![TemplateStatus::Published],
        Some(TemplateFilter::Draft) => vec![TemplateStatus::Draft],
        Some(TemplateFilter::Archived) => vec![TemplateStatus::Archived],
    };

    by_binding
        .into_iter()
        .filter(|s| by_filter.contains(s))
        .collect()
}

/// Exact Rust port of `decide()` / `decideCapabilityVisibility()` for org-level visibility.
///
/// - Requires active org membership (`org_role.is_some()`).
/// - `org-wide` is visible to all members of the organization.
/// - `team-only` is visible ONLY when requester's `team_id` matches `owner_team_id`.
pub fn is_template_visible(
    org_role: Option<OrgRole>,
    requester_team_id: Option<&str>,
    visibility: TemplateVisibility,
    owner_team_id: Option<&str>,
) -> bool {
    if org_role.is_none() {
        return false;
    }
    match visibility {
        TemplateVisibility::OrgWide => true,
        TemplateVisibility::TeamOnly => match (requester_team_id, owner_team_id) {
            (Some(req_team), Some(owner_team)) => req_team == owner_team,
            _ => false,
        },
    }
}

/// Strict query parser matching `C.operations.listTemplates.in` (`.strict()`) and
/// `queryBoolean()` in `apps/api/src/interface/controllers/canvas-template.controller.ts`.
pub fn parse_list_templates_query(
    raw: &HashMap<String, String>,
) -> Result<ListTemplatesQuery, TemplateApiError> {
    for key in raw.keys() {
        if !matches!(key.as_str(), "orgId" | "filter" | "forBinding") {
            return Err(TemplateApiError::BadRequest(
                "INVALID_QUERY_PARAMETER",
                format!("unexpected query parameter: {key}"),
            ));
        }
    }

    let org_id = raw
        .get("orgId")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            TemplateApiError::BadRequest("INVALID_QUERY_PARAMETER", "orgId is required".to_string())
        })?;

    let filter = match raw.get("filter") {
        None => None,
        Some(v) => match v.as_str() {
            "all" => Some(TemplateFilter::All),
            "published" => Some(TemplateFilter::Published),
            "draft" => Some(TemplateFilter::Draft),
            "archived" => Some(TemplateFilter::Archived),
            other => {
                return Err(TemplateApiError::BadRequest(
                    "INVALID_QUERY_PARAMETER",
                    format!("invalid filter value: {other}"),
                ))
            }
        },
    };

    let for_binding = match raw.get("forBinding") {
        None => None,
        Some(v) => match v.as_str() {
            "true" => Some(true),
            "false" => Some(false),
            other => {
                return Err(TemplateApiError::BadRequest(
                    "INVALID_QUERY_PARAMETER",
                    format!("forBinding must be literal \"true\" or \"false\", got: {other}"),
                ))
            }
        },
    };

    Ok(ListTemplatesQuery {
        org_id,
        filter,
        for_binding,
    })
}

/// Port trait for reading principal sessions, org memberships, and canvas templates.
/// Local/pilot mode uses `SqliteCanvasTemplateStore`; P2 cloud mode can plug in `sqlx::PgPool`
/// with PostgreSQL RLS without changing any business or HTTP layer code.
pub trait CanvasTemplateReadPort: Send + Sync {
    fn resolve_bearer_token(&self, token: &str) -> Result<Option<PrincipalSession>, String>;
    fn find_org_membership(
        &self,
        user_id: &str,
        org_id: &str,
    ) -> Result<Option<OrgMembership>, String>;
    fn list_templates_for_org(
        &self,
        org_id: &str,
        statuses: &[TemplateStatus],
    ) -> Result<Vec<CanvasTemplateRecord>, String>;
}

/// Core read-only use case matching `listTemplates()` in `apps/api/src/application/canvas/list-templates.ts`.
pub fn execute_list_templates(
    port: &dyn CanvasTemplateReadPort,
    bearer_token: Option<&str>,
    raw_query: &HashMap<String, String>,
) -> Result<ListTemplatesResponse, TemplateApiError> {
    let token = bearer_token
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .ok_or_else(|| {
            TemplateApiError::Unauthorized(
                "UNAUTHENTICATED",
                "Bearer authorization token is required".to_string(),
            )
        })?;

    let principal = port
        .resolve_bearer_token(token)
        .map_err(TemplateApiError::Internal)?
        .ok_or_else(|| {
            TemplateApiError::Unauthorized(
                "UNAUTHENTICATED",
                "Invalid or expired bearer token".to_string(),
            )
        })?;

    let query = parse_list_templates_query(raw_query)?;

    let membership = port
        .find_org_membership(&principal.user_id, &query.org_id)
        .map_err(TemplateApiError::Internal)?
        .ok_or_else(|| {
            TemplateApiError::Forbidden(
                "NO_ORG_MEMBERSHIP",
                "Requester is not a member of the requested organization".to_string(),
            )
        })?;

    let statuses = statuses_for(query.filter, query.for_binding);
    if statuses.is_empty() {
        return Ok(ListTemplatesResponse {
            templates: Vec::new(),
        });
    }

    let rows = port
        .list_templates_for_org(&query.org_id, &statuses)
        .map_err(TemplateApiError::Internal)?;

    let mut visible = Vec::with_capacity(rows.len());
    for row in rows {
        if is_template_visible(
            Some(membership.org_role),
            membership.team_id.as_deref(),
            row.listing.visibility,
            row.owner_team_id.as_deref(),
        ) {
            visible.push(row.listing);
        }
    }

    Ok(ListTemplatesResponse { templates: visible })
}

/// SQLite-backed implementation of `CanvasTemplateReadPort` for local/pilot validation.
pub struct SqliteCanvasTemplateStore {
    conn: Mutex<Connection>,
}

impl SqliteCanvasTemplateStore {
    pub fn open_in_memory() -> Result<Self, String> {
        let conn =
            Connection::open_in_memory().map_err(|e| format!("sqlite memory open failed: {e}"))?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.init_schema()?;
        Ok(store)
    }

    pub fn open_file(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("create template db dir failed: {e}"))?;
            }
        }
        let conn = Connection::open(path).map_err(|e| format!("sqlite file open failed: {e}"))?;
        conn.busy_timeout(std::time::Duration::from_secs(5))
            .map_err(|e| format!("sqlite busy_timeout failed: {e}"))?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.init_schema()?;
        Ok(store)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "sqlite lock poisoned".to_string())?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS pilot_sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                org_id TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS org_memberships (
                user_id TEXT NOT NULL,
                org_id TEXT NOT NULL,
                org_role TEXT NOT NULL,
                team_id TEXT,
                PRIMARY KEY (user_id, org_id)
            );
            CREATE TABLE IF NOT EXISTS canvas_templates (
                id TEXT PRIMARY KEY,
                org_id TEXT,
                owner_team_id TEXT,
                template_key TEXT NOT NULL,
                display_name TEXT NOT NULL,
                version INTEGER NOT NULL,
                status TEXT NOT NULL,
                builtin INTEGER NOT NULL DEFAULT 0,
                visibility TEXT NOT NULL,
                underlying_type TEXT NOT NULL,
                sections_json TEXT NOT NULL,
                usage_count INTEGER NOT NULL DEFAULT 0,
                tags_json TEXT NOT NULL DEFAULT '[]',
                title TEXT NOT NULL DEFAULT '',
                footer TEXT NOT NULL DEFAULT '',
                prompt_text TEXT NOT NULL DEFAULT '',
                recommend_after_json TEXT NOT NULL DEFAULT '[]',
                size TEXT NOT NULL DEFAULT 'A1',
                grid_cols INTEGER NOT NULL DEFAULT 12,
                grid_rows INTEGER NOT NULL DEFAULT 8,
                platform INTEGER NOT NULL DEFAULT 0
            );
            "#,
        )
        .map_err(|e| format!("template schema init failed: {e}"))?;
        Ok(())
    }

    pub fn upsert_session(&self, token: &str, session: &PrincipalSession) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "sqlite lock poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO pilot_sessions (token, user_id, org_id) VALUES (?1, ?2, ?3)",
            params![token, session.user_id, session.org_id],
        )
        .map_err(|e| format!("upsert session failed: {e}"))?;
        Ok(())
    }

    pub fn upsert_membership(&self, membership: &OrgMembership) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "sqlite lock poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO org_memberships (user_id, org_id, org_role, team_id) VALUES (?1, ?2, ?3, ?4)",
            params![
                membership.user_id,
                membership.org_id,
                membership.org_role.as_str(),
                membership.team_id
            ],
        )
        .map_err(|e| format!("upsert membership failed: {e}"))?;
        Ok(())
    }

    pub fn upsert_template(&self, id: &str, record: &CanvasTemplateRecord) -> Result<(), String> {
        let sections_json = serde_json::to_string(&record.listing.sections)
            .map_err(|e| format!("serialize sections failed: {e}"))?;
        let tags_json = serde_json::to_string(&record.listing.tags)
            .map_err(|e| format!("serialize tags failed: {e}"))?;
        let recommend_after_json = serde_json::to_string(&record.listing.recommend_after)
            .map_err(|e| format!("serialize recommend_after failed: {e}"))?;

        let conn = self
            .conn
            .lock()
            .map_err(|_| "sqlite lock poisoned".to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO canvas_templates (
                id, org_id, owner_team_id, template_key, display_name, version, status,
                builtin, visibility, underlying_type, sections_json, usage_count, tags_json,
                title, footer, prompt_text, recommend_after_json, size, grid_cols, grid_rows, platform
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)",
            params![
                id,
                record.org_id,
                record.owner_team_id,
                record.listing.key,
                record.listing.display_name,
                record.listing.version as i64,
                record.listing.status.as_str(),
                if record.listing.builtin { 1 } else { 0 },
                record.listing.visibility.as_str(),
                record.listing.underlying_type,
                sections_json,
                record.listing.usage_count as i64,
                tags_json,
                record.listing.title,
                record.listing.footer,
                record.listing.prompt_text,
                recommend_after_json,
                record.listing.size,
                record.listing.grid_cols as i64,
                record.listing.grid_rows as i64,
                if record.listing.platform { 1 } else { 0 },
            ],
        )
        .map_err(|e| format!("upsert template failed: {e}"))?;
        Ok(())
    }
}

impl CanvasTemplateReadPort for SqliteCanvasTemplateStore {
    fn resolve_bearer_token(&self, token: &str) -> Result<Option<PrincipalSession>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "sqlite lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare("SELECT user_id, org_id FROM pilot_sessions WHERE token = ?1")
            .map_err(|e| format!("prepare resolve_bearer_token failed: {e}"))?;
        let mut rows = stmt
            .query(params![token])
            .map_err(|e| format!("query resolve_bearer_token failed: {e}"))?;
        if let Some(row) = rows
            .next()
            .map_err(|e| format!("read session row failed: {e}"))?
        {
            Ok(Some(PrincipalSession {
                user_id: row.get(0).map_err(|e| format!("decode user_id: {e}"))?,
                org_id: row.get(1).map_err(|e| format!("decode org_id: {e}"))?,
            }))
        } else {
            Ok(None)
        }
    }

    fn find_org_membership(
        &self,
        user_id: &str,
        org_id: &str,
    ) -> Result<Option<OrgMembership>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "sqlite lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT org_role, team_id FROM org_memberships WHERE user_id = ?1 AND org_id = ?2",
            )
            .map_err(|e| format!("prepare find_org_membership failed: {e}"))?;
        let mut rows = stmt
            .query(params![user_id, org_id])
            .map_err(|e| format!("query find_org_membership failed: {e}"))?;
        if let Some(row) = rows
            .next()
            .map_err(|e| format!("read membership row failed: {e}"))?
        {
            let role_raw: String = row.get(0).map_err(|e| format!("decode org_role: {e}"))?;
            let team_id: Option<String> = row.get(1).map_err(|e| format!("decode team_id: {e}"))?;
            Ok(Some(OrgMembership {
                user_id: user_id.to_string(),
                org_id: org_id.to_string(),
                org_role: OrgRole::parse(&role_raw)?,
                team_id,
            }))
        } else {
            Ok(None)
        }
    }

    fn list_templates_for_org(
        &self,
        org_id: &str,
        statuses: &[TemplateStatus],
    ) -> Result<Vec<CanvasTemplateRecord>, String> {
        if statuses.is_empty() {
            return Ok(Vec::new());
        }
        let status_set: Vec<&str> = statuses.iter().map(|s| s.as_str()).collect();
        let conn = self
            .conn
            .lock()
            .map_err(|_| "sqlite lock poisoned".to_string())?;
        // Mirror RLS: org owns its rows (`org_id = ?1`), plus read-only platform rows (`platform = 1`).
        let mut stmt = conn
            .prepare(
                "SELECT org_id, owner_team_id, template_key, display_name, version, status,
                        builtin, visibility, underlying_type, sections_json, usage_count, tags_json,
                        title, footer, prompt_text, recommend_after_json, size, grid_cols, grid_rows, platform
                 FROM canvas_templates
                 WHERE org_id = ?1 OR platform = 1
                 ORDER BY template_key ASC, version DESC",
            )
            .map_err(|e| format!("prepare list_templates_for_org failed: {e}"))?;

        let rows = stmt
            .query_map(params![org_id], |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, i64>(6)? != 0,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                    row.get::<_, String>(9)?,
                    row.get::<_, i64>(10)?,
                    row.get::<_, String>(11)?,
                    row.get::<_, String>(12)?,
                    row.get::<_, String>(13)?,
                    row.get::<_, String>(14)?,
                    row.get::<_, String>(15)?,
                    row.get::<_, String>(16)?,
                    row.get::<_, i64>(17)?,
                    row.get::<_, i64>(18)?,
                    row.get::<_, i64>(19)? != 0,
                ))
            })
            .map_err(|e| format!("query list_templates_for_org failed: {e}"))?;

        let mut out = Vec::new();
        for row_res in rows {
            let (
                row_org_id,
                owner_team_id,
                key,
                display_name,
                version,
                status_raw,
                builtin,
                visibility_raw,
                underlying_type,
                sections_json,
                usage_count,
                tags_json,
                title,
                footer,
                prompt_text,
                recommend_after_json,
                size,
                grid_cols,
                grid_rows,
                platform,
            ) = row_res.map_err(|e| format!("decode template row failed: {e}"))?;

            if !status_set.contains(&status_raw.as_str()) {
                continue;
            }
            let status = TemplateStatus::parse(&status_raw)?;
            let visibility = TemplateVisibility::parse(&visibility_raw)?;
            let sections: Vec<SectionDef> = serde_json::from_str(&sections_json)
                .map_err(|e| format!("parse sections_json failed: {e}"))?;
            let tags: Vec<String> = serde_json::from_str(&tags_json)
                .map_err(|e| format!("parse tags_json failed: {e}"))?;
            let recommend_after: Vec<String> = serde_json::from_str(&recommend_after_json)
                .map_err(|e| format!("parse recommend_after_json failed: {e}"))?;

            out.push(CanvasTemplateRecord {
                org_id: row_org_id,
                owner_team_id,
                listing: CanvasTemplateListing {
                    key,
                    display_name,
                    version: version.max(1) as u32,
                    status,
                    builtin,
                    visibility,
                    underlying_type,
                    sections,
                    usage_count: usage_count.max(0) as u32,
                    tags,
                    title,
                    footer,
                    prompt_text,
                    recommend_after,
                    size,
                    grid_cols: grid_cols.max(1) as u32,
                    grid_rows: grid_rows.max(1) as u32,
                    platform,
                },
            });
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statuses_for_matches_i5_and_2366_contract() {
        assert_eq!(
            statuses_for(None, None),
            vec![
                TemplateStatus::Draft,
                TemplateStatus::Trial,
                TemplateStatus::Published,
            ]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::All), None),
            vec![
                TemplateStatus::Draft,
                TemplateStatus::Trial,
                TemplateStatus::Published,
            ]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::Archived), None),
            vec![TemplateStatus::Archived]
        );
        assert_eq!(
            statuses_for(None, Some(true)),
            vec![TemplateStatus::Published]
        );
        // Conflict: forBinding=true wins over filter=archived -> empty set.
        assert_eq!(
            statuses_for(Some(TemplateFilter::Archived), Some(true)),
            vec![]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::Draft), Some(true)),
            vec![]
        );
    }

    #[test]
    fn parse_query_enforces_strict_contract_and_literal_booleans() {
        let mut q = HashMap::new();
        assert!(matches!(
            parse_list_templates_query(&q),
            Err(TemplateApiError::BadRequest(..))
        ));

        q.insert("orgId".to_string(), "org-a".to_string());
        q.insert("forBinding".to_string(), "1".to_string());
        assert!(matches!(
            parse_list_templates_query(&q),
            Err(TemplateApiError::BadRequest(..))
        ));

        q.insert("forBinding".to_string(), "false".to_string());
        q.insert("unknown".to_string(), "x".to_string());
        assert!(matches!(
            parse_list_templates_query(&q),
            Err(TemplateApiError::BadRequest(..))
        ));

        q.remove("unknown");
        q.insert("filter".to_string(), "published".to_string());
        let parsed = parse_list_templates_query(&q).expect("valid query");
        assert_eq!(parsed.org_id, "org-a");
        assert_eq!(parsed.filter, Some(TemplateFilter::Published));
        assert_eq!(parsed.for_binding, Some(false));
    }

    #[test]
    fn visibility_enforces_org_membership_and_team_scope() {
        assert!(!is_template_visible(
            None,
            Some("team-1"),
            TemplateVisibility::OrgWide,
            None
        ));
        assert!(is_template_visible(
            Some(OrgRole::Member),
            None,
            TemplateVisibility::OrgWide,
            None
        ));
        assert!(is_template_visible(
            Some(OrgRole::Member),
            Some("team-1"),
            TemplateVisibility::TeamOnly,
            Some("team-1")
        ));
        // Even an org admin outside team-1 cannot see team-1-only resources (matches decide()).
        assert!(!is_template_visible(
            Some(OrgRole::Admin),
            Some("team-2"),
            TemplateVisibility::TeamOnly,
            Some("team-1")
        ));
    }
}
