import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { aidtGuideScopeKey } from "@repo/contracts/aidt-workshop/guide";
import { listAidtStageHistory, readAidtStageRevision, type AidtSharedStage } from "./live-aidt-stages";
import { savedGroupReport } from "./aidt-report-task";
import { aidtReportSourceLinks } from "./aidt-report-source-links";

export function reportInStage(stage: AidtSharedStage | undefined, reportEntityId?: string) {
  if (reportEntityId === "group-report") return savedGroupReport(stage);
  return reportEntityId ? stage?.content.reports?.[reportEntityId] : stage?.content.summaryReport;
}

export function currentReportSourceRefs(test: AidtSharedStage, stages: Readonly<Record<number, AidtSharedStage>>) {
  const refs = [];
  for (let id = 1; id <= 6; id++) {
    const source = id === 6 ? test : stages[id];
    if (!source || source.stageId !== id || source.projectId !== test.projectId) return null;
    refs.push({ stageId: source.stageId, revision: source.revision });
  }
  return refs;
}

// Reports share a physical revision stream with tests. Compare the actual test
// inputs and this report's supplements while allowing other reports to be edited.
function reportInputs(stage: AidtSharedStage, entityId: string) {
  const ownScope = aidtGuideScopeKey(7, entityId);
  const relevant = (scopes: Record<string, unknown> = {}) => Object.fromEntries(
    Object.entries(scopes).filter(([key]) => !key.startsWith("[7,") || key === ownScope),
  );
  return aidtContextCanonicalJson({
    draft: stage.content.draft, sourceStageRevisions: [...stage.sourceStageRevisions].sort((a, b) => a.stageId - b.stageId),
    guideMaterials: relevant(stage.content.guideMaterials), guideEvidence: relevant(stage.content.guideEvidence),
  });
}

export async function reportMatchesSources(report: ReturnType<typeof reportInStage>, stage: AidtSharedStage, entityId: string,
  refs: NonNullable<ReturnType<typeof currentReportSourceRefs>>, token?: string, signal?: AbortSignal) {
  if (!report || report.sourceStageRevisions.length !== refs.length) return false;
  const pinned = new Map(report.sourceStageRevisions.map(ref => [ref.stageId, ref.revision]));
  if (refs.some(ref => ref.stageId !== 6 && pinned.get(ref.stageId) !== ref.revision)) return false;
  const revision = pinned.get(6);
  if (revision === stage.revision) return true;
  if (!token || !revision || revision > stage.revision) return false;
  const prior = await readAidtStageRevision(stage.projectId, 6, revision, token, signal);
  signal?.throwIfAborted();
  return !!prior && reportInputs(prior, entityId) === reportInputs(stage, entityId);
}

export function isConfirmedReportVersion(stage: AidtSharedStage, reportEntityId?: string): boolean {
  return stage.stageId === 6 && reportInStage(stage, reportEntityId)?.confirmedAtRevision === stage.revision;
}

export async function readExactReportSource(projectId: string, stageId: number, revision: number, token: string, signal: AbortSignal) {
  const beforeRevision = revision < 2147483647 ? revision + 1 : undefined;
  const { items } = await listAidtStageHistory(projectId, stageId, token, { beforeRevision, limit: 1 }, signal);
  const stage = items[0];
  if (!stage || stage.projectId !== projectId || stage.stageId !== stageId || stage.revision !== revision) throw new Error("AIDT_REPORT_VERSION_UNAVAILABLE");
  return stage;
}

function trustedExportOrigin(origin: string | undefined): string | undefined {
  if (!origin) return undefined;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === "https:" || parsed.protocol === "http:")
      && !parsed.username && !parsed.password && origin === parsed.origin ? parsed.origin : undefined;
  } catch { return undefined; }
}

/** Optional origin is supplied only by internal callers; never use report or API payloads for it. */
export async function readConfirmedReportForExport(projectId: string, revision: number, token: string, signal: AbortSignal, reportEntityId?: string, origin = typeof window === "undefined" ? undefined : window.location.origin) {
  const stage = await readExactReportSource(projectId, 6, revision, token, signal);
  const report = reportInStage(stage, reportEntityId);
  if (!report || !isConfirmedReportVersion(stage, reportEntityId)) throw new Error("AIDT_REPORT_UNCONFIRMED");
  const sources = await Promise.all(report.sourceStageRevisions.map(source =>
    readExactReportSource(projectId, source.stageId, source.revision, token, signal),
  ));
  const receipt = `报告 V${stage.revision} · ${stage.updatedAt} · 确认者 ${stage.updatedBy}`;
  const exportOrigin = trustedExportOrigin(origin);
  return [
    report.markdown,
    "",
    "## 确认与来源版本",
    receipt,
    ...(exportOrigin ? [] : ["未取得可信站点地址；以下相对链接仅供原应用内使用，离线打开不能直接回到来源。"]),
    ...sources.flatMap(source => [
      `- 第 ${source.stageId} 步 V${source.revision} · ${source.updatedAt} · 保存者 ${source.updatedBy}`,
      ...aidtReportSourceLinks(source).map(link => `  - [${link.title.replace(/[\\[\]]/g, "\\$&").replace(/[\r\n]/g, " ")} · V${source.revision}](${exportOrigin ? new URL(link.href, exportOrigin).href : link.href})`),
    ]),
    ...(sources.length ? [] : ["尚未关联已保存的阶段版本。"]),
    "",
  ].join("\n");
}
