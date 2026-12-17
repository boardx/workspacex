//! Offline Local `Project Brain v1.0` Backend (`/api/projects/:projectId/brain*`)
//! Persisted in SQLite table `local_project_brain_state` inside `LocalWorkspaceStore`.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use axum::extract::Request;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;
use crate::gateway::GatewayState;
use crate::local_api::{invoke_local_llm, now_iso8601, read_json_body, sha256_hex};

const ALL_STEP_CODES: &[&str] = &[
    "01.1", "01.2", "01.3", "02.1", "02.2", "02.3", "03.1", "03.2", "03.3", "04.1", "04.2", "04.3",
    "05.1", "05.2", "05.3", "06.1", "06.2", "06.3", "07.1", "07.2", "07.3", "08.1", "08.2", "08.3",
    "09.1", "09.2", "09.3", "10.1", "10.2", "10.3",
];
const VALID_ROLES: &[&str] = &["partner_consultant", "fde", "sponsor_business_lead", "frontline_backup", "client_it_data_owner", "qa_training_finance", "ai_assistant"];

fn step_index(code: &str) -> Option<usize> { ALL_STEP_CODES.iter().position(|c| *c == code) }
fn direct_upstream_steps(code: &str) -> &'static [&'static str] {
    match code {
        "01.2" => &["01.1"], "01.3" => &["01.2"], "02.1" => &["01.3"], "02.2" => &["02.1"], "02.3" => &["02.2"],
        "03.1" => &["01.3"], "03.2" => &["03.1"], "03.3" => &["03.2"], "04.1" => &["02.3"], "04.2" => &["04.1"], "04.3" => &["04.2"],
        "05.1" => &["03.3", "04.3"], "05.2" => &["05.1"], "05.3" => &["05.2"], "06.1" => &["05.3"], "06.2" => &["06.1"], "06.3" => &["06.2"],
        "07.1" => &["02.3", "06.3"], "07.2" => &["07.1"], "07.3" => &["07.2"], "08.1" => &["07.3"], "08.2" => &["08.1"], "08.3" => &["08.2"],
        "09.1" => &["08.3"], "09.2" => &["09.1"], "09.3" => &["09.2"], "10.1" => &["09.3"], "10.2" => &["10.1"], "10.3" => &["10.2"], _ => &[],
    }
}
fn transitive_upstream_steps(code: &str) -> Vec<&'static str> {
    let (mut visited, mut stack) = (BTreeSet::new(), direct_upstream_steps(code).to_vec());
    while let Some(cur) = stack.pop() {
        if let Some(idx) = step_index(cur) { if visited.insert(idx) { stack.extend_from_slice(direct_upstream_steps(cur)); } }
    }
    visited.into_iter().map(|i| ALL_STEP_CODES[i]).collect()
}
fn preset_step_codes(preset_key: &str) -> Option<Vec<String>> {
    let phases: &[&str] = match preset_key {
        "diagnostic_selection" => &["01", "02", "04"],
        "controlled_pilot" => &["01", "02", "03", "04", "05", "06", "07"],
        "client_handover" => &["01", "02", "03", "04", "05", "06", "07", "08", "09"],
        "full_transformation" => &["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"],
        _ => return None,
    };
    Some(ALL_STEP_CODES.iter().filter(|c| phases.iter().any(|p| c.starts_with(p))).map(|c| (*c).to_string()).collect())
}
fn is_sha256_hex(s: &str) -> bool { s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) }
fn is_valid_pack_code(s: &str) -> bool { s.len() == 3 && s.starts_with('S') && s[1..].bytes().all(|b| b.is_ascii_digit()) }
fn is_valid_boundary(s: &str) -> bool { matches!(s, "consulting_internal" | "joint_project_room" | "client_operations") }

fn error_bilingual(code: &str) -> (&'static str, &'static str) {
    match code {
        "SELF_REVIEW" => ("提交人与复核人不得为同一自然人。", "Submitter and reviewer must be independent natural persons."),
        "BLOCKING_OBJECTION_OPEN" => ("存在未解除的阻塞异议，须由负责人回应并由异议提出人或后备审批人确认解除。", "An open blocking objection prevents acceptance until owner response and raiser/backup resolution."),
        "INVALID_DAG_DEPENDENCY" => ("方法计划违反前置依赖拓扑或角色指派约束。", "Method plan violates upstream DAG prerequisites or role assignment constraints."),
        "HUMAN_ONLY_AI_FORBIDDEN" => ("该步骤或职责仅限自然人执行，严禁 AI 助手参与、负责或复核。", "This step or responsibility is strictly human-only; AI participation is forbidden."),
        "SCOPE_WIDENING_FORBIDDEN" => ("严禁在未升级授权的情况下扩大数据访问或执行范围。", "Widening data or execution scope beyond the granted boundary is forbidden."),
        "DUAL_SIGNATURE_REQUIRED" => ("生产放行或客户接管必须具备业务负责人与 IT 负责人的独立双签。", "Dual independent signatures from Business Lead and IT Owner are required."),
        "DIGEST_MISMATCH" => ("证据或发布包校验摘要与当前快照不一致，请重新核对最新版本。", "Evidence or packet SHA-256 digest does not match the current snapshot."),
        "BLIND_DRILL_INCOMPLETE" => ("客户团队尚未完成纯人工无辅助盲演与应急回滚演练（09.2），不可完成移交。", "Unassisted client blind drill and emergency rollback (09.2) must be accepted before handover."),
        "NOT_FOUND" => ("目标项目大脑资源不存在或当前身份无权访问。", "Requested Project Brain resource was not found or is not accessible."),
        "KEY_REUSED" => ("幂等键已被不同负载的请求占用。", "Idempotency key was already used with a different request payload."),
        "REV_CHANGED" => ("目标实体版本已变更，请刷新最新修订后重试。", "Target entity revision has changed; refresh latest state and retry."),
        "MISSING_EVIDENCE" => ("缺少必需的可溯源证据引用或被引用来源已撤回。", "Required traceable evidence references are missing or revoked."),
        "BUDGET_LIMIT" => ("当前项目或组织的 AI 运行额度已达上限。", "AI execution budget limit has been reached for this project or organization."),
        _ => ("依赖服务暂时不可用，系统未执行降级放行，请稍后重试。", "Downstream dependency is temporarily unavailable; fail-closed enforced."),
    }
}
fn brain_err(status: StatusCode, error_code: &str, details: Option<Value>) -> Response {
    let (zh, en) = error_bilingual(error_code);
    let mut obj = json!({ "errorCode": error_code, "message": { "zh": zh, "en": en } });
    if let Some(d) = details.filter(|v| v.is_object()) { obj["details"] = d; }
    (status, Json(obj)).into_response()
}

#[derive(Clone, Serialize, Deserialize)]
struct IdemRecord { payload_hash: String, status_u16: u16, response: Value }
#[derive(Clone, Serialize, Deserialize)]
struct StoredArtifact {
    artifact_id: String, artifact_rev: u64, brain_step_code: String, title: Value, format: String, content_markdown: String,
    content_digest: String, evidence_refs: Vec<Value>, source_note_ids: Vec<String>, visibility: String, created_at: String,
}
#[derive(Clone, Serialize, Deserialize)]
struct StoredSubmission {
    submission_id: String, brain_step_code: String, attempt: u64, deliverable_artifact_id: String, deliverable_artifact_rev: u64,
    deliverable_digest: String, submitter_natural_person_id: String, decided: bool, submitted_at: String,
}
#[derive(Clone, Serialize, Deserialize)]
struct BrainSnapshot {
    project_id: String, board_id: String, industry_pack_code: String, preset_key: Option<String>, plan_rev: u64, latest_seq: u64,
    title: Value, default_boundary: String, active_boundary: String, selected_step_codes: Vec<String>, assignments: Vec<Value>,
    step_runs: Vec<Value>, notes: Vec<Value>, edges: Vec<Value>, comments: Vec<Value>, votes: Vec<Value>,
    blocking_objections: Vec<Value>, #[serde(default)] desk_picked_note_ids: Vec<String>,
}
#[derive(Clone, Serialize, Deserialize)]
struct PersistedBrainDoc {
    current: BrainSnapshot, snapshots: BTreeMap<u64, BrainSnapshot>,
    artifacts: Vec<StoredArtifact>, submissions: Vec<StoredSubmission>, idem_cache: HashMap<String, IdemRecord>,
}
struct ActorCtx { user_id: String, explicit_natural_person_id: Option<String>, explicit_user_id: Option<String>, role: Option<String>, display_name: String }

pub(crate) fn is_project_brain_route(method: &Method, segs: &[&str]) -> bool {
    if segs.len() < 3 || segs[0] != "projects" { return false; }
    let tail = &segs[2..];
    if (tail == ["brain"] && *method == Method::GET)
        || (tail == ["brain", "canvas"] && *method == Method::GET)
        || (tail == ["brain", "bootstrap"] && *method == Method::POST)
    {
        return true;
    }
    let norm = if tail.len() >= 2 && tail[0] == "brain" { &tail[1..] } else { tail };
    matches!((method, norm),
        (&Method::GET, ["events" | "template-export"]) | (&Method::POST, ["ai-runs" | "artifacts"])
        | (&Method::POST, ["plans", _, "publish"] | ["boards", _, "commands"] | ["steps", _, "submit"])
        | (&Method::POST, ["submissions", _, "decisions"] | ["releases", _, "execute"] | ["handovers", _, "complete"]))
}

fn extract_actor(headers: &HeaderMap, body: Option<&Value>, locale: &str) -> ActorCtx {
    let hdr_str = |names: &[&str]| names.iter().find_map(|n| headers.get(*n).and_then(|v| v.to_str().ok()).map(str::trim).filter(|s| !s.is_empty()).map(String::from));
    let body_str = |keys: &[&str]| body.and_then(|b| keys.iter().find_map(|k| b.get(*k).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(String::from)));
    let explicit_user = hdr_str(&["x-wsx-user-id", "x-user-id", "x-actor-id"]).or_else(|| body_str(&["actorUserId", "actorId"]));
    let explicit_np = hdr_str(&["x-wsx-natural-person-id", "x-natural-person-id"]).or_else(|| body_str(&["actorNaturalPersonId", "submitterNaturalPersonId", "reviewerNaturalPersonId"]));
    let role = hdr_str(&["x-wsx-actor-role", "x-actor-role"]).or_else(|| body_str(&["actorRole"]));
    let display_name = hdr_str(&["x-wsx-display-name"]).unwrap_or_else(|| if locale == "en" { "Local Consultant" } else { "本地顾问" }.to_string());
    let user_id = explicit_user.clone().unwrap_or_else(|| "user-consultant-lead".to_string());
    ActorCtx { user_id, explicit_natural_person_id: explicit_np, explicit_user_id: explicit_user, role, display_name }
}

fn load_brain(state: &GatewayState, project_id: &str) -> Result<Option<(PersistedBrainDoc, Vec<Value>)>, Response> {
    let conn = state.local_workspace.conn.lock().map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    let row: Option<(String, String)> = conn.query_row("SELECT state_json, events_json FROM local_project_brain_state WHERE project_id = ?1", params![project_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional().map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    let Some((st_raw, ev_raw)) = row else { return Ok(None) };
    let doc = serde_json::from_str(&st_raw).map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    let events = serde_json::from_str(&ev_raw).map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    Ok(Some((doc, events)))
}

fn save_brain(state: &GatewayState, project_id: &str, doc: &PersistedBrainDoc, events: &[Value]) -> Result<(), Response> {
    let st_raw = serde_json::to_string(doc).map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    let ev_raw = serde_json::to_string(events).map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    let now = now_iso8601();
    let conn = state.local_workspace.conn.lock().map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    let _ = conn.execute("INSERT OR IGNORE INTO local_projects VALUES (?1,'guest-local-org',?2,'general','active','[]','[\"chat\",\"whiteboard\",\"transcript\",\"survey\",\"interview\",\"research\"]',?3,?3)", params![project_id, project_id, now]);
    conn.execute("INSERT INTO local_project_brain_state (project_id, state_json, events_json, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(project_id) DO UPDATE SET state_json = excluded.state_json, events_json = excluded.events_json, updated_at = excluded.updated_at", params![project_id, st_raw, ev_raw, now])
        .map_err(|_| brain_err(StatusCode::SERVICE_UNAVAILABLE, "TEMP_UNAVAILABLE", None))?;
    Ok(())
}

fn check_idempotency(doc: &PersistedBrainDoc, op_tag: &str, idem_key: &str, body: &Value) -> Result<Option<Response>, Response> {
    let payload_hash = sha256_hex(&serde_json::to_string(body).unwrap_or_default());
    if let Some(prev) = doc.idem_cache.get(&format!("{op_tag}:{idem_key}")) {
        if prev.payload_hash == payload_hash {
            return Ok(Some((StatusCode::from_u16(prev.status_u16).unwrap_or(StatusCode::OK), Json(prev.response.clone())).into_response()));
        }
        return Err(brain_err(StatusCode::CONFLICT, "KEY_REUSED", Some(json!({ "idempotencyKey": idem_key }))));
    }
    Ok(None)
}
fn require_idem_key<'a>(body: &'a Value, missing_code: &'static str) -> Result<&'a str, Response> {
    body.get("idempotencyKey").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).ok_or_else(|| brain_err(StatusCode::CONFLICT, missing_code, None))
}
async fn prepare_post(req: Request, headers: &HeaderMap, doc: &PersistedBrainDoc, op_tag: &str, idem_err: &'static str, human_only: bool, locale: &str) -> Result<(Value, String, ActorCtx), Response> {
    let body = read_json_body(req).await?;
    let actor = extract_actor(headers, Some(&body), locale);
    if human_only && actor.role.as_deref() == Some("ai_assistant") { return Err(brain_err(StatusCode::FORBIDDEN, "HUMAN_ONLY_AI_FORBIDDEN", None)); }
    let idem_key = require_idem_key(&body, idem_err)?.to_string();
    if let Some(replayed) = check_idempotency(doc, op_tag, &idem_key, &body)? { return Err(replayed); }
    Ok((body, idem_key, actor))
}
fn finish_mutation(state: &GatewayState, project_id: &str, doc: &mut PersistedBrainDoc, events: &[Value], op_tag: &str, idem_key: &str, body: &Value, status: StatusCode, out: Value) -> Response {
    doc.idem_cache.insert(format!("{op_tag}:{idem_key}"), IdemRecord { payload_hash: sha256_hex(&serde_json::to_string(body).unwrap_or_default()), status_u16: status.as_u16(), response: out.clone() });
    if let Err(r) = save_brain(state, project_id, doc, events) { return r; }
    (status, Json(out)).into_response()
}
fn append_event(doc: &mut PersistedBrainDoc, events: &mut Vec<Value>, kind: &str, actor_id: &str, entity_id: &str, rev: u64, visibility: &str, payload: Value, at: &str) -> Value {
    let seq = doc.current.latest_seq + 1;
    doc.current.latest_seq = seq;
    let vis = match visibility { "private_draft" | "consulting_internal" | "joint_project_room" | "client_operations" => visibility, "client_ops" => "client_operations", _ => "joint_project_room" };
    let ev = json!({ "id": format!("evt-{}-{seq}", doc.current.project_id), "projectId": doc.current.project_id, "boardId": doc.current.board_id, "seq": seq, "kind": kind, "actorId": actor_id, "at": at, "entityId": entity_id, "rev": rev.max(1), "payload": payload, "causationId": Value::Null, "visibility": vis, "requiredGrantPurpose": Value::Null });
    events.push(ev.clone());
    doc.snapshots.insert(seq, doc.current.clone());
    ev
}

fn validate_plan_and_assignments(selected_codes: &[String], assignments: &[Value]) -> Result<(), (StatusCode, &'static str, String)> {
    if selected_codes.is_empty() { return Err((StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", "Empty selectedStepCodes".into())); }
    let (mut seen, mut pos_map) = (BTreeSet::new(), HashMap::new());
    for (idx, code) in selected_codes.iter().enumerate() {
        if step_index(code).is_none() || !seen.insert(code.clone()) { return Err((StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", format!("Invalid or duplicate step {code}"))); }
        pos_map.insert(code.as_str(), idx);
    }
    for (idx, code) in selected_codes.iter().enumerate() {
        for anc in transitive_upstream_steps(code) {
            if !seen.contains(anc) || pos_map.get(anc).copied().unwrap_or(0) > idx { return Err((StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", format!("Step {code} violates upstream {anc}"))); }
        }
    }
    let mut by_code = HashMap::new();
    for a in assignments {
        let code = a["brainStepCode"].as_str().unwrap_or("");
        let (owner_role, reviewer_role, backup_role) = (a["ownerRole"].as_str().unwrap_or(""), a["reviewerRole"].as_str().unwrap_or(""), a.get("backupRole").and_then(|v| v.as_str()));
        if !VALID_ROLES.contains(&owner_role) || !VALID_ROLES.contains(&reviewer_role) { return Err((StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", format!("Invalid role on {code}"))); }
        if owner_role == "ai_assistant" || reviewer_role == "ai_assistant" || backup_role == Some("ai_assistant") { return Err((StatusCode::FORBIDDEN, "HUMAN_ONLY_AI_FORBIDDEN", format!("ai_assistant forbidden on {code}"))); }
        let (owner_u, reviewer_u) = (a["ownerUserId"].as_str().unwrap_or("").trim(), a["reviewerUserId"].as_str().unwrap_or("").trim());
        let owner_np = a.get("ownerNaturalPersonId").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or(owner_u);
        let reviewer_np = a.get("reviewerNaturalPersonId").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or(reviewer_u);
        if owner_np.is_empty() || reviewer_np.is_empty() || owner_np == reviewer_np { return Err((StatusCode::FORBIDDEN, "SELF_REVIEW", format!("Self-review forbidden on {code}: {owner_np}"))); }
        let backup_u = a.get("backupOwnerUserId").and_then(|v| v.as_str()).map(str::trim).unwrap_or("");
        if backup_u.is_empty() || backup_u == owner_u { return Err((StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", format!("Distinct backupOwnerUserId required on {code}"))); }
        by_code.insert(code.to_string(), a);
    }
    if selected_codes.iter().any(|c| !by_code.contains_key(c)) { return Err((StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", "Missing step assignment".into())); }
    Ok(())
}

fn default_assignment(code: &str, owner_np: &str, reviewer_np: &str) -> Value {
    json!({ "brainStepCode": code, "ownerUserId": "user-consultant-lead", "ownerNaturalPersonId": owner_np, "ownerRole": "partner_consultant", "reviewerUserId": "user-client-sponsor", "reviewerNaturalPersonId": reviewer_np, "reviewerRole": "sponsor_business_lead", "backupOwnerUserId": "user-frontline-backup", "backupRole": "frontline_backup" })
}
fn build_initial_step_run(a: &Value, is_root_ready: bool, now: &str) -> Value {
    json!({ "brainStepCode": a["brainStepCode"], "state": if is_root_ready { "ready" } else { "blocked" }, "attempt": 0, "ownerUserId": a["ownerUserId"], "ownerNaturalPersonId": a["ownerNaturalPersonId"], "ownerRole": a["ownerRole"], "reviewerUserId": a["reviewerUserId"], "reviewerNaturalPersonId": a["reviewerNaturalPersonId"], "reviewerRole": a["reviewerRole"], "backupOwnerUserId": a["backupOwnerUserId"], "submitterNaturalPersonId": Value::Null, "acceptedByNaturalPersonId": Value::Null, "latestSubmissionId": Value::Null, "deliverableArtifactId": Value::Null, "deliverableArtifactRev": Value::Null, "openBlockingObjectionCount": 0, "evidenceRefs": [], "updatedAt": now })
}
fn unlock_ready_steps(snap: &mut BrainSnapshot, now: &str) {
    let selected: BTreeSet<String> = snap.selected_step_codes.iter().cloned().collect();
    let accepted: BTreeSet<String> = snap.step_runs.iter().filter(|r| r["state"] == "accepted").filter_map(|r| r["brainStepCode"].as_str().map(String::from)).collect();
    for run in &mut snap.step_runs {
        if run["state"] == "blocked" && direct_upstream_steps(run["brainStepCode"].as_str().unwrap_or("")).iter().filter(|u| selected.contains(**u)).all(|u| accepted.contains(*u)) {
            run["state"] = json!("ready"); run["updatedAt"] = json!(now);
        }
    }
}

fn derive_working_actions(snap: &BrainSnapshot) -> Vec<Value> {
    let specs: &[(&str, &str, &str, &str, &str, &[&str])] = &[
        ("clarify_mandate", "明确委托与授权边界", "Clarify Mandate & Governance Boundaries", "对齐发起人目标、数据分级授权与联合推进节奏。", "Align sponsor mandate, tiered data authorization, and joint cadence.", &["01.1", "01.2", "01.3"]),
        ("collect_baseline_evidence", "采集现状基线与数据盘点", "Collect Baseline Evidence & Data Inventory", "还原端到端现状、锁定经营基线并核验数据与系统边界。", "Capture frontline evidence, lock metric baselines, and audit system/data boundaries.", &["02.1", "02.2", "02.3", "03.1", "03.2", "03.3"]),
        ("frame_problem_and_options", "界定核心问题与方案取舍", "Frame Core Problem & Option Trade-Offs", "交叉核验根因反证，对比候选方案并拍板可证伪假设。", "Triangulate root causes, compare candidate options, and sign off falsifiable hypotheses.", &["04.1", "04.2", "04.3"]),
        ("co_design_human_ai_blueprint", "共创人机分工与服务蓝图", "Co-Design Human-AI Service Blueprint", "明确未来态流程、异常升级阈值、人工接管契约与操作手册。", "Design target workflow, exception escalation thresholds, and human takeover protocols.", &["05.1", "05.2", "05.3"]),
        ("verify_sandbox_and_guardrails", "沙箱验证与试点准入核验", "Verify Sandbox Benchmarks & Pilot Guardrails", "签署试点准入、完成离线评测与一线影子回放对账。", "Authorize bounded sandbox, run offline failure benchmarks, and reconcile shadow replay.", &["06.1", "06.2", "06.3"]),
        ("run_controlled_pilot", "运行受控试点与成效核算", "Run Controlled Pilot & Outcome Assessment", "小批量真实样本试运行、异常复核兜底并对账基线给出建议。", "Execute small-batch live trial, audit manual fallbacks, and reconcile outcomes vs. baseline.", &["07.1", "07.2", "07.3"]),
        ("authorize_and_execute_release", "双签放行与生产灰度上线", "Dual-Sign & Execute Staged Production Release", "锁定回滚预案、业务与 IT 双重签署并验证首波灰度稳态。", "Lock rollback window, obtain dual business/IT signoff, and verify staged rollout stability.", &["08.1", "08.2", "08.3"]),
        ("handover_and_review_value", "客户独立接管与价值复盘", "Complete Client Handover & Value Review", "完成值班移交、纯人工无辅助盲演、双签接管与接管后价值复盘。", "Deliver runbooks, pass unassisted blind drill, dual-sign takeover, and review realized value.", &["09.1", "09.2", "09.3", "10.1", "10.2", "10.3"]),
    ];
    let selected: BTreeSet<&str> = snap.selected_step_codes.iter().map(String::as_str).collect();
    let state_by_code: HashMap<&str, &str> = snap.step_runs.iter().filter_map(|r| Some((r["brainStepCode"].as_str()?, r["state"].as_str()?))).collect();
    specs.iter().map(|(key, t_zh, t_en, s_zh, s_en, codes)| {
        let scoped: Vec<&str> = codes.iter().copied().filter(|c| selected.contains(c)).collect();
        if scoped.is_empty() { return json!({ "actionKey": key, "title": { "zh": t_zh, "en": t_en }, "summary": { "zh": s_zh, "en": s_en }, "sourceStepCodes": [], "receivedStepCodes": [], "activeStepCodes": [], "missingStepCodes": [], "status": "not_in_plan" }); }
        let (mut received, mut active, mut missing, mut has_nr, mut has_ip, mut has_ready) = (Vec::new(), Vec::new(), Vec::new(), false, false, false);
        for c in &scoped {
            match state_by_code.get(c).copied().unwrap_or("blocked") {
                "accepted" => received.push(*c),
                st => {
                    missing.push(*c);
                    if st == "needs_review" { has_nr = true; active.push(*c); }
                    else if matches!(st, "drafting" | "submitted" | "returned" | "active") { has_ip = true; active.push(*c); }
                    else if st == "ready" { has_ready = true; active.push(*c); }
                }
            }
        }
        let status = if missing.is_empty() { "complete" } else if has_nr { "needs_review" } else if has_ip || !received.is_empty() { "in_progress" } else if has_ready { "ready" } else { "blocked" };
        json!({ "actionKey": key, "title": { "zh": t_zh, "en": t_en }, "summary": { "zh": s_zh, "en": s_en }, "sourceStepCodes": scoped, "receivedStepCodes": received, "activeStepCodes": active, "missingStepCodes": missing, "status": status })
    }).collect()
}

fn derive_client_summaries(snap: &BrainSnapshot) -> Vec<Value> {
    let specs: &[(&str, &str, &str, &str, &str, &[&str], &[&str])] = &[
        ("problem_statement", "问题陈述与诊断摘要", "Problem Statement", "汇总委托边界、现状基线诊断、数据系统盘点与核心问题界定（阶段 01-04）。", "Synthesizes mandate scope, baseline diagnosis, system boundaries, and problem framing (01-04).", &["01.1", "01.2", "01.3", "02.1", "02.2", "02.3", "03.1", "03.2", "03.3", "04.1", "04.2", "04.3"], &[]),
        ("human_ai_service_blueprint", "人机协作服务蓝图", "Human-AI Service Blueprint", "记录未来态流程、异常分级升级与人工接管操作契约（阶段 05）。", "Documents target human-AI workflow, exception guardrails, and human takeover contract (05).", &["05.1", "05.2", "05.3"], &[]),
        ("authorization_record", "分级授权与放行记录", "Authorization Record", "汇总数据访问授权、限定沙箱准入授权与生产放行双签记录（01.2, 06.1, 08.1-08.2）。", "Tracks data access charter, pilot entry authorization, and dual release signoffs (01.2, 06.1, 08.1-08.2).", &["01.2", "06.1", "08.1", "08.2"], &[]),
        ("controlled_trial_record", "受控试运行与评测记录", "Controlled Trial Record", "汇总离线基准评测、影子回放对账、真实样本试运行与异常闭环处置（06.2-06.3, 07.1-07.2）。", "Captures offline benchmarks, shadow replay reconciliation, live trial receipts, and fallback audits (06.2-06.3, 07.1-07.2).", &["06.2", "06.3", "07.1", "07.2"], &[]),
        ("pilot_conclusion", "试点结论与生产稳态裁定", "Pilot Conclusion", "对照基线核算试点成效、去留建议与首波灰度稳态运行结论（07.3, 08.3）。", "Records baseline-reconciled pilot outcome ruling and first-wave rollout stability verdict (07.3, 08.3).", &["07.3", "08.3"], &[]),
        ("client_handover_sheet", "客户移交单与接管后观察", "Client Handover Sheet", "记录值班手册移交、纯人工盲演、独立接管双签及接管后价值复盘观察（阶段 09 + 10）。", "Records runbook transfer, unassisted blind drill, dual takeover signoff, and post-handover observation (09 + 10).", &["09.1", "09.2", "09.3", "10.1", "10.2", "10.3"], &["10.1", "10.2", "10.3"]),
    ];
    let selected: BTreeSet<&str> = snap.selected_step_codes.iter().map(String::as_str).collect();
    let state_by_code: HashMap<&str, &str> = snap.step_runs.iter().filter_map(|r| Some((r["brainStepCode"].as_str()?, r["state"].as_str()?))).collect();
    specs.iter().map(|(key, t_zh, t_en, s_zh, s_en, codes, obs_codes)| {
        let scoped: Vec<&str> = codes.iter().copied().filter(|c| selected.contains(c)).collect();
        let scoped_obs: Vec<&str> = obs_codes.iter().copied().filter(|c| selected.contains(c)).collect();
        if scoped.is_empty() { return json!({ "recordKey": key, "title": { "zh": t_zh, "en": t_en }, "summary": { "zh": s_zh, "en": s_en }, "sourceStepCodes": [], "receivedStepCodes": [], "missingStepCodes": [], "needsReviewStepCodes": [], "postHandoverObservationReceivedStepCodes": [], "postHandoverObservationMissingStepCodes": [], "status": "not_in_plan" }); }
        let (mut received, mut missing, mut nr) = (Vec::new(), Vec::new(), Vec::new());
        for c in &scoped {
            match state_by_code.get(c).copied().unwrap_or("blocked") {
                "accepted" => received.push(*c),
                st => { missing.push(*c); if st == "needs_review" { nr.push(*c); } }
            }
        }
        let obs_rec: Vec<&str> = scoped_obs.iter().copied().filter(|c| state_by_code.get(c) == Some(&"accepted")).collect();
        let obs_mis: Vec<&str> = scoped_obs.iter().copied().filter(|c| state_by_code.get(c) != Some(&"accepted")).collect();
        let status = if missing.is_empty() { "complete" } else if !nr.is_empty() { "needs_review" } else if !received.is_empty() { "partial" } else { "not_started" };
        json!({ "recordKey": key, "title": { "zh": t_zh, "en": t_en }, "summary": { "zh": s_zh, "en": s_en }, "sourceStepCodes": scoped, "receivedStepCodes": received, "missingStepCodes": missing, "needsReviewStepCodes": nr, "postHandoverObservationReceivedStepCodes": obs_rec, "postHandoverObservationMissingStepCodes": obs_mis, "status": status })
    }).collect()
}

fn project_read_model(snap: &BrainSnapshot) -> Value {
    json!({ "projectId": snap.project_id, "boardId": snap.board_id, "industryPackCode": snap.industry_pack_code, "presetKey": snap.preset_key, "planRev": snap.plan_rev, "latestSeq": snap.latest_seq, "title": snap.title, "activeBoundary": snap.active_boundary, "selectedStepCodes": snap.selected_step_codes, "assignments": snap.assignments, "stepRuns": snap.step_runs, "workingActions": derive_working_actions(snap), "clientSummaryRecords": derive_client_summaries(snap), "notes": snap.notes, "edges": snap.edges, "comments": snap.comments, "votes": snap.votes, "blockingObjections": snap.blocking_objections, "nextCursor": Value::Null })
}
fn has_open_objection_for_step(snap: &BrainSnapshot, step_code: &str) -> bool {
    snap.blocking_objections.iter().any(|o| o["status"] != "resolved" && (o["targetKind"] == "note" || (o["targetKind"] == "brain_step" && o["targetId"] == step_code)))
}
fn adjust_open_objection_counter(snap: &mut BrainSnapshot, target_kind: &str, target_id: &str, delta: i64) {
    let (list, id_field) = if target_kind == "note" { (&mut snap.notes, "id") } else { (&mut snap.step_runs, "brainStepCode") };
    if let Some(item) = list.iter_mut().find(|x| x[id_field].as_str() == Some(target_id)) {
        item["openBlockingObjectionCount"] = json!((item["openBlockingObjectionCount"].as_i64().unwrap_or(0) + delta).max(0));
    }
}
fn validate_evidence_refs(val: Option<&Value>, require_non_empty: bool) -> Result<Vec<Value>, Response> {
    let arr = match val {
        Some(Value::Array(a)) => a.clone(),
        None if !require_non_empty => Vec::new(),
        _ => return Err(brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", None)),
    };
    if require_non_empty && arr.is_empty() { return Err(brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", None)); }
    for item in &arr {
        if item.get("revokedAt").is_some_and(|v| !v.is_null()) { return Err(brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", Some(json!({ "reason": "REVOKED_EVIDENCE" })))); }
        if item["assetId"].as_str().unwrap_or("").trim().is_empty() || !is_sha256_hex(item["sha256Checksum"].as_str().unwrap_or("")) { return Err(brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", None)); }
    }
    Ok(arr)
}
fn validate_blind_drill_markdown(md: &str) -> bool {
    if let Ok(v) = serde_json::from_str::<Value>(md.trim()) {
        let p_ok = v.get("primaryPassed").or_else(|| v.get("primaryScore")).and_then(|x| x.as_u64()) == Some(3) && v.get("primaryTotal").and_then(|x| x.as_u64()).unwrap_or(3) == 3;
        let b_ok = v.get("backupPassed").or_else(|| v.get("backupScore")).and_then(|x| x.as_u64()) == Some(3) && v.get("backupTotal").and_then(|x| x.as_u64()).unwrap_or(3) == 3;
        let hints = v.get("consultantHints").or_else(|| v.get("hintsUsed")).or_else(|| v.get("hints")).and_then(|x| x.as_u64()).unwrap_or(0);
        return p_ok && b_ok && hints == 0 && !v.get("aiAssisted").and_then(|x| x.as_bool()).unwrap_or(false);
    }
    let low = md.to_ascii_lowercase();
    if ["0/3", "1/3", "2/3", "hints: 1", "hints: 2", "hints: 3", "hints=1", "hints=2", "hint_used", "提示: 1", "提示：1"].iter().any(|b| low.contains(b)) { return false; }
    let zero_hint = ["0 hint", "0-hint", "zero-hint", "zero hint", "hints: 0", "hints=0", "unassisted"].iter().any(|k| low.contains(k)) || ["零提示", "无提示", "纯人工"].iter().any(|k| md.contains(k));
    low.matches("3/3").count() >= 2 && zero_hint
}
fn find_note_and_check_rev(notes: &[Value], cmd: &Value) -> Result<(usize, u64), Response> {
    let note_id = cmd["noteId"].as_str().unwrap_or("");
    let idx = notes.iter().position(|n| n["id"] == note_id).ok_or_else(|| brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None))?;
    let cur_rev = notes[idx]["rev"].as_u64().unwrap_or(1);
    if cmd.get("expectedRev").and_then(|v| v.as_u64()).is_some_and(|exp| exp != cur_rev) { return Err(brain_err(StatusCode::CONFLICT, "REV_CHANGED", None)); }
    Ok((idx, cur_rev))
}
fn resolve_actor_np(actor: &ActorCtx, step_run: &Value, default_np: &str) -> String {
    if let Some(np) = &actor.explicit_natural_person_id { return np.clone(); }
    if let Some(uid) = &actor.explicit_user_id {
        if Some(uid.as_str()) == step_run["ownerUserId"].as_str() { return step_run["ownerNaturalPersonId"].as_str().unwrap_or(uid).to_string(); }
        if Some(uid.as_str()) == step_run["reviewerUserId"].as_str() { return step_run["reviewerNaturalPersonId"].as_str().unwrap_or(uid).to_string(); }
        return uid.clone();
    }
    default_np.to_string()
}

fn apply_board_command(doc: &mut PersistedBrainDoc, events: &mut Vec<Value>, board_id: &str, project_id: &str, actor: &ActorCtx, locale: &str, cmd: &Value) -> Result<Value, Response> {
    let (op, now) = (cmd["op"].as_str().unwrap_or(""), now_iso8601());
    match op {
        "create_note" => {
            let note_id = cmd["noteId"].as_str().map(str::trim).unwrap_or("");
            if note_id.is_empty() || doc.current.notes.iter().any(|n| n["id"] == note_id) { return Err(brain_err(StatusCode::CONFLICT, "REV_CHANGED", Some(json!({ "noteId": note_id })))); }
            let ev_refs = validate_evidence_refs(cmd.get("evidenceRefs"), false)?;
            let body_txt = cmd["body"].as_str().unwrap_or("");
            let preview = cmd.get("preview").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| body_txt.chars().take(280).collect());
            let vis = cmd.get("visibility").and_then(|v| v.as_str()).unwrap_or("joint_room");
            let note = json!({
                "id": note_id, "boardId": board_id, "projectId": project_id, "kind": cmd.get("kind").and_then(|v| v.as_str()).unwrap_or("observation"),
                "title": cmd.get("title").and_then(|v| v.as_str()).unwrap_or("Untitled Note"), "preview": preview, "body": body_txt,
                "x": cmd.get("x").and_then(|v| v.as_f64()).unwrap_or(841.0), "y": cmd.get("y").and_then(|v| v.as_f64()).unwrap_or(594.0),
                "width": cmd.get("width").and_then(|v| v.as_f64()).unwrap_or(309.0), "height": cmd.get("height").and_then(|v| v.as_f64()).unwrap_or(231.0),
                "rotationDeg": cmd.get("rotationDeg").and_then(|v| v.as_f64()).unwrap_or(0.0).clamp(-3.0, 3.0), "sheetIndex": cmd.get("sheetIndex").and_then(|v| v.as_u64()).unwrap_or(0),
                "authorId": actor.user_id, "authorDisplayName": actor.display_name, "visibility": vis, "rev": 1, "archivedAt": Value::Null,
                "evidenceRefs": ev_refs, "sourceRevLinks": cmd.get("sourceRevLinks").and_then(|v| v.as_array()).cloned().unwrap_or_default(),
                "voteUserIds": [], "commentCount": 0, "openBlockingObjectionCount": 0, "createdAt": now, "updatedAt": now,
            });
            doc.current.notes.push(note.clone());
            Ok(append_event(doc, events, "board.note_created", &actor.user_id, note_id, 1, vis, json!({ "note": note }), &now))
        }
        "update_note" | "move_note" | "archive_note" | "delete_note" => {
            let (idx, cur_rev) = find_note_and_check_rev(&doc.current.notes, cmd)?;
            if op == "update_note" {
                if let Some(ev_val) = cmd.get("evidenceRefs") { doc.current.notes[idx]["evidenceRefs"] = json!(validate_evidence_refs(Some(ev_val), false)?); }
                for k in ["kind", "title", "preview", "body", "visibility", "sourceRevLinks"] { if let Some(val) = cmd.get(k) { doc.current.notes[idx][k] = val.clone(); } }
            } else if op == "move_note" {
                for k in ["x", "y", "width", "height", "rotationDeg", "sheetIndex"] { if let Some(val) = cmd.get(k) { doc.current.notes[idx][k] = val.clone(); } }
            } else {
                doc.current.notes[idx]["archivedAt"] = json!(now);
            }
            let next_rev = cur_rev + 1;
            doc.current.notes[idx]["rev"] = json!(next_rev);
            doc.current.notes[idx]["updatedAt"] = json!(now);
            let (note_id, vis) = (cmd["noteId"].as_str().unwrap_or(""), doc.current.notes[idx]["visibility"].as_str().unwrap_or("joint_room").to_string());
            let (ev_kind, payload) = match op {
                "update_note" => ("board.note_updated", json!({ "note": doc.current.notes[idx].clone() })),
                "move_note" => ("board.note_moved", json!({ "noteId": note_id, "x": doc.current.notes[idx]["x"].clone(), "y": doc.current.notes[idx]["y"].clone() })),
                _ => ("board.note_archived", json!({ "noteId": note_id })),
            };
            Ok(append_event(doc, events, ev_kind, &actor.user_id, note_id, next_rev, &vis, payload, &now))
        }
        "create_edge" => {
            let (edge_id, kind) = (cmd["edgeId"].as_str().map(str::trim).unwrap_or(""), cmd.get("kind").and_then(|v| v.as_str()).unwrap_or("related"));
            let (from_id, to_id) = (cmd["fromNoteId"].as_str().map(str::trim).unwrap_or(""), cmd["toNoteId"].as_str().map(str::trim).unwrap_or(""));
            if edge_id.is_empty() || from_id.is_empty() || to_id.is_empty() || from_id == to_id { return Err(brain_err(StatusCode::CONFLICT, "REV_CHANGED", Some(json!({ "reason": "SELF_LOOP" })))); }
            if !doc.current.notes.iter().any(|n| n["id"] == from_id) || !doc.current.notes.iter().any(|n| n["id"] == to_id) { return Err(brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None)); }
            let src_rev = cmd.get("sourceRev").and_then(|v| v.as_u64());
            if kind == "reference" && src_rev.unwrap_or(0) == 0 { return Err(brain_err(StatusCode::CONFLICT, "REV_CHANGED", Some(json!({ "reason": "MISSING_SOURCE_REV" })))); }
            if doc.current.edges.iter().any(|e| e["id"] == edge_id || (e["kind"] == kind && e["fromNoteId"] == from_id && e["toNoteId"] == to_id && (kind != "reference" || e.get("sourceRev").and_then(|v| v.as_u64()) == src_rev))) {
                return Err(brain_err(StatusCode::CONFLICT, "REV_CHANGED", Some(json!({ "reason": "DUPLICATE_EDGE" }))));
            }
            let mut edge = json!({ "id": edge_id, "boardId": board_id, "projectId": project_id, "kind": kind, "fromNoteId": from_id, "toNoteId": to_id, "label": cmd.get("label").filter(|v| v.is_string()).cloned().unwrap_or(Value::Null), "createdBy": actor.user_id, "createdAt": now });
            if kind == "reference" { edge["sourceRev"] = json!(src_rev.unwrap()); }
            doc.current.edges.push(edge.clone());
            let vis = doc.current.active_boundary.clone();
            Ok(append_event(doc, events, "board.edge_created", &actor.user_id, edge_id, 1, &vis, json!({ "edge": edge }), &now))
        }
        "remove_edge" | "delete_edge" => {
            let edge_id = cmd["edgeId"].as_str().unwrap_or("");
            let idx = doc.current.edges.iter().position(|e| e["id"] == edge_id).ok_or_else(|| brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None))?;
            doc.current.edges.remove(idx);
            let vis = doc.current.active_boundary.clone();
            Ok(append_event(doc, events, "board.edge_removed", &actor.user_id, edge_id, 1, &vis, json!({ "edgeId": edge_id }), &now))
        }
        "add_comment" => {
            let (comment_id, note_id) = (cmd["commentId"].as_str().unwrap_or(""), cmd["noteId"].as_str().unwrap_or(""));
            let n_idx = doc.current.notes.iter().position(|n| n["id"] == note_id).ok_or_else(|| brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None))?;
            let pinned_rev = cmd.get("pinnedNoteRev").and_then(|v| v.as_u64()).unwrap_or_else(|| doc.current.notes[n_idx]["rev"].as_u64().unwrap_or(1));
            let comment = json!({ "id": comment_id, "noteId": note_id, "boardId": board_id, "projectId": project_id, "authorId": actor.user_id, "authorDisplayName": actor.display_name, "body": cmd["body"].as_str().unwrap_or(""), "pinnedNoteRev": pinned_rev, "createdAt": now, "resolvedAt": Value::Null });
            doc.current.comments.push(comment.clone());
            doc.current.notes[n_idx]["commentCount"] = json!(doc.current.notes[n_idx]["commentCount"].as_u64().unwrap_or(0) + 1);
            let vis = doc.current.active_boundary.clone();
            Ok(append_event(doc, events, "board.comment_added", &actor.user_id, comment_id, 1, &vis, json!({ "comment": comment }), &now))
        }
        "record_vote" | "vote_note" | "unvote_note" | "remove_vote" => {
            let note_id = cmd["noteId"].as_str().unwrap_or("");
            let n_idx = doc.current.notes.iter().position(|n| n["id"] == note_id).ok_or_else(|| brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None))?;
            let vote_user = cmd.get("userId").and_then(|v| v.as_str()).unwrap_or(&actor.user_id);
            let is_unvote = matches!(op, "unvote_note" | "remove_vote") || cmd.get("unvote").and_then(|v| v.as_bool()) == Some(true);
            if is_unvote {
                doc.current.votes.retain(|v| !(v["noteId"] == note_id && v["userId"] == vote_user));
                if let Some(arr) = doc.current.notes[n_idx]["voteUserIds"].as_array_mut() { arr.retain(|u| u.as_str() != Some(vote_user)); }
            } else if !doc.current.votes.iter().any(|v| v["noteId"] == note_id && v["userId"] == vote_user) {
                doc.current.votes.push(json!({ "noteId": note_id, "boardId": board_id, "projectId": project_id, "userId": vote_user, "createdAt": now }));
                if let Some(arr) = doc.current.notes[n_idx]["voteUserIds"].as_array_mut() { arr.push(json!(vote_user)); }
            }
            let vis = doc.current.active_boundary.clone();
            Ok(append_event(doc, events, "board.vote_recorded", vote_user, note_id, 1, &vis, json!({ "noteId": note_id, "userId": vote_user, "unvoted": is_unvote, "autoPromotesDecision": false }), &now))
        }
        "raise_blocking_objection" => {
            if actor.role.as_deref() == Some("ai_assistant") { return Err(brain_err(StatusCode::FORBIDDEN, "HUMAN_ONLY_AI_FORBIDDEN", None)); }
            let (obj_id, target_kind, target_id) = (cmd["objectionId"].as_str().unwrap_or(""), cmd.get("targetKind").and_then(|v| v.as_str()).unwrap_or("note"), cmd["targetId"].as_str().unwrap_or(""));
            let exists = if target_kind == "note" { doc.current.notes.iter().any(|n| n["id"] == target_id) } else { doc.current.step_runs.iter().any(|r| r["brainStepCode"] == target_id) };
            if obj_id.is_empty() || !exists { return Err(brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None)); }
            let objection = json!({
                "id": obj_id, "projectId": project_id, "boardId": board_id, "targetKind": target_kind, "targetId": target_id, "status": "open",
                "reason": cmd.get("reason").and_then(|v| v.as_str()).unwrap_or("Blocking objection"), "raisedByUserId": actor.user_id,
                "backupApproverUserId": cmd.get("backupApproverUserId").filter(|v| v.is_string()).cloned().unwrap_or(Value::Null),
                "ownerUserId": cmd.get("ownerUserId").and_then(|v| v.as_str()).unwrap_or("user-consultant-lead"),
                "ownerResponse": Value::Null, "ownerRespondedAt": Value::Null, "resolvedByUserId": Value::Null, "resolutionSummary": Value::Null, "createdAt": now, "resolvedAt": Value::Null,
            });
            doc.current.blocking_objections.push(objection.clone());
            adjust_open_objection_counter(&mut doc.current, target_kind, target_id, 1);
            let vis = doc.current.active_boundary.clone();
            Ok(append_event(doc, events, "board.objection_raised", &actor.user_id, obj_id, 1, &vis, json!({ "objection": objection }), &now))
        }
        "respond_blocking_objection" => {
            if actor.role.as_deref() == Some("ai_assistant") { return Err(brain_err(StatusCode::FORBIDDEN, "HUMAN_ONLY_AI_FORBIDDEN", None)); }
            let obj_id = cmd["objectionId"].as_str().unwrap_or("");
            let idx = doc.current.blocking_objections.iter().position(|o| o["id"] == obj_id).ok_or_else(|| brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None))?;
            let resp_txt = cmd["ownerResponse"].as_str().map(str::trim).unwrap_or("");
            if doc.current.blocking_objections[idx]["status"] == "resolved" || resp_txt.is_empty() { return Err(brain_err(StatusCode::CONFLICT, "BLOCKING_OBJECTION_OPEN", None)); }
            doc.current.blocking_objections[idx]["status"] = json!("owner_responded");
            doc.current.blocking_objections[idx]["ownerResponse"] = json!(resp_txt);
            doc.current.blocking_objections[idx]["ownerRespondedAt"] = json!(now);
            let vis = doc.current.active_boundary.clone();
            Ok(append_event(doc, events, "board.objection_responded", &actor.user_id, obj_id, 2, &vis, json!({ "objectionId": obj_id, "ownerResponse": resp_txt }), &now))
        }
        "resolve_blocking_objection" => {
            if actor.role.as_deref() == Some("ai_assistant") { return Err(brain_err(StatusCode::FORBIDDEN, "HUMAN_ONLY_AI_FORBIDDEN", Some(json!({ "reason": "AI_CANNOT_RESOLVE" })))); }
            let obj_id = cmd["objectionId"].as_str().unwrap_or("");
            let idx = doc.current.blocking_objections.iter().position(|o| o["id"] == obj_id).ok_or_else(|| brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None))?;
            let obj = &doc.current.blocking_objections[idx];
            let (status, owner_resp) = (obj["status"].as_str().unwrap_or(""), obj["ownerResponse"].as_str().unwrap_or("").trim());
            let (owner_uid, raiser_uid, backup_uid) = (obj["ownerUserId"].as_str().unwrap_or("").trim(), obj["raisedByUserId"].as_str().unwrap_or("").trim(), obj["backupApproverUserId"].as_str().map(str::trim));
            if status != "owner_responded" || owner_resp.is_empty() { return Err(brain_err(StatusCode::CONFLICT, "BLOCKING_OBJECTION_OPEN", Some(json!({ "reason": "MISSING_OWNER_RESPONSE" })))); }
            if actor.user_id == owner_uid || (actor.user_id != raiser_uid && backup_uid != Some(actor.user_id.as_str())) { return Err(brain_err(StatusCode::CONFLICT, "BLOCKING_OBJECTION_OPEN", Some(json!({ "reason": "NON_SELF_DISMISSIBLE" })))); }
            let summary = cmd.get("resolutionSummary").and_then(|v| v.as_str()).unwrap_or("Resolved");
            let (t_kind, t_id) = (obj["targetKind"].as_str().unwrap_or("note").to_string(), obj["targetId"].as_str().unwrap_or("").to_string());
            doc.current.blocking_objections[idx]["status"] = json!("resolved");
            doc.current.blocking_objections[idx]["resolvedByUserId"] = json!(actor.user_id);
            doc.current.blocking_objections[idx]["resolutionSummary"] = json!(summary);
            doc.current.blocking_objections[idx]["resolvedAt"] = json!(now);
            adjust_open_objection_counter(&mut doc.current, &t_kind, &t_id, -1);
            let vis = doc.current.active_boundary.clone();
            Ok(append_event(doc, events, "board.objection_resolved", &actor.user_id, obj_id, 3, &vis, json!({ "objectionId": obj_id, "resolutionSummary": summary }), &now))
        }
        "pick_notes" | "pick_desk_notes" => {
            let picked: Vec<String> = cmd.get("pickedNoteIds").or_else(|| cmd.get("noteIds")).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            if let Some(nid) = picked.iter().find(|id| !doc.current.notes.iter().any(|n| n["id"] == id.as_str() && n["archivedAt"].is_null())) {
                return Err(brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", Some(json!({ "noteId": nid }))));
            }
            doc.current.desk_picked_note_ids = picked.clone();
            Ok(append_event(doc, events, "board.note_updated", &actor.user_id, board_id, 1, "private_draft", json!({ "deskPickedNoteIds": picked }), &now))
        }
        "synthesize_desk_notes" | "synthesize_notes" => {
            let picked: Vec<String> = cmd.get("pickedNoteIds").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_else(|| doc.current.desk_picked_note_ids.clone());
            if picked.is_empty() { return Err(brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", None)); }
            let (mut src_links, mut ev_refs, mut titles) = (Vec::new(), Vec::new(), Vec::new());
            for nid in &picked {
                let n = doc.current.notes.iter().find(|n| n["id"] == nid.as_str() && n["archivedAt"].is_null()).ok_or_else(|| brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", Some(json!({ "noteId": nid }))))?;
                src_links.push(json!({ "sourceNoteId": nid, "sourceRev": n["rev"].as_u64().unwrap_or(1) }));
                if let Some(arr) = n["evidenceRefs"].as_array() { ev_refs.extend(arr.iter().cloned()); }
                titles.push(n["title"].as_str().unwrap_or(nid).to_string());
            }
            let new_id = cmd.get("noteId").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| format!("note-desk-{}", &Uuid::new_v4().simple().to_string()[..8]));
            let synth_body = if locale == "en" { format!("Co-Creation Desk Synthesis ({}): {}", picked.len(), titles.join(" + ")) } else { format!("共创桌归纳草稿（{} 条便签）：{}", picked.len(), titles.join(" + ")) };
            let note = json!({
                "id": new_id, "boardId": board_id, "projectId": project_id, "kind": cmd.get("kind").and_then(|v| v.as_str()).unwrap_or("idea"),
                "title": cmd.get("title").and_then(|v| v.as_str()).unwrap_or(if locale == "en" { "Co-Creation Synthesis" } else { "共创桌综合草稿" }),
                "preview": synth_body.chars().take(280).collect::<String>(), "body": synth_body,
                "x": cmd.get("x").and_then(|v| v.as_f64()).unwrap_or(841.0), "y": cmd.get("y").and_then(|v| v.as_f64()).unwrap_or(594.0),
                "width": 309.0, "height": 231.0, "rotationDeg": 0.0, "sheetIndex": 0, "authorId": actor.user_id, "authorDisplayName": actor.display_name,
                "visibility": "private_draft", "rev": 1, "archivedAt": Value::Null, "evidenceRefs": ev_refs, "sourceRevLinks": src_links,
                "voteUserIds": [], "commentCount": 0, "openBlockingObjectionCount": 0, "createdAt": now, "updatedAt": now,
            });
            doc.current.notes.push(note.clone());
            Ok(append_event(doc, events, "board.note_created", &actor.user_id, &new_id, 1, "private_draft", json!({ "note": note }), &now))
        }
        _ => Err(brain_err(StatusCode::CONFLICT, "REV_CHANGED", Some(json!({ "unsupportedOp": op })))),
    }
}

pub(crate) async fn handle_project_brain_request(state: &GatewayState, method: &Method, segs: &[&str], query: &HashMap<String, String>, locale: &str, req: Request) -> Response {
    let project_id = segs[1].trim();
    if project_id.is_empty() { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
    let (tail, headers) = (&segs[2..], req.headers().clone());

    if *method == Method::POST && tail == ["brain", "bootstrap"] {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let idem_key = match require_idem_key(&body, "INVALID_DAG_DEPENDENCY") { Ok(k) => k, Err(r) => return r };
        if let Some((existing_doc, _)) = match load_brain(state, project_id) { Ok(v) => v, Err(r) => return r } {
            if let Some(replayed) = match check_idempotency(&existing_doc, "bootstrap", idem_key, &body) { Ok(v) => v, Err(r) => return r } { return replayed; }
            return brain_err(StatusCode::CONFLICT, "KEY_REUSED", Some(json!({ "reason": "ALREADY_BOOTSTRAPPED" })));
        }
        let (pack_code, preset_key, boundary) = (body.get("industryPackCode").and_then(|v| v.as_str()).unwrap_or("S00"), body.get("presetKey").and_then(|v| v.as_str()).unwrap_or(""), body.get("defaultBoundary").and_then(|v| v.as_str()).unwrap_or("joint_project_room"));
        let Some(selected_codes) = preset_step_codes(preset_key).filter(|_| is_valid_pack_code(pack_code) && is_valid_boundary(boundary)) else { return brain_err(StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", None) };
        let title_zh = body.get("title").and_then(|t| t["zh"].as_str()).filter(|s| !s.trim().is_empty()).unwrap_or("项目大脑工作空间");
        let title_en = body.get("title").and_then(|t| t["en"].as_str()).filter(|s| !s.trim().is_empty()).unwrap_or("Project Brain Engagement");
        let top_owner_np = body.get("ownerNaturalPersonId").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("np-consultant-lead");
        let top_rev_np = body.get("reviewerNaturalPersonId").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("np-client-sponsor");
        if top_owner_np == top_rev_np { return brain_err(StatusCode::FORBIDDEN, "SELF_REVIEW", Some(json!({ "naturalPersonId": top_owner_np }))); }
        let mut assign_by_code: HashMap<String, Value> = body.get("initialAssignments").and_then(|v| v.as_array()).map(|arr| arr.iter().filter_map(|i| Some((i["brainStepCode"].as_str()?.to_string(), i.clone()))).collect()).unwrap_or_default();
        let assignments: Vec<Value> = selected_codes.iter().map(|c| assign_by_code.remove(c).unwrap_or_else(|| default_assignment(c, top_owner_np, top_rev_np))).collect();
        if let Err((st, code, msg)) = validate_plan_and_assignments(&selected_codes, &assignments) { return brain_err(st, code, Some(json!({ "detail": msg }))); }
        let (now, board_id) = (now_iso8601(), format!("board-{project_id}"));
        let step_runs = assignments.iter().map(|a| build_initial_step_run(a, direct_upstream_steps(a["brainStepCode"].as_str().unwrap_or("")).is_empty(), &now)).collect();
        let mut doc = PersistedBrainDoc {
            current: BrainSnapshot {
                project_id: project_id.to_string(), board_id: board_id.clone(), industry_pack_code: pack_code.to_string(), preset_key: Some(preset_key.to_string()),
                plan_rev: 1, latest_seq: 0, title: json!({ "zh": title_zh, "en": title_en }), default_boundary: boundary.to_string(), active_boundary: boundary.to_string(),
                selected_step_codes: selected_codes.clone(), assignments, step_runs, notes: Vec::new(), edges: Vec::new(), comments: Vec::new(),
                votes: Vec::new(), blocking_objections: Vec::new(), desk_picked_note_ids: Vec::new(),
            },
            snapshots: BTreeMap::new(), artifacts: Vec::new(), submissions: Vec::new(), idem_cache: HashMap::new(),
        };
        let (actor, mut events) = (extract_actor(&headers, Some(&body), locale), Vec::new());
        append_event(&mut doc, &mut events, "engagement.bootstrapped", &actor.user_id, project_id, 1, boundary, json!({ "presetKey": preset_key, "planRev": 1, "selectedStepCount": selected_codes.len() }), &now);
        let out = json!({ "projectId": project_id, "boardId": board_id, "planRev": 1, "presetKey": preset_key, "selectedStepCodes": selected_codes, "latestSeq": doc.current.latest_seq, "bootstrappedAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "bootstrap", idem_key, &body, StatusCode::CREATED, out);
    }

    if *method == Method::GET && tail == ["brain", "canvas"] {
        return match load_brain(state, project_id) {
            Ok(Some((doc, _))) => Json(json!({
                "projectId": doc.current.project_id,
                "boardId": doc.current.board_id,
                "bootstrapped": true,
                "activeBoundary": doc.current.active_boundary,
                "latestSeq": doc.current.latest_seq,
                "notes": doc.current.notes,
                "edges": doc.current.edges,
                "comments": doc.current.comments,
                "votes": doc.current.votes,
            }))
            .into_response(),
            Ok(None) => Json(json!({
                "projectId": project_id,
                "boardId": format!("board-{project_id}"),
                "bootstrapped": false,
                "activeBoundary": "joint_project_room",
                "latestSeq": 0,
                "notes": [],
                "edges": [],
                "comments": [],
                "votes": [],
            }))
            .into_response(),
            Err(r) => r,
        };
    }

    let Some((mut doc, mut events)) = (match load_brain(state, project_id) { Ok(v) => v, Err(r) => return r }) else { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None) };

    if *method == Method::GET && tail == ["brain"] {
        if let Some(raw_seq) = query.get("asOfSeq").or_else(|| query.get("atSeq")) {
            let Ok(target_seq) = raw_seq.trim().parse::<u64>() else { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None) };
            if let Some((_, hist_snap)) = doc.snapshots.range(..=target_seq).next_back() { return Json(project_read_model(hist_snap)).into_response(); }
            return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", Some(json!({ "asOfSeq": target_seq })));
        }
        return Json(project_read_model(&doc.current)).into_response();
    }

    let norm = if tail.len() >= 2 && tail[0] == "brain" { &tail[1..] } else { tail };

    if *method == Method::GET && norm == ["events"] {
        let after_seq = query.get("afterSeq").and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let limit = query.get("limit").and_then(|s| s.parse::<usize>().ok()).unwrap_or(100).clamp(1, 500);
        let filtered: Vec<Value> = events.iter().filter(|e| e["seq"].as_u64().unwrap_or(0) > after_seq).cloned().collect();
        let has_more = filtered.len() > limit;
        let items: Vec<Value> = filtered.into_iter().take(limit).collect();
        return Json(json!({ "items": items, "latestSeq": doc.current.latest_seq, "hasMore": has_more })).into_response();
    }

    if *method == Method::GET && norm == ["template-export"] {
        let board_sheet_count = doc.current.notes.iter().filter_map(|n| n["sheetIndex"].as_u64()).max().map_or(1, |idx| idx + 1).max(1);
        let assign_map: HashMap<&str, &Value> = doc.current.assignments.iter().filter_map(|a| Some((a["brainStepCode"].as_str()?, a))).collect();
        let role_slots: Vec<Value> = doc.current.selected_step_codes.iter().map(|code| {
            let a = assign_map.get(code.as_str());
            let owner_role = a.and_then(|x| x["ownerRole"].as_str()).filter(|r| *r != "ai_assistant").unwrap_or("partner_consultant");
            let reviewer_role = a.and_then(|x| x["reviewerRole"].as_str()).filter(|r| *r != "ai_assistant" && *r != owner_role)
                .unwrap_or(if owner_role == "sponsor_business_lead" { "client_it_data_owner" } else { "sponsor_business_lead" });
            let backup_role = a.and_then(|x| x.get("backupRole").and_then(|v| v.as_str())).filter(|r| *r != "ai_assistant").unwrap_or("frontline_backup");
            json!({ "brainStepCode": code, "ownerRole": owner_role, "reviewerRole": reviewer_role, "backupRole": backup_role })
        }).collect();
        return Json(json!({ "schemaVersion": 1, "industryPackCode": doc.current.industry_pack_code, "presetKey": doc.current.preset_key, "title": doc.current.title, "defaultBoundary": doc.current.default_boundary, "selectedStepCodes": doc.current.selected_step_codes, "roleSlots": role_slots, "boardSheetCount": board_sheet_count })).into_response();
    }

    if *method == Method::POST && norm.len() == 3 && norm[0] == "plans" && norm[2] == "publish" {
        let Ok(target_rev) = norm[1].parse::<u64>() else { return brain_err(StatusCode::CONFLICT, "REV_CHANGED", None) };
        let (body, idem_key, actor) = match prepare_post(req, &headers, &doc, "publish_plan", "INVALID_DAG_DEPENDENCY", true, locale).await { Ok(v) => v, Err(r) => return r };
        if body.get("expectedPrevPlanRev").and_then(|v| v.as_u64()) != Some(doc.current.plan_rev) || target_rev != doc.current.plan_rev + 1 { return brain_err(StatusCode::CONFLICT, "REV_CHANGED", None); }
        let selected_codes: Vec<String> = body.get("selectedStepCodes").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let assignments = body.get("assignments").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        if let Err((st, code, msg)) = validate_plan_and_assignments(&selected_codes, &assignments) { return brain_err(st, code, Some(json!({ "detail": msg }))); }
        let now = now_iso8601();
        let mut prev_runs: HashMap<String, Value> = doc.current.step_runs.drain(..).filter_map(|r| Some((r["brainStepCode"].as_str()?.to_string(), r))).collect();
        doc.current.step_runs = assignments.iter().map(|a| {
            let c = a["brainStepCode"].as_str().unwrap_or("");
            if let Some(mut existing) = prev_runs.remove(c) {
                for k in ["ownerUserId", "ownerNaturalPersonId", "ownerRole", "reviewerUserId", "reviewerNaturalPersonId", "reviewerRole", "backupOwnerUserId"] { existing[k] = a[k].clone(); }
                existing
            } else { build_initial_step_run(a, direct_upstream_steps(c).is_empty(), &now) }
        }).collect();
        doc.current.plan_rev = target_rev;
        doc.current.preset_key = body.get("presetKey").and_then(|v| v.as_str()).map(String::from);
        doc.current.selected_step_codes = selected_codes.clone();
        doc.current.assignments = assignments;
        unlock_ready_steps(&mut doc.current, &now);
        let boundary = doc.current.active_boundary.clone();
        append_event(&mut doc, &mut events, "plan.published", &actor.user_id, project_id, target_rev, &boundary, json!({ "planRev": target_rev, "changeReason": body.get("changeReason").cloned().unwrap_or(Value::Null) }), &now);
        let out = json!({ "projectId": project_id, "planRev": target_rev, "selectedStepCodes": selected_codes, "latestSeq": doc.current.latest_seq, "publishedBy": actor.user_id, "publishedAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "publish_plan", &idem_key, &body, StatusCode::OK, out);
    }

    if *method == Method::POST && norm.len() == 3 && norm[0] == "boards" && norm[2] == "commands" {
        let board_id = norm[1];
        if board_id != doc.current.board_id { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
        let (body, idem_key, actor) = match prepare_post(req, &headers, &doc, "board_cmd", "REV_CHANGED", false, locale).await { Ok(v) => v, Err(r) => return r };
        if body.get("baseSeq").and_then(|v| v.as_u64()).is_some_and(|b| b > doc.current.latest_seq) {
            return brain_err(StatusCode::CONFLICT, "REV_CHANGED", Some(json!({ "latestSeq": doc.current.latest_seq })));
        }
        let Some(commands) = body.get("commands").and_then(|v| v.as_array()).filter(|a| !a.is_empty()) else { return brain_err(StatusCode::CONFLICT, "REV_CHANGED", None) };
        let mut emitted = Vec::with_capacity(commands.len());
        for cmd in commands {
            match apply_board_command(&mut doc, &mut events, board_id, project_id, &actor, locale, cmd) {
                Ok(ev) => emitted.push(ev),
                Err(resp) => return resp,
            }
        }
        let out = json!({ "boardId": board_id, "appliedSeq": doc.current.latest_seq, "events": emitted });
        return finish_mutation(state, project_id, &mut doc, &events, "board_cmd", &idem_key, &body, StatusCode::OK, out);
    }

    if *method == Method::POST && norm == ["ai-runs"] {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let step_code = body["brainStepCode"].as_str().unwrap_or("");
        if step_index(step_code).is_none() { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
        if step_code == "09.2" || step_code == "09.3" {
            return brain_err(StatusCode::FORBIDDEN, "HUMAN_ONLY_AI_FORBIDDEN", Some(json!({ "reasonCode": "AI_FORBIDDEN_ON_RELEASE_GATE", "gate": "AI_FORBIDDEN_ON_RELEASE_GATE", "brainStepCode": step_code, "llmCalls": 0 })));
        }
        let idem_key = match require_idem_key(&body, "KEY_REUSED") { Ok(k) => k, Err(r) => return r };
        if let Some(replayed) = match check_idempotency(&doc, "ai_run", idem_key, &body) { Ok(v) => v, Err(r) => return r } { return replayed; }
        if body.get("boardId").and_then(|v| v.as_str()).unwrap_or(&doc.current.board_id) != doc.current.board_id { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
        let (mode, scope) = (body.get("mode").and_then(|v| v.as_str()).unwrap_or("workshop_assistant"), body.get("scope").and_then(|v| v.as_str()).unwrap_or("picked_only"));
        let boundary = body.get("boundary").and_then(|v| v.as_str()).unwrap_or(&doc.current.active_boundary);
        if !is_valid_boundary(boundary) { return brain_err(StatusCode::FORBIDDEN, "SCOPE_WIDENING_FORBIDDEN", None); }
        let instruction = body["instruction"].as_str().map(str::trim).unwrap_or("");
        if instruction.is_empty() { return brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", None); }
        let picked_ev = match validate_evidence_refs(body.get("pickedEvidenceRefs"), false) { Ok(v) => v, Err(r) => return r };
        let picked_ids: Vec<String> = body.get("pickedNoteIds").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let scoped_notes: Vec<Value> = match scope {
            "picked_only" => {
                if picked_ids.is_empty() && picked_ev.is_empty() { return brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", None); }
                let mut list = Vec::new();
                for pid in &picked_ids {
                    let Some(n) = doc.current.notes.iter().find(|n| n["id"] == pid.as_str() && n["archivedAt"].is_null()) else { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", Some(json!({ "noteId": pid }))) };
                    if boundary == "client_operations" && n["visibility"] == "private_draft" { return brain_err(StatusCode::FORBIDDEN, "SCOPE_WIDENING_FORBIDDEN", None); }
                    list.push(n.clone());
                }
                list
            }
            "full_canvas" => doc.current.notes.iter().filter(|n| n["archivedAt"].is_null() && !(boundary == "client_operations" && n["visibility"] == "private_draft")).cloned().collect(),
            _ => return brain_err(StatusCode::FORBIDDEN, "SCOPE_WIDENING_FORBIDDEN", None),
        };
        let scoped_ids: Vec<String> = scoped_notes.iter().filter_map(|n| n["id"].as_str().map(String::from)).collect();
        let ctx_lines: Vec<String> = scoped_notes.iter().map(|n| format!("- [{}] {}: {}", n["id"].as_str().unwrap_or(""), n["title"].as_str().unwrap_or(""), n["body"].as_str().unwrap_or(""))).collect();
        let user_prompt = format!("Step: {step_code}\nScope: {scope}\nInstruction: {instruction}\nGrounded Notes:\n{}", ctx_lines.join("\n"));
        let sys_prompt = if locale == "en" { "You are a grounded Project Brain assistant. Synthesize ONLY the provided scoped notes." } else { "你是项目大脑实证助手，仅基于所提供的限定范围便签与证据进行综合草拟，严禁引入范围外信息。" };
        let (draft_zh, draft_en, model_id) = if let Some((reply, mid, _)) = invoke_local_llm(state, sys_prompt, &user_prompt).await {
            (reply.clone(), reply, mid)
        } else {
            let titles: Vec<&str> = scoped_notes.iter().filter_map(|n| n["title"].as_str()).collect();
            let joined = if titles.is_empty() { "evidence".to_string() } else { titles.join("; ") };
            (format!("【步骤 {step_code} 私有草稿 ({scope})】基于 {} 条限定材料（{}）：{}", scoped_notes.len(), joined, instruction),
             format!("[Step {step_code} Private Draft ({scope})] Grounded in {} scoped note(s) ({}): {}", scoped_notes.len(), joined, instruction),
             "deterministic-local-fallback".to_string())
        };
        let (actor, now, ai_run_id) = (extract_actor(&headers, Some(&body), locale), now_iso8601(), format!("airun-{}", Uuid::new_v4().simple()));
        append_event(&mut doc, &mut events, "ai_run.created", &actor.user_id, &ai_run_id, 1, "private_draft", json!({ "aiRunId": ai_run_id, "brainStepCode": step_code, "mode": mode, "scope": scope, "scopedNoteIds": scoped_ids, "modelId": model_id, "synthesis": { "zh": draft_zh, "en": draft_en }, "draftText": if locale == "en" { draft_en } else { draft_zh } }), &now);
        let out = json!({ "aiRunId": ai_run_id, "projectId": project_id, "brainStepCode": step_code, "mode": mode, "scope": scope, "draftVisibility": "private_draft", "latestSeq": doc.current.latest_seq, "createdAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "ai_run", idem_key, &body, StatusCode::CREATED, out);
    }

    if *method == Method::POST && norm == ["artifacts"] {
        let (body, idem_key, actor) = match prepare_post(req, &headers, &doc, "artifact", "KEY_REUSED", false, locale).await { Ok(v) => v, Err(r) => return r };
        let step_code = body["brainStepCode"].as_str().unwrap_or("");
        if !doc.current.selected_step_codes.iter().any(|c| c == step_code) { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
        if actor.role.as_deref() == Some("ai_assistant") && (step_code == "09.2" || step_code == "09.3") { return brain_err(StatusCode::FORBIDDEN, "HUMAN_ONLY_AI_FORBIDDEN", None); }
        let ev_refs = match validate_evidence_refs(body.get("evidenceRefs"), true) { Ok(v) => v, Err(r) => return r };
        let content_md = body["contentMarkdown"].as_str().unwrap_or("");
        if content_md.is_empty() { return brain_err(StatusCode::UNPROCESSABLE_ENTITY, "MISSING_EVIDENCE", None); }
        let digest = match body.get("contentDigest").and_then(|v| v.as_str()) {
            Some(d) if is_sha256_hex(d) => d.to_string(),
            Some(_) => return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", None),
            None => sha256_hex(content_md),
        };
        let vis = body.get("visibility").and_then(|v| v.as_str()).unwrap_or(&doc.current.active_boundary).to_string();
        if !is_valid_boundary(&vis) { return brain_err(StatusCode::FORBIDDEN, "SCOPE_WIDENING_FORBIDDEN", None); }
        let (title_zh, title_en) = (body.get("title").and_then(|t| t["zh"].as_str()).unwrap_or(step_code), body.get("title").and_then(|t| t["en"].as_str()).unwrap_or(step_code));
        let src_notes: Vec<String> = body.get("sourceNoteIds").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let artifact_rev = doc.artifacts.iter().filter(|a| a.brain_step_code == step_code).count() as u64 + 1;
        let artifact_id = body.get("artifactId").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| format!("art-{}-{}", step_code.replace('.', "_"), artifact_rev));
        let now = now_iso8601();
        doc.artifacts.push(StoredArtifact {
            artifact_id: artifact_id.clone(), artifact_rev, brain_step_code: step_code.to_string(), title: json!({ "zh": title_zh, "en": title_en }),
            format: body.get("format").and_then(|v| v.as_str()).unwrap_or("markdown").to_string(), content_markdown: content_md.to_string(),
            content_digest: digest.clone(), evidence_refs: ev_refs.clone(), source_note_ids: src_notes, visibility: vis.clone(), created_at: now.clone(),
        });
        if let Some(run) = doc.current.step_runs.iter_mut().find(|r| r["brainStepCode"] == step_code) {
            let (st, cur_att) = (run["state"].as_str().unwrap_or("blocked").to_string(), run["attempt"].as_u64().unwrap_or(0));
            if matches!(st.as_str(), "ready" | "returned" | "needs_review") {
                run["state"] = json!("drafting");
                run["attempt"] = json!(if st == "ready" && cur_att == 0 { 1 } else { cur_att.max(1) + u64::from(st != "ready") });
            }
            run["deliverableArtifactId"] = json!(artifact_id); run["deliverableArtifactRev"] = json!(artifact_rev);
            run["evidenceRefs"] = json!(ev_refs); run["updatedAt"] = json!(now);
        }
        append_event(&mut doc, &mut events, "artifact.created", &actor.user_id, &artifact_id, artifact_rev, &vis, json!({ "artifactId": artifact_id, "artifactRev": artifact_rev, "brainStepCode": step_code, "contentDigest": digest }), &now);
        let out = json!({ "artifactId": artifact_id, "artifactRev": artifact_rev, "brainStepCode": step_code, "contentDigest": digest, "latestSeq": doc.current.latest_seq, "createdAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "artifact", &idem_key, &body, StatusCode::CREATED, out);
    }

    if *method == Method::POST && norm.len() == 3 && norm[0] == "steps" && norm[2] == "submit" {
        let step_code = norm[1];
        let (body, idem_key, actor) = match prepare_post(req, &headers, &doc, "submit_step", "KEY_REUSED", true, locale).await { Ok(v) => v, Err(r) => return r };
        if !doc.current.selected_step_codes.iter().any(|c| c == step_code) { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
        if has_open_objection_for_step(&doc.current, step_code) { return brain_err(StatusCode::CONFLICT, "BLOCKING_OBJECTION_OPEN", Some(json!({ "brainStepCode": step_code }))); }
        let selected: BTreeSet<&str> = doc.current.selected_step_codes.iter().map(String::as_str).collect();
        for up in direct_upstream_steps(step_code).iter().filter(|u| selected.contains(**u)) {
            if !doc.current.step_runs.iter().any(|r| r["brainStepCode"] == *up && r["state"] == "accepted") {
                return brain_err(StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", Some(json!({ "missingAcceptedUpstream": up })));
            }
        }
        let ev_refs = match validate_evidence_refs(body.get("evidenceRefs"), true) { Ok(v) => v, Err(r) => return r };
        let (art_id, art_rev, digest) = (body["deliverableArtifactId"].as_str().unwrap_or(""), body["deliverableArtifactRev"].as_u64().unwrap_or(1), body["deliverableDigest"].as_str().unwrap_or(""));
        let Some(art) = doc.artifacts.iter().find(|a| a.artifact_id == art_id) else { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", Some(json!({ "deliverableArtifactId": art_id }))) };
        if art.artifact_rev != art_rev { return brain_err(StatusCode::CONFLICT, "REV_CHANGED", None); }
        if art.content_digest != digest { return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", None); }
        let Some(r_idx) = doc.current.step_runs.iter().position(|r| r["brainStepCode"] == step_code) else { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None) };
        let (cur_state, cur_attempt) = (doc.current.step_runs[r_idx]["state"].as_str().unwrap_or("blocked"), doc.current.step_runs[r_idx]["attempt"].as_u64().unwrap_or(0));
        if let Some(exp_att) = body.get("expectedAttempt").and_then(|v| v.as_u64()) {
            if exp_att != cur_attempt && !(doc.current.step_runs[r_idx]["latestSubmissionId"].is_null() && cur_attempt == 1 && exp_att == 0) {
                return brain_err(StatusCode::CONFLICT, "REV_CHANGED", None);
            }
        }
        if !matches!(cur_state, "ready" | "drafting" | "returned" | "needs_review") { return brain_err(StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", Some(json!({ "currentState": cur_state }))); }
        let next_attempt = if matches!(cur_state, "returned" | "needs_review") { cur_attempt.max(1) + 1 } else { cur_attempt.max(1) };
        let submitter_np = resolve_actor_np(&actor, &doc.current.step_runs[r_idx], doc.current.step_runs[r_idx]["ownerNaturalPersonId"].as_str().unwrap_or("np-consultant-lead"));
        let (now, submission_id) = (now_iso8601(), format!("sub-{}-{}", step_code.replace('.', "_"), next_attempt));
        doc.submissions.push(StoredSubmission {
            submission_id: submission_id.clone(), brain_step_code: step_code.to_string(), attempt: next_attempt,
            deliverable_artifact_id: art_id.to_string(), deliverable_artifact_rev: art_rev, deliverable_digest: digest.to_string(),
            submitter_natural_person_id: submitter_np.clone(), decided: false, submitted_at: now.clone(),
        });
        let run = &mut doc.current.step_runs[r_idx];
        run["state"] = json!("submitted"); run["attempt"] = json!(next_attempt); run["submitterNaturalPersonId"] = json!(submitter_np);
        run["latestSubmissionId"] = json!(submission_id); run["deliverableArtifactId"] = json!(art_id);
        run["deliverableArtifactRev"] = json!(art_rev); run["evidenceRefs"] = json!(ev_refs); run["updatedAt"] = json!(now);
        let boundary = doc.current.active_boundary.clone();
        append_event(&mut doc, &mut events, "brain_step.submitted", &actor.user_id, &submission_id, next_attempt, &boundary, json!({ "submissionId": submission_id, "brainStepCode": step_code, "attempt": next_attempt, "submitterNaturalPersonId": submitter_np }), &now);
        let out = json!({ "submissionId": submission_id, "projectId": project_id, "brainStepCode": step_code, "state": "submitted", "attempt": next_attempt, "submitterNaturalPersonId": submitter_np, "latestSeq": doc.current.latest_seq, "submittedAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "submit_step", &idem_key, &body, StatusCode::CREATED, out);
    }

    if *method == Method::POST && norm.len() == 3 && norm[0] == "submissions" && norm[2] == "decisions" {
        let sub_id = norm[1];
        let (body, idem_key, actor) = match prepare_post(req, &headers, &doc, "decide_sub", "KEY_REUSED", true, locale).await { Ok(v) => v, Err(r) => return r };
        let Some(s_idx) = doc.submissions.iter().position(|s| s.submission_id == sub_id) else { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None) };
        if doc.submissions[s_idx].decided { return brain_err(StatusCode::CONFLICT, "REV_CHANGED", None); }
        let (step_code, attempt, submitter_np, expected_digest) = (doc.submissions[s_idx].brain_step_code.clone(), doc.submissions[s_idx].attempt, doc.submissions[s_idx].submitter_natural_person_id.clone(), doc.submissions[s_idx].deliverable_digest.clone());
        if body["deliverableDigest"].as_str().unwrap_or("") != expected_digest { return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", None); }
        let decision = body["decision"].as_str().unwrap_or("");
        if decision != "accept" && decision != "return" { return brain_err(StatusCode::CONFLICT, "REV_CHANGED", None); }
        let Some(r_idx) = doc.current.step_runs.iter().position(|r| r["brainStepCode"] == step_code) else { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None) };
        let reviewer_np = resolve_actor_np(&actor, &doc.current.step_runs[r_idx], doc.current.step_runs[r_idx]["reviewerNaturalPersonId"].as_str().unwrap_or("np-client-sponsor"));
        if reviewer_np.trim().is_empty() || reviewer_np.trim() == submitter_np.trim() {
            return brain_err(StatusCode::FORBIDDEN, "SELF_REVIEW", Some(json!({ "submitterNaturalPersonId": submitter_np, "reviewerNaturalPersonId": reviewer_np })));
        }
        if decision == "accept" && has_open_objection_for_step(&doc.current, &step_code) { return brain_err(StatusCode::CONFLICT, "BLOCKING_OBJECTION_OPEN", None); }
        let (resulting_state, now) = (if decision == "accept" { "accepted" } else { "returned" }, now_iso8601());
        doc.submissions[s_idx].decided = true;
        doc.current.step_runs[r_idx]["state"] = json!(resulting_state);
        doc.current.step_runs[r_idx]["updatedAt"] = json!(now);
        if decision == "accept" { doc.current.step_runs[r_idx]["acceptedByNaturalPersonId"] = json!(reviewer_np); unlock_ready_steps(&mut doc.current, &now); }
        let boundary = doc.current.active_boundary.clone();
        append_event(&mut doc, &mut events, "brain_step.decided", &reviewer_np, sub_id, attempt, &boundary, json!({ "submissionId": sub_id, "brainStepCode": step_code, "decision": decision, "resultingState": resulting_state, "reviewerNaturalPersonId": reviewer_np }), &now);
        let out = json!({ "submissionId": sub_id, "projectId": project_id, "brainStepCode": step_code, "decision": decision, "resultingState": resulting_state, "attempt": attempt, "reviewerNaturalPersonId": reviewer_np, "latestSeq": doc.current.latest_seq, "decidedAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "decide_sub", &idem_key, &body, StatusCode::OK, out);
    }

    if *method == Method::POST && norm.len() == 3 && norm[0] == "releases" && norm[2] == "execute" {
        let release_id = norm[1];
        let (body, idem_key, _) = match prepare_post(req, &headers, &doc, "exec_release", "KEY_REUSED", true, locale).await { Ok(v) => v, Err(r) => return r };
        if !doc.current.selected_step_codes.iter().any(|c| c == "08.3") { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
        if has_open_objection_for_step(&doc.current, "08.3") { return brain_err(StatusCode::CONFLICT, "BLOCKING_OBJECTION_OPEN", None); }
        if doc.current.step_runs.iter().any(|r| r["brainStepCode"] == "08.2" && matches!(r["state"].as_str(), Some("returned" | "needs_review" | "stopped"))) {
            return brain_err(StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", Some(json!({ "unacceptedUpstream": "08.2" })));
        }
        let (biz_uid, it_uid) = (body["businessSignoffUserId"].as_str().map(str::trim).unwrap_or(""), body["itSignoffUserId"].as_str().map(str::trim).unwrap_or(""));
        if biz_uid.is_empty() || it_uid.is_empty() { return brain_err(StatusCode::FORBIDDEN, "DUAL_SIGNATURE_REQUIRED", None); }
        if biz_uid == it_uid { return brain_err(StatusCode::FORBIDDEN, "SELF_REVIEW", Some(json!({ "reason": "DUAL_SIGNATURE_SAME_PERSON" }))); }
        if !(1..=1000).contains(&body["firstWaveSampleLimit"].as_i64().unwrap_or(0)) { return brain_err(StatusCode::FORBIDDEN, "SCOPE_WIDENING_FORBIDDEN", None); }
        if body["rollbackPlanRef"].as_str().map(str::trim).unwrap_or("").is_empty() { return brain_err(StatusCode::CONFLICT, "INVALID_DAG_DEPENDENCY", None); }
        let packet_digest = body["packetDigest"].as_str().unwrap_or("");
        let sig_mismatch = ["businessSignedDigest", "itSignedDigest"].iter().any(|k| body.get(*k).and_then(|v| v.as_str()).is_some_and(|d| d != packet_digest));
        let Some(rel_art) = doc.artifacts.iter().rev().find(|a| a.brain_step_code == "08.3" || a.brain_step_code == "08.2") else {
            return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", Some(json!({ "reason": "MISSING_RELEASE_PACKET_ARTIFACT" })));
        };
        if !is_sha256_hex(packet_digest) || sig_mismatch || rel_art.content_digest != packet_digest { return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", None); }
        let now = now_iso8601();
        if let Some(run) = doc.current.step_runs.iter_mut().find(|r| r["brainStepCode"] == "08.3") {
            run["state"] = json!("accepted"); run["attempt"] = json!(run["attempt"].as_u64().unwrap_or(0).max(1));
            run["acceptedByNaturalPersonId"] = json!(biz_uid); run["updatedAt"] = json!(now);
        }
        unlock_ready_steps(&mut doc.current, &now);
        let boundary = doc.current.active_boundary.clone();
        append_event(&mut doc, &mut events, "release.executed", biz_uid, release_id, 1, &boundary, json!({ "releaseId": release_id, "packetDigest": packet_digest, "businessSignoffUserId": biz_uid, "itSignoffUserId": it_uid }), &now);
        let out = json!({ "releaseId": release_id, "projectId": project_id, "brainStepCode": "08.3", "packetDigest": packet_digest, "businessSignoffUserId": biz_uid, "itSignoffUserId": it_uid, "state": "accepted", "latestSeq": doc.current.latest_seq, "executedAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "exec_release", &idem_key, &body, StatusCode::OK, out);
    }

    if *method == Method::POST && norm.len() == 3 && norm[0] == "handovers" && norm[2] == "complete" {
        let handover_id = norm[1];
        let (body, idem_key, _) = match prepare_post(req, &headers, &doc, "complete_ho", "KEY_REUSED", true, locale).await { Ok(v) => v, Err(r) => return r };
        if !doc.current.selected_step_codes.iter().any(|c| c == "09.3") { return brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None); }
        if has_open_objection_for_step(&doc.current, "09.3") { return brain_err(StatusCode::CONFLICT, "BLOCKING_OBJECTION_OPEN", None); }
        if body["revokeConsultantPrivileges"].as_bool() != Some(true) { return brain_err(StatusCode::FORBIDDEN, "DUAL_SIGNATURE_REQUIRED", None); }
        let (biz_uid, it_uid) = (body["clientBusinessSignerUserId"].as_str().map(str::trim).unwrap_or(""), body["clientItSignerUserId"].as_str().map(str::trim).unwrap_or(""));
        if biz_uid.is_empty() || it_uid.is_empty() { return brain_err(StatusCode::FORBIDDEN, "DUAL_SIGNATURE_REQUIRED", None); }
        if biz_uid == it_uid { return brain_err(StatusCode::FORBIDDEN, "SELF_REVIEW", None); }
        if doc.current.step_runs.iter().any(|r| r["brainStepCode"] == "09.2" && matches!(r["state"].as_str(), Some("returned" | "needs_review" | "stopped"))) {
            return brain_err(StatusCode::CONFLICT, "BLIND_DRILL_INCOMPLETE", Some(json!({ "reason": "STEP_09_2_RETURNED_OR_NEEDS_REVIEW" })));
        }
        let (drill_art_id, drill_digest, handover_digest) = (body["blindDrillArtifactId"].as_str().unwrap_or(""), body["blindDrillDigest"].as_str().unwrap_or(""), body["handoverDigest"].as_str().unwrap_or(""));
        if !is_sha256_hex(drill_digest) || !is_sha256_hex(handover_digest) { return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", None); }
        let Some(drill_art) = doc.artifacts.iter().find(|a| a.artifact_id == drill_art_id) else { return brain_err(StatusCode::CONFLICT, "BLIND_DRILL_INCOMPLETE", None) };
        if drill_art.content_digest != drill_digest { return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", None); }
        if !validate_blind_drill_markdown(&drill_art.content_markdown) {
            return brain_err(StatusCode::CONFLICT, "BLIND_DRILL_INCOMPLETE", Some(json!({ "reason": "REQUIRES_3_OF_3_PRIMARY_AND_3_OF_3_BACKUP_ZERO_HINT" })));
        }
        if doc.artifacts.iter().rev().find(|a| a.brain_step_code == "09.3").is_some_and(|a| a.content_digest != handover_digest) { return brain_err(StatusCode::CONFLICT, "DIGEST_MISMATCH", None); }
        let now = now_iso8601();
        doc.current.active_boundary = "client_operations".to_string();
        if let Some(run) = doc.current.step_runs.iter_mut().find(|r| r["brainStepCode"] == "09.3") {
            run["state"] = json!("accepted"); run["attempt"] = json!(run["attempt"].as_u64().unwrap_or(0).max(1));
            run["acceptedByNaturalPersonId"] = json!(biz_uid); run["updatedAt"] = json!(now);
        }
        unlock_ready_steps(&mut doc.current, &now);
        append_event(&mut doc, &mut events, "handover.completed", biz_uid, handover_id, 1, "client_operations", json!({ "handoverId": handover_id, "handoverDigest": handover_digest, "blindDrillArtifactId": drill_art_id, "consultantPrivilegesRevoked": true }), &now);
        let out = json!({ "handoverId": handover_id, "projectId": project_id, "brainStepCode": "09.3", "handoverDigest": handover_digest, "clientBusinessSignerUserId": biz_uid, "clientItSignerUserId": it_uid, "consultantPrivilegesRevoked": true, "resultingBoundary": "client_operations", "latestSeq": doc.current.latest_seq, "completedAt": now });
        return finish_mutation(state, project_id, &mut doc, &events, "complete_ho", &idem_key, &body, StatusCode::OK, out);
    }

    brain_err(StatusCode::NOT_FOUND, "NOT_FOUND", None)
}
