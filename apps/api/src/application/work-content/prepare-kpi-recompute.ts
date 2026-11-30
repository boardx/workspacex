import { createHash } from "node:crypto";
import { z } from "zod";
import { KpiDesignCandidateOutput } from "@repo/contracts/kpi-design-candidate";
import { DataValidationRecomputeInput } from "@repo/contracts/data-validation-recompute";
import { getAttachmentContent, type GetAttachmentContentDeps } from "../chat/get-attachment-content";
import type { SkillTrialRunStore } from "../skill/trial-run-async-ports";
import type { ObjectStore } from "../artifact/ports";
import type { OrgId } from "../../domain/org-id";

const id = z.string().min(1).max(160);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const KpiAttachmentLocator = z.object({ attachmentId: id, sha256: hash }).strict();
const recomputeSources = { definition: KpiAttachmentLocator, observations: KpiAttachmentLocator, claimedValue: z.number().int().safe() };
const Request = z.object({
  designRunId: id, designSha256: hash, checkId: id, designAttachment: KpiAttachmentLocator.optional(),
  ...recomputeSources,
}).strict();
export const KpiNativeChatHandoff = z.object({
  receipt: z.object({ executionId: z.string().uuid(), versionId: id, sha256: hash }).strict(),
  ...recomputeSources,
}).strict();
export const KpiSavedChatHandoff = Request.extend({ designAttachment: KpiAttachmentLocator }).strict();
const window = z.tuple([z.string().datetime(), z.string().datetime()]);
const Definition = z.object({
  kind: z.literal("synthetic-kpi-definition"),
  ref: id, metricId: id, groups: z.array(id).min(2).max(50), unit: id, window,
}).strict();
const Observations = z.object({
  kind: z.literal("synthetic-kpi-observations"),
  ref: id, definitionRef: id, unit: id, window, rows: z.array(z.tuple([id, z.number().int().safe()])).max(50),
}).strict();

export interface KpiRecomputePreparationDeps {
  readonly attachments: GetAttachmentContentDeps;
  readonly trials: Pick<SkillTrialRunStore, "findForActor">;
  readonly objects: Pick<ObjectStore, "get">;
  /** Trusted installed coordinate for S162, supplied by the internal caller. */
  readonly designVersionId: string;
}

type AttachmentContext = { orgId: OrgId; userId: string; threadId: string };
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

function readFrozenJson(bytes: Uint8Array | null, expectedHash: string): unknown {
  if (!bytes || bytes.byteLength > 256 * 1024 || sha256(bytes) !== expectedHash) {
    throw new Error("KPI_INPUT_UNAVAILABLE");
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

/** Internal synthetic adapter. The normal attachment ACL runs before bytes are read.
 * The caller supplies the authenticated actor and current thread separately from tool input.
 * A reused design can be supplied as a verified attachment of the current Chat;
 * the original execution still has to match independently. A newly run design
 * has no attachment because it is handed off within the same invocation.
 * Fixture format and hashes do not grant approval or establish a production metric definition.
 */
export async function prepareKpiRecompute(
  deps: KpiRecomputePreparationDeps,
  context: { orgId: OrgId; userId: string; threadId: string },
  raw: unknown,
) {
  try {
    const request = Request.parse(raw);
    const threadId = id.parse(context.threadId);
    const readAttachment = attachmentReader(deps.attachments, context);
    if (request.designAttachment) {
      if (request.designAttachment.sha256 !== request.designSha256) throw new Error();
      await readAttachment(request.designAttachment);
    }
    const run = await deps.trials.findForActor({
      orgId: context.orgId, actorId: context.userId, id: request.designRunId,
    });
    if (run?.status !== "succeeded" || run.versionId !== deps.designVersionId ||
        run.actorId !== context.userId || run.id !== request.designRunId) throw new Error();
    const reports = run.artifacts.filter(file => file.name === "kpi-design.json");
    if (reports.length !== 1) throw new Error();
    const design = KpiDesignCandidateOutput.parse(
      readFrozenJson(await deps.objects.get(reports[0]!.objectKey), request.designSha256),
    );
    const { input, checkId } = await prepareFromDesign(readAttachment, request, design, request.checkId);
    return {
      input, checkId,
      sources: {
        designRunId: run.id, designVersionId: run.versionId, designSha256: request.designSha256,
        threadId, definition: request.definition, observations: request.observations,
        ...(request.designAttachment ? { designAttachment: request.designAttachment } : {}),
      },
    };
  } catch {
    throw new Error("KPI_INPUT_UNAVAILABLE");
  }
}

function attachmentReader(deps: GetAttachmentContentDeps, context: AttachmentContext) {
  return async (locator: z.infer<typeof KpiAttachmentLocator>) => {
    const attachment = await getAttachmentContent(deps, {
      ...context, threadId: id.parse(context.threadId), attachmentId: locator.attachmentId,
    });
    return readFrozenJson(attachment.bytes, locator.sha256);
  };
}

async function prepareFromDesign(
  readAttachment: ReturnType<typeof attachmentReader>,
  request: Pick<z.infer<typeof KpiNativeChatHandoff>, "definition" | "observations" | "claimedValue">,
  design: z.infer<typeof KpiDesignCandidateOutput>,
  checkId: string,
) {
  const check = design.decompositionChecks.find(check => check.checkId === checkId);
  if (!check || check.tolerance !== 0) throw new Error();

  const definition = Definition.parse(await readAttachment(request.definition));
  const observations = Observations.parse(await readAttachment(request.observations));
  const parent = design.nodes.find(node => node.kpiId === check.parent);
  const childIds = new Set(check.children);
  if (!parent || definition.metricId !== parent.kpiId || definition.unit !== parent.unit ||
      definition.groups.length !== childIds.size || !definition.groups.every(id => childIds.delete(id)) ||
      observations.definitionRef !== definition.ref) throw new Error();

  const { ref, unit, window, rows } = observations;
  const input = DataValidationRecomputeInput.parse({
    syntheticOnly: true,
    claim: { definitionRef: definition.ref, value: request.claimedValue, unit: definition.unit, window: definition.window },
    definition: {
      status: "synthetic-fixture", ref: definition.ref, unit: definition.unit,
      window: definition.window, groups: definition.groups,
    },
    snapshot: { ref, unit, window, rows, sha256: sha256(JSON.stringify([ref, unit, window, rows])) },
  });
  return {input, checkId:check.checkId};
}

/** Prepared only after the current invocation's protected receipt has been independently read and checked. */
export async function prepareNativeKpiRecompute(
  deps: GetAttachmentContentDeps,
  context: AttachmentContext,
  request: z.infer<typeof KpiNativeChatHandoff>,
  verifiedDesign: z.infer<typeof KpiDesignCandidateOutput>,
) {
  const { input, checkId } = await prepareFromDesign(attachmentReader(deps, context), request,
    verifiedDesign, verifiedDesign.decompositionChecks[0]!.checkId);
  return { input, checkId, sources: {
    receipt: request.receipt, threadId: context.threadId, definition: request.definition, observations: request.observations,
  } };
}
