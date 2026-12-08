import { Body, Controller, Get, Inject, Param, Post, Put } from "@nestjs/common";
import { workspaceSpatial3d as S } from "@repo/contracts";
import {
  WORKSPACE_SPATIAL_3D,
  type WorkspaceSpatial3dService,
} from "../../application/workspace-messaging/spatial-3d";
import type { Principal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

const ops = S.spatialOperations;

@Controller()
export class WorkspaceSpatial3dController {
  constructor(@Inject(WORKSPACE_SPATIAL_3D) private readonly spatial: WorkspaceSpatial3dService) {}

  @Get(ops.getMyAvatar.path)
  getMyAvatar(@CurrentPrincipal() principal: Principal) {
    return this.spatial.getAvatar(principal, principal.userId);
  }

  @Put(ops.saveMyAvatar.path)
  saveMyAvatar(@CurrentPrincipal() principal: Principal, @Body() body: Record<string, unknown>) {
    const parsed = ops.saveMyAvatar.in.parse(body ?? {});
    return this.spatial.saveMyAvatar(principal, parsed);
  }

  @Get(ops.getUserAvatar.path)
  getUserAvatar(@CurrentPrincipal() principal: Principal, @Param("userId") userId: string) {
    const parsed = ops.getUserAvatar.in.parse({ userId });
    return this.spatial.getAvatar(principal, parsed.userId);
  }

  @Get(ops.getSpaceConfig.path)
  getSpaceConfig(
    @CurrentPrincipal() principal: Principal,
    @Param("scopeKind") scopeKind: string,
    @Param("scopeId") scopeId: string,
  ) {
    const parsed = ops.getSpaceConfig.in.parse({ scopeKind, scopeId });
    return this.spatial.getSpaceConfig(principal, parsed.scopeKind, parsed.scopeId);
  }

  @Put(ops.saveSpaceConfig.path)
  saveSpaceConfig(
    @CurrentPrincipal() principal: Principal,
    @Param("scopeKind") scopeKind: string,
    @Param("scopeId") scopeId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = ops.saveSpaceConfig.in.parse({ ...body, scopeKind, scopeId });
    return this.spatial.saveSpaceConfig(principal, parsed);
  }

  @Post(ops.aiDesignSpace.path)
  aiDesignSpace(@CurrentPrincipal() principal: Principal, @Body() body: Record<string, unknown>) {
    const parsed = ops.aiDesignSpace.in.parse(body ?? {});
    return this.spatial.aiDesignSpace(principal, parsed.scopeKind, parsed.scopeId, parsed.prompt);
  }
}
