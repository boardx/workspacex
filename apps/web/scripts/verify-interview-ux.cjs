"use strict";
// Reuse the guest journeys so every viewport is checked against a fresh interview.
module.exports = [
  {
    round: 1,
    title: "初次创建访谈",
    role: "新建访谈的研究员",
    kind: "create",
    viewport: { width: 596, height: 920 },
    expected: 11,
    run: async ({ p, id, click, has, attr, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await shot();
      await id("goal").fill("采购流程中，哪些材料容易缺失？");
      await id("itv-create-name").fill("  ");
      check("访客保存范围移至页标题旁", await l(".composer-title .carry").isVisible());
      check("窄屏省去重复步骤", !(await l(".path .steps").first().isVisible()));
      check("图标与方式标题同排", (await l(".between h3").count()) === 2);
      check(
        "主题输入支持纵向调整",
        await id("goal").evaluate((e) => getComputedStyle(e).resize === "vertical"),
      );
      check("主题及时显示字数", await has("/ 65536"));
      check("名称及时显示字数", await has("/ 60"));
      check("名称提示适用于读屏", (await l("#itv-create-name-hint").getAttribute("aria-live")) === "polite");
      await id("goal").press("Control+Enter");
      check(
        "空名称快捷键定位名称字段",
        await p.evaluate(() => document.activeElement.id === "itv-create-name"),
      );
      await click("sync-name");
      check(
        "一键恢复主题命名",
        (await id("itv-create-name").inputValue()) === "采购流程中，哪些材料容易缺失",
      );
      check("声明跳转快捷键", !!(await attr("goal", "aria-keyshortcuts")));
      check(
        "两种方式入口均在首屏",
        await id("to-real-people").evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight),
      );
    },
  },
  {
    round: 2,
    title: "多专家决策摘要",
    role: "复核报告的研究员",
    kind: "panel",
    viewport: { width: 1440, height: 940 },
    expected: 11,
    run: async ({ p, id, has, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await shot();
      const txt = await l(".screen .lead").innerText();
      check("摘录不再以孤立右引号起句", !txt.includes("“」"));
      check("摘要省去重复职称", !txt.includes("机器学习专家"));
      check("相同模拟意见合并表述", txt.includes("都提到"));
      check("首屏显示访谈方向", await has("访谈方向"));
      check("首屏标明提纲版本", await l(".screen .version").isVisible());
      check("初稿状态加粗分离", (await l(".premise b").innerText()) === "本地初稿");
      check("模拟摘要标明待验证性质", txt.includes("待验证假设"));
      check("明确列出摘要依据入口", await has("核对依据"));
      check("区分证据边界与依据", await has("证据边界"));
      check("标题编辑扩大点击区域", (await id("rename").boundingBox()).width >= 34);
      check("条件图注明判别和行动", await has("条件与行动"));
    },
  },
  {
    round: 3,
    title: "短屏目录与键盘浏览",
    role: "复核报告的研究员",
    kind: "live",
    viewport: { width: 1280, height: 760 },
    expected: 11,
    run: async ({ p, id, click, has, attr, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await click("chapter-nav-3");
      await shot();
      await l('.read-progress progress[value="4"]').waitFor();
      check("章节进度随阅读更新", (await l(".read-progress progress").getAttribute("value")) === "4");
      check(
        "当前项带左侧强调线",
        await id("chapter-nav-3").evaluate((e) => getComputedStyle(e).boxShadow.includes("inset")),
      );
      check("目录链接关联章节", (await attr("chapter-nav-3", "aria-controls")) === "chapter3");
      check("正文地标标注章节名称", (await l("#chapter3").getAttribute("aria-label")) === "方案取舍");
      check(
        "段落分组便于扫读",
        await id("chapter-nav-3").evaluate((e) => parseInt(getComputedStyle(e).marginTop) >= 10),
      );
      check(
        "短屏可见底部返回",
        await id("report-flow").evaluate((e) => e.getBoundingClientRect().bottom < innerHeight),
      );
      check("工具单独分组", await p.getByRole("group", { name: "报告工具" }).isVisible());
      check("索引数量带单位", await has("4 条"));
      await id("chapter-nav-3").press("ArrowDown");
      check("方向键巡览", await id("chapter-nav-4").evaluate((e) => e === document.activeElement));
      await p.keyboard.press("End");
      check("直达末章", await id("chapter-nav-8").evaluate((e) => e === document.activeElement));
      await p.keyboard.press("Home");
      check("键盘回到首章", await id("chapter-nav-0").evaluate((e) => e === document.activeElement));
    },
  },
  {
    round: 4,
    title: "真人引文核对",
    role: "复核报告的研究员",
    kind: "live",
    viewport: { width: 1370, height: 850 },
    expected: 12,
    run: async ({ p, id, click, has, attr, check, shot }) => {
      const l = (selector) => p.locator(selector);
      const citation = id("cite-3").first();
      await citation.click();
      await shot();
      check("避免重复读出人名", (await l(".speaker .avatar").getAttribute("aria-hidden")) === "true");
      check("问题旁标明已校对", await has("已校对"));
      check(
        "原文浏览控制固定",
        await l(".proof .switch").evaluate((e) => getComputedStyle(e).position === "sticky"),
      );
      check("前后切换按钮热区加大", (await id("prev").boundingBox()).width >= 36);
      check("悬停可预览引文", !!(await citation.getAttribute("title")));
      check("附录跳转注明编号", await has("在附录中定位 [3]"));
      check("单条复制入口", await id("copy-source").isVisible());
      await click("mark-source");
      check("可直接核对", (await attr("mark-source", "aria-pressed")) === "true");
      check("显示本轮核对总量", await has("本次阅读已核对 1"));
      await click("peer-1");
      check(
        "同题跨人对照",
        await l(".proof .quote")
          .innerText()
          .then((t) => t.includes("有效期")),
      );
      check("核对状态按人隔离", (await attr("mark-source", "aria-pressed")) === "false");
      await click("next");
      check("专属题隐藏同题比较", !(await l(".peer-list").count()));
    },
  },
  {
    round: 5,
    title: "专家原文检索",
    role: "复核报告的研究员",
    kind: "panel",
    viewport: { width: 1220, height: 805 },
    expected: 11,
    run: async ({ p, id, click, has, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await click("all-sources");
      await id("ev-search").fill("决定 哪一步");
      await shot();
      check(
        "按专家姓名筛选",
        await id("ev-person")
          .innerText()
          .then((x) => x.includes("张浩宇")),
      );
      check("多词逆序命中问题", (await l(".rp-q mark").count()) >= 4);
      check("展示匹配数与总数", await has("匹配 2 / 10"));
      check("稳定显示来源编号", (await l(".source-id").nth(1).innerText()) === "[6]");
      check("搜索栏独占一行", (await id("ev-search").boundingBox()).width > 400);
      await id("ev-search").fill("[6]");
      check("支持按引文编号定位", (await l(".rp-item").count()) === 1);
      await id("ev-search").fill("没这句话");
      check("空态提供调整建议", await has("减少关键词"));
      await click("ev-reset");
      check("重置焦点回到搜索", await id("ev-search").evaluate((e) => document.activeElement === e));
      check("核对注明本次阅读", await has("本次阅读已核对"));
      check(
        "模拟引文沿用对应紫色",
        await l(".source-id")
          .first()
          .evaluate(
            (e) => getComputedStyle(e).color === getComputedStyle(document.querySelector(".kicker")).color,
          ),
      );
      await click("close-drawer");
      await click("all-sources");
      check("打开即聚焦搜索", await id("ev-search").evaluate((e) => document.activeElement === e));
    },
  },
  {
    round: 6,
    title: "方案与情境对照",
    role: "复核报告的研究员",
    kind: "single",
    viewport: { width: 1080, height: 830 },
    expected: 11,
    run: async ({ p, id, click, attr, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await click("chapter-nav-4");
      await click("scenario-all");
      await shot();
      check(
        "对照显示情境数",
        await id("scenario-all")
          .innerText()
          .then((t) => t.includes("3")),
      );
      check("统一四列对照", (await l(".compare-head span").count()) === 4);
      check(
        "宽屏情境并排对齐",
        await l(".part .scene")
          .first()
          .evaluate((e) => getComputedStyle(e).display === "grid"),
      );
      check("表格模式消除重复箭头", !(await l(".part .route svg").first().isVisible()));
      check("情境按钮关联结果区", !!(await attr("scenario-1", "aria-controls")));
      await p.keyboard.press("ArrowLeft");
      check("按方向键切换情境", (await attr("scenario-2", "aria-pressed")) === "true");
      check("单情境标记判断理由", await l(".part .why-label").isVisible());
      await click("chapter-nav-3");
      for (const [k, title] of [
        ["win", "能解决什么"],
        ["loss", "代价与风险"],
        ["gate", "适用条件"],
      ]) {
        await click("angle-" + k);
        check(
          "按" + title + "跨方案对比",
          (await l(".part .opt .duo").count()) === 3 &&
            (await l(".part .opt .duo").first().innerText()).includes(title),
        );
      }
      check("筛选不改变打印内容", (await l(".sheet .opt .duo").count()) === 9);
    },
  },
  {
    round: 7,
    title: "配对效果试算",
    role: "复核报告的研究员",
    kind: "panel",
    viewport: { width: 1200, height: 830 },
    expected: 13,
    run: async ({ p, id, click, has, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await click("chapter-nav-5");
      await id("num-0").fill("１２");
      await id("num-1").fill(" -5 ");
      await shot();
      check("接受全角数字", (await id("num-0").inputValue()) === "12");
      check("忽略复制时的前后空白", (await id("num-1").inputValue()) === "-5");
      check("精准提示无效栏位", await has("「仅新版通过」请填"));
      check("有效项进度", await has("1 / 4 已填"));
      check("提示试算刷新清空", await has("刷新后清空"));
      await id("num-1").fill("8");
      check("提示缺失栏位", await has("下一项请填写「仅原版通过」"));
      await id("num-1").press("Enter");
      check("回车前往下一格", await id("num-2").evaluate((e) => document.activeElement === e));
      await click("reset-matrix");
      check("防止重复覆盖示例", !(await id("reset-matrix").isEnabled()));
      check("通过率图带分母", await has("通过率对比 · 共 68"));
      await click("undo-matrix");
      check("示例覆盖可撤回", (await id("num-0").inputValue()) === "12");
      await click("clear-matrix");
      check("未填写清晰标注", await has("待输入"));
      await click("undo-matrix");
      check("清空后恢复", (await id("num-1").inputValue()) === "8");
      for (let i = 0; i < 4; i++) await id("num-" + i).fill("0");
      check("总量为零单列提示", await has("四项合计为 0"));
    },
  },
  {
    round: 8,
    title: "报告标题与导出",
    role: "复核报告的研究员",
    kind: "live",
    viewport: { width: 1200, height: 800 },
    expected: 11,
    run: async ({ p, id, click, has, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await click("rename");
      await id("edit-title").fill(" ");
      await shot("-title");
      await p.keyboard.press("Escape");
      await click("export-report");
      await shot();
      const dialog = l("dialog[open]");
      check("导出前确认标题", (await dialog.locator(".export-meta b").innerText()) === "采购审批流程复盘");
      check("列出样本和材料范围", await dialog.innerText().then((t) => t.includes("2 位受访者 · 4 段回答")));
      check("列出试算状态", await has("未填写"));
      check("导出选项按阅读场景分组", (await dialog.locator("h3").count()) === 2);
      check("导出面板可复制摘要", await id("copy-brief").isVisible());
      await p.keyboard.press("Escape");
      await click("rename");
      check(
        "改名全选",
        await id("edit-title").evaluate((e) => e.selectionStart === 0 && e.selectionEnd === e.value.length),
      );
      check("未修改禁用保存", !(await id("save").isEnabled()));
      await id("edit-title").fill(" ");
      check("空标题解释", await has("标题不能为空"));
      check("编辑时字数", await has("1 / 256"));
      await click("reset");
      check("恢复拟题后焦点回到输入框", await id("edit-title").evaluate((e) => e === document.activeElement));
      await p.keyboard.press("Escape");
      await click("reset-matrix");
      await click("export-report");
      check("标出试算示例", await dialog.innerText().then((t) => t.includes("示例数据")));
    },
  },
  {
    round: 9,
    title: "手机阅读与平板引用",
    role: "复核报告的研究员",
    kind: "live",
    viewport: { width: 375, height: 812 },
    expected: 13,
    run: async ({ p, id, click, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await shot();
      await click("show-cite");
      await shot("-quote");
      await p.keyboard.press("Escape");
      await click("chapter-menu");
      await shot("-menu");
      check("目录打开聚焦当前章节", await id("chapter-nav-0").evaluate((e) => e === document.activeElement));
      check(
        "窄屏目录采用底部面板",
        await l("dialog[open]").evaluate((e) => innerHeight - e.getBoundingClientRect().bottom < 2),
      );
      check("关闭按钮热区", (await id("close").boundingBox()).height >= 42);
      check("目录项触控高度", (await id("chapter-nav-1").boundingBox()).height >= 44);
      await p.keyboard.press("Escape");
      check("窄屏保留访谈名", await l(".screen .crumbs strong").isVisible());
      check("返回按钮扩大", (await id("itv-return-history").boundingBox()).width >= 40);
      check(
        "移动目录带进度",
        await id("chapter-menu")
          .innerText()
          .then((t) => t.includes("1/9")),
      );
      check(
        "引用入口带序号",
        await id("show-cite")
          .innerText()
          .then((t) => t.includes("[1]")),
      );
      check("引用编号扩大", (await id("cite-1").first().boundingBox()).height >= 36);
      check(
        "摘要收紧横向留白",
        await l(".part .lead").evaluate((e) => parseInt(getComputedStyle(e).paddingLeft) <= 16),
      );
      await click("show-cite");
      check("同题切换适合触控", (await id("peer-1").boundingBox()).height >= 40);
      await p.keyboard.press("Escape");
      await p.setViewportSize({ width: 900, height: 720 });
      check("平板补上引用入口", await id("tablet-cite").isVisible());
      await click("tablet-cite");
      check("平板能重开引用面板", await l("dialog .original").isVisible());
    },
  },
  {
    round: 10,
    title: "多专家同题对照",
    role: "复核报告的研究员",
    kind: "panel",
    viewport: { width: 1370, height: 880 },
    expected: 12,
    run: async ({ p, click, has, check, shot }) => {
      const l = (selector) => p.locator(selector);
      await click("chapter-nav-1");
      await shot();
      const txt = await l(".coverage").innerText();
      check("同题对照题量", txt.includes("3 道"));
      check("单列专属回答数", txt.includes("4 条"));
      check("追问独立计数", txt.includes("追问回答 0"));
      check("仅显示可对照的共有题", (await l("[data-testid^=compare-]").count()) === 3);
      check("并排显示两人观点", (await l(".person-answer").count()) === 2);
      check("姓名与专业分层", (await l(".person-answer small").count()) === 2);
      const q = await l(".compare-answers h3").innerText();
      await click("compare-1");
      check("题目切换", q !== (await l(".compare-answers h3").innerText()));
      check("对照组直达各自引用", (await l(".person-answer .citations button").count()) === 2);
      check("解读与对照分区", await has("逐条解读"));
      await l(".source-question summary").first().click();
      check("解读内可回看完整提问", await l(".source-question p").first().isVisible());
      check("模拟解读提示验证性质", await has("待验证的解释"));
      check("解读不再截断嵌套提问", !(await l(".part .audit").innerText()).includes("从「围绕「"));
    },
  },
];
