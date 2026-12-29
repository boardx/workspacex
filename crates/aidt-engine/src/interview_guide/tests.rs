use super::*;
use crate::workflow::{backfill_fields_from_activity_transcript, process_step_message};

fn workshop() -> Value {
    json!({
        "steps": [
            {
                "chosen": "在创新创业这一场景中，创业者如何验证商业模式中的付费假设，哪些行为能说明客户愿意付费？",
                "fields": {"目标用户":"创业者", "具体场景":"试销线上课程", "遇到的问题":"商业模式与增长飞轮"}
            },
            { "fields": {}, "notes": [], "ready":false, "guideDraft":null, "guideVersion":0 }
        ]
    })
}

async fn message(ws: &mut Value, text: &str) {
    let result = process_step_message(ws, 1, text, "", 11434).await.unwrap();
    assert_eq!(result["aiPowered"], false);
}

#[test]
fn renumbering_a_guide_is_not_a_revision() {
    let old = json!({"主要问题":"1. 何时报价？\n\n2. 之后呢？", "扩展问题":"1、 谁决定？"});
    let draft = json!({"主要问题":"何时报价？\n之后呢？", "扩展问题":"谁决定？"});
    assert!(same_guide(&old, &draft));
}

#[tokio::test]
async fn requests_reopen_the_guide_without_replacing_interview_evidence() {
    let mut ws = workshop();
    message(&mut ws, "你先帮我生成一些访谈问题").await;
    assert_eq!(ws["steps"][1]["fields"]["访谈对象"], "创业者");
    assert_eq!(
        ws["steps"][1]["fields"]["想了解什么"],
        ws["steps"][0]["chosen"]
    );
    assert_eq!(ws["steps"][1]["guideVersion"], 1);
    let interviews = json!([
        {"id":"first", "interviewee":"甲"},
        {"id":"second", "interviewee":"乙", "transcript":"原始记录", "selectedQuote":"先试用", "context":"试销"}
    ]);
    let step = &mut ws["steps"][1];
    step["interviews"] = interviews.clone();
    step["activeInterviewId"] = json!("second");
    // Old snapshots sometimes captured a command as the role.
    step["fields"]["访谈对象"] = json!("你先帮我生成一些访谈问题");
    step["fields"]["一句原话"] = json!("先试用");
    step["fields"]["当时情境"] = json!("试销");
    let mut previous = step["guideDraft"].clone();
    for (i, command) in [
        "我重新生成一份。 新的访谈问题。",
        "帮我重新生成一份新的访谈问题。",
        "重新生成访谈问题",
    ]
    .into_iter()
    .enumerate()
    {
        ws["steps"][1]["ready"] = json!(true);
        ws["steps"][1]["canConfirm"] = json!(true);
        message(&mut ws, command).await;
        let step = &ws["steps"][1];
        assert_eq!(step["ready"], false);
        assert_eq!(step["canConfirm"], false);
        assert_eq!(step["guideVersion"], i + 2);
        assert_eq!(step["interviews"], interviews);
        assert_eq!(step["activeInterviewId"], "second");
        assert_eq!(step["fields"]["一句原话"], "先试用");
        assert_eq!(step["fields"]["当时情境"], "试销");
        assert_eq!(step["fields"]["访谈对象"], "创业者");
        for key in ["主要问题", "扩展问题"] {
            assert_ne!(step["guideDraft"][key], previous[key]);
            assert_eq!(step["guideDraft"][key], step["fields"][key]);
            assert!(!step["fields"][key].as_str().unwrap().contains("生成"));
        }
        previous = step["guideDraft"].clone();
    }
}

#[tokio::test]
async fn guide_request_keeps_explicit_fields_and_uses_only_the_focus() {
    let mut ws = workshop();
    message(&mut ws, "访谈对象：课程创始人，想了解什么：报价后的反应").await;
    ws["steps"][1]["ready"] = json!(true);
    let initial = ws["steps"][1]["guideDraft"].clone();
    message(&mut ws, "一句原话：帮我重新生成一份新的访谈问题。").await;
    message(&mut ws, "他希望你先帮我生成一些访谈问题").await;
    message(&mut ws, "你写访谈问题，我来拍照。").await;
    message(&mut ws, "我写访谈问题, 你负责记录。").await;
    assert_eq!(ws["steps"][1]["guideDraft"], initial);
    assert_eq!(ws["steps"][1]["ready"], true);
    message(&mut ws, "重新生成访谈提纲，重点了解付款时间").await;
    let step = &ws["steps"][1];
    assert_eq!(step["fields"]["访谈对象"], "课程创始人");
    assert_eq!(step["fields"]["想了解什么"], "报价后的反应");
    assert!(step["guideDraft"].to_string().contains("付款时间"));
    assert!(!step["guideDraft"].to_string().contains("重新生成"));
    let before = step["guideDraft"].clone();
    message(&mut ws, "重新生成访谈提纲，重点了解付款时间").await;
    assert_eq!(ws["steps"][1]["guideDraft"], before);
    assert!(
        ws["steps"][1]["notes"].as_array().unwrap().last().unwrap()["reply"]
            .as_str()
            .unwrap()
            .contains("补充新的追问方向")
    );
    ws["steps"][1]["confirmed"] = json!(true);
    ws["steps"][1]["ready"] = json!(true);
    message(&mut ws, "重新生成访谈问题").await;
    assert_eq!(ws["steps"][1]["guideDraft"], before);
    assert_eq!(ws["steps"][1]["ready"], true);
    assert_eq!(ws["steps"][1]["confirmed"], true);
}

#[tokio::test]
async fn english_requests_and_empty_revisions_change_unlisted_scenarios() {
    let mut ws = workshop();
    ws["engine"] = json!({ "lang": "en" });
    ws["steps"][0] = json!({"chosen":"How do observers decide when to reschedule?",
        "fields":{"目标用户":"astronomers","具体场景":"night sky","遇到的问题":"clouds"}});
    message(&mut ws, "Please generate an interview guide").await;
    let first = ws["steps"][1]["guideDraft"].clone();
    message(&mut ws, "Please regenerate the interview questions").await;
    let second = &ws["steps"][1]["guideDraft"];
    let (third, _) = generate(&ws, "", 11434, true, Some("")).await;
    for key in ["主要问题", "扩展问题"] {
        assert_ne!(first[key], second[key]);
        assert_ne!(second[key], third[key]);
    }
    assert!(second.to_string().contains("night sky"));
    assert!(second.to_string().contains("clouds"));
}

fn test_state() -> std::sync::Arc<crate::AppState> {
    let dir = std::env::temp_dir().join(format!("aidt-guide-{}", uuid::Uuid::new_v4()));
    let store = crate::Store::with_dirs(
        dir.clone(),
        dir.join("data"),
        dir.join("out"),
        dir.join("models"),
    );
    std::sync::Arc::new(crate::AppState {
        store,
        models: crate::ModelManager::new(),
        port: 0,
        started_at: std::time::Instant::now(),
    })
}

#[tokio::test]
async fn legacy_evidence_survives_guide_confirmation_without_disabling_normal_autosplit() {
    let state = test_state();
    for legacy in [false, true] {
        let mut ws = state.store.create_empty_workshop("试销", "小组", "");
        let id = ws["id"].as_str().unwrap().to_owned();
        ws["steps"][0] = workshop()["steps"][0].clone();
        let step = &mut ws["steps"][1];
        step["fields"]["访谈对象"] = json!("销售、创始人");
        if legacy {
            step["ready"] = json!(true);
            step["interviews"] = json!([]);
            step["activeInterviewId"] = json!("legacy-id");
            step["interviewTranscript"] = json!("访谈原文");
            step["interviewQuotes"] = json!(["甲", "乙"]);
            step["fields"]["用户原话"] = json!("乙");
            step["fields"]["当时情境"] = json!("试销现场");
            step["fields"]["主要行为"] = json!("提供试用");
            step["discoveryPhoto"] = json!("photo");
        }
        message(&mut ws, "重新生成访谈问题").await;
        state.store.save_workshop(&mut ws).unwrap();
        let body = json!({"action":"confirm_guide", "engine":{"model":""}});
        let response = crate::api_step_action_inner(state.clone(), id.clone(), 1, body).await;
        assert_eq!(response.status(), axum::http::StatusCode::OK);
        let saved = state.store.load_workshop(&id).unwrap();
        let step = &saved["steps"][1];
        let roster = step["interviews"].as_array().unwrap();
        if legacy {
            assert_eq!(roster.len(), 1);
            assert_eq!(step["activeInterviewId"], "legacy-id");
            assert_eq!(step["canConfirm"], true);
            assert_eq!(roster[0]["id"], "legacy-id");
            assert_eq!(roster[0]["transcript"], "访谈原文");
            assert_eq!(roster[0]["quoteOptions"], json!(["甲", "乙"]));
            assert_eq!(roster[0]["selectedQuote"], "乙");
            assert_eq!(roster[0]["context"], "试销现场");
            assert_eq!(roster[0]["behavior"], "提供试用");
            assert_eq!(roster[0]["photoDataUrl"], "photo");
        } else {
            assert_eq!(roster.len(), 2);
            assert_eq!(roster[0]["interviewee"], "销售");
            assert_eq!(roster[1]["interviewee"], "创始人");
        }
    }
    std::fs::remove_dir_all(&state.store.root_dir).unwrap();
}

#[tokio::test]
async fn empty_button_request_and_reconfirmation_preserve_the_saved_interviews() {
    let state = test_state();
    let mut ws = state.store.create_empty_workshop("创业团队", "第一组", "");
    let id = ws["id"].as_str().unwrap().to_owned();
    ws["steps"][0] = workshop()["steps"][0].clone();
    message(&mut ws, "生成访谈问题").await;
    let prior = ws["steps"][1]["guideDraft"].clone();
    ws["steps"][1]["ready"] = json!(true);
    let interviews = json!([{"id":"existing","interviewee":"甲","selectedQuote":"我们先试试","behavior":"预约了演示"}]);
    ws["steps"][1]["interviews"] = interviews.clone();
    ws["steps"][1]["activeInterviewId"] = json!("existing");
    state.store.save_workshop(&mut ws).unwrap();
    for (action, ready) in [
        ("regenerate_interview_guide", false),
        ("confirm_guide", true),
    ] {
        let body = json!({"action":action, "feedback":"  ", "engine":{"model":""}});
        let response = crate::api_step_action_inner(state.clone(), id.clone(), 1, body).await;
        assert_eq!(response.status(), axum::http::StatusCode::OK);
        let saved = state.store.load_workshop(&id).unwrap();
        let step = &saved["steps"][1];
        assert_ne!(step["guideDraft"], prior);
        assert_eq!(step["guideVersion"], 2);
        assert_eq!(step["interviews"], interviews);
        assert_eq!(step["activeInterviewId"], "existing");
        assert_eq!(step["ready"], ready);
        assert_eq!(step["canConfirm"], ready);
    }
    std::fs::remove_dir_all(&state.store.root_dir).unwrap();
}

#[tokio::test]
async fn guide_uses_seller_or_buyer_behavior_and_changes_with_interview_goal() {
    let mut ws = workshop();
    message(&mut ws, "访谈对象：创业者").await;
    message(&mut ws, "想了解什么：如何判断客户真实的付款意愿").await;
    let first = ws["steps"][1]["guideDraft"].clone();
    assert!(first["主要问题"].as_str().unwrap().contains("价格"));
    assert!(first["扩展问题"].as_str().unwrap().contains("购买"));
    assert!(!first.to_string().contains("增长飞轮"));
    assert!(!first.to_string().contains("这一场景中"));
    assert_eq!(ws["steps"][1]["guideVersion"], 1);
    let prompt = Context::from(&ws).prompt(false);
    for fact in [
        "创业者",
        "试销线上课程",
        "商业模式与增长飞轮",
        "如何判断客户真实的付款意愿",
        "卖方",
    ] {
        assert!(prompt.contains(fact));
    }
    message(&mut ws, "访谈对象：潜在客户").await;
    assert_eq!(Context::from(&ws).scenario().unwrap().id, "buyer");
    let buyer = ws["steps"][1]["guideDraft"].clone();
    assert_ne!(buyer["主要问题"], first["主要问题"]);
    assert_ne!(buyer["扩展问题"], first["扩展问题"]);
    assert_eq!(ws["steps"][1]["guideVersion"], 2);
    message(&mut ws, "想了解什么：为什么会续费").await;
    assert_eq!(Context::from(&ws).scenario().unwrap().id, "returning-buyer");
    assert_eq!(ws["steps"][1]["fields"]["访谈对象"], "潜在客户");
    message(&mut ws, "想了解什么：第一次使用软件的过程").await;
    assert_eq!(Context::from(&ws).scenario().unwrap().id, "first-use");
    assert_eq!(ws["steps"][1]["guideVersion"], 4);
}

#[tokio::test]
async fn transcript_and_message_use_same_scene_and_preserve_manual_followups() {
    let mut ws = workshop();
    let mut discussion = ws.clone();
    let text = "访谈对象：果农，想了解什么：怎么决定何时去收购站";
    message(&mut ws, text).await;
    backfill_fields_from_activity_transcript(&mut discussion, 1, text, "", 11434).await;
    assert_eq!(
        ws["steps"][1]["guideDraft"],
        discussion["steps"][1]["guideDraft"]
    );
    assert!(ws["steps"][1]["fields"]["主要问题"]
        .as_str()
        .unwrap()
        .contains("装车"));
    message(&mut ws, "修改扩展问题：谁一起送果？").await;
    message(&mut ws, "学生拟题：你那次从哪个果园出发？").await;
    message(&mut ws, "追加追问：后面谁来验收？").await;
    let draft = &ws["steps"][1]["guideDraft"];
    assert!(draft["主要问题"]
        .as_str()
        .unwrap()
        .starts_with("你那次从哪个果园出发？"));
    assert_eq!(draft["扩展问题"], "谁一起送果？\n后面谁来验收？");
    assert_eq!(draft["扩展问题"], ws["steps"][1]["fields"]["扩展问题"]);
    let (revised, ai) = generate(
        &ws,
        "",
        11434,
        false,
        Some("请追问上次几点出发、到站排了多久、怎么判断轮到自己，先不要讨论解决方案。"),
    )
    .await;
    assert!(!ai);
    assert!(revised["主要问题"].as_str().unwrap().contains("几点出发"));
    assert!(revised["扩展问题"].as_str().unwrap().contains("排了多久"));
    assert!(!revised.to_string().contains("解决方案"));
    assert!(!revised.to_string().contains("请追问"));
    ws["steps"][1]["ready"] = json!(true);
    let before = ws["steps"][1]["guideDraft"].clone();
    message(&mut ws, "想了解什么：实际报价").await;
    assert_eq!(ws["steps"][1]["guideDraft"], before);
}

#[tokio::test]
async fn changing_hypothesis_changes_both_columns_outside_known_scenarios() {
    let mut ws = workshop();
    ws["steps"][0] = json!({
        "chosen": "如何根据实时线索判断选择依据？",
        "fields":{"目标用户":"观测员","具体场景":"夜间天文观测","遇到的问题":"厚云遮挡"}
    });
    message(
        &mut ws,
        "访谈对象：台站观测员；想了解什么：怎么改排观测顺序；学生拟题：上次观测是几点开始的？",
    )
    .await;
    let first = ws["steps"][1]["guideDraft"].clone();
    assert!(first["主要问题"].as_str().unwrap().contains("夜间天文观测"));
    assert!(first["主要问题"].as_str().unwrap().contains("改排观测顺序"));
    assert!(first["扩展问题"].as_str().unwrap().contains("厚云遮挡"));
    ws["steps"][0]["chosen"] = json!("观测员有哪些临时替代做法？");
    let (second, _) = generate(&ws, "", 11434, false, None).await;
    assert_ne!(first["主要问题"], second["主要问题"]);
    assert_ne!(first["扩展问题"], second["扩展问题"]);
    assert!(second["主要问题"]
        .as_str()
        .unwrap()
        .starts_with("上次观测是几点开始的？"));
    assert!(second["扩展问题"].as_str().unwrap().contains("额外"));
}

#[tokio::test]
async fn a_custom_action_changes_the_questions_without_changing_the_project() {
    let mut ws = workshop();
    ws["steps"][0] = json!({
        "chosen":"体验者在弯道转身时如何避免轮胎打滑？",
        "fields":{"目标用户":"体验者","具体场景":"使用助行器","遇到的问题":"看不见前轮"}
    });
    message(&mut ws, "访谈对象：体验者，想了解什么：如何观察地面情况").await;
    assert!(ws["steps"][1]["guideDraft"]["主要问题"]
        .as_str()
        .unwrap()
        .contains("弯道转身"));
    ws["steps"][0]["chosen"] = json!("体验者在狭窄走廊中如何操控方向盘？");
    let (second, _) = generate(&ws, "", 11434, false, None).await;
    for field in ["主要问题", "扩展问题"] {
        assert!(second[field].as_str().unwrap().contains("操控方向盘"));
        assert!(!second[field].as_str().unwrap().contains("打滑"));
    }
}

#[tokio::test]
async fn english_guide_and_student_questions_are_not_duplicated() {
    let mut ws = workshop();
    ws["engine"] = json!({"lang":"en"});
    let question = "When did you last teach this class?";
    message(&mut ws, &format!("Student Question: {question}")).await;
    message(
        &mut ws,
        "Interviewee: Professor, Interview Goal: lesson planning",
    )
    .await;
    let draft = &ws["steps"][1]["guideDraft"];
    let core = draft["主要问题"].as_str().unwrap();
    assert!(core.starts_with(question));
    assert!(core.contains("lesson"));
    let repeated = guide(
        vec![question.into(), "A?".into(), "B?".into()],
        vec!["B?".into(), "C?".into()],
        question,
    );
    assert_eq!(repeated["主要问题"], format!("{question}\nA?"));
    assert_eq!(repeated["扩展问题"], "B?\nC?");
}

#[tokio::test]
async fn booking_wait_is_not_a_queue_and_followups_ask_for_different_evidence() {
    let mut ws = workshop();
    ws["steps"][0] = json!({"chosen":"图书馆座位预约", "fields":{
        "目标用户":"读者", "具体场景":"看见已预约的空桌", "遇到的问题":"看不到保留期限，难以决定等候还是换楼层"
    }});
    message(
        &mut ws,
        "访谈对象：读者\n想了解什么：看不到保留期限，难以决定等候还是换楼层",
    )
    .await;
    let draft = &ws["steps"][1]["guideDraft"];
    assert!(draft["主要问题"].as_str().unwrap().contains("座"));
    assert!(!draft.to_string().contains("排的队"));
    assert!(draft["扩展问题"].as_str().unwrap().contains("换楼层"));
    assert_eq!(
        draft.to_string().matches("具体做了什么、结果怎样").count(),
        1
    );
    ws["steps"][0] = json!({"fields":{"具体场景":"等候远程通话"}});
    ws["steps"][1]["fields"] = json!({});
    assert!(Context::from(&ws)
        .scenario()
        .is_none_or(|s| s.id != "queue"));
}

#[tokio::test]
async fn audience_is_not_the_first_interviewees_name() {
    let state = test_state();
    for (who, expected) in [("雨天转车的乘客", "受访者 01"), ("小陈", "小陈")] {
        let mut ws = state.store.create_empty_workshop("换乘", "小组", "");
        let id = ws["id"].as_str().unwrap().to_owned();
        ws["steps"][0]["fields"] = json!({"目标用户":"雨天转车的乘客"});
        ws["steps"][1]["fields"] = json!({"访谈对象":who});
        ws["steps"][1]["guideDraft"] = json!({"主要问题":"如何换乘？"});
        state.store.save_workshop(&mut ws).unwrap();
        let body = json!({"action":"confirm_guide", "engine":{"model":""}});
        let response = crate::api_step_action_inner(state.clone(), id.clone(), 1, body).await;
        assert_eq!(response.status(), axum::http::StatusCode::OK);
        let saved = state.store.load_workshop(&id).unwrap();
        assert_eq!(saved["steps"][1]["interviews"][0]["interviewee"], expected);
        assert_eq!(saved["steps"][1]["fields"]["访谈对象"], who);
        assert!(!saved["steps"][1]["notes"]
            .to_string()
            .contains("+ 新建访谈对象"));
    }
    std::fs::remove_dir_all(&state.store.root_dir).unwrap();
}
