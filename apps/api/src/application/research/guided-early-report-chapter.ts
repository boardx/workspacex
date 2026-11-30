import { rethrowCreditConsumption } from "../billing/credit-consumption";
import type { ModelCallPort } from "../agent-run/ports";
import { prepareFirstReportChapter } from "./guided-report-chapters";
import { reportWorkQueue } from "./guided-report-work-queue";
import { reportBasis } from "./guided-report-checkpoint";
import type { RuntimePersistence } from "./guided-report-stream";
import type { ResearchRuntime } from "./guided-runtime-ports";
import { sourceTaskIds } from "./guided-source-relevance";

type ModelConfig = { provider: string; id: string };
type Admission = (work: () => Promise<void>) => Promise<void>;
type Chapter = NonNullable<ResearchRuntime["report"]>["sections"][number];
type Candidate = { chapter: Chapter; basis: string; questionEvidence: ResearchRuntime["questionEvidence"]; qualityWarnings: ResearchRuntime["reportQualityWarnings"] };

function chapterScope(state: ResearchRuntime, sectionId: string): ResearchRuntime | undefined {
  const section = state.outline.find(item => item.enabled && item.id === sectionId);
  if (!section || state.reportPartial || state.sourceScreenRejections?.length) return;
  const tasks = state.tasks.filter(task => task.sectionId === sectionId);
  if (!tasks.length || tasks.some(task => task.status !== "succeeded")) return;
  const taskIds = new Set(tasks.map(task => task.id));
  const sources = state.sources.filter(source => source.decision === "accepted"
    && sourceTaskIds(source).some(taskId => taskIds.has(taskId)))
    .map(source => {
      const scopedTasks = sourceTaskIds(source).filter(taskId => taskIds.has(taskId));
      return { ...source, taskId: scopedTasks[0]!, taskIds: scopedTasks };
    });
  if (!sources.length || sources.some(source => !source.document)) return;
  return structuredClone({ ...state, outline: [section], tasks, sources, modelCalls: [],
    report: null, reportDraft: null, reportCheckpoint: undefined, reportStream: null,
    reportPrevious: undefined, reportTimeline: [], reportQualityWarnings: [], reportEvidenceWarnings: [],
    questionEvidence: [], privateLedger: undefined, privateReportEvidenceBatches: undefined });
}

/** A speculative chapter belongs to this command only. Persist provider
 * audit calls through the acquisition lane and admit the chapter only after
 * report preparation verifies the same scoped evidence identity. */
export class EarlyReportChapter {
  private readonly candidates = new Map<string, Candidate>();
  private readonly requests = reportWorkQueue(4);

  constructor(private readonly model: ModelCallPort, private readonly config: ModelConfig) {}

  async prepare(state: ResearchRuntime, sectionId: string, persist: RuntimePersistence, admit: Admission, signal: AbortSignal) {
    if (state.outline.filter(section => section.enabled).length < 2) return;
    const scoped = chapterScope(state, sectionId);
    if (!scoped) return;
    const basis = reportBasis(scoped, this.config);
    const recorded = new Map<string, ResearchRuntime["modelCalls"][number]>();
    const save = Object.assign(async () => {
      await admit(async () => {
        for (const call of scoped.modelCalls) {
          const existing = recorded.get(call.id);
          if (existing) existing.status = call.status;
          else {
            const entry = { ...call };
            recorded.set(call.id, entry);
            state.modelCalls.push(entry);
          }
        }
        await persist();
      });
    }, { requestId: persist.requestId, observe: () => {} });
    const model: ModelCallPort = {
      configurationIdentity: this.model.configurationIdentity,
      complete: input => this.model.complete(input),
    };
    try {
      const chapter = await prepareFirstReportChapter(scoped, model, this.config, save, { requests: this.requests, signal });
      if (chapter && !scoped.reportEvidenceWarnings?.length) {
        this.candidates.set(sectionId, { chapter, basis, questionEvidence: scoped.questionEvidence, qualityWarnings: scoped.reportQualityWarnings });
      }
    } catch (error) { rethrowCreditConsumption(error); }
  }

  seed(state: ResearchRuntime): boolean {
    const prefix: Candidate[] = [];
    for (const section of state.outline.filter(item => item.enabled)) {
      const candidate = this.candidates.get(section.id);
      const scoped = candidate && chapterScope(state, section.id);
      if (!candidate || !scoped || candidate.basis !== reportBasis(scoped, this.config)) break;
      prefix.push(candidate);
    }
    if (!prefix.length) return false;
    const basis = reportBasis(state, this.config);
    if (state.reportCheckpoint?.basis === basis && state.reportCheckpoint.chapters.length) return false;
    state.reportCheckpoint = { basis, chapters: prefix.map(candidate => candidate.chapter) };
    state.reportQualityWarnings = prefix.flatMap(candidate => candidate.qualityWarnings ?? []);
    const seeded = new Set(prefix.map(candidate => candidate.chapter.sectionId));
    state.questionEvidence = [
      ...(state.questionEvidence ?? []).filter(item => !seeded.has(item.sectionId)),
      ...prefix.flatMap(candidate => candidate.questionEvidence ?? []),
    ];
    return true;
  }
}
