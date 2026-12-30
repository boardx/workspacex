"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileJson,
  RotateCcw,
  Shuffle,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from "lucide-react";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  exportAvatarToGlbBuffer,
  parseImportedAvatarRecipe,
  serializeAvatarRecipe,
  triggerBrowserDownload,
} from "@/lib/avatar-3d/viewx-export";
import {
  AVATAR_MOTION_RANGES,
  DEFAULT_AVATAR_MOTION,
  isDefaultAvatarMotion,
  loadSavedAvatarMotion,
  saveAvatarMotion,
  startAvatarSpeechAudition,
  type AvatarMotionSettings,
} from "@/lib/avatar-3d/viewx-speech-motion";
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
import { Avatar3dStage, type ActiveAvatarSpeech } from "./avatar-3d-stage";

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
  const [motion, setMotion] = React.useState<AvatarMotionSettings>(() =>
    loadSavedAvatarMotion(avatar.userId),
  );
  const [greeting, setGreeting] = React.useState("");
  const [activeSpeech, setActiveSpeech] = React.useState<ActiveAvatarSpeech | null>(null);
  const stopAuditionRef = React.useRef<(() => void) | null>(null);
  const importInputRef = React.useRef<HTMLInputElement>(null);

  const [exportingGlb, setExportingGlb] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [saveState, setSaveState] = React.useState<"idle" | "saved" | "imported" | "error">("idle");
  const [errorKind, setErrorKind] = React.useState<"expired" | "failed" | "import_invalid" | null>(null);

  React.useEffect(() => {
    return () => {
      stopAuditionRef.current?.();
    };
  }, []);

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
  const effectiveGreeting =
    greeting.trim() ||
    t("profile.avatar3dDefaultGreeting", {
      name: displayName || (isZh ? "新成员" : "Teammate"),
    });

  const updateDraft = React.useCallback((updater: (prev: AvatarConfig) => AvatarConfig) => {
    setDraft(updater);
    setSaveState("idle");
    setErrorKind(null);
  }, []);

  const handleMotionChange = React.useCallback(
    (patch: Partial<AvatarMotionSettings>) => {
      setMotion((prev) => saveAvatarMotion(avatar.userId, { ...prev, ...patch }));
    },
    [avatar.userId],
  );

  const handleToggleAudition = React.useCallback(() => {
    if (activeSpeech) {
      stopAuditionRef.current?.();
      stopAuditionRef.current = null;
      setActiveSpeech(null);
      return;
    }
    setCameraView("portrait");
    stopAuditionRef.current = startAvatarSpeechAudition({
      text: effectiveGreeting,
      locale,
      motion,
      onStart: (rhythm) => {
        setActiveSpeech({ rhythm, startedAtMs: performance.now() });
      },
      onEnd: () => {
        stopAuditionRef.current = null;
        setActiveSpeech(null);
      },
    });
  }, [activeSpeech, effectiveGreeting, locale, motion]);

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

  const handleExportGlb = React.useCallback(async () => {
    setExportingGlb(true);
    try {
      const glb = await exportAvatarToGlbBuffer(draft, displayName);
      const slug = (displayName || "workspacex-avatar").trim().replace(/\s+/g, "-");
      triggerBrowserDownload(`${slug}-3d.glb`, glb, "model/gltf-binary");
    } catch {
      setSaveState("error");
      setErrorKind("failed");
    } finally {
      setExportingGlb(false);
    }
  }, [draft, displayName]);

  const handleExportRecipe = React.useCallback(() => {
    const json = serializeAvatarRecipe(draft, motion, greeting);
    const slug = (displayName || "workspacex-avatar").trim().replace(/\s+/g, "-");
    triggerBrowserDownload(`${slug}-avatar-recipe.json`, json, "application/json");
  }, [draft, motion, greeting, displayName]);

  const handleImportRecipeFile = React.useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const imported = parseImportedAvatarRecipe(text);
        setDraft((prev) => ({ ...prev, ...imported.avatar }));
        setMotion(saveAvatarMotion(avatar.userId, imported.motion));
        if (imported.greeting) setGreeting(imported.greeting);
        setSaveState("imported");
        setErrorKind(null);
      } catch {
        setSaveState("error");
        setErrorKind("import_invalid");
      }
    },
    [avatar.userId],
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
  const greetingInputId = `${uid}-avatar-greeting`;
  const motionKeys = ["speed", "jaw", "head", "blink"] as const;

  return (
    <div className="flex flex-col gap-4" data-testid="avatar-3d-studio">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[16.5rem_minmax(0,1fr)]">
        {/* Left Column: ViewX 3D Sculpture Stage + Voice Lip-Sync Audition + GLB/Recipe IO */}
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
            motion={motion}
            activeSpeech={activeSpeech}
            isZh={isZh}
            compact={compactStage}
          />

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant={activeSpeech ? "primary" : "secondary"}
              onClick={handleToggleAudition}
              data-testid="avatar-3d-audition-btn"
              className="flex-1"
            >
              {activeSpeech ? (
                <Square aria-hidden className="h-3 w-3" />
              ) : (
                <Volume2 aria-hidden className="h-3 w-3" />
              )}
              {activeSpeech ? t("profile.avatar3dAuditionStop") : t("profile.avatar3dAudition")}
            </Button>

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
          </div>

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

          {/* ViewX Blender-ready GLB & Recipe Export / Import Bar */}
          <div className="flex items-center justify-between gap-1 rounded-control border border-border bg-muted/30 px-2 py-1">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={exportingGlb}
              onClick={() => void handleExportGlb()}
              data-testid="avatar-3d-export-glb"
            >
              <Download aria-hidden className="h-3 w-3" />
              {exportingGlb ? t("profile.avatar3dExportingGlb") : t("profile.avatar3dExportGlb")}
            </Button>

            <div className="flex items-center gap-0.5">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={handleExportRecipe}
                data-testid="avatar-3d-export-json"
              >
                <FileJson aria-hidden className="h-3 w-3" />
                {t("profile.avatar3dExportJson")}
              </Button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleImportRecipeFile(e)}
                data-testid="avatar-3d-import-file-input"
              />
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => importInputRef.current?.click()}
                data-testid="avatar-3d-import-json"
              >
                <Upload aria-hidden className="h-3 w-3" />
                {t("profile.avatar3dImportJson")}
              </Button>
            </div>
          </div>

          <p className="text-center text-10 text-muted-foreground">
            {t("profile.avatar3dDragHint")}
          </p>
        </div>

        {/* Right Column: Persona Presets + 3-Tab Customization Controls */}
        <div className="flex min-w-0 flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-11 font-medium text-muted-foreground">
                {t("profile.avatar3dPresets")}
              </span>
              <Badge tone={dirty ? "warning" : "neutral"} data-testid="avatar-3d-sync-badge">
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

          {/* Tab Panel 3: Nameplate, Emote, Voice Greeting & ViewX Motion Rig Tuning */}
          {activeTab === "identity" ? (
            <div className="flex flex-col gap-3" data-testid="avatar-3d-panel-identity">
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
                  <div className="flex flex-wrap gap-1">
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
                            "flex h-7 w-7 items-center justify-center rounded-control border text-13 transition-all duration-fast hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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

              {/* ViewX Speech Line + Tunable Lip-Sync & Expression Multipliers */}
              <div
                data-testid="avatar-3d-motion-panel"
                className="flex flex-col gap-2.5 rounded-card border border-border bg-muted/35 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-12 font-semibold text-card-foreground">
                    {t("profile.avatar3dMotionTitle")}
                  </span>
                  {!isDefaultAvatarMotion(motion) ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        setMotion(saveAvatarMotion(avatar.userId, DEFAULT_AVATAR_MOTION))
                      }
                      data-testid="avatar-3d-motion-reset"
                    >
                      {t("profile.avatar3dMotionReset")}
                    </Button>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor={greetingInputId}>{t("profile.avatar3dGreetingLabel")}</Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id={greetingInputId}
                      value={greeting}
                      maxLength={80}
                      data-testid="avatar-3d-greeting-input"
                      onChange={(e) => setGreeting(e.target.value.slice(0, 80))}
                      placeholder={effectiveGreeting}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant={activeSpeech ? "primary" : "outline"}
                      onClick={handleToggleAudition}
                      data-testid="avatar-3d-audition-inline"
                    >
                      <Volume2 aria-hidden className="h-3 w-3" />
                      {activeSpeech ? t("profile.avatar3dAuditionStop") : t("profile.avatar3dAudition")}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {motionKeys.map((key) => {
                    const spec = AVATAR_MOTION_RANGES[key];
                    const sliderId = `${uid}-motion-${key}`;
                    const val = motion[key];
                    const formatted =
                      key === "speed" ? `${val.toFixed(2)}×` : `${Math.round(val * 100)}%`;
                    return (
                      <div key={key} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-11">
                          <Label htmlFor={sliderId} className="text-11 font-medium text-muted-foreground">
                            {isZh ? spec.zh : spec.en}
                          </Label>
                          <span className="font-mono text-11 text-card-foreground">{formatted}</span>
                        </div>
                        <input
                          id={sliderId}
                          type="range"
                          min={spec.min}
                          max={spec.max}
                          step={spec.step}
                          value={val}
                          aria-valuetext={formatted}
                          data-testid={`avatar-3d-motion-${key}`}
                          onChange={(e) =>
                            handleMotionChange({ [key]: Number(e.currentTarget.value) })
                          }
                          className="h-2 w-full cursor-pointer accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      </div>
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
                : errorKind === "import_invalid"
                  ? t("profile.avatar3dImportInvalid")
                  : t("profile.avatar3dSaveFailed")}
            </p>
          ) : saveState === "saved" || saveState === "imported" ? (
            <p
              role="status"
              data-testid="avatar-3d-saved"
              className="flex items-center gap-1.5 text-11 font-medium text-success transition-opacity duration-base"
            >
              <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
              {saveState === "imported" ? t("profile.avatar3dImported") : t("profile.avatar3dSaved")}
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
