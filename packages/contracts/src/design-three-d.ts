import { z } from "zod";

const mm = z.number().finite().min(0.5).max(2500);
const id = z.string().min(1).max(120);
const text = z.string().trim().min(1).max(1200);
export const ThreeDRecipe = z.object({
  shape: z.enum(["box", "cylinder", "housing"]),
  width: mm,
  depth: mm,
  height: mm,
  hole: z.number().finite().min(0).max(1500),
  wall: mm,
}).strict().superRefine((part, ctx) => {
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
export const ThreeDPlan = z.object({
  prompt: text,
  search: z.string().trim().min(2).max(96),
  referenceLength: mm.nullable(),
  variants: z.array(variant).min(2).max(3),
}).strict().superRefine(({ variants }, ctx) => {
  if (new Set(variants.map(({ recipe }) => JSON.stringify(recipe))).size !== variants.length) {
    ctx.addIssue({ code: "custom", path: ["variants"], message: "variants must have distinct geometry" });
  }
});
export type ThreeDPlan = z.infer<typeof ThreeDPlan>;
export const ThreeDReply = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("question"), message: text }).strict(),
  z.object({ kind: z.literal("plan"), message: text, plan: ThreeDPlan }).strict(),
]);
export type ThreeDReply = z.infer<typeof ThreeDReply>;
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
