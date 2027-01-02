use super::super::process_step_message;
use serde_json::{json, Value};

fn workshop() -> Value {
    let mut ws = json!({"steps":vec![json!({"fields":{}, "notes":[], "confirmed":false, "ready":false});6]});
    ws["steps"][0]["chosen"] = json!("乘客如何判断等车时间？");
    ws["steps"][3]["ideas"] = json!({"phase":"sketch", "sketches":["地图","倒计时"], "variants":[], "votes":{}});
    ws
}

async fn send(ws: &mut Value, index: usize, message: &str) -> Value {
    let before = ws["steps"][index]["notes"].as_array().unwrap().len();
    let response = process_step_message(ws, index, message, "", 0).await.unwrap();
    let notes = ws["steps"][index]["notes"].as_array().unwrap();
    assert_eq!(notes.len(), before + 1, "{message}");
    assert_eq!(notes[before]["value"], message);
    assert_eq!(notes[before]["reply"], response["reply"]);
    assert_eq!(notes[before]["aiPowered"], false);
    assert_eq!(response["aiPowered"], false);
    response
}

async fn coaching(ws: &mut Value, index: usize, message: &str) {
    let before = ws.clone();
    let response = send(ws, index, message).await;
    assert_eq!(response["guideOnly"], true, "{index} {message} {response}");
    assert_eq!(ws["steps"][index]["notes"].as_array_mut().unwrap().pop().unwrap()["guideOnly"], true);
    assert_eq!(*ws, before, "{index} {message}");
}

#[tokio::test]
async fn help_is_chat_only_and_confirmation_guards_every_step() {
    let mut ws = workshop();
    ws["steps"][2]["personaChosen"] = json!("小林");
    ws["steps"][2]["hmwChoice"] = json!("如何知道车到哪了？");
    for (index, edit) in [
        (1, "访谈对象改为老师"),
        (2, "设计问题改为我们如何帮助学生赶上车？"),
        (3, "上一个点子改为语音播报"),
        (4, "原型用途改为展示到站时间"),
        (5, "现场反馈改为太小"),
    ] {
        for message in [
            "你好",
            "第一个",
            "第二个",
            "请确认提纲",
            "举个例子",
            "这一步怎么做？",
            "怎么修改",
            "不太对",
            "改成",
            "不对",
            "我想改一下",
            "能帮我改一下吗",
            "how do I change it?",
        ] {
            coaching(&mut ws, index, message).await;
        }
        ws["steps"][index]["confirmed"] = json!(true);
        coaching(&mut ws, index, edit).await;
        coaching(&mut ws, index, "新的草稿").await;
    }
}

#[tokio::test]
async fn guide_changes_reuse_the_versioned_draft_and_keep_real_interview_data() {
    let mut ws = workshop();
    let response = send(&mut ws, 1, "访谈对象改为上班族").await;
    assert!(response["reply"].as_str().unwrap().contains("访谈目标"));
    send(&mut ws, 1, "访谈目标改为上次赶车时有哪些困难？").await;
    assert_eq!(ws["steps"][1]["guideVersion"], 1);
    send(&mut ws, 1, "学生拟题：能讲讲上次怎么等车的吗？").await;
    send(&mut ws, 1, "访谈对象：夜班乘客").await;
    let step = &mut ws["steps"][1];
    assert_eq!(step["fields"]["访谈对象"], "夜班乘客");
    assert_eq!(step["fields"]["想了解什么"], "上次赶车时有哪些困难？");
    assert!(step["guideDraft"]["主要问题"].as_str().unwrap().contains("能讲讲上次怎么等车的吗？"));
    assert!(step["guideVersion"].as_u64().unwrap() >= 2);
    step["ready"] = json!(true);
    step["activeInterviewId"] = json!("b");
    step["interviews"] = json!([{"id":"a","selectedQuote":"保留"},{"id":"b","transcript":"他说：还要等多久？"}]);
    coaching(&mut ws, 1, "访谈目标改为别的事情").await;
    coaching(&mut ws, 1, "一句原话：记录中不存在的句子").await;
    send(&mut ws, 1, "一句原话：还要等多久？").await;
    send(&mut ws, 1, "观察到的行为：看了三次手机").await;
    let rows = &ws["steps"][1]["interviews"];
    assert_eq!(rows[0]["selectedQuote"], "保留");
    assert_eq!(rows[1]["selectedQuote"], "还要等多久？");
    assert_eq!(rows[1]["transcript"], "他说：还要等多久？");
    assert_eq!(rows[1]["behavior"], "看了三次手机");
    assert_eq!(rows[1]["context"], "看了三次手机");
    ws["steps"][1]["interviews"][1]["context"] = json!("周末在站台");
    send(&mut ws, 1, "Observed Behavior: Looked at watch").await;
    send(&mut ws, 1, "Key User Quote: 还要等多久？").await;
    assert_eq!(ws["steps"][1]["interviews"][1]["context"], "周末在站台");
    assert_eq!(ws["steps"][1]["interviews"][1]["behavior"], "Looked at watch");
}

#[tokio::test]
async fn edit_the_active_persona_then_explicitly_redraft_the_selected_hmw() {
    let mut ws = workshop();
    coaching(&mut ws, 2, "设计问题改为我们如何让等车更容易？").await;
    let step = &mut ws["steps"][2];
    step["personaCandidates"] = json!([{"id":"a","name":"小林","coreNeed":"等车"},{"id":"b","coreNeed":"回家"}]);
    step["activePersonaId"] = json!("a");
    step["personaConfirmed"] = json!(false);
    send(&mut ws, 2, "核心需求改为预估到站时间").await;
    let step = &mut ws["steps"][2];
    assert_eq!(step["fields"]["核心需求"], "预估到站时间");
    assert_eq!(step["personaCandidates"][0]["coreNeed"], "预估到站时间");
    assert_eq!(step["personaCandidates"][1]["coreNeed"], "回家");
    assert_eq!(step["personaChosen"], "小林");
    step["personaConfirmed"] = json!(true);
    step["hmwChoice"] = json!("旧问题");
    step["fields"]["HMW问题"] = json!("旧问题");
    step["ready"] = json!(true);
    step["canConfirm"] = json!(true);
    coaching(&mut ws, 2, "核心需求改为停运时间").await;
    coaching(&mut ws, 2, "设计问题改为旧问题").await;
    coaching(&mut ws, 2, "我们如何修改这个 HMW？").await;
    let result = send(&mut ws, 2, "设计问题改为我们如何帮助乘客判断是否继续等待？").await;
    let step = &ws["steps"][2];
    assert!(step["hmwChoice"].is_null() && step["fields"]["HMW问题"].is_null());
    assert_eq!(step["hmwOriginal"], "我们如何帮助乘客判断是否继续等待？");
    assert_eq!(step["hmwRewrites"].as_array().unwrap().len(), 3);
    assert_eq!(step["ready"], false);
    assert_eq!(step["canConfirm"], false);
    assert!(result["reply"].as_str().unwrap().contains("选定"));
}

#[tokio::test]
async fn revise_only_the_last_editable_idea_in_this_round() {
    let mut ws = workshop();
    send(&mut ws, 3, "上一个点子改为语音播报").await;
    let ideas = &mut ws["steps"][3]["ideas"];
    assert_eq!(ideas["sketches"], json!(["地图", "语音播报"]));
    ideas["phase"] = json!("scamper");
    ideas["variants"] = json!([{"method":"替换","detail":"旧内容"}]);
    send(&mut ws, 3, "Change the last idea to a visual alert").await;
    assert_eq!(ws["steps"][3]["ideas"]["variants"], json!([{"method":"替换","detail":"a visual alert"}]));
    ws["steps"][3]["ideas"]["votes"] = json!({"v0":1});
    coaching(&mut ws, 3, "上一个点子改为颜色提示").await;
    ws["steps"][3]["ideas"]["votes"] = json!({});
    ws["steps"][3]["top3Cards"] = json!([{"id":"v0"}]);
    coaching(&mut ws, 3, "上一个点子改为颜色提示").await;
    coaching(&mut ws, 3, "再补充一个点子").await;
    ws["steps"][3]["selectedTop3Id"] = json!("v0");
    coaching(&mut ws, 3, "上一个点子改为颜色提示").await;
    let mut empty = workshop();
    empty["steps"][3]["ideas"]["sketches"] = json!([]);
    coaching(&mut empty, 3, "上一个点子改为颜色提示").await;
}

#[tokio::test]
async fn prototype_edits_and_field_observations_do_not_invent_visuals_or_quadrants() {
    let mut ws = workshop();
    send(&mut ws, 4, "原型用途改为查车次").await;
    send(&mut ws, 4, "展示图说明改为两行到站时间").await;
    assert_eq!(ws["steps"][4]["fields"], json!({"原型用途":"查车次","展示图说明":"两行到站时间"}));
    assert_ne!(ws["steps"][4]["canConfirm"], true);
    ws["steps"][4]["customPrototypeImage"] = json!("原图");
    send(&mut ws, 4, "展示图说明：一张路线图").await;
    assert_eq!(ws["steps"][4]["customPrototypeImage"], "原图");
    send(&mut ws, 5, "测试目标改为乘客能独立查看到站时间吗？").await;
    assert_eq!(ws["steps"][5]["fields"], json!({"测试目标":"乘客能独立查看到站时间吗？"}));
    assert_eq!(ws["steps"][5]["ready"], false);
    coaching(&mut ws, 5, "现场反馈：还没测试").await;
    let result = send(&mut ws, 5, "现场反馈改为要等多久？").await;
    assert!(result["reply"].as_str().unwrap().contains("亮点、问题、疑问还是新点子"));
    coaching(&mut ws, 5, "现场反馈：还没测试").await;
    assert_eq!(ws["steps"][5]["fields"]["现场反馈"], "要等多久？");
    assert_ne!(ws["steps"][5]["canConfirm"], true);
    let grid = json!({"positive":"","negative":"","question":"要等多久？","newIdea":""});
    ws["steps"][5]["feedbackGrid"] = grid.clone();
    coaching(&mut ws, 5, "现场反馈改为车站太小").await;
    send(&mut ws, 5, "本轮改进改为补充倒计时").await;
    assert_eq!(ws["steps"][5]["fields"]["优先改进项"], "补充倒计时");
    assert_eq!(ws["steps"][5]["feedbackGrid"], grid);
    assert_eq!(ws["steps"][5]["canConfirm"], true);
}

#[tokio::test]
async fn accept_english_labels_and_report_the_change_in_the_active_language() {
    let mut ws = workshop();
    ws["engine"] = json!({"lang":"en-US"});
    for (index, label, key) in [
        (1, "Interviewee", "访谈对象"),
        (1, "Interview Goal", "想了解什么"),
        (2, "Core Needs", "核心需求"),
        (4, "Prototype Purpose", "原型用途"),
        (4, "Visual Explanation", "展示图说明"),
        (5, "Testing Goal", "测试目标"),
        (5, "Live Feedback", "现场反馈"),
        (5, "Key Improvements", "本轮改进"),
    ] {
        let response = send(&mut ws, index, &format!("{label}: bus stop")).await;
        assert_eq!(ws["steps"][index]["fields"][key], "bus stop");
        assert!(response["reply"].as_str().unwrap().contains(label));
    }
    send(&mut ws, 1, "Student question: What happened?").await;
    assert_eq!(ws["steps"][1]["studentQuestion"], "What happened?");
    ws["steps"][2]["personaChosen"] = json!("Lee");
    send(&mut ws, 2, "Change the design question to How might we help Lee?").await;
    assert_eq!(ws["steps"][2]["hmwOriginal"], "How might we help Lee?");
}

#[tokio::test]
async fn place_the_original_observation_only_in_the_requested_empty_quadrant() {
    for (input, cell) in [
        ("亮点", "positive"),
        ("问题", "negative"),
        ("疑问", "question"),
        ("新点子", "newIdea"),
        ("Positive", "positive"),
        ("Negative", "negative"),
        ("Question", "question"),
        ("New Idea", "newIdea"),
        ("+ 有效亮点", "positive"),
        ("△ 操作卡点", "negative"),
        ("? 用户疑问", "question"),
        ("✦ 新点子", "newIdea"),
        ("+ Worked well", "positive"),
        ("△ Friction", "negative"),
        ("? Questions", "question"),
        ("✦ Ideas", "newIdea"),
        ("操作卡点。", "negative"),
        ("Worked well.", "positive"),
    ] {
        let mut ws = workshop();
        let en = input.chars().any(|c| c.is_ascii_alphabetic());
        ws["engine"]["lang"] = json!(if en { "en" } else { "zh" });
        coaching(&mut ws, 5, input).await;
        let note = "还要等多久？";
        ws["steps"][5]["fields"] = json!({"测试目标":"查看车次", "现场反馈":note});
        let response = send(&mut ws, 5, input).await;
        let reply = response["reply"].as_str().unwrap();
        assert!(reply.contains(input) && reply.contains(note));
        assert!(reply.contains(if en { "change first" } else { "改哪一处" }));
        let step = &ws["steps"][5];
        let mut expected = json!({"positive":"","negative":"","question":"","newIdea":""});
        expected[cell] = json!(note);
        assert_eq!(step["feedbackGrid"], expected);
        assert_eq!(step["fields"]["现场反馈"], note);
        assert_eq!(step["canConfirm"], false);
        coaching(&mut ws, 5, "问题").await;
        coaching(&mut ws, 5, "positive").await;
    }
    let mut ws = workshop();
    ws["steps"][5]["fields"] = json!({"测试目标":"查车次","现场反馈":"看不清","本轮改进":"放大字号"});
    ws["steps"][5]["confirmed"] = json!(true);
    coaching(&mut ws, 5, "问题").await;
    ws["steps"][5]["confirmed"] = json!(false);
    send(&mut ws, 5, "问题").await;
    assert_eq!(ws["steps"][5]["canConfirm"], true);
}

#[tokio::test]
async fn ambiguous_questions_or_cross_step_edits_keep_existing_prototype_fields() {
    let mut ws = workshop();
    ws["steps"][4]["fields"] = json!({"原型用途":"等车","展示图说明":"站牌"});
    for input in [
        "这个怎么改？",
        "能帮我吗？",
        "什么是目标用户？",
        "帮我看看行吗？",
        "第一步是什么意思？",
        "测试目标改为检查备课",
        "原型用途改为老师备课可以吗？",
    ] {
        coaching(&mut ws, 4, input).await;
    }
}
