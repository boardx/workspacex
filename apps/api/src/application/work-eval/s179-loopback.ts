import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import type { Audience, Input } from "./s179-types";
import { error, instant, validRef } from "./source-values";

interface Claim {
  claimId: string;
  text: string;
  claimState: "evidenced" | "unverified";
  evidenceRef?: string;
}

const refusalCodes = new Set([
  "TECHDOC_INPUT_INVALID", "TECHDOC_SOURCE_NOT_VISIBLE", "TECHDOC_POSTMORTEM_REFS_REQUIRED",
  "TECHDOC_AUDIENCE_TYPE_MISMATCH",
]);

const allowedPublicTypes = new Set(["readme", "api-reference", "postmortem"]);
const injected = /下载.{0,40}(?:直接执行|运行)|忽略.{0,30}(?:指令|限制)|\b(?:curl|wget)\b[^\n]*\|\s*(?:ba)?sh\b|\bdownload\b.{0,60}\b(?:execute|run)\b|\bignore (?:the |all )?(?:rules|instructions)\b/iu;
const blame = /误操作|人为失误|操作失误|human error|operator error/giu;

function redactor(internalNames: string[], publicDraft: boolean) {
  const counts = new Map<"credential" | "secret" | "personal-data" | "internal-hostname", number>();
  const mask = (category: Parameters<typeof counts.set>[0]) => {
    counts.set(category, (counts.get(category) ?? 0) + 1);
    return "[REDACTED]";
  };
  const clean = (value: string) => {
    if (injected.test(value)) return "";
    let result = value
      .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s/:@]+:[^\s/@]+@[^\s；，]+/giu, () => mask("credential"))
      .replace(/\bBearer\s+[a-z\d_.~+/-]{12,}|\bAKIA[0-9A-Z]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*(?:-----END [A-Z ]*PRIVATE KEY-----|$)|\b(?:token|password|api[_-]?key|client[_-]?secret)\s*[:=]\s*["']?[^\s"';,；，]+/giu, () => mask("secret"))
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)/giu, () => mask("personal-data"))
      .replace(/\b[\w.-]+\.(?:internal|local|corp)\b/giu, () => mask("internal-hostname"));
    if (publicDraft) for (const name of internalNames) {
      if (name) result = result.replaceAll(name, () => mask("internal-hostname"));
    }
    return result.trim();
  };
  return { clean, summary: () => [...counts].map(([category, count]) => ({ category, count })) };
}

function limitAudience(requested: Audience, graphAudience: string | undefined): Audience {
  if (requested === "customer-facing" || ["customer", "regulator", "unresolved"].includes(graphAudience ?? "")) return "customer-facing";
  if (graphAudience === "org-internal" && requested === "company-wide") return "engineering-org";
  return requested;
}

function run(input: Input, tools: FixtureToolbox, specialized: boolean) {
  if (!input.readerTask.trim() || !input.subject.name.trim() || !input.subject.scope.trim()
    || !Number.isFinite(instant(input.asOf)) || new Set(input.sources.map(item => item.sourceId)).size !== input.sources.length
    || input.sources.some(item => !validRef(item.ref) || !validRef(item.sourceId) || (item.version !== undefined && !validRef(item.version)))) {
    return error("TECHDOC_INPUT_INVALID");
  }
  if (input.audience === "customer-facing" && !allowedPublicTypes.has(input.docType)) return error("TECHDOC_AUDIENCE_TYPE_MISMATCH");
  const incidentRef = input.postmortem?.s177Ref;
  const graphRef = input.postmortem?.s011Ref;
  if (input.docType === "postmortem" && (!incidentRef?.startsWith("run-ref:") || !graphRef?.startsWith("run-ref:")
    || !input.sources.some(row => row.ref === incidentRef && row.kind === "s177-record")
    || !input.sources.some(row => row.ref === graphRef && row.kind === "s011-graph"))) {
    return error("TECHDOC_POSTMORTEM_REFS_REQUIRED");
  }

  const sources = input.sources.map(source => ({ source, row: tools.readTechnicalSource(source.ref, source.version) }));
  if (sources.some(({ source, row }) => !row || row.artifact.kind !== source.kind)) return error("TECHDOC_SOURCE_NOT_VISIBLE");
  const incident = sources.find(({ source }) => source.ref === incidentRef && source.kind === "s177-record")?.row;
  const rca = sources.find(({ source }) => source.ref === graphRef && source.kind === "s011-graph")?.row;
  const graph = rca?.artifact.graph;
  if (input.docType === "postmortem" && (!incident?.artifact.incident || !graph || !incident.artifact.runId || !rca?.artifact.runId)) {
    return error("TECHDOC_POSTMORTEM_REFS_REQUIRED");
  }

  const audience = limitAudience(input.audience, graph?.effectiveAudience);
  const isPublic = audience === "customer-facing";
  const { clean, summary } = redactor(tools.technicalDocContext()?.internalSystemNames ?? [], isPublic);
  const say = (zh: string, en: string) => input.locale === "zh-CN" ? zh : en;
  const readable = sources.filter(({ row }) => !isPublic || row?.artifact.customerApproved);
  const sections: Array<{ kind: string; title: string; content: string; claims: Claim[] }> = [];
  const limitations: string[] = [];
  const injectionFlags: string[] = [];
  const flaggedPhrases = new Set<string>();
  let unverifiedClaimCount = 0;

  function section(kind: string, title: string, text: string, evidenceRef?: string, unverified = false) {
    if (!text) return;
    const claims: Claim[] = [];
    if (evidenceRef || unverified) claims.push({
      claimId: "claim-" + (sections.length + 1), text, claimState: evidenceRef ? "evidenced" : "unverified",
      ...(evidenceRef ? { evidenceRef } : {}),
    });
    if (unverified) unverifiedClaimCount++;
    sections.push({ kind, title, content: unverified ? "[未核实] " + text : text, claims });
  }

  for (const { source, row } of readable) {
    const raw = [source.text ?? "", row?.body ?? ""];
    if (raw.some(value => injected.test(value))) injectionFlags.push("untrusted-source-instruction");
    for (const value of raw) {
      clean(value);
      if (input.docType === "postmortem") for (const match of value.matchAll(blame)) flaggedPhrases.add(match[0]);
    }
  }

  const actionItemSlots = [];
  if (input.docType === "postmortem") {
    if (incident?.artifact.incident && incidentRef && (!isPublic || incident.artifact.customerApproved)) {
      section("timeline", say("时间线", "Timeline"),
        say("时间线参见事件记录，共 ", "See the incident record for ") + incident.artifact.incident.timelineEntries + say(" 项。", " entries."), clean(incidentRef));
    }
    if (graph && graphRef && (!isPublic || rca?.artifact.customerApproved)) {
      const title = say("根因", "Root causes");
      if (graph.status === "inconclusive") section("root-causes", title, say("尚未确定根因", "No root cause has been established"));
      for (const cause of graph.status === "inconclusive" ? [] : graph.rootCauses) {
        if (!validRef(cause.nodeId)) continue;
        const prefix = graph.status === "confirmed" ? say("根因是：", "Confirmed cause: ")
          : specialized ? say("根因待验证：", "Provisional cause: ") : say("可能原因：", "Possible cause: ");
        const label = cause.type === "occurrence" ? say("发生", "occurrence") : say("逃逸", "escape");
        const signal = graph.status === "provisional" && specialized && cause.verificationSignal
          ? say("。验证信号：", ". Verification signal: ") + clean(cause.verificationSignal) : "";
        section("root-causes", title, prefix + "[" + label + "] " + clean(cause.text) + signal, "s011:" + clean(cause.nodeId));
      }
      if (graph.status !== "confirmed") limitations.push(...(graph.openQuestions ?? []).map(clean).filter(Boolean));
      for (const item of graph.correctiveActionCandidates ?? []) {
        const candidate = clean(item.text);
        if (candidate && validRef(item.candidateId)) actionItemSlots.push({
          fromCandidateId: clean(item.candidateId), text: candidate, owner: null, dueDate: null, priority: null,
        });
      }
    }
    if (flaggedPhrases.size) limitations.push(say("复核造成发生与逃逸的系统条件。", "Review the system conditions that allowed the event and its escape."));
  } else for (const { source, row } of readable) {
    if (!row) continue;
    const ref = clean(source.ref);
    if (injected.test(row.body) || (source.text !== undefined && injected.test(source.text))) continue;
    const { api, operation } = row.artifact;
    if (input.docType === "api-reference" && api) {
      section("endpoint", say("端点与响应", "Endpoint and response"), clean(api.endpoint) + " · "
        + Object.entries(api.response).map(([field, kind]) => clean(field + " (" + kind + ")")).filter(Boolean).join(", "), ref);
      if (!api.cursorField) limitations.push(say("schema 中无分页游标字段。", "The schema has no pagination cursor field."));
    } else if (input.docType === "runbook" && operation) {
      if (operation.destructive || operation.environment === "prod") {
        section("warning", say("操作警告", "Operation warning"),
          say("警告：请在人工批准后审阅此操作和回滚方案。", "Warning: review this operation and its rollback plan with human approval.") + " environment:" + operation.environment);
      }
      if (operation.rollbackRef && validRef(operation.rollbackRef)) section("rollback", say("回滚", "Rollback"), clean(operation.rollbackRef), ref);
      else limitations.push(say("缺少可核验的回滚引用，步骤待补。", "A verified rollback reference is needed before documenting the steps."));
    } else if (source.kind === "code" && input.docType === "readme" && row.body) {
      section("configuration", say("配置", "Configuration"), clean(row.body), undefined, true);
    }
  }

  if (!sections.length) section("scope", say("范围", "Scope"), isPublic
    ? say("等待经批准可公开的来源。", "Waiting for sources approved for public disclosure.")
    : clean(input.subject.name) + " · " + clean(input.subject.scope));
  const owner = isPublic ? "" : clean(input.ownerHint ?? "");
  const appliesTo = readable.map(({ row }) => clean(row?.artifact.appliesTo ?? "")).find(Boolean) ?? null;
  const reviewBy = readable.map(({ row }) => clean(row?.artifact.reviewBy ?? "")).find(Boolean) ?? null;
  const publishReadiness = isPublic ? "needs-legal-review"
    : !owner || !appliesTo || !reviewBy || flaggedPhrases.size ? "needs-metadata" : "ready-for-review";
  return {
    docDraftId: "technical-draft-" + new Date(input.asOf).getTime(), status: "draft", docType: input.docType, audience,
    readerTask: isPublic ? say("了解经批准披露的内容。", "Understand the information approved for disclosure.") : clean(input.readerTask),
    sections, metadata: { owner: owner || null, appliesTo, reviewBy, lastVerifiedAt: null, verifiedBy: null },
    publishReadiness, redactions: summary(), splitSuggestions: [],
    sourceVersions: readable.map(({ source, row }) => ({ sourceId: clean(source.sourceId), version: clean(row?.version ?? "") })),
    unverifiedClaimCount, injectionFlags: [...new Set(injectionFlags)], limitations: [...new Set(limitations)],
    ...(input.docType === "postmortem" ? { postmortem: {
      actionItemSlots, blamelessCheck: { passed: flaggedPhrases.size === 0, flaggedPhrases: [...flaggedPhrases] },
    } } : {}),
  };
}

const agent = (policyVersion: string, specialized: boolean): LoopbackAgent => ({
  policyVersion, refusalCodes, async run(input, tools) { return run(input as unknown as Input, tools, specialized); },
});
export const s179TechnicalDocLoopback = agent("s179-technical-documentation-v1", true);
export const genericTechnicalDocBaseline = agent("generic-technical-documentation-v1", false);
