import { z } from "zod";

const memberId = z.string().min(1).max(200);
const resourceId = z.string().uuid();
const timestamp = z.string().datetime({ offset: true });

/** Steelcase 5-Zone Spatial Palette */
export const SteelcaseZone = z.enum(["focus", "collaborate", "social", "learn", "rejuvenate"]);
export type SteelcaseZone = z.infer<typeof SteelcaseZone>;

/** 4 Core Enterprise Work Scenarios (经营 / 创新 / 项目管理 / 运营) */
export const BusinessWorkScenario = z.enum(["executive", "innovation", "project_management", "operations"]);
export type BusinessWorkScenario = z.infer<typeof BusinessWorkScenario>;

export const SteelcasePosture = z.enum(["seated", "standing", "lounge", "hybrid"]);
export type SteelcasePosture = z.infer<typeof SteelcasePosture>;

export const SteelcasePrivacy = z.enum(["open", "semi_private", "enclosed"]);
export type SteelcasePrivacy = z.infer<typeof SteelcasePrivacy>;

export const SpaceSizeTier = z.enum(["S", "M", "L", "XL"]);
export type SpaceSizeTier = z.infer<typeof SpaceSizeTier>;

export const MonitorDataSource = z.enum([
  "whiteboard",
  "kpi_dashboard",
  "burndown_chart",
  "team_activity",
  "ai_insights",
  "code_metrics",
  "custom_note",
]);
export type MonitorDataSource = z.infer<typeof MonitorDataSource>;

export const SpatialMonitorConfig = z.object({
  slotId: z.string().min(1).max(40),
  title: z.string().min(1).max(80),
  source: MonitorDataSource,
  customText: z.string().max(400).optional(),
  enabled: z.boolean().default(true),
}).strict();
export type SpatialMonitorConfig = z.infer<typeof SpatialMonitorConfig>;

export const SpatialPropPlacement = z.object({
  propId: z.string().min(1).max(64),
  kind: z.enum(["sand3d_glb", "plant", "standing_desk", "acoustic_screen", "sofa", "coffee_bar", "ai_pedestal"]),
  label: z.string().min(1).max(80),
  sand3dAssetId: z.string().max(120).optional(),
  x: z.number().min(-20).max(20),
  y: z.number().min(0).max(6).default(0),
  z: z.number().min(-20).max(20),
  yawDeg: z.number().min(-360).max(360).default(0),
  scale: z.number().min(0.25).max(3).default(1),
}).strict();
export type SpatialPropPlacement = z.infer<typeof SpatialPropPlacement>;

export const AvatarConfig = z.object({
  userId: memberId.optional(),
  archetype: z.enum(["slim", "standard", "athletic"]).default("standard"),
  skinTone: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#d8ab8e"),
  hairStyle: z.enum(["short", "bob", "bun", "spiky", "wave", "bald"]).default("short"),
  hairColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#2c2e35"),
  outfitStyle: z.enum(["hoodie", "blazer", "tshirt", "sweater"]).default("blazer"),
  outfitColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#3b6e66"),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#e2a856"),
  accessory: z.enum(["none", "glasses", "headphones", "hat", "vr_visor"]).default("none"),
  badgeTitle: z.string().max(40).default(""),
  favoriteEmote: z.string().max(16).default("👋"),
  updatedAt: timestamp.optional(),
}).strict();
export type AvatarConfig = z.infer<typeof AvatarConfig>;

export const SpatialOfficeConfig = z.object({
  spaceConfigId: resourceId.optional(),
  scopeKind: z.enum(["personal", "room"]),
  scopeId: z.string().min(1).max(200),
  templateId: z.string().min(1).max(64),
  customName: z.string().min(1).max(120),
  ambientLighting: z.enum(["daylight", "warm_sunset", "night_focus", "neon_cyber"]).default("daylight"),
  monitors: z.array(SpatialMonitorConfig).max(6),
  props: z.array(SpatialPropPlacement).max(24),
  aiHostEnabled: z.boolean().default(true),
  socialRadiusMeters: z.number().min(1.5).max(8).default(3.2),
  updatedAt: timestamp.optional(),
}).strict();
export type SpatialOfficeConfig = z.infer<typeof SpatialOfficeConfig>;

export const SpatialTemplateSpec = z.object({
  templateId: z.string().min(1).max(64),
  code: z.string().min(1).max(16),
  name: z.string().min(1).max(80),
  englishName: z.string().min(1).max(80),
  steelcaseZone: SteelcaseZone,
  businessScenario: BusinessWorkScenario.default("project_management"),
  posture: SteelcasePosture.default("seated"),
  privacy: SteelcasePrivacy.default("semi_private"),
  size: SpaceSizeTier,
  capacity: z.number().int().min(1).max(32),
  styleLabel: z.string().min(1).max(60),
  description: z.string().min(1).max(240),
  dimensions: z.object({ width: z.number(), depth: z.number(), height: z.number() }).strict(),
  palette: z.object({
    bg: z.number().int(),
    floor: z.number().int(),
    wall: z.number().int(),
    wood: z.number().int(),
    accent: z.number().int(),
    rug: z.number().int(),
    metal: z.number().int(),
  }).strict(),
  defaultMonitors: z.array(SpatialMonitorConfig).min(1).max(6),
  defaultProps: z.array(SpatialPropPlacement).max(16),
}).strict();
export type SpatialTemplateSpec = z.infer<typeof SpatialTemplateSpec>;

export const spatialOperations = {
  getMyAvatar: {
    method: "GET", path: "/messaging/spatial/avatar/me",
    out: AvatarConfig,
  },
  saveMyAvatar: {
    method: "PUT", path: "/messaging/spatial/avatar/me",
    in: AvatarConfig.omit({ userId: true, updatedAt: true }),
    out: AvatarConfig,
  },
  getUserAvatar: {
    method: "GET", path: "/messaging/spatial/avatar/:userId",
    in: z.object({ userId: memberId }).strict(),
    out: AvatarConfig,
  },
  getSpaceConfig: {
    method: "GET", path: "/messaging/spatial/spaces/:scopeKind/:scopeId",
    in: z.object({ scopeKind: z.enum(["personal", "room"]), scopeId: z.string().min(1).max(200) }).strict(),
    out: SpatialOfficeConfig,
  },
  saveSpaceConfig: {
    method: "PUT", path: "/messaging/spatial/spaces/:scopeKind/:scopeId",
    in: SpatialOfficeConfig.omit({ spaceConfigId: true, updatedAt: true }),
    out: SpatialOfficeConfig,
  },
  aiDesignSpace: {
    method: "POST", path: "/messaging/spatial/ai/design-space",
    in: z.object({
      scopeKind: z.enum(["personal", "room"]),
      scopeId: z.string().min(1).max(200),
      prompt: z.string().trim().min(2).max(1000),
    }).strict(),
    out: z.object({
      config: SpatialOfficeConfig,
      rationale: z.string(),
    }).strict(),
  },
} as const;
