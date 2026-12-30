"use client";

import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  History,
  MousePointerClick,
  Sparkles,
  UserRound,
  UsersRound,
} from "lucide-react";
import type { Layout, Mode } from "./mission";
import type { useRoomHistory } from "./use-room-history";
import { liveBlueprints } from "./Spaces";
import { MapSurface } from "./TeamMap";
import "./LiveMap.css";

type LiveMapProps = {
  zone: number;
  select: (i: number) => void;
  mode: Mode;
  config: Layout;
  areas: readonly {
    name: string;
    href: string;
    count: number | null;
    purpose: string;
    action: string;
    assist: string;
    prompt: string;
  }[];
  history: ReturnType<typeof useRoomHistory>;
  viewKey: string;
  onDraft: (prompt: string) => void;
  zh: boolean;
  onSettings: () => void;
  onMode: (mode: Mode) => void;
  stage: number;
};

export function LiveMap({
  zone,
  select,
  mode,
  config,
  areas,
  zh,
  onSettings,
  onMode,
  stage,
  history,
  onDraft,
  viewKey,
}: LiveMapProps) {
  const preset = liveBlueprints(zh)[config.preset]!;
  const places = areas.map(({ name, purpose, count }) => {
    if (!config.signals || !count) return { name, purpose };
    const task = zh ? `${count} 条最近工作` : `${count} recent ${count === 1 ? "item" : "items"}`;
    return {
      name,
      purpose,
      task,
      signal: (
        <span className="wx-live-count" aria-label={task} title={task}>
          {count}
        </span>
      ),
    };
  });
  const place = areas[zone];
  const { item, returning, remember } = history;
  const resume = item && (
    <Link
      data-testid="room-resume"
      className="wx-resume"
      href={item.href}
      prefetch={false}
      title={item.title}
      onClick={() => remember(item.id)}
    >
      <History size={16} />
      <span>{returning ? (zh ? "上次打开" : "Resume") : zh ? "最近工作" : "Recent"}</span>
      <strong>{item.title}</strong>
      <ChevronRight size={15} />
    </Link>
  );

  return (
    <MapSurface
      className="wx-live-map"
      viewKey={viewKey}
      overview={
        resume ?? (
          <div className="wx-map-hint">
            <MousePointerClick size={16} />
            {zh ? "点选房间，查看工具和最近工作" : "Choose a room to see tools and recent work"}
          </div>
        )
      }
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
          <div className={"wx-room-dock wx-tone-" + zone} data-testid="room-actions">
            <div className="wx-room-info" role="status">
              <strong>{place.name}</strong>
              <small>{place.purpose}</small>
            </div>
            <div className="wx-room-actions">
              <Link className="wx-btn" href={place.href} prefetch={false} data-testid="open-room" onClick={collapse}>
                {place.action} <ArrowRight size={15} />
              </Link>
              <button
                type="button"
                className="wx-assist"
                data-testid="room-ai"
                title={zh ? "在个人对话中打开可编辑的草稿" : "Open an editable draft in personal chat"}
                onClick={() => {
                  collapse();
                  onDraft(place.prompt);
                }}
              >
                <Sparkles size={15} /> {place.assist}
              </button>
            </div>
            {resume}
          </div>
        )
      }
    />
  );
}
