#!/usr/bin/env node
"use strict";
// Run against a local WorkspaceX Web server. Each journey gets a fresh guest session.
// Usage: node apps/web/scripts/verify-interview-journeys.cjs [1..10|reports|ux|map]
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const base = (process.env.ITV_URL || "http://127.0.0.1:3871").replace(/\/+$/, "");
const journeys = [
  {
    round: 1,
    title: "新建访谈",
    role: "初次策划访谈的产品经理",
    expected: 10,
    run: async ({ p, id, click, fill, visible, has, attr, check, shot, create, real, enter, role, flag }) => {
      await enter();
      await click("to-real-people");
      check("遗漏主题后直接定位到输入框", await id("goal").evaluate((e) => e === document.activeElement));
      check("主题框向读屏器关联具体错误", (await flag("goal", "aria-invalid")) &&
        (await attr("goal", "aria-describedby")).includes("goal-error"));
      check("访客能预知资料只留在本机", await has("访客资料仅保存在此浏览器"));
      await fill("goal", "采购复盘。哪些材料需要补交？");
      check("根据主题首句自动填写名称", (await id("itv-create-name").inputValue()) === "采购复盘");
      await fill("itv-create-name", " ");
      check("空白名称标成无效", await flag("itv-create-name", "aria-invalid"));
      await fill("itv-create-name", "采购复盘 · 第一轮");
      await fill("goal", "采购流程");
      check("修改主题保留自定义名称", (await id("itv-create-name").inputValue()) === "采购复盘 · 第一轮");
      check("长主题可以一键清空", await visible("clear"));
      await click("use-example");
      check("提供采购审批流程示例", await visible("sample-1"));
      await p.keyboard.press("Escape");
      check("提示不填写个人联系方式", await has("避免填写联系方式"));
      await shot();
      await click("cancel-start");
      check("取消有内容的草稿前允许继续编辑", await role("继续编辑").isVisible());
      await p.keyboard.press("Escape");
      if (!(await visible("goal")) || (await id("goal").inputValue()) !== "采购流程")
        throw Error("在放弃对话框按 Escape 必须保留草稿");
      await click("clear");
      await fill("goal", "新的审核主题");
      await click("use-example");
      await click("sample-1");
      await click("replace");
      await click("undo");
      if ((await id("goal").inputValue()) !== "新的审核主题") throw Error("示例覆盖后应恢复最近输入");
      await p.keyboard.press("Escape");
      await role("继续编辑").waitFor();
      await p.keyboard.press("Escape");
      if (!(await visible("goal")) || (await id("goal").inputValue()) !== "新的审核主题")
        throw Error("连续按 Escape 必须保留编辑内容");
    },
  },
  {
    round: 2,
    title: "筛选数字专家",
    role: "跨领域选人的研究员",
    expected: 10,
    run: async ({ p, id, click, fill, see, visible, has, check, shot, create, sim, role, flag }) => {
      await create("sim");
      await see("dir-pick-0");
      check("列表顶部先显示本页在结果中的位置", await has("1–6 / 97"));
      check("可调每页人数，减少翻页", await role("每页专家数", "combobox").isVisible());
      check("可按姓名排序寻找熟悉的专家", await role("专家排序", "combobox").isVisible());
      await fill("dir-search", "张浩宇");
      check("没有结果的领域不可误选", await id("dir-filter-财务专家").isDisabled());
      check("匹配姓名高亮", (await p.locator(".dir-grid mark").count()) > 0);
      await click("dir-pick-0");
      await click("dir-only");
      await click("dir-only");
      check("退出仅看已选后恢复上次搜索", (await id("dir-search").inputValue()) === "张浩宇");
      await fill("dir-search", "架构师 王志远");
      check("可跨字段组合搜索姓名和职务", await visible("dir-pick-2"));
      await fill("dir-search", "ＡＩ");
      check("中文输入法的全角英文也能匹配", await visible("dir-pick-0"));
      await fill("dir-search", "");
      await click("dir-filter-技术专家");
      check("保留选择并一键清空全部筛选", await role("重置筛选").isVisible());
      await shot();
      await click("dir-filter-技术专家");
      check("再次点同一领域即可取消", await flag("dir-filter-all"));
    },
  },
  {
    round: 3,
    title: "提纲与问法",
    role: "需要比较两位专家回答的主持人",
    expected: 10,
    run: async ({ p, id, click, fill, see, visible, has, txt, attr, check, shot, add, sim, role, wait }) => {
      await sim();
      const first = p.locator(".g-copy span").first(),
        q = await first.innerText(),
        more = p.locator(".g-more>button").first();
      check("每道题的更多操作可通过题号区分", /01/.test((await more.getAttribute("aria-label")) || ""));
      await more.click();
      check("允许复制现有题目再修改范围", await role("复制为新题").isVisible());
      await more.click();
      await click("add-common");
      check("空问题不能提交", await id("save-question").isDisabled());
      check("问题内容限制与模型的四千字上限一致", (await attr("edit-q", "maxlength")) === "4000");
      check("编辑时显示主题剩余容量", await has("0 / 24"));
      check("可插入反例问法，减少确认偏差", await role("询问反例").isVisible());
      await fill("edit-q", q);
      check("重复问题保存前即可发现", (await has("重复")) && (await id("save-question").isDisabled()));
      await fill("edit-q", "谁做了决定？为什么？");
      check("一键把新增的双问题拆成两题", await role("拆分成两题").isVisible());
      check("输入后显示问题字数", await has("10 / 4000"));
      await shot();
      await id("edit-q").press("Control+Enter");
      check(
        "用键盘快捷键保存有效题目",
        !(await visible("guide-dialog")) && (await has("谁做了决定？为什么？")),
      );

      await more.click();
      await role("复制为新题").click();
      if ((await id("edit-q").inputValue()) !== q) throw Error("复制题目应保留原文");
      await click("scope-personal");
      await id("owner").selectOption("1");
      await fill("edit-q", "谁负责验收？合同何时签署？");
      await role("拆分成两题").click();
      function splitSaved(text) {
        return text.includes("谁负责验收？") && text.includes("合同何时签署？");
      }
      if (!splitSaved(await txt("personal-list"))) throw Error("应切换至拆分题所属专家");
      await wait();
      await p.reload({ waitUntil: "domcontentloaded" });
      await see("personal-list");
      if (!splitSaved(await txt("personal-list"))) throw Error("刷新后应恢复选中的专家和拆分后的题目");
      await click("guide-expert-0");
      if (/谁负责验收|合同何时签署/.test(await txt("personal-list"))) throw Error("专属题不能分配给另一人");
    },
  },
  {
    round: 4,
    title: "模拟问答与追问",
    role: "分批访谈的咨询顾问",
    expected: 10,
    run: async ({ p, id, click, fill, see, visible, has, txt, attr, check, shot, sim, role, flag }) => {
      await sim();
      await click("confirm-guide");
      await see("one");
      check("批量生成前标明将要生成的回答数量", (await txt("all")).includes("10"));
      check("有连续的整体答题进度", await p.getByRole("progressbar", { name: "模拟回答进度" }).isVisible());
      check("问题列表标记当前题", await flag("jump-0"));
      await click("one");
      await see("probe");
      check("导航给出回答状态的可读名称", ((await attr("jump-0", "aria-label")) || "").includes("已回答"));
      check("可直接跳到本人的下一道未答题", await role("下一道未答题").isVisible());
      check("不输入追问时明确告知会使用建议", (await txt("ask")).includes("建议"));
      await fill("probe", "如何验证？");
      check("显示追问剩余容量", await has("5 / 2000"));
      check("可一键清除追问草稿", await role("清空追问").isVisible());
      await click("prefill");
      if (await id("prefill").isEnabled()) await click("prefill");
      check("建议追问不会重复插入", (await id("probe").inputValue()).split("能举一个反例吗").length === 2);
      await shot();
      await id("probe").press("Control+Enter");
      check("支持快捷键发送当前追问", await visible("probe-answer"));
    },
  },
  {
    round: 5,
    title: "受访者登记",
    role: "登记匿名研究样本的招募专员",
    expected: 10,
    run: async ({ id, click, fill, visible, has, txt, attr, check, shot, create, add, real, role }) => {
      await create("real");
      await add("采购经理");
      check("可以单独筛选尚未同意的受访者", (await txt("roster-status")).includes("待授权"));
      check("可以定位有录音的受访者", (await txt("roster-status")).includes("有录音"));
      await click("add-person");
      check(
        "自动代号已有值时光标直接落在角色",
        await id("role").evaluate((e) => document.activeElement === e),
      );
      check("角色输入关联必填说明", !!(await attr("role", "aria-describedby")));
      await fill("role", "采购经理");
      check("同一角色有多人时提醒用经历区分", await has("已有相同角色"));
      check("角色字数上限随输入更新", await has("4 / 24"));
      await fill("pid", "Ｐ０１");
      check("全角输入不能绕过已有的 P01 代号", await id("save-person").isDisabled());
      await fill("pid", "a@b.com");
      check("发现代号包含邮箱时阻止保存", await id("save-person").isDisabled());
      await fill("pid", "P02");
      await fill("focus", "电话 13800001234");
      check("经历包含手机号时提醒先脱敏", await has("请移除联系方式"));
      await shot();
      await fill("focus", "复核价格");
      await id("role").press("Enter");
      check("角色填写完成后回车即可登记", !(await visible("save-person")) && (await has("P02")));
    },
  },
  {
    round: 6,
    title: "录音与校听",
    role: "边听边记录的访谈主持人",
    expected: 10,
    run: async ({ p, id, click, see, visible, has, txt, attr, check, shot, real, role }) => {
      await real();
      await click("switch-0");
      await click("consent");
      check("开录前提示一人仅保留一份音频", await has("每位受访者仅录制一份"));
      await click("rec-start");
      await see("rec-pause");
      check("录音计时具有计时器语义", (await attr("rec-time", "role")) === "timer");
      check("离开录音区仍能从页签识别正在录音", (await p.title()).includes("录音中"));
      check("暂停按钮标明当前受访者", ((await attr("rec-pause", "aria-label")) || "").includes("P01"));
      await p.waitForFunction(
        () => document.querySelector('[data-testid="rec-time"]').textContent !== "00:00",
      );
      await id("rec-pause").press("Alt+Shift+p");
      check("记录文字时能用快捷键暂停", await visible("rec-resume"));
      if (await visible("rec-pause")) await click("rec-pause");
      check("暂停后明确提醒话筒未收音，避免漏录", await has("继续录音后再提问"));
      await click("rec-resume");
      await click("stamp-0");
      await click("rec-stop");
      await see("rec-player");
      const speed = role("校听速度", "combobox");
      if (await speed.isVisible()) await speed.selectOption("0.75");
      check("放慢回放速度便于核字", await id("rec-player").evaluate((a) => a.playbackRate === 0.75));
      check("听漏原话可回退五秒", await role("回退 5 秒").isVisible());
      check("可直接从当前题的时间标记开始回放", await role("从标记播放").isVisible());
      await shot();
      if (await role("清除标记").isVisible()) await role("清除标记").click();
      check(
        "标错时间可撤掉且保留录音",
        (await txt("stamp-0")).trim() === "标记时间" && (await visible("rec-player")),
      );
    },
  },
  {
    round: 7,
    title: "逐题校对与原话核验",
    role: "复核两份转录的研究员",
    expected: 10,
    run: async ({ p, id, click, fill, see, visible, has, txt, check, shot, real, role, answered }) => {
      await real();
      await answered(0);
      await see("answer-4");
      const answer = "缺少有效期，报价需要重新确认。";
      await fill("answer-4", "  " + answer + "  ");
      check("粘贴到错误问题时提示重复原话及原题编号", await has("与 Q01 的原话相同"));
      check("批量确认前要求逐题核实重复内容", await id("approve-all").isDisabled());
      const trim = role("去除首尾空白");
      if (await trim.isVisible()) await trim.click();
      check("粘贴转录后可清理首尾空白", (await id("answer-4").inputValue()) === answer);
      check(
        "校对进度仅以已填回答为分母",
        await p.getByRole("progressbar", { name: "已填回答校对进度" }).isVisible(),
      );
      await fill("answer-4", "附上比价表后就通过了。");
      const tag = role("标注待核实");
      if (await tag.isVisible()) await tag.click();
      check(
        "研究疑点能单独标注在解读里",
        (await id("idea-4").inputValue()).includes("待核实") &&
          !(await id("answer-4").inputValue()).includes("待核实"),
      );
      check("标注疑点后光标落在解读输入区", await id("idea-4").evaluate((e) => e === document.activeElement));
      await fill("idea-4", "报价日期需要核对");
      check("研究员解读独立计字", await has("解读 8 字"));
      await shot();
      await id("idea-4").press("Control+Enter");
      check("可用键盘确认当前题", (await txt("approve-one")).includes("撤销"));
      if (await role("上一条待校对").isVisible()) await role("上一条待校对").click();
      check("上一条待校对可跳过中间未答题", await visible("answer-0"));
      if (!(await visible("answer-0"))) await click("jump-0");
      await click("approve-all");
      check("完成本人的校对后提示尚未开始的受访者", await has("P02 尚未记录回答"));
    },
  },
  {
    round: 8,
    title: "跨人覆盖与缺口定位",
    role: "准备提交综合报告的项目负责人",
    expected: 10,
    run: async ({ p, click, see, visible, has, check, shot, role, flag, review }) => {
      await review();
      await see("compile");
      const table = p.locator("table.coverage-grid"),
        rows = table.locator("tbody tr"),
        n = await rows.count();
      check(
        "辅助技术能辨认共有问题对照表",
        await p.getByRole("table", { name: "共有问题回答覆盖" }).isVisible(),
      );
      check("受访者列同时展示代号和角色", (await table.locator("thead").innerText()).includes("采购经理"));
      check("每题统计授权范围内的校对人数", (await rows.first().innerText()).includes("2 / 2"));
      check("单列全员已校对的共有问题数", await has("全员已校对 1 道"));
      check("缺口总览能区分可对照与不可对照的问题", await has("暂不可对照 " + (n - 1) + " 道"));
      const show = role("展开原题");
      if (await show.isVisible()) await show.click();
      check(
        "可就地查看问题全文而不跳离矩阵",
        await table
          .locator("tbody tr:first-child th")
          .innerText()
          .then((t) => t.includes("？")),
      );
      const gaps = role("只看缺口");
      if (await gaps.isVisible()) await gaps.click();
      check("只看缺口能隐藏已覆盖的行", (await rows.count()) === n - 1 && !(await visible("cov-0-0")));
      const filter = role("查看受访者", "combobox");
      if (await filter.isVisible()) await filter.selectOption({ label: "P02 · 财务负责人" });
      check("可聚焦一位受访者核对其回答", !(await visible("cov-0-1")) && (await visible("cov-1-1")));
      check(
        "筛选时保留原题号及当前结果数",
        (await has("显示 " + (n - 1) + " / " + n + " 道")) &&
          (await rows.first().innerText()).includes("Q02"),
      );
      await shot();
      await click("resolve-gap");
      check("补齐缺口时优先跳至筛选对象的缺题", (await flag("switch-1")) && (await visible("answer-1")));
    },
  },
  {
    round: 9,
    title: "报告证据核对与引用",
    role: "准备向决策者解释结论的分析师",
    expected: 10,
    run: async ({ p, id, click, fill, see, check, shot, role, review }) => {
      await review();
      await click("compile");
      await see("all-sources");
      await click("all-sources");
      await see("ev-search");
      const rows = p.locator(".rp-item");
      check(
        "来源筛选项标出每人纳入回答数",
        await id("ev-person")
          .locator("option")
          .allTextContents()
          .then((a) => a.some((x) => x.includes("P01") && x.includes("2 条"))),
      );
      await fill("ev-search", "Ｑ０１");
      check("可按全角题号追溯两份原话", (await rows.count()) === 2);
      await fill("ev-search", "P01 报价");
      check("受访者代号可以与引文关键词组合检索", (await rows.count()) === 1);
      check("匹配原话时高亮定位关键词", (await rows.locator("blockquote mark").count()) === 1);
      await fill("ev-search", "");
      const scope = role("问题范围", "combobox");
      if (await scope.isVisible()) await scope.selectOption("common");
      check("可单独查看共有题来源", (await rows.count()) === 2);
      if (await scope.isVisible()) await scope.selectOption("personal");
      check(
        "可单独审阅专属题且不混入共有题",
        (await rows.count()) === 2 && !(await rows.allInnerTexts()).join("").includes("缺少有效期"),
      );
      await id("ev-person").selectOption("P01");
      const reset = role("清除条件");
      if (await reset.isVisible()) await reset.click();
      check("有结果时也能一次清空全部条件", (await rows.count()) === 4);
      await id("ev-person").selectOption("");
      await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      const copy = role("复制引文").first();
      if (await copy.isVisible()) await copy.click();
      const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ""));
      check(
        "复制引文携带原话、受访者与题号",
        clip.includes("P01") && clip.includes("Q01") && clip.includes("缺少有效期"),
      );
      await rows.first().locator(".rp-check").click();
      check(
        "来源清单实时更新已核对进度",
        (await p.getByRole("progressbar", { name: "来源核对进度" }).isVisible()) &&
          (await p.getByRole("progressbar", { name: "来源核对进度" }).evaluate((e) => e.value === 1)),
      );
      const next = role("下一条未核对");
      if (await next.isVisible()) await next.click();
      check(
        "可把焦点移到下一条未核对材料",
        await rows.nth(1).evaluate((e) => e.contains(document.activeElement)),
      );
      await shot();
    },
  },
  {
    round: 10,
    title: "历史访谈查找与重新进入",
    role: "需要在多个同名项目中找到正确报告的团队成员",
    expected: 10,
    run: async ({ p, id, click, fill, see, has, check, shot, create, sim, real, role, wait, review }) => {
      await create("sim");
      await wait();
      await review();
      await click("compile");
      await see("all-sources");
      await click("itv-return-history");
      await see("itv-history-search");
      const cards = p.locator(".hist-card"),
        realCard = p.locator(".hist-card.h-real"),
        simCard = p.locator(".hist-card.h-sim");
      await realCard.waitFor();
      await simCard.waitFor();
      check(
        "卡片标题能以访谈方式区分同名项目",
        ((await realCard.getAttribute("aria-label")) || "").includes("真人访谈"),
      );
      check("准备阶段给出选择专家的直接动作", (await simCard.innerText()).includes("选择专家"));
      check("报告卡明确区分未全覆盖的报告", (await realCard.innerText()).includes("部分覆盖"));
      check("部分覆盖的项目仍呈现实际进度条", await realCard.locator(".h-track>div").isVisible());
      check("可辨认同一天内的更新时间", /\d{1,2}:\d{2}/.test(await realCard.locator(".h-foot").innerText()));
      const more = role("查看参与者");
      if (await more.isVisible()) await more.click();
      check("无需打开访谈即可查看受访者代号及角色", (await realCard.innerText()).includes("P02 财务负责人"));
      await shot();
      await fill("itv-history-search", "审批 Ｐ０２");
      check("跨访谈标题与参与者组合搜索", (await realCard.isVisible()) && !(await simCard.isVisible()));
      await id("itv-history-search").press("Escape");
      check(
        "搜索时可按 Esc 清除并恢复卡片",
        (await id("itv-history-search").inputValue()) === "" && (await cards.count()) === 2,
      );
      await fill("itv-history-search", "");
      const stage = role("访谈进度", "combobox");
      if (await stage.isVisible()) await stage.selectOption("report");
      check("可单独查看已生成报告的项目", (await realCard.isVisible()) && !(await simCard.isVisible()));
      check("多条件筛选后显示匹配数量", await has("匹配 1 / 2 场"));
      await realCard.locator(".hist-action").click();
      await see("all-sources");
    },
  },
];

// A separate acceptance suite for report editions. The original ten journeys
// keep their numbering, output names and independent pass criteria.
const reports = ["live", "single", "panel"].map((kind, index) => ({
  round: 11 + index,
  title: ["真人综合报告", "单专家报告", "多专家报告"][index],
  role: "复核证据与导出的决策人",
  expected: 12,
  run: async ({ p, click, fill, id, review, see, create, check, shot, out }) => {
    await prepareReport(kind, { review, click, create, see });
    const report = p.locator(".v13 .screen");
    await p.locator(".itv-studio .toast").waitFor({ state: "hidden" });
    await shot();
    check("九章正文", (await report.locator(".part").count()) === 9);
    check("明确标注草稿来源", (await report.locator(".premise").innerText()).includes("本地初稿"));
    await report.locator(".part .citations button").first().click();
    check("侧栏可见原文引句", await p.locator(".proof .quote mark").first().isVisible());
    await click("chapter-nav-5");
    await click("reset-matrix");
    check("配对试算", (await id("num-1").inputValue()) === "8");
    await click("top");
    await click("rename");
    const title = "采购审批中的退回与复核";
    await fill("edit-title", title);
    await click("save");
    check("编辑报告标题", (await report.locator("h1").innerText()) === title);
    await click("export-report");
    const download = p.waitForEvent("download");
    await click("md");
    const file = path.join(out, kind + ".md");
    await (await download).saveAs(file);
    const md = fs.readFileSync(file, "utf8");
    check("Markdown 保留标题和原文", md.includes(title) && md.includes("### [1]"));
    // Replace only the native print picker. Chromium prints the rendered page.
    await p.evaluate(() => { window.print = () => {}; });
    for (const key of ["brief", "full"]) {
      await click("export-report");
      await click(key);
      const count = key === "brief" ? 1 : 9;
      await p.waitForFunction(n => document.querySelectorAll(".paper .sheet").length === n, count);
      const pdf = await p.pdf({
        path: path.join(out, kind + "-" + key + ".pdf"),
        format: "A4",
        printBackground: true,
        margin: { top: "14mm", bottom: "14mm", left: "13mm", right: "13mm" },
      });
      // Count actual Chromium PDF page objects, excluding the /Pages tree.
      const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
      if (key === "brief") check("决策简报一页", pages === 1);
      else check("完整 PDF 含九章", pages >= 9);
    }
    await p.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
    await see("rename");
    check("重载后保留标题", (await report.locator("h1").innerText()) === title);
    await p.setViewportSize({ width: 390, height: 844 });
    await see("chapter-menu");
    check("窄屏无横向溢出", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    check("窄屏可见返回图标", await id("itv-return-history").locator("svg").isVisible());
    await p.screenshot({ path: path.join(out, kind + "-mobile.png") });
    await report.locator(".part .citations button").first().click();
    check("移动端引文弹窗", await p.locator("dialog .original").isVisible());
  },
}));

async function prepareReport(kind, { review, click, create, see }) {
  if (kind === "live") {
    await review();
    await click("compile");
  } else {
    await create("sim");
    await click("dir-pick-0");
    if (kind === "panel") await click("dir-pick-1");
    await click("gen-sim");
    await click("confirm-guide");
    await click("all");
    await click("make-sim-report");
  }
  await see("all-sources");
}

async function verify(journey, out) {
  const idx = String(journey.round).padStart(2, "0");
  const screenshot = idx + "-current.png";
  const items = [],
    errors = [];
  let browser,
    p,
    taken = false;
  try {
    browser = await chromium.launch({
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    });
    p = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 1440, height: 960 },
      reducedMotion: "reduce",
    });
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(reports.includes(journey) || journey.kind || journey.round >= 30 ? 60000 : 18000);
    const id = (k) => p.getByTestId(k),
      click = (k) => id(k).click(),
      fill = (k, s) => id(k).fill(s),
      see = (k) => id(k).waitFor({ state: "visible" }),
      visible = (k) => id(k).isVisible(),
      txt = (k) => id(k).innerText(),
      attr = (k, a) => id(k).getAttribute(a),
      body = p.locator("body"),
      pageText = () => body.innerText(),
      has = async (s) => (await pageText()).includes(s),
      role = (name, r = "button") => p.getByRole(r, { name, exact: true }),
      byText = (s) => p.getByText(s, { exact: true }),
      flag = async (k, a = "aria-pressed") => (await visible(k)) && (await attr(k, a)) === "true",
      wait = async () => {
        await p.getByText("已保存在此浏览器", { exact: true }).first().waitFor();
      },
      check = (label, b) => {
        if (typeof b !== "boolean") throw Error(label);
        items.push({ label, ok: b });
      };
    const shot = async (suffix = "") => {
      await p.mouse.move(0, 0);
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: path.join(out, idx + "-current" + suffix + ".png"), animations: "disabled" });
      taken = true;
    };
    const enter = async () => {
      await p.goto(base + "/itv?guest=1", { waitUntil: "domcontentloaded", timeout: 90000 });
      await click("itv-create");
    };
    const create = async (type, name = "采购审批流程复盘") => {
      await enter();
      await fill("itv-create-name", name);
      await fill("goal", "从采购申请到财务审批，哪些材料需要反复核对？");
      await click("to-" + type + "-people");
      await id("screen-" + type + "-people").waitFor({ timeout: 60000 });
    };
    const add = async (s) => {
      await click("add-person");
      await fill("role", s);
      await fill("focus", s + "最近一次审核");
      await click("save-person");
    };
    const sim = async () => {
      await create("sim");
      await click("dir-pick-0");
      await click("dir-pick-1");
      await click("gen-sim");
      await see("common-list");
    };
    const participants = async (name) => {
      await create("real", name);
      await add("采购经理");
      await add("财务负责人");
    };
    const real = async (name) => {
      await participants(name);
      await click("gen-real");
      await click("confirm-guide");
      await see("consent");
    };
    const answered = async (i, answer) => {
      await click("switch-" + i);
      await click("consent");
      await fill("answer-0", answer ?? (i ? "税额没有单列，申请单需要退回。" : "缺少有效期，报价需要重新确认。"));
      await click("jump-4");
      await fill("answer-4", i ? "对账时再核对税额。" : "附上比价表后就通过了。");
      await click("finish-record");
    };
    const review = async (name, firstAnswer) => {
      await real(name);
      await answered(0, firstAnswer);
      await click("approve-all");
      await click("back-rec");
      await answered(1);
      await click("approve-all");
      await click("make-real-report");
    };

    if (journey.kind) {
      if (journey.kind === "create") {
        await p.setViewportSize(journey.viewport);
        await enter();
        await see("goal");
      } else {
        await prepareReport(journey.kind, { review, click, create, see });
        // Reader hides the save indicator. Wait for the guest write before testing a reload.
        await p.waitForFunction(() =>
          Object.keys(localStorage).some(
            (key) => key.startsWith("wsx.interview.studio.v1:guest:") &&
              JSON.parse(localStorage.getItem(key))?.data?.payload?.generated === true,
          ),
        );
        await p.setViewportSize(journey.viewport);
        await p.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
        await see("generated");
      }
    }

    await journey.run({
      p,
      id,
      click,
      fill,
      see,
      visible,
      has,
      txt,
      attr,
      check,
      shot,
      create,
      add,
      sim,
      real,
      enter,
      role,
      flag,
      wait,
      body,
      pageText,
      review,
      participants,
      byText,
      answered,
      out,
    });
    if (!taken) await shot();
  } catch (error) {
    errors.push(String(error.stack || error).slice(0, 1000));
    if (p && !p.isClosed()) {
      try {
        await p.screenshot({ path: path.join(out, screenshot), animations: "disabled", timeout: 5000 });
        taken = true;
      } catch (captureError) {
        errors.push(String(captureError.message || captureError));
      }
    }
  } finally {
    if (browser) await browser.close().catch((error) => errors.push(String(error.message || error)));
  }
  if (items.length !== journey.expected || items.length < 10) {
    errors.push("检查项数不符，预期 " + journey.expected + "，实际 " + items.length);
  }
  if (new Set(items.map((item) => item.label)).size !== items.length) errors.push("检查项名称重复");
  const passed = items.filter((item) => item.ok === true).length;
  const ok = errors.length === 0 && taken && passed === items.length;
  const result = {
    round: journey.round,
    title: journey.title,
    role: journey.role,
    expected: journey.expected,
    passed,
    ok,
    checks: items,
    errors,
    screenshot: taken ? screenshot : null,
  };
  fs.writeFileSync(path.join(out, idx + "-current.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(
    (ok ? "通过" : "未通过") + "  " + idx + "  " + journey.title + "  " + passed + "/" + journey.expected,
  );
  for (const item of items.filter((item) => !item.ok)) console.error("  · " + item.label);
  for (const message of errors) console.error("  · " + message);
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && !/^(?:0?[1-9]|10|reports|ux|map)$/.test(args[0]))) {
    throw Error("用法  node apps/web/scripts/verify-interview-journeys.cjs [1..10|reports|ux|map]");
  }
  const selected =
    args[0] === "map" ? require("./verify-interview-map.cjs") :
    args[0] === "ux" ? require("./verify-interview-ux.cjs") :
    args[0] === "reports" ? reports :
    args.length ? journeys.filter((j) => j.round === Number(args[0])) : journeys;
  if (!selected.length) throw Error("未找到该轮检查");
  const out = process.env.ITV_RESULTS
    ? path.resolve(process.env.ITV_RESULTS)
    : fs.mkdtempSync(path.join(os.tmpdir(), "itv-journeys-"));
  fs.mkdirSync(out, { recursive: true });
  console.log("检查结果与截图  " + out);
  const results = [];
  for (const journey of selected) results.push(await verify(journey, out));
  const passed = results.reduce((sum, r) => sum + r.passed, 0);
  const expected = results.reduce((sum, r) => sum + r.expected, 0);
  const ok = results.every((r) => r.ok);
  const summary = { ok, passed, expected, results };
  fs.writeFileSync(path.join(out, "journeys-current.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(
    "本次检查  " +
      results.filter((r) => r.ok).length +
      "/" +
      selected.length +
      " 轮通过，" +
      passed +
      "/" +
      expected +
      " 项通过",
  );
  if (!ok) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
