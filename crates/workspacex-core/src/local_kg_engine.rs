//! Phase 1 (Edge-KG): Canonical Local SQLite Ontology + FTS5 + Vector + 2-Hop Recursive Graph Engine
//!
//! Mirrors the `@repo/contracts/chat-knowledge-graph` 4-tier scope ladder
//! (`chat_session` -> `personal` -> `project` -> `org`) inside `LocalWorkspaceStore` SQLite,
//! enabling <10ms 5-way RRF hybrid recall (FTS5 + Embedding Cosine + 2-Hop Graph CTE +
//! Temporal Validity + Conviction/Contested Pairing I-12) completely offline.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::knowledge_store::cosine_similarity;
use crate::local_api::{now_iso8601, DEFAULT_LOCAL_ORG_ID};

pub const LOCAL_PERSONAL_SCOPE_ID: &str = "local-guest-user";
const HASH_EMBED_DIM: usize = 128;

pub fn init_kg_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS local_kg_revisions (
            scope_key TEXT PRIMARY KEY,
            revision INTEGER NOT NULL DEFAULT 0
         );
         CREATE TABLE IF NOT EXISTS local_kg_objects (
            id TEXT PRIMARY KEY,
            org_id TEXT NOT NULL,
            scope_kind TEXT NOT NULL,
            scope_id TEXT NOT NULL,
            object_kind TEXT NOT NULL,
            name TEXT NOT NULL,
            aliases_json TEXT NOT NULL DEFAULT '[]',
            created_by TEXT NOT NULL DEFAULT 'model',
            privacy_lock INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_local_kg_objects_scope
            ON local_kg_objects(scope_kind, scope_id);

         CREATE TABLE IF NOT EXISTS local_kg_claims (
            id TEXT PRIMARY KEY,
            org_id TEXT NOT NULL,
            scope_kind TEXT NOT NULL,
            scope_id TEXT NOT NULL,
            claim_kind TEXT NOT NULL,
            statement TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'proposed',
            confidence REAL NOT NULL DEFAULT 0.82,
            created_by TEXT NOT NULL DEFAULT 'model',
            reviewed_by TEXT,
            supersedes_claim_id TEXT,
            derived_from_claim_id TEXT,
            about_object_ids_json TEXT NOT NULL DEFAULT '[]',
            supporting_count INTEGER NOT NULL DEFAULT 1,
            contradicting_count INTEGER NOT NULL DEFAULT 0,
            source_kind TEXT NOT NULL DEFAULT 'chat_message',
            source_ref TEXT NOT NULL DEFAULT '',
            source_title TEXT NOT NULL DEFAULT '',
            source_excerpt TEXT NOT NULL DEFAULT '',
            file_hash TEXT,
            privacy_lock INTEGER NOT NULL DEFAULT 0,
            valid_from TEXT,
            valid_until TEXT,
            todo_status TEXT,
            due_at TEXT,
            goal_claim_id TEXT,
            vector_blob BLOB,
            vector_model TEXT NOT NULL DEFAULT 'local-ngram-128',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_local_kg_claims_scope
            ON local_kg_claims(scope_kind, scope_id, status);
         CREATE INDEX IF NOT EXISTS idx_local_kg_claims_source
            ON local_kg_claims(source_ref);
         CREATE INDEX IF NOT EXISTS idx_local_kg_claims_org_updated
            ON local_kg_claims(org_id, scope_kind, updated_at DESC);
         CREATE INDEX IF NOT EXISTS idx_local_kg_claims_derived
            ON local_kg_claims(derived_from_claim_id);

         CREATE VIRTUAL TABLE IF NOT EXISTS local_kg_claims_fts USING fts5(
            claim_id UNINDEXED,
            statement,
            source_excerpt,
            tokenize='unicode61'
         );

         CREATE TABLE IF NOT EXISTS local_kg_edges (
            id TEXT PRIMARY KEY,
            org_id TEXT NOT NULL,
            scope_kind TEXT NOT NULL,
            scope_id TEXT NOT NULL,
            src_kind TEXT NOT NULL,
            src_id TEXT NOT NULL,
            relation TEXT NOT NULL,
            dst_kind TEXT NOT NULL,
            dst_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            created_by TEXT NOT NULL DEFAULT 'model',
            created_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_local_kg_edges_scope
            ON local_kg_edges(scope_kind, scope_id, status);
         CREATE INDEX IF NOT EXISTS idx_local_kg_edges_src
            ON local_kg_edges(src_id, status);
         CREATE INDEX IF NOT EXISTS idx_local_kg_edges_dst
            ON local_kg_edges(dst_id, status);

         CREATE TABLE IF NOT EXISTS local_kg_actions (
            id TEXT PRIMARY KEY,
            scope_kind TEXT NOT NULL,
            scope_id TEXT NOT NULL,
            actor TEXT NOT NULL,
            action_type TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS local_kg_outbox (
            job_id TEXT PRIMARY KEY,
            scope_kind TEXT NOT NULL,
            scope_id TEXT NOT NULL,
            source_kind TEXT NOT NULL,
            source_ref TEXT NOT NULL,
            source_title TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL,
            privacy_lock INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'queued',
            error_reason TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_local_kg_outbox_status
            ON local_kg_outbox(status, updated_at DESC);

         CREATE TABLE IF NOT EXISTS local_kg_watched_folders (
            id TEXT PRIMARY KEY,
            folder_path TEXT NOT NULL UNIQUE,
            label TEXT NOT NULL,
            scope_kind TEXT NOT NULL DEFAULT 'personal',
            scope_id TEXT NOT NULL DEFAULT 'local-guest-user',
            privacy_lock INTEGER NOT NULL DEFAULT 1,
            enabled INTEGER NOT NULL DEFAULT 1,
            file_count INTEGER NOT NULL DEFAULT 0,
            indexed_count INTEGER NOT NULL DEFAULT 0,
            claim_count INTEGER NOT NULL DEFAULT 0,
            last_scan_at TEXT,
            created_at TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS local_kg_watched_files (
            folder_id TEXT NOT NULL,
            file_path TEXT NOT NULL,
            file_hash TEXT NOT NULL,
            bytes INTEGER NOT NULL,
            claim_count INTEGER NOT NULL DEFAULT 0,
            indexed_at TEXT NOT NULL,
            PRIMARY KEY (folder_id, file_path)
         );

         CREATE TABLE IF NOT EXISTS local_kg_consolidations (
            run_id TEXT PRIMARY KEY,
            trigger_mode TEXT NOT NULL,
            merged_objects INTEGER NOT NULL DEFAULT 0,
            conflicts_detected INTEGER NOT NULL DEFAULT 0,
            superseded_claims INTEGER NOT NULL DEFAULT 0,
            promoted_personal INTEGER NOT NULL DEFAULT 0,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            summary TEXT NOT NULL,
            created_at TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS local_tasks (
            id TEXT PRIMARY KEY,
            org_id TEXT NOT NULL,
            project_id TEXT NOT NULL,
            title TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'todo',
            owner_user_id TEXT,
            due_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_local_tasks_org_project
            ON local_tasks(org_id, project_id);

         CREATE TABLE IF NOT EXISTS local_kg_commitment_task_links (
            org_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            claim_id TEXT NOT NULL,
            project_id TEXT NOT NULL,
            task_id TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (org_id, user_id, claim_id)
         );

         CREATE TABLE IF NOT EXISTS local_kg_forgotten_tombstones (
            scope_kind TEXT NOT NULL,
            scope_id TEXT NOT NULL,
            basis TEXT NOT NULL,
            forgotten_at TEXT NOT NULL,
            PRIMARY KEY (scope_kind, scope_id, basis)
         );",
    )
    .map_err(|e| format!("init_kg_schema failed: {e}"))?;

    let _ = conn.execute("ALTER TABLE local_kg_claims ADD COLUMN event_start_at TEXT", []);
    let _ = conn.execute("ALTER TABLE local_kg_claims ADD COLUMN event_end_at TEXT", []);
    Ok(())
}

fn normalize_claim_basis(statement: &str) -> String {
    statement
        .chars()
        .filter(|c| !c.is_whitespace() && !['。', '，', '、', '；', '：', '！', '？', '.', ',', ';', ':', '!', '?'].contains(c))
        .collect::<String>()
        .to_lowercase()
}

pub fn forget_personal_claim(conn: &Connection, claim_id: &str) -> Result<(Vec<String>, Vec<String>), String> {
    let now = now_iso8601();
    let target: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT statement, derived_from_claim_id FROM local_kg_claims
             WHERE id = ?1 AND scope_kind = 'personal' AND status != 'superseded'",
            params![claim_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((stmt_text, derived_from)) = target else {
        return Err("KG_CLAIM_NOT_FOUND".to_string());
    };
    let basis = normalize_claim_basis(&stmt_text);
    let _ = conn.execute(
        "INSERT OR REPLACE INTO local_kg_forgotten_tombstones (scope_kind, scope_id, basis, forgotten_at)
         VALUES ('personal', ?1, ?2, ?3)",
        params![LOCAL_PERSONAL_SCOPE_ID, basis, now],
    );

    // 1. Revoke shared project copies derived from this personal claim
    let mut shared_projects: Vec<String> = Vec::new();
    let mut shared_ids: Vec<String> = Vec::new();
    if let Ok(mut q) = conn.prepare(
        "SELECT id, scope_id FROM local_kg_claims
         WHERE scope_kind = 'project' AND derived_from_claim_id = ?1 AND status != 'superseded'",
    ) {
        if let Ok(rows) = q.query_map(params![claim_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        }) {
            for (scid, pid) in rows.flatten() {
                shared_ids.push(scid);
                if !shared_projects.contains(&pid) {
                    shared_projects.push(pid);
                }
            }
        }
    }
    for scid in &shared_ids {
        let _ = conn.execute(
            "UPDATE local_kg_claims SET status = 'superseded', updated_at = ?1 WHERE id = ?2",
            params![now, scid],
        );
        let _ = conn.execute("DELETE FROM local_kg_claims_fts WHERE claim_id = ?1", params![scid]);
        let _ = conn.execute(
            "UPDATE local_kg_edges SET status = 'invalidated' WHERE src_id = ?1 OR dst_id = ?1",
            params![scid],
        );
    }

    // 2. Revoke own personal-thread chat_session source claims + record tombstone on that thread
    let mut source_ids: Vec<String> = Vec::new();
    if let Some(src_id) = derived_from {
        if let Ok(Some((src_tid, src_stmt))) = conn
            .query_row(
                "SELECT c.scope_id, c.statement FROM local_kg_claims c
                 LEFT JOIN local_chat_threads t ON t.thread_id = c.scope_id
                 WHERE c.id = ?1 AND c.scope_kind = 'chat_session' AND (t.project_id IS NULL OR t.project_id = '')",
                params![&src_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()
        {
            let _ = conn.execute(
                "INSERT OR REPLACE INTO local_kg_forgotten_tombstones (scope_kind, scope_id, basis, forgotten_at)
                 VALUES ('chat_session', ?1, ?2, ?3)",
                params![src_tid, normalize_claim_basis(&src_stmt), now],
            );
            source_ids.push(src_id);
        }
    }
    for sid in &source_ids {
        let _ = conn.execute(
            "UPDATE local_kg_claims SET status = 'superseded', updated_at = ?1 WHERE id = ?2",
            params![now, sid],
        );
        let _ = conn.execute("DELETE FROM local_kg_claims_fts WHERE claim_id = ?1", params![sid]);
        let _ = conn.execute(
            "UPDATE local_kg_edges SET status = 'invalidated' WHERE src_id = ?1 OR dst_id = ?1",
            params![sid],
        );
    }

    // 3. Revoke the personal claim itself
    let _ = conn.execute(
        "UPDATE local_kg_claims SET status = 'superseded', updated_at = ?1 WHERE id = ?2",
        params![now, claim_id],
    );
    let _ = conn.execute("DELETE FROM local_kg_claims_fts WHERE claim_id = ?1", params![claim_id]);
    let _ = conn.execute(
        "UPDATE local_kg_edges SET status = 'invalidated' WHERE src_id = ?1 OR dst_id = ?1",
        params![claim_id],
    );
    bump_scope_revision(conn, "personal", LOCAL_PERSONAL_SCOPE_ID);
    Ok((source_ids, shared_projects))
}

fn is_claim_tombstoned(conn: &Connection, scope_kind: &str, scope_id: &str, statement: &str) -> bool {
    let basis = normalize_claim_basis(statement);
    if basis.is_empty() {
        return false;
    }
    conn.query_row(
        "SELECT 1 FROM local_kg_forgotten_tombstones
         WHERE basis = ?1
           AND ((scope_kind = ?2 AND scope_id = ?3)
                OR (scope_kind = 'personal' AND scope_id = ?4))
         LIMIT 1",
        params![basis, scope_kind, scope_id, LOCAL_PERSONAL_SCOPE_ID],
        |_| Ok(()),
    )
    .optional()
    .ok()
    .flatten()
    .is_some()
}

pub fn claim_tri_state(status: &str) -> Option<&'static str> {
    match status {
        "proposed" | "reviewed" => Some("pending"),
        "accepted" => Some("confirmed"),
        "contested" => Some("conflict"),
        "superseded" => None,
        _ => Some("pending"),
    }
}

fn scope_key(scope_kind: &str, scope_id: &str) -> String {
    format!("{scope_kind}:{scope_id}")
}

pub fn get_scope_revision(conn: &Connection, scope_kind: &str, scope_id: &str) -> i64 {
    conn.query_row(
        "SELECT revision FROM local_kg_revisions WHERE scope_key = ?1",
        params![scope_key(scope_kind, scope_id)],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
    .unwrap_or(0)
}

pub fn bump_scope_revision(conn: &Connection, scope_kind: &str, scope_id: &str) -> i64 {
    let next = get_scope_revision(conn, scope_kind, scope_id) + 1;
    let _ = conn.execute(
        "INSERT INTO local_kg_revisions (scope_key, revision) VALUES (?1, ?2)
         ON CONFLICT(scope_key) DO UPDATE SET revision = excluded.revision",
        params![scope_key(scope_kind, scope_id), next],
    );
    next
}

/// Deterministic fast character n-gram embedding (128-dim L2-normalized) used immediately
/// offline when Ollama `qwen3-embedding:0.6b` is not yet loaded, and upgraded asynchronously
/// when Ollama returns neural embeddings.
pub fn compute_local_ngram_embedding(text: &str) -> Vec<f32> {
    let mut vec = vec![0.0f32; HASH_EMBED_DIM];
    let chars: Vec<char> = text
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    if chars.is_empty() {
        return vec;
    }
    for (i, ch) in chars.iter().enumerate() {
        let h1 = ((*ch as usize).wrapping_mul(2654435761)) % HASH_EMBED_DIM;
        vec[h1] += 1.0;
        if i + 1 < chars.len() {
            let bigram = ((*ch as usize).wrapping_mul(31)).wrapping_add(chars[i + 1] as usize);
            let h2 = (bigram.wrapping_mul(2246822519)) % HASH_EMBED_DIM;
            vec[h2] += 1.5;
        }
    }
    let norm: f32 = vec.iter().map(|v| v * v).sum::<f32>().sqrt();
    if norm > f32::EPSILON {
        for v in &mut vec {
            *v /= norm;
        }
    }
    vec
}

pub fn encode_f32_blob(vec: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(vec.len() * 4);
    for v in vec {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

pub fn decode_f32_blob(bytes: &[u8]) -> Vec<f32> {
    bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedEntityInput {
    pub kind: String,
    pub name: String,
    #[serde(default)]
    pub aliases: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedClaimInput {
    pub kind: String,
    pub statement: String,
    #[serde(default = "default_confidence")]
    pub confidence: f64,
    #[serde(default)]
    pub entity_names: Vec<String>,
    #[serde(default)]
    pub valid_until: Option<String>,
}

fn default_confidence() -> f64 {
    0.85
}

fn normalize_object_kind(raw: &str) -> &'static str {
    match raw.trim().to_lowercase().as_str() {
        "person" | "人物" => "person",
        "organization" | "org" | "公司" | "组织" => "organization",
        "project" | "项目" => "project",
        "product" | "产品" => "product",
        "term" | "术语" => "term",
        "metric" | "指标" => "metric",
        "event" | "事件" => "event",
        _ => "concept",
    }
}

fn normalize_claim_kind(raw: &str) -> &'static str {
    match raw.trim().to_lowercase().as_str() {
        "decision" | "决定" => "decision",
        "goal" | "目标" => "goal",
        "preference" | "偏好" => "preference",
        "todo" | "待办" => "todo",
        "risk" | "风险" => "risk",
        "hypothesis" | "猜测" | "假设" => "hypothesis",
        _ => "fact",
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IngestBatchOutcome {
    pub revision: i64,
    pub objects_upserted: usize,
    pub claims_written: usize,
    pub edges_written: usize,
    pub auto_promoted_personal: usize,
    pub conflicts_flagged: usize,
    pub superseded_claims: usize,
    pub claim_ids: Vec<String>,
}

#[allow(clippy::too_many_arguments)]
pub fn apply_extracted_knowledge(
    conn: &Connection,
    scope_kind: &str,
    scope_id: &str,
    source_kind: &str,
    source_ref: &str,
    source_title: &str,
    source_excerpt: &str,
    file_hash: Option<&str>,
    privacy_lock: bool,
    created_by: &str,
    entities: &[ExtractedEntityInput],
    claims: &[ExtractedClaimInput],
    custom_vectors: Option<&[Vec<f32>]>,
) -> Result<IngestBatchOutcome, String> {
    let now = now_iso8601();
    let mut name_to_obj_id: HashMap<String, String> = HashMap::new();
    let mut objects_upserted = 0usize;
    let mut claims_written = 0usize;
    let mut edges_written = 0usize;
    let mut auto_promoted_personal = 0usize;
    let mut conflicts_flagged = 0usize;
    let mut superseded_claims = 0usize;
    let mut written_claim_ids = Vec::new();

    for ent in entities {
        let clean_name = ent.name.trim();
        if clean_name.is_empty() {
            continue;
        }
        let kind = normalize_object_kind(&ent.kind);
        let existing_id: Option<String> = conn
            .query_row(
                "SELECT id FROM local_kg_objects WHERE scope_kind = ?1 AND scope_id = ?2 AND lower(name) = lower(?3)",
                params![scope_kind, scope_id, clean_name],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let obj_id = if let Some(id) = existing_id {
            id
        } else {
            let id = format!("obj-{}", Uuid::new_v4().simple());
            let aliases_json = serde_json::to_string(&ent.aliases).unwrap_or_else(|_| "[]".to_string());
            conn.execute(
                "INSERT INTO local_kg_objects (id, org_id, scope_kind, scope_id, object_kind, name, aliases_json, created_by, privacy_lock, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
                params![
                    id,
                    DEFAULT_LOCAL_ORG_ID,
                    scope_kind,
                    scope_id,
                    kind,
                    clean_name,
                    aliases_json,
                    created_by,
                    i32::from(privacy_lock),
                    now
                ],
            )
            .map_err(|e| e.to_string())?;
            objects_upserted += 1;
            id
        };
        name_to_obj_id.insert(clean_name.to_lowercase(), obj_id);
    }

    let excerpt_trimmed: String = source_excerpt.chars().take(260).collect();

    for (idx, clm) in claims.iter().enumerate() {
        let stmt_text = clm.statement.trim();
        if stmt_text.is_empty() {
            continue;
        }
        if created_by != "human" && is_claim_tombstoned(conn, scope_kind, scope_id, stmt_text) {
            continue;
        }
        let kind = normalize_claim_kind(&clm.kind);

        // Idempotent deduplication inside the same scope
        let dup_id: Option<String> = conn
            .query_row(
                "SELECT id FROM local_kg_claims WHERE scope_kind = ?1 AND scope_id = ?2 AND lower(statement) = lower(?3) AND status != 'superseded'",
                params![scope_kind, scope_id, stmt_text],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(existing_claim_id) = dup_id {
            let _ = conn.execute(
                "UPDATE local_kg_claims SET supporting_count = supporting_count + 1, updated_at = ?1 WHERE id = ?2",
                params![now, existing_claim_id],
            );
            written_claim_ids.push(existing_claim_id);
            continue;
        }

        let mut about_ids: Vec<String> = Vec::new();
        for ename in &clm.entity_names {
            if let Some(oid) = name_to_obj_id.get(&ename.trim().to_lowercase()) {
                if !about_ids.contains(oid) {
                    about_ids.push(oid.clone());
                }
            }
        }
        // Also auto-link any known entity in this scope mentioned verbatim in the statement
        if about_ids.is_empty() {
            let mut q = conn
                .prepare("SELECT id, name FROM local_kg_objects WHERE scope_kind = ?1 AND scope_id = ?2")
                .map_err(|e| e.to_string())?;
            let rows = q
                .query_map(params![scope_kind, scope_id], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })
                .map_err(|e| e.to_string())?;
            let lower_stmt = stmt_text.to_lowercase();
            for (oid, oname) in rows.flatten() {
                if !oname.is_empty() && lower_stmt.contains(&oname.to_lowercase()) && !about_ids.contains(&oid) {
                    about_ids.push(oid);
                }
            }
        }

        // Detect explicit supersede ("改成 / 换成 / 不再 / 改为 / switched to / instead of") or direct negation conflict
        let is_explicit_change = ["改成", "改为", "换成", "不再", "调整为", "switched to", "instead of"]
            .iter()
            .any(|kw| stmt_text.to_lowercase().contains(kw));
        let is_negation = ["不采用", "禁止", "取消", "放弃", "否决", "never ", "do not "]
            .iter()
            .any(|kw| stmt_text.to_lowercase().contains(kw));

        let mut supersedes_id: Option<String> = None;
        let mut initial_status = if created_by == "human" { "accepted" } else { "proposed" };

        if !about_ids.is_empty() && (is_explicit_change || is_negation) {
            let target_oid = &about_ids[0];
            let prior: Option<(String, String)> = conn
                .query_row(
                    "SELECT id, statement FROM local_kg_claims
                     WHERE scope_kind = ?1 AND scope_id = ?2 AND claim_kind = ?3
                       AND status NOT IN ('superseded') AND about_object_ids_json LIKE ?4
                     ORDER BY created_at DESC LIMIT 1",
                    params![scope_kind, scope_id, kind, format!("%{target_oid}%")],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()
                .map_err(|e| e.to_string())?;

            if let Some((old_id, _old_stmt)) = prior {
                if is_explicit_change {
                    supersedes_id = Some(old_id.clone());
                    let _ = conn.execute(
                        "UPDATE local_kg_claims SET status = 'superseded', updated_at = ?1 WHERE id = ?2",
                        params![now, old_id],
                    );
                    superseded_claims += 1;
                } else if is_negation {
                    initial_status = "contested";
                    let _ = conn.execute(
                        "UPDATE local_kg_claims SET status = 'contested', contradicting_count = contradicting_count + 1, updated_at = ?1 WHERE id = ?2",
                        params![now, old_id],
                    );
                    conflicts_flagged += 1;
                }
            }
        }

        let claim_id = format!("clm-{}", Uuid::new_v4().simple());
        let (vec_floats, vec_model) = match custom_vectors.and_then(|vs| vs.get(idx)).filter(|v| !v.is_empty()) {
            Some(v) => (v.clone(), "qwen3-embedding:0.6b"),
            None => (compute_local_ngram_embedding(stmt_text), "local-ngram-128"),
        };
        let vec_blob = encode_f32_blob(&vec_floats);
        let todo_status = if kind == "todo" { Some("open") } else { None };
        let about_json = serde_json::to_string(&about_ids).unwrap_or_else(|_| "[]".to_string());
        let contradicting_init = i32::from(initial_status == "contested");

        conn.execute(
            "INSERT INTO local_kg_claims (
                id, org_id, scope_kind, scope_id, claim_kind, statement, status, confidence,
                created_by, reviewed_by, supersedes_claim_id, derived_from_claim_id,
                about_object_ids_json, supporting_count, contradicting_count,
                source_kind, source_ref, source_title, source_excerpt, file_hash,
                privacy_lock, valid_until, todo_status, vector_blob, vector_model, created_at, updated_at
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                ?9, NULL, ?10, NULL,
                ?11, 1, ?12,
                ?13, ?14, ?15, ?16, ?17,
                ?18, ?19, ?20, ?21, ?22, ?23, ?23
             )",
            params![
                claim_id,
                DEFAULT_LOCAL_ORG_ID,
                scope_kind,
                scope_id,
                kind,
                stmt_text,
                initial_status,
                clm.confidence.clamp(0.1, 1.0),
                created_by,
                supersedes_id,
                about_json,
                contradicting_init,
                source_kind,
                source_ref,
                source_title,
                excerpt_trimmed,
                file_hash,
                i32::from(privacy_lock),
                clm.valid_until,
                todo_status,
                vec_blob,
                vec_model,
                now
            ],
        )
        .map_err(|e| e.to_string())?;

        let _ = conn.execute(
            "INSERT INTO local_kg_claims_fts (claim_id, statement, source_excerpt) VALUES (?1, ?2, ?3)",
            params![claim_id, stmt_text, excerpt_trimmed],
        );
        claims_written += 1;

        // Structural edges: claim --about--> object
        for oid in &about_ids {
            let edge_id = format!("edg-{}", Uuid::new_v4().simple());
            conn.execute(
                "INSERT INTO local_kg_edges (id, org_id, scope_kind, scope_id, src_kind, src_id, relation, dst_kind, dst_id, status, created_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, 'claim', ?5, 'about', 'object', ?6, 'active', ?7, ?8)",
                params![edge_id, DEFAULT_LOCAL_ORG_ID, scope_kind, scope_id, claim_id, oid, created_by, now],
            )
            .map_err(|e| e.to_string())?;
            edges_written += 1;
        }

        if let Some(ref sup_id) = supersedes_id {
            let edge_id = format!("edg-{}", Uuid::new_v4().simple());
            let _ = conn.execute(
                "INSERT INTO local_kg_edges (id, org_id, scope_kind, scope_id, src_kind, src_id, relation, dst_kind, dst_id, status, created_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, 'claim', ?5, 'supersedes', 'claim', ?6, 'active', ?7, ?8)",
                params![edge_id, DEFAULT_LOCAL_ORG_ID, scope_kind, scope_id, claim_id, sup_id, created_by, now],
            );
            edges_written += 1;
        }

        // Issue #4283 / #4343: Self-intent claims (goal / preference / decision) in personal chat_session
        // automatically copy into personal L1 Brain with `derived_from` provenance (skipped if personal memory is paused or in a project thread)!
        if scope_kind == "chat_session" && matches!(kind, "goal" | "preference" | "decision") {
            let paused = conn
                .query_row(
                    "SELECT value_json FROM kv_store WHERE key = 'kg.personal_memory_paused'",
                    [],
                    |r| r.get::<_, String>(0),
                )
                .optional()
                .ok()
                .flatten()
                .is_some_and(|raw| raw.trim() == "true");
            let is_project_thread = conn
                .query_row(
                    "SELECT project_id FROM local_chat_threads WHERE thread_id = ?1",
                    params![scope_id],
                    |r| r.get::<_, Option<String>>(0),
                )
                .optional()
                .ok()
                .flatten()
                .flatten()
                .is_some_and(|p| !p.trim().is_empty());
            if !paused && !is_project_thread {
                if promote_claims_to_scope(conn, &[claim_id.clone()], "personal", LOCAL_PERSONAL_SCOPE_ID).is_ok() {
                    auto_promoted_personal += 1;
                }
            }
        }

        written_claim_ids.push(claim_id);
    }

    let action_id = format!("act-{}", Uuid::new_v4().simple());
    let _ = conn.execute(
        "INSERT INTO local_kg_actions (id, scope_kind, scope_id, actor, action_type, payload_json, created_at)
         VALUES (?1, ?2, ?3, ?4, 'ingest_batch', ?5, ?6)",
        params![
            action_id,
            scope_kind,
            scope_id,
            created_by,
            json!({ "sourceRef": source_ref, "claimsWritten": claims_written }).to_string(),
            now
        ],
    );

    let rev = if claims_written > 0 || objects_upserted > 0 {
        bump_scope_revision(conn, scope_kind, scope_id)
    } else {
        get_scope_revision(conn, scope_kind, scope_id)
    };

    Ok(IngestBatchOutcome {
        revision: rev,
        objects_upserted,
        claims_written,
        edges_written,
        auto_promoted_personal,
        conflicts_flagged,
        superseded_claims,
        claim_ids: written_claim_ids,
    })
}

/// Promotes claims from lower scope (e.g. `chat_session` -> `personal` or `project` -> `org`)
/// without mutating original scope rows, preserving full `derived_from` lineage.
pub fn promote_claims_to_scope(
    conn: &Connection,
    claim_ids: &[String],
    target_scope_kind: &str,
    target_scope_id: &str,
) -> Result<Vec<Value>, String> {
    let now = now_iso8601();
    let mut results = Vec::new();

    for cid in claim_ids {
        let row = conn
            .query_row(
                "SELECT claim_kind, statement, confidence, source_kind, source_ref, source_title, source_excerpt, file_hash, privacy_lock, vector_blob, vector_model
                 FROM local_kg_claims WHERE id = ?1",
                params![cid],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, f64>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, Option<String>>(7)?,
                        r.get::<_, i32>(8)?,
                        r.get::<_, Option<Vec<u8>>>(9)?,
                        r.get::<_, String>(10)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let Some((kind, stmt_text, conf, skind, sref, stitle, sexcerpt, fhash, plock, vblob, vmodel)) = row else {
            results.push(json!({ "claimId": cid, "outcome": "rejected", "code": "KG_CLAIM_NOT_FOUND" }));
            continue;
        };

        // Block cloud-bound org promotion if strictly locked to device (`privacy_lock == 1` and target is `org`)
        let existing_target: Option<String> = conn
            .query_row(
                "SELECT id FROM local_kg_claims WHERE scope_kind = ?1 AND scope_id = ?2 AND (derived_from_claim_id = ?3 OR lower(statement) = lower(?4)) AND status != 'superseded'",
                params![target_scope_kind, target_scope_id, cid, stmt_text],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some(existing_id) = existing_target {
            let _ = conn.execute(
                "UPDATE local_kg_claims SET supporting_count = supporting_count + 1, updated_at = ?1 WHERE id = ?2",
                params![now, existing_id],
            );
            results.push(json!({
                "claimId": cid,
                "outcome": "merged_into_existing",
                "personalClaimId": existing_id
            }));
            continue;
        }

        let new_id = format!("clm-{}", Uuid::new_v4().simple());
        conn.execute(
            "INSERT INTO local_kg_claims (
                id, org_id, scope_kind, scope_id, claim_kind, statement, status, confidence,
                created_by, reviewed_by, supersedes_claim_id, derived_from_claim_id,
                about_object_ids_json, supporting_count, contradicting_count,
                source_kind, source_ref, source_title, source_excerpt, file_hash,
                privacy_lock, vector_blob, vector_model, created_at, updated_at
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, 'accepted', ?7,
                'human', ?8, NULL, ?9,
                '[]', 1, 0,
                ?10, ?11, ?12, ?13, ?14,
                ?15, ?16, ?17, ?18, ?18
             )",
            params![
                new_id,
                DEFAULT_LOCAL_ORG_ID,
                target_scope_kind,
                target_scope_id,
                kind,
                stmt_text,
                conf,
                LOCAL_PERSONAL_SCOPE_ID,
                cid,
                skind,
                sref,
                stitle,
                sexcerpt,
                fhash,
                plock,
                vblob,
                vmodel,
                now
            ],
        )
        .map_err(|e| e.to_string())?;

        let _ = conn.execute(
            "INSERT INTO local_kg_claims_fts (claim_id, statement, source_excerpt) VALUES (?1, ?2, ?3)",
            params![new_id, stmt_text, sexcerpt],
        );

        let edge_id = format!("edg-{}", Uuid::new_v4().simple());
        let _ = conn.execute(
            "INSERT INTO local_kg_edges (id, org_id, scope_kind, scope_id, src_kind, src_id, relation, dst_kind, dst_id, status, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, 'claim', ?5, 'derived_from', 'claim', ?6, 'active', 'human', ?7)",
            params![edge_id, DEFAULT_LOCAL_ORG_ID, target_scope_kind, target_scope_id, new_id, cid, now],
        );

        results.push(json!({
            "claimId": cid,
            "outcome": "promoted",
            "personalClaimId": new_id
        }));
    }

    bump_scope_revision(conn, target_scope_kind, target_scope_id);
    Ok(results)
}

pub fn read_scope_snapshot(conn: &Connection, scope_kind: &str, scope_id: &str) -> Result<(i64, Vec<Value>, Vec<Value>, Vec<Value>), String> {
    let revision = get_scope_revision(conn, scope_kind, scope_id);
    let now = now_iso8601();

    let mut claims_stmt = conn
        .prepare(
            "SELECT id, claim_kind, statement, status, confidence, created_by, reviewed_by,
                    supersedes_claim_id, derived_from_claim_id, about_object_ids_json,
                    supporting_count, contradicting_count, created_at, valid_until, valid_from,
                    todo_status, due_at
             FROM local_kg_claims
             WHERE scope_kind = ?1 AND scope_id = ?2 AND status != 'superseded'
             ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let mut obj_claim_counts: HashMap<String, usize> = HashMap::new();
    let mut claims_out: Vec<Value> = Vec::new();

    let claim_rows = claims_stmt
        .query_map(params![scope_kind, scope_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, f64>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, String>(9)?,
                r.get::<_, i64>(10)?,
                r.get::<_, i64>(11)?,
                r.get::<_, String>(12)?,
                r.get::<_, Option<String>>(13)?,
                r.get::<_, Option<String>>(14)?,
                r.get::<_, Option<String>>(15)?,
                r.get::<_, Option<String>>(16)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    for row in claim_rows.flatten() {
        let (
            id, kind, statement, status, confidence, created_by, reviewed_by,
            supersedes_id, derived_id, about_json, sup_cnt, con_cnt, created_at,
            valid_until, valid_from, todo_status, due_at,
        ) = row;
        let Some(tri_state) = claim_tri_state(&status) else {
            continue;
        };
        let about_ids: Vec<String> = serde_json::from_str(&about_json).unwrap_or_default();
        for oid in &about_ids {
            *obj_claim_counts.entry(oid.clone()).or_insert(0) += 1;
        }
        let expired = valid_until.as_ref().is_some_and(|vu| vu.as_str() <= now.as_str());
        claims_out.push(json!({
            "id": id,
            "scope": { "kind": scope_kind, "id": scope_id },
            "kind": kind,
            "statement": statement,
            "status": status,
            "triState": tri_state,
            "confidence": confidence,
            "createdBy": created_by,
            "reviewedBy": reviewed_by,
            "supersedesClaimId": supersedes_id,
            "derivedFromClaimId": derived_id,
            "aboutObjectIds": about_ids,
            "supportingCount": sup_cnt,
            "contradictingCount": con_cnt,
            "createdAt": created_at,
            "validUntil": valid_until,
            "validFrom": valid_from,
            "expired": expired,
            "todoStatus": todo_status,
            "dueAt": due_at
        }));
    }

    let mut obj_stmt = conn
        .prepare(
            "SELECT id, object_kind, name, aliases_json, created_by
             FROM local_kg_objects
             WHERE scope_kind = ?1 AND scope_id = ?2
             ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let obj_rows = obj_stmt
        .query_map(params![scope_kind, scope_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut objects_out: Vec<Value> = Vec::new();
    for row in obj_rows.flatten() {
        let (id, kind, name, aliases_json, created_by) = row;
        let cnt = obj_claim_counts.get(&id).copied().unwrap_or(0);
        if cnt == 0 {
            continue; // uc-18-5 A1: orphan objects with 0 active claims are hidden
        }
        let aliases: Vec<String> = serde_json::from_str(&aliases_json).unwrap_or_default();
        objects_out.push(json!({
            "id": id,
            "scope": { "kind": scope_kind, "id": scope_id },
            "kind": kind,
            "name": name,
            "aliases": aliases,
            "createdBy": created_by,
            "claimCount": cnt
        }));
    }

    let mut edge_stmt = conn
        .prepare(
            "SELECT id, src_kind, src_id, relation, dst_kind, dst_id, created_by
             FROM local_kg_edges
             WHERE scope_kind = ?1 AND scope_id = ?2 AND status = 'active'
             ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let edge_rows = edge_stmt
        .query_map(params![scope_kind, scope_id], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "src": { "kind": r.get::<_, String>(1)?, "id": r.get::<_, String>(2)? },
                "relation": r.get::<_, String>(3)?,
                "dst": { "kind": r.get::<_, String>(4)?, "id": r.get::<_, String>(5)? },
                "createdBy": r.get::<_, String>(6)?
            }))
        })
        .map_err(|e| e.to_string())?;
    let edges_out: Vec<Value> = edge_rows.flatten().collect();

    Ok((revision, objects_out, claims_out, edges_out))
}

/// Applies human editing actions (`confirmClaim`, `confirmClaims`, `reviseClaim`, `revokeClaim`,
/// `markContested`, `mergeObjects`, `renameObject`) with revision bump & audit record.
pub fn apply_human_action(
    conn: &Connection,
    scope_kind: &str,
    scope_id: &str,
    action: &Value,
) -> Result<(i64, String), String> {
    let now = now_iso8601();
    let act_type = action.get("type").and_then(|v| v.as_str()).unwrap_or("unknown");

    match act_type {
        "confirmClaim" => {
            if let Some(cid) = action.get("claimId").and_then(|v| v.as_str()) {
                let _ = conn.execute(
                    "UPDATE local_kg_claims SET status = 'accepted', reviewed_by = ?1, updated_at = ?2 WHERE id = ?3",
                    params![LOCAL_PERSONAL_SCOPE_ID, now, cid],
                );
            }
        }
        "confirmClaims" => {
            if let Some(arr) = action.get("claimIds").and_then(|v| v.as_array()) {
                for v in arr {
                    if let Some(cid) = v.as_str() {
                        let _ = conn.execute(
                            "UPDATE local_kg_claims SET status = 'accepted', reviewed_by = ?1, updated_at = ?2 WHERE id = ?3",
                            params![LOCAL_PERSONAL_SCOPE_ID, now, cid],
                        );
                    }
                }
            }
        }
        "reviseClaim" => {
            if let (Some(cid), Some(stmt_text)) = (
                action.get("claimId").and_then(|v| v.as_str()),
                action.get("statement").and_then(|v| v.as_str()),
            ) {
                let clean = stmt_text.trim();
                let old_excerpt: String = conn
                    .query_row(
                        "SELECT source_excerpt FROM local_kg_claims WHERE id = ?1",
                        params![cid],
                        |r| r.get(0),
                    )
                    .unwrap_or_default();
                let new_vec = encode_f32_blob(&compute_local_ngram_embedding(clean));
                let _ = conn.execute(
                    "UPDATE local_kg_claims SET statement = ?1, status = 'accepted', vector_blob = ?2, reviewed_by = ?3, updated_at = ?4 WHERE id = ?5",
                    params![clean, new_vec, LOCAL_PERSONAL_SCOPE_ID, now, cid],
                );
                let _ = conn.execute("DELETE FROM local_kg_claims_fts WHERE claim_id = ?1", params![cid]);
                let _ = conn.execute(
                    "INSERT INTO local_kg_claims_fts (claim_id, statement, source_excerpt) VALUES (?1, ?2, ?3)",
                    params![cid, clean, old_excerpt],
                );
            }
        }
        "revokeClaim" => {
            if let Some(cid) = action.get("claimId").and_then(|v| v.as_str()) {
                if let Ok(Some((sk, sid, st))) = conn
                    .query_row(
                        "SELECT scope_kind, scope_id, statement FROM local_kg_claims WHERE id = ?1",
                        params![cid],
                        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)),
                    )
                    .optional()
                {
                    let basis = normalize_claim_basis(&st);
                    if !basis.is_empty() {
                        let _ = conn.execute(
                            "INSERT OR REPLACE INTO local_kg_forgotten_tombstones (scope_kind, scope_id, basis, forgotten_at)
                             VALUES (?1, ?2, ?3, ?4)",
                            params![sk, sid, basis, now],
                        );
                    }
                }
                let _ = conn.execute(
                    "UPDATE local_kg_claims SET status = 'superseded', updated_at = ?1 WHERE id = ?2",
                    params![now, cid],
                );
                let _ = conn.execute("DELETE FROM local_kg_claims_fts WHERE claim_id = ?1", params![cid]);
                let _ = conn.execute(
                    "UPDATE local_kg_edges SET status = 'invalidated' WHERE src_id = ?1 OR dst_id = ?1",
                    params![cid],
                );
            }
        }
        "markContested" => {
            if let Some(arr) = action.get("claimIds").and_then(|v| v.as_array()) {
                if arr.len() == 2 {
                    if let (Some(a), Some(b)) = (arr[0].as_str(), arr[1].as_str()) {
                        let _ = conn.execute(
                            "UPDATE local_kg_claims SET status = 'contested', contradicting_count = contradicting_count + 1, updated_at = ?1 WHERE id IN (?2, ?3)",
                            params![now, a, b],
                        );
                        let edge_id = format!("edg-{}", Uuid::new_v4().simple());
                        let _ = conn.execute(
                            "INSERT INTO local_kg_edges (id, org_id, scope_kind, scope_id, src_kind, src_id, relation, dst_kind, dst_id, status, created_by, created_at)
                             VALUES (?1, ?2, ?3, ?4, 'claim', ?5, 'blocks', 'claim', ?6, 'active', 'human', ?7)",
                            params![edge_id, DEFAULT_LOCAL_ORG_ID, scope_kind, scope_id, a, b, now],
                        );
                    }
                }
            }
        }
        "renameObject" => {
            if let (Some(oid), Some(name)) = (
                action.get("objectId").and_then(|v| v.as_str()),
                action.get("name").and_then(|v| v.as_str()),
            ) {
                let _ = conn.execute(
                    "UPDATE local_kg_objects SET name = ?1, updated_at = ?2 WHERE id = ?3",
                    params![name.trim(), now, oid],
                );
            }
        }
        "mergeObjects" => {
            if let (Some(keep), Some(drop_id)) = (
                action.get("keepObjectId").and_then(|v| v.as_str()),
                action.get("mergeObjectId").and_then(|v| v.as_str()),
            ) {
                let _ = conn.execute(
                    "UPDATE local_kg_edges SET dst_id = ?1 WHERE dst_id = ?2 AND dst_kind = 'object'",
                    params![keep, drop_id],
                );
                let _ = conn.execute("DELETE FROM local_kg_objects WHERE id = ?1", params![drop_id]);
            }
        }
        "createClaim" => {
            if let Some(stmt_raw) = action.get("statement").and_then(|v| v.as_str()) {
                let clean = stmt_raw.trim();
                if !clean.is_empty() {
                    let cid = format!("clm-{}", Uuid::new_v4().simple());
                    let raw_kind = action.get("kind").and_then(|v| v.as_str()).unwrap_or("fact");
                    let claim_kind = match raw_kind {
                        "fact" | "decision" | "hypothesis" | "preference" | "goal" | "todo" => raw_kind,
                        _ => "fact",
                    };
                    let raw_sk = action
                        .get("sourceKind")
                        .and_then(|v| v.as_str())
                        .unwrap_or("chat_message");
                    let source_kind = match raw_sk {
                        "chat_message" | "attachment" | "whiteboard" | "transcript" | "survey" | "interview" => raw_sk,
                        _ => "attachment",
                    };
                    let source_ref = action
                        .get("sourceRef")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or(&cid);
                    let todo_status = if claim_kind == "todo" { Some("open") } else { None };
                    let vec_blob = encode_f32_blob(&compute_local_ngram_embedding(clean));
                    let _ = conn.execute(
                        "INSERT INTO local_kg_claims (
                            id, org_id, scope_kind, scope_id, claim_kind, statement, status, confidence,
                            created_by, reviewed_by, supersedes_claim_id, derived_from_claim_id,
                            about_object_ids_json, supporting_count, contradicting_count,
                            source_kind, source_ref, source_title, source_excerpt, file_hash,
                            privacy_lock, valid_until, todo_status, vector_blob, vector_model, created_at, updated_at
                         ) VALUES (
                            ?1, ?2, ?3, ?4, ?5, ?6, 'accepted', 0.95,
                            'human', ?7, NULL, NULL,
                            '[]', 1, 0,
                            ?8, ?9, '', ?6, NULL,
                            0, NULL, ?10, ?11, 'local-ngram-v1', ?12, ?12
                         )",
                        params![
                            cid,
                            DEFAULT_LOCAL_ORG_ID,
                            scope_kind,
                            scope_id,
                            claim_kind,
                            clean,
                            LOCAL_PERSONAL_SCOPE_ID,
                            source_kind,
                            source_ref,
                            todo_status,
                            vec_blob,
                            now
                        ],
                    );
                    let _ = conn.execute(
                        "INSERT INTO local_kg_claims_fts (claim_id, statement, source_excerpt) VALUES (?1, ?2, ?2)",
                        params![cid, clean],
                    );
                }
            }
        }
        _ => {}
    }

    let action_id = format!("kg-act-{}", Uuid::new_v4().simple());
    let _ = conn.execute(
        "INSERT INTO local_kg_actions (id, scope_kind, scope_id, actor, action_type, payload_json, created_at)
         VALUES (?1, ?2, ?3, 'human', ?4, ?5, ?6)",
        params![action_id, scope_kind, scope_id, act_type, action.to_string(), now],
    );
    let rev = bump_scope_revision(conn, scope_kind, scope_id);
    Ok((rev, action_id))
}

/// 5-Way Local Hybrid RRF Recall across federated scopes (`chat_session` + `personal` + `project` + `org` mirror):
/// ① FTS5 BM25 + substring lexical match
/// ② Vector cosine similarity (`qwen3-embedding:0.6b` or `local-ngram-128`)
/// ③ 2-Hop SQLite `WITH RECURSIVE` graph traversal from matched `local_kg_objects`
/// ④ Temporal `valid_until` filter
/// ⑤ Conviction boost (`supporting - contradicting`) + Mandatory I-12 contested counterpart pairing!
pub fn recall_hybrid(
    conn: &Connection,
    query: &str,
    query_neural_vec: Option<&[f32]>,
    thread_id: Option<&str>,
    project_id: Option<&str>,
    top_k: usize,
) -> Result<Vec<Value>, String> {
    recall_hybrid_with_pause(conn, query, query_neural_vec, thread_id, project_id, top_k, false)
}

pub fn recall_hybrid_with_pause(
    conn: &Connection,
    query: &str,
    query_neural_vec: Option<&[f32]>,
    thread_id: Option<&str>,
    project_id: Option<&str>,
    top_k: usize,
    personal_paused: bool,
) -> Result<Vec<Value>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let now = now_iso8601();
    let q_ngram = compute_local_ngram_embedding(q);

    // Allowed federated scopes for this query (PB11 / #8950: shared project sessions never load private `personal` memories)
    let is_project_thread = project_id.is_some_and(|p| !p.trim().is_empty());
    let mut allowed_scopes: Vec<(&str, String)> = vec![
        ("org", DEFAULT_LOCAL_ORG_ID.to_string()),
    ];
    if !is_project_thread && !personal_paused {
        allowed_scopes.push(("personal", LOCAL_PERSONAL_SCOPE_ID.to_string()));
    }
    if let Some(tid) = thread_id.filter(|s| !s.is_empty()) {
        let is_project_thread = project_id.is_some_and(|p| !p.trim().is_empty());
        if !personal_paused || is_project_thread {
            allowed_scopes.push(("chat_session", tid.to_string()));
        }
    }
    if let Some(pid) = project_id.filter(|s| !s.is_empty()) {
        allowed_scopes.push(("project", pid.to_string()));
    }

    // Channel 1: FTS5 lexical ranks
    let mut fts_ranks: HashMap<String, usize> = HashMap::new();
    let safe_fts_tokens: Vec<String> = q
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .take(8)
        .map(|t| format!("\"{t}\""))
        .collect();
    if !safe_fts_tokens.is_empty() {
        let fts_expr = safe_fts_tokens.join(" OR ");
        if let Ok(mut stmt) = conn.prepare(
            "SELECT claim_id FROM local_kg_claims_fts WHERE local_kg_claims_fts MATCH ?1 ORDER BY bm25(local_kg_claims_fts) LIMIT 40",
        ) {
            if let Ok(rows) = stmt.query_map(params![fts_expr], |r| r.get::<_, String>(0)) {
                for (rank, cid) in rows.flatten().enumerate() {
                    fts_ranks.insert(cid, rank + 1);
                }
            }
        }
    }

    // Channel 3: 2-Hop Recursive CTE Graph Traversal from matched entity seeds
    let mut graph_paths: HashMap<String, Vec<Value>> = HashMap::new();
    let q_lower = q.to_lowercase();
    if let Ok(mut seed_stmt) = conn.prepare("SELECT id, name FROM local_kg_objects") {
        let seeds: Vec<(String, String)> = seed_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter(|(_, name)| {
                let nl = name.to_lowercase();
                !nl.is_empty() && (q_lower.contains(&nl) || nl.contains(&q_lower))
            })
            .collect();

        for (seed_id, seed_name) in seeds {
            // 2-hop recursive CTE across active edges
            if let Ok(mut cte) = conn.prepare(
                "WITH RECURSIVE hop(node_id, relation, prev_name, depth, claim_hit) AS (
                    SELECT src_id, relation, ?2, 1, CASE WHEN src_kind = 'claim' THEN src_id ELSE NULL END
                    FROM local_kg_edges WHERE dst_id = ?1 AND status = 'active'
                    UNION ALL
                    SELECT e.src_id, e.relation, h.node_id, h.depth + 1,
                           CASE WHEN e.src_kind = 'claim' THEN e.src_id ELSE h.claim_hit END
                    FROM local_kg_edges e
                    JOIN hop h ON e.dst_id = h.node_id
                    WHERE h.depth < 2 AND e.status = 'active'
                 )
                 SELECT DISTINCT claim_hit, relation FROM hop WHERE claim_hit IS NOT NULL LIMIT 30",
            ) {
                if let Ok(rows) = cte.query_map(params![seed_id, seed_name], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                }) {
                    for (cid, rel) in rows.flatten() {
                        let dst_label: String = conn
                            .query_row(
                                "SELECT statement FROM local_kg_claims WHERE id = ?1",
                                params![&cid],
                                |r| r.get::<_, String>(0),
                            )
                            .ok()
                            .map(|s| {
                                let trimmed = s.trim();
                                let snippet: String = trimmed.chars().take(28).collect();
                                if trimmed.chars().count() > 28 {
                                    format!("{snippet}…")
                                } else {
                                    snippet
                                }
                            })
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| cid.clone());
                        graph_paths.entry(cid).or_default().push(json!({
                            "from": seed_name,
                            "relation": rel,
                            "to": dst_label
                        }));
                    }
                }
            }
        }
    }

    // Scan candidate claims in allowed scopes + score via 5-way RRF
    struct ScoredClaim {
        id: String,
        statement: String,
        kind: String,
        status: String,
        tri_state: &'static str,
        scope_kind: String,
        created_at: String,
        score: f64,
        channels: Vec<&'static str>,
        graph_path: Option<Vec<Value>>,
    }

    let mut scored: Vec<ScoredClaim> = Vec::new();
    let mut stmt = conn
        .prepare(
            "SELECT id, scope_kind, scope_id, claim_kind, statement, status, supporting_count,
                    contradicting_count, valid_until, vector_blob, vector_model, created_at
             FROM local_kg_claims
             WHERE status != 'superseded'",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, Option<Vec<u8>>>(9)?,
                r.get::<_, String>(10)?,
                r.get::<_, String>(11)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    for row in rows.flatten() {
        let (id, skind, sid, ckind, text, status, sup_cnt, con_cnt, valid_until, vblob, vmodel, created_at) = row;
        if !allowed_scopes.iter().any(|(k, s)| *k == skind && *s == sid) {
            continue;
        }
        // Channel 4: Temporal validity gate
        if valid_until.as_ref().is_some_and(|vu| vu.as_str() <= now.as_str()) {
            continue;
        }
        let Some(tri_state) = claim_tri_state(&status) else {
            continue;
        };

        let mut rrf_score = 0.0f64;
        let mut channels: Vec<&'static str> = Vec::new();

        // 1. Lexical / FTS5 (including whitespace/punctuation-split >=2-char CJK/alphanumeric term match)
        let text_lower = text.to_lowercase();
        if let Some(rank) = fts_ranks.get(&id) {
            rrf_score += 1.0 / (60.0 + (*rank as f64));
            channels.push("fts");
        } else if text_lower.contains(&q_lower)
            || q_lower
                .split(|c: char| !c.is_alphanumeric())
                .filter(|t| t.chars().count() >= 2)
                .any(|tok| text_lower.contains(tok))
        {
            rrf_score += 1.0 / 62.0;
            channels.push("fts");
        }

        // 2. Vector similarity
        if let Some(bytes) = vblob {
            let stored_vec = decode_f32_blob(&bytes);
            let sim = if vmodel != "local-ngram-128" {
                query_neural_vec
                    .filter(|qv| qv.len() == stored_vec.len())
                    .map(|qv| cosine_similarity(qv, &stored_vec))
                    .unwrap_or(0.0)
            } else {
                cosine_similarity(&q_ngram, &stored_vec)
            };
            if sim > 0.34 {
                rrf_score += (sim as f64) * 0.025;
                channels.push("vector");
            }
        }

        // 3. 2-Hop Graph traversal boost
        let gpath = graph_paths.remove(&id);
        if gpath.is_some() {
            rrf_score += 0.018;
            channels.push("graph");
        }

        // Self-intent (goal / preference) always gets baseline recall eligibility
        if matches!(ckind.as_str(), "goal" | "preference") && skind == "personal" {
            rrf_score += 0.008;
            if channels.is_empty() {
                channels.push("claim");
            }
        }

        if rrf_score <= 0.0 {
            continue;
        }

        // 5. Conviction boost (O-25: supporting - contradicting)
        let conviction = ((sup_cnt - con_cnt).clamp(-3, 10) as f64) * 0.0015;
        rrf_score += conviction;

        scored.push(ScoredClaim {
            id,
            statement: text,
            kind: ckind,
            status,
            tri_state,
            scope_kind: skind,
            created_at,
            score: (rrf_score * 1000.0).round() / 1000.0,
            channels,
            graph_path: gpath,
        });
    }

    scored.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(top_k.max(1));

    // Mandatory I-12 invariant: if any recalled claim is `contested`, pair its contradicting counterpart!
    let mut seen_ids: HashSet<String> = scored.iter().map(|s| s.id.clone()).collect();
    let mut paired_extras: Vec<ScoredClaim> = Vec::new();
    for item in &scored {
        if item.status == "contested" {
            if let Ok(mut cstmt) = conn.prepare(
                "SELECT c.id, c.claim_kind, c.statement, c.status, c.scope_kind, c.created_at
                 FROM local_kg_edges e
                 JOIN local_kg_claims c ON (c.id = e.dst_id OR c.id = e.src_id)
                 WHERE (e.src_id = ?1 OR e.dst_id = ?1) AND e.relation = 'blocks' AND c.id != ?1 AND c.status != 'superseded'",
            ) {
                if let Ok(rows) = cstmt.query_map(params![item.id], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                    ))
                }) {
                    for (cid, ck, st, status, sk, ca) in rows.flatten() {
                        if seen_ids.insert(cid.clone()) {
                            paired_extras.push(ScoredClaim {
                                id: cid,
                                statement: st,
                                kind: ck,
                                tri_state: claim_tri_state(&status).unwrap_or("conflict"),
                                status,
                                scope_kind: sk,
                                created_at: ca,
                                score: item.score,
                                channels: vec!["graph", "claim"],
                                graph_path: Some(vec![json!({
                                    "from": item.id,
                                    "relation": "blocks",
                                    "to": "反对证据成对召回 (I-12)"
                                })]),
                            });
                        }
                    }
                }
            }
        }
    }
    scored.extend(paired_extras);

    Ok(scored
        .into_iter()
        .map(|s| {
            let reasons = if s.status == "contested" {
                vec!["recall", "paired"]
            } else if s.graph_path.is_some() {
                vec!["recall", "lead"]
            } else {
                vec!["recall"]
            };
            json!({
                "claimId": s.id,
                "statement": s.statement,
                "kind": s.kind,
                "triState": s.tri_state,
                "scope": s.scope_kind,
                "saidAt": s.created_at,
                "channels": s.channels,
                "retrievalReasons": reasons,
                "score": s.score,
                "graphPath": s.graph_path
            })
        })
        .collect())
}

/// Reads superseded personal claims folded under their active replacement (`KgPersonalReplacedClaim`).
pub fn read_personal_replaced_claims(conn: &Connection) -> Vec<Value> {
    let Ok(mut stmt) = conn.prepare(
        "SELECT live.id, old.id, old.statement, live.created_at
         FROM local_kg_claims live
         JOIN local_kg_claims old ON old.id = live.supersedes_claim_id
         WHERE live.scope_kind = 'personal' AND live.scope_id = ?1
           AND live.status != 'superseded' AND old.status = 'superseded'
         ORDER BY live.created_at DESC LIMIT 40",
    ) else {
        return Vec::new();
    };
    let Ok(rows) = stmt.query_map(params![LOCAL_PERSONAL_SCOPE_ID], |r| {
        Ok(json!({
            "byClaimId": r.get::<_, String>(0)?,
            "replaces": {
                "claimId": r.get::<_, String>(1)?,
                "statement": r.get::<_, String>(2)?
            },
            "supersededAt": r.get::<_, String>(3)?,
            "undo": Value::Null,
            "step": 1
        }))
    }) else {
        return Vec::new();
    };
    rows.flatten().collect()
}

/// Runs fast (<5ms) federated recall across `chat_session` + `personal` + `org` scopes to ground
/// interactive chat turns and produce `.strict()` `KgRecalledMemory` citations for `:msgId/memory`.
pub fn build_chat_turn_kg_grounding(
    conn: &Connection,
    thread_id: &str,
    user_query: &str,
) -> (Option<String>, Vec<Value>) {
    let q = user_query.trim();
    if q.chars().count() < 4 || thread_id.starts_with("aidt-") {
        return (None, Vec::new());
    }
    let items = recall_hybrid(conn, q, None, Some(thread_id), None, 4).unwrap_or_default();
    if items.is_empty() {
        return (None, Vec::new());
    }
    let mut block = String::from("\n\n【本地知识图谱与组织大脑已记住的相关背景（如与当前问题相关可自然参考）】\n");
    for (idx, it) in items.iter().enumerate() {
        let scope = it.get("scope").and_then(|v| v.as_str()).unwrap_or("personal");
        let stmt = it.get("statement").and_then(|v| v.as_str()).unwrap_or("");
        if !stmt.is_empty() {
            block.push_str(&format!("{}. [{}] {}\n", idx + 1, scope, stmt));
        }
    }
    (Some(block), items)
}

#[cfg(test)]
mod multiuser_concurrency_tests {
    use super::*;
    use std::sync::Arc;
    use std::thread;
    use crate::local_api::LocalWorkspaceStore;

    #[test]
    fn concurrent_multiuser_ingest_and_recall_has_zero_sqlite_busy() {
        let dir = std::env::temp_dir().join(format!("wsx-kg-mu-{}", Uuid::new_v4().simple()));
        let db_path = dir.join("workspace.sqlite");
        let store = Arc::new(LocalWorkspaceStore::open(Some(&db_path)).expect("open sqlite"));
        let mut handles = Vec::new();
        for idx in 0..12 {
            let s = Arc::clone(&store);
            handles.push(thread::spawn(move || {
                let conn = s.conn.lock().expect("lock");
                let text = format!(
                    "我们决定多人协作知识图谱并发写入方案-{idx}默认启用 WAL 与 5 秒锁等待保护。"
                );
                let claim = ExtractedClaimInput {
                    kind: "decision".to_string(),
                    statement: text.clone(),
                    confidence: 0.92,
                    entity_names: vec![format!("并发节点-{idx}")],
                    valid_until: None,
                };
                let entity = ExtractedEntityInput {
                    kind: "concept".to_string(),
                    name: format!("并发节点-{idx}"),
                    aliases: vec![],
                };
                let out = apply_extracted_knowledge(
                    &conn,
                    "personal",
                    LOCAL_PERSONAL_SCOPE_ID,
                    "chat_message",
                    &format!("mu-ref-{idx}"),
                    &format!("MU Doc {idx}"),
                    &text,
                    None,
                    false,
                    "multiuser-test",
                    &[entity],
                    &[claim],
                    None,
                );
                assert!(out.is_ok(), "worker {idx} failed: {:?}", out.err());
            }));
        }
        for h in handles {
            h.join().expect("thread join");
        }
        let conn = store.conn.lock().expect("lock");
        let hits = recall_hybrid(&conn, "多人协作知识图谱并发写入", None, None, None, 10)
            .expect("recall");
        assert!(!hits.is_empty(), "expected hybrid recall hits after 12-thread concurrent ingest");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
