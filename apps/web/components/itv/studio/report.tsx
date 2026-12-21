import React, { useState, useRef, useEffect, useLayoutEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Download,
  FileDown,
  FileText,
  LibraryBig,
  List,
  MessageSquareQuote,
  PanelRightOpen,
  Pencil,
  Quote,
  Sparkles,
  X,
} from "lucide-react";
import { Book, defaults, toc, metrics, sampleValues } from "./deep-book";
import { decisionText, download, markdown } from "./deep-export";
import { useDeepReport, type ReportProps } from "./use-deep-report";
import { StudioHeader } from "./studio-header";
import { Evidence, sourceText } from "./evidence";
import { journeySteps, matrixStep } from "./journey-steps";
import { reportFramework } from "./report-framework";

function Btn({
  id,
  label,
  cls = "",
  children,
  ...props
}: React.ComponentProps<typeof Button> & { id: string; label?: string; cls?: string }) {
  return (
    <Button
      type="button"
      data-testid={id}
      variant="ghost"
      className={"btn " + cls}
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </Button>
  );
}
const dialogs = {
  evidence: "核对引用",
  export: "导出报告",
  edit: "修改报告标题",
  toc: "报告目录",
  copy: "复制文本",
  analysis: "AI 深度分析",
  flow: "返回访谈工作台",
};
const steps = {
  sim: journeySteps.sim.slice(0, -1),
  real: [...journeySteps.real.slice(0, -1), matrixStep],
};

function focusTarget(id: string) {
  const el = document.getElementById(id);
  el?.focus({ preventScroll: true });
  const tall = el && el.getBoundingClientRect().height > window.innerHeight - 230;
  el?.scrollIntoView({ block: /^(chapter|report-)/.test(id) || tall ? "start" : "center" });
}

export function DocumentView(props: ReportProps) {
  if (!props.clips.some((clip) => clip.txt.trim()))
    return (
      <div role="status">
        暂无可用回答。
        <Btn id="itv-return-history" onClick={() => props.goStep("history")}>
          返回访谈列表
        </Btn>
      </div>
    );
  return <Reader {...props} />;
}
function Reader(props: ReportProps) {
  const { clips, goStep, original, view, studio } = props;
  const report = useDeepReport(props);
  const { s, working, guest } = report,
    human = s.id === "live";
  const [values, setValues] = useState(defaults);
  const [modal, setModal] = useState<keyof typeof dialogs | null>(null);
  const [edit, setEdit] = useState("");
  const [section, setSection] = useState(0);
  const [framework, setFramework] = useState(false);
  const [dimension, setDimension] = useState<string>("summary");
  const [chosen, choose] = useState<{ n: number; from: string }>();
  const [brief, setBrief] = useState(false);
  const [manual, setManual] = useState("");
  const [includeNotes, setNotes] = useState(false);
  const noteCount = s.sources.filter((x) => x.note?.trim()).length;
  const [printNotes, setPrintNotes] = useState(false);
  const withoutNotes = { ...s, sources: s.sources.map((x) => ({ ...x, note: undefined })) };
  const exportStudy = includeNotes ? s : withoutNotes;
  const [drawer, showDrawer] = useState(false);
  const [reviewed, mark] = useState<string[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const proof = useRef<HTMLDivElement>(null);
  const token = chosen?.n ?? s.decision.refs[0] ?? 1;
  const x = s.sources[token - 1]!;
  const quoteIndex = x.mark ? x.a.indexOf(x.mark) : -1;
  const chapters = toc(s);
  const links = framework
    ? reportFramework.map(({ id, label, target, detail }) => ({
        test: "framework-" + id,
        label,
        target,
        detail,
        active: dimension === id,
      }))
    : chapters.map((label, i) => ({
        test: "chapter-nav-" + i,
        label,
        target: "chapter" + i,
        detail: undefined,
        active: section === i,
      }));

  const position = Math.max(
    0,
    links.findIndex((link) => link.active),
  );

  // Wait for persisted analysis and its source check before following a map link.
  useEffect(() => {
    if (report.pending) return;
    const requested = new URLSearchParams(window.location.search).get("dimension");
    const entry = reportFramework.find((item) => item.id === requested);
    if (!entry) return;
    const frame = requestAnimationFrame(() => {
      setFramework(true);
      setDimension(entry.id);
      setSection(entry.chapter);
      focusTarget(entry.target);
    });
    return () => cancelAnimationFrame(frame);
  }, [report.pending]);

  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (modal) {
      if (!d.open) d.showModal();
      d.scrollTop = 0;
      d.querySelector<HTMLElement>(modal === "toc" ? ".chapters .active" : "[data-focus]")?.focus();
    } else if (d.open) d.close();
  }, [modal]);
  useEffect(() => {
    const head = host.current?.querySelector(".screen>header");
    const scroll = () => {
      const edge = (head?.getBoundingClientRect().bottom ?? 62) + 80;
      const sections = host.current?.querySelectorAll(".article .part");
      if (!sections?.length) return;
      const current = Math.max(
        0,
        Array.from(sections).filter((el) => el.getBoundingClientRect().top <= edge).length - 1,
      );
      setSection(current);
      // Several dimensions live in the appendix. Follow the nearest visible heading.
      const active = reportFramework.reduce(
        (nearest, item) => {
          if (item.chapter > current) return nearest;
          const top = document.getElementById(item.target)?.getBoundingClientRect().top;
          return top !== undefined && top <= edge && top >= nearest.top ? { top, id: item.id } : nearest;
        },
        { top: -Infinity, id: "summary" },
      );
      setDimension(active.id);
    };
    const reset = () => {
      setBrief(false);
      setPrintNotes(false);
    };
    scroll();
    window.addEventListener("resize", scroll);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("resize", scroll);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("afterprint", reset);
    };
  }, []);
  const close = () => {
    setNotes(false);
    setModal(null);
  };
  function jump(id: string) {
    close();
    requestAnimationFrame(() => focusTarget(id));
  }
  function cite(n: number, from: string) {
    choose({ n, from });
    if (window.matchMedia("(max-width:1099px)").matches) setModal("evidence");
    if (proof.current) proof.current.scrollTop = 0;
    if (dialog.current) dialog.current.scrollTop = 0;
  }
  function refs(item: { refs: number[]; title: string }) {
    return (
      <span className="citations">
        {item.refs.map((n) => {
          const source = s.sources[n - 1]!;
          const selected = n === token && (chosen?.from ?? s.decision.title) === item.title;
          return (
            <button
              type="button"
              aria-label={"核对引用 " + n + "，" + source.who + " " + source.scope}
              data-testid={"cite-" + n}
              key={n}
              aria-pressed={selected}
              title={source.who + " · " + source.scope + "　" + source.a.slice(0, 55)}
              className={selected ? "chosen" : ""}
              onClick={() => cite(n, item.title)}
            >
              {n}
            </button>
          );
        })}
      </span>
    );
  }
  function openIndex() {
    close();
    showDrawer(true);
  }
  function print(one: boolean) {
    setPrintNotes(!one && includeNotes);
    setBrief(one);
    close();
    requestAnimationFrame(() => window.print());
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      close();
      studio.pop("已复制，包含引用编号。");
    } catch {
      setManual(value);
      setModal("copy");
    }
  }
  const nav = (
    <>
      <div className="toc-mode" role="group" aria-label="目录视图">
        <Btn id="toc-chapters" aria-pressed={!framework} onClick={() => setFramework(false)}>
          章节目录
        </Btn>
        <Btn id="toc-framework" aria-pressed={framework} onClick={() => setFramework(true)}>
          分析框架
        </Btn>
      </div>
      <div className="read-progress">
        <span>{framework ? "当前维度" : "当前章节"}</span>{" "}
        <strong>
          {position + 1} / {links.length}
        </strong>
        <progress aria-label={framework ? "维度位置" : "章节进度"} max={links.length} value={position + 1} />
      </div>
      <div
        role="navigation"
        aria-label={framework ? "报告分析框架" : "报告章节"}
        className="chapters"
        onKeyDown={(e) => {
          if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.nativeEvent.isComposing) return;
          const list = Array.from(e.currentTarget.querySelectorAll("button"));
          const i = list.indexOf(e.target as HTMLButtonElement);
          const next = (
            { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: list.length - 1 } as Record<string, number>
          )[e.key];
          if (i < 0 || next === undefined) return;
          e.preventDefault();
          list[Math.max(0, Math.min(next, list.length - 1))]?.focus();
        }}
      >
        {links.map(({ test, label, detail, target, active }, i) => (
          <Btn
            id={test}
            key={test}
            aria-controls={target}
            cls={active ? "active" : ""}
            aria-current={active ? "location" : undefined}
            title={detail}
            onClick={() => jump(target)}
          >
            <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
            {label}
          </Btn>
        ))}
      </div>
      <div className="extra" role="group" aria-label="报告工具">
        <Btn id="tablet-cite" cls="tablet-cite" onClick={() => setModal("evidence")}>
          <Quote />
          引用原文 [{token}]
        </Btn>
        <Btn id="all-sources" onClick={openIndex}>
          <MessageSquareQuote />
          原文索引<small>{s.sources.length} 条</small>
        </Btn>
        <Btn id="copy-summary" onClick={() => copy(decisionText(s))}>
          <Clipboard />
          复制摘要
        </Btn>
        <Btn id="report-flow" onClick={() => setModal("flow")}>
          <ArrowLeft />
          返回访谈步骤
        </Btn>
      </div>
    </>
  );
  const current = clips[token - 1]!;
  const peers =
    current.scope === "common" && current.questionId
      ? clips.flatMap((c, i) =>
          c.scope === "common" && c.questionId === current.questionId && c.q === current.q ? [i + 1] : [],
        )
      : [];
  const checked = reviewed.includes(current.key);
  const toggleReviewed = (key: string) =>
    mark((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  const inspector = (
    <>
      <div className="switch">
        <span className="eyebrow">
          <Quote />
          引用原文
        </span>
        <div>
          <Btn id="prev" label="上一段" disabled={token === 1} onClick={() => cite(token - 1, "浏览")}>
            <ChevronLeft />
          </Btn>
          <small>
            {token} / {s.sources.length}
          </small>
          <Btn
            id="next"
            label="下一段"
            disabled={token === s.sources.length}
            onClick={() => cite(token + 1, "浏览")}
          >
            <ChevronRight />
          </Btn>
        </div>
      </div>
      <div className="original" aria-live="polite" aria-atomic="true">
        <div className="speaker">
          <span aria-hidden="true" className="avatar">
            {human ? x.who.replace(/^P0?/, "") : x.who.slice(0, 1)}
          </span>
          <div>
            <b>{x.who}</b>
            <small>
              {x.role}
              {x.at ? " · " + x.at : ""}
            </small>
          </div>
          <span className="label">[{token}]</span>
        </div>
        <div className="question">
          <small>
            {x.scope} · {human ? "已校对" : "模拟回答"}
          </small>
          <strong>{x.q}</strong>
        </div>
        {peers.length > 1 && (
          <div className="peer-list" role="group" aria-label="同题切换">
            同题
            {peers.map((n) => (
              <Btn id={"peer-" + n} key={n} aria-pressed={token === n} onClick={() => cite(n, "同题对照")}>
                {s.sources[n - 1]?.who}
              </Btn>
            ))}
          </div>
        )}
        <p className="quote">
          {quoteIndex < 0 ? (
            x.a
          ) : (
            <>
              {x.a.slice(0, quoteIndex)}
              <mark>{x.mark}</mark>
              {x.a.slice(quoteIndex + x.mark.length)}
            </>
          )}
        </p>
        {x.follow && (
          <>
            <strong>追问　{x.probe}</strong>
            <p className="quote">{x.follow}</p>
          </>
        )}
      </div>
      <div className="quote-tools">
        <Btn id="mark-source" aria-pressed={checked} onClick={() => toggleReviewed(current.key)}>
          {checked ? "已核对" : "标为已核对"}
        </Btn>
        <Btn id="copy-source" onClick={() => copy(sourceText(current, token, !human))}>
          复制原话
        </Btn>
      </div>
      <small className="check-count" role="status">
        本次阅读已核对 {reviewed.length} / {clips.length} 条
      </small>
      {original && (
        <Btn
          id="source-origin"
          cls="subtle wide"
          disabled={working}
          onClick={() => original(clips[token - 1]!)}
        >
          {human ? "回看转录" : "回看模拟问答"}
          <ArrowUpRight />
        </Btn>
      )}
      <Btn id="open-all" cls="wide" onClick={openIndex}>
        <LibraryBig />
        查看全部原文
        <ArrowUpRight />
      </Btn>
      <div className="ref-back">
        <small>此段关联的分析</small>
        <Btn id="back-source" onClick={() => jump("source-" + token)}>
          在附录中定位 [{token}]
          <ArrowUpRight />
        </Btn>
        {s.decision.refs.includes(token) && (
          <Btn id="back-summary" onClick={() => jump("chapter0")}>
            决策摘要
            <ArrowUpRight />
          </Btn>
        )}
        {s.analysis.rivals.map(
          (p, i) =>
            p.refs.includes(token) && (
              <Btn id={"back-cause-" + i} key={i} onClick={() => jump("rival-" + i)}>
                {p.cause}
                <ArrowUpRight />
              </Btn>
            ),
        )}
        {x.mark && (
          <Btn id="back-reading" onClick={() => jump("a" + token)}>
            查看引文解读
            <ArrowUpRight />
          </Btn>
        )}
      </div>
    </>
  );

  const back = () => goStep("history");
  return (
    <div ref={host} className={"itv-doc v13" + (human ? " human" : "")} data-testid={"screen-" + view}>
      <div className="screen" data-testid="generated">
        <StudioHeader
          title={s.name}
          back={back}
          status={
            <>
              <Btn id="itv-return-history" cls="back" label="返回访谈列表" onClick={back}>
                <ArrowLeft />
                <span>历史访谈</span>
              </Btn>
              {!guest && (
                <Btn
                  id="deep-analysis"
                  cls="subtle"
                  disabled={working || !report.ready}
                  onClick={() => setModal("analysis")}
                >
                  <Sparkles />
                  {report.saving ? "保存中" : working ? "分析中" : report.ai ? "重新分析" : "AI 深度分析"}
                </Btn>
              )}
              <Btn
                id="export-report"
                cls="black"
                disabled={report.pending}
                onClick={() => {
                  setNotes(false);
                  setModal("export");
                }}
              >
                <Download />
                导出<span className="desktop">报告</span>
              </Btn>
            </>
          }
        />
        <div className="mobilebar">
          <Btn
            id="chapter-menu"
            aria-haspopup="dialog"
            aria-expanded={modal === "toc"}
            onClick={() => setModal("toc")}
          >
            <List />
            <span className="mob-num">
              {position + 1}/{links.length}
            </span>{" "}
            {links[position]?.label}
            <ChevronDown />
          </Btn>
          <Btn
            id="show-cite"
            aria-haspopup="dialog"
            aria-expanded={modal === "evidence"}
            onClick={() => setModal("evidence")}
          >
            <PanelRightOpen />
            引用原文 [{token}]
          </Btn>
        </div>
        <div className="layout">
          <div className="toc">{modal !== "toc" && nav}</div>
          <div className="article" role="article" aria-label="深度访谈报告">
            {working && (
              <div className="report-status" role="status">
                {report.saving ? (
                  "引文已核对，正在保存报告…"
                ) : (
                  <>
                    正在分析 {clips.length} 条回答并核对引文，当前内容可继续阅读。
                    <Btn id="cancel-analysis" onClick={report.cancel}>
                      停止等待
                    </Btn>
                  </>
                )}
              </div>
            )}
            {!working && (report.message || report.stale) && (
              <div className="report-status" role="alert">
                {report.message || "材料或引用已变化，已改用当前回答生成的本地初稿。"}
              </div>
            )}
            {report.pending ? (
              <p role="status">正在核对报告与回答版本…</p>
            ) : (
              <Book
                s={s}
                values={values}
                onValues={setValues}
                refs={refs}
                edit={
                  <Btn
                    id="rename"
                    disabled={!report.ready || working}
                    label="修改报告标题"
                    onClick={() => {
                      setEdit(s.title);
                      setModal("edit");
                    }}
                  >
                    <Pencil />
                  </Btn>
                }
              />
            )}
            <div className="end">
              <Btn id="view-all" cls="subtle" onClick={openIndex}>
                <MessageSquareQuote />
                核对全部原文
              </Btn>
              <Btn id="top" onClick={() => jump("chapter0")}>
                返回摘要 ↑
              </Btn>
            </div>
          </div>
          <div className="proof" ref={proof} role="complementary" aria-label="引用原文">
            {modal !== "evidence" && inspector}
          </div>
        </div>
        <dialog
          ref={dialog}
          aria-labelledby="dialog-heading"
          className={"reader-dialog mode-" + modal}
          onCancel={close}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          {modal && (
            <div>
              <div className="dialog-head">
                <h2 id="dialog-heading">{dialogs[modal]}</h2>
                <Btn id="close" label="关闭" onClick={close}>
                  <X />
                </Btn>
              </div>
              <div className="inside">
                {modal === "toc" && nav}
                {modal === "evidence" && inspector}
                {modal === "flow" &&
                  steps[human ? "real" : "sim"].map(([id, label]) => (
                    <Btn key={id} id={"nav-" + id} cls="option" disabled={working} onClick={() => goStep(id)}>
                      {label}
                      <ChevronRight />
                    </Btn>
                  ))}
                {modal === "analysis" && (
                  <>
                    <p>
                      {human
                        ? "将使用访谈主题、代号、角色及 " +
                          clips.length +
                          " 条已授权且已校对的问答进行模型分析。请确认授权范围包含此用途。录音、笔记与未确认回答不会发送。"
                        : "将使用本次访谈主题、数字专家角色、模拟问答和追问生成报告。模拟结论仍需真人验证。"}
                    </p>
                    <p className="note">
                      {report.ai
                        ? "新报告通过引文校验后将替换当前内容，可恢复上一版。"
                        : "分析完成前可继续查看本地初稿。"}
                    </p>
                    <div className="end">
                      {report.previous ? (
                        <Btn
                          id="restore-analysis"
                          onClick={() => {
                            close();
                            report.restore();
                          }}
                        >
                          恢复上一版
                        </Btn>
                      ) : (
                        <Btn id="dismiss-analysis" onClick={close}>
                          取消
                        </Btn>
                      )}
                      <Btn
                        id="confirm-analysis"
                        cls="black"
                        onClick={() => {
                          close();
                          void report.generate();
                        }}
                      >
                        确认并分析
                      </Btn>
                    </div>
                  </>
                )}
                {modal === "export" && (
                  <>
                    <div className="export-meta">
                      <b>{s.title}</b>
                      <small>
                        {s.people} · {s.sources.length} 段回答 · {s.premise.split(" · ")[0]}
                      </small>
                      <small>
                        效果试算　
                        {sampleValues.every((v, i) => v === values[i])
                          ? "示例数据"
                          : metrics(values)
                            ? "自填假设"
                            : values.some(Boolean)
                              ? "输入不完整，无法计算"
                              : "未填写"}
                      </small>
                      {noteCount > 0 && (
                        <label>
                          <input
                            type="checkbox"
                            data-testid="include-notes"
                            checked={includeNotes}
                            onChange={(e) => setNotes(e.target.checked)}
                          />
                          完整导出包含 {noteCount} 条研究员备注
                        </label>
                      )}
                    </div>
                    <h3>决策沟通</h3>
                    <Btn id="brief" cls="option" onClick={() => print(true)}>
                      <FileText />
                      <span>
                        <b>决策简报</b>
                        <small>打印或另存为 PDF，含优先建议、改判条件和引文</small>
                      </span>
                      <ChevronRight />
                    </Btn>
                    <Btn id="copy-brief" cls="option" onClick={() => copy(decisionText(s))}>
                      <Clipboard />
                      复制决策摘要
                    </Btn>
                    <h3>完整资料</h3>
                    <Btn id="full" cls="option" onClick={() => print(false)}>
                      <BookOpen />
                      <span>
                        <b>完整报告</b>
                        <small>九章正文、当前试算和全部回答，可另存为 PDF</small>
                      </span>
                      <ChevronRight />
                    </Btn>
                    <Btn
                      id="md"
                      cls="option"
                      onClick={() => {
                        download(exportStudy, values);
                        studio.pop("已请求下载 Markdown 文件。");
                        close();
                      }}
                    >
                      <FileDown />
                      <span>
                        <b>Markdown 文档</b>
                        <small>下载带编号引用和原文的可编辑文本</small>
                      </span>
                      <Download />
                    </Btn>
                    <Btn id="copy-document" cls="option" onClick={() => copy(markdown(exportStudy, values))}>
                      <Clipboard />
                      复制完整报告
                    </Btn>
                    <p className="note">
                      {s.premise}
                      {human ? " 导出前请核对资料的分享范围。" : ""}
                    </p>
                  </>
                )}
                {modal === "edit" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (edit.trim() && edit.trim() !== s.title) {
                        report.rename(edit.trim());
                        close();
                      }
                    }}
                  >
                    <label>
                      报告标题
                      <input
                        data-testid="edit-title"
                        aria-describedby="edit-help"
                        aria-invalid={!edit.trim()}
                        onFocus={(e) => e.target.select()}
                        data-focus
                        value={edit}
                        maxLength={256}
                        onChange={(e) => setEdit(e.target.value)}
                      />
                    </label>
                    <div id="edit-help">
                      <small>
                        {edit.trim()
                          ? "仅更改报告及导出文件的标题，访谈名称保持不变。"
                          : "标题不能为空，请输入标题或恢复拟题。"}
                      </small>
                      <small>{edit.length} / 256</small>
                    </div>
                    <div className="end">
                      <Btn
                        id="reset"
                        onClick={() => {
                          setEdit(s.analysis.title);
                          dialog.current?.querySelector("input")?.focus();
                        }}
                      >
                        恢复拟题
                      </Btn>
                      <Btn
                        id="save"
                        type="submit"
                        cls="black"
                        disabled={!edit.trim() || edit.trim() === s.title}
                      >
                        保存标题
                      </Btn>
                    </div>
                  </form>
                )}
                {modal === "copy" && (
                  <textarea
                    data-testid="copy-text"
                    data-focus
                    aria-label="复制文本"
                    readOnly
                    rows={9}
                    onFocus={(e) => e.target.select()}
                    value={manual}
                  />
                )}
              </div>
            </div>
          )}
        </dialog>
        {drawer && (
          <Evidence
            clips={clips}
            context={s.type}
            close={() => showDrawer(false)}
            sim={!human}
            reviewed={reviewed}
            mark={toggleReviewed}
            original={working ? undefined : original}
          />
        )}
      </div>
      {!report.pending && (
        <div className="paper">
          <Book print brief={brief} s={printNotes ? s : withoutNotes} values={values} />
        </div>
      )}
    </div>
  );
}
