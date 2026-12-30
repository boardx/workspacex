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

import type { RoomSignal } from "./room-signals";

type SceneProps = {
  signals?: readonly RoomSignal[] | undefined;
  liveSeats?: number;
  areas: readonly {
    beacon?: ReactNode;
    name: string;
    title?: string;
    task?: string;
    purpose?: string;
    signal?: ReactNode;
  }[];
  config: Layout;
  mode: Mode;
  stage: number;
  zh: boolean;
  zone: number;
  select: (x: number) => void;
};

function Campus({
  zone,
  select,
  fail,
  config,
  mode,
  stage,
  zh,
  areas,
  liveSeats,
  signals,
}: SceneProps & { fail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { preset, lowPower } = config;
  const personal = mode === "personal";
  const handle = useRef<ReturnType<typeof renderCampus>>();
  const latest = useRef({ zone, select, fail, signals });
  useEffect(() => {
    latest.current = { zone, select, fail, signals };
    if (signals) handle.current?.update?.(signals);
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
          liveSeats,
          signals: latest.current.signals,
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
  }, [preset, lowPower, personal, stage, liveSeats]);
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
        if (room.beacon)
          return (
            <div key={i} className={"wx-pin wx-beacon wx-tone-" + i} style={{ left: i * 30 + 20 + "%" }}>
              {room.beacon}
            </div>
          );
        const Icon = roomIcons[i]!;
        return (
          <button
            key={i}
            className={"wx-pin wx-tone-" + i}
            data-testid={"place-" + i}
            aria-pressed={zone === i}
            title={room.purpose}
            aria-label={[room.name, room.purpose, room.task].filter(Boolean).join(" · ")}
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
          handle.current?.focus(zone);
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
  overview,
  viewKey,
  ...scene
}: SceneProps & {
  className?: string;
  overview?: ReactNode;
  viewKey?: string;
  toolbar: ReactNode;
  focus: (collapse: () => void) => ReactNode;
}) {
  const { areas, zone, select, zh, mode } = scene;
  const root = useRef<HTMLElement>(null);
  const fullScreen = useRef<HTMLButtonElement>(null);
  const listButton = useRef<HTMLButtonElement>(null);
  const [flat, setFlat] = useState(() => {
      try {
        return !!viewKey && window.localStorage.getItem(viewKey) === "list";
      } catch {
        return false;
      }
    }),
    [failed, fail] = useState(false),
    [big, expand] = useState(false);
  // Only an explicit choice changes the preference, never a temporary WebGL failure.
  function list(next: boolean) {
    setFlat(next);
    if (!viewKey) return;
    try {
      window.localStorage.setItem(viewKey, next ? "list" : "3d");
    } catch {
      // Keep switching views even if the browser disallows storage.
    }
  }
  function leaveRoom() {
    const target = root.current?.querySelector<HTMLButtonElement>(
      '.wx-pin[aria-pressed="true"], .wx-roomlist button[aria-pressed="true"]',
    );
    select(-1);
    const pin = root.current?.querySelectorAll<HTMLButtonElement>(".wx-pulse button")[zone];
    (target ?? pin)?.focus({ preventScroll: true });
    // Returning from a tool replaces its old pin with the activity layer.
    if (target)
      requestAnimationFrame(() => {
        if (!target.isConnected && document.activeElement === document.body) {
          root.current?.querySelectorAll<HTMLButtonElement>(".wx-places button")[zone]?.focus({ preventScroll: true });
        }
      });
  }
  useEffect(() => {
    if (!big) return;
    const toggle = fullScreen.current;
    toggle?.focus();
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") expand(false);
      if (e.key !== "Tab") return;
      const controls = Array.from(root.current?.querySelectorAll<HTMLElement>("button:enabled, a[href]") ?? []).filter(
        (el) => el.getClientRects().length,
      );
      const first = controls[0],
        last = controls.at(-1);
      const outside = !root.current?.contains(document.activeElement);
      if (first && last && (outside || document.activeElement === (e.shiftKey ? first : last))) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      toggle?.focus({ preventScroll: true });
    };
  }, [big]);
  const room = areas[zone],
    shown = flat || failed;
  return (
    <section
      ref={root}
      role={big ? "dialog" : undefined}
      aria-modal={big || undefined}
      onKeyDown={(e) => {
        if (zone >= 0 && !big && e.key === "Escape") leaveRoom();
      }}
      className={"wx-map " + className + (big ? " wx-wide" : "")}
      data-testid="team-space"
      lang={zh ? "zh-CN" : "en"}
      aria-label={mode === "team" ? (zh ? "团队空间" : "Team space") : zh ? "个人空间" : "Personal space"}
    >
      <header>
        {room ? (
          <button data-testid="all-rooms" className="wx-row" onClick={leaveRoom}>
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
            aria-label={failed ? (zh ? "3D 暂时不可用" : "3D unavailable") : zh ? "三维空间" : "3D view"}
            onClick={() => list(false)}
          >
            <Box size={15} />
            <span>{viewKey || !zh ? "3D" : "空间"}</span>
          </button>
          <button
            ref={listButton}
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
          ref={fullScreen}
          aria-label={big ? (zh ? "退出全屏" : "Exit fullscreen") : zh ? "展开空间" : "Expand workspace"}
          aria-expanded={big}
          className="wx-icon"
          data-testid="expand-map"
          onClick={() => expand(!big)}
        >
          {big ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
      </header>
      {failed && (
        <div className="wx-view-recovery" role="status">
          <span>{zh ? "3D 暂时不可用，已切换到列表。" : "3D is unavailable. You can use the list."}</span>
          <button
            type="button"
            data-testid="retry-3d"
            onClick={() => {
              listButton.current?.focus({ preventScroll: true });
              fail(false);
              setFlat(false);
            }}
          >
            {zh ? "重试 3D" : "Retry 3D"}
          </button>
        </div>
      )}
      {shown ? (
        <div className="wx-roomlist" data-testid="room-list">
          {areas.map((r, i) => {
            if (r.beacon) return <div key={i}>{r.beacon}</div>;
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
                  {r.purpose && <small>{r.purpose}</small>}
                  {r.task && <small>{r.task}</small>}
                </span>
                {zone === i ? <Check size={16} /> : <ArrowRight size={17} />}
              </button>
            );
          })}
        </div>
      ) : (
        <Campus key={String(scene.config.lowPower) + Boolean(areas[0]?.beacon)} {...scene} fail={() => fail(true)} />
      )}
      {room ? focus(() => expand(false)) : overview}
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
