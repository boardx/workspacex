"use strict";

// Browser-only journeys. Use two independent live sessions and one simulation
// in the same guest account; never seed localStorage or stub the server.
const fs = require("node:fs");
const path = require("node:path");
const fit = (p) =>
  p
    .getByTestId("journey-map")
    .evaluate(
      (node) => node.scrollWidth <= node.clientWidth + 1 && document.body.scrollWidth <= innerWidth + 1,
    );
module.exports = [
  {
    round: 31,
    title: "访谈流程总览与分支",
    role: "研究负责人",
    expected: 13,
    async run({ p, enter, click, see, visible, has, check, id, shot }) {
      await enter();
      await click("cancel-start");
      check("默认首页为历史卡片", (await visible("itv-tab-history")) && !(await visible("journey-map")));
      await click("itv-open-map");
      await see("journey-map");
      check("总览地址支持重载", p.url().endsWith("#map"));
      await p.reload({ waitUntil: "domcontentloaded" });
      await see("journey-map");
      check("两条路径各五个节点", (await p.locator(".jm-lane .jm-sequence button").count()) === 10);
      check("七项分析维度", (await p.locator(".jm-framework button").count()) === 7);
      check("读取原有内置专家数量", await has("17 类 97 人"));
      await shot();
      for (const width of [1280, 1024, 768, 390]) {
        await p.setViewportSize({ width, height: 890 });
        check(width + " 像素显示无横向滚动", await fit(p));
      }
      await shot("-mobile");
      await click("map-real-run");
      await see("map-picker");
      check(
        "未建立场次时仍可新建真人访谈",
        await id("map-new")
          .innerText()
          .then((t) => t.includes("真人访谈")),
      );
      await click("map-new");
      await see("goal");
      check(
        "保留两种创建方式且标出所选路径",
        (await visible("mode-sim")) &&
          (await id("mode-real").evaluate((n) => n.classList.contains("preferred"))),
      );
      await click("cancel-start");
      await click("map-experts");
      await see("itv-tab-experts");
      check(
        "总览进入可维护的专家列表",
        (await id("itv-tab-experts").getAttribute("aria-selected")) === "true",
      );
      await click("itv-open-cross");
      await see("cross-scope");
      check("空场次禁止生成", await id("cross-compare").isDisabled());
    },
  },
  {
    round: 32,
    title: "模拟追问与报告回查",
    role: "产品经理",
    expected: 12,
    async run({ p, sim, click, see, check, visible, fill, shot, id, has, attr }) {
      await sim();
      await click("confirm-guide");
      check("未回答时核对步骤禁用", await id("nav-sim-review").isDisabled());
      await click("all");
      await click("to-sim-review");
      await see("sim-review-panel");
      check("同题显示两名专家", (await visible("review-answer-0")) && (await visible("review-answer-1")));
      await click("review-probe-1");
      await fill("probe", "哪些情况能推翻这个判断？");
      await click("ask");
      await see("probe-answer");
      check("追问有独立回答", (await id("probe-answer").innerText()).trim().length > 0);
      check("追问保留具体问题", await has("哪些情况能推翻这个判断？"));
      await shot();
      await click("review-origin-1");
      await see("screen-sim-run");
      check("回到本题仍有追问记录", await visible("probe-answer"));
      await click("nav-sim-review");
      await click("make-sim-report");
      await see("generated");
      check("核对后生成报告", await visible("all-sources"));
      await click("itv-return-history");
      await click("itv-open-map");
      await click("map-dimension-method");
      const link = p.locator(".jm-choices a").first();
      await link.waitFor();
      check(
        "总览维度带正确的报告链接",
        (await link.getAttribute("href")).includes("step=sim-report&dimension=method"),
      );
      await link.click();
      await see("framework-method");
      check("直达方法部分", (await attr("framework-method", "aria-controls")) === "chapter8");
      await click("framework-limits");
      check("可查看研究局限", (await visible("framework-limits")) && (await has("研究局限")));
      await shot("-framework");
      await click("report-flow");
      await click("nav-sim-review");
      await see("sim-review-panel");
      check("离开报告清除直达参数", !p.url().includes("dimension="));
      check("重开后可定位追问记录", await visible("review-log-1-0"));
      check("模拟导航没有真人证据矩阵", !(await visible("nav-real-matrix")));
    },
  },
  {
    round: 33,
    title: "逐人校对、证据矩阵及跨场综合",
    role: "访谈分析员",
    expected: 16,
    async run({ p, create, review, click, see, visible, has, check, id, shot, fill, out }) {
      await create("sim");
      await click("nav-history");
      await see("itv-create");
      await review("报价退回原因", "提交时没有提示，退回后才通知我缺少有效期。");
      await see("compile");
      await click("nav-real-matrix");
      await see("project-matrix");
      check("矩阵对照同题原话", (await has("缺少有效期")) && (await has("税额没有单列")));
      check("分别显示专属回答", (await has("附上比价表后")) && (await has("对账时再核对税额")));
      await shot();
      await click("cov-0-0");
      await see("screen-real-review");
      check(
        "从矩阵返回受访者原话",
        (await has("缺少有效期")) ||
          (await id("answer-0")
            .inputValue()
            .then((v) => v.includes("缺少有效期"))),
      );
      await click("nav-real-matrix");
      await click("matrix-report");
      await click("compile");
      await see("generated");
      check("项目内生成综合报告", await visible("all-sources"));
      await click("report-flow");
      await click("nav-real-matrix");
      await see("project-matrix");
      check("生成报告后矩阵仍可用", await visible("matrix-report"));
      await click("nav-history");
      await see("itv-create");
      await review("报价要求的变更时间", "采购系统在提交之前已经明确提示必须填写报价有效期。");
      await click("nav-cross");
      await see("cross-scope");
      await see("cross-session-0");
      check("两场可选，排除模拟", (await p.locator('[data-testid^="cross-session-"]').count()) === 2);
      await click("cross-session-0");
      check("不可将单场当成跨场", await id("cross-compare").isDisabled());
      await click("cross-session-1");
      await click("cross-compare");
      await see("cross-matrix");
      check("跨场证据按题型展示", (await has("共有题")) && (await has("专属题")));

      await click("cross-cell-0-0");
      check("可定位第一场原话", (await id("cross-source").innerText()).includes("S01"));
      const firstSupports = (await id("cross-source").innerText()).includes("已经明确提示");
      await fill("cross-claim", "报价要求在提交前已经明确");
      await click(firstSupports ? "cross-support" : "cross-counter");
      await click("cross-cell-0-1");
      await click(firstSupports ? "cross-counter" : "cross-support");
      check(
        "可标记另一场的反例",
        await id("cross-matrix")
          .innerText()
          .then((t) => t.includes("反例")),
      );
      await shot("-cross");
      await click("cross-generate");
      await see("cross-report");
      check("跨场报告保留反例", await has("支持与反例并存"));
      check("不丢失研究者判断", await has("报价要求在提交前已经明确"));
      await click("cross-ref-1");
      check("点击引文回看原话", await visible("cross-source"));
      await shot("-report");
      const dl = p.waitForEvent("download");
      await click("cross-export");
      const dest = path.join(out, "cross.md");
      await (await dl).saveAs(dest);
      check("导出含原话来源", fs.readFileSync(dest, "utf8").includes("S02"));
      await p.setViewportSize({ width: 390, height: 844 });
      await shot("-mobile");
      check("手机阅读不超出页面宽度", await p.evaluate(() => document.body.scrollWidth <= innerWidth + 1));
      await click("cross-back");
      await see("itv-tab-history");
      check("返回后不丢失场次", (await p.locator('[data-testid^="itv-history-card-"]').count()) >= 3);
    },
  },
  {
    round: 34,
    title: "从总览续访和编辑提纲",
    role: "分批添加受访者的研究员",
    expected: 11,
    async run({ p, create, add, click, see, visible, check, fill, has, shot, id }) {
      await create("real", "采购访谈续访");
      async function fromMap() {
        await click("nav-map");
        await see("journey-map");
        await click("map-real-guide");
        await p.locator(".jm-choices a").first().click();
      }
      await fromMap();
      await see("screen-real-people");
      check("前置步骤未完成时留在名单", await has("请先完成前置步骤"));
      check("名单为空时不能访问证据矩阵", await id("nav-real-matrix").isDisabled());
      await add("采购经理");
      check("添加首人后不自动前往提纲", await visible("add-person"));
      await add("财务负责人");
      await click("gen-real");
      await see("expert-switch");
      check(
        "两人均可单独编排专属问题",
        (await visible("guide-expert-0")) && (await visible("guide-expert-1")),
      );
      await click("confirm-guide");
      await see("screen-real-run");
      check("提纲确认后可检查证据缺口", await id("nav-real-matrix").isEnabled());
      await fromMap();
      await see("screen-real-guide");
      check("已有名单可从总览直达提纲", p.url().includes("step=real-guide"));
      await click("add-common");
      await fill("edit-q", "最近一次报价发生变化时，你做了什么？");
      await click("save-question");
      await see("common-list");
      check("本次修订生效", await has("最近一次报价发生变化"));
      check("变更问题后需重新确认才能录音", await id("nav-real-run").isDisabled());
      await click("nav-history");
      const resume = p.getByRole("link", { name: "编辑提纲" });
      await resume.waitFor();
      check("历史卡片指向修改过的提纲", await resume.isVisible());
      await resume.click();
      await see("screen-real-guide");
      check("续访恢复修改后提纲", await has("最近一次报价发生变化"));
      check("续访依靠保存的进度，不依赖总览链接", !p.url().includes("step="));
      await shot();
    },
  },
];
