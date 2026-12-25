import { describe, expect, it } from "vitest";
import { finishAlert, observeAlert, serviceAlertMail, type AlertState } from "../../src/application/system/service-alerts";

function probe(previous: AlertState, second: number, isUp = false, now = second) {
  return observeAlert(previous, { checkedAt: new Date(second * 1000), isUp }, { id: String(second), now: now * 1000 });
}

describe("service health mail", () => {
  it("ignores duplicates, out-of-order probes, isolated failures and long gaps", () => {
    const first = probe({}, 2);
    expect(first.delivery).toBeUndefined();
    expect(probe(first.state, 1, true).state).toBe(first.state);
    expect(probe(first.state, 2, true).state).toBe(first.state);
    const overlap = probe(first.state, 10);
    expect(overlap.delivery).toBeUndefined();
    expect(probe(overlap.state, 47).delivery?.since).toBe(2000);
    const gap = probe(first.state, 122);
    expect(gap.delivery).toBeUndefined();
    const healthy = probe(gap.state, 182, true);
    expect(healthy.delivery).toBeUndefined();
    expect(probe(healthy.state, 242).delivery).toBeUndefined();
  });

  it("retries a failed address with backoff but never sends an unmatched recovery", () => {
    const down = probe(probe({}, 0).state, 60);
    const failed = finishAlert(down.state, down.delivery!, false);
    expect(probe(failed, 62).delivery).toBeUndefined();
    const retry = probe(failed, 120);
    expect(retry.delivery?.since).toBe(0);
    const twice = finishAlert(retry.state, retry.delivery!, false);
    expect(probe(twice, 180).delivery).toBeUndefined();
    expect(probe(twice, 240).delivery?.since).toBe(0);
    expect(probe(twice, 240, true).delivery).toBeUndefined();
  });

  it("keeps one lease across replicas and rejects the old completion after takeover", () => {
    const down = probe(probe({}, 0).state, 60);
    const concurrent = probe(down.state, 61);
    expect(concurrent.delivery).toBeUndefined();
    const restarted = probe(concurrent.state, 120);
    expect(restarted.delivery?.since).toBe(0);
    expect(finishAlert(restarted.state, down.delivery!, true)).toBe(restarted.state);
    const accepted = finishAlert(restarted.state, restarted.delivery!, true);
    expect(probe(accepted, 180).delivery).toBeUndefined();
  });

  it("retains recovery time during delivery, retries only the recovery, then re-arms", () => {
    const down = probe(probe({}, 0).state, 60);
    const concurrent = probe(down.state, 61, true);
    expect(concurrent.delivery).toBeUndefined();
    const accepted = finishAlert(concurrent.state, down.delivery!, true);
    const up = probe(accepted, 120, true);
    expect(up.delivery?.recoveredAt).toBe(61000);
    const failed = finishAlert(up.state, up.delivery!, false);
    const retry = probe(failed, 180, true);
    expect(retry.delivery?.recoveredAt).toBe(61000);
    const message = serviceAlertMail("agent", "https://example.test", "one@example.test", retry.delivery!);
    expect(message.subject).toContain("已恢复");
    expect(message.text).toContain(new Date(61000).toISOString());
    const closed = probe(finishAlert(retry.state, retry.delivery!, true), 240, true);
    expect(closed.delivery).toBeUndefined();
    expect(probe(probe(closed.state, 300).state, 360).delivery?.since).toBe(300000);
  });
});
