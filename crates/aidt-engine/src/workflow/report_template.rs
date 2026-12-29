//! Offline report. Keep human statements, proposed designs and observed
//! outcomes separate. Legacy records may have only a flat feedback string.
use serde_json::Value;

fn field(ws: &Value, step: usize, key: &str) -> String {
    let raw = ws["steps"][step]["fields"][key]
        .as_str()
        .unwrap_or("")
        .trim();
    if matches!(key, "一句话点子" | "展示图说明") {
        if let Some((a, b)) = raw.split_once(['：', ':']) {
            if a.trim() == b.trim() {
                return a.trim().to_owned();
            }
        }
    }
    raw.to_owned()
}

fn testing(ws: &Value, en: bool) -> String {
    let grid = &ws["steps"][5]["feedbackGrid"];
    let mut lines = Vec::new();
    let labels = if en {
        ["What worked", "Friction points", "Questions", "New ideas"]
    } else {
        ["有效亮点", "操作卡点", "用户疑问", "新点子"]
    };
    for (key, label) in ["positive", "negative", "question", "newIdea"]
        .into_iter()
        .zip(labels)
    {
        if let Some(value) = grid[key].as_str().map(str::trim).filter(|s| !s.is_empty()) {
            lines.push(format!("- {label} · {value}"));
        }
    }
    if lines.is_empty() {
        let raw = field(ws, 5, "现场反馈");
        let raw = if raw.is_empty() {
            field(ws, 5, "测试发现")
        } else {
            raw
        };
        if !raw.is_empty() {
            lines.push(format!(
                "- {} · {raw}",
                if en { "Feedback" } else { "现场反馈" }
            ))
        }
    }
    for (key, en_label) in [
        ("测试计时", "Timing"),
        ("本轮改进", "Proposed improvement"),
        ("迭代分工", "Iteration plan"),
    ] {
        let v = field(ws, 5, key);
        let v = if key == "本轮改进" && v.is_empty() {
            field(ws, 5, "优先改进项")
        } else {
            v
        };
        for entry in v.lines().filter(|line| !line.trim().is_empty()) {
            lines.push(format!("- {} · {entry}", if en { en_label } else { key }))
        }
    }
    let goal = field(ws, 5, "测试目标");
    if !goal.is_empty() {
        lines.push(format!(
            "- {} · {goal}",
            if en { "Retest against" } else { "复测目标" }
        ))
    }
    if lines.is_empty() {
        if en {
            "TBD".into()
        } else {
            "待补".into()
        }
    } else {
        lines.join("\n")
    }
}

pub(super) fn build(ws: &Value, is_en: bool) -> String {
    let tbd = if is_en { "TBD" } else { "待补" };
    let get = |step, key: &str| field(ws, step, key);
    let get_or_tbd = |step, key: &str| {
        let v = get(step, key);
        if v.is_empty() {
            tbd.to_string()
        } else {
            v
        }
    };
    let fact = |key: &str| {
        ws["report"]["facts"][key]
            .as_str()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .unwrap_or(tbd)
            .to_owned()
    };
    let title = ws["title"]
        .as_str()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .unwrap_or(if is_en {
            "Design Thinking Workshop"
        } else {
            "设计思维工作坊"
        })
        .replace(['\r', '\n'], " ");
    let team = ws["teamName"].as_str().unwrap_or("");
    let members = ws["members"].as_str().unwrap_or("");
    let topic = ws["steps"][0]["chosen"].as_str().unwrap_or(tbd);
    let hmw = ws["steps"][2]["hmwChoice"].as_str().unwrap_or(tbd);
    // Exported Markdown can circulate independently of the project. Use an
    // immutable, date-based edition label, including the selected prototype.
    let stamp = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S UTC");
    let mut edition = if is_en {
        format!("Report version {stamp}")
    } else {
        format!("报告版本 {stamp}")
    };
    if !team.trim().is_empty() {
        edition = format!("{} · {edition}", team.trim().replace(['\r', '\n'], " "));
    }
    let prototype = &ws["steps"][4];
    if let Some(version) = prototype["prototypeGallery"]
        .as_array()
        .and_then(|versions| {
            versions.iter().find(|item| {
                item["id"].is_string() && item["id"] == prototype["selectedPrototypeId"]
            })
        })
        .and_then(|item| item["version"].as_u64())
    {
        edition.push_str(if is_en {
            " · Prototype V"
        } else {
            " · 原型 V"
        });
        edition.push_str(&version.to_string());
    }
    let goal = get_or_tbd(5, "测试目标");
    let desired = get(2, "期望结果");
    let outcome = if goal != tbd {
        goal.clone()
    } else if matches!(
        desired.as_str(),
        "" | "3步内轻松完成目标并获得安心感"
            | "Finish the task within 3 clear steps with confidence"
    ) {
        tbd.to_string()
    } else {
        desired
    };
    let behavior = match get(1, "观察到的行为") {
        value if !value.is_empty() => value,
        _ => tbd.to_owned(),
    };
    let feedback = testing(ws, is_en);
    // The desktop form collects members and roles together in 2.1. Older
    // workshops may have a separate roles answer in 2.2, which takes priority.
    let combined_roles = ws.pointer("/report/facts/2.2").is_none()
        && ws
            .pointer("/report/facts/2.1")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty() && !matches!(s.trim(), "待补" | "TBD"));
    let roles = || fact(if combined_roles { "2.1" } else { "2.2" });
    let roster = || {
        if !members.trim().is_empty() {
            if is_en {
                format!("Team Members: {members}")
            } else {
                format!("小组成员：{members}")
            }
        } else if !combined_roles {
            fact("2.1")
        } else if !team.trim().is_empty() {
            if is_en {
                format!("Team: {team}")
            } else {
                format!("小组：{team}")
            }
        } else if is_en {
            "See team roles below".to_string()
        } else {
            "成员信息见下方分工说明。".to_string()
        }
    };

    let count = ws["steps"]
        .as_array()
        .map(|steps| {
            steps
                .iter()
                .take(6)
                .filter(|step| step["confirmed"] == true)
                .count()
        })
        .unwrap_or(0);
    let progress = if is_en {
        "Confirmed design activities"
    } else {
        "已确认设计环节"
    };
    edition.push_str(&format!(" · {progress} {count} / 6"));
    let team_header = if team.trim().is_empty() {
        title.clone()
    } else {
        format!("{team} · {title}")
    };
    let get = get_or_tbd;
    let role = get(0, "目标用户");
    let quote = get(1, "一句原话");
    let testimony = match (role == tbd, quote == tbd) {
        (_, true) => "访谈原话待补。".to_owned(),
        (true, false) => format!("受访者在访谈中提到「{quote}」。"),
        (false, false) => format!("受访者是{role}，在访谈中提到「{quote}」。"),
    };
    let background = if !combined_roles && fact("2.1") != tbd && !members.trim().is_empty() {
        fact("2.1")
    } else if !combined_roles && fact("2.1") != tbd {
        String::new()
    } else if members.trim().is_empty() {
        "成员名单及专业背景待补。".to_owned()
    } else {
        "专业背景待补。".to_owned()
    };

    let template = if is_en {
        &templates().en
    } else {
        &templates().zh
    };
    let mut markdown = interpolate(&template.join("\n\n"), |key| match key {
        "title" => title.clone(),
        "team_header" => team_header.clone(),
        "edition" => edition.clone(),
        "topic" if !topic.trim().is_empty() => topic.to_owned(),
        "hmw" if !hmw.trim().is_empty() => hmw.to_owned(),
        "topic" | "hmw" => tbd.to_owned(),
        "outcome" => outcome.clone(),
        "goal" => goal.clone(),
        "feedback" => feedback.clone(),
        "behavior" => behavior.clone(),
        "testimony" => testimony.clone(),
        "background" => background.clone(),
        "roster" => roster(),
        "roles" => roles(),
        _ => match key.split_once(':') {
            Some(("fact", name)) => fact(name),
            Some(("step", path)) => path
                .split_once(':')
                .and_then(|(i, field)| i.parse::<usize>().ok().map(|n| get(n, field)))
                .unwrap_or_else(|| tbd.to_owned()),
            _ => {
                debug_assert!(false, "unknown template field {key}");
                tbd.to_owned()
            }
        },
    });
    append_evidence(ws, &mut markdown, is_en, tbd);
    markdown
}

// Keep the printable chapter order and wording in the same source as Web.
#[derive(serde::Deserialize)]
struct Templates {
    en: Vec<String>,
    zh: Vec<String>,
}

fn templates() -> &'static Templates {
    static TEMPLATES: std::sync::OnceLock<Templates> = std::sync::OnceLock::new();
    TEMPLATES.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../../apps/aidt-studio/public/assets/aidt-report-templates.json"
        ))
        .expect("invalid AIDT report templates")
    })
}

// Scan only the trusted source, never expand a placeholder inside a user's quote.
fn interpolate(mut template: &str, resolve: impl Fn(&str) -> String) -> String {
    let mut result = String::with_capacity(template.len());
    while let Some((before, rest)) = template.split_once('{') {
        let Some((key, after)) = rest.split_once('}') else {
            break;
        };
        result.push_str(before);
        result.push_str(&resolve(key));
        template = after;
    }
    result.push_str(template);
    result
}

fn append_evidence(ws: &Value, markdown: &mut String, en: bool, tbd: &str) {
    let labels = if en {
        ["Additional evidence", "Interviewee", "Quote", "Observation"]
    } else {
        ["补充资料", "受访者", "一句原话", "观察到的行为"]
    };
    let mut notes = vec![];
    if let Some(participants) = ws["steps"][1]["interviews"].as_array() {
        for person in participants {
            let value = |key: &str| person[key].as_str().unwrap_or("").trim();
            let name = value("interviewee");
            let quote = value("selectedQuote");
            let mut observed = value("behavior");
            if observed.is_empty() {
                observed = value("context")
            }
            if quote.is_empty() && observed.is_empty() {
                continue;
            }
            if participants.len() == 1
                && name == field(ws, 1, "访谈对象")
                && (quote.is_empty() || quote == field(ws, 1, "一句原话"))
                && (observed.is_empty()
                    || observed == field(ws, 1, "观察到的行为")
                    || observed == field(ws, 1, "当时情境"))
            {
                continue;
            }
            notes.push(format!(
                "- {} · {}",
                labels[1],
                if name.is_empty() { tbd } else { name }
            ));
            for (label, raw) in [(labels[2], quote), (labels[3], observed)] {
                if !raw.is_empty() {
                    notes.push(format!("  - {label} · {raw}"));
                }
            }
        }
    }
    if let Some(facts) = ws["report"]["facts"].as_object() {
        let mut extra: Vec<_> = facts
            .iter()
            .filter_map(|(key, value)| {
                let v = value.as_str()?.trim();
                (!v.is_empty() && !matches!(key.as_str(), "2.1" | "2.2" | "4.6" | "5.2"))
                    .then_some((key, v))
            })
            .collect();
        extra.sort_unstable();
        notes.extend(extra.iter().map(|(key, v)| format!("- {key} · {v}")));
    }
    if !notes.is_empty() {
        markdown.push_str(&format!("\n\n## {}\n\n{}", labels[0], notes.join("\n")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn dual_language_template_does_not_process_user_text_as_markup_slots() {
        let ws = json!({"title":"{feedback}", "steps":[{"confirmed":true},{"interviews":[
          {"interviewee":"阿明","selectedQuote":"{title}","transcript":"PRIVATE"},
          {"interviewee":"小方","behavior":"排队等候"}
        ]},{},{},{"selectedPrototypeId":"chosen","prototypeGallery":[{"id":"chosen","version":3}]},{}],
        "report":{"facts":{"other":"other evidence","4.6":"unique status"}}});
        for en in [false, true] {
            let text = build(&ws, en);
            assert!(text.contains(" · {feedback}") && text.contains(" · {title}"));
            assert!(text.contains(" V3 · ") && text.contains("1 / 6"));
            assert!(text.contains("阿明") && text.contains("小方") && text.contains("排队等候"));
            assert_eq!(text.matches("unique status").count(), 1);
            assert!(text.ends_with("- other · other evidence"));
            assert!(!text.contains("PRIVATE") && !text.contains("{step:"));
        }
    }
}
