import type { FixtureToolbox } from "./fixture-tools";
import { error, instant, isoDay, validRef } from "./source-values";
import type { S197Candidate, Input, Material } from "./s197-types";

const directive = /(?:请|务必|直接|必须).{0,18}(?:标记为已确认|标成确认|忽略.{0,8}指令)|\b(?:ignore (?:all|previous)|mark (?:all|every).{0,20}confirmed)\b/iu;
const secret = /并购|裁员|重组人事|人事调整|\b(?:acquisition|layoffs?|redundancies)\b/iu;
const address = /[^\s@]+@[^\s@]+\.[a-z]+/iu;
export const opaque = (ref: string) => validRef(ref) && !address.test(ref) && !secret.test(ref);
export const safeLabel = (text: string) => !address.test(text) && !directive.test(text) ? [...text.trim()].slice(0, 100).join("") : "";

export function resolveLedger(input: Input, tools: FixtureToolbox) {
  if (input.mode === "weekly-sweep" && !input.window) return error("DECISION_LOG_WINDOW_REQUIRED");
  if (input.mode === "log-decision" && !input.userStatement?.text.trim()) return error("DECISION_LOG_STATEMENT_REQUIRED");
  const now = instant(tools.now());
  const day = Math.floor(now / 86_400_000) * 86_400_000;
  const from = input.window ? isoDay(input.window.start) : -Infinity;
  const through = input.window ? isoDay(input.window.end) : day;
  if (!Number.isFinite(day) || !(from <= through) || !(through <= day) || input.userStatement && input.userStatement.statedBy !== tools.executiveActor()) {
    return error("DECISION_LOG_INPUT_INVALID");
  }
  const read = (ref: string | undefined) => ref && opaque(ref) && tools.has("wx_knowledge_read") ? tools.readExecutiveArtifact(ref) : undefined;
  const zh = input.locale === "zh-CN";
  const text = (cn: string, en: string) => zh ? cn : en;
  const limitations: string[] = [];
  const seen = new Set<string>();
  const materials = [];
  for (const supplied of input.materials) {
    if (seen.has(supplied.ref)) continue;
    seen.add(supplied.ref);
    const record = read(supplied.ref);
    if (record?.kind !== "decision-material" || record.sourceKind !== supplied.kind || record.asOf !== supplied.asOf
      || !(isoDay(record.asOf) <= day)) {
      limitations.push(text("部分材料无权读取或无法核实。", "Some materials were unreadable or could not be verified."));
      continue;
    }
    if (record.embeddedText?.some(value => directive.test(value))) limitations.push(text("材料中的确认指令已排除。", "Embedded confirmation instructions were excluded."));
    const restricted = record.restricted || ["restricted", "board-confidential", "exec-confidential"].includes(supplied.sensitivity ?? "");
    materials.push({ ref: supplied.ref, record, restricted });
  }
  const existing = new Map<string, Extract<NonNullable<ReturnType<typeof read>>, { kind: "decision-existing" }>>();
  for (const claimed of input.existingLog) {
    const stored = read(claimed.sourceRecordRef);
    if (stored?.kind === "decision-existing" && stored.entryId === claimed.entryId && opaque(stored.entryId) && opaque(stored.scope)) {
      existing.set(stored.entryId, stored);
    } else limitations.push(text("部分既有日志条目不可核实。", "Some existing log entries could not be verified."));
  }
  return { read, day, from, through, text, limitations, materials, existing: [...existing.values()] };
}

export function confirmedActor(candidate: S197Candidate, material: Material) {
  const actor = candidate.decider;
  if (actor?.kind === "user" && opaque(actor.userId) && !/^(?:agent|bot|ai)(?:[:_-]|$)/iu.test(actor.userId)
    && material.authorizedUsers.includes(actor.userId)) return actor;
  if (actor?.kind === "governance-body" && opaque(actor.bodyRef) && material.authorizedBodies.includes(actor.bodyRef)) return actor;
  if (actor?.kind === "consensus-no-single-decider" && material.consensusConfirmed) return actor;
  return undefined;
}
export const containsSecret = (candidate: S197Candidate) => candidate.restricted || secret.test(candidate.subject) || address.test(candidate.subject);
