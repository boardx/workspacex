import { createHash, randomUUID } from "node:crypto";
import { TransactionalMailError, type TransactionalMailTransport } from "../../application/notifications/transactional-mail-ports";
import type { DatabasePort } from "../../application/ports/database.port";
import type { LoggerPort } from "../../application/ports/logger.port";
import { finishAlert, observeAlert, serviceAlertMail, type AlertState, type ServiceAlertObservation } from "../../application/system/service-alerts";

export function recipientHash(to: string): string {
  return createHash("sha256").update(to.trim().toLowerCase()).digest("hex");
}

export class PgServiceAlerts {
  constructor(
    private readonly db: DatabasePort,
    private readonly mail: TransactionalMailTransport,
    private readonly logger: LoggerPort,
  ) {}

  async observe(input: ServiceAlertObservation): Promise<void> {
    if (!input.recipients.length) return;
    // Never include a path, query, credentials, or raw probe error in an email.
    const url = new URL(input.origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Invalid status origin");
    const recipients = new Set(input.recipients.map(to => to.trim().toLowerCase()).filter(Boolean));
    await Promise.all([...recipients].map(to => this.notify(input, url.origin, to)));
  }

  private async notify(input: ServiceAlertObservation, origin: string, to: string): Promise<void> {
    const key = [origin, input.service, recipientHash(to)];
    const { delivery } = await this.change(key, state => observeAlert(state, input, { id: randomUUID(), now: Date.now() }));
    if (!delivery) return;

    // Never hold a database lock across the provider call. A failed write after
    // acceptance must not count as a provider rejection or release a newer lease.
    let accepted = false;
    try {
      await this.mail.send(serviceAlertMail(input.service, origin, to, delivery));
      accepted = true;
    } catch (error) {
      this.logger.error("service alert delivery failed", {
        traceId: delivery.id, service: input.service,
        err: error instanceof TransactionalMailError ? error.category : "mail_delivery_failed",
      });
    }
    await this.change(key, state => ({ state: finishAlert(state, delivery, accepted) }));
  }

  private change<T extends { state: AlertState }>(key: string[], update: (state: AlertState) => T): Promise<T> {
    return this.db.withoutTenant(async session => {
      await session.query(
        `INSERT INTO service_alert_states (origin, service, recipient_hash)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, key,
      );
      const { rows } = await session.query<{ state: AlertState }>(
        `SELECT state FROM service_alert_states
         WHERE origin=$1 AND service=$2 AND recipient_hash=$3 FOR UPDATE`, key,
      );
      const previous = rows[0]!.state;
      const result = update(previous);
      if (result.state !== previous) {
        await session.query(
          `UPDATE service_alert_states SET state=$4::jsonb
           WHERE origin=$1 AND service=$2 AND recipient_hash=$3`,
          [...key, JSON.stringify(result.state)],
        );
      }
      return result;
    });
  }
}
