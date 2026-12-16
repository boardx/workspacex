/**
 * Cross-Platform Capability Parity Matrix Contract (Stage 3 / B08).
 *
 * Authoritative single source of truth for capability parity across:
 * - Platforms: `macos-desktop` | `windows-desktop` | `browser-web`
 * - Entry modes: `browser-cloud` | `desktop-local` | `desktop-hybrid` | `embedded-aidt` | `standalone-aidt`
 * - Capabilities: `skills` | `mcp` | `digital-experts` | `aidt-7step` | `local-models-8` | `cloud-models-abcd` | `cloud-sync`
 *
 * Core invariants (aligned with `dual-entry-capability-gate.ts` & `deployment.ts`):
 * 1. Every `(platform, capability)` cell is explicitly declared with its support tier,
 *    runtime dependencies, entry route, non-technical degraded user message, and honest
 *    verification status (NEVER claims real E2E passed when untested).
 * 2. Pure evaluator `resolvePlatformCapabilities` ALWAYS fails closed when required
 *    dependencies (`localApiReady`, `localModelsReady`, `online`, `cloudAuthorized`)
 *    are absent — zero silent cloud fallbacks, zero fake "all ready" states.
 * 3. Every `windows-desktop` cell explicitly reports `untested-no-windows-host` until
 *    real Windows host verification evidence exists.
 */
import { z } from "zod";
import type { DualEntryFeature, DualEntrySurface } from "./dual-entry-capability-gate";

export const PlatformTargetSchema = z.enum([
  "macos-desktop",
  "windows-desktop",
  "browser-web",
]);
export type PlatformTarget = z.infer<typeof PlatformTargetSchema>;

export const PlatformCapabilityIdSchema = z.enum([
  "skills",
  "mcp",
  "digital-experts",
  "aidt-7step",
  "local-models-8",
  "cloud-models-abcd",
  "cloud-sync",
]);
export type PlatformCapabilityId = z.infer<typeof PlatformCapabilityIdSchema>;

export const CrossPlatformEntryModeSchema = z.enum([
  "browser-cloud",
  "desktop-local",
  "desktop-hybrid",
  "embedded-aidt",
  "standalone-aidt",
]);
export type CrossPlatformEntryMode = z.infer<typeof CrossPlatformEntryModeSchema>;

export const CapabilitySupportTierSchema = z.enum([
  "offline-native",
  "requires-local-api",
  "requires-cloud-service",
  "degraded-fallback",
  "not-implemented",
]);
export type CapabilitySupportTier = z.infer<typeof CapabilitySupportTierSchema>;

export const CapabilityVerificationStatusSchema = z.enum([
  "synthetic-only",
  "untested-no-windows-host",
  "untested-gui-blocked",
]);
export type CapabilityVerificationStatus = z.infer<
  typeof CapabilityVerificationStatusSchema
>;

export const ResolvedCapabilityStatusSchema = z.enum([
  "available",
  "degraded",
  "unavailable",
]);
export type ResolvedCapabilityStatus = z.infer<
  typeof ResolvedCapabilityStatusSchema
>;

export const CapabilityResolutionReasonCodeSchema = z.enum([
  "READY_OFFLINE_NATIVE",
  "READY_LOCAL_API",
  "READY_CLOUD_SERVICE",
  "READY_CLOUD_SYNC",
  "PLATFORM_NOT_SUPPORTED",
  "LOCAL_API_UNAVAILABLE",
  "LOCAL_MODELS_NOT_READY",
  "LOCAL_MODELS_NOT_READY_CLOUD_EXPLICIT_ONLY",
  "OFFLINE_CLOUD_UNREACHABLE",
  "OFFLINE_LOCAL_ONLY_DEGRADED",
  "OFFLINE_STAGING_DEGRADED",
  "CLOUD_AUTH_REQUIRED",
  "CLOUD_AUTH_REQUIRED_STAGING_DEGRADED",
]);
export type CapabilityResolutionReasonCode = z.infer<
  typeof CapabilityResolutionReasonCodeSchema
>;

export const PlatformCapabilityCellSchema = z
  .object({
    platform: PlatformTargetSchema,
    capability: PlatformCapabilityIdSchema,
    label: z.string().min(1),
    supportTier: CapabilitySupportTierSchema,
    runtimeDependencies: z.array(z.string().min(1)).min(1),
    entryRoute: z.string().startsWith("/"),
    degradedUserMessage: z.string().min(1),
    verificationStatus: CapabilityVerificationStatusSchema,
  })
  .strict();
export type PlatformCapabilityCell = z.infer<typeof PlatformCapabilityCellSchema>;

export const PlatformRuntimeEnvSchema = z
  .object({
    online: z.boolean(),
    localApiReady: z.boolean(),
    localModelsReady: z.boolean(),
    cloudAuthorized: z.boolean(),
  })
  .strict();
export type PlatformRuntimeEnv = z.infer<typeof PlatformRuntimeEnvSchema>;

export const ResolvedPlatformCapabilitySchema = z
  .object({
    platform: PlatformTargetSchema,
    capability: PlatformCapabilityIdSchema,
    label: z.string().min(1),
    supportTier: CapabilitySupportTierSchema,
    runtimeDependencies: z.array(z.string().min(1)).min(1),
    entryRoute: z.string().startsWith("/"),
    degradedUserMessage: z.string().min(1),
    verificationStatus: CapabilityVerificationStatusSchema,
    status: ResolvedCapabilityStatusSchema,
    reasonCode: CapabilityResolutionReasonCodeSchema,
    userHint: z.string().min(1),
  })
  .strict();
export type ResolvedPlatformCapability = z.infer<
  typeof ResolvedPlatformCapabilitySchema
>;

export const PLATFORM_TARGET_LABELS: Readonly<Record<PlatformTarget, string>> = {
  "macos-desktop": "macOS 桌面端",
  "windows-desktop": "Windows 桌面端",
  "browser-web": "浏览器端",
};

export const ENTRY_MODE_LABELS: Readonly<Record<CrossPlatformEntryMode, string>> = {
  "browser-cloud": "浏览器云端模式",
  "desktop-local": "桌面本地离线模式",
  "desktop-hybrid": "桌面混合增强模式",
  "embedded-aidt": "嵌入式 AIDT 工作台",
  "standalone-aidt": "独立 AIDT 客户端",
};

export const SUPPORT_TIER_LABELS: Readonly<Record<CapabilitySupportTier, string>> = {
  "offline-native": "离线原生",
  "requires-local-api": "需本地 API",
  "requires-cloud-service": "需云端服务",
  "degraded-fallback": "离线降级暂存",
  "not-implemented": "当前平台不支持",
};

export const VERIFICATION_STATUS_LABELS: Readonly<
  Record<CapabilityVerificationStatus, string>
> = {
  "synthetic-only": "仅合成测试",
  "untested-no-windows-host": "Windows 未实机验证",
  "untested-gui-blocked": "GUI 未实机验证",
};

export const RESOLVED_STATUS_LABELS: Readonly<
  Record<ResolvedCapabilityStatus, string>
> = {
  available: "可用",
  degraded: "降级运行",
  unavailable: "不可用",
};

export const CAPABILITY_TO_DUAL_ENTRY_FEATURE: Readonly<
  Partial<Record<PlatformCapabilityId, DualEntryFeature>>
> = {
  skills: "skill",
  mcp: "mcp",
  "digital-experts": "digital-expert",
  "aidt-7step": "aidt",
};

export function platformToDualEntrySurface(
  platform: PlatformTarget,
): DualEntrySurface {
  return platform === "browser-web" ? "browser" : "desktop";
}

export function inferDefaultPlatformForEntryMode(
  entryMode: CrossPlatformEntryMode,
  desktopOs: "macos" | "windows" = "macos",
): PlatformTarget {
  if (entryMode === "browser-cloud") {
    return "browser-web";
  }
  return desktopOs === "windows" ? "windows-desktop" : "macos-desktop";
}

const MACOS_CELLS: Readonly<Record<PlatformCapabilityId, PlatformCapabilityCell>> = {
  skills: {
    platform: "macos-desktop",
    capability: "skills",
    label: "技能（Skills）",
    supportTier: "requires-local-api",
    runtimeDependencies: ["apps/api", "pglite", "skill-sandbox"],
    entryRoute: "/skills",
    degradedUserMessage:
      "本地 API 服务未就绪时，技能列表与执行已安全拦截；请先启动桌面端本地服务后再使用。",
    verificationStatus: "untested-gui-blocked",
  },
  mcp: {
    platform: "macos-desktop",
    capability: "mcp",
    label: "MCP 工具桥接",
    supportTier: "requires-local-api",
    runtimeDependencies: ["apps/api", "mcp-bridge"],
    entryRoute: "/mcp",
    degradedUserMessage:
      "MCP 工具桥接依赖桌面端本地 API 服务；服务未就绪时已安全拦截，离线时仅本机 MCP 进程可用。",
    verificationStatus: "untested-gui-blocked",
  },
  "digital-experts": {
    platform: "macos-desktop",
    capability: "digital-experts",
    label: "数字专家（Digital Experts）",
    supportTier: "requires-local-api",
    runtimeDependencies: ["apps/api", "pglite", "ollama"],
    entryRoute: "/experts",
    degradedUserMessage:
      "数字专家依赖桌面端本地 API 与本机模型引擎；本地服务未启动或模型未安装时不可用，绝不静默回退云端。",
    verificationStatus: "untested-gui-blocked",
  },
  "aidt-7step": {
    platform: "macos-desktop",
    capability: "aidt-7step",
    label: "AIDT 7 步工作流",
    supportTier: "offline-native",
    runtimeDependencies: ["aidt-engine", "ollama"],
    entryRoute: "/aidt",
    degradedUserMessage:
      "AIDT 7 步设计思维引擎支持纯离线原生运行；请先启动本地 Ollama 并安装所需本机模型。",
    verificationStatus: "synthetic-only",
  },
  "local-models-8": {
    platform: "macos-desktop",
    capability: "local-models-8",
    label: "本地 8 款模型",
    supportTier: "offline-native",
    runtimeDependencies: ["ollama", "local-model-store"],
    entryRoute: "/settings/models",
    degradedUserMessage:
      "本机 8 款本地模型完全离线运行且数据零外发；未检测到 Ollama 或未下载模型时请先在模型管理器中安装。",
    verificationStatus: "synthetic-only",
  },
  "cloud-models-abcd": {
    platform: "macos-desktop",
    capability: "cloud-models-abcd",
    label: "云端模型（A/B/C/D 策略）",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session"],
    entryRoute: "/settings/models",
    degradedUserMessage:
      "云端模型（A/B/C/D 策略）需要联网并完成显式云端授权；离线或未授权时已安全拦截，仅可使用本机模型。",
    verificationStatus: "synthetic-only",
  },
  "cloud-sync": {
    platform: "macos-desktop",
    capability: "cloud-sync",
    label: "云端同步",
    supportTier: "degraded-fallback",
    runtimeDependencies: ["cloud-api", "cloud-auth-session", "local-sync-queue"],
    entryRoute: "/settings/sync",
    degradedUserMessage:
      "当前离线或未登录云端，变更已安全暂存在本机队列，恢复联网并授权登录后将自动同步。",
    verificationStatus: "untested-gui-blocked",
  },
};

const WINDOWS_CELLS: Readonly<Record<PlatformCapabilityId, PlatformCapabilityCell>> = {
  skills: {
    platform: "windows-desktop",
    capability: "skills",
    label: "技能（Skills）",
    supportTier: "requires-local-api",
    runtimeDependencies: ["apps/api", "pglite", "skill-sandbox"],
    entryRoute: "/skills",
    degradedUserMessage:
      "Windows 桌面端尚未完成真机验证；本地 API 服务未就绪时，技能列表与执行已安全拦截，请先启动本地服务。",
    verificationStatus: "untested-no-windows-host",
  },
  mcp: {
    platform: "windows-desktop",
    capability: "mcp",
    label: "MCP 工具桥接",
    supportTier: "requires-local-api",
    runtimeDependencies: ["apps/api", "mcp-bridge"],
    entryRoute: "/mcp",
    degradedUserMessage:
      "Windows 桌面端尚未完成真机验证；MCP 工具桥接依赖本地 API 服务，服务未就绪时已安全拦截。",
    verificationStatus: "untested-no-windows-host",
  },
  "digital-experts": {
    platform: "windows-desktop",
    capability: "digital-experts",
    label: "数字专家（Digital Experts）",
    supportTier: "requires-local-api",
    runtimeDependencies: ["apps/api", "pglite", "ollama"],
    entryRoute: "/experts",
    degradedUserMessage:
      "Windows 桌面端尚未完成真机验证；数字专家依赖本地 API 与本机模型引擎，缺失时已安全拦截且不静默回退云端。",
    verificationStatus: "untested-no-windows-host",
  },
  "aidt-7step": {
    platform: "windows-desktop",
    capability: "aidt-7step",
    label: "AIDT 7 步工作流",
    supportTier: "offline-native",
    runtimeDependencies: ["aidt-engine", "ollama"],
    entryRoute: "/aidt",
    degradedUserMessage:
      "Windows 桌面端尚未完成真机验证；AIDT 7 步引擎设计为离线原生运行，请先确保本地 Ollama 与模型已就绪。",
    verificationStatus: "untested-no-windows-host",
  },
  "local-models-8": {
    platform: "windows-desktop",
    capability: "local-models-8",
    label: "本地 8 款模型",
    supportTier: "offline-native",
    runtimeDependencies: ["ollama", "local-model-store"],
    entryRoute: "/settings/models",
    degradedUserMessage:
      "Windows 桌面端尚未完成真机验证；本机 8 款模型设计为离线运行，未就绪时请在模型管理器中检查 Ollama 与权重。",
    verificationStatus: "untested-no-windows-host",
  },
  "cloud-models-abcd": {
    platform: "windows-desktop",
    capability: "cloud-models-abcd",
    label: "云端模型（A/B/C/D 策略）",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session"],
    entryRoute: "/settings/models",
    degradedUserMessage:
      "Windows 桌面端尚未完成真机验证；云端模型（A/B/C/D 策略）需要联网并显式授权，离线或未授权时已拦截。",
    verificationStatus: "untested-no-windows-host",
  },
  "cloud-sync": {
    platform: "windows-desktop",
    capability: "cloud-sync",
    label: "云端同步",
    supportTier: "degraded-fallback",
    runtimeDependencies: ["cloud-api", "cloud-auth-session", "local-sync-queue"],
    entryRoute: "/settings/sync",
    degradedUserMessage:
      "Windows 桌面端尚未完成真机验证；离线或未登录时变更暂存本机队列，恢复联网并登录后继续同步。",
    verificationStatus: "untested-no-windows-host",
  },
};

const BROWSER_CELLS: Readonly<Record<PlatformCapabilityId, PlatformCapabilityCell>> = {
  skills: {
    platform: "browser-web",
    capability: "skills",
    label: "技能（Skills）",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session", "skill-sandbox"],
    entryRoute: "/skills",
    degradedUserMessage:
      "浏览器端技能执行依赖云端 API 与登录授权；断网或未授权时不可用，如需离线使用请切换至桌面端。",
    verificationStatus: "synthetic-only",
  },
  mcp: {
    platform: "browser-web",
    capability: "mcp",
    label: "MCP 工具桥接",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session", "mcp-gateway"],
    entryRoute: "/mcp",
    degradedUserMessage:
      "浏览器端仅支持云端网关代理的 MCP 工具；断网或未授权时不可用，不支持直接连接本机 MCP 进程。",
    verificationStatus: "synthetic-only",
  },
  "digital-experts": {
    platform: "browser-web",
    capability: "digital-experts",
    label: "数字专家（Digital Experts）",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session"],
    entryRoute: "/experts",
    degradedUserMessage:
      "浏览器端数字专家依赖云端推理与登录态；离线或未授权时不可用，如需离线运行请切换至桌面端。",
    verificationStatus: "synthetic-only",
  },
  "aidt-7step": {
    platform: "browser-web",
    capability: "aidt-7step",
    label: "AIDT 7 步工作流",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session", "aidt-engine"],
    entryRoute: "/aidt",
    degradedUserMessage:
      "浏览器端 AIDT 7 步工作流依赖云端服务；断网或未授权时不可用，桌面端支持纯离线原生运行。",
    verificationStatus: "synthetic-only",
  },
  "local-models-8": {
    platform: "browser-web",
    capability: "local-models-8",
    label: "本地 8 款模型",
    supportTier: "not-implemented",
    runtimeDependencies: ["desktop-host", "ollama"],
    entryRoute: "/settings/models",
    degradedUserMessage:
      "浏览器端不支持运行本地 8 款模型（已安全拦截，绝不静默回退云端）；请使用桌面端或显式选择云端模型。",
    verificationStatus: "synthetic-only",
  },
  "cloud-models-abcd": {
    platform: "browser-web",
    capability: "cloud-models-abcd",
    label: "云端模型（A/B/C/D 策略）",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session"],
    entryRoute: "/settings/models",
    degradedUserMessage:
      "云端模型（A/B/C/D 策略）需要联网并完成显式云端授权；断网或未授权时已安全拦截。",
    verificationStatus: "synthetic-only",
  },
  "cloud-sync": {
    platform: "browser-web",
    capability: "cloud-sync",
    label: "云端同步",
    supportTier: "requires-cloud-service",
    runtimeDependencies: ["cloud-api", "cloud-auth-session"],
    entryRoute: "/settings/sync",
    degradedUserMessage:
      "浏览器端无本机离线同步队列；断网或未登录时无法同步，请恢复网络并重新登录。",
    verificationStatus: "synthetic-only",
  },
};

export const CROSS_PLATFORM_CAPABILITY_MATRIX: Readonly<
  Record<PlatformTarget, Readonly<Record<PlatformCapabilityId, PlatformCapabilityCell>>>
> = {
  "macos-desktop": MACOS_CELLS,
  "windows-desktop": WINDOWS_CELLS,
  "browser-web": BROWSER_CELLS,
};

function resolveSingleCell(
  cell: PlatformCapabilityCell,
  env: PlatformRuntimeEnv,
): ResolvedPlatformCapability {
  const requiresLocalModels = cell.runtimeDependencies.includes("ollama");

  switch (cell.supportTier) {
    case "not-implemented":
      return {
        ...cell,
        status: "unavailable",
        reasonCode: "PLATFORM_NOT_SUPPORTED",
        userHint: cell.degradedUserMessage,
      };

    case "offline-native":
      if (requiresLocalModels && !env.localModelsReady) {
        return {
          ...cell,
          status: "unavailable",
          reasonCode: "LOCAL_MODELS_NOT_READY",
          userHint: cell.degradedUserMessage,
        };
      }
      return {
        ...cell,
        status: "available",
        reasonCode: "READY_OFFLINE_NATIVE",
        userHint: "本机离线原生可用，无需联网，数据零外发。",
      };

    case "requires-local-api":
      // Fail closed when local Node API sidecar is unavailable — never claim ready.
      if (!env.localApiReady) {
        return {
          ...cell,
          status: "unavailable",
          reasonCode: "LOCAL_API_UNAVAILABLE",
          userHint: cell.degradedUserMessage,
        };
      }
      if (requiresLocalModels && !env.localModelsReady) {
        if (env.online && env.cloudAuthorized) {
          return {
            ...cell,
            status: "degraded",
            reasonCode: "LOCAL_MODELS_NOT_READY_CLOUD_EXPLICIT_ONLY",
            userHint:
              "本机模型未就绪，无法离线推理；仅在显式选择并授权云端模型时可降级运行（不会静默回退）。",
          };
        }
        return {
          ...cell,
          status: "unavailable",
          reasonCode: "LOCAL_MODELS_NOT_READY",
          userHint: cell.degradedUserMessage,
        };
      }
      if (cell.capability === "mcp" && !env.online) {
        return {
          ...cell,
          status: "degraded",
          reasonCode: "OFFLINE_LOCAL_ONLY_DEGRADED",
          userHint:
            "当前离线：本机 MCP 进程可用，但连接外部云端系统的 MCP 工具暂不可用。",
        };
      }
      return {
        ...cell,
        status: "available",
        reasonCode: "READY_LOCAL_API",
        userHint: "桌面端本地 API 服务已就绪，可正常运行。",
      };

    case "requires-cloud-service":
      if (!env.online) {
        return {
          ...cell,
          status: "unavailable",
          reasonCode: "OFFLINE_CLOUD_UNREACHABLE",
          userHint: cell.degradedUserMessage,
        };
      }
      if (!env.cloudAuthorized) {
        return {
          ...cell,
          status: "unavailable",
          reasonCode: "CLOUD_AUTH_REQUIRED",
          userHint: cell.degradedUserMessage,
        };
      }
      return {
        ...cell,
        status: "available",
        reasonCode: "READY_CLOUD_SERVICE",
        userHint: "云端服务已联网且显式授权就绪。",
      };

    case "degraded-fallback":
      if (!env.online) {
        return {
          ...cell,
          status: "degraded",
          reasonCode: "OFFLINE_STAGING_DEGRADED",
          userHint: cell.degradedUserMessage,
        };
      }
      if (!env.cloudAuthorized) {
        return {
          ...cell,
          status: "degraded",
          reasonCode: "CLOUD_AUTH_REQUIRED_STAGING_DEGRADED",
          userHint: cell.degradedUserMessage,
        };
      }
      return {
        ...cell,
        status: "available",
        reasonCode: "READY_CLOUD_SYNC",
        userHint: "云端同步已连接且授权就绪。",
      };
  }
}

/**
 * Pure, deterministic, fail-closed evaluator for a platform's full capability matrix.
 */
export function resolvePlatformCapabilities(
  platform: PlatformTarget,
  env: PlatformRuntimeEnv,
): readonly ResolvedPlatformCapability[] {
  const parsedPlatform = PlatformTargetSchema.parse(platform);
  const parsedEnv = PlatformRuntimeEnvSchema.parse(env);
  const platformRow = CROSS_PLATFORM_CAPABILITY_MATRIX[parsedPlatform];

  return PlatformCapabilityIdSchema.options.map((capabilityId) =>
    resolveSingleCell(platformRow[capabilityId], parsedEnv),
  );
}

export interface PlatformCapabilitySummary {
  readonly total: number;
  readonly available: number;
  readonly degraded: number;
  readonly unavailable: number;
  readonly untestedWindowsCount: number;
  readonly untestedGuiCount: number;
  readonly syntheticOnlyCount: number;
  readonly hasAnyGap: boolean;
}

export function summarizePlatformCapabilities(
  resolved: readonly ResolvedPlatformCapability[],
): PlatformCapabilitySummary {
  let available = 0;
  let degraded = 0;
  let unavailable = 0;
  let untestedWindowsCount = 0;
  let untestedGuiCount = 0;
  let syntheticOnlyCount = 0;

  for (const item of resolved) {
    if (item.status === "available") available += 1;
    else if (item.status === "degraded") degraded += 1;
    else unavailable += 1;

    if (item.verificationStatus === "untested-no-windows-host") {
      untestedWindowsCount += 1;
    } else if (item.verificationStatus === "untested-gui-blocked") {
      untestedGuiCount += 1;
    } else {
      syntheticOnlyCount += 1;
    }
  }

  return {
    total: resolved.length,
    available,
    degraded,
    unavailable,
    untestedWindowsCount,
    untestedGuiCount,
    syntheticOnlyCount,
    hasAnyGap: degraded > 0 || unavailable > 0 || untestedWindowsCount > 0,
  };
}
