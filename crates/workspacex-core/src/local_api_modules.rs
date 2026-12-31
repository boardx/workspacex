//! Extended Local Desktop Backend modules (D05-D10) for WorkspaceX Core.
//!
//! Provides SQLite-backed no-login endpoints for Digital Interviews, Surveys,
//! Personal Realtime Recording, Whiteboards & Canvas Templates, Chat Thread
//! Persistence & Plan Control, and Home/Tasks/Inbox/Feedback surfaces.

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::gateway::GatewayState;
use crate::local_api::{
    format_digital_expert_catalog_row, invoke_local_llm, json_err, now_iso8601, read_json_body,
    DEFAULT_LOCAL_ORG_ID, OFFICIAL_EXPERTS,
};

#[path = "local_chat_threads.rs"]
pub(crate) mod local_chat_threads;
#[path = "local_api_kg.rs"]
mod local_api_kg;
#[path = "local_api_attachments.rs"]
pub(crate) mod local_api_attachments;

/// Initializes all SQLite tables required by extended local API modules.
pub(crate) fn init_module_tables(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS local_quick_interviews (interview_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, updated_at TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_surveys (survey_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, source_md TEXT NOT NULL, updated_at TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_survey_templates (template_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, updated_at TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_realtime_transcriptions (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, updated_at TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_whiteboards (board_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, updated_at TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_whiteboard_tags (tag_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, updated_at TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_chat_threads (thread_id TEXT PRIMARY KEY, project_id TEXT, title TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, visibility_scope TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, owner_id TEXT NOT NULL DEFAULT 'guest-local');
         CREATE TABLE IF NOT EXISTS local_chat_messages (message_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, record_json TEXT NOT NULL, created_at TEXT NOT NULL);
         CREATE INDEX IF NOT EXISTS local_chat_messages_thread ON local_chat_messages(thread_id);
         CREATE TABLE IF NOT EXISTS local_feedback_items (feedback_id TEXT PRIMARY KEY, status TEXT NOT NULL, record_json TEXT NOT NULL, updated_at TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_feedback_drafts (draft_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, updated_at TEXT NOT NULL);",
    )
    .map_err(|e| format!("init local_api_modules schema failed: {e}"))?;
    let _ = conn.execute(
        "ALTER TABLE local_chat_threads ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'guest-local'",
        [],
    );
    // Existing empty conversations are intentional. Only new upload reservations
    // have this flag and the id must stay readable by the upload and send routes.
    let has_draft_flag: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('local_chat_threads') WHERE name='attachment_draft')",
        [],
        |row| row.get(0),
    ).map_err(|e| format!("inspect local chat columns: {e}"))?;
    if !has_draft_flag {
        conn.execute(
            "ALTER TABLE local_chat_threads ADD COLUMN attachment_draft INTEGER NOT NULL DEFAULT 0",
            [],
        ).map_err(|e| format!("migrate local chat reservations: {e}"))?;
    }
    local_api_attachments::init_attachment_table(conn)?;

    // Seed built-in survey templates when empty.
    let now = now_iso8601();
    let seed_templates = [
        (
            "stpl-product-nps",
            "产品满意度与 NPS 调研",
            "评估用户推荐意愿、核心痛点与高频使用场景",
            "# 产品满意度调研\n\n## Q1 [single] 您向同事推荐本产品的意愿是？\n- 非常愿意 (9-10)\n- 比较愿意 (7-8)\n- 一般或不太愿意 (0-6)\n\n## Q2 [text] 您最希望改进的功能是什么？\n",
        ),
        (
            "stpl-user-onboarding",
            "新用户上手体验问卷",
            "收集首次使用桌面端与本地模型配置过程中的阻力反馈",
            "# 新用户上手体验问卷\n\n## Q1 [single] 您首次完成核心任务的耗时？\n- 5 分钟以内\n- 5-15 分钟\n- 超过 15 分钟\n\n## Q2 [text] 哪一步最容易卡住？\n",
        ),
    ];
    for (tid, title, desc, md) in seed_templates {
        let rec = json!({
            "templateId": tid, "id": tid, "title": title, "description": desc,
            "kind": "builtin", "sourceMarkdown": md, "version": 1,
            "createdAt": now, "updatedAt": now
        });
        let _ = conn.execute("INSERT OR IGNORE INTO local_survey_templates VALUES (?1, ?2, ?3)", params![tid, rec.to_string(), now]);
    }
    Ok(())
}

/// Dispatches requests for D05-D10 modules. Returns `None` if no route matches.
pub(crate) async fn try_handle_module_request(
    state: &Arc<GatewayState>,
    method: &Method,
    path: &str,
    segs: &[&str],
    query: &HashMap<String, String>,
    locale: &str,
    req: Request,
) -> Option<Response> {
    if segs.first() == Some(&"interviews") && segs.get(1) == Some(&"digital") {
        return handle_digital_interview_routes(state, method, segs, locale, req).await;
    }
    if segs.first() == Some(&"surveys") {
        return handle_survey_routes(state, method, segs, query, req).await;
    }
    if segs.first() == Some(&"recording") && segs.get(1) == Some(&"realtime-asr") {
        return handle_realtime_recording_routes(state, method, segs, query, req).await;
    }
    if segs.first() == Some(&"whiteboards")
        || segs.first() == Some(&"whiteboard-tags")
        || (segs.first() == Some(&"canvas") && segs.get(1) == Some(&"templates"))
    {
        return handle_whiteboard_and_canvas_routes(state, method, segs, query, locale, req).await;
    }
    if segs.first() == Some(&"chat")
        || segs.first() == Some(&"agent-artifacts")
        || segs.first() == Some(&"plan-control")
    {
        return handle_chat_and_plan_routes(state, method, path, segs, query, locale, req).await;
    }
    if matches!(
        segs.first().copied(),
        Some(
            "tasks"
                | "home"
                | "inbox"
                | "feedback"
                | "organizations"
                | "workflow-instances"
                | "workflows"
                | "messaging"
                | "mcp"
                | "recordings"
        )
    ) {
        return handle_home_inbox_feedback_routes(state, method, path, segs, query, locale, req)
            .await;
    }
    if segs.first() == Some(&"knowledge-graph")
        || (segs.first() == Some(&"platform") && segs.get(1) == Some(&"knowledge-graph"))
    {
        return local_api_kg::handle_knowledge_graph_routes(state, method, segs, req).await;
    }
    None
}

// ── D05: Digital Interview Progression ────────────────────────────────────────

fn query_json_list(state: &GatewayState, sql: &str) -> Vec<Value> {
    let mut items = Vec::new();
    if let Ok(conn) = state.local_workspace.conn.lock() {
        if let Ok(mut stmt) = conn.prepare(sql) {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for raw in rows.flatten() {
                    if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                        items.push(v);
                    }
                }
            }
        }
    }
    items
}

fn load_digital_interview(
    state: &GatewayState,
    interview_id: &str,
) -> Option<(String, Value, Value)> {
    let conn = state.local_workspace.conn.lock().ok()?;
    let (status, hist_raw, wf_raw): (String, String, String) = conn
        .query_row(
            "SELECT status, history_json, workflow_json FROM local_digital_interviews WHERE interview_id = ?1 AND archived = 0",
            params![interview_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .ok()??;
    Some((
        status,
        serde_json::from_str(&hist_raw).ok()?,
        serde_json::from_str(&wf_raw).ok()?,
    ))
}

fn save_digital_interview(
    state: &GatewayState,
    interview_id: &str,
    status: &str,
    history: &Value,
    workflow: &Value,
) {
    let now = now_iso8601();
    if let Ok(conn) = state.local_workspace.conn.lock() {
        let _ = conn.execute("UPDATE local_digital_interviews SET status = ?1, history_json = ?2, workflow_json = ?3, updated_at = ?4 WHERE interview_id = ?5", params![
                status,
                serde_json::to_string(history).unwrap_or_else(|_| "{}".to_string()),
                serde_json::to_string(workflow).unwrap_or_else(|_| "{}".to_string()),
                now,
                interview_id
            ]);
    }
}

async fn handle_digital_interview_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    segs: &[&str],
    locale: &str,
    req: Request,
) -> Option<Response> {
    // POST /interviews/digital/quick
    if *method == Method::POST && segs.len() == 3 && segs[2] == "quick" {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
        let topic = body
            .get("topic")
            .or_else(|| body.get("question"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("快速专家访谈");
        let expert_id = body
            .get("expertId")
            .and_then(|v| v.as_str())
            .unwrap_or(OFFICIAL_EXPERTS[0].agent_id);
        let expert = OFFICIAL_EXPERTS
            .iter()
            .find(|e| e.agent_id == expert_id)
            .unwrap_or(&OFFICIAL_EXPERTS[0]);
        let reply = invoke_local_llm(
            state,
            &format!("You are {} ({}). Answer concisely.", expert.name_en, expert.duty_en),
            topic,
        )
        .await
        .map(|(t, _, _)| t)
        .unwrap_or_else(|| {
            if locale == "en" {
                format!(
                    "[Local Quick Interview · {}] Key observations on '{}': verify user workflows first, separate assumptions from observed facts, and define measurable acceptance criteria.",
                    expert.name_en, topic
                )
            } else {
                format!(
                    "【本地快速访谈 · {}】针对「{}」的核心观点：建议先明确高频用户场景与可核验指标，区分事实证据与主观假设。",
                    expert.name_zh, topic
                )
            }
        });
        let now = now_iso8601();
        let quick_id = format!("qitv-{}", Uuid::new_v4().simple());
        let record = json!({
            "interviewId": quick_id,
            "kind": "quick",
            "status": "active",
            "topic": topic,
            "expert": format_digital_expert_catalog_row(expert, locale),
            "messages": [
                { "id": format!("qmsg-u-{}", Uuid::new_v4().simple()), "role": "user", "text": topic, "createdAt": now },
                { "id": format!("qmsg-a-{}", Uuid::new_v4().simple()), "role": "assistant", "text": reply, "createdAt": now }
            ],
            "createdAt": now,
            "updatedAt": now
        });
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let _ = conn.execute("INSERT INTO local_quick_interviews VALUES (?1, ?2, ?3)", params![quick_id, record.to_string(), now]);
        }
        return Some((StatusCode::CREATED, Json(record)).into_response());
    }

    // GET /interviews/digital/quick/:id
    if *method == Method::GET && segs.len() == 4 && segs[2] == "quick" {
        let quick_id = segs[3];
        return Some(
            match state.local_workspace.query_json_one("SELECT record_json FROM local_quick_interviews WHERE interview_id = ?1", quick_id) {
                Some(rec) => Json(rec).into_response(),
                None => json_err(StatusCode::NOT_FOUND, "NO_INTERVIEW_ACCESS", "quick interview not found"),
            },
        );
    }

    // Routes operating on a specific batch interview: /interviews/digital/:id/...
    if segs.len() < 3 || matches!(segs[2], "experts" | "quick" | "expert-library") {
        return None;
    }
    let interview_id = segs[2];

    // PATCH /interviews/digital/:id or PATCH /interviews/digital/:id/metadata
    if *method == Method::PATCH && (segs.len() == 3 || (segs.len() == 4 && segs[3] == "metadata")) {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
        let Some((status, mut history, mut workflow)) = load_digital_interview(state, interview_id) else {
            return Some(json_err(StatusCode::NOT_FOUND, "NO_INTERVIEW_ACCESS", "interview not found"));
        };
        if let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
            history["name"] = json!(name);
            workflow["name"] = json!(name);
        }
        if let Some(tags) = body.get("tags").filter(|v| v.is_array()) {
            history["tags"] = tags.clone();
            workflow["tags"] = tags.clone();
        }
        if let Some(topic) = body.get("topic").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
            history["topic"] = json!(topic);
            workflow["topic"] = json!(topic);
        }
        let next_ver = workflow.get("version").and_then(|v| v.as_u64()).unwrap_or(1) + 1;
        workflow["version"] = json!(next_ver);
        history["updatedAt"] = json!(now_iso8601());
        save_digital_interview(state, interview_id, &status, &history, &workflow);
        return Some(Json(workflow).into_response());
    }

    if *method != Method::POST || segs.len() < 5 {
        return None;
    }

    let Some((mut status, mut history, mut workflow)) = load_digital_interview(state, interview_id) else {
        return Some(json_err(StatusCode::NOT_FOUND, "NO_INTERVIEW_ACCESS", "interview not found"));
    };
    let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
    let now = now_iso8601();
    let next_ver = workflow.get("version").and_then(|v| v.as_u64()).unwrap_or(1) + 1;

    match (segs[3], segs[4], segs.get(5).copied()) {
        ("topic", "confirm", None) => {
            let topic = body
                .get("topic")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("本地专家访谈主题");
            workflow["topic"] = json!(topic);
            workflow["topicVersionId"] = json!(format!("tver-{next_ver}"));
            workflow["currentStep"] = json!("experts");
            workflow["status"] = json!("active");
            workflow["version"] = json!(next_ver);
            workflow["revisionId"] = json!(format!("rev-{interview_id}-{next_ver}"));
            history["topic"] = json!(topic);
            history["status"] = json!("active");
            history["primaryAction"] = json!("confirm_experts");
            history["updatedAt"] = json!(now);
            status = "active".to_string();
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(workflow).into_response())
        }
        ("brief", "confirm", None) => {
            let brief = body.get("researchBrief").cloned().unwrap_or(body);
            workflow["researchBrief"] = brief;
            workflow["currentStep"] = json!("experts");
            workflow["status"] = json!("active");
            workflow["version"] = json!(next_ver);
            history["status"] = json!("active");
            history["updatedAt"] = json!(now);
            status = "active".to_string();
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(workflow).into_response())
        }
        ("quality", "preview", None) => {
            let quality = json!({
                "previewStatus": "ready",
                "briefIssues": [],
                "expertCoverage": [{ "dimension": "domain_diversity", "status": "covered" }],
                "questionFindings": [],
                "readiness": { "verdict": "ready", "score": 88, "blockingIssues": [] },
                "readinessDecision": workflow["quality"]["readinessDecision"].clone(),
                "evidenceCoverage": [{ "mode": "simulated", "note": "Local digital expert preview" }]
            });
            workflow["quality"] = quality;
            workflow["version"] = json!(next_ver);
            history["updatedAt"] = json!(now);
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(workflow).into_response())
        }
        ("experts", "confirm", None) => {
            let ids: Vec<String> = body
                .get("expertIds")
                .or_else(|| body.get("selectedExpertIds"))
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                .filter(|v: &Vec<String>| !v.is_empty())
                .unwrap_or_else(|| vec![OFFICIAL_EXPERTS[0].agent_id.to_string()]);
            workflow["selectedExpertIds"] = json!(ids);
            workflow["expertSnapshotVersionId"] = json!(format!("ever-{next_ver}"));
            workflow["currentStep"] = json!("questions");
            workflow["status"] = json!("active");
            workflow["version"] = json!(next_ver);
            history["expertCount"] = json!(ids.len());
            history["status"] = json!("active");
            history["primaryAction"] = json!("confirm_questions");
            history["updatedAt"] = json!(now);
            status = "active".to_string();
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(workflow).into_response())
        }
        ("questions", "confirm", None) => {
            let topic = workflow.get("topic").and_then(|v| v.as_str()).unwrap_or("核心课题");
            let questions: Vec<Value> = body
                .get("questions")
                .and_then(|v| v.as_array())
                .cloned()
                .filter(|a| !a.is_empty())
                .unwrap_or_else(|| {
                    vec![
                        json!({ "id": "q-1", "text": format!("围绕「{topic}」，当前最关键的现实约束是什么？") }),
                        json!({ "id": "q-2", "text": format!("推进「{topic}」时，哪类反例最值得提前验证？") }),
                    ]
                });
            workflow["questions"] = json!(questions);
            workflow["questionVersionId"] = json!(format!("qver-{next_ver}"));
            workflow["currentStep"] = json!("report");
            workflow["version"] = json!(next_ver);
            history["primaryAction"] = json!("generate_report");
            history["updatedAt"] = json!(now);
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(workflow).into_response())
        }
        ("readiness", "decide", None) => {
            let decision = body.get("decision").and_then(|v| v.as_str()).unwrap_or("proceed");
            workflow["quality"]["readinessDecision"] = json!({
                "decision": decision,
                "decidedAt": now,
                "note": body.get("note").and_then(|v| v.as_str()).unwrap_or("")
            });
            workflow["version"] = json!(next_ver);
            history["updatedAt"] = json!(now);
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(workflow).into_response())
        }
        ("report", "review", None) => {
            workflow["reportReview"] = json!({
                "status": body.get("status").and_then(|v| v.as_str()).unwrap_or("reviewed"),
                "notes": body.get("notes").and_then(|v| v.as_str()).unwrap_or(""),
                "reviewedAt": now
            });
            workflow["version"] = json!(next_ver);
            history["updatedAt"] = json!(now);
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(workflow).into_response())
        }
        ("report", "generate", None) | ("report", "generate", Some("stream")) => {
            let is_stream = segs.get(5) == Some(&"stream");
            let topic = workflow.get("topic").and_then(|v| v.as_str()).unwrap_or("数字专家访谈").to_string();
            let selected_ids: Vec<String> = workflow
                .get("selectedExpertIds")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                .filter(|v: &Vec<String>| !v.is_empty())
                .unwrap_or_else(|| vec![OFFICIAL_EXPERTS[0].agent_id.to_string()]);
            let llm_summary = invoke_local_llm(
                state,
                "You are a digital interview synthesizer. Produce a concise executive summary.",
                &format!("Topic: {topic}; Experts: {}", selected_ids.join(", ")),
            )
            .await
            .map(|(t, _, _)| t)
            .unwrap_or_else(|| {
                format!(
                    "围绕「{topic}」已完成 {} 位数字专家访谈综合：核心共识指向先建立可验证闭环、保留反面证据并在本机沉淀可复用资产。",
                    selected_ids.len()
                )
            });
            let report_id = format!("drep-{}", Uuid::new_v4().simple());
            let expert_runs: Vec<Value> = selected_ids
                .iter()
                .map(|eid| {
                    json!({
                        "expertId": eid,
                        "status": "completed",
                        "summary": format!("专家 {eid} 已完成对「{topic}」的结构化访谈回复。"),
                        "completedAt": now
                    })
                })
                .collect();
            let report = json!({
                "reportId": report_id,
                "title": format!("{topic} — 数字专家访谈报告"),
                "summary": llm_summary,
                "findings": [
                    { "id": "f-1", "title": "核心共识", "detail": llm_summary }
                ],
                "generatedAt": now
            });
            workflow["reportId"] = json!(report_id);
            workflow["report"] = report;
            workflow["expertRuns"] = json!(expert_runs);
            workflow["reportGeneration"] = json!({ "status": "completed", "completedAt": now });
            workflow["currentStep"] = json!("report");
            workflow["status"] = json!("completed");
            workflow["version"] = json!(next_ver);
            history["status"] = json!("completed");
            history["expertCount"] = json!(selected_ids.len());
            history["completedExpertCount"] = json!(selected_ids.len());
            history["primaryAction"] = json!("view_report");
            history["updatedAt"] = json!(now);
            status = "completed".to_string();
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            if !is_stream {
                return Some(Json(workflow).into_response());
            }
            let sse = format!(
                "data: {}\n\ndata: {}\n\n",
                json!({ "type": "progress", "interviewId": interview_id, "step": "synthesizing", "completed": selected_ids.len(), "total": selected_ids.len() }),
                json!({ "type": "result", "workflow": workflow })
            );
            Some(
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "text/event-stream; charset=utf-8")
                    .header(header::CACHE_CONTROL, "no-cache")
                    .body(Body::from(sse))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
            )
        }
        ("skill", "messages", None) => {
            let text = body
                .get("message")
                .or_else(|| body.get("text"))
                .and_then(|v| v.as_str())
                .unwrap_or("请协助优化当前访谈提纲")
                .trim()
                .to_string();
            let reply = invoke_local_llm(
                state,
                "You are an interview design assistant. Give concise actionable advice.",
                &text,
            )
            .await
            .map(|(t, _, _)| t)
            .unwrap_or_else(|| format!("已收到您的访谈协作建议「{text}」，可继续确认当前步骤。"));
            if let Some(msgs) = workflow.get_mut("skillMessages").and_then(|v| v.as_array_mut()) {
                msgs.push(json!({ "id": format!("sm-u-{}", Uuid::new_v4().simple()), "role": "user", "text": text, "createdAt": now }));
                msgs.push(json!({ "id": format!("sm-a-{}", Uuid::new_v4().simple()), "role": "assistant", "text": reply, "createdAt": now }));
            }
            workflow["version"] = json!(next_ver);
            history["updatedAt"] = json!(now);
            save_digital_interview(state, interview_id, &status, &history, &workflow);
            Some(Json(json!({ "assistantMessage": reply, "workflow": workflow })).into_response())
        }
        _ => None,
    }
}

// ── D06: Survey CRUD & Templates ────────────────────────────────────────────

async fn handle_survey_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    segs: &[&str],
    _query: &HashMap<String, String>,
    req: Request,
) -> Option<Response> {
    // GET/POST /surveys/templates
    if segs.len() == 2 && segs[1] == "templates" {
        if *method == Method::GET {
            let items = query_json_list(state, "SELECT record_json FROM local_survey_templates ORDER BY updated_at DESC");
            return Some(Json(json!({ "items": items })).into_response());
        }
        if *method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
            let title = body.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("自定义问卷模板");
            let desc = body.get("description").and_then(|v| v.as_str()).unwrap_or("");
            let md = body.get("sourceMarkdown").and_then(|v| v.as_str()).unwrap_or("# 新问卷模板\n");
            let now = now_iso8601();
            let tid = format!("stpl-{}", Uuid::new_v4().simple());
            let rec = json!({
                "templateId": tid, "id": tid, "title": title, "description": desc,
                "kind": "custom", "sourceMarkdown": md, "version": 1,
                "createdAt": now, "updatedAt": now
            });
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("INSERT INTO local_survey_templates VALUES (?1, ?2, ?3)", params![tid, rec.to_string(), now]);
            }
            return Some((StatusCode::CREATED, Json(rec)).into_response());
        }
    }

    // GET/POST /surveys
    if segs.len() == 1 {
        if *method == Method::GET {
            let items = query_json_list(state, "SELECT record_json FROM local_surveys ORDER BY updated_at DESC");
            return Some(Json(json!({ "items": items })).into_response());
        }
        if *method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
            let title = body.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("未命名本地问卷");
            let description = body.get("description").and_then(|v| v.as_str()).unwrap_or("");
            let questions = body.get("questions").cloned().unwrap_or_else(|| json!([]));
            let source_md = body.get("sourceMarkdown").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let now = now_iso8601();
            let sid = format!("srv-{}", Uuid::new_v4().simple());
            let rec = json!({
                "id": sid, "surveyId": sid, "title": title, "description": description,
                "status": "draft", "version": 1, "questions": questions,
                "responseCount": 0, "shareToken": null, "publishedAt": null,
                "closedAt": null, "createdAt": now, "updatedAt": now
            });
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("INSERT INTO local_surveys VALUES (?1, ?2, ?3, ?4)", params![sid, rec.to_string(), source_md, now]);
            }
            return Some((StatusCode::CREATED, Json(rec)).into_response());
        }
    }

    if segs.len() < 2 || segs[1] == "templates" {
        return None;
    }
    let survey_id = segs[1];

    // GET/PUT/DELETE /surveys/:id
    if segs.len() == 2 {
        if *method == Method::GET {
            return Some(
                match state.local_workspace.query_json_one("SELECT record_json FROM local_surveys WHERE survey_id = ?1", survey_id) {
                    Some(rec) => Json(rec).into_response(),
                    None => json_err(StatusCode::NOT_FOUND, "SURVEY_NOT_FOUND", "survey not found"),
                },
            );
        }
        if *method == Method::PUT {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
            let Some(mut rec) = state.local_workspace.query_json_one("SELECT record_json FROM local_surveys WHERE survey_id = ?1", survey_id) else {
                return Some(json_err(StatusCode::NOT_FOUND, "SURVEY_NOT_FOUND", "survey not found"));
            };
            if let Some(t) = body.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                rec["title"] = json!(t);
            }
            if let Some(d) = body.get("description").and_then(|v| v.as_str()) {
                rec["description"] = json!(d);
            }
            if let Some(q) = body.get("questions").filter(|v| v.is_array()) {
                rec["questions"] = q.clone();
            }
            let next_ver = rec.get("version").and_then(|v| v.as_u64()).unwrap_or(1) + 1;
            let now = now_iso8601();
            rec["version"] = json!(next_ver);
            rec["updatedAt"] = json!(now);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_surveys SET record_json = ?1, updated_at = ?2 WHERE survey_id = ?3", params![rec.to_string(), now, survey_id]);
            }
            return Some(Json(rec).into_response());
        }
        if *method == Method::DELETE {
            let existed = state
                .local_workspace
                .query_json_one("SELECT record_json FROM local_surveys WHERE survey_id = ?1", survey_id)
                .is_some();
            if !existed {
                return Some(json_err(StatusCode::NOT_FOUND, "SURVEY_NOT_FOUND", "survey not found"));
            }
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("DELETE FROM local_surveys WHERE survey_id = ?1", params![survey_id]);
            }
            return Some(Json(json!({ "id": survey_id, "deleted": true })).into_response());
        }
    }

    // Sub-routes: /surveys/:id/{source,prepare,publish,withdraw,close}
    if segs.len() == 3 {
        if segs[2] == "source" {
            if *method == Method::GET {
                let md: Option<String> = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|c| {
                        c.query_row("SELECT source_md FROM local_surveys WHERE survey_id = ?1", params![survey_id], |r| r.get(0))
                            .optional()
                            .ok()
                            .flatten()
                    });
                return Some(match md {
                    Some(source) => Json(json!({ "surveyId": survey_id, "source": source })).into_response(),
                    None => json_err(StatusCode::NOT_FOUND, "SURVEY_NOT_FOUND", "survey not found"),
                });
            }
            if *method == Method::PUT {
                let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
                let Some(mut rec) = state.local_workspace.query_json_one("SELECT record_json FROM local_surveys WHERE survey_id = ?1", survey_id) else {
                    return Some(json_err(StatusCode::NOT_FOUND, "SURVEY_NOT_FOUND", "survey not found"));
                };
                let source = body
                    .get("source")
                    .or_else(|| body.get("sourceMarkdown"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let next_ver = rec.get("version").and_then(|v| v.as_u64()).unwrap_or(1) + 1;
                let now = now_iso8601();
                rec["version"] = json!(next_ver);
                rec["updatedAt"] = json!(now);
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("UPDATE local_surveys SET record_json = ?1, source_md = ?2, updated_at = ?3 WHERE survey_id = ?4", params![rec.to_string(), source, now, survey_id]);
                }
                return Some(Json(json!({ "survey": rec, "source": source, "version": next_ver })).into_response());
            }
        }
        if *method == Method::POST && matches!(segs[2], "prepare" | "publish" | "withdraw" | "close") {
            let _ = read_json_body(req).await;
            let Some(mut rec) = state.local_workspace.query_json_one("SELECT record_json FROM local_surveys WHERE survey_id = ?1", survey_id) else {
                return Some(json_err(StatusCode::NOT_FOUND, "SURVEY_NOT_FOUND", "survey not found"));
            };
            let now = now_iso8601();
            let next_ver = rec.get("version").and_then(|v| v.as_u64()).unwrap_or(1) + 1;
            match segs[2] {
                "prepare" => {
                    rec["status"] = json!("prepared");
                }
                "publish" => {
                    rec["status"] = json!("published");
                    rec["publishedAt"] = json!(now);
                    if rec.get("shareToken").is_none_or(|v| v.is_null()) {
                        rec["shareToken"] = json!(format!("tok-{}", &Uuid::new_v4().simple().to_string()[..12]));
                    }
                }
                "withdraw" => {
                    rec["status"] = json!("draft");
                }
                "close" => {
                    rec["status"] = json!("closed");
                    rec["closedAt"] = json!(now);
                }
                _ => {}
            }
            rec["version"] = json!(next_ver);
            rec["updatedAt"] = json!(now);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_surveys SET record_json = ?1, updated_at = ?2 WHERE survey_id = ?3", params![rec.to_string(), now, survey_id]);
            }
            return Some(Json(rec).into_response());
        }
    }

    None
}

// ── D07: Personal Realtime Recording ────────────────────────────────────────

fn transcription_summary(rec: &Value) -> Value {
    json!({
        "sessionId": rec.get("sessionId").cloned().unwrap_or(json!("")),
        "name": rec.get("name").cloned().unwrap_or(json!("本地录音")),
        "tags": rec.get("tags").cloned().unwrap_or_else(|| json!([])),
        "status": rec.get("status").cloned().unwrap_or(json!("idle")),
        "durationMs": rec.get("durationMs").cloned().unwrap_or(json!(0)),
        "createdAt": rec.get("createdAt").cloned().unwrap_or_else(|| json!(now_iso8601())),
        "updatedAt": rec.get("updatedAt").cloned().unwrap_or_else(|| json!(now_iso8601()))
    })
}

async fn handle_realtime_recording_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    segs: &[&str],
    query: &HashMap<String, String>,
    req: Request,
) -> Option<Response> {
    // GET /recording/realtime-asr/tags
    if *method == Method::GET && segs.len() == 3 && segs[2] == "tags" {
        let mut tag_set = BTreeSet::new();
        for v in query_json_list(state, "SELECT record_json FROM local_realtime_transcriptions") {
            if let Some(arr) = v.get("tags").and_then(|t| t.as_array()) {
                for tag in arr.iter().filter_map(|x| x.as_str()) {
                    tag_set.insert(tag.to_string());
                }
            }
        }
        return Some(Json(json!({ "tags": tag_set.into_iter().collect::<Vec<_>>() })).into_response());
    }

    if segs.get(2) != Some(&"sessions") {
        return None;
    }

    // GET/POST /recording/realtime-asr/sessions
    if segs.len() == 3 {
        if *method == Method::GET {
            let q_f = query.get("query").map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
            let tag_f = query.get("tag").map(|s| s.trim()).filter(|s| !s.is_empty());
            let order = if query.get("sort").map(String::as_str) == Some("oldest") { "ASC" } else { "DESC" };
            let sql = format!("SELECT record_json FROM local_realtime_transcriptions ORDER BY updated_at {order}");
            let items: Vec<Value> = query_json_list(state, &sql)
                .into_iter()
                .filter(|v| q_f.as_ref().map_or(true, |q| v.get("name").and_then(|n| n.as_str()).unwrap_or("").to_lowercase().contains(q)))
                .filter(|v| tag_f.map_or(true, |tf| v.get("tags").and_then(|t| t.as_array()).is_some_and(|arr| arr.iter().any(|x| x.as_str() == Some(tf)))))
                .map(|v| transcription_summary(&v))
                .collect();
            return Some(Json(json!({ "items": items, "nextCursor": null })).into_response());
        }
        if *method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
            let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                return Some(json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", "name is required"));
            };
            let tags: Vec<String> = body
                .get("tags")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
                .unwrap_or_default();
            let now = now_iso8601();
            let sid = format!("rec-{}", Uuid::new_v4().simple());
            let rec = json!({
                "sessionId": sid, "name": name, "tags": tags, "status": "idle",
                "durationMs": 0, "content": "", "createdAt": now, "updatedAt": now
            });
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("INSERT INTO local_realtime_transcriptions VALUES (?1, ?2, ?3)", params![sid, rec.to_string(), now]);
            }
            return Some((StatusCode::CREATED, Json(transcription_summary(&rec))).into_response());
        }
    }

    if segs.len() < 4 {
        return None;
    }
    let session_id = segs[3];

    // GET/PATCH/DELETE /recording/realtime-asr/sessions/:id
    if segs.len() == 4 {
        if *method == Method::GET {
            return Some(
                match state.local_workspace.query_json_one("SELECT record_json FROM local_realtime_transcriptions WHERE session_id = ?1", session_id) {
                    Some(rec) => Json(rec).into_response(),
                    None => json_err(StatusCode::NOT_FOUND, "TRANSCRIPTION_NOT_FOUND", "session not found"),
                },
            );
        }
        if *method == Method::PATCH {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
            let Some(mut rec) = state.local_workspace.query_json_one("SELECT record_json FROM local_realtime_transcriptions WHERE session_id = ?1", session_id) else {
                return Some(json_err(StatusCode::NOT_FOUND, "TRANSCRIPTION_NOT_FOUND", "session not found"));
            };
            if let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                rec["name"] = json!(name);
            }
            if let Some(tags) = body.get("tags").filter(|v| v.is_array()) {
                rec["tags"] = tags.clone();
            }
            let now = now_iso8601();
            rec["updatedAt"] = json!(now);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_realtime_transcriptions SET record_json = ?1, updated_at = ?2 WHERE session_id = ?3", params![rec.to_string(), now, session_id]);
            }
            return Some(Json(transcription_summary(&rec)).into_response());
        }
        if *method == Method::DELETE {
            let existed = state
                .local_workspace
                .query_json_one("SELECT record_json FROM local_realtime_transcriptions WHERE session_id = ?1", session_id)
                .is_some();
            if !existed {
                return Some(json_err(StatusCode::NOT_FOUND, "TRANSCRIPTION_NOT_FOUND", "session not found"));
            }
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("DELETE FROM local_realtime_transcriptions WHERE session_id = ?1", params![session_id]);
            }
            return Some(Json(json!({ "deleted": true })).into_response());
        }
    }

    // PATCH /recording/realtime-asr/sessions/:id/content
    if *method == Method::PATCH && segs.len() == 5 && segs[4] == "content" {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
        let Some(mut rec) = state.local_workspace.query_json_one("SELECT record_json FROM local_realtime_transcriptions WHERE session_id = ?1", session_id) else {
            return Some(json_err(StatusCode::NOT_FOUND, "TRANSCRIPTION_NOT_FOUND", "session not found"));
        };
        if let Some(content) = body.get("content").and_then(|v| v.as_str()) {
            rec["content"] = json!(content);
        }
        let now = now_iso8601();
        rec["updatedAt"] = json!(now);
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let _ = conn.execute("UPDATE local_realtime_transcriptions SET record_json = ?1, updated_at = ?2 WHERE session_id = ?3", params![rec.to_string(), now, session_id]);
        }
        return Some(Json(rec).into_response());
    }

    // Tickets are served by the dedicated desktop route for both local and cloud IDs.
    if *method == Method::POST && segs.len() == 5 && segs[4] == "stop" {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
        let capture_id = match body.get("captureId") {
            None => None,
            Some(Value::String(id)) if !id.is_empty() => Some(id.as_str()),
            _ => return Some(json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", "invalid captureId")),
        };
        return Some(match crate::gateway::realtime_asr::stop_local_recording(state, session_id, capture_id) {
            Ok(Some(rec)) => Json(transcription_summary(&rec)).into_response(),
            Ok(None) => json_err(StatusCode::NOT_FOUND, "TRANSCRIPTION_NOT_FOUND", "session not found"),
            Err(_) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "TRANSCRIPTION_STOP_FAILED", "local recording stop failed"),
        });
    }

    None
}

// ── D08: Whiteboard CRUD, Tags & Canvas Templates ───────────────────────────

async fn handle_whiteboard_and_canvas_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    segs: &[&str],
    query: &HashMap<String, String>,
    locale: &str,
    req: Request,
) -> Option<Response> {
    // GET /canvas/templates
    if *method == Method::GET && segs == ["canvas", "templates"] {
        let en = locale == "en";
        let now = state.started_at_iso.clone();
        let make_tpl = |key: &str, name_zh: &str, name_en: &str, underlying: &str, prompt: &str| {
            json!({
                "key": key,
                "displayName": if en { name_en } else { name_zh },
                "version": 1,
                "status": "published",
                "builtin": true,
                "visibility": "org-wide",
                "underlyingType": underlying,
                "sections": [
                    { "id": "s1", "title": if en { "Context" } else { "背景与目标" }, "x": 0, "y": 0, "w": 6, "h": 4 },
                    { "id": "s2", "title": if en { "Key Insights" } else { "核心洞察" }, "x": 6, "y": 0, "w": 6, "h": 4 }
                ],
                "usageCount": 0,
                "tags": ["builtin"],
                "title": if en { name_en } else { name_zh },
                "footer": "",
                "promptText": prompt,
                "recommendAfter": [],
                "size": "A1",
                "gridCols": 12,
                "gridRows": 8,
                "platform": true,
                "layoutSource": "builtin",
                "createdAt": now,
                "updatedAt": now
            })
        };
        let templates = vec![
            make_tpl("journey-map", "用户旅程图", "User Journey Map", "flowchart", "绘制端到端用户旅程图"),
            make_tpl("swot-matrix", "SWOT 战略矩阵", "SWOT Strategy Matrix", "quadrant", "梳理优势、劣势、机会与威胁"),
            make_tpl("milestone-roadmap", "30-60-90 天路线图", "30-60-90 Day Roadmap", "flowchart", "拆解分阶段里程碑"),
        ];
        return Some(Json(json!({ "templates": templates })).into_response());
    }

    // /whiteboard-tags and /whiteboard-tags/:id
    if segs.first() == Some(&"whiteboard-tags") {
        if segs.len() == 1 {
            if *method == Method::GET {
                let items = query_json_list(state, "SELECT record_json FROM local_whiteboard_tags ORDER BY updated_at DESC");
                return Some(Json(json!({ "items": items })).into_response());
            }
            if *method == Method::POST {
                let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
                let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                    return Some(json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", "name is required"));
                };
                let now = now_iso8601();
                let id = Uuid::new_v4().to_string();
                let tag = json!({
                    "id": id, "name": name, "revision": 1, "createdBy": "local-guest-user",
                    "createdAt": now, "updatedAt": now
                });
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("INSERT INTO local_whiteboard_tags VALUES (?1, ?2, ?3)", params![id, tag.to_string(), now]);
                }
                return Some((StatusCode::CREATED, Json(tag)).into_response());
            }
        }
        if segs.len() == 2 {
            let tag_id = segs[1];
            if *method == Method::PATCH {
                let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
                let Some(mut tag) = state.local_workspace.query_json_one("SELECT record_json FROM local_whiteboard_tags WHERE tag_id = ?1", tag_id) else {
                    return Some(json_err(StatusCode::NOT_FOUND, "TAG_NOT_FOUND", "tag not found"));
                };
                if let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                    tag["name"] = json!(name);
                }
                let next_rev = tag.get("revision").and_then(|v| v.as_u64()).unwrap_or(1) + 1;
                let now = now_iso8601();
                tag["revision"] = json!(next_rev);
                tag["updatedAt"] = json!(now);
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("UPDATE local_whiteboard_tags SET record_json = ?1, updated_at = ?2 WHERE tag_id = ?3", params![tag.to_string(), now, tag_id]);
                }
                return Some(Json(tag).into_response());
            }
            if *method == Method::DELETE {
                let body = read_json_body(req).await.unwrap_or_else(|_| json!({}));
                let request_id = body
                    .get("requestId")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| Uuid::new_v4().to_string());
                let existed = state
                    .local_workspace
                    .query_json_one("SELECT record_json FROM local_whiteboard_tags WHERE tag_id = ?1", tag_id)
                    .is_some();
                if !existed {
                    return Some(json_err(StatusCode::NOT_FOUND, "TAG_NOT_FOUND", "tag not found"));
                }
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("DELETE FROM local_whiteboard_tags WHERE tag_id = ?1", params![tag_id]);
                }
                return Some(Json(json!({ "requestId": request_id, "tagId": tag_id, "deleted": true })).into_response());
            }
        }
        return None;
    }

    // /whiteboards and /whiteboards/:id
    if segs.first() == Some(&"whiteboards") {
        if segs.len() == 1 {
            if *method == Method::GET {
                let q_f = query.get("query").map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
                let archived_f = query.get("archived").map(String::as_str).unwrap_or("active");
                let items: Vec<Value> = query_json_list(state, "SELECT record_json FROM local_whiteboards ORDER BY updated_at DESC")
                    .into_iter()
                    .filter(|v| {
                        let is_arch = v.get("archived").and_then(|b| b.as_bool()).unwrap_or(false);
                        match archived_f { "archived" => is_arch, "all" => true, _ => !is_arch }
                    })
                    .filter(|v| q_f.as_ref().map_or(true, |q| v.get("name").and_then(|n| n.as_str()).unwrap_or("").to_lowercase().contains(q)))
                    .collect();
                return Some(Json(json!({ "items": items, "nextCursor": null })).into_response());
            }
            if *method == Method::POST {
                let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
                let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                    return Some(json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", "name is required"));
                };
                let now = now_iso8601();
                let id = Uuid::new_v4().to_string();
                let board = json!({
                    "id": id, "name": name, "ownerId": "local-guest-user", "role": "owner",
                    "archived": false, "lifecycleRevision": 0, "coverRegion": null,
                    "tagIds": [], "tagsRevision": 0, "createdAt": now, "updatedAt": now
                });
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("INSERT INTO local_whiteboards VALUES (?1, ?2, ?3)", params![id, board.to_string(), now]);
                }
                return Some((StatusCode::CREATED, Json(board)).into_response());
            }
        }
        if segs.len() == 2 {
            let board_id = segs[1];
            if *method == Method::GET {
                return Some(
                    match state.local_workspace.query_json_one("SELECT record_json FROM local_whiteboards WHERE board_id = ?1", board_id) {
                        Some(board) => Json(board).into_response(),
                        None => json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "whiteboard not found"),
                    },
                );
            }
            if *method == Method::PATCH {
                let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
                let Some(mut board) = state.local_workspace.query_json_one("SELECT record_json FROM local_whiteboards WHERE board_id = ?1", board_id) else {
                    return Some(json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "whiteboard not found"));
                };
                if let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                    board["name"] = json!(name);
                }
                if let Some(archived) = body.get("archived").and_then(|v| v.as_bool()) {
                    board["archived"] = json!(archived);
                    let rev = board.get("lifecycleRevision").and_then(|v| v.as_u64()).unwrap_or(0) + 1;
                    board["lifecycleRevision"] = json!(rev);
                }
                if let Some(tag_ids) = body.get("tagIds").filter(|v| v.is_array()) {
                    board["tagIds"] = tag_ids.clone();
                    let rev = board.get("tagsRevision").and_then(|v| v.as_u64()).unwrap_or(0) + 1;
                    board["tagsRevision"] = json!(rev);
                }
                let now = now_iso8601();
                board["updatedAt"] = json!(now);
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("UPDATE local_whiteboards SET record_json = ?1, updated_at = ?2 WHERE board_id = ?3", params![board.to_string(), now, board_id]);
                }
                return Some(Json(board).into_response());
            }
            if *method == Method::DELETE {
                let body = read_json_body(req).await.unwrap_or_else(|_| json!({}));
                let request_id = body
                    .get("requestId")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| Uuid::new_v4().to_string());
                let existed = state
                    .local_workspace
                    .query_json_one("SELECT record_json FROM local_whiteboards WHERE board_id = ?1", board_id)
                    .is_some();
                if !existed {
                    return Some(json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "whiteboard not found"));
                }
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("DELETE FROM local_whiteboards WHERE board_id = ?1", params![board_id]);
                }
                return Some(Json(json!({ "requestId": request_id, "boardId": board_id, "deleted": true })).into_response());
            }
        }
    }

    None
}

// ── D09: Chat Thread Persistence & Plan Control ─────────────────────────────

/// Derive a strict per-account owner namespace for `local_chat_threads` so guest-local
/// chats and authenticated cloud-account chats never leak across accounts (UB-19).
pub(crate) fn resolve_chat_owner_id(headers: &HeaderMap) -> String {
    if let Some(uid) = headers
        .get("x-workspacex-user-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "guest-local-user")
    {
        return format!("user:{uid}");
    }
    let Some(raw_auth) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
    else {
        return "guest-local".to_string();
    };
    let token = raw_auth
        .strip_prefix("Bearer ")
        .or_else(|| raw_auth.strip_prefix("bearer "))
        .unwrap_or(raw_auth)
        .trim();
    if token.is_empty() || token == "guest-local-offline" {
        return "guest-local".to_string();
    }
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    let digest = format!("{:x}", hasher.finalize());
    format!("cloud:{}", &digest[..16])
}

async fn handle_chat_and_plan_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    path: &str,
    segs: &[&str],
    query: &HashMap<String, String>,
    locale: &str,
    req: Request,
) -> Option<Response> {
    let owner_id = resolve_chat_owner_id(req.headers());

    // GET /chat/threads
    if *method == Method::GET && path == "/chat/threads" {
        let q_f = query.get("q").map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let include_archived = query.get("includeArchived").map(String::as_str) == Some("true");
        let mut pinned_cards = Vec::new();
        let mut recent_cards = Vec::new();
        if let Ok(conn) = state.local_workspace.conn.lock() {
            if let Ok(mut stmt) = conn.prepare(
                "SELECT thread_id, title, pinned, visibility_scope, archived, updated_at
                 FROM local_chat_threads t WHERE owner_id = ?1 AND project_id IS ?2
                   AND (t.attachment_draft = 0 OR EXISTS (
                       SELECT 1 FROM local_chat_messages m
                       WHERE m.thread_id = t.thread_id
                         AND json_extract(m.record_json, '$.authorKind') = 'human'
                   ))
                 ORDER BY pinned DESC, updated_at DESC",
            ) {
                if let Ok(rows) = stmt.query_map(params![owner_id, query.get("projectId")], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)? != 0,
                        r.get::<_, String>(3)?,
                        r.get::<_, i64>(4)? != 0,
                        r.get::<_, String>(5)?,
                    ))
                }) {
                    for (tid, title, pinned, vis, archived, updated_at) in rows.flatten() {
                        if archived && !include_archived {
                            continue;
                        }
                        if q_f.as_ref().is_some_and(|q| !title.to_lowercase().contains(q)) {
                            continue;
                        }
                        let msg_cnt: i64 = conn
                            .query_row(
                                "SELECT count(*) FROM local_chat_messages WHERE thread_id = ?1",
                                params![tid],
                                |r| r.get(0),
                            )
                            .unwrap_or(0);
                        let clean_title = crate::copilot_stream::sanitize_fallback_thread_title(&title);
                        let display_title = if clean_title.is_empty() { title } else { clean_title };
                        let card_status = if msg_cnt > 0 { "done" } else { "not-started" };
                        let card = json!({
                            "id": tid,
                            "title": display_title,
                            "subtitle": if locale == "en" { "Local Workspace" } else { "本地对话" },
                            "badges": [],
                            "status": card_status,
                            "artifactCount": 0,
                            "lastActivityAt": updated_at,
                            "visibilityScope": vis,
                            "pinned": pinned
                        });
                        if pinned {
                            pinned_cards.push(card);
                        } else {
                            recent_cards.push(card);
                        }
                    }
                }
            }
        }
        let mut groups = Vec::new();
        if !pinned_cards.is_empty() {
            groups.push(json!({ "label": "置顶", "cards": pinned_cards }));
        }
        if !recent_cards.is_empty() {
            groups.push(json!({ "label": "今天", "cards": recent_cards }));
        }
        return Some(
            Json(json!({
                "groups": groups,
                "capabilities": local_chat_threads::CAPABILITIES,
                "nextCursor": null
            })).into_response());
    }

    // Same getThread projection as the web API. Never derive permissions
    // from an id prefix, a project query parameter or the preview role.
    if *method == Method::GET && segs.len() == 3 && segs[..2] == ["chat", "threads"] {
        let project = query.get("projectId").map(String::as_str).filter(|v| !v.is_empty());
        let response = state.local_workspace.conn.lock()
            .map_err(|_| local_chat_threads::AccessError::Unavailable)
            .and_then(|conn| local_chat_threads::detail(&conn, segs[2], &owner_id, project));
        return Some(response.unwrap_or_else(IntoResponse::into_response));
    }

    // POST /chat/threads/mutate
    if *method == Method::POST && path == "/chat/threads/mutate" {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
        let op = body.get("op").and_then(|v| v.as_str()).unwrap_or("");
        let now = now_iso8601();
        let audit_id = format!("aud-{}", Uuid::new_v4().simple());
        match op {
            "create" => {
                let tid = body
                    .get("threadId")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(String::from)
                    .unwrap_or_else(|| format!("thr-{}", Uuid::new_v4().simple()));
                let project_id = body.get("projectId").and_then(|v| v.as_str());
                let title = body
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(if locale == "en" { "New Local Chat" } else { "新建本地对话" });
                let group_id = body.get("groupId").and_then(|v| v.as_str());
                let vis = body
                    .get("visibilityScope")
                    .and_then(|v| v.as_str())
                    .unwrap_or(if project_id.is_some() {
                        if group_id.is_some() { "group-shared" } else { "plenary" }
                    } else {
                        "private"
                    });
                // Same private create contract as @repo/contracts/chat ATTACHMENT_DRAFT_REASON.
                let reserved = body["reason"] == "attachment-draft"
                    && body["visibilityScope"] == "private"
                    && body["title"].is_null() && body["groupId"].is_null();
                let Ok(conn) = state.local_workspace.conn.lock() else {
                    return Some(local_chat_threads::AccessError::Unavailable.into_response());
                };
                if conn.execute(
                    "INSERT INTO local_chat_threads (thread_id, project_id, title, pinned, version, visibility_scope, archived, created_at, updated_at, owner_id, attachment_draft)
                     VALUES (?1,?2,?3,0,1,?4,0,?5,?5,?6,?7) ON CONFLICT(thread_id) DO NOTHING",
                    params![tid, project_id, title, vis, now, owner_id, reserved],
                ).ok() != Some(1) {
                    return Some(local_chat_threads::AccessError::Hidden.into_response());
                }
                return Some(
                    Json(json!({ "threadId": tid, "version": 1, "auditEventId": audit_id, "impactScope": null }))
                        .into_response(),
                );
            }
            "rename" | "delete" | "pin" | "unpin" | "setVisibility" => {
                let Some(tid) = body.get("threadId").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) else {
                    return Some(json_err(StatusCode::BAD_REQUEST, "NOT_VISIBLE", "threadId is required"));
                };
                let next_ver;
                {
                    let Ok(conn) = state.local_workspace.conn.lock() else {
                        return Some(local_chat_threads::AccessError::Unavailable.into_response());
                    };
                    let project = body.get("projectId").and_then(Value::as_str);
                    let thread = match local_chat_threads::lookup(&conn, tid, &owner_id) {
                        Ok(Some(thread)) if thread.project.as_deref() == project => thread,
                        Ok(_) => return Some(local_chat_threads::AccessError::Hidden.into_response()),
                        Err(err) => return Some(err.into_response()),
                    };
                    if let Err(err) = thread.writable() {
                        return Some(err.into_response());
                    }
                    next_ver = thread.version + 1;
                    match op {
                        "rename" => {
                            let Some(title) = body.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                                return Some(json_err(StatusCode::BAD_REQUEST, "TITLE_INVALID", "title is required"));
                            };
                            let _ = conn.execute("UPDATE local_chat_threads SET title = ?1, version = ?2, updated_at = ?3 WHERE thread_id = ?4", params![title, next_ver, now, tid]);
                        }
                        "delete" => {
                            let _ = conn.execute("DELETE FROM local_chat_messages WHERE thread_id = ?1", params![tid]);
                            let _ = conn.execute("DELETE FROM local_chat_threads WHERE thread_id = ?1", params![tid]);
                        }
                        "pin" => {
                            let _ = conn.execute("UPDATE local_chat_threads SET pinned = 1, version = ?1, updated_at = ?2 WHERE thread_id = ?3", params![next_ver, now, tid]);
                        }
                        "unpin" => {
                            let _ = conn.execute("UPDATE local_chat_threads SET pinned = 0, version = ?1, updated_at = ?2 WHERE thread_id = ?3", params![next_ver, now, tid]);
                        }
                        "setVisibility" => {
                            let vis = body
                                .get("visibilityScope")
                                .and_then(|v| v.as_str())
                                .unwrap_or(if project.is_some() { "group-shared" } else { "private" });
                            let _ = conn.execute("UPDATE local_chat_threads SET visibility_scope = ?1, version = ?2, updated_at = ?3 WHERE thread_id = ?4", params![vis, next_ver, now, tid]);
                        }
                        _ => {}
                    }
                }
                let impact = if op == "delete" { json!("thread_and_messages") } else { Value::Null };
                return Some(
                    Json(json!({ "threadId": tid, "version": next_ver, "auditEventId": audit_id, "impactScope": impact }))
                        .into_response(),
                );
            }
            _ => return Some(json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", "unsupported mutate op")),
        }
    }

    // Attachments & OCR-to-KG routes (/chat/threads/:id/attachments*)
    if segs.len() >= 4 && segs[0] == "chat" && segs[1] == "threads" && segs[3] == "attachments" {
        let guard = state.local_workspace.conn.lock()
            .map_err(|_| local_chat_threads::AccessError::Unavailable)
            .and_then(|conn| local_chat_threads::lookup(&conn, segs[2], &owner_id))
            .and_then(|thread| match thread {
                Some(row) if *method != Method::GET => row.writable(),
                _ => Ok(()), // Includes the pre-send upload draft.
            });
        if let Err(err) = guard {
            return Some(err.into_response());
        }
        return local_api_attachments::handle_attachment_routes(state, method, segs, req).await;
    }

    // GET /chat/threads/:id/agents
    if *method == Method::GET && segs.len() == 4 && segs[0] == "chat" && segs[1] == "threads" && segs[3] == "agents" {
        let thread_id = segs[2];
        let project = query.get("projectId").map(String::as_str).filter(|v| !v.is_empty());
        let check = state.local_workspace.conn.lock()
            .map_err(|_| local_chat_threads::AccessError::Unavailable)
            .and_then(|conn| {
                let thread = local_chat_threads::lookup(&conn, thread_id, &owner_id)?
                    .ok_or(local_chat_threads::AccessError::Hidden)?;
                if thread.project.as_deref() != project {
                    return Err(local_chat_threads::AccessError::Hidden);
                }
                if let Some(pid) = project {
                    let exists: bool = conn
                        .query_row(
                            "SELECT EXISTS(SELECT 1 FROM local_projects WHERE project_id = ?1)",
                            [pid],
                            |r| r.get(0),
                        )
                        .unwrap_or(false);
                    if !exists {
                        return Err(local_chat_threads::AccessError::Hidden);
                    }
                }
                Ok(())
            });
        if let Err(err) = check {
            return Some(err.into_response());
        }
        return Some(
            Json(json!({
                "agents": [{
                    "id": "agent-local-default",
                    "abbr": "WX",
                    "name": "WorkspaceX",
                    "duty": if locale == "en" { "Local offline workspace assistant" } else { "本机离线工作区助手" },
                    "roleLabel": if locale == "en" { "Assistant" } else { "通用助手" },
                    "presence": "online"
                }],
                "presentCount": 1,
                "rosterCount": 1,
                "marketEntry": null,
                "rosterVersion": 1
            }))
            .into_response(),
        );
    }

    // GET /chat/threads/:id/artifacts
    if *method == Method::GET && segs.len() == 4 && segs[0] == "chat" && segs[1] == "threads" && segs[3] == "artifacts" {
        return Some(Json(json!({ "items": [] })).into_response());
    }

    // GET/POST /chat/threads/:id/messages
    if segs.len() == 4 && segs[0] == "chat" && segs[1] == "threads" && segs[3] == "messages" {
        let thread_id = segs[2];
        if *method == Method::GET {
            let result = state.local_workspace.conn.lock()
                .map_err(|_| local_chat_threads::AccessError::Unavailable)
                .and_then(|conn| {
                    local_chat_threads::lookup(&conn, thread_id, &owner_id)?
                        .ok_or(local_chat_threads::AccessError::Hidden)?;
                    local_chat_threads::messages(&conn, thread_id)
                });
            return Some(match result {
                Ok(messages) => ([(header::CACHE_CONTROL, "private, no-store")],
                    Json(json!({ "messages": messages, "nextCursor": null }))).into_response(),
                Err(err) => err.into_response(),
            });
        }
        if *method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
            let Some(text) = body.get("text").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                return Some(json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", "text is required"));
            };
            let client_msg_id = body
                .get("clientMessageId")
                .and_then(|v| v.as_str())
                .map(String::from)
                .unwrap_or_else(|| Uuid::new_v4().to_string());
            let agent_id = body.get("agentId").and_then(|v| v.as_str()).map(String::from);
            let now = now_iso8601();
            let msg_id = format!("msg-{}", Uuid::new_v4().simple());
            let run_id = format!("run-{}", Uuid::new_v4().simple());
            let message = json!({
                "id": msg_id,
                "authorKind": "human",
                "authorId": local_chat_threads::creator(&owner_id),
                "agentId": agent_id,
                "text": text,
                "clientMessageId": client_msg_id,
                "agentRunId": run_id,
                "replyToMessageId": null,
                "createdAt": now
            });
            let saved = state.local_workspace.conn.lock()
                .map_err(|_| local_chat_threads::AccessError::Unavailable)
                .and_then(|mut conn| {
                    let tx = conn.transaction()?;
                    let title = crate::copilot_stream::sanitize_fallback_thread_title(text);
                    local_chat_threads::open_for_send(&tx, thread_id, &owner_id, &title, &now)?;
                    tx.execute("INSERT INTO local_chat_messages VALUES (?1,?2,?3,?4)",
                        params![msg_id, thread_id, message.to_string(), now])?;
                    tx.execute("UPDATE local_chat_threads SET updated_at = ?1 WHERE thread_id = ?2",
                        params![now, thread_id])?;
                    tx.commit()?;
                    Ok(())
                });
            if let Err(err) = saved {
                return Some(err.into_response());
            }
            let (extraction_on, is_project_thread) = {
                let dep_on = state
                    .local_workspace
                    .get_kv("kg.deployment_extraction_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let org_on = state
                    .local_workspace
                    .get_kv("kg.org_extraction_enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let proj_opt = state
                    .local_workspace
                    .conn
                    .lock()
                    .ok()
                    .and_then(|conn| {
                        conn.query_row(
                            "SELECT project_id FROM local_chat_threads WHERE thread_id = ?1",
                            [thread_id],
                            |r| r.get::<_, Option<String>>(0),
                        )
                        .optional()
                        .ok()
                        .flatten()
                    })
                    .flatten()
                    .filter(|p| !p.trim().is_empty());
                let project_chat_allowed = match proj_opt.as_deref() {
                    Some(pid) => state
                        .local_workspace
                        .conn
                        .lock()
                        .ok()
                        .and_then(|conn| {
                            let raw: String = conn
                                .query_row(
                                    "SELECT allowed_sources_json FROM local_projects WHERE project_id = ?1",
                                    [pid],
                                    |r| r.get(0),
                                )
                                .optional()
                                .ok()
                                .flatten()?;
                            let sources: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
                            Some(sources.iter().any(|s| s == "chat"))
                        })
                        .unwrap_or(true),
                    None => true,
                };
                (dep_on && org_on && project_chat_allowed, proj_opt.is_some())
            };
            let personal_paused = state
                .local_workspace
                .get_kv("kg.personal_memory_paused")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if extraction_on && (is_project_thread || !personal_paused) {
                let _ = crate::local_kg_governor::ingest_text_into_local_kg(
                    state,
                    "chat_session",
                    thread_id,
                    "chat_message",
                    &msg_id,
                    "",
                    text,
                    false,
                    false,
                )
                .await;
            }
            return Some(
                (StatusCode::CREATED, Json(json!({ "message": message, "agentRunId": run_id, "runStatus": "queued" })))
                    .into_response(),
            );
        }
    }

    // GET /agent-artifacts/threads/:id
    if *method == Method::GET && segs.len() == 3 && segs[0] == "agent-artifacts" && segs[1] == "threads" {
        return Some(Json(json!({ "artifacts": [] })).into_response());
    }

    // GET /plan-control/threads/:id/state and /plan-control/threads/:id/ledger
    if *method == Method::GET
        && segs.len() == 4
        && segs[0] == "plan-control"
        && segs[1] == "threads"
        && matches!(segs[3], "state" | "ledger")
    {
        return Some(
            Json(json!({
                "revision": 0,
                "engineEpoch": 0,
                "origin": "engine",
                "steps": [],
                "orphanedConstraints": [],
                "phase": "preparing",
                "gate": { "required": false, "reason": "no-plan" },
                "progress": { "completed": 0, "total": 0, "elapsedMs": 0 },
                "pendingApplyAtNextRun": false,
                "runStatus": "idle",
                "activeRunId": null,
                "pausedAt": null,
                "pauseRequestedAt": null,
                "cancelRequestedAt": null,
                "errorCode": null,
                "failureReason": null,
                "failedStepId": null,
                "stepsAreProposal": false,
                "pendingPermissionRequestId": null
            })).into_response());
    }

    None
}

// ── D10: Home, Tasks, Inbox & Feedback ──────────────────────────────────────

async fn handle_home_inbox_feedback_routes(
    state: &Arc<GatewayState>,
    method: &Method,
    path: &str,
    segs: &[&str],
    _query: &HashMap<String, String>,
    locale: &str,
    req: Request,
) -> Option<Response> {
    // GET /tasks/today
    if *method == Method::GET && path == "/tasks/today" {
        return Some(Json(json!({ "items": [], "overdue": [], "today": [], "upcoming": [], "total": 0 })).into_response());
    }

    // GET /home/project-previews
    if *method == Method::GET && path == "/home/project-previews" {
        let disp = if locale == "en" { "Local User" } else { "本地访客" };
        let mut items = Vec::new();
        if let Ok(conn) = state.local_workspace.conn.lock() {
            if let Ok(mut stmt) = conn.prepare("SELECT project_id FROM local_projects WHERE status != 'archived' ORDER BY updated_at DESC") {
                if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                    for pid in rows.flatten() {
                        items.push(json!({
                            "projectId": pid,
                            "members": [{ "userId": "local-guest-user", "displayName": disp }]
                        }));
                    }
                }
            }
        }
        return Some(Json(json!({ "items": items })).into_response());
    }

    // GET /inbox and /inbox/counts
    if *method == Method::GET && path == "/inbox" {
        return Some(
            Json(json!({
                "items": [],
                "nextCursor": null,
                "sources": { "feedback": "ok", "exception": "withheld", "design": "ok" }
            })).into_response());
    }
    if *method == Method::GET && path == "/inbox/counts" {
        return Some(
            Json(json!({
                "byStage": { "backlog": 0, "doing": 0, "done": 0, "archived": 0 },
                "byKind": { "feedback": 0, "exception": 0, "design": 0 },
                "total": 0,
                "archived": 0,
                "byTag": [],
                "sources": { "feedback": "ok", "exception": "withheld", "design": "ok" }
            })).into_response());
    }

    // GET/POST /feedback, GET /feedback/counts, GET/POST/PATCH/DELETE /feedback/drafts*
    if segs.first() == Some(&"feedback") {
        if segs.len() == 1 {
            if *method == Method::GET {
                let items = query_json_list(state, "SELECT record_json FROM local_feedback_items ORDER BY updated_at DESC");
                return Some(Json(json!({ "items": items })).into_response());
            }
            if *method == Method::POST {
                let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return Some(r) };
                let now = now_iso8601();
                let fid = format!("fb-{}", Uuid::new_v4().simple());
                let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("requirement");
                let detail = body.get("detail").and_then(|v| v.as_str()).unwrap_or("").trim();
                let title = body
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| if detail.is_empty() { "本地反馈" } else { detail });
                let item = json!({
                    "id": fid, "feedbackId": fid, "kind": kind, "title": title, "detail": detail,
                    "status": "待处理", "votes": 1, "createdAt": now, "updatedAt": now
                });
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("INSERT INTO local_feedback_items VALUES (?1, '待处理', ?2, ?3)", params![fid, item.to_string(), now]);
                }
                return Some((StatusCode::CREATED, Json(item)).into_response());
            }
        }
        if *method == Method::GET && path == "/feedback/counts" {
            let (mut pending, mut in_iter, mut fixed, mut wontfix) = (0u64, 0u64, 0u64, 0u64);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                if let Ok(mut stmt) = conn.prepare("SELECT status FROM local_feedback_items") {
                    if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                        for st in rows.flatten() {
                            match st.as_str() {
                                "待处理" => pending += 1,
                                "已进入迭代" => in_iter += 1,
                                "已修复" => fixed += 1,
                                "不做" => wontfix += 1,
                                _ => pending += 1,
                            }
                        }
                    }
                }
            }
            let total = pending + in_iter + fixed + wontfix;
            return Some(
                Json(json!({
                    "total": total,
                    "待处理": pending,
                    "已进入迭代": in_iter,
                    "已修复": fixed,
                    "不做": wontfix
                }))
                .into_response(),
            );
        }
        if segs.get(1) == Some(&"drafts") {
            if segs.len() == 2 {
                if *method == Method::GET {
                    let items = query_json_list(state, "SELECT record_json FROM local_feedback_drafts ORDER BY updated_at DESC");
                    return Some(Json(json!({ "items": items })).into_response());
                }
                if *method == Method::POST {
                    let body = match read_json_body(req).await {
                        Ok(b) => b,
                        Err(r) => return Some(r),
                    };
                    let now = now_iso8601();
                    let did = format!("fbd-{}", Uuid::new_v4().simple());
                    let detail = body.get("detail").and_then(|v| v.as_str()).unwrap_or("");
                    let draft = json!({
                        "id": did,
                        "kind": body.get("kind").and_then(|v| v.as_str()).unwrap_or("requirement"),
                        "target": body.get("target").cloned().unwrap_or_else(|| json!("product")),
                        "title": if detail.trim().is_empty() { Value::Null } else { json!(detail.trim().chars().take(60).collect::<String>()) },
                        "detail": detail,
                        "chat": [],
                        "createdAt": now,
                        "updatedAt": now
                    });
                    if let Ok(conn) = state.local_workspace.conn.lock() {
                        let _ = conn.execute("INSERT INTO local_feedback_drafts VALUES (?1, ?2, ?3)", params![did, draft.to_string(), now]);
                    }
                    return Some((StatusCode::CREATED, Json(json!({ "draftId": did }))).into_response());
                }
            }
            if segs.len() == 3 {
                let draft_id = segs[2];
                if *method == Method::PATCH {
                    let body = match read_json_body(req).await {
                        Ok(b) => b,
                        Err(r) => return Some(r),
                    };
                    let Some(mut draft) = state.local_workspace.query_json_one("SELECT record_json FROM local_feedback_drafts WHERE draft_id = ?1", draft_id) else {
                        return Some(json_err(StatusCode::NOT_FOUND, "DRAFT_NOT_FOUND", "draft not found"));
                    };
                    if let Some(kind) = body.get("kind").and_then(|v| v.as_str()) {
                        draft["kind"] = json!(kind);
                    }
                    if let Some(detail) = body.get("detail").and_then(|v| v.as_str()) {
                        draft["detail"] = json!(detail);
                        draft["title"] = if detail.trim().is_empty() {
                            Value::Null
                        } else {
                            json!(detail.trim().chars().take(60).collect::<String>())
                        };
                    }
                    let now = now_iso8601();
                    draft["updatedAt"] = json!(now);
                    if let Ok(conn) = state.local_workspace.conn.lock() {
                        let _ = conn.execute("UPDATE local_feedback_drafts SET record_json = ?1, updated_at = ?2 WHERE draft_id = ?3", params![draft.to_string(), now, draft_id]);
                    }
                    return Some(Json(draft).into_response());
                }
                if *method == Method::DELETE {
                    if let Ok(conn) = state.local_workspace.conn.lock() {
                        let _ = conn.execute("DELETE FROM local_feedback_drafts WHERE draft_id = ?1", params![draft_id]);
                    }
                    return Some(Json(json!({ "draftId": draft_id, "deleted": true })).into_response());
                }
            }
        }
    }

    // GET /organizations/:orgId/members — local single-user workspace roster (prevents 404 on /tasks & /org-admin)
    if *method == Method::GET && segs.len() == 3 && segs[0] == "organizations" && segs[2] == "members" {
        let org_id = if segs[1].is_empty() { DEFAULT_LOCAL_ORG_ID } else { segs[1] };
        let en = locale == "en";
        return Some(
            Json(json!({
                "orgId": org_id,
                "members": [{
                    "id": "local-guest-user",
                    "userId": "local-guest-user",
                    "displayName": if en { "Local User" } else { "本机访客" },
                    "email": "local@workspacex.local",
                    "role": "member",
                    "status": "active"
                }],
                "items": [{
                    "id": "local-guest-user",
                    "userId": "local-guest-user",
                    "displayName": if en { "Local User" } else { "本机访客" },
                    "email": "local@workspacex.local",
                    "role": "member",
                    "status": "active"
                }],
                "total": 1
            }))
            .into_response(),
        );
    }

    // GET /workflow-instances & GET /workflows — local desktop read surface (prevents 404 on /workflows)
    if *method == Method::GET && segs.len() == 1 && (segs[0] == "workflow-instances" || segs[0] == "workflows") {
        return Some(
            Json(json!({
                "items": [],
                "instances": [],
                "workflows": [],
                "total": 0,
                "mode": "local-offline"
            }))
            .into_response(),
        );
    }

    // GET /messaging/friends | /messaging/colleagues | /messaging/channels — local desktop read surface
    if *method == Method::GET && segs.len() == 2 && segs[0] == "messaging"
        && matches!(segs[1], "friends" | "colleagues" | "channels" | "conversations")
    {
        return Some(
            Json(json!({
                "items": [],
                "friends": [],
                "colleagues": [],
                "channels": [],
                "conversations": [],
                "total": 0,
                "mode": "local-offline"
            }))
            .into_response(),
        );
    }

    // GET /mcp/servers — bridge to local MCP tools (prevents 404 on /chat MCP probe)
    if *method == Method::GET && segs.len() == 2 && segs[0] == "mcp" && segs[1] == "servers" {
        return Some(
            Json(json!({
                "servers": [{
                    "id": "local-workspacex-mcp",
                    "name": "WorkspaceX Local Tools",
                    "transport": "local-builtin",
                    "status": "connected",
                    "enabled": true
                }],
                "items": [{
                    "id": "local-workspacex-mcp",
                    "name": "WorkspaceX Local Tools",
                    "transport": "local-builtin",
                    "status": "connected",
                    "enabled": true
                }],
                "total": 1
            }))
            .into_response(),
        );
    }

    // GET /recordings — alias for local_realtime_transcriptions list
    if *method == Method::GET && segs.len() == 1 && segs[0] == "recordings" {
        let mut items: Vec<Value> = Vec::new();
        if let Ok(conn) = state.local_workspace.conn.lock() {
            if let Ok(mut stmt) = conn.prepare(
                "SELECT record_json FROM local_realtime_transcriptions ORDER BY updated_at DESC LIMIT 100",
            ) {
                if let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(0)) {
                    for raw in rows.flatten() {
                        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                            items.push(v);
                        }
                    }
                }
            }
        }
        return Some(Json(json!({ "items": items, "recordings": items, "total": items.len() })).into_response());
    }

    // GET /organizations/:orgId/home-config
    if *method == Method::GET && segs.len() == 3 && segs[0] == "organizations" && segs[2] == "home-config" {
        let org_id = if segs[1].is_empty() { DEFAULT_LOCAL_ORG_ID } else { segs[1] };
        let en = locale == "en";
        let actions: Vec<Value> = [
            "chat", "projects", "board", "brain", "research", "interview", "survey", "recording", "design", "tasks",
        ]
        .iter()
        .enumerate()
        .map(|(i, k)| json!({ "key": k, "enabled": true, "order": i }))
        .collect();
        return Some(
            Json(json!({
                "orgId": org_id,
                "title": if en { "WorkspaceX Local" } else { "WorkspaceX 本地空间" },
                "tagline": if en { "Local-first AI workspace" } else { "本地优先的 AI 协作工作空间" },
                "bannerHeadline": if en { "Welcome to WorkspaceX" } else { "欢迎使用 WorkspaceX" },
                "bannerTagline": if en { "Run local models, research, interviews, surveys, and whiteboards privately." } else { "本机安全运行本地模型、深度研究、专家访谈、问卷与无限白板。" },
                "themeColors": {
                    "primary": "#2F6FED",
                    "secondary": "#089FA8",
                    "accent": "#C3EEEA",
                    "success": "#158567",
                    "warning": "#A65B12",
                    "error": "#CC334B"
                },
                "bannerPreset": "ocean",
                "bannerColor": null,
                "bannerImageUrl": null,
                "quickActions": actions,
                "recommendedCapabilities": [],
                "recommendedAgents": [],
                "sections": { "recentWork": true, "currentTasks": true },
                "updatedAt": state.started_at_iso,
                "updatedBy": null
            })).into_response());
    }

    None
}
