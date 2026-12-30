import { useRef, useState, useEffect, type ReactNode } from "react";
import {
  UsersRound,
  Sparkles,
  MessageCircle,
  Video,
  ArrowRight,
  Box,
  Check,
  ChevronLeft,
  List,
  Maximize,
  Minimize,
  RotateCcw,
} from "lucide-react";
import { rooms, people } from "./home-model";
import { Face, roomIcons } from "./shared";
import { level, type Layout, type Mode } from "./mission";
import type { TeamSession } from "./use-collaboration";
import type { renderCampus } from "./render";

type SceneProps = {
  areas: readonly { name: string; title?: string; task?: string; signal?: ReactNode }[];
  config: Layout;
  mode: Mode;
  stage: number;
  zh: boolean;
  zone: number;
  select: (x: number) => void;
};

function Campus({ zone, select, fail, config, mode, stage, zh, areas }: SceneProps & { fail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { preset, lowPower } = config;
  const personal = mode === "personal";
  const handle = useRef<ReturnType<typeof renderCampus>>();
  const latest = useRef({ zone, select, fail });
  useEffect(() => {
    latest.current = { zone, select, fail };
  });
  useEffect(() => {
    handle.current?.focus(zone);
  }, [zone]);
  useEffect(() => {
    const canvas = ref.current!;
    let gone = false;
    const lost = () => latest.current.fail();
    canvas.addEventListener("webglcontextlost", lost);
    void import("./render")
      .then(({ renderCampus }) => {
        if (gone) return;
        const tags = Array.from(canvas.parentElement!.querySelectorAll<HTMLElement>(".wx-pin"));
        handle.current = renderCampus(canvas, tags, (i) => latest.current.select(i), {
          preset,
          lowPower,
          personal,
          stage,
        });
        handle.current.focus(latest.current.zone);
      })
      .catch(() => {
        if (!gone) lost();
      });
    return () => {
      gone = true;
      canvas.removeEventListener("webglcontextlost", lost);
      handle.current?.dispose();
      handle.current = undefined;
    };
  }, [preset, lowPower, personal, stage]);
  return (
    <div className="wx-canvas" data-testid="team-map">
      <canvas
        ref={ref}
        data-testid="team-canvas"
        aria-label={
          zh ? "三维空间，拖动旋转或使用区域按钮定位" : "3D workspace. Drag to rotate or select an area below."
        }
      />
      {areas.map((room, i) => {
        const Icon = roomIcons[i]!;
        return (
          <button
            key={i}
            className={"wx-pin wx-tone-" + i}
            data-testid={"place-" + i}
            aria-pressed={zone === i}
            style={{ left: i * 30 + 20 + "%" }}
            onClick={() => select(i)}
          >
            <Icon size={15} />
            <span className="wx-area-name">{room.name}</span>
            {room.signal}
          </button>
        );
      })}
      <button
        aria-label={zh ? "还原视角" : "Reset view"}
        data-testid="map-reset"
        className="wx-reset wx-icon"
        onClick={() => {
          handle.current?.focus(-1);
          select(-1);
        }}
      >
        <RotateCcw size={16} />
      </button>
    </div>
  );
}
export function MapSurface({
  toolbar,
  focus,
  className = "",
  ...scene
}: SceneProps & {
  className?: string;
  toolbar: ReactNode;
  focus: (collapse: () => void) => ReactNode;
}) {
  const { areas, zone, select, zh, mode } = scene;
  const [flat, list] = useState(false),
    [failed, fail] = useState(false),
    [big, expand] = useState(false);
  useEffect(() => {
    if (!big) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) expand(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [big]);
  const room = areas[zone],
    shown = flat || failed;
  return (
    <section
      className={"wx-map " + className + (big ? " wx-wide" : "")}
      data-testid="team-space"
      lang={zh ? "zh-CN" : "en"}
      aria-label={mode === "team" ? (zh ? "团队空间" : "Team space") : zh ? "个人空间" : "Personal space"}
    >
      <header>
        {room ? (
          <button data-testid="all-rooms" className="wx-row" onClick={() => select(-1)}>
            <ChevronLeft size={16} />
            {zh ? "全部空间" : "All areas"}
          </button>
        ) : null}
        {toolbar}
        <div className="wx-view">
          <button
            data-testid="view-3d"
            disabled={failed}
            aria-pressed={!shown}
            aria-label={failed ? (zh ? "设备不支持 3D" : "3D unavailable") : zh ? "三维空间" : "3D view"}
            onClick={() => list(false)}
          >
            <Box size={15} />
            <span>{zh ? "空间" : "3D"}</span>
          </button>
          <button
            data-testid="view-list"
            aria-label={zh ? "列表视图" : "List view"}
            aria-pressed={shown}
            onClick={() => list(true)}
          >
            <List size={16} />
            <span>{zh ? "列表" : "List"}</span>
          </button>
        </div>
        <button
          aria-label={big ? (zh ? "退出全屏" : "Exit fullscreen") : zh ? "展开空间" : "Expand workspace"}
          aria-expanded={big}
          className="wx-icon"
          data-testid="expand-map"
          onClick={() => expand(!big)}
        >
          {big ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
      </header>
      {shown ? (
        <div className="wx-roomlist" data-testid="room-list">
          {areas.map((r, i) => {
            const Icon = roomIcons[i]!;
            return (
              <button
                key={i}
                data-testid={"room-list-" + i}
                aria-pressed={i === zone}
                className={"wx-row wx-tone-" + i}
                onClick={() => select(i)}
              >
                <Icon size={20} />
                <span>
                  <strong>{r.title ?? r.name}</strong>
                  {r.task && <small>{r.task}</small>}
                </span>
                {zone === i ? <Check size={16} /> : <ArrowRight size={17} />}
              </button>
            );
          })}
        </div>
      ) : (
        <Campus key={String(scene.config.lowPower)} {...scene} fail={() => fail(true)} />
      )}
      {room && focus(() => expand(false))}
    </section>
  );
}

export function TeamMap({
  session,
  progress,
  zone,
  select,
  roster,
  open,
}: {
  session: TeamSession;
  progress: number;
  zone: number;
  select: (i: number) => void;
  roster: () => void;
  open: () => void;
}) {
  const { showGame, signals } = session.config;
  const room = rooms[zone];
  const areas = rooms.map((entry, i) => {
    const Signal = [MessageCircle, Video, Sparkles][i]!;
    const current = level(session.missions[i]!);
    const text =
      current === 4
        ? "已交接"
        : current > 0
          ? showGame
            ? current + "/4"
            : "进行中"
          : session.mode === "personal"
            ? ["我的白板", "我的计划", "我的资料"][i]
            : ["讨论中", "待开会", "待复核"][i];
    return {
      ...entry,
      signal: signals && (
        <span className="nx-signal">
          <Signal size={12} />
          <span>{text}</span>
        </span>
      ),
    };
  });
  return (
    <MapSurface
      zone={zone}
      select={select}
      mode={session.mode}
      config={session.config}
      zh
      stage={showGame ? progress : 0}
      areas={areas}
      toolbar={
        session.mode === "team" ? (
          <button data-testid="members" className="wx-people" onClick={roster}>
            <span className="wx-stack">
              {(room?.members ?? [0, 1, 2, 3, 4]).map((i) => (
                <Face key={i} id={i} />
              ))}
            </span>
            <UsersRound className="nx-member-icon" size={16} />
            <span className="wx-online" />
            {room?.members.length ?? people.length} 人在线
          </button>
        ) : null
      }
      focus={(collapse) =>
        room && (
          <div className="wx-focus">
            <div>
              <strong>{room.name}</strong>
              <small>{session.mission.assignee ? "已交接给" + session.mission.assignee : room.task}</small>
            </div>
            <div className="nx-room-actions">
              <button
                className="wx-icon"
                aria-label="项目聊天"
                data-testid="room-chat"
                onClick={() => {
                  collapse();
                  session.visit("chat", zone);
                }}
              >
                <MessageCircle size={18} />
              </button>
              <button
                className="wx-icon"
                aria-label="项目会议"
                data-testid="room-meet"
                onClick={() => {
                  collapse();
                  session.visit("meet", zone);
                }}
              >
                <Video size={19} />
              </button>
              <button
                className="wx-btn"
                data-testid="open-room"
                onClick={() => {
                  collapse();
                  open();
                }}
              >
                进入{zone === 0 ? "工作坊" : zone === 1 ? "项目" : "研究"} <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )
      }
    />
  );
}
