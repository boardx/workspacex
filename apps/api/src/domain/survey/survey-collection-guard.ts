import { createHmac, timingSafeEqual } from "node:crypto";

export interface QuotaRule {
  id: string;
  label: string;
  match: Record<string, string>;
  limit: number;
  current: number;
  reserved: number;
}

export interface QuotaEvaluation {
  allowed: boolean;
  blockedByQuotaId?: string;
  matchedQuotaIds: string[];
  remainingByQuota: Record<string, number>;
  statusByQuota: Record<string, "open" | "near_limit" | "full">;
  warnings: Array<{ quotaId: string; utilizationPct: number }>;
}

export interface ResponseQualityInput {
  questionCount: number;
  durationSeconds: number;
  scaleAnswers: number[];
  openTexts: string[];
  duplicateFingerprintCount: number;
  honeypotValue?: string;
}

export type QualityFlag =
  | "speeder"
  | "straight_liner"
  | "honeypot_triggered"
  | "duplicate_fingerprint"
  | "gibberish_text"
  | "invalid_timing";

export interface ResponseQualityScore {
  score: number;
  flags: QualityFlag[];
  recommendedAnalysis: "included" | "excluded";
}

export interface ResumeTokenPayload {
  surveyId: string;
  batchId: string;
  sessionId: string;
  progressPercent: number;
  expMs: number;
}

export interface SurveyAccessPolicy {
  opensAt?: string;
  closesAt?: string;
  manuallyClosed?: boolean;
  requirePassword: boolean;
  expectedPassword?: string;
  allowedEmailDomains?: string[];
  inviteCodes?: string[];
  redeemedInviteCodes?: string[];
  anonymousMode: boolean;
  requireGdprConsent: boolean;
}

export interface RespondentMeta {
  ip?: string;
  userId?: string;
  email?: string;
  locale?: string;
}

export interface AccessEvaluation {
  allowed: boolean;
  reason?:
    | "closed"
    | "not_started"
    | "expired"
    | "consent_required"
    | "invalid_password"
    | "domain_not_allowed"
    | "invalid_invite_code"
    | "invite_code_used";
  sanitizedMeta: RespondentMeta;
}

function matchesSegment(match: Record<string, string>, answers: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(match)) {
    const actual = answers[key];
    if (Array.isArray(actual)) {
      if (!actual.includes(expected)) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  return true;
}

/** Evaluates multi-dimensional quotas including reserved slots and 90% utilization warnings. */
export function evaluateSurveyQuotas(
  quotas: readonly QuotaRule[],
  answers: Record<string, unknown>,
): QuotaEvaluation {
  const matchedQuotaIds: string[] = [];
  const remainingByQuota: Record<string, number> = {};
  const statusByQuota: Record<string, "open" | "near_limit" | "full"> = {};
  const warnings: Array<{ quotaId: string; utilizationPct: number }> = [];
  let blockedByQuotaId: string | undefined;

  for (const q of quotas) {
    const used = q.current + q.reserved;
    const remaining = Math.max(0, q.limit - used);
    remainingByQuota[q.id] = remaining;
    const utilizationPct = q.limit <= 0 ? 100 : Math.min(100, Math.round((used / q.limit) * 100));

    if (q.limit <= 0 || used >= q.limit) {
      statusByQuota[q.id] = "full";
    } else if (utilizationPct >= 90) {
      statusByQuota[q.id] = "near_limit";
    } else {
      statusByQuota[q.id] = "open";
    }

    if (!matchesSegment(q.match, answers)) continue;
    matchedQuotaIds.push(q.id);

    if (statusByQuota[q.id] === "full" && !blockedByQuotaId) {
      blockedByQuotaId = q.id;
    } else if (utilizationPct >= 90) {
      warnings.push({ quotaId: q.id, utilizationPct });
    }
  }

  return {
    allowed: !blockedByQuotaId,
    blockedByQuotaId,
    matchedQuotaIds,
    remainingByQuota,
    statusByQuota,
    warnings,
  };
}

function isGibberishText(text: string): boolean {
  const cleaned = text.trim().toLowerCase();
  if (cleaned.length < 8) return false;
  // Single character repeated excessively (e.g., "aaaaaaaa")
  if (/^(.)\1{7,}$/.test(cleaned)) return true;
  // Low unique character ratio for long ASCII-only strings (e.g., "asdfasdfasdf")
  const asciiOnly = /^[a-z0-9\s]+$/.test(cleaned);
  if (asciiOnly && cleaned.length >= 12) {
    const uniqueChars = new Set(cleaned.replace(/\s+/g, "")).size;
    if (uniqueChars <= 4) return true;
  }
  return false;
}

/** Scores response quality (0..100) and recommends automatic exclusion for fraudulent/bot entries. */
export function scoreResponseQuality(input: ResponseQualityInput): ResponseQualityScore {
  let score = 100;
  const flags: QualityFlag[] = [];

  if (input.honeypotValue && input.honeypotValue.trim().length > 0) {
    flags.push("honeypot_triggered");
    score -= 90;
  }

  if (!Number.isFinite(input.durationSeconds) || input.durationSeconds < 0) {
    flags.push("invalid_timing");
    score -= 40;
  } else {
    const minReasonableSeconds = Math.max(3, input.questionCount * 1.5);
    if (input.questionCount > 0 && input.durationSeconds < minReasonableSeconds) {
      flags.push("speeder");
      score -= 35;
    }
  }

  if (input.scaleAnswers.length >= 5) {
    const uniqueValues = new Set(input.scaleAnswers);
    if (uniqueValues.size === 1) {
      flags.push("straight_liner");
      score -= 30;
    }
  }

  if (input.duplicateFingerprintCount > 0) {
    flags.push("duplicate_fingerprint");
    score -= Math.min(45, 25 + input.duplicateFingerprintCount * 10);
  }

  if (input.openTexts.some(isGibberishText)) {
    flags.push("gibberish_text");
    score -= 25;
  }

  const clamped = Math.max(0, Math.min(100, score));
  const recommendedAnalysis: "included" | "excluded" =
    flags.includes("honeypot_triggered") || clamped < 50 ? "excluded" : "included";

  return { score: clamped, flags, recommendedAnalysis };
}

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function fromBase64Url(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

function hmacBase64Url(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

/** Creates an HMAC-SHA256 signed URL-safe resume token scoped to a survey & collection batch. */
export function createResumeToken(
  params: {
    surveyId: string;
    batchId: string;
    sessionId: string;
    progressPercent?: number;
    ttlSeconds: number;
    nowMs?: number;
  },
  secret: string,
): string {
  const now = params.nowMs ?? Date.now();
  const payload: ResumeTokenPayload = {
    surveyId: params.surveyId,
    batchId: params.batchId,
    sessionId: params.sessionId,
    progressPercent: Math.max(0, Math.min(100, Math.round(params.progressPercent ?? 0))),
    expMs: now + params.ttlSeconds * 1000,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = hmacBase64Url(encoded, secret);
  return `${encoded}.${sig}`;
}

/** Verifies resume token signature, TTL expiration, survey scope, and batch freshness. */
export function verifyResumeToken(
  token: string,
  expected: { expectedSurveyId: string; expectedBatchId: string; nowMs?: number },
  secret: string,
): {
  valid: boolean;
  reason?: "malformed" | "invalid_signature" | "expired" | "survey_mismatch" | "stale_batch";
  payload?: ResumeTokenPayload;
} {
  if (!token || !token.includes(".")) {
    return { valid: false, reason: "malformed" };
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "malformed" };
  }
  const [encoded, providedSig] = parts;
  const expectedSig = hmacBase64Url(encoded, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: "invalid_signature" };
  }

  let payload: ResumeTokenPayload;
  try {
    payload = JSON.parse(fromBase64Url(encoded)) as ResumeTokenPayload;
  } catch {
    return { valid: false, reason: "malformed" };
  }

  const now = expected.nowMs ?? Date.now();
  if (now > payload.expMs) {
    return { valid: false, reason: "expired" };
  }
  if (payload.surveyId !== expected.expectedSurveyId) {
    return { valid: false, reason: "survey_mismatch" };
  }
  if (payload.batchId !== expected.expectedBatchId) {
    return { valid: false, reason: "stale_batch" };
  }

  return { valid: true, payload };
}

/** Evaluates collection window, password/invite/domain gates, GDPR consent, and anonymous metadata stripping. */
export function evaluateAccessAndPrivacy(
  policy: SurveyAccessPolicy,
  ctx: {
    nowIso: string;
    gdprAccepted?: boolean;
    providedPassword?: string;
    inviteCode?: string;
    respondentMeta?: RespondentMeta;
  },
): AccessEvaluation {
  const rawMeta: RespondentMeta = { ...(ctx.respondentMeta ?? {}) };
  const sanitizedMeta: RespondentMeta = policy.anonymousMode
    ? { locale: rawMeta.locale }
    : rawMeta;

  if (policy.manuallyClosed) {
    return { allowed: false, reason: "closed", sanitizedMeta };
  }

  const nowMs = Date.parse(ctx.nowIso);
  if (policy.opensAt && nowMs < Date.parse(policy.opensAt)) {
    return { allowed: false, reason: "not_started", sanitizedMeta };
  }
  if (policy.closesAt && nowMs > Date.parse(policy.closesAt)) {
    return { allowed: false, reason: "expired", sanitizedMeta };
  }

  if (policy.requireGdprConsent && !ctx.gdprAccepted) {
    return { allowed: false, reason: "consent_required", sanitizedMeta };
  }

  if (policy.requirePassword && ctx.providedPassword !== policy.expectedPassword) {
    return { allowed: false, reason: "invalid_password", sanitizedMeta };
  }

  if (policy.allowedEmailDomains && policy.allowedEmailDomains.length > 0) {
    const email = rawMeta.email?.trim().toLowerCase() ?? "";
    const domain = email.includes("@") ? email.split("@").pop()! : "";
    const allowedSet = new Set(policy.allowedEmailDomains.map((d) => d.toLowerCase()));
    if (!domain || !allowedSet.has(domain)) {
      return { allowed: false, reason: "domain_not_allowed", sanitizedMeta };
    }
  }

  if (policy.inviteCodes && policy.inviteCodes.length > 0) {
    const code = ctx.inviteCode?.trim() ?? "";
    if (!code || !policy.inviteCodes.includes(code)) {
      return { allowed: false, reason: "invalid_invite_code", sanitizedMeta };
    }
    if (policy.redeemedInviteCodes?.includes(code)) {
      return { allowed: false, reason: "invite_code_used", sanitizedMeta };
    }
  }

  return { allowed: true, sanitizedMeta };
}

/** Builds validated public/embed survey distribution URLs with UTM & hidden-field parameters. */
export function buildDistributionLink(
  baseUrl: string,
  token: string,
  options?: {
    utmSource?: string;
    utmCampaign?: string;
    embed?: boolean;
    mode?: "classic" | "conversational";
    hiddenFields?: Record<string, string>;
  },
): { url: string; embedHtml: string } {
  const parsed = new URL(baseUrl);
  const isLocalhost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhost)) {
    throw new Error(`Unsafe distribution base URL protocol: ${parsed.protocol}`);
  }

  const normalizedOrigin = parsed.origin;
  const target = new URL(`/surveys/${encodeURIComponent(token)}`, normalizedOrigin);

  if (options?.utmSource) target.searchParams.set("utm_source", options.utmSource);
  if (options?.utmCampaign) target.searchParams.set("utm_campaign", options.utmCampaign);
  if (options?.embed) target.searchParams.set("embed", "1");
  if (options?.mode) target.searchParams.set("mode", options.mode);
  if (options?.hiddenFields) {
    for (const [k, v] of Object.entries(options.hiddenFields)) {
      target.searchParams.set(`hf_${k}`, v);
    }
  }

  const finalUrl = target.toString();
  const embedHtml = `<iframe src="${finalUrl}" title="WorkspaceX Survey" width="100%" height="640" frameborder="0" sandbox="allow-scripts allow-forms allow-same-origin"></iframe>`;
  return { url: finalUrl, embedHtml };
}

/** Signs a survey webhook event payload with HMAC-SHA256 (`v1=<hex>`) and replay timestamp. */
export function signSurveyWebhookPayload(
  payload: Record<string, unknown>,
  secret: string,
  timestampSeconds = Math.floor(Date.now() / 1000),
): { deliveryId: string; timestamp: number; body: string; signature: string } {
  const body = JSON.stringify(payload);
  const mac = createHmac("sha256", secret).update(`${timestampSeconds}.${body}`).digest("hex");
  const deliveryId = `dlv_${mac.slice(0, 16)}`;
  return {
    deliveryId,
    timestamp: timestampSeconds,
    body,
    signature: `v1=${mac}`,
  };
}

/** Verifies HMAC-SHA256 webhook signature and optional replay skew window. */
export function verifySurveyWebhookSignature(
  body: string,
  signature: string,
  secret: string,
  timestampSeconds: number,
  options?: { nowSeconds?: number; maxSkewSeconds?: number },
): boolean {
  if (!signature.startsWith("v1=")) return false;
  if (options?.nowSeconds !== undefined && options?.maxSkewSeconds !== undefined) {
    if (Math.abs(options.nowSeconds - timestampSeconds) > options.maxSkewSeconds) {
      return false;
    }
  }
  const expected = `v1=${createHmac("sha256", secret).update(`${timestampSeconds}.${body}`).digest("hex")}`;
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
