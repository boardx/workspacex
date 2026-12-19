import type { OrgId } from "../../domain/org-id";

export type TicketFailure = "TICKET_INVALID" | "TICKET_EXPIRED" | "TICKET_USED";
export interface RealtimeAsrTicket {
  readonly ticketHash: string; readonly orgId: OrgId; readonly ownerUserId: string;
  readonly transcriptionId: string; readonly captureId: string; readonly expiresAtMs: number;
}
export interface RealtimeAsrTicketStore {
  issue(ticket: RealtimeAsrTicket & { readonly ticket: string }): Promise<RealtimeAsrTicket>;
  consume(input: { ticketHash: string; orgId: OrgId; transcriptionId: string; captureId: string }): Promise<
    | ({ ok: true } & RealtimeAsrTicket)
    | { ok: false; reason: TicketFailure }
  >;
}
export const REALTIME_ASR_TICKET_STORE = Symbol("REALTIME_ASR_TICKET_STORE");

export interface AsrUsageEvent {
  readonly providerTaskId: string; readonly orgId: OrgId; readonly ownerUserId: string;
  readonly captureId: string; readonly model: string; readonly durationSeconds: number;
}
export interface AsrUsageMeter { record(event: AsrUsageEvent): Promise<boolean>; }
export const ASR_USAGE_METER = Symbol("ASR_USAGE_METER");

export type CompletionTransaction = (orgId: OrgId, work: () => Promise<void>) => Promise<void>;

/** The provider owns the billing receipt and its retries. Only group local writes here. */
export async function completePersonalCapture(
  orgId: OrgId,
  withTransaction: CompletionTransaction | undefined,
  recordUsage: () => Promise<boolean>,
  finishCapture: () => Promise<void>,
): Promise<void> {
  let inserted = false;
  const write = async () => {
    inserted = await recordUsage();
    await finishCapture();
  };
  if (!withTransaction) return write();
  try {
    await withTransaction(orgId, write);
  } catch (error) {
    // A failed capture must retain the usage audit, as it did with separate commits.
    // Reuse providerTaskId so even a lost COMMIT response cannot duplicate it.
    if (inserted) {
      try { await recordUsage(); }
      catch (retryError) {
        throw new AggregateError([error, retryError], "Capture completion and usage repair both failed");
      }
    }
    throw error;
  }
}

export async function persistThenPublishFinal<T>(persist: () => Promise<T>, publish: (stored: T) => void): Promise<T> {
  const stored = await persist();
  publish(stored);
  return stored;
}
