import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheckBig,
  Download,
  Flower2,
  Leaf,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Sprout,
  UserRoundCheck,
  Video,
} from "lucide-react";
import {
  awards,
  brief,
  choices,
  flags,
  initialBudget,
  level,
  missions,
  milestones,
  nextAction,
  regionUpdates,
  stages,
  type Tool,
} from "./mission";
import type { TeamSession } from "./use-collaboration";
import { rooms } from "./home-model";
import { Face, Sheet } from "./shared";
import { Communication } from "./Communication";
import { Spaces } from "./Spaces";
import "./missions.css";
const icons = [MessageCircle, Video, Sparkles, UserRoundCheck] as const;
const titles: Record<Tool, string> = {
  chat: "团队消息",
  meet: "视频会议",
  notifications: "通知",
  spaces: "空间设置",
  quest: "共创挑战",
  ai: "核对方案",
  assign: "确认交接",
  complete: "共创记录",
};
const actions: Record<Tool, string> = {
  chat: "去聊天找证据",
  meet: "开会选方案",
  ai: "核对风险",
  assign: "指定复核人",
  complete: "查看成果",
  notifications: "查看通知",
  quest: "查看挑战",
  spaces: "配置空间",
};
type Route = (href: string, label: string) => void;

export function MissionStrip({ session: s, practice }: { session: TeamSession; practice?: "zh" | "en" }) {
  const done = level(s.mission);
  return (
    <button className="nx-strip" data-testid="challenge" onClick={() => s.visit("quest", s.index)}>
      <span className="nx-leaf">{done === 4 ? <Flower2 size={24} /> : <Sprout size={23} />}</span>
      <span className="nx-topic">
        <small>
          {practice === "en"
            ? "Practice in Chinese"
            : (practice ? "示例练习 · " : "") + (done === 4 ? "已完成" : "共创挑战")}{" "}
          · {done}/4
        </small>
        <strong>{practice === "en" ? "Team challenge" : missions[s.index]!.title}</strong>
      </span>
      <span className="nx-dots">
        {flags(s.mission).map((ok, i) => (
          <i key={i} className={ok ? "nx-filled" : ""} />
        ))}
      </span>
      <ChevronRight size={16} />
    </button>
  );
}

function Quest({ session: s }: { session: TeamSession }) {
  const m = s.mission,
    project = missions[s.index]!,
    next = nextAction(m);
  const rows = [
    m.evidence || project.note,
    m.decision || "比较两种方案，留下会议结论",
    m.analysis === "pair"
      ? "两位 AI 已交叉核对"
      : m.analysis === "single"
        ? "AI 已整理，反例由人核对"
        : m.analysis === "human"
          ? "已人工核对风险"
          : "检查证据与方案中的矛盾",
    m.assignee ? "已指定 " + m.assignee : "指定一位同事验证结果",
  ];
  return (
    <>
      <div className="nx-reward">
        <Sprout size={26} />
        <div>
          <strong>{project.title}</strong>
          <small>
            {s.config.showGame ? "共创树 · " + awards[level(m)] + " · " + level(m) + "/4" : "项目记录"}　
            {rooms[s.index]!.name}
          </small>
        </div>
      </div>
      <div className="nx-flow">
        {rows.map((row, i) => {
          const ok = flags(m)[i],
            Icon = icons[i]!,
            key = stages[i]!;
          const locked = (i === 3 && !m.analysis) || (i === 2 && (!m.evidence || !m.decision));
          return (
            <button
              key={i}
              className={ok ? "nx-ok" : ""}
              disabled={locked}
              data-testid={"milestone-" + i}
              onClick={() => s.visit(i === 3 && ok ? "complete" : key)}
            >
              {ok ? <CircleCheckBig size={21} /> : <Icon size={21} />}
              <span>
                <strong>{milestones[i]}</strong>
                <small>{locked ? (i === 2 ? "先收集证据、选定方案" : "完成风险核对后可交接") : row}</small>
              </span>
              <ChevronRight size={16} />
            </button>
          );
        })}
      </div>
      <small>同一份成果只记录一次。更换证据或结论后，需要重新核对和交接。</small>
      <button className="wx-btn" data-testid="next-challenge" onClick={() => s.visit(next)}>
        {actions[next]} <ArrowRight size={15} />
      </button>
    </>
  );
}
function Analysis({ session: s }: { session: TeamSession }) {
  const m = s.mission,
    p = missions[s.index]!;
  const [kind, pick] = useState<"single" | "pair">(s.budget >= 2 ? "pair" : "single");

  return (
    <>
      <div className="nx-facts">
        <strong>{p.title}</strong>
        <small>采纳的证据</small>
        {m.evidence}
        <small>会议决定</small>
        {m.decision}
      </div>
      {!m.analysis ? (
        <>
          <p>
            只使用上面两条材料。每次模拟分配 {initialBudget} 点，三个项目共用，目前剩余 {s.budget} 点。
          </p>
          <div className="nx-cost">
            {(["single", "pair"] as const).map((k, i) => (
              <button
                key={k}
                data-testid={"cost-" + k}
                aria-pressed={kind === k}
                disabled={s.budget < i + 1}
                onClick={() => {
                  pick(k);
                }}
              >
                <strong>
                  {i ? "双 AI 复核" : "单 AI 整理"} · {i + 1} 点
                </strong>
                <small>{i ? "整理后交给另一位 AI 找反例" : "只提炼要点，人工检查风险"}</small>
              </button>
            ))}
          </div>
          <small>点数仅用于演示资源取舍，不代表真实模型费用。不会调用外部服务。</small>
          {s.budget > 0 && (
            <button className="wx-btn" data-testid="run-review" onClick={() => s.review(kind)}>
              <Sparkles size={15} />
              运行模拟 · 使用 {kind === "pair" ? 2 : 1} 点
            </button>
          )}
          <details open={!s.budget}>
            <summary style={{ cursor: "pointer" }}>自行核对 · 不使用点数</summary>
            <p>{p.counter}</p>
            <button className="wx-text" data-testid="manual-review" onClick={() => s.review("human")}>
              我已人工核对风险
            </button>
          </details>
        </>
      ) : (
        <>
          {m.analysis !== "human" ? (
            <div className="nx-inspect">
              <strong>
                <Sparkles size={17} />
                整理 AI
              </strong>
              {p.verify}
            </div>
          ) : null}
          {m.analysis === "pair" ? (
            <span className="nx-transfer">
              <ArrowDown size={14} />
              证据、方案与摘要交给复核 AI
            </span>
          ) : null}
          <div className="nx-inspect check">
            <strong>
              <ShieldCheck size={17} />
              {m.analysis === "pair" ? "复核 AI · 反例" : "人工检查要点"}
            </strong>
            {p.counter}
          </div>
          <small>剩余 {s.budget} 点 · 此次判断由人确认。重新查看不会扣点。</small>
          <button
            className="wx-btn"
            data-testid="check-done"
            onClick={() => s.visit(m.assignee ? "complete" : "assign")}
          >
            {m.assignee ? "查看成果" : "我已核对，准备交接"}
          </button>
        </>
      )}
    </>
  );
}
function Assign({ session: s }: { session: TeamSession }) {
  const names = choices(s.index),
    [owner, pick] = useState(names[0]!);
  return (
    <>
      <h3>{missions[s.index]!.title}</h3>
      <p>{s.mission.decision}</p>
      <div className="nx-inspect check">{missions[s.index]!.next}</div>
      <strong>谁来做下一次验证？</strong>
      <div className="wx-list">
        {names.map((n, i) => (
          <button key={n} data-testid={"assign-" + i} aria-pressed={owner === n} onClick={() => pick(n)}>
            <Face id={rooms[s.index]!.members[i]!} />
            <span>{n}</span>
            {owner === n && <Check size={17} />}
          </button>
        ))}
      </div>
      <small>交接单只包含选中的证据、方案和验证要点。本地模拟不会发送消息。</small>
      <button className="wx-btn" data-testid="accept-handoff" onClick={() => s.assign(owner)}>
        确认交给{owner}
      </button>
    </>
  );
}
function Complete({ session: s, go }: { session: TeamSession; go: Route }) {
  const m = s.mission,
    text = brief(s.index, m);
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.download = rooms[s.index]!.name + "-交接单.txt";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <>
      <div className="nx-reward" data-testid="achievement">
        {s.config.showGame ? <Flower2 size={36} /> : <Check size={26} />}
        <div>
          <strong>{s.config.showGame ? "共创树开花了" : "交接已完成"}</strong>
          <small>{m.assignee} 将接手验证 · 模拟</small>
        </div>
      </div>
      <div className="nx-document">{text}</div>
      <div className="wx-actions">
        <button className="wx-btn" data-testid="download-mission" onClick={download}>
          <Download size={16} />
          导出交接单
        </button>
        <button
          className="wx-text"
          data-testid="project-verify"
          onClick={() => go(rooms[s.index]!.href, rooms[s.index]!.title)}
        >
          去{rooms[s.index]!.name}
          <ArrowRight size={14} />
        </button>
      </div>
    </>
  );
}
function Notifications({ session: s, go }: { session: TeamSession; go: Route }) {
  return (
    <>
      <div className="nx-bar">
        <strong>{s.remaining} 条未读</strong>
        <button className="wx-text" data-testid="read-all" onClick={() => s.mark([0, 1, 2])}>
          <CheckCheck size={15} />
          全部已读
        </button>
      </div>
      <div className="nx-flow">
        {regionUpdates.map(({ name, action, target }, i) => (
          <button data-testid={"inbox-" + i} key={i} onClick={() => s.visit(target, i)}>
            <Face id={[0, 2, -1][i]!} />
            <span>
              <strong>
                {name} · {action}
              </strong>
              <small>
                {rooms[i]!.name} · {s.read.includes(i) ? "已读" : "未读"}
              </small>
            </span>
            {!s.read.includes(i) && <i />}
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      {s.bell.map((t, i) => (
        <div key={i} className="nx-reward">
          <Check size={16} />
          {t}
        </div>
      ))}
      <small>
        {s.config.quiet ? "专注中，提醒已静音，内容仍可查看。" : "打开提醒会定位对应项目。已读状态不会改变任务进度。"}
      </small>
      <button className="wx-text" data-testid="app-inbox" onClick={() => go("/inbox", "通知中心")}>
        <Bell size={15} />
        打开 WorkSpaceX 通知中心
      </button>
    </>
  );
}
export function MissionPanel({
  session: s,
  route,
  practice = false,
}: {
  session: TeamSession;
  route: Route;
  practice?: boolean;
}) {
  const panel = s.panel;
  if (!panel) return null;
  const go: Route = (url, label) => {
    s.visit(null);
    route(url, label);
  };
  return (
    <Sheet
      key={panel}
      title={
        practice ? "示例练习 · " + titles[panel] : panel === "quest" && !s.config.showGame ? "项目进展" : titles[panel]
      }
      close={() => s.visit(null)}
    >
      {practice && <p>在示例中练习协作。进度仅保留在当前页面，不会通知同事、分派真实任务或调用 AI。</p>}
      {panel === "spaces" ? (
        <Spaces session={s} />
      ) : panel === "notifications" ? (
        <Notifications session={s} go={go} />
      ) : panel === "chat" || panel === "meet" ? (
        <Communication
          mode={panel}
          zone={s.index}
          messages={s.mission.messages}
          onMessage={s.write}
          onRoute={go}
          onComplete={(t) => s.contribute(panel === "chat" ? "evidence" : "decision", t)}
        />
      ) : panel === "ai" ? (
        <Analysis session={s} />
      ) : panel === "assign" ? (
        <Assign session={s} />
      ) : panel === "complete" ? (
        <Complete session={s} go={go} />
      ) : (
        <Quest session={s} />
      )}
    </Sheet>
  );
}
