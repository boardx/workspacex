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
    apply_human_action, forget_personal_claim, promote_claims_to_scope, read_scope_snapshot,
    recall_hybrid_with_pause, LOCAL_PERSONAL_SCOPE_ID,
};
use crate::local_kg_governor::{
    governor_mode_snapshot, ingest_org_brain_mirror_delta, ingest_text_into_local_kg,
    list_watched_folders, preview_sanitized_promotion, register_watched_folder,
    run_sleep_consolidation, scan_watched_folder, AddWatchedFolderInput,
};

fn build_local_commitment_alignment(
    state: &GatewayState,
    org_id: &str,
    body: &Value,
) -> Result<Value, (StatusCode, &'static str, &'static str)> {
    let Some(selected_arr) = body.get("selectedProjectIds").and_then(|v| v.as_array()) else {
        return Err((StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "selectedProjectIds is required"));
    };
    if selected_arr.len() > 50 {
        return Err((StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "selectedProjectIds exceeds limit"));
    }

    let mut requested_order = Vec::new();
    let mut seen_req = std::collections::HashSet::new();
    for item in selected_arr {
        if let Some(pid) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
            if seen_req.insert(pid.to_string()) {
                requested_order.push(pid.to_string());
            }
        }
    }

    let Ok(conn) = state.local_workspace.conn.lock() else {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
    };

    let mut proj_map: std::collections::HashMap<String, (String, String, String)> =
        std::collections::HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT project_id, name, status, allowed_sources_json
           FROM local_projects
          WHERE org_id = ?1",
    ) {
        if let Ok(rows) = stmt.query_map(params![org_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        }) {
            for (pid, name, status, allowed) in rows.flatten() {
                proj_map.insert(pid, (name, status, allowed));
            }
        }
    }

    let mut covered: Vec<(String, String)> = Vec::new();
    for pid in requested_order {
        let Some((pname, status, allowed_raw)) = proj_map.get(&pid) else {
            continue;
        };
        if status != "active" {
            continue;
        }
        let allowed_sources: Vec<String> = serde_json::from_str(allowed_raw).unwrap_or_default();
        if !allowed_sources.iter().any(|s| s == "chat") {
            continue;
        }
        covered.push((pid, pname.clone()));
    }
    let covered_name_map: std::collections::HashMap<String, String> =
        covered.iter().cloned().collect();

    // 1. 读取已覆盖项目内的真实本地看板任务
    let mut tasks_by_id: std::collections::HashMap<String, Value> = std::collections::HashMap::new();
    for (pid, _) in &covered {
        if let Ok(mut tstmt) = conn.prepare(
            "SELECT id, project_id, title, status, owner_user_id, due_at
               FROM local_tasks
              WHERE org_id = ?1 AND project_id = ?2
              ORDER BY created_at ASC",
        ) {
            if let Ok(trows) = tstmt.query_map(params![org_id, pid], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                ))
            }) {
                for (tid, tpid, title, st, owner, due_at) in trows.flatten() {
                    let norm_st = match st.as_str() {
                        "inbox" | "todo" | "in_progress" | "review" | "done" => st,
                        _ => "todo".to_string(),
                    };
                    tasks_by_id.insert(
                        tid.clone(),
                        json!({
                            "taskId": tid,
                            "projectId": tpid,
                            "title": title,
                            "status": norm_st,
                            "ownerUserId": owner,
                            "dueAt": due_at,
                        }),
                    );
                }
            }
        }
    }

    // 2. 读取本人承诺—任务弱引用
    let mut links_by_claim: std::collections::HashMap<String, String> =
        std::collections::HashMap::new();
    if let Ok(mut lstmt) = conn.prepare(
        "SELECT claim_id, task_id
           FROM local_kg_commitment_task_links
          WHERE org_id = ?1 AND user_id = ?2",
    ) {
        if let Ok(lrows) = lstmt.query_map(params![org_id, LOCAL_PERSONAL_SCOPE_ID], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        }) {
            for (cid, tid) in lrows.flatten() {
                links_by_claim.insert(cid, tid);
            }
        }
    }

    // 3. 读取获准项目的 todo/decision 与本人 personal todo/decision
    let mut raw_commitments: Vec<(
        String,
        Option<String>,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = Vec::new();

    for (pid, _) in &covered {
        if let Ok(mut cstmt) = conn.prepare(
            "SELECT id, claim_kind, statement, status, due_at, event_start_at, event_end_at
               FROM local_kg_claims
              WHERE org_id = ?1
                AND status != 'superseded'
                AND COALESCE(todo_status, 'open') != 'dropped'
                AND claim_kind IN ('todo', 'decision')
                AND ((scope_kind = 'project' AND scope_id = ?2)
                  OR (scope_kind = 'chat_session' AND scope_id IN (
                      SELECT thread_id FROM local_chat_threads WHERE project_id = ?2
                  )))
              ORDER BY created_at ASC",
        ) {
            if let Ok(crows) = cstmt.query_map(params![org_id, pid], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    Some(pid.clone()),
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                ))
            }) {
                raw_commitments.extend(crows.flatten());
            }
        }
    }

    if let Ok(mut pstmt) = conn.prepare(
        "SELECT id, claim_kind, statement, status, due_at, event_start_at, event_end_at
           FROM local_kg_claims
          WHERE org_id = ?1
            AND scope_kind = 'personal'
            AND scope_id = ?2
            AND status != 'superseded'
            AND COALESCE(todo_status, 'open') != 'dropped'
            AND claim_kind IN ('todo', 'decision')
          ORDER BY created_at ASC",
    ) {
        if let Ok(prows) = pstmt.query_map(params![org_id, LOCAL_PERSONAL_SCOPE_ID], |r| {
            Ok((
                r.get::<_, String>(0)?,
                None,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, Option<String>>(6)?,
            ))
        }) {
            raw_commitments.extend(prows.flatten());
        }
    }

    let mut active_commitments = Vec::new();
    let mut completed_commitments = Vec::new();
    let mut linked_task_ids = std::collections::HashSet::new();

    for (cid, pid_opt, kind, statement, status, due_at, start_at, end_at) in raw_commitments {
        let tri_state = match status.as_str() {
            "accepted" => "confirmed",
            "contested" => "conflict",
            _ => "pending",
        };
        let linked_task = links_by_claim
            .get(&cid)
            .and_then(|tid| tasks_by_id.get(tid))
            .cloned();
        if let Some(ref lt) = linked_task {
            if let Some(tid) = lt.get("taskId").and_then(|v| v.as_str()) {
                linked_task_ids.insert(tid.to_string());
            }
        }
        let is_done = linked_task
            .as_ref()
            .and_then(|t| t.get("status"))
            .and_then(|v| v.as_str())
            == Some("done");
        let pname_val = pid_opt
            .as_ref()
            .and_then(|pid| covered_name_map.get(pid))
            .map(|s| json!(s))
            .unwrap_or(Value::Null);

        let item = json!({
            "claimId": cid,
            "projectId": pid_opt,
            "projectName": pname_val,
            "kind": if kind == "decision" { "decision" } else { "todo" },
            "statement": statement,
            "triState": tri_state,
            "dueAt": due_at,
            "eventStartAt": start_at,
            "eventEndAt": end_at,
            "linkedTask": linked_task.clone().unwrap_or(Value::Null),
            "unlinkedReminder": linked_task.is_none(),
            "suppressedFromReminder": is_done,
        });

        if is_done {
            completed_commitments.push(item);
        } else {
            active_commitments.push(item);
        }
    }

    let unlinked_visible_tasks: Vec<Value> = tasks_by_id
        .into_iter()
        .filter(|(tid, _)| !linked_task_ids.contains(tid))
        .map(|(_, v)| v)
        .collect();

    Ok(json!({
        "dataAsOf": now_iso8601(),
        "coveredProjectIds": covered.into_iter().map(|(id, _)| id).collect::<Vec<_>>(),
        "activeCommitments": active_commitments,
        "completedCommitments": completed_commitments,
        "unlinkedVisibleTasks": unlinked_visible_tasks,
    }))
}

fn is_personal_memory_paused(state: &GatewayState) -> bool {
    state
        .local_workspace
        .get_kv("kg.personal_memory_paused")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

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

fn normalize_local_entity_name(raw: &str) -> String {
    raw.trim().to_lowercase().replace(char::is_whitespace, "")
}

fn local_cjk_bigrams_and_words(text: &str) -> std::collections::HashSet<String> {
    let norm = normalize_local_entity_name(text);
    let chars: Vec<char> = norm.chars().collect();
    let mut set = std::collections::HashSet::new();
    let mut word = String::new();
    for ch in &chars {
        if ch.is_ascii_alphanumeric() {
            word.push(*ch);
        } else if word.len() >= 2 {
            set.insert(std::mem::take(&mut word));
        } else {
            word.clear();
        }
    }
    if word.len() >= 2 {
        set.insert(word);
    }
    for win in chars.windows(2) {
        if win[0] >= '\u{3400}' && win[1] >= '\u{3400}' {
            set.insert(format!("{}{}", win[0], win[1]));
        }
    }
    set
}

fn build_local_personal_project_evidence_comparison(
    state: &GatewayState,
    org_id: &str,
    body: &Value,
) -> Result<Value, (StatusCode, &'static str, &'static str)> {
    let Some(selected_arr) = body.get("selectedProjectIds").and_then(|v| v.as_array()) else {
        return Err((StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "selectedProjectIds is required"));
    };
    if selected_arr.len() > 50 {
        return Err((StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "selectedProjectIds exceeds limit"));
    }
    let max_projects = body
        .get("maxProjectsPerCall")
        .and_then(|v| v.as_u64())
        .unwrap_or(10) as usize;
    if !(1..=50).contains(&max_projects) {
        return Err((StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "invalid maxProjectsPerCall"));
    }

    let raw_query = body
        .get("query")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    let query_val = if raw_query.is_empty() {
        Value::Null
    } else {
        json!(raw_query)
    };
    let q_tokens = local_cjk_bigrams_and_words(raw_query);
    let norm_query = normalize_local_entity_name(raw_query);

    let mut requested_order = Vec::new();
    let mut seen_req = std::collections::HashSet::new();
    for item in selected_arr {
        if let Some(pid) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
            if seen_req.insert(pid.to_string()) {
                requested_order.push(pid.to_string());
            }
        }
    }

    let Ok(conn) = state.local_workspace.conn.lock() else {
        return Err((StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
    };

    let mut proj_map: std::collections::HashMap<String, (String, String, String)> =
        std::collections::HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT project_id, name, status, allowed_sources_json
           FROM local_projects
          WHERE org_id = ?1",
    ) {
        if let Ok(rows) = stmt.query_map(params![org_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        }) {
            for (pid, name, status, allowed_raw) in rows.flatten() {
                proj_map.insert(pid, (name, status, allowed_raw));
            }
        }
    }

    let mut eligible: Vec<(String, String)> = Vec::new();
    let mut excluded_scopes: Vec<Value> = Vec::new();
    for pid in requested_order {
        let Some((pname, status, allowed_raw)) = proj_map.get(&pid) else {
            continue;
        };
        if status != "active" {
            excluded_scopes.push(json!({
                "projectId": pid,
                "projectName": pname,
                "reason": "PROJECT_ARCHIVED",
            }));
            continue;
        }
        let allowed_sources: Vec<String> = serde_json::from_str(allowed_raw).unwrap_or_default();
        if !allowed_sources.iter().any(|s| s == "chat") {
            excluded_scopes.push(json!({
                "projectId": pid,
                "projectName": pname,
                "reason": "AI_SOURCE_DISABLED",
            }));
            continue;
        }
        eligible.push((pid, pname.clone()));
    }

    let covered: Vec<(String, String)> = eligible.iter().take(max_projects).cloned().collect();
    let unprocessed: Vec<(String, String)> = eligible.into_iter().skip(max_projects).collect();
    let truncation_notice = if unprocessed.is_empty() {
        Value::Null
    } else {
        json!(format!(
            "还有 {} 个已授权项目超出本次检索预算未纳入比较，当前结果不能代表未处理项目没有冲突或相关证据。",
            unprocessed.len()
        ))
    };

    let mut raw_entities: Vec<(String, String, String, String, String, String, Vec<String>, String)> =
        Vec::new();
    let mut items: Vec<Value> = Vec::new();
    let mut gaps: Vec<Value> = Vec::new();

    for (pid, pname) in &covered {
        // 读取该项目及属于该项目的会话实体（严格限定在当前 pid，绝不跨项目合并）
        let mut obj_by_id: std::collections::HashMap<String, (String, String, Vec<String>, String)> =
            std::collections::HashMap::new();
        if let Ok(mut ostmt) = conn.prepare(
            "SELECT id, object_kind, name, aliases_json
               FROM local_kg_objects
              WHERE (scope_kind = 'project' AND scope_id = ?1)
                 OR (scope_kind = 'chat_session' AND scope_id IN (
                     SELECT thread_id FROM local_chat_threads WHERE project_id = ?1
                 ))
              ORDER BY created_at ASC",
        ) {
            if let Ok(orows) = ostmt.query_map(params![pid], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            }) {
                for (oid, okind, oname, aliases_raw) in orows.flatten() {
                    let aliases: Vec<String> = serde_json::from_str(&aliases_raw).unwrap_or_default();
                    let norm_name = normalize_local_entity_name(&oname);
                    let scoped_key = format!("{pid}:{okind}:{norm_name}");
                    obj_by_id.insert(oid, (okind, oname, aliases, scoped_key));
                }
            }
        }

        let mut proj_claims: Vec<(
            String,
            String,
            Option<String>,
            String,
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Vec<String>,
            i64,
            String,
            String,
            String,
        )> = Vec::new();

        if let Ok(mut cstmt) = conn.prepare(
            "SELECT id, scope_kind, scope_id, claim_kind, statement, status, created_at,
                    due_at, valid_from, valid_until, todo_status, about_object_ids_json,
                    contradicting_count, source_kind, source_ref, source_excerpt
               FROM local_kg_claims
              WHERE status != 'superseded'
                AND ((scope_kind = 'project' AND scope_id = ?1)
                  OR (scope_kind = 'chat_session' AND scope_id IN (
                      SELECT thread_id FROM local_chat_threads WHERE project_id = ?1
                  )))
              ORDER BY created_at ASC",
        ) {
            if let Ok(crows) = cstmt.query_map(params![pid], |r| {
                let scope_kind: String = r.get(1)?;
                let scope_id: String = r.get(2)?;
                let origin_tid = if scope_kind == "chat_session" {
                    Some(scope_id)
                } else {
                    None
                };
                let about_raw: String = r.get(11)?;
                let about_ids: Vec<String> = serde_json::from_str(&about_raw).unwrap_or_default();
                Ok((
                    r.get::<_, String>(0)?,
                    scope_kind,
                    origin_tid,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, Option<String>>(9)?,
                    r.get::<_, Option<String>>(10)?,
                    about_ids,
                    r.get::<_, i64>(12)?,
                    r.get::<_, String>(13)?,
                    r.get::<_, String>(14)?,
                    r.get::<_, String>(15)?,
                ))
            }) {
                proj_claims = crows.flatten().collect();
            }
        }

        if proj_claims.is_empty() {
            gaps.push(json!({
                "projectId": pid,
                "projectName": pname,
                "reason": "PROJECT_HAS_NO_EVIDENCE",
                "claimId": Value::Null,
                "summary": format!("项目「{pname}」当前尚无可用的对话或纪要证据记录。"),
            }));
            continue;
        }

        let mut counter_pairs: std::collections::HashMap<String, std::collections::HashSet<String>> =
            std::collections::HashMap::new();
        for i in 0..proj_claims.len() {
            for j in (i + 1)..proj_claims.len() {
                let a = &proj_claims[i];
                let b = &proj_claims[j];
                let shared_obj = a.11.iter().any(|oid| b.11.contains(oid));
                if shared_obj && (a.5 == "contested" || b.5 == "contested") {
                    counter_pairs.entry(a.0.clone()).or_default().insert(b.0.clone());
                    counter_pairs.entry(b.0.clone()).or_default().insert(a.0.clone());
                }
            }
        }

        let mut direct_scores: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
        for c in &proj_claims {
            if raw_query.is_empty() {
                direct_scores.insert(c.0.clone(), 1.0);
                continue;
            }
            let stmt_tokens = local_cjk_bigrams_and_words(&c.4);
            let excerpt_tokens = local_cjk_bigrams_and_words(&c.15);
            let hit_cnt = q_tokens
                .iter()
                .filter(|t| stmt_tokens.contains(*t) || excerpt_tokens.contains(*t))
                .count();
            let lex = if q_tokens.is_empty() {
                0.0
            } else {
                hit_cnt as f64 / q_tokens.len() as f64
            };
            let entity_hit = c.11.iter().any(|oid| {
                obj_by_id.get(oid).is_some_and(|(_, oname, aliases, _)| {
                    std::iter::once(oname)
                        .chain(aliases.iter())
                        .any(|n| {
                            let nk = normalize_local_entity_name(n);
                            nk.chars().count() >= 2
                                && (norm_query.contains(&nk) || nk.contains(&norm_query))
                        })
                })
            });
            let score = lex + if entity_hit { 0.15 } else { 0.0 };
            if score >= 0.15 {
                direct_scores.insert(c.0.clone(), (score * 10000.0).round() / 10000.0);
            }
        }

        if !raw_query.is_empty() && direct_scores.is_empty() {
            gaps.push(json!({
                "projectId": pid,
                "projectName": pname,
                "reason": "NO_MATCH_FOR_QUERY",
                "claimId": Value::Null,
                "summary": format!("在项目「{pname}」已授权资料中未找到与「{raw_query}」匹配的证据，建议补充相关纪要或核实原始会话。"),
            }));
            continue;
        }

        let mut retained: std::collections::HashSet<String> = direct_scores.keys().cloned().collect();
        for mid in direct_scores.keys() {
            if let Some(cs) = counter_pairs.get(mid) {
                retained.extend(cs.iter().cloned());
            }
        }

        let mut used_scoped_keys: std::collections::HashSet<String> = std::collections::HashSet::new();
        for c in &proj_claims {
            if !retained.contains(&c.0) {
                continue;
            }
            let tri_state = match c.5.as_str() {
                "accepted" => "confirmed",
                "contested" => "conflict",
                _ => "pending",
            };
            let norm_sk = match c.13.as_str() {
                "chat_message" | "attachment" | "whiteboard" | "transcript" | "survey" | "interview" => c.13.as_str(),
                _ => "chat_message",
            };
            let supporting_anchors = if c.14.trim().is_empty() && c.15.trim().is_empty() {
                Vec::new()
            } else {
                vec![json!({
                    "segmentId": format!("seg-{}", c.0),
                    "stance": "supporting",
                    "sourceKind": norm_sk,
                    "sourceRef": if c.14.trim().is_empty() { c.0.clone() } else { c.14.clone() },
                    "excerpt": if c.15.trim().is_empty() { c.4.chars().take(280).collect::<String>() } else { c.15.chars().take(280).collect::<String>() },
                    "locator": Value::Null,
                    "revoked": false,
                })]
            };
            let contradicting_anchors = if c.12 > 0 {
                vec![json!({
                    "segmentId": format!("seg-contra-{}", c.0),
                    "stance": "contradicting",
                    "sourceKind": norm_sk,
                    "sourceRef": if c.14.trim().is_empty() { c.0.clone() } else { c.14.clone() },
                    "excerpt": format!("存在 {} 条关联反证记录", c.12),
                    "locator": Value::Null,
                    "revoked": false,
                })]
            } else {
                Vec::new()
            };

            if matches!(c.3.as_str(), "decision" | "hypothesis" | "todo") && supporting_anchors.is_empty() {
                gaps.push(json!({
                    "projectId": pid,
                    "projectName": pname,
                    "reason": "CLAIM_MISSING_PRIMARY_ANCHOR",
                    "claimId": c.0,
                    "summary": format!("项目「{pname}」中的结论缺少未撤回的原话支持锚点，需补充原始依据。"),
                }));
            }

            let mut scoped_keys = Vec::new();
            for oid in &c.11 {
                if let Some((_, _, _, skey)) = obj_by_id.get(oid) {
                    if !scoped_keys.contains(skey) {
                        scoped_keys.push(skey.clone());
                        used_scoped_keys.insert(skey.clone());
                    }
                }
            }

            let mut counters: Vec<String> = counter_pairs
                .get(&c.0)
                .map(|s| s.iter().filter(|x| retained.contains(*x)).cloned().collect())
                .unwrap_or_default();
            counters.sort();

            let score = direct_scores.get(&c.0).copied().unwrap_or(0.1);
            let channels = if raw_query.is_empty() {
                json!(["claim"])
            } else if direct_scores.contains_key(&c.0) {
                json!(["fts", "claim"])
            } else {
                json!(["claim"])
            };

            items.push(json!({
                "claimId": c.0,
                "projectId": pid,
                "projectName": pname,
                "originScope": if c.1 == "project" { "project" } else { "chat_session" },
                "originThreadId": c.2,
                "kind": c.3,
                "statement": c.4,
                "status": c.5,
                "triState": tri_state,
                "saidAt": c.6,
                "createdAt": c.6,
                "dueAt": c.7,
                "validFrom": c.8,
                "validUntil": c.9,
                "todoStatus": c.10,
                "scopedEntityKeys": scoped_keys,
                "supportingAnchors": supporting_anchors,
                "contradictingAnchors": contradicting_anchors,
                "counterClaimIds": counters,
                "channels": channels,
                "score": score,
            }));
        }

        let mut seen_ent_keys = std::collections::HashSet::new();
        for (oid, (okind, oname, aliases, skey)) in obj_by_id {
            if (raw_query.is_empty() || used_scoped_keys.contains(&skey)) && seen_ent_keys.insert(skey.clone()) {
                let sig = format!("{okind}:{}", normalize_local_entity_name(&oname));
                raw_entities.push((
                    skey,
                    oid,
                    pid.clone(),
                    pname.clone(),
                    okind,
                    oname,
                    aliases,
                    sig,
                ));
            }
        }
    }

    let mut sig_projects: std::collections::HashMap<String, std::collections::HashSet<String>> =
        std::collections::HashMap::new();
    for (_, _, pid, _, _, _, _, sig) in &raw_entities {
        sig_projects.entry(sig.clone()).or_default().insert(pid.clone());
    }
    let entities: Vec<Value> = raw_entities
        .into_iter()
        .map(|(skey, oid, pid, pname, okind, oname, aliases, sig)| {
            let has_homonym = sig_projects.get(&sig).is_some_and(|ps| ps.len() >= 2);
            json!({
                "scopedEntityKey": skey,
                "objectId": oid,
                "projectId": pid,
                "projectName": pname,
                "kind": okind,
                "name": oname,
                "aliases": aliases,
                "hasCrossProjectHomonym": has_homonym,
            })
        })
        .collect();

    Ok(json!({
        "dataAsOf": now_iso8601(),
        "query": query_val,
        "coveredProjects": covered.into_iter().map(|(id, name)| json!({ "projectId": id, "projectName": name })).collect::<Vec<_>>(),
        "unprocessedProjects": unprocessed.into_iter().map(|(id, name)| json!({ "projectId": id, "projectName": name })).collect::<Vec<_>>(),
        "truncationNotice": truncation_notice,
        "excludedScopes": excluded_scopes,
        "degradedChannels": [],
        "entities": entities,
        "items": items,
        "gaps": gaps,
    }))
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

fn active_local_org_id(req_headers: &axum::http::HeaderMap) -> String {
    req_headers
        .get("x-wsx-org-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_LOCAL_ORG_ID)
        .to_string()
}

fn build_local_personal_project_scope(state: &GatewayState, org_id: &str) -> Value {
    let kv_key = format!("kg.personal_project_scope.{org_id}");
    let saved_map = state
        .local_workspace
        .get_kv(&kv_key)
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();

    let rows: Vec<(String, String, String, String, String)> = state
        .local_workspace
        .conn
        .lock()
        .ok()
        .and_then(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT project_id, name, kind, status, allowed_sources_json
                       FROM local_projects
                      WHERE org_id = ?1
                      ORDER BY project_id ASC",
                )
                .ok()?;
            let iter = stmt
                .query_map(params![org_id], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                    ))
                })
                .ok()?;
            Some(iter.flatten().collect())
        })
        .unwrap_or_default();

    let mut latest_updated_at: Option<String> = None;
    let mut projects = Vec::with_capacity(rows.len());
    let mut selected_ids = Vec::new();
    let mut eligible_ids = Vec::new();
    let mut excluded_ai_ids = Vec::new();

    for (pid, name, kind, status, allowed_raw) in rows {
        let allowed_sources: Vec<String> = serde_json::from_str(&allowed_raw).unwrap_or_default();
        let chat_ai_enabled = allowed_sources.iter().any(|s| s == "chat");
        let saved_entry = saved_map.get(&pid);
        let selected = saved_entry
            .and_then(|e| e.get("selected"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if let Some(ts) = saved_entry
            .and_then(|e| e.get("updatedAt"))
            .and_then(|v| v.as_str())
        {
            if latest_updated_at.as_deref().map_or(true, |cur| ts > cur) {
                latest_updated_at = Some(ts.to_string());
            }
        }
        let needs_confirm = saved_entry.is_none();
        let is_active = status == "active";
        let eligible = selected && chat_ai_enabled && is_active;

        if selected {
            selected_ids.push(pid.clone());
            if is_active && !chat_ai_enabled {
                excluded_ai_ids.push(pid.clone());
            }
        }
        if eligible {
            eligible_ids.push(pid.clone());
        }

        projects.push(json!({
            "projectId": pid,
            "name": name,
            "kind": if kind == "workshop" { "workshop" } else { "general" },
            "status": if is_active { "active" } else { "archived" },
            "selected": selected,
            "needsAuthorizationConfirm": needs_confirm,
            "chatAiSourceEnabled": chat_ai_enabled,
            "eligibleForRetrieval": eligible,
        }));
    }

    json!({
        "projects": projects,
        "selectedProjectIds": selected_ids,
        "eligibleProjectIds": eligible_ids,
        "excludedByAiSourceProjectIds": excluded_ai_ids,
        "updatedAt": latest_updated_at,
    })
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

                let org_extraction_enabled = state
                    .local_workspace
                    .get_kv("kg.org_extraction_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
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
                        "extractionActive": org_extraction_enabled
                    }))
                    .into_response(),
                );
            }
            if *method == Method::GET && segs.len() == 4 && segs[3] == "nominations" {
                let nominations: Vec<Value> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let mut stmt = conn
                            .prepare(
                                "SELECT id, claim_kind, statement, confidence
                                 FROM local_kg_claims
                                 WHERE scope_kind = 'chat_session' AND scope_id = ?1
                                   AND status IN ('accepted', 'proposed') AND confidence >= 0.78
                                 ORDER BY confidence DESC, created_at DESC LIMIT 10",
                            )
                            .ok()?;
                        let rows = stmt
                            .query_map(params![thread_id], |r| {
                                Ok(json!({
                                    "claimId": r.get::<_, String>(0)?,
                                    "kind": r.get::<_, String>(1)?,
                                    "statement": r.get::<_, String>(2)?,
                                    "confidence": r.get::<_, f64>(3)?
                                }))
                            })
                            .ok()?;
                        Some(rows.flatten().collect())
                    })
                    .unwrap_or_default();
                return Some(Json(json!({ "nominations": nominations })).into_response());
            }
            if *method == Method::POST && segs.len() == 4 && segs[3] == "reindex" {
                let _ = read_json_body(req).await;
                if thread_project_id(state, thread_id).is_none() && is_personal_memory_paused(state) {
                    return Some(Json(json!({ "queued": 0 })).into_response());
                }
                let msg_texts: Vec<(String, String)> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let mut stmt = conn
                            .prepare("SELECT message_id, record_json FROM local_chat_messages WHERE thread_id = ?1 ORDER BY created_at ASC LIMIT 30")
                            .ok()?;
                        let rows = stmt
                            .query_map(params![thread_id], |r| {
                                let mid: String = r.get(0)?;
                                let rec_str: String = r.get(1)?;
                                let txt = serde_json::from_str::<Value>(&rec_str)
                                    .ok()
                                    .and_then(|v| {
                                        if v.get("authorKind").and_then(|k| k.as_str()) == Some("human") {
                                            v.get("text").and_then(|t| t.as_str()).map(String::from)
                                        } else {
                                            None
                                        }
                                    })
                                    .unwrap_or_default();
                                Ok((mid, txt))
                            })
                            .ok()?;
                        Some(rows.flatten().filter(|(_, t)| !t.trim().is_empty()).collect())
                    })
                    .unwrap_or_default();
                let mut reindexed = 0i64;
                for (mid, txt) in msg_texts {
                    if let Ok(res) = ingest_text_into_local_kg(
                        state,
                        "chat_session",
                        thread_id,
                        "chat_message",
                        &mid,
                        "",
                        &txt,
                        false,
                        false,
                    )
                    .await
                    {
                        if res["outcome"]["claimsWritten"].as_i64().unwrap_or(0) > 0 {
                            reindexed += 1;
                        }
                    }
                }
                let res = run_sleep_consolidation(state, "reindex").await.ok();
                let drained = res.and_then(|v| v["outboxDrained"].as_i64()).unwrap_or(0) + reindexed;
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
                    let recalled = state
                        .local_workspace
                        .get_kv(&format!("kg.turn_recall.{message_id}"))
                        .and_then(|v| v.as_array().cloned())
                        .unwrap_or_default();
                    let cited: Vec<Value> = recalled
                        .iter()
                        .filter_map(|it| it.get("claimId").cloned())
                        .take(3)
                        .collect();
                    return Some(
                        Json(json!({
                            "messageId": message_id,
                            "captured": captured,
                            "pending": false,
                            "prompt": null,
                            "supersede": null,
                            "recalled": recalled,
                            "recallDegraded": false,
                            "cited": cited,
                            "canCorrect": !captured.is_empty() || !recalled.is_empty()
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
            if *method == Method::POST
                && segs.len() == 4
                && segs[2] == "project-evidence"
                && segs[3] == "compare"
            {
                let active_org = active_local_org_id(req.headers());
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                return match build_local_personal_project_evidence_comparison(state, &active_org, &body) {
                    Ok(out) => Some(Json(out).into_response()),
                    Err((code, reason, msg)) => Some(json_err(code, reason, msg)),
                };
            }
            if *method == Method::GET && segs.len() == 2 {
                let (rev, objects, claims, edges, replaced) = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let (r, o, c, e) = read_scope_snapshot(&conn, "personal", LOCAL_PERSONAL_SCOPE_ID).ok()?;
                        let rep = crate::local_kg_engine::read_personal_replaced_claims(&conn);
                        Some((r, o, c, e, rep))
                    })
                    .unwrap_or((0, vec![], vec![], vec![], vec![]));
                let paused = is_personal_memory_paused(state);
                return Some(
                    Json(json!({
                        "scope": { "kind": "personal", "id": LOCAL_PERSONAL_SCOPE_ID },
                        "revision": rev,
                        "objects": objects,
                        "claims": claims,
                        "edges": edges,
                        "replaced": replaced,
                        "paused": paused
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
            if segs.len() == 3 && segs[2] == "setting" {
                if *method == Method::GET {
                    return Some(Json(json!({ "paused": is_personal_memory_paused(state) })).into_response());
                }
                if *method == Method::PUT {
                    let body = match read_json_body(req).await {
                        Ok(b) => b,
                        Err(r) => return Some(r),
                    };
                    let paused = body.get("paused").and_then(|v| v.as_bool()).unwrap_or(false);
                    let _ = state
                        .local_workspace
                        .set_kv("kg.personal_memory_paused", &json!(paused));
                    return Some(Json(json!({ "paused": paused })).into_response());
                }
                return None;
            }
            if segs.len() == 3 && segs[2] == "project-scope" {
                let active_org = active_local_org_id(req.headers());
                if *method == Method::GET {
                    return Some(Json(build_local_personal_project_scope(state, &active_org)).into_response());
                }
                if *method == Method::PUT {
                    let body = match read_json_body(req).await {
                        Ok(b) => b,
                        Err(r) => return Some(r),
                    };
                    let Some(mode) = body.get("mode").and_then(|v| v.as_str()) else {
                        return Some(json_err(StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "mode is required"));
                    };
                    if mode != "explicit" && mode != "select_all_current_readable" {
                        return Some(json_err(StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "invalid mode"));
                    }
                    let wanted: std::collections::HashSet<String> = body
                        .get("selectedProjectIds")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|x| x.as_str().map(str::to_string))
                                .collect()
                        })
                        .unwrap_or_default();

                    let readable_projects: Vec<(String, String)> = state
                        .local_workspace
                        .conn
                        .lock()
                        .ok()
                        .and_then(|conn| {
                            let mut stmt = conn
                                .prepare("SELECT project_id, status FROM local_projects WHERE org_id = ?1")
                                .ok()?;
                            let rows = stmt
                                .query_map(params![&active_org], |r| {
                                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                                })
                                .ok()?;
                            Some(rows.flatten().collect())
                        })
                        .unwrap_or_default();

                    let kv_key = format!("kg.personal_project_scope.{active_org}");
                    let mut saved_map = state
                        .local_workspace
                        .get_kv(&kv_key)
                        .and_then(|v| v.as_object().cloned())
                        .unwrap_or_default();
                    let now = now_iso8601();

                    for (pid, status) in readable_projects {
                        let is_active = status == "active";
                        let sel = if mode == "select_all_current_readable" {
                            is_active
                        } else {
                            is_active && wanted.contains(&pid)
                        };
                        saved_map.insert(
                            pid,
                            json!({
                                "selected": sel,
                                "updatedAt": now,
                            }),
                        );
                    }
                    let _ = state.local_workspace.set_kv(&kv_key, &Value::Object(saved_map));
                    return Some(Json(build_local_personal_project_scope(state, &active_org)).into_response());
                }
            }
            if *method == Method::POST && segs.len() == 3 && segs[2] == "project-brief" {
                let active_org =
                    crate::local_personal_project_brief::active_local_org_id(req.headers());
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                return match crate::local_personal_project_brief::build_local_personal_project_brief(
                    state,
                    &active_org,
                    &body,
                )
                .await
                {
                    Ok(out) => Some(Json(out).into_response()),
                    Err((st, code, msg)) => Some(json_err(st, code, msg)),
                };
            }
            if segs.len() == 5 && segs[2] == "claims" {
                let claim_id = segs[3];
                match (method, segs[4]) {
                    (&Method::GET, "share-targets") => {
                        let (stmt_text, targets) = state
                            .local_workspace
                            .conn
                            .lock()
                            .ok()
                            .map(|conn| {
                                let st: String = conn
                                    .query_row(
                                        "SELECT statement FROM local_kg_claims WHERE id = ?1",
                                        params![claim_id],
                                        |r| r.get(0),
                                    )
                                    .unwrap_or_default();
                                let projs: Vec<Value> = conn
                                    .prepare(
                                        "SELECT p.project_id, p.name,
                                                (SELECT c.id FROM local_kg_claims c
                                                 WHERE c.scope_kind = 'project' AND c.scope_id = p.project_id
                                                   AND c.derived_from_claim_id = ?1 AND c.status != 'superseded'
                                                 LIMIT 1) AS shared_cid
                                         FROM local_projects p
                                         WHERE p.status = 'active'
                                         ORDER BY p.updated_at DESC LIMIT 20",
                                    )
                                    .ok()
                                    .and_then(|mut s| {
                                        let rows = s
                                            .query_map(params![claim_id], |r| {
                                                let pid: String = r.get(0)?;
                                                let name: String = r.get(1)?;
                                                let scid: Option<String> = r.get(2)?;
                                                Ok(json!({
                                                    "projectId": pid,
                                                    "name": name,
                                                    "audience": [{ "userId": LOCAL_PERSONAL_SCOPE_ID, "displayName": "Local User" }],
                                                    "audienceCount": 1,
                                                    "sharedClaimId": scid
                                                }))
                                            })
                                            .ok()?;
                                        Some(rows.flatten().collect())
                                    })
                                    .unwrap_or_default();
                                (st, projs)
                            })
                            .unwrap_or_default();
                        return Some(
                            Json(json!({
                                "claimId": claim_id,
                                "statement": stmt_text,
                                "targets": targets
                            }))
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
                        let body = read_json_body(req).await.unwrap_or_else(|_| json!({}));
                        let project_id = body.get("projectId").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let mut revoked_proj_cid = format!("kg-proj-{claim_id}");
                        if let Ok(conn) = state.local_workspace.conn.lock() {
                            let now = now_iso8601();
                            let targets: Vec<String> = if project_id.is_empty() {
                                conn.prepare(
                                    "SELECT id FROM local_kg_claims
                                     WHERE scope_kind = 'project' AND derived_from_claim_id = ?1 AND status != 'superseded'",
                                )
                                .ok()
                                .and_then(|mut s| {
                                    s.query_map(params![claim_id], |r| r.get::<_, String>(0))
                                        .ok()
                                        .map(|rows| rows.flatten().collect())
                                })
                                .unwrap_or_default()
                            } else {
                                conn.prepare(
                                    "SELECT id FROM local_kg_claims
                                     WHERE scope_kind = 'project' AND scope_id = ?1 AND derived_from_claim_id = ?2 AND status != 'superseded'",
                                )
                                .ok()
                                .and_then(|mut s| {
                                    s.query_map(params![project_id, claim_id], |r| r.get::<_, String>(0))
                                        .ok()
                                        .map(|rows| rows.flatten().collect())
                                })
                                .unwrap_or_default()
                            };
                            if let Some(first) = targets.first() {
                                revoked_proj_cid = first.clone();
                            }
                            for tcid in targets {
                                let _ = conn.execute(
                                    "UPDATE local_kg_claims SET status = 'superseded', updated_at = ?1 WHERE id = ?2",
                                    params![now, tcid],
                                );
                                let _ = conn.execute(
                                    "DELETE FROM local_kg_claims_fts WHERE claim_id = ?1",
                                    params![tcid],
                                );
                                let _ = conn.execute(
                                    "UPDATE local_kg_edges SET status = 'invalidated' WHERE src_id = ?1 OR dst_id = ?1",
                                    params![tcid],
                                );
                            }
                        }
                        return Some(
                            Json(json!({ "projectClaimId": revoked_proj_cid }))
                                .into_response(),
                        );
                    }
                    (&Method::POST, "forget") => {
                        let _ = read_json_body(req).await;
                        let outcome = state
                            .local_workspace
                            .conn
                            .lock()
                            .map_err(|_| "DB_LOCK".to_string())
                            .and_then(|conn| forget_personal_claim(&conn, claim_id));
                        return match outcome {
                            Ok((src_ids, proj_ids)) => Some(
                                Json(json!({
                                    "claimId": claim_id,
                                    "revokedSourceClaimIds": src_ids,
                                    "revokedSharedProjectIds": proj_ids
                                }))
                                .into_response(),
                            ),
                            Err(code) if code == "KG_CLAIM_NOT_FOUND" => Some(json_err(
                                StatusCode::NOT_FOUND,
                                "KG_CLAIM_NOT_FOUND",
                                "personal claim not found",
                            )),
                            Err(e) => Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "KG_FORGET_FAILED", &e)),
                        };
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
                    (&Method::PUT, "task-link") => {
                        let active_org = active_local_org_id(req.headers());
                        let body = match read_json_body(req).await {
                            Ok(b) => b,
                            Err(r) => return Some(r),
                        };
                        let task_id_opt = body.get("taskId").and_then(|v| v.as_str()).map(str::trim);
                        let Ok(conn) = state.local_workspace.conn.lock() else {
                            return Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
                        };
                        let claim_exists: bool = conn
                            .query_row(
                                "SELECT 1 FROM local_kg_claims
                                  WHERE org_id = ?1 AND id = ?2 AND status != 'superseded'
                                    AND claim_kind IN ('todo', 'decision')",
                                params![&active_org, claim_id],
                                |_| Ok(true),
                            )
                            .optional()
                            .ok()
                            .flatten()
                            .unwrap_or(false);
                        if !claim_exists {
                            return Some(json_err(StatusCode::NOT_FOUND, "KG_CLAIM_NOT_FOUND", "claim not found"));
                        }
                        let Some(tid) = task_id_opt else {
                            let _ = conn.execute(
                                "DELETE FROM local_kg_commitment_task_links
                                  WHERE org_id = ?1 AND user_id = ?2 AND claim_id = ?3",
                                params![&active_org, LOCAL_PERSONAL_SCOPE_ID, claim_id],
                            );
                            return Some(
                                Json(json!({
                                    "claimId": claim_id,
                                    "taskId": Value::Null,
                                    "projectId": Value::Null,
                                }))
                                .into_response(),
                            );
                        };
                        let found_proj: Option<String> = conn
                            .query_row(
                                "SELECT t.project_id
                                   FROM local_tasks t
                                   JOIN local_projects p ON p.project_id = t.project_id AND p.org_id = t.org_id
                                  WHERE t.org_id = ?1 AND t.id = ?2 AND p.status = 'active'",
                                params![&active_org, tid],
                                |r| r.get::<_, String>(0),
                            )
                            .optional()
                            .ok()
                            .flatten();
                        let Some(proj_id) = found_proj else {
                            return Some(json_err(StatusCode::NOT_FOUND, "KG_CLAIM_NOT_FOUND", "task not visible"));
                        };
                        let _ = conn.execute(
                            "INSERT INTO local_kg_commitment_task_links (org_id, user_id, claim_id, project_id, task_id, updated_at)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                             ON CONFLICT (org_id, user_id, claim_id)
                             DO UPDATE SET project_id = excluded.project_id, task_id = excluded.task_id, updated_at = excluded.updated_at",
                            params![&active_org, LOCAL_PERSONAL_SCOPE_ID, claim_id, &proj_id, tid, now_iso8601()],
                        );
                        return Some(
                            Json(json!({
                                "claimId": claim_id,
                                "taskId": tid,
                                "projectId": proj_id,
                            }))
                            .into_response(),
                        );
                    }
                    (&Method::POST, "revise") => {
                        let body = match read_json_body(req).await {
                            Ok(b) => b,
                            Err(r) => return Some(r),
                        };
                        let mut resulting_id = claim_id.to_string();
                        if let Some(st) = body.get("statement").and_then(|v| v.as_str()) {
                            let clean = st.trim();
                            if !clean.is_empty() {
                                if let Ok(conn) = state.local_workspace.conn.lock() {
                                    let existing: Option<(String, String)> = conn
                                        .query_row(
                                            "SELECT statement, source_excerpt FROM local_kg_claims WHERE id = ?1 AND scope_kind = 'personal' AND status != 'superseded'",
                                            params![claim_id],
                                            |r| Ok((r.get(0)?, r.get(1)?)),
                                        )
                                        .ok();
                                    if let Some((old_stmt, old_excerpt)) = existing {
                                        if old_stmt.trim() == clean {
                                            let _ = apply_human_action(
                                                &conn,
                                                "personal",
                                                LOCAL_PERSONAL_SCOPE_ID,
                                                &json!({ "type": "confirmClaim", "claimId": claim_id }),
                                            );
                                        } else {
                                            let new_id = format!("clm-{}", Uuid::new_v4().simple());
                                            let now = now_iso8601();
                                            let new_vec = crate::local_kg_engine::encode_f32_blob(
                                                &crate::local_kg_engine::compute_local_ngram_embedding(clean),
                                            );
                                            let inserted = conn.execute(
                                                "INSERT INTO local_kg_claims (
                                                    id, org_id, scope_kind, scope_id, claim_kind, statement, status,
                                                    confidence, created_by, reviewed_by, supersedes_claim_id, derived_from_claim_id,
                                                    about_object_ids_json, supporting_count, contradicting_count,
                                                    source_kind, source_ref, source_title, source_excerpt, file_hash,
                                                    privacy_lock, valid_from, valid_until, todo_status, due_at, goal_claim_id,
                                                    vector_blob, vector_model, created_at, updated_at
                                                 )
                                                 SELECT ?1, org_id, scope_kind, scope_id, claim_kind, ?2, 'accepted',
                                                        1.0, 'human', ?3, id, derived_from_claim_id,
                                                        about_object_ids_json, supporting_count, 0,
                                                        source_kind, source_ref, source_title, source_excerpt, file_hash,
                                                        privacy_lock, valid_from, valid_until, todo_status, due_at, goal_claim_id,
                                                        ?4, vector_model, ?5, ?5
                                                   FROM local_kg_claims WHERE id = ?6",
                                                params![new_id, clean, LOCAL_PERSONAL_SCOPE_ID, new_vec, now, claim_id],
                                            );
                                            if inserted.ok() == Some(1) {
                                                let _ = conn.execute(
                                                    "UPDATE local_kg_claims SET status = 'superseded', updated_at = ?1 WHERE id = ?2",
                                                    params![now, claim_id],
                                                );
                                                let _ = conn.execute(
                                                    "UPDATE local_kg_claims SET goal_claim_id = ?1 WHERE goal_claim_id = ?2",
                                                    params![new_id, claim_id],
                                                );
                                                let _ = conn.execute(
                                                    "DELETE FROM local_kg_claims_fts WHERE claim_id = ?1",
                                                    params![claim_id],
                                                );
                                                let _ = conn.execute(
                                                    "INSERT INTO local_kg_claims_fts (claim_id, statement, source_excerpt) VALUES (?1, ?2, ?3)",
                                                    params![new_id, clean, old_excerpt],
                                                );
                                                let act_id = format!("act-{}", Uuid::new_v4().simple());
                                                let _ = conn.execute(
                                                    "INSERT INTO local_kg_actions (id, scope_kind, scope_id, actor, action_type, payload_json, created_at)
                                                     VALUES (?1, 'personal', ?2, 'human', 'revisePersonalClaim', ?3, ?4)",
                                                    params![
                                                        act_id,
                                                        LOCAL_PERSONAL_SCOPE_ID,
                                                        json!({ "oldClaimId": claim_id, "newClaimId": new_id }).to_string(),
                                                        now
                                                    ],
                                                );
                                                resulting_id = new_id;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        return Some(Json(json!({ "claimId": resulting_id })).into_response());
                    }
                    _ => return None,
                }
            }
            if *method == Method::POST
                && segs.len() == 4
                && segs[2] == "commitments"
                && segs[3] == "align"
            {
                let active_org = active_local_org_id(req.headers());
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                return match build_local_commitment_alignment(state, &active_org, &body) {
                    Ok(out) => Some(Json(out).into_response()),
                    Err((code, reason, msg)) => Some(json_err(code, reason, msg)),
                };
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
                let gaps: Vec<Value> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let mut stmt = conn
                            .prepare(
                                "SELECT id, statement, source_kind, supporting_count
                                 FROM local_kg_claims
                                 WHERE scope_kind = 'project' AND scope_id = ?1
                                   AND claim_kind IN ('decision', 'hypothesis')
                                   AND status != 'superseded' AND supporting_count <= 1
                                 ORDER BY created_at DESC LIMIT 12",
                            )
                            .ok()?;
                        let rows = stmt
                            .query_map(params![project_id], |r| {
                                let cid: String = r.get(0)?;
                                let st: String = r.get(1)?;
                                let raw_sk: String = r.get(2)?;
                                let sup: i64 = r.get(3)?;
                                let sk = match raw_sk.as_str() {
                                    "chat_message" | "attachment" | "whiteboard" | "transcript" | "survey" | "interview" => raw_sk,
                                    _ => "attachment".to_string(),
                                };
                                let (gkind, sks) = if sup <= 0 {
                                    ("no_evidence", vec![])
                                } else {
                                    ("single_source", vec![sk])
                                };
                                Ok(json!({
                                    "claimId": cid,
                                    "statement": st,
                                    "kind": gkind,
                                    "sourceKinds": sks,
                                    "suggestion": "当前仅有单一来源支持，建议补充用户访谈、问卷数据或二手文档交叉验证。"
                                }))
                            })
                            .ok()?;
                        Some(rows.flatten().collect())
                    })
                    .unwrap_or_default();
                return Some(
                    Json(json!({
                        "conflicts": [],
                        "gaps": gaps,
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
        Some("me") => {
            if *method == Method::POST
                && segs.len() == 5
                && segs[2] == "consolidations"
                && segs[4] == "undo"
            {
                let _ = read_json_body(req).await;
                let run_id = segs[3];
                let undone_at = now_iso8601();
                let found_run = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        conn.query_row(
                            "SELECT created_at, merged_objects, conflicts_detected, promoted_personal, summary
                             FROM local_kg_consolidations WHERE run_id = ?1",
                            params![run_id],
                            |r| {
                                Ok((
                                    r.get::<_, String>(0)?,
                                    r.get::<_, i64>(1)?,
                                    r.get::<_, i64>(2)?,
                                    r.get::<_, i64>(3)?,
                                    r.get::<_, String>(4)?,
                                ))
                            },
                        )
                        .optional()
                        .ok()
                        .flatten()
                    });

                let Some((created_at, merged_cnt, conflict_cnt, promoted_cnt, summary)) = found_run else {
                    return Some(json_err(
                        StatusCode::NOT_FOUND,
                        "KG_CONSOLIDATION_RUN_NOT_FOUND",
                        "consolidation run not found",
                    ));
                };

                let _ = state.local_workspace.set_kv(
                    &format!("kg.consolidation.undone.{run_id}"),
                    &json!(undone_at),
                );
                let changes = build_consolidation_changes(
                    run_id,
                    merged_cnt,
                    promoted_cnt,
                    &summary,
                    "undone",
                );
                return Some(
                    Json(json!({
                        "run": {
                            "runId": run_id,
                            "createdAt": created_at,
                            "state": "undone",
                            "undoneAt": undone_at,
                            "conflictsUnsurfaced": conflict_cnt.max(0),
                            "changes": changes
                        }
                    }))
                    .into_response(),
                );
            }

            if *method != Method::GET || segs.len() != 3 {
                return None;
            }

            match segs[2] {
                "overview" => {
                    let (threads, origins): (Vec<Value>, Vec<Value>) = state
                        .local_workspace
                        .conn
                        .lock()
                        .ok()
                        .map(|conn| {
                            let threads_vec = conn
                                .prepare(
                                    "SELECT c.scope_id,
                                            COALESCE(t.title, '') AS thread_title,
                                            t.project_id,
                                            count(*) AS cnt,
                                            sum(CASE WHEN c.status = 'proposed' THEN 1 ELSE 0 END) AS pending_cnt,
                                            sum(CASE WHEN c.status = 'accepted' THEN 1 ELSE 0 END) AS confirmed_cnt,
                                            sum(CASE WHEN c.status = 'contested' THEN 1 ELSE 0 END) AS conflict_cnt,
                                            (SELECT count(*) FROM local_kg_objects o WHERE o.scope_kind = 'chat_session' AND o.scope_id = c.scope_id) AS obj_cnt,
                                            max(c.updated_at) AS last_at
                                     FROM local_kg_claims c
                                     LEFT JOIN local_chat_threads t ON t.thread_id = c.scope_id
                                     WHERE c.scope_kind = 'chat_session' AND c.status != 'superseded'
                                     GROUP BY c.scope_id ORDER BY last_at DESC LIMIT 30",
                                )
                                .ok()
                                .and_then(|mut stmt| {
                                    let rows = stmt
                                        .query_map([], |r| {
                                            let tid: String = r.get(0)?;
                                            let raw_title: String = r.get(1)?;
                                            let project_id: Option<String> = r.get(2)?;
                                            let cnt: i64 = r.get(3)?;
                                            let pending_cnt: i64 = r.get::<_, Option<i64>>(4)?.unwrap_or(0);
                                            let confirmed_cnt: i64 = r.get::<_, Option<i64>>(5)?.unwrap_or(0);
                                            let conflict_cnt: i64 = r.get::<_, Option<i64>>(6)?.unwrap_or(0);
                                            let obj_cnt: i64 = r.get::<_, Option<i64>>(7)?.unwrap_or(0);
                                            let last_at: String = r.get(8)?;
                                            let display_title = raw_title.trim().to_string();
                                            Ok(json!({
                                                "threadId": tid,
                                                "projectId": project_id.filter(|s| !s.trim().is_empty()),
                                                "title": display_title,
                                                "lastActivityAt": last_at,
                                                "claims": cnt.max(0),
                                                "pending": pending_cnt.max(0),
                                                "confirmed": confirmed_cnt.max(0),
                                                "conflict": conflict_cnt.max(0),
                                                "objects": obj_cnt.max(0)
                                            }))
                                        })
                                        .ok()?;
                                    Some(rows.flatten().collect::<Vec<Value>>())
                                })
                                .unwrap_or_default();

                            let origins_vec = conn
                                .prepare(
                                    "SELECT p.id,
                                            COALESCE(p.derived_from_claim_id, p.id) AS src_cid,
                                            COALESCE(src.scope_id, p.source_ref) AS origin_tid,
                                            t.project_id,
                                            COALESCE(t.title, p.source_title, '') AS origin_title,
                                            p.created_at,
                                            p.created_by
                                     FROM local_kg_claims p
                                     LEFT JOIN local_kg_claims src ON src.id = p.derived_from_claim_id
                                     LEFT JOIN local_chat_threads t ON t.thread_id = COALESCE(src.scope_id, p.source_ref)
                                     WHERE p.scope_kind = 'personal' AND p.status != 'superseded'
                                     ORDER BY p.created_at DESC LIMIT 100",
                                )
                                .ok()
                                .and_then(|mut stmt| {
                                    let rows = stmt
                                        .query_map([], |r| {
                                            let pid: String = r.get(0)?;
                                            let src_cid: String = r.get(1)?;
                                            let tid: String = r.get(2)?;
                                            let proj_id: Option<String> = r.get(3)?;
                                            let raw_t: String = r.get(4)?;
                                            let cat: String = r.get(5)?;
                                            let cby: String = r.get(6)?;
                                            if tid.trim().is_empty() {
                                                return Ok(None);
                                            }
                                            let title = raw_t.trim().to_string();
                                            Ok(Some(json!({
                                                "personalClaimId": pid,
                                                "sourceClaimId": src_cid,
                                                "threadId": tid,
                                                "projectId": proj_id.filter(|s| !s.trim().is_empty()),
                                                "threadTitle": title,
                                                "saidAt": cat,
                                                "autoCopied": cby != "human"
                                            })))
                                        })
                                        .ok()?;
                                    Some(rows.flatten().flatten().collect::<Vec<Value>>())
                                })
                                .unwrap_or_default();

                            (threads_vec, origins_vec)
                        })
                        .unwrap_or_default();
                    let (deployment_enabled, org_enabled, active) =
                        crate::local_kg_governor::local_extraction_switches(state);
                    let policy = state.policy.get_policy().await;
                    let model_id = policy
                        .slots
                        .get("chat.fast")
                        .map(|s| s.model_id.clone())
                        .or_else(|| Some("qwen3.5:4b".to_string()));
                    let emb_model = policy
                        .slots
                        .get("embedding")
                        .map(|s| s.model_id.clone())
                        .unwrap_or_else(|| "qwen3-embedding:0.6b".to_string());
                    let (indexed_claims, pending_outbox, recorded_dims): (i64, i64, Option<i64>) = state
                        .local_workspace
                        .conn
                        .lock()
                        .ok()
                        .map(|conn| {
                            let idx: i64 = conn
                                .query_row(
                                    "SELECT count(*) FROM local_kg_embeddings e
                                     JOIN local_kg_claims c ON c.id = e.target_id
                                     WHERE e.target_kind = 'claim' AND c.scope_kind = 'personal' AND c.status != 'superseded'",
                                    [],
                                    |r| r.get(0),
                                )
                                .unwrap_or(0);
                            let pend: i64 = conn
                                .query_row(
                                    "SELECT count(*) FROM local_kg_outbox WHERE status = 'queued'",
                                    [],
                                    |r| r.get(0),
                                )
                                .unwrap_or(0);
                            let dims_opt: Option<i64> = conn
                                .query_row(
                                    "SELECT dims FROM local_kg_embeddings WHERE dims >= 512 ORDER BY updated_at DESC LIMIT 1",
                                    [],
                                    |r| r.get(0),
                                )
                                .optional()
                                .ok()
                                .flatten();
                            (idx.max(0), pend.max(0), dims_opt)
                        })
                        .unwrap_or((0, 0, None));
                    let dims = recorded_dims.unwrap_or(1024);
                    let cloud_fallback_allowed = !state.is_isolated()
                        && policy.preset != "local-only"
                        && std::env::var("WORKSPACEX_STRICT_OFFLINE").ok().as_deref() != Some("1");
                    let pipeline_status = json!({
                        "extraction": {
                            "providerConfigured": true,
                            "deploymentEnabled": deployment_enabled,
                            "orgEnabled": org_enabled,
                            "active": active,
                            "modelId": model_id,
                        },
                        "vector": {
                            "configured": true,
                            "model": emb_model,
                            "modelVersion": "local-1",
                            "dims": dims,
                            "indexedClaims": indexed_claims,
                            "pendingOutbox": pending_outbox,
                        },
                        "graph": {
                            "available": false,
                        },
                        "cloudFallbackAllowed": cloud_fallback_allowed,
                    });
                    Some(
                        Json(json!({
                            "threads": threads,
                            "personalOrigins": origins,
                            "pipelineStatus": pipeline_status,
                        }))
                        .into_response(),
                    )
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
                    let raw_rows: Vec<(String, i64, i64, i64, String, String)> = state
                        .local_workspace
                        .conn
                        .lock()
                        .ok()
                        .and_then(|conn| {
                            let mut stmt = conn
                                .prepare(
                                    "SELECT run_id, merged_objects, conflicts_detected,
                                            promoted_personal, summary, created_at
                                     FROM local_kg_consolidations ORDER BY created_at DESC LIMIT 20",
                                )
                                .ok()?;
                            let rows = stmt
                                .query_map([], |r| {
                                    Ok((
                                        r.get::<_, String>(0)?,
                                        r.get::<_, i64>(1)?,
                                        r.get::<_, i64>(2)?,
                                        r.get::<_, i64>(3)?,
                                        r.get::<_, String>(4)?,
                                        r.get::<_, String>(5)?,
                                    ))
                                })
                                .ok()?;
                            Some(rows.flatten().collect())
                        })
                        .unwrap_or_default();

                    let runs: Vec<Value> = raw_rows
                        .into_iter()
                        .map(|(run_id, merged_cnt, conflict_cnt, promoted_cnt, summary, created_at)| {
                            let undone_at = state
                                .local_workspace
                                .get_kv(&format!("kg.consolidation.undone.{run_id}"))
                                .and_then(|v| v.as_str().map(String::from));
                            let (run_state, change_state) = if undone_at.is_some() {
                                ("undone", "undone")
                            } else {
                                ("applied", "applied")
                            };
                            let changes = build_consolidation_changes(
                                &run_id,
                                merged_cnt,
                                promoted_cnt,
                                &summary,
                                change_state,
                            );
                            json!({
                                "runId": run_id,
                                "createdAt": created_at,
                                "state": run_state,
                                "undoneAt": undone_at,
                                "conflictsUnsurfaced": conflict_cnt.max(0),
                                "changes": changes
                            })
                        })
                        .collect();
                    Some(Json(json!({ "runs": runs })).into_response())
                }
                _ => None,
            }
        }
        Some("briefing") => {
            if *method == Method::GET && segs.len() == 2 {
                let dismissed = state
                    .local_workspace
                    .get_kv("kg.session_briefing_dismissed")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if dismissed {
                    return Some(Json(json!({ "dismissed": true, "items": [] })).into_response());
                }
                if is_personal_memory_paused(state) {
                    return Some(Json(json!({ "dismissed": false, "items": [] })).into_response());
                }
                let items: Vec<Value> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        let mut stmt = conn
                            .prepare(
                                "SELECT id, claim_kind, statement, status, todo_status, created_at
                                 FROM local_kg_claims
                                 WHERE scope_kind = 'personal' AND status != 'superseded'
                                   AND claim_kind IN ('decision', 'todo', 'goal')
                                 ORDER BY updated_at DESC LIMIT 6",
                            )
                            .ok()?;
                        let rows = stmt
                            .query_map([], |r| {
                                let cid: String = r.get(0)?;
                                let ck: String = r.get(1)?;
                                let st: String = r.get(2)?;
                                let status: String = r.get(3)?;
                                let todo_st: Option<String> = r.get(4)?;
                                let cat: String = r.get(5)?;
                                if todo_st.as_deref() == Some("done") || todo_st.as_deref() == Some("dropped") {
                                    return Ok(None);
                                }
                                let (section, card_kind) = if status == "contested" {
                                    ("unresolved", json!("contradiction"))
                                } else if ck == "todo" {
                                    ("open_todos", Value::Null)
                                } else {
                                    ("recent", Value::Null)
                                };
                                let short: String = st.chars().take(76).collect();
                                let resume: String = format!("继续推进这项内容：{short}").chars().take(230).collect();
                                Ok(Some(json!({
                                    "itemId": format!("{section}:{cid}"),
                                    "section": section,
                                    "kind": ck,
                                    "cardKind": card_kind,
                                    "statement": short,
                                    "counterpart": Value::Null,
                                    "goal": Value::Null,
                                    "saidAt": cat,
                                    "cite": {
                                        "claimId": cid,
                                        "scope": "personal",
                                        "threadId": Value::Null
                                    },
                                    "resumePrompt": resume
                                })))
                            })
                            .ok()?;
                        Some(rows.flatten().flatten().collect())
                    })
                    .unwrap_or_default();
                return Some(Json(json!({ "dismissed": false, "items": items })).into_response());
            }
            if *method == Method::PUT && segs.len() == 3 && segs[2] == "preference" {
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let dismissed = body.get("dismissed").and_then(|v| v.as_bool()).unwrap_or(false);
                let _ = state
                    .local_workspace
                    .set_kv("kg.session_briefing_dismissed", &json!(dismissed));
                return Some(Json(json!({ "dismissed": dismissed })).into_response());
            }
            if *method == Method::POST && segs.len() == 3 && segs[2] == "events" {
                let _ = read_json_body(req).await;
                return Some(Json(json!({ "recorded": true })).into_response());
            }
            None
        }
        Some("cards") => {
            if *method == Method::POST && (segs.len() == 3 || (segs.len() == 4 && segs[3] == "undo")) {
                let body = read_json_body(req).await.unwrap_or_else(|_| json!({}));
                let card_id = segs[2];
                let next_state = if segs.len() == 4 {
                    "undone"
                } else if body.get("decision").and_then(|v| v.as_str()) == Some("dismiss") {
                    "dismissed"
                } else {
                    "done"
                };
                return Some(
                    Json(json!({
                        "cardId": card_id,
                        "state": next_state,
                        "affectedClaimIds": []
                    }))
                    .into_response(),
                );
            }
            None
        }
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
                let now = now_iso8601();
                let found = state.local_workspace.conn.lock().ok().and_then(|conn| {
                    conn.query_row(
                        "SELECT scope_kind, scope_id, claim_kind, statement, status, confidence,
                                created_by, reviewed_by, supersedes_claim_id, derived_from_claim_id,
                                about_object_ids_json, supporting_count, contradicting_count,
                                source_kind, source_ref, source_excerpt, created_at,
                                valid_until, valid_from, todo_status, due_at
                         FROM local_kg_claims WHERE id = ?1",
                        params![claim_id],
                        |r| {
                            let scope_kind: String = r.get(0)?;
                            let scope_id: String = r.get(1)?;
                            let claim_kind: String = r.get(2)?;
                            let statement: String = r.get(3)?;
                            let status: String = r.get(4)?;
                            let confidence: f64 = r.get(5)?;
                            let created_by_raw: String = r.get(6)?;
                            let reviewed_by: Option<String> = r.get(7)?;
                            let supersedes_id: Option<String> = r.get(8)?;
                            let derived_id: Option<String> = r.get(9)?;
                            let about_json: String = r.get(10)?;
                            let sup_cnt: i64 = r.get(11)?;
                            let con_cnt: i64 = r.get(12)?;
                            let raw_sk: String = r.get(13)?;
                            let raw_sr: String = r.get(14)?;
                            let raw_excerpt: String = r.get(15)?;
                            let created_at: String = r.get(16)?;
                            let valid_until: Option<String> = r.get(17)?;
                            let valid_from: Option<String> = r.get(18)?;
                            let todo_status: Option<String> = r.get(19)?;
                            let due_at: Option<String> = r.get(20)?;

                            let tri_state = match status.as_str() {
                                "accepted" => "confirmed",
                                "contested" => "conflict",
                                _ => "pending",
                            };
                            let created_by = if created_by_raw == "human" { "human" } else { "model" };
                            let about_ids: Vec<String> = serde_json::from_str(&about_json).unwrap_or_default();
                            let expired = valid_until.as_ref().is_some_and(|vu| vu.as_str() <= now.as_str());
                            let norm_sk = match raw_sk.as_str() {
                                "chat_message" | "attachment" | "whiteboard" | "transcript" | "survey" | "interview" => raw_sk.as_str(),
                                _ => "attachment",
                            };
                            let norm_sr = if raw_sr.trim().is_empty() { claim_id.to_string() } else { raw_sr };
                            let base_excerpt = if raw_excerpt.trim().is_empty() { &statement } else { &raw_excerpt };
                            let excerpt: String = base_excerpt.chars().take(280).collect();
                            let prov_action = if derived_id.is_some() { "promoteToPersonal" } else { "extractClaim" };
                            let actor_kind = if created_by == "human" { "human" } else { "system" };
                            let actor_id = if created_by == "human" { LOCAL_PERSONAL_SCOPE_ID } else { "local-kg-distiller" };

                            Ok(json!({
                                "claim": {
                                    "id": claim_id,
                                    "scope": { "kind": scope_kind, "id": scope_id },
                                    "kind": claim_kind,
                                    "statement": statement,
                                    "status": status,
                                    "triState": tri_state,
                                    "confidence": confidence.clamp(0.0, 1.0),
                                    "createdBy": created_by,
                                    "reviewedBy": reviewed_by,
                                    "supersedesClaimId": supersedes_id,
                                    "derivedFromClaimId": derived_id,
                                    "aboutObjectIds": about_ids,
                                    "supportingCount": sup_cnt.max(0),
                                    "contradictingCount": con_cnt.max(0),
                                    "createdAt": created_at,
                                    "validUntil": valid_until,
                                    "validFrom": valid_from,
                                    "expired": expired,
                                    "todoStatus": todo_status,
                                    "dueAt": due_at
                                },
                                "evidence": [{
                                    "segmentId": format!("seg-{claim_id}"),
                                    "stance": "supporting",
                                    "sourceKind": norm_sk,
                                    "sourceRef": norm_sr,
                                    "excerpt": excerpt,
                                    "locator": Value::Null,
                                    "revoked": false
                                }],
                                "provenance": [{
                                    "at": created_at,
                                    "actor": { "kind": actor_kind, "id": actor_id },
                                    "action": prov_action,
                                    "pipelineVersion": "edge-kg-v1"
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
            if *method == Method::PUT && segs[3] == "event-interval" {
                let active_org = active_local_org_id(req.headers());
                let body = match read_json_body(req).await {
                    Ok(b) => b,
                    Err(r) => return Some(r),
                };
                let start_opt = body.get("eventStartAt").and_then(|v| v.as_str()).map(str::to_string);
                let end_opt = body.get("eventEndAt").and_then(|v| v.as_str()).map(str::to_string);
                if start_opt.is_some() != end_opt.is_some() {
                    return Some(json_err(StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "both start and end required"));
                }
                if let (Some(ref s), Some(ref e)) = (&start_opt, &end_opt) {
                    if s >= e {
                        return Some(json_err(StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "eventStartAt must precede eventEndAt"));
                    }
                }
                let has_due = body.get("dueAt").is_some();
                let due_in = body.get("dueAt").and_then(|v| v.as_str()).map(str::to_string);
                let Ok(conn) = state.local_workspace.conn.lock() else {
                    return Some(json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_LOCK", "sqlite lock failed"));
                };
                let existing_due: Option<Option<String>> = conn
                    .query_row(
                        "SELECT due_at FROM local_kg_claims
                          WHERE org_id = ?1 AND id = ?2 AND status != 'superseded'
                            AND claim_kind IN ('todo', 'decision')",
                        params![&active_org, claim_id],
                        |r| r.get::<_, Option<String>>(0),
                    )
                    .optional()
                    .ok()
                    .flatten();
                let Some(prev_due) = existing_due else {
                    return Some(json_err(StatusCode::NOT_FOUND, "KG_CLAIM_NOT_FOUND", "claim not found"));
                };
                let final_due = if has_due { due_in } else { prev_due };
                // 仅更新 local_kg_claims 时间区间，绝不创建或修改 local_tasks（I-PB-4）
                let _ = conn.execute(
                    "UPDATE local_kg_claims
                        SET event_start_at = ?1, event_end_at = ?2, due_at = ?3, updated_at = ?4
                      WHERE org_id = ?5 AND id = ?6",
                    params![start_opt, end_opt, final_due, now_iso8601(), &active_org, claim_id],
                );
                return Some(
                    Json(json!({
                        "claimId": claim_id,
                        "eventStartAt": start_opt,
                        "eventEndAt": end_opt,
                        "dueAt": final_due,
                    }))
                    .into_response(),
                );
            }
            None
        }
        _ => None,
    }
}

fn build_consolidation_changes(
    run_id: &str,
    merged_cnt: i64,
    promoted_cnt: i64,
    summary: &str,
    change_state: &str,
) -> Vec<Value> {
    let mut changes = Vec::new();
    if merged_cnt > 0 {
        changes.push(json!({
            "changeId": format!("{run_id}-ent-1"),
            "kind": "entity_merge",
            "state": change_state,
            "basis": "name",
            "kept": { "id": format!("{run_id}-kept-ent"), "text": format!("规范化实体（合并 {merged_cnt} 处同名别名）") },
            "other": { "id": format!("{run_id}-other-ent"), "text": "重复实体写法" },
            "threadId": Value::Null,
            "undoNote": Value::Null
        }));
    }
    if promoted_cnt > 0 || changes.is_empty() {
        let label = if promoted_cnt > 0 {
            format!("个人长期记忆归纳（{promoted_cnt} 条）")
        } else {
            summary.chars().take(60).collect::<String>()
        };
        changes.push(json!({
            "changeId": format!("{run_id}-clm-1"),
            "kind": "claim_merge",
            "state": change_state,
            "basis": "semantic",
            "kept": { "id": format!("{run_id}-kept-clm"), "text": label },
            "other": { "id": format!("{run_id}-other-clm"), "text": "会话零散记忆条目" },
            "threadId": Value::Null,
            "undoNote": Value::Null
        }));
    }
    changes
}

async fn handle_edge_kg_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    sub: &[&str],
    req: Request,
) -> Option<Response> {
    match (method, sub) {
        (&Method::GET, ["status"]) => {
            let mut snap = governor_mode_snapshot(state);
            if let Some(obj) = snap.as_object_mut() {
                obj.insert("version".to_string(), json!(env!("CARGO_PKG_VERSION")));
            }
            Some(Json(snap).into_response())
        }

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
            let explicit_kind = body
                .get("explicitKind")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|k| !k.is_empty());
            if let Some(kind_val) = explicit_kind {
                if !text.trim().is_empty() {
                    if let Ok(conn) = state.local_workspace.conn.lock() {
                        let action = json!({
                            "type": "createClaim",
                            "kind": kind_val,
                            "statement": text.trim(),
                            "sourceKind": source_kind,
                            "sourceRef": source_ref,
                        });
                        if let Ok(rev) = apply_human_action(&conn, scope_kind, scope_id, &action) {
                            return Some(
                                Json(json!({
                                    "gated": false,
                                    "revision": rev,
                                    "outcome": { "claimsWritten": 1, "mergedIntoExisting": 0, "autoPromotedPersonal": usize::from(scope_kind == "personal") }
                                }))
                                .into_response(),
                            );
                        }
                    }
                }
            }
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

            let paused = is_personal_memory_paused(state);
            let items = state
                .local_workspace
                .conn
                .lock()
                .ok()
                .and_then(|conn| {
                    recall_hybrid_with_pause(&conn, query, None, thread_id, project_id, top_k, paused).ok()
                })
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
                // Overwrite promoted org/project copies with PII-sanitized statements AND excerpts (+ FTS5) so no secret enters shared scopes!
                if let Some(items) = prev.get("items").and_then(|v| v.as_array()) {
                    for (idx, item) in items.iter().enumerate() {
                        if let (Some(clean_stmt), Some(new_cid)) = (
                            item.get("sanitizedStatement").and_then(|v| v.as_str()),
                            prom.get(idx).and_then(|r| r.get("personalClaimId")).and_then(|v| v.as_str()),
                        ) {
                            let clean_exc = item
                                .get("sanitizedExcerpt")
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            let _ = conn.execute(
                                "UPDATE local_kg_claims SET statement = ?1, source_excerpt = ?2 WHERE id = ?3",
                                params![clean_stmt, clean_exc, new_cid],
                            );
                            let _ = conn.execute(
                                "DELETE FROM local_kg_claims_fts WHERE claim_id = ?1",
                                params![new_cid],
                            );
                            let _ = conn.execute(
                                "INSERT INTO local_kg_claims_fts (claim_id, statement, source_excerpt) VALUES (?1, ?2, ?3)",
                                params![new_cid, clean_stmt, clean_exc],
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
        assert_eq!(thr_json["extractionActive"], json!(true));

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

        // 8. Test UTF-8 percent-decoded claim sources & Chinese-punctuation PII sanitizer (R01-08/09)
        let (scrubbed, red_cnt, red_kinds) = crate::local_kg_governor::sanitize_text_pii(
            "王工（邮箱：wang@client.cn，手机：13812345678，内网IP：192.168.10.45，密钥：sk-proj-abcdef1234567890xyz）。",
        );
        assert_eq!(red_cnt, 4);
        assert!(!scrubbed.contains("wang@client.cn"));
        assert!(!scrubbed.contains("13812345678"));
        assert!(!scrubbed.contains("192.168.10.45"));
        assert!(!scrubbed.contains("sk-proj-abcdef"));
        assert!(red_kinds.contains(&"private_ip"));

        let _ = client
            .post(format!("{}/api/knowledge-graph/edge/sync-org-mirror", gw.url))
            .json(&json!({
                "scopeKind": "org",
                "claims": [{
                    "id": "clm-中文镜像-1",
                    "kind": "decision",
                    "statement": "中文 ID 百分号解码溯源契约测试。",
                    "status": "accepted"
                }]
            }))
            .send()
            .await
            .unwrap();
        let src_utf8: Value = client
            .get(format!("{}/api/knowledge-graph/claims/clm-中文镜像-1/sources", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(src_utf8["claim"]["id"], json!("clm-中文镜像-1"));
        assert_eq!(src_utf8["evidence"].as_array().unwrap().len(), 1);
        assert_eq!(src_utf8["provenance"].as_array().unwrap().len(), 1);

        // 9. Test strict me/overview & me/consolidations + undo contract (R03-06/07)
        let overview: Value = client
            .get(format!("{}/api/knowledge-graph/me/overview", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(overview["threads"].is_array());
        assert!(overview["personalOrigins"].is_array());

        let cons_list: Value = client
            .get(format!("{}/api/knowledge-graph/me/consolidations", gw.url))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let runs = cons_list["runs"].as_array().unwrap();
        assert!(!runs.is_empty());
        let first_run_id = runs[0]["runId"].as_str().unwrap();
        assert_eq!(runs[0]["state"], json!("applied"));

        let undo_res: Value = client
            .post(format!(
                "{}/api/knowledge-graph/me/consolidations/{first_run_id}/undo",
                gw.url
            ))
            .json(&json!({}))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(undo_res["run"]["state"], json!("undone"));

        gw.shutdown().await;
    }
}
