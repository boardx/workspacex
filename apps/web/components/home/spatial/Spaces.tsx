"use client";

import Image from "next/image";
import * as React from "react";
import { useState } from "react";
import {
  ArrowLeft,
  BatteryMedium,
  BellOff,
  Check,
  Globe,
  MapPin,
  Sprout,
  UserRound,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { cn } from "@/lib/utils";
import { applyLayout, blueprints, type Layout, type Mode } from "./mission";
import type { TeamSession } from "./use-collaboration";
import type { useLiveLayout } from "./use-live-layout";

const englishBlueprints = [
  {
    name: "Innovation Studio",
    use: "Build together",
    detail: "Compare ideas side by side at a shared table and whiteboard.",
  },
  { name: "Forest Library", use: "Read and focus", detail: "Use a quiet reading nook to review your sources." },
  {
    name: "Coastal Lab",
    use: "Test ideas",
    detail: "Test ideas at an open bench and review the results on the terrace.",
  },
] as const;

export function liveBlueprints(zh: boolean) {
  return zh ? blueprints : englishBlueprints;
}

type View = Pick<TeamSession, "mode" | "layouts" | "apply">;

/** Preview-only spatial demo space editor (`/home?experience=spatial`). */
export function Spaces({ session }: { session: TeamSession }) {
  return <DemoSpaceEditor view={session} />;
}

/**
 * Production `/home` View Preferences form (100% Tailwind + shadcn/ui, zero legacy `.wx-sheet` CSS).
 *
 * - Supports Light & Dark themes via semantic tokens (`bg-card`, `bg-muted`, `border-inverse`).
 * - Removes dead (`quiet`) and demo toy (`showGame`) switches as well as legacy classic-home links.
 * - Optionally hosts the `LanguageSwitcher` so language switching remains reachable without header clutter.
 */
export function LiveSpaces({
  layout,
  zh,
  close,
  language,
}: {
  layout: ReturnType<typeof useLiveLayout>;
  zh: boolean;
  close: () => void;
  language?: React.ReactNode;
}) {
  const [draft, edit] = useState({ source: layout.layouts, mode: layout.mode, plans: layout.layouts });
  // Abandon edits on account or organization changes while the dialog is open.
  const { mode, plans } = draft.source === layout.layouts ? draft : { mode: layout.mode, plans: layout.layouts };
  const value = plans[mode];
  const presets = liveBlueprints(zh);
  const selected = presets[value.preset]!;

  function change(patch: Partial<Layout>) {
    edit({ source: layout.layouts, mode, plans: applyLayout(plans, mode, { ...value, ...patch }) });
  }

  function save() {
    layout.applyViews(mode, plans);
    close();
  }

  const labels = zh
    ? { team: "团队视图", personal: "个人视图" }
    : { team: "Team view", personal: "Personal view" };

  const hint = layout.persistent
    ? zh
      ? "仅影响你在这台设备上的首页与 3D 视图布局，不影响其他成员或访问权限。"
      : "Personal and team views change only your layout on this device. Other members and access permissions stay the same."
    : zh
      ? "浏览器暂不支持持久化保存，仅在当前页面应用此视图布局。"
      : "Storage is unavailable. Both views change only your layout on this page.";

  const switches = [
    {
      key: "lowPower" as const,
      label: zh ? "节能渲染" : "Save power",
      description: zh ? "降低 3D 分辨率并关闭动态投影" : "Lower 3D resolution and turn off dynamic shadows",
      Icon: BatteryMedium,
    },
    {
      key: "signals" as const,
      label: zh ? "显示空间计数" : "Show recent item counts",
      description: zh ? "在 3D 空间标记上显示最近工作数量" : "Display recent work counts on 3D room pins",
      Icon: MapPin,
    },
  ] as const;

  return (
    <div data-testid="choose-space" className="flex flex-col gap-5">
      {/* Perspective Segmented Control */}
      <div className="flex flex-col gap-2">
        <div
          role="group"
          aria-label={zh ? "视角模式" : "View perspective"}
          className="grid grid-cols-2 gap-1 rounded-control bg-muted p-1"
        >
          {(["personal", "team"] as const).map((k) => {
            const active = mode === k;
            return (
              <button
                key={k}
                type="button"
                data-testid={"preset-" + k}
                aria-pressed={active}
                onClick={() => edit({ source: layout.layouts, mode: k, plans })}
                className={cn(
                  "inline-flex h-8 items-center justify-center gap-1.5 rounded-control text-13 transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-card font-semibold text-card-foreground shadow-sm dark:bg-popover dark:ring-1 dark:ring-border"
                    : "font-medium text-muted-foreground hover:text-card-foreground",
                )}
              >
                {k === "team" ? <UsersRound size={14} aria-hidden="true" /> : <UserRound size={14} aria-hidden="true" />}
                <span>{labels[k]}</span>
              </button>
            );
          })}
        </div>
        <p className="text-12 leading-relaxed text-muted-foreground">{hint}</p>
      </div>

      {/* 3D Scene Theme Gallery */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-12 font-semibold text-card-foreground">
            {zh ? "3D 空间主题" : "3D space theme"}
          </span>
          <span className="text-11 text-muted-foreground">{selected.detail}</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {presets.map((preset, i) => {
            const active = value.preset === i;
            return (
              <button
                type="button"
                key={preset.name}
                data-testid={"blueprint-" + i}
                aria-pressed={active}
                onClick={() => change({ preset: i })}
                className={cn(
                  "group relative flex flex-col overflow-hidden rounded-card border bg-card text-left transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-inverse ring-1 ring-inverse shadow-sm"
                    : "border-border hover:border-control-outline",
                )}
              >
                <div className="relative aspect-video w-full overflow-hidden border-b border-border-subtle bg-muted/40">
                  <Image
                    src={"/images/home/space-" + i + ".webp"}
                    width={540}
                    height={220}
                    alt=""
                    unoptimized
                    className="h-full w-full object-cover transition-transform duration-slow motion-safe:group-hover:scale-105 motion-reduce:transition-none"
                  />
                  {active && (
                    <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-pill bg-inverse text-inverse-foreground shadow-sm">
                      <Check size={12} aria-hidden="true" />
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-0.5 px-3 py-2.5">
                  <strong className="text-13 font-semibold text-card-foreground">{preset.name}</strong>
                  <span className="text-11 text-muted-foreground">{preset.use}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Real Display Options (shadcn Toggle switches) */}
      <div className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle bg-card px-4">
        {switches.map(({ key, label, description, Icon }) => (
          <div key={key} className="flex items-center justify-between gap-4 py-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
                <Icon size={14} aria-hidden="true" />
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <label
                  htmlFor={`home-pref-${key}`}
                  className="cursor-pointer text-13 font-medium text-card-foreground"
                >
                  {label}
                </label>
                <span className="text-11 text-muted-foreground">{description}</span>
              </div>
            </div>
            <Toggle
              id={`home-pref-${key}`}
              data-testid={"toggle-" + key}
              label={label}
              checked={value[key]}
              onCheckedChange={(checked) => change({ [key]: checked })}
            />
          </div>
        ))}

        {language ? (
          <div className="flex items-center justify-between gap-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
                <Globe size={14} aria-hidden="true" />
              </span>
              <span className="text-13 font-medium text-card-foreground">
                {zh ? "界面语言" : "Language"}
              </span>
            </div>
            <div className="shrink-0">{language}</div>
          </div>
        ) : null}
      </div>

      {/* Explicit Dialog Footer */}
      <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <Button type="button" variant="ghost" size="md" onClick={close}>
          {zh ? "取消" : "Cancel"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="md"
          data-testid="save-space"
          onClick={save}
          className="border-transparent bg-inverse text-inverse-foreground shadow-sm transition-colors duration-fast hover:bg-primary-hover hover:text-primary-foreground"
        >
          {zh ? "保存偏好" : "Save preferences"}
        </Button>
      </div>
    </div>
  );
}

function DemoSpaceEditor({ view }: { view: View }) {
  const [draft, edit] = useState({ source: view.layouts, mode: view.mode, plans: view.layouts });
  const [confirm, ask] = useState(false);
  const { mode, plans } = draft.source === view.layouts ? draft : { mode: view.mode, plans: view.layouts };
  const value = plans[mode];
  const presets = liveBlueprints(true);
  const selected = presets[value.preset]!;

  function change(patch: Partial<Layout>) {
    edit({ source: view.layouts, mode, plans: applyLayout(plans, mode, { ...value, ...patch }) });
  }

  function save() {
    if (mode === "team" && !confirm) {
      ask(true);
      return;
    }
    view.apply(mode, value);
  }

  const toggles = [
    ["quiet", "专注免打扰", BellOff],
    ["lowPower", "节能渲染", BatteryMedium],
    ["signals", "显示活动", MapPin],
    ["showGame", "共创成长", Sprout],
  ] as const;
  const labels = { team: "团队空间", personal: "个人空间" };
  const hint =
    mode === "team"
      ? "选择团队共用的布局。切换后项目、消息和进度都会保留。"
      : "只改变你的视图。个人草稿不会进入团队消息或交接记录。";

  return (
    <div className="nx-config" data-testid="choose-space">
      {!confirm ? (
        <>
          <div className="nx-segment">
            {(["personal", "team"] as const).map((k) => (
              <button
                type="button"
                key={k}
                data-testid={"preset-" + k}
                aria-pressed={mode === k}
                onClick={() => edit({ source: view.layouts, mode: k, plans })}
              >
                {k === "team" ? <UsersRound size={16} /> : <UserRound size={16} />}
                {labels[k]}
              </button>
            ))}
          </div>
          <p>{hint}</p>
          <div className="nx-blueprints">
            {presets.map((preset, i) => (
              <button
                type="button"
                key={i}
                data-testid={"blueprint-" + i}
                className={"nx-look-" + i}
                aria-pressed={value.preset === i}
                onClick={() => change({ preset: i })}
              >
                <Image src={"/images/home/space-" + i + ".webp"} width={540} height={220} alt="" unoptimized />
                <span>
                  <strong>{preset.name}</strong>
                  <small>{preset.use}</small>
                </span>
                {i === value.preset && <Check size={17} />}
              </button>
            ))}
          </div>
          <p className="nx-detail">{selected.detail}</p>
          <div className="nx-options">
            {toggles.map(([key, label, Icon]) => (
              <button
                type="button"
                role="switch"
                aria-checked={value[key]}
                data-testid={"toggle-" + key}
                key={key}
                onClick={() => change({ [key]: !value[key] })}
              >
                <Icon size={16} />
                {label}
                <i />
              </button>
            ))}
          </div>
          <small>配置仅在本次演示内生效。节能模式降低分辨率，关闭动态投影。</small>
          <button type="button" className="wx-btn nx-save" data-testid="save-space" onClick={save}>
            {mode === "team" ? "预览团队变更" : "应用到我的空间"}
          </button>
        </>
      ) : (
        <>
          <div className={"nx-selected nx-look-" + value.preset}>
            <Image
              width={540}
              height={220}
              unoptimized
              src={"/images/home/space-" + value.preset + ".webp"}
              alt={selected.name}
            />
          </div>
          <h3>团队将切换到{selected.name}</h3>
          <p>成员仍可使用各自的个人布局。仅模拟本次团队变更，不向真实成员发出通知。</p>
          <div className="wx-actions">
            <button type="button" className="wx-text" data-testid="edit-settings" onClick={() => ask(false)}>
              <ArrowLeft size={15} />
              继续选择
            </button>
            <button type="button" className="wx-btn" data-testid="confirm-space" onClick={save}>
              应用到团队
            </button>
          </div>
        </>
      )}
    </div>
  );
}
