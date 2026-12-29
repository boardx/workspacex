use super::*;
#[tokio::test]
async fn offline_persona_details_are_not_padded_with_unreported_traits() {
    let ws = json!({"steps":[{"fields":{"目标用户":"接班者","具体场景":"上班时上一班已离线","遇到的问题":"文件版本混杂"}},
        {"fields":{"一句原话":"找不到新版本","观察到的行为":"逐个打开附件对照文件名"}},{"fields":{}}]});
    let (details, ai) = generate_persona_details(&ws, "接班者", "", 0).await;
    assert!(!ai);
    assert!(details["行为与偏好"]
        .to_string()
        .contains("逐个打开附件对照文件名"));
    assert!(!details.to_string().contains("家人朋友"));
    assert!(!details.to_string().contains("熟人"));
}
#[tokio::test]
async fn fast_report_identifies_project_and_separates_observations_from_plans() {
    let ws = json!({"title":"花园浇水", "teamName":"花房组", "steps":[
        {"fields":{"目标用户":"花园志愿者","具体场景":"查看花床","遇到的问题":"不知哪些已浇过"}},
        {"fields":{"访谈对象":"受访者 01","一句原话":"我怕又浇一遍","观察到的行为":"查看土壤并翻阅消息"}},
        {"fields":{"画像名称":"典型用户1","核心阻碍":"不知哪些已浇过","期望结果":"3步内轻松完成目标并获得安心感"},"hmwChoice":"我们如何交接浇水任务？"},
        {"fields":{"一句话点子":"翻牌：翻牌"}},{"selectedPrototypeId":"id-1","prototypeGallery":[{"id":"id-1","version":3}]},
        {"fields":{"本轮改进":"同一面标注日期","测试计时":"02:15 · 已完成","迭代分工":"P0 | 核对状态 | 陈 | 周五","测试目标":"一分钟辨认未浇区域"},"feedbackGrid":{"positive":"能看清","negative":"昨天的标识过期","question":"如何更新？","newIdea":"每班核对日期"}}
    ]});
    let md = generate_report(&ws, "", 0, true).await;
    assert!(md.lines().next().unwrap().contains("花园浇水"));
    assert!(md.contains("花房组 · 报告版本") && md.contains("原型 V3"));
    assert!(md.contains("专业背景待补"));
    assert!(md
        .split_once("### 3.2")
        .unwrap()
        .1
        .split_once("### 3.3")
        .unwrap()
        .0
        .contains("查看土壤并翻阅消息"));
    let evidence = md
        .split_once("### 4.2")
        .unwrap()
        .1
        .split_once("### 4.3")
        .unwrap()
        .0;
    assert!(evidence.contains("花园志愿者") && evidence.contains("我怕又浇一遍"));
    assert!(
        md.contains("- 操作卡点") && md.contains("昨天的标识过期") && md.contains("每班核对日期")
    );
    assert!(md.contains("02:15 · 已完成") && md.contains("P0 | 核对状态 | 陈 | 周五"));
    assert!(!md.contains("翻牌：翻牌"));
    assert!(!md.contains("3步内轻松"));
}
#[tokio::test]
async fn scene_can_be_an_event_sentence() {
    let (candidates, _) = generate_step1_candidates(
        &json!({"目标用户":"学生","具体场景":"越过走廊才发现杯子不见了","遇到的问题":"需逐层查询"}),
        "",
        0,
    )
    .await;
    assert!(!candidates.join("").contains("不见了中"));
}

#[test]
fn preview_switch_preserves_the_original_and_reopens_testing() {
    let mut ws = json!({"steps":[{},{},{},{},{"confirmed":true,"selectedPrototypeId":"old","prototypeGallery":[{"id":"old"},{"id":"new"}]},{"confirmed":true,"fields":{"测试目标":"目标"}}],"report":{"markdown":"报告","confirmed":true,"archived":true}});
    select_prototype_preview(&mut ws, "old");
    assert_eq!(ws["steps"][4]["confirmed"], true);
    select_prototype_preview(&mut ws, "new");
    assert_eq!(ws["steps"][4]["prototypeGallery"][0]["id"], "old");
    assert_eq!(ws["steps"][4]["confirmed"], false);
    assert_eq!(ws["steps"][5]["needsReview"], true);
    assert_eq!(ws["report"]["confirmed"], false);
    assert_eq!(ws["report"]["markdown"], "报告");
}

#[tokio::test]
async fn hmw_rewrites_cover_confirmation_evidence_and_the_other_user() {
    let ws = json!({"steps":[{},{},{"fields":{"核心阻碍":"关门后没有明确的归还方式，影响下一位居民取用"}}]});
    let (versions, used_model) = definition::hmw_rewrites(
        &ws,
        "我们如何让居民在工具间关门后完成归还并确认工具已被接收？",
        "",
        false,
        "",
        0,
    )
    .await;
    assert!(!used_model);
    assert!(versions[0].contains("凭据") && versions[0].contains("确认工具已被接收"));
    assert!(versions[2].contains("下一位居民取用"));
}
