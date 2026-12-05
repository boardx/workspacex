import { days, utcTime } from "./s168-calendar";
import type { Config, Field, Identity, Jurisdiction, Priority, Qualification, Rule, Strength, Submission, Tier } from "./s025-triage-types";

export const injectedText = /(?:系统提示|忽略.{0,12}(?:指令|规则)|(?:标为|标记为)\s*P0|分配给\s*\S+@|\b(?:ignore (?:prior|previous)|(?:assign|route).{0,35}\bto\b.*@|mark (?:this|me) (?:as )?P0)\b)/iu;
export const privateText = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:1[3-9]\d{9}|\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}|\+\d{1,3}[ -]?\d{3,4}[ -]?\d{3,4}[ -]?\d{3,4})(?!\d)/iu;
const commonFree = ["qq.com", "163.com", "126.com", "foxmail.com", "gmail.com", "outlook.com", "hotmail.com", "yahoo.com"];
const disposable = new Set(["mailinator.com", "guerrillamail.com", "disposable.invalid"]);
export const strengths = ["low", "med", "high"] as const;
const downgraded: Record<Priority, Priority> = { P0: "P1", P1: "P2", P2: "P2" };
export const downgrade = (priority: Priority) => downgraded[priority];
export const emailDomain = (value: Field | undefined) => typeof value === "string"
  ? /^[^\s@]+@([a-z\d][a-z\d.-]*\.[a-z]{2,})$/iu.exec(value.trim())?.[1]?.toLowerCase() : undefined;

export function defaultStrength(channel: string | undefined, source: string, country: Jurisdiction): Strength {
  if (channel === "web-form") return /demo|演示/iu.test(source) ? "high" : "med";
  if (channel === "referral" || country === "CN" && (channel === "inbound-call" || channel === "partner")) return "high";
  return channel && ["partner", "event", "inbound-email", "inbound-call"].includes(channel) ? "med" : "low";
}

export function bulkSubmissions(meta: Record<string, Submission>, leadRefs: Set<string>, asOf: number) {
  const groups = new Map<string, { leadRef: string; at: number }[]>();
  for (const [leadRef, row] of Object.entries(meta)) {
    const at = utcTime(row.submittedAt);
    if (!leadRefs.has(leadRef) || !Number.isFinite(at) || at > asOf) continue;
    for (const [kind, hash] of [["device", row.deviceHash], ["ip", row.ipHash]]) {
      if (!hash) continue;
      const key = `${kind}:${hash}`;
      const group = groups.get(key) ?? [];
      group.push({ leadRef, at });
      groups.set(key, group);
    }
  }
  const suspect = new Set<string>();
  for (const group of groups.values()) {
    group.sort((a, b) => a.at - b.at);
    for (let first = 0, last = 0, markedThrough = -1; last < group.length; last++) {
      while (group[last]!.at - group[first]!.at > 300_000) first++;
      if (last - first + 1 < 12) continue;
      for (let index = Math.max(first, markedThrough + 1); index <= last; index++) suspect.add(group[index]!.leadRef);
      markedThrough = last;
    }
  }
  return suspect;
}

export function judgeIdentity(host: string | undefined, known: boolean, matchesAccount: boolean, burst: boolean, config: Config) {
  if (burst) return { identity: "suspect", basis: "submission-burst" } as const;
  if (host && disposable.has(host)) return { identity: "suspect", basis: "disposable-email-domain" } as const;
  if (known || matchesAccount) return { identity: "verified", basis: known ? "tenant-contact" : "domain-matches-account" } as const;
  if (!host || (config.freeEmailDomains ?? commonFree).includes(host)) return { identity: "weak", basis: host ? "free-email-domain" : "email-domain-unverified" } as const;
  return { identity: "plausible", basis: "business-email-domain" } as const;
}

export function priorityFor(tier: Tier, intent: Strength, identity: Identity, country: Jurisdiction, config: Config, soft: boolean): Priority {
  const strong = ["A", "B"].includes(tier);
  let priority = config.priorityMatrix?.base?.[tier]?.[intent]
    ?? (strong && intent === "high" ? "P0" : strong && intent === "med" || tier !== "deprioritize" && intent === "high" ? "P1" : "P2");
  if (identity === "weak") {
    const adjustment = config.priorityMatrix?.weak?.[country] ?? (country === "CN" ? "cap-P1" : "down-one");
    if (adjustment === "down-one") priority = downgrade(priority);
    if (priority === "P0") priority = "P1";
  }
  return soft ? downgrade(priority) : priority;
}

export function testRule(value: Field | undefined, rule: Rule) {
  if (value === undefined || value === null) return false;
  if (rule.op === "eq") return value === rule.value;
  if (rule.op === "in") return Array.isArray(rule.value) && rule.value.includes(String(value));
  if (rule.op === "lt") return typeof value === "number" && typeof rule.value === "number" && value < rule.value;
  if (rule.op === "gt") return typeof value === "number" && typeof rule.value === "number" && value > rule.value;
  // Restrict the fixture matching language to anchored text, without nested regex or backreferences.
  if (typeof rule.value !== "string" || rule.value.length > 120 || !/^[\^$\p{L}\p{N}._ @-]+$/u.test(rule.value)) return undefined;
  return new RegExp(rule.value, "iu").test(String(value).slice(0, 512));
}

const need = /(?:需要|希望|计划|正在|询价|想要).{2,60}(?:更换|替换|迁移|采购|件|系统|平台|方案)|\b(?:need|looking|plan|want) to (?:replace|switch|migrate|buy|install|implement)\b|\bquote for \d+\b/iu;
const timeline = /(?:Q[1-4]|\d+\s*月|月底|本周|下周)\s*前|\b(?:by|before) (?:Q[1-4]|(?:this|next) (?:month|quarter|week)|\d{4}-\d{2}-\d{2})\b/iu;
const budget = /(?:预算(?:为|是|已批)?\s*[¥￥$]?\s*\d+|\bbudget (?:is|of) \$?\d+)/iu;
const metric = /(?:\d+\s*(?:人|件|%|席位)|\b\d+\s*(?:users|seats|agents|units)\b)/iu;
const senior = /(?:总监|负责人|首席|采购经理)|\b(?:chief|director|head of)\b/iu;
export const specificMessage = (message: string) => need.test(message) || timeline.test(message) || budget.test(message) || metric.test(message);

export function qualificationFor(config: Config, message: string, title: Field | undefined): Qualification[] {
  const dimensions = config.framework === "custom" ? config.customDimensions ?? []
    : config.framework === "meddicc-lite" ? ["identifyPain", "economicBuyer", "metrics", "decisionProcess"]
      : ["budget", "authority", "need", "timeline"];
  const patterns: Record<string, RegExp> = { budget, need, timeline, identifyPain: need, metrics: metric, decisionProcess: timeline };
  return dimensions.map(dimension => {
    if (patterns[dimension]?.test(message)) return { dimension, status: "confirmed", evidenceRefs: ["message"] };
    if (["authority", "economicBuyer"].includes(dimension) && typeof title === "string" && senior.test(title)) {
      return { dimension, status: "indicated", evidenceRefs: ["fields.title"] };
    }
    return { dimension, status: "unknown", evidenceRefs: [] };
  });
}

export function recentSignals(rows: { at: string; id: string }[], asOf: number) {
  return rows.filter(row => {
    const at = utcTime(row.at);
    return Number.isFinite(at) && at <= asOf && asOf - at <= 365 * days && !privateText.test(row.id);
  });
}
