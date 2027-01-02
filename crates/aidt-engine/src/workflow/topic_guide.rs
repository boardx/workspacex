//! Conversation and project evidence have separate paths. A question may be
//! asked at any point, including after the group confirms its direction card.
use super::{
    field_label_en, generate_step1_candidates, parse_explicit_fields, push_note,
    understand_and_reply_with_llm, STEP_REQUIRED,
};
use crate::{cloud_llm, ollama};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::OnceLock};

mod revision;
mod spoken;
pub(crate) use revision::regenerate;
#[cfg(test)]
mod tests;

const KEYS: &[&str] = STEP_REQUIRED[0];
#[derive(Deserialize)]
struct Wording {
    zh: String,
    en: String,
}

impl Wording {
    fn text(&self, en: bool) -> &str {
        if en {
            &self.en
        } else {
            &self.zh
        }
    }
}

#[derive(Deserialize)]
struct Rule {
    id: String,
    exact: Vec<String>,
    starts: Vec<String>,
    #[serde(default)]
    ends: Vec<String>,
    contains: Vec<String>,
    #[serde(flatten)]
    answer: Wording,
    opening: Option<Wording>,
}

#[derive(Deserialize)]
struct Guide {
    facilitator: Wording,
    #[serde(rename = "candidateInstruction")]
    candidate_instruction: Wording,
    rules: Vec<Rule>,
    #[serde(rename = "contextPrefixes")]
    context_prefixes: Vec<String>,
    #[serde(rename = "contextTopics")]
    context_topics: Vec<String>,
    #[serde(rename = "shortTaskVerbs")]
    short_task_verbs: Vec<String>,
    updated: Wording,
    follow: HashMap<String, Wording>,
    complete: Wording,
    candidates: HashMap<String, [String; 3]>,
}

fn guide() -> &'static Guide {
    static GUIDE: OnceLock<Guide> = OnceLock::new();
    GUIDE.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../../apps/aidt-studio/public/assets/aidt-step1-guide.json"
        ))
        .expect("invalid AIDT step 1 guide")
    })
}

// The general workshop system schedules a timed whiteboard exercise. A single
// conversational turn must never restart that exercise or ask for a photo.
pub(super) fn facilitator(en: bool) -> &'static str {
    guide().facilitator.text(en)
}

pub(super) fn candidate_instruction(en: bool) -> &'static str {
    guide().candidate_instruction.text(en)
}

fn field(step: &Value, i: usize) -> &str {
    step["fields"][KEYS[i]].as_str().unwrap_or("").trim()
}

fn stage(step: &Value) -> &'static str {
    if step["confirmed"] == true {
        "confirmed"
    } else if step["chosen"].as_str().is_some_and(|s| !s.is_empty()) {
        "chosen"
    } else if step["candidates"].as_array().is_some_and(|a| !a.is_empty()) {
        "compare"
    } else {
        ["user", "scene", "problem"]
            .into_iter()
            .enumerate()
            .find_map(|(i, k)| field(step, i).is_empty().then_some(k))
            .unwrap_or("compare")
    }
}

fn follow(step: &Value, en: bool, rule: Option<&Rule>) -> String {
    let key = stage(step);
    if key == "user" {
        if let Some(opening) = rule.and_then(|r| r.opening.as_ref()) {
            return opening.text(en).to_owned();
        }
        if !field(step, 1).is_empty() && field(step, 2).is_empty() {
            return render(guide().follow["context"].text(en), "", field(step, 1), "");
        }
    }
    render(
        guide().follow[key].text(en),
        field(step, 0),
        field(step, 1),
        field(step, 2),
    )
}

pub(super) fn candidates(en: bool, user: &str, scene: &str, problem: &str) -> Vec<String> {
    guide().candidates[if en { "en" } else { "zh" }]
        .iter()
        .map(|s| render(s, user, scene, problem))
        .collect()
}

fn render(mut rest: &str, user: &str, scene: &str, problem: &str) -> String {
    // Only substitute in the trusted template, never inside a student's words.
    let mut out = String::new();
    while let Some((prefix, slot)) = rest.split_once('{') {
        let Some((name, suffix)) = slot.split_once('}') else {
            break;
        };
        out.push_str(prefix);
        out.push_str(match name {
            "user" => user,
            "scene" => scene,
            "problem" => problem,
            _ => "",
        });
        rest = suffix;
    }
    out.push_str(rest);
    out
}

fn intent(input: &str) -> Option<&'static Rule> {
    let remainder = spoken::without_greeting(input);
    // "Hi there" is a complete greeting, not a contribution about "there".
    if remainder != input {
        if let Some(greeting) = match_rule(input).filter(|rule| rule.id == "greeting") {
            return Some(greeting);
        }
    }
    match_rule(remainder)
}

fn match_rule(input: &str) -> Option<&'static Rule> {
    if spoken::has_label(input) {
        return None;
    }
    let normalized = input
        .trim_matches(|c: char| c.is_whitespace() || "，,。.!！?？～~、;；:：".contains(c))
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let query = [
        "请问",
        "请教一下",
        "我想问一下",
        "我想问",
        "老师",
        "说说",
        "说一下",
        "这里的",
    ]
    .iter()
    .find_map(|p| normalized.strip_prefix(p))
    .map(|s| s.trim_start_matches(['，', ',', ' ']))
    .filter(|s| !s.is_empty())
    .unwrap_or(&normalized);
    let query = query
        .strip_suffix(['啊', '呀', '嘛', '呢', '吧'])
        .unwrap_or(query);
    let rules = &guide().rules;
    for rule in rules {
        if rule.id == "question"
            && (spoken::describes_task(input) || revision::goal(input).is_some())
        {
            return None;
        }
        if rule.exact.iter().any(|s| s == query || s == &normalized)
            || rule
                .starts
                .iter()
                .any(|s| query.starts_with(s) || normalized.starts_with(s))
            || rule.ends.iter().any(|s| normalized.ends_with(s))
            || rule.contains.iter().any(|s| query.contains(s))
        {
            return Some(rule);
        }
    }
    if normalized.is_empty()
        || input
            .trim_end_matches(|c: char| c.is_whitespace() || "。！!.".contains(c))
            .ends_with(['?', '？'])
    {
        return rules.iter().find(|r| r.id == "question");
    }
    None
}

pub(crate) fn is_question(input: &str) -> bool {
    intent(input).is_some()
}

// Share conversational help across steps, not the broad Step 01 question
// rule: an interview or an HMW is legitimately worded as a question.
pub(super) fn conversational_intent(input: &str) -> Option<&'static str> {
    let id = intent(input)?.id.as_str();
    matches!(
        id,
        "greeting" | "ack" | "start" | "finding" | "capability" | "example" | "method"
    )
    .then_some(id)
}

// Users may phrase a real observation as a question. Constrain any model
// extraction to explicit evidence in this turn, and don't infer missing facts.
pub(super) fn extraction_prompt(value: &str, existing: &Value, en: bool) -> String {
    let instructions = if en {
        "Step 01: Understand and frame the problem. Return JSON with fields and reply. Use the exact keys 目标用户 (person), 具体场景 (situation), 遇到的问题 (difficulty). Only copy verbatim excerpts from the current contribution. For greetings, questions, speculation, and missing details use empty strings. Answer a question first, in conversational English. For a contribution, briefly reflect the observation. Separate observations from hearsay and assumptions. The workshop will ask for the next missing detail. Do not invent facts or suggest solutions."
    } else {
        "第一步，理解与提出问题。返回 fields 和 reply 的 JSON。fields 只用“目标用户”“具体场景”“遇到的问题”三项，分别摘录本次发言中明确提到的人、当时在做的事和遇到的困难。缺失项留空。问候、提问、假设、求助或你自己举的例子都不作为项目事实。reply 用亲切口语先回答学生的问题，遇到真实材料则简短回应具体观察，区分亲眼所见、转述和猜想。系统会另行追问下一个缺项。不要编造细节、提前拟题或代做方案。"
    };
    let missing = KEYS
        .iter()
        .find(|k| existing[**k].as_str().unwrap_or("").trim().is_empty());
    let hint = if en {
        "A short answer may be a direct reply to the requested field. Use that field when the answer fits."
    } else {
        "学生正在回答当前追问。简短回答也有效，比如追问目标用户时，收到‘学生’就摘录为目标用户。reply 只回应，不重复提问。"
    };
    format!(
        "{instructions}\n{hint}\n{}",
        json!({"existing":existing,"requestedField":missing,"message":value})
    )
}

pub(super) fn record_guide(step: &mut Value, input: &str, reply: &str, ai: bool) -> Value {
    push_note(step, input, reply, ai);
    if let Some(note) = step["notes"].as_array_mut().and_then(|a| a.last_mut()) {
        note["guideOnly"] = json!(true);
    }
    json!({"reply":reply,"aiPowered":ai,"guideOnly":true})
}

fn explanation_prompt(step: &Value, input: &str, rule: &Rule, en: bool) -> String {
    let context =
        json!({"fields":step["fields"],"chosen":step["chosen"],"candidates":step["candidates"]});
    let instruction = if en {
        "Reply to the student's question in plain English. Paraphrase the reference answer in your own voice. Use context only if relevant. Never present an example as a fact. Output only the answer without a follow-up question."
    } else {
        "只回答下面的学生提问。若有参考回答，请以第一人称自然地转述它，保留原意和关键例子。背景只供参考，不代表学生已经说过例子里的事。只输出一两句陈述句，不向学生反问，不追加任务。"
    };
    let reference = if rule.id == "question" {
        String::new()
    } else if en {
        format!("\nReference answer: {}", rule.answer.text(true))
    } else {
        format!("\n参考回答：{}", rule.answer.text(false))
    };
    if en {
        format!("{instruction}\nContext: {context}\nStudent: {input}{reference}\nYour answer:")
    } else {
        format!("{instruction}\n背景：{context}\n学生提问：{input}{reference}\n你的回答：")
    }
}

async fn explain(
    step: &mut Value,
    input: &str,
    rule: &Rule,
    en: bool,
    model: &str,
    port: u16,
) -> Result<Value, String> {
    let next = follow(step, en, Some(rule));
    // Ask the selected facilitator directly, without requesting extraction.
    // A model response on this path can never be turned into project fields.
    let mut generated = None;
    if !model.trim().is_empty() {
        let system = facilitator(en);
        let prompt = explanation_prompt(step, input, rule, en);
        generated = ollama::generate_text(model, port, system, &prompt, None, 0.2, 160)
            .await
            .ok()
            .filter(|s| !s.trim().is_empty() && !s.trim_start().starts_with(['{', '[', '`']));
        if let Some(err) = cloud_llm::active_block_error() {
            return Err(err);
        }
        if generated.is_none() {
            crate::group_workshop::model_failed();
            if let Some(ctx) = cloud_llm::active_context() {
                ctx.record_block("cloud_execution_blocked: CLOUD_STRUCTURED_ANSWER_INVALID");
                return Err(cloud_llm::active_block_error().unwrap());
            }
        }
    }
    let text = generated.as_deref().unwrap_or_else(|| rule.answer.text(en));
    Ok(record_guide(
        step,
        input,
        &format!("{}\n\n{next}", text.trim()),
        generated.is_some(),
    ))
}

pub(super) async fn turn(
    step: &mut Value,
    input: &str,
    en: bool,
    model: &str,
    port: u16,
) -> Result<Value, String> {
    if let Some(rule) = intent(input) {
        return explain(step, input, rule, en, model, port).await;
    }
    if matches!(stage(step), "chosen" | "confirmed") {
        return Ok(record_guide(step, input, &follow(step, en, None), false));
    }
    let value = spoken::without_greeting(input);
    if let Some(reply) = revision::apply(step, value, en) {
        push_note(step, input, &reply, false);
        return Ok(json!({"reply":reply,"aiPowered":false}));
    }
    if stage(step) == "compare" || revision::unclear(value) {
        return Ok(record_guide(
            step,
            input,
            guide().follow["clarify"].text(en),
            false,
        ));
    }
    let mut existing = step["fields"].clone();
    if en {
        existing["__lang"] = json!("en");
    }
    let mut updates = parse_explicit_fields(value, KEYS);
    for (key, detail) in &mut updates {
        if value.starts_with(&format!("{key}是指")) && detail.starts_with('指') {
            detail.remove(0);
        }
    }
    let mut reply = String::new();
    let mut ai = false;
    if !model.trim().is_empty() {
        if let Some((fields, answer)) =
            understand_and_reply_with_llm(value, KEYS, &existing, "Step 01", model, port).await
        {
            ai = true;
            reply = answer;
            // A literal field label wins over any model guesses.
            if updates.is_empty() {
                updates = fields;
            }
        }
        if let Some(err) = cloud_llm::active_block_error() {
            return Err(err);
        }
    }
    if updates.is_empty() && !ai {
        updates = spoken::extract(step, value);
    }
    if updates.is_empty() {
        let next = follow(step, en, None);
        if !reply.is_empty() {
            reply.push_str("\n\n");
        }
        reply.push_str(&next);
        return Ok(record_guide(step, input, &reply, ai));
    }
    // A direct answer like "students" is already reflected in the next
    // question. Do not paraphrase it into a claim about the speaker or
    // let a second, model-written question compete with the next one.
    if (updates.len() == 1 && updates[0].1 == value) || reply.contains(['?', '？']) {
        reply.clear();
    }
    for (key, v) in updates {
        super::set_field(step, &key, &v);
    }
    let missing = KEYS
        .iter()
        .enumerate()
        .filter(|(i, _)| field(step, *i).is_empty())
        .map(|(_, k)| field_label_en(k))
        .collect::<Vec<_>>();
    if !reply.is_empty() {
        reply.push_str("\n\n");
    }
    if missing.is_empty() {
        let mut fields = step["fields"].clone();
        fields["__lang"] = json!(if en { "en" } else { "zh" });
        let (candidates, generated) = generate_step1_candidates(&fields, model, port).await;
        if let Some(err) = cloud_llm::active_block_error() {
            return Err(err);
        }
        step["candidates"] = json!(candidates);
        ai |= generated;
        reply.push_str(&render(
            guide().complete.text(en),
            field(step, 0),
            field(step, 1),
            field(step, 2),
        ));
    } else {
        if reply.is_empty() && field(step, 0).is_empty() && !field(step, 2).is_empty() {
            let issue = field(step, 2);
            reply.push_str(&if en {
                format!("You mentioned “{issue}”. ")
            } else {
                format!("你提到了“{issue}”。")
            });
        }
        if en {
            reply.push_str(&format!("Still needed: {}. ", missing.join(", ")))
        }
        reply.push_str(&follow(step, en, None));
    }
    push_note(step, input, &reply, ai);
    Ok(json!({"reply":reply,"aiPowered":ai}))
}
