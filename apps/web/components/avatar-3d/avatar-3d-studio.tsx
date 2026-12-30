"use client";

import * as React from "react";
import { Check, CheckCircle2, AlertTriangle, RotateCcw, Shuffle, Sparkles } from "lucide-react";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  AVATAR_ACCENT_COLORS,
  AVATAR_HAIR_COLORS,
  AVATAR_OUTFIT_COLORS,
  AVATAR_PERSONA_PRESETS,
  AVATAR_QUICK_EMOTES,
  AVATAR_SKIN_TONES,
  extractEditableAvatar,
  isAvatarDraftDirty,
  randomizeAvatarDraft,
  type AvatarColorSwatch,
  type AvatarStudioCameraView,
  type AvatarStudioLighting,
  type AvatarStudioPose,
} from "@/lib/workspace-messaging/avatar-3d-catalog";
import { Avatar3dStage } from "./avatar-3d-stage";

type StudioTab = "look" | "wardrobe" | "identity";

function ColorSwatchGrid({
  label,
  swatches,
  selectedHex,
  onSelect,
  isZh,
  testIdPrefix,
}: {
  label: string;
  swatches: readonly AvatarColorSwatch[];
  selectedHex: string;
  onSelect: (hex: string) => void;
  isZh: boolean;
  testIdPrefix: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-12 font-medium text-card-foreground">{label}</span>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {swatches.map((swatch) => {
          const selected = selectedHex.toLowerCase() === swatch.hex.toLowerCase();
          const colorName = isZh ? swatch.zh : swatch.en;
          return (
            <button
              key={swatch.hex}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${label}: ${colorName}`}
              title={colorName}
              data-testid={`${testIdPrefix}-${swatch.hex.slice(1).toLowerCase()}`}
              style={{ backgroundColor: swatch.hex }}
              onClick={() => onSelect(swatch.hex)}
              className={cn(
                "relative flex h-7 w-7 items-center justify-center rounded-full border transition-all duration-fast hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                selected
                  ? "border-primary ring-2 ring-primary ring-offset-2"
                  : "border-border hover:border-primary/60",
              )}
            >
              {selected ? (
                <Check
                  aria-hidden
                  className={cn(
                    "h-3.5 w-3.5 stroke-[2.6]",
                    swatch.lightSwatch ? "text-inverse" : "text-inverse-foreground",
                  )}
                />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface Avatar3dStudioProps {
  readonly avatar: AvatarConfig;
  readonly displayName: string;
  readonly onSave: (next: Omit<AvatarConfig, "userId" | "updatedAt">) => Promise<void>;
  readonly onCancel?: () => void;
  readonly cancelLabel?: string;
  readonly compactStage?: boolean;
  /** Allow external controlled draft reset when enclosing dialog opens */
  readonly resetSignal?: unknown;
}

export const Avatar3dStudio = React.memo(function Avatar3dStudio({
  avatar,
  displayName,
  onSave,
  onCancel,
  cancelLabel,
  compactStage = false,
  resetSignal,
}: Avatar3dStudioProps) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh-CN";
  const uid = React.useId();

  const [draft, setDraft] = React.useState<AvatarConfig>(avatar);
  const [activeTab, setActiveTab] = React.useState<StudioTab>("look");
  const [pose, setPose] = React.useState<AvatarStudioPose>("idle");
  const [lighting, setLighting] = React.useState<AvatarStudioLighting>("daylight");
  const [cameraView, setCameraView] = React.useState<AvatarStudioCameraView>("studio_45");
  const [busy, setBusy] = React.useState(false);
  const [saveState, setSaveState] = React.useState<"idle" | "saved" | "error">("idle");
  const [errorKind, setErrorKind] = React.useState<"expired" | "failed" | null>(null);

  // Sync saved avatar into draft when initial load finishes (without clobbering active user edits)
  const prevSavedRef = React.useRef<AvatarConfig>(avatar);
  React.useEffect(() => {
    const wasClean = !isAvatarDraftDirty(draft, prevSavedRef.current);
    prevSavedRef.current = avatar;
    if (wasClean) {
      setDraft(avatar);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatar]);

  React.useEffect(() => {
    if (resetSignal !== undefined) {
      setDraft(avatar);
      setSaveState("idle");
      setErrorKind(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  const dirty = isAvatarDraftDirty(draft, avatar);

  const updateDraft = React.useCallback((updater: (prev: AvatarConfig) => AvatarConfig) => {
    setDraft(updater);
    setSaveState("idle");
    setErrorKind(null);
  }, []);

  const handleRandomize = React.useCallback(() => {
    updateDraft((prev) => randomizeAvatarDraft(prev));
    setPose("wave");
  }, [updateDraft]);

  const handleReset = React.useCallback(() => {
    setDraft(avatar);
    setSaveState("idle");
    setErrorKind(null);
    setPose("idle");
  }, [avatar]);

  const handleApplyPreset = React.useCallback(
    (presetId: string) => {
      const preset = AVATAR_PERSONA_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      updateDraft((prev) => ({
        ...prev,
        ...preset.config,
        badgeTitle: prev.badgeTitle.trim() ? prev.badgeTitle : isZh ? preset.badgeZh : preset.badgeEn,
      }));
      setCameraView("studio_45");
      setPose("wave");
    },
    [isZh, updateDraft],
  );

  const handleSubmit = async () => {
    setBusy(true);
    setSaveState("idle");
    setErrorKind(null);
    try {
      await onSave(extractEditableAvatar(draft));
      setSaveState("saved");
      setPose("celebrate");
    } catch (err) {
      setSaveState("error");
      setErrorKind(err instanceof ApiError && err.status === 401 ? "expired" : "failed");
    } finally {
      setBusy(false);
    }
  };

  const tabs: readonly { id: StudioTab; label: string }[] = [
    { id: "look", label: t("profile.avatar3dTabLook") },
    { id: "wardrobe", label: t("profile.avatar3dTabWardrobe") },
    { id: "identity", label: t("profile.avatar3dTabIdentity") },
  ];

  const badgeInputId = `${uid}-avatar-badge-title`;
  const emoteInputId = `${uid}-avatar-emote`;

  return (
    <div className="flex flex-col gap-4" data-testid="avatar-3d-studio">
      {/* Main Studio Grid: Interactive 3D Turntable Stage on Left, Tabbed Atelier Controls on Right */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
        {/* Left Column: Live 3D WebGL Turntable + Quick Stage Actions */}
        <div className="flex flex-col gap-2">
          <Avatar3dStage
            avatar={draft}
            displayName={displayName}
            pose={pose}
            onPoseChange={setPose}
            lighting={lighting}
            onLightingChange={setLighting}
            cameraView={cameraView}
            onCameraViewChange={setCameraView}
            isZh={isZh}
            compact={compactStage}
          />

          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={handleRandomize}
              data-testid="avatar-3d-randomize"
              className="flex-1"
            >
              <Shuffle aria-hidden className="h-3 w-3" />
              {t("profile.avatar3dRandomize")}
            </Button>
            {dirty ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={handleReset}
                data-testid="avatar-3d-reset"
              >
                <RotateCcw aria-hidden className="h-3 w-3" />
                {t("profile.avatar3dReset")}
              </Button>
            ) : null}
          </div>

          <p className="text-center text-10 text-muted-foreground">
            {t("profile.avatar3dDragHint")}
          </p>
        </div>

        {/* Right Column: Persona Presets + 3-Tab Customization Controls */}
        <div className="flex min-w-0 flex-col gap-3.5">
          {/* Curated 1-Click Persona Presets */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-11 font-medium text-muted-foreground">
                {t("profile.avatar3dPresets")}
              </span>
              <Badge
                tone={dirty ? "warning" : "neutral"}
                data-testid="avatar-3d-sync-badge"
              >
                {dirty ? t("profile.avatar3dUnsaved") : t("profile.avatar3dSynced")}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("profile.avatar3dPresets")}>
              {AVATAR_PERSONA_PRESETS.map((preset) => {
                const isMatch =
                  draft.outfitStyle === preset.config.outfitStyle &&
                  draft.outfitColor === preset.config.outfitColor &&
                  draft.hairStyle === preset.config.hairStyle &&
                  draft.accessory === preset.config.accessory;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`avatar-3d-preset-${preset.id}`}
                    aria-pressed={isMatch}
                    onClick={() => handleApplyPreset(preset.id)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-pill border px-2.5 py-1 text-11 font-medium transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isMatch
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-border bg-background text-card-foreground hover:bg-muted",
                    )}
                  >
                    <span aria-hidden>{preset.config.favoriteEmote}</span>
                    <span>{isZh ? preset.zh : preset.en}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3-Category Segmented Tab Bar */}
          <div
            role="tablist"
            aria-label={t("profile.avatar3dTitle")}
            className="grid grid-cols-3 gap-1 rounded-control border border-border bg-muted/50 p-1"
          >
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`avatar-3d-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "rounded-control px-2 py-1.5 text-12 font-medium transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "bg-background text-card-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-background/50 hover:text-card-foreground",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Tab Panel 1: Look & Hair */}
          {activeTab === "look" ? (
            <div className="flex flex-col gap-3.5" data-testid="avatar-3d-panel-look">
              <div className="flex flex-col gap-1.5">
                <span className="text-12 font-medium text-card-foreground">
                  {t("profile.avatar3dArchetype")}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "slim", label: t("profile.avatar3dArchetypeSlim") },
                      { id: "standard", label: t("profile.avatar3dArchetypeStandard") },
                      { id: "athletic", label: t("profile.avatar3dArchetypeAthletic") },
                    ] as const
                  ).map((a) => (
                    <Button
                      key={a.id}
                      type="button"
                      size="xs"
                      data-testid={`avatar-3d-archetype-${a.id}`}
                      variant={draft.archetype === a.id ? "primary" : "outline"}
                      onClick={() => {
                        updateDraft((p) => ({ ...p, archetype: a.id }));
                        setCameraView("studio_45");
                      }}
                    >
                      {a.label}
                    </Button>
                  ))}
                </div>
              </div>

              <ColorSwatchGrid
                label={t("profile.avatar3dSkinTone")}
                swatches={AVATAR_SKIN_TONES}
                selectedHex={draft.skinTone}
                onSelect={(hex) => updateDraft((p) => ({ ...p, skinTone: hex }))}
                isZh={isZh}
                testIdPrefix="avatar-3d-skin"
              />

              <div className="flex flex-col gap-1.5">
                <span className="text-12 font-medium text-card-foreground">
                  {t("profile.avatar3dHairStyle")}
                </span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {(
                    [
                      { id: "short", label: t("profile.avatar3dHairShort") },
                      { id: "bob", label: t("profile.avatar3dHairBob") },
                      { id: "bun", label: t("profile.avatar3dHairBun") },
                      { id: "spiky", label: t("profile.avatar3dHairSpiky") },
                      { id: "wave", label: t("profile.avatar3dHairWave") },
                      { id: "bald", label: t("profile.avatar3dHairBald") },
                    ] as const
                  ).map((h) => (
                    <Button
                      key={h.id}
                      type="button"
                      size="xs"
                      data-testid={`avatar-3d-hair-${h.id}`}
                      variant={draft.hairStyle === h.id ? "primary" : "outline"}
                      onClick={() => {
                        updateDraft((p) => ({ ...p, hairStyle: h.id }));
                        setCameraView("portrait");
                      }}
                    >
                      {h.label}
                    </Button>
                  ))}
                </div>
              </div>

              <ColorSwatchGrid
                label={t("profile.avatar3dHairColor")}
                swatches={AVATAR_HAIR_COLORS}
                selectedHex={draft.hairColor}
                onSelect={(hex) => updateDraft((p) => ({ ...p, hairColor: hex }))}
                isZh={isZh}
                testIdPrefix="avatar-3d-hair-color"
              />
            </div>
          ) : null}

          {/* Tab Panel 2: Wardrobe & Accessories */}
          {activeTab === "wardrobe" ? (
            <div className="flex flex-col gap-3.5" data-testid="avatar-3d-panel-wardrobe">
              <div className="flex flex-col gap-1.5">
                <span className="text-12 font-medium text-card-foreground">
                  {t("profile.avatar3dOutfitStyle")}
                </span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(
                    [
                      { id: "blazer", label: t("profile.avatar3dOutfitBlazer") },
                      { id: "hoodie", label: t("profile.avatar3dOutfitHoodie") },
                      { id: "sweater", label: t("profile.avatar3dOutfitSweater") },
                      { id: "tshirt", label: t("profile.avatar3dOutfitTshirt") },
                    ] as const
                  ).map((o) => (
                    <Button
                      key={o.id}
                      type="button"
                      size="xs"
                      data-testid={`avatar-3d-outfit-${o.id}`}
                      variant={draft.outfitStyle === o.id ? "primary" : "outline"}
                      onClick={() => {
                        updateDraft((p) => ({ ...p, outfitStyle: o.id }));
                        setCameraView("studio_45");
                      }}
                    >
                      {o.label}
                    </Button>
                  ))}
                </div>
              </div>

              <ColorSwatchGrid
                label={t("profile.avatar3dOutfitColor")}
                swatches={AVATAR_OUTFIT_COLORS}
                selectedHex={draft.outfitColor}
                onSelect={(hex) => updateDraft((p) => ({ ...p, outfitColor: hex }))}
                isZh={isZh}
                testIdPrefix="avatar-3d-outfit-color"
              />

              <ColorSwatchGrid
                label={t("profile.avatar3dAccentColor")}
                swatches={AVATAR_ACCENT_COLORS}
                selectedHex={draft.accentColor}
                onSelect={(hex) => updateDraft((p) => ({ ...p, accentColor: hex }))}
                isZh={isZh}
                testIdPrefix="avatar-3d-accent-color"
              />

              <div className="flex flex-col gap-1.5">
                <span className="text-12 font-medium text-card-foreground">
                  {t("profile.avatar3dAccessory")}
                </span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {(
                    [
                      { id: "none", label: t("profile.avatar3dAccNone") },
                      { id: "glasses", label: t("profile.avatar3dAccGlasses") },
                      { id: "headphones", label: t("profile.avatar3dAccHeadphones") },
                      { id: "hat", label: t("profile.avatar3dAccHat") },
                      { id: "vr_visor", label: t("profile.avatar3dAccVisor") },
                    ] as const
                  ).map((acc) => (
                    <Button
                      key={acc.id}
                      type="button"
                      size="xs"
                      data-testid={`avatar-3d-acc-${acc.id}`}
                      variant={draft.accessory === acc.id ? "primary" : "outline"}
                      onClick={() => {
                        updateDraft((p) => ({ ...p, accessory: acc.id }));
                        if (acc.id !== "none") setCameraView("portrait");
                      }}
                    >
                      {acc.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {/* Tab Panel 3: Badge Nameplate & Signature Emote */}
          {activeTab === "identity" ? (
            <div className="flex flex-col gap-3.5" data-testid="avatar-3d-panel-identity">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={badgeInputId}>{t("profile.avatar3dBadgeLabel")}</Label>
                  <span className="text-10 text-muted-foreground">
                    {draft.badgeTitle.length}/40
                  </span>
                </div>
                <Input
                  id={badgeInputId}
                  value={draft.badgeTitle}
                  maxLength={40}
                  data-testid="avatar-3d-badge-input"
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, badgeTitle: e.target.value.slice(0, 40) }))
                  }
                  placeholder={t("profile.avatar3dBadgePlaceholder")}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor={emoteInputId}>{t("profile.avatar3dEmoteLabel")}</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id={emoteInputId}
                    value={draft.favoriteEmote}
                    maxLength={8}
                    data-testid="avatar-3d-emote-input"
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, favoriteEmote: e.target.value.slice(0, 8) }))
                    }
                    placeholder="👋"
                    className="w-24"
                  />
                  <span className="text-11 text-muted-foreground">
                    {t("profile.avatar3dQuickEmotes")}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {AVATAR_QUICK_EMOTES.map((emoji, idx) => {
                    const active = draft.favoriteEmote === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        data-testid={`avatar-3d-emote-pick-${idx}`}
                        aria-label={`${t("profile.avatar3dEmoteLabel")}: ${emoji}`}
                        aria-pressed={active}
                        onClick={() => {
                          updateDraft((p) => ({ ...p, favoriteEmote: emoji }));
                          setPose("wave");
                        }}
                        className={cn(
                          "flex h-8 w-8 items-center justify-center rounded-control border text-14 transition-all duration-fast hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary bg-primary/10 ring-1 ring-primary"
                            : "border-border bg-background hover:bg-muted",
                        )}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Feedback & Primary Save Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <div className="min-h-5">
          {saveState === "error" && errorKind ? (
            <p
              role="alert"
              data-testid="err-avatar-3d"
              className="flex items-center gap-1.5 text-11 text-destructive"
            >
              <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
              {errorKind === "expired"
                ? t("profile.sessionExpired")
                : t("profile.avatar3dSaveFailed")}
            </p>
          ) : saveState === "saved" ? (
            <p
              role="status"
              data-testid="avatar-3d-saved"
              className="flex items-center gap-1.5 text-11 font-medium text-success transition-opacity duration-base"
            >
              <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
              {t("profile.avatar3dSaved")}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {onCancel ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onCancel}
              data-testid="avatar-3d-cancel"
            >
              {cancelLabel ?? (isZh ? "取消" : "Cancel")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => void handleSubmit()}
            data-testid="avatar-3d-save"
            className="gap-1.5"
          >
            <Sparkles aria-hidden className="h-3.5 w-3.5" />
            {busy ? t("profile.avatar3dSaving") : t("profile.avatar3dSave")}
          </Button>
        </div>
      </div>
    </div>
  );
});
