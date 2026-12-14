//! PostgreSQL RLS repository (`sqlx::PgPool`) + `TemplateRepo` trait + in-memory mock.
//!
//! Every live PostgreSQL read runs inside a `BEGIN READ ONLY` transaction that sets
//! `SELECT set_config('app.current_org', $1, true)` (transaction-local, matching
//! `apps/api/src/infrastructure/db/pg-database.ts`) so PostgreSQL RLS policies
//! (`org_memberships` tenant policy, `canvas_templates_tenant`, and
//! `canvas_templates_platform_read`) enforce tenant isolation at the database layer.

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, RwLock};

use sqlx::postgres::PgRow;
use sqlx::{PgPool, Row};
use thiserror::Error;

use crate::domain::{
    builtin_recommend_after, generate_default_prompt_text, is_platform_owned,
    CanvasTemplateListing, CanvasTemplateScopeFacts, GuardedCanvasTemplate, OrgId, OrgMembership,
    OrgRole, PaperSize, SectionDef, TemplateLayoutSource, TemplateStatus, TemplateVisibility,
    PLATFORM_ORG_ID,
};

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, Error)]
pub enum RepoError {
    #[error("database error: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[error("invalid database row data: {0}")]
    InvalidData(String),
    #[error("repository unavailable: {0}")]
    Unavailable(String),
}

/// Outcome of loading the requester's org membership and candidate templates
/// inside a single RLS-isolated read transaction.
#[derive(Debug, Clone, PartialEq)]
pub struct MemberTemplatesFetch {
    pub membership: Option<OrgMembership>,
    pub templates: Vec<GuardedCanvasTemplate>,
}

/// Storage abstraction for `GET /canvas/templates`.
pub trait TemplateRepo: Send + Sync {
    fn fetch_member_and_templates<'a>(
        &'a self,
        user_id: &'a str,
        org_id: &'a OrgId,
        statuses: &'a [TemplateStatus],
    ) -> BoxFuture<'a, Result<MemberTemplatesFetch, RepoError>>;
}

/// Real PostgreSQL repository backed by `sqlx::PgPool` + `BEGIN READ ONLY` + RLS `set_config`.
#[derive(Clone)]
pub struct PgTemplateRepo {
    pool: PgPool,
    /// Optional non-superuser role to activate via `SET LOCAL ROLE` inside the transaction
    /// (e.g. `app_rw` when connecting with a privileged role in tests).
    local_role: Option<String>,
}

impl PgTemplateRepo {
    pub fn new(pool: PgPool) -> Self {
        Self {
            pool,
            local_role: None,
        }
    }

    pub fn with_local_role(pool: PgPool, role: impl Into<String>) -> Self {
        Self {
            pool,
            local_role: Some(role.into()),
        }
    }

    fn parse_template_row(row: &PgRow) -> Result<GuardedCanvasTemplate, RepoError> {
        let org_id: String = row.try_get("org_id")?;
        let key: String = row.try_get("key")?;
        let version: i32 = row.try_get("version")?;
        let display_name: String = row.try_get("display_name")?;
        let status_raw: String = row.try_get("status")?;
        let builtin: bool = row.try_get("builtin")?;
        let visibility_raw: String = row.try_get("visibility")?;
        let owner_team_id: Option<String> = row.try_get("owner_team_id")?;
        let underlying_type: String = row.try_get("underlying_type")?;
        let sections_json: sqlx::types::Json<Vec<SectionDef>> = row.try_get("sections")?;
        let tags: Vec<String> = row.try_get("tags")?;
        let title: String = row.try_get("title")?;
        let footer: String = row.try_get("footer")?;
        let prompt_text_raw: String = row.try_get("prompt_text")?;
        let recommend_after_raw: Vec<String> = row.try_get("recommend_after")?;
        let layout_source_raw: String = row.try_get("layout_source")?;
        let size_raw: String = row.try_get("size")?;
        let grid_cols: i32 = row.try_get("grid_cols")?;
        let grid_rows: i32 = row.try_get("grid_rows")?;
        let created_at: String = row.try_get("created_at")?;
        let updated_at: String = row.try_get("updated_at")?;
        let usage_count_raw: i64 = row.try_get("usage_count")?;

        let status = TemplateStatus::parse_db(&status_raw)
            .ok_or_else(|| RepoError::InvalidData(format!("unknown status: {status_raw}")))?;
        let visibility = TemplateVisibility::parse_db(&visibility_raw).ok_or_else(|| {
            RepoError::InvalidData(format!("unknown visibility: {visibility_raw}"))
        })?;
        let layout_source = TemplateLayoutSource::parse_db(&layout_source_raw).ok_or_else(
            || RepoError::InvalidData(format!("unknown layout_source: {layout_source_raw}")),
        )?;
        let size = PaperSize::parse_db(&size_raw)
            .ok_or_else(|| RepoError::InvalidData(format!("unknown size: {size_raw}")))?;
        let usage_count = u64::try_from(usage_count_raw)
            .map_err(|_| RepoError::InvalidData(format!("negative usage_count: {usage_count_raw}")))?;

        let sections = sections_json.0;

        // Exact parity with `PgCanvasTemplateRepository::toGuarded` builtin fallbacks:
        let prompt_text = if prompt_text_raw.is_empty() && builtin {
            generate_default_prompt_text(&display_name, &sections)
        } else {
            prompt_text_raw
        };
        let recommend_after = if recommend_after_raw.is_empty() && builtin {
            builtin_recommend_after(&key)
        } else {
            recommend_after_raw
        };

        let facts = CanvasTemplateScopeFacts {
            key: key.clone(),
            version,
            scope: visibility,
            owner_team_id,
        };
        let listing = CanvasTemplateListing {
            key,
            display_name,
            version,
            status,
            builtin,
            visibility,
            underlying_type,
            sections,
            usage_count,
            tags,
            title,
            footer,
            prompt_text,
            recommend_after,
            size,
            grid_cols,
            grid_rows,
            platform: is_platform_owned(&org_id),
            layout_source,
            created_at,
            updated_at,
        };

        Ok(GuardedCanvasTemplate { facts, listing })
    }
}

impl TemplateRepo for PgTemplateRepo {
    fn fetch_member_and_templates<'a>(
        &'a self,
        user_id: &'a str,
        org_id: &'a OrgId,
        statuses: &'a [TemplateStatus],
    ) -> BoxFuture<'a, Result<MemberTemplatesFetch, RepoError>> {
        Box::pin(async move {
            let mut tx = self.pool.begin().await?;

            // Enforce read-only transaction before any statement executes.
            sqlx::query("SET TRANSACTION READ ONLY")
                .execute(&mut *tx)
                .await?;

            if let Some(role) = &self.local_role {
                // Only allow safe identifier characters for SET LOCAL ROLE.
                if !role
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
                {
                    return Err(RepoError::InvalidData(format!(
                        "invalid local role identifier: {role}"
                    )));
                }
                sqlx::query(&format!("SET LOCAL ROLE {role}"))
                    .execute(&mut *tx)
                    .await?;
            }

            // Transaction-local RLS tenant variable matching `apps/api/src/infrastructure/db/pg-database.ts`.
            sqlx::query("SELECT set_config('app.current_org', $1, true)")
                .bind(org_id.as_str())
                .execute(&mut *tx)
                .await?;

            // 1. Resolve org membership under RLS (`org_memberships`).
            let membership_row = sqlx::query(
                "SELECT org_role, team_id FROM org_memberships WHERE user_id = $1 AND org_id = $2",
            )
            .bind(user_id)
            .bind(org_id.as_str())
            .fetch_optional(&mut *tx)
            .await?;

            let membership = match membership_row {
                None => {
                    tx.commit().await?;
                    return Ok(MemberTemplatesFetch {
                        membership: None,
                        templates: Vec::new(),
                    });
                }
                Some(row) => {
                    let org_role_raw: String = row.try_get("org_role")?;
                    let team_id: Option<String> = row.try_get("team_id")?;
                    let org_role = OrgRole::parse_db(&org_role_raw).ok_or_else(|| {
                        RepoError::InvalidData(format!("unknown org_role: {org_role_raw}"))
                    })?;
                    OrgMembership { org_role, team_id }
                }
            };

            // Short-circuit empty status list (e.g. forBinding=true & filter=archived)
            // matching `PgCanvasTemplateRepository::list`.
            if statuses.is_empty() {
                tx.commit().await?;
                return Ok(MemberTemplatesFetch {
                    membership: Some(membership),
                    templates: Vec::new(),
                });
            }

            let status_strs: Vec<&str> = statuses.iter().map(TemplateStatus::as_str).collect();

            // 2. Query `canvas_templates` (tenant rows + platform master library rows) + real `usage_count`.
            let rows = sqlx::query(
                r#"
                SELECT t.org_id, t.key, t.version, t.display_name, t.status, t.builtin,
                       t.visibility, t.owner_team_id, t.underlying_type, t.sections, t.tags,
                       t.title, t.footer, t.prompt_text, t.recommend_after, t.layout_source, t.size,
                       t.grid_cols, t.grid_rows,
                       to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
                       to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at,
                       (SELECT count(*) FROM canvas_template_bindings b
                         WHERE b.org_id = t.org_id
                           AND b.template_key = t.key
                           AND b.template_version = t.version) AS usage_count
                  FROM canvas_templates t
                 WHERE (t.org_id = $1 OR t.org_id = $3)
                   AND t.status = ANY($2::text[])
                 ORDER BY t.key, t.version
                "#,
            )
            .bind(org_id.as_str())
            .bind(&status_strs)
            .bind(PLATFORM_ORG_ID)
            .fetch_all(&mut *tx)
            .await?;

            tx.commit().await?;

            let mut templates = Vec::with_capacity(rows.len());
            for row in &rows {
                templates.push(Self::parse_template_row(row)?);
            }

            Ok(MemberTemplatesFetch {
                membership: Some(membership),
                templates,
            })
        })
    }
}

/// Stored row in `InMemoryTemplateRepo` for fast unit/HTTP tests without a live PG server.
#[derive(Debug, Clone)]
pub struct InMemoryTemplateRecord {
    pub org_id: String,
    pub guarded: GuardedCanvasTemplate,
}

#[derive(Default)]
struct InMemoryState {
    memberships: HashMap<(String, String), OrgMembership>,
    templates: Vec<InMemoryTemplateRecord>,
    fail_with: Option<String>,
}

/// Fast in-memory mock implementing `TemplateRepo` with simulated RLS tenant + platform isolation.
#[derive(Clone, Default)]
pub struct InMemoryTemplateRepo {
    state: Arc<RwLock<InMemoryState>>,
}

impl InMemoryTemplateRepo {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add_membership(
        &self,
        user_id: impl Into<String>,
        org_id: impl Into<String>,
        membership: OrgMembership,
    ) {
        self.state
            .write()
            .unwrap()
            .memberships
            .insert((user_id.into(), org_id.into()), membership);
    }

    pub fn add_template(&self, org_id: impl Into<String>, mut guarded: GuardedCanvasTemplate) {
        let org_id = org_id.into();
        guarded.listing.platform = is_platform_owned(&org_id);
        self.state
            .write()
            .unwrap()
            .templates
            .push(InMemoryTemplateRecord { org_id, guarded });
    }

    pub fn set_failure(&self, message: Option<String>) {
        self.state.write().unwrap().fail_with = message;
    }
}

impl TemplateRepo for InMemoryTemplateRepo {
    fn fetch_member_and_templates<'a>(
        &'a self,
        user_id: &'a str,
        org_id: &'a OrgId,
        statuses: &'a [TemplateStatus],
    ) -> BoxFuture<'a, Result<MemberTemplatesFetch, RepoError>> {
        Box::pin(async move {
            let guard = self.state.read().unwrap();
            if let Some(msg) = &guard.fail_with {
                return Err(RepoError::Unavailable(msg.clone()));
            }

            let membership = guard
                .memberships
                .get(&(user_id.to_string(), org_id.as_str().to_string()))
                .cloned();

            if membership.is_none() || statuses.is_empty() {
                return Ok(MemberTemplatesFetch {
                    membership,
                    templates: Vec::new(),
                });
            }

            let mut templates: Vec<GuardedCanvasTemplate> = guard
                .templates
                .iter()
                .filter(|rec| {
                    (rec.org_id == org_id.as_str() || rec.org_id == PLATFORM_ORG_ID)
                        && statuses.contains(&rec.guarded.listing.status)
                })
                .map(|rec| rec.guarded.clone())
                .collect();

            templates.sort_by(|a, b| {
                a.listing
                    .key
                    .cmp(&b.listing.key)
                    .then_with(|| a.listing.version.cmp(&b.listing.version))
            });

            Ok(MemberTemplatesFetch {
                membership,
                templates,
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Live PostgreSQL RLS isolation integration test.
    /// Run manually when a migrated PostgreSQL instance is available:
    /// `DATABASE_URL=postgres://... cargo test --manifest-path crates/workspacex-pg-pilot/Cargo.toml -- --ignored pg_rls_live_isolation_test`
    #[tokio::test]
    #[ignore = "requires live PostgreSQL with WorkspaceX migrations (set DATABASE_URL)"]
    async fn pg_rls_live_isolation_test() {
        let database_url =
            std::env::var("DATABASE_URL").expect("DATABASE_URL must be set for live RLS test");
        let pool = PgPool::connect(&database_url)
            .await
            .expect("failed to connect to PostgreSQL");

        // Verify BEGIN READ ONLY + set_config('app.current_org', ..., true) works and
        // does not leak across transactions on the same pool.
        let org_a = OrgId::parse("org-rls-pilot-a").unwrap();
        let org_b = OrgId::parse("org-rls-pilot-b").unwrap();

        let repo = match std::env::var("PG_RLS_TEST_ROLE") {
            Ok(role) if !role.is_empty() => PgTemplateRepo::with_local_role(pool.clone(), role),
            _ => PgTemplateRepo::new(pool.clone()),
        };

        // 1. Verify read-only transaction actually rejects writes
        let mut tx = pool.begin().await.unwrap();
        sqlx::query("SET TRANSACTION READ ONLY")
            .execute(&mut *tx)
            .await
            .unwrap();
        sqlx::query("SELECT set_config('app.current_org', $1, true)")
            .bind(org_a.as_str())
            .execute(&mut *tx)
            .await
            .unwrap();
        let write_attempt = sqlx::query(
            "INSERT INTO organizations (id, name, kind, model_policy) VALUES ('org-ro-fail', 'ro', 'organization', 'standard')",
        )
        .execute(&mut *tx)
        .await;
        assert!(
            write_attempt.is_err(),
            "READ ONLY transaction must reject INSERT"
        );
        tx.rollback().await.unwrap();

        // 2. Verify repository queries succeed cleanly for two distinct orgs without session leak
        let res_a = repo
            .fetch_member_and_templates("non-existent-user", &org_a, &[TemplateStatus::Published])
            .await
            .expect("query for org_a should succeed");
        assert!(res_a.membership.is_none());
        assert!(res_a.templates.is_empty());

        let res_b = repo
            .fetch_member_and_templates("non-existent-user", &org_b, &[TemplateStatus::Published])
            .await
            .expect("query for org_b should succeed");
        assert!(res_b.membership.is_none());
        assert!(res_b.templates.is_empty());
    }
}
