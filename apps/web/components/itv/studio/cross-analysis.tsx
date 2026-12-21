"use client";

import * as React from "react";
import { ArrowLeft, ArrowRight, Check, Download, Grid2x2Check, Minus, Plus, Quote } from "lucide-react";
import { triggerTextDownload } from "@/lib/transcript-workspace-tools";
import {
  crossMarkdown,
  loadEvidence,
  method,
  origin,
  overview,
  sessionCode,
  synthesize,
  topicName,
  type CrossSession,
  type Mark,
  type Marks,
  type Source,
  type Topic,
} from "./cross-evidence";
import "./cross-analysis.css";

type Props = {
  sessions: readonly CrossSession[];
  scopeKey: string;
  onBack: () => void;
};
const actions = ["选择场次", "对照证据", "生成综合报告"];
const inspect = (sources: Source[], marks: Marks) => {
  const kinds = new Set(sources.map((s) => marks.get(s.n)));
  if (kinds.has("反例") && kinds.has("支持")) return "并存";
  if (kinds.has("反例")) return "反例";
  if (kinds.has("支持")) return "支持";
  return "待核对";
};

export function CrossAnalysis(props: Props) {
  // Never reuse a selection or any quotes across changes of account, access or version.
  const snapshot = JSON.stringify([props.scopeKey, props.sessions]);
  return <Workspace key={snapshot} {...props} />;
}

function Workspace({ sessions, scopeKey, onBack }: Props) {
  const [selected, setSelected] = React.useState<number[]>([]);
  const [query, setQuery] = React.useState("");
  const [step, go] = React.useState(0);
  const [topics, setTopics] = React.useState<Topic[]>([]);
  const [filter, setFilter] = React.useState("");
  const [current, setCurrent] = React.useState<Source>();
  const [marks, setMarks] = React.useState<Marks>(new Map());
  const [claims, setClaims] = React.useState<Map<string, string>>(new Map());
  const [error, fail] = React.useState("");
  const [pending, wait] = React.useState(false);
  const mounted = React.useRef(false);
  const top = React.useRef<HTMLDivElement>(null);
  const inspector = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const chosen = sessions.filter((_, i) => selected.includes(i));
  const visible = sessions
    .map((s, i) => ({ ...s, i }))
    .filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()));
  const total = topics.reduce((sum, t) => sum + t.sources.length, 0);
  const active = topics.find((t) => current && t.sources.includes(current));
  const findings = step === 2 ? synthesize(topics, marks, claims) : [];
  function focus(target: HTMLDivElement | null) {
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  }
  function open(source: Source) {
    setCurrent(source);
    focus(inspector.current);
  }
  function reset() {
    setTopics([]);
    setMarks(new Map());
    setClaims(new Map());
    setFilter("");
    setCurrent(undefined);
  }
  function change(next: number) {
    fail("");
    go(next);
    focus(top.current);
  }
  // Never synthesize or download a previous copy after consent or access changes.
  async function validate(action: "compare" | "report" | "export") {
    if (pending) return;
    wait(true);
    fail("");
    try {
      const latest = await loadEvidence(scopeKey, chosen);
      if (!mounted.current) return;
      if (topics.length && JSON.stringify(latest) !== JSON.stringify(topics)) {
        throw new Error("原话或授权发生变化，请重新选择场次。");
      }
      if (action === "export") {
        try {
          const md = crossMarkdown(chosen, synthesize(latest, marks, claims), marks);
          triggerTextDownload("跨场综合报告.md", md, "text/markdown;charset=utf-8");
        } catch {
          fail("未能导出报告，请检查浏览器的下载设置后重试。");
        }
        return;
      }
      setTopics(latest);
      setFilter("");
      setCurrent(latest[0]?.sources[0]);
      change(action === "compare" ? 1 : 2);
    } catch (err) {
      if (!mounted.current) return;
      reset();
      change(0);
      fail(err instanceof Error ? err.message : "暂时无法核对原话，请重试。");
    } finally {
      if (mounted.current) wait(false);
    }
  }
  function editClaim(topic: Topic, value: string) {
    const key = topicName(topic);
    const previous = (claims.get(key) ?? "").trim();
    setClaims(new Map(claims).set(key, value));
    if (previous === value.trim()) return;
    // A different claim requires a fresh assessment of the same quotes.
    setMarks((old) => {
      const next = new Map(old);
      for (const source of topic.sources) next.delete(source.n);
      return next.size === old.size ? old : next;
    });
  }
  function mark(value: Mark) {
    if (!current) return;
    const copy = new Map(marks);
    if (copy.get(current.n) === value) copy.delete(current.n);
    else copy.set(current.n, value);
    setMarks(copy);
  }
  const button = step === 0 ? "compare" : step === 1 ? "generate" : "export";
  return (
    <div className="itv-studio">
      <div className="cx-work" data-testid="cross-analysis">
        <button type="button" className="btn plain" data-testid="cross-back" onClick={onBack}>
          <ArrowLeft />
          返回历史访谈
        </button>
        <div className="between wrap cx-head" tabIndex={-1} ref={top}>
          <h1>跨场分析</h1>
          <ol aria-label="跨场分析流程">
            {actions.map((action, i) => (
              <li key={action} aria-current={i === step ? "step" : undefined}>
                <span>{i < step ? <Check /> : i + 1}</span>
                {action}
              </li>
            ))}
          </ol>
        </div>
        <div className="between wrap cx-tools">
          <div>
            <h2>{step === 2 ? "跨场综合报告" : actions[step]}</h2>
            <p>
              {step === 0
                ? "选择至少两场真人访谈。仅使用已获授权、已校对的回答。"
                : chosen.length + " 场真人访谈 · " + topics.length + " 个主题 · " + total + " 条原话"}
            </p>
          </div>
          <div className="wrap">
            {step > 0 && (
              <button
                type="button"
                className="btn thin"
                disabled={pending}
                data-testid="cross-previous"
                onClick={() => change(step - 1)}
              >
                <ArrowLeft />
                {step === 1 ? "调整场次" : "返回对照"}
              </button>
            )}
            <button
              type="button"
              className="btn black"
              data-testid={"cross-" + button}
              disabled={pending || selected.length < 2}
              onClick={() => void validate(step === 0 ? "compare" : step === 1 ? "report" : "export")}
            >
              {step === 2 ? (
                <>
                  <Download />
                  导出 Markdown
                </>
              ) : (
                <>
                  {actions[step + 1]}
                  <ArrowRight />
                </>
              )}
            </button>
          </div>
        </div>
        {pending && (
          <p data-testid="loading" role="status">
            正在核对访问权限、版本与原话…
          </p>
        )}
        {error && (
          <p role="alert" data-testid="err-cross" className="cx-error">
            {error}
          </p>
        )}
        {step === 0 ? (
          <section data-testid="cross-scope">
            {!!sessions.length && (
              <div className="between wrap cx-search">
                <input
                  type="search"
                  value={query}
                  aria-label="搜索真人访谈"
                  placeholder="搜索访谈名称"
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="wrap">
                  <strong role="status">
                    已选 {selected.length} / {sessions.length} 场
                  </strong>
                  {selected.length > 0 && (
                    <button
                      className="btn text"
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setSelected([]);
                        fail("");
                        reset();
                      }}
                    >
                      清空选择
                    </button>
                  )}
                </div>
              </div>
            )}
            {!visible.length ? (
              <p className="cx-empty" data-testid="empty">
                {sessions.length
                  ? "没有匹配的场次，请更换关键词。"
                  : "还没有可分析的场次。请在真人访谈中完成授权和原话校对。"}
              </p>
            ) : (
              <div className="cx-grid">
                {visible.map((s) => (
                  <label key={s.id} className="cx-session">
                    <input
                      type="checkbox"
                      checked={selected.includes(s.i)}
                      data-testid={"cross-session-" + s.i}
                      disabled={pending}
                      onChange={(e) => {
                        setSelected(
                          e.target.checked ? [...selected, s.i] : selected.filter((i) => i !== s.i),
                        );
                        reset();
                        fail("");
                      }}
                    />
                    <strong>{s.name}</strong>
                  </label>
                ))}
              </div>
            )}
            {sessions.length === 1 && <p>还需要一场真人访谈才能对照。请返回历史访谈，继续校对或新建访谈。</p>}
            <p className="cx-note">分析标记仅在本页保留，更换场次会清除标记。完成后可导出综合报告。</p>
          </section>
        ) : (
          <div className="cx-columns">
            {step === 1 ? (
              <section>
                <div className="between wrap">
                  <h3>
                    <Grid2x2Check />
                    证据矩阵
                  </h3>
                  <select
                    className="v8select"
                    value={filter}
                    aria-label="按主题筛选"
                    data-testid="cross-theme"
                    onChange={(e) => {
                      const value = e.target.value;
                      setFilter(value);
                      setCurrent(topics[Number(value)]?.sources[0]);
                    }}
                  >
                    <option value="">全部主题</option>
                    {topics.map((t, i) => (
                      <option key={i} value={i}>
                        {topicName(t)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="cx-scroll">
                  <table data-testid="cross-matrix" aria-label="各场次按主题对照">
                    <thead>
                      <tr>
                        <th scope="col">访谈主题</th>
                        {chosen.map((s, i) => (
                          <th scope="col" key={s.id}>
                            <strong>{sessionCode(i)}</strong>
                            <small title={s.name}>{s.name}</small>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {topics.map((t, i) => {
                        if (filter !== "" && Number(filter) !== i) return null;
                        return (
                          <tr key={i}>
                            <th scope="row">
                              {t.name}
                              <small>{t.scope}</small>
                            </th>
                            {chosen.map((s, j) => {
                              const group = t.cells.get(j);
                              const state = group && inspect(group, marks);
                              return (
                                <td key={s.id}>
                                  {group ? (
                                    <button
                                      type="button"
                                      data-testid={"cross-cell-" + i + "-" + j}
                                      className="cx-cell"
                                      data-mark={state}
                                      disabled={pending}
                                      aria-label={
                                        s.name +
                                        " · " +
                                        topicName(t) +
                                        " · " +
                                        state +
                                        " · " +
                                        group.length +
                                        " 条原话"
                                      }
                                      aria-pressed={!!current && group.includes(current)}
                                      onClick={() => open(group[0]!)}
                                    >
                                      {state}
                                      <small>{group.length} 条</small>
                                    </button>
                                  ) : (
                                    <small>未涉及</small>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="cx-note">
                  同名主题按题型分开。点击单元格核对提问和原话，未涉及不代表反对。筛选只影响查看，报告包含所有主题。
                </p>
              </section>
            ) : (
              <section data-testid="cross-report">
                <div className="cx-lead">
                  <h3>研究摘要</h3>
                  <p>{overview(findings)}</p>
                </div>
                <h3>研究范围与方法</h3>
                <p>{method}</p>
                {chosen.map((s, i) => (
                  <div key={s.id} className="cx-line">
                    <strong>{sessionCode(i)}</strong> {s.name}
                  </div>
                ))}
                <h3>共识、分歧与后续行动</h3>
                {findings.map(({ topic: t, status, claim, detail, next }, i) => (
                  <article className="cx-finding" key={i}>
                    <div className="between wrap">
                      <strong>{topicName(t)}</strong>
                      <span className="badge">{status}</span>
                    </div>
                    {claim && <p>待验证判断　{claim}</p>}
                    <p>{detail}</p>
                    <div className="cx-refs">
                      {t.sources.map((s) => (
                        <button
                          key={s.n}
                          type="button"
                          data-testid={"cross-ref-" + s.n}
                          aria-pressed={s.n === current?.n}
                          onClick={() => open(s)}
                          disabled={pending}
                        >
                          <span>
                            [{s.n}] {sessionCode(s.session)} · {s.person} · {marks.get(s.n) ?? "未标记"}
                          </span>
                          <span>{s.answer}</span>
                        </button>
                      ))}
                    </div>
                    <p>
                      <strong>建议　</strong>
                      {next}
                    </p>
                  </article>
                ))}
                <p className="cx-note">导出文件含提问及获授权的原话，请仅在授权范围内分享。</p>
              </section>
            )}
            {current && active && (
              <div ref={inspector} tabIndex={-1} className="cx-review">
                <h3>
                  <Quote />
                  原话核对
                </h3>
                <small>{topicName(active)}</small>
                <strong>
                  {sessionCode(current.session)}　{chosen[current.session]?.name}
                </strong>
                <div className="cx-numbers" aria-label="本场该主题的原话">
                  {active.cells.get(current.session)?.map((s) => (
                    <button
                      type="button"
                      className="btn thin"
                      key={s.n}
                      aria-pressed={s.n === current.n}
                      onClick={() => setCurrent(s)}
                      disabled={pending}
                    >
                      [{s.n}] {s.person}
                    </button>
                  ))}
                </div>
                <div data-testid="cross-source" key={current.n} aria-live="polite">
                  <small>{origin(current)}</small>
                  <p>{current.question}</p>
                  <blockquote>{current.answer}</blockquote>
                </div>
                {step === 1 ? (
                  <>
                    <label>
                      本主题待验证的判断
                      <input
                        aria-label="本主题待验证的判断"
                        data-testid="cross-claim"
                        placeholder="可选，写下需要核对的观点"
                        maxLength={300}
                        disabled={pending}
                        value={claims.get(topicName(active)) ?? ""}
                        onChange={(e) => editClaim(active, e.target.value)}
                      />
                    </label>
                    <div className="wrap">
                      <button
                        type="button"
                        className="btn thin"
                        data-testid="cross-support"
                        disabled={pending}
                        aria-pressed={marks.get(current.n) === "支持"}
                        onClick={() => mark("支持")}
                      >
                        <Plus />
                        支持
                      </button>
                      <button
                        type="button"
                        className="btn thin"
                        data-testid="cross-counter"
                        disabled={pending}
                        aria-pressed={marks.get(current.n) === "反例"}
                        onClick={() => mark("反例")}
                      >
                        <Minus />
                        反例
                      </button>
                    </div>
                    <small role="status">
                      已标记 {marks.size} / {total} 条。再次点击可撤销。修改判断后，需重新标记本主题的原话。
                    </small>
                  </>
                ) : (
                  <small>研究员标记　{marks.get(current.n) ?? "未标记"}</small>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
