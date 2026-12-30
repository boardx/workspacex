import { useRef, useState, useEffect } from "react";
import { ArrowRight, Box, Check, ChevronLeft, List, Maximize, Minimize, RotateCcw } from "lucide-react";
import { rooms, people } from "./home-model";
import { Face, roomIcons } from "./shared";
import type { renderCampus } from "./render";

function Campus({ zone, select, fail }: { zone: number; select: (x: number) => void; fail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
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
        handle.current = renderCampus(canvas, tags, (i) => latest.current.select(i));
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
  }, []);
  return (
    <div className="wx-canvas" data-testid="team-map">
      <canvas ref={ref} data-testid="team-canvas" aria-label="团队空间，拖动旋转，也可以按下面的按钮定位房间" />
      {rooms.map((room, i) => {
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
            {room.name}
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
  zone,
  select,
  roster,
  open,
}: {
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
          <h2>团队空间</h2>
        )}
        <button data-testid="members" className="wx-people" onClick={roster}>
          <span className="wx-stack">
            {(room?.members ?? [0, 1, 2, 3, 4]).map((i) => (
              <Face key={i} id={i} />
            ))}
          </span>
          <span className="wx-online" />
          {room?.members.length ?? people.length} 人在线
        </button>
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
        <Campus zone={zone} select={select} fail={() => fail(true)} />
      )}
      {room ? (
        <div className="wx-focus">
          <div>
            <strong>{room.name}</strong>
            <small>{room.task}</small>
          </div>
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
      ) : null}
    </section>
  );
}
