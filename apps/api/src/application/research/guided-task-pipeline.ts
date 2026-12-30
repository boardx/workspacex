import { rethrowCreditConsumption } from "../billing/credit-consumption";
import { localDiscoveryQueries, scopedSupplementQueries } from "./guided-supplement-task-scope";
import { diversifyResearchHits, interleaveSearchPages, researchSite } from "./guided-source-discovery";
import { fairTaskWork } from "./guided-task-work";
import { randomUUID } from "node:crypto";
import { research as C } from "@repo/contracts";
import { reportDocumentCapacity, reportQuestions } from "./guided-report-evidence";
import { collectSourceDocuments } from "./guided-source-documents";
import { clipSourceText, normalizeSourceText } from "./guided-source-text";
import { screenResearchSources, sourceRelevanceBasis, sourceTaskIds } from "./guided-source-relevance";
import { NegativeSourceScreenCache } from "./guided-negative-screen-cache";
import { canAdaptResearchQuery, isRecoverableSearchFailure, recoveryQueries } from "./guided-search-recovery";
import { supplementQuery } from "./guided-supplement-query";
import { GUIDED_SEARCH_PAGE_SIZE, ResearchRuntimeError, type GuidedSearchPort, type ResearchRuntime } from "./guided-runtime-ports";
import type { RuntimePersistence } from "./guided-report-stream";
import type { SearchBudget } from "./guided-search-budget";

type Task = ResearchRuntime["tasks"][number];
type Source = ResearchRuntime["sources"][number];
type Attempt = NonNullable<Task["searchAttempts"]>[number];
export type PipelineComplete = (system: string, context: unknown, validate: (value: unknown) => void,
  admit: (work: () => Promise<void>) => Promise<void>, check: () => void, signal: AbortSignal, relevance: boolean) => Promise<unknown>;
// Conservative execution caps reuse the existing search/read limit and screening limit.
const TASK_WORKERS = 3;
const MODEL_WORKERS = 2;
const READ_WORKERS = 3;
// collectSourceDocuments hashes the normalized text after a successful read.
const fetchedDocument = C.GuidedResearchDocument.omit({ contentHash: true });
const MIN_SOURCE_TARGET = 3;
/** Reserve every chapter's existing search target first. Extra perspectives
 * come only from the initial result set and within the report's capacity. */
function chapterTargets(state: ResearchRuntime) {
  const targets = new Map<string, { minimum: number; discovery: number }>();
  let available = reportDocumentCapacity - state.sources.filter(source => source.decision !== "excluded").length;
  for (const section of state.outline.filter(item => item.enabled)) {
    const questions = reportQuestions([section]);
    const minimum = Math.min(9, Math.max(MIN_SOURCE_TARGET, questions.length));
    const subtopics = new Set(questions.flatMap(question => question.subsectionId ? [question.subsectionId] : []));
    targets.set(section.id, { minimum, discovery: Math.min(9, Math.max(minimum, subtopics.size * 2)) });
    available -= minimum;
  }
  const extra = Math.max(0, Math.floor(available / Math.max(1, targets.size)));
  for (const target of targets.values()) target.discovery = Math.min(target.discovery, target.minimum + extra);
  return (sectionId: string) => targets.get(sectionId) ?? { minimum: MIN_SOURCE_TARGET, discovery: MIN_SOURCE_TARGET };
}

export function normalizedResearchUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid source URL");
    url.hash = "";
    return url.href;
  } catch { throw new ResearchRuntimeError("RESEARCH_SOURCE_URL_INVALID"); }
}

/** Initial search is shared within each chapter; confirmed questions remain
 * untouched and evidence screening still receives every question in that scope. */
export function tasksFromConfirmedQuestions(state: Pick<ResearchRuntime, "brief" | "outline">): Task[] {
  const sections = state.outline.filter(section => section.enabled);
  reportQuestions(sections); // Preserve the existing confirmed-question budget validation.
  const objectiveLimit = C.GuidedResearchTask.shape.objective.unwrap().maxLength!;
  return [...sections].sort((a, b) => a.order - b.order).map(section => C.GuidedResearchTask.parse({
    id: randomUUID(), sectionId: section.id, title: section.title,
    objective: clipSourceText(section.objective || section.title, objectiveLimit),
    query: supplementQuery(state.brief.topic, state.brief.region, section.title),
    status: "pending", attempts: 0, errorCode: null,
  }));
}

/** A permit does not own the persistence lane; release before admitting more work. */
function permits(limit: number, check: () => void) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    check();
    if (active >= limit) await new Promise<void>(resolve => waiting.push(resolve));
    else active++;
    try { check(); return await work(); }
    finally { const next = waiting.shift(); if (next) next(); else active--; }
  };
}

export type PipelineMetrics = { durationMs: number; firstSourceMs: number | null; taskCount: number; succeeded: number; failed: number; accepted: number; readable: number; modelCalls: number; materialUpgradesRejected: number };

/** Local task workers are computation closures, not durable agents. Only short
 * admissions/merges publish state; all issued callbacks drain before returning. */
export async function executeTaskPipeline(state: ResearchRuntime, persist: RuntimePersistence, search: GuidedSearchPort,
  budget: SearchBudget, complete: PipelineComplete, metrics?: (result: PipelineMetrics) => void,
  sectionReady?: (sectionId: string, admit: (work: () => Promise<void>) => Promise<void>, signal: AbortSignal) => Promise<void>): Promise<void> {
  const started = Date.now(), initialModels = state.modelCalls.length;
  const negativeCache = new NegativeSourceScreenCache();
  const localDiscovery = search.localDiscovery && search.read && state.sourcePolicy?.mode !== "materials";
  const discovered = new Set<string>(), readUrls = new Set<string>(), screenedUrls = new Set<string>();
  let reading = 0, screening = 0;
  let firstSourceMs: number | null = null;
  let materialUpgradesRejected = 0;
  let stopped = false, failure: unknown;
  const abort = new AbortController();
  const signal = AbortSignal.any([budget.signal, abort.signal]);
  const stop = (error: unknown) => { if (!stopped) { stopped = true; failure = error; abort.abort(error); } };
  const check = () => { if (stopped) throw failure; budget.check(); };
  let writes = Promise.resolve();
  const commit = (work: () => Promise<void>) => {
    const next = writes.then(async () => {
      check();
      try { await work(); check(); }
      catch (error) { stop(error); throw error; }
    });
    writes = next;
    // A rejected lane remains poisoned; its owner observes the original error.
    void next.catch(() => {});
    return next;
  };
  const modelPermit = permits(MODEL_WORKERS, check), readPermit = permits(READ_WORKERS, check);
  const model = (relevance: boolean) => (system: string, context: unknown, validate: (value: unknown) => void, batchCheck?: () => void) =>
    modelPermit(() => complete(system, context, validate, commit, () => { check(); batchCheck?.(); }, signal, relevance));
  const documents = new Map<string, Promise<Awaited<ReturnType<NonNullable<GuidedSearchPort["read"]>>>>>();
  const read = async (url: string) => {
    const key = normalizedResearchUrl(url);
    let pending = documents.get(key);
    if (!pending) {
      pending = readPermit(async () => {
        await commit(async () => { discovered.add(key); reading++; await publishProgress(); });
        try {
          const result = await budget.run(() => search.read!(url, { signal })); check();
          fetchedDocument.parse({ ...result, url, retrievedAt: new Date().toISOString() });
          await commit(async () => { readUrls.add(key); await publishProgress(); });
          return result;
        } finally {
          reading--;
          if (!stopped && !budget.signal.aborted) await commit(publishProgress);
        }
      });
      documents.set(key, pending);
      void pending.catch(() => { if (documents.get(key) === pending) documents.delete(key); });
    }
    const result = await pending; check(); return result;
  };
  const updateProgress = () => { state.progress = { executionVersion: state.version, stage: "searching", completed: state.tasks.filter(task => ["succeeded", "failed"].includes(task.status)).length, total: state.tasks.length, sourceCounts: { discovered: discovered.size, read: readUrls.size, screened: screenedUrls.size, reading, screening } }; };
  let lastProgressAt = 0, lastProgressPhase = "idle";
  const acquisitionPhase = () => reading ? "reading" : screening ? "screening" : "idle";
  const save = async () => {
    updateProgress(); await persist();
    lastProgressAt = Date.now(); lastProgressPhase = acquisitionPhase();
    persist.observe({ type: "snapshot", state: structuredClone(state) });
  };
  // Publish only persisted snapshots so polling and SSE agree on one revision.
  // Phase starts are immediate; rapid per-source completions coalesce into the
  // next ordinary checkpoint rather than serializing a DB write per counter.
  const publishProgress = async () => {
    const phase = acquisitionPhase();
    if (phase === "idle" || (phase === lastProgressPhase && Date.now() - lastProgressAt < 250)) return;
    await save();
  };
  const taskError = (error: unknown) => {
    rethrowCreditConsumption(error);
    const code = error instanceof ResearchRuntimeError ? error.reasonCode : "RESEARCH_SEARCH_UNAVAILABLE";
    return isRecoverableSearchFailure(code) ? "RESEARCH_SEARCH_UNAVAILABLE" : code;
  };
  const merge = (sources: Source[]) => {
    for (const hit of sources) {
      if (hit.decision === "excluded") continue;
      const existing = state.sources.find(source => normalizedResearchUrl(source.url) === normalizedResearchUrl(hit.url));
      if (existing?.decision === "excluded") continue;
      if (existing) {
        existing.taskIds = [...new Set([...sourceTaskIds(existing), ...sourceTaskIds(hit)])];
        const changedMaterial = !existing.document && hit.document && existing.content !== hit.document.text;
        if (!existing.document && hit.document) { existing.document = hit.document; delete existing.documentError; }
        else if (!existing.document && hit.documentError) existing.documentError = hit.documentError;
        if (changedMaterial) {
          if (hit.presentation) existing.presentation = hit.presentation; else delete existing.presentation;
        } else if (!existing.presentation && hit.presentation) existing.presentation = hit.presentation;
        if (hit.verifiedExcerpt && existing.document?.text.includes(hit.verifiedExcerpt)) existing.verifiedExcerpt = hit.verifiedExcerpt;
        if (!existing.addedByUser) existing.relevanceBasis = sourceRelevanceBasis(state, existing);
      } else state.sources.push(hit);
    }
  };
  // A shared URL has one stored material. Reserve overlapping URL sets in sorted
  // order, then select current bytes only after earlier work has committed them.
  // These permits never own the state/persistence lane while awaiting a model.
  const urlTails = new Map<string, Promise<void>>();
  const lockUrls = async (urls: readonly string[]) => {
    const releases: Array<() => void> = [];
    const release = () => { for (const unlock of releases.reverse()) unlock(); releases.length = 0; };
    try {
      for (const key of [...new Set(urls.map(normalizedResearchUrl))].sort()) {
        check();
        const previous = urlTails.get(key) ?? Promise.resolve();
        let unlock!: () => void;
        const tail = new Promise<void>(resolve => { unlock = resolve; });
        urlTails.set(key, tail);
        releases.push(() => { unlock(); if (urlTails.get(key) === tail) urlTails.delete(key); });
        await previous; check();
      }
      return release;
    } catch (error) { release(); throw error; }
  };
  const readAndScreen = async (candidates: Source[], task?: Task) => {
    const previous = new Map(candidates.flatMap(source => {
      const stored = state.sources.find(item => item.id === source.id);
      return stored ? [[source.id, structuredClone(stored)] as const] : [];
    }));
    if (search.read) await collectSourceDocuments(candidates, read, async () => {}, { signal, retryTransient: true });
    check();
    if (localDiscovery && task) {
      // The larger pool is untrusted discovery material. A failed page read
      // must not turn a provider snippet into screened evidence.
      candidates = candidates.filter(source => source.document);
      if (!candidates.length) return [];
    }
    const upgraded = candidates.filter(source => !previous.get(source.id)?.document && source.document && previous.has(source.id));
    for (const source of upgraded) {
      source.taskIds = [...new Set([...sourceTaskIds(previous.get(source.id)!), ...sourceTaskIds(source)])];
      source.addedByUser = false;
      delete source.presentation;
    }
    await commit(async () => { screening += candidates.length; await publishProgress(); });
    let screened: Source[];
    try {
      screened = await screenResearchSources(state, candidates, model(true), { adaptive: true, signal, negativeCache }); check();
      await commit(async () => { for (const source of candidates) screenedUrls.add(normalizedResearchUrl(source.url)); await publishProgress(); });
    } finally {
      screening -= candidates.length;
      if (!stopped && !budget.signal.aborted) await commit(publishProgress);
    }
    const denied = upgraded.filter(source => {
      const retained = screened.find(item => item.id === source.id);
      const required = [...sourceTaskIds(previous.get(source.id)!), ...(task ? [task.id] : [])];
      return !retained || required.some(id => !sourceTaskIds(retained).includes(id));
    });
    if (!denied.length) return screened;
    materialUpgradesRejected += denied.length;
    const fallback = denied.map(source => {
      const stored = previous.get(source.id)!;
      // A rejected new body cannot erase an old approval. New associations still
      // require evaluation against the immutable bytes that remain stored.
      return task && !sourceTaskIds(stored).includes(task.id)
        ? { ...stored, taskId: task.id, taskIds: [task.id], addedByUser: false } : stored;
    });
    const retained = task ? await screenResearchSources(state, fallback, model(true), { adaptive: true, signal, negativeCache }) : fallback;
    check();
    return [...screened.filter(source => !denied.some(item => item.id === source.id)), ...retained];
  };
  const readableUrls = (taskIds: readonly string[]) => {
    const scope = new Set(taskIds);
    return new Set(state.sources.filter(source => source.decision === "accepted" && source.document
      && sourceTaskIds(source).some(id => scope.has(id))).map(source => normalizedResearchUrl(source.url)));
  };
  const chapterUrls = (sectionId: string) => readableUrls(state.tasks.filter(task => task.sectionId === sectionId).map(task => task.id));
  const targetFor = chapterTargets(state);
  const supplementAllowance = (task: Task) => Math.max(0, Math.min(
    targetFor(task.sectionId).minimum - chapterUrls(task.sectionId).size,
    task.questionId ? MIN_SOURCE_TARGET - readableUrls([task.id]).size : Infinity,
  ));
  const lookup = async (query: string) => {
    const hits = await budget.run(() => search.search(query, { signal })); check();
    return hits;
  };
  // Each chapter worker issues only one query at a time. Keep discovery
  // attempts durable and their result pages transient, outside model inputs.
  const discover = async (task: Task, first: Awaited<ReturnType<typeof lookup>>, queries: readonly string[]) => {
    const pages = [first];
    const excluded = new Set(state.sources.filter(source => source.decision === "excluded").map(source => normalizedResearchUrl(source.url)));
    const collect = (hits: typeof first) => {
      for (const hit of hits) {
        const url = normalizedResearchUrl(hit.url);
        if (!excluded.has(url)) discovered.add(url);
      }
    };
    await commit(async () => collect(first));
    for (const query of queries) {
      const record: Attempt = { query, status: "running", errorCode: null };
      await commit(async () => { task.searchAttempts!.push(record); await save(); });
      let hits: typeof first = [], error: string | null = null;
      try { hits = await lookup(query); }
      catch (cause) { check(); error = taskError(cause); }
      await commit(async () => {
        collect(hits);
        record.errorCode = error ?? (hits.length ? null : "RESEARCH_SEARCH_EMPTY");
        record.status = record.errorCode ? "failed" : "succeeded";
        await save();
      });
      // Keep earlier results on an optional page failure, but never keep
      // hitting a failing provider or swallow an interruption.
      if (error) {
        if (!pages.some(page => page.length)) throw new ResearchRuntimeError(error);
        break;
      }
      pages.push(hits);
    }
    return interleaveSearchPages(pages).filter(hit => !excluded.has(normalizedResearchUrl(hit.url)));
  };
  const compute = async (task: Task, query: string, primary: boolean, extraQueries: readonly string[]): Promise<{ sources: Source[]; errorCode: string | null }> => {
    check();
    const initial = await lookup(query);
    const hits = localDiscovery ? await discover(task, initial, extraQueries) : initial;
    if (!hits.length) return { sources: [], errorCode: "RESEARCH_SEARCH_EMPTY" };
    // Reserve only the next admitted window. Unread discovery tails must not
    // hold unrelated chapters behind a URL they will never actually consume.
    const distinct = new Map(hits.map(hit => [normalizedResearchUrl(hit.url), hit]));
    const covered = chapterUrls(task.sectionId);
    // A supplement cannot fill a gap with an already linked, readable URL.
    // Keep cross-task associations eligible for independent validation.
    if (!primary) for (const url of readableUrls([task.id])) distinct.delete(url);
    const ranked = diversifyResearchHits([...distinct.values()], covered, state.sourcePolicy);
    if (!localDiscovery) await commit(async () => { for (const url of distinct.keys()) discovered.add(url); await publishProgress(); });
    const uniqueHits = localDiscovery ? ranked.slice(0, GUIDED_SEARCH_PAGE_SIZE) : ranked;
    const sources: Source[] = [];
    let unavailableDocument = false;
    const target = task.questionId ? MIN_SOURCE_TARGET : targetFor(task.sectionId).discovery;
    for (let offset = 0; offset < uniqueHits.length;) {
      check();
      const approved = new Set(sources.filter(source => source.decision === "accepted" && source.document
        && sourceTaskIds(source).includes(task.id)).map(source => normalizedResearchUrl(source.url))).size;
      const remaining = !primary && search.read ? supplementAllowance(task) : target - approved;
      if (search.read && remaining <= 0) break;
      // Publish the first section's first wave promptly. Group subsequent
      // read waves into one relevance request where the remaining quota allows.
      // Network reads retain the global permit cap, and the evidence batcher
      // still splits large documents at the model's character/chunk limits.
      const firstWindow = firstSourceMs === null && task === ordered[0] && offset === 0;
      const windowSize = search.read ? Math.min(firstWindow ? READ_WORKERS : READ_WORKERS * 2, remaining) : uniqueHits.length;
      const batchHits = uniqueHits.slice(offset, offset + windowSize); offset += batchHits.length;
      const release = await lockUrls(batchHits.map(hit => hit.url));
      try {
        // Material identity and prior associations are selected after acquiring
        // this window, so a preceding shared-URL writer cannot be overwritten.
        const batch = batchHits.map(hit => {
          const existing = state.sources.find(source => normalizedResearchUrl(source.url) === normalizedResearchUrl(hit.url));
          const source: Source = existing ? structuredClone(existing) : C.GuidedResearchSource.parse({
            ...hit, title: normalizeSourceText(hit.title), content: normalizeSourceText(hit.content),
            id: randomUUID(), taskId: task.id, taskIds: [task.id], retrievedAt: new Date().toISOString(), decision: "accepted",
          });
          const cached = existing?.relevanceBasis === sourceRelevanceBasis(state, source) && sourceTaskIds(source).includes(task.id);
          return source.decision === "excluded" || cached ? source : { ...source, taskId: task.id, taskIds: [task.id], addedByUser: false };
        });
        const screened = await readAndScreen(batch, task);
        if (localDiscovery && batch.some(item => item.documentError === "unavailable")) unavailableDocument = true;
        sources.push(...screened);
        await commit(async () => {
          merge(screened); await save();
          if (screened.some(source => source.decision === "accepted") && firstSourceMs === null) firstSourceMs = Date.now() - started;
        });
      } finally { release(); }
    }
    // The UI must still be able to retry a transport failure after the last
    // query slot. Don't classify an unavailable document as negative evidence.
    const accepted = sources.some(source => source.decision !== "excluded" && sourceTaskIds(source).includes(task.id));
    return { sources, errorCode: accepted ? null : unavailableDocument ? "RESEARCH_SEARCH_UNAVAILABLE" : "RESEARCH_SEARCH_NO_RELEVANT_SOURCES" };
  };
  const attempt = async (task: Task, query: string, primary: boolean, extraQueries: readonly string[] = []) => {
    let record!: Attempt;
    await commit(async () => {
      record = { query, status: "running", errorCode: null };
      task.searchAttempts ??= []; task.searchAttempts.push(record);
      if (primary) { task.status = "running"; task.errorCode = null; }
      await save();
    });
    let result: { sources: Source[]; errorCode: string | null };
    try { result = await compute(task, query, primary, extraQueries); }
    catch (error) { check(); result = { sources: [], errorCode: taskError(error) }; }
    await commit(async () => {
      merge(result.sources);
      record.status = result.errorCode ? "failed" : "succeeded"; record.errorCode = result.errorCode;
      if (primary) { task.status = record.status; task.errorCode = record.errorCode; }
      await save();
      if (result.sources.some(source => source.decision === "accepted") && firstSourceMs === null) firstSourceMs = Date.now() - started;
    });
    return result.errorCode;
  };
  const sectionOrder = new Map([...state.outline].sort((a, b) => a.order - b.order).map((section, index) => [section.id, index]));
  const ordered = [...state.tasks].sort((a, b) => (sectionOrder.get(a.sectionId) ?? Infinity) - (sectionOrder.get(b.sectionId) ?? Infinity));
  const finishedFromMaterials = new Set<string>();
  const evidenceFor = (task: Task) => state.sources
    .filter(source => source.decision === "accepted" && source.document && sourceTaskIds(source).includes(task.id))
    .slice(0, 9)
    .flatMap(source => source.document ? [{ title: source.title, site: researchSite(source.url), excerpt: clipSourceText(source.document.text, 1800) }] : []);
  const decideSearch = async (task: Task, evidence: ReturnType<typeof evidenceFor>) => {
    try { return await recoveryQueries(state, task, model(false), evidence); }
    catch (error) { check(); rethrowCreditConsumption(error); return undefined; }
  };
  const earlySections = state.outline.filter(section => section.enabled).slice(0, 2);
  const earlyWork = new Map<string, { promise: Promise<void>; settled: boolean }>();
  const waitForEarlyWork = () => Promise.all([...earlyWork.values()].map(work => work.promise));
  const notifyReadySection = (sectionId: string) => {
    const index = earlySections.findIndex(section => section.id === sectionId);
    if (!sectionReady || earlySections.length < 2 || index < 0 || earlyWork.has(sectionId)) return;
    if (chapterUrls(sectionId).size < targetFor(sectionId).minimum
      || ordered.some(task => task.sectionId === sectionId && task.status !== "succeeded")) return;
    if (index === 0) {
      if (!ordered.some(task => task.sectionId !== sectionId && (task.status === "pending" || task.status === "running"
        || task.searchAttempts?.some(attempt => attempt.status === "running")))) return;
    } else {
      const first = earlyWork.get(earlySections[0]!.id);
      // A fast first chapter must not prevent overlap with a slow third section.
      if (!first || (first.settled && !ordered.some(task => task.sectionId !== sectionId &&
        (task.status === "pending" || task.status === "running")))) return;
    }
    const work = { settled: false, promise: sectionReady(sectionId, commit, signal).catch(stop) };
    earlyWork.set(sectionId, work);
    void work.promise.then(() => { work.settled = true; });
    if (index === 0) notifyReadySection(earlySections[1]!.id);
  };
  const work = async (task: Task) => {
    if (task.status === "succeeded") { notifyReadySection(task.sectionId); return false; }
    const previousError = task.searchAttempts?.at(-1)?.errorCode ?? task.errorCode;
    await commit(async () => { task.attempts++; task.searchAttempts ??= []; await save(); });
    if (localDiscovery) {
      const [first, ...rest] = localDiscoveryQueries(state, task, ordered);
      if (first) await attempt(task, first, true, rest);
      notifyReadySection(task.sectionId);
      return false; // The confirmed questions have already replaced model-driven recovery.
    }
    let errorCode = previousError;
    if (task.searchAttempts!.length < C.GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT && !(task.searchAttempts!.length && isRecoverableSearchFailure(previousError))) {
      const evidence = task.searchAttempts!.length || !canAdaptResearchQuery(task.query) ? [] : evidenceFor(task);
      const decision = evidence.length ? await decideSearch(task, evidence) : undefined;
      if (decision?.length === 0) {
        await commit(async () => {
          task.status = "succeeded";
          task.errorCode = null;
          finishedFromMaterials.add(task.id);
          await save();
        });
        notifyReadySection(task.sectionId);
        return false;
      }
      errorCode = await attempt(task, decision?.[0] ?? task.searchAttempts!.at(-1)?.query ?? task.query, true);
    }
    notifyReadySection(task.sectionId);
    return isRecoverableSearchFailure(errorCode) && task.searchAttempts!.length < C.GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT;
  };
  const recover = async (task: Task) => {
    let queries: string[];
    try { queries = await recoveryQueries(state, task, model(false)); check(); }
    catch (error) {
      check(); await commit(async () => { task.status = "failed"; task.errorCode = taskError(error); await save(); }); return;
    }
    for (const query of queries.slice(0, C.GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT - task.searchAttempts!.length)) {
      check(); if (!isRecoverableSearchFailure(await attempt(task, query, true))) break;
    }
    notifyReadySection(task.sectionId);
  };
  const workers = async <T>(items: readonly T[], run: (item: T) => Promise<void>) => {
    let cursor = 0;
    const worker = async () => {
      while (!stopped && cursor < items.length) {
        const item = items[cursor++]!;
        try { check(); await run(item); }
        catch (error) { stop(error); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(TASK_WORKERS, items.length) }, worker));
    check();
  };
  try {
    // Stable dispatch order does not impose a completion barrier between
    // independent chapters. All primaries/recoveries share the same task quota.
    const pendingSources = state.sources.filter(source => source.decision === "accepted" && !source.document && (!source.documentError || source.documentError === "unavailable"));
    const reviewPersisted = async (sources: Source[]) => {
      if (!search.read) return;
      await workers(sources, async source => {
        const release = await lockUrls([source.url]);
        try {
          const reviewed = await readAndScreen([structuredClone(source)]);
          await commit(async () => { merge(reviewed); await save(); });
        } finally { release(); }
      });
    };
    await reviewPersisted(pendingSources);
    const supplement = async (section: ResearchRuntime["outline"][number]) => {
      const decided = new Set<string>();
      const fallback = new Set<string>();
      for (const { task, query } of scopedSupplementQueries(state, section, ordered)) {
        check();
        if (finishedFromMaterials.has(task.id) || !supplementAllowance(task)) continue;
        const remaining = C.GUIDED_RESEARCH_SEARCH_ATTEMPT_LIMIT - (task.searchAttempts?.length ?? 0);
        if (remaining <= 0) continue;
        if (!decided.has(task.id)) {
          decided.add(task.id);
          let useFallback = true;
          for (let round = 0; round < Math.min(2, remaining) && supplementAllowance(task); round++) {
            const evidence = evidenceFor(task);
            if (!evidence.length) break;
            const queries = await decideSearch(task, evidence);
            if (!queries) { useFallback = true; break; }
            useFallback = false;
            const targeted = queries[0];
            if (!targeted) break;
            const before = readableUrls([task.id]).size;
            await attempt(task, targeted, false);
            if (readableUrls([task.id]).size <= before) break;
          }
          if (!useFallback) continue;
          fallback.add(task.id);
        }
        if (!fallback.has(task.id)) continue;
        if ((task.searchAttempts ?? []).some(record => record.query.trim().toLowerCase() === query.trim().toLowerCase())) continue;
        await attempt(task, query, false);
      }
      notifyReadySection(section.id);
    };
    // Settle by section, not by the slowest search in the entire plan.
    const pending = new Map<string, number>();
    for (const task of ordered) pending.set(task.sectionId, (pending.get(task.sectionId) ?? 0) + 1);
    await fairTaskWork(ordered, TASK_WORKERS, work, recover, check, stop, task => {
      const remaining = pending.get(task.sectionId)! - 1;
      pending.set(task.sectionId, remaining);
      if (remaining || !search.read || localDiscovery) return;
      const section = state.outline.find(item => item.id === task.sectionId && item.enabled);
      if (section) return () => supplement(section);
    });
    await waitForEarlyWork();
    await writes; check();
    if (state.tasks.some(task => task.status === "failed")) throw new ResearchRuntimeError("RESEARCH_SEARCH_PARTIAL_FAILURE");
  } catch (error) {
    await waitForEarlyWork();
    // All workers have drained. Mark issued work interrupted before the service's
    // terminal write; undispatched pending tasks and trusted successes stay intact.
    const code = error instanceof ResearchRuntimeError ? error.reasonCode : "RESEARCH_SEARCH_UNAVAILABLE";
    for (const task of state.tasks) {
      if (task.status === "running") { task.status = "failed"; task.errorCode = code; }
      for (const record of task.searchAttempts ?? []) if (record.status === "running") { record.status = "failed"; record.errorCode = code; }
    }
    throw error;
  } finally {
    negativeCache.clear();
    // Model diagnostics are metadata only; no queries, excerpts, URLs or response bodies.
    try { metrics?.({ durationMs: Date.now() - started, firstSourceMs, taskCount: state.tasks.length, succeeded: state.tasks.filter(task => task.status === "succeeded").length,
      failed: state.tasks.filter(task => task.status === "failed").length, accepted: state.sources.filter(source => source.decision === "accepted").length,
      readable: state.sources.filter(source => source.decision === "accepted" && source.document).length, modelCalls: state.modelCalls.length - initialModels, materialUpgradesRejected }); }
    catch { /* Optional diagnostics cannot replace the original execution result. */ }
  }
}
