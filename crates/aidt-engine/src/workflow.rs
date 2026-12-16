use crate::ollama;
use chrono::Utc;
use serde_json::{json, Map, Value};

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

pub fn system_prompt_for_lang(lang: &str) -> String {
    if lang.eq_ignore_ascii_case("en") {
        format!(
            "{AIDT_SYSTEM}\nIMPORTANT: The user's interface language is English. Always write the `reply` and conversational guidance in warm, concise, natural English (2-4 sentences). Keep all JSON schema property names exact."
        )
    } else {
        AIDT_SYSTEM.to_string()
    }
}

pub fn scamper_base_prompt(method: &str) -> &'static str {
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

fn parse_explicit_fields(value: &str, allowed: &[&str]) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in value.split(|c| c == '\n' || c == '。' || c == '；' || c == ';' || c == '，' || c == ',') {
        let stmt = line.trim().trim_start_matches('-').trim_start_matches('•').trim();
        for &label in allowed {
            if let Some(rem) = stmt.strip_prefix(label) {
                let rem = rem.trim();
                let (explicit, rest) = if let Some(r) = rem.strip_prefix('：').or_else(|| rem.strip_prefix(':')) {
                    (true, r)
                } else if let Some(r) = rem.strip_prefix('为') {
                    (true, r)
                } else if rem.starts_with('是') && !rem.starts_with("是什么") {
                    (true, &rem['是'.len_utf8()..])
                } else {
                    (false, rem)
                };
                let detail = rest.trim().trim_end_matches(|c| c == '。' || c == '！').trim();
                if !explicit
                    && (detail.starts_with('吗')
                        || detail.starts_with('呢')
                        || detail.starts_with('？')
                        || detail.starts_with('?')
                        || detail.starts_with("怎么")
                        || detail.starts_with("如何")
                        || detail.starts_with("是什么")
                        || detail.ends_with('？')
                        || detail.ends_with('?'))
                {
                    continue;
                }
                if !detail.is_empty()
                    && !matches!(detail, "无" | "不知道" | "待补" | "待补充" | "暂无" | "未提供")
                {
                    out.push((label.to_string(), detail.to_string()));
                }
                break;
            }
        }
    }
    out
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
    let is_en = existing.get("__lang").and_then(|v| v.as_str()) == Some("en");
    let reply_lang_rule = if is_en {
        "Respond in warm, concise, natural English (2-3 sentences)"
    } else {
        "以亲切专业的「现场引导师」口吻用 2–3 句自然中文回应学生"
    };
    let prompt = format!(
        "当前环节：{step_name}。\n\
已有收集字段：{existing}\n\
本步所有目标字段：{}\n\
学生刚刚说：「{value}」\n\n\
请一次性完成两件事并以严格 JSON 返回：\n\
1. `fields`：智能理解学生发言（支持口语化、英文或中文、多字段合并在一句话、以及同义语义归纳——例如从“洞察/痛点/缺乏/希望/目标/想达成/反馈/建议”中自动提炼出对应的`核心需求`、`核心阻碍`、`期望结果`、`原型用途`、`展示图说明`、`测试目标`、`现场反馈`、`本轮改进`等，不要因为学生没写字面字段名就留空！若学生请求“帮我提炼/整理/确认”，请结合已有字段与发言把缺失字段提炼完整；纯提问或完全无关的字段填 \"\"）。\n\
2. `reply`：{reply_lang_rule}——先简短肯定并复述你理解到的核心内容，再仅围绕「本步目标字段」引导下一步动作；严禁提前提及或要求填写其他步骤的字段。",
        all_keys.join("、")
    );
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
                if !v.is_empty() && !matches!(v, "无" | "未知" | "未提及" | "待补" | "待补充" | "暂无" | "空") {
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

pub async fn generate_step1_candidates(fields: &Value, model: &str, port: u16) -> (Vec<String>, bool) {
    generate_step1_candidates_with_context(fields, "", model, port).await
}

pub async fn generate_step1_candidates_with_context(
    fields: &Value,
    extra_context: &str,
    model: &str,
    port: u16,
) -> (Vec<String>, bool) {
    let who = fields.get("目标用户").and_then(|v| v.as_str()).unwrap_or("");
    let scene = fields.get("具体场景").and_then(|v| v.as_str()).unwrap_or("");
    let prob = fields.get("遇到的问题").and_then(|v| v.as_str()).unwrap_or("");
    let fallback = vec![
        format!("{who}在{scene}时，如何应对「{prob}」？"),
        format!("在{scene}中，{who}需要哪些信息来判断如何处理「{prob}」？"),
        format!("当「{prob}」发生时，{who}如何协调各方并决定先处理什么？"),
    ];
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
    let extra_block = if extra_context.trim().is_empty() {
        String::new()
    } else {
        format!("\n- 用户补充的最新想法与对话上下文（请务必充分吸收并迭代出更精准的 3 个全新角度）：\n{}", extra_context.trim())
    };
    let prompt = format!(
        "请根据以下小组讨论材料，从三个不同的设计研究角度，生成 3 个简洁、可实地研究的设计思维候选命题（每个 18-45 字，以问号结尾）：\n- 目标用户：{who}\n- 具体场景：{scene}\n- 遇到的问题：{prob}{extra_block}"
    );
    if let Ok(res) = ollama::generate_json(model, port, AIDT_SYSTEM, &prompt, schema, 0.5, 450).await {
        let list: Vec<String> = res
            .get("candidates")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                    .filter(|s| !s.is_empty())
                    .take(3)
                    .collect()
            })
            .unwrap_or_default();
        if list.len() == 3 {
            return (list, true);
        }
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
    let prefix = if student_q.is_empty() {
        String::new()
    } else {
        format!("{student_q}\n")
    };
    let fallback = json!({
        "主要问题": format!(
            "{prefix}请回忆一次与「{}」相关的实际经历，当时发生了什么？\n关于「{goal}」，你当时依据什么做出判断并采取行动？\n整个过程中最让你犹豫或费力的环节是什么？",
            if topic.is_empty() { "本轮命题" } else { topic }
        ),
        "扩展问题": "有哪些特殊情况会让你改变原来的做法？\n当时还有哪些人参与？如果信息不够，你会向谁确认？\n如果回看那次经历，你最希望提前知道什么信息？"
    });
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
    let is_en = {
        let sample = format!("{topic} {interviewee} {goal}");
        let ascii_letters = sample.chars().filter(|c| c.is_ascii_alphabetic()).count();
        let cjk = sample.chars().filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c)).count();
        ascii_letters >= 12 && ascii_letters > cjk * 2
    };
    let (sys, prompt) = if is_en {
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
    (fallback, false)
}

pub async fn extract_interview_quotes(
    transcript: &str,
    topic: &str,
    interviewee: &str,
    model: &str,
    port: u16,
) -> (Vec<String>, bool) {
    let fallback = || -> Vec<String> {
        let segs: Vec<String> = transcript
            .split(|c| matches!(c, '。' | '！' | '？' | '!' | '?' | ';' | '；' | '\n'))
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
    let prompt = format!(
        "请从以下真实访谈记录中提炼 3 到 5 句最具代表性的受访者原话（严格忠实于原文，不要编造未说过的句子）：\n- 本轮命题：{topic}\n- 受访对象：{interviewee}\n- 访谈记录：{transcript}"
    );
    if let Ok(res) = ollama::generate_json(model, port, AIDT_SYSTEM, &prompt, schema, 0.2, 500).await {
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

fn seg_pieces(text: &str) -> Vec<String> {
    text.split(|c| matches!(c, '，' | '。' | '；' | ';' | ',' | '、' | '\n' | '！' | '？' | '：' | ':' | '（' | '）' | '(' | ')' | '「' | '」'))
        .map(|s| s.trim().to_string())
        .filter(|s| s.chars().count() >= 4)
        .map(|s| clip_chars(&s, 16))
        .collect()
}

fn fill_section(
    primary: Vec<String>,
    fallback_items: Vec<String>,
    pool: &[&str],
    seen: &mut std::collections::HashSet<String>,
) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let all = primary
        .into_iter()
        .chain(fallback_items.into_iter())
        .chain(pool.iter().map(|s| s.to_string()));
    for item in all {
        let it = item.trim().to_string();
        let n = it.chars().count();
        if !(4..=18).contains(&n) || seen.contains(&it) {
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
        if !r.is_empty() { r } else { s3.get("目标用户").or_else(|| s1.get("目标用户")).and_then(|v| v.as_str()).unwrap_or("典型用户").to_string() }
    };
    let summary = pget("summary");
    let need = {
        let n = pget("coreNeed");
        if !n.is_empty() { n } else { s3.get("核心需求").and_then(|v| v.as_str()).unwrap_or("高效完成关键任务").to_string() }
    };
    let scene = {
        let n = pget("scene");
        if !n.is_empty() { n } else { s3.get("具体场景").or_else(|| s1.get("具体场景")).and_then(|v| v.as_str()).unwrap_or("日常使用场景").to_string() }
    };
    let barrier = {
        let n = pget("barrier");
        if !n.is_empty() { n } else { s1.get("遇到的问题").and_then(|v| v.as_str()).unwrap_or("关键环节不顺畅").to_string() }
    };
    let outcome = {
        let n = pget("outcome");
        if !n.is_empty() { n } else { s3.get("期望结果").and_then(|v| v.as_str()).unwrap_or("轻松安心地完成目标").to_string() }
    };

    let gender_guess = {
        let g = pget("gender");
        if g.contains('女') { "女".to_string() } else if g.contains('男') { "男".to_string() } else {
            let probe = format!("{person_name}{role}{summary}");
            infer_gender(&probe).to_string()
        }
    };
    let age_guess = {
        let a = pget("age");
        parse_age(&a).or_else(|| parse_age(&role)).map(|n| format!("{n}岁")).unwrap_or_default()
    };

    // ---------- Deterministic, persona-grounded fallback (never generic / never garbled!) ----------
    let fb_pool_desc = ["生活节奏较为规律", "习惯凭经验办事", "对新工具持谨慎态度", "重视被尊重与被理解", "乐于接受身边人的建议", "遇事偏好当面沟通"];
    let fb_pool_goal = ["希望少走弯路省时间", "需要清晰可靠的指引", "想要更轻松地完成任务", "期待结果可追踪可确认", "希望减少对他人的依赖", "要求过程简单不折腾"];
    let fb_pool_beh = ["先观察再决定是否尝试", "习惯向熟人请教确认", "偏好直观易懂的界面", "常用固定的老办法", "遇到问题先自己摸索", "重要事情反复核对"];
    let fb_pool_pain = ["步骤繁琐容易出错", "信息不清楚不敢操作", "遇到问题求助无门", "耗费大量时间精力", "担心操作失误有后果", "缺乏及时的反馈提示"];
    let fb_pool_motiv = ["想把事情稳妥办好", "不愿给他人添麻烦", "追求安心与确定感", "希望获得尊重与认可", "想节省时间精力", "渴望掌控感与自主性"];
    let fb_pool_factor = ["家人朋友的态度与帮助", "现有工具与设备条件", "所处环境与时间限制", "信息获取渠道是否畅通", "相关制度与流程要求", "过往使用经历与口碑"];

    let mut fb_seen = std::collections::HashSet::new();
    let fb_desc = fill_section(
        {
            let mut v = vec![clip_chars(&role, 16)];
            v.extend(seg_pieces(&summary));
            v
        },
        vec![],
        &fb_pool_desc,
        &mut fb_seen,
    );
    let fb_goal = fill_section(
        {
            let mut v = seg_pieces(&need);
            v.extend(seg_pieces(&outcome));
            v
        },
        vec![],
        &fb_pool_goal,
        &mut fb_seen,
    );
    let fb_beh = fill_section(seg_pieces(&scene), vec![], &fb_pool_beh, &mut fb_seen);
    let fb_pain = fill_section(seg_pieces(&barrier), vec![], &fb_pool_pain, &mut fb_seen);
    let fb_motiv = fill_section(seg_pieces(&outcome), vec![], &fb_pool_motiv, &mut fb_seen);
    let fb_factor = fill_section(vec![], vec![], &fb_pool_factor, &mut fb_seen);

    let fallback = json!({
        "姓名": person_name,
        "性别": if gender_guess.is_empty() { "待补充".to_string() } else { gender_guess.clone() },
        "年龄": if age_guess.is_empty() { "待补充".to_string() } else { age_guess.clone() },
        "职位": clip_chars(&role, 18),
        "行业": "与项目主题相关的行业",
        "区域": "待补充",
        "教育水平": "待访谈补充",
        "家庭情况": "待访谈补充",
        "收入水平": "待访谈补充",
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
                let label = if who_i.is_empty() { format!("受访者{}", i + 1) } else { who_i.to_string() };
                all_quotes.push(format!("【{label}】原话：「{q}」；观察：{}", if beh.is_empty() { ctx } else { beh }));
            }
        }
    }
    let quotes_summary = if all_quotes.is_empty() {
        s2.get("一句原话").and_then(|v| v.as_str()).unwrap_or("（暂无访谈原话）").to_string()
    } else {
        all_quotes.join("\n")
    };
    let prompt = format!(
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
    );
    if let Ok(res) = ollama::generate_json(model, port, AIDT_SYSTEM, &prompt, schema, 0.35, 1400).await {
        let text_of = |k: &str| -> String { res.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string() };
        let fb_text = |k: &str| -> String { fallback.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string() };

        let name_out = {
            let (n, _) = split_persona_name(&text_of("姓名"));
            if n.chars().count() >= 1 && n.chars().count() <= 8 { n } else { person_name.clone() }
        };
        let gender_out = {
            let g = text_of("性别");
            if g.contains('女') { "女".to_string() } else if g.contains('男') { "男".to_string() } else if !gender_guess.is_empty() { gender_guess.clone() } else { fb_text("性别") }
        };
        let age_out = {
            let a = text_of("年龄");
            parse_age(&a).map(|n| format!("{n}岁")).unwrap_or_else(|| fb_text("年龄"))
        };
        let job_out = {
            let j = text_of("职位");
            if j.is_empty() || j == name_out || j.chars().count() > 20 { fb_text("职位") } else { j }
        };
        let industry_out = {
            let i = text_of("行业");
            if i.is_empty() || i == name_out || i == job_out || i.chars().count() > 20 { fb_text("行业") } else { i }
        };
        let region_out = {
            let r = text_of("区域");
            if r.is_empty() || r == name_out || r == job_out || r.chars().count() > 14 { fb_text("区域") } else { r }
        };
        let pick = |k: &str| -> String {
            let v = text_of(k);
            if v.is_empty() || v.chars().count() > 40 { fb_text(k) } else { v }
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
            fill_section(primary, fb_items, &[], &mut seen)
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
    let who = fields.get("目标用户").and_then(|v| v.as_str()).unwrap_or("目标用户");
    let scene = fields.get("具体场景").and_then(|v| v.as_str()).unwrap_or("关键场景");
    let barrier = fields.get("核心阻碍").and_then(|v| v.as_str()).unwrap_or("核心阻碍");
    let result = fields.get("期望结果").and_then(|v| v.as_str()).unwrap_or("期望结果");
    let is_en = {
        let ascii = original.chars().filter(|c| c.is_ascii_alphabetic()).count();
        let cjk = original.chars().filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c)).count();
        ascii >= 8 && ascii > cjk * 2
    };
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
    let base = scamper_base_prompt(method);
    if model.trim().is_empty() || seed.is_empty() {
        return (format!("{method}：{base}"), false);
    }
    let prompt = format!(
        "本轮 HMW：{hmw}\n当前改造起点点子：「{seed}」\n所选 SCAMPER 维度：{method}（思路：{base}）\n请针对这个点子只提出 1 个具体、有启发性的追问（30-60 字）。"
    );
    if let Ok(text) = ollama::generate_text(model, port, AIDT_SYSTEM, &prompt, None, 0.5, 160).await {
        if !text.is_empty() {
            return (text, true);
        }
    }
    (format!("{method}：{base}"), false)
}

pub async fn generate_storyboard_panels(ws: &Value, model: &str, port: u16) -> (Vec<Value>, bool) {
    let s1 = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
    let s4 = ws.pointer("/steps/3/fields").cloned().unwrap_or_else(|| json!({}));
    let s5 = ws.pointer("/steps/4/fields").cloned().unwrap_or_else(|| json!({}));
    let fallback = vec![
        json!({ "title": "01 · 场景开启", "desc": "日常任务即将开始" }),
        json!({ "title": "02 · 发现变化", "desc": "关键条件突然收紧" }),
        json!({ "title": "03 · 陷入两难", "desc": "原有方式难以确认" }),
        json!({ "title": "04 · 打开方案", "desc": "启用入选创新点子" }),
        json!({ "title": "05 · 核对关键项", "desc": "区分优先与可调项" }),
        json!({ "title": "06 · 找到可行窗口", "desc": "比对备选与影响" }),
        json!({ "title": "07 · 双方共同确认", "desc": "明确确认人与记录" }),
        json!({ "title": "08 · 按新计划执行", "desc": "任务顺利推进" }),
        json!({ "title": "09 · 完成并复盘", "desc": "结果留痕便于验证" }),
    ];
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
    let prompt = format!(
        "请为设计思维原型撰写九宫格故事板分镜（共 9 格，每格 title 不超 12 字、desc 不超 14 字）：\n- 场景：{}\n- 入选点子：{}\n- 原型用途：{}\n- 展示图说明：{}",
        s1.get("具体场景").and_then(|v| v.as_str()).unwrap_or(""),
        s4.get("一句话点子").and_then(|v| v.as_str()).unwrap_or(""),
        s5.get("原型用途").and_then(|v| v.as_str()).unwrap_or(""),
        s5.get("展示图说明").and_then(|v| v.as_str()).unwrap_or("")
    );
    if let Ok(res) = ollama::generate_json(model, port, AIDT_SYSTEM, &prompt, schema, 0.35, 700).await {
        if let Some(arr) = res.get("panels").and_then(|v| v.as_array()) {
            if arr.len() >= 9 {
                return (arr.iter().take(9).cloned().collect(), true);
            }
        }
    }
    (fallback, false)
}

pub async fn generate_feedback_synthesis(ws: &Value, model: &str, port: u16) -> (Value, bool) {
    let s6 = ws.pointer("/steps/5/fields").cloned().unwrap_or_else(|| json!({}));
    let fb = s6.get("现场反馈").and_then(|v| v.as_str()).unwrap_or("");
    let imp = s6.get("本轮改进").and_then(|v| v.as_str()).unwrap_or("");
    let fallback = json!({
        "positive": format!("现场记录：{}", if fb.is_empty() { "用户认可核心流程方向" } else { fb }),
        "negative": "待核对：部分状态或操作提示仍易混淆",
        "question": "待追问：确认权限与边界条件是否清晰？",
        "newIdea": if imp.is_empty() { "备选：前置展示关键约束".to_string() } else { format!("改进方向：{imp}") }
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
    let prompt = format!("请将现场反馈整理进四格反馈表（严禁编造）：\n- 现场反馈：{fb}\n- 本轮改进：{imp}");
    if let Ok(res) = ollama::generate_json(model, port, AIDT_SYSTEM, &prompt, schema, 0.25, 450).await {
        if res.get("positive").and_then(|v| v.as_str()).is_some() {
            return (res, true);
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
    if !is_unlocked(ws, step_index) {
        return Err(format!("请先完成并确认第 0{step_index} 步，再进入当前步骤。"));
    }
    let value = raw_value.trim();
    if value.is_empty() {
        return Err("请输入内容后再发送。".to_string());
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
        let st = ws.pointer_mut("/steps/3").ok_or("步骤不存在")?;
        let mut phase = st.pointer("/ideas/phase").and_then(|v| v.as_str()).unwrap_or("start").to_string();
        if phase == "start" {
            st["ideas"]["phase"] = json!("sketch");
            phase = "sketch".to_string();
        }
        let field = match phase.as_str() {
            "sketch" => "速写点子",
            "scamper" => "改造点子",
            "usage" => "使用过程",
            "test" => "最想验证什么",
            _ => return Ok(json!({ "reply": "请先在下方卡片中点击选择方案或投票操作。", "aiPowered": false })),
        };
        let detail = value
            .strip_prefix(&format!("{field}："))
            .or_else(|| value.strip_prefix(&format!("{field}:")))
            .unwrap_or(value)
            .trim();
        if detail.is_empty() {
            return Err("请输入具体内容。".to_string());
        }
        let fallback_reply = match phase.as_str() {
            "sketch" => {
                if let Some(arr) = st.pointer_mut("/ideas/sketches").and_then(|v| v.as_array_mut()) {
                    arr.push(json!(detail));
                }
                "已记录这一项速写点子。可继续分享其他速写，或选一个作为 SCAMPER 改造起点。".to_string()
            }
            "scamper" => {
                let method = st.pointer("/ideas/method").and_then(|v| v.as_str()).unwrap_or("S · 替换").to_string();
                if let Some(arr) = st.pointer_mut("/ideas/variants").and_then(|v| v.as_array_mut()) {
                    arr.push(json!({ "method": method, "detail": detail }));
                }
                format!("已记录「{method}」的改造变体。可换一个 SCAMPER 维度继续深化，或点击进入小组投票。")
            }
            "usage" => {
                set_field(st, "使用过程", detail);
                st["ideas"]["phase"] = json!("test");
                "已记录用户怎么一步步使用这个方案。最后请再补充「最想验证什么」（例如：最想让真实用户试用并确认哪件事有没有用）。".to_string()
            }
            _ => {
                set_field(st, "最想验证什么", detail);
                st["ideas"]["phase"] = json!("ready");
                st["canConfirm"] = json!(true);
                "资料齐备。确认后，右侧会输出点子描述单（4-1），并解锁第 05 步「制作原型」。".to_string()
            }
        };
        let mut reply = fallback_reply.clone();
        let mut ai = false;
        // When transitioning to 'ready' (after 'test'), return the crisp confirmation prompt directly
        if phase != "test" && !model.trim().is_empty() {
            let prompt = format!(
                "当前环节：第 04 步 创意发散（阶段：{field}）。\n学生刚刚提交：「{detail}」\n系统状态提示：{fallback_reply}\n请用 2 句亲切、敏锐的中文回应并点评这个点子的亮点，同时自然衔接下一步操作。"
            );
            if let Ok(gen) = ollama::generate_text(model, port, AIDT_SYSTEM, &prompt, None, 0.35, 160).await {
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
            // Support both "修改命题 1/2/3：..." and "自拟命题：..."
            let mut modified_idx: Option<(usize, String)> = None;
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
                if modified_idx.is_some() {
                    break;
                }
            }
            if let Some((ci, new_topic)) = modified_idx {
                let st = ws.pointer_mut("/steps/0").unwrap();
                if let Some(arr) = st.get_mut("candidates").and_then(|v| v.as_array_mut()) {
                    if ci < arr.len() {
                        arr[ci] = json!(new_topic);
                        let reply = format!("已更新候选命题 {}。请比较后点击下方按钮选定本轮命题。", ci + 1);
                        push_note(st, value, &reply, false);
                        return Ok(json!({ "reply": reply, "aiPowered": false }));
                    }
                }
            }
            if let Some(rest) = value.strip_prefix("自拟命题：").or_else(|| value.strip_prefix("自拟命题:")) {
                let custom = rest.trim();
                if !custom.is_empty() {
                    let st = ws.pointer_mut("/steps/0").unwrap();
                    if let Some(arr) = st.get_mut("candidates").and_then(|v| v.as_array_mut()) {
                        if arr.len() >= 4 {
                            arr[3] = json!(custom);
                        } else {
                            arr.push(json!(custom));
                        }
                        let reply = "已更新候选命题。请点击下方按钮选定要确认的本轮命题。";
                        push_note(st, value, reply, false);
                        return Ok(json!({ "reply": reply, "aiPowered": false }));
                    }
                }
            }
        }
        if step_index == 1 {
            let ready = ws.pointer("/steps/1/ready").and_then(|v| v.as_bool()).unwrap_or(false);
            if !ready {
                if let Some(rest) = value.strip_prefix("学生拟题：").or_else(|| value.strip_prefix("学生拟题:")) {
                    let q = rest.trim();
                    if !q.is_empty() {
                        let st = ws.pointer_mut("/steps/1").unwrap();
                        st["studentQuestion"] = json!(q);
                        let reply = "已记录学生拟题，将随主要问题一起核对。";
                        push_note(st, value, reply, false);
                        return Ok(json!({ "reply": reply, "aiPowered": false }));
                    }
                }
            }
        }
        if step_index == 2 {
            let persona_chosen = ws.pointer("/steps/2/personaChosen").and_then(|v| v.as_str()).is_some();
            if persona_chosen {
                let explicit_hmw = value
                    .strip_prefix("HMW 原稿：")
                    .or_else(|| value.strip_prefix("HMW 原稿:"))
                    .or_else(|| value.strip_prefix("HMW原稿："))
                    .or_else(|| value.strip_prefix("HMW原稿:"))
                    .map(str::trim);
                let lower_v = value.to_lowercase();
                let looks_like_natural_hmw = !matches!(value, "确认" | "生成" | "确认生成产物")
                    && (value.contains("如何")
                        || value.contains("怎样")
                        || value.contains("怎么")
                        || lower_v.contains("hmw")
                        || lower_v.contains("how might we")
                        || lower_v.contains("how can we")
                        || lower_v.contains("how could we")
                        || lower_v.contains("how do we"));
                let hmw_candidate = explicit_hmw.or(if looks_like_natural_hmw { Some(value) } else { None });
                if let Some(orig) = hmw_candidate.filter(|s| !s.is_empty()) {
                    let fields = ws.pointer("/steps/2/fields").cloned().unwrap_or_else(|| json!({}));
                    let (rewrites, ai) = generate_hmw_rewrites(&fields, orig, model, port).await;
                    let st = ws.pointer_mut("/steps/2").unwrap();
                    st["hmwOriginal"] = json!(orig);
                    st["hmwChoice"] = Value::Null;
                    st["hmwRewrites"] = json!(rewrites);
                    let reply = if ai {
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
        if step_index == 5 {
            let has_goal = !ws.pointer("/steps/5/fields/测试目标").and_then(|v| v.as_str()).unwrap_or("").is_empty();
            let ready = ws.pointer("/steps/5/ready").and_then(|v| v.as_bool()).unwrap_or(false);
            if has_goal && !ready {
                // If user already starts sharing feedback/improvements directly, smoothly auto-ready Step 06 instead of dead-ending!
                let lv = value.to_lowercase();
                if value.contains("反馈")
                    || value.contains("改进")
                    || value.contains("觉得")
                    || value.contains("测试者")
                    || value.contains("用户说")
                    || lv.contains("feedback")
                    || lv.contains("improv")
                    || lv.contains("iteration")
                    || lv.contains("user")
                {
                    ws["steps"][5]["ready"] = json!(true);
                }
            }
        }
    }

    // Step 02 guide revision or post-interview discovery fields
    if step_index == 1 {
        let ready = ws.pointer("/steps/1/ready").and_then(|v| v.as_bool()).unwrap_or(false);
        let has_draft = ws.pointer("/steps/1/guideDraft").map(|v| !v.is_null()).unwrap_or(false);
        if has_draft && !ready {
            if let Some((target, rest)) = value
                .strip_prefix("修改主要问题：")
                .or_else(|| value.strip_prefix("修改主要问题:"))
                .map(|r| ("主要问题", r))
                .or_else(|| {
                    value
                        .strip_prefix("修改扩展问题：")
                        .or_else(|| value.strip_prefix("修改扩展问题:"))
                        .map(|r| ("扩展问题", r))
                })
            {
                let st = ws.pointer_mut("/steps/1").unwrap();
                st["guideDraft"][target] = json!(rest.trim());
                let ver = st.get("guideVersion").and_then(|v| v.as_i64()).unwrap_or(1) + 1;
                st["guideVersion"] = json!(ver);
                let reply = format!("已更新{target}（V{ver}）。请核对两栏问题，满意后点击「确认访谈提纲」。");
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
                let prompt = format!(
                    "当前是第 02 步访谈提纲修订。\n当前主要问题：\n{cur_main}\n\n当前扩展问题：\n{cur_ext}\n\n学生刚刚提出修订意见：「{value}」\n请根据学生意见智能修订「主要问题」或「扩展问题」（每行一条问题，未要求改动的一栏保持原样），并用 1-2 句友好中文回复说明改动点。"
                );
                if let Ok(parsed) = ollama::generate_json(model, port, AIDT_SYSTEM, &prompt, schema, 0.25, 600).await {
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
                        let reply = if !rep.is_empty() {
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
            let reply = "请指出要修改哪栏并提供新问题（如「修改扩展问题：……」），或直接点击「确认访谈提纲」。";
            let st = ws.pointer_mut("/steps/1").unwrap();
            push_note(st, value, reply, false);
            return Ok(json!({ "reply": reply, "aiPowered": false }));
        }
        if ready {
            let disc_keys = ["一句原话", "当时情境"];
            let existing = ws.pointer("/steps/1/fields").cloned().unwrap_or_else(|| json!({}));
            let mut ai = false;
            let mut llm_reply = String::new();
            let extracted = if !model.trim().is_empty() && !matches!(value, "确认" | "生成" | "确认生成产物") {
                if let Some((ext, rep)) =
                    understand_and_reply_with_llm(value, &disc_keys, &existing, "02 共情用户 · 人物发现卡", model, port)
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
                } else {
                    format!("请继续提交「{next_m}：具体内容」。")
                }
            } else if changed {
                st["confirmed"] = json!(false);
                st["canConfirm"] = json!(true);
                if !llm_reply.is_empty() {
                    format!("{llm_reply}\n\n✓ 访谈原话与情境已齐备，右侧已生成人物发现卡（2-2），核对后请确认本步。")
                } else {
                    "访谈原话与情境已齐备（还可上传现场照片）。右侧已生成人物发现卡（2-2），核对后请确认本步。".to_string()
                }
            } else {
                st["canConfirm"] = json!(true);
                if !llm_reply.is_empty() {
                    llm_reply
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
    let step_titles = [
        "第 01 步 · 理解与提出问题",
        "第 02 步 · 共情用户",
        "第 03 步 · 综合与定义",
        "第 04 步 · 创意发散",
        "第 05 步 · 制作原型",
        "第 06 步 · 测试与迭代",
    ];
    if step_index >= 6 {
        return Err("无效的步骤编号".to_string());
    }
    let step_label = step_titles.get(step_index).copied().unwrap_or("设计思维工作坊");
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
    let mut extracted = if !model.trim().is_empty() && !matches!(value, "确认" | "生成" | "确认生成产物") {
        if let Some((mut ext, rep)) =
            understand_and_reply_with_llm(value, req_keys, &existing, step_label, model, port).await
        {
            ai = true;
            llm_reply = rep;
            // Always merge any explicit "字段名：..." values the local 4B model may have skipped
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
    let _ = &mut extracted;

    let changed = !extracted.is_empty();
    {
        let st = ws.pointer_mut(&format!("/steps/{step_index}")).unwrap();
        for (k, v) in extracted {
            set_field(st, &k, &v);
        }
    }

    let missing: Vec<&str> = {
        let st = ws.pointer(&format!("/steps/{step_index}")).unwrap();
        req_keys.iter().copied().filter(|k| get_field(st, k).is_empty()).collect()
    };

    let reply = if step_index == 0 {
        if !missing.is_empty() {
            if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n（还需补充：{}）", missing.join("、"))
            } else {
                format!("还需要补充：{}。请先告诉我「{}」。", missing.join("、"), missing[0])
            }
        } else {
            let fields = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
            let (cands, gen_ai) = generate_step1_candidates(&fields, model, port).await;
            ai = ai || gen_ai;
            let st = ws.pointer_mut("/steps/0").unwrap();
            st["candidates"] = json!(cands);
            if !llm_reply.is_empty() {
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
            "请先返回总览进入第 01 步，选择并确认本轮命题。".to_string()
        } else if !missing.is_empty() {
            if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n（还需补充：{}）", missing.join("、"))
            } else {
                format!("还需要补充：{}。例如「{}：具体内容」。", missing.join("、"), missing[0])
            }
        } else {
            let interviewee = ws.pointer("/steps/1/fields/访谈对象").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let goal = ws.pointer("/steps/1/fields/想了解什么").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let student_q = ws.pointer("/steps/1/studentQuestion").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let (draft, gen_ai) = generate_step2_guide(&topic, &interviewee, &goal, &student_q, model, port).await;
            ai = ai || gen_ai;
            let st = ws.pointer_mut("/steps/1").unwrap();
            st["guideDraft"] = draft;
            st["guideVersion"] = json!(1);
            if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 已为「{interviewee}」拟好两栏访谈提纲草稿，核对满意后点击「确认访谈提纲」。")
            } else {
                format!("已为「{interviewee}」拟好两栏访谈提纲草稿。核对满意后点击「确认访谈提纲」。")
            }
        }
    } else if !missing.is_empty() {
        if !llm_reply.is_empty() {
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
            if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 已汇总现场反馈并整理四格表与迭代记录卡，核对后请点击「确认本步成果」。")
            } else {
                "已汇总现场反馈并整理四格表与迭代记录卡。核对无误后请点击「确认本步成果」，解锁第 07 步生成项目报告。".to_string()
            }
        } else if step_index == 2 {
            if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 核心字段已齐备，请先选择用户画像侧重点，再发送「HMW 原稿：……」。")
            } else {
                "核心字段已齐备。请先选择用户画像侧重点，再发送「HMW 原稿：……」。".to_string()
            }
        } else if step_index == 4 {
            if !llm_reply.is_empty() {
                format!("{llm_reply}\n\n✓ 原型用途与展示图说明已齐备，请在下方选择原型类型，或点击用本地 SD 1.5 + LCM 生成原型主图。")
            } else {
                "原型用途与展示图说明已齐备。请在下方选择原型类型，或点击用本地 SD 1.5 + LCM 生成原型主图。".to_string()
            }
        } else if !llm_reply.is_empty() {
            llm_reply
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

pub async fn generate_report_with_provenance(ws: &Value, model: &str, port: u16, fast_mode: bool) -> crate::report_provenance::ReportGenerationOutcome {
    use crate::report_provenance::{
        sanitize_fallback_reason, validate_llm_report_markdown, ReportGenerationOutcome,
        REPORT_SOURCE_LOCAL_LLM, REPORT_SOURCE_TEMPLATE_FALLBACK, REPORT_SOURCE_TEMPLATE_FAST,
    };
    let get = |step: usize, key: &str| ws.pointer(&format!("/steps/{step}/fields/{key}")).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let fact = |id: &str| ws.pointer(&format!("/report/facts/{id}")).and_then(|v| v.as_str()).unwrap_or("待补").to_string();
    let title = ws.get("title").and_then(|v| v.as_str()).unwrap_or("设计思维工作坊");
    let team = ws.get("teamName").and_then(|v| v.as_str()).unwrap_or("");
    let members = ws.get("members").and_then(|v| v.as_str()).unwrap_or("");
    let topic = ws.pointer("/steps/0/chosen").and_then(|v| v.as_str()).unwrap_or("");
    let hmw = ws.pointer("/steps/2/hmwChoice").and_then(|v| v.as_str()).unwrap_or("");

    let build_template_md = || {
        format!(
            "# 学生设计思维项目报告\n\n\
            ## 一、项目背景\n\n\
            ### 1.1 项目缘起与选题动机\n\
            本轮工作坊（{team} · {title}）聚焦命题「{topic}」，针对{}在{}中面临的「{}」展开实地研究。\n\n\
            ### 1.2 项目目标与预期价值\n\
            项目致力于帮助{}实现「{}」，围绕「{}」形成可验证的设计原型。\n\n\
            ### 1.3 项目范围、周期与资源条件\n\
            本轮依托中国传媒大学设计思维学院（Powered by WorkspaceX）AIDT 设计思维工作坊模板完成从共情到测试的完整闭环。\n\n\
            ## 二、团队介绍\n\n\
            ### 2.1 团队成员与专业背景\n\
            {}\n\n\
            ### 2.2 成员分工与优势互补\n\
            {}\n\n\
            ### 2.3 团队协作方式与决策机制\n\
            小组采用独立发散、白板便利贴聚类与民主投票的方式共同确认每一步产物。\n\n\
            ## 三、用户与问题\n\n\
            ### 3.1 目标用户与典型使用场景\n\
            目标用户为{}，典型场景发生在「{}」。\n\n\
            ### 3.2 用户面临的困难与现有应对方式\n\
            主要困难是「{}」，核心阻碍为「{}」。\n\n\
            ### 3.3 调研证据与核心需求\n\
            针对「{}」的共情访谈记录到关键原话：「{}」（当时情境：{}），提炼核心需求为：{}。\n\n\
            ### 3.4 核心设计问题与成功标准\n\
            本轮确认 HMW：{hmw}。验证目标：{}。\n\n\
            ## 四、项目过程\n\n\
            ### 4.1 共情：通过访谈与观察了解用户经历\n\
            拟定主要问题与扩展问题两栏访谈提纲，采集真实原话与现场情境形成人物发现卡（2-2）。\n\n\
            ### 4.2 定义：从调研发现中提炼设计挑战\n\
            构建用户画像「{}」，收敛出开放式 HMW 问题定义卡（3-2）。\n\n\
            ### 4.3 构思：提出备选方案并说明取舍依据\n\
            通过 Crazy 8s 速写与 SCAMPER 深化，小组投票选定方案：「{}」，使用过程：{}。\n\n\
            ### 4.4 原型：将关键想法转化为可体验的样稿或模型\n\
            原型用途：「{}」；展示图说明：「{}」。\n\n\
            ### 4.5 测试：观察用户表现，根据反馈修改并复测\n\
            围绕测试目标「{}」收集现场反馈：「{}」，确定本轮优先改进项：「{}」。\n\n\
            ### 4.6 实施：在真实场景中试点与交付\n\
            {}\n\n\
            ## 五、成果与影响\n\n\
            ### 5.1 最终设计成果与使用方式\n\
            本轮形成 10 份结构化 AIDT 卡片（1-1 至 6-3），最终方案为「{}」。\n\n\
            ### 5.2 目标达成情况与成效证据\n\
            {}\n\n\
            ### 5.3 对用户及相关参与者的实际影响\n\
            方案预期可帮助{}在{}中显著改善体验，实际成效待下一轮复测继续取证。\n\n\
            ### 5.4 成果的适用范围与延续条件\n\
            适用于具备相似用户场景的试点环境，延续运行需明确数据口径与协作机制。\n\n\
            ## 六、团队反思\n\n\
            ### 6.1 关键转折与团队认知的变化\n\
            从表层现象深入到「{}」，团队对真实痛点的理解更加精准。\n\n\
            ### 6.2 团队协作中的收获与不足\n\
            七步逐项确认机制保证了证据链完整，后续可扩大真实访谈与现场复测样本。\n\n\
            ### 6.3 成员个人贡献与能力成长\n\
            待团队成员结合个人负责环节补录成长反思。\n\n\
            ### 6.4 再做一次时会保留的方法与改进的做法\n\
            保留独立速写、SCAMPER 追问与四格反馈法，下一轮优先落实：「{}」。",
            get(0, "目标用户"), get(0, "具体场景"), get(0, "遇到的问题"),
            get(0, "目标用户"), get(2, "期望结果"), get(3, "一句话点子"),
            if !members.is_empty() { format!("小组成员：{members}") } else { fact("2.1") }, fact("2.2"),
            get(0, "目标用户"), get(0, "具体场景"), get(0, "遇到的问题"), get(2, "核心阻碍"),
            get(1, "访谈对象"), get(1, "一句原话"), get(1, "当时情境"), get(2, "核心需求"),
            get(5, "测试目标"), get(2, "画像名称"), get(3, "一句话点子"), get(3, "使用过程"),
            get(4, "原型用途"), get(4, "展示图说明"), get(5, "测试目标"), get(5, "现场反馈"),
            get(5, "本轮改进"), fact("4.6"), get(3, "一句话点子"), fact("5.2"),
            get(0, "目标用户"), get(0, "具体场景"), get(2, "核心阻碍"), get(5, "本轮改进")
        )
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
                    let short: String = s.chars().take(120).collect();
                    activity_highlights.push(format!("第0{}步：{}", si + 1, short));
                }
            }
        }
    }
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
    let prompt = format!(
        "请根据以下已确认的工作坊六步成果，按六章大纲（一、项目背景；二、团队介绍；三、用户与问题；四、项目过程；五、成果与影响；六、团队反思）撰写完整中文 Markdown 项目报告，以「# 学生设计思维项目报告」开头，忠实引用证据，未提供事实标明待补充：\n{}",
        serde_json::to_string_pretty(&summary_json).unwrap_or_default()
    );
    match ollama::generate_text(actual_model, port, AIDT_SYSTEM, &prompt, None, 0.25, 2600).await {
        Ok(raw) => match validate_llm_report_markdown(&raw) {
            Ok(markdown) => {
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
        return Err("请先完成并确认前六步，再生成项目报告。".to_string());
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
    let step_names = [
        "第 01 步 · 理解与提出问题",
        "第 02 步 · 共情用户",
        "第 03 步 · 综合与定义",
        "第 04 步 · 创意发散",
        "第 05 步 · 制作原型",
        "第 06 步 · 测试与迭代",
    ];
    let step_label = step_names.get(step_index).copied().unwrap_or("设计思维工作坊");
    let required = STEP_REQUIRED
        .get(step_index)
        .map(|arr| arr.join("、"))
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

    let prompt = if step_index == 3 {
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

    if !clean_transcript.is_empty() {
        let max_tokens = if step_index == 3 { 850 } else { 560 };
        if let Ok(reply) = ollama::generate_text(model, port, AIDT_SYSTEM, &prompt, None, 0.35, max_tokens).await {
            let trimmed = reply.trim().to_string();
            if !trimmed.is_empty() {
                return (trimmed, true);
            }
        }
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

    let extracted = if !model.trim().is_empty() {
        if let Some((ext, _)) = understand_and_reply_with_llm(
            transcript,
            req_keys,
            &existing,
            &format!("第 0{} 步小组讨论转录抽取", step_index + 1),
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
            if get_field(st, &k).is_empty() && !v.trim().is_empty() {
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
                let fields = ws.pointer("/steps/0/fields").cloned().unwrap_or_else(|| json!({}));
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
                let (draft, _) = generate_step2_guide(&topic, &interviewee, &goal, &student_q, model, port).await;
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

    #[tokio::test]
    async fn test_process_step_message_oob_returns_err() {
        let mut ws = json!({ "steps": [] });
        let res = process_step_message(&mut ws, 6, "hello", "", 11434).await;
        assert!(res.is_err());
        let res99 = process_step_message(&mut ws, 99, "hello", "", 11434).await;
        assert!(res99.is_err());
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
        assert!(!ai);
        assert!(md.contains("一、项目背景"));
        assert!(md.contains("六、团队反思"));
        assert!(md.contains("独特分工说明_2_2"), "Section 2.2 must render fact 2.2 instead of 2.1");
    }
}
