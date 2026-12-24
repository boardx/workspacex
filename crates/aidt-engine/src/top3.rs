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
