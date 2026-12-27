use super::field_english_aliases;

enum Prefix {
    Chinese,
    ImplicitChinese,
    English,
}

fn field_prefix<'a, 'k>(value: &'a str, allowed: &[&'k str]) -> Option<(&'k str, &'a str, Prefix)> {
    let value = value.trim_start_matches(|c: char| c.is_whitespace() || matches!(c, '-' | '•'));
    for &key in allowed {
        if let Some(rest) = value.strip_prefix(key) {
            let rest = rest.trim_start();
            if let Some(detail) = rest.strip_prefix(['：', ':', '为']) {
                return Some((key, detail, Prefix::Chinese));
            }
            if let Some(detail) = rest
                .strip_prefix('是')
                .filter(|_| !rest.starts_with("是什么"))
            {
                return Some((key, detail, Prefix::Chinese));
            }
            return Some((key, rest, Prefix::ImplicitChinese));
        }
        for &alias in field_english_aliases(key) {
            if value
                .get(..alias.len())
                .is_some_and(|s| s.eq_ignore_ascii_case(alias))
            {
                if let Some(detail) = value[alias.len()..].trim_start().strip_prefix([':', '：']) {
                    return Some((key, detail, Prefix::English));
                }
            }
        }
    }
    None
}

pub(super) fn parse_explicit_fields(value: &str, allowed: &[&str]) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in value.lines() {
        // Punctuation inside an answer belongs to the field unless another label follows.
        let mut start = 0;
        for (end, sep) in line
            .match_indices(['，', ',', '。', '；', ';'])
            .chain(std::iter::once((line.len(), "")))
        {
            if !sep.is_empty() && field_prefix(&line[end + sep.len()..], allowed).is_none() {
                continue;
            }
            let stmt = &line[start..end];
            start = end + sep.len();
            let Some((key, rest, prefix)) = field_prefix(stmt, allowed) else {
                continue;
            };
            let detail = rest
                .trim()
                .trim_end_matches(['。', '！', '；', ';', '，', ','])
                .trim();
            let detail = match prefix {
                Prefix::English => {
                    let detail = detail.trim_end_matches('.').trim();
                    if matches!(
                        detail.to_ascii_lowercase().as_str(),
                        "none" | "n/a" | "tbd" | "unknown"
                    ) || out.iter().any(|(k, _)| k == key)
                    {
                        continue;
                    }
                    detail
                }
                Prefix::Chinese | Prefix::ImplicitChinese => {
                    if matches!(prefix, Prefix::ImplicitChinese)
                        && (detail.starts_with(['吗', '呢', '？', '?'])
                            || detail.starts_with("怎么")
                            || detail.starts_with("如何")
                            || detail.starts_with("是什么")
                            || detail.ends_with(['？', '?']))
                    {
                        continue;
                    }
                    if matches!(
                        detail,
                        "无" | "不知道" | "待补" | "待补充" | "暂无" | "未提供"
                    ) {
                        continue;
                    }
                    detail
                }
            };
            if !detail.is_empty() {
                out.push((key.to_string(), detail.to_string()));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::super::{parse_explicit_fields, process_step_message, STEP_REQUIRED};
    use serde_json::json;

    #[tokio::test]
    async fn discovery_messages_update_only_the_active_participant() {
        let mut ws = json!({
            "steps": [{}, {
                "ready": true, "fields": {}, "notes": [], "activeInterviewId": "b",
                "interviews": [{"id": "a", "selectedQuote": "不变"}, {"id": "b"}]
            }]
        });
        let quote = process_step_message(&mut ws, 1, "一句原话：入口不好找", "", 11434)
            .await
            .unwrap();
        assert_eq!(quote["generateDiscoveryCard"], false);
        let context = process_step_message(&mut ws, 1, "当时情境：排队时", "", 11434)
            .await
            .unwrap();
        assert_eq!(context["generateDiscoveryCard"], true);
        let interviews = &ws["steps"][1]["interviews"];
        assert_eq!(interviews[0]["selectedQuote"], "不变");
        assert_eq!(interviews[1]["selectedQuote"], "入口不好找");
        assert_eq!(interviews[1]["context"], "排队时");
    }

    #[tokio::test]
    async fn step_one_preserves_chinese_clauses_in_fields_and_candidates() {
        let mut ws = json!({
            "engine": {"lang": "zh"},
            "steps": [{"confirmed": false, "fields": {}, "notes": []}]
        });
        let scene = "晚上离开教学楼，准备去图书馆自习";
        let problem = "看不到剩余座位，走到门口才发现满员";
        let input = format!("目标用户：自习室使用者\n具体场景：{scene}。\n遇到的问题：{problem}。");
        process_step_message(&mut ws, 0, &input, "", 11434)
            .await
            .unwrap();

        let step = &ws["steps"][0];
        assert_eq!(step["fields"]["目标用户"], "自习室使用者");
        assert_eq!(step["fields"]["具体场景"], scene);
        assert_eq!(step["fields"]["遇到的问题"], problem);
        let candidates = step["candidates"].as_array().unwrap();
        assert!(candidates
            .iter()
            .any(|c| c.as_str().unwrap().contains(scene)));
        assert!(candidates
            .iter()
            .any(|c| c.as_str().unwrap().contains(problem)));
    }

    #[test]
    fn inline_labels_separate_fields_without_splitting_their_contents() {
        let parsed = parse_explicit_fields(
            "目标用户是学生，具体场景：下课，准备自习；先查座。再出发，遇到的问题为无人指引，容易走错。",
            STEP_REQUIRED[0],
        );
        assert_eq!(
            parsed,
            [
                ("目标用户".into(), "学生".into()),
                ("具体场景".into(), "下课，准备自习；先查座。再出发".into()),
                ("遇到的问题".into(), "无人指引，容易走错".into()),
            ]
        );
    }

    #[test]
    fn english_aliases_preserve_commas_and_skip_placeholders() {
        let parsed = parse_explicit_fields(
            "Target Users: Parents, carers, Scenario: Before work, after drop-off; Problem: TBD",
            STEP_REQUIRED[0],
        );
        assert_eq!(
            parsed,
            [
                ("目标用户".into(), "Parents, carers".into()),
                ("具体场景".into(), "Before work, after drop-off".into()),
            ]
        );
    }
}
