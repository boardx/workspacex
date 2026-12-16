import { describe, expect, it } from "vitest";
import {
  CAPABILITY_TO_DUAL_ENTRY_FEATURE,
  CROSS_PLATFORM_CAPABILITY_MATRIX,
  CrossPlatformEntryModeSchema,
  ENTRY_MODE_LABELS,
  PlatformCapabilityCellSchema,
  PlatformCapabilityIdSchema,
  PlatformTargetSchema,
  ResolvedPlatformCapabilitySchema,
  inferDefaultPlatformForEntryMode,
  platformToDualEntrySurface,
  resolvePlatformCapabilities,
  summarizePlatformCapabilities,
  type PlatformCapabilityId,
  type PlatformRuntimeEnv,
  type ResolvedPlatformCapability,
} from "../src/cross-platform-capability-matrix";

function byCapability(
  items: readonly ResolvedPlatformCapability[],
): Record<PlatformCapabilityId, ResolvedPlatformCapability> {
  const map = {} as Record<PlatformCapabilityId, ResolvedPlatformCapability>;
  for (const item of items) {
    ResolvedPlatformCapabilitySchema.parse(item);
    map[item.capability] = item;
  }
  return map;
}

describe("CROSS_PLATFORM_CAPABILITY_MATRIX completeness & honesty", () => {
  it("defines every platform × capability cell (3 × 7 = 21 cells) conforming to strict schema", () => {
    let cellCount = 0;
    for (const platform of PlatformTargetSchema.options) {
      const row = CROSS_PLATFORM_CAPABILITY_MATRIX[platform];
      expect(row).toBeDefined();
      for (const capability of PlatformCapabilityIdSchema.options) {
        const cell = row[capability];
        expect(cell).toBeDefined();
        const parsed = PlatformCapabilityCellSchema.parse(cell);
        expect(parsed.platform).toBe(platform);
        expect(parsed.capability).toBe(capability);
        expect(parsed.runtimeDependencies.length).toBeGreaterThan(0);
        expect(parsed.degradedUserMessage.trim().length).toBeGreaterThan(0);
        cellCount += 1;
      }
    }
    expect(cellCount).toBe(21);
  });

  it("Windows explicitly reports untested-no-windows-host on every capability cell", () => {
    const fullEnv: PlatformRuntimeEnv = {
      online: true,
      localApiReady: true,
      localModelsReady: true,
      cloudAuthorized: true,
    };
    const resolved = resolvePlatformCapabilities("windows-desktop", fullEnv);
    expect(resolved).toHaveLength(7);

    for (const item of resolved) {
      expect(item.verificationStatus).toBe("untested-no-windows-host");
      expect(item.degradedUserMessage).toContain("Windows");
    }

    const summary = summarizePlatformCapabilities(resolved);
    expect(summary.untestedWindowsCount).toBe(7);
    // Must NEVER report zero gaps when Windows has not been verified on a real host.
    expect(summary.hasAnyGap).toBe(true);
  });

  it("aligns entry modes and dual-entry surface/feature mappings", () => {
    for (const mode of CrossPlatformEntryModeSchema.options) {
      expect(ENTRY_MODE_LABELS[mode].length).toBeGreaterThan(0);
    }
    expect(inferDefaultPlatformForEntryMode("browser-cloud")).toBe("browser-web");
    expect(inferDefaultPlatformForEntryMode("desktop-local", "macos")).toBe("macos-desktop");
    expect(inferDefaultPlatformForEntryMode("desktop-hybrid", "windows")).toBe("windows-desktop");
    expect(inferDefaultPlatformForEntryMode("embedded-aidt", "macos")).toBe("macos-desktop");
    expect(inferDefaultPlatformForEntryMode("standalone-aidt", "windows")).toBe("windows-desktop");

    expect(platformToDualEntrySurface("browser-web")).toBe("browser");
    expect(platformToDualEntrySurface("macos-desktop")).toBe("desktop");
    expect(platformToDualEntrySurface("windows-desktop")).toBe("desktop");

    expect(CAPABILITY_TO_DUAL_ENTRY_FEATURE.skills).toBe("skill");
    expect(CAPABILITY_TO_DUAL_ENTRY_FEATURE.mcp).toBe("mcp");
    expect(CAPABILITY_TO_DUAL_ENTRY_FEATURE["digital-experts"]).toBe("digital-expert");
    expect(CAPABILITY_TO_DUAL_ENTRY_FEATURE["aidt-7step"]).toBe("aidt");
  });
});

describe("resolvePlatformCapabilities — offline & fail-closed guarantees", () => {
  it("offline mode on desktop keeps offline-native & local-API ready while degrading/blocking cloud-dependent capabilities cleanly", () => {
    const offlineDesktopEnv: PlatformRuntimeEnv = {
      online: false,
      localApiReady: true,
      localModelsReady: true,
      cloudAuthorized: false,
    };

    for (const platform of ["macos-desktop", "windows-desktop"] as const) {
      const resolved = resolvePlatformCapabilities(platform, offlineDesktopEnv);
      const map = byCapability(resolved);

      expect(map["aidt-7step"].status).toBe("available");
      expect(map["aidt-7step"].reasonCode).toBe("READY_OFFLINE_NATIVE");

      expect(map["local-models-8"].status).toBe("available");
      expect(map["local-models-8"].reasonCode).toBe("READY_OFFLINE_NATIVE");

      expect(map.skills.status).toBe("available");
      expect(map.skills.reasonCode).toBe("READY_LOCAL_API");

      expect(map["digital-experts"].status).toBe("available");
      expect(map["digital-experts"].reasonCode).toBe("READY_LOCAL_API");

      expect(map.mcp.status).toBe("degraded");
      expect(map.mcp.reasonCode).toBe("OFFLINE_LOCAL_ONLY_DEGRADED");

      expect(map["cloud-sync"].status).toBe("degraded");
      expect(map["cloud-sync"].reasonCode).toBe("OFFLINE_STAGING_DEGRADED");

      expect(map["cloud-models-abcd"].status).toBe("unavailable");
      expect(map["cloud-models-abcd"].reasonCode).toBe("OFFLINE_CLOUD_UNREACHABLE");
    }
  });

  it("missing local API fails closed for Skills, MCP, and Digital Experts instead of silently claiming ready", () => {
    const missingLocalApiEnv: PlatformRuntimeEnv = {
      online: true,
      localApiReady: false,
      localModelsReady: true,
      cloudAuthorized: true,
    };

    for (const platform of ["macos-desktop", "windows-desktop"] as const) {
      const resolved = resolvePlatformCapabilities(platform, missingLocalApiEnv);
      const map = byCapability(resolved);

      for (const localApiCap of ["skills", "mcp", "digital-experts"] as const) {
        expect(map[localApiCap].status).toBe("unavailable");
        expect(map[localApiCap].reasonCode).toBe("LOCAL_API_UNAVAILABLE");
        expect(map[localApiCap].userHint).toBe(map[localApiCap].degradedUserMessage);
      }

      // True-offline native capabilities remain available when local models are ready.
      expect(map["aidt-7step"].status).toBe("available");
      expect(map["local-models-8"].status).toBe("available");

      const summary = summarizePlatformCapabilities(resolved);
      expect(summary.unavailable).toBe(3);
      expect(summary.hasAnyGap).toBe(true);
    }
  });

  it("missing local models fails closed for offline-native capabilities and never silently falls back to cloud", () => {
    const noLocalModelsOffline: PlatformRuntimeEnv = {
      online: false,
      localApiReady: true,
      localModelsReady: false,
      cloudAuthorized: false,
    };
    const offlineMap = byCapability(
      resolvePlatformCapabilities("macos-desktop", noLocalModelsOffline),
    );
    expect(offlineMap["aidt-7step"].status).toBe("unavailable");
    expect(offlineMap["aidt-7step"].reasonCode).toBe("LOCAL_MODELS_NOT_READY");
    expect(offlineMap["local-models-8"].status).toBe("unavailable");
    expect(offlineMap["local-models-8"].reasonCode).toBe("LOCAL_MODELS_NOT_READY");
    expect(offlineMap["digital-experts"].status).toBe("unavailable");
    expect(offlineMap["digital-experts"].reasonCode).toBe("LOCAL_MODELS_NOT_READY");

    const noLocalModelsOnlineAuth: PlatformRuntimeEnv = {
      online: true,
      localApiReady: true,
      localModelsReady: false,
      cloudAuthorized: true,
    };
    const onlineMap = byCapability(
      resolvePlatformCapabilities("macos-desktop", noLocalModelsOnlineAuth),
    );
    expect(onlineMap["aidt-7step"].status).toBe("unavailable");
    expect(onlineMap["local-models-8"].status).toBe("unavailable");
    expect(onlineMap["digital-experts"].status).toBe("degraded");
    expect(onlineMap["digital-experts"].reasonCode).toBe(
      "LOCAL_MODELS_NOT_READY_CLOUD_EXPLICIT_ONLY",
    );
  });

  it("browser-web fails closed for local-models-8 even when all flags are true, and blocks all 7 capabilities when offline", () => {
    const allTrueEnv: PlatformRuntimeEnv = {
      online: true,
      localApiReady: true,
      localModelsReady: true,
      cloudAuthorized: true,
    };
    const browserOnline = byCapability(
      resolvePlatformCapabilities("browser-web", allTrueEnv),
    );
    expect(browserOnline["local-models-8"].status).toBe("unavailable");
    expect(browserOnline["local-models-8"].reasonCode).toBe("PLATFORM_NOT_SUPPORTED");
    for (const cloudCap of [
      "skills",
      "mcp",
      "digital-experts",
      "aidt-7step",
      "cloud-models-abcd",
      "cloud-sync",
    ] as const) {
      expect(browserOnline[cloudCap].status).toBe("available");
      expect(browserOnline[cloudCap].reasonCode).toBe("READY_CLOUD_SERVICE");
    }

    const browserOffline = byCapability(
      resolvePlatformCapabilities("browser-web", {
        ...allTrueEnv,
        online: false,
      }),
    );
    expect(browserOffline["local-models-8"].status).toBe("unavailable");
    expect(browserOffline["local-models-8"].reasonCode).toBe("PLATFORM_NOT_SUPPORTED");
    for (const cloudCap of [
      "skills",
      "mcp",
      "digital-experts",
      "aidt-7step",
      "cloud-models-abcd",
      "cloud-sync",
    ] as const) {
      expect(browserOffline[cloudCap].status).toBe("unavailable");
      expect(browserOffline[cloudCap].reasonCode).toBe("OFFLINE_CLOUD_UNREACHABLE");
    }
  });

  it("unauthenticated cloud fails closed for cloud services and degrades desktop cloud-sync to staging", () => {
    const onlineUnauthEnv: PlatformRuntimeEnv = {
      online: true,
      localApiReady: true,
      localModelsReady: true,
      cloudAuthorized: false,
    };

    const macMap = byCapability(
      resolvePlatformCapabilities("macos-desktop", onlineUnauthEnv),
    );
    expect(macMap["cloud-models-abcd"].status).toBe("unavailable");
    expect(macMap["cloud-models-abcd"].reasonCode).toBe("CLOUD_AUTH_REQUIRED");
    expect(macMap["cloud-sync"].status).toBe("degraded");
    expect(macMap["cloud-sync"].reasonCode).toBe("CLOUD_AUTH_REQUIRED_STAGING_DEGRADED");

    const browserMap = byCapability(
      resolvePlatformCapabilities("browser-web", onlineUnauthEnv),
    );
    expect(browserMap.skills.status).toBe("unavailable");
    expect(browserMap.skills.reasonCode).toBe("CLOUD_AUTH_REQUIRED");
    expect(browserMap["cloud-sync"].status).toBe("unavailable");
    expect(browserMap["cloud-sync"].reasonCode).toBe("CLOUD_AUTH_REQUIRED");
  });

  it("rejects invalid platform or malformed runtime environment (fail-closed validation)", () => {
    expect(() =>
      resolvePlatformCapabilities("linux-desktop" as never, {
        online: true,
        localApiReady: true,
        localModelsReady: true,
        cloudAuthorized: true,
      }),
    ).toThrow();

    expect(() =>
      resolvePlatformCapabilities("macos-desktop", {
        online: true,
        localApiReady: true,
        localModelsReady: true,
        cloudAuthorized: true,
        unexpectedFlag: true,
      } as never),
    ).toThrow();
  });
});
