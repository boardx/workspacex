"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import {
  Check,
  UserRound,
  UsersRound,
  BellOff,
  BatteryMedium,
  MapPin,
  Sprout,
  ArrowLeft,
  PanelTopClose,
} from "lucide-react";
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

export function Spaces({ session }: { session: TeamSession }) {
  return <SpaceEditor view={session} zh />;
}

export function LiveSpaces({
  layout,
  zh,
  close,
}: {
  layout: ReturnType<typeof useLiveLayout>;
  zh: boolean;
  close: () => void;
}) {
  return <SpaceEditor view={layout} zh={zh} live={{ persistent: layout.persistent, applyViews: layout.applyViews, close }} />;
}

function SpaceEditor({
  view,
  zh,
  live,
}: {
  view: View;
  zh: boolean;
  live?: Pick<ReturnType<typeof useLiveLayout>, "persistent" | "applyViews"> & { close: () => void };
}) {
  const [draft, edit] = useState({ source: view.layouts, mode: view.mode, plans: view.layouts });
  const [confirm, ask] = useState(false);
  // Abandon edits on account or organization changes while the sheet is open.
  const { mode, plans } = draft.source === view.layouts ? draft : { mode: view.mode, plans: view.layouts };
  const value = plans[mode];
  const presets = liveBlueprints(zh);
  const selected = presets[value.preset]!;
  function change(patch: Partial<Layout>) {
    edit({ source: view.layouts, mode, plans: applyLayout(plans, mode, { ...value, ...patch }) });
  }
  function save() {
    if (live) {
      live.applyViews(mode, plans);
      live.close();
      return;
    }
    if (mode === "team" && !confirm) {
      ask(true);
      return;
    }
    view.apply(mode, value);
  }
  const toggles = [
    [
      "quiet",
      live ? (zh ? "收起沟通快捷项" : "Hide chat and meeting shortcuts") : "专注免打扰",
      live ? PanelTopClose : BellOff,
    ],
    ["lowPower", zh ? "节能渲染" : "Save power", BatteryMedium],
    ["signals", live ? (zh ? "显示最近工作数" : "Show recent item counts") : "显示活动", MapPin],
    ["showGame", live ? (zh ? "显示共创练习入口" : "Show practice in Chinese") : "共创成长", Sprout],
  ] as const;
  const labels = live
    ? zh
      ? { team: "团队视图", personal: "个人视图" }
      : { team: "Team view", personal: "Personal view" }
    : { team: "团队空间", personal: "个人空间" };
  const hint = !live
    ? mode === "team"
      ? "选择团队共用的布局。切换后项目、消息和进度都会保留。"
      : "只改变你的视图。个人草稿不会进入团队消息或交接记录。"
    : live.persistent
      ? zh
        ? "个人和团队视图只改变你在这台设备上的布局，不影响其他成员或访问权限。"
        : "Personal and team views change only your layout on this device. Other members and access permissions stay the same."
      : zh
        ? "浏览器无法保存设置。两种视图只改变你在当前页面的布局，不影响其他成员或访问权限。"
        : "Storage is unavailable. Both views change only your layout on this page. Other members and access permissions stay the same.";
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
                <span style={zh ? undefined : { whiteSpace: "normal", overflowWrap: "anywhere" }}>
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
          <small>
            {!live && "配置仅在本次演示内生效。"}
            {zh ? "节能模式降低分辨率，关闭动态投影。" : "Power saving reduces resolution and turns off shadows."}
          </small>
          <button type="button" className="wx-btn nx-save" data-testid="save-space" onClick={save}>
            {live
              ? zh
                ? "应用更改并使用" + labels[mode]
                : "Apply changes and use " + labels[mode].toLowerCase()
              : mode === "team"
                ? "预览团队变更"
                : "应用到我的空间"}
          </button>
          {live && (
            <div className="mt-2 border-t border-border-subtle pt-2.5 text-center">
              <Link
                href="/home?experience=classic"
                prefetch={false}
                className="text-12 text-muted-foreground transition-colors duration-fast hover:text-card-foreground hover:underline"
              >
                {zh ? "切换到经典版首页" : "Switch to classic home"}
              </Link>
            </div>
          )}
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
