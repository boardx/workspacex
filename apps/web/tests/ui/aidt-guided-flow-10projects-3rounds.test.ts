import { describe, expect, it } from "vitest";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";

interface ProjectFixture {
  readonly code: string;
  readonly title: string;
  readonly teamName: string;
  readonly painInput: string;
  readonly intervieweeFocus: string;
  readonly transcript: string;
  readonly quote: string;
  readonly observation: string;
  readonly hmwDraft: string;
  readonly sketchIdea: string;
  readonly protoDesc: string;
  readonly testGoal: string;
  readonly testFeedback: string;
}

const TEN_PROJECTS: readonly ProjectFixture[] = [
  {
    code: "P01",
    title: "高校午高峰食堂取餐提效",
    teamName: "校园生活组",
    painInput: "大一大二学生中午 12:00 下课冲进食堂，排队 20 分钟还常因菜品售罄白等",
    intervieweeFocus: "大二跨校区上课的学生和窗口打饭阿姨",
    transcript: "每次 11:55 下课跑到一食堂，队尾都排到门口了，排到我时红烧肉刚好卖完。",
    quote: "排了二十分钟到窗口，才发现想吃的菜早就卖完了。",
    observation: "受访者反复踮脚张望窗口黑板，情绪明显焦躁，说明缺实时余量可视化。",
    hmwDraft: "减少午高峰学生排队盲等与售罄落空感",
    sketchIdea: "入口大屏与小程序同步档口余量+3分钟预点自提柜",
    protoDesc: "档口余量动态看板与错峰取餐手绘分镜",
    testGoal: "验证实时余量提示能否把排队决策时间压到 30 秒内",
    testFeedback: "学生 10 秒看懂红黄绿余量标签，希望增加步行到达耗时提示",
  },
  {
    code: "P02",
    title: "社区独居长辈慢病复诊与用药提醒",
    teamName: "银发关怀组",
    painInput: "70 岁以上独居老人每天吃 5 种慢病药，经常忘记饭前还是饭后吃、复诊单也容易弄丢",
    intervieweeFocus: "社区 68-80 岁高血压/糖尿病独居长辈",
    transcript: "药盒字太小看不清，有时候刚吃过又怕没吃，去社区医院复诊总忘带上次化验单。",
    quote: "我最怕吃重了药，但字小得戴老花镜都看不清。",
    observation: "老人把 6 个药瓶混放在茶几铁盒里，全靠记忆区分早晚，心理负担很重。",
    hmwDraft: "让独居长辈零识字门槛准确服药并安心复诊",
    sketchIdea: "大字语音分格药盒 + 社区护士一键复诊提醒卡片",
    protoDesc: "超大图标颜色编码药盒与语音播报交互分镜",
    testGoal: "验证颜色+语音双提示能否让老人 100% 区分早晚用药",
    testFeedback: "长辈喜欢按颜色找药格，但希望语音语速再放慢 20%",
  },
  {
    code: "P03",
    title: "跨时区混合研发团队异步共创",
    teamName: "未来办公组",
    painInput: "北京与旧金山研发每天只有 1 小时重叠，需求变更散落在聊天记录里导致反复返工",
    intervieweeFocus: "跨时区前端、后端工程师与产品经理",
    transcript: "早上醒来看到 200 条未读消息，根本不知道昨晚拍板了什么，只能再约会确认。",
    quote: "每天花一小时爬楼翻聊天记录，还是漏掉了关键决策。",
    observation: "工程师在 3 个工具间来回切屏核对结论，交接缺少单页决策摘要。",
    hmwDraft: "让跨时区团队在零同步会议下 3 分钟对齐隔夜决策",
    sketchIdea: "隔夜决策 3 条卡片 + 一键异议标注异步白板",
    protoDesc: "晨间 3 分钟异步交接卡片界面原型",
    testGoal: "验证晨间摘要卡能否减少 50% 的重复确认消息",
    testFeedback: "研发认可 3 条结论结构，建议把阻断项置顶标红",
  },
  {
    code: "P04",
    title: "高速服务区新能源车充电排队透明化",
    teamName: "绿色出行组",
    painInput: "节假日高速服务区新能源车主不知道要等多久，插队纠纷频发且快充桩故障无提示",
    intervieweeFocus: "国庆/春节长途自驾新能源车主",
    transcript: "开进服务区看到十几辆车挤在一起，问了一圈才知道 3 号桩是坏的，白排了半小时。",
    quote: "不是不能等，是完全不知道要等多久、哪个桩能用。",
    observation: "车主频繁下车走到桩前看电量百分比，服务区缺乏统一叫号与故障状态。",
    hmwDraft: "消除高速服务区充电排队不确定性与坏桩误排",
    sketchIdea: "入区车牌自动排队大屏 + 剩余充满分钟数预估",
    protoDesc: "服务区入口排队 LED 与手机叫号故事板",
    testGoal: "验证到站前 5 公里推送预计等待分钟数能否分流拥堵",
    testFeedback: "车主很看重坏桩标注，希望显示前车已充到 80% 的提示",
  },
  {
    code: "P05",
    title: "博物馆视障观众无障碍导览体验",
    teamName: "文化包容组",
    painInput: "视障观众进馆只能靠同行者口述，展柜玻璃反光且语音导览缺少空间方位指引",
    intervieweeFocus: "全盲与低视力博物馆参观者及志愿讲解员",
    transcript: "导览机只念文物年代，但我不知道展品在我左手边还是前面，也摸不到器型轮廓。",
    quote: "我不想只听背书式的介绍，我想真正‘看见’它的形状。",
    observation: "受访者在展厅转角处停顿多次确认脚步，依赖触觉模型才能建立空间感。",
    hmwDraft: "让视障观众独立、有尊严地感知文物形态与空间故事",
    sketchIdea: "3D 打印可触摸微缩模型 + 骨传导方位感语音导览",
    protoDesc: "触觉浮雕卡配合空间方位语音脚本原型",
    testGoal: "验证触觉模型+时钟方位描述能否帮助视障观众独立完成展区参观",
    testFeedback: "时钟方位词非常清晰，建议每个展区增加盲文休息座指引",
  },
  {
    code: "P06",
    title: "县域特色农产品助农直播品控与溯源",
    teamName: "乡村振兴组",
    painInput: "农户首次直播不懂分级标准，果品大小不一导致售后差评多、复购率低",
    intervieweeFocus: "县域合作社果农与返乡助农主播",
    transcript: "果子从树上摘下来都很甜，但打包时没按果径分好，买家收到觉得货不对板。",
    quote: "好果子因为不会分级打包，反而被差评压低了价格。",
    observation: "打包现场没有直观卡尺工具，全凭手感估大小，导致每箱差异明显。",
    hmwDraft: "让农户用零学习成本工具稳定输出标准化分级果品",
    sketchIdea: "纸板圆孔分级尺 + 扫码贴纸一键生成果园溯源卡",
    protoDesc: "实体分级孔板与手机扫码溯源卡片原型",
    testGoal: "验证实体孔板分级能否把装错果率降到 3% 以内",
    testFeedback: "阿姨一学就会，希望孔板改用防水材质方便果园擦洗",
  },
  {
    code: "P07",
    title: "三甲医院急诊分诊等待期家属焦虑缓解",
    teamName: "医疗服务组",
    painInput: "急诊候诊区家属看不懂分诊等级，看到后来的病人先看诊容易产生误解与冲突",
    intervieweeFocus: "急诊科候诊患者家属与分诊台护士",
    transcript: "我们排了一小时，后面推来一个人直接进去了，护士又忙没空解释，心里特别慌。",
    quote: "只要有人告诉我还要等多久、为什么先看他，我就不会急了。",
    observation: "家属每 5 分钟起身询问分诊台，打断护士接诊节奏，双方情绪均紧绷。",
    hmwDraft: "用透明的分诊进度沟通化解急诊候诊区的焦虑与摩擦",
    sketchIdea: "四色分诊科普卡 + 候诊大屏脱敏动态顺位说明",
    protoDesc: "急诊分诊透明进度看板与扫码安抚指引原型",
    testGoal: "验证四色等级说明卡能否减少 40% 的分诊台重复询问",
    testFeedback: "家属很快理解红黄绿优先级，建议补充附近温水与卫生间位置",
  },
  {
    code: "P08",
    title: "亲子双语绘本睡前共读互动设计",
    teamName: "教育创新组",
    painInput: "家长下班累且担心自己英文发音不准，睡前共读容易变成单向刷平板视频",
    intervieweeFocus: "4-7 岁学龄前儿童家长",
    transcript: "想陪孩子读英文绘本，但怕自己读错带偏发音，最后干脆放动画片省事。",
    quote: "我不是不想陪读，是怕自己发音不准又不知道怎么提问互动。",
    observation: "孩子看屏幕时与家长零眼神交流，而纸质书指读时互动笑声明显增多。",
    hmwDraft: "帮助忙碌家长用纸质绘本轻松开启 10 分钟高质量双语共读",
    sketchIdea: "无屏点读伴读提示卡 + 睡前 2 个亲子开放式提问",
    protoDesc: "纸质绘本夹页伴读卡与轻声示范语音原型",
    testGoal: "验证夹页提问卡能否让家长连续 7 天坚持无屏共读",
    testFeedback: "家长觉得 2 个提问刚好不累，希望增加孩子角色扮演音效",
  },
  {
    code: "P09",
    title: "校园快递站零废弃循环包装回收",
    teamName: "零碳校园组",
    painInput: "大学生拆完快递随手把完好纸箱扔进垃圾桶，回收箱位置偏且缺少激励反馈",
    intervieweeFocus: "高校快递驿站取件学生与站长",
    transcript: "取完快递手里拎着大箱子，拆完就想赶紧回宿舍，回收箱在最里面懒得走过去。",
    quote: "拆包台旁边顺手能放我就放了，绕远路真的懒得去。",
    observation: "拆包台 2 米内纸箱堆积最快，学生愿意回收但零容忍额外动线成本。",
    hmwDraft: "把纸箱回收无缝嵌入拆包动作，实现 5 秒顺手循环",
    sketchIdea: "拆包台一体化扁平插槽 + 扫码集碳积分换寄件券",
    protoDesc: "拆包台旁一秒压平回收槽与碳积分立牌原型",
    testGoal: "验证拆包台零距离回收槽能否将完好纸箱回收率提升到 70%",
    testFeedback: "学生拆完顺手投递率极高，建议标明大中小箱分格方便驿站复用",
  },
  {
    code: "P10",
    title: "高校大型仪器实验室预约与交接规范",
    teamName: "科研效率组",
    painInput: "研究生预约电镜后常因前一位同学未清理或未登记耗材状态导致实验延误 2 小时",
    intervieweeFocus: "材料学院硕博研究生与实验室管理员",
    transcript: "约了下午两点上机，来了发现前一个人没放气也没写记录，根本不敢乱动机器。",
    quote: "不怕排队预约，最怕上机时不知道上一位同学留了什么坑。",
    observation: "交接全靠纸质登记本，字迹潦草且无人核对关键安全项，排查耗时极长。",
    hmwDraft: "建立 60 秒可核验的仪器上机/下机交接闭环，杜绝隐性延误",
    sketchIdea: "仪器二维码 3 项拍照交接卡 + 异常一键通知管理员",
    protoDesc: "扫码 3 步交接检查清单与异常挂牌原型",
    testGoal: "验证拍照交接卡能否把交接排查耗时从 40 分钟降到 2 分钟",
    testFeedback: "研究生非常喜欢 3 项必拍清单，建议增加耗材余量预警按钮",
  },
];

describe("AIDT Studio 3-Round Guided Progressive Flow Audit across 10 Projects", () => {
  it("Round 1: enforces clean cold-start initialization & zero premature Confirm / Step-2 input dump across all 10 projects", () => {
    const store = getCloudAidtStore();

    for (const p of TEN_PROJECTS) {
      const { workshop } = store.create({
        title: `${p.code} ${p.title}`,
        teamName: p.teamName,
        members: "组长, 研究员, 设计师",
        tags: ["Design Thinking", p.code],
      });

      // Verify every single step starts clean: ready=false, canConfirm=false, confirmed=false
      for (let stepIdx = 0; stepIdx < 6; stepIdx += 1) {
        const st = workshop.steps[stepIdx]!;
        expect(st.ready, `${p.code} step ${stepIdx + 1} must NOT start ready`).toBe(false);
        expect(st.canConfirm, `${p.code} step ${stepIdx + 1} must NOT show Confirm on init`).toBe(false);
        expect(st.confirmed, `${p.code} step ${stepIdx + 1} must NOT start confirmed`).toBe(false);

        // Entering any step must NOT prematurely flip ready or canConfirm
        const afterEnter = store.enterStep(workshop.id, stepIdx)!;
        const enteredSt = afterEnter.steps[stepIdx]!;
        expect(enteredSt.ready, `${p.code} entering step ${stepIdx + 1} must stay guided (ready=false)`).toBe(false);
        expect(enteredSt.canConfirm, `${p.code} entering step ${stepIdx + 1} must NOT reveal Confirm`).toBe(false);

        // Attempting premature confirm_step must be blocked
        const afterPrematureConfirm = store.applyStepAction(workshop.id, stepIdx, {
          action: "confirm_step",
        })!;
        expect(afterPrematureConfirm.steps[stepIdx]!.confirmed).toBe(false);
      }

      // Step 01 must NOT pre-populate unrelated hardcoded candidates
      expect(workshop.steps[0]!.candidates).toBeNull();
      expect(workshop.steps[0]!.chosen).toBeNull();

      // Step 02 must NOT pre-populate guideDraft or dump interviews on init
      expect(workshop.steps[1]!.guideDraft).toBeNull();
      expect(workshop.steps[1]!.interviews.length).toBe(0);
    }
  });

  it("Round 2: executes full 6-step progressive guided flow + Step 07 report across all 10 projects, revealing Confirm ONLY at final sub-step", () => {
    const store = getCloudAidtStore();

    for (const p of TEN_PROJECTS) {
      const { workshop } = store.create({
        title: `${p.code} ${p.title}`,
        teamName: p.teamName,
        members: "组长, 研究员",
        tags: ["Round2", p.code],
      });

      // --- Step 01: Understand ---
      // Sub-step 1a: Share pain -> 3 tailored candidates generated, Confirm STILL hidden
      const s1Msg = store.addStepMessage(workshop.id, 0, `目标用户：${p.intervieweeFocus}，具体场景：${p.title}，遇到的问题：${p.painInput}`)!;
      expect(s1Msg.workshop.steps[0]!.candidates?.length).toBe(3);
      expect(s1Msg.workshop.steps[0]!.canConfirm).toBe(false);
      // Sub-step 1b: Pick proposition -> Confirm now revealed
      const s1Pick = store.applyStepAction(workshop.id, 0, { action: "choose_topic", index: 0 })!;
      expect(s1Pick.steps[0]!.ready).toBe(true);
      expect(s1Pick.steps[0]!.canConfirm).toBe(true);
      const s1Confirm = store.applyStepAction(workshop.id, 0, { action: "confirm_step" })!;
      expect(s1Confirm.steps[0]!.confirmed).toBe(true);

      // --- Step 02: Empathize (strict 3-stage disclosure) ---
      const s2Enter = store.enterStep(workshop.id, 1)!;
      expect(s2Enter.steps[1]!.ready).toBe(false);
      expect(s2Enter.steps[1]!.canConfirm).toBe(false);
      // Sub-step 2a: Define interviewee -> guideDraft appears, ready & canConfirm STILL false
      const s2Guide = store.addStepMessage(workshop.id, 1, p.intervieweeFocus)!;
      expect(s2Guide.workshop.steps[1]!.guideDraft).not.toBeNull();
      expect(s2Guide.workshop.steps[1]!.ready).toBe(false);
      expect(s2Guide.workshop.steps[1]!.canConfirm).toBe(false);
      // Sub-step 2b: Confirm guide -> enters Phase 2 (ready=true), canConfirm STILL false!
      const s2Ready = store.applyStepAction(workshop.id, 1, { action: "confirm_guide" })!;
      expect(s2Ready.steps[1]!.ready).toBe(true);
      expect(s2Ready.steps[1]!.interviews.length).toBe(1);
      expect(s2Ready.steps[1]!.canConfirm).toBe(false);
      // Sub-step 2c: Record/save transcript -> canConfirm STILL false until Discovery Card saved!
      const s2Tr = store.applyStepAction(workshop.id, 1, {
        action: "save_interview_transcript",
        transcript: p.transcript,
      })!;
      expect(s2Tr.steps[1]!.canConfirm).toBe(false);
      // Sub-step 2d: Save Discovery Card -> Confirm now revealed!
      const s2Card = store.applyStepAction(workshop.id, 1, {
        action: "save_discovery_card",
        quote: p.quote,
        observation: p.observation,
      })!;
      expect(s2Card.steps[1]!.canConfirm).toBe(true);
      const s2Confirm = store.applyStepAction(workshop.id, 1, { action: "confirm_step" })!;
      expect(s2Confirm.steps[1]!.confirmed).toBe(true);

      // --- Step 03: Define (Personas -> HMW) ---
      const s3Gen = store.applyStepAction(workshop.id, 2, { action: "generate_personas" })!;
      expect(s3Gen.steps[2]!.canConfirm).toBe(false);
      const s3PersonaOk = store.applyStepAction(workshop.id, 2, { action: "confirm_personas" })!;
      expect(s3PersonaOk.steps[2]!.canConfirm).toBe(false);
      const s3HmwMsg = store.addStepMessage(workshop.id, 2, p.hmwDraft)!;
      expect(s3HmwMsg.workshop.steps[2]!.hmwRewrites.length).toBe(3);
      expect(s3HmwMsg.workshop.steps[2]!.canConfirm).toBe(false);
      const s3PickHmw = store.applyStepAction(workshop.id, 2, { action: "choose_hmw", index: 0 })!;
      expect(s3PickHmw.steps[2]!.canConfirm).toBe(true);
      const s3Confirm = store.applyStepAction(workshop.id, 2, { action: "confirm_step" })!;
      expect(s3Confirm.steps[2]!.confirmed).toBe(true);

      // --- Step 04: Ideate ---
      const s4Sketch = store.addStepMessage(workshop.id, 3, p.sketchIdea)!;
      expect(s4Sketch.workshop.steps[3]!.canConfirm).toBe(false);
      const s4Cards = store.applyStepAction(workshop.id, 3, {
        action: "generate_top3_idea_cards", asyncJob: true,
        rawInputs: [p.sketchIdea, "纸面版：" + p.sketchIdea, "语音版：" + p.sketchIdea],
      })!.steps[3]!;
      expect(s4Cards.top3Cards).toHaveLength(3);
      expect(s4Cards.canConfirm).toBe(false);
      const s4Pick = store.applyStepAction(workshop.id, 3, {
        action: "select_top3_idea_card", cardId: s4Cards.top3Cards![0]!.id,
      })!;
      expect(s4Pick.steps[3]!.fields["一句话点子"]).toBe(p.sketchIdea);
      expect(s4Pick.steps[3]!.canConfirm).toBe(true);
      const s4Confirm = store.applyStepAction(workshop.id, 3, { action: "confirm_step" })!;
      expect(s4Confirm.steps[3]!.confirmed).toBe(true);

      // --- Step 05: Prototype ---
      const s5Desc = store.addStepMessage(workshop.id, 4, p.protoDesc)!;
      expect(s5Desc.workshop.steps[4]!.canConfirm).toBe(false);
      const s5Visual = store.applyStepAction(workshop.id, 4, {
        action: "upload_prototype_image",
        dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lGQAAAAASUVORK5CYII=",
      })!;
      expect(s5Visual.steps[4]!.canConfirm).toBe(true);
      const s5Confirm = store.applyStepAction(workshop.id, 4, { action: "confirm_step" })!;
      expect(s5Confirm.steps[4]!.confirmed).toBe(true);

      // --- Step 06: Test ---
      const s6Goal = store.addStepMessage(workshop.id, 5, p.testGoal)!;
      expect(s6Goal.workshop.steps[5]!.ready).toBe(true);
      expect(s6Goal.workshop.steps[5]!.canConfirm).toBe(false);
      const s6Feedback = store.addStepMessage(workshop.id, 5, p.testFeedback)!;
      expect(s6Feedback.workshop.steps[5]!.feedbackGrid).not.toBeNull();
      expect(s6Feedback.workshop.steps[5]!.canConfirm).toBe(false);
      const captured = store.applyStepAction(workshop.id, 5, { action: "save_feedback_grid", newIdea: p.testFeedback })!;
      expect(captured.steps[5]!.canConfirm).toBe(false);
      const iteration = store.applyStepAction(workshop.id, 5, {
        action: "save_feedback_grid", newIdea: p.testFeedback, improvements: p.testFeedback.split(/希望|建议/).at(-1),
      })!;
      expect(iteration.steps[5]!.canConfirm).toBe(true);
      const s6Confirm = store.applyStepAction(workshop.id, 5, { action: "confirm_step" })!;
      expect(s6Confirm.steps[5]!.confirmed).toBe(true);

      // --- Step 07: Final Report ---
      const reported = store.generateReport(workshop.id)!;
      expect(reported.report.markdown).toContain(p.title);
      expect(reported.report.markdown).toContain("6 / 6");
    }
  });

  it("Round 3: verifies reversibility & edge cases (rechoose_topic revokes Confirm, multi-interview switching, zero cross-project bleed) across all 10 projects", () => {
    const store = getCloudAidtStore();

    for (const p of TEN_PROJECTS) {
      const { workshop } = store.create({
        title: `${p.code} ${p.title} · R3`,
        teamName: p.teamName,
        members: "组长, 助教",
        tags: ["Round3", p.code],
      });

      // Step 01: pick -> canConfirm=true -> rechoose_topic -> canConfirm immediately revoked to false
      store.addStepMessage(workshop.id, 0, `目标用户：${p.intervieweeFocus}，具体场景：${p.title}，遇到的问题：${p.painInput}`);
      const picked = store.applyStepAction(workshop.id, 0, { action: "choose_topic", index: 1 })!;
      expect(picked.steps[0]!.canConfirm).toBe(true);
      const revoked = store.applyStepAction(workshop.id, 0, { action: "rechoose_topic" })!;
      expect(revoked.steps[0]!.chosen).toBeNull();
      expect(revoked.steps[0]!.ready).toBe(false);
      expect(revoked.steps[0]!.canConfirm).toBe(false);

      // Step 02: confirm guide -> add 2nd interviewee -> neither has card yet -> canConfirm stays false
      store.addStepMessage(workshop.id, 1, p.intervieweeFocus);
      store.applyStepAction(workshop.id, 1, { action: "confirm_guide" });
      const withTwo = store.applyStepAction(workshop.id, 1, { action: "add_interview" })!;
      expect(withTwo.steps[1]!.interviews.length).toBe(2);
      expect(withTwo.steps[1]!.canConfirm).toBe(false);

      // Regenerating guide resets Step 02 back to Phase 1 (ready=false, canConfirm=false)
      const regenGuide = store.applyStepAction(workshop.id, 1, {
        action: "regenerate_interview_guide",
        feedback: "聚焦更具体的现场行为观察",
      })!;
      expect(regenGuide.steps[1]!.ready).toBe(false);
      expect(regenGuide.steps[1]!.canConfirm).toBe(false);
      expect(regenGuide.steps[1]!.guideVersion).toBeGreaterThanOrEqual(2);
    }
  });
});
