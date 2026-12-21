"use client";
import React, { useRef, useState, useEffect, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  ClipboardList,
  FileText,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
  Split,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { interview } from "@repo/contracts";
import { apiRequest, ApiError } from "@/lib/api-client";
import { isLocalOrGuestInterviewId } from "@/lib/itv-guest-runtime";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Directory } from "./directory";
import { Portrait, useDirectory, type Expert } from "./catalog";
import { Guide } from "./guide";
import { SimReview } from "./sim-review";
import { DocumentView } from "./report";
import type { Clip } from "./research";
import { pretty, qid } from "./material";
import { forMember, owned, keyOf, validPlan, readAnswer, type Item } from "./questions";
import type { StudioProps } from "./studio-types";
import {
  restore,
  roleText,
  toggleMember,
  revise,
  answered,
  summary,
  guestAnswer,
  type SimState,
} from "./sim-state";
function B({
  id,
  c = "",
  act,
  children,
  tip,
  off = false,
  pressed,
}: {
  id: string;
  c?: string;
  act: () => void;
  children?: ReactNode;
  tip?: string;
  off?: boolean;
  pressed?: boolean;
}) {
  return (
    <Button
      data-testid={id}
      title={tip}
      aria-label={tip}
      disabled={off}
      aria-pressed={pressed}
      type="button"
      variant="ghost"
      className={"btn " + c}
      onClick={act}
    >
      {children}
    </Button>
  );
}
function Badge({ children, c = "" }: { children: ReactNode; c?: string }) {
  return <span className={"badge " + c}>{children}</span>;
}
function Title({ note, children, action }: { note: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="title">
      <div>
        <h1>{children}</h1>
        <p>{note}</p>
      </div>
      {action}
    </div>
  );
}
function Aside({ children }: { children: ReactNode }) {
  return <aside data-testid="context">{children}</aside>;
}
function Section({ title, Icon, children }: { title: string; Icon: LucideIcon; children: ReactNode }) {
  return (
    <section className="section">
      <h3>
        <Icon />
        {title}
      </h3>
      {children}
    </section>
  );
}
function Info({ children, tone = "" }: { children: ReactNode; tone?: string }) {
  return <div className={"info " + tone}>{children}</div>;
}
function CatalogStatus({ catalog }: { catalog: ReturnType<typeof useDirectory> }) {
  if (catalog.loading) return <p role="status">正在载入专家…</p>;
  if (!catalog.error) return null;
  return (
    <p role="alert">
      {catalog.error}
      <B id="dir-refresh" act={catalog.retry} c="text">
        重试
      </B>
    </p>
  );
}
type LibraryProps = { scopeKey: string; start: (expertId: string) => void };
export function ExpertLibrary(props: LibraryProps) {
  // Scope the async calls as well as the visible picker to the current account.
  return <ScopedLibrary key={props.scopeKey} {...props} />;
}
function ScopedLibrary({ scopeKey, start }: LibraryProps) {
  const catalog = useDirectory(scopeKey);
  return (
    <div data-testid="itv-expert-library">
      <CatalogStatus catalog={catalog} />
      {!catalog.loading && (
        <Directory
          key={scopeKey}
          picker={false}
          list={catalog.list}
          selected={[]}
          save={catalog.save}
          chooseForNew={(i) => start(catalog.list[i]!.id)}
          toggle={() => {}}
          manage={() => {}}
        />
      )}
    </div>
  );
}

function Picker({
  scopeKey,
  s,
  save,
  invite,
  brief,
  next,
  pop,
}: {
  scopeKey: string;
  s: SimState;
  save: (v: SimState) => void;
  invite: unknown;
  brief: string;
  next: StudioProps["next"];
  pop: StudioProps["pop"];
}) {
  const catalog = useDirectory(scopeKey);
  const { list } = catalog;
  const { items, profiles, selected } = s;
  const { total } = summary(s);
  const chosen = selected.map((i) => list.findIndex((x) => x.id === profiles[i]!.id)).filter((i) => i >= 0);
  const toggle = (e: Expert) => {
    if (s.locked && !window.confirm("更改专家将创建新的提纲修订，上一版问题和回答会保留。要继续吗？")) return;
    save(toggleMember(s, e, brief));
  };
  const invited = useRef(false);
  useEffect(() => {
    if (!invite || invited.current || catalog.loading || s.selected.length) return;
    const p = list.find((e) => e.id === invite && !e.disabled);
    if (!p) {
      if (!catalog.error) {
        invited.current = true;
        pop("受邀专家已停用或不可用，请重新选择。");
      }
      return;
    }
    invited.current = true;
    save(toggleMember(s, p, brief));
  }, [catalog.loading, catalog.error, invite, list, s, brief, save, pop]);
  const startGuide = () => {
    save({ ...s, planned: true });
    next("sim-guide");
  };
  return (
    <>
      <main className="choose-main">
        <Title
          note={"访谈主题　" + brief}
          action={
            <B id="gen-sim" c="black" off={!selected.length} act={startGuide}>
              <Sparkles />
              {s.planned ? "查看访谈提纲" : "生成访谈提纲"}
            </B>
          }
        >
          选择数字专家
        </Title>
        <CatalogStatus catalog={catalog} />
        {!catalog.loading && (
          <Directory
            picker
            list={list}
            selected={chosen}
            toggle={(i) => toggle(list[i]!)}
            save={catalog.save}
            chooseForNew={(i) => toggle(list[i]!)}
            manage={() => next("experts")}
          />
        )}
      </main>
      <Aside>
        <div className="between">
          <h2>本次访谈</h2>
          <Badge c="violet">已选 {selected.length} 位</Badge>
        </div>
        <div className="picked-list">
          {selected.map((i) => {
            const e = profiles[i]!;
            return (
              <div key={i} className="row">
                <Portrait e={e} />
                <div>
                  <strong>{e.name}</strong>
                  <small>
                    {roleText(e)}
                    {!catalog.loading && !list.some((x) => x.id === e.id && !x.disabled) ? " · 历史画像" : ""}
                  </small>
                </div>
                <B c="icon" id={"unpick-" + i} act={() => toggle(e)} tip={"移除" + e.name}>
                  <X />
                </B>
              </div>
            );
          })}
        </div>
        {!selected.length ? (
          <p className="muted mt">点击卡片选择专家，可跨领域多选。</p>
        ) : (
          <Section title="预计回答" Icon={ClipboardList}>
            <p>
              共有题 {owned(items, null).length} 道，另有{" "}
              {total - selected.length * owned(items, null).length} 道专属题，共 {total}{" "}
              条回答。可在下一步按专家调整。
            </p>
          </Section>
        )}
        <Section title="专家资料" Icon={UsersRound}>
          <p>点击姓名查看完整画像。切换领域或翻页会保留已选专家。</p>
        </Section>
        <Info tone="violet">
          <strong>模拟材料的用途</strong>
          <p>专家观点用于提出假设。真人访谈的样本、回答和报告独立保存。</p>
        </Info>
      </Aside>
    </>
  );
}

export function Simulation(props: StudioProps) {
  const [initial] = useState(() => restore(props.data));
  if (!initial)
    return (
      <main role="alert">
        <h2>模拟工作区资料无法读取</h2>
        <p>为保护已有记录，本次未写入任何修改。</p>
        <B id="back-home" c="thin" act={() => props.next("history")}>
          返回历史访谈
        </B>
      </main>
    );
  return <Interview {...props} initial={initial} />;
}
function Interview({
  initial,
  interviewId,
  data,
  scopeKey,
  view,
  next,
  pop,
  busy,
  setBusy,
  save,
  flush,
}: StudioProps & { initial: SimState }) {
  const [s, update] = useState(initial);
  const requestReport = useRef(false);
  const makeReport = () => {
    if (!s.generated) {
      requestReport.current = !isLocalOrGuestInterviewId(interviewId);
      commit({ ...s, generated: true });
    }
    if (view !== "sim-report") next("sim-report");
  };
  const running = useRef(false);
  const mounted = useRef(true);
  const [status, setStatus] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const commit = (state: SimState) => {
    update(state);
    save(state, summary(state));
  };
  // A member index is stable for the lifetime of this interview (including prior revisions).
  const { selected, profiles, expert, position, items, locked, entries, drafts, version, history } = s;
  const { title: study, brief } = data;
  const subjects = profiles.map((p) => p.name);
  const local = isLocalOrGuestInterviewId(interviewId);
  const listFor = (e: number) => forMember(items, e);
  const sq = listFor(expert);
  const question = Math.min(position, Math.max(0, sq.length - 1)),
    activeItem = sq[question];
  const present = answered(s),
    countS = present.length,
    total = summary(s).total;
  const followCount = present.filter((v) => v.t.follow).length;
  const Q = (n: number) => commit({ ...s, position: n });
  const selectExpert = (e: number) => {
    const same = listFor(e).findIndex((q) => q.id === activeItem?.id);
    const firstPersonal = listFor(e).findIndex((q) => q.owner === e);
    commit({
      ...s,
      expert: e,
      position: same !== -1 ? same : Math.max(0, firstPersonal),
    });
  };
  const canRun = validPlan(items, selected);
  const confirmGuide = () => {
    if (!canRun) {
      pop("请填写所有问题，且不要重复。");
      return;
    }
    commit({ ...s, locked: true, position: 0 });
    next("sim-run");
  };
  const saveItems = (changed: Item[], focus = s.expert) => {
    commit({ ...revise(s, changed), expert: focus });
    pop(locked ? "已创建新修订，上一版提纲和回答已保留" : "提纲已更新");
  };
  if (view === "sim-people" || !selected.length)
    return (
      <Picker
        scopeKey={scopeKey}
        s={s}
        save={commit}
        invite={data.payload.expertId}
        brief={brief}
        next={next}
        pop={pop}
      />
    );
  if (view === "sim-guide" || !locked || !activeItem || !canRun)
    return (
      <Guide
        items={items}
        members={selected}
        profiles={profiles}
        expert={expert}
        select={selectExpert}
        version={version}
        history={history}
        locked={locked}
        answers={entries}
        confirm={confirmGuide}
        save={saveItems}
        brief={brief}
      />
    );
  if (view === "sim-report" && s.generated && countS) {
    const clips: Clip[] = present.map(({ e, i, t, q }) => {
      const person = "S" + String(selected.indexOf(e) + 1).padStart(2, "0");
      return {
        person,
        key: person + "-" + (i + 1),
        actor: subjects[e] + " · " + roleText(profiles[e]!),
        q: q.text,
        scope: q.owner === null ? "common" : "personal",
        questionId: q.id,
        txt: t.a,
        num: i + 1,
        time: "",
        expert: e,
        probe: t.probe,
        follow: t.follow,
      };
    });
    const origin = (c: Clip) => {
      commit({ ...s, expert: c.expert!, position: c.num - 1 });
      next("sim-run");
    };
    return (
      <DocumentView
        studio={{ interviewId, data, save, flush, setBusy, pop }}
        requestReport={requestReport}
        name={study}
        view={view}
        brief={brief}
        goStep={next}
        clips={clips}
        kind="sim"
        version={version}
        original={origin}
        plannedPeople={selected.length}
        plannedAnswers={total}
      />
    );
  }
  if (view === "sim-report") {
    return (
      <main className="demopage">
        <div>
          <h2>模拟访谈报告</h2>
          <p>
            {countS
              ? "当前已有 " + countS + " 条模拟回答，可以生成报告或继续补充。"
              : "先生成数字专家回答，报告将按专家和问题归纳。"}
          </p>
        </div>
        <div className="row wrap">
          <B id="back-run" c={countS ? "thin" : "black"} act={() => next("sim-run")}>
            进入模拟问答
            <ArrowRight />
          </B>
          {countS > 0 && (
            <B id="make-sim-report" c="black" act={makeReport}>
              <FileText />
              用已有回答生成报告
            </B>
          )}
        </div>
      </main>
    );
  }
  const keyS = keyOf(expert, activeItem),
    answer = readAnswer(entries, expert, activeItem);
  const askId = keyS + "|" + activeItem.text,
    ask = drafts[askId] || "";
  const setAsk = (v: string) => commit({ ...s, drafts: { ...drafts, [askId]: v.slice(0, 2000) } });
  const probeText = "从" + roleText(profiles[expert]!) + "的角度，能举一个反例吗？";
  const shared = activeItem.owner === null;
  const missing = selected.filter((e) => !readAnswer(entries, e, activeItem));
  const generate = async (members: number[], specific?: Item, replace = false, probe?: string) => {
    if (running.current || busy) return;
    const groups = members.flatMap((member) => {
      const qs = (specific ? [specific] : listFor(member)).filter(
        (q) => replace || probe || !readAnswer(entries, member, q),
      );
      const result = [];
      for (let n = 0; n < qs.length; n += 6) result.push({ member, qs: qs.slice(n, n + 6) });
      return result;
    });
    if (!groups.length) return;
    const revising = replace || Boolean(probe && answer?.follow);
    if (revising && !window.confirm("重新模拟会创建新版本，原回答和追问将保留在历史提纲中。继续吗？")) return;
    running.current = true;
    setBusy(true);
    fail("");
    let state = s;
    try {
      for (const [i, { member, qs }] of groups.entries()) {
        if (!mounted.current) return;
        setStatus("正在模拟 " + subjects[member] + " 的回答（" + (i + 1) + " / " + groups.length + "）");
        const updated = { ...state.entries };
        const nextDrafts = { ...state.drafts };
        const answers = local
          ? qs.map((q) => ({
              questionId: q.id,
              answer: guestAnswer(profiles[member]!, q, brief, probe),
            }))
          : interview.operations.simulateStudioAnswers.out.parse(
              await apiRequest(
                "/interviews/digital/" + encodeURIComponent(interviewId) + "/studio/simulate",
                {
                  method: "POST",
                  body: {
                    member,
                    questionIds: qs.map((q) => q.id),
                    expectedVersion: await flush(),
                    probe,
                  },
                },
              ),
            ).items;
        if (!mounted.current) return;
        for (const q of qs) {
          const value = answers.find((a) => a.questionId === q.id)?.answer;
          if (!value) throw new Error("Incomplete answers");
          const key = keyOf(member, q);
          if (probe && answer) {
            updated[key] = { ...answer, probe, follow: value };
            delete nextDrafts[askId];
          } else updated[key] = { a: value, question: q.text };
        }
        if (revising && i === 0)
          state = {
            ...s,
            history: [...history, { ver: version, items, members: selected, answers: entries }],
            version: version + 1,
          };
        state = {
          ...state,
          entries: updated,
          drafts: nextDrafts,
          generated: false,
        };
        commit(state);
        await flush();
      }
      if (mounted.current) pop(probe ? "追问已保存" : "模拟回答已保存，可继续追问或生成报告");
    } catch (cause) {
      if (mounted.current)
        fail(
          cause instanceof ApiError && cause.status === 409
            ? "提纲已变更，刷新后再试。"
            : "模拟或保存失败。已保存的回答将保留，请检查工作区保存状态后重试。",
        );
    } finally {
      running.current = false;
      if (mounted.current) {
        setBusy(false);
        setStatus("");
      }
    }
  };
  const nextGap = sq
    .map((_, i) => (i + question + 1) % sq.length)
    .find((i) => i !== question && !readAnswer(entries, expert, sq[i]!));
  const sendProbe = () => generate([expert], activeItem, false, ask.trim() || probeText);
  const one = (retry = false) => generate([expert], activeItem, retry);
  const runAll = (only?: number, replace = false) =>
    generate(only === undefined ? selected : [only], undefined, replace);
  const retryExpert = () => runAll(expert, true);
  const sameQ = () => generate(missing, activeItem);
  const progressNote =
    `${items.length} 道问题　·　${countS} / ${total} 条回答　·　${followCount} 条追问　·　` +
    (local ? "访客规则模拟" : "AI 模拟");
  const reportAction = (
    <B c="black" id="make-sim-report" off={busy || !countS} act={makeReport}>
      <FileText />
      {s.generated ? "查看模拟访谈报告" : countS === total ? "生成模拟访谈报告" : "用已有回答生成报告"}
      <ArrowRight />
    </B>
  );
  const probeEditor = (
    <>
      <div className="between wrap subheading">
        <h3>
          <MessageSquareText />
          继续追问
        </h3>
        <B
          c="text"
          id="prefill"
          off={ask.includes(probeText) || ask.trim().length + probeText.length + 1 > 2000}
          act={() => setAsk(ask.trim() ? ask.trim() + "\n" + probeText : probeText)}
        >
          {ask.trim() ? "追加建议追问" : "填入建议追问"}
        </B>
      </div>
      <div className="row wrap">
        <small>{ask.length} / 2000 · Ctrl / ⌘ + Enter 发送</small>
        {ask && (
          <B c="text" id="clear-probe" act={() => setAsk("")}>
            清空追问
          </B>
        )}
      </div>
      <div className="ask">
        <Textarea
          data-testid="probe"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void sendProbe();
            }
          }}
          aria-label="追问"
          value={ask}
          maxLength={2000}
          onChange={(e) => setAsk(e.target.value)}
          placeholder={probeText}
        />
        <B id="ask" c="purple-button" act={sendProbe}>
          <Send />
          {ask.trim() ? "模拟追问" : "发送建议追问"}
        </B>
      </div>
    </>
  );
  if (view === "sim-review" && countS) {
    return (
      <SimReview
        state={s}
        rows={present}
        active={activeItem}
        busy={busy}
        pick={(expert, position) => commit({ ...s, expert, position })}
        back={() => next("sim-run")}
        editor={probeEditor}
        heading={
          <>
            <Title note={progressNote} action={reportAction}>
              追问与核对
            </Title>
            {status && <p role="status">{status}</p>}
            {error && <p role="alert">{error}</p>}
          </>
        }
      />
    );
  }
  const expertButtons = (
    <div className="speakers">
      {selected.map((e) => (
        <B
          id={"speaker-" + e}
          pressed={expert === e}
          c={expert === e ? "chosen-speaker" : ""}
          key={e}
          act={() => selectExpert(e)}
        >
          <Portrait e={profiles[e]!} />
          <div>
            <strong>{subjects[e]}</strong>
            <small>
              {listFor(e).filter((q) => readAnswer(entries, e, q)).length} / {listFor(e).length} 题
            </small>
          </div>
        </B>
      ))}
    </div>
  );
  return (
    <>
      <main>
        <Title
          note={progressNote}
          action={
            <div className="row wrap">
              <B id="all" c="black" act={() => runAll()} off={busy || countS === total}>
                <Sparkles />
                {countS === total
                  ? "全部回答已生成"
                  : (countS ? "生成剩余回答" : "一键生成全部回答") + " · " + (total - countS) + " 条"}
              </B>
              {countS > 0 && (
                <B id="to-sim-review" c="purple-button" off={busy} act={() => next("sim-review")}>
                  <MessageSquareText /> 追问与核对
                  <ArrowRight />
                </B>
              )}
            </div>
          }
        >
          生成模拟回答
        </Title>
        {status && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
        <fieldset disabled={busy} style={{ minWidth: 0, margin: 0, padding: 0, border: "none" }}>
          <progress className="answer-progress" aria-label="模拟回答进度" max={total} value={countS} />
          {expertButtons}
          <div className="between wrap qbar">
            <div className="row wrap" data-testid="current-scope">
              <Badge c="violet">
                {shared ? <UsersRound /> : <UserRound />}
                {shared ? "共有问题" : subjects[expert] + "专属"}
              </Badge>
              <span className="muted">
                {qid(question)}　{activeItem.label}
              </span>
            </div>
            <div className="row wrap">
              {nextGap !== undefined && (
                <B c="plain" id="next-gap" act={() => Q(nextGap)}>
                  下一道未答题
                </B>
              )}
              <B
                c="plain"
                id="sim-prev"
                act={() => {
                  Q(question - 1);
                }}
                off={question === 0}
              >
                <ArrowLeft />
                上一题
              </B>
              <B
                c="plain"
                id="sim-next"
                act={() => {
                  Q(question + 1);
                }}
                off={question >= sq.length - 1}
              >
                下一题
                <ArrowRight />
              </B>
            </div>
          </div>
          <h2 className="questiontitle" data-testid="current-question">
            {activeItem.text}
          </h2>
          {answer ? (
            <>
              <div className="answer-card">
                <div className="between wrap">
                  <div className="row">
                    <Portrait e={profiles[expert]!} />
                    <strong>{subjects[expert]}</strong>
                    <Badge c="violet">模拟回答</Badge>
                  </div>
                  <B c="plain" id="retry" act={() => one(true)}>
                    <RefreshCw />
                    重新回答
                  </B>
                </div>
                <p data-testid="sim-answer">{answer.a}</p>
              </div>
              {answer.follow && (
                <div className="follow">
                  <strong>追问　{answer.probe}</strong>
                  <p data-testid="probe-answer">{answer.follow}</p>
                </div>
              )}
              {probeEditor}
            </>
          ) : (
            <div className="await">
              <Bot />
              <h2>等待{subjects[expert]}回答</h2>
              <p>从当前问题开始，或一次完成这位专家的整份提纲。</p>
              <div className="row wrap">
                <B id="one" c="purple-button" act={() => one()}>
                  <Sparkles />
                  生成本题回答
                </B>
                <B id="one-expert" c="thin" act={() => runAll(expert)}>
                  生成该专家全部回答
                </B>
              </div>
            </div>
          )}
          <div className="between wrap rowbottom">
            <B id="expert-retry" c="plain" act={retryExpert}>
              <RefreshCw />
              仅重试这位专家
            </B>
            {reportAction}
          </div>
        </fieldset>
      </main>
      <Aside>
        <fieldset disabled={busy} style={{ minWidth: 0, margin: 0, padding: 0, border: "none" }}>
          <h2>访谈问题</h2>
          <div className="run-list">
            {[true, false].map((common) => {
              const group = sq.filter((q) => (q.owner === null) === common);
              return group.length ? (
                <div key={String(common)} data-testid={common ? "run-common" : "run-personal"}>
                  <small className="g-runcap">
                    {common ? "共有问题" : subjects[expert] + "的专属问题"}　{group.length}
                  </small>
                  {group.map((q) => {
                    const i = sq.indexOf(q);
                    return (
                      <B
                        key={q.id}
                        c={"run-item " + (i === question ? "active-question" : "")}
                        id={"jump-" + i}
                        pressed={question === i}
                        tip={
                          qid(i) +
                          " " +
                          q.label +
                          " " +
                          (readAnswer(entries, expert, q) ? "已回答" : "未回答")
                        }
                        act={() => {
                          Q(i);
                        }}
                      >
                        <span>{qid(i)}</span>
                        <div>{q.label === "补充提问" ? pretty(q.text, 15) : q.label}</div>
                        {readAnswer(entries, expert, q) ? <CircleCheck /> : <CircleDashed />}
                      </B>
                    );
                  })}
                </div>
              ) : null;
            })}
          </div>
          {shared ? (
            <Section title="同题对照" Icon={Split}>
              {missing.length > 0 && selected.length > 1 && (
                <B id="same-q" c="thin wide" act={sameQ}>
                  <Sparkles />
                  补齐本题回答（{missing.length}）
                </B>
              )}
              {selected
                .filter((e) => e !== expert)
                .map((e) => {
                  const other = readAnswer(entries, e, activeItem);
                  return (
                    <B id={"compare-" + e} c="opinion" key={e} act={() => selectExpert(e)}>
                      <div>
                        <strong>{subjects[e]}</strong>
                        <p>{other ? pretty(other.a, 44) : "待生成回答"}</p>
                      </div>
                      <ChevronRight />
                    </B>
                  );
                })}
              {selected.length === 1 && (
                <B id="to-sim-people" c="text" act={() => next("sim-people")}>
                  添加其他专家
                </B>
              )}
            </Section>
          ) : (
            <Section title="专属问题" Icon={UserRound}>
              <p>仅由{subjects[expert]}回答。回答和追问将单独收录到报告中。</p>
            </Section>
          )}
          <p className="fine muted mt">每题显示最近一轮追问。模拟观点不会计入真人样本。</p>
        </fieldset>
      </Aside>
    </>
  );
}
