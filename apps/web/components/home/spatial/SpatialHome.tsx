"use client";
import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  PenLine,
  Bell,
  BellOff,
  MessageSquare,
  Video,
  UsersRound,
  UserRound,
  SlidersHorizontal,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  FileSearch,
  FolderOpen,
  Inbox,
  Layers,
  MessageCircle,
  Plus,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { draftUrl, matches, membersFor, people, queue, records, rooms, states } from "./home-model";
import { Face, roomIcons, Sheet } from "./shared";
import { TeamMap } from "./TeamMap";
import { ContinueWork } from "./ContinueWork";
import { Artifact } from "./Artifacts";
import "./header.css";
import "./map.css";
import "./home.css";
import { MissionPanel, MissionStrip } from "./Missions";
import { useCollaboration } from "./use-collaboration";
import { blueprints, level } from "./mission";
import "./dashboard.css";
type Pane = "search" | "members" | "review" | "new" | "item" | "draft" | "scope" | "help" | "sent";
type Preview = keyof typeof states;
const titles: Record<Pane, string> = {
  search: "搜索工作",
  members: "团队成员",
  review: "待我处理",
  new: "新建",
  item: "继续工作",
  draft: "AI 协作草稿",
  scope: "选择工作范围",
  help: "我的团队",
  sent: "协作记录",
};
const more = [
  ["知识图谱与组织大脑", "/brain?tab=organization", Layers],
  ["自由 AI 对话", "/chat", MessageCircle],
  ["访谈", "/itv", FileSearch],
] as const;
const options = ["扩大转角净宽", "缩短轮架进深"];
const evidence = [
  "苏晴标出了两张便签。先选一个方向，团队就能用同一块白板验证转弯空间。",
  "周宁的会议记录写着「先在售后工单里试两周」。项目草稿写的是「覆盖所有客服渠道」。",
  "6 条线索中有 3 条提到重新查找上次的决定。建议在下一场访谈中观察成员如何恢复工作。",
];
const verdicts = [
  "只改一个参数，才能判断哪次调整有效。",
  "整理 AI 抽取会议承诺，复核 AI 对比路线图后标出了范围差异。",
  "整理 AI 提取访谈片段，复核 AI 标记了研究样本的局限。",
];
export function SpatialHome({
  onRoute,
  onPlan,
  onMount,
}: {
  onRoute?: (href: string, label: string) => void;
  onPlan?: (choice: number) => void;
  onMount?: (complete: (result: string) => void) => () => void;
}) {
  const [zone, locate] = useState(-1),
    [pane, show] = useState<Pane | null>(null);
  const [focus, pick] = useState(0),
    [task, review] = useState(0),
    [choice, option] = useState(0);
  const [history, log] = useState<Record<number, string>>({}),
    [past, archive] = useState(false);
  const [scope, limit] = useState(-1),
    [query, find] = useState(""),
    [invalid, invalidInput] = useState(false);
  const [favorites, save] = useState<number[]>([]);
  const [preview, state] = useState<Preview | null>(null);

  const team = useCollaboration(zone, scope, select, (i, text) => {
    log((old) => {
      const changed = { ...old };
      if (text) changed[i] = text;
      else delete changed[i];
      return changed;
    });
    archive(!!text);
  });
  const [savedDraft, saved] = useState("");
  const prompt = team.note,
    write = team.remember;
  const draft = savedDraft === prompt ? prompt : "",
    keep = saved;
  const preset = blueprints[team.config.preset]!;
  const personal = team.mode === "personal";
  const dialog = team.panel;
  useEffect(() => onMount?.((result) => log((old) => ({ ...old, 0: result }))), [onMount]);
  useEffect(() => {
    if (team.index === 0 && team.mission.decision) onPlan?.(team.mission.decision.includes("轮架") ? 1 : 0);
  }, [team.mission.decision, team.index, onPlan]);
  function select(i: number) {
    invalidInput(false);
    locate(i);
    if (i >= 0) archive(false);
    limit(i);
  }
  function choose(i: number) {
    pick(i);
    show("item");
  }
  function search() {
    find("");
    show("search");
  }
  function go(href: string, label: string) {
    show(null);
    if (onRoute) onRoute(href, label);
    else window.location.assign(href);
  }
  useEffect(() => {
    const s = new URLSearchParams(location.search).get("state");
    if (s && Object.hasOwn(states, s)) {
      state(s as Preview);
      if (s === "success") log({ 1: "限定售后工单，两周后复盘" });
    }
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search();
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  function acknowledge(value: string) {
    if (task === 0) onPlan?.(choice);
    log((v) => ({ ...v, [task]: value }));
    show("sent");
  }
  function handle(i: number) {
    review(i);
    select(i);
    option(0);
    show(history[i] ? "sent" : "review");
  }
  function ask() {
    if (!prompt.trim()) {
      invalidInput(true);
      return;
    }
    show("draft");
  }

  const visible = queue
    .map((_, i) => i)
    .filter((i) => Boolean(history[i]) === past && (zone < 0 || queue[i]!.zone === zone));
  const active = queue[task]!,
    item = records[focus]!,
    room = rooms[zone],
    results = matches(query, -1, favorites);
  const newActions = [...rooms.map((r) => [r.title, r.href] as const), ...more];
  const start = (index: number) => {
    const [label, url] = newActions[index]!;
    if (index === 4) {
      show(null);
      document.getElementById("wx-ask-input")?.focus();
      return;
    }
    go(url, label);
  };
  const openRoom = () => {
    if (room) go(room.href, room.title);
  };
  function sheet(): ReactNode {
    switch (pane) {
      case "help":
        return (
          <>
            <p>BoardX 创新团队 · 设计预览</p>
            <p>成员、会议和 AI 均为模拟。本次工作只保留到页面刷新前。用一条聊天证据和一份会议决定培育共创树。</p>
            <button className="wx-btn" data-testid="team-detail" onClick={() => show("members")}>
              查看在线成员
            </button>
          </>
        );
      case "scope":
        return (
          <div className="wx-list">
            {["暂不关联项目", ...rooms.map((r) => r.name)].map((name, i) => (
              <button
                key={name}
                data-testid={"scope-" + i}
                onClick={() => {
                  invalidInput(false);
                  limit(i - 1);
                  show(null);
                }}
              >
                <FolderOpen size={18} />
                <span>{name}</span>
                {i === scope + 1 && <Check size={16} />}
              </button>
            ))}
          </div>
        );
      case "new":
        return (
          <div className="wx-list">
            {newActions.map(([name], i) => {
              const Icon = i < rooms.length ? roomIcons[i]! : more[i - rooms.length]![2];
              return (
                <button key={name} data-testid={"create-" + i} onClick={() => start(i)}>
                  <Icon size={18} />
                  <span>{name}</span>
                  <ArrowUpRight size={16} />
                </button>
              );
            })}
          </div>
        );
      case "members":
        return (
          <div className="wx-list">
            {membersFor(zone).map((i) => {
              const person = people[i]!,
                at = rooms.findIndex((r) => r.members.some((m) => m === i));
              return (
                <button
                  key={i}
                  data-testid={"member-" + i}
                  onClick={() => {
                    select(at);
                    show(null);
                  }}
                >
                  <Face id={i} />
                  <span>
                    {person[0]} · {person[1]}
                    <small>{rooms[at]!.name}</small>
                  </span>
                  <ArrowRight size={16} />
                </button>
              );
            })}
          </div>
        );
      case "search":
        return (
          <>
            <input
              className="wx-query"
              data-testid="query"
              aria-label="搜索"
              autoFocus
              value={query}
              placeholder="搜索标题、成员或内容"
              onChange={(e) => find(e.target.value)}
            />
            <div className="wx-list">
              {results.length ? (
                results.map((i) => (
                  <button key={i} data-testid={"result-" + i} onClick={() => choose(i)}>
                    <FolderOpen size={18} />
                    <span>
                      {records[i]!.title}
                      <small>
                        {records[i]!.type} · {records[i]!.time}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))
              ) : (
                <div className="wx-empty" data-testid="empty">
                  没有匹配的记录。试试「访谈」或「苏晴」。
                </div>
              )}
            </div>
          </>
        );
      case "item":
        return (
          <>
            <div className="wx-preview">
              <Artifact kind={focus} />
            </div>
            <p className="wx-line">
              <Face id={item.who} />
              {people[item.who][0]} · {item.type} · {item.time}
            </p>
            <p>{item.note}</p>
            {focus !== 2 && history[item.zone] && <p className="wx-confirmed">已记录 · {history[item.zone]}</p>}
            <div className="wx-actions">
              <button
                className="wx-btn"
                data-testid="resume"
                onClick={() => go(focus === 0 ? rooms[0].href : item.href, focus === 0 ? rooms[0].title : item.title)}
              >
                进入{focus === 0 ? "工作坊" : item.type}
                <ArrowRight size={16} />
              </button>
              <button
                className="wx-text"
                data-testid="ask-about"
                onClick={() => {
                  select(item.zone);
                  write("整理「" + item.title + "」的下一步", item.zone);
                  invalidInput(false);
                  show("draft");
                }}
              >
                <Sparkles size={15} />
                交给 AI
              </button>
            </div>
          </>
        );
      case "review":
        return (
          <>
            <p className="wx-line">
              <Face id={task === 0 ? 0 : -1} />
              {active.by} · {active.source}
            </p>
            <h3>{active.title}</h3>
            <p>{evidence[task]}</p>
            <div className="wx-insight">
              <Sparkles size={16} />
              {verdicts[task]}
            </div>
            {task === 0 ? (
              <div className="wx-list">
                {options.map((name, i) => (
                  <button data-testid={"option-" + i} key={i} aria-pressed={choice === i} onClick={() => option(i)}>
                    <span>{name}</span>
                    {choice === i && <Check size={16} />}
                  </button>
                ))}
              </div>
            ) : null}
            <small>仅记录本次选择，不会向团队发送消息。</small>
            <div className="wx-actions">
              <button
                className="wx-btn"
                data-testid="confirm-review"
                onClick={() =>
                  acknowledge(
                    task === 0
                      ? "先验证" + options[choice]
                      : task === 1
                        ? "限定售后工单，两周后复盘"
                        : "已读摘要，下一次访谈验证",
                  )
                }
              >
                {["确认选择", "限定为售后工单", "标为已读"][task]}
              </button>
              <button className="wx-text" data-testid="check-source" onClick={() => choose(active.kind)}>
                打开原始材料 <ArrowRight size={15} />
              </button>
            </div>
          </>
        );
      case "sent":
        return (
          <>
            <div className="wx-confirmed">
              <Check size={18} />
              {history[task]}
            </div>
            <p>已记入「{active.source}」的演示记录。可以从首页的「已处理」重新查看。</p>
            <div className="wx-actions">
              <button
                className="wx-btn"
                data-testid="follow-up"
                onClick={() => go(rooms[task]!.href, rooms[task]!.title)}
              >
                进入{["工作坊", "项目", "研究"][task]} <ArrowRight size={16} />
              </button>
              <button className="wx-text" data-testid="return-home" onClick={() => show(null)}>
                回到首页
              </button>
            </div>
          </>
        );
      case "draft":
        return (
          <>
            <p>{scope < 0 ? "新对话" : rooms[scope]!.name} · 仅预填，不自动发送</p>
            <textarea
              value={prompt}
              maxLength={1950}
              data-testid="draft-text"
              aria-label="草稿"
              onChange={(e) => {
                write(e.target.value);
                keep("");
              }}
            />
            <div className="wx-actions">
              <button
                data-testid="open-chat"
                className="wx-btn"
                disabled={!prompt.trim()}
                onClick={() => {
                  const url = draftUrl(prompt, scope);
                  if (url) go(url, "AI 对话");
                }}
              >
                在对话中打开 <ArrowRight size={15} />
              </button>
              <button
                data-testid="keep-draft"
                disabled={!prompt.trim()}
                className="wx-text"
                onClick={() => {
                  keep(prompt);
                  show(null);
                }}
              >
                保留在首页
              </button>
            </div>
          </>
        );
      default:
        return null;
    }
  }
  return (
    <div className="wx-home" data-testid="spatial-home">
      <header className="wx-head">
        <div>
          <Image width={119} height={34} className="wx-logo" src="/workspacex-logo.png" alt="WorkSpaceX" />
          <span className="wx-sep" />
          <button data-testid="my-team" className="wx-org" onClick={() => show("help")}>
            BoardX 创新团队
            <ChevronDown size={14} />
          </button>
          <span className="wx-hint">设计预览</span>
        </div>
        <div>
          <button data-testid="search" className="wx-search" aria-label="搜索工作" onClick={search}>
            <Search size={16} />
            <span>搜索工作</span>
            <kbd>⌘ K</kbd>
          </button>
          <button
            className="wx-icon nx-notice"
            data-testid="inbox"
            aria-label={"通知，" + team.remaining + " 条未读"}
            onClick={() => team.visit("notifications")}
          >
            {team.config.quiet ? <BellOff size={19} /> : <Bell size={19} />}
            {!team.config.quiet && team.remaining > 0 && <b>{team.remaining}</b>}
          </button>
          <button className="wx-btn" data-testid="create" onClick={() => show("new")}>
            <Plus size={17} />
            新建
          </button>
        </div>
      </header>
      <main className="wx-main">
        <div className="wx-welcome">
          <div className="nx-greeting">
            <h1>
              你好，usamshen <Sun className="wx-sun" size={24} />
            </h1>
          </div>
          <div className="wx-actions nx-actions">
            <button className="wx-quick" data-testid="start-chat" onClick={() => team.visit("chat", team.index)}>
              <MessageSquare size={16} />
              团队消息
            </button>
            <button className="wx-quick" data-testid="start-meet" onClick={() => team.visit("meet", team.index)}>
              <Video size={17} />
              视频会议
            </button>
            <button className="wx-quick" data-testid="space-settings" onClick={() => team.visit("spaces")}>
              <SlidersHorizontal size={16} />
              配置空间
            </button>
          </div>
        </div>
        {preview ? (
          <section
            data-testid={preview === "loading" ? "loading" : preview === "empty" ? "empty" : "state-" + preview}
            className="wx-placeholder"
          >
            <h2>{states[preview][0]}</h2>
            <p>{states[preview][1]}</p>
            <button
              className="wx-btn"
              data-testid="recover"
              onClick={() => {
                state(null);
                if (preview === "empty") show("new");
              }}
            >
              {preview === "empty" ? "新建" : preview === "unavailable" ? "重试" : "返回设计预览"}
            </button>
          </section>
        ) : (
          <>
            <div className="wx-pair">
              <div className={"wx-suite nx-look-" + team.config.preset} data-testid="studio-suite">
                <div className="nx-top">
                  <div className="nx-segment">
                    <button
                      data-testid="mode-team"
                      aria-pressed={!personal}
                      onClick={() => {
                        team.switchMode("team");
                        invalidInput(false);
                      }}
                    >
                      <UsersRound size={16} />
                      团队
                    </button>
                    <button
                      data-testid="mode-personal"
                      aria-pressed={personal}
                      onClick={() => {
                        team.switchMode("personal");
                        invalidInput(false);
                      }}
                    >
                      <UserRound size={15} />
                      个人
                    </button>
                  </div>
                  <button className="nx-preset" data-testid="switch-space" onClick={() => team.visit("spaces")}>
                    {preset.name}
                    <ChevronDown size={15} />
                  </button>
                  {personal && team.config.quiet ? (
                    <span className="nx-focus-state">
                      <BellOff size={15} />
                      专注中
                    </span>
                  ) : null}
                </div>
                <TeamMap
                  session={team}
                  progress={level(team.mission)}
                  zone={zone}
                  select={select}
                  roster={() => show("members")}
                  open={openRoom}
                />
                <div className="wx-composer">
                  <form
                    data-testid="composer"
                    onSubmit={(e) => {
                      e.preventDefault();
                      ask();
                    }}
                  >
                    <Sparkles size={20} />
                    <input
                      id="wx-ask-input"
                      data-testid="ask-input"
                      aria-label="和 AI 协作"
                      maxLength={1950}
                      value={prompt}
                      placeholder={
                        invalid
                          ? "请先写下问题"
                          : personal
                            ? "写下个人思路，AI 会先起草…"
                            : scope < 0
                              ? "想和 AI 一起完成什么？"
                              : "让 AI 帮你整理" + rooms[scope]!.name + "…"
                      }
                      aria-invalid={invalid}
                      onChange={(e) => {
                        write(e.target.value);
                        keep("");
                        invalidInput(false);
                      }}
                    />
                    <button
                      type="button"
                      data-testid="context"
                      className="wx-context"
                      aria-label="选择工作范围"
                      onClick={() => show("scope")}
                    >
                      <FolderOpen size={16} />
                      <span>{scope < 0 ? "关联项目" : rooms[scope]!.name}</span>
                      <ChevronDown size={13} />
                    </button>
                    <button type="submit" data-testid="draft" aria-label="准备协作草稿" className="wx-send">
                      <PenLine size={16} />
                      <span>起草</span>
                    </button>
                  </form>
                  {invalid ? (
                    <div data-testid="err-prompt" role="alert">
                      请写下你想和 AI 一起做的事。
                    </div>
                  ) : draft ? (
                    <div role="status">草稿已保留到本次页面关闭前</div>
                  ) : null}
                </div>
              </div>
              <div className="nx-side">
                {team.config.showGame ? (
                  <MissionStrip session={team} />
                ) : (
                  <button
                    className="nx-progress"
                    data-testid="challenge"
                    onClick={() => team.visit("quest", team.index)}
                  >
                    查看{rooms[team.index]!.name}的协作记录
                    <ArrowRight size={16} />
                  </button>
                )}
                <aside className="wx-tasks" data-testid="tasks">
                  <header>
                    <h2>
                      {past ? "已处理" : "待我处理"}
                      <b>{visible.length}</b>
                    </h2>
                    <button className="wx-text" data-testid="history" onClick={() => archive(!past)}>
                      {past ? <Inbox size={15} /> : <Clock3 size={15} />}
                      {past ? "待处理" : "已处理"}
                    </button>
                  </header>
                  {visible.length ? (
                    visible.map((i) => {
                      const t = queue[i]!;
                      return (
                        <button key={i} data-testid={"task-" + i} onClick={() => handle(i)} className="wx-task">
                          <Face id={i === 0 ? 0 : -1} />
                          <span className="wx-body">
                            <span className="wx-who">
                              {t.by}
                              <small>{t.time}</small>
                            </span>
                            <strong>{history[i] ?? t.title}</strong>
                            <small>{t.source}</small>
                          </span>
                          <ChevronRight size={16} />
                        </button>
                      );
                    })
                  ) : (
                    <div className="wx-empty" data-testid="empty">
                      {past ? "还没有处理记录" : "这里的工作已处理完"}
                      <button
                        className="wx-link"
                        data-testid="back-inbox"
                        onClick={() => {
                          archive(!past);
                          select(-1);
                        }}
                      >
                        {past ? "查看待办" : "查看记录"}
                      </button>
                    </div>
                  )}
                  {room && visible.length > 0 ? (
                    <div className="wx-brief" data-testid="room-brief">
                      <strong>{past ? "协作记录" : "为什么需要你"}</strong>
                      <p>{past ? history[zone] : evidence[zone]}</p>
                      <button className="wx-link" data-testid="jump-review" onClick={() => handle(zone)}>
                        {past ? "查看记录" : queue[zone]!.action}
                        <ArrowRight size={14} />
                      </button>
                    </div>
                  ) : null}
                  {zone >= 0 ? (
                    <button className="wx-text wx-all" data-testid="clear-room" onClick={() => select(-1)}>
                      <X size={14} />
                      取消空间筛选
                    </button>
                  ) : null}
                </aside>
              </div>
            </div>
            <ContinueWork
              favorites={favorites}
              toggle={(i) => save((f) => (f.includes(i) ? f.filter((n) => n !== i) : [i, ...f]))}
              choose={choose}
              zone={zone}
              all={search}
            />
          </>
        )}
      </main>
      {dialog ? (
        <MissionPanel session={team} route={go} />
      ) : pane ? (
        <Sheet title={pane === "item" ? item.title : titles[pane]} close={() => show(null)}>
          {sheet()}
        </Sheet>
      ) : null}
    </div>
  );
}
