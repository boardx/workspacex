import { createHash } from "node:crypto";
import type { ConsultingCapabilityId } from "./consulting-engagement-engine";

export interface ConsultingEvidenceItem {
  id: string;
  orgId: string;
  projectId: string;
  sourceCapability: ConsultingCapabilityId;
  topic: string;
  stance: "supports" | "contradicts" | "neutral";
  confidence: number;
  summary: string;
  capturedAtIso: string;
}

export interface OrgBrainClaimNode {
  id: string;
  orgId: string;
  text: string;
  tags: string[];
  confidence: number;
  updatedAtIso: string;
  status: "active" | "superseded" | "archived";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Aggregates tenant-isolated multi-source evidence by capability & topic with triangulation detection. */
export function aggregateProjectEvidenceChain(
  items: readonly ConsultingEvidenceItem[],
  filter: { orgId: string; projectId: string; minConfidence?: number },
): {
  items: ConsultingEvidenceItem[];
  totalItems: number;
  countsByCapability: Partial<Record<ConsultingCapabilityId, number>>;
  distinctCapabilityCount: number;
  byTopic: Record<string, ConsultingEvidenceItem[]>;
  triangulatedTopics: string[];
  averageConfidence: number;
} {
  const seen = new Set<string>();
  const matched: ConsultingEvidenceItem[] = [];

  for (const item of items) {
    if (item.orgId !== filter.orgId || item.projectId !== filter.projectId) continue;
    if (filter.minConfidence !== undefined && item.confidence < filter.minConfidence) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    matched.push(item);
  }

  matched.sort((a, b) => Date.parse(b.capturedAtIso) - Date.parse(a.capturedAtIso));

  const countsByCapability: Partial<Record<ConsultingCapabilityId, number>> = {};
  const byTopic: Record<string, ConsultingEvidenceItem[]> = {};
  let confSum = 0;

  for (const item of matched) {
    countsByCapability[item.sourceCapability] = (countsByCapability[item.sourceCapability] ?? 0) + 1;
    byTopic[item.topic] = [...(byTopic[item.topic] ?? []), item];
    confSum += item.confidence;
  }

  const triangulatedTopics = Object.entries(byTopic)
    .filter(([, topicItems]) => new Set(topicItems.map((i) => i.sourceCapability)).size >= 2)
    .map(([topic]) => topic);

  return {
    items: matched,
    totalItems: matched.length,
    countsByCapability,
    distinctCapabilityCount: Object.keys(countsByCapability).length,
    byTopic,
    triangulatedTopics,
    averageConfidence: matched.length > 0 ? round2(confSum / matched.length) : 0,
  };
}

/** Recalls active, tenant-isolated Org Brain claims within strict character and claim budgets. */
export function buildOrgBrainContextPack(
  claims: readonly OrgBrainClaimNode[],
  options: { orgId: string; queryTerms: readonly string[]; maxChars: number; maxClaims?: number },
): {
  claims: OrgBrainClaimNode[];
  totalChars: number;
  truncatedCount: number;
  contextPackHash: string;
} {
  const cleanTerms = options.queryTerms.map((t) => t.trim().toLowerCase()).filter((t) => t.length > 0);
  if (cleanTerms.length === 0) {
    return {
      claims: [],
      totalChars: 0,
      truncatedCount: 0,
      contextPackHash: createHash("sha256").update("empty").digest("hex").slice(0, 16),
    };
  }

  const scored: Array<{ claim: OrgBrainClaimNode; score: number }> = [];
  for (const c of claims) {
    if (c.orgId !== options.orgId || c.status !== "active") continue;
    const haystack = `${c.text} ${c.tags.join(" ")}`.toLowerCase();
    let hits = 0;
    for (const term of cleanTerms) {
      const matched = /^[a-z0-9_]+$/i.test(term)
        ? new RegExp(`\\b${escapeRegExp(term)}\\b`, "i").test(haystack)
        : haystack.includes(term);
      if (matched) hits += 1;
    }
    if (hits === 0) continue;
    scored.push({ claim: c, score: hits * 10 + c.confidence });
  }

  scored.sort((a, b) => b.score - a.score || b.claim.confidence - a.claim.confidence);

  const maxClaims = options.maxClaims ?? scored.length;
  const packed: OrgBrainClaimNode[] = [];
  let totalChars = 0;
  let truncatedCount = 0;

  for (const entry of scored) {
    if (packed.length >= maxClaims) {
      truncatedCount += 1;
      continue;
    }
    const len = entry.claim.text.length;
    if (totalChars + len > options.maxChars) {
      truncatedCount += 1;
      continue;
    }
    packed.push(entry.claim);
    totalChars += len;
  }

  const contextPackHash = createHash("sha256")
    .update(packed.map((c) => `${c.id}:${c.text}`).join("|"))
    .digest("hex")
    .slice(0, 16);

  return { claims: packed, totalChars, truncatedCount, contextPackHash };
}

/** Detects topic-level contradictions (high-confidence supports vs contradicts) and stale (> maxAgeDays) evidence. */
export function detectEvidenceContradictionsAndStaleness(
  items: readonly ConsultingEvidenceItem[],
  options: { nowIso: string; maxAgeDays?: number },
): {
  contradictions: Array<{ topic: string; supportingIds: string[]; contradictingIds: string[] }>;
  staleEvidenceIds: string[];
  freshnessRatioPct: number;
  hasBlockers: boolean;
} {
  const nowMs = Date.parse(options.nowIso);
  const maxAgeMs = (options.maxAgeDays ?? 90) * 24 * 60 * 60 * 1000;
  const staleEvidenceIds: string[] = [];
  const byTopic = new Map<string, ConsultingEvidenceItem[]>();

  for (const item of items) {
    const ts = Date.parse(item.capturedAtIso);
    if (!Number.isFinite(ts) || nowMs - ts > maxAgeMs) {
      staleEvidenceIds.push(item.id);
    }
    byTopic.set(item.topic, [...(byTopic.get(item.topic) ?? []), item]);
  }

  const contradictions: Array<{ topic: string; supportingIds: string[]; contradictingIds: string[] }> = [];
  for (const [topic, list] of byTopic.entries()) {
    const highSignal = list.filter((i) => i.confidence >= 0.5);
    const supportingIds = highSignal.filter((i) => i.stance === "supports").map((i) => i.id);
    const contradictingIds = highSignal.filter((i) => i.stance === "contradicts").map((i) => i.id);
    if (supportingIds.length > 0 && contradictingIds.length > 0) {
      contradictions.push({ topic, supportingIds, contradictingIds });
    }
  }

  const freshnessRatioPct =
    items.length === 0 ? 100 : Math.round(((items.length - staleEvidenceIds.length) / items.length) * 100);

  return {
    contradictions,
    staleEvidenceIds,
    freshnessRatioPct,
    hasBlockers: contradictions.length > 0,
  };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d{1,3}[-\s]?)?\d{3,4}[-\s]?\d{3,4}[-\s]?\d{3,4}/g;

/** Sanitizes verified consulting insights (stripping client names, aliases, emails, phones) for Org Brain reflow. */
export function prepareKnowledgeReflowBundle(params: {
  clientName: string;
  clientAliases?: readonly string[];
  projectId: string;
  insights: readonly {
    id: string;
    text: string;
    verified: boolean;
    confidentiality: "sanitizable" | "client_confidential" | "public_benchmark";
  }[];
}): {
  publishedClaims: Array<{ id: string; sourceProjectId: string; sanitizedText: string }>;
  skippedIds: string[];
  blockedConfidentialIds: string[];
  redactionCount: number;
  reflowDigest: string;
} {
  const publishedClaims: Array<{ id: string; sourceProjectId: string; sanitizedText: string }> = [];
  const skippedIds: string[] = [];
  const blockedConfidentialIds: string[] = [];
  let redactionCount = 0;

  const clientTerms = [params.clientName, ...(params.clientAliases ?? [])]
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const ins of params.insights) {
    if (ins.confidentiality === "client_confidential") {
      blockedConfidentialIds.push(ins.id);
      continue;
    }
    if (!ins.verified || ins.text.trim().length === 0) {
      skippedIds.push(ins.id);
      continue;
    }

    let text = ins.text.trim();
    if (ins.confidentiality !== "public_benchmark") {
      for (const term of clientTerms) {
        const re = new RegExp(escapeRegExp(term), "gi");
        text = text.replace(re, () => {
          redactionCount += 1;
          return "[CLIENT]";
        });
      }
      text = text.replace(EMAIL_RE, () => {
        redactionCount += 1;
        return "[REDACTED_EMAIL]";
      });
      text = text.replace(PHONE_RE, () => {
        redactionCount += 1;
        return "[REDACTED_PHONE]";
      });
    }

    publishedClaims.push({
      id: ins.id,
      sourceProjectId: params.projectId,
      sanitizedText: text,
    });
  }

  const reflowDigest = createHash("sha256")
    .update(JSON.stringify(publishedClaims))
    .digest("hex")
    .slice(0, 16);

  return { publishedClaims, skippedIds, blockedConfidentialIds, redactionCount, reflowDigest };
}

/** Verifies that every AI Copilot consulting recommendation cites >= 1 valid evidence or Org Brain ID. */
export function verifyCopilotRecommendationGrounding(
  recommendations: readonly { id: string; statement: string; citedIds: readonly string[] }[],
  validEvidenceIds: ReadonlySet<string>,
): {
  grounded: boolean;
  groundingCoveragePct: number;
  uniqueCitedCount: number;
  violations: Array<{ recommendationId: string; reason: "missing_citation" | "fabricated_citation" | "empty_statement" | "duplicate_recommendation_id" }>;
} {
  if (recommendations.length === 0) {
    return { grounded: true, groundingCoveragePct: 100, uniqueCitedCount: 0, violations: [] };
  }

  const violations: Array<{ recommendationId: string; reason: "missing_citation" | "fabricated_citation" | "empty_statement" | "duplicate_recommendation_id" }> = [];
  const seenRecIds = new Set<string>();
  const uniqueCited = new Set<string>();
  let groundedCount = 0;

  for (const rec of recommendations) {
    let recValid = true;
    if (seenRecIds.has(rec.id)) {
      violations.push({ recommendationId: rec.id, reason: "duplicate_recommendation_id" });
      recValid = false;
    }
    seenRecIds.add(rec.id);

    if (rec.statement.trim().length === 0) {
      violations.push({ recommendationId: rec.id, reason: "empty_statement" });
      recValid = false;
    }

    if (rec.citedIds.length === 0) {
      violations.push({ recommendationId: rec.id, reason: "missing_citation" });
      recValid = false;
    } else {
      const invalid = rec.citedIds.filter((id) => !validEvidenceIds.has(id));
      if (invalid.length > 0) {
        violations.push({ recommendationId: rec.id, reason: "fabricated_citation" });
        recValid = false;
      } else {
        for (const id of rec.citedIds) uniqueCited.add(id);
      }
    }

    if (recValid) groundedCount += 1;
  }

  return {
    grounded: violations.length === 0,
    groundingCoveragePct: Math.round((groundedCount / recommendations.length) * 100),
    uniqueCitedCount: uniqueCited.size,
    violations,
  };
}
