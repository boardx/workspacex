import { z } from "zod";

const id = z.string().min(1).max(100);
const day = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const region = z.enum(["CN", "US"]);
const kind = z.enum(["demand-letter", "information-request"]);
const slot = z.enum(["request-copy", "receipt-record", "scope-note", "issuer-reference", "supporting-index"]);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({ projectId: id, packetId: id, intent: z.literal("check-synthetic-demand-packet") }).strict();
const material = z.object({
  itemId: id, projectId: id, packetId: id, slot, source, status: z.enum(["readable-in-fixture", "needs-review"]),
}).strict();

export const DemandIntakeCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope,
  request: z.object({
    kind, declaredRegion: z.union([region, z.literal("unknown")]), receivedOn: day.nullable(),
    declaredReplyBy: z.object({ date: day, source }).strict().nullable(), stewardRef: id.nullable(),
  }).strict(),
  policy: z.object({ projectId: id, kind, region, requiredSlots: z.array(slot).min(1).max(5), source }).strict(),
  materials: z.array(material).max(15),
}).strict();

export const DemandIntakeCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  scope,
  kind,
  state: z.enum(["ready-for-administrative-review", "held-for-review"]),
  policySource: source,
  dates: DemandIntakeCandidateInput.shape.request.pick({ receivedOn: true, declaredReplyBy: true }),
  checklist: z.array(z.object({
    slot,
    status: z.enum(["declared-readable", "missing", "conflicting", "pending-review"]),
    evidence: z.array(material.pick({ itemId: true, source: true, status: true })).max(15),
  }).strict()).min(1).max(5),
  issues: z.array(z.enum(["region-unknown", "policy-region-mismatch", "received-date-unknown",
    "reply-date-unstated", "declared-date-order-conflict", "steward-unknown"])).max(6),
  extraItemIds: z.array(id).max(15),
  validation: z.literal("checked-administrative-packet-scope-and-evidence-slots"),
  assumptions: z.tuple([z.literal("synthetic-intake-policy-only")]),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("no-legal-deadline-determined")]),
  recommendation: z.literal("review-packet-and-resolve-evidence-gaps"),
  humanReviewRequired: z.literal(true),
}).strict();
