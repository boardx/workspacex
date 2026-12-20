"use client";
import React, { useEffect, useRef, useState } from "react";
import { Portrait, type Expert } from "./catalog";
import { emptyExpertProfile, type ExpertProfileDraft } from "@/lib/interview-expert-profile";
import { ExpertProfileInputs } from "../interview-expert-profile-fields";
export type { Expert } from "./catalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePause,
  CirclePlay,
  Info,
  MessagesSquare,
  Pencil,
  Plus,
  Search,
  Settings2,
  Square,
  SquareCheckBig,
  UsersRound,
  X,
} from "lucide-react";

type Props = {
  list: Expert[];
  save: (x: Expert, requestId?: string, draft?: ExpertProfileDraft) => Promise<void>;
  selected: number[];
  toggle: (i: number) => void;
  chooseForNew: (i: number) => void;
  manage: () => void;
  picker: boolean;
};
type Mode = "view" | "add" | "edit" | "state";
type Filter = "all" | "active" | "disabled";
const statuses: [Filter, string][] = [
  ["all", "全部"],
  ["active", "已启用"],
  ["disabled", "已停用"],
];
const labels = {
  name: "专家姓名",
  role: "专业角色",
  category: "所属领域",
  bio: "背景简介",
  focus: "关注问题",
  style: "回答风格",
  limits: "能力边界",
};
type Key = keyof typeof labels;
const keys = Object.keys(labels) as Key[];
const blank: Expert = {
  id: "",
  name: "",
  role: "",
  category: "",
  bio: "",
  focus: "",
  style: "",
  limits: "",
  disabled: false,
  custom: true,
};
function Btn({
  id,
  style = "",
  run,
  tip,
  children,
  pressed,
  off,
}: {
  id: string;
  style?: string;
  run: () => void;
  tip?: string;
  children: React.ReactNode;
  pressed?: boolean;
  off?: boolean;
}) {
  return (
    <Button
      type="button"
      className={"btn " + style}
      data-testid={"dir-" + id}
      aria-label={tip}
      title={tip}
      aria-pressed={pressed}
      disabled={off}
      onClick={run}
      variant="ghost"
    >
      {children}
    </Button>
  );
}
const clean = (v: string) => v.replace(/^（[\s\S]*?）\s*核心贡献：\s*/, "").replace(/\s*\n\s*/g, "");
const domains = (x: Expert) =>
  Array.from(
    new Set(
      x.category
        .split(/[、,，;；]/)
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );
export function Directory({ list, save, selected, toggle, chooseForNew, manage, picker }: Props) {
  const [saving, setSaving] = useState(false);
  const request = useRef("");
  const [details, detail] = useState(emptyExpertProfile);
  const [custom, own] = useState(false);
  const [term, search] = useState(""),
    [tag, filter] = useState(""),
    [state, status] = useState<Filter>("all");
  const [page, turn] = useState(0),
    [wide, setWide] = useState(false),
    [only, setOnly] = useState(false),
    [mode, showPanel] = useState<Mode | null>(null);
  const [draft, change] = useState<Expert>(blank),
    [error, problem] = useState(""),
    [notice, notify] = useState("");
  const [original] = useState(() => (picker ? [...selected] : []));
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const section = useRef<HTMLDivElement>(null);
  const options = Array.from(new Set(list.filter((x) => !picker || !x.disabled).flatMap(domains)));
  const domain = options.includes(tag) ? tag : "";
  const pool = list
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => !picker || !e.disabled)
    .sort(
      (a, b) =>
        Number(original.includes(b.i)) - Number(original.includes(a.i)) ||
        Number(b.e.custom) - Number(a.e.custom) ||
        (a.e.custom ? b.i - a.i : a.i - b.i),
    );
  const normalize = (s: string) => s.normalize("NFKC").toLowerCase();
  const words = normalize(term.trim()).split(/\s+/u).filter(Boolean);
  const mark = (s: string) => {
    const needle = words.find((w) => s.toLowerCase().includes(w));
    if (!needle) return s;
    const at = s.toLowerCase().indexOf(needle);
    return (
      <>
        {s.slice(0, at)}
        <mark>{s.slice(at, at + needle.length)}</mark>
        {s.slice(at + needle.length)}
      </>
    );
  };
  const prior = useRef({ term: "", domain: "" });
  const [sort, order] = useState("default"),
    [size, resize] = useState(6);
  const counts: Record<string, number> = Object.create(null);
  const matching = pool.filter(
    ({ e, i }) =>
      (picker || !custom || e.custom) &&
      (!only || selected.includes(i)) &&
      words.every((w) => normalize([e.name, e.category, e.role, e.bio, e.focus].join(" ")).includes(w)),
  );
  const currentPool = matching.filter(
    ({ e }) => picker || state === "all" || e.disabled === (state === "disabled"),
  );
  for (const { e } of currentPool) for (const d of domains(e)) counts[d] = (counts[d] || 0) + 1;
  const inDomain = ({ e }: { e: Expert }) => !domain || domains(e).includes(domain);
  const filtered = matching.filter(inDomain);
  const rows = currentPool.filter(inDomain);
  if (sort === "name") rows.sort((a, b) => a.e.name.localeCompare(b.e.name, "zh-CN"));
  const pages = Math.max(1, Math.ceil(rows.length / size)),
    pos = Math.min(page, pages - 1);
  const batch = rows.slice(pos * size, (pos + 1) * size);
  const idx = list.findIndex((x) => x.id === draft.id);
  const close = () => {
    if (!saving) showPanel(null);
  };
  const reset = () => {
    own(false);
    setOnly(false);
    filter("");
    status("all");
    search("");
    turn(0);
  };
  const open = (m: Mode, e?: Expert) => {
    request.current = "";
    detail(emptyExpertProfile());
    change(e ?? blank);
    problem("");
    showPanel(m);
  };
  const onPage = (n: number) => {
    turn(n);
    if ((section.current?.getBoundingClientRect().top ?? 0) < 0)
      section.current?.scrollIntoView({ block: "start" });
  };
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (mode) {
      if (!el.open) el.showModal();
      el.scrollTop = 0;
      el.querySelector(".dir-scroll")?.scrollTo(0, 0);
      if (mode === "edit" || mode === "add") form.current?.querySelector("input")?.focus();
    } else if (el.open) el.close();
  }, [mode]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => notify(""), 2300);
    return () => clearTimeout(timeout);
  }, [notice]);
  const persist = async (next: Expert, message: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const creating = mode === "add";
      if (creating && !request.current) request.current = crypto.randomUUID();
      await save(next, creating ? request.current : undefined, creating ? details : undefined);
      if (creating || (domain && !domains(next).includes(domain)) || term.trim()) reset();
      showPanel(null);
      notify(next.name + " · " + message);
    } catch (e) {
      problem(e instanceof Error ? e.message : "保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  };
  const submit = () => {
    const next = { ...draft };
    for (const k of keys) {
      next[k] = next[k].trim();
      if (
        (!next[k] || (k === "category" && !domains(next).length)) &&
        ["name", "role", "category", "bio"].includes(k)
      ) {
        problem("请填写" + labels[k]);
        form.current?.querySelector<HTMLElement>('[name="' + k + '"]')?.focus();
        return;
      }
    }
    if (
      list.some(
        (e) =>
          e.id !== next.id &&
          e.name.trim() === next.name &&
          e.role.trim().toLowerCase() === next.role.toLowerCase(),
      )
    ) {
      problem("已有同名同专业的专家，请检查姓名和专业。");
      return;
    }
    void persist(next, mode === "add" ? "已添加到专家列表" : "本机资料已更新");
  };
  const invert = () =>
    void persist({ ...draft, disabled: !draft.disabled }, draft.disabled ? "已启用" : "已停用");
  const members = (s: Filter) =>
    filtered.filter(({ e }) => s === "all" || e.disabled === (s === "disabled")).length;
  return (
    <div
      ref={section}
      className={"dir-wrap " + (picker ? "dir-picker" : "dir-manager")}
      data-testid={picker ? "dir-picker" : "dir-manager"}
    >
      <div className="dir-tools">
        <div className="dir-search">
          <Search />
          <Input
            value={term}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                search("");
                turn(0);
              }
            }}
            data-testid="dir-search"
            aria-label="搜索专家"
            placeholder="搜索姓名、专业或关键词"
            onChange={(e) => {
              search(e.target.value);
              turn(0);
            }}
          />
          {term && (
            <Btn
              id="clear"
              tip="清除搜索"
              style="icon"
              run={() => {
                search("");
                turn(0);
              }}
            >
              <X />
            </Btn>
          )}
        </div>
        {picker ? (
          <Btn
            id="only"
            style={"dir-only " + (only ? "is-only" : "")}
            pressed={only}
            run={() => {
              if (!only) {
                prior.current = { term, domain };
                search("");
                filter("");
              } else {
                search(prior.current.term);
                filter(prior.current.domain);
              }
              setOnly(!only);
              turn(0);
            }}
          >
            {only ? <SquareCheckBig /> : <Square />}仅看已选
            <span>{selected.length}</span>
          </Btn>
        ) : (
          <div className="dir-status">
            {statuses.map(([v, label]) => (
              <Btn
                id={"state-" + v}
                key={v}
                style={state === v ? "dir-on" : ""}
                pressed={v === state}
                run={() => {
                  status(v);
                  turn(0);
                }}
              >
                {label}
                <small>{members(v)}</small>
              </Btn>
            ))}
          </div>
        )}
        {!picker && (
          <Btn
            id="custom"
            style={custom ? "soft" : "thin"}
            pressed={custom}
            run={() => {
              own(!custom);
              turn(0);
            }}
          >
            仅看自建
          </Btn>
        )}
        {picker ? (
          <Btn id="manage" style="dir-main-action thin" run={manage}>
            <Settings2 />
            管理专家
          </Btn>
        ) : (
          <Btn id="add" style="dir-main-action black" run={() => open("add")}>
            <Plus />
            新增专家
          </Btn>
        )}
      </div>
      <div className={"dir-tags " + (wide ? "is-wide" : "")} role="group" aria-label="按专家领域筛选">
        {["", ...options].map((k) => (
          <Btn
            key={k}
            id={"filter-" + (k || "all")}
            style="dir-tag"
            off={!!k && k !== domain && !counts[k]}
            pressed={domain === k}
            run={() => {
              filter(domain === k ? "" : k);
              turn(0);
            }}
          >
            {k || "全部专家"}
            <small>{k ? counts[k] || 0 : currentPool.length}</small>
          </Btn>
        ))}
        {options.length > 5 && (
          <Button
            type="button"
            variant="ghost"
            className="btn dir-expand"
            data-testid="dir-expand"
            aria-expanded={wide}
            onClick={() => setWide(!wide)}
          >
            {wide ? "收起" : "更多领域"}
            <ChevronDown />
          </Button>
        )}
      </div>
      <div className="row wrap dir-controls">
        <small role="status">
          {rows.length
            ? pos * size + 1 + "–" + (pos * size + batch.length) + " / " + rows.length + " 位"
            : "0 位匹配"}
        </small>
        {(term || domain || only || state !== "all" || custom) && (
          <Btn id="reset-all" style="text" run={reset}>
            重置筛选
          </Btn>
        )}
        <select
          className="v8select"
          aria-label="专家排序"
          value={sort}
          onChange={(e) => {
            order(e.target.value);
            turn(0);
          }}
        >
          <option value="default">默认排序</option>
          <option value="name">姓名拼音</option>
        </select>
        <select
          className="v8select"
          aria-label="每页专家数"
          value={size}
          onChange={(e) => {
            resize(Number(e.target.value));
            turn(0);
          }}
        >
          {[6, 12, 24].map((n) => (
            <option key={n} value={n}>
              每页 {n} 位
            </option>
          ))}
        </select>
      </div>
      <div className="dir-grid">
        {batch.map(({ e, i }) => {
          const chosen = selected.includes(i),
            fields = domains(e),
            name = clean(e.name);
          const label = domain && fields.includes(domain) ? domain : fields[0];
          return (
            <article
              key={e.id}
              className={
                "dir-item " + (picker && chosen ? "dir-ticked " : "") + (e.disabled ? "dir-muted" : "")
              }
              data-testid={"dir-row-" + i}
            >
              <div className="dir-cardtop">
                <Btn
                  id={"detail-" + i}
                  style="dir-person"
                  run={() => open("view", e)}
                  tip={"查看" + e.name + "的专家资料"}
                >
                  <Portrait e={e} />
                  <span className="dir-identity">
                    <strong>{mark(name)}</strong>
                    <span>{mark(clean(e.role) || label || "未分类")}</span>
                  </span>
                </Btn>
                {picker ? (
                  <Btn
                    id={"info-" + i}
                    style="dir-info icon"
                    run={() => open("view", e)}
                    tip={"查看" + e.name + "的完整画像"}
                  >
                    <Info />
                  </Btn>
                ) : (
                  <span className={"dir-flag " + (e.disabled ? "dir-off" : "")}>
                    <i />
                    {e.disabled ? "已停用" : "已启用"}
                  </span>
                )}
              </div>
              <div className="dir-copy">
                <p>{clean(e.bio) || clean(e.focus) || clean(e.style) || clean(e.role)}</p>
              </div>
              <div className="dir-bottom">
                <div className="dir-area">
                  <small title={fields.join("、")}>{label}</small>
                  {fields.length > 1 && <span>+{fields.length - 1}</span>}
                  {(!picker || e.custom) && <span>{e.custom ? "自建专家" : "内置专家"}</span>}
                </div>
                {picker && (
                  <Btn
                    id={"pick-" + i}
                    style="dir-pick"
                    pressed={chosen}
                    tip={(chosen ? "取消选择" : "选择") + e.name}
                    run={() => toggle(i)}
                  >
                    {chosen ? (
                      <>
                        <Check />
                        已选择
                      </>
                    ) : (
                      <>
                        <Plus />
                        选择
                      </>
                    )}
                  </Btn>
                )}
              </div>
              {!picker && (
                <div className="dir-actions">
                  {!e.disabled && (
                    <Btn
                      id={"invite-" + i}
                      style="text"
                      run={() => chooseForNew(i)}
                      tip={"邀请" + e.name + "模拟访谈"}
                    >
                      <MessagesSquare />
                      发起访谈
                    </Btn>
                  )}
                  {e.disabled && (
                    <Btn id={"view-" + i} style="text" run={() => open("view", e)}>
                      <Info />
                      查看资料
                    </Btn>
                  )}
                  <Btn id={"edit-" + i} style="dir-edit" run={() => open("edit", e)} tip={"编辑" + e.name}>
                    <Pencil />
                    编辑
                  </Btn>
                  <Btn
                    id={"status-" + i}
                    style="dir-switch"
                    run={() => open("state", e)}
                    tip={(e.disabled ? "启用" : "停用") + e.name}
                  >
                    {e.disabled ? <CirclePlay /> : <CirclePause />}
                    {e.disabled ? "启用" : "停用"}
                  </Btn>
                </div>
              )}
            </article>
          );
        })}
        {!batch.length && (
          <div className="dir-empty" data-testid="dir-empty">
            <UsersRound />
            <h3>{only && !selected.length ? "尚未选择专家" : "没有匹配的专家"}</h3>
            <Btn id="reset" style="text" run={reset}>
              {only && !selected.length ? "查看全部专家" : "清除筛选"}
            </Btn>
          </div>
        )}
      </div>
      <div className="dir-pages">
        <small aria-live="polite">
          共 {rows.length} 位{picker ? (only ? "已选专家" : "可选专家") : "专家"}
        </small>
        <div>
          <Btn id="prev" style="thin icon" off={!pos} tip="上一页" run={() => onPage(pos - 1)}>
            <ChevronLeft />
          </Btn>
          <select
            className="v8select"
            data-testid="dir-jump"
            aria-label="专家页码"
            value={pos}
            onChange={(e) => onPage(Number(e.target.value))}
          >
            {Array.from({ length: pages }, (_, n) => (
              <option value={n} key={n}>
                {n + 1} / {pages}
              </option>
            ))}
          </select>
          <Btn id="next" style="thin icon" off={pos >= pages - 1} tip="下一页" run={() => onPage(pos + 1)}>
            <ChevronRight />
          </Btn>
        </div>
      </div>
      {notice && (
        <div className="dir-notice" role="status">
          {notice}
        </div>
      )}
      <dialog
        className={"dir-dialog " + (mode === "state" ? "dir-ask" : "")}
        ref={dialog}
        data-testid="dir-dialog"
        aria-labelledby="dir-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        {mode && (
          <>
            <div className="dir-dialoghead">
              <h2 id="dir-dialog-title">
                {mode === "add"
                  ? "新增专家"
                  : mode === "edit"
                    ? "编辑专家"
                    : mode === "view"
                      ? "专家资料"
                      : draft.disabled
                        ? "启用专家"
                        : "停用专家"}
              </h2>
              <Btn id="close" tip="关闭" style="icon" run={close}>
                <X />
              </Btn>
            </div>
            {mode === "state" ? (
              <>
                <div className="dir-scroll">
                  <p>
                    {draft.disabled
                      ? "启用后，新建模拟访谈时可以再次选择「" + draft.name + "」。"
                      : "停用后，「" + draft.name + "」将从可选专家中移除，仍可在专家列表里重新启用。"}
                  </p>
                  <p>仅对本机的当前账号生效。已保存的访谈记录和报告保持不变。</p>
                  {error && <span role="alert">{error}</span>}
                </div>
                <div className="dir-footer">
                  <Btn id="cancel" style="thin" run={close}>
                    取消
                  </Btn>
                  <Btn
                    id="confirm"
                    off={saving}
                    style={draft.disabled ? "black" : "dir-destructive"}
                    run={invert}
                  >
                    {draft.disabled ? "确认启用" : "确认停用"}
                  </Btn>
                </div>
              </>
            ) : mode === "view" ? (
              <>
                <div className="dir-scroll">
                  <div className="dir-detailhead">
                    <Portrait e={draft} />
                    <div>
                      <h3>{draft.name}</h3>
                      <small>
                        {draft.category} · {draft.custom ? "自定义" : "内置专家"} · 模拟角色
                      </small>
                    </div>
                  </div>
                  {keys
                    .slice(1)
                    .filter((k) => k !== "category" && draft[k])
                    .map((k) => (
                      <div key={k} className="dir-field">
                        <strong>{labels[k]}</strong>
                        <p>{draft[k]}</p>
                      </div>
                    ))}
                  {draft.extra && (
                    <div className="dir-field">
                      <strong>完整画像</strong>
                      <p>{draft.extra}</p>
                    </div>
                  )}
                </div>
                <div className="dir-footer">
                  {!picker && (
                    <Btn id="detail-edit" style="thin" run={() => open("edit", draft)}>
                      <Pencil />
                      编辑资料
                    </Btn>
                  )}
                  {!draft.disabled && (
                    <Btn
                      id="use-detail"
                      style="black"
                      run={() => {
                        close();
                        if (picker) toggle(idx);
                        else chooseForNew(idx);
                      }}
                    >
                      {picker ? (selected.includes(idx) ? "取消选择" : "选择专家") : "发起模拟访谈"}
                    </Btn>
                  )}
                </div>
              </>
            ) : (
              <form
                ref={form}
                onSubmit={(ev) => {
                  ev.preventDefault();
                  submit();
                }}
                noValidate
              >
                <div className="dir-scroll">
                  <div className="dir-fields">
                    {keys.map((k) => {
                      const required = ["name", "role", "category", "bio"].includes(k);
                      const attrs = {
                        name: k,
                        "aria-required": required,
                        "data-testid": "dir-field-" + k,
                        disabled: saving,
                        maxLength: ["name", "category", "role"].includes(k) ? 200 : 4000,
                        value: draft[k],
                        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                          request.current = "";
                          change({ ...draft, [k]: e.target.value });
                          problem("");
                        },
                      };
                      return (
                        <label key={k}>
                          {labels[k]}
                          {required && <span aria-hidden> *</span>}
                          {["name", "category", "role"].includes(k) ? (
                            <Input
                              {...attrs}
                              list={k === "category" ? "dir-categories" : undefined}
                              placeholder={
                                k === "name"
                                  ? "输入姓名"
                                  : k === "role"
                                    ? "例如，商业模式设计师"
                                    : "多个领域可用顿号分隔"
                              }
                            />
                          ) : (
                            <Textarea
                              {...attrs}
                              rows={k === "bio" ? 3 : 2}
                              placeholder={k === "bio" ? "概括工作背景和专业经验" : "选填"}
                            />
                          )}
                        </label>
                      );
                    })}
                    <datalist id="dir-categories">
                      {options.map((o) => (
                        <option key={o} value={o} />
                      ))}
                    </datalist>
                  </div>
                  {mode === "add" && (
                    <details className="mt-4">
                      <summary>补充专家画像（选填）</summary>
                      <fieldset disabled={saving}>
                        <ExpertProfileInputs
                          draft={details}
                          onChange={(k, v) => {
                            request.current = "";
                            detail((old) => ({ ...old, [k]: v }));
                          }}
                        />
                      </fieldset>
                    </details>
                  )}
                </div>
                <div className="dir-footer">
                  {error ? (
                    <span role="alert" className="dir-error">
                      {error}
                    </span>
                  ) : (
                    <small>{mode === "add" ? "保存为自建模拟专家" : "仅更改本机当前账号的偏好"}</small>
                  )}
                  <Btn id="cancel" style="thin" run={close}>
                    取消
                  </Btn>
                  <Button type="submit" disabled={saving} data-testid="dir-save" className="btn black">
                    {saving ? "保存中…" : mode === "add" ? "保存专家" : "保存修改"}
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
