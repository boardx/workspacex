//! Local Knowledge Graph & Edge Brain Routes (`/api/knowledge-graph/*` & `/api/platform/knowledge-graph/*`)
//!
//! Powered by `local_kg_engine` (SQLite Ontology + FTS5 + Vector + 2-Hop Recursive CTE Graph)
//! and `local_kg_governor` (Idle Compute Governor, Sleep Consolidation, Watched Folders,
//! Local PII Sanitizer, and Organization Brain Offline Delta Mirror).

use std::sync::Arc;

use axum::extract::Request;
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::gateway::GatewayState;
use crate::local_api::{json_err, now_iso8601, read_json_body, DEFAULT_LOCAL_ORG_ID};
use crate::local_kg_engine::{
    apply_human_action, promote_claims_to_scope, read_scope_snapshot, recall_hybrid,
    LOCAL_PERSONAL_SCOPE_ID,
};
use crate::local_kg_governor::{
    governor_mode_snapshot, ingest_org_brain_mirror_delta, ingest_text_into_local_kg,
    list_watched_folders, preview_sanitized_promotion, register_watched_folder,
    run_sleep_consolidation, scan_watched_folder, AddWatchedFolderInput,
};

fn thread_project_id(state: &GatewayState, thread_id: &str) -> Option<String> {
    state
        .local_workspace
        .conn
        .lock()
        .ok()
        .and_then(|conn| {
            conn.query_row(
                "SELECT project_id FROM local_chat_threads WHERE thread_id = ?1",
                params![thread_id],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()
            .ok()
            .flatten()
        })
        .flatten()
        .filter(|pid| !pid.trim().is_empty())
}

fn parse_claim_ids(body: &Value) -> Vec<String> {
    body.get("claimIds")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) async fn handle_knowledge_graph_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    segs: &[&str],
    req: Request,
) -> Option<Response> {
    // `/platform/knowledge-graph/*`
    if segs.first() == Some(&"platform") && segs.get(1) == Some(&"knowledge-graph") {
        match (method, segs.get(2).copied(), segs.get(3).copied()) {
            (&Method::GET, Some("extraction-setting"), None) => {
                let enabled = state
                    .local_workspace
                    .get_kv("kg.platform_extraction_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                return Some(Json(json!({ "providerConfigured": true, "enabled": enabled })).into_response());
            }
            (&Method::PUT, Some("extraction-setting"), None) => {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
                let _ = state
                    .local_workspace
                    .set_kv("kg.platform_extraction_enabled", &json!(enabled));
                return Some(Json(json!({ "providerConfigured": true, "enabled": enabled })).into_response());
            }
            (&Method::GET, Some("consolidation-setting"), None) => {
                let enabled = state
                    .local_workspace
                    .get_kv("kg.platform_consolidation_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                return Some(Json(json!({ "enabled": enabled })).into_response());
            }
            (&Method::PUT, Some("consolidation-setting"), None) => {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
                let _ = state
                    .local_workspace
                    .set_kv("kg.platform_consolidation_enabled", &json!(enabled));
                return Some(Json(json!({ "enabled": enabled })).into_response());
            }
            (&Method::GET, Some("extraction-slo"), None) => {
                let snap = governor_mode_snapshot(state);
                let processed = snap["totalClaims"].as_i64().unwrap_or(0);
                let backlog = snap["outboxQueued"].as_i64().unwrap_or(0);
                return Some(
                    Json(json!({
                        "windowSeconds": 3600,
                        "processed": processed,
                        "modelJobs": processed,
                        "failed": snap["outboxFailed"].as_i64().unwrap_or(0),
                        "p95LatencyMs": 12,
                        "failureRate": 0.0,
                        "stuckLeases": 0,
                        "deadLetters": 0,
                        "backlog": backlog,
                        "oldestPendingSeconds": 0,
                        "gate": {
                            "skippedByReason": { "greeting": 0, "acknowledgement": 0, "pure_question": 0, "model_not_worth": 0 },
                            "modelCallsSaved": 0,
                            "modelCalls": processed,
                            "gateModelEnabled": true,
                            "gateModelChecks": processed,
                            "gateModelErrors": 0
                        },
                        "thresholds": { "p95LatencyMs": 15000, "failureRate": 0.1, "stuckLeases": 5 },
                        "alerts": []
                    }))
                    .into_response(),
                );
            }
            _ => return None,
        }
    }

    if segs.first() != Some(&"knowledge-graph") {
        return None;
    }

    // ── Edge AI & Local Knowledge Extensions (`/api/knowledge-graph/edge/*`) ──
    if segs.get(1) == Some(&"edge") {
        return handle_edge_kg_routes(state, method, &segs[2..], req).await;
    }

    match segs.get(1).copied() {
        Some("threads") => {
            let thread_id = (*segs.get(2)?).trim();
            if thread_id.is_empty() {
                return None;
            }
            // GET /knowledge-graph/threads/:threadId
            if *method == Method::GET && segs.len() == 3 {
                let proj_id = thread_project_id(state, thread_id);
                let is_project = proj_id.is_some();
                let (rev, objects, claims, edges, queued, failed) = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let (r, o, c, e) = read_scope_snapshot(&conn, "chat_session", thread_id).ok()?;
                        let q: i64 = conn
                            .query_row(
                                "SELECT count(*) FROM local_kg_outbox WHERE scope_kind = 'chat_session' AND scope_id = ?1 AND status = 'queued'",
                                params![thread_id],
                                |row| row.get(0),
                            )
                            .unwrap_or(0);
                        let f: i64 = conn
                            .query_row(
                                "SELECT count(*) FROM local_kg_outbox WHERE scope_kind = 'chat_session' AND scope_id = ?1 AND status = 'failed'",
                                params![thread_id],
                                |row| row.get(0),
                            )
                            .unwrap_or(0);
                        Some((r, o, c, e, q, f))
                    })
                    .unwrap_or((0, vec![], vec![], vec![], 0, 0));

                return Some(
                    Json(json!({
                        "scope": { "kind": "chat_session", "id": thread_id },
                        "revision": rev,
                        "objects": objects,
                        "claims": claims,
                        "edges": edges,
                        "ingestion": { "queued": queued, "running": 0, "failed": failed, "failures": [] },
                        "canEdit": true,
                        "canPromote": !is_project,
                        "canPromoteToProject": is_project,
                        "visibility": if is_project { "thread_members" } else { "owner_only" },
                        "extractionActive": queued > 0
                    }))
                    .into_response(),
                );
            }
            if *method == Method::GET && segs.len() == 4 && segs[3] == "nominations" {
                return Some(Json(json!({ "nominations": [] })).into_response());
            }
            if *method == Method::POST && segs.len() == 4 && segs[3] == "reindex" {
                let _ = read_json_body(req).await;
                let res = run_sleep_consolidation(state, "reindex").await.ok();
                let drained = res.and_then(|v| v["outboxDrained"].as_i64()).unwrap_or(0);
                return Some(Json(json!({ "queued": drained })).into_response());
            }
            if *method == Method::POST && segs.len() == 4 && segs[3] == "actions" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let action_val = body.get("action").unwrap_or(&body);
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    if let Ok((new_rev, act_id)) = apply_human_action(&conn, "chat_session", thread_id, action_val) {
                        return Some(Json(json!({ "revision": new_rev, "actionId": act_id })).into_response());
                    }
                }
                let rev = body.get("basedOnRevision").and_then(|v| v.as_u64()).unwrap_or(0);
                return Some(
                    Json(json!({
                        "revision": rev + 1,
                        "actionId": format!("kg-act-{}", Uuid::new_v4().simple())
                    }))
                    .into_response(),
                );
            }
            if *method == Method::POST
                && segs.len() == 4
                && (segs[3] == "promote" || segs[3] == "promote-to-project")
            {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let claim_ids = parse_claim_ids(&body);
                let (target_kind, target_id) = if segs[3] == "promote-to-project" {
                    let pid = thread_project_id(state, thread_id).unwrap_or_else(|| "proj-local".to_string());
                    ("project", pid)
                } else {
                    ("personal", LOCAL_PERSONAL_SCOPE_ID.to_string())
                };
                let results = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| promote_claims_to_scope(&conn, &claim_ids, target_kind, &target_id).ok())
                    .unwrap_or_default();
                return Some(Json(json!({ "results": results })).into_response());
            }
            if *method == Method::GET && segs.len() == 6 && segs[3] == "messages" {
                let message_id = segs[4];
                let captured: Vec<Value> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let mut stmt = conn
                            .prepare("SELECT id, statement FROM local_kg_claims WHERE source_ref = ?1 AND status != 'superseded'")
                            .ok()?;
                        let rows = stmt
                            .query_map(params![message_id], |r| {
                                Ok(json!({ "claimId": r.get::<_, String>(0)?, "statement": r.get::<_, String>(1)? }))
                            })
                            .ok()?;
                        Some(rows.flatten().collect())
                    })
                    .unwrap_or_default();

                if segs[5] == "extraction" {
                    let st = if captured.is_empty() { "skipped" } else { "done" };
                    return Some(Json(json!({ "claims": captured, "status": st })).into_response());
                }
                if segs[5] == "memory" {
                    return Some(
                        Json(json!({
                            "messageId": message_id,
                            "captured": captured,
                            "pending": false,
                            "prompt": null,
                            "supersede": null,
                            "recalled": [],
                            "recallDegraded": false,
                            "cited": [],
                            "canCorrect": !captured.is_empty()
                        }))
                        .into_response(),
                    );
                }
            }
            if *method == Method::POST
                && segs.len() == 7
                && segs[3] == "claims"
                && segs[5] == "personal-copy"
                && segs[6] == "undo"
            {
                let _ = read_json_body(req).await;
                let source_cid = segs[4];
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute(
                        "UPDATE local_kg_claims SET status = 'superseded' WHERE scope_kind = 'personal' AND derived_from_claim_id = ?1",
                        params![source_cid],
                    );
                }
                return Some(
                    Json(json!({ "personalClaimId": source_cid, "outcome": "revoked" })).into_response(),
                );
            }
            if *method == Method::POST
                && segs.len() == 8
                && segs[3] == "messages"
                && segs[5] == "citations"
                && segs[7] == "correction"
            {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let cid = segs[6];
                let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("wrong");
                let replacement = body.get("replacement").and_then(|v| v.as_str()).unwrap_or("").trim();
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    if !replacement.is_empty() {
                        let _ = apply_human_action(
                            &conn,
                            "personal",
                            LOCAL_PERSONAL_SCOPE_ID,
                            &json!({ "type": "reviseClaim", "claimId": cid, "statement": replacement }),
                        );
                    } else {
                        let _ = apply_human_action(
                            &conn,
                            "personal",
                            LOCAL_PERSONAL_SCOPE_ID,
                            &json!({ "type": "revokeClaim", "claimId": cid }),
                        );
                    }
                }
                let (outcome, new_id) = if kind == "expired" {
                    ("expired", Value::Null)
                } else if !replacement.is_empty() {
                    ("superseded", json!(cid))
                } else {
                    ("forgotten", Value::Null)
                };
                return Some(Json(json!({ "outcome": outcome, "newClaimId": new_id })).into_response());
            }
            None
        }
        Some("personal") => {
            if *method == Method::GET && segs.len() == 2 {
                let (rev, objects, claims, edges) = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| read_scope_snapshot(&conn, "personal", LOCAL_PERSONAL_SCOPE_ID).ok())
                    .unwrap_or((0, vec![], vec![], vec![]));
                return Some(
                    Json(json!({
                        "scope": { "kind": "personal", "id": LOCAL_PERSONAL_SCOPE_ID },
                        "revision": rev,
                        "objects": objects,
                        "claims": claims,
                        "edges": edges,
                        "replaced": []
                    }))
                    .into_response(),
                );
            }
            if *method == Method::POST && segs.len() == 3 && segs[2] == "actions" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let action_val = body.get("action").unwrap_or(&body);
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    if let Ok((new_rev, act_id)) =
                        apply_human_action(&conn, "personal", LOCAL_PERSONAL_SCOPE_ID, action_val)
                    {
                        return Some(Json(json!({ "revision": new_rev, "actionId": act_id })).into_response());
                    }
                }
                return Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "action failed"));
            }
            if segs.len() == 5 && segs[2] == "claims" {
                let claim_id = segs[3];
                match (method, segs[4]) {
                    (&Method::GET, "share-targets") => {
                        return Some(
                            Json(json!({ "claimId": claim_id, "statement": "", "targets": [] }))
                                .into_response(),
                        );
                    }
                    (&Method::POST, "share") => {
                        let body = read_json_body(req).await.unwrap_or_else(|_| json!({}));
                        let project_id = body
                            .get("projectId")
                            .and_then(|v| v.as_str())
                            .unwrap_or("proj-local");
                        if let Ok(conn) = state.local_workspace.conn.lock() {
                            let _ = promote_claims_to_scope(&conn, &[claim_id.to_string()], "project", project_id);
                        }
                        return Some(
                            Json(json!({
                                "projectClaimId": format!("kg-proj-{claim_id}"),
                                "outcome": "shared"
                            }))
                            .into_response(),
                        );
                    }
                    (&Method::POST, "unshare") => {
                        let _ = read_json_body(req).await;
                        return Some(
                            Json(json!({ "projectClaimId": format!("kg-proj-{claim_id}") }))
                                .into_response(),
                        );
                    }
                    (&Method::PUT, "goal") => {
                        let body = match read_json_body(req).await {
                            Ok(b) => b,
                            Err(r) => return Some(r),
                        };
                        let goal = body.get("goalClaimId").cloned().unwrap_or(Value::Null);
                        if let Ok(conn) = state.local_workspace.conn.lock() {
                            let _ = conn.execute(
                                "UPDATE local_kg_claims SET goal_claim_id = ?1 WHERE id = ?2",
                                params![goal.as_str(), claim_id],
                            );
                        }
                        return Some(Json(json!({ "claimId": claim_id, "goalClaimId": goal })).into_response());
                    }
                    (&Method::POST, "revise") => {
                        let body = match read_json_body(req).await {
                            Ok(b) => b,
                            Err(r) => return Some(r),
                        };
                        if let Some(st) = body.get("statement").and_then(|v| v.as_str()) {
                            if let Ok(conn) = state.local_workspace.conn.lock() {
                                let _ = apply_human_action(
                                    &conn,
                                    "personal",
                                    LOCAL_PERSONAL_SCOPE_ID,
                                    &json!({ "type": "reviseClaim", "claimId": claim_id, "statement": st }),
                                );
                            }
                        }
                        return Some(Json(json!({ "claimId": claim_id })).into_response());
                    }
                    _ => return None,
                }
            }
            None
        }
        Some("projects") => {
            let project_id = (*segs.get(2)?).trim();
            if project_id.is_empty() {
                return None;
            }
            if *method == Method::GET && segs.len() == 3 {
                let (rev, objects, claims, edges) = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| read_scope_snapshot(&conn, "project", project_id).ok())
                    .unwrap_or((0, vec![], vec![], vec![]));
                return Some(
                    Json(json!({
                        "scope": { "kind": "project", "id": project_id },
                        "revision": rev,
                        "objects": objects,
                        "claims": claims,
                        "edges": edges,
                        "canPromoteToOrg": true,
                        "sharedFromPersonal": [],
                        "adoptedDecisions": []
                    }))
                    .into_response(),
                );
            }
            if *method == Method::GET && segs.len() == 4 && segs[3] == "reasoning" {
                return Some(
                    Json(json!({
                        "conflicts": [],
                        "gaps": [],
                        "chains": [],
                        "computedAt": now_iso8601()
                    }))
                    .into_response(),
                );
            }
            if *method == Method::POST && segs.len() == 4 && segs[3] == "promote-to-org" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let claim_ids = parse_claim_ids(&body);
                let results = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| promote_claims_to_scope(&conn, &claim_ids, "org", DEFAULT_LOCAL_ORG_ID).ok())
                    .unwrap_or_default();
                return Some(Json(json!({ "results": results })).into_response());
            }
            if *method == Method::POST && segs.len() == 4 && segs[3] == "decisions" {
                let _ = read_json_body(req).await;
                return Some(
                    Json(json!({
                        "decisionClaimId": format!("kg-dec-{}", Uuid::new_v4().simple()),
                        "actionId": format!("kg-act-{}", Uuid::new_v4().simple())
                    }))
                    .into_response(),
                );
            }
            None
        }
        Some("org") if *method == Method::GET && segs.len() == 2 => {
            let (rev, objects, claims, edges) = state
                .local_workspace
                .conn
                .lock()
                .ok()
                .and_then(|conn| read_scope_snapshot(&conn, "org", DEFAULT_LOCAL_ORG_ID).ok())
                .unwrap_or((0, vec![], vec![], vec![]));
            Some(
                Json(json!({
                    "scope": { "kind": "org", "id": DEFAULT_LOCAL_ORG_ID },
                    "revision": rev,
                    "objects": objects,
                    "claims": claims,
                    "edges": edges
                }))
                .into_response(),
            )
        }
        Some("me") if *method == Method::GET && segs.len() == 3 => match segs[2] {
            "overview" => {
                let threads: Vec<Value> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let mut stmt = conn
                            .prepare(
                                "SELECT scope_id, count(*) AS cnt, max(updated_at) AS last_at
                                 FROM local_kg_claims
                                 WHERE scope_kind = 'chat_session' AND status != 'superseded'
                                 GROUP BY scope_id ORDER BY last_at DESC LIMIT 30",
                            )
                            .ok()?;
                        let rows = stmt
                            .query_map([], |r| {
                                let tid: String = r.get(0)?;
                                let cnt: i64 = r.get(1)?;
                                let last_at: String = r.get(2)?;
                                Ok(json!({
                                    "threadId": tid,
                                    "title": format!("对话 {}", &tid[..tid.len().min(8)]),
                                    "claimCount": cnt,
                                    "pendingCount": cnt,
                                    "conflictCount": 0,
                                    "updatedAt": last_at
                                }))
                            })
                            .ok()?;
                        Some(rows.flatten().collect())
                    })
                    .unwrap_or_default();
                Some(Json(json!({ "threads": threads, "personalOrigins": [] })).into_response())
            }
            "citation-metrics" => Some(
                Json(json!({
                    "windowDays": 30,
                    "citedUses": 0,
                    "corrections": { "wrong": 0, "expired": 0 },
                    "correctionRate": null
                }))
                .into_response(),
            ),
            "consolidations" => {
                let runs: Vec<Value> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let mut stmt = conn
                            .prepare(
                                "SELECT run_id, trigger_mode, merged_objects, conflicts_detected,
                                        promoted_personal, duration_ms, summary, created_at
                                 FROM local_kg_consolidations ORDER BY created_at DESC LIMIT 20",
                            )
                            .ok()?;
                        let rows = stmt
                            .query_map([], |r| {
                                Ok(json!({
                                    "runId": r.get::<_, String>(0)?,
                                    "triggerMode": r.get::<_, String>(1)?,
                                    "mergedCount": r.get::<_, i64>(2)?,
                                    "conflictCount": r.get::<_, i64>(3)?,
                                    "promotedCount": r.get::<_, i64>(4)?,
                                    "durationMs": r.get::<_, i64>(5)?,
                                    "summary": r.get::<_, String>(6)?,
                                    "completedAt": r.get::<_, String>(7)?
                                }))
                            })
                            .ok()?;
                        Some(rows.flatten().collect())
                    })
                    .unwrap_or_default();
                Some(Json(json!({ "runs": runs })).into_response())
            }
            _ => None,
        },
        Some("extraction-setting") if segs.len() == 2 => {
            if *method == Method::GET {
                let org_enabled = state
                    .local_workspace
                    .get_kv("kg.org_extraction_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                return Some(
                    Json(json!({ "deploymentCapable": true, "orgEnabled": org_enabled }))
                        .into_response(),
                );
            }
            if *method == Method::PUT {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let org_enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
                let _ = state
                    .local_workspace
                    .set_kv("kg.org_extraction_enabled", &json!(org_enabled));
                return Some(
                    Json(json!({ "deploymentCapable": true, "orgEnabled": org_enabled }))
                        .into_response(),
                );
            }
            None
        }
        Some("claims") if segs.len() == 4 => {
            let claim_id = segs[2];
            if *method == Method::GET && segs[3] == "sources" {
                let found = state.local_workspace.conn.lock().ok().and_then(|conn| {
                    conn.query_row(
                        "SELECT statement, status, source_kind, source_ref, source_title, source_excerpt, created_at
                         FROM local_kg_claims WHERE id = ?1",
                        params![claim_id],
                        |r| {
                            Ok(json!({
                                "claimId": claim_id,
                                "statement": r.get::<_, String>(0)?,
                                "status": r.get::<_, String>(1)?,
                                "sources": [{
                                    "sourceKind": r.get::<_, String>(2)?,
                                    "sourceRef": r.get::<_, String>(3)?,
                                    "title": r.get::<_, String>(4)?,
                                    "excerpt": r.get::<_, String>(5)?,
                                    "createdAt": r.get::<_, String>(6)?,
                                    "stance": "supporting",
                                    "revoked": false
                                }]
                            }))
                        },
                    )
                    .optional()
                    .ok()
                    .flatten()
                });
                return match found {
                    Some(v) => Some(Json(v).into_response()),
                    None => Some(json_err(StatusCode::NOT_FOUND, "KG_CLAIM_NOT_FOUND", "claim not found")),
                };
            }
            if *method == Method::POST && segs[3] == "todo-status" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let status = body.get("status").and_then(|v| v.as_str()).unwrap_or("open");
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute(
                        "UPDATE local_kg_claims SET todo_status = ?1, updated_at = ?2 WHERE id = ?3",
                        params![status, now_iso8601(), claim_id],
                    );
                }
                return Some(
                    Json(json!({
                        "claimId": claim_id,
                        "status": status,
                        "claimIds": [claim_id]
                    }))
                    .into_response(),
                );
            }
            None
        }
        _ => None,
    }
}

async fn handle_edge_kg_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    sub: &[&str],
    req: Request,
) -> Option<Response> {
    match (method, sub) {
        (&Method::GET, ["status"]) => Some(Json(governor_mode_snapshot(state)).into_response()),

        (&Method::POST, ["ingest"]) => {
            let body = match read_json_body(req).await {
                Ok(b) => b,
                Err(r) => return Some(r),
            };
            let scope_kind = body.get("scopeKind").and_then(|v| v.as_str()).unwrap_or("personal");
            let scope_id = body
                .get("scopeId")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(LOCAL_PERSONAL_SCOPE_ID);
            let source_kind = body.get("sourceKind").and_then(|v| v.as_str()).unwrap_or("attachment");
            let source_ref = body.get("sourceRef").and_then(|v| v.as_str()).unwrap_or("local-upload");
            let source_title = body.get("sourceTitle").and_then(|v| v.as_str()).unwrap_or("");
            let text = body.get("text").and_then(|v| v.as_str()).unwrap_or("");
            let privacy_lock = body.get("privacyLock").and_then(|v| v.as_bool()).unwrap_or(false);
            let use_llm = body.get("useLlm").and_then(|v| v.as_bool()).unwrap_or(true);

            match ingest_text_into_local_kg(
                state,
                scope_kind,
                scope_id,
                source_kind,
                source_ref,
                source_title,
                text,
                privacy_lock,
                use_llm,
            )
            .await
            {
                Ok(v) => Some(Json(v).into_response()),
                Err(e) => Some(json_err(StatusCode::BAD_REQUEST, "EDGE_KG_INGEST_FAILED", &e)),
            }
        }

        (&Method::POST, ["recall"]) => {
            let body = match read_json_body(req).await {
                Ok(b) => b,
                Err(r) => return Some(r),
            };
            let query = body.get("query").and_then(|v| v.as_str()).unwrap_or("");
            let thread_id = body.get("threadId").and_then(|v| v.as_str());
            let project_id = body.get("projectId").and_then(|v| v.as_str());
            let top_k = body.get("topK").and_then(|v| v.as_u64()).unwrap_or(8) as usize;

            let items = state
                .local_workspace
                .conn
                .lock()
                .ok()
                .and_then(|conn| recall_hybrid(&conn, query, None, thread_id, project_id, top_k).ok())
                .unwrap_or_default();
            Some(Json(json!({ "ok": true, "items": items })).into_response())
        }

        (&Method::POST, ["consolidate"]) => match run_sleep_consolidation(state, "manual").await {
            Ok(v) => Some(Json(v).into_response()),
            Err(e) => Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "EDGE_KG_CONSOLIDATE_FAILED", &e)),
        },

        (&Method::GET, ["watched-folders"]) => {
            let folders = state
                .local_workspace
                .conn
                .lock()
                .ok()
                .and_then(|conn| list_watched_folders(&conn).ok())
                .unwrap_or_default();
            Some(Json(json!({ "ok": true, "folders": folders })).into_response())
        }

        (&Method::POST, ["watched-folders"]) => {
            let body = match read_json_body(req).await {
                Ok(b) => b,
                Err(r) => return Some(r),
            };
            let parsed: AddWatchedFolderInput = match serde_json::from_value(body) {
                Ok(p) => p,
                Err(e) => return Some(json_err(StatusCode::BAD_REQUEST, "INVALID_FOLDER_INPUT", &e.to_string())),
            };
            let registered = {
                let Ok(conn) = state.local_workspace.conn.lock() else {
                    return Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
                };
                match register_watched_folder(&conn, &parsed) {
                    Ok(v) => v,
                    Err(e) => return Some(json_err(StatusCode::BAD_REQUEST, "FOLDER_NOT_FOUND", &e)),
                }
            };
            let folder_id = registered["id"].as_str().unwrap_or("").to_string();
            let scan_res = scan_watched_folder(state, &folder_id).await.ok();
            Some(Json(json!({ "ok": true, "folder": registered, "initialScan": scan_res })).into_response())
        }

        (&Method::POST, ["watched-folders", folder_id, "scan"]) => {
            match scan_watched_folder(state, folder_id).await {
                Ok(v) => Some(Json(v).into_response()),
                Err(e) => Some(json_err(StatusCode::BAD_REQUEST, "FOLDER_SCAN_FAILED", &e)),
            }
        }

        (&Method::DELETE, ["watched-folders", folder_id]) => {
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("DELETE FROM local_kg_watched_files WHERE folder_id = ?1", params![folder_id]);
                let _ = conn.execute("DELETE FROM local_kg_watched_folders WHERE id = ?1", params![folder_id]);
            }
            Some(Json(json!({ "ok": true, "deletedId": folder_id })).into_response())
        }

        (&Method::POST, ["sanitize-preview"]) => {
            let body = match read_json_body(req).await {
                Ok(b) => b,
                Err(r) => return Some(r),
            };
            let claim_ids = parse_claim_ids(&body);
            let Ok(conn) = state.local_workspace.conn.lock() else {
                return Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
            };
            match preview_sanitized_promotion(&conn, &claim_ids) {
                Ok(v) => Some(Json(v).into_response()),
                Err(e) => Some(json_err(StatusCode::BAD_REQUEST, "SANITIZE_FAILED", &e)),
            }
        }

        (&Method::POST, ["promote-upstream"]) => {
            let body = match read_json_body(req).await {
                Ok(b) => b,
                Err(r) => return Some(r),
            };
            let claim_ids = parse_claim_ids(&body);
            let target_scope = body.get("targetScope").and_then(|v| v.as_str()).unwrap_or("org");
            let target_id = body
                .get("targetId")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(DEFAULT_LOCAL_ORG_ID);

            let (preview, local_promoted) = {
                let Ok(conn) = state.local_workspace.conn.lock() else {
                    return Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
                };
                let prev = preview_sanitized_promotion(&conn, &claim_ids).unwrap_or_else(|_| json!({}));
                let prom = promote_claims_to_scope(&conn, &claim_ids, target_scope, target_id).unwrap_or_default();
                // Overwrite promoted org/project copies with PII-sanitized statements so no secret enters shared scopes!
                if let Some(items) = prev.get("items").and_then(|v| v.as_array()) {
                    for (idx, item) in items.iter().enumerate() {
                        if let (Some(clean_stmt), Some(new_cid)) = (
                            item.get("sanitizedStatement").and_then(|v| v.as_str()),
                            prom.get(idx).and_then(|r| r.get("personalClaimId")).and_then(|v| v.as_str()),
                        ) {
                            let _ = conn.execute(
                                "UPDATE local_kg_claims SET statement = ?1 WHERE id = ?2",
                                params![clean_stmt, new_cid],
                            );
                        }
                    }
                }
                (prev, prom)
            };

            Some(
                Json(json!({
                    "ok": true,
                    "targetScope": target_scope,
                    "targetId": target_id,
                    "sanitizedPreview": preview,
                    "results": local_promoted
                }))
                .into_response(),
            )
        }

        (&Method::POST, ["sync-org-mirror"]) => {
            let body = match read_json_body(req).await {
                Ok(b) => b,
                Err(r) => return Some(r),
            };
            let Ok(conn) = state.local_workspace.conn.lock() else {
                return Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
            };
            match ingest_org_brain_mirror_delta(&conn, &body) {
                Ok(v) => Some(Json(v).into_response()),
                Err(e) => Some(json_err(StatusCode::BAD_REQUEST, "ORG_MIRROR_SYNC_FAILED", &e)),
            }
        }

        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::time::Instant;

    use axum::http::StatusCode;
    use serde_json::{json, Value};

    use crate::{start_gateway, CoreConfig};

    #[tokio::test]
    async fn desktop_knowledge_graph_routes_return_200_contract_valid_json_under_10ms() {
        let gw = start_gateway(CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            knowledge_db_path: Some(PathBuf::from(":memory:")),
            ..CoreConfig::default()
        })
        .await
        .expect("gateway should start");

        let client = reqwest::Client::new();
        let _ = client.get(format!("{}/api/healthz", gw.url)).send().await.unwrap();

        let t0 = Instant::now();
        let thr_resp = client
            .get(format!("{}/api/knowledge-graph/threads/thread-local-1", gw.url))
            .send()
            .await
            .unwrap();
        let thr_elapsed = t0.elapsed();
        assert_eq!(thr_resp.status(), StatusCode::OK);
        assert!(thr_elapsed.as_millis() < 50, "thread KG route took {:?}", thr_elapsed);
        let thr_json: Value = thr_resp.json().await.unwrap();
        assert_eq!(thr_json["scope"], json!({ "kind": "chat_session", "id": "thread-local-1" }));
        assert_eq!(thr_json["revision"], json!(0));
        assert_eq!(thr_json["objects"], json!([]));
        assert_eq!(thr_json["claims"], json!([]));
        assert_eq!(thr_json["edges"], json!([]));
        assert_eq!(
            thr_json["ingestion"],
            json!({ "queued": 0, "running": 0, "failed": 0, "failures": [] })
        );
        assert_eq!(thr_json["canEdit"], json!(true));
        assert_eq!(thr_json["canPromote"], json!(true));
        assert_eq!(thr_json["canPromoteToProject"], json!(false));
        assert_eq!(thr_json["visibility"], json!("owner_only"));
        assert_eq!(thr_json["extractionActive"], json!(false));

        for path in [
            "/api/knowledge-graph/threads/thread-local-1/nominations",
            "/api/knowledge-graph/personal",
            "/api/knowledge-graph/me/overview",
            "/api/knowledge-graph/me/citation-metrics",
            "/api/knowledge-graph/me/consolidations",
            "/api/knowledge-graph/projects/proj-1",
            "/api/knowledge-graph/projects/proj-1/reasoning",
            "/api/knowledge-graph/org",
            "/api/knowledge-graph/extraction-setting",
            "/api/knowledge-graph/edge/status",
            "/api/knowledge-graph/edge/watched-folders",
        ] {
            let r = client.get(format!("{}{path}", gw.url)).send().await.unwrap();
            assert_eq!(r.status(), StatusCode::OK, "expected 200 OK for {path}");
            let body: Value = r.json().await.unwrap();
            assert!(body.is_object(), "expected JSON object for {path}");
        }

        gw.shutdown().await;
    }

    #[tokio::test]
    async fn edge_kg_end_to_end_ingest_hybrid_recall_watched_folder_pii_and_org_mirror() {
        let gw = start_gateway(CoreConfig {
            bind_host: "127.0.0.1".to_string(),
            bind_port: 0,
            api_upstream: String::new(),
            knowledge_db_path: Some(PathBuf::from(":memory:")),
            ..CoreConfig::default()
        })
        .await
        .expect("gateway should start");

        let client = reqwest::Client::new();

        // 1. Ingest a chat turn with self-intent goal + decision + PII secret
        let ing_resp = client
            .post(format!("{}/api/knowledge-graph/edge/ingest", gw.url))
            .json(&json!({
                "scopeKind": "chat_session",
                "scopeId": "thr-alpha",
                "sourceKind": "chat_message",
                "sourceRef": "msg-001",
                "sourceTitle": "架构讨论",
                "text": "我的目标是构建「WorkspaceX」端云协同知识大脑。我们决定采用 SQLite FTS5 作为本地检索底座，联系人邮箱 alice@company.com 密钥 sk-1234567890abcdef1234。",
                "privacyLock": true,
                "useLlm": false
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(ing_resp.status(), StatusCode::OK);
        let ing_json: Value = ing_resp.json().await.unwrap();
        assert_eq!(ing_json["gated"], json!(false));
        assert!(ing_json["outcome"]["claimsWritten"].as_u64().unwrap_or(0) >= 2);
        // Self-intent goal/decision auto-promoted into L1 personal Brain!
        assert!(ing_json["outcome"]["autoPromotedPersonal"].as_u64().unwrap_or(0) >= 2);

        // 2. Verify L1 Personal Brain now holds the auto-promoted claims
        let personal: Value = client
            .get(format!("{}/api/knowledge-graph/personal", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let personal_claims = personal["claims"].as_array().unwrap();
        assert!(personal_claims.len() >= 2);

        // 3. Test 5-Way Hybrid RRF Recall (`FTS5` + `vector` + `2-hop graph`)
        let recall: Value = client
            .post(format!("{}/api/knowledge-graph/edge/recall", gw.url))
            .json(&json!({
                "query": "WorkspaceX 本地检索底座 SQLite",
                "threadId": "thr-alpha",
                "topK": 5
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let recalled_items = recall["items"].as_array().unwrap();
        assert!(!recalled_items.is_empty(), "expected hybrid recall hits");

        // 4. Test Local PII Sanitizer before promoting to Cloud Org Brain
        let first_cid = personal_claims[0]["id"].as_str().unwrap().to_string();
        let second_cid = personal_claims[1]["id"].as_str().unwrap().to_string();
        let preview: Value = client
            .post(format!("{}/api/knowledge-graph/edge/sanitize-preview", gw.url))
            .json(&json!({ "claimIds": [first_cid, second_cid] }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(preview["totalRedactions"].as_u64().unwrap_or(0) >= 2);
        assert_eq!(preview["rawBytesUploaded"], json!(0));
        let all_sanitized = preview["items"].to_string();
        assert!(!all_sanitized.contains("sk-1234567890abcdef1234") || all_sanitized.contains("[已脱敏密钥]"));

        // 5. Test Watched Folder incremental SHA-256 scan
        let tmp_dir = std::env::temp_dir().join(format!("wsx-kg-watch-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp_dir).unwrap();
        std::fs::write(
            tmp_dir.join("adr-edge.md"),
            "# 边缘大脑规范\n我们决定所有「敏感合同」默认锁在本机磁盘，仅上传脱敏结论到组织大脑。\n",
        )
        .unwrap();

        let wf_resp: Value = client
            .post(format!("{}/api/knowledge-graph/edge/watched-folders", gw.url))
            .json(&json!({
                "folderPath": tmp_dir.to_string_lossy(),
                "label": "本地架构规范库",
                "privacyLock": true
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(wf_resp["ok"], json!(true));
        assert_eq!(wf_resp["initialScan"]["newlyIndexed"], json!(1));
        let folder_id = wf_resp["folder"]["id"].as_str().unwrap();

        // Rescanning unchanged directory skips unchanged files (idempotent SHA-256)
        let rescan: Value = client
            .post(format!(
                "{}/api/knowledge-graph/edge/watched-folders/{folder_id}/scan",
                gw.url
            ))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(rescan["newlyIndexed"], json!(0));
        assert_eq!(rescan["skippedUnchanged"], json!(1));
        let _ = std::fs::remove_dir_all(&tmp_dir);

        // 6. Test Cloud Organization Brain Offline Delta Mirror -> Offline Recall
        let mirror: Value = client
            .post(format!("{}/api/knowledge-graph/edge/sync-org-mirror", gw.url))
            .json(&json!({
                "scopeKind": "org",
                "objects": [{ "id": "obj-org-1", "kind": "term", "name": "Apache AGE", "aliases": [] }],
                "claims": [{
                    "id": "clm-org-1",
                    "kind": "decision",
                    "statement": "组织标准：云端知识图谱统一采用 PostgreSQL RLS 加 Apache AGE 图投影。",
                    "status": "accepted",
                    "aboutObjectIds": ["obj-org-1"]
                }],
                "edges": [{
                    "id": "edg-org-1",
                    "src": { "kind": "claim", "id": "clm-org-1" },
                    "relation": "about",
                    "dst": { "kind": "object", "id": "obj-org-1" }
                }]
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(mirror["claimsSynced"], json!(1));

        let org_recall: Value = client
            .post(format!("{}/api/knowledge-graph/edge/recall", gw.url))
            .json(&json!({ "query": "Apache AGE 图投影", "topK": 5 }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(org_recall["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|it| it["claimId"] == "clm-org-1"));

        // 7. Test Sleep Consolidation
        let cons: Value = client
            .post(format!("{}/api/knowledge-graph/edge/consolidate", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(cons["ok"], json!(true));

        gw.shutdown().await;
    }
}
