/**
 * UC-WC-3: authorize through the runtime before reading durable output.
 * Product/discovery outputs require successful completion. A W001 brief is
 * readable only after its independently reviewed publish stage succeeds; while
 * distribution is held, its outcome remains with_holds. Reopen immutable bytes.
 */
import * as workContent from "@repo/contracts/work-content";
import type { WorkflowInstanceProjection } from "@repo/contracts/workflow-runtime";
import type { z } from "zod";
import type { WorkflowStageOutputStore } from "../workflow/workflow-runtime-ports";
import { MaterializationFailedError, type MaterializeDeps } from "../artifact/materialize-artifact";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { toOrgId } from "../../domain/org-id";

export type ContentInstanceOutput = z.infer<typeof workContent.operations.getInstanceOutput.out>;

export interface GetContentInstanceOutputDeps {
  runtime: { get(orgId: string, userId: string, instanceId: string): Promise<WorkflowInstanceProjection> };
  outputs: WorkflowStageOutputStore;
  files?: MaterializeDeps;
}

const OUTPUT_STAGE = "persist";

export async function getContentInstanceOutput(
  deps: GetContentInstanceOutputDeps,
  orgId: string,
  userId: string,
  instanceId: string,
): Promise<ContentInstanceOutput> {
  const projection = await deps.runtime.get(orgId, userId, instanceId);
  const discovery = projection.workflowKey === "discovery-to-opportunity" && projection.definitionVersion === 2;
  const research = projection.workflowKey === "research-to-brief" && projection.definitionVersion >= 2;
  // An independently reviewed, saved brief is readable while distribution is
  // held. A draft or an interrupted/failed publication is never exposed.
  const publishedResearch = research && projection.stages.some(stage => stage.stageId === "publish" && stage.status === "succeeded");
  const row = publishedResearch || projection.status === "succeeded"
    ? await deps.outputs.find(orgId, instanceId, discovery || research ? "publish" : OUTPUT_STAGE, 1) : null;
  const researchBody = research && row ? row.content.output as Record<string, unknown> : null;
  const output = row ? workContent.WorkContentOutput.parse(research ? researchBody?.brief : discovery ? row.content.output : row.content.prd) : null;
  let file: z.infer<typeof workContent.SavedPrdFile> | undefined;
  const savedReceipt = research ? researchBody?.artifact : row?.content.file;
  if ((output?.kind === "prd" || output?.kind === "research_brief") && savedReceipt) {
    const receipt = workContent.PrdFileReceipt.parse(savedReceipt);
    if (!deps.files) throw new MaterializationFailedError("Workflow file storage not configured");
    const version = await deps.files.repo.findVersion(toOrgId(orgId), receipt.versionId);
    if (!version || version.artifactId !== receipt.artifactId || version.versionNumber !== receipt.versionNumber ||
      version.objectStorageKey !== receipt.materializedKeys[0] || version.contentHash !== receipt.contentHash) {
      throw new MaterializationFailedError("Workflow saved version unavailable");
    }
    const parts = await Promise.all(receipt.materializedKeys.map(key => deps.files!.store.get(key)));
    if (parts.some(bytes => !bytes?.byteLength) ||
      versionContentHash(parts.map(bytes => computeContentHash(bytes!))) !== receipt.contentHash) {
      throw new MaterializationFailedError("Workflow saved file unreadable or changed");
    }
    const { materializedKeys: _keys, ...reference } = receipt;
    file = workContent.SavedPrdFile.parse({ ...reference, markdown: Buffer.from(parts[0]!).toString("utf8") });
  }
  let prdApproval:z.infer<typeof workContent.PrdApprovalBinding>|undefined;
  if(output?.kind==='prd'&&file&&row?.content.approvedContent){
    const snapshot=workContent.PrdApprovalSnapshot.parse(row.content.approvedContent);
    const decision=row.content.approval as {gateId?:string;decidedBy?:string}|undefined;
    if(snapshot.documentId!==instanceId||snapshot.prdDigest!==output.digest||snapshot.contentHash!==file.contentHash||!decision?.gateId||!decision.decidedBy)throw new MaterializationFailedError('PRD approval binding unavailable or changed');
    const head=await deps.files!.repo.headVersionNumber(toOrgId(orgId),file.artifactId);
    if(head<file.versionNumber)throw new MaterializationFailedError('PRD version head unavailable');
    prdApproval=workContent.PrdApprovalBinding.parse({status:head===file.versionNumber?'approved_current':'superseded_requires_reapproval',gateId:decision.gateId,decidedBy:decision.decidedBy,snapshot,artifactId:file.artifactId,versionId:file.versionId,versionNumber:file.versionNumber,contentHash:file.contentHash,currentHeadVersion:head});
  }
  return workContent.operations.getInstanceOutput.out.parse({
    instanceId,
    outcome: output && projection.status === "succeeded" ? "complete" : "with_holds",
    output,
    ...(file ? { file } : {}),
    ...(prdApproval?{prdApproval}:{}),
    crmItems: [],
    manualChecklist: publishedResearch && projection.status !== "succeeded" ? ["研究简报已保存；分发仍待处理，尚未发送。"] : [],
    deferredProposals: [],
  });
}
