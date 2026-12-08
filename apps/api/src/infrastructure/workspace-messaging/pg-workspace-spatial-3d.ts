import { randomUUID } from "node:crypto";
import { AvatarConfig, SpatialOfficeConfig } from "@repo/contracts/workspace-spatial-3d";
import type { DatabasePort } from "../../application/ports/database.port";
import {
  DEFAULT_AVATAR,
  defaultSpaceConfig,
  designSpatialOfficeWithAi,
  type WorkspaceSpatial3dService,
} from "../../application/workspace-messaging/spatial-3d";
import type { WorkspacePresenceRegistry } from "../../application/workspace-messaging/presence-registry";
import type { Principal } from "../../domain/principal";

export class PgWorkspaceSpatial3d implements WorkspaceSpatial3dService {
  constructor(
    private readonly db: DatabasePort,
    private readonly presence: WorkspacePresenceRegistry,
  ) {}

  async getAvatar(actor: Principal, targetUserId: string): Promise<AvatarConfig> {
    return this.db.withTenant(actor.orgId, async (session) => {
      const { rows } = await session.query<{ config: unknown; updated_at: Date }>(
        "SELECT config, updated_at FROM workspace_user_avatars WHERE org_id = $1 AND user_id = $2",
        [actor.orgId, targetUserId],
      );
      if (!rows[0]) return { ...DEFAULT_AVATAR, userId: targetUserId };
      return AvatarConfig.parse({
        ...(typeof rows[0].config === "object" && rows[0].config !== null ? rows[0].config : {}),
        userId: targetUserId,
        updatedAt: rows[0].updated_at.toISOString(),
      });
    });
  }

  async saveMyAvatar(actor: Principal, input: Omit<AvatarConfig, "userId" | "updatedAt">): Promise<AvatarConfig> {
    const validated = AvatarConfig.omit({ userId: true, updatedAt: true }).parse(input);
    return this.db.withTenant(actor.orgId, async (session) => {
      const { rows } = await session.query<{ updated_at: Date }>(
        `INSERT INTO workspace_user_avatars (org_id, user_id, config, updated_at)
         VALUES ($1, $2, $3::jsonb, now())
         ON CONFLICT (org_id, user_id) DO UPDATE SET config = EXCLUDED.config, updated_at = now()
         RETURNING updated_at`,
        [actor.orgId, actor.userId, JSON.stringify(validated)],
      );
      return AvatarConfig.parse({
        ...validated,
        userId: actor.userId,
        updatedAt: rows[0]!.updated_at.toISOString(),
      });
    });
  }

  async getSpaceConfig(actor: Principal, scopeKind: "personal" | "room", scopeId: string): Promise<SpatialOfficeConfig> {
    return this.db.withTenant(actor.orgId, async (session) => {
      const { rows } = await session.query<{ space_config_id: string; config: unknown; updated_at: Date }>(
        `SELECT space_config_id, config, updated_at FROM workspace_3d_spaces
          WHERE org_id = $1 AND scope_kind = $2 AND scope_id = $3`,
        [actor.orgId, scopeKind, scopeId],
      );
      if (!rows[0]) return defaultSpaceConfig(scopeKind, scopeId);
      return SpatialOfficeConfig.parse({
        ...(typeof rows[0].config === "object" && rows[0].config !== null ? rows[0].config : {}),
        spaceConfigId: rows[0].space_config_id,
        scopeKind,
        scopeId,
        updatedAt: rows[0].updated_at.toISOString(),
      });
    });
  }

  async saveSpaceConfig(
    actor: Principal,
    input: Omit<SpatialOfficeConfig, "spaceConfigId" | "updatedAt">,
  ): Promise<SpatialOfficeConfig> {
    const validated = SpatialOfficeConfig.omit({ spaceConfigId: true, updatedAt: true }).parse(input);
    const saved = await this.db.withTenant(actor.orgId, async (session) => {
      const spaceConfigId = randomUUID();
      const { rows } = await session.query<{ space_config_id: string; updated_at: Date }>(
        `INSERT INTO workspace_3d_spaces
           (org_id, space_config_id, scope_kind, scope_id, template_id, custom_name, config, updated_by_user_id, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, now())
         ON CONFLICT (org_id, scope_kind, scope_id) DO UPDATE SET
           template_id = EXCLUDED.template_id,
           custom_name = EXCLUDED.custom_name,
           config = EXCLUDED.config,
           updated_by_user_id = EXCLUDED.updated_by_user_id,
           updated_at = now()
         RETURNING space_config_id, updated_at`,
        [
          actor.orgId,
          spaceConfigId,
          validated.scopeKind,
          validated.scopeId,
          validated.templateId,
          validated.customName,
          JSON.stringify(validated),
          actor.userId,
        ],
      );
      return SpatialOfficeConfig.parse({
        ...validated,
        spaceConfigId: rows[0]!.space_config_id,
        updatedAt: rows[0]!.updated_at.toISOString(),
      });
    });

    if (validated.scopeKind === "room") {
      this.presence.emit(actor.orgId, {
        type: "huddle-signal",
        roomId: validated.scopeId,
        fromUserId: actor.userId,
        signalType: "media",
        payload: { spaceUpdated: true, templateId: validated.templateId },
      });
    }
    return saved;
  }

  async aiDesignSpace(actor: Principal, scopeKind: "personal" | "room", scopeId: string, prompt: string) {
    const { config, rationale } = designSpatialOfficeWithAi(scopeKind, scopeId, prompt);
    const saved = await this.saveSpaceConfig(actor, config);
    return { config: saved, rationale };
  }
}
