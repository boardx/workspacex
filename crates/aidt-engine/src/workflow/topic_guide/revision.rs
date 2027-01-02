//! Step 01 edits name their field. Only a short replacement of the immediately
//! preceding goal may use conversation history to identify the field.
use super::{
    candidates, field, field_label_en, follow, guide, intent, parse_explicit_fields, push_note,
    record_guide, stage, Value, KEYS,
};
use serde_json::json;

fn clean(text: &str) -> &str {
    text.trim()
        .trim_end_matches(['。', '！', '!', '?', '？'])
        .trim()
}

fn unquote(text: &str) -> &str {
    text.trim()
        .trim_matches(['“', '”', '"', '\'', '「', '」', '『', '』', '‘', '’'])
        .trim()
}

pub(super) fn unclear(text: &str) -> bool {
    ["不是", "不太对", "错了", "改成", "改为"]
        .iter()
        .any(|word| text.starts_with(word))
}

pub(super) fn goal(text: &str) -> Option<&str> {
    let text = clean(text);
    let rest = ["如何更好", "怎样更好", "怎么更好"]
        .iter()
        .find_map(|prefix| text.strip_prefix(prefix))?;
    let rest = rest.strip_prefix(['的', '地']).unwrap_or(rest);
    let task = rest.strip_prefix('做').unwrap_or(rest).trim();
    ((2..=12).contains(&task.chars().count()) && !task.contains(['，', ',', '。', '?', '？']))
        .then_some(task)
}

fn adjacent_task(step: &Value, text: &str) -> bool {
    let problem = clean(field(step, 2));
    let Some(previous) = goal(problem) else {
        return false;
    };
    let Some(note) = step["notes"].as_array().and_then(|notes| notes.last()) else {
        return false;
    };
    note["guideOnly"] != true
        && clean(note["value"].as_str().unwrap_or("")) == problem
        && ![previous, field(step, 0), field(step, 1)].contains(&text)
        && (2..=6).contains(&text.chars().count())
        && text.chars().all(|c| ('\u{4e00}'..='\u{9fff}').contains(&c))
        && guide()
            .short_task_verbs
            .iter()
            .any(|verb| text.starts_with(verb))
}

fn named(text: &str) -> Option<(usize, &str)> {
    let text = text.strip_prefix('请').unwrap_or(text);
    let text = text.strip_prefix(['把', '将']).unwrap_or(text);
    let text = text
        .strip_prefix("我们")
        .or_else(|| text.strip_prefix('我'))
        .unwrap_or(text);
    let text = text.strip_prefix('的').unwrap_or(text);
    if let Some(who) = text
        .strip_prefix('是')
        .and_then(|s| {
            s.strip_suffix("的用户")
                .or_else(|| s.strip_suffix("的目标用户"))
        })
        .filter(|s| s.chars().count() <= 24)
    {
        return Some((0, unquote(who)));
    }
    let aliases = [
        (0, "用户"),
        (0, "研究对象"),
        (1, "场景"),
        (2, "问题"),
        (2, "痛点"),
    ];
    let (i, rest) = KEYS
        .iter()
        .copied()
        .enumerate()
        .chain(aliases)
        .find_map(|(i, key)| text.strip_prefix(key).map(|rest| (i, rest)))?;
    let rest = rest.trim_start();
    let value = [
        "改为",
        "改成",
        "换成",
        "更正为",
        "应该是",
        "是指",
        "是",
        "为",
        "：",
        ":",
    ]
    .iter()
    .find_map(|prefix| rest.strip_prefix(prefix))?;
    Some((i, unquote(value)))
}

fn changes<'a>(step: &Value, text: &'a str) -> Option<Vec<(usize, &'a str)>> {
    let named_changes = |text: &'a str| {
        text.split(['，', ',', '；', ';', '\n'])
            .map(|part| named(part.trim()))
            .collect::<Option<Vec<_>>>()
    };
    if let Some(negation) = text.strip_prefix("不是") {
        let (old, replacement) = negation
            .trim()
            .split_once(['，', ',', '。', '；', ';', ' '])?;
        let replacement = replacement.trim();
        if let Some(updates) = named_changes(replacement) {
            return Some(updates);
        }
        // Only replace an unambiguously identified old value, never an
        // arbitrary substring (e.g. a role mentioned inside a longer scene).
        let old = unquote(old);
        let new = unquote(
            ["应该是", "而是", "是"]
                .iter()
                .find_map(|prefix| replacement.strip_prefix(prefix))?,
        );
        let mut matches = (0..3)
            .filter(|&i| field(step, i) == old || (i == 2 && goal(field(step, i)) == Some(old)));
        let i = matches.next()?;
        return (!old.is_empty() && matches.next().is_none()).then(|| vec![(i, new)]);
    }
    if adjacent_task(step, text) {
        return Some(vec![(2, text)]);
    }
    named_changes(text)
}

/// Use only the resulting facts for new questions. The original, possibly
/// negated text stays in the transcript but must not be re-extracted.
pub(super) fn apply(step: &mut Value, input: &str, en: bool) -> Option<String> {
    let text = clean(input);
    let compare = stage(step) == "compare";
    let context = !compare
        && field(step, 1).is_empty()
        && text.chars().count() <= 18
        && guide().context_prefixes.iter().any(|p| text.starts_with(p))
        && guide().context_topics.iter().any(|t| text.ends_with(t));
    // Reuse the editor parser so an empty label skips just that field, and
    // commas or a question mark inside a quoted difficulty remain intact.
    let updates = if super::spoken::has_label(input) {
        if !compare {
            return None;
        }
        parse_explicit_fields(input, KEYS)
    } else if let Some(edits) = changes(step, text) {
        if edits.iter().any(|(_, value)| {
            value.is_empty()
                || matches!(*value, "不知道" | "待补充")
                || ["谁", "什么", "哪个", "哪位", "否", "不是"]
                    .iter()
                    .any(|prefix| value.starts_with(prefix))
                || value.ends_with(['吗', '呢', '嘛'])
        }) {
            return None;
        }
        edits
            .into_iter()
            .map(|(i, v)| (KEYS[i].to_owned(), v.to_owned()))
            .collect()
    } else if context {
        vec![(KEYS[1].to_owned(), text.to_owned())]
    } else if !compare && field(step, 2).is_empty() && goal(text).is_some() {
        vec![(KEYS[2].to_owned(), text.to_owned())]
    } else {
        return None;
    };
    if updates.is_empty() {
        return None;
    }
    let details = updates
        .iter()
        .map(|(key, value)| {
            if en {
                format!("{}: {value}", field_label_en(key))
            } else {
                format!("{key}为“{value}”")
            }
        })
        .collect::<Vec<_>>()
        .join(if en { ", " } else { "、" });
    let mut reply = guide().updated.text(en).replace("{details}", &details);
    let changed = updates
        .iter()
        .any(|(key, value)| step["fields"][key] != *value);
    if changed {
        for (key, value) in updates {
            step["fields"][key] = json!(value);
        }
        if let Some(fields) = step["fields"].as_object_mut() {
            fields.remove("本轮命题");
        }
        step["ready"] = json!(false);
        step["canConfirm"] = json!(false);
        step["candidates"] = Value::Null;
    }
    if (0..3).all(|i| !field(step, i).is_empty()) {
        if step["candidates"]
            .as_array()
            .is_none_or(|list| list.is_empty())
        {
            let [who, scene, problem] = [0, 1, 2].map(|i| field(step, i));
            step["candidates"] = json!(candidates(en, who, scene, problem));
        }
    } else if context && field(step, 0).is_empty() && field(step, 2).is_empty() {
        return Some(follow(step, en, None));
    } else {
        reply.push_str("\n\n");
        reply.push_str(&follow(step, en, None));
    }
    Some(reply)
}

pub(crate) async fn regenerate(step: &mut Value, feedback: &str, en: bool, model: &str, port: u16) {
    if matches!(stage(step), "chosen" | "confirmed") {
        record_guide(step, feedback, &follow(step, en, None), false);
        return;
    }
    if !feedback.is_empty() {
        if let Some(rule) = intent(feedback) {
            record_guide(step, feedback, rule.answer.text(en), false);
            return;
        }
        if let Some(reply) = apply(step, feedback, en) {
            push_note(step, feedback, &reply, false);
            return;
        }
        if unclear(feedback) {
            record_guide(step, feedback, guide().follow["clarify"].text(en), false);
            return;
        }
    }
    if (0..3).any(|i| field(step, i).is_empty()) {
        record_guide(step, feedback, &follow(step, en, None), false);
        return;
    }
    let mut fields = step["fields"].clone();
    fields["__lang"] = json!(if en { "en" } else { "zh" });
    // The latest fields replace earlier drafts. Historical notes may still
    // include discarded words, so only forward the current revision request.
    let (questions, ai) =
        super::super::generate_step1_candidates_with_context(&fields, feedback, model, port).await;
    step["candidates"] = json!(questions);
    let label = match (en, feedback.is_empty()) {
        (true, true) => "🔄 Regenerate 3 candidate propositions".to_owned(),
        (true, false) => format!("🔄 Iterate 3 candidate propositions: {feedback}"),
        (false, true) => "🔄 重新生成三个候选命题".to_owned(),
        (false, false) => format!("🔄 结合新想法迭代三个候选命题：{feedback}"),
    };
    let reply = if en {
        "Regenerated three candidate propositions from your current inputs. Choose one or refine them further."
    } else {
        "已根据当前信息重新生成三个候选命题，请从下方挑选或继续调整。"
    };
    push_note(step, &label, reply, ai);
}
