/**
 * Multi-Org SaaS AI Ecosystem Rounds 1-3:
 *   - Unified Multi-Asset Lifecycle State Machine (Digital Humans, Skills, Workflows, MCP, Tools)
 *   - 1-Click Skill & Digital Human Import & Dry-Run Security Validator
 *   - 4-Tier Multi-Org Sharing, Cross-Tenant Isolation & 4-Role RBAC Matrix
 */
import { createHash } from "node:crypto";

export type EcosystemAssetKind = "digital_human" | "skill" | "workflow" | "mcp_server" | "tool";
export type EcosystemRole = "platform_operator" | "org_admin" | "developer" | "end_user";
export type EcosystemLifecycleState =
  | "draft"
  | "pending_review"
  | "internal_published"
  | "submitted_to_platform"
  | "platform_published"
  | "deprecated"
  | "archived";

export interface LifecycleTransitionInput {
  readonly current: EcosystemLifecycleState;
  readonly target: EcosystemLifecycleState;
  readonly actorRole: EcosystemRole;
  readonly note?: string;
}

export interface LifecycleTransitionResult {
  readonly ok: boolean;
  readonly nextState: EcosystemLifecycleState;
  readonly reason?: string;
  readonly auditNote?: string;
}

const ALLOWED_TRANSITIONS: Readonly<Record<EcosystemLifecycleState, ReadonlyArray<{
  target: EcosystemLifecycleState;
  roles: readonly EcosystemRole[];
}>>> = {
  draft: [
    { target: "pending_review", roles: ["developer", "org_admin", "platform_operator"] },
    { target: "internal_published", roles: ["org_admin", "platform_operator"] },
    { target: "archived", roles: ["developer", "org_admin", "platform_operator"] },
  ],
  pending_review: [
    { target: "draft", roles: ["developer", "org_admin", "platform_operator"] },
    { target: "internal_published", roles: ["org_admin", "platform_operator"] },
  ],
  internal_published: [
    { target: "submitted_to_platform", roles: ["org_admin", "platform_operator"] },
    { target: "deprecated", roles: ["org_admin", "platform_operator"] },
  ],
  submitted_to_platform: [
    { target: "platform_published", roles: ["platform_operator"] },
    { target: "internal_published", roles: ["platform_operator", "org_admin"] },
  ],
  platform_published: [
    { target: "deprecated", roles: ["platform_operator"] },
  ],
  deprecated: [
    { target: "archived", roles: ["org_admin", "platform_operator"] },
  ],
  archived: [],
};

/** Round 1: Unified Multi-Asset Lifecycle State Machine. */
export function transitionAssetLifecycle(input: LifecycleTransitionInput): LifecycleTransitionResult {
  const { current, target, actorRole, note } = input;
  if (actorRole === "end_user") {
    return { ok: false, nextState: current, reason: "ROLE_FORBIDDEN" };
  }
  if (current === "archived") {
    return { ok: false, nextState: current, reason: "TERMINAL_STATE" };
  }
  if (current === target) {
    return { ok: false, nextState: current, reason: "NO_OP_TRANSITION" };
  }
  const rule = ALLOWED_TRANSITIONS[current].find((r) => r.target === target);
  if (!rule) {
    return { ok: false, nextState: current, reason: "INVALID_TRANSITION" };
  }
  if (!rule.roles.includes(actorRole)) {
    return { ok: false, nextState: current, reason: "ROLE_FORBIDDEN" };
  }
  if (target === "deprecated" && (!note || !note.trim())) {
    return { ok: false, nextState: current, reason: "DEPRECATION_NOTE_REQUIRED" };
  }
  return {
    ok: true,
    nextState: target,
    auditNote: note?.trim() || undefined,
  };
}

export interface AssetImportPreviewInput {
  readonly kind: "skill" | "digital_human";
  readonly sourceType: "markdown" | "json" | "url";
  readonly sourceUrl?: string;
  readonly rawContent: string;
  readonly existingStableNames: readonly string[];
}

export interface AssetImportPreviewResult {
  readonly valid: boolean;
  readonly stableName: string;
  readonly collisionRenamed: boolean;
  readonly contentDigest: string;
  readonly declaredDependencies: readonly string[];
  readonly initialState: "draft";
  readonly sandboxTestable: boolean;
  readonly errors: readonly string[];
}

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
];

function isSafeRemoteUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function toKebabSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function resolveUniqueSlug(base: string, existing: readonly string[]): { slug: string; renamed: boolean } {
  const set = new Set(existing.map((s) => s.toLowerCase()));
  if (!set.has(base)) return { slug: base, renamed: false };
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base}-${n}`;
    if (!set.has(candidate)) return { slug: candidate, renamed: true };
  }
  return { slug: `${base}-${Date.now()}`, renamed: true };
}

/** Round 2: 1-Click Skill & Digital Human Import & Dry-Run Security Validator. */
export function previewAssetImport(input: AssetImportPreviewInput): AssetImportPreviewResult {
  const errors: string[] = [];
  let rawSlug = "";
  let declaredDependencies: string[] = [];

  if (input.sourceType === "url" && (!input.sourceUrl || !isSafeRemoteUrl(input.sourceUrl))) {
    errors.push("UNSAFE_IMPORT_URL");
  }

  if (SECRET_PATTERNS.some((re) => re.test(input.rawContent))) {
    errors.push("SECRET_LEAK_DETECTED");
  }

  if (input.kind === "skill") {
    const fmMatch = input.rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!fmMatch) {
      errors.push("MISSING_FRONTMATTER");
    } else {
      const fm = fmMatch[1]!;
      const body = fmMatch[2]!.trim();
      const nameMatch = fm.match(/^name:\s*(.+)$/m);
      rawSlug = nameMatch ? toKebabSlug(nameMatch[1]!.replace(/^["']|["']$/g, "")) : "";
      if (!rawSlug) errors.push("MISSING_NAME");
      if (body.length < 40) errors.push("BODY_TOO_SHORT");
    }
  } else {
    try {
      const parsed = JSON.parse(input.rawContent) as Record<string, unknown>;
      const stable = typeof parsed.stableName === "string" ? toKebabSlug(parsed.stableName) : "";
      const roleLabel = typeof parsed.roleLabel === "string" ? parsed.roleLabel.trim() : "";
      const instructions = typeof parsed.instructions === "string" ? parsed.instructions.trim() : "";
      rawSlug = stable;
      if (!stable || !roleLabel || instructions.length < 20) {
        errors.push("MISSING_REQUIRED_FIELDS");
      }
      if (Array.isArray(parsed.pinnedSkills)) {
        declaredDependencies = parsed.pinnedSkills.filter((s): s is string => typeof s === "string");
      }
    } catch {
      errors.push("INVALID_JSON");
    }
  }

  const { slug, renamed } = rawSlug
    ? resolveUniqueSlug(rawSlug, input.existingStableNames)
    : { slug: "", renamed: false };
  const contentDigest = createHash("sha256").update(input.rawContent).digest("hex");

  return {
    valid: errors.length === 0,
    stableName: slug,
    collisionRenamed: renamed,
    contentDigest,
    declaredDependencies,
    initialState: "draft",
    sandboxTestable: errors.length === 0,
    errors,
  };
}

export interface EcosystemAssetRecord {
  readonly id: string;
  readonly kind: EcosystemAssetKind;
  readonly ownerOrgId: string;
  readonly creatorId: string;
  readonly state: EcosystemLifecycleState;
  readonly audience: "all" | "organizations" | "internal";
  readonly targetOrgIds: readonly string[];
  readonly visibility: "org-wide" | "team-only";
  readonly ownerTeamId?: string | null;
}

export interface OrgCatalogQuery {
  readonly orgId: string;
  readonly userId: string;
  readonly role: EcosystemRole;
  readonly teamId: string | null;
  readonly disabledPlatformIds: readonly string[];
}

export interface OrgCatalogView {
  readonly visibleIds: readonly string[];
  readonly disabledByOrgCount: number;
}

/** Round 3: Multi-Org Tenant Sharing, Visibility & Cross-Tenant Isolation Resolver. */
export function resolveOrgCatalogView(
  assets: readonly EcosystemAssetRecord[],
  query: OrgCatalogQuery,
): OrgCatalogView {
  const disabledSet = new Set(query.disabledPlatformIds);
  const visibleIds: string[] = [];
  let disabledByOrgCount = 0;

  for (const a of assets) {
    if (a.state === "archived") continue;

    // Platform published assets
    if (a.ownerOrgId === "org-platform" && a.state === "platform_published") {
      const targeted = a.audience === "all" || (a.audience === "organizations" && a.targetOrgIds.includes(query.orgId));
      if (!targeted) continue;
      if (disabledSet.has(a.id)) {
        disabledByOrgCount++;
        continue;
      }
      visibleIds.push(a.id);
      continue;
    }

    // Strict tenant boundary: never expose another org's assets
    if (a.ownerOrgId !== query.orgId) continue;

    // Creator always sees their own draft in personal sandbox
    if (a.state === "draft" || a.state === "pending_review") {
      if (a.creatorId === query.userId || (a.state === "pending_review" && query.role === "org_admin")) {
        visibleIds.push(a.id);
      }
      continue;
    }

    // Internal published / submitted / deprecated within same org
    if (a.visibility === "team-only") {
      if (a.ownerTeamId && query.teamId === a.ownerTeamId) {
        visibleIds.push(a.id);
      }
      continue;
    }

    visibleIds.push(a.id);
  }

  return { visibleIds, disabledByOrgCount };
}

export type EcosystemAction =
  | "approve_platform_submission"
  | "toggle_org_enablement"
  | "manage_mcp_policy"
  | "import_asset"
  | "run_in_sandbox"
  | "run_enabled_asset";

const ROLE_CAPABILITIES: Readonly<Record<EcosystemRole, ReadonlySet<EcosystemAction>>> = {
  platform_operator: new Set([
    "approve_platform_submission", "toggle_org_enablement", "manage_mcp_policy",
    "import_asset", "run_in_sandbox", "run_enabled_asset",
  ]),
  org_admin: new Set([
    "toggle_org_enablement", "manage_mcp_policy", "import_asset",
    "run_in_sandbox", "run_enabled_asset",
  ]),
  developer: new Set([
    "import_asset", "run_in_sandbox", "run_enabled_asset",
  ]),
  end_user: new Set([
    "run_enabled_asset",
  ]),
};

/** Round 3: 4-Role Multi-Org Ecosystem RBAC Matrix. */
export function evaluateEcosystemAccess(role: EcosystemRole, action: EcosystemAction): boolean {
  return ROLE_CAPABILITIES[role].has(action);
}
