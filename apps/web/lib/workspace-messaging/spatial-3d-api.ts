import { workspaceSpatial3d as S } from "@repo/contracts";
import { findSteelcaseSpace } from "@repo/contracts/steelcase-spaces";
import { apiRequest } from "@/lib/api-client";

const ops = S.spatialOperations;

export type AvatarConfig = S.AvatarConfig;
export type SpatialOfficeConfig = S.SpatialOfficeConfig;
export type SpatialMonitorConfig = S.SpatialMonitorConfig;
export type SpatialPropPlacement = S.SpatialPropPlacement;
export type MonitorDataSource = S.MonitorDataSource;

export async function readMyAvatar(sessionToken: string): Promise<AvatarConfig> {
  try {
    const res = await apiRequest<unknown>(ops.getMyAvatar.path, { sessionToken });
    return ops.getMyAvatar.out.parse(res);
  } catch {
    return S.AvatarConfig.parse({});
  }
}

export async function saveMyAvatar(
  sessionToken: string,
  input: Omit<AvatarConfig, "userId" | "updatedAt">,
): Promise<AvatarConfig> {
  const res = await apiRequest<unknown>(ops.saveMyAvatar.path, {
    method: "PUT",
    sessionToken,
    body: ops.saveMyAvatar.in.parse(input),
  });
  return ops.saveMyAvatar.out.parse(res);
}

export async function readUserAvatar(sessionToken: string, userId: string): Promise<AvatarConfig> {
  try {
    const path = ops.getUserAvatar.path.replace(":userId", encodeURIComponent(userId));
    const res = await apiRequest<unknown>(path, { sessionToken });
    return ops.getUserAvatar.out.parse(res);
  } catch {
    return S.AvatarConfig.parse({ userId });
  }
}

export async function readSpaceConfig(
  sessionToken: string,
  scopeKind: "personal" | "room",
  scopeId: string,
): Promise<SpatialOfficeConfig> {
  try {
    const path = ops.getSpaceConfig.path
      .replace(":scopeKind", encodeURIComponent(scopeKind))
      .replace(":scopeId", encodeURIComponent(scopeId));
    const res = await apiRequest<unknown>(path, { sessionToken });
    return ops.getSpaceConfig.out.parse(res);
  } catch {
    const tpl = findSteelcaseSpace(scopeKind === "personal" ? "sc-02-nordic-deep-desk" : "sc-07-warm-timber-studio");
    return S.SpatialOfficeConfig.parse({
      scopeKind,
      scopeId,
      templateId: tpl.templateId,
      customName: tpl.name,
      ambientLighting: "daylight",
      monitors: [...tpl.defaultMonitors],
      props: [...tpl.defaultProps],
      aiHostEnabled: true,
      socialRadiusMeters: 3.2,
    });
  }
}

export async function saveSpaceConfig(
  sessionToken: string,
  input: Omit<SpatialOfficeConfig, "spaceConfigId" | "updatedAt">,
): Promise<SpatialOfficeConfig> {
  const path = ops.saveSpaceConfig.path
    .replace(":scopeKind", encodeURIComponent(input.scopeKind))
    .replace(":scopeId", encodeURIComponent(input.scopeId));
  const res = await apiRequest<unknown>(path, {
    method: "PUT",
    sessionToken,
    body: ops.saveSpaceConfig.in.parse(input),
  });
  return ops.saveSpaceConfig.out.parse(res);
}

export async function aiDesignSpatialOffice(
  sessionToken: string,
  scopeKind: "personal" | "room",
  scopeId: string,
  prompt: string,
): Promise<{ config: SpatialOfficeConfig; rationale: string }> {
  const res = await apiRequest<unknown>(ops.aiDesignSpace.path, {
    method: "POST",
    sessionToken,
    body: ops.aiDesignSpace.in.parse({ scopeKind, scopeId, prompt }),
  });
  return ops.aiDesignSpace.out.parse(res);
}
