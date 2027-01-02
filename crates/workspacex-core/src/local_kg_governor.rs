//! Phases 2–5 (Edge-KG): Idle Compute Governor, Local AI Extraction, Watched Folders,
//! Local PII Sanitizer & Organization Brain Offline Mirror Sync.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

use crate::copilot_stream::attachment_extract::extract_document_text_from_bytes;
use crate::gateway::GatewayState;
use crate::local_api::{now_iso8601, DEFAULT_LOCAL_ORG_ID};
use crate::local_kg_engine::{
    apply_extracted_knowledge, bump_scope_revision, compute_local_ngram_embedding, encode_f32_blob,
    ExtractedClaimInput, ExtractedEntityInput, IngestBatchOutcome, LOCAL_PERSONAL_SCOPE_ID,
};

static LAST_FOREGROUND_EPOCH_SECS: AtomicU64 = AtomicU64::new(0);

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Called by active chat / voice / image turns so background KG workers yield immediately.
pub fn touch_foreground_activity() {
    LAST_FOREGROUND_EPOCH_SECS.store(now_secs(), Ordering::Relaxed);
}

pub(crate) fn governor_mode_snapshot(state: &GatewayState) -> Value {
    let now = now_secs();
    let last = LAST_FOREGROUND_EPOCH_SECS.load(Ordering::Relaxed);
    let idle_secs = if last == 0 { 600 } else { now.saturating_sub(last) };
    let mem = state.memory.snapshot();
    let exclusive_busy = mem
        .loaded_models
        .iter()
        .any(|s| s.load_policy == "exclusive-gpu");

    let mode = if exclusive_busy || idle_secs < 20 {
        "interactive_foreground"
    } else if idle_secs < 300 {
        "light_indexing"
    } else {
        "deep_sleep_consolidation"
    };

    let (queued, failed, claims_total, objects_total, folders_total) = state
        .local_workspace
        .conn
        .lock()
        .ok()
        .map(|conn| {
            let q: i64 = conn
                .query_row("SELECT count(*) FROM local_kg_outbox WHERE status = 'queued'", [], |r| r.get(0))
                .unwrap_or(0);
            let f: i64 = conn
                .query_row("SELECT count(*) FROM local_kg_outbox WHERE status = 'failed'", [], |r| r.get(0))
                .unwrap_or(0);
            let c: i64 = conn
                .query_row("SELECT count(*) FROM local_kg_claims WHERE status != 'superseded'", [], |r| r.get(0))
                .unwrap_or(0);
            let o: i64 = conn
                .query_row("SELECT count(*) FROM local_kg_objects", [], |r| r.get(0))
                .unwrap_or(0);
            let wf: i64 = conn
                .query_row("SELECT count(*) FROM local_kg_watched_folders", [], |r| r.get(0))
                .unwrap_or(0);
            (q, f, c, o, wf)
        })
        .unwrap_or((0, 0, 0, 0, 0));

    json!({
        "ok": true,
        "mode": mode,
        "idleSeconds": idle_secs,
        "exclusiveGpuBusy": exclusive_busy,
        "memory": mem,
        "outboxQueued": queued,
        "outboxFailed": failed,
        "totalClaims": claims_total,
        "totalObjects": objects_total,
        "watchedFoldersCount": folders_total
    })
}

/// Stage-1 Microsecond Worthiness Gate: skips greetings, 1-word acks, and pure short questions
/// unless high-signal intent markers (decision / goal / preference / constraint / risk) appear.
pub fn worthiness_gate(text: &str) -> Result<(), &'static str> {
    let t = text.trim();
    if t.chars().count() < 5 {
        return Err("acknowledgement");
    }
    let lower = t.to_lowercase();
    let greetings = [
        "你好", "您好", "早上好", "下午好", "晚上好", "hi", "hello", "hey", "收到", "好的", "谢谢",
        "明白", "ok", "okay", "thanks", "thank you",
    ];
    if greetings.iter().any(|g| lower == *g || lower == format!("{g}!") || lower == format!("{g}。")) {
        return Err("greeting");
    }

    let high_signal = [
        "目标", "决定", "采用", "选择", "偏好", "喜欢", "习惯", "约束", "红线", "禁止", "必须",
        "风险", "待办", "计划", "需要", "改成", "换成", "不再", "我们是", "负责", "架构", "预算",
        "goal", "decide", "decision", "prefer", "must", "constraint", "risk", "todo", "switched to",
    ];
    if high_signal.iter().any(|kw| lower.contains(kw)) {
        return Ok(());
    }

    if (t.ends_with('?') || t.ends_with('？')) && t.chars().count() < 42 && !t.contains('\n') {
        return Err("pure_question");
    }
    Ok(())
}

/// Deterministic bilingual Entity + Claim fallback extractor so offline/CI extraction works
/// with zero latency even when Ollama is not running.
pub fn extract_deterministic_rules(text: &str) -> (Vec<ExtractedEntityInput>, Vec<ExtractedClaimInput>) {
    let mut entities: Vec<ExtractedEntityInput> = Vec::new();
    let mut seen_ent: HashSet<String> = HashSet::new();
    let mut claims: Vec<ExtractedClaimInput> = Vec::new();

    // Extract quoted terms, project/tech names (`《...》`, `「...」`, PascalCase/Acronyms)
    for (open, close) in [('「', '」'), ('《', '》'), ('“', '”'), ('"', '"')] {
        let mut rest = text;
        while let Some(s) = rest.find(open) {
            let after = &rest[s + open.len_utf8()..];
            if let Some(e) = after.find(close) {
                let candidate = after[..e].trim();
                let char_len = candidate.chars().count();
                if (2..=28).contains(&char_len) && seen_ent.insert(candidate.to_lowercase()) {
                    entities.push(ExtractedEntityInput {
                        kind: "concept".to_string(),
                        name: candidate.to_string(),
                        aliases: vec![],
                    });
                }
                rest = &after[e + close.len_utf8()..];
            } else {
                break;
            }
        }
    }

    for token in text.split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '.' && c != '_') {
        let tok = token.trim_matches(|c: char| c == '.' || c == '-' || c == '_');
        if tok.len() >= 3
            && tok.len() <= 32
            && tok.chars().next().is_some_and(|c| c.is_ascii_uppercase())
            && seen_ent.insert(tok.to_lowercase())
        {
            entities.push(ExtractedEntityInput {
                kind: "product".to_string(),
                name: tok.to_string(),
                aliases: vec![],
            });
        }
    }

    let ent_names: Vec<String> = entities.iter().take(4).map(|e| e.name.clone()).collect();

    for raw_line in text.split(['\n', '。', '；', ';']) {
        let line = raw_line
            .trim()
            .trim_start_matches(['-', '*', '•', '#', ' '])
            .trim();
        let len = line.chars().count();
        if !(8..=240).contains(&len) {
            continue;
        }
        if (line.ends_with('?') || line.ends_with('？')) && len < 45 {
            continue;
        }
        let lower = line.to_lowercase();
        let is_hypothetical = ["如果", "假如", "假设", "要是", "倘若", "假使", "万一"]
            .iter()
            .any(|k| line.contains(k));
        let is_reported_quote = (line.contains('“') || line.contains('"') || line.contains('「') || line.contains('『'))
            && ["说", "表示", "提到", "原话", "声称", "反馈"]
                .iter()
                .any(|v| line.contains(v));
        let kind = if !is_hypothetical
            && !is_reported_quote
            && ["我的目标", "目标是", "我希望", "致力", "our goal", "my goal", "aim to"]
                .iter()
                .any(|k| lower.contains(k))
        {
            "goal"
        } else if !is_hypothetical
            && !is_reported_quote
            && ["我偏好", "我更喜欢", "习惯用", "默认用", "i prefer", "prefer to"]
                .iter()
                .any(|k| lower.contains(k))
        {
            "preference"
        } else if ["我们决定", "决定采用", "拍板", "定下来", "改成", "换成", "we decided", "decision:"]
            .iter()
            .any(|k| lower.contains(k))
        {
            "decision"
        } else if ["待办", "需要完成", "下周前", "todo:", "action item"]
            .iter()
            .any(|k| lower.contains(k))
        {
            "todo"
        } else if ["风险", "隐患", "红线", "禁止", "不能", "risk:", "blocker"]
            .iter()
            .any(|k| lower.contains(k))
        {
            "risk"
        } else {
            "fact"
        };

        let matched_ents: Vec<String> = ent_names
            .iter()
            .filter(|en| lower.contains(&en.to_lowercase()))
            .cloned()
            .collect();

        claims.push(ExtractedClaimInput {
            kind: kind.to_string(),
            statement: line.to_string(),
            confidence: if kind == "fact" { 0.78 } else { 0.88 },
            entity_names: if matched_ents.is_empty() {
                ent_names.iter().take(2).cloned().collect()
            } else {
                matched_ents
            },
            valid_until: infer_temporal_valid_until(line),
        });

        if claims.len() >= 12 {
            break;
        }
    }

    (entities, claims)
}

fn future_iso8601_days(days_offset: i64) -> String {
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let total_secs = now_secs.saturating_add(days_offset.saturating_mul(86_400));
    let days = total_secs.div_euclid(86_400);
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
    format!("{year:04}-{m:02}-{d:02}T23:59:59.000Z")
}

/// Parses explicit ISO dates (`YYYY-MM-DD`) and natural-language temporal validity bounds
/// ("今天"/"today", "明天"/"tomorrow", "本周"/"这周"/"this week", "下周"/"next week", "本月"/"月底")
/// into an ISO-8601 `valid_until` boundary so Channel 4 temporal validity works automatically.
pub fn infer_temporal_valid_until(line: &str) -> Option<String> {
    let bytes = line.as_bytes();
    if bytes.len() >= 10 {
        for i in 0..=(bytes.len() - 10) {
            if bytes[i] == b'2'
                && bytes[i + 1] == b'0'
                && bytes[i + 2].is_ascii_digit()
                && bytes[i + 3].is_ascii_digit()
                && bytes[i + 4] == b'-'
                && bytes[i + 5].is_ascii_digit()
                && bytes[i + 6].is_ascii_digit()
                && bytes[i + 7] == b'-'
                && bytes[i + 8].is_ascii_digit()
                && bytes[i + 9].is_ascii_digit()
            {
                let date_str = &line[i..i + 10];
                let month: u32 = date_str[5..7].parse().unwrap_or(0);
                let day: u32 = date_str[8..10].parse().unwrap_or(0);
                if (1..=12).contains(&month) && (1..=31).contains(&day) {
                    return Some(format!("{date_str}T23:59:59.000Z"));
                }
            }
        }
    }
    let lower = line.to_lowercase();
    if lower.contains("今天内") || lower.contains("仅限今天") || lower.contains("valid today") {
        return Some(future_iso8601_days(1));
    }
    if lower.contains("明天前") || lower.contains("仅限明天") || lower.contains("until tomorrow") {
        return Some(future_iso8601_days(2));
    }
    if lower.contains("本周") || lower.contains("这周") || lower.contains("this week") {
        return Some(future_iso8601_days(7));
    }
    if lower.contains("下周") || lower.contains("next week") {
        return Some(future_iso8601_days(14));
    }
    if lower.contains("本月") || lower.contains("月底") || lower.contains("this month") {
        return Some(future_iso8601_days(30));
    }
    None
}

/// Calls local Ollama `qwen3.5:4b` (when available and within `MemoryManager` budget) for
/// high-precision structured JSON extraction, plus `qwen3-embedding:0.6b` for neural vectors;
/// falls back seamlessly to `extract_deterministic_rules`.
pub(crate) async fn extract_with_local_ai_or_rules(
    state: &GatewayState,
    text: &str,
    use_llm: bool,
) -> (Vec<ExtractedEntityInput>, Vec<ExtractedClaimInput>, Option<Vec<Vec<f32>>>, &'static str) {
    if use_llm && !state.is_isolated() {
        if let Ok(ollama_base) = state.resolve_ollama_base_url() {
            let acq = state.memory.acquire(crate::models::RECOMMENDED_LOCAL_MODEL, 3200, "keep-warm");
            if acq.granted {
                let prompt = format!(
                    "请从以下文本抽取核心实体与知识结论，严格只输出 JSON 对象：{{\"entities\":[{{\"kind\":\"person|organization|project|product|concept|term|metric|event\",\"name\":\"...\"}}],\"claims\":[{{\"kind\":\"decision|goal|preference|fact|todo|risk|hypothesis\",\"statement\":\"...\",\"confidence\":0.9,\"entityNames\":[\"...\"]}}]}}。\n文本：\n{}",
                    text.chars().take(2800).collect::<String>()
                );
                let req_body = json!({
                    "model": crate::models::RECOMMENDED_LOCAL_MODEL,
                    "stream": false,
                    "think": false,
                    "format": "json",
                    "messages": [{ "role": "user", "content": prompt }],
                    "options": { "temperature": 0.1, "num_predict": 320 }
                });
                if let Ok(resp) = state
                    .client
                    .post(format!("{ollama_base}/api/chat"))
                    .timeout(Duration::from_millis(4500))
                    .json(&req_body)
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(val) = resp.json::<Value>().await {
                            if let Some(content_str) = val
                                .get("message")
                                .and_then(|m| m.get("content"))
                                .and_then(|c| c.as_str())
                            {
                                if let Ok(parsed) = serde_json::from_str::<Value>(content_str) {
                                    let ents: Vec<ExtractedEntityInput> = parsed
                                        .get("entities")
                                        .and_then(|v| serde_json::from_value(v.clone()).ok())
                                        .unwrap_or_default();
                                    let clms: Vec<ExtractedClaimInput> = parsed
                                        .get("claims")
                                        .and_then(|v| serde_json::from_value(v.clone()).ok())
                                        .unwrap_or_default();
                                    if !clms.is_empty() {
                                        let vecs = try_ollama_embeddings(state, &ollama_base, &clms).await;
                                        return (ents, clms, vecs, "qwen3.5:4b");
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let (ents, clms) = extract_deterministic_rules(text);
    (ents, clms, None, "local-rule-distiller")
}

async fn try_ollama_embeddings(
    state: &GatewayState,
    ollama_base: &str,
    claims: &[ExtractedClaimInput],
) -> Option<Vec<Vec<f32>>> {
    let inputs: Vec<String> = claims.iter().map(|c| c.statement.clone()).collect();
    if inputs.is_empty() {
        return None;
    }
    let resp = state
        .client
        .post(format!("{ollama_base}/api/embed"))
        .timeout(Duration::from_millis(2500))
        .json(&json!({
            "model": "qwen3-embedding:0.6b",
            "input": inputs
        }))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body: Value = resp.json().await.ok()?;
    let arr = body.get("embeddings")?.as_array()?;
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let floats: Vec<f32> = item
            .as_array()?
            .iter()
            .filter_map(|v| v.as_f64().map(|f| f as f32))
            .collect();
        if floats.is_empty() {
            return None;
        }
        out.push(floats);
    }
    if out.len() == claims.len() {
        Some(out)
    } else {
        None
    }
}

pub(crate) fn local_extraction_switches(state: &GatewayState) -> (bool, bool, bool) {
    let deployment_enabled = state
        .local_workspace
        .get_kv("kg.platform_extraction_enabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let org_enabled = state
        .local_workspace
        .get_kv("kg.org_extraction_enabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let active = deployment_enabled && org_enabled;
    (deployment_enabled, org_enabled, active)
}

/// Direct ingestion entrypoint (called from Chat turns, Right-Panel OCR uploads, and Edge API).
#[allow(clippy::too_many_arguments)]
pub(crate) async fn ingest_text_into_local_kg(
    state: &GatewayState,
    scope_kind: &str,
    scope_id: &str,
    source_kind: &str,
    source_ref: &str,
    source_title: &str,
    text: &str,
    privacy_lock: bool,
    use_llm: bool,
) -> Result<Value, String> {
    let (_deploy_on, _org_on, active) = local_extraction_switches(state);
    if !active {
        return Ok(json!({
            "ok": true,
            "gated": true,
            "reason": "extraction_disabled",
            "claimsWritten": 0
        }));
    }

    let personal_paused = state
        .local_workspace
        .get_kv("kg.personal_memory_paused")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if personal_paused {
        let is_personal_thread = scope_kind == "chat_session"
            && state
                .local_workspace
                .conn
                .lock()
                .ok()
                .and_then(|conn| {
                    conn.query_row(
                        "SELECT project_id FROM local_chat_threads WHERE thread_id = ?1",
                        params![scope_id],
                        |r| r.get::<_, Option<String>>(0),
                    )
                    .optional()
                    .ok()
                    .flatten()
                })
                .flatten()
                .map(|p| p.trim().is_empty())
                .unwrap_or(true);
        if scope_kind == "personal" || is_personal_thread {
            return Ok(json!({
                "ok": true,
                "gated": true,
                "reason": "personal_memory_paused",
                "claimsWritten": 0
            }));
        }
    }
    if let Err(skip_reason) = worthiness_gate(text) {
        return Ok(json!({
            "ok": true,
            "gated": true,
            "reason": skip_reason,
            "claimsWritten": 0
        }));
    }

    let mut hasher = Sha256::new();
    hasher.update(text.as_bytes());
    let content_hash = format!("{:x}", hasher.finalize());

    let (entities, claims, mut vectors, engine_used) =
        extract_with_local_ai_or_rules(state, text, use_llm).await;
    if vectors.is_none() && !claims.is_empty() && !state.is_isolated() {
        if let Ok(ollama_base) = state.resolve_ollama_base_url() {
            vectors = try_ollama_embeddings(state, &ollama_base, &claims).await;
        }
    }

    let outcome: IngestBatchOutcome = {
        let conn = state
            .local_workspace
            .conn
            .lock()
            .map_err(|_| "sqlite mutex poisoned".to_string())?;
        apply_extracted_knowledge(
            &conn,
            scope_kind,
            scope_id,
            source_kind,
            source_ref,
            source_title,
            text,
            Some(&content_hash),
            privacy_lock,
            "model",
            &entities,
            &claims,
            vectors.as_deref(),
        )?
    };

    Ok(json!({
        "ok": true,
        "gated": false,
        "engine": engine_used,
        "contentHash": content_hash,
        "outcome": outcome
    }))
}

/// Phase 2: "Sleep Consolidation" — drains queued outbox items, deduplicates entities across
/// sessions, promotes unpromoted personal decisions/goals/preferences, and logs a run summary.
pub(crate) async fn run_sleep_consolidation(state: &GatewayState, trigger_mode: &str) -> Result<Value, String> {
    let t0 = Instant::now();

    // 1. Drain up to 15 queued outbox items
    let queued_jobs: Vec<(String, String, String, String, String, String, String, bool)> = {
        let conn = state
            .local_workspace
            .conn
            .lock()
            .map_err(|_| "sqlite lock failed".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT job_id, scope_kind, scope_id, source_kind, source_ref, source_title, content, privacy_lock
                 FROM local_kg_outbox WHERE status = 'queued' ORDER BY created_at ASC LIMIT 15",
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
                    r.get::<_, String>(6)?,
                    r.get::<_, i32>(7)? != 0,
                ))
            })
            .map_err(|e| e.to_string())?;
        rows.flatten().collect()
    };

    let mut drained = 0usize;
    for (job_id, skind, sid, srckind, srcref, srctitle, content, plock) in queued_jobs {
        let res = ingest_text_into_local_kg(
            state, &skind, &sid, &srckind, &srcref, &srctitle, &content, plock, false,
        )
        .await;
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let status = if res.is_ok() { "done" } else { "failed" };
            let _ = conn.execute(
                "UPDATE local_kg_outbox SET status = ?1, updated_at = ?2 WHERE job_id = ?3",
                params![status, now_iso8601(), job_id],
            );
        }
        drained += 1;
    }

    // 2. Consolidate personal entities & auto-promote any unpromoted high-confidence goals/decisions
    let (merged_objects, promoted_personal, conflicts_detected) = {
        let conn = state
            .local_workspace
            .conn
            .lock()
            .map_err(|_| "sqlite lock failed".to_string())?;

        // Merge case-insensitive duplicate objects in personal scope
        let mut merged = 0usize;
        let mut dups_stmt = conn
            .prepare(
                "SELECT lower(name) AS lname, min(id) AS keep_id, count(*) AS cnt
                 FROM local_kg_objects WHERE scope_kind = 'personal'
                 GROUP BY lower(name) HAVING count(*) > 1",
            )
            .map_err(|e| e.to_string())?;
        let dup_groups: Vec<(String, String)> = dups_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();

        for (lname, keep_id) in dup_groups {
            let _ = conn.execute(
                "UPDATE local_kg_edges SET dst_id = ?1
                 WHERE dst_kind = 'object' AND dst_id IN (
                    SELECT id FROM local_kg_objects WHERE scope_kind = 'personal' AND lower(name) = ?2 AND id != ?1
                 )",
                params![keep_id, lname],
            );
            let del = conn
                .execute(
                    "DELETE FROM local_kg_objects WHERE scope_kind = 'personal' AND lower(name) = ?1 AND id != ?2",
                    params![lname, keep_id],
                )
                .unwrap_or(0);
            merged += del;
        }

        // Auto-promote any remaining session goal/preference/decision not yet in personal Brain
        let mut cstmt = conn
            .prepare(
                "SELECT id FROM local_kg_claims
                 WHERE scope_kind = 'chat_session' AND claim_kind IN ('goal', 'preference', 'decision')
                   AND status != 'superseded'",
            )
            .map_err(|e| e.to_string())?;
        let candidate_ids: Vec<String> = cstmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();

        let prom_res = crate::local_kg_engine::promote_claims_to_scope(
            &conn,
            &candidate_ids,
            "personal",
            LOCAL_PERSONAL_SCOPE_ID,
        )
        .unwrap_or_default();
        let promoted = prom_res
            .iter()
            .filter(|v| v.get("outcome").and_then(|o| o.as_str()) == Some("promoted"))
            .count();

        let conflicts: i64 = conn
            .query_row(
                "SELECT count(*) FROM local_kg_claims WHERE status = 'contested'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let duration_ms = t0.elapsed().as_millis() as i64;
        let run_id = format!("cons-{}", Uuid::new_v4().simple());
        let summary = format!(
            "消化队列 {drained} 项 · 合并同名实体 {merged} 个 · 归纳个人长期记忆 {promoted} 条 · 当前活跃冲突 {conflicts} 处"
        );
        let _ = conn.execute(
            "INSERT INTO local_kg_consolidations (run_id, trigger_mode, merged_objects, conflicts_detected, superseded_claims, promoted_personal, duration_ms, summary, created_at)
             VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6, ?7, ?8)",
            params![
                run_id,
                trigger_mode,
                merged as i64,
                conflicts,
                promoted as i64,
                duration_ms,
                summary,
                now_iso8601()
            ],
        );

        (merged, promoted, conflicts)
    };

    Ok(json!({
        "ok": true,
        "triggerMode": trigger_mode,
        "outboxDrained": drained,
        "mergedObjects": merged_objects,
        "promotedPersonal": promoted_personal,
        "activeConflicts": conflicts_detected,
        "durationMs": t0.elapsed().as_millis()
    }))
}

/* ────────────────────────────────────────────────────────────────────────── *
 * Phase 3: Local Watched Folders (Incremental SHA-256 Multimodal Scanner)
 * ────────────────────────────────────────────────────────────────────────── */

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddWatchedFolderInput {
    pub folder_path: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub scope_kind: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default = "default_privacy_lock")]
    pub privacy_lock: bool,
}

fn default_privacy_lock() -> bool {
    true
}

pub fn list_watched_folders(conn: &Connection) -> Result<Vec<Value>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, folder_path, label, scope_kind, scope_id, privacy_lock, enabled,
                    file_count, indexed_count, claim_count, last_scan_at, created_at
             FROM local_kg_watched_folders ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "folderPath": r.get::<_, String>(1)?,
                "label": r.get::<_, String>(2)?,
                "scopeKind": r.get::<_, String>(3)?,
                "scopeId": r.get::<_, String>(4)?,
                "privacyLock": r.get::<_, i32>(5)? != 0,
                "enabled": r.get::<_, i32>(6)? != 0,
                "fileCount": r.get::<_, i64>(7)?,
                "indexedCount": r.get::<_, i64>(8)?,
                "claimCount": r.get::<_, i64>(9)?,
                "lastScanAt": r.get::<_, Option<String>>(10)?,
                "createdAt": r.get::<_, String>(11)?
            }))
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

pub fn register_watched_folder(conn: &Connection, input: &AddWatchedFolderInput) -> Result<Value, String> {
    let raw_path = input.folder_path.trim();
    if raw_path.is_empty() {
        return Err("目录路径不能为空".to_string());
    }
    let path = Path::new(raw_path);
    if !path.exists() || !path.is_dir() {
        return Err(format!("本机目录不存在或不可访问: {raw_path}"));
    }
    let canonical = path
        .canonicalize()
        .unwrap_or_else(|_| PathBuf::from(raw_path))
        .to_string_lossy()
        .to_string();
    let default_label = Path::new(&canonical)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| canonical.clone());
    let label = input
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&default_label)
        .to_string();
    let scope_kind = input
        .scope_kind
        .as_deref()
        .filter(|s| matches!(*s, "personal" | "project"))
        .unwrap_or("personal");
    let scope_id = input
        .scope_id
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(LOCAL_PERSONAL_SCOPE_ID);

    let id = format!("wf-{}", Uuid::new_v4().simple());
    let now = now_iso8601();
    conn.execute(
        "INSERT INTO local_kg_watched_folders (id, folder_path, label, scope_kind, scope_id, privacy_lock, enabled, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)
         ON CONFLICT(folder_path) DO UPDATE SET label = excluded.label, privacy_lock = excluded.privacy_lock, enabled = 1",
        params![id, canonical, label, scope_kind, scope_id, i32::from(input.privacy_lock), now],
    )
    .map_err(|e| e.to_string())?;

    let actual_id: String = conn
        .query_row(
            "SELECT id FROM local_kg_watched_folders WHERE folder_path = ?1",
            params![canonical],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    Ok(json!({
        "id": actual_id,
        "folderPath": canonical,
        "label": label,
        "scopeKind": scope_kind,
        "scopeId": scope_id,
        "privacyLock": input.privacy_lock
    }))
}

fn is_supported_knowledge_file(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "md" | "markdown" => Some("text/markdown"),
        "txt" | "log" => Some("text/plain"),
        "csv" => Some("text/csv"),
        "json" => Some("application/json"),
        "pdf" => Some("application/pdf"),
        "docx" => Some("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        "xlsx" => Some("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn collect_files_bounded(dir: &Path, depth: usize, out: &mut Vec<PathBuf>, cap: usize) {
    if depth > 3 || out.len() >= cap {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= cap {
            break;
        }
        let p = entry.path();
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name.starts_with('.') || name == "node_modules" || name == "target" {
            continue;
        }
        if p.is_dir() {
            collect_files_bounded(&p, depth + 1, out, cap);
        } else if p.is_file() && is_supported_knowledge_file(&p).is_some() {
            out.push(p);
        }
    }
}

pub(crate) async fn scan_watched_folder(state: &GatewayState, folder_id: &str) -> Result<Value, String> {
    let meta = {
        let conn = state
            .local_workspace
            .conn
            .lock()
            .map_err(|_| "sqlite lock failed".to_string())?;
        conn.query_row(
            "SELECT folder_path, scope_kind, scope_id, privacy_lock FROM local_kg_watched_folders WHERE id = ?1",
            params![folder_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i32>(3)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "未找到该挂载目录".to_string())?
    };

    let (folder_path, scope_kind, scope_id, privacy_lock) = meta;
    let mut files = Vec::new();
    collect_files_bounded(Path::new(&folder_path), 0, &mut files, 120);

    let mut newly_indexed = 0usize;
    let mut skipped_unchanged = 0usize;
    let mut claims_added = 0usize;

    for file_path in &files {
        let Some(mime) = is_supported_knowledge_file(file_path) else {
            continue;
        };
        let Ok(bytes) = fs::read(file_path) else {
            continue;
        };
        if bytes.is_empty() || bytes.len() > 25 * 1024 * 1024 {
            continue;
        }
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let file_hash = format!("{:x}", hasher.finalize());
        let path_str = file_path.to_string_lossy().to_string();

        let unchanged = state
            .local_workspace
            .conn
            .lock()
            .ok()
            .and_then(|conn| {
                conn.query_row(
                    "SELECT file_hash FROM local_kg_watched_files WHERE folder_id = ?1 AND file_path = ?2",
                    params![folder_id, path_str],
                    |r| r.get::<_, String>(0),
                )
                .optional()
                .ok()
                .flatten()
            })
            .is_some_and(|old_hash| old_hash == file_hash);

        if unchanged {
            skipped_unchanged += 1;
            continue;
        }

        let filename = file_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| path_str.clone());

        let extracted = extract_document_text_from_bytes(&filename, mime, &bytes);
        let body_text = if !extracted.extracted_text.trim().is_empty() {
            extracted.extracted_text
        } else if mime.starts_with("text/") || mime == "application/json" {
            String::from_utf8_lossy(&bytes).to_string()
        } else {
            String::new()
        };

        let mut file_claims = 0usize;
        if !body_text.trim().is_empty() {
            let (ents, clms) = extract_deterministic_rules(&body_text);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                if let Ok(out) = apply_extracted_knowledge(
                    &conn,
                    &scope_kind,
                    &scope_id,
                    "attachment",
                    &path_str,
                    &filename,
                    &body_text,
                    Some(&file_hash),
                    privacy_lock,
                    "import",
                    &ents,
                    &clms,
                    None,
                ) {
                    file_claims = out.claims_written;
                    claims_added += file_claims;
                }
            }
        }

        if let Ok(conn) = state.local_workspace.conn.lock() {
            let _ = conn.execute(
                "INSERT INTO local_kg_watched_files (folder_id, file_path, file_hash, bytes, claim_count, indexed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(folder_id, file_path) DO UPDATE SET file_hash = excluded.file_hash, bytes = excluded.bytes, claim_count = excluded.claim_count, indexed_at = excluded.indexed_at",
                params![folder_id, path_str, file_hash, bytes.len() as i64, file_claims as i64, now_iso8601()],
            );
        }
        newly_indexed += 1;
    }

    let now = now_iso8601();
    if let Ok(conn) = state.local_workspace.conn.lock() {
        let total_indexed: i64 = conn
            .query_row(
                "SELECT count(*) FROM local_kg_watched_files WHERE folder_id = ?1",
                params![folder_id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let total_claims: i64 = conn
            .query_row(
                "SELECT coalesce(sum(claim_count), 0) FROM local_kg_watched_files WHERE folder_id = ?1",
                params![folder_id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let _ = conn.execute(
            "UPDATE local_kg_watched_folders SET file_count = ?1, indexed_count = ?2, claim_count = ?3, last_scan_at = ?4 WHERE id = ?5",
            params![files.len() as i64, total_indexed, total_claims, now, folder_id],
        );
    }

    Ok(json!({
        "ok": true,
        "folderId": folder_id,
        "scannedFiles": files.len(),
        "newlyIndexed": newly_indexed,
        "skippedUnchanged": skipped_unchanged,
        "claimsAdded": claims_added,
        "scannedAt": now
    }))
}

/* ────────────────────────────────────────────────────────────────────────── *
 * Phase 4 & 5: Local PII Sanitizer + Distilled Cloud Promotion + Org Mirror
 * ────────────────────────────────────────────────────────────────────────── */

/// Scrubs PII & secrets locally on-device before any claim crosses the network boundary,
/// scanning arbitrary character/byte spans (including Chinese parentheses/colons/quotes):
/// - API Keys & Bearer tokens (`sk-...`, `ghp_...`, `github_pat_...`, `AKIA...`, `xox[baprs]-...`, `AIza...`)
/// - Emails (`user@domain.com`)
/// - Private / Intranet IPv4 addresses (`10.x.x.x`, `172.16-31.x.x`, `192.168.x.x`)
/// - Mainland China 18-digit ID numbers & 11-digit mobile numbers
pub fn sanitize_text_pii(input: &str) -> (String, usize, Vec<&'static str>) {
    let mut count = 0usize;
    let mut kinds: Vec<&'static str> = Vec::new();
    let push_kind = |k: &'static str, c: &mut usize, ks: &mut Vec<&'static str>| {
        *c += 1;
        if !ks.contains(&k) {
            ks.push(k);
        }
    };

    // Pass 1: API keys & secret prefixes anywhere in text
    let mut s = input.to_string();
    let key_prefixes = [
        "sk-",
        "ghp_",
        "gho_",
        "github_pat_",
        "AKIA",
        "xoxb-",
        "xoxp-",
        "xoxa-",
        "AIza",
    ];
    loop {
        let mut hit: Option<(usize, usize)> = None;
        for pfx in &key_prefixes {
            let mut search_from = 0usize;
            while let Some(rel) = s[search_from..].find(pfx) {
                let start = search_from + rel;
                // Ensure prefix is not in the middle of an ASCII word
                let prev_ok = start == 0 || !s.as_bytes()[start - 1].is_ascii_alphanumeric();
                let mut end = start + pfx.len();
                let bytes = s.as_bytes();
                while end < bytes.len()
                    && (bytes[end].is_ascii_alphanumeric() || matches!(bytes[end], b'-' | b'_'))
                {
                    end += 1;
                }
                if prev_ok && end - start >= 16 {
                    hit = Some((start, end));
                    break;
                }
                search_from = start + pfx.len();
            }
            if hit.is_some() {
                break;
            }
        }
        if let Some((start, end)) = hit {
            s.replace_range(start..end, "[已脱敏密钥]");
            push_kind("api_key", &mut count, &mut kinds);
        } else {
            break;
        }
    }

    // Pass 1b: `Bearer <token>`
    {
        let mut search_from = 0usize;
        while search_from < s.len() {
            let lower_tail = s[search_from..].to_ascii_lowercase();
            let Some(rel) = lower_tail.find("bearer ") else {
                break;
            };
            let tok_start = search_from + rel + "bearer ".len();
            let bytes = s.as_bytes();
            let mut tok_end = tok_start;
            while tok_end < bytes.len()
                && (bytes[tok_end].is_ascii_alphanumeric()
                    || matches!(bytes[tok_end], b'.' | b'-' | b'_' | b'~' | b'+' | b'/'))
            {
                tok_end += 1;
            }
            if tok_end - tok_start >= 16 {
                s.replace_range(tok_start..tok_end, "[已脱敏密钥]");
                push_kind("api_key", &mut count, &mut kinds);
                search_from = tok_start + "[已脱敏密钥]".len();
            } else {
                search_from = tok_start;
            }
        }
    }

    // Pass 2: Email addresses (`local@domain.tld`) embedded inside any punctuation
    {
        let mut search_from = 0usize;
        while let Some(rel) = s[search_from..].find('@') {
            let at = search_from + rel;
            let bytes = s.as_bytes();
            let mut left = at;
            while left > 0
                && (bytes[left - 1].is_ascii_alphanumeric()
                    || matches!(bytes[left - 1], b'.' | b'_' | b'%' | b'+' | b'-'))
            {
                left -= 1;
            }
            let mut right = at + 1;
            while right < bytes.len()
                && (bytes[right].is_ascii_alphanumeric() || matches!(bytes[right], b'.' | b'-'))
            {
                right += 1;
            }
            while right > at + 1 && matches!(bytes[right - 1], b'.' | b'-') {
                right -= 1;
            }
            let domain = &s[at + 1..right];
            let valid_email = left < at
                && domain.contains('.')
                && domain
                    .rsplit('.')
                    .next()
                    .is_some_and(|tld| tld.len() >= 2 && tld.bytes().all(|b| b.is_ascii_alphabetic()));
            if valid_email {
                s.replace_range(left..right, "[已脱敏邮箱]");
                push_kind("email", &mut count, &mut kinds);
                search_from = left + "[已脱敏邮箱]".len();
            } else {
                search_from = at + 1;
            }
        }
    }

    // Pass 3: Private / Intranet IPv4 addresses (`10.x.x.x`, `172.16-31.x.x`, `192.168.x.x`)
    {
        let mut idx = 0usize;
        while idx < s.len() {
            let bytes = s.as_bytes();
            if bytes[idx].is_ascii_digit()
                && (idx == 0 || (!bytes[idx - 1].is_ascii_alphanumeric() && bytes[idx - 1] != b'.'))
            {
                let mut end = idx;
                while end < bytes.len() && (bytes[end].is_ascii_digit() || bytes[end] == b'.') {
                    end += 1;
                }
                while end > idx && bytes[end - 1] == b'.' {
                    end -= 1;
                }
                let next_ok = end == bytes.len() || !bytes[end].is_ascii_alphanumeric();
                let candidate = &s[idx..end];
                let parts: Vec<u8> = candidate
                    .split('.')
                    .filter_map(|p| (!p.is_empty() && p.len() <= 3).then(|| p.parse::<u8>().ok()).flatten())
                    .collect();
                if next_ok && parts.len() == 4 && candidate.matches('.').count() == 3 {
                    let is_private = parts[0] == 10
                        || (parts[0] == 192 && parts[1] == 168)
                        || (parts[0] == 172 && (16..=31).contains(&parts[1]));
                    if is_private {
                        s.replace_range(idx..end, "[已脱敏内网IP]");
                        push_kind("private_ip", &mut count, &mut kinds);
                        idx += "[已脱敏内网IP]".len();
                        continue;
                    }
                }
                idx = end.max(idx + 1);
            } else {
                idx += s[idx..].chars().next().map_or(1, char::len_utf8);
            }
        }
    }

    // Pass 4: 18-digit Mainland ID cards & 11-digit Mainland mobile numbers
    {
        let mut idx = 0usize;
        while idx < s.len() {
            let bytes = s.as_bytes();
            if bytes[idx].is_ascii_digit() && (idx == 0 || !bytes[idx - 1].is_ascii_digit()) {
                let mut end = idx;
                while end < bytes.len() && bytes[end].is_ascii_digit() {
                    end += 1;
                }
                // Optional trailing X/x for 18-digit ID card
                let mut id_end = end;
                if end - idx == 17 && end < bytes.len() && matches!(bytes[end], b'X' | b'x') {
                    id_end = end + 1;
                }
                let next_digit = id_end < bytes.len() && bytes[id_end].is_ascii_digit();
                if !next_digit && id_end - idx == 18 {
                    s.replace_range(idx..id_end, "[已脱敏证件号]");
                    push_kind("id_card", &mut count, &mut kinds);
                    idx += "[已脱敏证件号]".len();
                    continue;
                }
                if !next_digit
                    && end - idx == 11
                    && bytes[idx] == b'1'
                    && (b'3'..=b'9').contains(&bytes[idx + 1])
                {
                    s.replace_range(idx..end, "[已脱敏手机号]");
                    push_kind("phone", &mut count, &mut kinds);
                    idx += "[已脱敏手机号]".len();
                    continue;
                }
                idx = id_end.max(idx + 1);
            } else {
                idx += s[idx..].chars().next().map_or(1, char::len_utf8);
            }
        }
    }

    (s, count, kinds)
}

pub fn preview_sanitized_promotion(conn: &Connection, claim_ids: &[String]) -> Result<Value, String> {
    let mut items = Vec::new();
    let mut total_redactions = 0usize;
    let mut locked_raw_files = 0usize;

    for cid in claim_ids {
        let row = conn
            .query_row(
                "SELECT claim_kind, statement, source_excerpt, file_hash, privacy_lock, source_title
                 FROM local_kg_claims WHERE id = ?1",
                params![cid],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, i32>(4)? != 0,
                        r.get::<_, String>(5)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some((kind, stmt_text, excerpt, fhash, plock, stitle)) = row {
            let (clean_stmt, c1, k1) = sanitize_text_pii(&stmt_text);
            let (clean_exc, c2, k2) = sanitize_text_pii(&excerpt);
            let mut merged_kinds = k1;
            for k in k2 {
                if !merged_kinds.contains(&k) {
                    merged_kinds.push(k);
                }
            }
            total_redactions += c1 + c2;
            if plock {
                locked_raw_files += 1;
            }
            items.push(json!({
                "claimId": cid,
                "kind": kind,
                "originalStatement": stmt_text,
                "sanitizedStatement": clean_stmt,
                "sanitizedExcerpt": clean_exc,
                "redactionCount": c1 + c2,
                "redactionKinds": merged_kinds,
                "rawFileLockedOnDevice": plock,
                "sourceFingerprint": fhash,
                "sourceLabel": if plock { "本机受保护知识源（仅同步脱敏结论）".to_string() } else { stitle }
            }));
        }
    }

    Ok(json!({
        "ok": true,
        "totalClaims": items.len(),
        "totalRedactions": total_redactions,
        "lockedRawFilesCount": locked_raw_files,
        "rawBytesUploaded": 0,
        "items": items
    }))
}

/// Phase 5: Applies an Organization / Project Brain Delta Mirror snapshot downloaded from Cloud
/// into the local SQLite database + FTS5 + local vector store so offline queries recall the
/// entire Organization Brain in <10ms!
pub fn ingest_org_brain_mirror_delta(conn: &Connection, payload: &Value) -> Result<Value, String> {
    let org_id = payload
        .get("orgId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(DEFAULT_LOCAL_ORG_ID);
    let scope_kind = payload
        .get("scopeKind")
        .and_then(|v| v.as_str())
        .filter(|s| matches!(*s, "org" | "project"))
        .unwrap_or("org");
    let scope_id = payload
        .get("scopeId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(org_id);
    let now = now_iso8601();

    let mut objects_synced = 0usize;
    let mut claims_synced = 0usize;
    let mut edges_synced = 0usize;

    if let Some(objs) = payload.get("objects").and_then(|v| v.as_array()) {
        for o in objs {
            let Some(id) = o.get("id").and_then(|v| v.as_str()) else { continue };
            let Some(name) = o.get("name").and_then(|v| v.as_str()) else { continue };
            let kind = o.get("kind").and_then(|v| v.as_str()).unwrap_or("concept");
            let aliases = o
                .get("aliases")
                .map(|v| v.to_string())
                .unwrap_or_else(|| "[]".to_string());
            conn.execute(
                "INSERT INTO local_kg_objects (id, org_id, scope_kind, scope_id, object_kind, name, aliases_json, created_by, privacy_lock, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'import', 0, ?8, ?8)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, aliases_json = excluded.aliases_json, updated_at = excluded.updated_at",
                params![id, org_id, scope_kind, scope_id, kind, name, aliases, now],
            )
            .map_err(|e| e.to_string())?;
            objects_synced += 1;
        }
    }

    if let Some(clms) = payload.get("claims").and_then(|v| v.as_array()) {
        for c in clms {
            let Some(id) = c.get("id").and_then(|v| v.as_str()) else { continue };
            let Some(stmt_text) = c.get("statement").and_then(|v| v.as_str()) else { continue };
            let kind = c.get("kind").and_then(|v| v.as_str()).unwrap_or("fact");
            let status = c.get("status").and_then(|v| v.as_str()).unwrap_or("accepted");
            let conf = c.get("confidence").and_then(|v| v.as_f64()).unwrap_or(0.9);
            let about_json = c
                .get("aboutObjectIds")
                .map(|v| v.to_string())
                .unwrap_or_else(|| "[]".to_string());
            let sup_cnt = c.get("supportingCount").and_then(|v| v.as_i64()).unwrap_or(1);
            let con_cnt = c.get("contradictingCount").and_then(|v| v.as_i64()).unwrap_or(0);
            let vec_blob = encode_f32_blob(&compute_local_ngram_embedding(stmt_text));

            conn.execute(
                "INSERT INTO local_kg_claims (
                    id, org_id, scope_kind, scope_id, claim_kind, statement, status, confidence,
                    created_by, about_object_ids_json, supporting_count, contradicting_count,
                    source_kind, source_ref, source_title, source_excerpt,
                    vector_blob, vector_model, created_at, updated_at
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                    'import', ?9, ?10, ?11,
                    'org_mirror', 'cloud_delta', '组织大脑镜像', ?6,
                    ?12, 'local-ngram-128', ?13, ?13
                 )
                 ON CONFLICT(id) DO UPDATE SET statement = excluded.statement, status = excluded.status,
                    supporting_count = excluded.supporting_count, contradicting_count = excluded.contradicting_count,
                    vector_blob = excluded.vector_blob, updated_at = excluded.updated_at",
                params![id, org_id, scope_kind, scope_id, kind, stmt_text, status, conf, about_json, sup_cnt, con_cnt, vec_blob, now],
            )
            .map_err(|e| e.to_string())?;
            let _ = conn.execute("DELETE FROM local_kg_claims_fts WHERE claim_id = ?1", params![id]);
            let _ = conn.execute(
                "INSERT INTO local_kg_claims_fts (claim_id, statement, source_excerpt) VALUES (?1, ?2, '')",
                params![id, stmt_text],
            );
            claims_synced += 1;
        }
    }

    if let Some(edges) = payload.get("edges").and_then(|v| v.as_array()) {
        for e in edges {
            let Some(id) = e.get("id").and_then(|v| v.as_str()) else { continue };
            let src_kind = e.get("src").and_then(|s| s.get("kind")).and_then(|v| v.as_str()).unwrap_or("claim");
            let Some(src_id) = e.get("src").and_then(|s| s.get("id")).and_then(|v| v.as_str()) else { continue };
            let dst_kind = e.get("dst").and_then(|s| s.get("kind")).and_then(|v| v.as_str()).unwrap_or("object");
            let Some(dst_id) = e.get("dst").and_then(|s| s.get("id")).and_then(|v| v.as_str()) else { continue };
            let rel = e.get("relation").and_then(|v| v.as_str()).unwrap_or("about");

            conn.execute(
                "INSERT INTO local_kg_edges (id, org_id, scope_kind, scope_id, src_kind, src_id, relation, dst_kind, dst_id, status, created_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'active', 'import', ?10)
                 ON CONFLICT(id) DO UPDATE SET status = 'active'",
                params![id, org_id, scope_kind, scope_id, src_kind, src_id, rel, dst_kind, dst_id, now],
            )
            .map_err(|e| e.to_string())?;
            edges_synced += 1;
        }
    }

    let rev = bump_scope_revision(conn, scope_kind, scope_id);
    Ok(json!({
        "ok": true,
        "scopeKind": scope_kind,
        "scopeId": scope_id,
        "revision": rev,
        "objectsSynced": objects_synced,
        "claimsSynced": claims_synced,
        "edgesSynced": edges_synced,
        "syncedAt": now
    }))
}
