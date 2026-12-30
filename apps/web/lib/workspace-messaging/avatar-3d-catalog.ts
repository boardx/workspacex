import { workspaceSpatial3d as S } from "@repo/contracts";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { readLocalAvatar, writeLocalAvatar } from "./local-first-store";
import { readMyAvatar, saveMyAvatar, type AvatarConfig } from "./spatial-3d-api";

export type AvatarStudioPose = "idle" | "wave" | "seated" | "celebrate";
export type AvatarStudioLighting = "daylight" | "warm_sunset" | "neon_cyber";
export type AvatarStudioCameraView = "studio_45" | "portrait" | "full";

export interface AvatarColorSwatch {
  readonly hex: string;
  readonly zh: string;
  readonly en: string;
  /** True when the swatch is bright enough to require a dark checkmark icon */
  readonly lightSwatch?: boolean;
}

export const AVATAR_SKIN_TONES: readonly AvatarColorSwatch[] = [
  { hex: "#fbe5d6", zh: "瓷白暖肤", en: "Warm Porcelain", lightSwatch: true },
  { hex: "#f4d1bc", zh: "浅杏柔肤", en: "Soft Peach", lightSwatch: true },
  { hex: "#d8ab8e", zh: "自然暖麦", en: "Warm Beige", lightSwatch: true },
  { hex: "#b98462", zh: "蜜糖琥珀", en: "Honey Amber" },
  { hex: "#8d5b3e", zh: "焦糖古铜", en: "Rich Bronze" },
  { hex: "#5c3b28", zh: "深邃可可", en: "Deep Espresso" },
] as const;

export const AVATAR_HAIR_COLORS: readonly AvatarColorSwatch[] = [
  { hex: "#2c2e35", zh: "曜石黑", en: "Obsidian Black" },
  { hex: "#6b4423", zh: "摩卡棕", en: "Mocha Brown" },
  { hex: "#8b3a2b", zh: "栗木红棕", en: "Chestnut Auburn" },
  { hex: "#b58143", zh: "亚麻暖金", en: "Warm Flaxen", lightSwatch: true },
  { hex: "#c84b31", zh: "落日琥珀", en: "Sunset Copper" },
  { hex: "#4b5563", zh: "银雾灰", en: "Slate Ash" },
  { hex: "#1e293b", zh: "午夜靛蓝", en: "Midnight Indigo" },
  { hex: "#e2e8f0", zh: "极光银白", en: "Arctic Silver", lightSwatch: true },
] as const;

export const AVATAR_OUTFIT_COLORS: readonly AvatarColorSwatch[] = [
  { hex: "#3b6e66", zh: "松石青绿", en: "Pine Jade" },
  { hex: "#2563eb", zh: "皇家钴蓝", en: "Cobalt Blue" },
  { hex: "#4f46e5", zh: "星云靛紫", en: "Indigo Iris" },
  { hex: "#1e293b", zh: "石墨深灰", en: "Graphite Navy" },
  { hex: "#0f766e", zh: "深海孔雀绿", en: "Deep Teal" },
  { hex: "#b45309", zh: "暖陶赭石", en: "Terracotta Ochre" },
  { hex: "#be123c", zh: "勃艮第绯红", en: "Burgundy Crimson" },
  { hex: "#c28e5c", zh: "燕麦驼色", en: "Camel Sand", lightSwatch: true },
] as const;

export const AVATAR_ACCENT_COLORS: readonly AvatarColorSwatch[] = [
  { hex: "#e2a856", zh: "流金琥珀", en: "Warm Gold", lightSwatch: true },
  { hex: "#38bdf8", zh: "智算天青", en: "Spatial Cyan", lightSwatch: true },
  { hex: "#e06d53", zh: "活力珊瑚", en: "Vibrant Coral" },
  { hex: "#34d399", zh: "薄荷翡翠", en: "Mint Emerald", lightSwatch: true },
  { hex: "#818cf8", zh: "霓虹薰衣草", en: "Soft Periwinkle", lightSwatch: true },
  { hex: "#f8fafc", zh: "象牙纯白", en: "Crisp Ivory", lightSwatch: true },
  { hex: "#475569", zh: "冷钢灰", en: "Steel Slate" },
] as const;

export const AVATAR_QUICK_EMOTES = ["👋", "🎉", "💡", "☕", "🔥", "🚀", "👏", "✨"] as const;

export interface AvatarPersonaPreset {
  readonly id: string;
  readonly zh: string;
  readonly en: string;
  readonly badgeZh: string;
  readonly badgeEn: string;
  readonly config: Omit<AvatarConfig, "userId" | "updatedAt" | "badgeTitle">;
}

export const AVATAR_PERSONA_PRESETS: readonly AvatarPersonaPreset[] = [
  {
    id: "architect",
    zh: "产品架构师",
    en: "Product Architect",
    badgeZh: "产品架构师",
    badgeEn: "Product Architect",
    config: {
      archetype: "standard",
      skinTone: "#d8ab8e",
      hairStyle: "short",
      hairColor: "#2c2e35",
      outfitStyle: "blazer",
      outfitColor: "#1e293b",
      accentColor: "#e2a856",
      accessory: "glasses",
      favoriteEmote: "💡",
    },
  },
  {
    id: "ai_researcher",
    zh: "AI 研究员",
    en: "AI Researcher",
    badgeZh: "AI 空间探索者",
    badgeEn: "AI Spatial Explorer",
    config: {
      archetype: "slim",
      skinTone: "#f4d1bc",
      hairStyle: "bob",
      hairColor: "#1e293b",
      outfitStyle: "hoodie",
      outfitColor: "#4f46e5",
      accentColor: "#38bdf8",
      accessory: "vr_visor",
      favoriteEmote: "🚀",
    },
  },
  {
    id: "designer",
    zh: "空间设计师",
    en: "Spatial Designer",
    badgeZh: "体验与空间设计",
    badgeEn: "Spatial UX Lead",
    config: {
      archetype: "slim",
      skinTone: "#fbe5d6",
      hairStyle: "bun",
      hairColor: "#8b3a2b",
      outfitStyle: "sweater",
      outfitColor: "#3b6e66",
      accentColor: "#e06d53",
      accessory: "none",
      favoriteEmote: "✨",
    },
  },
  {
    id: "strategist",
    zh: "战略顾问",
    en: "Strategy Lead",
    badgeZh: "首席战略顾问",
    badgeEn: "Principal Advisor",
    config: {
      archetype: "standard",
      skinTone: "#b98462",
      hairStyle: "wave",
      hairColor: "#6b4423",
      outfitStyle: "blazer",
      outfitColor: "#c28e5c",
      accentColor: "#f8fafc",
      accessory: "glasses",
      favoriteEmote: "☕",
    },
  },
  {
    id: "hacker",
    zh: "全栈极客",
    en: "Systems Hacker",
    badgeZh: "核心引擎工程师",
    badgeEn: "Core Systems Eng",
    config: {
      archetype: "athletic",
      skinTone: "#d8ab8e",
      hairStyle: "spiky",
      hairColor: "#4b5563",
      outfitStyle: "hoodie",
      outfitColor: "#0f766e",
      accentColor: "#34d399",
      accessory: "headphones",
      favoriteEmote: "🔥",
    },
  },
  {
    id: "host",
    zh: "共创主理人",
    en: "Workshop Host",
    badgeZh: "工作坊主理人",
    badgeEn: "Workshop Facilitator",
    config: {
      archetype: "athletic",
      skinTone: "#8d5b3e",
      hairStyle: "short",
      hairColor: "#2c2e35",
      outfitStyle: "tshirt",
      outfitColor: "#2563eb",
      accentColor: "#e2a856",
      accessory: "hat",
      favoriteEmote: "🎉",
    },
  },
] as const;

const EDITABLE_KEYS = [
  "archetype",
  "skinTone",
  "hairStyle",
  "hairColor",
  "outfitStyle",
  "outfitColor",
  "accentColor",
  "accessory",
  "badgeTitle",
  "favoriteEmote",
] as const satisfies readonly (keyof Omit<AvatarConfig, "userId" | "updatedAt">)[];

export function extractEditableAvatar(avatar: AvatarConfig): Omit<AvatarConfig, "userId" | "updatedAt"> {
  return {
    archetype: avatar.archetype,
    skinTone: avatar.skinTone,
    hairStyle: avatar.hairStyle,
    hairColor: avatar.hairColor,
    outfitStyle: avatar.outfitStyle,
    outfitColor: avatar.outfitColor,
    accentColor: avatar.accentColor,
    accessory: avatar.accessory,
    badgeTitle: avatar.badgeTitle,
    favoriteEmote: avatar.favoriteEmote,
  };
}

export function isAvatarDraftDirty(a: AvatarConfig, b: AvatarConfig): boolean {
  return EDITABLE_KEYS.some((key) => a[key] !== b[key]);
}

export function randomizeAvatarDraft(prev: AvatarConfig): AvatarConfig {
  const archetypes = ["slim", "standard", "athletic"] as const;
  const hairs = ["short", "bob", "bun", "spiky", "wave", "bald"] as const;
  const outfits = ["blazer", "hoodie", "sweater", "tshirt"] as const;
  const accs = ["none", "glasses", "headphones", "hat", "vr_visor"] as const;
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
  return {
    ...prev,
    archetype: pick(archetypes),
    skinTone: pick(AVATAR_SKIN_TONES).hex,
    hairStyle: pick(hairs),
    hairColor: pick(AVATAR_HAIR_COLORS).hex,
    outfitStyle: pick(outfits),
    outfitColor: pick(AVATAR_OUTFIT_COLORS).hex,
    accentColor: pick(AVATAR_ACCENT_COLORS).hex,
    accessory: pick(accs),
    favoriteEmote: pick(AVATAR_QUICK_EMOTES),
  };
}

export const AVATAR_3D_UPDATED_EVENT = "wsx:avatar-3d-updated";

export function broadcastAvatar3dUpdated(avatar: AvatarConfig): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AvatarConfig>(AVATAR_3D_UPDATED_EVENT, { detail: avatar }));
}

export function subscribeAvatar3dUpdated(listener: (avatar: AvatarConfig) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<AvatarConfig>).detail;
    if (detail) listener(detail);
  };
  window.addEventListener(AVATAR_3D_UPDATED_EVENT, handler);
  return () => window.removeEventListener(AVATAR_3D_UPDATED_EVENT, handler);
}

export function isLocalOnlyAvatarSession(sessionToken?: string | null): boolean {
  if (!sessionToken || sessionToken === "preview-token") return true;
  return isGuestLocalSession(sessionToken);
}

/**
 * Loads the current user's 3D AvatarConfig from local-first IndexedDB cache first,
 * then reconciles with `/messaging/spatial/avatar/me` when authenticated.
 */
export async function loadMyAvatarProfile(opts: {
  sessionToken?: string | null;
  userId?: string | null;
}): Promise<AvatarConfig> {
  const uid = opts.userId || "local-user";
  const local = await readLocalAvatar(uid).catch(() => null);
  if (isLocalOnlyAvatarSession(opts.sessionToken)) {
    return local ? S.AvatarConfig.parse(local) : S.AvatarConfig.parse({ userId: uid });
  }
  try {
    const remote = await readMyAvatar(opts.sessionToken!);
    await writeLocalAvatar(uid, remote).catch(() => {});
    return remote;
  } catch {
    return local ? S.AvatarConfig.parse(local) : S.AvatarConfig.parse({ userId: uid });
  }
}

/**
 * Persists the user's 3D AvatarConfig to backend (when authenticated) + local-first
 * IndexedDB, and broadcasts an update event so Profile, 3D Office, and 3D Huddle stay in sync.
 */
export async function saveMyAvatarProfile(
  opts: { sessionToken?: string | null; userId?: string | null },
  input: Omit<AvatarConfig, "userId" | "updatedAt">,
): Promise<AvatarConfig> {
  const uid = opts.userId || "local-user";
  const validated = S.AvatarConfig.omit({ userId: true, updatedAt: true }).parse(input);
  if (isLocalOnlyAvatarSession(opts.sessionToken)) {
    const localSaved = S.AvatarConfig.parse({
      ...validated,
      userId: uid,
      updatedAt: new Date().toISOString(),
    });
    await writeLocalAvatar(uid, localSaved).catch(() => {});
    broadcastAvatar3dUpdated(localSaved);
    return localSaved;
  }
  const saved = await saveMyAvatar(opts.sessionToken!, validated);
  await writeLocalAvatar(uid, saved).catch(() => {});
  broadcastAvatar3dUpdated(saved);
  return saved;
}
