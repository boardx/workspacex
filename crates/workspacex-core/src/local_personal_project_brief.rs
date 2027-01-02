//! PB16（issue #8976，M2 · P0）—— 本地 SQLite 跨项目目标驱动冲突解释与单项目周会准备预览。

use axum::http::StatusCode;
use rusqlite::params;
use serde_json::{json, Value};

use crate::gateway::GatewayState;
use crate::local_api::{now_iso8601, DEFAULT_LOCAL_ORG_ID};
use crate::local_kg_engine::LOCAL_PERSONAL_SCOPE_ID;

pub(crate) fn active_local_org_id(req_headers: &axum::http::HeaderMap) -> String {
    req_headers
        .get("x-wsx-org-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_LOCAL_ORG_ID)
        .to_string()
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let doy = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn parse_rfc3339_epoch_ms(raw: &str) -> Option<i64> {
    let s = raw.trim();
    if s.len() < 19 {
        return None;
    }
    let year: i64 = s.get(0..4)?.parse().ok()?;
    if s.as_bytes().get(4) != Some(&b'-') || s.as_bytes().get(7) != Some(&b'-') {
        return None;
    }
    let month: i64 = s.get(5..7)?.parse().ok()?;
    let day: i64 = s.get(8..10)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let sep = *s.as_bytes().get(10)?;
    if sep != b'T' && sep != b't' && sep != b' ' {
        return None;
    }
    let hour: i64 = s.get(11..13)?.parse().ok()?;
    let min: i64 = s.get(14..16)?.parse().ok()?;
    let sec: i64 = s.get(17..19)?.parse().ok()?;
    if !(0..=23).contains(&hour) || !(0..=59).contains(&min) || !(0..=60).contains(&sec) {
        return None;
    }

    let mut rest = &s[19..];
    let mut millis: i64 = 0;
    if let Some(after_dot) = rest.strip_prefix('.') {
        let digits_len = after_dot.bytes().take_while(|b| b.is_ascii_digit()).count();
        let frac = &after_dot[..digits_len];
        let mut padded = [b'0'; 3];
        for (i, b) in frac.bytes().take(3).enumerate() {
            padded[i] = b;
        }
        millis = std::str::from_utf8(&padded).ok()?.parse().ok()?;
        rest = &after_dot[digits_len..];
    }

    let offset_secs: i64 = if rest.is_empty() || rest == "Z" || rest == "z" {
        0
    } else if rest.len() == 6
        && (rest.starts_with('+') || rest.starts_with('-'))
        && &rest[3..4] == ":"
    {
        let sign = if rest.starts_with('-') { -1 } else { 1 };
        let oh: i64 = rest[1..3].parse().ok()?;
        let om: i64 = rest[4..6].parse().ok()?;
        sign * (oh * 3600 + om * 60)
    } else {
        return None;
    };

    let days = days_from_civil(year, month, day);
    let local_secs = days * 86_400 + hour * 3600 + min * 60 + sec;
    let utc_secs = local_secs - offset_secs;
    Some(utc_secs * 1000 + millis)
}

fn tz_offset_minutes(tz: &str) -> i64 {
    match tz.trim() {
        "Asia/Shanghai" | "Asia/Hong_Kong" | "Asia/Taipei" | "Asia/Singapore" | "+08:00" => 480,
        "Asia/Tokyo" | "Asia/Seoul" | "+09:00" => 540,
        "UTC" | "Etc/UTC" | "GMT" | "Z" | "+00:00" | "Europe/London" => 0,
        "Europe/Berlin" | "Europe/Paris" => 60,
        "America/New_York" => -300,
        "America/Chicago" => -360,
        "America/Denver" => -420,
        "America/Los_Angeles" => -480,
        _ => 480,
    }
}

fn format_epoch_ms_in_tz(epoch_ms: i64, tz: &str) -> String {
    let off_min = tz_offset_minutes(tz);
    let total_secs = epoch_ms.div_euclid(1000) + off_min * 60;
    let days = total_secs.div_euclid(86_400);
    let rem = total_secs.rem_euclid(86_400);
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;

    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    let sign = if off_min < 0 { '-' } else { '+' };
    let abs_off = off_min.abs();
    format!(
        "{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}{sign}{:02}:{:02}",
        abs_off / 60,
        abs_off % 60
    )
}

fn infer_local_claim_owner<'a>(statement: &str, linked_owner: Option<&'a str>) -> Option<&'a str> {
    if let Some(owner) = linked_owner {
        if !owner.trim().is_empty() {
            return Some(owner);
        }
    }
    let self_markers = [
        "由我主持",
        "由你主持",
        "我主持",
        "我负责",
        "由我负责",
        "我来跟进",
        "我答应",
        "本人主持",
    ];
    if self_markers.iter().any(|kw| statement.contains(kw)) {
        return Some(LOCAL_PERSONAL_SCOPE_ID);
    }
    if statement.contains("同事") {
        return Some("local-colleague-user");
    }
    None
}

fn has_pending_reschedule_marker(statement: &str) -> bool {
    [
        "还没确认能否改期",
        "尚未确认能否改期",
        "待确认改期",
        "询问能否改期",
        "能否推迟",
    ]
    .iter()
    .any(|kw| statement.contains(kw))
}

async fn try_synthesize_brief_with_local_ollama(
    state: &GatewayState,
    purpose: &str,
    payload_json: &Value,
) -> (Option<String>, Option<&'static str>, Option<Value>) {
    let Some(explicit_url) = state
        .config
        .ollama_base_url
        .as_deref()
        .map(str::trim)
        .filter(|u| !u.is_empty())
    else {
        return (None, Some("LOCAL_MODEL_UNAVAILABLE"), None);
    };
    let lower = explicit_url.to_ascii_lowercase();
    if !lower.starts_with("http://127.0.0.1")
        && !lower.starts_with("http://localhost")
        && !lower.starts_with("http://[::1]")
    {
        return (None, Some("LOCAL_MODEL_UNAVAILABLE"), None);
    }
    let base = explicit_url.trim_end_matches('/');
    let sys = if purpose == "project_preview" {
        "你是项目周会纪要预览助手。你只能使用输入 JSON 中属于当前单一目标项目的 sharedProjectItems 与 completedProjectTasks 生成一段简洁中文预览，严禁提及其他项目或个人目标；行动建议必须显式标「（建议）」。只输出 JSON：{\"previewDraftText\":\"...\"}"
    } else {
        "你是本机周会准备助手。你只能根据输入 JSON 中的已核实证据包生成中文建议，严禁编造事实。只输出 JSON：{\"recommendedOption\":\"...\",\"alternativeOption\":\"...\",\"missingConfirmation\":\"...\"}"
    };
    let req_body = json!({
        "model": crate::models::RECOMMENDED_LOCAL_MODEL,
        "stream": false,
        "think": false,
        "format": "json",
        "messages": [
            { "role": "system", "content": sys },
            { "role": "user", "content": format!("已筛选证据包 JSON：\n{}", payload_json) }
        ],
        "options": { "temperature": 0.0, "num_predict": 320 }
    });
    let resp = match state
        .client
        .post(format!("{base}/api/chat"))
        .timeout(std::time::Duration::from_millis(4500))
        .json(&req_body)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        _ => return (None, Some("LOCAL_MODEL_UNAVAILABLE"), None),
    };
    let Ok(val) = resp.json::<Value>().await else {
        return (None, Some("LOCAL_MODEL_UNAVAILABLE"), None);
    };
    let parsed = val
        .get("message")
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .and_then(|txt| serde_json::from_str::<Value>(txt).ok());
    (
        Some(crate::models::RECOMMENDED_LOCAL_MODEL.to_string()),
        None,
        parsed,
    )
}

fn sanitize_overbroad_free_claim(text: &str) -> String {
    text.replace("全天空闲", "在当前可用资料内未发现时段重叠")
        .replace("完全空闲", "在当前可用资料内未发现时段重叠")
        .replace("没有任何其他安排", "在当前可用资料内未发现时段重叠")
}

pub(crate) async fn build_local_personal_project_brief(
    state: &GatewayState,
    org_id: &str,
    body: &Value,
) -> Result<Value, (StatusCode, &'static str, &'static str)> {
    let purpose = body.get("purpose").and_then(|v| v.as_str()).unwrap_or("");
    if purpose != "personal_brief" && purpose != "project_preview" {
        return Err((StatusCode::BAD_REQUEST, "KG_INVALID_REQUEST", "invalid purpose"));
    }
    let Some(selected_arr) = body.get("selectedProjectIds").and_then(|v| v.as_array()) else {
        return Err((
            StatusCode::BAD_REQUEST,
            "KG_INVALID_REQUEST",
            "selectedProjectIds required",
        ));
    };
    if selected_arr.len() > 50 {
        return Err((
            StatusCode::BAD_REQUEST,
            "KG_INVALID_REQUEST",
            "selectedProjectIds exceeds 50",
        ));
    }
    let target_project_id = body
        .get("targetProjectId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let win_start_str = body.get("windowStartAt").and_then(|v| v.as_str()).unwrap_or("");
    let win_end_str = body.get("windowEndAt").and_then(|v| v.as_str()).unwrap_or("");
    let (Some(win_start_ms), Some(win_end_ms)) = (
        parse_rfc3339_epoch_ms(win_start_str),
        parse_rfc3339_epoch_ms(win_end_str),
    ) else {
        return Err((
            StatusCode::BAD_REQUEST,
            "KG_INVALID_REQUEST",
            "invalid windowStartAt/windowEndAt",
        ));
    };
    let timezone = body
        .get("timezone")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Asia/Shanghai");
    let max_per_call = body
        .get("maxProjectsPerCall")
        .and_then(|v| v.as_u64())
        .unwrap_or(10)
        .clamp(1, 50) as usize;

    let mut distinct_selected: Vec<String> = Vec::new();
    let mut seen_sel = std::collections::HashSet::new();
    for v in selected_arr {
        if let Some(s) = v.as_str().map(str::trim).filter(|x| !x.is_empty()) {
            if seen_sel.insert(s.to_string()) {
                distinct_selected.push(s.to_string());
            }
        }
    }

    let effective_requested: Vec<String> = if purpose == "project_preview" {
        let Some(ref tgt) = target_project_id else {
            return Err((
                StatusCode::BAD_REQUEST,
                "KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT",
                "targetProjectId required for project_preview",
            ));
        };
        if distinct_selected.len() > 1
            || (distinct_selected.len() == 1 && &distinct_selected[0] != tgt)
        {
            return Err((
                StatusCode::BAD_REQUEST,
                "KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT",
                "project_preview requires single targetProjectId",
            ));
        }
        vec![tgt.clone()]
    } else {
        distinct_selected
    };

    let memory_paused = state
        .local_workspace
        .get_kv("kg.personal_memory_paused")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    struct LocalGoal {
        id: String,
        kind: String,
        statement: String,
        status: String,
        source_ref: String,
        excerpt: String,
    }
    struct LocalTask {
        id: String,
        project_id: String,
        title: String,
        status: String,
        owner_user_id: Option<String>,
    }
    struct LocalClaim {
        id: String,
        kind: String,
        statement: String,
        status: String,
        due_at: Option<String>,
        event_start_at: Option<String>,
        event_end_at: Option<String>,
        contradicting_count: i64,
        source_ref: String,
        excerpt: String,
        linked_task_id: Option<String>,
        owner_user_id: Option<String>,
    }

    let (covered_projects, unprocessed_ids, excluded_scopes, goals, project_slices) = {
        let Ok(conn) = state.local_workspace.conn.lock() else {
            return Err((
                StatusCode::INTERNAL_SERVER_ERROR,
                "DB_LOCK",
                "sqlite lock failed",
            ));
        };

        let mut proj_map: std::collections::HashMap<String, (String, String, String)> =
            std::collections::HashMap::new();
        if let Ok(mut stmt) = conn.prepare(
            "SELECT project_id, name, status, allowed_sources_json FROM local_projects WHERE org_id = ?1",
        ) {
            if let Ok(rows) = stmt.query_map(params![org_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            }) {
                for (pid, name, st, allowed) in rows.flatten() {
                    proj_map.insert(pid, (name, st, allowed));
                }
            }
        }

        let mut eligible: Vec<(String, String)> = Vec::new();
        let mut excluded: Vec<Value> = Vec::new();
        for pid in effective_requested {
            let Some((pname, st, allowed_raw)) = proj_map.get(&pid) else {
                continue;
            };
            if st != "active" {
                excluded.push(json!({ "scopeLabel": pname, "reason": "PROJECT_ARCHIVED" }));
                continue;
            }
            let allowed: Vec<String> = serde_json::from_str(allowed_raw).unwrap_or_default();
            if !allowed.iter().any(|x| x == "chat") {
                excluded.push(json!({ "scopeLabel": pname, "reason": "AI_SOURCE_DISABLED" }));
                continue;
            }
            eligible.push((pid, pname.clone()));
        }

        let budget = if purpose == "project_preview" {
            1
        } else {
            max_per_call
        };
        let covered: Vec<(String, String)> = eligible.iter().take(budget).cloned().collect();
        let unprocessed: Vec<String> = eligible.into_iter().skip(budget).map(|(id, _)| id).collect();

        let mut loaded_goals: Vec<LocalGoal> = Vec::new();
        if purpose == "personal_brief" {
            if memory_paused {
                excluded.push(json!({ "scopeLabel": "我的长期记忆", "reason": "MEMORY_PAUSED" }));
            } else if let Ok(mut gstmt) = conn.prepare(
                "SELECT id, claim_kind, statement, status, source_ref, source_excerpt
                   FROM local_kg_claims
                  WHERE org_id = ?1 AND scope_kind = 'personal' AND scope_id = ?2
                    AND status != 'superseded' AND claim_kind IN ('goal', 'preference')
                  ORDER BY (status = 'accepted') DESC, created_at DESC",
            ) {
                if let Ok(grows) = gstmt.query_map(params![org_id, LOCAL_PERSONAL_SCOPE_ID], |r| {
                    Ok(LocalGoal {
                        id: r.get(0)?,
                        kind: r.get(1)?,
                        statement: r.get(2)?,
                        status: r.get(3)?,
                        source_ref: r.get(4)?,
                        excerpt: r.get(5)?,
                    })
                }) {
                    loaded_goals.extend(grows.flatten());
                }
            }
        }

        let mut links_by_claim: std::collections::HashMap<String, String> =
            std::collections::HashMap::new();
        if let Ok(mut lstmt) = conn.prepare(
            "SELECT claim_id, task_id FROM local_kg_commitment_task_links WHERE org_id = ?1 AND user_id = ?2",
        ) {
            if let Ok(lrows) = lstmt.query_map(params![org_id, LOCAL_PERSONAL_SCOPE_ID], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            }) {
                for (cid, tid) in lrows.flatten() {
                    links_by_claim.insert(cid, tid);
                }
            }
        }

        let mut slices: Vec<(String, String, Vec<LocalTask>, Vec<LocalClaim>)> = Vec::new();
        for (pid, pname) in &covered {
            let mut tasks: Vec<LocalTask> = Vec::new();
            let mut task_owner_map: std::collections::HashMap<String, Option<String>> =
                std::collections::HashMap::new();
            if let Ok(mut tstmt) = conn.prepare(
                "SELECT id, project_id, title, status, owner_user_id
                   FROM local_tasks WHERE org_id = ?1 AND project_id = ?2 ORDER BY created_at ASC",
            ) {
                if let Ok(trows) = tstmt.query_map(params![org_id, pid], |r| {
                    Ok(LocalTask {
                        id: r.get(0)?,
                        project_id: r.get(1)?,
                        title: r.get(2)?,
                        status: r.get(3)?,
                        owner_user_id: r.get(4)?,
                    })
                }) {
                    for t in trows.flatten() {
                        task_owner_map.insert(t.id.clone(), t.owner_user_id.clone());
                        tasks.push(t);
                    }
                }
            }

            let mut claims: Vec<LocalClaim> = Vec::new();
            if let Ok(mut cstmt) = conn.prepare(
                "SELECT id, claim_kind, statement, status, due_at, event_start_at, event_end_at,
                        contradicting_count, source_ref, source_excerpt
                   FROM local_kg_claims
                  WHERE org_id = ?1 AND status != 'superseded'
                    AND COALESCE(todo_status, 'open') != 'dropped'
                    AND claim_kind IN ('decision', 'todo')
                    AND ((scope_kind = 'project' AND scope_id = ?2)
                      OR (scope_kind = 'chat_session' AND scope_id IN (
                          SELECT thread_id FROM local_chat_threads WHERE project_id = ?2
                      )))
                  ORDER BY created_at ASC",
            ) {
                if let Ok(crows) = cstmt.query_map(params![org_id, pid], |r| {
                    let cid: String = r.get(0)?;
                    let stmt_txt: String = r.get(2)?;
                    let linked_tid = links_by_claim.get(&cid).cloned();
                    let linked_owner_ref = linked_tid
                        .as_ref()
                        .and_then(|tid| task_owner_map.get(tid))
                        .and_then(|o| o.as_deref());
                    let inferred_owner =
                        infer_local_claim_owner(&stmt_txt, linked_owner_ref).map(str::to_string);
                    Ok(LocalClaim {
                        id: cid,
                        kind: r.get(1)?,
                        statement: stmt_txt,
                        status: r.get(3)?,
                        due_at: r.get(4)?,
                        event_start_at: r.get(5)?,
                        event_end_at: r.get(6)?,
                        contradicting_count: r.get(7)?,
                        source_ref: r.get(8)?,
                        excerpt: r.get(9)?,
                        linked_task_id: linked_tid,
                        owner_user_id: inferred_owner,
                    })
                }) {
                    claims.extend(crows.flatten());
                }
            }

            slices.push((pid.clone(), pname.clone(), tasks, claims));
        }

        (covered, unprocessed, excluded, loaded_goals, slices)
    };

    let mut citations: Vec<Value> = Vec::new();
    let mut goal_refs: Vec<(String, String, String)> = Vec::new();
    for (idx, g) in goals.iter().enumerate() {
        let Some(tri) = crate::local_kg_engine::claim_tri_state(&g.status) else {
            continue;
        };
        let ref_code = format!("P{}", idx + 1);
        let anchor = if g.source_ref.trim().is_empty() {
            Value::Null
        } else {
            let ex = if g.excerpt.trim().is_empty() {
                &g.statement
            } else {
                &g.excerpt
            };
            json!({
                "segmentId": g.source_ref,
                "stance": "supporting",
                "sourceKind": "chat_message",
                "sourceRef": g.source_ref,
                "excerpt": ex.chars().take(280).collect::<String>(),
                "locator": Value::Null,
                "revoked": false,
            })
        };
        citations.push(json!({
            "refCode": ref_code,
            "kind": "claim",
            "id": g.id,
            "projectId": Value::Null,
            "projectName": Value::Null,
            "statement": g.statement,
            "triState": tri,
            "claimKind": g.kind,
            "anchor": anchor,
        }));
        goal_refs.push((ref_code, g.statement.clone(), g.status.clone()));
    }

    let mut completed_tasks: Vec<Value> = Vec::new();
    let mut done_task_ids: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut t_idx = 1usize;

    struct IndexedLocalClaim {
        ref_code: String,
        project_name: String,
        statement: String,
        kind: String,
        due_at: Option<String>,
        event_start_at: Option<String>,
        event_end_at: Option<String>,
        owner_user_id: Option<String>,
        pending_reschedule: bool,
        has_contradiction: bool,
    }
    let mut indexed_claims: Vec<IndexedLocalClaim> = Vec::new();
    let letters = b"ABCDEFGHJKLMNPQRSTUVWXYZ";

    for (p_idx, (pid, pname, tasks, claims)) in project_slices.into_iter().enumerate() {
        for t in tasks {
            let ref_code = format!("T{t_idx}");
            t_idx += 1;
            citations.push(json!({
                "refCode": ref_code,
                "kind": "board_task",
                "id": t.id,
                "projectId": pid,
                "projectName": pname,
                "statement": format!("{}（状态：{}）", t.title, t.status),
                "triState": Value::Null,
                "claimKind": Value::Null,
                "anchor": Value::Null,
            }));
            if t.status == "done" {
                done_task_ids.insert(t.id.clone());
                completed_tasks.push(json!({
                    "refCode": ref_code,
                    "taskId": t.id,
                    "projectId": t.project_id,
                    "title": t.title,
                }));
            }
        }

        let prefix = if p_idx < letters.len() {
            (letters[p_idx] as char).to_string()
        } else {
            format!("P{}_", p_idx + 1)
        };
        let mut c_idx = 1usize;
        for c in claims {
            let Some(tri) = crate::local_kg_engine::claim_tri_state(&c.status) else {
                continue;
            };
            if c.linked_task_id
                .as_ref()
                .is_some_and(|tid| done_task_ids.contains(tid))
            {
                continue;
            }
            let in_win = match (
                c.event_start_at.as_deref().and_then(parse_rfc3339_epoch_ms),
                c.event_end_at.as_deref().and_then(parse_rfc3339_epoch_ms),
                c.due_at.as_deref().and_then(parse_rfc3339_epoch_ms),
            ) {
                (Some(s), Some(e), _) => s.max(win_start_ms) < e.min(win_end_ms),
                (None, _, Some(d)) => d >= win_start_ms && d <= win_end_ms,
                _ => true,
            };
            if !in_win {
                continue;
            }
            let ref_code = format!("{prefix}{c_idx}");
            c_idx += 1;
            let anchor = if c.source_ref.trim().is_empty() {
                Value::Null
            } else {
                let ex = if c.excerpt.trim().is_empty() {
                    &c.statement
                } else {
                    &c.excerpt
                };
                json!({
                    "segmentId": c.source_ref,
                    "stance": "supporting",
                    "sourceKind": "chat_message",
                    "sourceRef": c.source_ref,
                    "excerpt": ex.chars().take(280).collect::<String>(),
                    "locator": Value::Null,
                    "revoked": false,
                })
            };
            citations.push(json!({
                "refCode": ref_code,
                "kind": "claim",
                "id": c.id,
                "projectId": pid,
                "projectName": pname,
                "statement": c.statement,
                "triState": tri,
                "claimKind": c.kind,
                "anchor": anchor,
            }));
            indexed_claims.push(IndexedLocalClaim {
                ref_code,
                project_name: pname.clone(),
                pending_reschedule: has_pending_reschedule_marker(&c.statement),
                has_contradiction: c.status == "contested" || c.contradicting_count > 0,
                statement: c.statement,
                kind: c.kind,
                due_at: c.due_at,
                event_start_at: c.event_start_at,
                event_end_at: c.event_end_at,
                owner_user_id: c.owner_user_id,
            });
        }
    }

    let mut unverified_items: Vec<Value> = Vec::new();
    let mut self_intervals: Vec<(&IndexedLocalClaim, i64, i64)> = Vec::new();
    for item in &indexed_claims {
        let parsed_interval = match (
            item.event_start_at.as_deref().and_then(parse_rfc3339_epoch_ms),
            item.event_end_at.as_deref().and_then(parse_rfc3339_epoch_ms),
        ) {
            (Some(s), Some(e)) if s < e => Some((s, e)),
            _ => None,
        };
        if parsed_interval.is_none() && item.due_at.is_some() {
            unverified_items.push(json!({
                "refCode": item.ref_code,
                "reason": "DATE_ONLY_NO_INTERVAL",
                "promptToVerify": format!("项目「{}」事项（{}）仅有截止时间、缺少具体起止时段，请核实当天实际占用时间。", item.project_name, item.ref_code),
            }));
        }
        if item.owner_user_id.is_none() {
            unverified_items.push(json!({
                "refCode": item.ref_code,
                "reason": "OWNER_UNSPECIFIED",
                "promptToVerify": format!("项目「{}」事项（{}）尚未指明具体负责人，请确认是否由你本人主持或执行。", item.project_name, item.ref_code),
            }));
        }
        if item.pending_reschedule {
            unverified_items.push(json!({
                "refCode": item.ref_code,
                "reason": "RESCHEDULE_PENDING_CONFIRMATION",
                "promptToVerify": format!("项目「{}」事项（{}）存在待对方确认的改期意向，请跟进确认结果。", item.project_name, item.ref_code),
            }));
        }
        if item.has_contradiction {
            unverified_items.push(json!({
                "refCode": item.ref_code,
                "reason": "CONTRADICTING_EVIDENCE",
                "promptToVerify": format!("项目「{}」事项（{}）存在相反或未决争议证据，请打开原文核对。", item.project_name, item.ref_code),
            }));
        }
        if let Some((s, e)) = parsed_interval {
            if item.owner_user_id.as_deref() == Some(LOCAL_PERSONAL_SCOPE_ID) {
                self_intervals.push((item, s, e));
            }
        }
    }

    let mut raw_overlaps: Vec<(&IndexedLocalClaim, &IndexedLocalClaim, i64, i64, i64)> = Vec::new();
    for i in 0..self_intervals.len() {
        for j in (i + 1)..self_intervals.len() {
            let (a, sa, ea) = self_intervals[i];
            let (b, sb, eb) = self_intervals[j];
            let max_s = sa.max(sb);
            let min_e = ea.min(eb);
            if max_s < min_e {
                let mins = ((min_e - max_s) + 30_000).div_euclid(60_000).max(1);
                raw_overlaps.push((a, b, max_s, min_e, mins));
            }
        }
    }

    let model_pack = if purpose == "project_preview" {
        json!({
            "purpose": "project_preview",
            "targetProjectName": covered_projects.first().map(|(_, n)| n.as_str()).unwrap_or(""),
            "sharedProjectItems": indexed_claims.iter().map(|c| json!({
                "refCode": c.ref_code,
                "kind": c.kind,
                "statement": c.statement,
                "eventStartAt": c.event_start_at,
                "eventEndAt": c.event_end_at,
                "dueAt": c.due_at,
            })).collect::<Vec<_>>(),
            "completedProjectTasks": completed_tasks,
        })
    } else {
        json!({
            "purpose": "personal_brief",
            "confirmedPersonalGoals": goal_refs.iter().map(|(r, st, _)| json!({ "refCode": r, "statement": st })).collect::<Vec<_>>(),
            "verifiedOverlaps": raw_overlaps.iter().map(|(a, b, _, _, mins)| json!({
                "overlapMinutes": mins,
                "left": { "refCode": a.ref_code, "projectName": a.project_name, "statement": a.statement },
                "right": { "refCode": b.ref_code, "projectName": b.project_name, "statement": b.statement },
            })).collect::<Vec<_>>(),
            "unverifiedItems": unverified_items,
            "completedTasks": completed_tasks,
        })
    };

    let (model_id, degraded_reason, model_json) = if covered_projects.is_empty() {
        (None, None, None)
    } else {
        try_synthesize_brief_with_local_ollama(state, purpose, &model_pack).await
    };

    let primary_goal_ref = goal_refs
        .iter()
        .find(|(_, _, st)| st == "accepted")
        .or_else(|| goal_refs.first())
        .map(|(r, _, _)| r.clone());

    let model_rec = model_json
        .as_ref()
        .and_then(|v| v.get("recommendedOption"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let model_alt = model_json
        .as_ref()
        .and_then(|v| v.get("alternativeOption"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let model_missing = model_json
        .as_ref()
        .and_then(|v| v.get("missingConfirmation"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut time_conflicts: Vec<Value> = Vec::new();
    if purpose == "personal_brief" {
        for (a, b, max_s, min_e, mins) in &raw_overlaps {
            let def_rec = if let Some(ref gref) = primary_goal_ref {
                format!(
                    "依据你已确认的目标（{}），建议优先保留「{}」（{}），与「{}」协商改期（{}）。",
                    gref, a.project_name, a.ref_code, b.project_name, b.ref_code
                )
            } else {
                format!(
                    "建议保留「{}」安排（{}），协调「{}」（{}）调整时段。",
                    a.project_name, a.ref_code, b.project_name, b.ref_code
                )
            };
            let def_alt = format!(
                "备选方案：请「{}」项目其他同事代为主持或参加该重叠时段（{}）。",
                b.project_name, b.ref_code
            );
            let def_missing = format!(
                "尚未确认「{}」相关方是否同意改期，或是否已落实代主持人。",
                b.project_name
            );
            time_conflicts.push(json!({
                "overlapStartAt": format_epoch_ms_in_tz(*max_s, timezone),
                "overlapEndAt": format_epoch_ms_in_tz(*min_e, timezone),
                "overlapMinutes": mins,
                "ownerUserId": LOCAL_PERSONAL_SCOPE_ID,
                "leftRefCode": a.ref_code,
                "rightRefCode": b.ref_code,
                "goalRefCode": primary_goal_ref,
                "recommendedOption": sanitize_overbroad_free_claim(model_rec.unwrap_or(&def_rec)),
                "alternativeOption": sanitize_overbroad_free_claim(model_alt.unwrap_or(&def_alt)),
                "missingConfirmation": sanitize_overbroad_free_claim(model_missing.unwrap_or(&def_missing)),
            }));
        }
    }

    let mut top_actions: Vec<Value> = Vec::new();
    for c in &time_conflicts {
        if top_actions.len() >= 3 {
            break;
        }
        let mut refs = vec![
            c["leftRefCode"].as_str().unwrap_or("").to_string(),
            c["rightRefCode"].as_str().unwrap_or("").to_string(),
        ];
        if let Some(g) = c["goalRefCode"].as_str() {
            refs.push(g.to_string());
        }
        let s_hm = c["overlapStartAt"]
            .as_str()
            .and_then(|x| x.get(11..16))
            .unwrap_or("");
        let e_hm = c["overlapEndAt"]
            .as_str()
            .and_then(|x| x.get(11..16))
            .unwrap_or("");
        top_actions.push(json!({
            "rank": top_actions.len() + 1,
            "category": "verified_conflict",
            "summary": format!(
                "时段重叠 {} 分钟（{}–{}）：{} {}（待确认：{}）",
                c["overlapMinutes"].as_i64().unwrap_or(0),
                s_hm,
                e_hm,
                c["recommendedOption"].as_str().unwrap_or(""),
                c["alternativeOption"].as_str().unwrap_or(""),
                c["missingConfirmation"].as_str().unwrap_or(""),
            ),
            "isSuggestion": true,
            "citationRefCodes": refs,
        }));
    }
    for item in &indexed_claims {
        if top_actions.len() >= 3 {
            break;
        }
        let in_conflict = time_conflicts.iter().any(|c| {
            c["leftRefCode"].as_str() == Some(&item.ref_code)
                || c["rightRefCode"].as_str() == Some(&item.ref_code)
        });
        if in_conflict {
            continue;
        }
        top_actions.push(json!({
            "rank": top_actions.len() + 1,
            "category": "due_commitment",
            "summary": format!("「{}」有效事项：{}", item.project_name, item.statement),
            "isSuggestion": false,
            "citationRefCodes": [item.ref_code],
        }));
    }
    for uv in &unverified_items {
        if top_actions.len() >= 3 {
            break;
        }
        top_actions.push(json!({
            "rank": top_actions.len() + 1,
            "category": "needs_verification",
            "summary": uv["promptToVerify"].as_str().unwrap_or(""),
            "isSuggestion": true,
            "citationRefCodes": [uv["refCode"].as_str().unwrap_or("")],
        }));
    }

    let preview_draft = if purpose == "project_preview" {
        let from_model = model_json
            .as_ref()
            .and_then(|v| v.get("previewDraftText"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(d) = from_model {
            let clean = sanitize_overbroad_free_claim(d);
            if clean.contains("建议") {
                Some(clean)
            } else {
                Some(format!("{clean}（建议会上确认责任人与下一步记录方式）"))
            }
        } else {
            let mut parts: Vec<String> = indexed_claims
                .iter()
                .map(|c| format!("{}（[{}]）", c.statement, c.ref_code))
                .collect();
            for t in &completed_tasks {
                parts.push(format!(
                    "「{}」已完成（[{}]）",
                    t["title"].as_str().unwrap_or(""),
                    t["refCode"].as_str().unwrap_or("")
                ));
            }
            let base = if parts.is_empty() {
                format!(
                    "项目「{}」当前时间窗内暂无已登记的有效纪要或已完成清单",
                    covered_projects.first().map(|(_, n)| n.as_str()).unwrap_or("")
                )
            } else {
                parts.join("；")
            };
            Some(format!(
                "{base}。建议会上确认关键事项记录人与未决行动项（建议）。"
            ))
        }
    } else {
        None
    };

    let mut omissions: Vec<Value> = Vec::new();
    if !unprocessed_ids.is_empty() {
        omissions.push(json!({
            "ref": format!("unprocessed:{}", unprocessed_ids.len()),
            "reason": "budget",
            "compliance": false,
            "explain": format!("还有 {} 个已选授权项目超出单次预算未纳入比较，不能视为没有其他冲突。", unprocessed_ids.len()),
        }));
    }

    let availability_notice = if time_conflicts.is_empty() {
        "在当前可用资料内未发现时段重叠（仅反映本次已授权纳入的项目与有效证据，不代表其他时段或未纳入项目空闲）。"
    } else {
        "已在当前授权纳入的可用资料内识别出上述时段重叠，请结合原文核实。"
    };

    Ok(json!({
        "purpose": purpose,
        "targetProjectId": if purpose == "project_preview" { json!(target_project_id) } else { Value::Null },
        "dataAsOf": now_iso8601(),
        "inferenceLocation": {
            "mode": "local",
            "modelId": model_id,
            "degradedReason": degraded_reason,
        },
        "coveredProjectIds": covered_projects.into_iter().map(|(id, _)| id).collect::<Vec<_>>(),
        "unprocessedProjectIds": unprocessed_ids,
        "excludedScopes": excluded_scopes,
        "degradedChannels": [],
        "omissions": omissions,
        "topActions": top_actions,
        "timeConflicts": time_conflicts,
        "unverifiedItems": unverified_items,
        "completedTasks": completed_tasks,
        "previewDraftText": preview_draft,
        "citations": citations,
        "revocationRecomputed": false,
        "availabilityNotice": availability_notice,
    }))
}
