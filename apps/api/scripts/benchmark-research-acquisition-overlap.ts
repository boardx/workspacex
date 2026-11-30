/** Compare report scheduling on identical inputs and replayed acquisition.
 * Run from apps/api. For a real model, set WORKSPACEX_ENV_FILE to an authorized
 * configuration file. Search/read delays are controlled in both modes.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { research as C } from "@repo/contracts";
import type { ModelCallPort } from "../src/application/agent-run/ports";
import type { GuidedRuntimeStore, RuntimeActor } from "../src/application/research/guided-runtime-ports";
import { GuidedRuntimeService, initialRuntime } from "../src/application/research/guided-runtime-service";
import { ConfiguredModelProvider, readModelProviderConfig } from "../src/infrastructure/agent-run/configured-model-provider";
import { guidedResearchReply } from "./loopback-guided-research";

const baselineRevision = process.argv[2] ?? "f1a75544e";
const baselineFile = resolve(`src/application/research/acquisition-benchmark-baseline-${process.pid}.mts`);
const real = Boolean(process.env.WORKSPACEX_ENV_FILE);
const slowFirst = !real && process.env.WSX_RESEARCH_BENCHMARK_SLOW_FIRST === "1";
const rounds = Number(process.env.WSX_RESEARCH_BENCHMARK_ROUNDS ?? 2);
if (!Number.isInteger(rounds) || rounds < 2 || rounds > 10) throw new Error("Expected 2 to 10 comparison rounds");

const topic = "Grid connection requirements for storage projects";
const session = C.GuidedResearchSession.parse({
  sessionId: "acquisition-overlap", title: topic,
  brief: { topic, goal: "Compare application and inspection requirements in the controlled evidence dossier.", region: "Example jurisdictions", focus: "Documented application and inspection requirements", timeRange: "2026" },
  stage: "researching", resumeStage: "researching", status: "active", progress: 0, sourceCount: 0, reportId: null, createdAt: "now", updatedAt: "now",
});
const documentFor = (sectionId: string, index: number) => {
  const url = `https://example.org/${sectionId}/guidance-${index}`;
  const text = sectionId === "application"
    ? `Controlled dossier item ${index}: Storage projects must submit a grid connection application with their location, rated capacity and single-line electrical diagram. The operator reviews the application before setting connection conditions. The dossier provides no standard processing time.`
    : `Controlled dossier item ${index}: Before energization, the operator checks installed protection settings and witnesses a site test. The project owner must supply the signed inspection record. The dossier does not establish the percentage of projects that pass on the first inspection.`;
  return { url, text, contentHash: createHash("sha256").update(text).digest("hex"), retrievedAt: "2026-11-30", contentKind: "text" as const, truncated: false };
};
const inspectionDocs = [1, 2, 3].map(index => documentFor("inspection", index));
const stateFor = () => {
  const state = initialRuntime(session);
  state.currentNode = "outline";
  state.availableNodes = ["brief", "directions", "outline"];
  state.outline = [
    { id: "application", title: "Application requirements", questions: ["Which information must the owner submit and what does the operator review?"], order: 0, enabled: true },
    { id: "inspection", title: "Inspection requirements", questions: ["What is checked before energization and what record must the owner provide?"], order: 1, enabled: true },
  ];
  state.tasks = state.outline.map((section, index) => ({
    id: `task-${section.id}`, sectionId: section.id, query: section.title, status: index ? "pending" : "succeeded", attempts: index ? 0 : 1, errorCode: null,
  }));
  state.sources = [1, 2, 3].map(index => {
    const document = documentFor("application", index);
    return { id: `source-application-${index}`, taskId: "task-application", title: `Application dossier ${index}`,
      url: document.url, content: document.text, retrievedAt: document.retrievedAt, decision: "accepted", addedByUser: true, document };
  });
  return state;
};

async function provider(): Promise<{ config: { provider: string; id: string }; model: ModelCallPort }> {
  if (!real) return { config: { provider: "controlled", id: "controlled" }, model: {
    complete: async (input: Parameters<ModelCallPort["complete"]>[0]) => {
      const context = JSON.parse(input.user);
      await delay(slowFirst && context.reportStage === "chapter" && context.section?.id === "application" ? 750 : 90);
      const text = context.researchStage === "search_recovery" ? '{"queries":[]}' : guidedResearchReply(input.system, input.user);
      if (!text) throw new Error("No controlled response for stage");
      return { text };
    },
  } };
  const env = parseEnv(await readFile(process.env.WORKSPACEX_ENV_FILE!, "utf8"));
  const settings = readModelProviderConfig(env);
  const id = env.KERNEL_GUIDED_RESEARCH_MODEL_ID || env.KERNEL_DEFAULT_AGENT_MODEL_ID;
  if (!settings.apiKey || !settings.baseUrl || !id) throw new Error("Authorized model configuration is incomplete");
  return { config: { provider: settings.provider, id }, model: new ConfiguredModelProvider(settings) };
}

const { model, config } = await provider();
async function sample(Service: typeof GuidedRuntimeService, label: string, round: number) {
  const state = stateFor();
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  let firstChapterMs: number | undefined, firstVerifiedMs: number | undefined, overlap = false, acquisition = 0;
  let searches = 0, reads = 0, modelCalls = 0;
  const store: GuidedRuntimeStore = {
    read: async () => state,
    claim: async () => ({ state, replay: false }),
    write: async (_actor, _request, current) => {
      if (current.reportCheckpoint?.chapters.length && !current.reportQualityWarnings?.length) firstChapterMs ??= elapsed();
      if (current.sources.some(source => source.decision === "accepted" && source.verifiedExcerpt)) firstVerifiedMs ??= elapsed();
    },
  };
  const measured: ModelCallPort = {
    configurationIdentity: model.configurationIdentity,
    complete: input => {
      const context = JSON.parse(input.user);
      if (context.reportStage === "chapter" && context.section?.id === "application" && acquisition) overlap = true;
      modelCalls++;
      return model.complete(input);
    },
  };
  const service = new Service(store, measured, {
    search: async () => {
      searches++;
      acquisition++;
      try {
        await delay(real ? 6000 : 500);
        return inspectionDocs.map(doc => ({ url: doc.url, title: "Inspection dossier", content: doc.text }));
      } finally { acquisition--; }
    },
    read: async url => {
      reads++;
      acquisition++;
      try {
        await delay(real ? 2000 : 150);
        const doc = inspectionDocs.find(item => item.url === url);
        if (!doc) throw new Error("Unexpected source URL");
        return { text: doc.text, contentKind: doc.contentKind, truncated: doc.truncated };
      } finally { acquisition--; }
    },
  }, config);
  const result = await service.execute({ orgId: "benchmark", userId: "benchmark", sessionId: state.sessionId } as RuntimeActor, session,
    { sessionId: state.sessionId, requestId: `benchmark-${round}-${label}`, action: "generate_report", node: "outline", expectedVersion: state.version });
  const chapters = result.report?.sections ?? [];
  const accepted = new Map(result.sources.filter(source => source.decision === "accepted" && source.document).map(source => [source.id, source.document!.text]));
  const questionEvidence = result.questionEvidence ?? [];
  return { round, label, totalMs: elapsed(), firstChapterMs, firstVerifiedMs, overlap, searches, reads, modelCalls, completed: result.completed,
    errorCode: result.errorCode, orderedSections: chapters.map(chapter => chapter.sectionId).join(","),
    coveredSections: [...new Set(questionEvidence.filter(item => item.relevance === "direct" && accepted.get(item.sourceId)?.includes(item.quote)).map(item => item.sectionId))].sort().join(","),
    citationIdsValid: chapters.length === 2 && chapters.every(chapter => chapter.sourceIds.length > 0 && chapter.sourceIds.every(id => accepted.has(id))),
    qualityWarnings: result.reportQualityWarnings?.length ?? 0 };
}
function validReport(result: Awaited<ReturnType<typeof sample>>) {
  return result.completed && result.citationIdsValid && result.orderedSections === "application,inspection"
    && result.coveredSections === "application,inspection" && result.qualityWarnings === 0;
}

const results: Awaited<ReturnType<typeof sample>>[] = [];
try {
  const source = execFileSync("git", ["show", `${baselineRevision}:apps/api/src/application/research/guided-runtime-service.ts`], { encoding: "utf8" });
  await writeFile(baselineFile, source, { flag: "wx" });
  const { GuidedRuntimeService: baseline } = await import(pathToFileURL(baselineFile).href);
  for (let round = 1; round <= rounds; round++) {
    const order = round % 2 ? ["baseline", "current"] : ["current", "baseline"];
    for (const label of order) {
      const result = await sample(label === "baseline" ? baseline : GuidedRuntimeService, label, round);
      console.log(JSON.stringify({ realModel: real, replayedAcquisition: true, slowFirst, baselineRevision, ...result }));
      results.push(result);
    }
  }
  const qualityPassed = results.every(validReport);
  const mean = (label: string, field: "firstChapterMs" | "totalMs") => {
    const values = results.filter(result => result.label === label).map(result => result[field]);
    return values.every((value): value is number => value !== undefined) ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  const firstChapterBaselineMs = mean("baseline", "firstChapterMs"), firstChapterCurrentMs = mean("current", "firstChapterMs");
  const baselineTotalMs = mean("baseline", "totalMs")!, currentTotalMs = mean("current", "totalMs")!;
  const firstChapterImproved = firstChapterBaselineMs !== null && firstChapterCurrentMs !== null && firstChapterCurrentMs < firstChapterBaselineMs;
  const totalImproved = currentTotalMs < baselineTotalMs;
  console.log(JSON.stringify({ realModel: real, rounds, qualityPassed, firstChapterBaselineMs, firstChapterCurrentMs,
    baselineTotalMs, currentTotalMs, firstChapterImproved, totalImproved }));
  if (!qualityPassed || !firstChapterImproved || !totalImproved) process.exitCode = 1;
} finally { await unlink(baselineFile).catch(() => {}); }
