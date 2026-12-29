//! Offline persona synthesis can provide several perspectives on one record.
//! An additional perspective must not imply another participant or a new fact.
use serde_json::{json, Value};

fn value<'a>(record: &'a Value, key: &str) -> &'a str {
    record[key].as_str().unwrap_or("").trim()
}

pub(crate) fn candidate(ws: &Value, n: usize, en: bool) -> Value {
    let input = &ws["steps"][0]["fields"];
    let research = &ws["steps"][1];
    let target = value(input, "目标用户");
    let barrier = value(input, "遇到的问题");
    let scene = value(input, "具体场景");
    let records: Vec<_> = research["interviews"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(_, r)| {
            ["selectedQuote", "behavior", "context"]
                .iter()
                .any(|key| !value(r, key).is_empty())
        })
        .collect();
    let variant = n / records.len().max(1);
    let (label, quote, observed) = if records.is_empty() {
        let f = &research["fields"];
        (
            value(f, "访谈对象").to_owned(),
            value(f, "一句原话"),
            observation(f, "观察到的行为", "当时情境"),
        )
    } else {
        let (i, record) = records[n % records.len()];
        let label = value(record, "interviewee");
        let name = if !label.is_empty() && label != target {
            label.to_owned()
        } else if en {
            format!("Participant {:02}", i + 1)
        } else {
            format!("受访者 {:02}", i + 1)
        };
        (
            name,
            value(record, "selectedQuote"),
            observation(record, "behavior", "context"),
        )
    };
    let pending = if en { "To verify" } else { "待核实" };
    let person = if label.is_empty() || label == target {
        if en {
            "Interview notes"
        } else {
            "访谈记录"
        }
    } else {
        &label
    };
    let views = if en {
        [
            "Observed behavior",
            "Participant's words",
            "Open questions",
            "Decision criteria",
            "Current workarounds",
            "Outcome",
        ]
    } else {
        [
            "现场行为",
            "受访者原话",
            "待核实的困难",
            "判断依据",
            "现有应对方式",
            "结果核对",
        ]
    };
    let tag = views[variant % views.len()];
    let evidence = match variant % views.len() {
        0 | 3 | 4 if !observed.is_empty() => observed,
        _ if !quote.is_empty() => quote,
        _ if !observed.is_empty() => observed,
        _ => pending,
    };
    let summary = if evidence == pending {
        pending.to_owned()
    } else if en {
        format!("{person} · {tag} — {evidence}")
    } else {
        let source = if evidence == quote {
            "原话"
        } else {
            "观察"
        };
        format!("{person} · {source}「{evidence}」")
    };
    let need = if barrier.is_empty() {
        pending.to_owned()
    } else if en {
        format!("To verify — what would help with “{barrier}”?")
    } else {
        format!("待核实，怎样应对「{barrier}」？")
    };
    json!({
        "id":format!("per-{}",uuid::Uuid::new_v4()),"personName":person,
        "name":format!("{person} · {tag}"), "tagline":tag, "gender":"", "age":"",
        "role":target, "summary":summary, "coreNeed":need, "scene":scene, "barrier":barrier,
        "outcome":pending, "version":1, "discussionNotes":"",
        "sourceQuote":quote, "sourceObservation":observed
    })
}

fn observation<'a>(fields: &'a Value, key: &str, context: &str) -> &'a str {
    let obs = value(fields, key);
    if obs.is_empty() {
        value(fields, context)
    } else {
        obs
    }
}

// Keep explicit manual edits, even after a new HMW draft is entered.
pub(super) fn set_draft(step: &mut Value, draft: &str) {
    let previous = step["hmwOriginal"].as_str().map(intent);
    let outcome = value(&step["fields"], "期望结果");
    if matches!(outcome, "" | "待核实" | "To verify") || previous == Some(outcome) {
        step["fields"]["期望结果"] = json!(intent(draft));
    }
    step["hmwOriginal"] = json!(draft);
}

pub(super) fn intent(draft: &str) -> &str {
    let question = draft
        .trim()
        .trim_end_matches(['？', '?', '。', '.'])
        .trim_end();
    [
        "我们如何能够帮助",
        "我们如何能够让",
        "我们如何帮助",
        "我们如何让",
        "我们如何能够",
        "我们如何",
        "How might we help ",
        "How might we ",
    ]
    .iter()
    .find_map(|prefix| question.strip_prefix(prefix))
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .unwrap_or(question)
}

pub(super) fn details(ws: &Value, persona: Option<&Value>, en: bool) -> (String, String) {
    let f = &ws["steps"][1]["fields"];
    let missing = if en {
        "To verify in interviews"
    } else {
        "待访谈核实"
    };
    let load = |key: &str, fallback: &str| {
        // Never fill an explicitly missing quote with another interviewee's words.
        let s = persona
            .and_then(|p| p[key].as_str())
            .unwrap_or(fallback)
            .trim();
        if s.is_empty() {
            missing.to_owned()
        } else {
            s.to_owned()
        }
    };
    (
        load("sourceQuote", value(f, "一句原话")),
        load(
            "sourceObservation",
            observation(f, "观察到的行为", "当时情境"),
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn extra_personas_reuse_evidence_without_inventing_traits_or_crossing_sources() {
        let ws = json!({"steps":[{"fields":{"目标用户":"接班人","遇到的问题":"版本混杂"}},
            {"interviews":[{"interviewee":"甲","selectedQuote":"找不到版本","behavior":"核对三个附件"},
            {"interviewee":"乙","selectedQuote":"没有回复"}],"fields":{"观察到的行为":"核对三个附件"}}]});
        let first = candidate(&ws, 0, false);
        let second = candidate(&ws, 1, false);
        let other = candidate(&ws, 2, false);
        assert!(first["summary"].as_str().unwrap().contains("核对三个附件"));
        assert_eq!(details(&ws, Some(&second), false).1, "待访谈核实");
        assert_ne!(first["tagline"], other["tagline"]);
        assert_eq!(first["personName"], other["personName"]);
        for c in [first, second, other] {
            assert_eq!(c["outcome"], "待核实");
            assert!(!c.to_string().contains("家人"));
        }
    }
    #[test]
    fn outcome_uses_the_teams_draft_unless_manually_set() {
        let mut step = json!({"fields":{"期望结果":"待核实"}});
        set_draft(&mut step, "我们如何让居民确认归还成功？");
        assert_eq!(step["fields"]["期望结果"], "居民确认归还成功");
        set_draft(&mut step, "我们如何帮助居民找到归还入口？");
        assert_eq!(step["fields"]["期望结果"], "居民找到归还入口");
        step["fields"]["期望结果"] = json!("用户指定的目标");
        set_draft(&mut step, "我们如何让居民拿到归还凭证？");
        assert_eq!(step["fields"]["期望结果"], "用户指定的目标");
    }
}
