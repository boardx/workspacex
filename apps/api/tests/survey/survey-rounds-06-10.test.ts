import { describe, expect, it } from "vitest";
import {
  evaluateSurveyQuotas,
  scoreResponseQuality,
  createResumeToken,
  verifyResumeToken,
  evaluateAccessAndPrivacy,
  buildDistributionLink,
  signSurveyWebhookPayload,
  verifySurveyWebhookSignature,
  type QuotaRule,
  type SurveyAccessPolicy,
} from "../../src/domain/survey/survey-collection-guard";

describe("Round 6 (11 issues): Multi-Dimensional Quota Management & Reservation", () => {
  const quotas: QuotaRule[] = [
    { id: "overall", label: "Total", match: {}, limit: 100, current: 92, reserved: 2 },
    { id: "cn-admin", label: "CN Admin", match: { region: "CN", role: "Admin" }, limit: 10, current: 10, reserved: 0 },
    { id: "us-member", label: "US Member", match: { region: "US", role: "Member" }, limit: 20, current: 5, reserved: 0 },
  ];

  it("R06-01: allows respondent matching open overall and segment quotas", () => {
    const res = evaluateSurveyQuotas(quotas, { region: "US", role: "Member" });
    expect(res.allowed).toBe(true);
    expect(res.matchedQuotaIds).toContain("us-member");
  });

  it("R06-02: blocks respondent when matched cross-segment quota is full (10/10)", () => {
    const res = evaluateSurveyQuotas(quotas, { region: "CN", role: "Admin" });
    expect(res.allowed).toBe(false);
    expect(res.blockedByQuotaId).toBe("cn-admin");
  });

  it("R06-03: emits softWarning when utilization reaches >= 90%", () => {
    const res = evaluateSurveyQuotas(quotas, { region: "US", role: "Member" });
    expect(res.warnings.some((w) => w.quotaId === "overall" && w.utilizationPct >= 90)).toBe(true);
  });

  it("R06-04: counts reserved slots toward effective capacity to prevent oversubscription", () => {
    const tight: QuotaRule[] = [{ id: "q1", label: "Tight", match: {}, limit: 10, current: 8, reserved: 2 }];
    const res = evaluateSurveyQuotas(tight, {});
    expect(res.allowed).toBe(false);
    expect(res.blockedByQuotaId).toBe("q1");
  });

  it("R06-05: supports zero-limit quota as immediate hard-close", () => {
    const closed: QuotaRule[] = [{ id: "closed", label: "Closed", match: {}, limit: 0, current: 0, reserved: 0 }];
    expect(evaluateSurveyQuotas(closed, {}).allowed).toBe(false);
  });

  it("R06-06: ignores non-matching segment quotas when checking eligibility", () => {
    const res = evaluateSurveyQuotas(quotas, { region: "EU", role: "Guest" });
    expect(res.allowed).toBe(true);
    expect(res.matchedQuotaIds).toEqual(["overall"]);
  });

  it("R06-07: computes accurate remaining capacity for each matched quota", () => {
    const res = evaluateSurveyQuotas(quotas, { region: "US", role: "Member" });
    expect(res.remainingByQuota["overall"]).toBe(6);
    expect(res.remainingByQuota["us-member"]).toBe(15);
  });

  it("R06-08: allows unlimited submission when quota list is empty", () => {
    const res = evaluateSurveyQuotas([], { region: "CN" });
    expect(res.allowed).toBe(true);
  });

  it("R06-09: handles multi-choice array answer in segment matching", () => {
    const multiQuota: QuotaRule[] = [{ id: "slack-users", label: "Slack", match: { tools: "Slack" }, limit: 1, current: 1, reserved: 0 }];
    expect(evaluateSurveyQuotas(multiQuota, { tools: ["Email", "Slack"] }).allowed).toBe(false);
  });

  it("R06-10: returns deterministic quota status summary (open / near_limit / full)", () => {
    const res = evaluateSurveyQuotas(quotas, { region: "US", role: "Member" });
    expect(res.statusByQuota["overall"]).toBe("near_limit");
    expect(res.statusByQuota["cn-admin"]).toBe("full");
    expect(res.statusByQuota["us-member"]).toBe("open");
  });

  it("R06-11: clamps negative remaining capacity to 0 when overfilled", () => {
    const over: QuotaRule[] = [{ id: "over", label: "Over", match: {}, limit: 5, current: 7, reserved: 0 }];
    const res = evaluateSurveyQuotas(over, {});
    expect(res.allowed).toBe(false);
    expect(res.remainingByQuota["over"]).toBe(0);
  });
});

describe("Round 7 (11 issues): Anti-Fraud & Response Quality Scoring", () => {
  it("R07-01: scores a thoughtful normal response near 100 with analysis='included'", () => {
    const res = scoreResponseQuality({
      questionCount: 10,
      durationSeconds: 120,
      scaleAnswers: [4, 5, 3, 5, 4, 2],
      openTexts: ["The onboarding workflow is clear and the chart exports save our team hours."],
      duplicateFingerprintCount: 0,
      honeypotValue: "",
    });
    expect(res.score).toBeGreaterThanOrEqual(90);
    expect(res.recommendedAnalysis).toBe("included");
    expect(res.flags).toHaveLength(0);
  });

  it("R07-02: flags speeder when duration is below 1.5s per question floor", () => {
    const res = scoreResponseQuality({
      questionCount: 10,
      durationSeconds: 6,
      scaleAnswers: [3, 4, 5],
      openTexts: [],
      duplicateFingerprintCount: 0,
    });
    expect(res.flags).toContain("speeder");
    expect(res.score).toBeLessThan(80);
  });

  it("R07-03: flags straight_liner when >= 5 scale/matrix answers are identical", () => {
    const res = scoreResponseQuality({
      questionCount: 8,
      durationSeconds: 60,
      scaleAnswers: [5, 5, 5, 5, 5, 5],
      openTexts: [],
      duplicateFingerprintCount: 0,
    });
    expect(res.flags).toContain("straight_liner");
  });

  it("R07-04: does NOT flag straight_liner when fewer than 5 scale answers exist", () => {
    const res = scoreResponseQuality({
      questionCount: 4,
      durationSeconds: 40,
      scaleAnswers: [5, 5, 5],
      openTexts: [],
      duplicateFingerprintCount: 0,
    });
    expect(res.flags).not.toContain("straight_liner");
  });

  it("R07-05: immediately flags honeypot_triggered and excludes bot submission", () => {
    const res = scoreResponseQuality({
      questionCount: 5,
      durationSeconds: 50,
      scaleAnswers: [1, 2, 3],
      openTexts: ["hello world"],
      duplicateFingerprintCount: 0,
      honeypotValue: "bot-filled-me",
    });
    expect(res.flags).toContain("honeypot_triggered");
    expect(res.recommendedAnalysis).toBe("excluded");
    expect(res.score).toBeLessThanOrEqual(20);
  });

  it("R07-06: flags duplicate_fingerprint when same device submits repeatedly", () => {
    const res = scoreResponseQuality({
      questionCount: 5,
      durationSeconds: 50,
      scaleAnswers: [1, 3, 5],
      openTexts: [],
      duplicateFingerprintCount: 2,
    });
    expect(res.flags).toContain("duplicate_fingerprint");
  });

  it("R07-07: flags gibberish_text for keyboard-mash or single-char repeated strings", () => {
    const res = scoreResponseQuality({
      questionCount: 5,
      durationSeconds: 50,
      scaleAnswers: [1, 3, 5],
      openTexts: ["aaaaaaaaaaaaaaaaaaaa", "asdfasdfasdfasdf"],
      duplicateFingerprintCount: 0,
    });
    expect(res.flags).toContain("gibberish_text");
  });

  it("R07-08: accepts valid CJK open text without false gibberish flag", () => {
    const res = scoreResponseQuality({
      questionCount: 5,
      durationSeconds: 50,
      scaleAnswers: [4, 5, 3],
      openTexts: ["界面设计很清晰，希望能增加交叉表导出功能。"],
      duplicateFingerprintCount: 0,
    });
    expect(res.flags).not.toContain("gibberish_text");
  });

  it("R07-09: recommends excluded when combined fraud flags drop score below 50", () => {
    const res = scoreResponseQuality({
      questionCount: 10,
      durationSeconds: 5,
      scaleAnswers: [3, 3, 3, 3, 3],
      openTexts: ["zzzzzzzzzzzz"],
      duplicateFingerprintCount: 1,
    });
    expect(res.score).toBeLessThan(50);
    expect(res.recommendedAnalysis).toBe("excluded");
  });

  it("R07-10: clamps quality score strictly within 0..100", () => {
    const res = scoreResponseQuality({
      questionCount: 20,
      durationSeconds: 1,
      scaleAnswers: [1, 1, 1, 1, 1, 1],
      openTexts: ["aaaaaaaaaaa"],
      duplicateFingerprintCount: 5,
      honeypotValue: "spam",
    });
    expect(res.score).toBeGreaterThanOrEqual(0);
    expect(res.score).toBeLessThanOrEqual(100);
  });

  it("R07-11: flags negative or NaN duration as invalid_timing", () => {
    const res = scoreResponseQuality({
      questionCount: 5,
      durationSeconds: -10,
      scaleAnswers: [],
      openTexts: [],
      duplicateFingerprintCount: 0,
    });
    expect(res.flags).toContain("invalid_timing");
  });
});

describe("Round 8 (11 issues): Partial Save, Resume Token & Idempotent Submission", () => {
  const secret = "survey-resume-hmac-secret-test";

  it("R08-01: generates a signed resume token and verifies it cleanly", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", ttlSeconds: 3600, nowMs: now }, secret);
    const verified = verifyResumeToken(token, { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: now + 1000 }, secret);
    expect(verified.valid).toBe(true);
    expect(verified.payload?.sessionId).toBe("sess1");
  });

  it("R08-02: rejects tampered resume token signature", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", ttlSeconds: 3600, nowMs: now }, secret);
    const tampered = `${token.slice(0, -4)}dead`;
    const verified = verifyResumeToken(tampered, { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: now + 1000 }, secret);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe("invalid_signature");
  });

  it("R08-03: rejects expired resume token past TTL", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", ttlSeconds: 60, nowMs: now }, secret);
    const verified = verifyResumeToken(token, { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: now + 120_000 }, secret);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe("expired");
  });

  it("R08-04: rejects resume token when survey has been republished to a new batch (stale_batch)", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", ttlSeconds: 3600, nowMs: now }, secret);
    const verified = verifyResumeToken(token, { expectedSurveyId: "s1", expectedBatchId: "b2", nowMs: now + 1000 }, secret);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe("stale_batch");
  });

  it("R08-05: rejects resume token scoped to a different surveyId", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", ttlSeconds: 3600, nowMs: now }, secret);
    const verified = verifyResumeToken(token, { expectedSurveyId: "s2", expectedBatchId: "b1", nowMs: now + 1000 }, secret);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe("survey_mismatch");
  });

  it("R08-06: rejects malformed non-segmented token string", () => {
    const verified = verifyResumeToken("not-a-valid-token", { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: Date.now() }, secret);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe("malformed");
  });

  it("R08-07: rejects verification with wrong HMAC secret", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", ttlSeconds: 3600, nowMs: now }, secret);
    const verified = verifyResumeToken(token, { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: now + 1000 }, "wrong-secret");
    expect(verified.valid).toBe(false);
    expect(verified.reason).toBe("invalid_signature");
  });

  it("R08-08: encodes progressPercent inside resume token payload", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", progressPercent: 60, ttlSeconds: 3600, nowMs: now }, secret);
    const verified = verifyResumeToken(token, { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: now + 500 }, secret);
    expect(verified.payload?.progressPercent).toBe(60);
  });

  it("R08-09: clamps progressPercent to 0..100", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", progressPercent: 140, ttlSeconds: 3600, nowMs: now }, secret);
    const verified = verifyResumeToken(token, { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: now + 500 }, secret);
    expect(verified.payload?.progressPercent).toBe(100);
  });

  it("R08-10: produces URL-safe base64url token without + / = characters", () => {
    const token = createResumeToken({ surveyId: "s1", batchId: "b1", sessionId: "sess1", ttlSeconds: 3600, nowMs: 1000 }, secret);
    expect(token).not.toMatch(/[+/=]/);
  });

  it("R08-11: rejects empty token string cleanly", () => {
    const verified = verifyResumeToken("", { expectedSurveyId: "s1", expectedBatchId: "b1", nowMs: 1000 }, secret);
    expect(verified.valid).toBe(false);
  });
});

describe("Round 9 (11 issues): Access Control, Collection Window, Anonymity & GDPR Consent", () => {
  const basePolicy: SurveyAccessPolicy = {
    opensAt: "2026-12-01T00:00:00Z",
    closesAt: "2026-12-31T23:59:59Z",
    requirePassword: false,
    anonymousMode: false,
    requireGdprConsent: true,
  };

  it("R09-01: allows active window with GDPR consent accepted", () => {
    const res = evaluateAccessAndPrivacy(basePolicy, {
      nowIso: "2026-12-14T12:00:00Z",
      gdprAccepted: true,
      respondentMeta: { ip: "1.2.3.4", userId: "u1", email: "a@b.com" },
    });
    expect(res.allowed).toBe(true);
    expect(res.sanitizedMeta.userId).toBe("u1");
  });

  it("R09-02: blocks before opensAt with status='not_started'", () => {
    const res = evaluateAccessAndPrivacy(basePolicy, { nowIso: "2026-11-20T00:00:00Z", gdprAccepted: true });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("not_started");
  });

  it("R09-03: blocks after closesAt with status='expired'", () => {
    const res = evaluateAccessAndPrivacy(basePolicy, { nowIso: "2027-01-02T00:00:00Z", gdprAccepted: true });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("expired");
  });

  it("R09-04: blocks when GDPR consent is required but not accepted", () => {
    const res = evaluateAccessAndPrivacy(basePolicy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: false });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("consent_required");
  });

  it("R09-05: enforces password gate when requirePassword=true", () => {
    const policy: SurveyAccessPolicy = { ...basePolicy, requirePassword: true, expectedPassword: "secret-2026" };
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true, providedPassword: "wrong" }).reason).toBe("invalid_password");
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true, providedPassword: "secret-2026" }).allowed).toBe(true);
  });

  it("R09-06: enforces email domain allowlist (case-insensitive)", () => {
    const policy: SurveyAccessPolicy = { ...basePolicy, allowedEmailDomains: ["boardx.us", "workspacex.ai"] };
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true, respondentMeta: { email: "dev@BOARDX.US" } }).allowed).toBe(true);
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true, respondentMeta: { email: "ext@gmail.com" } }).reason).toBe("domain_not_allowed");
  });

  it("R09-07: strips IP, userId, and email completely in anonymousMode=true", () => {
    const policy: SurveyAccessPolicy = { ...basePolicy, anonymousMode: true };
    const res = evaluateAccessAndPrivacy(policy, {
      nowIso: "2026-12-14T12:00:00Z",
      gdprAccepted: true,
      respondentMeta: { ip: "192.168.1.5", userId: "u-99", email: "alice@boardx.us", locale: "zh-CN" },
    });
    expect(res.allowed).toBe(true);
    expect(res.sanitizedMeta.ip).toBeUndefined();
    expect(res.sanitizedMeta.userId).toBeUndefined();
    expect(res.sanitizedMeta.email).toBeUndefined();
    expect(res.sanitizedMeta.locale).toBe("zh-CN");
  });

  it("R09-08: enforces single-use invite code allowlist when inviteCodes provided", () => {
    const policy: SurveyAccessPolicy = { ...basePolicy, inviteCodes: ["INV-001", "INV-002"] };
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true, inviteCode: "INV-001" }).allowed).toBe(true);
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true, inviteCode: "INV-999" }).reason).toBe("invalid_invite_code");
  });

  it("R09-09: rejects already-redeemed invite code", () => {
    const policy: SurveyAccessPolicy = { ...basePolicy, inviteCodes: ["INV-001"], redeemedInviteCodes: ["INV-001"] };
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true, inviteCode: "INV-001" }).reason).toBe("invite_code_used");
  });

  it("R09-10: allows open schedule when opensAt and closesAt are omitted", () => {
    const res = evaluateAccessAndPrivacy({ requirePassword: false, anonymousMode: false, requireGdprConsent: false }, { nowIso: "2026-12-14T12:00:00Z" });
    expect(res.allowed).toBe(true);
  });

  it("R09-11: flags manually closed survey immediately regardless of schedule", () => {
    const policy: SurveyAccessPolicy = { ...basePolicy, manuallyClosed: true };
    expect(evaluateAccessAndPrivacy(policy, { nowIso: "2026-12-14T12:00:00Z", gdprAccepted: true }).reason).toBe("closed");
  });
});

describe("Round 10 (11 issues): Multi-Channel Distribution & HMAC-SHA256 Webhook Envelope", () => {
  it("R10-01: builds clean public share URL with token", () => {
    const link = buildDistributionLink("https://app.workspacex.ai", "tok_abc123");
    expect(link.url).toBe("https://app.workspacex.ai/surveys/tok_abc123");
  });

  it("R10-02: appends UTM tracking parameters without breaking existing path", () => {
    const link = buildDistributionLink("https://app.workspacex.ai/", "tok_abc123", { utmSource: "email", utmCampaign: "q4_nps" });
    expect(link.url).toContain("utm_source=email");
    expect(link.url).toContain("utm_campaign=q4_nps");
  });

  it("R10-03: supports embed=1 and mode=conversational parameters", () => {
    const link = buildDistributionLink("https://app.workspacex.ai", "tok_abc123", { embed: true, mode: "conversational" });
    expect(link.url).toContain("embed=1");
    expect(link.url).toContain("mode=conversational");
  });

  it("R10-04: generates safe iframe embed snippet with sandbox & title attributes", () => {
    const link = buildDistributionLink("https://app.workspacex.ai", "tok_abc123", { embed: true });
    expect(link.embedHtml).toContain("<iframe");
    expect(link.embedHtml).toContain('title="WorkspaceX Survey"');
  });

  it("R10-05: URL-encodes hidden prefill fields safely", () => {
    const link = buildDistributionLink("https://app.workspacex.ai", "tok_abc123", { hiddenFields: { plan: "Enterprise Pro" } });
    expect(link.url).toContain("hf_plan=Enterprise+Pro");
  });

  it("R10-06: rejects non-https base URLs (except localhost) for distribution security", () => {
    expect(() => buildDistributionLink("javascript:alert(1)", "tok_1")).toThrow();
  });

  it("R10-07: signs webhook payload with deterministic HMAC-SHA256 signature", () => {
    const env = signSurveyWebhookPayload({ event: "survey.response.submitted", surveyId: "s1", responseId: "r1" }, "whsec_test", 1700000000);
    expect(env.signature).toMatch(/^v1=[a-f0-9]{64}$/);
    expect(verifySurveyWebhookSignature(env.body, env.signature, "whsec_test", env.timestamp)).toBe(true);
  });

  it("R10-08: rejects webhook verification when payload body is modified", () => {
    const env = signSurveyWebhookPayload({ event: "survey.response.submitted", surveyId: "s1", responseId: "r1" }, "whsec_test", 1700000000);
    expect(verifySurveyWebhookSignature(`${env.body} `, env.signature, "whsec_test", env.timestamp)).toBe(false);
  });

  it("R10-09: rejects webhook verification when timestamp drifts outside 5-minute replay window", () => {
    const env = signSurveyWebhookPayload({ event: "survey.response.submitted", surveyId: "s1", responseId: "r1" }, "whsec_test", 1700000000);
    expect(verifySurveyWebhookSignature(env.body, env.signature, "whsec_test", 1700000000, { nowSeconds: 1700000500, maxSkewSeconds: 300 })).toBe(false);
  });

  it("R10-10: includes unique idempotency deliveryId in webhook envelope", () => {
    const env = signSurveyWebhookPayload({ event: "survey.quota.reached", surveyId: "s1" }, "whsec_test", 1700000000);
    expect(env.deliveryId).toMatch(/^dlv_/);
  });

  it("R10-11: allows http://localhost for local development distribution links", () => {
    const link = buildDistributionLink("http://localhost:3000", "tok_local");
    expect(link.url).toBe("http://localhost:3000/surveys/tok_local");
  });
});
