import { classifyFailure, MIN_FAILURE_GAP_MS } from "../../domain/system/service-incident";
import type { TransactionalMailMessage } from "../notifications/transactional-mail-ports";
import type { ServiceStatusTarget } from "./uptime-ports";

const services: Record<ServiceStatusTarget["id"], string> = { web: "Web 站点", api: "API 服务", agent: "Agent 服务" };
const DELIVERY_LEASE_MS = 30_000;
const MAX_RETRY_MS = 15 * 60_000;

export interface ServiceAlertObservation {
  readonly service: ServiceStatusTarget["id"];
  readonly isUp: boolean;
  readonly checkedAt: Date;
  readonly origin: string;
  readonly recipients: readonly string[];
}

/** Per recipient. Times are epoch milliseconds. Only provider acceptance marks an outage reported. */
export interface AlertState {
  lastAt?: number;
  failingSince?: number;
  confirmed?: boolean;
  reportedSince?: number;
  recoveredAt?: number;
  retry?: { after: number; attempts: number };
  lease?: { id: string; until: number };
}

interface Delivery {
  id: string;
  since: number;
  recoveredAt?: number;
}

/** Apply a fresh sample even while a previous delivery is in flight. */
export function observeAlert(
  previous: AlertState, sample: Pick<ServiceAlertObservation, "isUp" | "checkedAt">,
  claim: { id: string; now: number },
): { state: AlertState; delivery?: Delivery } {
  const at = sample.checkedAt.getTime();
  if (previous.lastAt !== undefined && at <= previous.lastAt) return { state: previous };
  const state: AlertState = { ...previous, lastAt: at };
  if (sample.isUp) {
    if (state.confirmed) {
      state.recoveredAt = at;
      delete state.retry;
    }
    delete state.failingSince;
    delete state.confirmed;
  } else if (!state.confirmed) {
    const phase = classifyFailure(state.failingSince, at);
    if (phase === "start") {
      state.failingSince = at;
    } else if (phase === "confirm") {
      state.confirmed = true;
      delete state.reportedSince;
      delete state.recoveredAt;
      delete state.retry;
    }
  }

  if (state.lease && state.lease.until > claim.now) return { state };
  delete state.lease;
  if (state.retry && state.retry.after > at) return { state };
  const needsAlert = state.confirmed && state.reportedSince === undefined;
  const since = sample.isUp ? state.reportedSince : needsAlert ? state.failingSince : undefined;
  if (since === undefined) return { state };
  state.lease = { id: claim.id, until: claim.now + DELIVERY_LEASE_MS };
  return { state, delivery: { id: claim.id, since, recoveredAt: state.recoveredAt } };
}

export function finishAlert(previous: AlertState, delivery: Delivery, accepted: boolean): AlertState {
  if (previous.lease?.id !== delivery.id) return previous;
  const state = { ...previous };
  delete state.lease;
  if (accepted) {
    if (delivery.recoveredAt === undefined) state.reportedSince = delivery.since;
    else delete state.reportedSince;
    delete state.retry;
  } else if (state.failingSince === delivery.since || state.reportedSince === delivery.since) {
    // Retry failed addresses only, with bounded exponential backoff. A recovery
    // cancels any unsent outage and the next incident starts with a clean slate.
    const attempts = (state.retry?.attempts ?? 0) + 1;
    const delay = Math.min(MAX_RETRY_MS, MIN_FAILURE_GAP_MS * 2 ** (attempts - 1));
    state.retry = { attempts, after: (state.lastAt ?? delivery.since) + delay };
  }
  return state;
}

export function serviceAlertMail(
  service: ServiceAlertObservation["service"], origin: string, to: string, delivery: Delivery,
): TransactionalMailMessage {
  const status = delivery.recoveredAt === undefined ? "异常" : "已恢复";
  const detail = delivery.recoveredAt === undefined
    ? "连续两次探测失败，请检查服务状态。"
    : `恢复时间 ${new Date(delivery.recoveredAt).toISOString()}`;
  return {
    to,
    subject: `[WorkspaceX] ${services[service]}${status} · ${origin}`,
    text: `${origin} 的${services[service]}${status}。\n首次失败时间 ${new Date(delivery.since).toISOString()}\n${detail}\n服务状态 ${origin}/status`,
  };
}
