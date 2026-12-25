import type { DatabasePort } from "../../application/ports/database.port";
import type { ServiceAlertSettings, ServiceAlertSettingsPort } from "../../application/system/service-alert-settings";
import type { ServiceStatusObserver } from "../../application/system/uptime-ports";
import type { TransactionalMailConfig } from "../notifications/cloudflare-transactional-email-transport";
import { recipientHash, type PgServiceAlerts } from "./pg-service-alerts";

function deploymentOrigin(url: string | undefined): string | null {
  try {
    const parsed = new URL(url ?? "");
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

/** The trusted deployment URL, never a request Host or probe URL, selects the recipients. */
export class ConfiguredServiceAlerts implements ServiceStatusObserver, ServiceAlertSettingsPort {
  private readonly origin: string | null;

  constructor(
    private readonly db: DatabasePort,
    private readonly alerts: Pick<PgServiceAlerts, "observe">,
    private readonly mail: TransactionalMailConfig,
    publicUrl = process.env.APP_PUBLIC_URL,
  ) {
    this.origin = deploymentOrigin(publicUrl);
  }

  private async recipients(): Promise<string[]> {
    if (!this.origin) return [];
    return this.db.withoutTenant(async (s) => {
      const result = await s.query<{ recipients: string[] }>(
        "SELECT recipients FROM service_alert_settings WHERE origin = $1", [this.origin],
      );
      return result.rows[0]?.recipients ?? [];
    });
  }

  async observe(input: Parameters<ServiceStatusObserver["observe"]>[0]): Promise<void> {
    if (!this.origin) return;
    const recipients = await this.recipients();
    if (recipients.length) await this.alerts.observe({ ...input, recipients, origin: this.origin });
  }

  async get(): Promise<ServiceAlertSettings> {
    const recipients = await this.recipients();
    // Inspect lazy configuration without sending a test email or disclosing credentials.
    let mailConfigured = false;
    try {
      mailConfigured = Boolean(this.mail.accountId && this.mail.apiToken && this.mail.mailFrom);
    } catch {
      // A missing or invalid optional mail configuration must not block the dashboard.
    }
    const hashes = recipients.map(recipientHash);
    const stats = hashes.length ? await this.db.withoutTenant(async s => {
      const { rows } = await s.query<{ retries: number; last_at: string | null }>(
        `SELECT count(*) FILTER (WHERE state ? 'retry')::int AS retries,
                max((state->>'lastAt')::bigint) AS last_at
           FROM service_alert_states WHERE origin=$1 AND recipient_hash=ANY($2::text[])`,
        [this.origin, hashes],
      );
      return rows[0];
    }) : undefined;
    return {
      recipients, mailConfigured, monitoringConfigured: this.origin !== null,
      pendingRetries: stats?.retries ?? 0,
      lastObservedAt: stats?.last_at ? new Date(Number(stats.last_at)).toISOString() : null,
    };
  }

  async set(recipients: readonly string[]): Promise<ServiceAlertSettings> {
    if (!this.origin) throw new Error("No public service origin configured");
    const unique = [...new Set(recipients)];
    await this.db.withoutTenant(async s => {
      await s.query(
        `INSERT INTO service_alert_settings (origin, recipients) VALUES ($1,$2)
         ON CONFLICT (origin) DO UPDATE SET recipients=excluded.recipients, updated_at=now()`,
        [this.origin, unique],
      );
      // Re-subscribing must not revive a stale recovery or suppress a new incident.
      await s.query(
        `UPDATE service_alert_states SET state='{}'::jsonb
         WHERE origin=$1 AND NOT (recipient_hash=ANY($2::text[])) AND state <> '{}'::jsonb`,
        [this.origin, unique.map(recipientHash)],
      );
    });
    return this.get();
  }
}
