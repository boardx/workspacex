import type { Locale } from "./i18n/locale";
import { translate } from "./i18n/messages";
import { WORK_SKILL_NAMES, isWorkSkillStableId, workSkillDisplayName } from "./work-skill-display-copy";
import { WORK_SKILL_DESCRIPTIONS } from "./work-skill-descriptions.generated";

export const WORK_SKILL_DESCRIPTIONS_EN: Readonly<Record<string, string>> = {
  S003: "Run scoped searches across authorized internal knowledge and return a verifiable hit ledger with explicit coverage boundaries.",
  S005: "Prepare a pre-meeting briefing covering attendees, account history, prior call context, deal status, and open questions.",
  S006: "Synthesize meeting summaries separating approved decisions from proposals, deferrals, and verbatim action items.",
  S007: "Generate rule-based Progress / Plans / Problems status updates with evidence links for each claim.",
  S008: "Analyze competitors including non-consumption alternatives with evidence-backed matrix ratings.",
  S009: "Compile verbatim customer research stratified by source tier, reporting missing coverage explicitly without speculation.",
  S010: "Produce a structured RiskAssessment register with observable triggers, likelihood/impact rationale, mitigations, and risk owners.",
  S011: "Build a tested directed acyclic CausalGraph and root-cause determination across incident, customer-issue, or process-deviation profiles.",
  S012: "Draft a DecisionBrief comparing mutually exclusive options, evidence, confidence levels, and conditions that would change the recommendation.",
  S013: "Construct 2–4 distinct future scenarios with driver ranges, leading signposts, and an option-by-scenario robustness matrix.",
  S014: "Review documents against structural, factual, and policy criteria with anchored revision notes.",
  S015: "Draft a human-reviewable ResponseDraft for inbound tickets, review comments, stakeholder questions, or conditional approvals.",
  S016: "Extract atomic, source-anchored organizational knowledge proposals with scope, target tier, and expiration conditions.",
  S017: "Normalize verbatim commitments and action items from meetings or research into a structured TaskCandidateSet.",
  S018: "Map current-state processes using a BPMN subset capturing exception paths, wait times, approvals, and handoffs.",
  S019: "Author step-by-step Standard Operating Procedures with preconditions, verification checks, and exception handling.",
  S020: "Distill verified findings, risks, and metrics into a BLUF executive briefing tailored to decision-makers.",
  S021: "Assemble source-attributed customer intelligence distinguishing blank findings from unqueried dimensions.",
  S022: "Score and tier accounts across Fit × Engagement quadrants with reproducible signal attribution and recommended plays.",
  S023: "Produce a seven-part single-account plan from snapshot and stakeholder coverage to opportunity map and action plan.",
  S024: "Build deduplicated, compliant target-company prospecting lists with target role slots.",
  S025: "Triage leads into P0/P1/P2/DQ tiers using Fit/Intent tables and BANT / MEDDICC-lite criteria for human confirmation.",
  S026: "Draft three-part outreach sequences with CAN-SPAM, TCPA, and PIPL compliance checks.",
  S027: "Coordinate meeting scheduling proposals across time zones, required attendees, and agenda prerequisites.",
  S028: "Summarize sales calls across decisions, commitments, open questions, objections, next steps, and qualification signals.",
  S029: "Prepare conditional before/after CRM opportunity field change sets for human-approved writeback.",
  S030: "Review pipeline stages, dwell times, conversion baselines, and qualification evidence across open deals.",
  S031: "Aggregate four-bucket sales forecasts (Closed Won / Commit / Best Case / Pipeline) with snapshot diffs.",
  S032: "Build a business case and backward-scheduled Mutual Action Plan flagging schedule risks against target close dates.",
  S033: "Track contract notice periods and decision deadlines across 120/180-day renewal windows with hygiene checks.",
  S034: "Audit CRM data completeness, freshness, consistency, uniqueness, and consent records without write side effects.",
  S035: "Synthesize deterministic five-dimension customer health scores from readable relationship, usage, and support signals.",
  S036: "Assemble commercial proposals grounded in approved product, pricing, and compliance materials.",
  S061: "Turn an ambiguous product intent into a hypothesis ledger and discovery plan with pre-registered evaluation criteria.",
  S062: "Translate product decisions into research questions, sampling plans, and interview guides.",
  S063: "Synthesize raw research materials into falsifiable findings separating direct observation from interpretation.",
  S064: "Frame solution-agnostic problem statements detailing affected users, frequency, cost of inaction, and evidence.",
  S065: "Decompose problems into a four-level Outcome → Opportunity → Solution → Experiment opportunity tree.",
  S066: "Facilitate five-stage product brainstorming including inversion and subtraction directions with auditable notes.",
  S067: "Author PRDs with Given/When/Then acceptance criteria traced to problem framing and research synthesis.",
  S068: "Prioritize and pack initiatives using RICE/MoSCoW/ICE while documenting trade-offs and displaced items.",
  S069: "Plan Now / Next / Later roadmaps accounting for five dependency categories and realistic team capacity.",
  S070: "Partition team capacity into committed and stretch sprint backlog items aligned with priorities and owners.",
  S071: "Design experiments with unit randomization, sample-size calculations, dilution checks, and guardrail metrics.",
  S072: "Review metric movements against targets, baselines, noise bands, and cohort breakdowns.",
  S073: "Evaluate product launch readiness, stakeholder sign-offs, and activation/retention success criteria.",
  S074: "Define user activation milestones correlated with long-term retention under privacy thresholds.",
  S075: "Audit UI designs across first impression, usability, visual hierarchy, consistency, and accessibility.",
  S076: "Enumerate visual, interactive, content, edge-case, and accessibility states using design tokens for engineering handoff.",
  S141: "Assess project intake requests and draft a ProjectCharterDraft with scope, success criteria, RACI, and readiness verdict.",
  S142: "Propose deduplicated work-item creation, transitions, updates, and dependencies with idempotent change-set IDs.",
  S143: "Compute schedule, scope, effort, and risk variance against approved baselines in a BaselineStatusReport.",
  S144: "Reconcile role/skill supply against backlog and new demand across up to 26 weeks in a CapacityPlan.",
  S145: "Draft a ChangeRequestRecord analyzing scope, schedule, cost, risk, rollback plans, and approval routing.",
  S148: "Author governance-level ProcessDocuments covering purpose, RACI, handoffs, exceptions, and metrics.",
  S153: "Prepare timeboxed meeting facilitation plans before sessions and lightweight facilitation cues during sessions.",
  S154: "Break approved goals into a WBS ExecutionPlan with dependencies, critical path, milestones, and completion criteria.",
  S155: "Conduct business reviews surfacing threshold breaches, bad news first, and prior action-item closure ledgers.",
  S156: "Turn root-cause analyses into prioritized PDCA ImprovementPlans with pilot designs and standardization criteria.",
  S157: "Profile datasets prior to formal querying to assess coverage, quality, and promising analytical directions.",
  S158: "Validate datasets and derived figures against integrity rules, pinpointing failing rows and impacted metrics.",
  S160: "Translate analytical questions into auditable, read-only SQL queries with bounded result sets.",
  S161: "Test pre-stated statistical hypotheses on validated data and quantify effect sizes and uncertainty.",
  S162: "Design North Star / L1 / L2 KPI hierarchies with controllable input metrics and quality guardrails.",
  S164: "Design clear data visualizations with explicit units, denominators, time windows, and point-by-point table reconciliation.",
  S167: "Estimate addressable and obtainable market sizes with explicit definitions and assumption sensitivity analysis.",
  S168: "Detect genuine directional trends in time series after removing calendar, seasonal, and definition shifts.",
  S169: "Synthesize cross-source organizational knowledge across meetings, emails, docs, and prior research.",
  S170: "Decompose scientific research questions into testable sub-questions, required evidence, and falsification criteria.",
  S171: "Evaluate how strongly available evidence supports or refutes each claim and bound downstream wording strength.",
  S172: "Structure audience-tailored data narratives calibrated to verified evidence strength.",
  S177: "Coordinate incident response with rule-based severity proposals, evidence timelines, and status updates.",
  S179: "Author evidence-traced technical documentation (READMEs, API references, runbooks, architecture docs, postmortems).",
  S187: "Triage incoming support tickets by type, priority, duplicate/known-issue match, queue routing, and SLA clocks.",
  S188: "Draft context-aware customer support replies weaving in SLA commitments, KB links, and human fact placeholders.",
  S189: "Package complex support issues into an EscalationBrief with root-cause context, impact, and target team actions.",
  S190: "Turn resolved customer issues into searchable, anonymized self-service Knowledge Base article drafts.",
  S191: "Prepare Quarterly Business Review packages with separate internal prep and customer-safe views.",
  S192: "Build root-cause RenewalSavePlans mapping stakeholder stances, save plays, required approvals, and timelines.",
  S193: "Aggregate Voice of Customer themes with deduplicated account counts, trends, verbatim quotes, and commercial impact.",
  S194: "Review support operations across backlog age, SLA attainment, response times, reopen rates, CSAT, and staffing.",
  S195: "Audit strategic alignment by comparing stated strategy against actual resource allocation and assumption validity.",
  S196: "Assemble BoardPrepPacks with time-allocated agendas, pre-read checklists, resolution slots, and anticipated Q&A.",
  S197: "Extract confirmed decisions, superseded entries, and unratified pseudo-decisions into a DecisionLogProposal.",
  S198: "Audit cross-level OKR alignment, measurability, baselines, ownership, conflicts, and mid-cycle confidence.",
  S199: "Analyze business models across nine building blocks, unit economics, evidence status, and key sensitivities.",
};

export function skillCatalogTitle(
  name: string,
  workSkillId?: string | null,
  locale: Locale = "zh-CN",
): string {
  const upperId = workSkillId?.trim().toUpperCase();
  if (upperId) {
    const trimmed = name.trim();
    if (trimmed.toUpperCase() === upperId || (locale === "en" && trimmed === WORK_SKILL_NAMES[upperId])) {
      return workSkillDisplayName(upperId, locale) ?? name;
    }
  }
  return name;
}

export function skillCatalogDescription(
  workSkillId: string | null | undefined,
  description?: string | null,
  locale: Locale = "zh-CN",
): string | undefined {
  const text = description?.trim();
  const stableId = workSkillId?.trim().toUpperCase();
  if (text && !/^skill$/i.test(text)) {
    if (locale === "en" && stableId && isWorkSkillStableId(stableId) && text === WORK_SKILL_DESCRIPTIONS[stableId]) {
      return WORK_SKILL_DESCRIPTIONS_EN[stableId] ?? text;
    }
    return text;
  }
  if (!stableId || !isWorkSkillStableId(stableId)) return undefined;
  return locale === "en"
    ? WORK_SKILL_DESCRIPTIONS_EN[stableId] ?? WORK_SKILL_DESCRIPTIONS[stableId]
    : WORK_SKILL_DESCRIPTIONS[stableId];
}

export function skillVisibilityLabel(
  visibility: "org-wide" | "team-only",
  locale: Locale = "zh-CN",
): string {
  return visibility === "org-wide"
    ? translate(locale, "bilingualR13R14.skill.live.visibilityOrgWide")
    : translate(locale, "bilingualR13R14.skill.live.visibilityTeamOnly");
}

export function skillSourceLabel(source: string, locale: Locale = "zh-CN"): string {
  if (source === "自建") return translate(locale, "bilingualR13R14.skill.live.sourceSelfBuilt");
  if (source === "晋升生成") return translate(locale, "bilingualR13R14.skill.live.sourcePromoted");
  return source;
}

export function skillStatusLabel(status: string, locale: Locale = "zh-CN"): string {
  if (status === "草稿") return translate(locale, "bilingualR13R14.skill.live.statusDraft");
  if (status === "待审核") return translate(locale, "bilingualR13R14.skill.live.statusPendingReview");
  if (status === "被退回") return translate(locale, "bilingualR13R14.skill.live.statusRejected");
  if (status === "已启用") return translate(locale, "bilingualR13R14.skill.live.statusEnabled");
  if (status === "已停用") return translate(locale, "bilingualR13R14.skill.live.statusDisabled");
  return status;
}
