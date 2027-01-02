"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  Download,
  Ellipsis,
  Focus,
  History,
  Lightbulb,
  LocateFixed,
  MapPin,
  MessageCircle,
  Network,
  Pause,
  Play,
  RotateCcw,
  Route,
  Sparkles,
  X,
} from "lucide-react";
import { WorkspaceXWordmark } from "../shell/workspacex-logo";
import { StudioView } from "./StudioView";
import { Steps, Face } from "./Steps";
import {
  stages,
  stagesForStep,
  startOf,
  spaces,
  zoneStep,
  team,
  selectIdea,
  initialSession,
  inputs,
  next,
  flow,
  atWork,
  heads,
  nextActions,
  handoff,
  testResult,
  base,
  type Session,
} from "./workshop-model";
import type { Mark } from "./space";
import "./workshop.css";

const stageIcons = [MessageCircle, Focus, Lightbulb, Box, Route];
type Menu = "" | "help" | "team" | "reset" | "skip";
const variants = {
  loading: ["工作室准备中", "正在布置桌椅和白板。"],
  empty: ["还没有工作材料", "载入 07 号板的访谈与观察后开始。"],
  invalid: ["观察记录有缺项", "请补充访谈编号和原始记录。"],
  unavailable: ["复核助手暂时离线", "本次尚未交给 AI，可恢复本地模拟继续。"],
  forbidden: ["你暂无查看权限", "当前身份不能访问该项目，资料未显示。"],
};
const labels = ["人物", "空间", "信息", "AI"];
function saveText(s: Session) {
  const txt = handoff(s)
    .concat(
      "",
      "历次试推（本地模拟）",
      ...s.attempts.map(
        (d, i) =>
          i +
          1 +
          ". 净宽 " +
          d.width +
          " cm，轮架深 " +
          d.depth +
          " cm，重量 " +
          d.mass +
          " kg。" +
          testResult(d),
      ),
    )
    .join("\n");
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([txt], { type: "text/plain;charset=utf-8" }));
  a.href = url;
  a.download = "Studio-07-交接记录.txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
function sample(index: number) {
  let s = initialSession();
  while (s.step < index && s.step < 10) s = next(s);
  return s;
}
export function WorkshopStudio() {
  const [data, setData] = useState<Session>(initialSession),
    [menu, setMenu] = useState<Menu>("");
  const [preview, setPreview] = useState<keyof typeof variants | null>(null);
  const [ai, setAI] = useState(true);
  const [auto, play] = useState(false),
    [record, setRecord] = useState(false),
    [pace, setPace] = useState(1);
  const [pin, mark] = useState<Mark | null>(null),
    [focus, setFocus] = useState(-1),
    [pending, setPending] = useState(0);
  const [testing, setTesting] = useState(false),
    [replays, replay] = useState(0),
    [fold, collapse] = useState(false);
  const [peek, setPeek] = useState<number | null>(null),
    [furthest, progress] = useState(0);
  const step = data.step,
    phase = stagesForStep[step]!,
    zone = zoneStep[phase]!;
  const bad = data.step === 6 && data.spec[inputs[data.idea]!.key] === base[inputs[data.idea]!.key];
  const dialog = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const state = new URLSearchParams(window.location.search).get("state");
    if (state && Object.hasOwn(variants, state)) setPreview(state as keyof typeof variants);
    if (state === "success") {
      setData(sample(10));
      progress(10);
    }
  }, []);
  useEffect(() => {
    if (menu) {
      play(false);
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [menu]);
  useEffect(() => {
    bodyRef.current?.scrollTo(0, 0);
  }, [record, step, peek]);
  useEffect(() => {
    if (!testing) return;
    const id = setTimeout(() => setTesting(false), 3050);
    return () => clearTimeout(id);
  }, [testing, replays]);
  useEffect(() => {
    if (!auto || step === 10 || bad || testing) return;
    const handle = setTimeout(
      () => {
        const s = next(data);
        setData(s);
        progress(s.step);
        setPeek(null);
        if (s.step === 8) setTesting(true);
        if (s.step === 10) play(false);
        setFocus(s.step < 10 ? zoneStep[stagesForStep[s.step]!]! : -1);
      },
      (step === 4 || step === 9 ? 6300 : 4900) / pace,
    );
    return () => clearTimeout(handle);
  }, [auto, step, data, bad, pace, testing]);
  function pause() {
    play(false);
  }
  function navigate(s: Session, autoFocus = true) {
    pause();
    setData(s);
    progress((n) => Math.max(n, s.step));
    setRecord(false);
    setPeek(null);
    collapse(false);
    setTesting(s.step === 8 && step === 7);
    setFocus(autoFocus && s.step > 0 && s.step < 10 ? zoneStep[stagesForStep[s.step]!]! : -1);
  }
  function change(patch: Partial<Session>) {
    pause();
    setData((s) => ({ ...s, ...patch }));
    progress(step);
  }
  function toStep(n: number) {
    if (bad && n > step) return;
    if (n > furthest) {
      setPending(n);
      setMenu("skip");
      return;
    }
    if (n === step) {
      setFocus(zone);
      setRecord(false);
      return;
    }
    navigate({ ...data, step: n });
  }
  function reset() {
    setMenu("");
    mark(null);
    setAI(true);
    replay(0);
    navigate(initialSession());
    progress(0);
  }
  function showLog(flag: boolean) {
    pause();
    setPeek(null);
    setFocus(-1);
    setRecord(flag);
    collapse(false);
  }
  function forward() {
    if (step === 10) {
      saveText(data);
      return;
    }
    if (step === 9) {
      setPending(10);
      setMenu("skip");
      return;
    }
    navigate(next(data));
  }
  const handlePlay = () => {
    if (auto) {
      pause();
      return;
    }
    if (step === 10) reset();
    setRecord(false);
    setPeek(null);
    collapse(false);
    play(true);
    setFocus(step === 10 ? -1 : zone);
  };
  const now = flow(data, peek ?? step);
  const stepNumber = peek ?? step;
  const zoneCurrent = zoneStep[stagesForStep[stepNumber]!]!;
  if (preview)
    return (
      <div className="ws-studio" data-testid={"preview-" + preview}>
        <div className="flat">
          <h2>{variants[preview][0]}</h2>
          <p>{variants[preview][1]}</p>
          <button className="primary" data-testid="restore-preview" onClick={() => setPreview(null)}>
            载入示例
          </button>
        </div>
      </div>
    );
  return (
    <div className="ws-studio" data-testid="workshop-studio">
      <header className="studio-header">
        <WorkspaceXWordmark className="brand" />
        <span className="divider" />
        <h1>设计思维工作坊</h1>
        <div className="top-actions">
          <button
            className="team-btn"
            data-testid="participants"
            title="模拟参与者"
            onClick={() => setMenu("team")}
          >
            <span className="faces">
              {team.map((p, i) => (
                <Face key={p.name} id={i} />
              ))}
            </span>
            <span className="ai-count">
              <Sparkles size={14} />2 AI
            </span>
          </button>
          <span className="divider" />
          {auto && (
            <button className="speed" data-testid="speed" onClick={() => setPace(pace === 1 ? 2 : 1)}>
              {pace}×
            </button>
          )}
          <button
            className={"play-btn" + (auto ? " playing" : "")}
            data-testid="auto"
            onClick={handlePlay}
            disabled={bad}
          >
            {auto ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            {auto ? "暂停" : step === 10 ? "重新演示" : step > 0 ? "继续演示" : "自动演示"}
          </button>
          <button
            className="menu-btn"
            title="使用说明与重置"
            aria-label="使用说明与重置"
            onClick={() => setMenu("help")}
            data-testid="help"
          >
            <Ellipsis size={22} />
          </button>
        </div>
      </header>
      <div className={"workspace-body" + (fold ? " folded" : "")}>
        <div className="map-column">
          <StudioView
            data={data}
            focus={focus}
            phase={phase}
            focusZone={setFocus}
            showFlow={record}
            showRecord={() => showLog(!record)}
            pause={pause}
            mark={mark}
            pin={pin}
            testing={testing}
            ai={ai}
            setAI={setAI}
            select={(n) => change(selectIdea(data, n))}
            key={replays}
          />
          <nav className="stepper surface" data-testid="steps" aria-label="工作坊阶段">
            {stages.map((name, i) => {
              const Icon = stageIcons[i]!;
              const done = i < phase || step === 10;
              return (
                <button
                  key={i}
                  className={i === phase ? "chosen" : done ? "past" : ""}
                  data-testid={"stage-" + i}
                  aria-current={i === phase ? "step" : undefined}
                  onClick={() => toStep(startOf[i]!)}
                >
                  <span>{done ? <Check size={17} /> : <Icon size={17} />}</span>
                  {name}
                </button>
              );
            })}
          </nav>
        </div>
        <aside className="side" data-testid="side">
          <div className="tabs">
            <button
              data-testid="guide-tab"
              aria-pressed={!record}
              className={!record ? "on" : ""}
              onClick={() => showLog(false)}
            >
              <ClipboardList size={17} />
              工作坊
            </button>
            <button
              data-testid="flow-tab"
              aria-pressed={record}
              className={record ? "on" : ""}
              onClick={() => showLog(true)}
            >
              <Network size={17} />
              流动记录
            </button>
            <button
              className="fold"
              title={fold ? "展开" : "收起"}
              data-testid="fold"
              onClick={() => collapse(!fold)}
            >
              <ChevronDown size={18} />
            </button>
          </div>
          <div ref={bodyRef} className="panel-scroll" data-testid="panel-content">
            {record ? (
              <div key="flow" className="transition-in">
                <div className="phase-line">
                  <b>协作回放</b>
                  <span>{step + 1} 条记录</span>
                </div>
                <h2>工作怎样流动？</h2>
                <div className="flow-detail" data-testid="flow-details">
                  {now.map((row, i) => (
                    <div key={i}>
                      <small>{labels[i]}</small>
                      <span>{row}</span>
                    </div>
                  ))}
                  <button data-testid="track-record" className="text-btn" onClick={() => setFocus(zoneCurrent)}>
                    <LocateFixed size={15} />
                    定位{spaces[zoneCurrent]}
                  </button>
                </div>
                <div className="prompt">
                  <History size={15} />
                  本轮经过
                </div>
                {Array.from({ length: step + 1 }, (_, k) => step - k).map((n) => (
                  <button
                    className={"history-row" + (n === stepNumber ? " current" : "")}
                    key={n}
                    data-testid={"flow-" + n}
                    onClick={() => {
                      setPeek(n);
                      setFocus(-1);
                    }}
                  >
                    <span>{String(n + 1).padStart(2, "0")}</span>
                    <div>
                      <b>{flow(data, n)[0]}</b>
                      <small>{flow(data, n)[2]}</small>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div key={step} className="transition-in" data-testid={"scene-step-" + step}>
                <div className="phase-line">
                  <b>
                    0{phase + 1}　{stages[phase]}
                  </b>
                  <button
                    className="where"
                    data-testid="go-current"
                    onClick={() => setFocus(focus === zone ? -1 : zone)}
                  >
                    <MapPin size={14} />
                    {spaces[zone]}
                  </button>
                </div>
                <h2 aria-live="polite">{heads[step]}</h2>
                <Steps
                  hide={!ai}
                  setHide={(flag) => {
                    pause();
                    setAI(!flag);
                  }}
                  s={data}
                  change={change}
                  navigate={navigate}
                  testing={testing}
                  replay={() => {
                    pause();
                    setFocus(zone);
                    setTesting(true);
                    replay((n) => n + 1);
                  }}
                />
              </div>
            )}
          </div>
          <div className="panel-actions">
            <div className="progress-meta" data-testid="progress">
              <div>
                <span className="pulse" />
                {atWork[step]}
                <small>· 模拟</small>
              </div>
              <span>{step + 1} / 11</span>
            </div>
            <div className="action-row">
              {step > 0 && !record && (
                <button
                  className="back"
                  title={step === 10 ? "重新开始" : "上一步"}
                  data-testid="previous"
                  onClick={() => (step === 10 ? setMenu("reset") : navigate({ ...data, step: step - 1 }))}
                >
                  {step === 10 ? <RotateCcw size={17} /> : <ChevronLeft size={18} />}
                </button>
              )}
              <button
                className="primary"
                data-testid="advance"
                disabled={!record && (testing || bad)}
                onClick={() => (record ? showLog(false) : forward())}
              >
                {record ? "返回工作坊" : testing ? "试推中…" : nextActions[step]}
                {step === 10 && !record ? <Download size={17} /> : <ArrowRight size={17} />}
              </button>
            </div>
          </div>
        </aside>
      </div>
      <dialog
        ref={dialog}
        data-testid="workshop-dialog"
        onCancel={() => setMenu("")}
        aria-label="工作坊选项"
        onClick={(e) => {
          if (e.target === dialog.current) setMenu("");
        }}
      >
        <div className="modal-content">
          <button className="close" aria-label="关闭" data-testid="close-dialog" onClick={() => setMenu("")}>
            <X size={20} />
          </button>
          {menu === "team" ? (
            <>
              <h2>工作坊成员</h2>
              <p>你扮演林夏，其他成员和 AI 由本地脚本模拟。</p>
              {team.map((who, i) => (
                <div className="person" key={i}>
                  <Face id={i} />
                  <b>{who.name}</b>
                  <small>{who.job}</small>
                </div>
              ))}
              <div className="person">
                <Sparkles size={18} />
                整理 AI <small>归纳已授权的证据</small>
              </div>
              <div className="person">
                <Focus size={18} />
                复核 AI <small>独立核对，补充反例</small>
              </div>
            </>
          ) : menu === "help" ? (
            <>
              <h2>在工作室里探索</h2>
              <p>
                拖动旋转，滚轮或双指缩放。点击区域聚焦，用左侧的标记工具在物件上留下位置。选中画布后也可用方向键、加减键与
                Home 键。
              </p>
              <p>
                点击自动演示即可走完五个阶段，随时可暂停接管。流动记录可查看每一步的参与者、空间、材料和 AI
                权限。
              </p>
              <p>所有成员与 AI 回复均为模拟，仅在本页内存中运行。刷新将清空本轮，完成后可导出交接单。</p>
              <button className="option" data-testid="restart" onClick={() => setMenu("reset")}>
                <RotateCcw size={16} />
                重置工作坊
              </button>
            </>
          ) : menu === "reset" ? (
            <>
              <h2>重新开始工作坊？</h2>
              <p>本次观察、标记和试推记录会清空。已经下载的文件会保留。</p>
              <button data-testid="reset-confirm" className="primary" onClick={reset}>
                确认重置
              </button>
            </>
          ) : menu === "skip" ? (
            <>
              <h2>{pending === 10 ? "确认交接？" : "跳到“" + stages[stagesForStep[pending]!] + "”？"}</h2>
              <p>
                {pending === 10
                  ? "脱敏摘要、试推结果和下一步会交给模拟成员" +
                    team[data.owner]!.name +
                    "。你的笔记和原始访谈不随附。"
                  : "将用本地案例补齐中间步骤，保留你已做的选择。不向外部发送任何信息。"}
              </p>
              <button
                className="primary"
                data-testid="confirm-step"
                onClick={() => {
                  let s = data;
                  while (s.step < pending) s = next(s);
                  setMenu("");
                  navigate(s);
                }}
              >
                {pending === 10 ? "确认交接" : "进入这个阶段"}
              </button>
            </>
          ) : null}
        </div>
      </dialog>
    </div>
  );
}
