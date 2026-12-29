use super::{parse_explicit_fields, Value, STEP_REQUIRED};

/// Only these observation fields can accompany the four-quadrant editor.
/// A field omitted by an older client must survive an unrelated feedback edit.
pub(crate) fn save_observation_fields(step: &mut Value, body: &Value) {
    for key in ["测试计时", "迭代分工"] {
        if let Some(value) = body["fields"][key].as_str() {
            step["fields"][key] = Value::String(value.trim().to_owned());
        }
    }
}

#[test]
fn observation_edits_are_partial_and_scoped() {
    use serde_json::json;
    let mut step = json!({"fields":{"测试计时":"原值","迭代分工":"甲","其它":"乙"}});
    save_observation_fields(&mut step, &json!({"fields":{"测试计时":"", "其它":"丙"}}));
    assert_eq!(
        step["fields"],
        json!({"测试计时":"", "迭代分工":"甲","其它":"乙"})
    );
    save_observation_fields(
        &mut step,
        &json!({"fields":{"测试计时":"02:35 · 已完成","迭代分工":"P1 | 加粗 | 乙 | 周一"}}),
    );
    assert_eq!(step["fields"]["迭代分工"], "P1 | 加粗 | 乙 | 周一");
    assert_eq!(step["fields"]["测试计时"], "02:35 · 已完成");
}

/// Before testing, preserve the speaker's task verbatim. An inherited goal and a
/// plan to observe a user are not observations or decisions to change the design.
pub(super) fn fields(ws: &Value, step: usize, text: &str) -> Option<Vec<(String, String)>> {
    if step != 5
        || ws.pointer("/steps/5/ready") == Some(&Value::Bool(true))
        || ws.pointer("/steps/5/confirmed") == Some(&Value::Bool(true))
    {
        return None;
    }
    let keys = STEP_REQUIRED[5];
    let mut parts = Vec::<(&str, usize)>::new();
    let mut offset = 0;
    for clause in text.split_inclusive(['，', ',', '。', ';', '；', '\n', '.']) {
        let lower = clause.trim().to_ascii_lowercase();
        let begins = |markers: &[&str]| markers.iter().any(|m| lower.starts_with(m));
        let field = if begins(&[
            "现场反馈",
            "反馈是",
            "测试反馈",
            "反馈：",
            "反馈:",
            "用户说",
            "用户反馈",
            "用户表示",
            "用户觉得",
            "受访者说",
            "测试者说",
            "试用者说",
            "试用后他说",
            "试用者反馈",
            "测试者反馈",
            "用户反映",
            "我们观察到",
            "live feedback:",
            "feedback:",
            "test feedback:",
            "the user said",
            "the tester said",
            "we observed ",
        ]) {
            Some(keys[1])
        } else if begins(&[
            "本轮改进",
            "改进是",
            "改进：",
            "改进:",
            "改进方案",
            "我们决定改",
            "我们决定把",
            "下一版",
            "key improvements:",
            "improvements:",
            "next iteration:",
            "we decided to ",
        ]) {
            Some(keys[2])
        } else if begins(&["测试目标", "测试任务", "test goal:", "testing goal:"]) {
            Some(keys[0])
        } else {
            None
        };
        if let Some(key) = field {
            parts.push((key, offset));
        }
        offset += clause.len();
    }
    let before = text[..parts.first().map_or(text.len(), |p| p.1)].trim();
    let lower = before.to_ascii_lowercase();
    if [
        "测试",
        "验证",
        "观察",
        "看一看",
        "看看",
        "能不能",
        "能否",
        "是否",
        "想试",
        "试用",
        "test ",
        "observe ",
        "see if ",
        "whether ",
        "can the user",
    ]
    .iter()
    .any(|m| lower.contains(m))
    {
        parts.insert(0, (keys[0], 0));
    }
    let mut fields = Vec::new();
    for (i, &(key, start)) in parts.iter().enumerate() {
        let end = parts.get(i + 1).map_or(text.len(), |p| p.1);
        let raw = text[start..end]
            .trim()
            .trim_end_matches(['，', ',', '。', ';', '；'])
            .trim();
        let explicit = parse_explicit_fields(raw, &[key]);
        if explicit.is_empty() && (raw.starts_with(key) || raw.ends_with(['：', ':'])) {
            continue;
        }
        let value = explicit.first().map_or(raw, |(_, v)| v.as_str());
        let lower = value.to_ascii_lowercase();
        if value.is_empty()
            || (key != keys[0]
                && ([
                    "暂无",
                    "待补",
                    "待定",
                    "后再",
                    "之后再",
                    "未提供",
                    "还没有",
                    "尚未",
                    "还没",
                    "未收集",
                    "未知",
                    "未测试",
                    "待测试",
                    "not yet",
                    "none",
                    "tbd",
                    "n/a",
                ]
                .iter()
                .any(|m| lower.contains(m))
                    || raw.ends_with(['?', '？'])
                    || value == "无"))
        {
            continue;
        }
        fields.push((key.to_string(), value.to_owned()));
    }
    Some(fields)
}

/// A small model may return its facilitator reply instead of evidence. Even
/// after the materials are ready, keep only excerpts of the actual input.
pub(super) fn evidence(input: &str, excerpt: &str) -> bool {
    let excerpt = excerpt.trim();
    !excerpt.is_empty() && input.contains(excerpt)
}

pub(super) fn grounded_grid(mut grid: Value, feedback: &str, changes: &str) -> Option<Value> {
    let mut matched = false;
    for key in ["positive", "negative", "question", "newIdea"] {
        let value = grid.get(key)?.as_str()?;
        if evidence(feedback, value) || (key == "newIdea" && evidence(changes, value)) {
            matched = true;
        } else {
            grid[key] = Value::String(String::new());
        }
    }
    matched.then_some(grid)
}

#[cfg(test)]
mod tests {
    use super::super::{
        backfill_fields_from_activity_transcript, generate_feedback_synthesis, process_step_message,
    };
    use serde_json::{json, Value};

    #[test]
    fn model_replies_cannot_become_test_observations() {
        let feedback = "我没找到入口。还要去柜台吗？";
        let changes = "放大图标";
        let result = json!({
            "positive": "感谢您的反馈", "negative": "我没找到入口",
            "question": "还要去柜台吗？", "newIdea": changes
        });
        assert!(!super::evidence(feedback, "用户希望系统更智能"));
        let grid = super::grounded_grid(result, feedback, changes).unwrap();
        assert_eq!(grid["positive"], "");
        assert_eq!(grid["negative"], "我没找到入口");
        assert_eq!(grid["question"], "还要去柜台吗？");
        assert_eq!(grid["newIdea"], changes);
        assert!(super::grounded_grid(grid, "unrelated note", "").is_none());
    }

    fn workshop() -> Value {
        json!({"steps":[{},{},{},{"confirmed":true,"fields":{"最想验证什么":"通用目标"}},{},
            {"fields":{"测试目标":"通用目标"},"ready":false,"notes":[]}]})
    }

    #[tokio::test]
    async fn a_task_only_replaces_the_inherited_goal_with_or_without_a_model() {
        let task = "我们想试试看，让测试者自己找打印入口，观察用户能不能完成，随后再收集反馈";
        for model in ["", "test-model"] {
            let mut ws = workshop();
            let out = process_step_message(&mut ws, 5, task, model, 0)
                .await
                .unwrap();
            assert_eq!(out["aiPowered"], false);
            assert_eq!(ws["steps"][5]["fields"], json!({"测试目标":task}));
            assert_eq!(ws["steps"][5]["ready"], false);
            assert!(ws["steps"][5]["feedbackGrid"].is_null());
            let mut ws = workshop();
            let keys = backfill_fields_from_activity_transcript(&mut ws, 5, task, model, 0).await;
            assert_eq!(keys, ["测试目标"]);
            assert_eq!(ws["steps"][5]["fields"], json!({"测试目标":task}));
        }
    }

    #[test]
    fn planned_interview_is_not_feedback_but_spoken_findings_are() {
        let ws = workshop();
        let planned = super::fields(
            &ws,
            5,
            "我们想测试入口是否好找，试用后再收集反馈。现场反馈：无。本轮改进：待定。",
        )
        .unwrap();
        assert_eq!(planned.len(), 1);
        assert_eq!(planned[0].0, "测试目标");
        let observed = super::fields(&ws, 5, "用户说打印入口太小，我们决定把它放到首页。").unwrap();
        assert_eq!(
            observed,
            [
                ("现场反馈".into(), "用户说打印入口太小".into()),
                ("本轮改进".into(), "我们决定把它放到首页".into())
            ]
        );
    }

    #[tokio::test]
    async fn preserve_real_observations_and_skip_missing_evidence() {
        let mut ws = workshop();
        process_step_message(
            &mut ws,
            5,
            "测试目标：独立完成打印。现场反馈：暂无。本轮改进：待补充。",
            "",
            0,
        )
        .await
        .unwrap();
        assert_eq!(ws["steps"][5]["fields"], json!({"测试目标":"独立完成打印"}));
        let (grid, _) = generate_feedback_synthesis(&ws, "", 0).await;
        assert!(grid.as_object().unwrap().values().all(|v| v == ""));
        process_step_message(
            &mut ws,
            5,
            "现场反馈：没找到入口。本轮改进：增加打印图标。",
            "",
            0,
        )
        .await
        .unwrap();
        assert_eq!(
            ws["steps"][5]["fields"],
            json!({"测试目标":"独立完成打印","现场反馈":"没找到入口","本轮改进":"增加打印图标"})
        );
        assert_eq!(ws["steps"][5]["ready"], true);
    }
}
