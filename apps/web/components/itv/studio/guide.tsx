import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Check,
  Eye,
  FileClock,
  LayoutList,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  UsersRound,
  X,
  Info,
  Settings2,
  ClipboardList,
} from "lucide-react";
import { Portrait } from "./catalog";
import { qid, pretty } from "./material";
import {
  owned,
  forMember,
  normalized,
  readAnswer,
  validPlan,
  type Item,
  type Snapshot,
  type Entry,
} from "./questions";
import type { Expert } from "./directory";
type Profile = Pick<Expert, "id" | "name" | "role" | "category">;
type Props = {
  real?: boolean;
  items: Item[];
  members: number[];
  profiles: (Profile | Expert)[];
  expert: number;
  select: (v: number) => void;
  version: number;
  locked: boolean;
  history: Snapshot[];
  answers: Record<string, Entry>;
  save: (v: Item[], focus?: number) => void;
  confirm: () => void;
  brief: string;
};
const person = (real?: boolean) => (real ? "受访者" : "专家");
function MemberIcon({ profile, real }: { profile: Profile | Expert; real?: boolean }) {
  if (!real && "bio" in profile) return <Portrait e={profile} />;
  return (
    <span aria-hidden="true" className="portrait g-respondent">
      <UserRound />
    </span>
  );
}
type Editor = { item: Item; mode: "add" | "edit" | "remove" };
function Btn({
  id,
  children,
  click,
  c = "",
  label,
  off,
  on,
}: {
  id: string;
  children: ReactNode;
  click: () => void;
  c?: string;
  label?: string;
  off?: boolean;
  on?: boolean;
}) {
  return (
    <Button
      type="button"
      data-testid={id}
      variant="ghost"
      disabled={off}
      className={"btn " + c}
      onClick={click}
      title={label}
      aria-label={label}
      aria-pressed={on}
    >
      {children}
    </Button>
  );
}
function Pop({
  title,
  close,
  children,
  wide = false,
  real,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  real?: boolean;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dlg.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={"g-dialog " + (wide ? "g-wide" : "")}
      data-real={real || undefined}
      aria-labelledby="g-dialog-title"
      ref={dlg}
      onCancel={close}
      data-testid="guide-dialog"
    >
      <div className="g-dhead between">
        <h2 id="g-dialog-title">{title}</h2>
        <Btn id="close-editor" label="关闭" c="icon" click={close}>
          <X />
        </Btn>
      </div>
      {children}
    </dialog>
  );
}
const shortRole = (e: Profile) =>
  pretty((e.role || e.category).replace(/^（[^）]*）\s*核心贡献：\s*/, "").split("\n")[0] ?? "", 21);
function Edit({ props, initial, close }: { props: Props; initial: Editor; close: () => void }) {
  const { items, members, expert, profiles, locked, version, answers, real } = props;
  const noun = person(real);
  const { mode, item } = initial;
  const [label, title] = useState(item.label),
    [text, write] = useState(item.text),
    [owner, assign] = useState(item.owner);
  const [error, show] = useState("");
  const unchanged =
    mode === "edit" && text.trim() === item.text && label.trim() === item.label && owner === item.owner;
  const existing = items.find((q) => q.id === item.id);
  const remove = mode === "remove",
    changed = owner !== item.owner;
  const other = items.filter((q) => q.id !== item.id);
  const duplicate = other.find(
    (q) =>
      normalized(q.text) === normalized(text) &&
      (owner === null
        ? q.owner === null || members.includes(q.owner)
        : q.owner === null || owner === q.owner),
  );
  const nextItem: Item = {
    ...item,
    label: label.trim() || pretty(text.trim().replace(/[？?。]+$/, ""), 12) || "补充提问",
    text: text.trim(),
    owner,
  };
  const next = remove
    ? other
    : existing && !changed
      ? items.map((q) => (q.id === item.id ? nextItem : q))
      : [...other, nextItem];
  const impacted = members.filter(
    (e) =>
      existing &&
      (existing.owner === null || existing.owner === e) &&
      readAnswer(answers, e, existing) &&
      !forMember(next, e).some(
        (q) => q.id === item.id && q.text === nextItem.text && q.text === existing.text,
      ),
  );
  const blocked = unchanged || (!remove && (!normalized(text) || !!duplicate || text.length > 4000));
  const pieces = text
    .trim()
    .split(/(?<=[？?])/u)
    .map((q) => q.trim())
    .filter(Boolean);
  const split = () => {
    const pair = pieces.map((q, i) => ({
      ...nextItem,
      id: i === 0 ? item.id : crypto.randomUUID(),
      text: q,
      label: i === 0 && label.trim() ? label.trim() : pretty(q, 12),
    }));
    const expanded = [...items, ...pair];
    if (!validPlan(expanded, members)) {
      show("拆分后有重复或无效问题，请调整内容。");
      return;
    }
    props.save(expanded, owner ?? undefined);
    close();
  };
  const target = owner === null ? "全部 " + members.length + " 位" + noun : profiles[owner]!.name;
  const submit = () => {
    if (!remove && !normalized(text)) {
      show("请输入访谈问题。");
      return;
    }
    if (!remove && duplicate) {
      show(
        "这道题与" +
          (duplicate.owner === null ? "共有问题" : profiles[duplicate.owner]!.name + "的专属问题") +
          "重复，请修改题目。",
      );
      return;
    }
    props.save(next, remove ? undefined : (owner ?? undefined));
    close();
  };
  const scope = (personal: boolean) => (
    <Btn
      id={personal ? "scope-personal" : "scope-common"}
      off={personal && !members.length}
      on={personal === (owner !== null)}
      c="g-scope"
      click={() => {
        assign(personal ? (item.owner ?? expert) : null);
        show("");
      }}
    >
      {personal ? <UserRound /> : <UsersRound />}
      <span>
        {personal ? "专属问题" : "共有问题"}
        <small>{personal ? "仅指定" + noun + "回答" : "所有" + noun + "回答"}</small>
      </span>
      <i>{personal === (owner !== null) && <Check />}</i>
    </Btn>
  );
  return (
    <Pop
      real={real}
      title={remove ? "删除访谈问题" : mode === "edit" ? "编辑访谈问题" : "添加访谈问题"}
      close={close}
    >
      <div className="g-fields">
        {remove ? (
          <>
            <p>确定从{target}的提纲中删除这道题吗？</p>
            <p className="g-original">{item.text}</p>
          </>
        ) : (
          <>
            <div className="g-field">
              提问范围
              <div className="g-scopes">
                {scope(false)}
                {scope(true)}
              </div>
            </div>
            {owner !== null && (
              <label>
                {real ? "受访者" : "回答专家"}
                <select
                  data-testid="owner"
                  value={owner}
                  onChange={(e) => {
                    assign(Number(e.target.value));
                    show("");
                  }}
                >
                  {members.map((e) => (
                    <option key={e} value={e}>
                      {profiles[e]!.name}　·　{shortRole(profiles[e]!)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              问题主题 <small>选填 · {label.length} / 24</small>
              <Input
                data-testid="edit-label"
                value={label}
                maxLength={24}
                onChange={(e) => title(e.target.value)}
                placeholder={real ? "例如，最近一次使用经历" : "例如，预算审批"}
              />
            </label>
            <label>
              问题内容 <small>{text.length} / 4000</small>
              <Textarea
                maxLength={4000}
                aria-invalid={!!duplicate || text.length > 4000}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    (e.metaKey || e.ctrlKey) &&
                    !e.nativeEvent.isComposing &&
                    !blocked
                  ) {
                    e.preventDefault();
                    submit();
                  }
                }}
                data-testid="edit-q"
                value={text}
                onChange={(e) => {
                  write(e.target.value);
                  show("");
                }}
                placeholder={"输入想向" + noun + "提出的问题"}
                aria-label="问题内容"
              />
            </label>
            {duplicate && (
              <small role="alert" className="error">
                与「{duplicate.label}」重复，请修改问题或调整对象。
              </small>
            )}
            {!text.trim() && (
              <Btn
                id="counter"
                c="text"
                click={() => write("有没有一次结果和预期不同？请讲讲当时发生了什么。")}
              >
                询问反例
              </Btn>
            )}
            {!text.trim() && (
              <Btn
                id="prompt-starter"
                c="text"
                click={() => write("请回忆最近一次遇到这种情况的经历，当时发生了什么？")}
              >
                插入经历回顾问法
              </Btn>
            )}
            {mode === "add" &&
              pieces.length === 2 &&
              pieces.every((q) => normalized(q) && /[?？]$/.test(q)) && (
                <Btn id="split" c="thin" click={split}>
                  拆分成两题
                </Btn>
              )}
            {(text.match(/[?？]/g) || []).length > 1 && <small>包含多次提问，建议拆成单独的问题。</small>}
            {/是不是也|一定会|肯定|难道|你不觉得|显然/.test(text) && (
              <small>问法可能预设了立场，建议请对方描述当时的选择。</small>
            )}
            {error && (
              <div role="alert" className="error">
                {error}
              </div>
            )}
          </>
        )}
        <div className="g-effect" aria-live="polite">
          <Info />
          <span>
            {remove
              ? ""
              : owner === null
                ? "该题会同步到全部" + noun + "的提纲。"
                : "只有 " + profiles[owner]!.name + " 的提纲会包含这道题。"}
            {locked ? "保存后创建 v" + (version + 1) + " 草稿，可在历史版本中查看原提纲。" : ""}
            {impacted.length > 0
              ? "受影响的 " +
                impacted.length +
                " 条回答会保留在历史版本中，新版报告不再引用。其他回答不受影响。"
              : remove
                ? "其他题目和回答不受影响。"
                : ""}
          </span>
        </div>
      </div>
      <div className="g-dfoot">
        <Btn id="cancel-edit-q" c="thin" click={close}>
          取消
        </Btn>
        <Btn id="save-question" off={blocked} c={remove ? "g-remove" : "black"} click={submit}>
          {remove ? "确认删除" : locked ? "保存为新修订" : mode === "edit" ? "保存修改" : "添加问题"}
        </Btn>
      </div>
    </Pop>
  );
}
function Preview({ props, snapshots, close }: { props: Props; snapshots: boolean; close: () => void }) {
  const records = props.history;
  const [n, setN] = useState(records.length - 1),
    [viewer, choose] = useState(props.expert);
  const { items, members, answers } = snapshots ? (records[n] ?? props) : props;
  const e = members.includes(viewer) ? viewer : members[0]!;
  const questions = forMember(items, e);
  return (
    <Pop
      real={props.real}
      title={snapshots ? "历史提纲与回答" : "按" + person(props.real) + "预览提纲"}
      close={close}
      wide
    >
      <div className="g-fields">
        {snapshots && (
          <label>
            历史版本
            <select data-testid="history-version" value={n} onChange={(evt) => setN(+evt.target.value)}>
              {records.map((r, i) => (
                <option key={i} value={i}>
                  v{r.ver}　·　{r.members.length} 位{person(props.real)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row wrap">
          {members.map((id) => (
            <Btn
              id={"preview-expert-" + id}
              key={id}
              on={e === id}
              c={e === id ? "purple-button" : "thin"}
              click={() => choose(id)}
            >
              {props.profiles[id]!.name}
            </Btn>
          ))}
        </div>
        <div data-testid="preview-questions">
          <strong>
            {props.profiles[e]!.name} · {shortRole(props.profiles[e]!)}
          </strong>
          <small>　共 {questions.length} 题</small>
          {questions.map((v, i) => {
            const answer = readAnswer(answers, e, v);
            return (
              <div className="g-preview-q" key={v.id}>
                <small>
                  {qid(i)}　{v.owner === null ? "共有问题" : "专属问题"}　·　
                  {v.label}
                </small>
                <p>{v.text}</p>
                {snapshots && answer && (
                  <div className="g-original">
                    {answer.a}
                    {answer.follow && (
                      <p>
                        追问　{answer.probe}
                        <br />
                        {answer.follow}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="g-dfoot">
        <Btn
          id="guide-export"
          c="thin"
          click={() => {
            const lines = [
              props.profiles[e]!.name + " · " + shortRole(props.profiles[e]!),
              props.brief,
              "",
              ...questions.map(
                (q, i) =>
                  qid(i) +
                  "  " +
                  (q.owner === null ? "共有" : "专属") +
                  " · " +
                  q.label +
                  "\n" +
                  q.text +
                  "\n",
              ),
            ];
            const a = document.createElement("a");
            a.href = URL.createObjectURL(
              new Blob([lines.join("\n")], {
                type: "text/plain;charset=utf-8",
              }),
            );
            a.download =
              props.profiles[e]!.name + "-提纲-v" + (snapshots ? records[n]?.ver : props.version) + ".txt";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          }}
        >
          导出此人提纲
        </Btn>
        <Btn id="close-preview" c="black" click={close}>
          返回提纲
        </Btn>
      </div>
    </Pop>
  );
}
export function Guide(props: Props) {
  const { items, members, profiles, expert, select, locked, version, history, brief, real } = props;
  const noun = person(real);
  const [minutes, setMinutes] = useState(5);
  const [edit, setEdit] = useState<Editor | null>(null),
    [preview, show] = useState(""),
    [menu, pop] = useState("");
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.(".g-more")) pop("");
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") pop("");
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
  const common = owned(items, null),
    personal = owned(items, expert);
  const counts = members.map((e) => owned(items, e).length);
  const targeted = counts.reduce((a, b) => a + b, 0),
    total = members.length * common.length + targeted;
  const add = (owner: number | null) =>
    setEdit({
      mode: "add",
      item: { id: crypto.randomUUID(), label: "", text: "", owner },
    });
  const move = (a: Item, b: Item) => {
    props.save(items.map((q) => (q === a ? b : q === b ? a : q)));
    pop("");
  };
  const complete = validPlan(items, members);
  const rows = (group: Item[], shared: boolean) => (
    <div className="g-list" data-testid={shared ? "common-list" : "personal-list"}>
      {!group.length && (
        <div className="g-empty">
          {shared ? "暂无共有问题。可以只使用专属问题。" : profiles[expert]!.name + " 暂无专属问题。"}
        </div>
      )}
      {group.map((q, i) => (
        <div className="g-line" key={q.id} data-testid={"row-" + q.id}>
          <Btn id={"edit-" + q.id} c="g-text" click={() => setEdit({ mode: "edit", item: q })}>
            <span className="g-number">{qid(i + (shared ? 0 : common.length))}</span>
            <span className="g-copy">
              <strong>{q.label}</strong>
              <span>{q.text}</span>
            </span>
            <Pencil />
          </Btn>
          <div className="g-more">
            <Btn
              id={"more-" + q.id}
              c="icon"
              label={qid(i + (shared ? 0 : common.length)) + " 更多操作"}
              click={() => pop(menu === q.id ? "" : q.id)}
            >
              <MoreHorizontal />
            </Btn>
            {menu === q.id && (
              <div className="g-menu">
                <Btn
                  id="duplicate"
                  c="plain"
                  click={() => {
                    pop("");
                    setEdit({
                      mode: "add",
                      item: { ...q, id: crypto.randomUUID() },
                    });
                  }}
                >
                  复制为新题
                </Btn>
                <Btn
                  id="change-scope"
                  c="plain"
                  click={() => {
                    pop("");
                    setEdit({ mode: "edit", item: q });
                  }}
                >
                  <Settings2 />
                  更改提问范围
                </Btn>
                <Btn id="move-up" off={i === 0} c="plain" click={() => move(q, group[i - 1]!)}>
                  <ArrowUp />
                  上移
                </Btn>
                <Btn
                  id="move-down"
                  off={i === group.length - 1}
                  c="plain"
                  click={() => move(q, group[i + 1]!)}
                >
                  <ArrowDown />
                  下移
                </Btn>
                <Btn
                  id="delete-q"
                  c="plain"
                  click={() => {
                    pop("");
                    setEdit({ mode: "remove", item: q });
                  }}
                >
                  <Trash2 />
                  删除问题
                </Btn>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <main className="guide-main" data-real={real || undefined}>
        <div className="title">
          <div>
            <h1>{real ? "真人访谈提纲" : "模拟访谈提纲"}</h1>
            <p>
              {members.length} 位{real ? "受访者" : "数字专家"}　/　
              {common.length} 道共有题　/　{targeted} 道专属题
            </p>
          </div>
          <Btn id="confirm-guide" off={!complete} c="black" click={props.confirm}>
            {real ? "确认提纲，去录音访谈" : "确认提纲，去模拟回答"}
            <ArrowRight />
          </Btn>
        </div>
        <div className="g-group">
          <div className="between wrap g-heading">
            <h2>
              <UsersRound />
              共有问题 <small>所有{noun}回答</small>
            </h2>
            <Btn id="add-common" c="thin" click={() => add(null)}>
              <Plus />
              添加共有问题
            </Btn>
          </div>
          {rows(common, true)}
        </div>
        <div className="g-group">
          <div className="between wrap g-heading">
            <h2>
              <UserRound />
              {noun}专属问题 <small>仅指定{noun}回答</small>
            </h2>
            <Btn id="add-personal" c="thin" off={!members.length} click={() => add(expert)}>
              <Plus />
              添加专属问题
            </Btn>
          </div>
          <div className="g-people" data-testid="expert-switch">
            {members.map((e, i) => (
              <Btn id={"guide-expert-" + e} key={e} c="g-person" on={e === expert} click={() => select(e)}>
                <MemberIcon real={real} profile={profiles[e]!} />
                <span>
                  <strong>{profiles[e]!.name}</strong>
                  <small>{shortRole(profiles[e]!)}</small>
                </span>
                <em>{counts[i]} 题</em>
              </Btn>
            ))}
          </div>
          {real && profiles[expert]?.category && (
            <p className="g-focus">
              {profiles[expert]!.name} · {profiles[expert]!.category}
            </p>
          )}
          {members.length > 0 && rows(personal, false)}
        </div>
        {!complete && (
          <p className="error mt" role="alert">
            {!members.length
              ? "请先选择" + noun + "。"
              : "每位" + noun + "至少需要一道不重复的问题。请补充共有题或专属题。"}
          </p>
        )}
      </main>
      <aside className="g-summary" data-testid="context" data-real={real || undefined}>
        <div className="between">
          <h2>提纲概览</h2>
          <span className="badge">
            v{version} {locked ? "已确认" : "草稿"}
          </span>
        </div>
        <div className="g-target">
          <h3>
            <ClipboardList />
            研究目标
          </h3>
          <p>{brief}</p>
        </div>
        <div className="g-target">
          <h3>
            <LayoutList />
            问题分配
          </h3>
          <div data-testid="distribution" className="g-counts">
            <div>
              <span>{noun}</span>
              <span>共有</span>
              <span>专属</span>
              <span>合计</span>
            </div>
            {members.map((e, i) => (
              <Btn
                key={e}
                id={"summary-" + e}
                click={() => {
                  select(e);
                  document
                    .querySelector('[data-testid="expert-switch"]')
                    ?.scrollIntoView({ block: "nearest" });
                }}
                on={expert === e}
                c="g-count"
              >
                <span>{profiles[e]!.name}</span>
                <span>{common.length}</span>
                <span>{counts[i]}</span>
                <strong>{common.length + (counts[i] ?? 0)}</strong>
              </Btn>
            ))}
          </div>
          <div className="between g-total" data-testid="total">
            <span>{real ? "预计回答" : "预计模拟回答"}</span>
            <strong>{total} 条</strong>
          </div>
          {real && (
            <div className="g-budget">
              <label className="between">
                每题预估
                <select
                  aria-label="平均每题用时"
                  className="v8select"
                  data-testid="minutes"
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                >
                  {[2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} 分钟
                    </option>
                  ))}
                </select>
              </label>
              <div className="between wrap">
                <span data-testid="person-time">
                  {profiles[expert]!?.name} 约 {(personal.length + common.length) * minutes} 分钟
                </span>
                <span data-testid="all-time">共 {total * minutes} 分钟</span>
              </div>
            </div>
          )}
          <Btn id="preview-guide" c="thin wide" off={!members.length} click={() => show("current")}>
            <Eye />按{noun}预览提纲
          </Btn>
          {history.length > 0 && (
            <Btn id="past" c="plain wide" click={() => show("past")}>
              <FileClock />
              查看历史版本（{history.length}）
            </Btn>
          )}
        </div>
        <div className={"info g-hint " + (real ? "yes" : "violet")}>
          <strong>
            <Info />
            {real ? "录音与回答对照" : "回答如何对照"}
          </strong>
          <p>
            {real
              ? "每位受访者独立录音。报告按共有问题对照不同受访者的回答，分别保留每人的专属问题与回答。"
              : "共有问题可横向比较不同专家的回答。专属问题按专家单独展示，保留各自的追问。"}
          </p>
        </div>
      </aside>
      {edit && <Edit props={props} initial={edit} close={() => setEdit(null)} />}
      {preview && <Preview props={props} snapshots={preview === "past"} close={() => show("")} />}
    </>
  );
}
