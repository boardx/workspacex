import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const text = z.string().trim().min(1).max(160);
const date = z.string().date();
const checklist = z.object({ geography: text, segment: text, edition: text }).strict();
const source = z.object({
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const attributeClass = z.enum(["feature", "pricing", "integration", "compliance", "positioning"]);
const evidenceClass = z.enum(["hands-on-test", "regulatory-filing", "third-party-review", "customer-reported", "vendor-claim"]);

export const CompetitiveAnalysisFixture = z.object({
  compatibility: z.literal("S008-synthetic-evidence-matrix-v1"),
  comparisonBasis: checklist.extend({ asOf: date }),
  competitors: z.array(z.object({
    competitorId: id, tier: z.enum(["self", "direct", "indirect", "substitute", "non-consumption", "adjacent"]),
  }).strict()).min(2).max(20),
  capabilities: z.array(z.object({ featureId: id, attributeClass }).strict()).min(1).max(20),
  observations: z.array(z.object({
    evidenceId: id, competitorId: id, featureId: id,
    basis: checklist, observedAt: date, sourceClass: evidenceClass,
    position: z.enum(["yes", "partial", "no", "silent"]),
    explicitUnsupported: z.boolean().optional(),
    anchor: z.string().regex(/^section:[A-Za-z0-9_-]{1,80}$/),
  }).strict()).max(100),
}).strict();

export const CompetitiveAnalysisCandidateInput = CompetitiveAnalysisFixture.extend({
  syntheticOnly: z.literal(true), mode: z.literal("landscape"), source,
});

export const CompetitiveAnalysisCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), mode: z.literal("landscape"), scope: z.literal("bounded-evidence-matrix"),
    status: z.literal("provisional"), comparisonBasis: CompetitiveAnalysisFixture.shape.comparisonBasis,
    source,
    matrix: z.array(z.object({
      competitorId: id, featureId: id, status: z.enum(["yes", "partial", "no", "unknown"]),
      evidenceIds: z.array(id).max(100), stale: z.boolean(), strongestSourceClass: evidenceClass.nullable(),
    }).strict()).min(2).max(400),
    unknowns: z.array(z.object({
      competitorId: id, featureId: id, evidenceNeeded: z.enum(["explicit-in-scope-observation", "resolve-conflicting-observations"]),
    }).strict()).max(400),
    offScopeEvidenceIds: z.array(id).max(100),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.literal("SCHEMA_INVARIANT_VIOLATED") }).strict(),
]);
