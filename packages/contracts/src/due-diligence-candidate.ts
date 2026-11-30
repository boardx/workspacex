import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const area = z.enum(["corporate-records", "commercial-records", "operations-records"]);
const item = z.object({ itemId: id, area, expectedSource: source, requiredAnchors: z.array(id).min(1).max(12) }).strict();
const observation = z.object({
  observationId: id, itemId: id, projectId: id, packetId: id, source, anchor: id,
  status: z.enum(["reviewable", "unreadable"]),
}).strict();

export const DueDiligenceCandidateInput = z.object({
  syntheticOnly: z.literal(true), projectId: id, packetId: id, registerSource: source,
  items: z.array(item).min(1).max(30), observations: z.array(observation).max(300),
}).strict();

export const DueDiligenceCandidateOutput = z.object({
  summary: z.string().min(1).max(180), projectId: id, packetId: id, registerSource: source,
  areas: z.array(z.object({
    area,
    reviewableItems: z.number().int().nonnegative(),
    registeredItems: z.number().int().positive(),
    items: z.array(item.extend({
      status: z.enum(["anchors-reviewable", "coverage-incomplete"]),
      anchors: z.array(z.object({
        anchor: id,
        status: z.enum(["missing", "unreadable", "conflicting", "reviewable"]),
        observations: z.array(observation).max(300),
      }).strict()).min(1).max(12),
      obsoleteObservationIds: z.array(id).max(300),
      unregisteredObservationIds: z.array(id).max(300),
    })).min(1).max(30),
  }).strict()).min(1).max(3),
  assumptions: z.tuple([z.literal("fixture-observations-are-unverified")]),
  riskFlags: z.tuple([z.literal("document-coverage-only"), z.literal("substantive-review-outstanding")]),
  recommendation: z.literal("obtain-missing-anchors-and-review-underlying-material"),
  validation: z.literal("checked-packet-source-and-anchor-coverage"),
  humanReviewRequired: z.literal(true),
}).strict();
