import Image from "next/image";
import { useState } from "react";
import { Check, UserRound, UsersRound, BellOff, BatteryMedium, MapPin, Sprout, ArrowLeft } from "lucide-react";
import { blueprints, type Layout, type Mode } from "./mission";
import type { TeamSession } from "./use-collaboration";

export function Spaces({ session: s }: { session: TeamSession }) {
  const [mode, target] = useState<Mode>(s.mode),
    [plans, edit] = useState(s.layouts),
    [confirm, ask] = useState(false);
  const value = plans[mode];
  const selected = blueprints[value.preset]!;
  function change(patch: Partial<Layout>) {
    edit((last) => ({ ...last, [mode]: { ...last[mode], ...patch } }));
  }
  const toggles = [
    ["quiet", "专注免打扰", BellOff],
    ["lowPower", "节能渲染", BatteryMedium],
    ["signals", "显示活动", MapPin],
    ["showGame", "共创成长", Sprout],
  ] as const;
  return (
    <div className="nx-config" data-testid="choose-space">
      {!confirm ? (
        <>
          <div className="nx-segment">
            {(["personal", "team"] as const).map((k) => (
              <button key={k} data-testid={"preset-" + k} aria-pressed={mode === k} onClick={() => target(k)}>
                {k === "team" ? <UsersRound size={16} /> : <UserRound size={16} />}
                {k === "team" ? "团队空间" : "个人空间"}
              </button>
            ))}
          </div>
          <p>
            {mode === "team"
              ? "选择团队共用的布局。切换后项目、消息和进度都会保留。"
              : "只改变你的视图。个人草稿不会进入团队消息或交接记录。"}
          </p>
          <div className="nx-blueprints">
            {blueprints.map((preset, i) => (
              <button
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
          <button
            className="wx-btn nx-save"
            data-testid="save-space"
            onClick={() => (mode === "team" ? ask(true) : s.apply(mode, value))}
          >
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
            <button className="wx-text" data-testid="edit-settings" onClick={() => ask(false)}>
              <ArrowLeft size={15} />
              继续选择
            </button>
            <button className="wx-btn" data-testid="confirm-space" onClick={() => s.apply(mode, value)}>
              应用到团队
            </button>
          </div>
        </>
      )}
    </div>
  );
}
