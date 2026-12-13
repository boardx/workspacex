/**
 * Organization brain graph node kinds and edge relations — single source of truth (backlog D12;
 * design basis: `docs/research/super-instance-design.md` §2 / §2.1 / §2.2).
 *
 * `ontology_edges.src_kind` / `dst_kind` are enforced by CHECK constraints (since migration 0009).
 * `OntologyNodeKind` here must match the CHECK list in migration
 * `apps/api/migrations/20260924220000_d12_ontology_dev_process_projection.sql` verbatim — verified
 * mechanically by `apps/api/tests/retrieval/ontology-projection-mapping.test.ts`.
 *
 * ## Nodes required for the six-hop path
 *
 * customer_instance -running-> release <-caused_by- defect <-fixes- pull_request -decided_by-> decision ... evidence (verified_by)
 *
 * ## Projection (human decision D17, reading B)
 *
 * Repository files remain authoritative for the dev-process half (release / PR / defect / feature /
 * evidence); the product stores only a rebuildable projection where `projection_source = 'repo'`
 * rows are read-only to product code (enforced by trigger) and written solely by
 * `apps/api/scripts/sync-dev-process-projection.ts`. `customer_instance` only supports the kind —
 * instances come from D9/D10 telemetry and are never fabricated in this repo.
 */
import { z } from "zod";

/** Product-domain nodes present since migration 0009. */
export const PRODUCT_NODE_KINDS = ["person", "project", "decision", "requirement", "research", "segment"] as const;

/** Added in D12: nodes required for the six-hop path. */
export const DEV_PROCESS_NODE_KINDS = [
  "customer_instance",
  "release",
  "defect",
  "pull_request",
  "feature",
  "evidence",
] as const;

/** D4: repository methodology docs (`.harness/instructions`) and module lessons (`mod-*` SKILL.md pitfalls).
 *  ADRs reuse the existing `decision` kind. */
export const KNOWLEDGE_NODE_KINDS = ["methodology", "lesson"] as const;

export const OntologyNodeKind = z.enum([...PRODUCT_NODE_KINDS, ...DEV_PROCESS_NODE_KINDS, ...KNOWLEDGE_NODE_KINDS]);
export type OntologyNodeKind = z.infer<typeof OntologyNodeKind>;

/** Phase 18 canonical ontology (kg_f02, ADR-114) edge endpoint kinds; nodes live in `ontology_objects` / `claims`, not `ontology_nodes`. */
export const CANONICAL_KG_ENDPOINT_KINDS = ["object", "claim", "chat_message"] as const;

/** All endpoint kinds permitted on `ontology_edges` — reconciled 1:1 with the src/dst CHECK constraints in migrations. */
export const EdgeEndpointKind = z.enum([...OntologyNodeKind.options, ...CANONICAL_KG_ENDPOINT_KINDS]);
export type EdgeEndpointKind = z.infer<typeof EdgeEndpointKind>;

/**
 * Six-hop path edges. `ontology_edges.relation` remains free text for other product edges,
 * while projected edges allow only these relations.
 */
export const DevProcessRelation = z.enum([
  "running", // customer_instance -> release (D9/D10 telemetry)
  "raised", // customer_instance -> defect (D9/D10 telemetry)
  "caused_by", // defect -> release
  "contains", // release -> pull_request
  "fixes", // pull_request -> defect
  "decided_by", // pull_request -> decision
  "verified_by", // feature / pull_request -> evidence
]);
export type DevProcessRelation = z.infer<typeof DevProcessRelation>;

/** Projection source: repository (D12 dev process + D4 knowledge) vs. fleet telemetry (D11 customer instances, authoritative at D10 edge projection). */
export const ProjectionSource = z.enum(["repo", "telemetry"]);
export type ProjectionSource = z.infer<typeof ProjectionSource>;

export const OntologyNodeRef = z.object({ kind: OntologyNodeKind, id: z.string().min(1) }).strict();
export type OntologyNodeRef = z.infer<typeof OntologyNodeRef>;

export const ProjectionEdge = z
  .object({
    id: z.string().min(1),
    src: OntologyNodeRef,
    dst: OntologyNodeRef,
    relation: DevProcessRelation,
    projectionSource: ProjectionSource,
  })
  .strict();
export type ProjectionEdge = z.infer<typeof ProjectionEdge>;

/**
 * D4 / D11 — `ontology_nodes` projection row (migration 20260924240000). `key` is the graph node
 * ID referenced by edge `src_id`/`dst_id` (e.g., `ADR-012` or 64-char instance hash); `id` is the
 * row primary key hashed from `(org, kind, key)`; `contentHash` hashes the body to detect updates
 * on re-runs.
 */
export const ProjectionNode = z
  .object({
    id: z.string().min(1),
    kind: OntologyNodeKind,
    key: z.string().min(1),
    title: z.string().min(1),
    body: z.string(),
    sourcePath: z.string().nullable(),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
    projectionSource: ProjectionSource,
  })
  .strict();
export type ProjectionNode = z.infer<typeof ProjectionNode>;

/**
 * D11 — Six-hop path lookup result: customer instance -> release -> PR -> defect -> decision ->
 * evidence. The first four hops follow `running` / `contains` / `fixes`; decision and evidence
 * attach to the same PR (`decided_by` / `verified_by`). Missing hops are explicitly `null` rather
 * than omitted.
 */
export const SixHopPath = z
  .object({
    customerInstance: z.string(),
    release: z.string(),
    pullRequest: z.string(),
    defect: z.string().nullable(),
    decision: z.string().nullable(),
    evidence: z.string().nullable(),
  })
  .strict();
export type SixHopPath = z.infer<typeof SixHopPath>;
