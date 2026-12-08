import { z } from "zod";

const dimensionLimits = { minimum: 0.5, maximum: 2500, hole: 1500 };
const mm = z.number().finite().min(dimensionLimits.minimum).max(dimensionLimits.maximum);
const scaleDenominator = z.number().int().min(1).max(100_000);
const id = z.string().min(1).max(120);
const text = z.string().trim().min(1).max(1200);
const shape = z.enum(["box", "cylinder", "housing", "spacecraft"]);
const profile = z.enum(["explorer", "transport"]);
const recipe = z.object({
  shape,
  width: mm,
  depth: mm,
  height: mm,
  hole: z.number().finite().min(0).max(dimensionLimits.hole),
  wall: mm,
  profile: profile.optional(),
}).strict();
export const ThreeDRecipe = recipe.superRefine((part, ctx) => {
  if (part.shape === "spacecraft") {
    if (part.hole !== 0) ctx.addIssue({ code: "custom", path: ["hole"], message: "spacecraft has no through-hole" });
    return;
  }
  if (part.profile !== undefined) ctx.addIssue({ code: "custom", path: ["profile"], message: "profile only applies to spacecraft" });
  const extent = Math.min(part.width, part.depth);
  if (part.shape === "housing" && (part.wall * 2 >= extent || part.wall >= part.height)) {
    ctx.addIssue({ code: "custom", path: ["wall"], message: "wall must fit inside the housing" });
  }
  if (part.hole >= (part.shape === "cylinder" ? part.width : part.shape === "housing" ? extent - part.wall * 2 : extent) - .1) {
    ctx.addIssue({ code: "custom", path: ["hole"], message: "hole must fit inside the part" });
  }
});
export type ThreeDRecipe = z.infer<typeof ThreeDRecipe>;

const scenePart = z.object({
  id,
  label: z.string().max(160),
  engine: z.enum(["sand3d", "forma"]),
  size: z.array(z.number().finite().min(0).max(100_000)).length(3),
  scaleDenominator: scaleDenominator.optional(),
}).strict();
export const ThreeDTurn = z.object({ role: z.enum(["user", "assistant"]), text }).strict();
export type ThreeDTurn = z.infer<typeof ThreeDTurn>;

const variant = z.object({
  title: z.string().trim().min(1).max(36),
  why: z.string().trim().min(1).max(150),
  placement: z.enum(["beside", "atop"]),
  replacePartId: id.nullable(),
  recipe: ThreeDRecipe,
}).strict();
const plan = z.object({
  prompt: text,
  search: z.string().trim().min(2).max(96),
  referenceLength: mm.nullable(),
  scaleDenominator: scaleDenominator.optional(),
  variants: z.array(variant).min(2).max(3),
}).strict();
export const ThreeDPlan = plan.superRefine(({ variants }, ctx) => {
  const keys = variants.map(({ recipe: part }) => JSON.stringify([
    part.shape, part.width, part.shape === "cylinder" ? null : part.depth, part.height, part.hole,
    part.shape === "housing" ? part.wall : null, part.shape === "spacecraft" ? part.profile ?? "explorer" : null,
  ]));
  if (new Set(keys).size !== variants.length) {
    ctx.addIssue({ code: "custom", path: ["variants"], message: "variants must have distinct geometry" });
  }
});
export type ThreeDPlan = z.infer<typeof ThreeDPlan>;
const question = z.object({ kind: z.literal("question"), message: text }).strict();
export const ThreeDReply = z.discriminatedUnion("kind", [
  question,
  z.object({ kind: z.literal("plan"), message: text, plan: ThreeDPlan }).strict(),
]);
export type ThreeDReply = z.infer<typeof ThreeDReply>;

// The model describes real dimensions. Only the normalized recipe is sent to the geometry worker.
const sourceMm = z.number().finite().positive().max(100_000_000);
const sourceRecipe = recipe.extend({
  width: sourceMm, depth: sourceMm, height: sourceMm, wall: sourceMm,
  hole: z.number().finite().min(0).max(100_000_000),
});
const SourcePlan = plan.omit({ scaleDenominator: true }).extend({
  referenceLength: sourceMm.nullable(),
  variants: z.array(variant.extend({ recipe: sourceRecipe })).min(2).max(3),
});

export function normalizeThreeDReply(value: unknown): ThreeDReply {
  const candidate = z.object({ kind: z.literal("plan"), message: text, plan: SourcePlan }).strict().safeParse(value);
  if (!candidate.success) {
    const followup = question.safeParse(value);
    if (followup.success) return followup.data;
    throw candidate.error;
  }
  const { plan: source } = candidate.data;
  const required = Math.max(1, (source.referenceLength ?? 0) / dimensionLimits.maximum, ...source.variants.map(({ recipe: part }) =>
    Math.max(part.width / dimensionLimits.maximum, part.depth / dimensionLimits.maximum, part.height / dimensionLimits.maximum,
      part.hole / dimensionLimits.hole, part.shape === "housing" ? part.wall / dimensionLimits.maximum : 0)));
  const scaleDenominator = 10 ** Math.ceil(Math.log10(required));
  const scaled = (size: number) => size / scaleDenominator;
  const normalized = {
    ...source,
    ...(scaleDenominator > 1 ? { scaleDenominator } : {}),
    referenceLength: source.referenceLength === null ? null : Math.max(dimensionLimits.minimum, scaled(source.referenceLength)),
    variants: source.variants.map(({ recipe: part, ...option }) => ({
      ...option,
      recipe: {
        ...part, width: scaled(part.width), depth: scaled(part.depth), height: scaled(part.height),
        wall: part.shape === "housing" ? scaled(part.wall) : Math.max(dimensionLimits.minimum, Math.min(dimensionLimits.maximum, scaled(part.wall))),
        hole: scaled(part.hole),
      },
    })),
  };
  return ThreeDReply.parse({ ...candidate.data, plan: normalized });
}

export const ThreeDConversation = z.object({
  name: z.string().max(200),
  turns: z.array(ThreeDTurn).min(1).max(15),
  scene: z.array(scenePart).max(32),
}).strict().superRefine(({ turns }, ctx) => {
  if (turns.at(-1)?.role !== "user") ctx.addIssue({ code: "custom", path: ["turns"], message: "last turn must be from the user" });
});
export type ThreeDConversation = z.infer<typeof ThreeDConversation>;
export const Sand3DLocator = z.object({
  dataset: z.enum(["sand3d-objaverse", "sand3d-articraft"]),
  row: z.number().int().min(0).max(100_000),
  assetId: z.string().regex(/^[a-z0-9][a-z0-9_.:-]{0,119}$/i),
}).strict();
export type Sand3DLocator = z.infer<typeof Sand3DLocator>;
export const Sand3DResult = Sand3DLocator.extend({
  title: z.string().min(1).max(160),
  attribution: z.string().min(1).max(500),
  sourceLicense: z.enum(["CC-BY-4.0", "CC0-1.0"]),
  datasetUrl: z.string().url(),
}).strict();
export type Sand3DResult = z.infer<typeof Sand3DResult>;
export const Sand3DSearch = z.object({ query: z.string().trim().min(2).max(96) }).strict();
export const Sand3DSearchResults = z.object({ results: z.array(Sand3DResult).max(12) }).strict();
export const Sand3DGeometry = z.object({ usda: z.string().max(1_500_000) }).strict();
