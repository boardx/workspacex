import { SURVEY_REPORT_SHARE_MIN_SAMPLE as minimum } from "@repo/contracts/survey-report";
import { bars, cover, curve, matrix, metrics, pc, sequence, trend } from "./graphics";
import type { Insights, Measure } from "./analysis";
import type { Paper, Chapter, ReportKind, Block } from "./types";

export type ReportOptions = {
  kind: ReportKind;
  title: string;
  audience: string;
  focus: string;
  objective?: string;
  cost?: number;
  margin?: number;
};
export type Draft = { paper: Paper; exportable: boolean; options: ReportOptions };

export function reportNames(en: boolean) {
  return en
    ? { survey: "Survey report", consulting: "Consulting report" }
    : { survey: "调查报告", consulting: "咨询报告" };
}

export function objectiveBlock(value: string, english: boolean): Block {
  return {
    kind: "callout",
    purpose: "objective",
    text: (english ? "Research objective · " : "研究目标 · ") + value,
  };
}

export function buildPaper(data: Insights, options: ReportOptions, scope: string, en: boolean): Draft {
  if (data.valid < minimum) throw new RangeError("Insufficient sample");
  const { title, audience, kind, cost, margin } = options;
  const survey = kind === "survey";
  const say = (zh: string, english: string) => (en ? english : zh);
  const chapters: Chapter[] = [];
  const add = (label: string, title: string, ...blocks: Block[]) => chapters.push({ title, label, blocks });
  const p = (text: string): Block => ({ kind: "p", text });
  const note = (text: string): Block => ({ kind: "note", text });
  const call = (text: string): Block => ({ kind: "callout", text });
  const table = (
    title: string,
    headers: string[],
    rows: string[][],
    source = "",
    widths: number[] = [],
  ): Block => ({ kind: "table", title, headers, rows, source, widths });
  const { submitted, valid, timeline, measures, duration } = data;
  const eligible = measures.filter((q) => q.base >= minimum);
  if (options.focus && !eligible.some((q) => q.id === options.focus))
    throw new RangeError("Focus no longer available");
  const focus =
    eligible.find((q) => q.id === options.focus) ?? eligible.find((q) => q.options.length) ?? eligible[0];
  const first = focus?.options[0],
    second = focus?.options[1];
  const tied = focus?.options.filter((o) => o.num === first?.num) ?? [];
  const tie = tied.length > 1;
  const objective = options.objective?.trim();
  const goal = objective ? [objectiveBlock(objective, en)] : [];
  const base = (q: Measure) =>
    say(
      "本题有效作答 " + q.base + " 份" + (q.multiple ? "，可多选，比例之和可超过 100%。" : "。"),
      "Base of " + q.base + " answers. " + (q.multiple ? "Multiple selections allowed." : ""),
    );
  const summary =
    tie && focus && first
      ? say(
          "「" +
            focus.name +
            "」有 " +
            tied.length +
            " 项并列第一，每项均有 " +
            first.num +
            " 人选择，占 " +
            pc(first.num, focus.base) +
            "。",
          focus.name +
            " has " +
            tied.length +
            " joint leaders, each chosen by " +
            first.num +
            " (" +
            pc(first.num, focus.base) +
            ").",
        )
      : focus
        ? first
          ? say(
              "在「" +
                focus.name +
                "」的 " +
                focus.base +
                " 份有效作答中，" +
                first.num +
                " 人选择「" +
                first.label +
                "」，占 " +
                pc(first.num, focus.base) +
                "。",
              "For “" +
                focus.name +
                "”, " +
                first.num +
                " of " +
                focus.base +
                " respondents selected “" +
                first.label +
                "” (" +
                pc(first.num, focus.base) +
                ").",
            )
          : say(
              "「" + focus.name + "」收到 " + focus.base + " 份有效作答。",
              "“" + focus.name + "” received " + focus.base + " valid answers. ",
            ) + (focus.score ?? "")
        : say(
            "各题的有效作答数均未达到披露要求，本次仅展示回收情况。",
            "No question meets the reporting threshold. Only collection totals are available.",
          );
  const intro = say(
    "仅统计所选批次的有效答卷。题目按实际展示路径计算，重复答案和无效值不计入本题。",
    "Uses valid responses from this batch. Routing, duplicates and invalid values affect item bases.",
  );
  const limitation = say(
    "样本来自本次问卷的参与者。缺少随机抽样与总体权重，结果仅描述本次样本，无法据此断定因果关系。",
    "This opt-in sample has no population weights. Results describe participants only and cannot establish causality.",
  );
  const chart = (q: Measure) =>
    bars(
      q.name,
      base(q) + (q.options.length > 8 ? say("图示人数最多的八项。", "Top eight shown.") : ""),
      q.options.slice(0, 8),
      q.base,
    );
  const lead = tie
    ? say(
        "并列选项应一同复测，不能仅按选项顺序确定优先级。",
        "Retest all joint leaders before prioritizing them.",
      )
    : second && focus && first
      ? say(
          "前两项相差 " +
            (((first.num - second.num) * 100) / focus.base).toFixed(1) +
            " 个百分点。需要结合分组构成与重复测量判断差异是否稳定。",
          "The top two selections differ by " +
            (((first.num - second.num) * 100) / focus.base).toFixed(1) +
            " percentage points. Recheck across cohorts and waves.",
        )
      : intro;
  // Short, repeatable tables keep column headers next to their evidence in exported documents.
  function chunks<T>(items: T[], make: (part: T[], page: string) => Block) {
    const result: Block[] = [];
    for (let i = 0; i < items.length; i += 12) {
      result.push(
        make(
          items.slice(i, i + 12),
          items.length > 12 ? " · " + (i / 12 + 1) + "/" + Math.ceil(items.length / 12) : "",
        ),
      );
    }
    return result;
  }
  const suppress = (q: Measure) => [valid - q.visible, q.visible - q.base].some((n) => n > 0 && n < minimum);
  const details = chunks(eligible, (part, page) =>
    table(
      say("逐题作答概况", "Item coverage") + page,
      en
        ? ["Question", "Skipped", "Shown", "Valid", "Gap", "Coverage"]
        : ["题目", "未展示", "展示", "作答", "缺口", "作答率"],
      part.map((q) =>
        suppress(q)
          ? [q.name, "—", "—", String(q.base), "—", "—"]
          : [
              q.name,
              String(valid - q.visible),
              String(q.visible),
              String(q.base),
              String(q.visible - q.base),
              pc(q.base, q.visible),
            ],
      ),
      say(
        "仅列达标题目。缺口为已展示但无有效作答的份数，作答率以本题展示数为分母。小样本细分用横线隐藏。",
        "Qualifying items only. Gap counts shown items without valid answers. Coverage is valid divided by shown. Dashes suppress small breakdowns.",
      ),
      [37, 13, 12, 12, 10, 16],
    ),
  );
  const weakest = eligible
    .filter((q) => q.visible > q.base && !suppress(q))
    .sort((a, b) => a.base / a.visible - b.base / b.visible)[0];
  const diagnostic = weakest
    ? call(
        say(
          "优先复核「" +
            weakest.name +
            "」，作答率 " +
            pc(weakest.base, weakest.visible) +
            "，已展示但无有效作答 " +
            (weakest.visible - weakest.base) +
            " 份。",
          "Review " +
            weakest.name +
            " first. Coverage was " +
            pc(weakest.base, weakest.visible) +
            " with " +
            (weakest.visible - weakest.base) +
            " responses missing or invalid.",
        ),
      )
    : note(
        eligible.some(suppress)
          ? say(
              "小样本细分已隐藏，请在内部看板核对。",
              "Small breakdowns are hidden. Review the internal dashboard.",
            )
          : eligible.length
            ? say("达标题目在展示后均有有效作答。", "All qualifying items were answered when shown.")
            : summary,
      );
  const optionDetail =
    focus && focus.options.length > 8
      ? chunks(focus.options, (part, page) =>
          table(
            say("全部选项明细", "All options") + page,
            en ? ["Option", "Respondents", "Share"] : ["选项", "选择人数", "占作答人数比例"],
            part.map((o) => [o.label, String(o.num), pc(o.num, focus.base)]),
            base(focus),
            [54, 20, 26],
          ),
        )
      : [];
  const quality = metrics(
    [
      [say("提交总数", "Submitted"), String(submitted), say("所选范围", "Selected range")],
      [say("有效答卷", "Valid"), String(valid), say("纳入本次分析", "Included")],
      [
        say("答卷有效率", "Valid rate"),
        pc(valid, submitted),
        say("有效答卷 / 提交总数", "Valid / submitted"),
      ],
    ],
    survey,
  );
  const charts: Measure[] = [];
  function show(q: Measure): Block {
    charts.push(q);
    return chart(q);
  }
  const evidence = focus?.options.length
    ? show(focus)
    : p(focus ? base(focus) + (focus.score ?? "") : summary);
  const target =
    first && !tie ? "「" + first.label + "」" : (focus?.name ?? say("答卷质量", "Response quality"));
  const further = eligible.find((q) => q.id !== focus?.id && q.options.length);
  const cross = focus?.matrix ? focus : eligible.find((q) => q.matrix);
  let exportable = true;
  if (survey) {
    add(
      say("调查摘要", "Overview"),
      say("本次调查覆盖了谁", "Survey scope"),
      ...goal,
      quality,
      p(intro),
      note(limitation),
    );
    const last = timeline;
    const peak = last.reduce((best, d) => (d.valid > best.valid ? d : best));
    if (last.some((d) => d.valid < minimum)) exportable = false;
    add(
      say("回收与质检", "Collection"),
      say("有效答卷如何累积", "When responses arrived"),
      trend(last, true, en, data.from, data.until),
      p(
        say(
          "统计期内，" +
            peak.date +
            " 的单日有效提交量最高，达到 " +
            peak.valid +
            " 份。有效答卷用时中位数为 " +
            duration +
            "（分:秒）。",
          "Daily valid submissions peaked at " +
            peak.valid +
            " on " +
            peak.date +
            ". Median duration was " +
            duration +
            " (mm:ss).",
        ),
      ),
      ...(data.durationBand
        ? [
            p(
              say(
                "有效作答用时的第 25 和第 75 百分位分别为 " + data.durationBand.join(" 秒、") + " 秒。",
                "Duration P25 and P75 in seconds are " + data.durationBand.join(" and ") + ".",
              ),
            ),
          ]
        : []),
      note(
        say(
          "待复核和已排除答卷均不参与题目统计。",
          "Pending and excluded responses do not contribute to item results.",
        ),
      ),
    );
    add(
      say("作答覆盖", "Coverage"),
      say("哪些题目可以比较", "Comparability of item bases"),
      ...details,
      diagnostic,
      p(
        say(
          "作答率较低时，先区分选答、跳题和答案校验造成的差异，再调整题目。",
          "Review optional items, routing and validation before revising a low-coverage question.",
        ),
      ),
    );
    if (focus) add(say("核心发现", "Key finding"), focus.name, evidence, ...optionDetail, call(lead));
    if (further)
      add(
        say("补充发现", "Additional results"),
        further.name,
        show(further),
        p(
          say(
            "该题与核心题分别计算分母。两项总体比例的差值不能说明同一批人如何选择。",
            "The questions have separate denominators. Marginal shares cannot establish joint behavior.",
          ),
        ),
      );
    if (cross?.matrix) {
      if (cross.matrix.some((row) => row.some((v) => v < minimum))) exportable = false;
      const both = cross.matrix[0]![1]!;
      const [a, b] = cross.options;
      const union = a!.num + b!.num - both;
      add(
        say("交叉分析", "Co-selection"),
        say("哪些选项被同时选择", "Which selections overlap"),
        matrix(cross, en),
        ...(union
          ? [
              call(
                say(
                  "在选择前两项中至少一项的人群中，同时选择两项的占比为 ",
                  "Among those selecting either of the first two options, the share selecting both is ",
                ) + pc(both, union),
              ),
            ]
          : []),
        p(
          say(
            "「" +
              a!.label +
              "」和「" +
              b!.label +
              "」共同覆盖 " +
              (a!.num + b!.num - both) +
              " 人，其中 " +
              both +
              " 人同时选择两项。",
            "“" +
              a!.label +
              "” and “" +
              b!.label +
              "” reach " +
              (a!.num + b!.num - both) +
              " distinct people, including " +
              both +
              " who selected both.",
          ),
        ),
      );
    }
    const scores = eligible.filter((q) => q.score);
    if (scores.length)
      add(
        say("量化指标", "Measures"),
        say("评分与数值题", "Ratings and numeric results"),
        ...chunks(scores, (part, page) =>
          table(
            say("数值摘要", "Summary") + page,
            en ? ["Question", "Base", "Metric"] : ["题目", "作答数", "指标"],
            part.map((q) => [q.name, String(q.base), q.score!]),
            say("不同量程的均值不能直接排序。", "Do not rank averages across different scales."),
            [58, 16, 26],
          ),
        ),
      );
    add(
      say("研究边界", "Limitations"),
      say("如何解读差异", "Interpreting differences"),
      p(limitation),
      call(
        say(
          "如需推广到更大人群，先核对招募来源、各群体比例和未覆盖的对象。",
          "Check recruitment sources, group composition and non-coverage before generalizing.",
        ),
      ),
    );
    add(
      say("后续研究", "Next study"),
      say("下一轮要验证什么", "Questions for the next wave"),
      p(
        say(
          "围绕" + target + "补充追问，分别了解选择原因和未选择原因。将访谈主题编码后，再用下一轮问卷检验。",
          "Follow up on " +
            target +
            " with participants who selected and did not select it. Code interview themes before retesting.",
        ),
      ),
      sequence(
        say("建议研究安排", "Proposed sequence"),
        say("由研究负责人确认样本量与时间。", "Research lead to confirm timing and sample size."),
        en
          ? [
              ["Review", "Check wording", "Inspect logic"],
              ["Interview", "Contrast views", "Code themes"],
              ["Retest", "Repeat item", "Compare bases"],
            ]
          : [
              ["复核", "检查题目措辞", "核对跳转逻辑"],
              ["访谈", "对照不同选择", "归纳原因"],
              ["复测", "保留同口径题目", "比较两轮结果"],
            ],
      ),
    );
  } else {
    add(
      say("决策摘要", "Decision"),
      say("先验证，再决定是否扩大投入", "Test before scaling"),
      ...goal,
      quality,
      call(
        say(
          "建议围绕" + target + "开展小规模验证。由业务负责人明确目标行为与停止条件，研究团队复核样本。",
          "Run a limited pilot around " +
            target +
            ". The sponsor sets the outcome and stop rules, and research checks the sample.",
        ),
      ),
    );
    add(
      say("证据基础", "Evidence"),
      focus?.name ?? say("样本覆盖", "Coverage"),
      evidence,
      ...optionDetail,
      p(lead),
      note(limitation),
    );
    add(
      say("机会评估", "Opportunity"),
      say("哪些信号还需要验证", "What remains uncertain"),
      further ? show(further) : diagnostic,
      p(
        say(
          "将" + target + "作为访谈主题，核对实际行为和自报答案的一致性，记录成本、可及性与使用情境。",
          "Explore " +
            target +
            " in interviews. Compare stated preferences to observed behavior, cost and availability.",
        ),
      ),
    );
    add(
      say("方案比较", "Alternatives"),
      say("保留现状与局部试点", "Baseline or limited pilot"),
      table(
        say("两种可选路径", "Two paths"),
        en ? ["Option", "Use when", "Risk"] : ["方案", "适用条件", "主要风险"],
        en
          ? [
              ["Baseline", "Unclear impact or cost", "Delayed learning"],
              ["Pilot " + target, "Measurable outcome and owner", "Spillover between groups"],
            ]
          : [
              ["保持现状", "成本或目标仍不明确", "验证周期延长"],
              ["小范围验证" + target, "有可观测指标和明确负责人", "不同组之间互相影响"],
            ],
        "",
        [30, 37, 33],
      ),
    );
    add(
      say("试验设计", "Pilot"),
      say("将试点结果与对照组比较", "Compare the pilot with a control"),
      sequence(
        say("建议试验流程", "Proposed experiment"),
        say("试验前确定周期与最小可检测差异。", "Predefine the duration and minimum detectable effect."),
        en
          ? [
              ["Baseline", "Set metrics", "Check groups"],
              ["Randomize", "Keep control", "Vary one factor"],
              ["Compare", "Net change", "Guardrails"],
            ]
          : [
              ["记录基线", "确定主指标", "核对两组差异"],
              ["随机分组", "对照组维持原状", "试验组只改一项"],
              ["比较变化", "计算增量与成本", "检查负面影响"],
            ],
      ),
      p(
        say(
          "主指标建议采用目标行为完成率，同时跟踪投诉率和额外人力。试验结束前避免按中途波动调整方案。",
          "Track completion of the target behavior, complaints and added labor. Avoid reacting to interim fluctuations.",
        ),
      ),
    );
    if (
      cost &&
      margin &&
      Number.isSafeInteger(cost) &&
      Number.isSafeInteger(margin) &&
      cost > 0 &&
      margin > 0
    ) {
      add(
        say("成本测算", "Economics"),
        say("达到盈亏平衡需要多少新增转化", "Break-even volume"),
        curve(cost, margin, en),
        table(
          say("净贡献敏感性分析", "Unit contribution sensitivity"),
          en
            ? ["Scenario", "CNY per conversion", "Break-even volume"]
            : ["净贡献变化", "每次净贡献（元）", "盈亏平衡量（次）"],
          [80, 100, 120].map((rate) => [
            rate === 100 ? say("基准", "Baseline") : rate === 80 ? "−20%" : "+20%",
            ((margin * rate) / 100).toFixed(2),
            String(Math.ceil((cost * 100) / (margin * rate))),
          ]),
          say("固定成本不变，上下浮动为情景假设。", "Fixed cost held constant. Changes are illustrative."),
          [28, 36, 36],
        ),

        call(
          say(
            "按输入假设，固定成本 " +
              cost +
              " 元，单次净贡献 " +
              margin +
              " 元，至少需要 " +
              Math.ceil(cost / margin) +
              " 次新增转化。",
            "With CNY " +
              cost +
              " fixed cost and CNY " +
              margin +
              " per conversion, break-even requires " +
              Math.ceil(cost / margin) +
              " additional conversions.",
          ),
        ),
        note(
          say(
            "测算由用户输入，未从答卷推导。",
            "Assumptions supplied by the author, independent of survey data.",
          ),
        ),
      );
    } else
      add(
        say("成本测算", "Economics"),
        say("补齐试点预算", "Budget inputs"),
        p(
          say(
            "当前未提供成本假设。由财务确认新增固定成本及每次转化扣除变动成本后的净贡献，前者除以后者向上取整即为盈亏平衡量。",
            "No costs provided. Divide additional fixed cost by positive unit contribution after variable costs and round up.",
          ),
        ),
      );
    add(
      say("执行分工", "Ownership"),
      say("各阶段的交付要求", "Milestones"),
      table(
        say("建议责任人", "Proposed owners"),
        en ? ["Stage", "Owner", "Deliverable"] : ["阶段", "负责人", "交付物"],
        en
          ? [
              ["Design", "Research", "Pilot plan for " + target],
              ["Pilot", "Operations", "Control and treatment logs"],
              ["Review", "Finance", "Incremental contribution"],
            ]
          : [
              ["准备", "研究负责人", target + "试点方案"],
              ["执行", "运营负责人", "两组执行记录及偏差说明"],
              ["复盘", "财务负责人", "增量贡献与成本复核"],
            ],
      ),
    );
    add(
      say("复盘决策", "Review"),
      say("何时扩大、调整或停止", "Scale, revise or stop"),
      call(
        say(
          "只有目标行为改善、增量贡献覆盖成本且负面指标可接受时才扩大。结果不确定时先复测，超出风险上限时立即停止。",
          "Scale only when outcomes improve, incremental contribution covers costs and guardrails hold. Retest ambiguous results and stop if risk limits are exceeded.",
        ),
      ),
      note(intro),
    );
  }
  if (optionDetail.length && focus?.options.some((o) => o.num < minimum)) exportable = false;
  if (charts.some((q) => q.options.slice(0, 8).some((o) => o.num < minimum))) exportable = false;
  return {
    exportable,
    options,
    paper: {
      title,
      subtitle: reportNames(en)[kind],
      english: en,
      scope,
      kind,
      audience,
      cover: cover(survey, title, en),
      date: new Date().toLocaleDateString(en ? "en-US" : "zh-CN"),
      summary,
      chapters,
    },
  };
}
