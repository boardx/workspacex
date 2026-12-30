import { useRef, useState, useEffect } from "react";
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
import { level } from "./mission";
import type { TeamSession } from "./use-collaboration";
import type { renderCampus } from "./render";

function Campus({
  zone,
  select,
  fail,
  session,
  progress,
}: {
  session: TeamSession;
  progress: number;
  zone: number;
  select: (x: number) => void;
  fail: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { preset, lowPower, signals, showGame } = session.config;
  const personal = session.mode === "personal";
  const stage = showGame ? progress : 0;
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
      <canvas ref={ref} data-testid="team-canvas" aria-label="团队空间，拖动旋转，也可以按下面的按钮定位房间" />
      {rooms.map((room, i) => {
        const Icon = roomIcons[i]!;
        const Signal = [MessageCircle, Video, Sparkles][i]!;
        const current = level(session.missions[i]!);
        const text =
          current === 4
            ? "已交接"
            : current > 0
              ? showGame
                ? current + "/4"
                : "进行中"
              : personal
                ? ["我的白板", "我的计划", "我的资料"][i]
                : ["讨论中", "待开会", "待复核"][i];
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
            {room.name}
            {signals && (
              <span className="nx-signal">
                <Signal size={12} />
                <span>{text}</span>
              </span>
            )}
          </button>
        );
      })}
      <button
        aria-label="还原视角"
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
  const [flat, list] = useState(false),
    [failed, fail] = useState(false),
    [big, expand] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!big) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) expand(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [big]);
  const room = rooms[zone],
    shown = flat || failed;
  return (
    <section ref={ref} className={"wx-map" + (big ? " wx-wide" : "")} data-testid="team-space">
      <header>
        {room ? (
          <button data-testid="all-rooms" className="wx-row" onClick={() => select(-1)}>
            <ChevronLeft size={16} />
            全部空间
          </button>
        ) : (
          <h2 className="nx-hidden">团队空间</h2>
        )}
        {session.mode === "team" ? (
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
        ) : null}
        <div className="wx-view">
          <button
            data-testid="view-3d"
            disabled={failed}
            aria-pressed={!shown}
            aria-label={failed ? "设备不支持 3D" : "三维空间"}
            onClick={() => list(false)}
          >
            <Box size={15} />
            <span>空间</span>
          </button>
          <button data-testid="view-list" aria-label="列表视图" aria-pressed={shown} onClick={() => list(true)}>
            <List size={16} />
            <span>列表</span>
          </button>
        </div>
        <button
          aria-label={big ? "退出全屏" : "展开空间"}
          className="wx-icon"
          data-testid="expand-map"
          onClick={() => expand(!big)}
        >
          {big ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
      </header>
      {shown ? (
        <div className="wx-roomlist" data-testid="room-list">
          {rooms.map((r, i) => {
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
                  <strong>{r.title}</strong>
                  <small>{r.task}</small>
                </span>
                {zone === i ? <Check size={16} /> : <ArrowRight size={17} />}
              </button>
            );
          })}
        </div>
      ) : (
        <Campus
          key={String(session.config.lowPower)}
          session={session}
          progress={progress}
          zone={zone}
          select={select}
          fail={() => fail(true)}
        />
      )}
      {room ? (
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
                expand(false);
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
                expand(false);
                session.visit("meet", zone);
              }}
            >
              <Video size={19} />
            </button>
            <button
              className="wx-btn"
              data-testid="open-room"
              onClick={() => {
                expand(false);
                open();
              }}
            >
              进入{zone === 0 ? "工作坊" : zone === 1 ? "项目" : "研究"} <ArrowRight size={15} />
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
