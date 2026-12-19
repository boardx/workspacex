"use client";

import * as React from "react";
import { Shuffle, Sparkles, UserCheck } from "lucide-react";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const SKIN_TONES = ["#f4d1bc", "#d8ab8e", "#b98462", "#8d5b3e", "#5c3b28"] as const;
const HAIR_COLORS = ["#2c2e35", "#6b4423", "#b58143", "#c84b31", "#4b5563", "#e2e8f0"] as const;
const OUTFIT_COLORS = ["#3b6e66", "#2563eb", "#4f46e5", "#b45309", "#be123c", "#1e293b", "#0f766e"] as const;

export const AvatarCustomizerDialog = React.memo(function AvatarCustomizerDialog({
  open,
  onOpenChange,
  avatar,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  avatar: AvatarConfig;
  onSave: (next: Omit<AvatarConfig, "userId" | "updatedAt">) => Promise<void>;
}) {
  const [draft, setDraft] = React.useState<AvatarConfig>(avatar);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) setDraft(avatar);
  }, [open, avatar]);

  const randomizeAvatar = React.useCallback(() => {
    const archetypes = ["slim", "standard", "athletic"] as const;
    const hairs = ["short", "bob", "bun", "spiky", "wave", "bald"] as const;
    const accs = ["none", "glasses", "headphones", "hat", "vr_visor"] as const;
    const emotes = ["👋", "🎉", "💡", "☕", "🔥", "🚀"] as const;
    const pick = <T,>(arr: readonly T[]) => arr[Math.floor(Math.random() * arr.length)]!;
    setDraft((prev) => ({
      ...prev,
      archetype: pick(archetypes),
      skinTone: pick(SKIN_TONES),
      hairStyle: pick(hairs),
      hairColor: pick(HAIR_COLORS),
      outfitColor: pick(OUTFIT_COLORS),
      accessory: pick(accs),
      favoriteEmote: pick(emotes),
    }));
  }, []);

  const submit = async () => {
    setBusy(true);
    try {
      await onSave({
        archetype: draft.archetype,
        skinTone: draft.skinTone,
        hairStyle: draft.hairStyle,
        hairColor: draft.hairColor,
        outfitStyle: draft.outfitStyle,
        outfitColor: draft.outfitColor,
        accentColor: draft.accentColor,
        accessory: draft.accessory,
        badgeTitle: draft.badgeTitle,
        favoriteEmote: draft.favoriteEmote,
      });
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-lg overflow-y-auto">
        <div className="animate-wsx-card-enter motion-reduce:animate-none">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <UserCheck className="h-4 w-4 text-primary" />定制我的 3D Avatar 化身
          </DialogTitle>
          <DialogDescription>保存后将通过 Yjs 实时同步到所有 3D 办公空间与会议室。</DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 text-xs">
          {/* Live Interactive Avatar Preview Card */}
          <div
            data-testid="avatar-live-preview"
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-border bg-background shadow-sm">
                <svg viewBox="0 0 64 64" className="h-14 w-14" aria-label="3D Avatar 实时预览">
                  <path
                    d={draft.archetype === "athletic" ? "M12 60 C14 42, 50 42, 52 60 Z" : draft.archetype === "slim" ? "M18 60 C20 44, 44 44, 46 60 Z" : "M15 60 C17 43, 47 43, 49 60 Z"}
                    fill={draft.outfitColor}
                  />
                  <circle cx="32" cy="27" r="12" fill={draft.skinTone} />
                  {draft.hairStyle !== "bald" && (
                    <path d="M20 25 C20 13, 44 13, 44 25 C40 19, 24 19, 20 25 Z" fill={draft.hairColor} />
                  )}
                  {draft.accessory === "glasses" && (
                    <g stroke={draft.hairColor} strokeWidth="1.6" fill="none">
                      <rect x="23" y="24" width="7" height="5" rx="1.5" />
                      <rect x="34" y="24" width="7" height="5" rx="1.5" />
                      <line x1="30" y1="26.5" x2="34" y2="26.5" />
                    </g>
                  )}
                  {draft.accessory === "vr_visor" && (
                    <rect x="21" y="23" width="22" height="7" rx="3" fill={draft.accentColor || "#38bdf8"} opacity="0.88" />
                  )}
                  {draft.accessory === "headphones" && (
                    <path d="M19 28 C19 13, 45 13, 45 28" stroke={draft.outfitColor} strokeWidth="3" fill="none" />
                  )}
                  {draft.accessory === "hat" && (
                    <path d="M17 20 L47 20 L42 12 L22 12 Z" fill={draft.outfitColor} />
                  )}
                </svg>
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-card-foreground">实时预览 · {draft.favoriteEmote || "👋"}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {draft.badgeTitle.trim() ? `头衔：${draft.badgeTitle}` : "暂未设置头衔铭牌"}
                </p>
              </div>
            </div>
            <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 gap-1 text-[11px]" onClick={randomizeAvatar}>
              <Shuffle className="h-3 w-3" />随机装扮
            </Button>
          </div>

          <div>
            <p className="mb-1.5 font-medium">体型风格</p>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: "slim", label: "修身" },
                { id: "standard", label: "标准" },
                { id: "athletic", label: "活力" },
              ] as const).map((a) => (
                <Button key={a.id} type="button" size="sm" variant={draft.archetype === a.id ? "primary" : "outline"} onClick={() => setDraft((p) => ({ ...p, archetype: a.id }))}>
                  {a.label}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 font-medium">发型与配饰</p>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: "short", label: "干练短发" },
                { id: "bob", label: "齐耳波波" },
                { id: "bun", label: "丸子头" },
                { id: "spiky", label: "潮流刺猬" },
                { id: "wave", label: "微卷长发" },
                { id: "bald", label: "极简光头" },
              ] as const).map((h) => (
                <Button key={h.id} type="button" size="sm" variant={draft.hairStyle === h.id ? "primary" : "outline"} onClick={() => setDraft((p) => ({ ...p, hairStyle: h.id }))}>
                  {h.label}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 font-medium">3D 配饰</p>
            <div className="grid grid-cols-5 gap-1">
              {([
                { id: "none", label: "无" },
                { id: "glasses", label: "眼镜" },
                { id: "headphones", label: "耳机" },
                { id: "hat", label: "帽子" },
                { id: "vr_visor", label: "AI 护目镜" },
              ] as const).map((acc) => (
                <Button key={acc.id} type="button" size="sm" variant={draft.accessory === acc.id ? "primary" : "outline"} className="px-1 text-[11px]" onClick={() => setDraft((p) => ({ ...p, accessory: acc.id }))}>
                  {acc.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="mb-1.5 font-medium">肤色</p>
              <div className="flex flex-wrap gap-1.5">
                {SKIN_TONES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`肤色 ${hex}`}
                    style={{ backgroundColor: hex }}
                    onClick={() => setDraft((p) => ({ ...p, skinTone: hex }))}
                    className={draft.skinTone === hex ? "h-6 w-6 rounded-full ring-2 ring-primary ring-offset-2" : "h-6 w-6 rounded-full border border-border"}
                  />
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 font-medium">发色</p>
              <div className="flex flex-wrap gap-1.5">
                {HAIR_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`发色 ${hex}`}
                    style={{ backgroundColor: hex }}
                    onClick={() => setDraft((p) => ({ ...p, hairColor: hex }))}
                    className={draft.hairColor === hex ? "h-6 w-6 rounded-full ring-2 ring-primary ring-offset-2" : "h-6 w-6 rounded-full border border-border"}
                  />
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 font-medium">服装主色</p>
              <div className="flex flex-wrap gap-1.5">
                {OUTFIT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`服装色 ${hex}`}
                    style={{ backgroundColor: hex }}
                    onClick={() => setDraft((p) => ({ ...p, outfitColor: hex }))}
                    className={draft.outfitColor === hex ? "h-6 w-6 rounded-full ring-2 ring-primary ring-offset-2" : "h-6 w-6 rounded-full border border-border"}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium">头衔铭牌（可选）</label>
              <Input
                value={draft.badgeTitle}
                onChange={(e) => setDraft((p) => ({ ...p, badgeTitle: e.target.value.slice(0, 40) }))}
                placeholder="如：产品架构师 / AI 探索者"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">招牌表情</label>
              <Input
                value={draft.favoriteEmote}
                onChange={(e) => setDraft((p) => ({ ...p, favoriteEmote: e.target.value.slice(0, 8) }))}
                placeholder="👋"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>取消</Button>
            <Button type="button" size="sm" disabled={busy} onClick={() => void submit()} className="gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />{busy ? "保存中…" : "保存并同步 3D 化身"}
            </Button>
          </div>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  );
});
