//! Pin Step 04 rankings to participant input, never to a generated summary.
use serde_json::Value;

#[derive(Debug, PartialEq)]
pub(super) struct Choice {
    pub title: String,
    pub votes: Option<u32>,
}

fn count(n: &str) -> Option<u32> {
    let digit = |c| {
        "一二三四五六七八九"
            .chars()
            .position(|x| x == c)
            .map(|i| 1 + i as u32)
    };
    let value = match n.chars().collect::<Vec<_>>().as_slice() {
        ['两'] => 2,
        ['十'] => 10,
        ['十', b] => 10 + digit(*b)?,
        [a, '十'] => 10 * digit(*a)?,
        [a, '十', b] => 10 * digit(*a)? + digit(*b)?,
        [c] if !c.is_ascii_digit() => digit(*c)?,
        _ => n.parse().ok()?,
    };
    (value > 0).then_some(value)
}

// Accept only an unambiguous tally in one round. Never pool votes across recordings.
fn tally(text: &str) -> Result<Option<Vec<Choice>>, ()> {
    let mut choices = vec![];
    for part in text.split(['，', ',', '、', '。', '；', ';', '\n', '！', '!']) {
        let part = part.trim();
        let Some((before, after)) = part.rsplit_once('票') else {
            continue;
        };
        let before = before.trim_end();
        let name = before
            .trim_end_matches(|c: char| c.is_ascii_digit() || "一二两三四五六七八九十".contains(c));
        if name == before {
            continue;
        }
        let votes = count(&before[name.len()..]).ok_or(())?;
        let name = name.rsplit_once("投票").map_or(name, |(_, s)| {
            s.strip_prefix("结果是")
                .or_else(|| s.strip_prefix("结果"))
                .unwrap_or(s)
        });
        let name = name
            .trim_matches([' ', ':', '：', '「', '」', '“', '”'])
            .trim_end_matches("获得")
            .trim_end_matches('得')
            .trim();
        if name.is_empty()
            || name.chars().count() > 40
            || !after.trim().is_empty()
            || name.contains(['票', '?', '？', '~', '-', '至'])
            || [
                "大概",
                "差不多",
                "至少",
                "最多",
                "好像",
                "可能",
                "约",
                "或者",
                "还是",
            ]
            .iter()
            .any(|w| name.contains(w))
            || choices
                .iter()
                .any(|c: &Choice| c.title == name || c.votes == Some(votes))
        {
            return Err(());
        }
        choices.push(Choice {
            title: name.to_string(),
            votes: Some(votes),
        });
    }
    match choices.len() {
        0 => Ok(None),
        3 => {
            choices.sort_by_key(|c| std::cmp::Reverse(c.votes));
            Ok(Some(choices))
        }
        _ => Err(()),
    }
}

pub(super) fn rankings(step: &mut Value, inputs: &[String]) -> Result<[Option<Choice>; 3], ()> {
    let mut selected = std::array::from_fn(|i| {
        let card = &mut step["top3Cards"][i];
        let saved = card["rawInput"].as_str().unwrap_or("").trim();
        // The Studio pre-fills an empty input with the previous generated title.
        let raw = inputs.get(i).map_or(saved, |s| s.trim());
        if saved.is_empty() && card["title"].as_str() == Some(raw) {
            return None;
        }
        let title = raw.to_owned();
        card["rawInput"] = Value::String(title.clone());
        (!title.is_empty()).then_some(Choice { title, votes: None })
    });
    if selected.iter().all(Option::is_some) {
        return Ok(selected);
    }
    let logs = step["activityLogs"]
        .as_array()
        .into_iter()
        .flatten()
        .rev()
        .filter_map(|log| log["transcript"].as_str());
    for text in step["liveTranscript"].as_str().into_iter().chain(logs) {
        if let Some(votes) = tally(text)? {
            for (slot, choice) in selected.iter_mut().zip(votes) {
                slot.get_or_insert(choice);
            }
            break;
        }
    }
    for i in 0..3 {
        if let Some(choice) = &selected[i] {
            if selected[..i]
                .iter()
                .flatten()
                .any(|c| c.title == choice.title)
            {
                return Err(());
            }
        }
    }
    Ok(selected)
}

pub(super) fn matching_card<'a>(
    cards: &'a [Value],
    fixed: &[Option<Choice>; 3],
    i: usize,
) -> Option<&'a Value> {
    if let Some(choice) = &fixed[i] {
        cards
            .iter()
            .find(|c| c["title"].as_str().map(str::trim) == Some(choice.title.as_str()))
    } else {
        cards
            .get(i)
            .filter(|c| !fixed.iter().flatten().any(|f| c["title"] == f.title))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn follows_one_recorded_tally_over_summary_and_ai_order() {
        let mut step = json!({
            "activityLogs": [
                {"transcript":"先讨论一下配色。"},
                {"transcript":"刚才讨论过，大家投票站牌两票，电子铃 12 票，纸质地图一票。下周做测试。","summary":"纸质地图领先"}
            ],
            "top3Cards":[{"title":"旧标题"},{},{}]
        });
        let fixed = rankings(&mut step, &["旧标题".into()]).unwrap();
        let names: Vec<_> = fixed
            .iter()
            .flatten()
            .map(|c| (c.title.as_str(), c.votes.unwrap()))
            .collect();
        assert_eq!(names, [("电子铃", 12), ("站牌", 2), ("纸质地图", 1)]);
        let generated = [
            json!({"title":"站牌"}),
            json!({"title":"电子铃"}),
            json!({"title":"日程管理"}),
        ];
        assert_eq!(matching_card(&generated, &fixed, 0), Some(&generated[1]));
        assert_eq!(matching_card(&generated, &fixed, 2), None);
    }

    #[test]
    fn manual_rank_wins_and_ambiguous_votes_need_confirmation() {
        let mut step = json!({"liveTranscript":"甲四票，乙三票，丙一票","top3Cards":[{},{},{}]});
        let fixed = rankings(&mut step, &["自行车".into()]).unwrap();
        assert_eq!(
            fixed[0],
            Some(Choice {
                title: "自行车".into(),
                votes: None
            })
        );
        assert_eq!(fixed[1].as_ref().unwrap().title, "乙");
        for raw in [
            "甲三票，乙三票，丙一票",
            "甲三四票，乙两票，丙一票",
            "甲三票，乙两票",
            "甲约三票，乙两票，丙一票",
            "甲四票，甲两票，丙一票",
        ] {
            assert!(tally(raw).is_err(), "{raw}");
        }
        assert_eq!(tally("我们准备下轮投票。").unwrap(), None);
    }
}

/// Describe a possible test, never a result. Match the mechanism in the proposal,
/// not the project name, ranking or an incidental keyword in the HMW question.
fn trial(idea: &str, scene: &str, hmw: &str, en: bool) -> [String; 3] {
    let context = if scene.is_empty() {
        if en {
            "the proposed setting"
        } else {
            "待核实的使用场景"
        }
    } else {
        scene
    };
    if en {
        return [
            format!("Try “{idea}” in “{context}” and record each action and any request for help."),
            if hmw.is_empty() {"Define the intended outcome with the team.".to_owned()}else{format!("Compare “{idea}” with the current approach. What part of “{hmw}” remains unresolved?")},
            format!("Can participants complete the task with “{idea}” unaided? Record the outcome and any wrong turns."),
        ];
    }
    let has = |words: &[&str]| words.iter().any(|s| idea.contains(s));
    let use_case = if has(&["窗口编号", "窗口号"]) && has(&["取餐", "出餐", "餐品"]) {
        let when = if has(&["备齐后", "出齐后"]) {
            "餐品备齐后再通知，"
        } else {
            ""
        };
        [
            "查看取餐提醒中的窗口号，找到窗口并核对餐品。".into(),
            format!("{when}用窗口号指引取餐。仍需确认能否在拥挤时看清并找对窗口。"),
            "观察用餐者能否首次就找对窗口并拿齐餐品。".into(),
        ]
    } else if has(&["时段", "时间段"]) && has(&["预约", "预订"]) {
        [
            "选择可用时段，按约到场并记录实际等待时间。".into(),
            "分时预约可帮助安排到场时间，实际进度与预约不一致时如何处理仍待验证。".into(),
            if has(&["取餐"]) {
                "观察用餐者能否在预约时段内取到餐品。".into()
            } else {
                "记录预约人能否按约完成任务及超时原因。".into()
            },
        ]
    } else if has(&["屏", "看板"]) && has(&["备餐", "取餐", "领取", "出餐"]) {
        [
            "查看状态分区，辨认当前状态后决定继续等候还是前往领取。".into(),
            "分区显示可帮助判断是否已备好，仍需确认能否据此找到领取位置。".into(),
            "核对参与者读出的备餐状态与实际状态是否一致。".into(),
        ]
    } else if has(&["路线", "导航", "地图", "导向"]) {
        [
            format!("在「{context}」情境下使用「{idea}」，记录每次选路或折返。"),
            "借助位置线索选择下一站，仍需核对绕行与等候的影响。".into(),
            format!("使用「{idea}」能否独立到达目的地？记录用时和走错的位置。"),
        ]
    } else if has(&["自检", "检测", "排查"]) {
        [
            format!("试用「{idea}」，记录判断异常、处理和再次检查的过程。"),
            "逐项检查能帮助定位异常，仍需确认异常时的恢复路径。".into(),
            format!("使用「{idea}」能否发现异常并独立恢复？"),
        ]
    } else {
        let fit = if hmw.is_empty() {
            "待补充设计问题和成功标准。".to_string()
        } else {
            format!("用「{idea}」替代现有做法后，「{hmw}」中的哪些要求仍未满足？")
        };
        [
            format!("在「{context}」情境下试用「{idea}」，记录实际操作和求助环节。"),
            fit,
            format!("观察参与者能否独立使用「{idea}」完成任务，记录中断位置和原因。"),
        ]
    };
    use_case
}

pub(super) fn fill_card(
    card: &mut Value,
    source: Option<&Value>,
    fixed: Option<&Choice>,
    rank: usize,
    scene: &str,
    hmw: &str,
    en: bool,
) {
    let text = |k: &str| {
        source
            .and_then(|v| v[k].as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
    };
    let title = text("title")
        .or_else(|| fixed.map(|c| c.title.as_str()))
        .map(str::to_string)
        .unwrap_or_else(|| {
            if en {
                format!("Top {rank} candidate")
            } else {
                format!("第 {rank} 个候选方案")
            }
        });
    let [usage, fit, goal] = trial(&title, scene, hmw, en);
    let origin = match (fixed, en) {
        (Some(Choice { votes: Some(n), .. }), true) => format!("Recorded vote · {n} votes"),
        (Some(Choice { votes: Some(n), .. }), false) => format!("录音投票 · {n} 票"),
        (Some(_), true) => "Team entry".into(),
        (Some(_), false) => "小组填写".into(),
        (_, true) => "Workshop materials".into(),
        (_, false) => "工作坊材料".into(),
    };
    card["title"] = Value::String(title.clone());
    card["source"] = Value::String(origin);
    card["description"] = Value::String(
        text("description")
            .filter(|v| v != &title)
            .unwrap_or("")
            .into(),
    );
    for (key, default) in [
        ("usageScenario", usage),
        ("hmwFit", fit),
        ("validationGoal", goal),
    ] {
        card[key] = Value::String(text(key).map(str::to_owned).unwrap_or(default));
    }
}

pub(super) fn one_line(title: &str, description: &str, en: bool) -> String {
    if description.is_empty() || description == title {
        title.into()
    } else if title.is_empty() {
        description.into()
    } else if en {
        format!("{title}: {description}")
    } else {
        format!("{title}：{description}")
    }
}

#[cfg(test)]
mod trial_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn proposals_get_independent_observable_checks() {
        let mut cards = Vec::new();
        let question = "如何在正确窗口拿齐餐品？";
        for title in [
            "餐品备齐后发送带窗口编号的取餐提醒",
            "提供可预约的取餐时段",
            "查看备餐中与可领取的分区屏",
        ] {
            let mut card = json!({"id":"saved"});
            let entry = Choice {
                title: title.to_string(),
                votes: None,
            };
            fill_card(
                &mut card,
                None,
                Some(&entry),
                1,
                "食堂高峰",
                question,
                false,
            );
            assert_eq!(card["id"], "saved");
            assert_eq!(card["title"], title);
            assert_ne!(card["hmwFit"], question);
            assert_eq!(card["description"], "");
            cards.push(card);
        }
        for (index, expected) in ["首次就找对窗口", "预约时段", "备餐状态"]
            .iter()
            .enumerate()
        {
            assert!(cards[index]["validationGoal"]
                .as_str()
                .unwrap()
                .contains(expected));
        }
        assert!(cards[0]["hmwFit"]
            .as_str()
            .unwrap()
            .contains("备齐后再通知"));
        assert_eq!(one_line("路线卡", "路线卡", false), "路线卡");
        assert_eq!(
            one_line("Route", "Allow for queues", true),
            "Route: Allow for queues"
        );
    }
}

// Only replace fields that still match an automatic Step 04 handoff. Keep
// handwritten prototype notes, uploaded images and historical versions.
pub(super) fn reset_selection(ws: &mut Value, reopen: bool) {
    if reopen {
        ws["steps"][3]["confirmed"] = Value::Bool(false);
        crate::workflow::invalidate_downstream(ws, 3);
    }
    let idea = &ws["steps"][3];
    let title = idea["ideas"]["selected"].as_str().unwrap_or("");
    let goal = idea["fields"]["最想验证什么"].as_str().unwrap_or("");
    let previous = idea["fields"]["一句话点子"].as_str().unwrap_or("");
    let prototype = &ws["steps"][4];
    if prototype["confirmed"] != true && !title.is_empty() {
        let purpose = prototype["fields"]["原型用途"].as_str().unwrap_or("");
        let clear_purpose = purpose == goal
            || purpose == format!("围绕「{title}」验证：{goal}")
            || purpose == format!("Validate \"{title}\": {goal}");
        let description = prototype["fields"]["展示图说明"].as_str().unwrap_or("");
        let clear_description =
            description == previous || description == previous.replacen('：', ": ", 1);
        if let Some(fields) = ws["steps"][4]["fields"].as_object_mut() {
            if clear_purpose {
                fields.remove("原型用途");
            }
            if clear_description {
                fields.remove("展示图说明");
            }
        }
    }
    let step = &mut ws["steps"][3];
    if let Some(fields) = step["fields"].as_object_mut() {
        for key in [
            "一句话点子",
            "使用过程",
            "怎么测试",
            "最想验证什么",
            "如何回应本轮 HMW",
        ] {
            fields.remove(key);
        }
    }
    step["selectedTop3Id"] = Value::Null;
    step["ideas"]["selected"] = Value::Null;
    step["ideas"]["phase"] = Value::String("vote".to_owned());
    step["ready"] = Value::Bool(false);
    step["canConfirm"] = Value::Bool(false);
}

pub(super) fn select(ws: &mut Value, card: &Value, reopen: bool, en: bool) {
    reset_selection(ws, reopen);
    let text = |key: &str| card[key].as_str().unwrap_or("").trim();
    let title = text("title");
    let one_liner = one_line(title, text("description"), en);
    let goal = text("validationGoal");
    let idea = &mut ws["steps"][3];
    idea["selectedTop3Id"] = card["id"].clone();
    idea["fields"]["一句话点子"] = Value::from(one_liner.as_str());
    idea["fields"]["使用过程"] = Value::from(text("usageScenario"));
    idea["fields"]["怎么测试"] = Value::from(goal);
    idea["fields"]["最想验证什么"] = Value::from(goal);
    idea["fields"]["如何回应本轮 HMW"] = Value::from(text("hmwFit"));
    idea["ideas"]["selected"] = Value::from(title);
    idea["ideas"]["phase"] = Value::from("ready");
    idea["ready"] = Value::Bool(true);
    idea["canConfirm"] = Value::Bool(true);
    let prototype = &mut ws["steps"][4];
    if prototype["confirmed"] != true {
        for (key, value) in [("原型用途", goal), ("展示图说明", one_liner.as_str())] {
            if prototype["fields"][key]
                .as_str()
                .unwrap_or("")
                .trim()
                .is_empty()
            {
                prototype["fields"][key] = Value::from(value);
            }
        }
        prototype["forma3dOptions"] = Value::Array(Vec::new());
    }
}

#[cfg(test)]
mod reopen_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reopening_ideas_preserves_manual_prototype_and_reopens_results() {
        let initial = json!({"steps":[{},{},{},{"confirmed":true,"ideas":{"selected":"路线卡"},"fields":{"一句话点子":"路线卡","最想验证什么":"认路"}},
            {"confirmed":true,"fields":{"展示图说明":"手绘版本","原型用途":"围绕「路线卡」验证：认路"},"prototypeGallery":[{"id":"a"}]}, {"confirmed":true}],
            "report":{"confirmed":true,"confirmedAt":"old","archived":true,"markdown":"旧报告"}});
        for regenerate in [true, false] {
            let mut ws = initial.clone();
            if regenerate {
                reset_selection(&mut ws, true);
                assert_eq!(ws["steps"][3]["canConfirm"], false);
                assert!(ws["steps"][3]["fields"]["一句话点子"].is_null());
                assert!(ws["steps"][4]["fields"]["原型用途"].is_null());
            } else {
                select(
                    &mut ws,
                    &json!({"id":"x","title":"导览图","validationGoal":"独立寻路"}),
                    true,
                    false,
                );
                assert_eq!(ws["steps"][3]["selectedTop3Id"], "x");
                assert_eq!(ws["steps"][4]["fields"]["原型用途"], "独立寻路");
            }
            assert_eq!(ws["steps"][3]["confirmed"], false);
            for output in [&ws["steps"][4], &ws["steps"][5], &ws["report"]] {
                assert_eq!(output["needsReview"], true);
                assert_eq!(output["confirmed"], false);
            }
            assert!(ws["report"]["confirmedAt"].is_null());
            assert_eq!(ws["report"]["archived"], false);
            assert_eq!(ws["report"]["markdown"], "旧报告");
            assert_eq!(ws["steps"][4]["fields"]["展示图说明"], "手绘版本");
            assert_eq!(ws["steps"][4]["prototypeGallery"][0]["id"], "a");
        }
    }
}
