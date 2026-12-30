import { NotificationPreferences } from "@repo/contracts/notifications";
import type { DatabasePort } from "../../application/ports/database.port";
import type { NotificationViewer } from "../../application/notifications/notification-center";
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferencesStore } from "../../application/notifications/preferences";

interface PrefRow {
  dnd_enabled: boolean;
  dnd_until: Date | null;
  desktop_enabled: boolean;
  sound_enabled: boolean;
  muted_kinds: string[] | null;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: number;
  quiet_hours_end?: number;
  allow_urgent_breakthrough?: boolean;
  email_mode?: string;
  email_kinds?: string[] | null;
  snoozed_until_by_id?: Record<string, string> | null;
  saved_ids?: string[] | null;
}

export class PgNotificationPreferences implements NotificationPreferencesStore {
  constructor(private readonly db: DatabasePort) {}

  async get(viewer: NotificationViewer): Promise<NotificationPreferences> {
    return this.db.withTenant(viewer.orgId, async (s) => {
      const result = await s.query<PrefRow>(
        `SELECT dnd_enabled, dnd_until, desktop_enabled, sound_enabled, muted_kinds,
                quiet_hours_enabled, quiet_hours_start, quiet_hours_end,
                allow_urgent_breakthrough, email_mode, email_kinds,
                snoozed_until_by_id, saved_ids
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
        ...(row.quiet_hours_enabled !== undefined ? { quietHoursEnabled: row.quiet_hours_enabled } : {}),
        ...(row.quiet_hours_start !== undefined ? { quietHoursStart: Number(row.quiet_hours_start) } : {}),
        ...(row.quiet_hours_end !== undefined ? { quietHoursEnd: Number(row.quiet_hours_end) } : {}),
        ...(row.allow_urgent_breakthrough !== undefined ? { allowUrgentBreakthrough: row.allow_urgent_breakthrough } : {}),
        ...(row.email_mode !== undefined ? { emailMode: row.email_mode } : {}),
        ...(row.email_kinds !== undefined && row.email_kinds !== null ? { emailKinds: row.email_kinds } : {}),
        ...(row.snoozed_until_by_id && typeof row.snoozed_until_by_id === "object"
          ? { snoozedUntilById: row.snoozed_until_by_id }
          : {}),
        ...(Array.isArray(row.saved_ids) ? { savedIds: row.saved_ids } : {}),
      });
    });
  }

  async update(viewer: NotificationViewer, raw: NotificationPreferences): Promise<NotificationPreferences> {
    const input = NotificationPreferences.parse(raw);
    return this.db.withTenant(viewer.orgId, async (s) => {
      await s.query(
        `INSERT INTO workspace_notification_preferences
           (org_id, user_id, dnd_enabled, dnd_until, desktop_enabled, sound_enabled, muted_kinds,
            quiet_hours_enabled, quiet_hours_start, quiet_hours_end,
            allow_urgent_breakthrough, email_mode, email_kinds,
            snoozed_until_by_id, saved_ids, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, now())
         ON CONFLICT (org_id, user_id) DO UPDATE SET
           dnd_enabled = EXCLUDED.dnd_enabled,
           dnd_until = EXCLUDED.dnd_until,
           desktop_enabled = EXCLUDED.desktop_enabled,
           sound_enabled = EXCLUDED.sound_enabled,
           muted_kinds = EXCLUDED.muted_kinds,
           quiet_hours_enabled = EXCLUDED.quiet_hours_enabled,
           quiet_hours_start = EXCLUDED.quiet_hours_start,
           quiet_hours_end = EXCLUDED.quiet_hours_end,
           allow_urgent_breakthrough = EXCLUDED.allow_urgent_breakthrough,
           email_mode = EXCLUDED.email_mode,
           email_kinds = EXCLUDED.email_kinds,
           snoozed_until_by_id = EXCLUDED.snoozed_until_by_id,
           saved_ids = EXCLUDED.saved_ids,
           updated_at = now()`,
        [
          viewer.orgId,
          viewer.userId,
          input.dndEnabled,
          input.dndUntil,
          input.desktopEnabled,
          input.soundEnabled,
          input.mutedKinds,
          input.quietHoursEnabled,
          input.quietHoursStart,
          input.quietHoursEnd,
          input.allowUrgentBreakthrough,
          input.emailMode,
          input.emailKinds,
          JSON.stringify(input.snoozedUntilById),
          input.savedIds,
        ],
      );
      return input;
    });
  }
}
