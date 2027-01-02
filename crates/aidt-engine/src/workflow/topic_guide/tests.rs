use super::super::process_step_message;
use serde_json::{json, Value};

fn workshop() -> Value {
    json!({
        "steps":[{"fields":{}, "notes":[], "ready": false, "confirmed":false, "candidates":null, "chosen":null}],
        "report":{"markdown":"# 之前的报告", "confirmed":true, "archived":true},
    })
}

async fn send(ws: &mut Value, text: &str) -> Value {
    process_step_message(ws, 0, text, "", 0).await.unwrap()
}

fn old_draft() -> Value {
    let mut ws = workshop();
    let step = &mut ws["steps"][0];
    step["fields"] =
        json!({"目标用户":"你哈后","具体场景":"未来的教学","遇到的问题":"如何更好的做贝壳"});
    step["notes"] = json!([{"value":"你哈后"},{"value":"未来的教学"},{"value":"如何更好的做贝壳"}]);
    step["candidates"] = json!([
        "你哈后做贝壳？",
        "你哈后如何做贝壳？",
        "你哈后上次怎么做贝壳？"
    ]);
    ws
}

fn check_corrected(step: &Value) {
    assert_eq!(
        step["fields"],
        json!({"目标用户":"老师","具体场景":"未来的教学","遇到的问题":"备课"})
    );
    let questions = step["candidates"].as_array().unwrap();
    assert_eq!(questions.len(), 3);
    for question in questions {
        let text = question.as_str().unwrap();
        assert!(text.contains("老师") && text.contains("备课"), "{text}");
        assert!(!text.contains("你哈后") && !text.contains("贝壳"), "{text}");
    }
    assert!(step["chosen"].is_null());
    assert_eq!(step["ready"], false);
}

#[tokio::test]
async fn a_theme_and_a_goal_are_not_people_and_an_immediate_task_can_correct_the_goal() {
    let mut ws = workshop();
    guide(&mut ws, "你哈后", "你好").await;
    let context = send(&mut ws, "未来的教学").await;
    assert!(context["reply"].as_str().unwrap().contains("未来的教学"));
    assert_eq!(ws["steps"][0]["fields"], json!({"具体场景":"未来的教学"}));
    let task = send(&mut ws, "如何更好的做贝壳").await;
    assert!(task["reply"].as_str().unwrap().contains("目标用户"));
    let revision = send(&mut ws, "备课").await;
    assert!(revision["reply"].as_str().unwrap().contains("备课"));
    assert!(ws["steps"][0]["candidates"].is_null());
    let mut direct = ws.clone();
    send(&mut direct, "老师").await;
    check_corrected(&direct["steps"][0]);
    for input in ["是老师的用户", "不是“你哈后”，用户是老师"] {
        let result = send(&mut ws, input).await;
        assert!(result["reply"].as_str().unwrap().contains("老师"));
        let step = &ws["steps"][0];
        check_corrected(step);
        let note = step["notes"].as_array().unwrap().last().unwrap();
        assert_eq!(note["value"], input);
        assert_ne!(note["guideOnly"], true);
    }
}

#[tokio::test]
async fn old_unselected_drafts_accept_corrections_in_chat_and_iteration_feedback() {
    let mut ws = old_draft();
    send(&mut ws, "备课").await;
    send(&mut ws, "不是“你哈后”，用户是老师").await;
    check_corrected(&ws["steps"][0]);
    send(&mut ws, "场景改为教研会，问题改为时间不够").await;
    let step = &ws["steps"][0];
    assert_eq!(
        step["fields"],
        json!({"目标用户":"老师","具体场景":"教研会","遇到的问题":"时间不够"})
    );
    assert!(!step["candidates"].to_string().contains("备课"));

    let mut ws = old_draft();
    let step = &mut ws["steps"][0];
    for feedback in ["不是贝壳，是备课", "用户是老师", ""] {
        super::regenerate(step, feedback, false, "", 0).await;
    }
    check_corrected(step);
    assert_eq!(step["notes"][0]["value"], "你哈后");
}

#[tokio::test]
async fn field_editor_and_context_last_input_refresh_all_three_options() {
    let mut ws = old_draft();
    ws["steps"][0]["fields"]["来源"] = json!("一线观察");
    send(
        &mut ws,
        "目标用户：老师\n具体场景：\n遇到的问题：备课前，怎样找到合适的案例？",
    )
    .await;
    assert_eq!(
        ws["steps"][0]["fields"],
        json!({
            "目标用户":"老师","具体场景":"未来的教学",
            "遇到的问题":"备课前，怎样找到合适的案例？","来源":"一线观察"
        })
    );
    let mut ws = old_draft();
    send(
        &mut ws,
        "目标用户：老师\n具体场景：未来的教学\n遇到的问题：备课",
    )
    .await;
    check_corrected(&ws["steps"][0]);
    ws["engine"] = json!({"lang":"en"});
    let result = send(
        &mut ws,
        "Target User: Teachers\nSpecific Context: School\nCore Problem: Planning lessons",
    )
    .await;
    assert!(result["reply"].as_str().unwrap().contains("Teachers"));
    let step = &ws["steps"][0];
    assert!(step["candidates"]
        .as_array()
        .unwrap()
        .iter()
        .all(|q| q.as_str().unwrap().contains("Teachers")));

    let mut ws = workshop();
    send(&mut ws, "用户是老师").await;
    send(&mut ws, "如何更好地做贝壳？").await;
    send(&mut ws, "备课").await;
    send(&mut ws, "未来的教学").await;
    check_corrected(&ws["steps"][0]);
}

#[tokio::test]
async fn do_not_guess_corrections_or_overwrite_a_selected_or_confirmed_card() {
    let mut ws = old_draft();
    guide(&mut ws, "不太对", "调整").await;
    guide(&mut ws, "备课", "调整").await;
    guide(&mut ws, "用户是老师吗？", "候选命题").await;
    guide(&mut ws, "不是排队，是上课", "调整").await;
    guide(&mut ws, "换一个", "调整").await;
    ws["steps"][0]["chosen"] = ws["steps"][0]["candidates"][0].clone();
    for confirmed in [false, true] {
        ws["steps"][0]["confirmed"] = json!(confirmed);
        for text in ["目标用户：老师", "不是“你哈后”，用户是老师", "问题是备课"]
        {
            guide(&mut ws, text, "问题方向卡").await;
        }
        let prior = ws["steps"][0]["fields"].clone();
        super::regenerate(&mut ws["steps"][0], "用户是老师", false, "", 0).await;
        assert_eq!(ws["steps"][0]["fields"], prior);
    }
}

#[tokio::test]
async fn distinguish_spoken_questions_from_a_reported_difficulty() {
    let mut ws = workshop();
    guide(&mut ws, "在不在啊", "你好").await;
    guide(&mut ws, "说说你能做什么", "引导师").await;
    guide(&mut ws, "这里的用户指的是谁", "亲身经历").await;
    send(&mut ws, "目标用户是指老人").await;
    send(&mut ws, "具体场景是指医院挂号").await;
    send(&mut ws, "我不知道怎么填写医保表").await;
    assert_eq!(
        ws["steps"][0]["fields"],
        json!({"目标用户":"老人","具体场景":"医院挂号","遇到的问题":"我不知道怎么填写医保表"})
    );
    assert_eq!(ws["steps"][0]["candidates"].as_array().unwrap().len(), 3);
}

async fn guide(ws: &mut Value, text: &str, contains: &str) {
    let mut expected = ws.clone();
    let r = send(ws, text).await;
    let note = ws["steps"][0]["notes"].as_array().unwrap().last().unwrap();
    assert_eq!(note["value"], text.trim());
    assert_eq!(note["guideOnly"], true, "{r}");
    assert_eq!(note["reply"], r["reply"]);
    assert!(r["reply"].as_str().unwrap().contains(contains), "{r}");
    expected["steps"][0]["notes"]
        .as_array_mut()
        .unwrap()
        .push(note.clone());
    assert_eq!(ws, &expected);
}

#[tokio::test]
async fn screenshots_questions_do_not_become_a_topic_or_enter_iteration_context() {
    let mut ws = workshop();
    guide(&mut ws, "你好吗？", "你好").await;
    guide(&mut ws, "你可以做什么", "引导师").await;
    guide(&mut ws, "用户是什么意思？", "亲身经历").await;
    let endings = ws["steps"][0]["notes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["reply"].as_str().unwrap().lines().last().unwrap())
        .collect::<std::collections::HashSet<_>>();
    assert_eq!(
        endings.len(),
        3,
        "each explanation should invite a different first contribution"
    );
    assert_eq!(crate::collect_step_iteration_context(&ws, 0, ""), "");
    send(&mut ws, "学生").await;
    guide(&mut ws, "请问，什么叫场景？", "学生").await;
    send(&mut ws, "午休在食堂排队").await;
    guide(&mut ws, "举个例子吧", "午休在食堂排队").await;
    assert_eq!(ws["steps"][0]["candidates"], Value::Null);
    send(&mut ws, "不知道要等多久").await;
    let st = &ws["steps"][0];
    assert_eq!(
        st["fields"],
        json!({"目标用户":"学生","具体场景":"午休在食堂排队","遇到的问题":"不知道要等多久"})
    );
    assert_eq!(st["candidates"].as_array().unwrap().len(), 3);
    let context = crate::collect_step_iteration_context(&ws, 0, "");
    assert!(context.contains("学生") && !context.contains("请问") && !context.contains("例子"));
    guide(&mut ws, "用户是什么意思？", "候选命题").await;
    ws["steps"][0]["chosen"] = ws["steps"][0]["candidates"][1].clone();
    guide(&mut ws, "用户是什么意思？", "问题方向卡").await;
    ws["steps"][0]["confirmed"] = json!(true);
    guide(&mut ws, "用户是什么意思？", "已确认").await;
}

#[tokio::test]
async fn spoken_stories_and_labelled_questions_are_evidence() {
    for input in [
        "学生在食堂排队时不知道要等多久",
        "你好，我想帮助学生在食堂排队时不知道要等多久。",
        "你好，我希望先了解一下学生在食堂排队时不知道要等多久。",
        "学生在食堂排队时，不知道要等多久？",
        "目标用户：学生，具体场景：食堂排队，遇到的问题：不知道要等多久？",
    ] {
        let mut ws = workshop();
        send(&mut ws, input).await;
        let st = &ws["steps"][0];
        assert_eq!(st["fields"]["目标用户"], "学生", "{input}");
        assert_eq!(st["fields"]["具体场景"], "食堂排队", "{input}");
        assert!(
            st["fields"]["遇到的问题"]
                .as_str()
                .unwrap()
                .contains("不知道要等多久"),
            "{input}"
        );
        assert_eq!(st["candidates"].as_array().unwrap().len(), 3);
    }
}

#[tokio::test]
async fn an_obstacle_is_not_the_target_person() {
    let mut ws = workshop();
    let r = send(&mut ws, "看不清路牌").await;
    assert!(r["reply"].as_str().unwrap().contains("看不清路牌"));
    assert_eq!(ws["steps"][0]["fields"], json!({"遇到的问题":"看不清路牌"}));
    send(&mut ws, "老师").await;
    send(&mut ws, "放学后带队过马路").await;
    assert_eq!(ws["steps"][0]["candidates"].as_array().unwrap().len(), 3);
}

#[tokio::test]
async fn distinguish_implicit_labels_and_requests_for_help() {
    let mut ws = workshop();
    for text in [
        "目标用户是什么意思？",
        "怎么选用户",
        "什么是具体场景",
        "我不知道",
        "不知道怎么开始",
        "不知道怎么说",
        "不知道怎么填",
        "请问怎么填？",
        "遇到的问题怎么写",
        "你觉得呢？",
    ] {
        guide(&mut ws, text, "目标用户").await;
    }
    send(&mut ws, "目标用户是学生").await;
    send(&mut ws, "午休时间在食堂排队").await;
    assert_eq!(
        ws["steps"][0]["fields"],
        json!({"目标用户":"学生","具体场景":"午休时间在食堂排队"})
    );
    send(&mut ws, "不清楚还要等多久").await;
    assert_eq!(ws["steps"][0]["candidates"].as_array().unwrap().len(), 3);
    send(&mut ws, "自拟命题：如何让学生知道还要等多久？").await;
    assert_eq!(
        ws["steps"][0]["candidates"][3],
        "如何让学生知道还要等多久？"
    );
}

#[tokio::test]
async fn english_help_and_mixed_greeting() {
    let mut ws = workshop();
    ws["engine"] = json!({"lang":"en-US"});
    guide(&mut ws, "  Hi!", "Hello").await;
    guide(&mut ws, "Hi there!", "Hello").await;
    guide(&mut ws, "Hello there", "Hello").await;
    guide(&mut ws, "What can  YOU do?", "facilitator").await;
    guide(&mut ws, "Who is the target user?", "user").await;
    send(&mut ws, "Hi, Target User: First-year students").await;
    guide(&mut ws, "What is a scenario?", "First-year students").await;
    assert_eq!(
        ws["steps"][0]["fields"],
        json!({"目标用户":"First-year students"})
    );
}

#[tokio::test]
async fn preserves_real_roles_and_does_not_rewrite_words_in_braces() {
    let mut ws = workshop();
    send(&mut ws, "老师").await;
    assert_eq!(ws["steps"][0]["fields"]["目标用户"], "老师");
    send(&mut ws, "午休在{user}旁边值班").await;
    let response = send(&mut ws, "不知道要等多久").await;
    assert!(response["reply"]
        .as_str()
        .unwrap()
        .contains("不知道要等多久"));
    assert!(ws["steps"][0]["candidates"][0]
        .as_str()
        .unwrap()
        .contains("{user}"));
}

#[tokio::test]
async fn explicit_briefs_and_offline_design_questions_are_not_intercepted() {
    let mut ws = workshop();
    send(
        &mut ws,
        "在创新创业的场景如何帮助创业者，设计商业模式和公司的增长飞轮战略？",
    )
    .await;
    assert_eq!(
        ws["steps"][0]["fields"],
        json!({"目标用户":"创业者","具体场景":"创新创业","遇到的问题":"设计商业模式和公司的增长飞轮战略"})
    );
    let mut ws = workshop();
    send(
        &mut ws,
        "社区居民周末去图书馆，走到门口才知道自习室已经满座了。",
    )
    .await;
    assert_eq!(
        ws["steps"][0]["fields"],
        json!({"目标用户":"社区居民","具体场景":"周末去图书馆","遇到的问题":"走到门口才知道自习室已经满座了"})
    );
}
