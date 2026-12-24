use serde_json::{json, Value};

pub(super) fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "quote": {"type": "string", "minLength": 1},
            "reason": {"type": "string", "minLength": 1}
        },
        "required": ["quote", "reason"],
        "additionalProperties": false
    })
}

const STOP: &[char] = &['。', '！', '？', '!', '?', '\n', '.', '；', ';'];

fn answer(sentence: &str, require_speaker: bool) -> Option<&str> {
    let sentence = sentence.trim();
    let (labeled, text) = match sentence.split_once(['：', ':']) {
        Some((label, rest)) => match label.trim().to_ascii_lowercase().as_str() {
            "采访者" | "采访人" | "访谈者" | "访员" | "记者" | "主持人" | "提问者" | "问" | "q"
            | "interviewer" | "researcher" => return None,
            "受访者" | "被采访者" | "访谈对象" | "答" | "回答" | "a" | "interviewee"
            | "respondent" | "participant" => (true, rest.trim()),
            _ => (false, sentence),
        },
        None => (false, sentence),
    };
    let lower = text.to_ascii_lowercase();
    let first_person = text.starts_with('我')
        || ["i ", "i'", "we ", "my "]
            .iter()
            .any(|s| lower.starts_with(s));
    let prompt = [
        "请问",
        "几点",
        "什么时候",
        "为什么",
        "怎么",
        "我想问",
        "想请教",
        "能说说",
        "能不能说",
        "can you ",
        "could you ",
        "tell me ",
        "what ",
        "when ",
        "why ",
        "how ",
        "do you ",
        "did you ",
    ];
    if text.is_empty()
        || text.contains(['?', '？'])
        || text.trim_end_matches(STOP).ends_with(['吗', '么', '呢'])
        || prompt.iter().any(|p| lower.starts_with(p))
        || (!labeled && !first_person && (require_speaker || text.contains(['您', '你'])))
    {
        return None;
    }
    Some(text)
}

fn significant(c: char) -> bool {
    !c.is_whitespace() && !"，。；：？！、,.!?;:「」“”\"".contains(c)
}

// Match through ASR punctuation and line breaks, but return only bytes from the recording transcript.
fn verbatim(transcript: &str, quote: &str) -> Option<String> {
    let needle: Vec<_> = quote.chars().filter(|&c| significant(c)).collect();
    if needle.len() < 2 {
        return None;
    }
    let source: Vec<_> = transcript
        .char_indices()
        .filter(|&(_, c)| significant(c))
        .collect();
    for span in source.windows(needle.len()) {
        if !span.iter().map(|&(_, c)| c).eq(needle.iter().copied()) {
            continue;
        }
        let start = span[0].0;
        let (pos, ch) = *span.last()?;
        let end = pos + ch.len_utf8();
        let prefix = transcript[..start].rsplit(STOP).next().unwrap_or("");
        let suffix = transcript[end..].split_inclusive(STOP).next().unwrap_or("");
        let context = &transcript[start - prefix.len()..end + suffix.len()];
        let exact = &transcript[start..end];
        if !exact.contains(['：', ':'])
            && context
                .split_inclusive(STOP)
                .filter(|s| s.chars().any(significant))
                .all(|s| answer(s, false).is_some())
        {
            return Some(exact.to_owned());
        }
    }
    None
}

pub(super) fn hint(
    transcript: &str,
    generated: Option<&Value>,
    cloud: bool,
    is_en: bool,
) -> Option<(String, String, bool)> {
    if let Some((quote, reason)) = generated.and_then(|obj| {
        let reason = obj["reason"].as_str()?.trim();
        if reason.is_empty() {
            return None;
        }
        Some((verbatim(transcript, obj["quote"].as_str()?)?, reason))
    }) {
        return Some((quote, reason.to_owned(), true));
    }
    if cloud {
        return None;
    }
    let text = transcript
        .split_inclusive(STOP)
        .filter_map(|s| answer(s, true))
        .find(|s| s.chars().filter(|&c| significant(c)).count() >= 6)?;
    let reason = if is_en {
        "Local excerpt without model analysis. Check the speaker and context against the recording."
    } else {
        "本地摘录，未生成模型分析。请对照录音核实说话人和上下文。"
    };
    Some((text.to_owned(), reason.to_owned(), false))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_the_answer_across_asr_breaks() {
        let transcript =
            "您昨天怎么安排的？\n受访者：我如果能提前。\n知道具体展期， 我就能安排好请假。";
        let generated = json!({"quote":"“我如果能提前知道具体展期，我就能安排好请假。”","reason":"展期不确定"});
        assert_eq!(
            hint(transcript, Some(&generated), true, false),
            Some((
                "我如果能提前。\n知道具体展期， 我就能安排好请假".into(),
                "展期不确定".into(),
                true
            ))
        );
    }

    #[test]
    fn rejects_questions_even_when_quote_omits_punctuation() {
        for text in [
            "张同学，您上次看展几点到的馆呀",
            "采访者：几点到的馆呀",
            "几点到的馆呀？",
        ] {
            let generated = json!({"quote":"几点到的馆呀","reason":"访谈"});
            assert_eq!(hint(text, Some(&generated), true, false), None);
            assert_eq!(hint(text, Some(&generated), false, false), None);
        }
    }

    #[test]
    fn cloud_never_invents_a_quote_or_an_explanation() {
        for generated in [
            None,
            Some(json!({"quote":"我凌晨出门了","reason":"早起"})),
            Some(json!({"quote":"我凌晨五点出门了","reason":" "})),
        ] {
            assert_eq!(
                hint("我凌晨五点出门了。", generated.as_ref(), true, false),
                None
            );
        }
    }

    #[test]
    fn local_fallback_requires_a_plausible_speaker_and_marks_provenance() {
        let (quote, reason, ai) = hint(
            "Interviewer: Tell me about it.\nParticipant: The bus was late.",
            None,
            false,
            true,
        )
        .unwrap();
        assert_eq!(quote, "The bus was late.");
        assert!(reason.contains("without model analysis"));
        assert!(!ai);
    }
}
