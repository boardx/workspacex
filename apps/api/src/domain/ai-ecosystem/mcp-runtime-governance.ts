/**
 * Multi-Org SaaS AI Ecosystem Rounds 4-6:
 *   - Layered MCP Server & Tool Governance (SSRF guard, secret-ref enforcement, L0-L3 HITL)
 *   - Desktop Client vs Browser Capability Resolver & Zero-Egress Hybrid Router
 *   - Digital Human Exact-Pin Composition & 1-Click Enablement Bundle Resolver
 */
import type { EcosystemLifecycleState } from "./ecosystem-lifecycle";

export type McpTransport = "http_sse" | "stdio";
export type ToolRiskLevel = "L0" | "L1" | "L2" | "L3";

export interface McpToolGovernanceInput {
  readonly serverId: string;
  readonly transport: McpTransport;
  readonly endpointUrl?: string;
  readonly authHeaderRef?: string;
  readonly toolName: string;
  readonly riskLevel: ToolRiskLevel;
  readonly serverHealth?: "healthy" | "degraded" | "circuit_open";
  readonly orgPolicy: {
    readonly deniedTools: readonly string[];
    readonly grantedL2Tools: readonly string[];
    readonly allowedServers?: readonly string[];
  };
}

export interface McpToolGovernanceDecision {
  readonly allowed: boolean;
  readonly requiresHitlApproval: boolean;
  readonly reason?: string;
}

function isSafeHttpsMcpUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost"
      || host.endsWith(".localhost")
      || host === "[::1]"
      || /^127\./.test(host)
      || /^10\./.test(host)
      || /^192\.168\./.test(host)
      || /^169\.254\./.test(host)
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isValidSecretRef(ref: string): boolean {
  return /^(vault|env|kms):\/\/[A-Za-z0-9._/-]+$/.test(ref.trim());
}

/** Round 4: Layered MCP Server & Tool Multi-Tenant Governance. */
export function evaluateMcpToolGovernance(input: McpToolGovernanceInput): McpToolGovernanceDecision {
  if (input.serverHealth === "circuit_open") {
    return { allowed: false, requiresHitlApproval: false, reason: "MCP_CIRCUIT_OPEN" };
  }
  if (input.orgPolicy.allowedServers && input.orgPolicy.allowedServers.length > 0 && !input.orgPolicy.allowedServers.includes(input.serverId)) {
    return { allowed: false, requiresHitlApproval: false, reason: "SERVER_NOT_ALLOWLISTED" };
  }
  if (input.orgPolicy.deniedTools.includes(input.toolName)) {
    return { allowed: false, requiresHitlApproval: false, reason: "DENIED_BY_ORG_POLICY" };
  }
  if (input.transport === "http_sse" && !isSafeHttpsMcpUrl(input.endpointUrl)) {
    return { allowed: false, requiresHitlApproval: false, reason: "UNSAFE_MCP_ENDPOINT" };
  }
  if (input.authHeaderRef && !isValidSecretRef(input.authHeaderRef)) {
    return { allowed: false, requiresHitlApproval: false, reason: "PLAINTEXT_SECRET_FORBIDDEN" };
  }

  let requiresHitlApproval = false;
  if (input.riskLevel === "L3") {
    requiresHitlApproval = true; // L3 destructive actions always require explicit HITL approval
  } else if (input.riskLevel === "L2") {
    requiresHitlApproval = !input.orgPolicy.grantedL2Tools.includes(input.toolName);
  }

  return { allowed: true, requiresHitlApproval };
}

export type ClientSurface = "desktop" | "browser";
export type CompatibilityBadge = "desktop_only" | "browser_ready" | "hybrid";
export type ExecutionPlane = "local_desktop" | "cloud_sandbox" | "blocked";

export interface ClientRuntimeCompatibilityInput {
  readonly surface: ClientSurface;
  readonly requiresStdioMcp: boolean;
  readonly requiresLocalFs: boolean;
  readonly requiresLocalModel: boolean;
  readonly orgZeroEgress: boolean;
  readonly supportsCloudSandboxFallback?: boolean;
  readonly preferLocalOnDesktop?: boolean;
  readonly offline?: boolean;
}

export interface ClientRuntimeCompatibilityResult {
  readonly executable: boolean;
  readonly badge: CompatibilityBadge;
  readonly executionPlane: ExecutionPlane;
  readonly reason?: string;
  readonly actionableHint?: string;
}

/** Round 5: Desktop Client vs Browser Capability & Zero-Egress Hybrid Router. */
export function resolveClientRuntimeCompatibility(
  input: ClientRuntimeCompatibilityInput,
): ClientRuntimeCompatibilityResult {
  const needsLocalOnly = input.requiresStdioMcp
    || input.requiresLocalModel
    || (input.requiresLocalFs && !input.supportsCloudSandboxFallback);
  const isHybrid = input.requiresLocalFs && Boolean(input.supportsCloudSandboxFallback) && !input.requiresStdioMcp && !input.requiresLocalModel;
  const badge: CompatibilityBadge = needsLocalOnly ? "desktop_only" : isHybrid ? "hybrid" : "browser_ready";

  if (input.surface === "browser") {
    if (input.orgZeroEgress) {
      return {
        executable: false,
        badge: "desktop_only",
        executionPlane: "blocked",
        reason: "ZERO_EGRESS_REQUIRES_DESKTOP",
        actionableHint: "Organization zero-egress policy requires WorkspaceX Desktop Client with Local AI Runtime.",
      };
    }
    if (input.requiresStdioMcp) {
      return {
        executable: false,
        badge: "desktop_only",
        executionPlane: "blocked",
        reason: "STDIO_MCP_REQUIRES_DESKTOP",
        actionableHint: "Switch to WorkspaceX Desktop Client or configure a remote HTTP/SSE MCP endpoint.",
      };
    }
    if (input.requiresLocalModel) {
      return {
        executable: false,
        badge: "desktop_only",
        executionPlane: "blocked",
        reason: "LOCAL_MODEL_REQUIRES_DESKTOP",
        actionableHint: "Local models run exclusively on WorkspaceX Desktop Client.",
      };
    }
    if (input.requiresLocalFs && !input.supportsCloudSandboxFallback) {
      return {
        executable: false,
        badge: "desktop_only",
        executionPlane: "blocked",
        reason: "LOCAL_FS_REQUIRES_DESKTOP",
        actionableHint: "Open this skill in WorkspaceX Desktop Client for local filesystem access.",
      };
    }
    return { executable: true, badge, executionPlane: "cloud_sandbox" };
  }

  // Desktop surface
  const canRunLocally = input.requiresStdioMcp || input.requiresLocalModel || input.orgZeroEgress || (input.requiresLocalFs && input.preferLocalOnDesktop !== false);
  if (input.offline && !canRunLocally) {
    return {
      executable: false,
      badge,
      executionPlane: "blocked",
      reason: "OFFLINE_REQUIRES_LOCAL_RUNTIME",
      actionableHint: "Connect to network or switch this agent to a local model for offline execution.",
    };
  }
  const executionPlane: ExecutionPlane = canRunLocally ? "local_desktop" : "cloud_sandbox";
  return { executable: true, badge, executionPlane };
}

export interface DigitalHumanCompositionInput {
  readonly stableName: string;
  readonly isSystemGeneralAssistant: boolean;
  readonly pinnedSkillIds: readonly string[];
  readonly workflowAllowlist: readonly string[];
  readonly mcpServerIds: readonly string[];
}

export interface EcosystemDependencyCatalog {
  readonly skills: Readonly<Record<string, { version: string; state: EcosystemLifecycleState }>>;
  readonly workflows: Readonly<Record<string, { state: EcosystemLifecycleState }>>;
  readonly mcpServers: Readonly<Record<string, { state: EcosystemLifecycleState }>>;
}

export interface DigitalHumanCompositionResult {
  readonly ready: boolean;
  readonly skillScope: "general" | "agent_pins";
  readonly missingSkills: readonly string[];
  readonly deprecatedSkills: readonly string[];
  readonly missingWorkflows: readonly string[];
  readonly missingMcpServers: readonly string[];
  readonly enablementBundle: readonly string[];
  readonly resolvedPinVersions: Readonly<Record<string, string>>;
}

/** Round 6: Digital Human Exact-Pin Composition & 1-Click Enablement Bundle Resolver. */
export function resolveDigitalHumanComposition(
  input: DigitalHumanCompositionInput,
  catalog: EcosystemDependencyCatalog,
): DigitalHumanCompositionResult {
  const missingSkills: string[] = [];
  const deprecatedSkills: string[] = [];
  const missingWorkflows: string[] = [];
  const missingMcpServers: string[] = [];
  const resolvedPinVersions: Record<string, string> = {};
  const bundleSet = new Set<string>();

  for (const skillId of input.pinnedSkillIds) {
    const entry = catalog.skills[skillId];
    if (!entry || entry.state === "archived") {
      missingSkills.push(skillId);
      continue;
    }
    if (entry.state === "deprecated") deprecatedSkills.push(skillId);
    resolvedPinVersions[skillId] = entry.version;
    bundleSet.add(skillId);
  }

  for (const wfId of input.workflowAllowlist) {
    const entry = catalog.workflows[wfId];
    if (!entry || entry.state === "archived") {
      missingWorkflows.push(wfId);
      continue;
    }
    bundleSet.add(wfId);
  }

  for (const mcpId of input.mcpServerIds) {
    const entry = catalog.mcpServers[mcpId];
    if (!entry || entry.state === "archived") {
      missingMcpServers.push(mcpId);
      continue;
    }
    bundleSet.add(mcpId);
  }

  const ready = missingSkills.length === 0 && missingWorkflows.length === 0 && missingMcpServers.length === 0;
  return {
    ready,
    skillScope: input.isSystemGeneralAssistant ? "general" : "agent_pins",
    missingSkills,
    deprecatedSkills,
    missingWorkflows,
    missingMcpServers,
    enablementBundle: [...bundleSet],
    resolvedPinVersions,
  };
}
