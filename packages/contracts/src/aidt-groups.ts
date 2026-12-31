/** A project owns multiple independent AIDT workshops. Group membership never grants Project access. */
import { z } from "zod";
import { AidtCover } from "./aidt-cover";
export { AidtCover };

const idMaxChars = 200;
const id = z.string().min(1).max(idMaxChars);
const name = z.string().trim().min(1).max(120);
export const AIDT_GROUP_MEMBER_LIMIT = 500;
const memberIds = z.array(id).max(AIDT_GROUP_MEMBER_LIMIT);
// JSON.stringify can escape each UTF-16 unit as six ASCII bytes, plus quotes and a comma per ID.
export const AIDT_GROUP_ROSTER_MAX_BYTES = AIDT_GROUP_MEMBER_LIMIT * (6 * idMaxChars + 3) + 2;
const revision = z.number().int().min(0).max(2147483647);
const empty = z.object({}).strict();
export const AidtGroupParams = z.object({ projectId: id, groupId: id }).strict();
export const AIDT_GROUP_BODY_LIMIT_BYTES = 16 * 1024 * 1024;
export const AIDT_STORYBOARD_LIMITS = {
  frames: 12, title: 500, desc: 4000, imagePrompt: 4000, prototypeStyle: 200, iterationNote: 1000,
} as const;

export const AidtGroupDetails = z.object({
  description: z.string().trim().max(500).optional(),
  task: z.string().trim().max(500).optional(),
  scenario: z.string().trim().max(500).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  cover: AidtCover.optional(),
}).strict();
export type AidtGroupDetails = z.infer<typeof AidtGroupDetails>;
export const AidtGroupSummary = AidtGroupDetails.extend({
  id, name, memberIds, revision,
  // Only returned for includeCreator=1. Null means no recorded creator.
  creatorId: id.nullable().optional(),
  canOpen: z.boolean(),
  updatedAt: z.string().datetime(),
  completedSteps: z.number().int().min(0).max(6),
  reported: z.boolean(),
}).strict();
export type AidtGroupSummary = z.infer<typeof AidtGroupSummary>;
export const AidtGroupError = z.enum([
  "AIDT_GROUP_NOT_FOUND", "AIDT_GROUP_FORBIDDEN", "AIDT_GROUP_MEMBER_CONFLICT",
  "AIDT_GROUP_REVISION_CONFLICT", "AIDT_GROUP_INVALID", "AIDT_GROUP_TOO_LARGE",
  "AIDT_GROUP_UNAVAILABLE", "AIDT_GROUP_MODEL_UNAVAILABLE",
  "AIDT_IMAGE_TARIFF_MISSING", "AIDT_IMAGE_QUOTA_UNSUPPORTED", "AIDT_IMAGE_NOT_CONFIGURED",
  "CREDIT_REQUIRED", "CREDIT_ACCOUNTING_UNAVAILABLE",
]);
export type AidtGroupError = z.infer<typeof AidtGroupError>;

const collection = "/projects/:projectId/aidt-groups";
const resource = `${collection}/:groupId` as const;
const result = z.object({ group: AidtGroupSummary }).strict();
const rosterChange = z.object({ memberIds, previousMemberIds: memberIds, revision }).strict();
const groupEdit = AidtGroupDetails.extend({
  name, ...rosterChange.shape,
  // A project founder can fill in a missing creator, never replace one.
  assignCreatorId: id.optional(),
}).strict();
export type AidtRosterChange = z.infer<typeof rosterChange>;
export type AidtGroupEdit = z.infer<typeof groupEdit>;
// Validate the structures Studio iterates on load and retain additional per-stage fields.
const strings = z.record(z.string());
const cards = z.array(z.string().nullable());
// Shared gallery and interview fields are interpolated into image sources and identifiers.
// Apply this recursively to nested decks as well as their active, top-level frames.
const imageKeys = new Set(["dataUrl", "photoDataUrl", "previewDataUrl", "discoveryPhoto", "personaPhoto", "customPrototypeImage"]);
const raster = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/]+={0,2}$/i;
function validStepMedia(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== "object") return true;
  if (depth > 32) return false;
  if (Array.isArray(value)) return value.every(item => validStepMedia(item, depth + 1));
  for (const [key, item] of Object.entries(value)) {
    if (item === null) continue;
    if (imageKeys.has(key) && (typeof item !== "string" || (item !== "" && !raster.test(item)))) return false;
    if (key === "id" && (typeof item !== "string" || !/^[\w-]{1,200}$/.test(item))) return false;
    if (["rank", "version", "index"].includes(key) && (!Number.isSafeInteger(item) || item < 0)) return false;
    if (!validStepMedia(item, depth + 1)) return false;
  }
  return true;
}
const step = z.object({
  confirmed: z.boolean(), fields: strings,
  notes: z.array(z.record(z.unknown())),
  interviews: z.array(z.record(z.unknown())),
}).passthrough().refine(value => validStepMedia(value));
const workshop = z.object({
  id, title: z.string(), teamName: z.string(), members: z.string(), tags: z.array(z.string()),
  createdAt: z.string(), updatedAt: z.string(),
  engine: z.object({ port: z.number().int(), model: z.string(), lang: z.string() }).passthrough(),
  steps: z.array(step).length(6),
  artifacts: z.object({ drafts: cards, saved: cards }).passthrough(),
  report: z.object({ confirmed: z.boolean(), facts: strings, markdown: z.string().nullable() }).passthrough(),
}).passthrough();
export type AidtGroupWorkshop = z.infer<typeof workshop>;
// Only the managed text binding can be invoked through this endpoint. The
// physical provider and model are resolved by the kernel, never by the frame.
const managedBinding = z.object({
  modelId: z.literal("workspacex-cloud"), provider: z.literal("WorkspaceX"),
}).strict();
const managedRequest = z.object({
  revision,
  cloud: managedBinding.extend({
    enabled: z.literal(true), preset: z.enum(["hybrid-cn", "hybrid-flagship", "custom"]),
    slotId: z.literal("chat.reasoning"), selectionMode: z.literal("explicit-user"),
    explicitUserCloudConsent: z.literal(true), explicitPrivacyOverride: z.boolean(),
    authorizationBinding: managedBinding.extend({ userId: id }),
    modeBadge: z.string().max(100).optional(),
  }),
  instruction: z.string().trim().min(1).max(4096),
  prompt: z.string().trim().min(1).max(16000),
}).strict();

const generatedImage = z.object({ dataUrl: AidtCover }).strict();
export const operations = {
  cover: { method: "POST", path: "/projects/aidt-cover",
    in: z.object({ name: z.string().trim().min(1).max(200) }).strict(), out: generatedImage, err: AidtGroupError },
  portrait: { method: "POST", path: `${resource}/portrait`,
    in: z.object({ revision, personaId: id, explicitImageConsent: z.literal(true) }).strict(),
    out: generatedImage, err: AidtGroupError },
  storyboardImage: { method: "POST", path: `${resource}/storyboard-image`,
    in: z.object({
      revision, storyboardId: id, frameIndex: z.number().int().min(0).lt(AIDT_STORYBOARD_LIMITS.frames),
      explicitImageConsent: z.literal(true), iterationNote: z.string().trim().max(AIDT_STORYBOARD_LIMITS.iterationNote).optional(),
    }).strict(), out: generatedImage, err: AidtGroupError },
  list: { method: "GET", path: collection, in: empty,
    out: z.object({ groups: z.array(AidtGroupSummary) }).strict(), err: AidtGroupError },
  create: { method: "POST", path: collection,
    in: AidtGroupDetails.extend({ name, memberIds: memberIds.optional() }).strict(), out: result, err: AidtGroupError },
  // Full replacement of the editable group profile and roster. The workshop itself
  // is never sent by a project administrator or written by this operation.
  edit: { method: "PUT", path: `${resource}/details`,
    in: groupEdit, out: result, err: AidtGroupError },
  read: { method: "GET", path: resource, in: empty,
    out: result.extend({ workshop: workshop.nullable(), projectName: z.string(), memberNames: z.array(z.string()) }),
    err: AidtGroupError },
  save: { method: "PUT", path: resource,
    in: z.object({ revision, workshop }).strict(), out: result, err: AidtGroupError },
  generate: { method: "POST", path: `${resource}/generate`, in: managedRequest,
    out: z.object({ text: z.string().trim().min(1).max(64000), model: id }).strict(), err: AidtGroupError },
  members: { method: "POST", path: `${resource}/members`,
    in: rosterChange, out: result, err: AidtGroupError },
  join: { method: "POST", path: `${resource}/join`, in: empty, out: result, err: AidtGroupError },
} as const;
