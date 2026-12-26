use crate::store::Store;
use axum::http::StatusCode;
use chrono::Utc;
use serde_json::{json, Map, Value};

const STEP_COUNT: usize = 6;
const ARTIFACT_SLOTS: usize = 10;

pub fn should_route_post_to_hydration(body: &Value) -> bool {
    ["workshopId", "id", "steps", "artifacts", "report"]
        .iter()
        .any(|k| body.get(*k).is_some_and(|v| !v.is_null()))
}

fn build_ideas_skeleton() -> Value {
    json!({
        "phase": "start", "sketches": [], "seed": "", "method": "S · 替换",
        "scamperQuestion": "", "variants": [], "votes": {}
    })
}

fn build_step_skeleton(idx: usize) -> Value {
    json!({
        "index": idx, "id": format!("step-{}", idx + 1), "messages": [], "summary": "",
        "completed": false, "confirmed": false, "needsReview": false, "ready": false,
        "canConfirm": false, "fields": {}, "notes": [], "candidates": Value::Null,
        "chosen": Value::Null, "studentQuestion": "", "guideDraft": Value::Null, "guideVersion": 0,
        "discoveryPhoto": Value::Null, "interviewTranscript": "", "interviewQuotes": [],
        "personaChosen": Value::Null, "personaDetails": Value::Null, "hmwOriginal": Value::Null,
        "hmwRewrites": [], "hmwChoice": Value::Null, "ideas": build_ideas_skeleton(),
        "prototypeImage": Value::Null, "customPrototypeImage": Value::Null,
        "generatedPrompt": Value::Null, "storyboardPanels": [], "storyApproved": false,
        "feedbackGrid": Value::Null, "testChecklist": Value::Null
    })
}

fn build_workshop_skeleton(id: &str, now: &str) -> Value {
    let steps: Vec<Value> = (0..STEP_COUNT).map(build_step_skeleton).collect();
    json!({
        "id": id, "title": "设计思维工作坊", "teamName": "", "members": "",
        "createdAt": now, "updatedAt": now, "currentStep": 0,
        "engine": { "port": 11434, "model": "qwen3.5:4b" },
        "steps": steps,
        "artifacts": { "drafts": vec![Value::Null; ARTIFACT_SLOTS], "saved": vec![Value::Null; ARTIFACT_SLOTS] },
        "report": { "markdown": "", "confirmed": false, "facts": {} }
    })
}

fn merge_step_object(idx: usize, base: &mut Value, incoming: &Value) {
    if !base.is_object() { *base = build_step_skeleton(idx); }
    let Some(inc_obj) = incoming.as_object() else { return };
    let inc_comp = inc_obj.get("completed").and_then(|v| v.as_bool());
    let inc_conf = inc_obj.get("confirmed").and_then(|v| v.as_bool());
    let Some(base_obj) = base.as_object_mut() else { return };

    for (k, v) in inc_obj {
        match k.as_str() {
            "fields" => { if v.is_object() { base_obj.insert(k.clone(), v.clone()); } }
            "ideas" => if let Some(ideas_in) = v.as_object() {
                let mut ideas_base = base_obj.get("ideas").cloned().filter(|val| val.is_object()).unwrap_or_else(build_ideas_skeleton);
                if let Some(ib) = ideas_base.as_object_mut() {
                    for (ik, iv) in ideas_in { ib.insert(ik.clone(), iv.clone()); }
                    for ak in ["sketches", "variants"] {
                        if !ib.get(ak).is_some_and(|x| x.is_array()) { ib.insert(ak.to_string(), json!([])); }
                    }
                    if !ib.get("votes").is_some_and(|x| x.is_object()) { ib.insert("votes".to_string(), json!({})); }
                }
                base_obj.insert("ideas".to_string(), ideas_base);
            },
            "messages" | "notes" | "interviewQuotes" | "hmwRewrites" | "storyboardPanels" => {
                if v.is_array() { base_obj.insert(k.clone(), v.clone()); }
            }
            _ => { base_obj.insert(k.clone(), v.clone()); }
        }
    }

    match (inc_comp, inc_conf) {
        (Some(comp), Some(conf)) => {
            base_obj.insert("completed".to_string(), json!(comp));
            base_obj.insert("confirmed".to_string(), json!(conf));
        }
        (Some(b), None) | (None, Some(b)) => {
            base_obj.insert("completed".to_string(), json!(b));
            base_obj.insert("confirmed".to_string(), json!(b));
        }
        (None, None) => for bk in ["completed", "confirmed"] {
            if !base_obj.get(bk).is_some_and(|x| x.is_boolean()) { base_obj.insert(bk.to_string(), json!(false)); }
        },
    }

    if !base_obj.get("index").is_some_and(|x| x.is_number()) { base_obj.insert("index".to_string(), json!(idx)); }
    if !base_obj.get("id").and_then(|x| x.as_str()).is_some_and(|s| !s.trim().is_empty()) {
        base_obj.insert("id".to_string(), json!(format!("step-{}", idx + 1)));
    }
    if !base_obj.get("summary").is_some_and(|x| x.is_string()) { base_obj.insert("summary".to_string(), json!("")); }
    for ak in ["messages", "notes", "interviewQuotes", "hmwRewrites", "storyboardPanels"] {
        if !base_obj.get(ak).is_some_and(|x| x.is_array()) { base_obj.insert(ak.to_string(), json!([])); }
    }
    if !base_obj.get("fields").is_some_and(|x| x.is_object()) { base_obj.insert("fields".to_string(), json!({})); }
    if !base_obj.get("ideas").is_some_and(|x| x.is_object()) { base_obj.insert("ideas".to_string(), build_ideas_skeleton()); }
    for bk in ["needsReview", "ready", "canConfirm", "storyApproved"] {
        if !base_obj.get(bk).is_some_and(|x| x.is_boolean()) { base_obj.insert(bk.to_string(), json!(false)); }
    }
}

fn pad_artifact_slots(raw: Option<&Value>) -> Vec<Value> {
    let mut slots = raw.and_then(|v| v.as_array()).cloned().unwrap_or_default();
    if slots.len() < ARTIFACT_SLOTS { slots.resize(ARTIFACT_SLOTS, Value::Null); }
    slots
}

fn merge_artifacts(base: &mut Value, incoming: Option<&Value>) {
    if !base.is_object() {
        *base = json!({ "drafts": vec![Value::Null; ARTIFACT_SLOTS], "saved": vec![Value::Null; ARTIFACT_SLOTS] });
    }
    match incoming {
        Some(Value::Object(inc_map)) => if let Some(base_map) = base.as_object_mut() {
            for (k, v) in inc_map { base_map.insert(k.clone(), v.clone()); }
        },
        Some(Value::Array(arr)) => {
            let (mut drafts, mut saved) = (vec![Value::Null; ARTIFACT_SLOTS], vec![Value::Null; ARTIFACT_SLOTS]);
            for (i, item) in arr.iter().enumerate() {
                let slot = ["slot", "cardIndex", "index"]
                    .iter()
                    .find_map(|k| item.get(*k).and_then(|v| v.as_u64()))
                    .map(|n| n as usize)
                    .unwrap_or(i);
                if slot < ARTIFACT_SLOTS {
                    if let Some(obj) = item.as_object() {
                        let val = obj.get("html").or_else(|| obj.get("saved")).or_else(|| obj.get("content")).cloned().unwrap_or_else(|| item.clone());
                        drafts[slot] = obj.get("draft").cloned().unwrap_or_else(|| val.clone());
                        saved[slot] = val;
                    } else {
                        drafts[slot] = item.clone();
                        saved[slot] = item.clone();
                    }
                }
            }
            if let Some(base_map) = base.as_object_mut() {
                base_map.insert("items".to_string(), Value::Array(arr.clone()));
                base_map.insert("drafts".to_string(), Value::Array(drafts));
                base_map.insert("saved".to_string(), Value::Array(saved));
            }
            return;
        }
        _ => {}
    }
    if let Some(base_map) = base.as_object_mut() {
        let (drafts, saved) = (pad_artifact_slots(base_map.get("drafts")), pad_artifact_slots(base_map.get("saved")));
        base_map.insert("drafts".to_string(), Value::Array(drafts));
        base_map.insert("saved".to_string(), Value::Array(saved));
    }
}

fn merge_report(base: &mut Value, incoming: Option<&Value>, replace_object: bool) {
    if !base.is_object() { *base = json!({ "markdown": "", "confirmed": false, "facts": {} }); }
    match incoming {
        Some(Value::Object(inc_map)) => {
            if replace_object {
                let facts = base.get("facts").cloned().filter(|v| v.is_object()).unwrap_or_else(|| json!({}));
                *base = json!({ "markdown": "", "confirmed": false, "facts": facts });
            }
            if let Some(base_map) = base.as_object_mut() {
                for (k, v) in inc_map { base_map.insert(k.clone(), v.clone()); }
            }
        }
        Some(Value::String(md)) => if let Some(base_map) = base.as_object_mut() {
            base_map.insert("markdown".to_string(), json!(md));
        },
        _ => {}
    }
    if let Some(base_map) = base.as_object_mut() {
        if !base_map.get("markdown").is_some_and(|v| v.is_string()) { base_map.insert("markdown".to_string(), json!("")); }
        if !base_map.get("confirmed").is_some_and(|v| v.is_boolean()) { base_map.insert("confirmed".to_string(), json!(false)); }
        if !base_map.get("facts").is_some_and(|v| v.is_object()) { base_map.insert("facts".to_string(), json!({})); }
    }
}

fn normalize_members_value(val: &Value) -> Option<String> {
    match val {
        Value::String(s) => Some(s.trim().to_string()),
        Value::Array(arr) => Some(
            arr.iter()
                .filter_map(|x| x.as_str().or_else(|| x.get("name").and_then(|n| n.as_str())))
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", "),
        ),
        _ => None,
    }
}

fn infer_current_step(steps: &[Value]) -> usize {
    steps
        .iter()
        .enumerate()
        .take(STEP_COUNT)
        .filter(|(_, st)| {
            st.get("completed").and_then(|v| v.as_bool()).unwrap_or(false)
                || st.get("confirmed").and_then(|v| v.as_bool()).unwrap_or(false)
        })
        .map(|(idx, _)| (idx + 1).min(STEP_COUNT - 1))
        .next_back()
        .unwrap_or(0)
}

fn apply_payload_onto_workshop(ws: &mut Value, payload: &Map<String, Value>, reset_steps: bool) {
    if let Some(t) = payload.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
        ws["title"] = json!(t);
    }
    if let Some(team) = payload.get("teamName").and_then(|v| v.as_str()) { ws["teamName"] = json!(team.trim()); }
    if let Some(mem) = payload.get("members").and_then(normalize_members_value) { ws["members"] = json!(mem); }
    if let Some(ca) = payload.get("createdAt").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
        ws["createdAt"] = json!(ca);
    }
    if let Some(tags) = payload.get("tags").and_then(|v| v.as_array()) { ws["tags"] = Value::Array(tags.clone()); }
    if let Some(cv) = payload.get("coverVersion").and_then(|v| v.as_str()) { ws["coverVersion"] = json!(cv); }
    if let Some(eng_in) = payload.get("engine").and_then(|v| v.as_object()) {
        if !ws.get("engine").is_some_and(|v| v.is_object()) { ws["engine"] = json!({ "port": 11434, "model": "qwen3.5:4b" }); }
        if let Some(eng_base) = ws["engine"].as_object_mut() {
            for (k, v) in eng_in.iter().filter(|(_, v)| !v.is_null()) { eng_base.insert(k.clone(), v.clone()); }
            if !eng_base.get("port").is_some_and(|v| v.is_number()) { eng_base.insert("port".to_string(), json!(11434)); }
            if !eng_base.get("model").is_some_and(|v| v.is_string()) { eng_base.insert("model".to_string(), json!("qwen3.5:4b")); }
        }
    }

    match payload.get("steps") {
        Some(Value::Array(arr)) => {
            let mut next_steps = if reset_steps {
                (0..STEP_COUNT).map(build_step_skeleton).collect()
            } else {
                ws.get("steps").and_then(|v| v.as_array()).cloned().unwrap_or_default()
            };
            while next_steps.len() < STEP_COUNT { next_steps.push(build_step_skeleton(next_steps.len())); }
            next_steps.truncate(STEP_COUNT);
            for (idx, inc_step) in arr.iter().take(STEP_COUNT).enumerate() {
                merge_step_object(idx, &mut next_steps[idx], inc_step);
            }
            ws["steps"] = Value::Array(next_steps);
        }
        Some(Value::Object(step_map)) => if let Some(steps_arr) = ws.get_mut("steps").and_then(|v| v.as_array_mut()) {
            for (k, inc_step) in step_map {
                if let Ok(idx) = k.trim().parse::<usize>() {
                    if idx < STEP_COUNT { merge_step_object(idx, &mut steps_arr[idx], inc_step); }
                }
            }
        },
        _ => {}
    }

    merge_artifacts(&mut ws["artifacts"], payload.get("artifacts"));
    merge_report(&mut ws["report"], payload.get("report"), reset_steps);

    if let Some(raw_step) = payload.get("currentStep").and_then(|v| v.as_i64()) {
        ws["currentStep"] = json!(raw_step.clamp(0, (STEP_COUNT - 1) as i64));
    } else if payload.get("steps").is_some() || !ws.get("currentStep").is_some_and(|v| v.is_number()) {
        let inferred = ws.get("steps").and_then(|v| v.as_array()).map(|s| infer_current_step(s)).unwrap_or(0);
        ws["currentStep"] = json!(inferred);
    }
}

impl Store {
    pub fn validate_exact_workshop_id(raw: &str) -> Result<String, String> {
        let trimmed = raw.trim();
        if trimmed.is_empty() { return Err("invalid_workshop_id: workshop id must not be empty".to_string()); }
        if trimmed.len() > 128 { return Err("invalid_workshop_id: workshop id exceeds 128 characters".to_string()); }
        if trimmed.contains('\0') || trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") {
            return Err("invalid_workshop_id: path traversal or separator forbidden".to_string());
        }
        if !trimmed.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
            return Err("invalid_workshop_id: must match [A-Za-z0-9_-]".to_string());
        }
        Ok(trimmed.to_string())
    }

    pub fn upsert_hydrated_workshop(
        &self,
        payload: &Value,
        path_id_override: Option<&str>,
    ) -> Result<Value, (StatusCode, String)> {
        let Some(payload_obj) = payload.as_object() else {
            return Err((StatusCode::BAD_REQUEST, "invalid_hydration_payload: expected JSON object".to_string()));
        };
        let validated_path_id = match path_id_override {
            Some(p) => Some(Self::validate_exact_workshop_id(p).map_err(|e| (StatusCode::BAD_REQUEST, e))?),
            None => None,
        };
        let parse_body_id = |field: &str| -> Result<Option<String>, (StatusCode, String)> {
            match payload_obj.get(field) {
                None | Some(Value::Null) => Ok(None),
                Some(Value::String(s)) => Self::validate_exact_workshop_id(s).map(Some).map_err(|e| (StatusCode::BAD_REQUEST, e)),
                Some(_) => Err((StatusCode::BAD_REQUEST, format!("invalid_workshop_id: {field} must be a string"))),
            }
        };
        let (body_wid, body_id) = (parse_body_id("workshopId")?, parse_body_id("id")?);
        if let (Some(ref wid), Some(ref bid)) = (&body_wid, &body_id) {
            if wid != bid { return Err((StatusCode::BAD_REQUEST, "workshop_id_mismatch".to_string())); }
        }
        let target_id = match (validated_path_id, body_wid.or(body_id)) {
            (Some(pid), Some(bid)) if pid != bid => return Err((StatusCode::BAD_REQUEST, "workshop_id_mismatch".to_string())),
            (Some(pid), _) => pid,
            (None, Some(bid)) => bid,
            (None, None) => return Err((StatusCode::BAD_REQUEST, "invalid_workshop_id: missing workshopId or id".to_string())),
        };

        let now = Utc::now().to_rfc3339();
        let mut ws = build_workshop_skeleton(&target_id, &now);
        if let Some(existing_obj) = self.load_workshop(&target_id).and_then(|v| v.as_object().cloned()) {
            apply_payload_onto_workshop(&mut ws, &existing_obj, false);
            // The local parent is device-owned. Never link a group using a remote payload.
            if let Some(id) = existing_obj.get("localProjectId").and_then(Value::as_str) {
                ws["localProjectId"] = json!(id);
            }
            if let Some(ts) = existing_obj.get("updatedAt").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                ws["updatedAt"] = json!(ts);
            }
        }
        apply_payload_onto_workshop(&mut ws, payload_obj, true);
        ws["id"] = json!(target_id);
        if payload_obj.contains_key("members") {
            crate::local_projects::validate_bound_members(self, &ws, ws["members"].as_str().unwrap_or_default())
                .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
        }
        crate::local_projects::apply_project_title(self, &mut ws);

        if let Some(cloud_ts) = payload_obj.get("updatedAt").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
            ws["updatedAt"] = json!(cloud_ts);
            self.save_workshop_preserving_timestamp(&mut ws, true).map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
        } else {
            self.save_workshop_preserving_timestamp(&mut ws, false).map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
        }
        Ok(ws)
    }
}
