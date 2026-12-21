"use client";
import React, { useState, useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowRight,
  ArrowLeft,
  Plus,
  UserRound,
  ClipboardList,
  CheckCheck,
  Pencil,
  Trash2,
  Check,
  Mic,
  FileText,
  FileAudio,
  Bookmark,
  Square,
  SquareCheckBig,
  Headphones,
  UsersRound,
  ShieldCheck,
  X,
  FileCheck2,
  ChevronRight,
  Download,
} from "lucide-react";
import { Guide } from "./guide";
import { DocumentView } from "./report";
import { Recorder } from "./recorder";
import {
  blank,
  personal,
  readStudy,
  projectStudy,
  reviseStudy,
  toggleConsent,
  type Study,
  type Person,
  type Note,
  type Sound,
} from "./live-data";
import { saveAudio, readAudio } from "./audio-store";
import type { StudioProps } from "./studio-types";
import type { Clip } from "./research";
import { owned, validPlan, type Item } from "./questions";
import { fmt, qid } from "./material";

function B({
  id,
  c = "",
  click,
  off,
  label,
  selected,
  children,
}: {
  id: string;
  c?: string;
  click: () => void;
  off?: boolean;
  label?: string;
  selected?: boolean;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={"btn " + c}
      aria-label={label}
      title={label}
      aria-pressed={selected}
      aria-current={selected && id.startsWith("jump-") ? "step" : undefined}
      data-testid={id}
      disabled={off}
      onClick={click}
    >
      {children}
    </Button>
  );
}
function Title({ text, note, children }: { text: string; note: string; children?: ReactNode }) {
  return (
    <div className="title">
      <div>
        <h1>{text}</h1>
        <p>{note}</p>
      </div>
      {children}
    </div>
  );
}
function PersonDialog({
  person,
  others,
  mode,
  close,
  commit,
}: {
  person: Person;
  others: Person[];
  mode: "edit" | "add" | "remove";
  close: () => void;
  commit: (p: Person) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    if (mode === "add") d.querySelector<HTMLInputElement>('[data-testid="role"]')?.focus();
    return () => d.close();
  }, [mode]);
  const [code, C] = useState(person.code),
    [role, R] = useState(person.role),
    [focus, F] = useState(person.focus);
  const cleanCode = code.normalize("NFKC").trim();
  const sameRole = others.some((p) => p.id !== person.id && p.role === role.trim());
  const contact = /(?:\S+@\S+\.\S+|1[3-9]\d{9})/u.test([cleanCode, role, focus].join(" ").normalize("NFKC"));
  const space = /\s/.test(cleanCode);
  const remove = mode === "remove",
    dup = others.some(
      (p) => p.id !== person.id && p.code.normalize("NFKC").toLowerCase() === cleanCode.toLowerCase(),
    );
  const invalidCode = dup || space || !cleanCode || cleanCode.length > 12;
  const blocked = !remove && (invalidCode || !role.trim() || contact);
  const submit = () => {
    if (!blocked)
      commit({
        ...person,
        code: cleanCode,
        role: role.trim(),
        focus: focus.trim(),
      });
  };
  return (
    <dialog
      className="g-dialog lv-dialog"
      data-real="true"
      ref={ref}
      onCancel={close}
      aria-labelledby="lv-caption"
    >
      <div className="between">
        <h2 id="lv-caption">
          {remove ? "移除 " + person.code + "？" : mode === "add" ? "添加受访者" : "编辑受访者"}
        </h2>
        <B id="close-person" c="icon" label="关闭" click={close}>
          <X />
        </B>
      </div>
      {remove ? (
        <p>这位受访者的专属问题会一并移除。其他人的问题和记录都会保留。</p>
      ) : (
        <>
          <label>
            受访者代号
            <Input
              data-testid="pid"
              aria-invalid={invalidCode}
              aria-describedby={invalidCode ? "code-error" : undefined}
              value={code}
              maxLength={12}
              onChange={(e) => C(e.target.value)}
              placeholder="如 P01，避免填写真实姓名"
            />
          </label>
          {invalidCode && (
            <small id="code-error" role="alert">
              {dup
                ? "代号已被使用，请换一个代号。"
                : space
                  ? "代号中间不能含空格。"
                  : cleanCode.length > 12
                    ? "代号最多 12 个字符。"
                    : "请填写代号。"}
            </small>
          )}
          <label>
            身份或角色 <small className="namecount">{role.length} / 24</small>
            <Input
              aria-describedby={!role.trim() ? "role-help" : undefined}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              data-testid="role"
              value={role}
              maxLength={24}
              onChange={(e) => R(e.target.value)}
              placeholder="如采购负责人"
              aria-required="true"
            />
          </label>
          {!role.trim() && (
            <small id="role-help" data-testid="role-help">
              请填写身份或角色，用于区分受访者和拟定专属问题。
            </small>
          )}
          <label>
            想深入了解的经历（选填）
            <small className="namecount" data-testid="focus-count">
              {focus.length} / 86
            </small>
            <Textarea
              data-testid="focus"
              value={focus}
              maxLength={86}
              onChange={(e) => F(e.target.value)}
              placeholder="如上次与外部供应商核对档期的过程"
            />
          </label>
          {sameRole && !focus.trim() && <small role="status">已有相同角色，建议填入不同的经历来区分。</small>}
          {contact && (
            <small role="alert" className="error">
              请移除联系方式，用代号和经历描述受访者。
            </small>
          )}
          <small>
            {mode === "add"
              ? "自动沿用共有题，并按本人的经历拟定两道专属题。"
              : "已有问题会保留，可在提纲中逐题调整。"}
          </small>
        </>
      )}
      <div className="row lv-end">
        <B id="cancel-person" c="thin" click={close}>
          取消
        </B>
        <B id="save-person" c="black" off={blocked} click={submit}>
          {remove ? "确认移除" : mode === "add" ? "添加受访者" : "保存修改"}
        </B>
      </div>
    </dialog>
  );
}

export function LiveStudio(props: StudioProps) {
  return <LoadStudy key={JSON.stringify([props.scopeKey, props.interviewId])} {...props} />;
}
function LoadStudy(props: StudioProps) {
  const [initial] = useState(() => readStudy(props.data));
  if (!initial)
    return (
      <main className="lv-main">
        <Title text="无法打开访谈" note="访谈数据格式异常，已停止写入以保护原始资料。">
          <B id="back-history" c="thin" click={() => props.next("history")}>
            返回历史访谈
          </B>
        </Title>
      </main>
    );
  return <LiveWorkspace {...props} initial={initial} />;
}

function LiveWorkspace({
  flush,
  interviewId,
  scopeKey,
  data,
  view,
  busy,
  setBusy,
  pop,
  next,
  save,
  initial,
}: StudioProps & { initial: Study }) {
  const [column, setColumn] = useState("");
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [showText, setShowText] = useState(false);
  const [canStamp, canMark] = useState(false);
  const [needle, query] = useState(""),
    [status, filter] = useState("");
  const [db, render] = useState(initial);
  const current = useRef(initial);
  function set(updated: Study) {
    current.current = updated;
    render(updated);
    save(updated, projectStudy(updated).summary);
  }
  const [dialog, edit] = useState<{
    mode: "add" | "edit" | "remove";
    person: Person;
  } | null>(null);
  const { members, items, locked, generated, who, past } = db,
    version = past.length + 1;
  const empty = !members.length;
  const person =
    members.find((x) => x.id === who) ??
    members[0] ??
    ({
      id: 0,
      code: "P01",
      role: "",
      focus: "",
      rows: {},
      consent: false,
    } as Person);
  const roster = members.map((x) => x.id);
  const group = members.length > 1,
    common = owned(items, null).length;
  const names = new Map(members.map((p) => [p.id, p]));
  const lastId = past.reduce((n, s) => Math.max(n, ...s.members), Math.max(-1, ...roster));
  const profiles = Array.from({ length: lastId + 1 }, (_, i) => {
    const p = names.get(i);
    return {
      id: "participant-" + i,
      name: p?.code || "已移除的受访者",
      role: p?.role || "",
      category: p?.focus || "",
    };
  });
  const {
    answers,
    stats,
    clips,
    covered,
    canGenerate,
    summary: { total, recordings: files },
  } = projectStudy(db);
  const complete = stats.filter((x) => x.complete).length;
  const run = view === "real-run";
  const audio = useRef<HTMLDivElement>(null),
    ideaInput = useRef<HTMLTextAreaElement>(null),
    seconds = useRef(0),
    seek = useRef<number | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const temporary = useRef(new Map<string, Blob>());
  const localUrls = useRef(new Map<string, string>());
  const mounted = useRef(false);
  const saved = person.file;
  const playerUrl = saved && person.consent ? urls[saved.id] : undefined;
  function showFile(id: string, blob: Blob) {
    if (!mounted.current || localUrls.current.has(id)) return;
    if (!current.current.members.some((p) => p.consent && p.file?.id === id)) return;
    const url = URL.createObjectURL(blob);
    localUrls.current.set(id, url);
    setUrls((previous) => ({ ...previous, [id]: url }));
  }
  // Local recordings can be missing on another device or after browser cleanup.
  // A missing blob never clears the participant's notes.
  useEffect(() => {
    mounted.current = true;
    let active = true;
    const local = localUrls.current;
    for (const p of initial.members) {
      const file = p.file;
      if (!file || !p.consent) continue;
      void readAudio(scopeKey, interviewId, p.id, file.id)
        .then((blob) => {
          if (active && blob) showFile(file.id, blob);
        })
        .catch(() => {
          /* The player displays a device-specific fallback. */
        });
    }
    return () => {
      mounted.current = false;
      active = false;
      local.forEach((url) => URL.revokeObjectURL(url));
      local.clear();
    };
  }, [initial, scopeKey, interviewId]);
  useEffect(() => {
    const a = audio.current?.querySelector("audio");
    if (!a || !run || !playerUrl) return;
    const t = seek.current;
    if (t !== null) {
      seek.current = null;
      a.currentTime = t;
      void a.play().catch(() => pop("请点击播放器回放本段录音。"));
    }
    return () => a.pause();
  }, [run, person.id, playerUrl, pop]);
  function update(id: number, delta: Partial<Person>, invalidate = true) {
    const old = current.current;
    set({
      ...old,
      generated: old.generated && !invalidate,
      members: old.members.map((m) => (m.id === id ? { ...m, ...delta } : m)),
    });
  }
  async function recorded(file: Sound, blob: Blob) {
    try {
      await saveAudio(scopeKey, interviewId, person.id, file.id, blob);
    } catch {
      if (!mounted.current) return;
      temporary.current.set(file.id, blob);
      pop("浏览器无法持久保存录音。离开页面前请立即下载备份。");
    }
    if (!mounted.current) return;
    update(person.id, { file }, false);
    showFile(file.id, blob);
  }
  function choose(id: number) {
    if (current.current.who !== id) set({ ...current.current, who: id });
  }
  function pick(p: Person, dest?: string) {
    if (busy) {
      pop("先结束当前录音，再切换受访者。");
      return;
    }
    choose(p.id);
    seconds.current = 0;
    if (dest) next(dest);
  }
  function apply(p: Person) {
    query("");
    filter("");
    if (dialog?.mode === "remove") {
      const rest = members.filter((x) => x.id !== p.id);
      const nextStudy = reviseStudy(
        db,
        items.filter((q) => q.owner !== p.id),
        rest,
      );
      set({
        ...nextStudy,
        who: person.id === p.id ? (rest[0]?.id ?? 0) : person.id,
      });
    } else if (dialog?.mode === "add") {
      const updated = reviseStudy(db, [...items, ...personal(p)], [...members, p]);
      set({ ...updated, who: p.id });
    } else update(p.id, p);
    edit(null);
  }
  const reviewReport = () => {
    if (!canGenerate) return;
    if (!group) set({ ...db, generated: true });
    next("real-report");
  };
  const savedCount = stats.reduce((n, s) => n + s.got, 0);
  if (empty)
    return (
      <>
        <main className="lv-main">
          <Title text="受访者名单" note="先添加受访者，再为他们拟定共有问题和专属问题。" />
          <div className="lv-brief">
            <strong>访谈主题</strong>
            <span>{data.brief}</span>
          </div>
          <div className="lv-first">
            <span className="lv-avatar">
              <UsersRound />
            </span>
            <h2>添加第一位受访者</h2>
            <p>用代号区分每个人的提纲、录音与回答。</p>
            <B id="add-person" c="black" click={() => edit({ mode: "add", person: { ...person, role: "" } })}>
              <Plus />
              添加受访者
            </B>
          </div>
          {dialog && <PersonDialog {...dialog} others={[]} close={() => edit(null)} commit={apply} />}
        </main>
        <aside className="lv-aside" data-testid="context">
          <h2>真人访谈</h2>
          <section className="section">
            <h3>
              <ClipboardList />
              同题对照
            </h3>
            <p>所有人回答共有问题。针对个人经历的提问，仅显示在相应受访者的提纲中。</p>
          </section>
          <section className="section">
            <h3>
              <Mic />
              分别录音
            </h3>
            <p>每人单独授权、录音和校对。录音仅保存在录制时使用的浏览器，请下载备份。</p>
          </section>
          <section className="section">
            <h3>
              <FileText />
              综合报告
            </h3>
            <p>按题比较已校对的回答，保留个人发现与原话出处。</p>
          </section>
        </aside>
      </>
    );
  const summary = (
    <aside className="lv-aside" data-testid="context">
      <h2>项目进度</h2>
      <div className="lv-count">
        <strong>
          {complete} <span>/ {members.length}</span>
        </strong>{" "}
        位已完成校对
      </div>
      <div className="lv-progress">
        {stats.map((s) => (
          <span key={s.p.id}>
            <i
              style={{
                width: (s.total ? (s.confirmed / s.total) * 100 : 0) + "%",
              }}
            />
          </span>
        ))}
      </div>
      <div className="lv-metric">
        <span>
          <ClipboardList />
          共有问题
        </span>
        <strong>{common} 道</strong>
      </div>
      <div className="lv-metric">
        <span>
          <UserRound />
          专属问题
        </span>
        <strong>{items.length - common} 道</strong>
      </div>
      <div className="lv-metric">
        <span>
          <FileAudio />
          独立录音
        </span>
        <strong>{files} 份</strong>
      </div>
      <div className="lv-metric">
        <span>
          <CheckCheck />
          已校对回答
        </span>
        <strong>
          {clips.length} / {total} 条
        </strong>
      </div>
      <section className="section">
        <h3>
          <FileText />
          综合访谈报告
        </h3>
        <p>按共有问题横向比较，保留每个人的专属发现。点击引文可回到对应的回答和录音。</p>
        {canGenerate && view !== "real-report" && (
          <B c="black wide" id="from-roster" click={reviewReport}>
            {generated ? "查看综合报告" : "汇总已校对回答"}
            <ArrowRight />
          </B>
        )}
      </section>
      <div className="info yes">
        <strong>
          <ShieldCheck />
          录音与授权
        </strong>
        <p>请分别取得每位受访者的同意。录音仅保存在录制时使用的浏览器，请下载备份。</p>
      </div>
    </aside>
  );
  const visible = stats.filter(
    ({ p, complete, got }) =>
      [p.code, p.role, p.focus].join(" ").toLowerCase().includes(needle.trim().toLowerCase()) &&
      (!status ||
        (status === "unapproved"
          ? !p.consent
          : status === "recorded"
            ? !!p.file
            : status === "ready"
              ? complete
              : status === "review"
                ? got && !complete
                : !complete)),
  );
  const cards = (check = false) => (
    <div className="lv-roster">
      {(check ? stats : visible).map(({ p, qs, got, confirmed, total: n, complete: signed }) => {
        const hasMaterial =
          !!p.file ||
          !!p.consent ||
          !!got ||
          Object.values(p.rows).some((n) => n.time || n.idea.trim() || n.prior);
        return (
          <article data-testid={"person-" + p.id} key={p.id} className="lv-card">
            <div className="between wrap">
              <div className="row">
                <span className="lv-avatar">
                  <UserRound />
                </span>
                <div>
                  <h3>
                    {p.code}
                    <span>{p.role}</span>
                  </h3>
                  <p>{p.focus || "访谈重点待补充"}</p>
                </div>
              </div>
              <span className={"badge " + (signed || (check && confirmed) ? "yes" : "")}>
                {check
                  ? confirmed
                    ? "纳入 " + confirmed + " 条"
                    : !p.consent
                      ? "未授权"
                      : !got
                        ? "未记录"
                        : "待校对"
                  : signed
                    ? "已校对"
                    : got || p.file
                      ? "待校对"
                      : p.consent
                        ? "已授权"
                        : "待访谈"}
              </span>
            </div>
            <div className="lv-foot">
              <div className="row wrap">
                <small>
                  <ClipboardList />
                  {common} 共有 · {qs.length - common} 专属
                </small>
                <small>
                  {p.file && !p.consent ? (
                    "已撤回授权"
                  ) : p.file ? (
                    urls[p.file.id] ? (
                      <a href={urls[p.file.id]} download={p.file.name} data-testid={"download-" + p.id}>
                        <Download />
                        {fmt(p.file.duration)}
                      </a>
                    ) : (
                      <span>录音仅在原设备可用</span>
                    )
                  ) : (
                    <>
                      <Mic />
                      未录音
                    </>
                  )}
                </small>
                <small>
                  <CheckCheck />
                  {confirmed}/{n} 已校对
                </small>
              </div>
              <div className="row">
                {!check && (
                  <>
                    <B
                      id={"edit-person-" + p.id}
                      c="icon plain"
                      label={"编辑 " + p.code}
                      click={() => edit({ person: p, mode: "edit" })}
                    >
                      <Pencil />
                    </B>
                    {group && !hasMaterial && (
                      <B
                        id={"remove-person-" + p.id}
                        c="icon plain"
                        label={"移除 " + p.code}
                        click={() => edit({ person: p, mode: "remove" })}
                      >
                        <Trash2 />
                      </B>
                    )}
                  </>
                )}
                {!check && locked && (
                  <B
                    id={"outline-" + p.id}
                    c="plain"
                    label={"查看 " + p.code + " 的提纲"}
                    click={() => pick(p, "real-guide")}
                  >
                    <ClipboardList />
                    提纲
                  </B>
                )}
                <B
                  id={"visit-" + p.id}
                  c="text"
                  click={() =>
                    pick(p, !locked ? "real-guide" : check || got || p.file ? "real-review" : "real-run")
                  }
                >
                  {!locked ? "编辑提纲" : check || got || p.file ? "查看回答" : "开始访谈"}
                  <ChevronRight />
                </B>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
  if (view === "real-people") {
    const add = () => {
      const id = lastId + 1;
      if (id > 8191) {
        pop("受访者已达本场上限，请另建访谈。");
        return;
      }
      let i = 1,
        code = "";
      do {
        code = "P" + String(i++).padStart(2, "0");
      } while (members.some((m) => m.code.toLowerCase() === code.toLowerCase()));
      edit({
        mode: "add",
        person: { id, code, role: "", focus: "", rows: {}, consent: false },
      });
    };
    return (
      <>
        <main className="lv-main">
          <Title
            text="受访者名单"
            note={
              members.length +
              " 位受访者　/　" +
              total +
              " 条预计回答　/　" +
              files +
              " 份录音　/　可独立录音"
            }
          >
            <B c="black" id="gen-real" click={() => next("real-guide")}>
              {locked ? "查看访谈提纲" : "生成访谈问题"}
              <ArrowRight />
            </B>
          </Title>
          <div className="lv-brief">
            <strong>访谈主题</strong>
            <span>{data.brief}</span>
          </div>
          <div className="between wrap lv-bar">
            <h2>
              本次访谈<small>{members.length} 位</small>
            </h2>
            <div className="row wrap">
              <B id="add-person" c="thin" click={add}>
                <Plus />
                添加受访者
              </B>
            </div>
          </div>
          <div className="row wrap member-filter">
            <Input
              type="search"
              aria-label="查找受访者"
              placeholder="查找代号、角色或经历"
              data-testid="roster-query"
              value={needle}
              onChange={(e) => query(e.target.value)}
            />
            <select
              className="v8select"
              data-testid="roster-status"
              aria-label="受访者进度"
              value={status}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">全部进度</option>
              <option value="todo">未完成</option>
              <option value="unapproved">待授权</option>
              <option value="recorded">有录音</option>
              <option value="review">回答待校对</option>
              <option value="ready">已完成</option>
            </select>
            <small data-testid="people-count" role="status">
              {visible.length} / {members.length} 位
            </small>
            {(needle || status) && (
              <B
                id="clear-roster"
                c="text"
                click={() => {
                  filter("");
                  query("");
                }}
              >
                重置
              </B>
            )}
          </div>
          {!visible.length && <p className="lv-brief">没有符合条件的受访者，请调整关键词或进度。</p>}
          {cards()}
          {dialog && <PersonDialog {...dialog} others={members} close={() => edit(null)} commit={apply} />}
        </main>
        {summary}
      </>
    );
  }
  if (view === "real-guide")
    return (
      <Guide
        real
        items={items}
        members={roster}
        profiles={profiles}
        expert={person.id}
        select={choose}
        version={version}
        history={past}
        locked={locked}
        answers={answers}
        confirm={() => {
          if (!validPlan(items, roster)) return;
          set({ ...db, locked: true });
          next("real-run");
        }}
        save={(bank, focus = person.id) => {
          set({ ...reviseStudy(db, bank), who: focus });
          pop("提纲已更新，未修改的问题保留原回答。");
        }}
        brief={data.brief}
      />
    );
  if (!locked)
    return (
      <>
        <main className="lv-main">
          <Title text="确认访谈提纲" note={"当前提纲 v" + version + "，确认后可按人录音和校对。"}>
            <B c="black" id="to-guide" click={() => next("real-guide")}>
              查看提纲
              <ArrowRight />
            </B>
          </Title>
          {cards()}
        </main>
        {summary}
      </>
    );
  if (view === "real-report" || view === "real-matrix") {
    const evidenceView = view === "real-matrix";
    const byAnswer = new Map(clips.map((c) => [JSON.stringify([c.person, c.questionId]), c]));
    const verified = (p: Person, q: Item) => byAnswer.has(JSON.stringify([p.code, q.id]));
    const citation = (p: Person, q: Item) => {
      const clip = byAnswer.get(JSON.stringify([p.code, q.id]));
      return (
        clip && (
          <blockquote className="matrix-quote">
            {clip.txt}
            {clip.time && <small>{clip.time}</small>}
          </blockquote>
        )
      );
    };
    const shared = owned(items, null),
      selectedPrivate = clips.filter((x) => x.scope === "personal").length;
    const comparable = shared.filter((q) => clips.filter((c) => c.questionId === q.id).length >= 2).length;
    const available = stats.filter((s) => s.p.consent);
    const missing = available.flatMap((s) =>
      s.qs.filter((q) => !verified(s.p, q)).map((q) => ({ p: s.p, q })),
    );
    const locate = (p: Person, q: Item) => {
      update(p.id, { question: q.id }, false);
      pick(p, "real-review");
    };
    const focusPerson = members.find((m) => String(m.id) === column);
    const columns = focusPerson ? [focusPerson] : members;
    const firstGap = missing.find(({ p }) => !focusPerson || focusPerson.id === p.id);
    const counts = shared.map((q) => available.filter(({ p }) => verified(p, q)).length);
    const completeCount = available.length ? counts.filter((n) => n === available.length).length : 0;
    const shown = shared
      .map((q, i) => ({ q, i }))
      .filter(({ q }) => !onlyGaps || columns.some((p) => p.consent && !verified(p, q)));
    const matrix = (group || evidenceView) && (
      <section className="coverage-block">
        <div className="between wrap">
          <h2>{evidenceView ? "共有题对照" : "回答覆盖"}</h2>
          {firstGap && (
            <B id="resolve-gap" c="text" click={() => locate(firstGap.p, firstGap.q)}>
              补齐首个缺口
              <ArrowRight />
            </B>
          )}
        </div>
        <div className="row wrap coverage-meta">
          <strong data-testid="comparable">
            可对照共有题 {comparable} / {common}
          </strong>
          {common > 0 && (
            <>
              <span>全员已校对 {completeCount} 道</span>
              <span>暂不可对照 {common - comparable} 道</span>
            </>
          )}
          <strong data-testid="individual-num">
            纳入专属题 {selectedPrivate} / {items.length - common}
          </strong>
        </div>
        {(shared.length > 0 || evidenceView) && (
          <div className="row wrap coverage-tools">
            <select
              className="v8select"
              aria-label="查看受访者"
              value={focusPerson ? column : ""}
              onChange={(e) => setColumn(e.target.value)}
            >
              <option value="">全部受访者</option>
              {members.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.role}
                </option>
              ))}
            </select>
            <B
              id="gaps-only"
              c={onlyGaps ? "soft" : "thin"}
              selected={onlyGaps}
              click={() => setOnlyGaps(!onlyGaps)}
            >
              只看缺口
            </B>
            {!evidenceView && (
              <B id="questions-text" c="text" click={() => setShowText(!showText)}>
                {showText ? "收起原题" : "展开原题"}
              </B>
            )}
            {common > 0 && (
              <small role="status">
                显示 {shown.length} / {common} 道
              </small>
            )}
          </div>
        )}
        {shared.length > 0 ? (
          <div className="coverage-scroll">
            <table className="coverage-grid" aria-label="共有问题回答覆盖">
              <thead>
                <tr>
                  <th scope="col">共有问题</th>
                  <th scope="col">已校对 / 已授权</th>
                  {columns.map((p) => (
                    <th scope="col" key={p.id}>
                      {p.code}
                      <small>{p.role}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!shown.length && (
                  <tr>
                    <td colSpan={columns.length + 2}>
                      {focusPerson && !focusPerson.consent
                        ? "该受访者尚未授权。"
                        : "当前范围内没有待补齐的共有题。"}
                    </td>
                  </tr>
                )}
                {shown.map(({ q, i }) => (
                  <tr key={q.id}>
                    <th scope="row" title={q.text}>
                      {qid(i)}　{q.label}
                      {(evidenceView || showText) && <small>{q.text}</small>}
                    </th>
                    <td>
                      {counts[i]} / {available.length}
                    </td>
                    {columns.map((p) => {
                      const r = p.rows[q.id],
                        state = !p.consent
                          ? "未授权"
                          : verified(p, q)
                            ? "已校对"
                            : r?.text.trim()
                              ? "待核对"
                              : "未答";
                      return (
                        <td data-cell="" key={p.id}>
                          {evidenceView && citation(p, q)}
                          <B
                            c={state === "已校对" ? "soft" : "plain"}
                            off={!p.consent}
                            id={"cov-" + p.id + "-" + i}
                            label={p.code + " · " + q.text + " · " + state}
                            click={() => locate(p, q)}
                          >
                            {state}
                          </B>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>本项目仅有专属题，将按人整理发现。</p>
        )}
        <p className="fine muted">
          点击状态核对原题。全员统计只计已授权者，不随筛选变化。至少两人已校对的共有题可进行对照。
        </p>
        <div className="row wrap coverage-meta">
          <span data-testid="unlicensed">未授权 {members.length - available.length} 位</span>
          <span data-testid="pending-total">
            授权内待校对 {available.reduce((n, s) => n + s.got - s.confirmed, 0)} 条
          </span>
          <span data-testid="unanswered">
            授权内未答 {available.reduce((n, s) => n + s.total - s.got, 0)} 条
          </span>
        </div>
      </section>
    );
    if (evidenceView)
      return (
        <>
          <main className="lv-main lv-matrix" data-testid="project-matrix">
            <Title
              text="项目证据矩阵"
              note={covered + " 位受访者 · " + clips.length + " 条已授权且已校对的回答"}
            >
              <B id="matrix-report" c="black" click={() => next("real-report")}>
                <FileText />
                {generated ? "查看项目综合报告" : "查看报告范围"}
              </B>
            </Title>
            {matrix}
            <h2>个人专属题</h2>
            <p className="fine muted">按受访者分别查看。专属题不参与同题对照。</p>
            {items.length === common && <p>本次提纲没有个人专属题。</p>}
            {columns.map((p) => {
              const questions = owned(items, p.id).filter((q) => !onlyGaps || (p.consent && !verified(p, q)));
              if (!questions.length) return null;
              return (
                <section className="matrix-person" key={p.id}>
                  <h3>
                    {p.code} · {p.role}
                  </h3>
                  {questions.map((q) => (
                    <div key={q.id}>
                      <div className="between wrap">
                        <strong>{q.text}</strong>
                        <B
                          id={"matrix-person-" + p.id + "-" + q.id}
                          off={!p.consent}
                          c="text"
                          click={() => locate(p, q)}
                        >
                          {!p.consent
                            ? "未授权"
                            : verified(p, q)
                              ? "回看原话"
                              : p.rows[q.id]?.text.trim()
                                ? "待校对"
                                : "未答"}
                          <ChevronRight />
                        </B>
                      </div>
                      {citation(p, q)}
                    </div>
                  ))}
                </section>
              );
            })}
          </main>
          {summary}
        </>
      );
    if (!generated || !canGenerate)
      return (
        <>
          <main className="lv-main">
            <Title
              text={group ? "生成综合访谈报告" : "生成访谈报告"}
              note={covered + " / " + members.length + " 位有已校对回答　/　纳入 " + clips.length + " 条回答"}
            >
              <B id="compile" c="black" off={!canGenerate} click={() => set({ ...db, generated: true })}>
                <FileText />
                {group
                  ? covered < members.length
                    ? "按 " + covered + " 位生成综合报告"
                    : "生成综合报告"
                  : "生成访谈报告"}
              </B>
            </Title>
            <div className="lv-brief" data-testid="coverage">
              <strong>纳入范围</strong>
              <span>
                {!canGenerate
                  ? group
                    ? "请先校对至少两位受访者的回答，再做跨人对照。"
                    : "请先校对至少一条回答。"
                  : total === clips.length
                    ? "所有回答均已校对。"
                    : "还有 " + (total - clips.length) + " 条未回答或未校对，本次不会纳入。"}
                仅使用已获授权并校对的回答。
              </span>
            </div>
            {matrix}
            {cards(true)}
          </main>
          {summary}
        </>
      );
    const origin = (c: Clip) => {
      const m = members.find((m) => m.code === c.person);
      if (m) {
        update(m.id, { question: c.questionId }, false);
        pick(m, "real-review");
      }
    };
    return (
      <DocumentView
        studio={{ interviewId, data, save, flush, setBusy, pop }}
        kind={group ? "group" : "single"}
        name={data.title}
        brief={data.brief}
        version={version}
        view={view}
        goStep={next}
        clips={clips}
        original={origin}
        plannedPeople={members.length}
        plannedAnswers={total}
      />
    );
  }
  const s = stats.find((x) => x.p.id === person.id)!,
    qs = s.qs;
  const i = Math.max(
      0,
      qs.findIndex((q) => q.id === person.question),
    ),
    q = qs[i]!,
    note = person.rows[q.id] ?? blank;
  const jump = (j: number) => update(person.id, { question: qs[j]!.id }, false);
  const write = (changes: Partial<Note>) => {
    const r = { ...note, confirmed: false, ...changes };
    if (changes.text !== undefined && changes.text.trim() !== note.text.trim()) {
      r.prior = note.idea || note.prior;
      r.idea = "";
      r.changed = note.confirmed || note.changed;
    }
    if (changes.confirmed) {
      r.changed = false;
      r.prior = undefined;
    }
    if (changes.idea !== undefined) r.prior = undefined;

    update(person.id, { rows: { ...person.rows, [q.id]: r } });
  };
  const authorize = () => {
    if (busy) return;
    set(toggleConsent(db, person));
    if (!saved) return;
    if (person.consent) {
      // Revoke the URL itself, including any copy of the link outside the player.
      const url = localUrls.current.get(saved.id);
      if (url) URL.revokeObjectURL(url);
      localUrls.current.delete(saved.id);
      setUrls((previous) => {
        const nextUrls = { ...previous };
        delete nextUrls[saved.id];
        return nextUrls;
      });
      return;
    }
    const blob = temporary.current.get(saved.id);
    if (blob) showFile(saved.id, blob);
    else
      void readAudio(scopeKey, interviewId, person.id, saved.id)
        .then((recording) => {
          if (recording) showFile(saved.id, recording);
        })
        .catch(() => pop("无法读取本地录音，请检查浏览器存储设置。"));
  };
  const repeated = new Map<string, number[]>();
  qs.forEach((item, index) => {
    const text = person.rows[item.id]?.text.trim();
    if (text) repeated.set(text, [...(repeated.get(text) ?? []), index]);
  });
  const duplicate = repeated.get(note.text.trim())?.find((index) => index !== i);
  const needsCheck = qs.findIndex((item) => {
    const r = person.rows[item.id];
    return r && !r.confirmed && (repeated.get(r.text.trim())?.length ?? 0) > 1;
  });
  const unstarted = stats.find((x) => x.p.id !== person.id && !x.got);
  const all = () => {
    update(person.id, {
      rows: Object.fromEntries(
        Object.entries(person.rows).map(([key, n]) => [
          key,
          {
            ...n,
            changed: false,
            prior: undefined,
            confirmed: !!n.text.trim(),
          },
        ]),
      ),
    });
    pop("已校对 " + person.code + " 的 " + s.got + " 条回答。");
  };
  const skipTo = (empty: boolean, direction = 1) => {
    for (let step = 1; step <= qs.length; step++) {
      const index = (i + direction * step + qs.length) % qs.length,
        r = person.rows[qs[index]!.id];
      if (empty ? !r?.text.trim() : r?.text.trim() && !r.confirmed) {
        jump(index);
        return;
      }
    }
  };
  const startReplay = () => {
    const [m, t] = (note.time || "00:00").split(":").map(Number);
    const time = 60 * (m ?? 0) + (t ?? 0);
    const player = audio.current?.querySelector("audio");
    if (run && player) {
      player.currentTime = time;
      void player.play().catch(() => pop("请点击播放器回放本段录音。"));
      return;
    }
    seek.current = time;
    next("real-run");
  };
  const tabs = (
    <>
      <label className="lv-mobile">
        受访者
        <select
          data-testid="mobile-person"
          className="v8select"
          disabled={busy}
          value={person.id}
          onChange={(e) => pick(members.find((m) => m.id === Number(e.target.value))!)}
        >
          {stats.map((x) => (
            <option key={x.p.id} value={x.p.id}>
              {x.p.code} · {x.p.role}　{run ? (x.p.file ? "已录音" : "已记录") : "已校对"}{" "}
              {run ? x.got : x.confirmed}/{x.total}
            </option>
          ))}
        </select>
      </label>
      <div className="lv-tabs" data-testid="person-tabs">
        {stats.map(({ p, confirmed, total: n, got }) => (
          <B
            key={p.id}
            id={"switch-" + p.id}
            c="lv-tab"
            off={busy && person.id !== p.id}
            selected={person.id === p.id}
            click={() => pick(p)}
          >
            <span className="lv-avatar">
              <UserRound />
            </span>
            <span>
              <strong>
                {p.code}　{p.role}
              </strong>
              <small>
                {run ? (busy && p.id === person.id ? "录音未结束" : p.file ? "已录音" : "未录音") : "已校对"}{" "}
                · {run ? got : confirmed}/{n} 题
              </small>
            </span>
            {person.id === p.id && <Check />}
          </B>
        ))}
      </div>
    </>
  );
  const sidebar = (
    <aside className="lv-aside" data-testid="context">
      <div className="between">
        <h2>{run ? "主持提纲" : "回答校对"}</h2>
        <span className="badge yes">{person.code}</span>
      </div>
      <p className="lv-job">
        {person.role}
        {person.focus ? " · " + person.focus : ""}
      </p>
      {[null, person.id].map((owner) => {
        const groupQs = owned(items, owner);
        if (!groupQs.length) return null;
        return (
          <section key={owner ?? "shared"} className="lv-jump">
            <h3>
              {owner === null ? "共有问题" : person.code + " 专属问题"}
              <small>{groupQs.length} 道</small>
            </h3>
            {groupQs.map((k) => {
              const j = qs.indexOf(k),
                r = person.rows[k.id];
              return (
                <B
                  id={"jump-" + j}
                  c="lv-q"
                  label={
                    qid(j) +
                    " " +
                    k.label +
                    " · " +
                    (r?.confirmed ? "已校对" : r?.text.trim() ? "待校对" : "未答")
                  }
                  key={k.id}
                  click={() => jump(j)}
                  selected={j === i}
                >
                  <small>{qid(j)}</small>
                  <span>{k.label}</span>
                  {r?.confirmed ? <CheckCheck /> : r?.text.trim() ? <Check /> : <ChevronRight />}
                </B>
              );
            })}
          </section>
        );
      })}
      <div className="info yes">
        <strong>
          {run ? (
            <>
              <Mic />
              独立录音
            </>
          ) : (
            <>
              <FileCheck2 />
              报告进度
            </>
          )}
        </strong>
        <p>
          {run
            ? "每人一份录音，切换问题时录音继续。结束录音后可以换人。请在当前浏览器下载备份。"
            : covered +
              " / " +
              members.length +
              " 位有已校对回答，共 " +
              clips.length +
              " 条。" +
              (group && covered < 2 ? "至少需要两位受访者才能生成综合报告。" : "未校对的回答不会纳入报告。")}
        </p>
      </div>
      {group && (
        <B id="review-progress" c="thin wide" off={busy} click={() => next("real-report")}>
          <FileText />
          查看汇总进度
        </B>
      )}
    </aside>
  );
  const consent = (
    <B c="agreement" id="consent" off={busy} selected={person.consent} click={authorize}>
      {person.consent ? <SquareCheckBig /> : <Square />}
      {person.code} 已同意本次录音与匿名分析
    </B>
  );
  const prompt = (
    <div className="lv-prompt">
      <label className="lv-mobile">
        跳转问题
        <select className="v8select" data-testid="mobile-q" value={i} onChange={(e) => jump(+e.target.value)}>
          {qs.map((it, j) => (
            <option key={it.id} value={j}>
              {qid(j)} · {it.owner === null ? "共有" : "专属"} · {it.label}
            </option>
          ))}
        </select>
      </label>
      <div className="row lv-prompt-label">
        <span className="rq">
          {qid(i)} / {qs.length}
        </span>
        <strong>{q.label}</strong>
        <small>{q.owner === null ? "共有问题" : person.code + " 专属问题"}</small>
      </div>
      <h2 data-testid="current-q">{q.text}</h2>
    </div>
  );
  const notes = (
    <div
      className="lv-notes"
      key={person.id + "-" + q.id}
      onKeyDown={(event) => {
        if (
          !run &&
          person.consent &&
          note.text.trim() &&
          !note.confirmed &&
          !event.nativeEvent.isComposing &&
          event.key === "Enter" &&
          (event.ctrlKey || event.metaKey)
        ) {
          event.preventDefault();
          write({ confirmed: true });
        }
      }}
    >
      <div className="between wrap">
        <h3>
          受访者回答
          {note.confirmed && (
            <span className="badge yes">
              <CheckCheck />
              已校对
            </span>
          )}
        </h3>
        <small data-testid="chars">{Array.from(note.text.trim()).length} 字</small>
        {run && note.time && person.consent && (
          <>
            {playerUrl && (
              <B id="mark-play" c="text" click={startReplay}>
                从标记播放
              </B>
            )}
            <B id="mark-clear" c="text" click={() => write({ time: "" })}>
              清除标记
            </B>
          </>
        )}
        {run ? (
          <B
            c="text"
            id={"stamp-" + i}
            off={!person.consent || (!canStamp && !playerUrl)}
            click={() =>
              write({
                time: fmt(saved ? audio.current?.querySelector("audio")?.currentTime || 0 : seconds.current),
              })
            }
          >
            <Bookmark />
            {note.time ? "已标记 " + note.time : "标记时间"}
          </B>
        ) : (
          playerUrl && (
            <B id="replay" c="text" click={startReplay}>
              <Headphones />
              回放录音 {note.time || "00:00"}
            </B>
          )
        )}
      </div>
      <Textarea
        aria-label="受访者回答"
        data-testid={"answer-" + i}
        value={note.text}
        onChange={(e) => write({ text: e.target.value })}
        placeholder="记录受访者原话，或粘贴对应的转录文字。"
      />
      <div className="row wrap lv-edit-alert">
        {duplicate !== undefined && <small role="status">与 {qid(duplicate)} 的原话相同，请逐题核实。</small>}
        {note.text !== note.text.trim() && (
          <B id="trim-answer" c="text" click={() => write({ text: note.text.trim(), idea: note.idea })}>
            去除首尾空白
          </B>
        )}
        {note.changed && <small role="status">原话已修改，请重新确认。</small>}
        {note.prior && (
          <B id="restore-idea" c="text" click={() => write({ idea: note.prior })}>
            恢复修改前的解读
          </B>
        )}
        {!note.time && !run && (
          <small>
            {saved ? "未设时间点，可返回录音页在播放器当前位置标记。" : "暂无录音时间点，回答将以文字引用。"}
          </small>
        )}
      </div>
      <div className="between wrap">
        <h3>研究员解读</h3>
        <div className="row wrap">
          {!run && !note.idea.includes("待核实") && (
            <B
              c="text"
              id="mark-check"
              click={() => {
                write({
                  idea: (note.idea ? note.idea + "\n" : "") + "待核实 · ",
                });
                ideaInput.current?.focus();
              }}
            >
              标注待核实
            </B>
          )}
          <small>解读 {Array.from(note.idea.trim()).length} 字 · 与原话分开保存</small>
        </div>
      </div>
      <Textarea
        ref={ideaInput}
        aria-label="研究员解读"
        data-testid={"idea-" + i}
        value={note.idea}
        onChange={(e) => write({ idea: e.target.value })}
        placeholder="记录背景、判断依据和需要验证的疑点。"
      />
    </div>
  );
  const following = members[(members.indexOf(person) + 1) % members.length]!;
  return (
    <>
      <main className={"lv-main " + (run ? "record-main" : "lv-review")}>
        <small data-testid="mobile-project" className="lv-mobile lv-project">
          {data.title}
        </small>
        <Title
          text={run ? "录音访谈" : "转录与校对"}
          note={
            run
              ? members.length +
                " 位受访者　/　" +
                files +
                " 份录音" +
                "　/　已记录 " +
                savedCount +
                " 条回答"
              : person.code + " · " + person.role + "　/　已校对 " + s.confirmed + " / " + s.total + " 条回答"
          }
        >
          {run ? (
            <B id="finish-record" c="black" off={busy} click={() => next("real-review")}>
              校对本场回答
              <ArrowRight />
            </B>
          ) : (
            <B id="make-real-report" c="black" off={!canGenerate} click={reviewReport}>
              {group ? (generated ? "查看综合报告" : "汇总并生成报告") : "生成访谈报告"}
              <ArrowRight />
            </B>
          )}
        </Title>
        {tabs}
        {run && (
          <div className="lv-rec" ref={audio}>
            {consent}
            <Recorder
              onCanStamp={canMark}
              key={person.id}
              disabled={!person.consent}
              onBusy={setBusy}
              onTime={(t) => (seconds.current = t)}
              person={person.code}
              saved={person.file}
              url={playerUrl}
              temporary={saved && temporary.current.has(saved.id)}
              onReady={recorded}
            />
            <p className="fine muted">本地录音不自动转写，请手动填写或粘贴转录。</p>
          </div>
        )}
        {!run && (
          <div className="between wrap lv-review-bar">
            <B c="text" id="back-rec" click={() => next("real-run")}>
              <Mic />
              {saved ? "返回录音 " + fmt(saved.duration) : "返回本场访谈"}
            </B>
            <B
              id="approve-all"
              c="thin"
              off={!person.consent || s.confirmed === s.got || needsCheck >= 0}
              click={all}
            >
              <CheckCheck />
              {s.got === s.confirmed
                ? s.got
                  ? "已校对全部已填回答"
                  : "暂无待校对回答"
                : "确认 " + person.code + " 的 " + (s.got - s.confirmed) + " 条待校对回答"}
            </B>
          </div>
        )}
        {!run && !person.consent && consent}
        {!run && s.got > 0 && (
          <progress
            className="answer-progress"
            aria-label="已填回答校对进度"
            value={s.confirmed}
            max={s.got}
          />
        )}
        {!run && needsCheck >= 0 && (
          <B c="text" id="verify-repeat" click={() => jump(needsCheck)}>
            先核实 {qid(needsCheck)} 的重复原话，再批量确认
          </B>
        )}
        {!run && (
          <div className="between wrap lv-pending">
            <small data-testid="pending-stats" role="status">
              待校对 {s.got - s.confirmed}　·　未答 {s.total - s.got}
            </small>
            <div className="row wrap">
              <B id="pending-prev" c="text" off={s.got === s.confirmed} click={() => skipTo(false, -1)}>
                上一条待校对
              </B>
              <B id="pending-next" c="text" off={s.got === s.confirmed} click={() => skipTo(false)}>
                下一条待校对
              </B>
              <B id="empty-next" c="text" off={s.total === s.got} click={() => skipTo(true)}>
                下一道未答题
              </B>
            </div>
          </div>
        )}
        {prompt}
        {notes}
        <div className="between wrap lv-nav">
          <B id="prev" c="thin" off={i === 0} click={() => jump(i - 1)}>
            <ArrowLeft />
            上一题
          </B>
          <div className="row wrap">
            {!run && (
              <>
                {!note.confirmed && note.text.trim() && (
                  <small className="muted">⌘ / Ctrl + Enter 确认</small>
                )}
                <B
                  c={note.confirmed ? "thin" : "black"}
                  id="approve-one"
                  off={!person.consent || !note.text.trim()}
                  click={() => write({ confirmed: !note.confirmed })}
                >
                  <Check />
                  {note.confirmed ? "撤销本题确认" : "确认本题"}
                </B>
              </>
            )}
            {i < qs.length - 1 ? (
              <B id="next" c={run ? "black" : "thin"} click={() => jump(i + 1)}>
                下一题
                <ArrowRight />
              </B>
            ) : run ? (
              <B id="review-end" c="black" off={busy} click={() => next("real-review")}>
                校对本场回答
                <ArrowRight />
              </B>
            ) : null}
          </div>
        </div>
        {group && !run && (
          <div className="lv-follow between wrap">
            <small>
              {s.got > 0 && s.confirmed === s.got && unstarted
                ? unstarted.p.code + " 尚未记录回答"
                : "校对进度按受访者分别保存"}
            </small>
            <B id="next-person" c="text" click={() => pick(following, "real-run")}>
              继续访谈 {following.code} · {following.role}
              <ArrowRight />
            </B>
          </div>
        )}
      </main>
      {sidebar}
    </>
  );
}
