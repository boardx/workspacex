import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubscriptionReminder } from "@/components/home/subscription-reminder";
import { I18nProvider } from "@/lib/i18n/provider";

const { request, session } = vi.hoisted(() => ({ request: vi.fn(), session: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiRequest: request }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: session }));

const account = { userId: "alice", sessionToken: "alice-session", currentOrgId: "org" };
const authenticated = {
  status: "authenticated",
  session: account,
  identity: { org: { id: "org", kind: "organization" }, orgRole: "consultant" },
};
const now = Date.parse("2026-10-10T12:00:00Z");
const days = (n: number) => new Date(now + n * 86400000).toISOString();
const manual = {
  status: "active",
  planRef: "monthly_pass_v1",
  purchaseMode: "manual_monthly",
  paymentProvider: "stripe",
  currentPeriodEnd: days(3),
  cancelAtPeriodEnd: true,
};
const automatic = {
  status: "active",
  planRef: "pro_year",
  plan: "pro",
  billingCycle: "year",
  renewalMode: "automatic",
  paymentProvider: "stripe",
  currentPeriodEnd: days(7),
  cancelAtPeriodEnd: false,
  welcomeCreditGrant: { status: "none", grant: null },
};
const free = { status: "none", planRef: null, currentPeriodEnd: null, cancelAtPeriodEnd: false };
const notice = () => screen.queryByTestId("home-subscription-reminder");
const close = () => fireEvent.click(screen.getByTestId("home-subscription-dismiss"));
async function open(modern = false, english = false) {
  const component = <SubscriptionReminder personalPricingEnabled={modern} />;
  return act(async () => render(english ? <I18nProvider initialLocale="en">{component}</I18nProvider> : component));
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  session.mockReturnValue(authenticated);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
  request.mockReset();
  session.mockReset();
  vi.restoreAllMocks();
});

describe("home subscription reminders", () => {
  it("uses one authenticated personal read and links to the account without opening checkout", async () => {
    request.mockResolvedValue(manual);
    const view = await open();
    expect(notice()).toHaveTextContent("需手动续费");
    expect(notice()).not.toHaveTextContent("已停止自动续费");
    const billing = screen.getByRole("link", { name: /查看订阅.*在新标签页打开/ });
    expect(billing).toHaveAttribute("href", "/billing");
    expect(billing).toHaveAttribute("target", "_blank");
    expect(billing).toHaveAttribute("rel", "noopener noreferrer");
    view.rerender(<SubscriptionReminder personalPricingEnabled={false} />);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("/billing/subscription", {
      sessionToken: "alice-session",
      signal: expect.any(AbortSignal),
      query: undefined,
    });
  });

  it("checks again once on return from billing, without polling on unrelated focus events", async () => {
    request.mockResolvedValueOnce(manual).mockResolvedValueOnce({ ...manual, currentPeriodEnd: days(33) });
    await open();
    fireEvent.focus(window);
    expect(request).toHaveBeenCalledTimes(1);
    const billing = screen.getByTestId("home-subscription-billing");
    billing.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(billing);
    await act(async () => {
      fireEvent.focus(window);
    });
    expect(notice()).toBeNull();
    fireEvent.focus(window);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("uses the current entitlement endpoint exclusively and distinguishes renewal from cancellation", async () => {
    request.mockResolvedValueOnce(automatic).mockResolvedValueOnce({ ...automatic, cancelAtPeriodEnd: true });
    const view = await open(true, true);
    expect(notice()).toHaveTextContent("renew automatically");
    view.unmount();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("/billing/subscription/entitlement", expect.anything());
    await open(true, true);
    expect(notice()).toHaveTextContent("Auto-renewal is off");
    expect(notice()).not.toHaveTextContent(/[\u4e00-\u9fff]/);
  });

  it.each([
    [automatic, "自动续费"],
    [{ ...automatic, paymentProvider: "wechat", renewalMode: "manual" }, "需手动续费"],
    [{ ...automatic, status: "canceled" }, "已停止自动续费"],
    [{ ...automatic, status: "past_due" }, "付款待处理"],
    [{ ...automatic, paymentReviewRequired: true, checkoutPending: true }, "付款需要核实"],
  ] as const)("shows the verified event for %s", async (data, copy) => {
    request.mockResolvedValue(data);
    await open(true);
    expect(notice()).toHaveTextContent(copy);
  });

  it("keeps a pending order distinct from a new subscription and never asks for a second payment", async () => {
    request.mockResolvedValue({ ...free, checkoutPending: true });
    await open();
    expect(notice()).toHaveTextContent("付款待确认，请勿重复付款");
    expect(screen.getByTestId("home-subscription-billing")).toHaveAttribute("href", "/billing");
    close();
    cleanup();
    await open();
    expect(notice()).toBeNull();
  });

  it("does not treat an expiring monthly grant as the end of a paid year", async () => {
    request.mockResolvedValue({
      ...automatic,
      currentPeriodEnd: days(130),
      creditGrant: {
        status: "granted",
        grant: { credits: 20000, remainingCredits: 100, periodStart: days(-27), periodEnd: days(3) },
      },
    });
    await open(true);
    expect(notice()).toBeNull();
  });

  it.each([
    free,
    { ...manual, status: "trialing" },
    { ...manual, currentPeriodEnd: days(8) },
    { ...manual, currentPeriodEnd: days(0) },
    { ...manual, currentPeriodEnd: "invalid" },
    { ...manual, currentPeriodEnd: days(-40), status: "canceled" },
    { ...manual, status: "unknown" },
    { ...manual, ownerType: "team" },
  ])("stays silent for ineligible or unverified data %s", async (data) => {
    request.mockResolvedValue(data);
    await open();
    expect(notice()).toBeNull();
  });

  it("does not fall back to another billing service or suggest upgrading after an error", async () => {
    request.mockRejectedValue(new Error("unavailable"));
    await open(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(notice()).toBeNull();
  });

  it("removes a term reminder at expiry without polling or creating a new order", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    request.mockResolvedValue({ ...manual, currentPeriodEnd: new Date(now + 3000).toISOString() });
    await open();
    expect(notice()).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(notice()).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("still allows dismissal when browser storage is blocked", async () => {
    const denied = () => {
      throw new DOMException("Storage blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
    request.mockResolvedValue(manual);
    await open();
    expect(notice()).toBeVisible();
    close();
    expect(notice()).toBeNull();
  });

  it("skips anonymous, guest, local, preview and mismatched sessions entirely", async () => {
    for (const value of [
      null,
      { ...authenticated, status: "anonymous" },
      ...["guest-local-offline", "local-demo", "preview-token"].map((sessionToken) => ({
        ...authenticated,
        session: { ...account, sessionToken },
      })),
      { ...authenticated, session: { ...account, currentOrgId: "other" } },
      { ...authenticated, identity: { org: { id: "org", kind: "personal-local" } } },
    ]) {
      session.mockReturnValue(value);
      (await open()).unmount();
    }
    expect(request).not.toHaveBeenCalled();
  });

  it("remembers dismissal per user, kind and term without storing session credentials", async () => {
    request.mockResolvedValue(automatic);
    await open(true);
    close();
    expect(notice()).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain(account.sessionToken);
    cleanup();
    await open(true);
    expect(notice()).toBeNull();
    cleanup();
    session.mockReturnValue({ ...authenticated, session: { ...account, userId: "bob", sessionToken: "bob-session" } });
    await open(true);
    expect(notice()).toBeVisible();
    cleanup();
    session.mockReturnValue(authenticated);
    request.mockResolvedValueOnce({ ...automatic, cancelAtPeriodEnd: true });
    await open(true);
    expect(notice()).toHaveTextContent("已停止自动续费");
    cleanup();
    request.mockResolvedValueOnce({ ...automatic, currentPeriodEnd: days(6) });
    await open(true);
    expect(notice()).toBeVisible();
  });

  it("hides the previous payer immediately and cancels the old read on identity change", async () => {
    request.mockResolvedValueOnce(manual).mockReturnValueOnce(new Promise(() => {}));
    const view = await open();
    expect(notice()).toBeVisible();
    const options = request.mock.calls[0]?.[1];
    session.mockReturnValue({ ...authenticated, session: { ...account, userId: "bob", sessionToken: "bob-session" } });
    view.rerender(<SubscriptionReminder personalPricingEnabled={false} />);
    expect(options.signal.aborted).toBe(true);
    expect(notice()).toBeNull();
  });
});
