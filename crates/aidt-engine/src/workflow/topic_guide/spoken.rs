//! Offline recognition of a narrated incident and of a short answer to the
//! facilitator's last question. Labels and questions have already been routed.
use super::{field, Value, KEYS};

pub(super) fn without_greeting(input: &str) -> &str {
    let Some((greeting, rest)) =
        input.split_once(|c: char| c.is_whitespace() || "，,。！!".contains(c))
    else {
        return input;
    };
    if matches!(
        greeting.to_ascii_lowercase().as_str(),
        "你好"
            | "你好啊"
            | "你好呀"
            | "您好"
            | "嗨"
            | "哈喽"
            | "老师好"
            | "hello"
            | "hi"
            | "hey"
    ) {
        let rest = rest.trim_start_matches(|c: char| c.is_whitespace() || "，,。！!".contains(c));
        if !rest.is_empty() {
            return rest;
        }
    }
    input
}

pub(super) fn has_label(input: &str) -> bool {
    let lower = input.to_ascii_lowercase();
    lower.split(['，', ',', ';', '；', '\n']).any(|part| {
        let Some((key, _)) = part.split_once([':', '：']) else {
            return false;
        };
        let label = key.trim().trim_start_matches(['-', '•']).trim();
        KEYS.iter()
            .any(|k| label == *k || super::super::field_english_aliases(k).contains(&label))
    })
}

// In “午休时间排队时”, only the last 时 introduces a different clause.
fn event(input: &str) -> Option<(&str, &str)> {
    input.match_indices(['时', '期', '中']).find_map(|(i, ch)| {
        let before = &input[..i];
        let mut after = &input[i + ch.len()..];
        let scene = match ch {
            "时" if !before.ends_with('小')
                && !after.starts_with(['间', '段', '期', '刻', '长', '区', '限']) =>
            {
                if let Some(rest) = after.strip_prefix('候') {
                    after = rest;
                }
                before.trim_end_matches('的')
            }
            "期" if after.starts_with('间') => {
                after = &after['间'.len_utf8()..];
                before
            }
            "中" if before.ends_with("过程") => before.trim_end_matches("过程"),
            _ => return None,
        };
        let problem = after.trim_start_matches(['，', ',', ' ']);
        (!scene.is_empty() && !problem.is_empty()).then_some((scene, problem))
    })
}

fn brief(input: &str) -> Option<(&str, &str, &str)> {
    let rest = input.strip_prefix('在')?;
    let (scene, question) = ["如何", "怎样", "怎么"]
        .iter()
        .find_map(|part| rest.split_once(part))?;
    let scene = scene
        .trim_end_matches(['，', ',', ' '])
        .trim_end_matches(['时', '中', '下'])
        .trim_end_matches("场景")
        .trim_end_matches('的');
    let q = question.trim_start_matches("才能").trim_start_matches('能');
    let target = ["帮助", "让", "帮"]
        .iter()
        .find_map(|word| q.strip_prefix(word))?;
    let split = target.find(['，', ',', ' ']).or_else(|| {
        [
            "设计", "制定", "解决", "找到", "改善", "实现", "学习", "建立", "提升", "降低", "完成",
        ]
        .iter()
        .filter_map(|verb| target.find(verb))
        .min()
    })?;
    let who = target[..split].trim();
    let goal = target[split..].trim_start_matches(['，', ',', ' ']);
    (!scene.is_empty() && !who.is_empty() && !goal.is_empty()).then_some((who, scene, goal))
}

pub(super) fn describes_task(input: &str) -> bool {
    brief(input).is_some()
        || event(input).is_some_and(|(_, p)| {
            ["不知道", "找不到", "无法", "分不清", "不清楚"]
                .iter()
                .any(|v| p.starts_with(v))
        })
        || ["不知道", "看不出", "不确定", "不清楚", "分不清"]
            .iter()
            .any(|v| {
                input.strip_prefix(v).is_some_and(|rest| {
                    [
                        "还要",
                        "怎么",
                        "谁",
                        "是否",
                        "能不能",
                        "要等",
                        "去哪里",
                        "什么时候",
                    ]
                    .iter()
                    .any(|k| rest.starts_with(k))
                })
            })
}

fn incident<'a>(who: &'a str, text: &'a str) -> Option<(&'a str, &'a str, &'a str)> {
    if let Some((scene, problem)) = event(text) {
        if !who.is_empty() && !scene.starts_with(who) {
            return Some((who, scene, problem));
        }
        if let Some((user, place)) = scene.split_once('在') {
            if !user.is_empty() && !place.is_empty() && user.chars().count() <= 16 {
                return Some((user, place, problem));
            }
        }
    }
    let (start, problem) = text.split_once(['，', ',', ';', '；', '\n'])?;
    let problem = problem.trim();
    if problem.is_empty() {
        return None;
    }
    if !who.is_empty() {
        return Some((who, start, problem));
    }
    if let Some(i) = [
        "周末",
        "工作日",
        "早高峰",
        "晚高峰",
        "午休",
        "凌晨",
        "早上",
        "晚上",
        "放学后",
        "上课前",
        "在",
    ]
    .iter()
    .filter_map(|term| start.find(term))
    .filter(|i| *i > 0)
    .min()
    {
        return Some((&start[..i], &start[i..], problem));
    }
    let (scene, pain) = problem.split_once(['，', ',', ';', '；', '\n'])?;
    Some((start, scene, pain))
}

fn contribution(input: &str) -> Option<&str> {
    let rest = input
        .strip_prefix("我们")
        .or_else(|| input.strip_prefix('我'))?;
    let rest = rest
        .strip_prefix("希望")
        .or_else(|| rest.strip_prefix('想'))?;
    let rest = rest.strip_prefix('先').unwrap_or(rest);
    let rest = ["帮助", "了解", "研究", "关注", "观察", "服务"]
        .iter()
        .find_map(|word| rest.strip_prefix(word))?;
    Some(rest.strip_prefix("一下").unwrap_or(rest))
}

pub(super) fn extract(step: &Value, input: &str) -> Vec<(String, String)> {
    if input.starts_with('📷') || input.contains("【附件图片识别内容") || has_label(input)
    {
        return vec![];
    }
    let input = input.trim_end_matches(['。', '！', '?', '？']).trim();
    let text = contribution(input)
        .or_else(|| input.strip_prefix("我们的用户是"))
        .or_else(|| input.strip_prefix("用户是"))
        .unwrap_or(input)
        .trim();
    if text.is_empty() {
        return vec![];
    }
    let who = field(step, 0);
    if let Some((user, scene, problem)) = brief(text).or_else(|| {
        field(step, 1)
            .is_empty()
            .then(|| incident(who, text))
            .flatten()
    }) {
        return KEYS
            .iter()
            .zip([user, scene, problem])
            .filter(|(_, v)| !v.trim().is_empty())
            .map(|(k, v)| (k.to_string(), v.trim().to_owned()))
            .collect();
    }
    // No inferred slot once a complete brief exists. Corrections can use
    // explicit labels and the dedicated candidate revision control.
    if matches!(super::stage(step), "chosen" | "compare") {
        return vec![];
    }
    let Some(i) = (0..3).find(|&i| field(step, i).is_empty()) else {
        return vec![];
    };
    let obstacle = [
        "排队太久",
        "等太久",
        "等很久",
        "找不到",
        "看不清",
        "不方便",
        "经常错过",
        "总是",
        "无法",
        "很困难",
        "难以",
        "不容易",
    ]
    .iter()
    .any(|word| text.contains(word));
    let i = if i == 0
        && (obstacle || text.chars().count() > 30 || text.contains(['，', '。', '；', '\n']))
    {
        2
    } else {
        i
    };
    vec![(KEYS[i].to_owned(), text.to_owned())]
}
