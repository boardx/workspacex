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

fn claims_result(text: &str) -> bool {
    let body = text.to_ascii_lowercase();
    [
        "已经上线",
        "已上线",
        "验证了",
        "已验证",
        "进行了改进",
        "已完成改进",
        "解决了",
        "已解决",
        "已经解决",
        "验证通过",
        "得到验证",
        "已经实现",
        "已实现",
        "实际成果",
        "实际成效",
        "已经取得",
        "取得了",
        "we achieved",
        "our results show",
        "显著提高",
        "显著提升",
        "成功上线",
        "we solved",
        "we resolved",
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
}

fn field(ws: &Value, step: usize, key: &str) -> Option<String> {
    ws["steps"][step]["fields"][key]
        .as_str()
        .filter(|v| supplied(v))
        .map(|v| v.split_whitespace().collect::<Vec<_>>().join(" "))
}

// Without implementation or impact evidence, a proposed experience cannot
// establish where the original problem occurred or what the user experienced.
fn recorded_problem(ws: &Value, title: &str) -> Option<String> {
    if ws["steps"][0]["confirmed"] != true {
        return None;
    }
    let lower = title.to_ascii_lowercase();
    let background = title.contains("项目背景") || lower.contains("project background");
    let users = title.contains("用户与问题")
        || lower.contains("user empathy & insights")
        || lower.contains("user empathy and insights");
    if !background && !users {
        return None;
    }
    let user = field(ws, 0, "目标用户")?;
    let context = field(ws, 0, "具体场景")?;
    let problem = field(ws, 0, "遇到的问题")?;
    if background {
        return Some(if title.contains("项目背景") {
            format!("本项目关注「{user}」。问题方向卡记录的场景为「{context}」。")
        } else {
            format!("Target users: {user}\n\nRecorded context: {context}")
        });
    }
    let zh = title.contains("用户与问题");
    let mut notes = if zh {
        format!("「{user}」遇到的问题是「{problem}」。")
    } else {
        format!("Reported difficulty for {user}: {problem}")
    };
    if ws["steps"][1]["confirmed"] == true {
        if let Some(quote) = field(ws, 1, "一句原话") {
            notes.push_str(if zh {
                "\n\n访谈原话："
            } else {
                "\n\nInterview quote: "
            });
            notes.push_str(&quote);
        }
    }
    Some(notes)
}

// A prototype's stated purpose describes what to test, not a test result.
fn prototype_notes(ws: &Value, en: bool) -> String {
    let mut notes = Vec::new();
    if let Some(purpose) = field(ws, 4, "原型用途") {
        notes.push(if en {
            format!("Prototype objective: {purpose}")
        } else {
            format!("原型用途为「{purpose}」")
        });
    }
    if let Some(description) = field(ws, 4, "展示图说明") {
        notes.push(if en {
            format!("Prototype description: {description}")
        } else {
            format!("原型展示说明为「{description}」")
        });
    }
    if notes.is_empty() {
        return if en {
            "Prototype details remain TBD."
        } else {
            "原型说明待补充。"
        }
        .to_owned();
    }
    notes.join("\n\n")
}

// Schedule labels describe what was planned; they are not elapsed times.
fn recorded_process(ws: &Value) -> Option<String> {
    if ws["steps"][3]["confirmed"] != true || ws["steps"][4]["confirmed"] != true {
        return None;
    }
    let labels = ws
        .pointer("/steps/3/activityLogs")?
        .as_array()?
        .iter()
        .filter_map(|log| log["title"].as_str())
        .filter(|label| supplied(label))
        .map(|label| label.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>();
    if labels.is_empty() {
        return None;
    }
    Some(format!(
        "讨论安排为「{}」。\n\n{}",
        labels.join("」和「"),
        prototype_notes(ws, false)
    ))
}

// In the Chinese outline the team is its own chapter. Membership does not
// imply responsibilities. A model may also echo the input notes as chapter 7.
fn normalize_chapters(
    ws: &Value,
    markdown: String,
    pending_roles: bool,
    pending_results: bool,
) -> String {
    let mut chapters = 0;
    let mut complete_outline = false;
    let mut skipping = false;
    let mut changed = false;
    let mut lines = Vec::new();
    for line in markdown.lines() {
        if let Some((level, title)) = heading(line) {
            if level <= 2 {
                skipping = false;
            }
            if level == 2 {
                // The model can append arbitrary source keys as extra chapters.
                // Once the six-part outline ends in reflection, the remaining
                // peer headings are not part of the requested synthesis.
                if complete_outline {
                    changed = true;
                    break;
                }
                if chapters >= 6
                    && matches!(
                        title
                            .trim_end_matches(['：', ':'])
                            .to_ascii_lowercase()
                            .as_str(),
                        "线下小组讨论录音摘要"
                            | "小组讨论录音摘要"
                            | "discussion highlights"
                            | "discussionhighlights"
                    )
                {
                    skipping = true;
                    changed = true;
                    continue;
                }
                chapters += 1;
                complete_outline = chapters == 6 && is_reflection_title(title);
                if pending_results {
                    let evidence = if title.contains("项目过程") {
                        recorded_process(ws)
                    } else {
                        recorded_problem(ws, title)
                    };
                    if let Some(notes) = evidence {
                        lines.extend([line.to_owned(), String::new(), notes, String::new()]);
                        skipping = true;
                        changed = true;
                        continue;
                    }
                }
                if title.contains("团队介绍") && pending_roles {
                    let mut info = Vec::new();
                    for (key, label) in [("teamName", "小组"), ("members", "成员")] {
                        if let Some(value) = ws[key].as_str().filter(|s| supplied(s)) {
                            let value = value.split_whitespace().collect::<Vec<_>>().join(" ");
                            info.push(format!("{label}为「{value}」。"));
                        }
                    }
                    info.push("团队分工待补充。".to_owned());
                    lines.extend([line.to_owned(), String::new(), info.join(""), String::new()]);
                    skipping = true;
                    changed = true;
                    continue;
                }
            }
        }
        if !skipping {
            lines.push(line.to_owned());
        }
    }
    if changed {
        lines.join("\n").trim_end().to_owned()
    } else {
        markdown
    }
}

pub(super) fn ground_outcomes(ws: &Value, markdown: String, en: bool) -> String {
    let fact = |id: &str| {
        ws.pointer(&format!("/report/facts/{id}"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
    };
    // Old workshops can have separate roles (2.2), or no team question.
    let pending_roles = ws
        .pointer("/report/facts/2.2")
        .or_else(|| ws.pointer("/report/facts/2.1"))
        .and_then(Value::as_str)
        .is_some_and(|s| !supplied(s));
    let progress = fact("4.6");
    let outcomes = fact("5.2");
    let pending_results = !supplied(progress) && !supplied(outcomes);
    let markdown = normalize_chapters(ws, markdown, pending_roles, pending_results);
    if supplied(outcomes) && supplied(progress) {
        return markdown;
    }
    let mut replace_level = None;
    let mut replaced = false;
    let mut reflection = false;
    let mut has_outcomes = false;
    let mut lines = Vec::new();
    let mut process_level = None;
    let mut cited_prototype = false;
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
        // Guard generated process prose too, but leave following chapters,
        // notes and the supplied outcome evidence intact.
        if let Some((level, name)) = title {
            let lower = name.to_ascii_lowercase();
            if name.contains("项目过程")
                || lower.contains("prototype & storyboard")
                || lower.contains("prototype and storyboard")
            {
                process_level = Some(level);
                cited_prototype = false;
            } else if process_level.is_some_and(|h| level <= h) || is_reflection {
                process_level = None;
            }
        } else if process_level.is_some() && claims_result(line) {
            if !cited_prototype {
                lines.push(prototype_notes(ws, en));
                cited_prototype = true;
            }
            replaced = true;
            continue;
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
            process_level = None;
            has_outcomes = true;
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
                "实施进展和成效证据均待补充。".to_owned()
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
    let action = field(ws, 5, "本轮改进").or_else(|| field(ws, 5, "优先改进项"));
    // A confirmed iteration card states what to try next. Without a recorded
    // outcome, it cannot establish that the group was satisfied.
    let use_iteration = pending_results && action.is_some() && ws["steps"][5]["confirmed"] == true;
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
            let body = lines[start..end].join(" ");
            if use_iteration || body.trim().is_empty() || claims_result(&body) {
                let pending = if en
                    && lines[start - 1]
                        .to_ascii_lowercase()
                        .contains("testing feedback")
                {
                    match field(ws, 5, "现场反馈") {
                        Some(feedback) => format!("Prototype test notes: {feedback}\n\n{pending}"),
                        None => pending,
                    }
                } else {
                    pending
                };
                lines.splice(start..end, [String::new(), pending, String::new()]);
                replaced = true;
            }
        }
    } else if has_outcomes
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
    fn pending_results_keep_the_original_context_and_confirmed_interview() {
        let mut ws = json!({"report":{"facts":{"4.6":"待补","5.2":"待补"}}, "steps":[
            {"confirmed":true,"fields":{"目标用户":"借阅者","具体场景":"在家查询馆藏","遇到的问题":"不知道哪家分馆有书"}},
            {"confirmed":true,"fields":{"一句原话":"我打了三次电话。"}}]});
        let raw = "## 一、项目背景\n在柜台等候。\n## 二、团队介绍\n读书组\n## 三、用户与问题\n### 用户体验\n新索引让借阅者直接找到书。\n## 四、项目过程\n讨论索引设计。";
        let fixed = ground_outcomes(&ws, raw.into(), false);
        for fact in [
            "借阅者",
            "在家查询馆藏",
            "不知道哪家分馆有书",
            "我打了三次电话。",
            "读书组",
            "讨论索引设计。",
        ] {
            assert!(fixed.contains(fact));
        }
        assert!(!fixed.contains("柜台") && !fixed.contains("直接找到书"));
        assert_eq!(ground_outcomes(&ws, fixed.clone(), false), fixed);
        ws["steps"][0]["confirmed"] = json!(false);
        assert_eq!(ground_outcomes(&ws, raw.into(), false), raw);
    }

    #[test]
    fn pending_english_report_keeps_hmw_and_excludes_unconfirmed_quotes() {
        let mut ws = json!({"report":{"facts":{"4.6":"TBD","5.2":"TBD"}}, "steps":[
            {"confirmed":true,"fields":{"目标用户":"Readers","具体场景":"Searching from home","遇到的问题":"Branch unknown"}},
            {"confirmed":false,"fields":{"一句原话":"Draft quote"}}]});
        let raw = "## 1. Project Background\nAt the desk.\n## 2. User Empathy & Insights\nReaders can now find books.\n## 3. Problem Definition (HMW)\nHow might we help?";
        let fixed = ground_outcomes(&ws, raw.into(), true);
        assert!(fixed.contains("Readers") && fixed.contains("Searching from home"));
        assert!(fixed.contains("Branch unknown") && fixed.ends_with("How might we help?"));
        assert!(
            !fixed.contains("desk") && !fixed.contains("can now") && !fixed.contains("Draft quote")
        );
        ws["report"]["facts"]["4.6"] = json!("Pilot started");
        assert_eq!(ground_outcomes(&ws, raw.into(), true), raw);
        ws["report"]["facts"]["4.6"] = json!("TBD");
        ws["steps"][0]["fields"]["具体场景"] = json!("TBD");
        assert_eq!(ground_outcomes(&ws, raw.into(), true), raw);
    }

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
    fn distinguish_a_design_goal_from_achieved_results_outside_the_impact_chapter() {
        let ws = json!({"report":{"facts":{"4.6":"待补","5.2":"待补"}},
            "steps":[{},{},{},{},{"fields":{"原型用途":"验证阅读速度","展示图说明":"短句提示"}},
                     {"fields":{"本轮改进":"对比两种字号"}}]});
        let input = "## 四、项目过程\n此系统验证了准确性和用户接受度。\n### 补充材料\n保留照片\n## 五、成果与影响\n不确定\n## 六、团队反思\n大家解决了关键阻碍。";
        let output = ground_outcomes(&ws, input.into(), false);
        assert!(!output.contains("验证了") && !output.contains("解决了"));
        assert!(output.contains("验证阅读速度") && output.contains("短句提示"));
        assert!(output.contains("对比两种字号") && output.contains("保留照片"));
    }

    #[test]
    fn keep_english_feedback_when_correcting_an_unverified_outcome() {
        let ws = json!({"steps":[{},{},{},{},{"fields":{"原型用途":"Test readability"}},
            {"fields":{"本轮改进":"Try a larger font","现场反馈":"The label is small."}}]});
        let input = "## 4. Ideation & Concept Selection\nTwo sketches.\n## 5. Prototype & Storyboard\nWe verified the improvement.\n## 6. Testing Feedback & Team Reflection\nWe solved the underlying problem.";
        let output = ground_outcomes(&ws, input.into(), true);
        assert!(!output.contains("verified") && !output.contains("solved"));
        assert!(output.contains("Two sketches.") && output.contains("Test readability"));
        assert!(output.contains("The label is small.") && output.contains("Try a larger font"));
    }

    #[test]
    fn pending_roles_and_copied_input_are_not_report_facts() {
        let mut ws = json!({"report":{"facts":{"2.1":"待补","4.6":"待补","5.2":"待补"}},
            "teamName":"设计组","members":"甲、乙"});
        let raw = "## 项目背景\n背景\n## 二、团队介绍\n甲负责采访，乙负责设计。\n## 用户与问题\n需求\n## 项目过程\n草图\n## 成果与影响\n待补\n## 团队反思\n实际成果是所有人准时到达。\n## 线下小组讨论录音摘要\n原始素材\n## 现场反馈\n重复的记录\n## 测试目标\n重复的目标";
        let fixed = ground_outcomes(&ws, raw.to_string(), false);
        assert!(fixed.contains("设计组") && fixed.contains("甲、乙") && fixed.contains("分工待补"));
        assert!(
            !fixed.contains("负责") && !fixed.contains("所有人准时") && !fixed.contains("原始素材")
        );
        assert_eq!(fixed.lines().filter(|s| s.starts_with("## ")).count(), 6);
        assert_eq!(ground_outcomes(&ws, fixed.clone(), false), fixed);
        ws["report"]["facts"]["2.1"] = json!("甲负责采访，乙负责设计。");
        assert!(ground_outcomes(&ws, raw.to_owned(), false).contains("甲负责采访"));
        ws["report"]["facts"]["2.1"] = json!("待补");
        ws["report"]["facts"]["2.2"] = json!("甲负责采访");
        assert!(ground_outcomes(&ws, raw.to_owned(), false).contains("甲负责采访"));
    }

    #[test]
    fn missing_roles_are_independent_of_outcome_evidence() {
        let ws = json!({"report":{"facts":{"2.1":"待补","4.6":"已试用","5.2":"现场记录"}}});
        let raw = "## 团队介绍\n虚构分工\n## 成果与影响\n现场记录\n## 附录\n补充材料";
        let fixed = ground_outcomes(&ws, raw.into(), false);
        assert!(fixed.contains("分工待补") && !fixed.contains("虚构分工"));
        assert!(fixed.ends_with("## 成果与影响\n现场记录\n## 附录\n补充材料"));
    }

    #[test]
    fn use_confirmed_session_titles_and_iteration_instead_of_invented_durations_and_sentiment() {
        let ws = json!({"report":{"facts":{"4.6":"待补","5.2":"待补"}},
            "steps":[{},{},{},{"confirmed":true,"activityLogs":[{"title":"小组讨论 30 分钟"}]},
                {"confirmed":true,"fields":{"原型用途":"测试字体大小","展示图说明":"两个字号"}},
                {"confirmed":true,"fields":{"本轮改进":"增加文字对比度"}}]});
        let input = "## 四、项目过程\n### 讨论（20分钟）\n没有记录的判断\n## 五、成果与影响\n无\n## 六、团队反思\n团队对项目的成功感到满意。";
        let out = ground_outcomes(&ws, input.to_owned(), false);
        assert!(out.contains("小组讨论 30 分钟") && out.contains("测试字体大小"));
        assert!(out.contains("增加文字对比度") && out.contains("反思待补"));
        assert!(!out.contains("成功感到满意") && !out.contains("20分钟"));
        assert_eq!(ground_outcomes(&ws, out.clone(), false), out);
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
