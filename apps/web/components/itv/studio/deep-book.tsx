import React, { useId, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  FlaskConical,
  GitFork,
  Mic,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Study } from "./deep-model";
import { answerCoverage, researchContext } from "./report-framework";

export function toc(s: Study) {
  const evidence =
    s.id === "panel"
      ? "分歧与依据"
      : s.id === "live" && new Set(s.sources.map((x) => x.who)).size > 1
        ? "跨访谈发现"
        : "证据与判断";
  return [
    "决策摘要",
    evidence,
    "其他可能解释",
    "方案取舍",
    "情境推演",
    "效果试算",
    "验证计划",
    "补访提纲",
    "范围与原文",
  ];
}

const pad = (n: number) => String(n).padStart(2, "0");
const cells = ["两版均通过", "仅新版通过", "仅原版通过", "两版均未通过"];
export const defaults = cells.map(() => "");
export const sampleValues = ["50", "8", "4", "6"];
const validCount = (input: string) => /^\d{1,6}$/.test(input);

// Counts are paired outcomes. Comparing independent samples as pairs would double-count tasks.
export function metrics(fields: string[]) {
  if (fields.length !== 4 || !fields.every(validCount)) return null;
  const [both = 0, gain = 0, loss = 0, neither = 0] = fields.map(Number);
  const n = both + gain + loss + neither;
  if (!n) return null;
  function pct(rate: number) {
    if (rate > 0 && rate < 0.05) return "<0.1%";
    if (rate < 100 && rate >= 99.95) return ">99.9%";
    return rate.toFixed(1) + "%";
  }
  const before = (100 * (both + loss)) / n;
  const after = (100 * (both + gain)) / n;
  const diff = gain - loss;
  const delta = (100 * diff) / n;
  return {
    n,
    before: pct(before),
    after: pct(after),
    widths: [before, after],
    gain,
    loss,
    diff,
    delta: (diff > 0 ? "+" : "") + delta.toFixed(diff !== 0 && Math.abs(delta) < 0.05 ? 6 : 1),
  };
}

export function impact(m: NonNullable<ReturnType<typeof metrics>>) {
  if (!m.gain && !m.loss) return "两版通过的任务完全重合。可进一步比较速度、成本和用户负担。";
  if (!m.loss) return "这批配对任务中没有观测到回退。仍需单独测试低频、高损失的任务。";
  if (!m.gain) return "没有任务被挽回，优先逐条检查新增的失败，核对判定口径。";
  const ratio = m.gain / m.loss;
  const text = ratio < 0.01 ? ratio.toPrecision(2) : Number(ratio.toFixed(2)).toString();
  return (
    "假如每次回退的损失约为每次挽回收益的 " +
    text +
    " 倍，两者就会抵消。该临界值按挽回数除以回退数计算，未扣除切换成本。"
  );
}

type Citation = { title: string; refs: number[] };
type Props = {
  s: Study;
  print?: boolean;
  brief?: boolean;
  refs?: (i: Citation) => React.ReactNode;
  values: string[];
  onValues?: (fields: string[]) => void;
  edit?: React.ReactNode;
};

function note(label: string, txt: string) {
  return (
    <div className="insight">
      <strong>{label}</strong>
      <p>{txt}</p>
    </div>
  );
}
function pair(label: string, txt: string) {
  return (
    <div className="duo">
      <strong>{label}</strong>
      <span>{txt}</span>
    </div>
  );
}

function Comparison({ s, refs }: Pick<Props, "s" | "refs">) {
  const [selected, select] = useState(0);
  const { comparable, personal, follow } = answerCoverage(s);
  const index = comparable[selected] ? selected : 0;
  const positions = comparable[index];
  const question = positions && s.sources[positions[0]!]!;
  return (
    <div className="comparison">
      <div className="coverage" aria-label="材料构成" role="group">
        <span>
          可对照共有题 <b>{comparable.length} 道</b>
        </span>
        <span>
          专属题回答 <b>{personal} 条</b>
        </span>
        <span>
          追问回答 <b>{follow} 条</b>
        </span>
      </div>
      {question && positions && (
        <>
          <div className="choices" role="group" aria-label="同题对照">
            <strong>同题对照</strong>
            {comparable.map((items, i) => {
              const q = s.sources[items[0]!]!;
              return (
                <Button
                  type="button"
                  key={q.sharedKey}
                  title={q.q}
                  data-testid={"compare-" + i}
                  aria-pressed={i === index}
                  variant="ghost"
                  onClick={() => select(i)}
                >
                  {q.scope.split(" · ").pop()}
                </Button>
              );
            })}
          </div>
          <div className="compare-answers" aria-live="polite">
            <h3>{question.q}</h3>
            <div className="people-grid">
              {positions.map((i) => {
                const x = s.sources[i]!;
                return (
                  <div key={i} className="person-answer">
                    <div className="witness">
                      <b>{x.who}</b>
                      {refs?.({ title: question.q, refs: [i + 1] })}
                    </div>
                    {x.role && x.role !== x.who && <small>{x.role}</small>}
                    <p>{excerpt(x.a, 130)}</p>
                    {x.a.length > 130 && (
                      <details>
                        <summary>查看完整回答</summary>
                        <p>{x.a}</p>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Scenario({ s, print }: Pick<Props, "s" | "print">) {
  const a = s.analysis;
  const zone = useId();
  const [selection, setScene] = useState(0);
  const scene = selection < a.scenes.length ? selection : 0;
  return (
    <>
      <div className="hypo">
        <FlaskConical />
        虚构情境　·　仅用于推演，未计入访谈材料
      </div>
      <p className="opener">{a.setup}</p>
      {!print && (
        <div
          className="choices"
          role="group"
          aria-label="切换情境"
          onKeyDown={(e) => {
            if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.nativeEvent.isComposing) return;
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
            const i = buttons.indexOf(e.target as HTMLButtonElement);
            const target = buttons[(i + (e.key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length];
            target?.focus();
            target?.click();
          }}
        >
          {a.scenes.map((v, i) => (
            <Button
              key={i}
              variant="ghost"
              aria-controls={zone}
              data-testid={"scenario-" + i}
              type="button"
              aria-pressed={scene === i}
              onClick={() => setScene(i)}
            >
              {v.label}
            </Button>
          ))}
          <Button
            variant="ghost"
            type="button"
            aria-controls={zone}
            data-testid="scenario-all"
            aria-pressed={scene === -1}
            onClick={() => setScene(-1)}
          >
            全部对照（{a.scenes.length}）
          </Button>
        </div>
      )}
      <div id={zone} className="scenes" aria-live="polite">
        {!print && scene === -1 && (
          <div className="compare-head">
            <span>假设情境</span>
            <span>观察信号</span>
            <span>建议行动</span>
            <span>判断理由</span>
          </div>
        )}
        {a.scenes.map((v, i) =>
          !print && scene !== -1 && scene !== i ? null : (
            <div className="scene" key={i}>
              <div className="rang">
                <span>{pad(i + 1)}</span>
                <h3>{v.label}</h3>
              </div>
              <div className="route">
                <div>
                  <small>如果查到</small>
                  {v.observation}
                </div>
                <ArrowRight />
                <div>
                  <small>建议行动</small>
                  <strong>{v.decision}</strong>
                </div>
              </div>
              <p>
                <b className="why-label">判断理由　</b>
                {v.because}
              </p>
            </div>
          ),
        )}
      </div>
      {note("对照时要保持一致的条件", a.invariant)}
    </>
  );
}

function Calculator({ print, values, onValues }: Pick<Props, "print" | "values" | "onValues">) {
  const hintId = useId();
  const [previous, remember] = useState<string[]>();
  const apply = (next: string[]) => {
    remember(values.some(Boolean) ? values : undefined);
    onValues?.([...next]);
  };
  const bad = values.findIndex((v) => v && !validCount(v));
  const missing = values.findIndex((v) => !v);
  const m = metrics(values);
  const empty = values.every((v) => !v);
  const invalid = values.some((v) => v && !validCount(v)) || (!m && values.every(validCount));
  const example = sampleValues.every((v, i) => v === values[i]);
  return (
    <>
      <div className="hypo">
        <FlaskConical />
        独立试算　·　{example ? "示例数据" : empty ? "待输入" : "假设输入"}，未计入研究结论
      </div>
      <p className="opener">
        如果方案有明确的通过标准，可用同一批任务分别测试原方案和新方案。按两次结果配对，每个任务只计一次。访谈人数或回答条数不能代替任务数。
      </p>
      <div className="simhead">
        <h3>配对任务结果</h3>
        {!print && (
          <div className="simtools">
            {previous && (
              <Button
                type="button"
                variant="ghost"
                data-testid="undo-matrix"
                onClick={() => {
                  onValues?.(previous);
                  remember(undefined);
                }}
              >
                恢复输入
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              data-testid="reset-matrix"
              disabled={example}
              onClick={() => apply(sampleValues)}
            >
              填入示例
            </Button>
            <Button
              type="button"
              variant="ghost"
              data-testid="clear-matrix"
              disabled={empty}
              onClick={() => apply(defaults)}
            >
              <RotateCcw />
              清空
            </Button>
          </div>
        )}
      </div>
      {!print && (
        <div className="entry-help">
          <span>每项填整数，无对应任务填 0。刷新后清空。</span>
          <span>{values.filter(validCount).length} / 4 已填</span>
        </div>
      )}
      <div className="numbers">
        {cells.map((label, i) => {
          const value = values[i] ?? "";
          return (
            <label key={label}>
              <span>{label}</span>
              {print ? (
                <b>{validCount(value) ? value : "—"}</b>
              ) : (
                <input
                  type="text"
                  data-testid={"num-" + i}
                  inputMode="numeric"
                  placeholder="待填"
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.closest(".numbers")?.querySelectorAll("input")[i + 1]?.focus();
                    }
                  }}
                  aria-describedby={hintId}
                  aria-invalid={!!value && !validCount(value)}
                  value={value}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const v = [...values];
                    remember(undefined);
                    v[i] = e.currentTarget.value
                      .trim()
                      .replace(/[０-９]/gu, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
                    onValues?.(v);
                  }}
                />
              )}
            </label>
          );
        })}
      </div>
      <div aria-live="polite" id={hintId} aria-atomic="true">
        {m ? (
          <>
            <div className="rates">
              {!print && <strong>通过率对比 · 共 {m.n} 对任务</strong>}
              {[m.before, m.after].map((rate, i) => (
                <div className="rate" key={i}>
                  <span>{i === 0 ? "原方案" : "新方案"}</span>
                  <i aria-hidden="true">
                    <u style={{ width: m.widths[i] + "%" }} />
                  </i>
                  <strong>{rate}</strong>
                </div>
              ))}
            </div>
            <div className="calc">
              <h3>
                {m.n} 对任务中，新版
                {m.diff === 0
                  ? "通过数不变"
                  : (m.diff > 0 ? "净增 " : "净减 ") + Math.abs(m.diff) + " 次通过"}
              </h3>
              <p>
                挽回 {m.gain} 次，回退 {m.loss} 次。通过率变化为（{m.gain} − {m.loss}）÷ {m.n}，折合 {m.delta}{" "}
                个百分点。
              </p>
              {m.gain > 0 && m.loss > 0 && (
                <p>
                  {m.diff > 0
                    ? "先复查原本通过、换新方案后失败的任务，比较两类任务的重要性。"
                    : m.diff < 0
                      ? "新增失败超过挽回量，应暂停扩大试用并回查具体任务。"
                      : "总量相同，但通过的任务已经变了。要比较两组任务的损失程度。"}
                </p>
              )}
              <p>
                <strong>把任务损失也算进去　</strong>
                {impact(m)}
              </p>
            </div>
          </>
        ) : (
          <div className="calc" role={invalid ? "alert" : undefined}>
            {print
              ? "未提供完整有效的配对数据，本次不作效果推算。"
              : invalid
                ? bad >= 0
                  ? "「" + cells[bad] + "」请填 0 至 999999 的整数。"
                  : "四项合计为 0，请至少录入一对任务。"
                : !empty && missing >= 0
                  ? "下一项请填写「" + cells[missing] + "」。"
                  : "填写四项任务数后可查看通过率变化。没有发生的情况请填 0。"}
          </div>
        )}
      </div>
      {note(
        "平均值不能回答的问题",
        "如果新增失败集中在高损失任务上，总通过率上升也不代表值得切换。应逐条核对回退任务，并分场景比较风险。",
      )}
      <p className="footnote">
        试算只展示算术差异，未估计总体效果或统计显著性。{!print && "完整报告导出时将保留当前假设输入。"}
      </p>
    </>
  );
}

// Keep the brief concise without truncating the complete print edition.
function excerpt(text: string, size: number) {
  const chars = Array.from(text.trim());
  if (chars.length <= size) return text;
  const prefix = chars.slice(0, size);
  const end = prefix.findLastIndex((c) => /[。？！!?]/.test(c));
  return (end >= size * 0.6 ? prefix.slice(0, end + 1) : prefix).join("") + "…";
}

export function Book({ s, print = false, brief = false, refs, values, onValues, edit }: Props) {
  const a = s.analysis;
  const [angle, setAngle] = useState("all");
  const names = toc(s);
  const Icon = s.id === "live" ? Mic : Sparkles;
  const compact = print && brief;
  const preferred = a.options.find((o) => o.today);
  const cite = (x: Citation) => {
    const ids = [...new Set(x.refs)].filter((n) => s.sources[n - 1]);
    if (!ids.length) return null;
    return print ? (
      <b className="nums">{ids.map((n) => "[" + n + "]").join(" ")}</b>
    ) : (
      refs?.({ ...x, refs: ids })
    );
  };
  const chapter = (n: number, title: string, children: React.ReactNode) => (
    <section
      key={n}
      id={print ? undefined : "chapter" + n}
      aria-label={print ? undefined : names[n]}
      tabIndex={print ? undefined : -1}
      className={(print ? "sheet" : "part") + " pg" + n + (compact ? " brief-sheet" : "")}
    >
      {print && (
        <div className="ph">
          <strong>WorkspaceX</strong>
          <span>
            {s.type}　/　{compact ? "决策简报" : names[n]}
          </span>
        </div>
      )}
      {n > 0 && (
        <div className="chapter">
          <span>
            {pad(n + 1)}　{names[n]}
          </span>
          <h2>{title}</h2>
        </div>
      )}
      {children}
      {print && (
        <div className="pf">
          <span>{s.premise}</span>
          <b>{pad(n + 1)}</b>
        </div>
      )}
    </section>
  );
  const summary = chapter(
    0,
    "",
    <>
      <div className="meta">
        <span className="badge">
          <Icon />
          {s.type}
        </span>
        <span>{s.people}</span>
        <i />
        <span>{s.sources.length} 段回答</span>
        {!print && <span className="version">{s.scope.split(" · ")[0]}</span>}
      </div>
      <div className="title">
        <h1>{compact ? excerpt(s.title, 60) : s.title}</h1>
        {!print && edit}
      </div>
      {!print && (
        <>
          {s.direction && s.direction !== s.title && (
            <div className="direction">
              <strong>访谈方向</strong>
              <span>{s.direction}</span>
            </div>
          )}
          <div className="premise">
            <b>{s.premise.split(" · ")[0]}</b> {s.premise.split(" · ").slice(1).join(" · ")}
          </div>
        </>
      )}
      <div className="lead">
        <div className="kicker">
          决策摘要{!print && <span>{s.id === "live" ? "访谈发现" : "待验证假设"}</span>}
        </div>
        <h2>{compact ? excerpt(a.headline, 46) : a.headline}</h2>
        <p>
          {compact ? excerpt(a.verdict, 135) : a.verdict}
          {print ? cite(s.decision) : <span className="lead-refs">核对依据 {cite(s.decision)}</span>}
        </p>
      </div>
      <div className="trade">
        {pair("证据边界", compact ? excerpt(a.tension, 82) : a.tension)}
        {pair("主要代价", compact ? excerpt(a.cost, 74) : a.cost)}
        {pair("改判条件", compact ? excerpt(a.overturn, 74) : a.overturn)}
      </div>
      {compact ? (
        preferred && note("优先验证", excerpt(preferred.name, 36) + "　" + excerpt(preferred.gate, 72))
      ) : (
        <div className="mapping">
          <div className="maphead">
            <h3>{s.diagram}</h3>
            <span>条件与行动</span>
          </div>
          <div className="tree">
            <div className="root">
              <GitFork />
              {s.origin}
            </div>
            <div className="leaves">
              {s.branches.map((b, i) => (
                <div className="leaf" key={i}>
                  <span>{b.signal}</span>
                  <ArrowRight />
                  <b>{b.response}</b>
                  {cite({ refs: b.refs, title: b.signal })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      <p className="caveat">
        <b>适用范围</b>
        {s.limit}
      </p>
      {print && (
        <div className="footnote">
          <strong>依据摘录</strong>
          {s.decision.refs.slice(0, compact ? 2 : 3).map((n) => {
            const x = s.sources[n - 1];
            if (!x) return null;
            return (
              <div key={n}>
                [{n}]　{compact ? excerpt(x.who, 12) : x.who}　“{excerpt(x.mark || x.a, compact ? 56 : 140)}”
              </div>
            );
          })}
        </div>
      )}
    </>,
  );
  if (compact) return summary;
  const context = researchContext(s);
  return (
    <>
      {summary}
      {chapter(
        1,
        s.id === "panel" ? "不同判断基于哪些证据？" : "回答能支持哪些判断？",
        <>
          <p className="opener">{a.auditLead}</p>
          {!print && <Comparison s={s} refs={refs} />}
          <h3 className="subhead">逐条解读</h3>
          <div className="audit">
            {a.audit.map((d) => {
              const x = s.sources[d.n - 1];
              if (!x) return null;
              return (
                <article id={print ? undefined : "a" + d.n} tabIndex={print ? undefined : -1} key={d.n}>
                  <div className="witness">
                    <span>
                      {x.who}
                      {x.role && x.role !== x.who ? " · " + x.role : ""}　
                      <small>
                        {x.scope}
                        {x.at ? "　" + x.at : ""}
                      </small>
                    </span>
                    {cite({ title: "原句" + d.n, refs: [d.n] })}
                  </div>
                  {!print && (
                    <details className="source-question">
                      <summary>查看提问</summary>
                      <p>{x.q}</p>
                    </details>
                  )}
                  <blockquote>“{d.quote}”</blockquote>
                  <div className="versus">
                    <div>
                      <small>{s.id === "live" ? "原话解读" : "待验证的解释"}</small>
                      {d.reading}
                    </div>
                    <div>
                      <small>局限与反证</small>
                      {d.limit}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {note("综合判断", a.tension)}
        </>,
      )}
      {chapter(
        2,
        a.lens,
        <>
          <p className="opener">{a.logic}</p>
          <div className="rivals">
            {a.rivals.map((r, i) => (
              <div
                className="rival"
                tabIndex={print ? undefined : -1}
                id={print ? undefined : "rival-" + i}
                key={i}
              >
                <div className="rang">
                  <span>{String.fromCharCode(65 + i)}</span>
                  <h3>{r.cause}</h3>
                  {cite({ title: r.cause, refs: r.refs })}
                </div>
                <p>{r.why}</p>
                <div className="versus">
                  <div>
                    <small>查什么</small>
                    {r.check}
                  </div>
                  <div>
                    <small>什么结果会削弱这一解释</small>
                    {r.against}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {note("容易漏掉的情况", a.blind)}
        </>,
      )}
      {chapter(
        3,
        "各方案的收益、代价与适用条件",
        <>
          <p className="opener">{a.choiceLead}</p>
          {!print && (
            <div className="choices" role="group" aria-label="按维度对照方案">
              {Object.entries({ all: "全部维度", win: "预期收益", loss: "代价与风险", gate: "适用条件" }).map(
                ([key, label]) => (
                  <Button
                    key={key}
                    variant="ghost"
                    data-testid={"angle-" + key}
                    type="button"
                    aria-pressed={angle === key}
                    onClick={() => setAngle(key)}
                  >
                    {label}
                  </Button>
                ),
              )}
            </div>
          )}
          <div className="options" aria-live={print ? undefined : "polite"}>
            {a.options.map((o, i) => (
              <div key={i} className={o.today ? "opt pick" : "opt"}>
                <div className="rang">
                  <span>{String.fromCharCode(65 + i)}</span>
                  <h3>{o.name}</h3>
                  {o.today && <strong>优先验证</strong>}
                </div>
                {(print || angle === "all" || angle === "win") && pair("能解决什么", o.win)}
                {(print || angle === "all" || angle === "loss") && pair("代价与风险", o.loss)}
                {(print || angle === "all" || angle === "gate") && pair("适用条件", o.gate)}
              </div>
            ))}
          </div>
          {note(preferred ? "什么情况下，首选方案可能选错" : "选择方案前还需核实什么", a.wrong)}
        </>,
      )}
      {chapter(4, a.exampleTitle, <Scenario key={a.exampleTitle} s={s} print={print} />)}
      {chapter(
        5,
        "多挽回了多少任务，又损失了多少？",
        <Calculator print={print} values={values} onValues={onValues} />,
      )}
      {chapter(
        6,
        a.protocol,
        <>
          <p className="opener">{a.design}</p>
          <h3 className="subhead">先统一指标口径</h3>
          <div className="measures">
            <div className="measure colh" aria-hidden="true">
              <b>指标</b>
              <b>计算方式</b>
              <b>最容易误读的地方</b>
            </div>
            {a.measures.map((r, i) => (
              <div className="measure" key={i}>
                <strong>{r.name}</strong>
                <div>
                  <small>计算方式</small>
                  {r.calc}
                </div>
                <div>
                  <small>容易误读的地方</small>
                  {r.trap}
                </div>
              </div>
            ))}
          </div>
          <h3 className="subhead">结果如何影响决策</h3>
          <div className="gates">
            {[
              ["推进", a.advance],
              ["暂停", a.stop],
              ["补证", a.wait],
            ].map(([label, txt], i) => (
              <div className="gate" key={label}>
                <span>
                  {i === 0 ? <ArrowUpRight /> : i === 1 ? <ArrowDownRight /> : <RotateCcw />}
                  {label}
                </span>
                <div>{txt}</div>
              </div>
            ))}
          </div>
        </>,
      )}
      {chapter(
        7,
        "下一轮向谁提问，如何核实反例？",
        <>
          <p className="opener">{a.interviewLead}</p>
          <div>
            {a.probes.map((r, i) => (
              <div className="probe" key={i}>
                <div className="rang">
                  <span>{pad(i + 1)}</span>
                  <h3>{r.role}</h3>
                </div>
                <blockquote>{r.ask}</blockquote>
                {pair("要取得的材料", r.seek)}
                {pair("追问反例", r.counter)}
              </div>
            ))}
          </div>
          {note("下一次评审如何收尾", a.minutes)}
        </>,
      )}
      {chapter(
        8,
        "研究范围与回答原文",
        <>
          <div className="study-method">
            <h3>研究方法</h3>
            {pair("纳入范围", s.scope)}
            {pair("整理方式", context.method)}
            {pair("问题覆盖", context.coverage)}
          </div>
          <div className="study-method">
            <h3 id={print ? undefined : "report-limits"} tabIndex={print ? undefined : -1}>
              研究局限
            </h3>
            {pair("适用范围", context.limits)}
            {pair("仍需核实", a.wait)}
          </div>
          <div className="study-method">
            <h3 id={print ? undefined : "report-evidence"} tabIndex={print ? undefined : -1}>
              证据索引
            </h3>
            <p>摘要依据 {cite(s.decision)}</p>
            {a.rivals.map((r, i) => (
              <div className="duo" key={i}>
                <strong>解释 {String.fromCharCode(65 + i)}</strong>
                <span>
                  {r.cause} {cite({ title: "解释 " + (i + 1), refs: r.refs })}
                  <small>反证条件　{r.against}</small>
                </span>
              </div>
            ))}
          </div>
          <h3 className="subhead">回答原文</h3>
          <div className="transcripts">
            {s.sources.map((x, i) => (
              <div
                className="response"
                key={i}
                id={print ? undefined : "source-" + (i + 1)}
                tabIndex={print ? undefined : -1}
              >
                <div className="witness">
                  <span>
                    {x.who}
                    {x.role && x.role !== x.who ? " · " + x.role : ""}　
                    <small>
                      {x.scope}　{x.at}
                    </small>
                  </span>
                  {cite({ refs: [i + 1], title: "原句" + (i + 1) })}
                </div>
                <h3>{x.q}</h3>
                <p>{x.a}</p>
                {x.probe && <h3>追问　{x.probe}</h3>}
                {x.follow && <p>{x.follow}</p>}
                {x.note && note("研究员备注", x.note)}
              </div>
            ))}
          </div>
        </>,
      )}
    </>
  );
}
