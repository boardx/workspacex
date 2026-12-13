import { createHash } from "node:crypto";

export type SurveyQuestionKind =
  | "single"
  | "multi"
  | "scale"
  | "open"
  | "dropdown"
  | "image_single"
  | "image_multi"
  | "short"
  | "multiple_text"
  | "number"
  | "date"
  | "time"
  | "datetime"
  | "email"
  | "phone"
  | "address"
  | "cascade"
  | "rating"
  | "nps"
  | "slider"
  | "matrix_single"
  | "matrix_multi"
  | "matrix_scale"
  | "matrix_input"
  | "matrix_dropdown"
  | "ranking"
  | "allocation"
  | "file"
  | "signature"
  | "description"
  | "page_break";

export interface SurveyQuestionSpec {
  id: string;
  type: SurveyQuestionKind;
  title: string;
  required?: boolean;
  options?: string[];
  rows?: string[];
  min?: number;
  max?: number;
  step?: number;
  minSelections?: number;
  maxSelections?: number;
  minLength?: number;
  maxLength?: number;
  targetSum?: number;
  allowedExtensions?: string[];
  maxBytes?: number;
}

export interface SurveyValidationResult {
  valid: boolean;
  code?: string;
  message?: string;
}

export type LogicOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "in"
  | "not_empty";

export interface LogicCondition {
  questionId: string;
  operator: LogicOperator;
  value?: unknown;
}

export interface SurveyLogicRule {
  id: string;
  sourceQuestionId?: string;
  targetQuestionId: string;
  action: "show" | "hide" | "skip_to" | "terminate";
  combinator: "and" | "or";
  conditions: LogicCondition[];
}

export interface SurveyLogicEvaluation {
  visibleQuestionIds: string[];
  terminated: boolean;
  prunedAnswers: Record<string, unknown>;
  errors: string[];
}

export interface SurveyPublicationBatch {
  batchId: string;
  version: number;
  token: string;
  status: "active" | "paused" | "closed";
  snapshot: SurveyQuestionSpec[];
}

export interface SurveyPublicationDiff {
  breaking: boolean;
  requiresNewBatch: boolean;
  breakingReasons: string[];
  nonBreakingChanges: string[];
  previousHash: string;
  nextHash: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9\-\s()]{7,20}$/;

function isEmptyAnswer(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length === 0;
  return false;
}

/** Deterministic answer validator covering all 31 survey question types. */
export function validateSurveyAnswer(
  question: SurveyQuestionSpec,
  answer: unknown,
): SurveyValidationResult {
  if (question.type === "description" || question.type === "page_break") {
    return { valid: true };
  }

  if (isEmptyAnswer(answer)) {
    if (question.required) {
      return { valid: false, code: "REQUIRED", message: `Question "${question.id}" is required.` };
    }
    return { valid: true };
  }

  switch (question.type) {
    case "single":
    case "dropdown":
    case "image_single": {
      if (typeof answer !== "string") {
        return { valid: false, code: "INVALID_TYPE", message: "Expected single string selection." };
      }
      if (question.options && !question.options.includes(answer)) {
        return { valid: false, code: "OPTION_NOT_ALLOWED", message: `Option "${answer}" is not allowed.` };
      }
      return { valid: true };
    }

    case "multi":
    case "image_multi": {
      if (!Array.isArray(answer) || !answer.every((v) => typeof v === "string")) {
        return { valid: false, code: "INVALID_TYPE", message: "Expected string array for multi-choice." };
      }
      const unique = new Set(answer);
      if (unique.size !== answer.length) {
        return { valid: false, code: "DUPLICATE_OPTION", message: "Duplicate options are not allowed." };
      }
      if (question.options && answer.some((v) => !question.options!.includes(v))) {
        return { valid: false, code: "OPTION_NOT_ALLOWED", message: "Selection contains unknown option." };
      }
      if (question.minSelections !== undefined && answer.length < question.minSelections) {
        return { valid: false, code: "TOO_FEW_SELECTIONS", message: `Select at least ${question.minSelections}.` };
      }
      if (question.maxSelections !== undefined && answer.length > question.maxSelections) {
        return { valid: false, code: "TOO_MANY_SELECTIONS", message: `Select at most ${question.maxSelections}.` };
      }
      return { valid: true };
    }

    case "number":
    case "slider":
    case "scale":
    case "rating": {
      const num = typeof answer === "number" ? answer : Number(answer);
      if (!Number.isFinite(num)) {
        return { valid: false, code: "INVALID_NUMBER", message: "Expected finite numeric value." };
      }
      if (question.min !== undefined && num < question.min) {
        return { valid: false, code: "BELOW_MIN", message: `Value must be >= ${question.min}.` };
      }
      if (question.max !== undefined && num > question.max) {
        return { valid: false, code: "ABOVE_MAX", message: `Value must be <= ${question.max}.` };
      }
      if (question.step !== undefined && question.step > 0) {
        const base = question.min ?? 0;
        const remainder = Math.abs((num - base) % question.step);
        if (remainder > 1e-6 && Math.abs(remainder - question.step) > 1e-6) {
          return { valid: false, code: "INVALID_STEP", message: `Value must align with step ${question.step}.` };
        }
      }
      return { valid: true };
    }

    case "nps": {
      const num = typeof answer === "number" ? answer : Number(answer);
      if (!Number.isInteger(num) || num < 0 || num > 10) {
        return { valid: false, code: "INVALID_NPS", message: "NPS must be an integer between 0 and 10." };
      }
      return { valid: true };
    }

    case "email": {
      if (typeof answer !== "string" || !EMAIL_RE.test(answer.trim())) {
        return { valid: false, code: "INVALID_EMAIL", message: "Invalid email format." };
      }
      return { valid: true };
    }

    case "phone": {
      if (typeof answer !== "string" || !PHONE_RE.test(answer.trim())) {
        return { valid: false, code: "INVALID_PHONE", message: "Invalid phone format." };
      }
      return { valid: true };
    }

    case "allocation": {
      if (typeof answer !== "object" || Array.isArray(answer) || answer === null) {
        return { valid: false, code: "INVALID_ALLOCATION", message: "Allocation must be a row-to-number map." };
      }
      const record = answer as Record<string, unknown>;
      const targetSum = question.targetSum ?? 100;
      let sum = 0;
      for (const [, rawVal] of Object.entries(record)) {
        const v = Number(rawVal);
        if (!Number.isFinite(v) || v < 0) {
          return { valid: false, code: "NEGATIVE_ALLOCATION", message: "Allocation values must be non-negative numbers." };
        }
        sum += v;
      }
      if (Math.abs(sum - targetSum) > 1e-6) {
        return { valid: false, code: "ALLOCATION_SUM_MISMATCH", message: `Allocation sum must equal ${targetSum} (got ${sum}).` };
      }
      return { valid: true };
    }

    case "ranking": {
      if (!Array.isArray(answer) || !answer.every((v) => typeof v === "string")) {
        return { valid: false, code: "INVALID_RANKING", message: "Ranking must be an ordered string array." };
      }
      if (new Set(answer).size !== answer.length) {
        return { valid: false, code: "DUPLICATE_RANK", message: "Ranking contains duplicate items." };
      }
      if (question.options && answer.some((item) => !question.options!.includes(item))) {
        return { valid: false, code: "UNKNOWN_RANK_ITEM", message: "Ranking contains unknown option." };
      }
      return { valid: true };
    }

    case "matrix_single":
    case "matrix_scale":
    case "matrix_dropdown": {
      if (typeof answer !== "object" || Array.isArray(answer) || answer === null) {
        return { valid: false, code: "INVALID_MATRIX", message: "Matrix answer must be a row map." };
      }
      const record = answer as Record<string, unknown>;
      const rows = question.rows ?? [];
      if (question.required) {
        for (const row of rows) {
          if (isEmptyAnswer(record[row])) {
            return { valid: false, code: "INCOMPLETE_MATRIX", message: `Missing answer for row "${row}".` };
          }
        }
      }
      if (question.options) {
        for (const [, val] of Object.entries(record)) {
          if (typeof val !== "string" || !question.options.includes(val)) {
            return { valid: false, code: "INVALID_MATRIX_OPTION", message: "Matrix selection outside allowed options." };
          }
        }
      }
      return { valid: true };
    }

    case "file": {
      if (!Array.isArray(answer)) {
        return { valid: false, code: "INVALID_FILE_LIST", message: "File answer must be an array of file metadata." };
      }
      const allowed = question.allowedExtensions?.map((e) => e.toLowerCase());
      for (const item of answer as Array<{ name?: string; sizeBytes?: number }>) {
        if (!item || typeof item.name !== "string" || typeof item.sizeBytes !== "number") {
          return { valid: false, code: "INVALID_FILE_ENTRY", message: "Malformed file metadata." };
        }
        const ext = item.name.split(".").pop()?.toLowerCase() ?? "";
        if (allowed && !allowed.includes(ext)) {
          return { valid: false, code: "DISALLOWED_EXTENSION", message: `Extension ".${ext}" is not allowed.` };
        }
        if (question.maxBytes !== undefined && item.sizeBytes > question.maxBytes) {
          return { valid: false, code: "FILE_TOO_LARGE", message: `File "${item.name}" exceeds max bytes.` };
        }
      }
      return { valid: true };
    }

    default: {
      if (typeof answer === "string") {
        if (question.minLength !== undefined && answer.length < question.minLength) {
          return { valid: false, code: "TOO_SHORT", message: `Minimum length is ${question.minLength}.` };
        }
        if (question.maxLength !== undefined && answer.length > question.maxLength) {
          return { valid: false, code: "TOO_LONG", message: `Maximum length is ${question.maxLength}.` };
        }
      }
      return { valid: true };
    }
  }
}

function evalCondition(condition: LogicCondition, answers: Record<string, unknown>): boolean {
  const actual = answers[condition.questionId];
  switch (condition.operator) {
    case "not_empty":
      return !isEmptyAnswer(actual);
    case "equals":
      return actual === condition.value;
    case "not_equals":
      return actual !== condition.value;
    case "contains":
      if (typeof actual === "string" && typeof condition.value === "string") {
        return actual.includes(condition.value);
      }
      if (Array.isArray(actual)) {
        return actual.includes(condition.value);
      }
      return false;
    case "in":
      return Array.isArray(condition.value) && condition.value.includes(actual);
    case "gt":
      return typeof actual === "number" && typeof condition.value === "number" && actual > condition.value;
    case "gte":
      return typeof actual === "number" && typeof condition.value === "number" && actual >= condition.value;
    case "lt":
      return typeof actual === "number" && typeof condition.value === "number" && actual < condition.value;
    case "lte":
      return typeof actual === "number" && typeof condition.value === "number" && actual <= condition.value;
  }
}

function evalRule(rule: SurveyLogicRule, answers: Record<string, unknown>): boolean {
  if (rule.conditions.length === 0) return false;
  return rule.combinator === "and"
    ? rule.conditions.every((c) => evalCondition(c, answers))
    : rule.conditions.some((c) => evalCondition(c, answers));
}

function detectLogicCycles(rules: SurveyLogicRule[]): string[] {
  const graph = new Map<string, Set<string>>();
  for (const rule of rules) {
    if (rule.action !== "show" && rule.action !== "hide") continue;
    for (const cond of rule.conditions) {
      if (!graph.has(rule.targetQuestionId)) graph.set(rule.targetQuestionId, new Set());
      graph.get(rule.targetQuestionId)!.add(cond.questionId);
    }
  }
  const state = new Map<string, number>(); // 0=unvisited, 1=visiting, 2=visited
  const errors: string[] = [];

  function dfs(node: string): boolean {
    state.set(node, 1);
    for (const dep of graph.get(node) ?? []) {
      const s = state.get(dep) ?? 0;
      if (s === 1) {
        errors.push(`Logic cycle detected involving question "${node}" -> "${dep}".`);
        return true;
      }
      if (s === 0 && dfs(dep)) return true;
    }
    state.set(node, 2);
    return false;
  }

  for (const node of graph.keys()) {
    if ((state.get(node) ?? 0) === 0) dfs(node);
  }
  return errors;
}

/** Evaluates display visibility, forward skip_to jumps, termination, cycle checks, and stale-answer pruning. */
export function evaluateSurveyLogic(
  questions: SurveyQuestionSpec[],
  rules: SurveyLogicRule[],
  answers: Record<string, unknown>,
): SurveyLogicEvaluation {
  const errors = detectLogicCycles(rules);
  const indexById = new Map(questions.map((q, idx) => [q.id, idx]));

  for (const rule of rules) {
    if (rule.action === "skip_to" && rule.sourceQuestionId) {
      const srcIdx = indexById.get(rule.sourceQuestionId);
      const tgtIdx = indexById.get(rule.targetQuestionId);
      if (srcIdx !== undefined && tgtIdx !== undefined && tgtIdx <= srcIdx) {
        errors.push(`Invalid backward skip_to jump from "${rule.sourceQuestionId}" to "${rule.targetQuestionId}".`);
      }
    }
  }

  const showRulesByTarget = new Map<string, SurveyLogicRule[]>();
  const hideRulesByTarget = new Map<string, SurveyLogicRule[]>();
  for (const rule of rules) {
    if (rule.action === "show") {
      showRulesByTarget.set(rule.targetQuestionId, [...(showRulesByTarget.get(rule.targetQuestionId) ?? []), rule]);
    } else if (rule.action === "hide") {
      hideRulesByTarget.set(rule.targetQuestionId, [...(hideRulesByTarget.get(rule.targetQuestionId) ?? []), rule]);
    }
  }

  const visibleQuestionIds: string[] = [];
  let terminated = false;
  let i = 0;

  while (i < questions.length) {
    const q = questions[i]!;
    const showRules = showRulesByTarget.get(q.id);
    const hideRules = hideRulesByTarget.get(q.id);

    let visible = true;
    if (showRules && showRules.length > 0) {
      visible = showRules.some((r) => evalRule(r, answers));
    }
    if (visible && hideRules && hideRules.length > 0) {
      if (hideRules.some((r) => evalRule(r, answers))) {
        visible = false;
      }
    }

    if (visible) {
      visibleQuestionIds.push(q.id);
      const termRule = rules.find((r) => r.action === "terminate" && r.sourceQuestionId === q.id && evalRule(r, answers));
      if (termRule) {
        terminated = true;
        break;
      }
      const skipRule = rules.find((r) => r.action === "skip_to" && r.sourceQuestionId === q.id && evalRule(r, answers));
      if (skipRule) {
        const targetIdx = indexById.get(skipRule.targetQuestionId);
        if (targetIdx !== undefined && targetIdx > i) {
          i = targetIdx;
          continue;
        }
      }
    }
    i += 1;
  }

  const visibleSet = new Set(visibleQuestionIds);
  const prunedAnswers: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (visibleSet.has(k)) {
      prunedAnswers[k] = v;
    }
  }

  return { visibleQuestionIds, terminated, prunedAnswers, errors };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Single-pass XSS-safe dynamic answer & hidden-field piping interpolation. */
export function interpolateSurveyPiping(
  template: string,
  answers: Record<string, unknown>,
  options?: { hiddenFields?: Record<string, string>; maxPipedLength?: number },
): string {
  const maxLen = options?.maxPipedLength ?? 120;
  const hidden = options?.hiddenFields ?? {};

  return template.replace(/\{\{\s*([^}|]+?)(?:\s*\|\s*default:([^}]*))?\s*\}\}/g, (_match, rawKey: string, rawFallback?: string) => {
    const key = rawKey.trim();
    const fallback = rawFallback?.trim() ?? "";

    let rawValue: unknown;
    if (key.startsWith("hidden.")) {
      rawValue = hidden[key.slice("hidden.".length)];
    } else {
      rawValue = answers[key];
    }

    let formatted: string;
    if (rawValue === undefined || rawValue === null || (typeof rawValue === "string" && rawValue.trim() === "")) {
      formatted = fallback;
    } else if (Array.isArray(rawValue)) {
      formatted = rawValue.map(String).join(", ");
    } else {
      formatted = String(rawValue);
    }

    const escaped = escapeHtml(formatted);
    if (escaped.length > maxLen) {
      return `${escaped.slice(0, maxLen)}…`;
    }
    return escaped;
  });
}

function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic seeded Fisher-Yates randomization with anchorFirst and anchorLast support. */
export function randomizeSurveyOrder<T>(
  items: readonly T[],
  options: { seed: string; enabled?: boolean; anchorFirst?: readonly T[]; anchorLast?: readonly T[] },
): { items: T[]; orderToken: string } {
  const copy = [...items];
  const orderToken = `ord_${fnv1aHash(`${options.seed}:${items.length}`).toString(16).padStart(8, "0")}`;
  if (options.enabled === false || copy.length <= 1) {
    return { items: copy, orderToken };
  }

  const firstSet = new Set(options.anchorFirst ?? []);
  const lastSet = new Set(options.anchorLast ?? []);
  const first: T[] = [];
  const middle: T[] = [];
  const last: T[] = [];

  for (const item of copy) {
    if (firstSet.has(item)) first.push(item);
    else if (lastSet.has(item)) last.push(item);
    else middle.push(item);
  }

  const rand = mulberry32(fnv1aHash(options.seed));
  for (let i = middle.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [middle[i], middle[j]] = [middle[j]!, middle[i]!];
  }

  return { items: [...first, ...middle, ...last], orderToken };
}

function hashSnapshot(questions: SurveyQuestionSpec[]): string {
  return createHash("sha256").update(JSON.stringify(questions)).digest("hex").slice(0, 16);
}

/** Compares two survey question snapshots to detect breaking changes requiring a new immutable collection batch. */
export function diffSurveyPublication(
  previous: SurveyQuestionSpec[],
  next: SurveyQuestionSpec[],
): SurveyPublicationDiff {
  const prevMap = new Map(previous.map((q) => [q.id, q]));
  const nextMap = new Map(next.map((q) => [q.id, q]));
  const breakingReasons: string[] = [];
  const nonBreakingChanges: string[] = [];

  for (const [id, prevQ] of prevMap) {
    const nextQ = nextMap.get(id);
    if (!nextQ) {
      breakingReasons.push(`Question "${id}" was removed.`);
      continue;
    }
    if (prevQ.type !== nextQ.type) {
      breakingReasons.push(`Question "${id}" changed type from "${prevQ.type}" to "${nextQ.type}".`);
    }
    if (prevQ.options) {
      const nextOpts = new Set(nextQ.options ?? []);
      for (const opt of prevQ.options) {
        if (!nextOpts.has(opt)) {
          breakingReasons.push(`Question "${id}" removed published option "${opt}".`);
        }
      }
      for (const opt of nextQ.options ?? []) {
        if (!prevQ.options.includes(opt)) {
          nonBreakingChanges.push(`Question "${id}" added option "${opt}".`);
        }
      }
    }
    if (prevQ.title !== nextQ.title) {
      nonBreakingChanges.push(`Question "${id}" updated wording.`);
    }
  }

  for (const [id, nextQ] of nextMap) {
    if (!prevMap.has(id)) {
      if (nextQ.required) {
        breakingReasons.push(`Added newly required question "${id}".`);
      } else {
        nonBreakingChanges.push(`Added optional question "${id}".`);
      }
    }
  }

  const breaking = breakingReasons.length > 0;
  return {
    breaking,
    requiresNewBatch: breaking,
    breakingReasons,
    nonBreakingChanges,
    previousHash: hashSnapshot(previous),
    nextHash: hashSnapshot(next),
  };
}

/** Resolves a public survey link token to its exact immutable batch without conflating closed tokens with not_found. */
export function resolveCollectionBatchByToken(
  batches: readonly SurveyPublicationBatch[],
  token: string,
): { status: "active" | "paused" | "closed" | "not_found"; batch?: SurveyPublicationBatch } {
  const found = batches.find((b) => b.token === token);
  if (!found) {
    return { status: "not_found" };
  }
  return { status: found.status, batch: found };
}
