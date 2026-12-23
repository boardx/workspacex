//! An outcome is a separate fact from a participant's expectation or prototype
//! feedback. Never let generated prose fill a gap the team marked as pending.
use serde_json::Value;

fn supplied(value: &str) -> bool {
    !matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "" | "待补" | "待补充" | "未提供" | "暂无" | "tbd" | "n/a" | "not provided"
    )
}

fn heading(line: &str) -> Option<(usize, &str)> {
    let line = line.trim_start();
    let level = line.bytes().take_while(|b| *b == b'#').count();
    if !(1..=6).contains(&level) || !line[level..].starts_with(char::is_whitespace) {
        return None;
    }
    Some((level, line[level..].trim()))
}

fn is_reflection_title(name: &str) -> bool {
    name.contains("团队反思")
        || name.contains("复盘与反思")
        || name.to_ascii_lowercase().contains("team reflection")
}

pub(super) fn ground_outcomes(ws: &Value, markdown: String, en: bool) -> String {
    let fact = |id: &str| {
        ws.pointer(&format!("/report/facts/{id}"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
    };
    let progress = fact("4.6");
    let outcomes = fact("5.2");
    if supplied(outcomes) && supplied(progress) {
        return markdown;
    }
    let mut replace_level = None;
    let mut replaced = false;
    let mut reflection = false;
    let mut lines = Vec::new();
    for line in markdown.lines() {
        let title = heading(line);
        let is_reflection = title.is_some_and(|(_, name)| is_reflection_title(name));
        reflection |= is_reflection;
        if let Some(level) = replace_level {
            // Smaller models sometimes nest the final chapter under results.
            if let Some((next, name)) = title {
                if is_reflection && next > level {
                    lines.push(format!("{} {name}", "#".repeat(level)));
                    replace_level = None;
                    continue;
                }
            }
            if !matches!(title, Some((next, _)) if next <= level) {
                continue;
            }
            replace_level = None;
        }
        lines.push(line.to_owned());
        if let Some((level, name)) = title {
            let lower = name.to_ascii_lowercase();
            if ![
                "成果与影响",
                "成果及影响",
                "项目成效",
                "成效与证据",
                "成果和影响",
                "outcomes and impact",
                "outcomes & impact",
                "results and impact",
                "implementation & evidence",
            ]
            .iter()
            .any(|label| lower.contains(label))
            {
                continue;
            }
            replaced = true;
            replace_level = Some(level);
            let display = |v: &str| {
                if supplied(v) {
                    v.split_whitespace().collect::<Vec<_>>().join(" ")
                } else if en {
                    "TBD".to_owned()
                } else {
                    "待补".to_owned()
                }
            };
            let progress = display(progress);
            let outcomes = display(outcomes);
            lines.push(String::new());
            lines.push(if en {
                format!("Pilot progress: {progress}. Evidence of outcomes: {outcomes}.")
            } else if progress == "待补" && outcomes == "待补" {
                "实施进展和成效证据均待补充。现有记录仅反映原型试用情况。".to_owned()
            } else if progress == "待补" {
                format!("实施进展待补充。已记录的成效证据为「{outcomes}」。")
            } else {
                format!("已记录的实施进展为「{progress}」。成效证据待补充。")
            });
            if let Some(feedback) = ws
                .pointer("/steps/5/fields/现场反馈")
                .and_then(Value::as_str)
                .filter(|s| supplied(s))
            {
                let text = display(feedback);
                lines.push(String::new());
                lines.push(if en {
                    format!("Prototype test notes: {text}")
                } else {
                    format!(
                        "原型试用记录\n\n{}",
                        text.replace("。；", "。\n\n").replace("？；", "？\n\n")
                    )
                });
            }
            lines.push(String::new());
        }
    }
    // When the team has not supplied results, the iteration card is a
    // proposal. A generated reflection must not turn it into a completed test.
    let action = ws
        .pointer("/steps/5/fields/本轮改进")
        .and_then(Value::as_str)
        .filter(|v| supplied(v))
        .map(|v| v.split_whitespace().collect::<Vec<_>>().join(" "));
    let pending = match (en, action) {
        (false, Some(change)) => format!("第六步记录的改进建议为「{change}」\n\n复测结果与团队反思待补充。"),
        (true, Some(change)) => format!("Proposed change from step 6: {change}\n\nRetest results and team reflection remain TBD."),
        (false, None) => "团队反思待补充。".to_owned(),
        (true, None) => "Team reflection remains TBD.".to_owned(),
    };
    if reflection {
        if let Some((start, level)) = lines.iter().enumerate().find_map(|(i, line)| {
            let (level, name) = heading(line)?;
            is_reflection_title(name).then_some((i + 1, level))
        }) {
            let end = (start..lines.len())
                .find(|&i| heading(&lines[i]).is_some_and(|(h, _)| h <= level))
                .unwrap_or(lines.len());
            let body = lines[start..end].join(" ").to_ascii_lowercase();
            if body.trim().is_empty()
                || [
                    "已经上线",
                    "已上线",
                    "验证了",
                    "已验证",
                    "进行了改进",
                    "已完成改进",
                    "有效解决了",
                    "成功解决了",
                    "显著提高",
                    "显著提升",
                    "成功上线",
                    "we validated",
                    "we verified",
                    "we implemented",
                    "we launched",
                    "was deployed",
                    "has been deployed",
                    "validated the accuracy",
                ]
                .iter()
                .any(|marker| body.contains(marker))
            {
                lines.splice(start..end, [String::new(), pending, String::new()]);
                replaced = true;
            }
        }
    } else if replaced
        && lines
            .iter()
            .filter(|l| matches!(heading(l), Some((2, _))))
            .count()
            == 5
    {
        lines.push(String::new());
        lines.push(if en {
            "## Team Reflection".to_owned()
        } else {
            "## 团队反思".to_owned()
        });
        lines.push(String::new());
        lines.push(pending);
    }
    if replaced {
        lines.join("\n").trim_end().to_owned()
    } else {
        markdown
    }
}

#[cfg(test)]
mod tests {
    use super::ground_outcomes;
    use serde_json::json;

    #[test]
    fn pending_outcomes_cannot_turn_a_prototype_into_a_successful_launch() {
        let ws = json!({"report":{"facts":{"4.6":"待补","5.2":"待补"}},
                        "steps":[{},{},{},{},{},{"fields":{"现场反馈":"我以为已经提交了。"}}]});
        for label in ["成果与影响", "五、成果与影响"] {
            let input = format!("## {label}\n系统上线后明显节省时间。\n### 数据\n节约一半。\n## 团队反思\n继续测试。");
            let output = ground_outcomes(&ws, input, false);
            assert!(!output.contains("上线") && !output.contains("一半"));
            assert!(output.contains("待补") && output.contains("我以为已经提交了。"));
            assert!(output.ends_with("## 团队反思\n继续测试。"));
        }
    }

    #[test]
    fn keeps_nested_reflection_and_fills_an_omitted_chapter_from_the_iteration_card() {
        let ws = json!({"report":{"facts":{"5.2":"待补"}}, "steps":[{},{},{},{},{},{"fields":{"本轮改进":"复测入口提示"}}]});
        let five =
            "## 项目背景\n## 团队介绍\n## 用户与问题\n## 项目过程\n## 成果与影响\n未核实的结果";
        let fixed = ground_outcomes(&ws, five.into(), false);
        assert_eq!(fixed.lines().filter(|l| l.starts_with("## ")).count(), 6);
        assert!(fixed.contains("复测入口提示") && fixed.contains("团队反思待补充"));
        let nested = ground_outcomes(&ws, format!("{five}\n### 团队反思\n保留这条反思"), false);
        assert_eq!(nested.matches("团队反思").count(), 1);
        assert!(nested.ends_with("## 团队反思\n保留这条反思"));
    }

    #[test]
    fn a_proposed_change_is_not_proof_of_a_completed_retest() {
        let ws = json!({"report":{"facts":{"4.6":"待补","5.2":"待补"}}, "steps":[{},{},{},{},{},{"fields":{"本轮改进":"增加图例"}}]});
        let raw = "## 五、成果与影响\n原型\n## 六、团队反思\n我们验证了易用性，并进行了改进。\n## 附录\n保留记录";
        let fixed = ground_outcomes(&ws, raw.into(), false);
        assert!(fixed.contains("增加图例") && fixed.contains("复测结果与团队反思待补充"));
        assert!(!fixed.contains("验证了") && fixed.ends_with("保留记录"));
        let neutral = "## 团队反思\n下轮需要多听取意见。";
        assert_eq!(ground_outcomes(&ws, neutral.into(), false), neutral);
    }

    #[test]
    fn preserve_provided_evidence_and_unrelated_sections() {
        let mut ws = json!({"report":{"facts":{"4.6":"Prototype trial","5.2":"TBD"}}});
        let raw = "## 5. Prototype & Storyboard\nDraft\n### Outcomes and impact\nFully launched.";
        let result = ground_outcomes(&ws, raw.into(), true);
        assert!(
            result.contains("Draft")
                && result.contains("Prototype trial")
                && result.contains("TBD")
        );
        assert!(!result.contains("Fully launched"));
        ws["report"]["facts"]["5.2"] = json!("Survey results");
        assert_eq!(ground_outcomes(&ws, raw.into(), true), raw);
    }
}
