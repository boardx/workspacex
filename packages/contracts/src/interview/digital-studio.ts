import { z } from "zod";

// Private working copies can contain several participants' transcripts.
// Audio bytes are not part of the studio protocol.
export const DIGITAL_INTERVIEW_STUDIO_MAX_BYTES = 2 * 1024 * 1024;

const count = z.number().int().nonnegative().max(2_147_483_647);
// PostgreSQL jsonb cannot represent NULs or unpaired surrogate code units.
// Bound nesting before serializing unstructured workbench data.
function validDocument(value: unknown, depth = 0): boolean {
  if (depth > 64) return false;
  if (typeof value === "string") return !/[\u0000\ud800-\udfff]/u.test(value);
  if (typeof value === "number") return Number.isFinite(value);
  // Optional draft fields are omitted on the wire by JSON.stringify.
  if (value === undefined || value === null || typeof value === "boolean") return true;
  if (typeof value !== "object") return false;
  return Object.entries(value).every(([k, v]) => validDocument(k, depth + 1) && validDocument(v, depth + 1));
}
const card = z.object({
  mode: z.enum(["sim", "real"]),
  title: z.string().trim().min(1).max(512),
  brief: z.string().max(65_536),
  tags: z.array(z.string().trim().min(1).max(128)).max(64),
  stage: z.string().trim().min(1).max(128),
  summary: z.object({
    people: count,
    done: count,
    total: count,
    recordings: count,
    reportReady: z.boolean().optional(),
    roster: z.string().max(8_192),
  }).strict(),
}).strict();

export const DigitalInterviewStudioData = card.extend({
  payload: z.record(z.string(), z.unknown()),
}).refine(value => validDocument(value), "Invalid studio document");
export type DigitalInterviewStudioData = z.infer<typeof DigitalInterviewStudioData>;

const id = z.object({ interviewId: z.string().min(1) }).strict();
export const DigitalInterviewStudio = z.union([
  z.object({ version: z.literal(0), data: z.null() }).strict(),
  z.object({ version: count.positive(), data: DigitalInterviewStudioData }).strict(),
]);
export const DigitalInterviewStudioCard = id.extend({ version: count.positive(), data: card });
export const SaveDigitalInterviewStudio = z.object({
  expectedVersion: count,
  data: DigitalInterviewStudioData,
}).strict();

const readErrors = ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const;
export const digitalStudioOperations = {
  listDigitalInterviewStudios: {
    method: "GET", path: "/interviews/digital-studios",
    in: z.object({}).strict(),
    out: z.object({ items: z.array(DigitalInterviewStudioCard) }).strict(),
    err: readErrors,
  },
  getDigitalInterviewStudio: {
    method: "GET", path: "/interviews/digital/:interviewId/studio",
    in: id,
    out: DigitalInterviewStudio,
    err: readErrors,
  },
  saveDigitalInterviewStudio: {
    method: "PUT", path: "/interviews/digital/:interviewId/studio",
    in: SaveDigitalInterviewStudio.extend(id.shape),
    out: DigitalInterviewStudio,
    err: [...readErrors, "CONCURRENT_MODIFICATION", "DIGITAL_INTERVIEW_INPUT_INVALID"],
  },
} as const;
