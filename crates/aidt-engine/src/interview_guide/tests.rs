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
