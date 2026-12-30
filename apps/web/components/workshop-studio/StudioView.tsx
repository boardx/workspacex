import { useEffect, useRef, useState } from "react";
import {
  Armchair,
  ArrowLeft,
  Box,
  Check,
  Compass,
  Focus,
  Layers3,
  MapPin,
  Minus,
  MousePointer2,
  Network,
  Plus,
  Presentation,
  Route,
  Scan,
  StickyNote,
  Table2,
  X,
} from "lucide-react";
import { openSpace, type Mark, type View } from "./space";
import { Surface } from "./Surface";
import { spaces, zoneStep, testTurn, type Session } from "./workshop-model";

const icons = [Armchair, StickyNote, Table2, Presentation];
const tips = [
  "从访谈中挑一条要核对的观察。",
  "把停顿和重量分开，比较两份记录。",
  "让团队提出不同的方案，选择一项试验。",
  "改变模型的一个条件，看看转角还剩多少余量。",
];
export interface SceneProps {
  data: Session;
  phase: number;
  focus: number;
  showFlow: boolean;
  focusZone: (i: number) => void;
  showRecord: () => void;
  pause: () => void;
  pin: Mark | null;
  mark: (m: Mark | null) => void;
  testing: boolean;
  select: (n: number) => void;
  ai: boolean;
  setAI: (flag: boolean) => void;
}
export function StudioView({
  data,
  phase,
  focus,
  showFlow,
  focusZone,
  showRecord,
  pause,
  pin,
  mark,
  testing,
  select,
  ai,
  setAI,
}: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null),
    tags = useRef<HTMLDivElement>(null);
  const api = useRef<ReturnType<typeof openSpace>>();
  const [people, setPeople] = useState(true),
    [names, setNames] = useState(true);
  const [marking, setMarking] = useState(false),
    [top, setTop] = useState(false),
    [layers, setLayers] = useState(false);
  const [flat, setFlat] = useState(false);
  const prefs: View = {
    phase,
    focus,
    run: data.step >= 8 ? data.attempts.length : 0,
    stop: testTurn(data.spec).stop,
    width: data.spec.width,
    depth: data.spec.depth,
    flow: showFlow,
    ai: ai && data.step >= 3,
    showPeople: people,
    marking,
    pin,
  };
  const requests = useRef({ prefs, focusZone, pause, mark });
  requests.current = { prefs, focusZone, pause, mark };
  useEffect(() => {
    if (!canvas.current || !tags.current) return;
    const q = requests.current;
    try {
      if (
        !canvas.current.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" })
      ) {
        setFlat(true);
        return;
      }
      api.current = openSpace(
        canvas.current,
        Array.from(tags.current.children) as HTMLElement[],
        q.prefs,
        (i) => {
          requests.current.pause();
          requests.current.focusZone(i);
          setTop(false);
        },
        (p) => {
          requests.current.mark(p);
          setMarking(false);
        },
        () => {
          requests.current.pause();
          setTop(false);
        },
      );
    } catch (e) {
      console.warn("3D 视图不可用", e);
      setFlat(true);
    }
    return () => {
      api.current?.dispose();
      api.current = undefined;
    };
  }, []);
  useEffect(() => {
    api.current?.set(requests.current.prefs);
  });
  useEffect(() => {
    if (focus !== -1) setTop(false);
    setMarking(false);
    setLayers(false);
  }, [focus, phase]);
  const active = zoneStep[phase]!;
  function reset() {
    setTop(false);
    focusZone(-1);
    api.current?.aim(-1);
    setLayers(false);
    setMarking(false);
  }
  function visit(i: number) {
    pause();
    focusZone(i);
    api.current?.aim(i);
    setTop(false);
    setLayers(false);
  }
  const options = [
    { name: "区域标签", val: names, toggle: () => setNames(!names) },
    { name: "团队成员", val: people, toggle: () => setPeople(!people) },
    { name: "AI 路径覆片", val: ai, toggle: () => setAI(!ai) },
  ];
  return (
    <div className="scene-root" data-testid="studio-scene">
      <canvas
        ref={canvas}
        tabIndex={0}
        data-testid="studio-canvas"
        aria-label="三维工作室，用左右方向键旋转，加减键缩放，Home 复位"
        className={marking ? "marking" : ""}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight")
            api.current?.rotate(e.key === "ArrowLeft" ? 0.22 : -0.22);
          if (e.key === "Home") reset();
          if (e.key === "+" || e.key === "=") api.current?.zoom(1.2);
          if (e.key === "-") api.current?.zoom(0.82);
          if (e.key === "Escape") setMarking(false);
        }}
      />
      <div ref={tags} className="anchors" hidden={flat}>
        {spaces.map((label, i) => {
          const Icon = icons[i]!;
          return (
            <button
              key={i}
              data-testid={"place-" + i}
              style={{ visibility: names ? "visible" : "hidden" }}
              className={"place " + (i === active ? "here" : "")}
              onClick={() => visit(i)}
            >
              <Icon size={15} />
              {label}
            </button>
          );
        })}
        <button
          className="place pin"
          hidden={!pin}
          data-testid="studio-remove-mark"
          onClick={() => {
            pause();
            mark(null);
          }}
          title="移除我的标记"
        >
          <MapPin size={14} />
          我的标记
          <X size={12} />
        </button>
        <div className="work-surface" data-testid="shared-material" hidden>
          <Surface s={data} ai={ai} select={select} testing={testing} />
        </div>
      </div>
      {!flat && (
        <div className="view-options surface">
          <button data-testid="studio-overview" className={!top ? "pressed" : ""} onClick={reset}>
            <Box size={16} />
            3D 空间
          </button>
          <button
            data-testid="studio-top"
            className={top ? "pressed" : ""}
            onClick={() => {
              pause();
              focusZone(-1);
              setTop(true);
              requestAnimationFrame(() => api.current?.top());
            }}
          >
            <Scan size={16} />
            俯视
          </button>
        </div>
      )}
      {!flat && (
        <div className="toolbox surface">
          <button
            data-testid="studio-select"
            className={!marking && !layers && !showFlow ? "pressed" : ""}
            title="浏览空间"
            onClick={reset}
          >
            <MousePointer2 size={19} />
          </button>
          <button
            data-testid="studio-mark"
            className={marking ? "pressed" : ""}
            title="添加空间标记"
            onClick={() => {
              pause();
              setLayers(false);
              setMarking(!marking);
            }}
          >
            <MapPin size={19} />
          </button>
          <button
            data-testid="studio-layers"
            className={layers ? "pressed" : ""}
            title="显示图层"
            onClick={() => {
              setLayers(!layers);
              setMarking(false);
            }}
          >
            <Layers3 size={19} />
          </button>
          <button
            data-testid="studio-flow-map"
            className={showFlow ? "pressed" : ""}
            title="显示协作流动"
            onClick={() => {
              reset();
              showRecord();
            }}
          >
            <Network size={19} />
          </button>
        </div>
      )}
      {layers && (
        <div className="popup layers" data-testid="layer-options">
          <div className="flex-row">
            <b>可见图层</b>
            <button data-testid="close-layers" aria-label="关闭图层" onClick={() => setLayers(false)}>
              <X size={16} />
            </button>
          </div>
          {options.map((o, i) => (
            <button
              className="menu-item"
              key={o.name}
              aria-pressed={o.val}
              data-testid={"layer-" + i}
              onClick={o.toggle}
            >
              {o.name}
              {o.val ? <Check size={17} /> : <Minus size={17} />}
            </button>
          ))}
          <small>AI 路径在整理证据后可用</small>
        </div>
      )}
      {!flat && (
        <div className="zoom-tools surface">
          <button title="放大" data-testid="studio-plus" onClick={() => api.current?.zoom(1.25)}>
            <Plus size={18} />
          </button>
          <button title="缩小" data-testid="studio-minus" onClick={() => api.current?.zoom(0.8)}>
            <Minus size={18} />
          </button>
          <button title="回到全景" data-testid="studio-reset" onClick={reset}>
            <Focus size={18} />
          </button>
        </div>
      )}
      {flat ? (
        <div className="flat" data-testid="studio-flat">
          <b>工作坊空间</b>
          <p>当前浏览器未启用 WebGL 2，可使用区域列表参与。</p>
          {spaces.map((name, i) => (
            <button className="option" key={name} data-testid={"flat-" + i} onClick={() => visit(i)}>
              {name} · {tips[i]}
            </button>
          ))}
        </div>
      ) : marking ? (
        <button className="scene-tip" data-testid="cancel-mark" onClick={() => setMarking(false)}>
          <MapPin size={16} />
          点击物件放置标记
          <X size={15} />
        </button>
      ) : testing ? (
        <div className="scene-tip" data-testid="trial-live">
          <Route size={16} />
          正在试推 · 第 {data.attempts.length} 次
        </div>
      ) : focus >= 0 ? (
        <button className="scene-tip" data-testid="leave-focus" onClick={reset}>
          <ArrowLeft size={16} />
          返回全景<span>{spaces[focus]}</span>
        </button>
      ) : showFlow ? (
        <div className="scene-tip" data-testid="flow-legend">
          <Network size={16} />
          观察 → 证据 → 方案 → 试推
        </div>
      ) : (
        <span className="scene-instruction">
          <Compass size={15} />
          拖动旋转<span>·</span>滚轮缩放<span>·</span>点击区域进入
        </span>
      )}
      {focus >= 0 && !testing && !marking && !flat && (
        <div className="area-info surface" data-testid="area-info">
          <button title="关闭" data-testid="area-close" onClick={reset}>
            <X size={16} />
          </button>
          <b>{spaces[focus]}</b>
          <small>{tips[focus]}</small>
        </div>
      )}
    </div>
  );
}
