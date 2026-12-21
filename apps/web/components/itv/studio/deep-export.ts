import { impact, metrics, sampleValues, toc } from "./deep-book";
import type { Study } from "./deep-model";
import { researchContext } from "./report-framework";

const tags = (numbers: number[]) => numbers.map((n) => "[" + n + "]").join(" ");
const metadata = (s: Study) => s.type + " · " + s.people + " · " + s.sources.length + " 段回答";

export function decisionText(s: Study) {
  return [
    s.title,
    metadata(s),
    s.premise,
    "",
    s.decision.title,
    s.decision.body + " " + tags(s.decision.refs),
    "主要代价　" + s.analysis.cost,
    "改判条件　" + s.analysis.overturn,
    "",
    ...s.decision.refs.map((n) => {
      const x = s.sources[n - 1]!;
      return tags([n]) + " " + x.who + " · " + x.scope + "　“" + (x.mark || x.a) + "”";
    }),
  ].join("\n");
}

// User and model strings are content, including Markdown-looking interview answers.
function plain(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\\x60*_[\]~|#+!\-]/g, "\\$&")
    .replace(/\r\n?|\n/g, "  \n");
}
const quote = (value: string) => "> " + plain(value).replace(/\n/g, "\n> ");
export function markdown(s: Study, values: string[]) {
  const a = s.analysis,
    context = researchContext(s),
    names = toc(s),
    h = (i: number) => "## " + (i + 1) + "　" + names[i],
    m = metrics(values);
  const row = (label: string, value: string) => "__" + label + "__　" + plain(value);
  const trial = m
    ? "两版均通过 " +
      values[0] +
      "，仅新版通过 " +
      values[1] +
      "，仅原版通过 " +
      values[2] +
      "，两版均未通过 " +
      values[3] +
      "。共 " +
      m.n +
      " 对，通过率从 " +
      m.before +
      " 到 " +
      m.after +
      "，变化 " +
      m.delta +
      " 个百分点。未估计总体效果或统计显著性。" +
      impact(m)
    : values.some(Boolean)
      ? "假设输入不完整或无效，未计算结果。"
      : "未输入配对数据，未试算。";
  return [
    "# " + plain(s.title),
    metadata(s),
    s.premise,
    s.direction && row("访谈方向", s.direction),
    h(0),
    "### " + plain(a.headline),
    plain(a.verdict) + " " + tags(s.decision.refs),
    row("主要代价", a.cost),
    row("何时改判", a.overturn),
    ...s.branches.map((b) => "- " + plain(b.signal) + " → " + plain(b.response) + " " + tags(b.refs)),
    s.limit,
    h(1),
    plain(a.auditLead),
    ...a.audit.flatMap((t) => [
      "### " + plain(s.sources[t.n - 1]!.who) + " " + tags([t.n]),
      quote(t.quote),
      row("判断", t.reading),
      row("局限", t.limit),
    ]),
    row("综合判断", a.tension),
    h(2),
    "### " + plain(a.lens),
    plain(a.logic),
    ...a.rivals.flatMap((r) => [
      "### " + plain(r.cause) + " " + tags(r.refs),
      plain(r.why),
      row("检查", r.check),
      row("反证", r.against),
    ]),
    plain(a.blind),
    h(3),
    plain(a.choiceLead),
    ...a.options.flatMap((o) => [
      "### " + plain(o.name) + (o.today ? " · 优先验证" : ""),
      row("收益", o.win),
      row("代价", o.loss),
      row("适用条件", o.gate),
    ]),
    row("反对理由", a.wrong),
    h(4),
    "### " + plain(a.exampleTitle) + " · 虚构情境",
    plain(a.setup),
    ...a.scenes.flatMap((r) => [
      "### " + plain(r.label),
      plain(r.observation),
      row("建议", r.decision),
      plain(r.because),
    ]),
    plain(a.invariant),
    h(5),
    (sampleValues.every((v, i) => values[i] === v) ? "示例数据 · " : "") +
      "试算基于假设，未计入研究结论。四格按同一任务两次判定计算。",
    trial,
    h(6),
    "### " + plain(a.protocol),
    plain(a.design),
    ...a.measures.flatMap((x) => ["### " + plain(x.name), plain(x.calc), plain(x.trap)]),
    row("推进", a.advance),
    row("暂停", a.stop),
    row("补证", a.wait),
    h(7),
    plain(a.interviewLead),
    ...a.probes.flatMap((p) => [
      "### " + plain(p.role),
      plain(p.ask),
      row("需要核对", p.seek),
      row("追问", p.counter),
    ]),
    plain(a.minutes),
    h(8),
    "### 研究方法",
    row("纳入范围", s.scope),
    row("整理方式", context.method),
    row("问题覆盖", context.coverage),
    "### 研究局限",
    row("适用范围", context.limits),
    row("仍需核实", a.wait),
    "### 证据索引",
    "摘要依据 " + tags(s.decision.refs),
    ...a.rivals.flatMap((r, i) => [
      row("解释 " + String.fromCharCode(65 + i), r.cause) + " " + tags(r.refs),
      row("反证条件", r.against),
    ]),
    "### 回答原文",
    ...s.sources.flatMap((x, i) => [
      "### " + tags([i + 1]) + " " + plain([x.who, x.role, x.scope, x.at].filter(Boolean).join(" · ")),
      plain(x.q),
      quote(x.a),
      x.probe && row("追问", x.probe),
      x.follow && quote(x.follow),
      x.note && row("研究员备注", x.note),
    ]),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function download(s: Study, values: string[]) {
  const url = URL.createObjectURL(new Blob([markdown(s, values)], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (s.title.replace(/[\\/:*?"<>|\r\n]/g, "").slice(0, 70) || "访谈报告") + ".md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
