use crate::ollama;
use chrono::Utc;
use serde_json::{json, Map, Value};

mod explicit_fields;
mod test_preparation;
use explicit_fields::parse_explicit_fields;

pub const STEP_REQUIRED: [&[&str]; 6] = [
    &["目标用户", "具体场景", "遇到的问题"],
    &["访谈对象", "想了解什么"],
    &["画像名称", "核心需求", "目标用户", "具体场景", "核心阻碍", "期望结果"],
    &["一句话点子", "使用过程", "最想验证什么"],
    &["原型用途", "展示图说明"],
    &["测试目标", "现场反馈", "本轮改进"],
];

pub const STEP_ARTIFACT_INDEXES: [&[usize]; 6] = [
    &[0],
    &[1, 2],
    &[3, 4],
    &[5],
    &[6],
    &[7, 8, 9],
];

pub const AIDT_SYSTEM: &str = "你是中国传媒大学设计思维学院 AIDT 设计思维工作坊的「现场引导师」。\
学生小组正围坐在实体工作桌旁，手边有便利贴和大白板，这台电脑放在桌面上作为你们的实时语音引导师。\
在每个环节中，请引导小组进行限时线下白板/便利贴共创（明确给出几分钟的限时建议，如「请小组进行 5 分钟头脑风暴」），并在讨论结束后提醒大家拍照上传白板与便利贴成果。\
请只使用自然、亲切、适合现场口头播报的中文回复（每次 2-4 句，简洁有力）。\
严格区分学生提交的真实材料、推论与待核实项；不要编造未发生的访谈原话或实测结论。";

pub fn is_english_lang(lang: &str) -> bool {
    let trimmed = lang.trim();
    trimmed.eq_ignore_ascii_case("en") || trimmed.to_ascii_lowercase().starts_with("en-")
}

pub fn ws_is_en(ws: &Value) -> bool {
    ws.pointer("/engine/lang")
        .and_then(|v| v.as_str())
        .map(is_english_lang)
        .unwrap_or(false)
}

pub fn field_label_en(zh_key: &str) -> &'static str {
    match zh_key {
        "目标用户" => "Target User",
        "具体场景" => "Specific Context",
        "遇到的问题" | "核心问题" => "Core Problem",
        "本轮命题" => "Chosen Proposition",
        "访谈对象" => "Interviewee",
        "想了解什么" | "访谈目的" => "Interview Goal",
        "主要问题" => "Core Questions",
        "扩展问题" => "Follow-up Questions",
        "一句原话" | "用户原话" => "Key User Quote",
        "当时情境" | "当时发生了什么" => "What Happened",
        "观察到的行为" => "Observed Behavior",
        "画像名称" => "Persona Name",
        "核心需求" => "Core Needs",
        "核心阻碍" | "主要障碍" => "Core Obstacles",
        "期望结果" => "Desired Outcome",
        "一句话点子" => "One-Line Idea",
        "使用过程" => "User Flow",
        "最想验证什么" => "Key Hypothesis to Test",
        "原型用途" => "Prototype Purpose",
        "展示图说明" => "Visual Explanation",
        "测试目标" | "测试目的" => "Testing Goal",
        "现场反馈" | "测试反馈" => "Live Feedback",
        "本轮改进" | "改进要点" => "Key Improvements",
        _ => "Detail",
    }
}

fn field_english_aliases(zh_key: &str) -> &'static [&'static str] {
    match zh_key {
        "目标用户" => &["target user", "target users", "target audience"],
        "具体场景" => &["specific context", "context", "scenario"],
        "遇到的问题" => &["core problem", "problem", "pain point"],
        "访谈对象" => &["interviewee", "participant"],
        "想了解什么" => &["interview goal", "what to learn", "research goal"],
        "一句原话" => &["key user quote", "user quote", "selected quote", "quote"],
        "当时情境" => &["what happened", "interview context", "situation"],
        "画像名称" => &["persona name", "persona"],
        "核心需求" => &["core needs", "core need", "needs"],
        "核心阻碍" => &["core obstacles", "core obstacle", "core barriers", "obstacles", "barriers"],
        "期望结果" => &["desired outcome", "expected outcome", "outcome"],
        "一句话点子" => &["one-line idea", "one line idea", "idea"],
        "使用过程" => &["user flow", "how users use it", "usage flow"],
        "最想验证什么" => &["key hypothesis to test", "what to validate", "hypothesis to test"],
        "原型用途" => &["prototype purpose", "purpose"],
        "展示图说明" => &["visual explanation", "visual notes", "structure notes"],
        "测试目标" => &["testing goal", "test goal"],
        "现场反馈" => &["live feedback", "test feedback", "feedback"],
        "本轮改进" => &["key improvements", "improvements", "next iteration"],
        _ => &[],
    }
}

pub fn system_prompt_for_lang(lang: &str) -> String {
    if is_english_lang(lang) {
        "You are the live studio facilitator for the AIDT Design Thinking Workshop (Powered by WorkspaceX). \
The team is collaborating around a physical table with sticky notes and a whiteboard while using this studio as their real-time facilitator. \
Guide the team through time-boxed tabletop whiteboard/sticky-note activities, keep spoken replies warm, concise, and natural in English (2-4 sentences), \
and strictly distinguish verified user evidence from hypotheses without fabricating quotes or test findings. \
Keep all JSON schema property names exact."
            .to_string()
    } else {
        AIDT_SYSTEM.to_string()
    }
}

pub fn scamper_method_en(method: &str) -> &'static str {
    match method {
        "S · 替换" => "S · Substitute",
        "C · 组合" => "C · Combine",
        "A · 借鉴" => "A · Adapt",
        "M · 调整" => "M · Modify",
        "P · 转作他用" => "P · Put to Another Use",
        "E · 去除" => "E · Eliminate",
        "R · 反转或重排" => "R · Reverse / Rearrange",
        _ => "SCAMPER",
    }
}

pub fn scamper_base_prompt(method: &str) -> &'static str {
    scamper_base_prompt_for_lang(method, false)
}

pub fn scamper_base_prompt_for_lang(method: &str, is_en: bool) -> &'static str {
    if is_en {
        match method {
            "S · 替换" | "S · Substitute" => "Which person, tool, or step could we substitute?",
            "C · 组合" | "C · Combine" => "Which two mechanisms or touchpoints could we combine?",
            "A · 借鉴" | "A · Adapt" => "What pattern from another domain could we adapt here?",
            "M · 调整" | "M · Modify" => "How could we change the timing, format, or scale of a step?",
            "P · 转作他用" | "P · Put to Another Use" => "How else could existing assets or signals be put to use?",
            "E · 去除" | "E · Eliminate" => "Which step or constraint can we eliminate while still achieving the goal?",
            "R · 反转或重排" | "R · Reverse / Rearrange" => "What happens if we swap roles or reorder the sequence?",
            _ => "How could we reshape the current concept from this angle?",
        }
    } else {
        match method {
            "S · 替换" => "可以换掉哪一个人、工具或环节？",
            "C · 组合" => "可以把哪两种做法合在一起？",
            "A · 借鉴" => "其他场景有什么做法可借来试？",
            "M · 调整" => "可以改变哪个环节的时长、形式或规模？",
            "P · 转作他用" => "已有材料还可以怎么用？",
            "E · 去除" => "去掉哪一步或限制，用户仍能完成任务？",
            "R · 反转或重排" => "交换角色或调整顺序会怎样？",
            _ => "可以从这个角度怎么改造当前点子？",
        }
    }
}

pub fn is_unlocked(_ws: &Value, _step_index: usize) -> bool {
    // Users can start from or jump to any step (01–07) freely without sequential locking
    true
}

pub fn invalidate_downstream(ws: &mut Value, changed_step_index: usize) {
    let saved_arr = ws
        .pointer("/artifacts/saved")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    if let Some(steps) = ws.get_mut("steps").and_then(|v| v.as_array_mut()) {
        for j in (changed_step_index + 1)..6 {
            if let Some(st) = steps.get_mut(j) {
                let has_fields = st
                    .get("fields")
                    .and_then(|f| f.as_object())
                    .map(|m| !m.is_empty())
                    .unwrap_or(false);
                let has_notes = st
                    .get("notes")
                    .and_then(|n| n.as_array())
                    .map(|a| !a.is_empty())
                    .unwrap_or(false);
                let has_art = STEP_ARTIFACT_INDEXES[j]
                    .iter()
                    .any(|&idx| saved_arr.get(idx).map(|v| !v.is_null()).unwrap_or(false));
                if let Some(obj) = st.as_object_mut() {
                    obj.insert("confirmed".to_string(), json!(false));
                    if has_fields || has_notes || has_art {
                        obj.insert("needsReview".to_string(), json!(true));
                    }
                }
            }
        }
    }
    if let Some(rep) = ws.get_mut("report").and_then(|v| v.as_object_mut()) {
        rep.insert("confirmed".to_string(), json!(false));
    }
}

pub fn sync_step_handoff(ws: &mut Value, step_index: usize) {
    if step_index == 2 {
        let s0_confirmed = ws
            .pointer("/steps/0/confirmed")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if s0_confirmed {
            let who = ws.pointer("/steps/0/fields/目标用户").and_then(|v| v.as_str()).map(String::from);
            let scene = ws.pointer("/steps/0/fields/具体场景").and_then(|v| v.as_str()).map(String::from);
            let prob = ws.pointer("/steps/0/fields/遇到的问题").and_then(|v| v.as_str()).map(String::from);
            if let Some(fields) = ws.pointer_mut("/steps/2/fields").and_then(|v| v.as_object_mut()) {
                if !fields.contains_key("目标用户") {
                    if let Some(w) = who {
                        fields.insert("目标用户".to_string(), json!(w));
                    }
                }
                if !fields.contains_key("具体场景") {
                    if let Some(s) = scene {
                        fields.insert("具体场景".to_string(), json!(s));
                    }
                }
                if !fields.contains_key("核心阻碍") {
                    if let Some(p) = prob {
                        fields.insert("核心阻碍".to_string(), json!(p));
                    }
                }
            }
        }
    }
    if step_index == 5 {
        let s3_confirmed = ws
            .pointer("/steps/3/confirmed")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if s3_confirmed {
            let verify_goal = ws
                .pointer("/steps/3/fields/最想验证什么")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);
            if let Some(goal) = verify_goal {
                if let Some(fields) = ws.pointer_mut("/steps/5/fields").and_then(|v| v.as_object_mut()) {
                    if !fields.contains_key("测试目标") {
                        fields.insert("测试目标".to_string(), json!(goal));
                    }
                }
            }
        }
    }
}

fn get_field(st: &Value, key: &str) -> String {
    st.pointer(&format!("/fields/{key}"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

fn set_field(st: &mut Value, key: &str, val: &str) {
    if let Some(fields) = st.get_mut("fields").and_then(|v| v.as_object_mut()) {
        fields.insert(key.to_string(), json!(val));
    }
}

fn push_note(st: &mut Value, value: &str, reply: &str, ai_powered: bool) {
    if let Some(notes) = st.get_mut("notes").and_then(|v| v.as_array_mut()) {
        notes.push(json!({
            "value": value,
            "reply": reply,
            "aiPowered": ai_powered,
            "timestamp": Utc::now().to_rfc3339()
        }));
    }
}

async fn understand_and_reply_with_llm(
    value: &str,
    all_keys: &[&str],
    existing: &Value,
    step_name: &str,
    model: &str,
    port: u16,
) -> Option<(Vec<(String, String)>, String)> {
    if model.trim().is_empty() {
        return None;
    }
    let mut field_props = Map::new();
    for k in all_keys {
        field_props.insert((*k).to_string(), json!({ "type": "string" }));
    }
    let schema = json!({
        "type": "object",
        "properties": {
            "fields": {
                "type": "object",
                "properties": field_props,
                "required": all_keys,
                "additionalProperties": false
            },
            "reply": { "type": "string" }
        },
        "required": ["fields", "reply"],
        "additionalProperties": false
    });
    let is_en = existing
        .get("__lang")
        .and_then(|v| v.as_str())
        .map(is_english_lang)
        .unwrap_or(false);
    let prompt = if is_en {
        let key_mapping: Vec<String> = all_keys
            .iter()
            .map(|k| format!("\"{k}\" ({})", field_label_en(k)))
            .collect();
        format!(
            "Current stage: {step_name}.\n\
Already collected fields: {existing}\n\
Target JSON field keys for this stage: {}\n\
Student message: \"{value}\"\n\n\
Return strict JSON with two properties:\n\
1. `fields`: Extract any values expressed in the student's message (supporting natural conversational English or Chinese, multiple fields in one sentence, and semantic inference) into the exact target JSON keys above. Write extracted field values in English matching the student's input; leave unmentioned fields as \"\".\n\
2. `reply`: Respond in warm, concise, natural English (2-3 sentences) as the workshop facilitator — briefly affirm what you captured, then guide the team only on the remaining target fields for this stage.",
            key_mapping.join(", ")
        )
    } else {
        format!(
            "当前环节：{step_name}。\n\
已有收集字段：{existing}\n\
本步所有目标字段：{}\n\
学生刚刚说：「{value}」\n\n\
请一次性完成两件事并以严格 JSON 返回：\n\
1. `fields`：智能理解学生发言（支持口语化、英文或中文、多字段合并在一句话、以及同义语义归纳——例如从“洞察/痛点/缺乏/希望/目标/想达成/反馈/建议”中自动提炼出对应的`核心需求`、`核心阻碍`、`期望结果`、`原型用途`、`展示图说明`、`测试目标`、`现场反馈`、`本轮改进`等，不要因为学生没写字面字段名就留空！若学生请求“帮我提炼/整理/确认”，请结合已有字段与发言把缺失字段提炼完整；纯提问或完全无关的字段填 \"\"）。\n\
2. `reply`：以亲切专业的「现场引导师」口吻用 2–3 句自然中文回应学生——先简短肯定并复述你理解到的核心内容，再仅围绕「本步目标字段」引导下一步动作；严禁提前提及或要求填写其他步骤的字段。",
            all_keys.join("、")
        )
    };
    let prompt = if all_keys == STEP_REQUIRED[5] {
        let constraint = if is_en {
            "For this stage use verbatim excerpts of the latest message only. Leave unspecified fields empty. Never treat your reply as feedback."
        } else {
            "本步字段只摘录本次用户发言中的连续原话，未提及的字段填空字符串，不要将引导师答复填入字段。"
        };
        format!("{prompt}\n{constraint}")
    } else {
        prompt
    };
    let sys_prompt = if is_en {
        system_prompt_for_lang("en")
    } else {
        AIDT_SYSTEM.to_string()
    };
    let parsed = ollama::generate_json(model, port, &sys_prompt, &prompt, schema, 0.2, 480)
        .await
        .ok()?;

    let mut extracted = Vec::new();
    if let Some(fobj) = parsed.get("fields").and_then(|v| v.as_object()) {
        for &k in all_keys {
            if let Some(v) = fobj.get(k).and_then(|x| x.as_str()) {
                let v = v.trim();
                if !v.is_empty()
                    && !matches!(
                        v,
                        "无" | "未知" | "未提及" | "待补" | "待补充" | "暂无" | "空" | "TBD" | "N/A" | "None" | "Unknown"
                    )
                {
                    if all_keys == STEP_REQUIRED[5] && !test_preparation::evidence(value, v) {
                        continue;
                    }
                    extracted.push((k.to_string(), v.to_string()));
                }
            }
        }
    }
    let reply = parsed
        .get("reply")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    Some((extracted, reply))
}

fn parse_step1_candidates(response: &Value) -> Option<Vec<String>> {
    let questions: Vec<_> = response.get("candidates")?.as_array()?.iter()
        .filter_map(Value::as_str)
        .map(|s| s.trim_start_matches(|c: char| c.is_whitespace() || matches!(c, '?' | '？')).trim_end())
        .filter(|s| !s.is_empty())
        .take(3)
        .map(str::to_owned)
        .collect();
    (questions.len() == 3).then_some(questions)
}

pub async fn generate_step1_candidates(fields: &Value, model: &str, port: u16) -> (Vec<String>, bool) {
    generate_step1_candidates_with_context(fields, "", model, port).await
}

pub async fn generate_step1_candidates_with_context(
    fields: &Value,
    extra_context: &str,
    model: &str,
    port: u16,
) -> (Vec<String>, bool) {
    let is_en = fields
        .get("__lang")
        .and_then(|v| v.as_str())
        .map(is_english_lang)
        .unwrap_or_else(|| {
            let sample = format!(
                "{} {} {}",
                fields.get("目标用户").and_then(|v| v.as_str()).unwrap_or(""),
                fields.get("具体场景").and_then(|v| v.as_str()).unwrap_or(""),
                fields.get("遇到的问题").and_then(|v| v.as_str()).unwrap_or("")
            );
            let ascii = sample.chars().filter(|c| c.is_ascii_alphabetic()).count();
            let cjk = sample.chars().filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c)).count();
            ascii >= 12 && ascii > cjk * 2
        });
    let who = fields.get("目标用户").and_then(|v| v.as_str()).unwrap_or("");
    let scene = fields.get("具体场景").and_then(|v| v.as_str()).unwrap_or("");
    let prob = fields.get("遇到的问题").and_then(|v| v.as_str()).unwrap_or("");
    let fallback = if is_en {
        vec![
            format!("How do {who} navigate \"{prob}\" during {scene}?"),
            format!("In {scene}, what cues and information do {who} need to handle \"{prob}\"?"),
            format!("When \"{prob}\" arises, how do {who} coordinate decisions and prioritize next actions?"),
        ]
    } else {
        vec![
            format!("{who}在{scene}时，如何应对「{prob}」？"),
            format!("在{scene}中，{who}需要哪些信息来判断如何处理「{prob}」？"),
            format!("当「{prob}」发生时，{who}如何协调各方并决定先处理什么？"),
        ]
    };
    if model.trim().is_empty() {
        return (fallback, false);
    }
    let schema = json!({
        "type": "object",
        "required": ["candidates"],
        "additionalProperties": false,
        "properties": {
            "candidates": { "type": "array", "items": { "type": "string" } }
        }
    });
    let (sys, prompt) = if is_en {
        let extra_block = if extra_context.trim().is_empty() {
            String::new()
        } else {
            format!(
                "\n- Additional team context & latest ideas (incorporate to craft 3 sharper angles):\n{}",
                extra_context.trim()
            )
        };
        (
            system_prompt_for_lang("en"),
            format!(
                "Based on the team's problem framing notes below, generate 3 concise, field-researchable Design Thinking candidate propositions from distinct research angles in English (each 12-28 words). Keep the same target user, situation, and problem in all three questions. Explore current behavior, missing information, and decision constraints respectively. Do not invent circumstances or propose a product. Use a single question mark at the end only:\n- Target User: {who}\n- Specific Context: {scene}\n- Core Problem: {prob}{extra_block}"
            ),
        )
    } else {
        let extra_block = if extra_context.trim().is_empty() {
            String::new()
        } else {
            format!(
                "\n- 用户补充的最新想法与对话上下文（请务必充分吸收并迭代出更精准的 3 个全新角度）：\n{}",
                extra_context.trim()
            )
        };
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "请根据以下小组讨论材料，从三个不同的设计研究角度，生成 3 个简洁、可实地研究的设计思维候选命题（每个 18-45 字）。每条都要紧扣同一目标用户、具体场景和原始困难，分别探究当前做法、信息缺口和决策限制。不得添加未提及的情节或预设产品方案。每条只在句末使用一个问号：\n- 目标用户：{who}\n- 具体场景：{scene}\n- 遇到的问题：{prob}{extra_block}"
            ),
        )
    };
    if let Ok(res) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.5, 450).await {
        if let Some(list) = parse_step1_candidates(&res) {
            return (list, true);
        }
    }
    if let Some(ctx) = crate::cloud_llm::active_context() {
        ctx.record_block("cloud_execution_blocked: CLOUD_STRUCTURED_ANSWER_INVALID");
    }
    (fallback, false)
}

pub async fn generate_step2_guide(
    topic: &str,
    interviewee: &str,
    goal: &str,
    student_q: &str,
    model: &str,
    port: u16,
) -> (Value, bool) {
    let auto_en = {
        let sample = format!("{topic} {interviewee} {goal}");
        let ascii_letters = sample.chars().filter(|c| c.is_ascii_alphabetic()).count();
        let cjk = sample.chars().filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c)).count();
        ascii_letters >= 12 && ascii_letters > cjk * 2
    };
    generate_step2_guide_with_lang(topic, interviewee, goal, student_q, model, port, auto_en, None).await
}

#[derive(Clone, Copy)]
pub struct GuideRevision<'a> {
    pub feedback: &'a str,
    pub context: &'a str,
}

pub async fn generate_step2_guide_with_lang(
    topic: &str,
    interviewee: &str,
    goal: &str,
    student_q: &str,
    model: &str,
    port: u16,
    is_en: bool,
    revision: Option<GuideRevision<'_>>,
) -> (Value, bool) {
    let prefix = if student_q.is_empty() {
        String::new()
    } else {
        format!("{student_q}\n")
    };
    let mut fallback = if is_en {
        json!({
            "主要问题": format!(
                "{prefix}Could you walk me through a recent real experience related to \"{}\"?\nRegarding \"{}\", what signals or information guided your decision at that moment?\nWhich part of the process felt most frustrating, uncertain, or time-consuming?",
                if topic.is_empty() { "this proposition" } else { topic },
                goal
            ),
            "扩展问题": "What special circumstances force you to change your usual approach?\nWho else was involved, and whom do you check with when key information is missing?\nLooking back at that moment, what information did you wish you had seen earlier?"
        })
    } else {
        json!({
            "主要问题": format!(
                "{prefix}请回忆一次与「{}」相关的实际经历，当时发生了什么？\n关于「{goal}」，你当时依据什么做出判断并采取行动？\n整个过程中最让你犹豫或费力的环节是什么？",
                if topic.is_empty() { "本轮命题" } else { topic }
            ),
            "扩展问题": "有哪些特殊情况会让你改变原来的做法？\n当时还有哪些人参与？如果信息不够，你会向谁确认？\n如果回看那次经历，你最希望提前知道什么信息？"
        })
    };
    // The card numbers each line as a question. Only the current request belongs here.
    if let Some(revision) = revision {
        let hint = revision.feedback.split_whitespace().collect::<Vec<_>>().join(" ");
        if !hint.is_empty() {
            let followups = fallback["扩展问题"].as_str().unwrap_or_default();
            let probe = if is_en {
                format!("Could you describe what happened next? (Interviewer note: {hint})")
            } else {
                format!("能具体说说后来发生了什么吗？（访谈员提示：{hint}）")
            };
            fallback["扩展问题"] = json!(format!("{followups}\n{probe}"));
        }
    }
    if model.trim().is_empty() {
        return (fallback, false);
    }
    let schema = json!({
        "type": "object",
        "required": ["main_questions", "followup_questions"],
        "additionalProperties": false,
        "properties": {
            "main_questions": { "type": "array", "items": { "type": "string" } },
            "followup_questions": { "type": "array", "items": { "type": "string" } }
        }
    });
    let (sys, mut prompt) = if is_en {
        (
            system_prompt_for_lang("en"),
            format!(
                "Draft a 2-column Design Thinking empathy interview guide in English:\n- Topic: {topic}\n- Interviewee: {interviewee}\n- Goal: {goal}\n{}Requirements: `main_questions` must have 3 open-ended core questions, `followup_questions` must have 3 deeper probing follow-ups, no numbering prefixes.",
                if student_q.is_empty() { String::new() } else { format!("- Student question (incorporate first): {student_q}\n") }
            ),
        )
    } else {
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "请为设计思维共情访谈拟定两栏访谈提纲：\n- 本轮命题：{topic}\n- 访谈对象：{interviewee}\n- 想了解什么：{goal}\n{}要求：main_questions 给出 3 条开放式主要问题，followup_questions 给出 3 条深入追问的扩展问题，均不带编号前缀。",
                if student_q.is_empty() { String::new() } else { format!("- 学生拟题（请保留并融入主要问题第一条）：{student_q}\n") }
            ),
        )
    };
    if let Some(revision) = revision {
        prompt.push('\n');
        prompt.push_str(revision.context);
    }
    if let Ok(res) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.35, 600).await {
        let mut main: Vec<String> = res
            .get("main_questions")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
            .unwrap_or_default();
        let follow: Vec<String> = res
            .get("followup_questions")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
            .unwrap_or_default();
        if main.len() >= 2 && follow.len() >= 2 {
            if !student_q.is_empty() {
                main.insert(0, student_q.to_string());
            }
            return (
                json!({
                    "主要问题": main.join("\n"),
                    "扩展问题": follow.join("\n")
                }),
                true,
            );
        }
    }
    if let Some(ctx) = crate::cloud_llm::active_context() {
        ctx.record_block("cloud_execution_blocked: CLOUD_STRUCTURED_ANSWER_INVALID");
    }
    (fallback, false)
}

pub async fn extract_interview_quotes(
    transcript: &str,
    topic: &str,
    interviewee: &str,
    model: &str,
    port: u16,
) -> (Vec<String>, bool) {
    let auto_en = {
        let ascii = transcript.chars().filter(|c| c.is_ascii_alphabetic()).count();
        let cjk = transcript.chars().filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c)).count();
        ascii >= 16 && ascii > cjk * 2
    };
    extract_interview_quotes_with_lang(transcript, topic, interviewee, model, port, auto_en).await
}

pub async fn extract_interview_quotes_with_lang(
    transcript: &str,
    topic: &str,
    interviewee: &str,
    model: &str,
    port: u16,
    is_en: bool,
) -> (Vec<String>, bool) {
    let fallback = || -> Vec<String> {
        let segs: Vec<String> = transcript
            .split(|c| matches!(c, '。' | '！' | '？' | '.' | '!' | '?' | ';' | '；' | '\n'))
            .map(|s| s.trim().to_string())
            .filter(|s| s.chars().count() >= 6)
            .take(4)
            .collect();
        if segs.is_empty() {
            vec![transcript.trim().to_string()]
        } else {
            segs
        }
    };

    if model.trim().is_empty() {
        return (fallback(), false);
    }
    let schema = json!({
        "type": "object",
        "required": ["quotes"],
        "additionalProperties": false,
        "properties": {
            "quotes": { "type": "array", "items": { "type": "string" } }
        }
    });
    let (sys, prompt) = if is_en {
        (
            system_prompt_for_lang("en"),
            format!(
                "Extract 3 to 5 representative verbatim interviewee quotes in English from the real interview transcript below (stay strictly faithful to the transcript — do not fabricate unstated sentences):\n- Proposition: {topic}\n- Interviewee: {interviewee}\n- Transcript: {transcript}"
            ),
        )
    } else {
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "请从以下真实访谈记录中提炼 3 到 5 句最具代表性的受访者原话（严格忠实于原文，不要编造未说过的句子）：\n- 本轮命题：{topic}\n- 受访对象：{interviewee}\n- 访谈记录：{transcript}"
            ),
        )
    };
    if let Ok(res) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.2, 500).await {
        let quotes: Vec<String> = res
            .get("quotes")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).take(5).collect())
            .unwrap_or_default();
        if !quotes.is_empty() {
            return (quotes, true);
        }
    }
    (fallback(), false)
}

pub fn infer_gender(text: &str) -> &'static str {
    let female = ["阿姨", "奶奶", "女", "妈", "姐", "婆", "太太", "女士", "姑", "嫂", "老师傅（女）"];
    let male = ["叔", "大爷", "爷爷", "男", "爸", "哥", "先生", "老张", "老王", "老李", "伯", "师傅", "总"];
    if female.iter().any(|k| text.contains(k)) {
        "女"
    } else if male.iter().any(|k| text.contains(k)) {
        "男"
    } else {
        ""
    }
}

pub fn split_persona_name(raw: &str) -> (String, String) {
    let t = raw.trim();
    for sep in [" · ", "·", " - ", "—", "（", "(", "：", ":"] {
        if let Some((a, b)) = t.split_once(sep) {
            let a = a.trim().to_string();
            let b = b.trim().trim_end_matches(['）', ')']).trim().to_string();
            if !a.is_empty() {
                return (a, b);
            }
        }
    }
    (t.to_string(), String::new())
}

pub fn parse_age(text: &str) -> Option<u32> {
    let digits: String = text
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse::<u32>().ok().filter(|a| (3..=110).contains(a))
}

fn clip_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

fn seg_pieces_max(text: &str, max_chars: usize) -> Vec<String> {
    text.split(|c| matches!(c, '，' | '。' | '；' | ';' | ',' | '、' | '\n' | '！' | '？' | '：' | ':' | '（' | '）' | '(' | ')' | '「' | '」'))
        .map(|s| s.trim().to_string())
        .filter(|s| s.chars().count() >= 4)
        .map(|s| clip_chars(&s, max_chars))
        .collect()
}

fn fill_section_max(
    primary: Vec<String>,
    fallback_items: Vec<String>,
    pool: &[&str],
    seen: &mut std::collections::HashSet<String>,
    max_chars: usize,
) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let all = primary
        .into_iter()
        .chain(fallback_items.into_iter())
        .chain(pool.iter().map(|s| s.to_string()));
    for item in all {
        let it = item.trim().to_string();
        let n = it.chars().count();
        if !(4..=max_chars).contains(&n) || seen.contains(&it) {
            continue;
        }
        seen.insert(it.clone());
        out.push(it);
        if out.len() >= 6 {
            break;
        }
    }
    out
}

pub async fn generate_persona_details(ws: &Value, focus: &str, model: &str, port: u16) -> (Value, bool) {
    generate_persona_details_for(ws, focus, None, model, port).await
}

pub async fn generate_persona_details_for(
    ws: &Value,
    focus: &str,
    persona: Option<&Value>,
    model: &str,
    port: u16,
) -> (Value, bool) {
    let is_en = ws_is_en(ws);
    let max_item_chars = if is_en { 64 } else { 18 };
    let clip_piece_chars = if is_en { 56 } else { 16 };
    let s1 = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
    let s2 = ws.pointer("/steps/1/fields").cloned().unwrap_or_else(|| json!({}));
    let s3 = ws.pointer("/steps/2/fields").cloned().unwrap_or_else(|| json!({}));
    let pget = |k: &str| -> String {
        persona
            .and_then(|p| p.get(k))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string()
    };
    let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("").to_string();

    let raw_name = {
        let n = pget("personName");
        if !n.is_empty() { n } else { pget("name") }
    };
    let (person_name, tagline_from_name) = split_persona_name(&if raw_name.is_empty() { focus.to_string() } else { raw_name });
    let tagline = {
        let t = pget("tagline");
        if t.is_empty() { tagline_from_name } else { t }
    };
    let role = {
        let r = pget("role");
        if !r.is_empty() {
            r
        } else {
            s3.get("目标用户")
                .or_else(|| s1.get("目标用户"))
                .and_then(|v| v.as_str())
                .unwrap_or(if is_en { "Typical User" } else { "典型用户" })
                .to_string()
        }
    };
    let summary = pget("summary");
    let need = {
        let n = pget("coreNeed");
        if !n.is_empty() {
            n
        } else {
            s3.get("核心需求")
                .and_then(|v| v.as_str())
                .unwrap_or(if is_en { "Complete core tasks reliably" } else { "高效完成关键任务" })
                .to_string()
        }
    };
    let scene = {
        let n = pget("scene");
        if !n.is_empty() {
            n
        } else {
            s3.get("具体场景")
                .or_else(|| s1.get("具体场景"))
                .and_then(|v| v.as_str())
                .unwrap_or(if is_en { "Daily high-frequency context" } else { "日常使用场景" })
                .to_string()
        }
    };
    let barrier = {
        let n = pget("barrier");
        if !n.is_empty() {
            n
        } else {
            s1.get("遇到的问题")
                .and_then(|v| v.as_str())
                .unwrap_or(if is_en { "Friction at critical steps" } else { "关键环节不顺畅" })
                .to_string()
        }
    };
    let outcome = {
        let n = pget("outcome");
        if !n.is_empty() {
            n
        } else {
            s3.get("期望结果")
                .and_then(|v| v.as_str())
                .unwrap_or(if is_en { "Achieve goals with clarity and confidence" } else { "轻松安心地完成目标" })
                .to_string()
        }
    };

    let gender_guess = {
        let g = pget("gender");
        let gl = g.to_ascii_lowercase();
        if g.contains('女') || gl.starts_with("female") {
            if is_en { "Female".to_string() } else { "女".to_string() }
        } else if g.contains('男') || gl.starts_with("male") {
            if is_en { "Male".to_string() } else { "男".to_string() }
        } else {
            let probe = format!("{person_name}{role}{summary}");
            match infer_gender(&probe) {
                "女" => if is_en { "Female".to_string() } else { "女".to_string() },
                "男" => if is_en { "Male".to_string() } else { "男".to_string() },
                _ => String::new(),
            }
        }
    };
    let age_guess = {
        let a = pget("age");
        parse_age(&a)
            .or_else(|| parse_age(&role))
            .map(|n| if is_en { format!("{n}") } else { format!("{n}岁") })
            .unwrap_or_default()
    };

    // ---------- Deterministic, persona-grounded fallback (never generic / never garbled!) ----------
    let (fb_pool_desc, fb_pool_goal, fb_pool_beh, fb_pool_pain, fb_pool_motiv, fb_pool_factor): (
        [&str; 6],
        [&str; 6],
        [&str; 6],
        [&str; 6],
        [&str; 6],
        [&str; 6],
    ) = if is_en {
        (
            [
                "Follows a structured daily routine",
                "Relies on practical experience",
                "Cautious when adopting new tools",
                "Values clarity and mutual respect",
                "Trusts peer recommendations",
                "Prefers direct communication",
            ],
            [
                "Save time and avoid unnecessary detours",
                "Receive clear and dependable guidance",
                "Complete key tasks with less effort",
                "Track and verify outcomes transparently",
                "Stay independent without bothering others",
                "Keep the workflow simple and predictable",
            ],
            [
                "Observes first before trying new options",
                "Double-checks with trusted peers",
                "Prefers clean and intuitive interfaces",
                "Sticks to familiar workarounds",
                "Troubleshoots on their own first",
                "Verifies critical steps carefully",
            ],
            [
                "Multi-step workflows feel error-prone",
                "Ambiguous status cues cause hesitation",
                "Hard to get timely help when stuck",
                "High time and cognitive overhead",
                "Worries about costly mistakes",
                "Lacks immediate confirmation feedback",
            ],
            [
                "Get important work done reliably",
                "Avoid creating extra burden for teammates",
                "Gain peace of mind and certainty",
                "Earn trust and recognition",
                "Conserve time and mental energy",
                "Maintain autonomy and control",
            ],
            [
                "Support from teammates and family",
                "Available devices and workspace tools",
                "Physical environment and time pressure",
                "Accessibility of clear information",
                "Organizational rules and sign-off policy",
                "Past experiences and peer word-of-mouth",
            ],
        )
    } else {
        (
            ["生活节奏较为规律", "习惯凭经验办事", "对新工具持谨慎态度", "重视被尊重与被理解", "乐于接受身边人的建议", "遇事偏好当面沟通"],
            ["希望少走弯路省时间", "需要清晰可靠的指引", "想要更轻松地完成任务", "期待结果可追踪可确认", "希望减少对他人的依赖", "要求过程简单不折腾"],
            ["先观察再决定是否尝试", "习惯向熟人请教确认", "偏好直观易懂的界面", "常用固定的老办法", "遇到问题先自己摸索", "重要事情反复核对"],
            ["步骤繁琐容易出错", "信息不清楚不敢操作", "遇到问题求助无门", "耗费大量时间精力", "担心操作失误有后果", "缺乏及时的反馈提示"],
            ["想把事情稳妥办好", "不愿给他人添麻烦", "追求安心与确定感", "希望获得尊重与认可", "想节省时间精力", "渴望掌控感与自主性"],
            ["家人朋友的态度与帮助", "现有工具与设备条件", "所处环境与时间限制", "信息获取渠道是否畅通", "相关制度与流程要求", "过往使用经历与口碑"],
        )
    };

    let mut fb_seen = std::collections::HashSet::new();
    let fb_desc = fill_section_max(
        {
            let mut v = vec![clip_chars(&role, clip_piece_chars)];
            v.extend(seg_pieces_max(&summary, clip_piece_chars));
            v
        },
        vec![],
        &fb_pool_desc,
        &mut fb_seen,
        max_item_chars,
    );
    let fb_goal = fill_section_max(
        {
            let mut v = seg_pieces_max(&need, clip_piece_chars);
            v.extend(seg_pieces_max(&outcome, clip_piece_chars));
            v
        },
        vec![],
        &fb_pool_goal,
        &mut fb_seen,
        max_item_chars,
    );
    let fb_beh = fill_section_max(seg_pieces_max(&scene, clip_piece_chars), vec![], &fb_pool_beh, &mut fb_seen, max_item_chars);
    let fb_pain = fill_section_max(seg_pieces_max(&barrier, clip_piece_chars), vec![], &fb_pool_pain, &mut fb_seen, max_item_chars);
    let fb_motiv = fill_section_max(seg_pieces_max(&outcome, clip_piece_chars), vec![], &fb_pool_motiv, &mut fb_seen, max_item_chars);
    let fb_factor = fill_section_max(vec![], vec![], &fb_pool_factor, &mut fb_seen, max_item_chars);

    let tbd = if is_en { "TBD" } else { "待补充" };
    let tbd_interview = if is_en { "To be verified in interviews" } else { "待访谈补充" };
    let fallback = json!({
        "姓名": person_name,
        "性别": if gender_guess.is_empty() { tbd.to_string() } else { gender_guess.clone() },
        "年龄": if age_guess.is_empty() { tbd.to_string() } else { age_guess.clone() },
        "职位": clip_chars(&role, if is_en { 40 } else { 18 }),
        "行业": if is_en { "Domain related to project topic" } else { "与项目主题相关的行业" },
        "区域": tbd,
        "教育水平": tbd_interview,
        "家庭情况": tbd_interview,
        "收入水平": tbd_interview,
        "用户描述": fb_desc,
        "目标和需求": fb_goal,
        "行为与偏好": fb_beh,
        "痛点和挑战": fb_pain,
        "动机": fb_motiv,
        "影响因素": fb_factor,
    });
    if model.trim().is_empty() {
        return (fallback, false);
    }

    let arr_schema = json!({ "type": "array", "minItems": 6, "maxItems": 6, "items": { "type": "string" } });
    let schema = json!({
        "type": "object",
        "required": ["姓名", "性别", "年龄", "职位", "行业", "区域", "教育水平", "家庭情况", "收入水平", "用户描述", "目标和需求", "行为与偏好", "痛点和挑战", "动机", "影响因素"],
        "additionalProperties": false,
        "properties": {
            "姓名": { "type": "string" },
            "性别": { "type": "string" },
            "年龄": { "type": "string" },
            "职位": { "type": "string" },
            "行业": { "type": "string" },
            "区域": { "type": "string" },
            "教育水平": { "type": "string" },
            "家庭情况": { "type": "string" },
            "收入水平": { "type": "string" },
            "用户描述": arr_schema.clone(),
            "目标和需求": arr_schema.clone(),
            "行为与偏好": arr_schema.clone(),
            "痛点和挑战": arr_schema.clone(),
            "动机": arr_schema.clone(),
            "影响因素": arr_schema
        }
    });

    let mut all_quotes: Vec<String> = Vec::new();
    if let Some(arr) = ws.pointer("/steps/1/interviews").and_then(|v| v.as_array()) {
        for (i, rec) in arr.iter().enumerate() {
            let who_i = rec.get("interviewee").and_then(|v| v.as_str()).unwrap_or("").trim();
            let q = rec.get("selectedQuote").and_then(|v| v.as_str()).unwrap_or("").trim();
            let beh = rec.get("behavior").and_then(|v| v.as_str()).unwrap_or("").trim();
            let ctx = rec.get("context").and_then(|v| v.as_str()).unwrap_or("").trim();
            if !q.is_empty() || !beh.is_empty() || !ctx.is_empty() {
                if is_en {
                    let label = if who_i.is_empty() { format!("Participant {}", i + 1) } else { who_i.to_string() };
                    all_quotes.push(format!("[{label}] Quote: \"{q}\"; Observation: {}", if beh.is_empty() { ctx } else { beh }));
                } else {
                    let label = if who_i.is_empty() { format!("受访者{}", i + 1) } else { who_i.to_string() };
                    all_quotes.push(format!("【{label}】原话：「{q}」；观察：{}", if beh.is_empty() { ctx } else { beh }));
                }
            }
        }
    }
    let quotes_summary = if all_quotes.is_empty() {
        s2.get("一句原话")
            .and_then(|v| v.as_str())
            .unwrap_or(if is_en { "(No interview quotes recorded yet)" } else { "（暂无访谈原话）" })
            .to_string()
    } else {
        all_quotes.join("\n")
    };
    let (sys, prompt) = if is_en {
        (
            system_prompt_for_lang("en"),
            format!(
                "You are a Design Thinking user research specialist. Synthesize a complete A1 User Persona Card in English (keeping the exact Chinese JSON property keys required by the schema).\n\
                [Project Topic] {topic}\n\
                [Persona] Name: {person_name}; Tagline: {tagline}; Role: {role}; Summary: {summary}; Core Need: {need}; Context: {scene}; Barrier: {barrier}; Desired Outcome: {outcome}\n\
                [Focus / Team Notes] {focus}\n\
                [Interview Evidence]\n{quotes_summary}\n\n\
                Field requirements (write all values in natural English):\n\
                - 姓名: Persona name only (e.g. \"Alex Chen\"); 性别: \"Female\" or \"Male\"; 年龄: e.g. \"34\";\n\
                - 职位: Specific occupation/role; 行业: Industry; 区域: City or region; 教育水平, 家庭情况, 收入水平: short factual phrase;\n\
                - 用户描述 (User Bio), 目标和需求 (Goals & Needs), 行为与偏好 (Behaviors & Preferences), 痛点和挑战 (Pains & Challenges), 动机 (Motivations), 影响因素 (Influences): 6 distinct concise English bullet phrases (4-10 words each) per section, grounded strictly in the persona and interview evidence."
            ),
        )
    } else {
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "你是设计思维用户研究专家。请为下面这位候选用户画像生成一张完整的 A1 用户画像卡内容，必须严格按字段含义填写，绝不能把姓名、地名或标签误填到其他板块。\n\
                【项目主题】{topic}\n\
                【本画像】称呼：{person_name}；类型标签：{tagline}；身份：{role}；定位：{summary}；核心需求：{need}；典型场景：{scene}；核心阻碍：{barrier}；理想结果：{outcome}\n\
                【画像侧重/小组讨论意见】{focus}\n\
                【访谈证据】\n{quotes_summary}\n\n\
                字段要求：\n\
                - 姓名：中国人的姓名或称呼（如「老张」「李阿姨」），只写称呼，不含标签；性别：男或女；年龄：如「52岁」；\n\
                - 职位：具体职业或角色；行业：所属行业；区域：中国的城市或地区（如「沈阳」「长三角」），不是姓名；教育水平、家庭情况、收入水平：各一句简短描述；\n\
                - 用户描述：6 条，他是谁（身份、年龄段、生活或工作状态、性格），每条 6-14 字；\n\
                - 目标和需求：6 条，他想达成什么、需要什么；\n\
                - 行为与偏好：6 条，他在该场景下的具体行为习惯与偏好；\n\
                - 痛点和挑战：6 条，具体困难、阻碍与烦恼；\n\
                - 动机：6 条，驱使他行动的内在原因；\n\
                - 影响因素：6 条，影响他决策与使用的外部因素（人、环境、制度、技术）。\n\
                六个板块 36 条内容不得互相重复，每条 6-14 字，必须与上述画像和访谈证据一致，不得编造证据之外的离奇事实。"
            ),
        )
    };
    if let Ok(res) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.35, 1400).await {
        let text_of = |k: &str| -> String { res.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string() };
        let fb_text = |k: &str| -> String { fallback.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string() };

        let name_max = if is_en { 32 } else { 8 };
        let field_max = if is_en { 48 } else { 20 };
        let name_out = {
            let (n, _) = split_persona_name(&text_of("姓名"));
            if n.chars().count() >= 1 && n.chars().count() <= name_max { n } else { person_name.clone() }
        };
        let gender_out = {
            let g = text_of("性别");
            let gl = g.to_ascii_lowercase();
            if g.contains('女') || gl.starts_with("female") {
                if is_en { "Female".to_string() } else { "女".to_string() }
            } else if g.contains('男') || gl.starts_with("male") {
                if is_en { "Male".to_string() } else { "男".to_string() }
            } else if !gender_guess.is_empty() {
                gender_guess.clone()
            } else {
                fb_text("性别")
            }
        };
        let age_out = {
            let a = text_of("年龄");
            parse_age(&a)
                .map(|n| if is_en { format!("{n}") } else { format!("{n}岁") })
                .unwrap_or_else(|| fb_text("年龄"))
        };
        let job_out = {
            let j = text_of("职位");
            if j.is_empty() || j == name_out || j.chars().count() > field_max { fb_text("职位") } else { j }
        };
        let industry_out = {
            let i = text_of("行业");
            if i.is_empty() || i == name_out || i == job_out || i.chars().count() > field_max { fb_text("行业") } else { i }
        };
        let region_out = {
            let r = text_of("区域");
            if r.is_empty() || r == name_out || r == job_out || r.chars().count() > (if is_en { 36 } else { 14 }) { fb_text("区域") } else { r }
        };
        let pick = |k: &str| -> String {
            let v = text_of(k);
            if v.is_empty() || v.chars().count() > (if is_en { 80 } else { 40 }) { fb_text(k) } else { v }
        };

        let mut seen = std::collections::HashSet::new();
        let mut section = |key: &str| -> Vec<String> {
            let primary: Vec<String> = res
                .get(key)
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).collect())
                .unwrap_or_default();
            let fb_items: Vec<String> = fallback
                .get(key)
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            fill_section_max(primary, fb_items, &[], &mut seen, max_item_chars)
        };
        let desc = section("用户描述");
        let goal = section("目标和需求");
        let beh = section("行为与偏好");
        let pain = section("痛点和挑战");
        let motiv = section("动机");
        let factor = section("影响因素");

        let valid = [&desc, &goal, &beh, &pain, &motiv, &factor].iter().all(|s| s.len() == 6);
        if valid {
            let out = json!({
                "姓名": name_out,
                "性别": gender_out,
                "年龄": age_out,
                "职位": job_out,
                "行业": industry_out,
                "区域": region_out,
                "教育水平": pick("教育水平"),
                "家庭情况": pick("家庭情况"),
                "收入水平": pick("收入水平"),
                "用户描述": desc,
                "目标和需求": goal,
                "行为与偏好": beh,
                "痛点和挑战": pain,
                "动机": motiv,
                "影响因素": factor,
            });
            return (out, true);
        }
    }
    (fallback, false)
}

pub async fn generate_hmw_rewrites(fields: &Value, original: &str, model: &str, port: u16) -> (Vec<String>, bool) {
    generate_hmw_rewrites_with_context(fields, original, "", model, port).await
}

pub async fn generate_hmw_rewrites_with_context(
    fields: &Value,
    original: &str,
    extra_context: &str,
    model: &str,
    port: u16,
) -> (Vec<String>, bool) {
    let is_en = fields
        .get("__lang")
        .and_then(|v| v.as_str())
        .map(is_english_lang)
        .unwrap_or_else(|| {
            let ascii = original.chars().filter(|c| c.is_ascii_alphabetic()).count();
            let cjk = original.chars().filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c)).count();
            ascii >= 8 && ascii > cjk * 2
        });
    let who = fields
        .get("目标用户")
        .and_then(|v| v.as_str())
        .unwrap_or(if is_en { "target users" } else { "目标用户" });
    let scene = fields
        .get("具体场景")
        .and_then(|v| v.as_str())
        .unwrap_or(if is_en { "key moments" } else { "关键场景" });
    let barrier = fields
        .get("核心阻碍")
        .and_then(|v| v.as_str())
        .unwrap_or(if is_en { "core obstacles" } else { "核心阻碍" });
    let result = fields
        .get("期望结果")
        .and_then(|v| v.as_str())
        .unwrap_or(if is_en { "desired outcomes" } else { "期望结果" });
    let fallback = if is_en {
        vec![
            format!("How might we help {who} overcome {barrier} in {scene} so they can {result}?"),
            format!("How might we make it effortless for {who} to {result} during {scene}?"),
            format!("How might we remove {barrier} for {who} without adding friction?"),
        ]
    } else {
        vec![
            format!("我们如何帮助{who}在{scene}中克服{barrier}，从而{result}？"),
            format!("在{scene}中，我们如何让{who}更容易{result}？"),
            format!("面对{barrier}，我们如何支持{who}在{scene}中{result}？"),
        ]
    };
    if model.trim().is_empty() {
        return (fallback, false);
    }
    let schema = json!({
        "type": "object",
        "required": ["rewrites"],
        "additionalProperties": false,
        "properties": { "rewrites": { "type": "array", "items": { "type": "string" } } }
    });
    let extra_en = if extra_context.trim().is_empty() {
        String::new()
    } else {
        format!("\nAdditional user ideas & context to incorporate:\n{}", extra_context.trim())
    };
    let extra_zh = if extra_context.trim().is_empty() {
        String::new()
    } else {
        format!("\n用户补充的最新想法与对话上下文（请务必结合这些新信息迭代 3 个更有针对性的改写）：\n{}", extra_context.trim())
    };
    let (sys, prompt) = if is_en {
        (
            system_prompt_for_lang("en"),
            format!(
                "The student submitted this HMW draft: \"{original}\"\nContext: User={who}; Scene={scene}; Barrier={barrier}; Desired outcome={result}.{extra_en}\nProvide 3 open-ended English \"How might we...\" rewrites ending with a question mark."
            ),
        )
    } else {
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "学生提交了 HMW 原稿：「{original}」\n要素：用户={who}；场景={scene}；阻碍={barrier}；期望={result}。{extra_zh}\n请提供 3 个开放式 HMW 改写版本（以问号结尾）。"
            ),
        )
    };
    if let Ok(res) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.5, 450).await {
        let list: Vec<String> = res
            .get("rewrites")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).take(3).collect())
            .unwrap_or_default();
        if list.len() == 3 {
            return (list, true);
        }
    }
    (fallback, false)
}

pub async fn generate_scamper_question(seed: &str, method: &str, hmw: &str, model: &str, port: u16) -> (String, bool) {
    let auto_en = {
        let sample = format!("{seed} {hmw}");
        let ascii = sample.chars().filter(|c| c.is_ascii_alphabetic()).count();
        let cjk = sample.chars().filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c)).count();
        ascii >= 10 && ascii > cjk * 2
    };
    generate_scamper_question_with_lang(seed, method, hmw, model, port, auto_en).await
}

pub async fn generate_scamper_question_with_lang(
    seed: &str,
    method: &str,
    hmw: &str,
    model: &str,
    port: u16,
    is_en: bool,
) -> (String, bool) {
    let base = scamper_base_prompt_for_lang(method, is_en);
    let method_disp = if is_en { scamper_method_en(method) } else { method };
    let fb = if is_en {
        format!("{method_disp}: {base}")
    } else {
        format!("{method}：{base}")
    };
    if model.trim().is_empty() || seed.is_empty() {
        return (fb, false);
    }
    let (sys, prompt) = if is_en {
        (
            system_prompt_for_lang("en"),
            format!(
                "Current HMW: {hmw}\nSeed idea: \"{seed}\"\nSelected SCAMPER lens: {method_disp} ({base})\nAsk 1 specific, thought-provoking follow-up question in English (20-45 words) to push this concept further."
            ),
        )
    } else {
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "本轮 HMW：{hmw}\n当前改造起点点子：「{seed}」\n所选 SCAMPER 维度：{method}（思路：{base}）\n请针对这个点子只提出 1 个具体、有启发性的追问（30-60 字）。"
            ),
        )
    };
    if let Ok(text) = ollama::generate_text(model, port, &sys, &prompt, None, 0.5, 160).await {
        if !text.is_empty() {
            return (text, true);
        }
    }
    (fb, false)
}

pub async fn generate_storyboard_panels(ws: &Value, model: &str, port: u16) -> (Vec<Value>, bool) {
    let is_en = ws_is_en(ws);
    let s1 = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
    let s4 = ws.pointer("/steps/3/fields").cloned().unwrap_or_else(|| json!({}));
    let s5 = ws.pointer("/steps/4/fields").cloned().unwrap_or_else(|| json!({}));
    let fallback = if is_en {
        vec![
            json!({ "title": "01 · Opening Context", "desc": "Daily workflow begins" }),
            json!({ "title": "02 · Trigger Shift", "desc": "Key constraints suddenly tighten" }),
            json!({ "title": "03 · Rising Friction", "desc": "Existing tools fail to clarify" }),
            json!({ "title": "04 · Enter Concept", "desc": "User opens the selected solution" }),
            json!({ "title": "05 · Check Priorities", "desc": "Separate critical vs. flexible items" }),
            json!({ "title": "06 · Spot Feasible Window", "desc": "Compare options and impact" }),
            json!({ "title": "07 · Shared Confirmation", "desc": "Confirm decision with clear accountability" }),
            json!({ "title": "08 · Smooth Execution", "desc": "Task proceeds on the updated plan" }),
            json!({ "title": "09 · Outcome & Review", "desc": "Traceable results ready for validation" }),
        ]
    } else {
        vec![
            json!({ "title": "01 · 场景开启", "desc": "日常任务即将开始" }),
            json!({ "title": "02 · 发现变化", "desc": "关键条件突然收紧" }),
            json!({ "title": "03 · 陷入两难", "desc": "原有方式难以确认" }),
            json!({ "title": "04 · 打开方案", "desc": "启用入选创新点子" }),
            json!({ "title": "05 · 核对关键项", "desc": "区分优先与可调项" }),
            json!({ "title": "06 · 找到可行窗口", "desc": "比对备选与影响" }),
            json!({ "title": "07 · 双方共同确认", "desc": "明确确认人与记录" }),
            json!({ "title": "08 · 按新计划执行", "desc": "任务顺利推进" }),
            json!({ "title": "09 · 完成并复盘", "desc": "结果留痕便于验证" }),
        ]
    };
    if model.trim().is_empty() {
        return (fallback, false);
    }
    let schema = json!({
        "type": "object",
        "required": ["panels"],
        "additionalProperties": false,
        "properties": {
            "panels": {
                "type": "array",
                "items": {
                    "type": "object",
                    "required": ["title", "desc"],
                    "additionalProperties": false,
                    "properties": { "title": { "type": "string" }, "desc": { "type": "string" } }
                }
            }
        }
    });
    let (sys, prompt) = if is_en {
        (
            system_prompt_for_lang("en"),
            format!(
                "Write a 9-panel Design Thinking storyboard in English (9 panels total; each `title` <= 6 words starting with '01 · ', each `desc` <= 12 words):\n- Context: {}\n- Selected Idea: {}\n- Prototype Purpose: {}\n- Visual Explanation: {}",
                s1.get("具体场景").and_then(|v| v.as_str()).unwrap_or(""),
                s4.get("一句话点子").and_then(|v| v.as_str()).unwrap_or(""),
                s5.get("原型用途").and_then(|v| v.as_str()).unwrap_or(""),
                s5.get("展示图说明").and_then(|v| v.as_str()).unwrap_or("")
            ),
        )
    } else {
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "请为设计思维原型撰写九宫格故事板分镜（共 9 格，每格 title 不超 12 字、desc 不超 14 字）：\n- 场景：{}\n- 入选点子：{}\n- 原型用途：{}\n- 展示图说明：{}",
                s1.get("具体场景").and_then(|v| v.as_str()).unwrap_or(""),
                s4.get("一句话点子").and_then(|v| v.as_str()).unwrap_or(""),
                s5.get("原型用途").and_then(|v| v.as_str()).unwrap_or(""),
                s5.get("展示图说明").and_then(|v| v.as_str()).unwrap_or("")
            ),
        )
    };
    if let Ok(res) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.35, 700).await {
        if let Some(arr) = res.get("panels").and_then(|v| v.as_array()) {
            if arr.len() >= 9 {
                return (arr.iter().take(9).cloned().collect(), true);
            }
        }
    }
    (fallback, false)
}

pub async fn generate_feedback_synthesis(ws: &Value, model: &str, port: u16) -> (Value, bool) {
    let is_en = ws_is_en(ws);
    let s6 = ws.pointer("/steps/5/fields").cloned().unwrap_or_else(|| json!({}));
    let fb = s6.get("现场反馈").and_then(|v| v.as_str()).unwrap_or("");
    let imp = s6.get("本轮改进").and_then(|v| v.as_str()).unwrap_or("");
    let fallback = json!({
        "positive": "",
        "negative": "",
        "question": "",
        "newIdea": imp
    });
    if model.trim().is_empty() || fb.is_empty() {
        return (fallback, false);
    }
    let schema = json!({
        "type": "object",
        "required": ["positive", "negative", "question", "newIdea"],
        "additionalProperties": false,
        "properties": {
            "positive": { "type": "string" },
            "negative": { "type": "string" },
            "question": { "type": "string" },
            "newIdea": { "type": "string" }
        }
    });
    let (sys, prompt) = if is_en {
        (
            system_prompt_for_lang("en"),
            format!("Organize the live user-testing notes into the 4-Quadrant Feedback Capture Grid in English (only quote exact excerpts; leave unsupported cells empty):\n- Live Feedback: {fb}\n- Key Improvements: {imp}"),
        )
    } else {
        (
            AIDT_SYSTEM.to_string(),
            format!("请将现场反馈整理进四格反馈表（仅摘录连续原文，没有依据的格子留空）：\n- 现场反馈：{fb}\n- 本轮改进：{imp}"),
        )
    };
    if let Ok(res) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.25, 450).await {
        if let Some(grid) = test_preparation::grounded_grid(res, fb, imp) {
            return (grid, true);
        }
    }
    (fallback, false)
}

pub async fn process_step_message(
    ws: &mut Value,
    step_index: usize,
    raw_value: &str,
    model: &str,
    port: u16,
) -> Result<Value, String> {
    let is_en = ws_is_en(ws);
    if !is_unlocked(ws, step_index) {
        return Err(if is_en {
            format!("Please complete and confirm Step 0{step_index} before entering this step.")
        } else {
            format!("请先完成并确认第 0{step_index} 步，再进入当前步骤。")
        });
    }
    let value = raw_value.trim();
    if value.is_empty() {
        return Err(if is_en {
            "Please enter a message before sending.".to_string()
        } else {
            "请输入内容后再发送。".to_string()
        });
    }
    let cloud_model_buf;
    let model = match crate::cloud_llm::active_context() {
        Some(ctx) => {
            cloud_model_buf = ctx.model_id;
            cloud_model_buf.as_str()
        }
        None => model,
    };

    // Step 04 custom Crazy 8s / SCAMPER / Usage / Test flow
    if step_index == 3 {
        let st = ws
            .pointer_mut("/steps/3")
            .ok_or_else(|| if is_en { "Step not found" } else { "步骤不存在" })?;
        let mut phase = st.pointer("/ideas/phase").and_then(|v| v.as_str()).unwrap_or("start").to_string();
        if phase == "start" {
            st["ideas"]["phase"] = json!("sketch");
            phase = "sketch".to_string();
        }
        let (field_zh, field_en) = match phase.as_str() {
            "sketch" => ("速写点子", "Sketch Idea"),
            "scamper" => ("改造点子", "SCAMPER Variant"),
            "usage" => ("使用过程", "User Flow"),
            "test" => ("最想验证什么", "Key Hypothesis to Test"),
            _ => {
                let msg = if is_en {
                    "Please choose a concept or vote on the cards below first."
                } else {
                    "请先在下方卡片中点击选择方案或投票操作。"
                };
                return Ok(json!({ "reply": msg, "aiPowered": false }));
            }
        };
        let detail = {
            let mut stripped = value;
            for prefix in [
                format!("{field_zh}："),
                format!("{field_zh}:"),
                format!("{field_en}:"),
                format!("{field_en}："),
            ] {
                if let Some(rest) = stripped.strip_prefix(&prefix) {
                    stripped = rest;
                    break;
                }
            }
            if stripped == value {
                let lower = value.to_ascii_lowercase();
                let lower_en = format!("{}:", field_en.to_ascii_lowercase());
                if lower.starts_with(&lower_en) {
                    stripped = &value[lower_en.len()..];
                }
            }
            stripped.trim()
        };
        if detail.is_empty() {
            return Err(if is_en {
                "Please enter specific details.".to_string()
            } else {
                "请输入具体内容。".to_string()
            });
        }
        let fallback_reply = match phase.as_str() {
            "sketch" => {
                if let Some(arr) = st.pointer_mut("/ideas/sketches").and_then(|v| v.as_array_mut()) {
                    arr.push(json!(detail));
                }
                if is_en {
                    "Recorded this Crazy 8s sketch idea. Share more rapid ideas or pick one as your SCAMPER starting point.".to_string()
                } else {
                    "已记录这一项速写点子。可继续分享其他速写，或选一个作为 SCAMPER 改造起点。".to_string()
                }
            }
            "scamper" => {
                let method = st.pointer("/ideas/method").and_then(|v| v.as_str()).unwrap_or("S · 替换").to_string();
                if let Some(arr) = st.pointer_mut("/ideas/variants").and_then(|v| v.as_array_mut()) {
                    arr.push(json!({ "method": method, "detail": detail }));
                }
                if is_en {
                    let m_en = scamper_method_en(&method);
                    format!("Recorded your \"{m_en}\" variant. Try another SCAMPER lens or proceed to team dot-voting.")
                } else {
                    format!("已记录「{method}」的改造变体。可换一个 SCAMPER 维度继续深化，或点击进入小组投票。")
                }
            }
            "usage" => {
                set_field(st, "使用过程", detail);
                st["ideas"]["phase"] = json!("test");
                if is_en {
                    "Captured the step-by-step user flow. Finally, share your \"Key Hypothesis to Test\" (what single assumption you most want real users to validate).".to_string()
                } else {
                    "已记录用户怎么一步步使用这个方案。最后请再补充「最想验证什么」（例如：最想让真实用户试用并确认哪件事有没有用）。".to_string()
                }
            }
            _ => {
                set_field(st, "最想验证什么", detail);
                st["ideas"]["phase"] = json!("ready");
                st["canConfirm"] = json!(true);
                if is_en {
                    "All Step 04 details are ready. Confirm to generate the Idea Concept Card (4-1) on the right and proceed to Step 05 Prototyping.".to_string()
                } else {
                    "资料齐备。确认后，右侧会输出点子描述单（4-1），并解锁第 05 步「制作原型」。".to_string()
                }
            }
        };
        let mut reply = fallback_reply.clone();
        let mut ai = false;
        // When transitioning to 'ready' (after 'test'), return the crisp confirmation prompt directly
        if phase != "test" && !model.trim().is_empty() {
            let (sys, prompt) = if is_en {
                (
                    system_prompt_for_lang("en"),
                    format!(
                        "Current stage: Step 04 Ideation (phase: {field_en}).\nStudent submitted: \"{detail}\"\nSystem status hint: {fallback_reply}\nRespond in 2 warm, insightful English sentences highlighting what is promising about this idea and guiding the next step."
                    ),
                )
            } else {
                (
                    AIDT_SYSTEM.to_string(),
                    format!(
                        "当前环节：第 04 步 创意发散（阶段：{field_zh}）。\n学生刚刚提交：「{detail}」\n系统状态提示：{fallback_reply}\n请用 2 句亲切、敏锐的中文回应并点评这个点子的亮点，同时自然衔接下一步操作。"
                    ),
                )
            };
            if let Ok(gen) = ollama::generate_text(model, port, &sys, &prompt, None, 0.35, 160).await {
                let trimmed = gen.trim();
                if !trimmed.is_empty() {
                    reply = trimmed.to_string();
                    ai = true;
                }
            }
        }
        if let Some(err) = crate::cloud_llm::active_block_error() {
            return Err(err);
        }
        push_note(st, value, &reply, ai);
        return Ok(json!({ "reply": reply, "aiPowered": ai }));
    }

    // Ensure upstream handoff is synced before processing any step message
    sync_step_handoff(ws, step_index);

    // Special commands
    let confirmed = ws.pointer(&format!("/steps/{step_index}/confirmed")).and_then(|v| v.as_bool()).unwrap_or(false);
    if !confirmed {
        if step_index == 0 {
            // Support both "修改命题 1/2/3：..." / "Modify Proposition 1/2/3: ..." and "自拟命题：..." / "Custom Proposition: ..."
            let mut modified_idx: Option<(usize, String)> = None;
            let lower_val = value.to_ascii_lowercase();
            for n in 1..=3usize {
                for pat in [
                    format!("修改命题 {n}："),
                    format!("修改命题 {n}:"),
                    format!("修改命题{n}："),
                    format!("修改命题{n}:"),
                    format!("修改候选命题 {n}："),
                    format!("修改候选命题{n}："),
                ] {
                    if let Some(rest) = value.strip_prefix(&pat) {
                        let cleaned = rest.trim().to_string();
                        if !cleaned.is_empty() {
                            modified_idx = Some((n - 1, cleaned));
                            break;
                        }
                    }
                }
                if modified_idx.is_none() {
                    for en_pat in [
                        format!("modify proposition {n}:"),
                        format!("edit proposition {n}:"),
                        format!("update proposition {n}:"),
                    ] {
                        if lower_val.starts_with(&en_pat) {
                            let cleaned = value[en_pat.len()..].trim().to_string();
                            if !cleaned.is_empty() {
                                modified_idx = Some((n - 1, cleaned));
                                break;
                            }
                        }
                    }
                }
                if modified_idx.is_some() {
                    break;
                }
            }
            if let Some((ci, new_topic)) = modified_idx {
                let st = ws.pointer_mut("/steps/0").unwrap();
                if let Some(arr) = st.get_mut("candidates").and_then(|v| v.as_array_mut()) {
                    if ci < arr.len() {
                        arr[ci] = json!(new_topic);
                        let reply = if is_en {
                            format!("Updated candidate proposition {}. Compare the options below and select one for this round.", ci + 1)
                        } else {
                            format!("已更新候选命题 {}。请比较后点击下方按钮选定本轮命题。", ci + 1)
                        };
                        push_note(st, value, &reply, false);
                        return Ok(json!({ "reply": reply, "aiPowered": false }));
                    }
                }
            }
            let custom_rest = value
                .strip_prefix("自拟命题：")
                .or_else(|| value.strip_prefix("自拟命题:"))
                .or_else(|| {
                    for en_pat in ["custom proposition:", "own proposition:"] {
                        if lower_val.starts_with(en_pat) {
                            return Some(&value[en_pat.len()..]);
                        }
                    }
                    None
                });
            if let Some(rest) = custom_rest {
                let custom = rest.trim();
                if !custom.is_empty() {
                    let st = ws.pointer_mut("/steps/0").unwrap();
                    if let Some(arr) = st.get_mut("candidates").and_then(|v| v.as_array_mut()) {
                        if arr.len() >= 4 {
                            arr[3] = json!(custom);
                        } else {
                            arr.push(json!(custom));
                        }
                        let reply = if is_en {
                            "Added your custom proposition. Click below to select and confirm your research proposition."
                        } else {
                            "已更新候选命题。请点击下方按钮选定要确认的本轮命题。"
                        };
                        push_note(st, value, reply, false);
                        return Ok(json!({ "reply": reply, "aiPowered": false }));
                    }
                }
            }
        }
        if step_index == 1 {
            let ready = ws.pointer("/steps/1/ready").and_then(|v| v.as_bool()).unwrap_or(false);
            if !ready {
                let lower_val = value.to_ascii_lowercase();
                let stu_rest = value
                    .strip_prefix("学生拟题：")
                    .or_else(|| value.strip_prefix("学生拟题:"))
                    .or_else(|| {
                        if lower_val.starts_with("student question:") {
                            Some(&value["student question:".len()..])
                        } else {
                            None
                        }
                    });
                if let Some(rest) = stu_rest {
                    let q = rest.trim();
                    if !q.is_empty() {
                        let st = ws.pointer_mut("/steps/1").unwrap();
                        st["studentQuestion"] = json!(q);
                        let reply = if is_en {
                            "Recorded your student interview question; it will be included at the top of Core Questions."
                        } else {
                            "已记录学生拟题，将随主要问题一起核对。"
                        };
                        push_note(st, value, reply, false);
                        return Ok(json!({ "reply": reply, "aiPowered": false }));
                    }
                }
            }
        }
        if step_index == 2 {
            let persona_chosen = ws.pointer("/steps/2/personaChosen").and_then(|v| v.as_str()).is_some();
            if persona_chosen {
                let lower_v = value.to_lowercase();
                let explicit_hmw = value
                    .strip_prefix("HMW 原稿：")
                    .or_else(|| value.strip_prefix("HMW 原稿:"))
                    .or_else(|| value.strip_prefix("HMW原稿："))
                    .or_else(|| value.strip_prefix("HMW原稿:"))
                    .or_else(|| {
                        for en_pat in ["hmw draft:", "hmw:"] {
                            if lower_v.starts_with(en_pat) {
                                return Some(&value[en_pat.len()..]);
                            }
                        }
                        None
                    })
                    .map(str::trim);
                let looks_like_natural_hmw = !matches!(
                    value,
                    "确认" | "生成" | "确认生成产物" | "confirm" | "Confirm" | "generate" | "Generate"
                ) && (value.contains("如何")
                    || value.contains("怎样")
                    || value.contains("怎么")
                    || lower_v.contains("hmw")
                    || lower_v.contains("how might we")
                    || lower_v.contains("how can we")
                    || lower_v.contains("how could we")
                    || lower_v.contains("how do we"));
                let hmw_candidate = explicit_hmw.or(if looks_like_natural_hmw { Some(value) } else { None });
                if let Some(orig) = hmw_candidate.filter(|s| !s.is_empty()) {
                    let mut fields = ws.pointer("/steps/2/fields").cloned().unwrap_or_else(|| json!({}));
                    if is_en {
                        if let Some(obj) = fields.as_object_mut() {
                            obj.insert("__lang".to_string(), json!("en"));
                        }
                    }
                    let (rewrites, ai) = generate_hmw_rewrites(&fields, orig, model, port).await;
                    let st = ws.pointer_mut("/steps/2").unwrap();
                    st["hmwOriginal"] = json!(orig);
                    st["hmwChoice"] = Value::Null;
                    st["hmwRewrites"] = json!(rewrites);
                    let reply = if is_en {
                        if ai {
                            "Generated 3 open-ended HMW rewrites from different angles based on your draft. Compare them with your original and select one to finalize this round's HMW."
                        } else {
                            "Prepared 3 open-ended HMW rewrite candidates from your draft. Compare the options and select your confirmed HMW."
                        }
                    } else if ai {
                        "本地模型已基于你的 HMW 原稿生成 3 个不同侧重的改写候选。请对比原稿与改写版本，点选定稿本轮 HMW。"
                    } else {
                        "已基于你的 HMW 原稿生成 3 个改写候选。请对比原稿与改写版本，选定本轮 HMW。"
                    };
                    if let Some(err) = crate::cloud_llm::active_block_error() {
                        return Err(err);
                    }
                    push_note(st, value, reply, ai);
                    return Ok(json!({ "reply": reply, "aiPowered": ai }));
                }
            }
        }
    }

    // Step 02 guide revision or post-interview discovery fields
    if step_index == 1 {
        let ready = ws.pointer("/steps/1/ready").and_then(|v| v.as_bool()).unwrap_or(false);
        let has_draft = ws.pointer("/steps/1/guideDraft").map(|v| !v.is_null()).unwrap_or(false);
        if has_draft && !ready {
            let lower_val = value.to_ascii_lowercase();
            let manual_edit = value
                .strip_prefix("修改主要问题：")
                .or_else(|| value.strip_prefix("修改主要问题:"))
                .map(|r| ("主要问题", r))
                .or_else(|| {
                    value
                        .strip_prefix("修改扩展问题：")
                        .or_else(|| value.strip_prefix("修改扩展问题:"))
                        .map(|r| ("扩展问题", r))
                })
                .or_else(|| {
                    for en_pat in ["modify core questions:", "edit core questions:"] {
                        if lower_val.starts_with(en_pat) {
                            return Some(("主要问题", &value[en_pat.len()..]));
                        }
                    }
                    for en_pat in ["modify follow-up questions:", "edit follow-up questions:"] {
                        if lower_val.starts_with(en_pat) {
                            return Some(("扩展问题", &value[en_pat.len()..]));
                        }
                    }
                    None
                });
            if let Some((target, rest)) = manual_edit {
                let st = ws.pointer_mut("/steps/1").unwrap();
                st["guideDraft"][target] = json!(rest.trim());
                let ver = st.get("guideVersion").and_then(|v| v.as_i64()).unwrap_or(1) + 1;
                st["guideVersion"] = json!(ver);
                let reply = if is_en {
                    format!(
                        "Updated {} (V{ver}). Review both columns and click \"Confirm Interview Guide\" when ready.",
                        field_label_en(target)
                    )
                } else {
                    format!("已更新{target}（V{ver}）。请核对两栏问题，满意后点击「确认访谈提纲」。")
                };
                push_note(st, value, &reply, false);
                return Ok(json!({ "reply": reply, "aiPowered": false }));
            }
            if !model.trim().is_empty() {
                let cur_main = ws
                    .pointer("/steps/1/guideDraft/主要问题")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let cur_ext = ws
                    .pointer("/steps/1/guideDraft/扩展问题")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let schema = json!({
                    "type": "object",
                    "properties": {
                        "主要问题": { "type": "string" },
                        "扩展问题": { "type": "string" },
                        "reply": { "type": "string" }
                    },
                    "required": ["主要问题", "扩展问题", "reply"],
                    "additionalProperties": false
                });
                let (sys, prompt) = if is_en {
                    (
                        system_prompt_for_lang("en"),
                        format!(
                            "Stage: Step 02 Interview Guide Revision.\nCurrent Core Questions (`主要问题`):\n{cur_main}\n\nCurrent Follow-up Questions (`扩展问题`):\n{cur_ext}\n\nStudent revision request: \"{value}\"\nRevise `主要问题` and/or `扩展问题` (one question per line; keep the untouched column as-is) in English, and write `reply` in 1-2 friendly English sentences explaining the update."
                        ),
                    )
                } else {
                    (
                        AIDT_SYSTEM.to_string(),
                        format!(
                            "当前是第 02 步访谈提纲修订。\n当前主要问题：\n{cur_main}\n\n当前扩展问题：\n{cur_ext}\n\n学生刚刚提出修订意见：「{value}」\n请根据学生意见智能修订「主要问题」或「扩展问题」（每行一条问题，未要求改动的一栏保持原样），并用 1-2 句友好中文回复说明改动点。"
                        ),
                    )
                };
                if let Ok(parsed) = ollama::generate_json(model, port, &sys, &prompt, schema, 0.25, 600).await {
                    let new_main = parsed.get("主要问题").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let new_ext = parsed.get("扩展问题").and_then(|v| v.as_str()).unwrap_or("").trim();
                    let rep = parsed.get("reply").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if !new_main.is_empty() || !new_ext.is_empty() {
                        let st = ws.pointer_mut("/steps/1").unwrap();
                        if !new_main.is_empty() {
                            st["guideDraft"]["主要问题"] = json!(new_main);
                        }
                        if !new_ext.is_empty() {
                            st["guideDraft"]["扩展问题"] = json!(new_ext);
                        }
                        let ver = st.get("guideVersion").and_then(|v| v.as_i64()).unwrap_or(1) + 1;
                        st["guideVersion"] = json!(ver);
                        let reply = if is_en {
                            if !rep.is_empty() {
                                format!("{rep} (Updated to V{ver} — click \"Confirm Interview Guide\" when ready.)")
                            } else {
                                format!("Updated the interview guide (V{ver}). Review both columns and click \"Confirm Interview Guide\".")
                            }
                        } else if !rep.is_empty() {
                            format!("{rep}（已更新为 V{ver}，核对满意后可点击「确认访谈提纲」）")
                        } else {
                            format!("已按你的意见更新访谈提纲（V{ver}）。请核对两栏问题，满意后点击「确认访谈提纲」。")
                        };
                        push_note(st, value, &reply, true);
                        return Ok(json!({ "reply": reply, "aiPowered": true }));
                    }
                }
            }
            if let Some(err) = crate::cloud_llm::active_block_error() {
                return Err(err);
            }
            let reply = if is_en {
                "Specify which column to update (e.g. \"Modify Follow-up Questions: ...\"), or click \"Confirm Interview Guide\" directly."
            } else {
                "请指出要修改哪栏并提供新问题（如「修改扩展问题：……」），或直接点击「确认访谈提纲」。"
            };
            let st = ws.pointer_mut("/steps/1").unwrap();
            push_note(st, value, reply, false);
            return Ok(json!({ "reply": reply, "aiPowered": false }));
        }
        if ready {
            let disc_keys = ["一句原话", "当时情境"];
            let mut existing = ws.pointer("/steps/1/fields").cloned().unwrap_or_else(|| json!({}));
            if let Some(lang) = ws.pointer("/engine/lang").and_then(|v| v.as_str()) {
                if let Some(obj) = existing.as_object_mut() {
                    obj.insert("__lang".to_string(), json!(lang));
                }
            }
            let mut ai = false;
            let mut llm_reply = String::new();
            let stage_name = if is_en {
                "Step 02 Empathize · Participant Discovery Card"
            } else {
                "02 共情用户 · 人物发现卡"
            };
            let extracted = if !model.trim().is_empty()
                && !matches!(value, "确认" | "生成" | "确认生成产物" | "confirm" | "Confirm")
            {
                if let Some((ext, rep)) =
                    understand_and_reply_with_llm(value, &disc_keys, &existing, stage_name, model, port)
                        .await
                {
                    ai = true;
                    llm_reply = rep;
                    if ext.is_empty() {
                        parse_explicit_fields(value, &disc_keys)
                    } else {
                        ext
                    }
                } else {
                    parse_explicit_fields(value, &disc_keys)
                }
            } else {
                parse_explicit_fields(value, &disc_keys)
            };
            let st = ws.pointer_mut("/steps/1").unwrap();
            let changed = !extracted.is_empty();
            for (k, v) in extracted {
                set_field(st, &k, &v);
            }
            let missing: Vec<&str> = disc_keys
                .iter()
                .copied()
                .filter(|k| get_field(st, k).is_empty())
                .collect();
            let reply = if let Some(next_m) = missing.first() {
                if !llm_reply.is_empty() {
                    llm_reply
                } else if is_en {
                    format!("Please share \"{}: <details>\" next.", field_label_en(next_m))
                } else {
                    format!("请继续提交「{next_m}：具体内容」。")
                }
            } else if changed {
                st["confirmed"] = json!(false);
                st["canConfirm"] = json!(true);
                if is_en {
                    if !llm_reply.is_empty() {
                        format!("{llm_reply}\n\n✓ Key user quote and interview context are ready — Participant Discovery Card (2-2) has been generated on the right. Review and confirm this step.")
                    } else {
                        "Key user quote and interview context are ready (you can also attach a field photo). Participant Discovery Card (2-2) is ready on the right — review and confirm this step.".to_string()
                    }
                } else if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n✓ 访谈原话与情境已齐备，右侧已生成人物发现卡（2-2），核对后请确认本步。")
                } else {
                    "访谈原话与情境已齐备（还可上传现场照片）。右侧已生成人物发现卡（2-2），核对后请确认本步。".to_string()
                }
            } else {
                st["canConfirm"] = json!(true);
                if !llm_reply.is_empty() {
                    llm_reply
                } else if is_en {
                    "Interview discovery details are complete. Review the Participant Discovery Card on the right and confirm this step.".to_string()
                } else {
                    "访谈材料已齐，可核对右侧人物发现卡并确认本步。".to_string()
                }
            };
            if let Some(err) = crate::cloud_llm::active_block_error() {
                return Err(err);
            }
            push_note(st, value, &reply, ai);
            return Ok(json!({ "reply": reply, "aiPowered": ai, "generateDiscoveryCard": missing.is_empty() }));
        }
    }

    // Standard field extraction — ALWAYS engage local LLM first for intelligent understanding & conversational reply!
    let step_titles_zh = [
        "第 01 步 · 理解与提出问题",
        "第 02 步 · 共情用户",
        "第 03 步 · 综合与定义",
        "第 04 步 · 创意发散",
        "第 05 步 · 制作原型",
        "第 06 步 · 测试与迭代",
    ];
    let step_titles_en = [
        "Step 01 · Understand & Frame the Problem",
        "Step 02 · Empathize with Users",
        "Step 03 · Synthesize & Define",
        "Step 04 · Ideate Solutions",
        "Step 05 · Prototype",
        "Step 06 · Test & Iterate",
    ];
    if step_index >= 6 {
        return Err(if is_en {
            "Invalid step index".to_string()
        } else {
            "无效的步骤编号".to_string()
        });
    }
    let step_label = if is_en {
        step_titles_en.get(step_index).copied().unwrap_or("Design Thinking Workshop")
    } else {
        step_titles_zh.get(step_index).copied().unwrap_or("设计思维工作坊")
    };
    let req_keys = STEP_REQUIRED[step_index];
    let mut existing = ws
        .pointer(&format!("/steps/{step_index}/fields"))
        .cloned()
        .unwrap_or_else(|| json!({}));
    if let Some(lang) = ws.pointer("/engine/lang").and_then(|v| v.as_str()) {
        if let Some(obj) = existing.as_object_mut() {
            obj.insert("__lang".to_string(), json!(lang));
        }
    }

    let mut ai = false;
    let mut llm_reply = String::new();
    let preparation = test_preparation::fields(ws, step_index, value);
    let preparing = preparation.is_some();
    let extracted = if let Some(fields) = preparation {
        fields
    } else if !model.trim().is_empty()
        && !matches!(value, "确认" | "生成" | "确认生成产物" | "confirm" | "Confirm")
    {
        if let Some((mut ext, rep)) =
            understand_and_reply_with_llm(value, req_keys, &existing, step_label, model, port).await
        {
            ai = true;
            llm_reply = rep;
            // Always merge any explicit "字段名：..." / "Field Name: ..." values the local 4B model may have skipped
            for (k, v) in parse_explicit_fields(value, req_keys) {
                if !ext.iter().any(|(ek, _)| ek == &k) {
                    ext.push((k, v));
                }
            }
            ext
        } else {
            parse_explicit_fields(value, req_keys)
        }
    } else {
        parse_explicit_fields(value, req_keys)
    };
    let changed = !extracted.is_empty();
    {
        let st = ws.pointer_mut(&format!("/steps/{step_index}")).unwrap();
        for (k, v) in extracted {
            set_field(st, &k, &v);
        }
    }

    if preparing {
        let st = &mut ws["steps"][5];
        if !get_field(st, "测试目标").is_empty() && !get_field(st, "现场反馈").is_empty() {
            st["ready"] = json!(true);
        } else if !get_field(st, "测试目标").is_empty() {
            let reply = if is_en {
                "Review your test goal and generate the test materials. Record what participants actually say and do during the test."
            } else {
                "请核对测试目标，点击「确认并生成测试材料」。试用时再记录用户的实际操作和原话。"
            };
            push_note(st, value, reply, false);
            return Ok(json!({ "reply": reply, "aiPowered": false }));
        }
    }

    let missing: Vec<&str> = {
        let st = ws.pointer(&format!("/steps/{step_index}")).unwrap();
        req_keys.iter().copied().filter(|k| get_field(st, k).is_empty()).collect()
    };
    let missing_en_labels: Vec<&str> = missing.iter().map(|k| field_label_en(k)).collect();

    let reply = if step_index == 0 {
        if !missing.is_empty() {
            if is_en {
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n(Still needed: {})", missing_en_labels.join(", "))
                } else {
                    format!(
                        "Great start! Still needed: {}. Please share \"{}\" next.",
                        missing_en_labels.join(", "),
                        missing_en_labels[0]
                    )
                }
            } else if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n（还需补充：{}）", missing.join("、"))
            } else {
                format!("还需要补充：{}。请先告诉我「{}」。", missing.join("、"), missing[0])
            }
        } else {
            let mut fields = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
            if is_en {
                if let Some(obj) = fields.as_object_mut() {
                    obj.insert("__lang".to_string(), json!("en"));
                }
            }
            let (cands, gen_ai) = generate_step1_candidates(&fields, model, port).await;
            ai = ai || gen_ai;
            let st = ws.pointer_mut("/steps/0").unwrap();
            st["candidates"] = json!(cands);
            if is_en {
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n✓ All three core framing details are ready. I have generated 3 candidate research propositions from distinct angles — compare them below and pick one for this round.")
                } else if gen_ai {
                    "Generated 3 candidate research propositions from distinct angles based on your team's framing. Compare them below and select one as your chosen proposition.".to_string()
                } else {
                    "Here are three distinct research angles based on your inputs. Compare them below and select one as your chosen proposition.".to_string()
                }
            } else if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 三项核心信息已齐备，我已为你们生成 3 个不同研究角度的候选命题，请比较后点选一个作为本轮命题。")
            } else if gen_ai {
                "本地模型已结合小组材料给出 3 个不同研究角度的候选命题。请比较后点选一个作为本轮命题。".to_string()
            } else {
                "可以从三个角度研究。请比较后点选一个作为本轮命题。".to_string()
            }
        }
    } else if step_index == 1 {
        let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if topic.is_empty() {
            if is_en {
                "Please return to Step 01 first to select and confirm your research proposition.".to_string()
            } else {
                "请先返回总览进入第 01 步，选择并确认本轮命题。".to_string()
            }
        } else if !missing.is_empty() {
            if is_en {
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n(Still needed: {})", missing_en_labels.join(", "))
                } else {
                    format!(
                        "Still needed: {}. For example: \"{}: <details>\".",
                        missing_en_labels.join(", "),
                        missing_en_labels[0]
                    )
                }
            } else if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n（还需补充：{}）", missing.join("、"))
            } else {
                format!("还需要补充：{}。例如「{}：具体内容」。", missing.join("、"), missing[0])
            }
        } else {
            let interviewee = ws.pointer("/steps/1/fields/访谈对象").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let goal = ws.pointer("/steps/1/fields/想了解什么").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let student_q = ws.pointer("/steps/1/studentQuestion").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let (draft, gen_ai) =
                generate_step2_guide_with_lang(&topic, &interviewee, &goal, &student_q, model, port, is_en, None).await;
            ai = ai || gen_ai;
            let st = ws.pointer_mut("/steps/1").unwrap();
            st["guideDraft"] = draft;
            st["guideVersion"] = json!(1);
            if is_en {
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n✓ Drafted a two-column interview guide for \"{interviewee}\". Review both columns and click \"Confirm Interview Guide\".")
                } else {
                    format!("Drafted a two-column interview guide for \"{interviewee}\". Review both columns and click \"Confirm Interview Guide\".")
                }
            } else if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 已为「{interviewee}」拟好两栏访谈提纲草稿，核对满意后点击「确认访谈提纲」。")
            } else {
                format!("已为「{interviewee}」拟好两栏访谈提纲草稿。核对满意后点击「确认访谈提纲」。")
            }
        }
    } else if !missing.is_empty() {
        if is_en {
            if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n(Still needed: {})", missing_en_labels.join(", "))
            } else {
                format!(
                    "Checked this stage's notes. Still needed: {}. Please share \"{}: <details>\" next.",
                    missing_en_labels.join(", "),
                    missing_en_labels[0]
                )
            }
        } else if !llm_reply.is_empty() {
            format!("{llm_reply}\n\n（还需补充：{}）", missing.join("、"))
        } else {
            format!("已检查本轮材料。还需要补充：{}。请先提交「{}：具体内容」。", missing.join("、"), missing[0])
        }
    } else {
        if changed {
            if confirmed {
                invalidate_downstream(ws, step_index);
            }
            let st = ws.pointer_mut(&format!("/steps/{step_index}")).unwrap();
            if step_index != 5 {
                st["ready"] = json!(false);
            }
            st["confirmed"] = json!(false);
        }
        if let Some(st) = ws.pointer_mut(&format!("/steps/{step_index}")) {
            st["canConfirm"] = json!(true);
        }
        if step_index == 5 {
            let (grid, gen_ai) = generate_feedback_synthesis(ws, model, port).await;
            ai = ai || gen_ai;
            ws["steps"][5]["feedbackGrid"] = grid;
            if is_en {
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n✓ Synthesized live feedback into the 4-Quadrant Feedback Grid and Iteration Record Card. Review and click \"Confirm Step\" to unlock the final report.")
                } else {
                    "Synthesized live feedback into the 4-Quadrant Feedback Grid and Iteration Record Card. Review and click \"Confirm Step\" to unlock Step 07 Project Report.".to_string()
                }
            } else if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 已汇总现场反馈并整理四格表与迭代记录卡，核对后请点击「确认本步成果」。")
            } else {
                "已汇总现场反馈并整理四格表与迭代记录卡。核对无误后请点击「确认本步成果」，解锁第 07 步生成项目报告。".to_string()
            }
        } else if step_index == 2 {
            if is_en {
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n✓ Core persona fields are ready. Select a persona focus first, then send \"HMW Draft: How might we...\".")
                } else {
                    "Core persona fields are ready. Select a persona focus first, then send \"HMW Draft: How might we...\".".to_string()
                }
            } else if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 核心字段已齐备，请先选择用户画像侧重点，再发送「HMW 原稿：……」。")
            } else {
                "核心字段已齐备。请先选择用户画像侧重点，再发送「HMW 原稿：……」。".to_string()
            }
        } else if step_index == 4 {
            if is_en {
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n✓ Prototype purpose and visual explanation are ready. Choose a prototype mode below (Storyboard, PPT, UI, or 3D) to generate visuals.")
                } else {
                    "Prototype purpose and visual explanation are ready. Choose a prototype mode below (Storyboard, PPT, UI, or 3D) to generate visuals.".to_string()
                }
            } else if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 原型用途与展示图说明已齐备，请在下方选择原型类型，或点击用本地 SD 1.5 + LCM 生成原型主图。")
            } else {
                "原型用途与展示图说明已齐备。请在下方选择原型类型，或点击用本地 SD 1.5 + LCM 生成原型主图。".to_string()
            }
        } else if !llm_reply.is_empty() {
            llm_reply
        } else if is_en {
            "All required details are in place. Review your notes and confirm to update the artifact card on the right.".to_string()
        } else {
            "所需信息已齐。请核对对话中的内容，确认后会在右侧生成模板。".to_string()
        }
    };

    if let Some(err) = crate::cloud_llm::active_block_error() {
        return Err(err);
    }
    let st = ws.pointer_mut(&format!("/steps/{step_index}")).unwrap();
    push_note(st, value, &reply, ai);
    Ok(json!({ "reply": reply, "aiPowered": ai }))
}

mod report_evidence;

// Long workshop logs go into a small model context. A partial quote without
// an omission marker can be copied verbatim into the final report.
fn report_excerpt(summary: &str) -> String {
    const LIMIT: usize = 160;
    let summary = summary.trim();
    let Some((cut, _)) = summary.char_indices().nth(LIMIT) else {
        return summary.to_owned();
    };
    let prefix = &summary[..cut];
    if let Some((idx, end)) = prefix.char_indices().rev().find(|&(i, c)| {
        matches!(c, '。' | '！' | '？' | '!' | '?')
            || (c == '.' && summary[i + 1..].starts_with(char::is_whitespace))
    }) {
        return prefix[..idx + end.len_utf8()].to_owned();
    }
    let mut excerpt = prefix.to_owned();
    excerpt.pop();
    format!("{}…", excerpt.trim_end())
}

pub async fn generate_report_with_provenance(ws: &Value, model: &str, port: u16, fast_mode: bool) -> crate::report_provenance::ReportGenerationOutcome {
    use crate::report_provenance::{
        sanitize_fallback_reason, validate_llm_report_markdown, ReportGenerationOutcome,
        REPORT_SOURCE_LOCAL_LLM, REPORT_SOURCE_TEMPLATE_FALLBACK, REPORT_SOURCE_TEMPLATE_FAST,
    };
    let lang = ws
        .get("engine")
        .and_then(|e| e.get("lang"))
        .and_then(|v| v.as_str())
        .unwrap_or("zh");
    let is_en = lang.eq_ignore_ascii_case("en") || lang.to_ascii_lowercase().starts_with("en-");
    let get = |step: usize, key: &str| ws.pointer(&format!("/steps/{step}/fields/{key}")).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let fact = |id: &str| {
        ws.pointer(&format!("/report/facts/{id}"))
            .and_then(|v| v.as_str())
            .unwrap_or(if is_en { "TBD" } else { "待补" })
            .to_string()
    };
    let title = ws
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or(if is_en { "Design Thinking Workshop" } else { "设计思维工作坊" });
    let team = ws.get("teamName").and_then(|v| v.as_str()).unwrap_or("");
    let members = ws.get("members").and_then(|v| v.as_str()).unwrap_or("");
    let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("");
    let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("");

    // The desktop form collects members and roles together in 2.1. Older
    // workshops may have a separate roles answer in 2.2, which takes priority.
    let combined_roles = ws.pointer("/report/facts/2.2").is_none()
        && ws.pointer("/report/facts/2.1").and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty() && !matches!(s.trim(), "待补" | "TBD"));
    let roles = || fact(if combined_roles { "2.1" } else { "2.2" });
    let roster = || {
        if !members.trim().is_empty() {
            if is_en { format!("Team Members: {members}") } else { format!("小组成员：{members}") }
        } else if !combined_roles {
            fact("2.1")
        } else if !team.trim().is_empty() {
            if is_en { format!("Team: {team}") } else { format!("小组：{team}") }
        } else if is_en {
            "See team roles below".to_string()
        } else {
            "成员信息见下方分工说明。".to_string()
        }
    };

    let build_template_md = || {
        if is_en {
            let get_en = |step: usize, key: &str| {
                let val = get(step, key);
                if val.trim().is_empty() { "TBD".to_string() } else { val }
            };
            let topic_en = if topic.trim().is_empty() { "TBD" } else { topic };
            let hmw_en = if hmw.trim().is_empty() { "TBD" } else { hmw };
            let team_header = if team.trim().is_empty() {
                title.to_string()
            } else {
                format!("{team} · {title}")
            };
            let members_en = roster();
            format!(
                "# Student Design Thinking Project Report\n\n\
                ## 1. Project Background\n\n\
                ### 1.1 Project Origin & Motivation\n\
                Project: {team_header}. Design question: {topic_en}.\n\nReported challenge: \"{}\". Target users: {}. Context: {}.\n\n\
                ### 1.2 Project Goals & Expected Value\n\
                The intended outcome for {} is \"{}\". The proposed concept is \"{}\".\n\n\
                ### 1.3 Scope, Timeline & Collaboration\n\
                This report draws on the material entered in the AIDT workshop. The timeline and collaboration methods need confirmation from the team.\n\n\
                ## 2. User Empathy & Insights\n\n\
                ### 2.1 Target Users & Typical Context\n\
                Target users are {}, operating within the typical context of \"{}\".\n\n\
                ### 2.2 User Struggles & Existing Obstacles\n\
                Reported difficulty: \"{}\". Main obstacle: \"{}\".\n\n\
                ### 2.3 Interview Evidence & Core Needs\n\
                Interview participant: {}. Recorded quote: \"{}\". Context: {}. Identified need: {}.\n\n\
                ## 3. Problem Definition (HMW)\n\n\
                ### 3.1 Synthesized User Persona\n\
                User persona in the workshop record: {}.\n\n\
                ### 3.2 How Might We (HMW) Challenge & Success Criteria\n\
                HMW statement: {hmw_en}. Validation goal: {}.\n\n\
                ## 4. Ideation & Concept Selection\n\n\
                ### 4.1 Proposed Concept\n\
                Concept recorded in the workshop: \"{}\".\n\n\
                ### 4.2 End-to-End User Flow\n\
                Step-by-step usage journey: {}.\n\n\
                ## 5. Prototype & Storyboard\n\n\
                ### 5.1 Prototype Purpose & Visual Structure\n\
                Prototype purpose: \"{}\". Visual description: \"{}\".\n\n\
                ### 5.2 Design, Implementation & Evidence\n\
                Proposed design: \"{}\". Implementation status: {}. Evidence of outcomes: {}.\n\n\
                ## 6. Testing Feedback & Team Reflection\n\n\
                ### 6.1 Testing Goal, Live Feedback & Iteration Plan\n\
                Testing goal: \"{}\". Recorded feedback: \"{}\". Proposed improvements: \"{}\".\n\n\
                ### 6.2 Team Roles & Key Takeaways\n\
                {members_en}. Role allocation: {}. Question for the team: Would the proposed change address the main obstacle for the target users?\n\nObstacle: {}. Proposed change: {}. Target users: {}.",
                get_en(0, "遇到的问题"),
                get_en(0, "目标用户"),
                get_en(0, "具体场景"),
                get_en(0, "目标用户"),
                get_en(2, "期望结果"),
                get_en(3, "一句话点子"),
                get_en(0, "目标用户"),
                get_en(0, "具体场景"),
                get_en(0, "遇到的问题"),
                get_en(2, "核心阻碍"),
                get_en(1, "访谈对象"),
                get_en(1, "一句原话"),
                get_en(1, "当时情境"),
                get_en(2, "核心需求"),
                get_en(2, "画像名称"),
                get_en(5, "测试目标"),
                get_en(3, "一句话点子"),
                get_en(3, "使用过程"),
                get_en(4, "原型用途"),
                get_en(4, "展示图说明"),
                get_en(3, "一句话点子"),
                fact("4.6"),
                fact("5.2"),
                get_en(5, "测试目标"),
                get_en(5, "现场反馈"),
                get_en(5, "本轮改进"),
                roles(),
                get_en(2, "核心阻碍"),
                get_en(5, "本轮改进"),
                get_en(0, "目标用户")
            )
        } else {
            let get = |step: usize, key: &str| {
                let value = get(step, key);
                if value.trim().is_empty() { "待补".to_string() } else { value }
            };
            let topic = if topic.trim().is_empty() { "待补" } else { topic };
            let hmw = if hmw.trim().is_empty() { "待补" } else { hmw };
            format!(
                "# 学生设计思维项目报告\n\n\
                ## 一、项目背景\n\n\
                ### 1.1 项目缘起与选题动机\n\
                本轮工作坊（{team} · {title}）关注「{topic}」。项目记录的问题是{}在{}中遇到「{}」。\n\n\
                ### 1.2 项目目标与预期价值\n\
                项目希望帮助{}实现「{}」，拟议方案为「{}」。\n\n\
                ### 1.3 项目范围、周期与资源条件\n\
                本报告依据 AIDT 工作坊中已填写的材料整理。项目周期与资源条件待团队补充。\n\n\
                ## 二、团队介绍\n\n\
                ### 2.1 团队成员与专业背景\n\
                {}\n\n\
                ### 2.2 成员分工与优势互补\n\
                {}\n\n\
                ### 2.3 团队协作方式与决策机制\n\
                协作方式与决策依据待团队补充。\n\n\
                ## 三、用户与问题\n\n\
                ### 3.1 目标用户与典型使用场景\n\
                目标用户为{}，典型场景发生在「{}」。\n\n\
                ### 3.2 用户面临的困难与现有应对方式\n\
                主要困难是「{}」，核心阻碍为「{}」。\n\n\
                ### 3.3 调研证据与核心需求\n\
                访谈对象为「{}」。记录中的原话是「{}」，当时情境为「{}」。工作坊记录的核心需求是「{}」。\n\n\
                ### 3.4 核心设计问题与成功标准\n\
                本轮设计问题为「{hmw}」，验证目标为「{}」。\n\n\
                ## 四、项目过程\n\n\
                ### 4.1 共情与用户经历\n\
                访谈对象、原话及对应情境见第 3.3 节。\n\n\
                ### 4.2 定义：从调研发现中提炼设计挑战\n\
                本轮用户画像为「{}」，对应的设计问题见第 3.4 节。\n\n\
                ### 4.3 构思与使用过程\n\
                方案构想为「{}」，使用过程为「{}」。\n\n\
                ### 4.4 原型：将关键想法转化为可体验的样稿或模型\n\
                原型用途：「{}」；展示图说明：「{}」。\n\n\
                ### 4.5 测试目标、反馈与改进项\n\
                测试目标为「{}」。现场反馈记录为「{}」，本轮改进项为「{}」。\n\n\
                ### 4.6 实施进展\n\
                {}\n\n\
                ## 五、成果与影响\n\n\
                ### 5.1 设计方案与使用方式\n\
                本轮记录的方案为「{}」，使用方式见第 4.3 节。\n\n\
                ### 5.2 目标达成情况与成效证据\n\
                {}\n\n\
                ### 5.3 对用户及相关参与者的实际影响\n\
                核对第 5.2 节的证据时，需关注{}在{}中的体验是否发生变化。\n\n\
                ### 5.4 成果的适用范围与延续条件\n\
                适用范围与持续运行所需条件待团队确认。\n\n\
                ## 六、团队反思\n\n\
                ### 6.1 关键转折与团队认知的变化\n\
                团队如何理解「{}」这一阻碍？哪些材料支持这一判断？\n\n\
                ### 6.2 团队协作中的收获与不足\n\
                哪些分工有助于推进项目，哪些协作环节仍需调整？\n\n\
                ### 6.3 成员个人贡献与能力成长\n\
                待团队成员结合个人负责环节补录成长反思。\n\n\
                ### 6.4 再做一次时会保留的方法与改进的做法\n\
                本轮记录的改进项为「{}」。下一轮如何检验这项改进是否有效？",
                get(0, "目标用户"), get(0, "具体场景"), get(0, "遇到的问题"),
                get(0, "目标用户"), get(2, "期望结果"), get(3, "一句话点子"),
                roster(), roles(),
                get(0, "目标用户"), get(0, "具体场景"), get(0, "遇到的问题"), get(2, "核心阻碍"),
                get(1, "访谈对象"), get(1, "一句原话"), get(1, "当时情境"), get(2, "核心需求"),
                get(5, "测试目标"), get(2, "画像名称"), get(3, "一句话点子"), get(3, "使用过程"),
                get(4, "原型用途"), get(4, "展示图说明"), get(5, "测试目标"), get(5, "现场反馈"),
                get(5, "本轮改进"), fact("4.6"), get(3, "一句话点子"), fact("5.2"),
                get(0, "目标用户"), get(0, "具体场景"), get(2, "核心阻碍"), get(5, "本轮改进")
            )
        }
    };

    if fast_mode {
        return ReportGenerationOutcome {
            markdown: build_template_md(),
            source: REPORT_SOURCE_TEMPLATE_FAST.to_string(),
            model: None,
            fallback_reason: None,
            generated_at: Utc::now().to_rfc3339(),
        };
    }
    let active_cloud = crate::cloud_llm::active_context();
    let actual_model = active_cloud.as_ref().map(|c| c.model_id.as_str()).unwrap_or_else(|| model.trim());
    if actual_model.is_empty() {
        return ReportGenerationOutcome {
            markdown: build_template_md(),
            source: REPORT_SOURCE_TEMPLATE_FALLBACK.to_string(),
            model: None,
            fallback_reason: Some("llm_unavailable: model_not_configured".to_string()),
            generated_at: Utc::now().to_rfc3339(),
        };
    }

    let mut total_board_photos = 0usize;
    let mut activity_highlights: Vec<String> = Vec::new();
    for si in 0..6 {
        if let Some(arr) = ws.pointer(&format!("/steps/{si}/boardPhotos")).and_then(|v| v.as_array()) {
            total_board_photos += arr.len();
        }
        if let Some(logs) = ws.pointer(&format!("/steps/{si}/activityLogs")).and_then(|v| v.as_array()) {
            for log in logs {
                if let Some(s) = log.get("summary").and_then(|v| v.as_str()) {
                    let short = report_excerpt(s);
                    if is_en {
                        activity_highlights.push(format!("Step 0{}: {}", si + 1, short));
                    } else {
                        activity_highlights.push(format!("第0{}步：{}", si + 1, short));
                    }
                }
            }
        }
    }
    let (sys_prompt, prompt) = if is_en {
        let summary_json = json!({
            "projectTitle": title, "teamName": team, "teamMembers": members, "chosenProposition": topic,
            "targetUser": get(0, "目标用户"), "specificContext": get(0, "具体场景"), "coreProblem": get(0, "遇到的问题"),
            "interviewee": get(1, "访谈对象"), "keyUserQuote": get(1, "一句原话"), "interviewContext": get(1, "当时情境"),
            "personaName": get(2, "画像名称"), "coreNeeds": get(2, "核心需求"), "coreObstacles": get(2, "核心阻碍"),
            "desiredOutcome": get(2, "期望结果"), "confirmedHmw": hmw, "selectedIdea": get(3, "一句话点子"),
            "userFlow": get(3, "使用过程"), "prototypePurpose": get(4, "原型用途"), "visualExplanation": get(4, "展示图说明"),
            "testingGoal": get(5, "测试目标"), "liveFeedback": get(5, "现场反馈"), "keyImprovements": get(5, "本轮改进"),
            "teamRoles": fact("2.1"), "pilotProgress": fact("4.6"), "outcomesEvidence": fact("5.2"),
            "whiteboardPhotoCount": total_board_photos, "discussionHighlights": activity_highlights
        });
        (
            system_prompt_for_lang("en"),
            format!(
                "Write a complete 6-chapter Markdown Design Thinking Project Report in English starting with '# Student Design Thinking Project Report', using the exact 6 chapter headings '## 1. Project Background', '## 2. User Empathy & Insights', '## 3. Problem Definition (HMW)', '## 4. Ideation & Concept Selection', '## 5. Prototype & Storyboard', and '## 6. Testing Feedback & Team Reflection'. Ground every statement strictly in the confirmed workshop evidence below and mark any missing facts as TBD:\n{}",
                serde_json::to_string_pretty(&summary_json).unwrap_or_default()
            ),
        )
    } else {
        let summary_json = json!({
            "项目名称": title, "小组名称": team, "小组成员": members, "本轮命题": topic,
            "目标用户": get(0, "目标用户"), "具体场景": get(0, "具体场景"), "遇到的问题": get(0, "遇到的问题"),
            "访谈对象": get(1, "访谈对象"), "一句原话": get(1, "一句原话"), "当时情境": get(1, "当时情境"),
            "画像名称": get(2, "画像名称"), "核心需求": get(2, "核心需求"), "核心阻碍": get(2, "核心阻碍"),
            "期望结果": get(2, "期望结果"), "确认HMW": hmw, "入选点子": get(3, "一句话点子"),
            "使用过程": get(3, "使用过程"), "原型用途": get(4, "原型用途"), "展示图说明": get(4, "展示图说明"),
            "测试目标": get(5, "测试目标"), "现场反馈": get(5, "现场反馈"), "本轮改进": get(5, "本轮改进"),
            "团队分工": fact("2.1"), "实施进展": fact("4.6"), "成效证据": fact("5.2"),
            "线下白板与便利贴照片数": total_board_photos, "线下小组讨论录音摘要": activity_highlights
        });
        (
            AIDT_SYSTEM.to_string(),
            format!(
                "请根据以下已确认的工作坊六步成果，按六章大纲（一、项目背景；二、团队介绍；三、用户与问题；四、项目过程；五、成果与影响；六、团队反思）撰写完整中文 Markdown 项目报告，以「# 学生设计思维项目报告」开头，忠实引用证据，未提供事实标明待补充：\n{}",
                serde_json::to_string_pretty(&summary_json).unwrap_or_default()
            ),
        )
    };
    let mut prompt = prompt;
    if active_cloud.is_none() && !crate::wsx_policy::load_active_policy().use_cloud {
        // The PDF already includes full artifacts. Keep the synthesis within
        // the local model's context and the client deadline.
        prompt.push_str(if is_en {
            "\nUse exactly six ## headings. Under each heading write one paragraph of at most 65 words. Do not present a proposed rollout, pilot, or outcome as an observed fact. Leave missing facts as TBD. Do not repeat the source data or add subsections. Stop after chapter 6."
        } else {
            "\n只输出标题和六个二级标题（以 ## 开头），每章一段、60 至 100 字。不要添加小节、表格或附录。实施进展和成效证据待补时，不得声称已经上线或取得成效。没有资料的部分只写待补。第六章写完即结束。"
        });
    }
    match ollama::generate_report_text(actual_model, port, &sys_prompt, &prompt).await {
        Ok(raw) => match validate_llm_report_markdown(&raw) {
            Ok(markdown) => {
                let markdown = report_evidence::ground_outcomes(ws, markdown, is_en);
                let (source, mdl) = match active_cloud {
                    Some(ctx) => (crate::report_provenance::REPORT_SOURCE_CLOUD_LLM.to_string(), ctx.model_id),
                    None => (REPORT_SOURCE_LOCAL_LLM.to_string(), actual_model.to_string()),
                };
                ReportGenerationOutcome { markdown, source, model: Some(mdl), fallback_reason: None, generated_at: Utc::now().to_rfc3339() }
            }
            Err(reason) => match active_cloud {
                Some(ctx) => {
                    let msg = format!("cloud_execution_blocked: {reason}");
                    ctx.record_block(&msg);
                    ReportGenerationOutcome { markdown: String::new(), source: "blocked-fail-closed".to_string(), model: Some(ctx.model_id), fallback_reason: Some(msg), generated_at: Utc::now().to_rfc3339() }
                }
                None => ReportGenerationOutcome { markdown: build_template_md(), source: REPORT_SOURCE_TEMPLATE_FALLBACK.to_string(), model: Some(actual_model.to_string()), fallback_reason: Some(reason.to_string()), generated_at: Utc::now().to_rfc3339() },
            },
        },
        Err(err) => match active_cloud {
            Some(ctx) => {
                let msg = if err.starts_with("cloud_execution_blocked") { err } else { format!("cloud_execution_blocked: {err}") };
                ctx.record_block(&msg);
                ReportGenerationOutcome { markdown: String::new(), source: "blocked-fail-closed".to_string(), model: Some(ctx.model_id), fallback_reason: Some(msg), generated_at: Utc::now().to_rfc3339() }
            }
            None => ReportGenerationOutcome { markdown: build_template_md(), source: REPORT_SOURCE_TEMPLATE_FALLBACK.to_string(), model: Some(actual_model.to_string()), fallback_reason: Some(sanitize_fallback_reason(&err)), generated_at: Utc::now().to_rfc3339() },
        },
    }
}

#[allow(dead_code)]
pub async fn generate_report(ws: &Value, model: &str, port: u16, fast_mode: bool) -> String {
    generate_report_with_provenance(ws, model, port, fast_mode).await.markdown
}

#[allow(dead_code)]
pub async fn generate_project_report(ws: &Value, use_local_model: bool, model: &str, port: u16) -> Result<(String, bool), String> {
    if !is_unlocked(ws, 7) {
        return Err(if ws_is_en(ws) {
            "Please complete and confirm Steps 01–06 before generating the project report.".to_string()
        } else {
            "请先完成并确认前六步，再生成项目报告。".to_string()
        });
    }
    let outcome = generate_report_with_provenance(ws, model, port, !use_local_model).await;
    if outcome.source == "blocked-fail-closed" {
        return Err(outcome.fallback_reason.unwrap_or_else(|| "cloud_execution_blocked".to_string()));
    }
    let ai = outcome.is_ai_powered();
    Ok((outcome.markdown, ai))
}

pub async fn summarize_activity_discussion(
    ws: &Value,
    step_index: usize,
    transcript: &str,
    duration_seconds: u64,
    activity_title: &str,
    model: &str,
    port: u16,
) -> (String, bool) {
    let is_en = ws_is_en(ws);
    let step_names_zh = [
        "第 01 步 · 理解与提出问题",
        "第 02 步 · 共情用户",
        "第 03 步 · 综合与定义",
        "第 04 步 · 创意发散",
        "第 05 步 · 制作原型",
        "第 06 步 · 测试与迭代",
    ];
    let step_names_en = [
        "Step 01 · Understand & Frame the Problem",
        "Step 02 · Empathize with Users",
        "Step 03 · Synthesize & Define",
        "Step 04 · Ideate Solutions",
        "Step 05 · Prototype",
        "Step 06 · Test & Iterate",
    ];
    let step_label = if is_en {
        step_names_en.get(step_index).copied().unwrap_or("Design Thinking Workshop")
    } else {
        step_names_zh.get(step_index).copied().unwrap_or("设计思维工作坊")
    };
    let required = STEP_REQUIRED
        .get(step_index)
        .map(|arr| {
            if is_en {
                arr.iter().map(|k| field_label_en(k)).collect::<Vec<_>>().join(", ")
            } else {
                arr.join("、")
            }
        })
        .unwrap_or_default();
    let photo_count = ws
        .pointer(&format!("/steps/{step_index}/boardPhotos"))
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    let clean_transcript = transcript.trim();
    let mins = (duration_seconds / 60).max(1);

    let round_num = ws
        .pointer(&format!("/steps/{step_index}/activityLogs"))
        .and_then(|v| v.as_array())
        .map(|a| a.len() + 1)
        .unwrap_or(1);
    let hmw_ctx = ws
        .pointer("/steps/2/hmwChoice")
        .or_else(|| ws.pointer("/steps/2/fields/HMW 机会问题"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();

    let (sys_prompt, prompt) = if is_en {
        let p = if step_index == 3 {
            format!(
                "Current stage: Step 04 · Ideation Brainstorm (Round {round_num}: {activity_title}, ~{mins} min, {photo_count} whiteboard/sketch photos uploaded).\n\
Focused HMW question: {hmw_ctx}\n\
Team speech transcript & whiteboard OCR text:\n\
\"{clean_transcript}\"\n\n\
As a senior Design Thinking facilitator, write a structured English debrief report (220-380 words) using these exact 5 Markdown headings (concise bullets, strictly faithful to the transcript — do not fabricate facts):\n\
### 📋 1. Round Overview\n\
### 🎯 2. Key Themes & Clusters\n\
### 💡 3. High-Potential Ideas\n\
### ⚡ 4. Open Tensions & Constraints\n\
### ➡️ 5. Next-Step Recommendation"
            )
        } else {
            format!(
                "Current stage: {step_label} (Round {round_num} · {activity_title}, ~{mins} min, {photo_count} whiteboard/sticky-note photos uploaded).\n\
Core deliverable focus: {required}.\n\
Team speech transcript & whiteboard OCR text:\n\
\"{clean_transcript}\"\n\n\
As the live workshop facilitator, write a structured English discussion summary (140-240 words) using these exact Markdown headings (strictly faithful to the transcript):\n\
### 🎯 Key Consensus & Findings\n\
### 📝 Suggested Artifact Card Entries\n\
### 📸 Next-Step Reminder"
            )
        };
        (system_prompt_for_lang("en"), p)
    } else {
        let p = if step_index == 3 {
            format!(
                "当前环节：第 04 步 · 头脑风暴（第 {round_num} 轮：{activity_title}，讨论时长约 {mins} 分钟，已上传白板/草图照片 {photo_count} 张）。\n\
本轮聚焦的 HMW 机会问题：{hmw_ctx}\n\
以下是本轮小组讨论的语音转录与照片识别原文：\n\
「{clean_transcript}」\n\n\
请你作为资深设计思维引导师，输出一份结构清晰、可直接用于团队复盘与汇报的《头脑风暴第 {round_num} 轮总结报告》（320-520 字，严格使用以下 5 个中文小节标题，每节用简洁要点呈现，不要编造原文未提及的事实）：\n\
### 📋 一、轮次概览\n\
概括本轮（{activity_title}）的讨论焦点、参与素材情况（语音记录 + {photo_count} 张照片）与整体发散广度。\n\
### 🎯 二、核心发散维度与聚类洞察\n\
将小组零散想法归纳为 2–3 个清晰的方向/主题集群，指出各方向的核心共性。\n\
### 💡 三、本轮高潜力创意清单\n\
提炼 3–5 个最具价值的独立创意（每条格式：`创意名称 — 核心做法与亮点`），保留原始创意的独特洞察。\n\
### ⚡ 四、关键争议与待深化方向\n\
指出本轮讨论中出现的分歧、落地约束或尚未充分回答的用户痛点。\n\
### ➡️ 五、下一步行动建议\n\
给出进入下一轮发散（如 30 分钟风暴 / SCAMPER）或收敛选出 Top 3 候选创意原型的具体建议。"
            )
        } else {
            format!(
                "当前环节：{step_label}（第 {round_num} 轮 · {activity_title}，限时约 {mins} 分钟，已上传白板/便利贴照片 {photo_count} 张）。\n\
本步核心产物关注点：{required}。\n\
以下是小组讨论的语音转录与照片识别原文：\n\
「{clean_transcript}」\n\n\
请作为现场引导师输出一份结构清晰的小组讨论总结报告（200-340 字，严格使用以下中文小节标题，不要编造原文未提及的事实）：\n\
### 🎯 核心共识与关键发现\n\
提炼 3–4 条紧扣「{required}」的核心洞察。\n\
### 📝 可直接填入卡片的建议内容\n\
给出 1–2 条可直接写入本步标准模板卡片的具体表述。\n\
### 📸 下一步提醒\n\
用一句话提醒小组补充或核对白板照片（当前已上传 {photo_count} 张）并推进下一步。"
            )
        };
        (AIDT_SYSTEM.to_string(), p)
    };

    if !clean_transcript.is_empty() && !model.trim().is_empty() {
        let max_tokens = if step_index == 3 { 850 } else { 560 };
        if let Ok(reply) = ollama::generate_text(model, port, &sys_prompt, &prompt, None, 0.35, max_tokens).await {
            let trimmed = reply.trim().to_string();
            if !trimmed.is_empty() {
                return (trimmed, true);
            }
        }
    }

    if is_en {
        let photo_hint = if photo_count > 0 {
            format!("Received {photo_count} whiteboard/sticky-note photo(s). Feel free to upload more or confirm this step's artifact.")
        } else {
            "📸 Reminder: Snap and upload a photo of your team whiteboard and sticky notes so the evidence is preserved in your project report.".to_string()
        };
        if clean_transcript.is_empty() {
            return (
                format!(
                    "[{activity_title} Complete] No live speech transcript was captured during this timer round. Type your team's key takeaways below or start another recording.\n\n{photo_hint}"
                ),
                false,
            );
        }
        let snippet: String = clean_transcript.chars().take(180).collect();
        let summary = format!(
            "[{activity_title} Discussion Summary]\n\
• Key discussion notes: {snippet}{}\n\
• Stage focus: Review these notes against \"{required}\", then generate and confirm this step's card.\n\
• {photo_hint}",
            if clean_transcript.chars().count() > 180 { "…" } else { "" }
        );
        return (summary, false);
    }

    let photo_hint = if photo_count > 0 {
        format!("已收到 {photo_count} 张线下白板/便利贴照片，欢迎继续补充或直接确认本步产物。")
    } else {
        "📸 提醒：别忘了拍下小组白板和便利贴上的讨论成果并点击上传，方便后续沉淀到项目报告中。".to_string()
    };

    if clean_transcript.is_empty() {
        return (
            format!(
                "【{activity_title} 计时结束】本次计时未捕获到语音转录内容。你可以直接在下方输入框补充小组讨论要点，或重新开启录音。\n\n{photo_hint}"
            ),
            false,
        );
    }

    let snippet: String = clean_transcript.chars().take(180).collect();
    let summary = format!(
        "【{activity_title} 讨论自动总结】\n\
• 讨论记录要点：{snippet}{}\n\
• 本步聚焦建议：请对照「{required}」核对以上要点，确认无误后即可生成并确认本步卡片。\n\
• {photo_hint}",
        if clean_transcript.chars().count() > 180 { "…" } else { "" }
    );
    (summary, false)
}

pub async fn backfill_fields_from_activity_transcript(
    ws: &mut Value,
    step_index: usize,
    transcript: &str,
    model: &str,
    port: u16,
) -> Vec<String> {
    if step_index >= 6 || transcript.trim().is_empty() {
        return Vec::new();
    }
    let is_en = ws_is_en(ws);
    let req_keys = STEP_REQUIRED[step_index];
    let mut existing = ws
        .pointer(&format!("/steps/{step_index}/fields"))
        .cloned()
        .unwrap_or_else(|| json!({}));
    if let Some(lang) = ws.pointer("/engine/lang").and_then(|v| v.as_str()) {
        if let Some(obj) = existing.as_object_mut() {
            obj.insert("__lang".to_string(), json!(lang));
        }
    }

    let stage_name = if is_en {
        format!("Step 0{} Team Discussion Transcript Extraction", step_index + 1)
    } else {
        format!("第 0{} 步小组讨论转录抽取", step_index + 1)
    };
    let preparation = test_preparation::fields(ws, step_index, transcript);
    let preparing = preparation.is_some();
    let extracted = if let Some(fields) = preparation {
        fields
    } else if !model.trim().is_empty() {
        if let Some((ext, _)) = understand_and_reply_with_llm(
            transcript,
            req_keys,
            &existing,
            &stage_name,
            model,
            port,
        )
        .await
        {
            if ext.is_empty() {
                parse_explicit_fields(transcript, req_keys)
            } else {
                ext
            }
        } else {
            parse_explicit_fields(transcript, req_keys)
        }
    } else {
        parse_explicit_fields(transcript, req_keys)
    };

    let mut newly_filled = Vec::new();
    if let Some(st) = ws.pointer_mut(&format!("/steps/{step_index}")) {
        for (k, v) in extracted {
            let replace_goal = preparing && k == "测试目标";
            if (replace_goal || get_field(st, &k).is_empty()) && !v.trim().is_empty() {
                set_field(st, &k, v.trim());
                newly_filled.push(k);
            }
        }
    }

    // If all required fields for Step 01 or Step 02 (Stage 1) are now present, auto-generate candidates / guide draft!
    let all_present = ws
        .pointer(&format!("/steps/{step_index}"))
        .map(|st| req_keys.iter().all(|k| !get_field(st, k).is_empty()))
        .unwrap_or(false);

    if all_present {
        if step_index == 0 {
            let has_cands = ws
                .pointer("/steps/0/candidates")
                .and_then(|v| v.as_array())
                .map(|a| !a.is_empty())
                .unwrap_or(false);
            if !has_cands {
                let mut fields = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
                if is_en {
                    if let Some(obj) = fields.as_object_mut() {
                        obj.insert("__lang".to_string(), json!("en"));
                    }
                }
                let (cands, _) = generate_step1_candidates(&fields, model, port).await;
                ws["steps"][0]["candidates"] = json!(cands);
            }
        } else if step_index == 1 {
            let ready = ws.pointer("/steps/1/ready").and_then(|v| v.as_bool()).unwrap_or(false);
            let has_draft = ws.pointer("/steps/1/guideDraft").map(|v| !v.is_null()).unwrap_or(false);
            let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if !ready && !has_draft && !topic.is_empty() {
                let interviewee = ws.pointer("/steps/1/fields/访谈对象").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let goal = ws.pointer("/steps/1/fields/想了解什么").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let student_q = ws.pointer("/steps/1/studentQuestion").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let (draft, _) =
                    generate_step2_guide_with_lang(&topic, &interviewee, &goal, &student_q, model, port, is_en, None).await;
                ws["steps"][1]["guideDraft"] = draft;
                ws["steps"][1]["guideVersion"] = json!(1);
            }
        }
    }

    newly_filled
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn report_excerpt_does_not_cut_a_discussion_mid_sentence() {
        let complete = format!("{}。{}", "甲".repeat(107), "下一轮请让参与者再试一次。");
        let log = format!("{complete}{}", "乙".repeat(100));
        assert_eq!(report_excerpt(&log), complete);
        assert_eq!(report_excerpt("Short note"), "Short note");
        assert_eq!(report_excerpt(&format!("Two ideas. {}", "a".repeat(165))), "Two ideas.");
        let unpunctuated = report_excerpt(&"字".repeat(201));
        assert!(unpunctuated.ends_with('…') && unpunctuated.chars().count() <= 160);
    }

    #[tokio::test]
    async fn test_process_step_message_oob_returns_err() {
        let mut ws = json!({ "steps": [] });
        let res = process_step_message(&mut ws, 6, "hello", "", 11434).await;
        assert!(res.is_err());
        let res99 = process_step_message(&mut ws, 99, "hello", "", 11434).await;
        assert!(res99.is_err());
    }

    #[test]
    fn step_one_candidates_remove_only_leading_question_marks() {
        let raw = json!({"candidates": [
            " ？如何找到临时关闭的阅览室？ ",
            " ? ？\n读者看到「满员？」时会向谁确认？",
            "  What helps a reader choose another room?  "
        ]});
        assert_eq!(parse_step1_candidates(&raw).unwrap(), [
            "如何找到临时关闭的阅览室？",
            "读者看到「满员？」时会向谁确认？",
            "What helps a reader choose another room?"
        ]);
    }

    #[test]
    fn step_one_candidates_do_not_count_a_stray_question_mark_as_an_option() {
        assert!(parse_step1_candidates(&json!({"candidates": ["A?", " ？ ? ", "B?"]})).is_none());
        let raw = json!({"candidates": ["?", "A?", "B?", "C?"]});
        assert_eq!(parse_step1_candidates(&raw).unwrap(), ["A?", "B?", "C?"]);
    }

    #[tokio::test]
    async fn combined_team_answer_appears_in_report_roles() {
        for lang in ["zh", "en"] {
            let mut ws = json!({
                "engine": {"lang": lang},
                "members": "Alex, Sam",
                "report": {"facts": {"2.1": "Alex interviews, Sam sketches"}}
            });
            let report = generate_report_with_provenance(&ws, "", 11434, true).await;
            assert!(report.markdown.contains("Alex, Sam"));
            let section = if lang == "zh" { "### 2.2 " } else { "Role allocation:" };
            let roles = report.markdown.split_once(section).unwrap().1;
            assert!(roles.contains("Alex interviews, Sam sketches"));

            ws["report"]["facts"]["2.2"] = json!("Alex moderates");
            let report = generate_report_with_provenance(&ws, "", 11434, true).await;
            let roles = report.markdown.split_once(section).unwrap().1;
            assert!(roles.contains("Alex moderates"));
            assert!(!roles.contains("Sam sketches"));
        }
    }

    #[tokio::test]
    async fn test_generate_project_report_uses_fact_2_2_offline() {
        let ws = json!({
            "title": "校园无障碍导航",
            "teamName": "先锋组",
            "members": "甲、乙",
            "engine": { "lang": "zh" },
            "steps": [
                { "fields": { "目标用户": "视障学生", "具体场景": "教学楼换教室", "遇到的问题": "找不到电梯" } },
                { "fields": { "访谈对象": "视障大二学生", "一句原话": "每次换楼都要问路", "当时情境": "课间十分钟" } },
                { "hmwChoice": "我们如何帮助视障学生在课间快速定位无障碍电梯？", "fields": { "画像名称": "小陈", "核心需求": "独立寻路", "核心阻碍": "标识不清", "期望结果": "5分钟到达" } },
                { "fields": { "一句话点子": "语音震动校园导航手环", "使用过程": "出发前语音输入教室号" } },
                { "fields": { "原型用途": "验证震动提示清晰度", "展示图说明": "手环界面与震动节奏图" } },
                { "fields": { "测试目标": "验证寻路耗时", "现场反馈": "方向提示很直观", "本轮改进": "增大震动差异" } }
            ],
            "report": {
                "facts": {
                    "2.1": "团队成员背景文本_2_1",
                    "2.2": "独特分工说明_2_2"
                }
            }
        });
        let (md, ai) = generate_project_report(&ws, false, "", 11434).await.unwrap();
        assert!(!md.contains("SCAMPER"));
        assert!(!md.contains("白板便利贴聚类"));
        assert!(!md.contains("小组投票选定"));
        assert!(!ai);
        assert!(md.contains("一、项目背景"));
        assert!(md.contains("六、团队反思"));
        assert!(md.contains("独特分工说明_2_2"), "Section 2.2 must render fact 2.2 instead of 2.1");
    }

    fn contains_cjk(text: &str) -> bool {
        text.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c))
    }

    #[tokio::test]
    async fn test_generate_report_with_provenance_en_vs_zh_headings() {
        let mut ws = json!({
            "title": "Accessible Campus Navigation",
            "teamName": "Team Pioneer",
            "members": "Alice, Bob",
            "engine": { "lang": "en" },
            "steps": [
                {
                    "chosen": "How do visually impaired students locate accessible elevators between classes?",
                    "fields": {
                        "目标用户": "Visually impaired college students",
                        "具体场景": "Switching academic buildings during 10-minute breaks",
                        "遇到的问题": "Elevator signage lacks non-visual cues"
                    }
                },
                {
                    "fields": {
                        "访谈对象": "Sophomore student Alex",
                        "一句原话": "I have to ask passersby every single time I switch buildings.",
                        "当时情境": "Crowded morning hallway between lectures"
                    }
                },
                {
                    "hmwChoice": "How might we help visually impaired students independently locate accessible elevators between lectures?",
                    "fields": {
                        "画像名称": "Alex Chen",
                        "核心需求": "Independent wayfinding",
                        "核心阻碍": "No tactile or audio beacons near elevator lobbies",
                        "期望结果": "Reach the next classroom within 5 minutes"
                    }
                },
                {
                    "fields": {
                        "一句话点子": "Haptic BLE campus navigation wristband",
                        "使用过程": "Speak room number -> follow directional pulse cues -> double-pulse arrival confirmation"
                    }
                },
                {
                    "fields": {
                        "原型用途": "Validate directional vibration clarity",
                        "展示图说明": "Wristband form factor and 3-level haptic pattern chart"
                    }
                },
                {
                    "fields": {
                        "测试目标": "Measure turn accuracy in noisy hallways",
                        "现场反馈": "Directional pulses felt intuitive, wanted arrival confirmation",
                        "本轮改进": "Add distinct double-pulse confirmation at the elevator door"
                    }
                }
            ],
            "report": {
                "facts": {
                    "2.2": "Alice led user interviews; Bob built haptic prototype",
                    "4.6": "Piloted across two campus buildings",
                    "5.2": "Reduced average hallway wayfinding time by 40%"
                }
            }
        });

        let en_outcome = generate_report_with_provenance(&ws, "", 11434, false).await;
        assert!(en_outcome.markdown.starts_with("# Student Design Thinking Project Report"));
        for heading in [
            "## 1. Project Background",
            "## 2. User Empathy & Insights",
            "## 3. Problem Definition (HMW)",
            "## 4. Ideation & Concept Selection",
            "## 5. Prototype & Storyboard",
            "## 6. Testing Feedback & Team Reflection",
        ] {
            assert!(
                en_outcome.markdown.contains(heading),
                "Missing expected English chapter heading: {heading}"
            );
        }
        for line in en_outcome.markdown.lines().filter(|l| l.trim_start().starts_with('#')) {
            assert!(!contains_cjk(line), "English report heading must contain zero CJK: {line}");
        }
        assert!(!contains_cjk(&en_outcome.markdown), "English report fallback with English inputs must contain zero CJK");

        // Switching the same workshop back to default "zh" preserves exact Chinese headings
        ws["engine"]["lang"] = json!("zh");
        let zh_outcome = generate_report_with_provenance(&ws, "", 11434, true).await;
        assert!(zh_outcome.markdown.starts_with("# 学生设计思维项目报告"));
        assert!(zh_outcome.markdown.contains("## 一、项目背景"));
        assert!(zh_outcome.markdown.contains("## 六、团队反思"));
    }

    #[tokio::test]
    async fn test_process_step_message_en_returns_english_guidance_and_persists_canonical_keys() {
        let mut ws = json!({
            "engine": { "lang": "en" },
            "steps": [
                { "confirmed": false, "fields": {}, "notes": [], "candidates": null, "chosen": null },
                { "confirmed": false, "ready": false, "fields": {}, "notes": [] },
                { "confirmed": false, "fields": {}, "notes": [] },
                { "confirmed": false, "fields": {}, "notes": [], "ideas": { "phase": "start", "sketches": [], "variants": [] } },
                { "confirmed": false, "fields": {}, "notes": [] },
                { "confirmed": false, "ready": false, "fields": {}, "notes": [] }
            ]
        });

        // 1. Partial input in English -> English missing-field facilitator hint + canonical Chinese key persisted!
        let partial = process_step_message(
            &mut ws,
            0,
            "Target User: Visually impaired college students",
            "",
            11434,
        )
        .await
        .expect("step 0 partial message must succeed");
        let reply1 = partial["reply"].as_str().unwrap_or("");
        assert!(reply1.contains("Specific Context"), "expected English missing-field label in reply: {reply1}");
        assert!(reply1.contains("Core Problem"), "expected English missing-field label in reply: {reply1}");
        assert!(!contains_cjk(reply1), "English facilitator reply must contain zero CJK: {reply1}");
        assert_eq!(
            ws["steps"][0]["fields"]["目标用户"].as_str(),
            Some("Visually impaired college students"),
            "st.fields must preserve canonical Chinese keys"
        );

        // 2. Remaining fields in English -> English completion guidance + English candidate propositions
        let complete = process_step_message(
            &mut ws,
            0,
            "Specific Context: Switching buildings between lectures; Core Problem: Elevator signs lack non-visual cues",
            "",
            11434,
        )
        .await
        .expect("step 0 completion message must succeed");
        let reply2 = complete["reply"].as_str().unwrap_or("");
        assert!(reply2.contains("candidate research propositions") || reply2.contains("research angles"));
        assert!(!contains_cjk(reply2), "English facilitator completion reply must contain zero CJK: {reply2}");
        let cands = ws["steps"][0]["candidates"].as_array().expect("candidates generated");
        assert_eq!(cands.len(), 3);
        for c in cands {
            assert!(!contains_cjk(c.as_str().unwrap_or("")), "English candidate must contain zero CJK: {c}");
        }
    }
}
