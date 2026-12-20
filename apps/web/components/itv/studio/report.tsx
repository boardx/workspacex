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
import { Book, defaults, toc } from "./deep-book";
import { decisionText, download, markdown } from "./deep-export";
import { useDeepReport, type ReportProps } from "./use-deep-report";
import { StudioHeader } from "./studio-header";
import { Evidence } from "./evidence";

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
  sim: [
    ["sim-people", "选择数字专家"],
    ["sim-guide", "访谈问题"],
    ["sim-run", "模拟问答"],
  ],
  real: [
    ["real-people", "受访者名单"],
    ["real-guide", "访谈问题"],
    ["real-run", "录音访谈"],
    ["real-review", "转录与校对"],
  ],
} as const;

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
  const [chosen, choose] = useState<{ n: number; from: string }>();
  const [brief, setBrief] = useState(false);
  const [manual, setManual] = useState("");
  const [drawer, showDrawer] = useState(false);
  const [reviewed, mark] = useState<string[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const proof = useRef<HTMLDivElement>(null);
  const token = chosen?.n ?? s.decision.refs[0] ?? 1;
  const x = s.sources[token - 1]!;
  const quoteIndex = x.mark ? x.a.indexOf(x.mark) : -1;
  const chapters = toc(s);

  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (modal) {
      if (!d.open) d.showModal();
      d.scrollTop = 0;
      d.querySelector<HTMLElement>("[data-focus]")?.focus();
    } else if (d.open) d.close();
  }, [modal]);
  useEffect(() => {
    const shell = host.current?.closest("main");
    const scroll = () => {
      const edge = (shell?.getBoundingClientRect().top ?? 0) + 150;
      const sections = host.current?.querySelectorAll(".article .part");
      if (sections?.length)
        setSection(
          Math.max(0, Array.from(sections).filter((el) => el.getBoundingClientRect().top <= edge).length - 1),
        );
    };
    const reset = () => setBrief(false);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("afterprint", reset);
    return () => {
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("afterprint", reset);
    };
  }, []);
  const close = () => setModal(null);
  function jump(id: string) {
    close();
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: id.startsWith("chapter") ? "start" : "center" });
    });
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
      <div role="navigation" aria-label="报告章节" className="chapters">
        {chapters.map((name, i) => (
          <Btn
            id={"chapter-nav-" + i}
            key={name}
            cls={section === i ? "active" : ""}
            aria-current={section === i ? "location" : undefined}
            onClick={() => jump("chapter" + i)}
          >
            <span>{String(i + 1).padStart(2, "0")}</span>
            {name}
          </Btn>
        ))}
      </div>
      <div className="extra">
        <Btn id="all-sources" onClick={openIndex}>
          <MessageSquareQuote />
          回答原文<small>{s.sources.length}</small>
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
          <span className="avatar">{human ? x.who : x.who.slice(0, 1)}</span>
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
          <small>{x.scope}</small>
          <strong>{x.q}</strong>
        </div>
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
        <small>原文与相关分析</small>
        <Btn id="back-source" onClick={() => jump("source-" + token)}>
          定位第 {token} 条回答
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
                onClick={() => setModal("export")}
              >
                <Download />
                导出<span className="desktop">报告</span>
              </Btn>
            </>
          }
        />
        <div className="mobilebar">
          <Btn id="chapter-menu" onClick={() => setModal("toc")}>
            <List />
            {chapters[section]}
            <ChevronDown />
          </Btn>
          <Btn id="show-cite" onClick={() => setModal("evidence")}>
            <PanelRightOpen />
            引用原文
          </Btn>
        </div>
        <div className="layout">
          <div className="toc">
            {modal !== "toc" && (
              <>
                <div className="toc-title">
                  <BookOpen />
                  报告目录
                </div>
                {nav}
              </>
            )}
          </div>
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
                    <Btn id="brief" cls="option" onClick={() => print(true)}>
                      <FileText />
                      <span>
                        <b>决策简报</b>
                        <small>打印或另存为 PDF，含优先建议、改判条件和引文</small>
                      </span>
                      <ChevronRight />
                    </Btn>
                    <Btn id="full" cls="option" onClick={() => print(false)}>
                      <BookOpen />
                      <span>
                        <b>完整报告</b>
                        <small>九章正文、当前试算、全部回答和备注，可另存为 PDF</small>
                      </span>
                      <ChevronRight />
                    </Btn>
                    <Btn
                      id="md"
                      cls="option"
                      onClick={() => {
                        download(s, values);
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
                    <Btn id="copy-document" cls="option" onClick={() => copy(markdown(s, values))}>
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
                      if (edit.trim()) {
                        report.rename(edit.trim());
                        close();
                      }
                    }}
                  >
                    <label>
                      报告标题
                      <input
                        data-testid="edit-title"
                        data-focus
                        value={edit}
                        maxLength={256}
                        onChange={(e) => setEdit(e.target.value)}
                      />
                    </label>
                    <small>应用到报告和导出文件，访谈列表中的名称保持不变。</small>
                    <div className="end">
                      <Btn id="reset" onClick={() => setEdit(s.analysis.title)}>
                        恢复拟题
                      </Btn>
                      <Btn id="save" type="submit" cls="black" disabled={!edit.trim()}>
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
            mark={(key) =>
              mark((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]))
            }
            original={working ? undefined : original}
          />
        )}
      </div>
      {!report.pending && (
        <div className="paper">
          <Book print brief={brief} s={s} values={values} />
        </div>
      )}
    </div>
  );
}
