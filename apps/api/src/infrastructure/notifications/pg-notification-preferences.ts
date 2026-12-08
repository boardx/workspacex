import { NotificationPreferences } from "@repo/contracts/notifications";
import type { DatabasePort } from "../../application/ports/database.port";
import type { NotificationViewer } from "../../application/notifications/notification-center";
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferencesStore } from "../../application/notifications/preferences";

interface PrefRow {
  dnd_enabled: boolean;
  dnd_until: Date | null;
  desktop_enabled: boolean;
  sound_enabled: boolean;
  muted_kinds: string[];
}

export class PgNotificationPreferences implements NotificationPreferencesStore {
  constructor(private readonly db: DatabasePort) {}

  async get(viewer: NotificationViewer): Promise<NotificationPreferences> {
    return this.db.withTenant(viewer.orgId, async (s) => {
      const result = await s.query<PrefRow>(
        `SELECT dnd_enabled, dnd_until, desktop_enabled, sound_enabled, muted_kinds
           FROM workspace_notification_preferences
          WHERE org_id = $1 AND user_id = $2`,
        [viewer.orgId, viewer.userId],
      );
      const row = result.rows[0];
      if (!row) return DEFAULT_NOTIFICATION_PREFERENCES;
      return NotificationPreferences.parse({
        dndEnabled: row.dnd_enabled,
        dndUntil: row.dnd_until ? row.dnd_until.toISOString() : null,
        desktopEnabled: row.desktop_enabled,
        soundEnabled: row.sound_enabled,
        mutedKinds: row.muted_kinds ?? [],
      });
    });
  }

  async update(viewer: NotificationViewer, raw: NotificationPreferences): Promise<NotificationPreferences> {
    const input = NotificationPreferences.parse(raw);
    return this.db.withTenant(viewer.orgId, async (s) => {
      await s.query(
        `INSERT INTO workspace_notification_preferences
           (org_id, user_id, dnd_enabled, dnd_until, desktop_enabled, sound_enabled, muted_kinds, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (org_id, user_id) DO UPDATE SET
           dnd_enabled = EXCLUDED.dnd_enabled,
           dnd_until = EXCLUDED.dnd_until,
           desktop_enabled = EXCLUDED.desktop_enabled,
           sound_enabled = EXCLUDED.sound_enabled,
           muted_kinds = EXCLUDED.muted_kinds,
           updated_at = now()`,
        [viewer.orgId, viewer.userId, input.dndEnabled, input.dndUntil, input.desktopEnabled, input.soundEnabled, input.mutedKinds],
      );
      return input;
    });
  }
}
