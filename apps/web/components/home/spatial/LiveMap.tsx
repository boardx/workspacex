"use client";

import Link from "next/link";
import { ArrowRight, ChevronDown, UserRound, UsersRound } from "lucide-react";
import type { Layout, Mode } from "./mission";
import { liveBlueprints } from "./Spaces";
import { MapSurface } from "./TeamMap";
import "./LiveMap.css";

type LiveMapProps = {
  zone: number;
  select: (i: number) => void;
  mode: Mode;
  config: Layout;
  areas: readonly { name: string; href: string; count: number | null }[];
  zh: boolean;
  onSettings: () => void;
  onMode: (mode: Mode) => void;
  stage: number;
};

export function LiveMap({ zone, select, mode, config, areas, zh, onSettings, onMode, stage }: LiveMapProps) {
  const preset = liveBlueprints(zh)[config.preset]!;
  const places = areas.map(({ name, href, count }) => {
    if (!config.signals || count === null) return { name, href };
    const task = zh ? `${count} 条最近工作` : `${count} recent ${count === 1 ? "item" : "items"}`;
    return {
      name,
      href,
      task,
      signal: (
        <span className="wx-live-count" aria-label={task} title={task}>
          {count}
        </span>
      ),
    };
  });
  const place = places[zone];

  return (
    <MapSurface
      className="wx-live-map"
      zone={zone}
      select={select}
      mode={mode}
      config={config}
      stage={config.showGame ? stage : 0}
      areas={places}
      zh={zh}
      toolbar={
        <div className="nx-top">
          <div className="nx-segment" role="group" aria-label={zh ? "工作空间视图" : "Workspace view"}>
            <button type="button" data-testid="mode-team" aria-pressed={mode === "team"} onClick={() => onMode("team")}>
              <UsersRound size={16} />
              {zh ? "团队" : "Team"}
            </button>
            <button
              type="button"
              data-testid="mode-personal"
              aria-pressed={mode === "personal"}
              onClick={() => onMode("personal")}
            >
              <UserRound size={15} />
              {zh ? "个人" : "Personal"}
            </button>
          </div>
          <button
            type="button"
            className="nx-preset"
            data-testid="switch-space"
            aria-haspopup="dialog"
            title={preset.name}
            onClick={onSettings}
          >
            <span>{preset.name}</span>
            <ChevronDown size={15} />
          </button>
        </div>
      }
      focus={(collapse) =>
        place && (
          <div className="wx-focus">
            <div>
              <strong>{place.name}</strong>
              {place.task && <small>{place.task}</small>}
            </div>
            <Link
              className="wx-btn"
              href={place.href}
              prefetch={false}
              data-testid="open-room"
              onClick={collapse}
              aria-label={(zh ? "进入" : "Open ") + place.name}
            >
              {zh ? "进入" : "Open"} <ArrowRight size={15} />
            </Link>
          </div>
        )
      }
    />
  );
}
