import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { creditGuidance } from "@/lib/credit-guidance";
import { ChatCreditRecovery } from "@/components/chat/chat-credit-recovery";

const state = vi.hoisted(() => ({
  role: "consultant",
  user: "u1",
  token: "test-session",
  org: "org-1",
  locale: "zh-CN",
  request: vi.fn(),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    status: "authenticated",
    identity: { org: { id: state.org, kind: "organization" }, orgRole: state.role },
    session: { currentOrgId: "org-1", userId: state.user, sessionToken: state.token },
  }),
}));
vi.mock("@/components/billing/desktop-credit-source", () => ({ DesktopCreditSource: () => null }));
vi.mock("@/lib/i18n/provider", () => ({ useI18n: () => ({ locale: state.locale }) }));
vi.mock("@/lib/api-client", () => ({ apiRequest: state.request }));

const personal = { code: "credit_required", ownerType: "user", ownerId: "u1", rechargePath: "/billing?purchase=1" };
const team = { ...personal, ownerType: "team", ownerId: "org-1", rechargePath: "/billing?ownerType=team&ownerId=org-1&purchase=1" };
const wallet = {
  ownerType: "user", ownerId: "u1", balance: 150, availableBalance: 126.35,
  totalPurchased: 100, totalGranted: 50, updatedAt: "2026-09-01T00:00:00.000Z",
};
const restore = vi.fn();
function card(failure: unknown = personal, planRecovery = false) {
  return <ChatCreditRecovery notice={creditGuidance(failure)!} planRecovery={planRecovery}
    task={{ text: "帮我整理访谈", hasAttachments: true }} draft="empty" onRestore={restore} />;
}
beforeEach(() => {
  state.request.mockReset().mockResolvedValue({ wallet });
  restore.mockReset();
  Object.assign(state, { role: "consultant", user: "u1", token: "test-session", org: "org-1", locale: "zh-CN" });
});

describe("AI task credit recovery (#8882)", () => {
  it("keeps the conversation open and checks only once on return from reviewing the plan", async () => {
    render(card());
    const link = screen.getByRole("link", { name: "查看订阅" });
    expect(link).toHaveAttribute("href", "/billing");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "前往充值" })).toHaveAttribute("href", personal.rechargePath);
    fireEvent.focus(window);
    expect(state.request).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(state.request).not.toHaveBeenCalled();
    fireEvent.focus(window);
    expect(await screen.findByText(/可用额度 126.35 Credits/)).toBeVisible();
    fireEvent.focus(window);
    expect(state.request).toHaveBeenCalledTimes(1);
    expect(state.request).toHaveBeenCalledWith("/billing/wallet", expect.objectContaining({
      query: { ownerType: "user" }, sessionToken: state.token, notifyCredit: false,
    }));
    expect(screen.getByTestId("chat-credit-recovery")).toHaveTextContent("请重新添加附件");
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "放回输入框" }));
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("uses the current organization only for its administrator, retains one plan resume path", async () => {
    state.role = "admin";
    state.request.mockResolvedValue({ wallet: { ...wallet, ownerType: "team", ownerId: team.ownerId } });
    render(card(team, true));
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", team.rechargePath);
    expect(screen.getByText(/重试该步/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "放回输入框" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "核对额度" }));
    expect(await screen.findByText(/可用额度 126.35 Credits/)).toBeVisible();
    expect(state.request).toHaveBeenCalledWith("/billing/wallet", expect.objectContaining({
      query: { ownerType: "team", ownerId: team.ownerId }, notifyCredit: false,
    }));
  });

  it.each([
    [team, "请联系组织管理员核对额度"],
    [{ ...team, reason: "member_monthly_limit" }, "本月成员额度不足"],
    [{ ...personal, code: "credit_accounting_unavailable" }, "计费服务暂不可用"],
    [{ ...personal, ownerId: "different-user" }, "需要确认 AI 额度"],
    [{ ...personal, rechargePath: "https://other.example" }, "需要确认 AI 额度"],
    [{ code: "CREDIT_REQUIRED" }, "需要确认 AI 额度"],
  ] as const)("does not suggest a purchase or fetch a wallet for %j", (failure, copy) => {
    render(card(failure));
    expect(screen.getByRole("alert")).toHaveTextContent(copy);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button", { name: "核对额度" })).toBeNull();
    expect(state.request).not.toHaveBeenCalled();
  });

  it("disallows local sessions and mismatched current organization even for administrators", () => {
    state.role = "admin";
    state.token = "guest-local-offline";
    const view = render(card());
    expect(screen.queryByRole("link")).toBeNull();
    state.token = "session";
    state.org = "stale";
    view.rerender(card(team));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("never mistakes total credits for available credits, or another wallet for a payment", async () => {
    state.locale = "en";
    state.request.mockResolvedValueOnce({ wallet: { ...wallet, availableBalance: undefined } })
      .mockResolvedValueOnce({ wallet: { ...wallet, ownerId: "other" } });
    render(card());
    fireEvent.click(screen.getByRole("button", { name: "Check balance" }));
    expect(await screen.findByText(/Total balance 150 Credits/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Check balance" }));
    expect(await screen.findByText(/Balance unavailable/)).toBeVisible();
    expect(screen.queryByText(/150|126.35/)).toBeNull();
    expect(restore).not.toHaveBeenCalled();
  });

  it("cancels a pending balance check on account switch and does not reuse the response", async () => {
    let resolve!: (data: unknown) => void;
    state.request.mockReturnValueOnce(new Promise(r => { resolve = r; }));
    const view = render(card());
    const check = screen.getByRole("button", { name: "核对额度" });
    fireEvent.click(check);
    expect(check).toBeDisabled();
    state.user = "u2";
    view.rerender(card());
    expect(state.request.mock.calls[0]![1].signal.aborted).toBe(true);
    await act(async () => resolve({ wallet }));
    expect(screen.queryByText(/126.35/)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
