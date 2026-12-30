import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { I18nProvider } from "@/lib/i18n/provider";
import { enqueueLocalSyncOp, readPendingOutbox } from "@/lib/workspace-messaging/local-sync-outbox";

const { apiRequest, startSession, sessionState } = vi.hoisted(() => ({ apiRequest: vi.fn(), startSession: vi.fn(), sessionState: { status: "anonymous" } }));
// Registration 顶层调用 useSession（两条路径共用），因此依赖会话上下文，即使本文件只
// 覆盖默认（非 bootstrap）路径。真实运行时 SessionProvider 由 app/layout.tsx 的
// Providers 全局挂载；这里的用例只渲染组件，所以按 bootstrap-first-admin.test.tsx 的
// 同一方式打桩。
vi.mock("@/components/session/session-provider", () => ({ useSession: () => ({ startSession, status: sessionState.status }) }));
vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return { ...actual, apiRequest };
});

import { EmailVerification } from "@/components/entry/email-verification";
import { Registration } from "@/components/entry/registration";

beforeEach(() => {
  apiRequest.mockReset();
  startSession.mockReset();
  sessionState.status = "anonymous";
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("guest registration", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/auth/register");
  });

  it("keeps a normal registration without pending changes free of sync prompts", () => {
    window.history.replaceState({}, "", "/auth/register");
    render(<Registration />);
    expect(screen.queryByTestId("registration-guest-claim-banner")).not.toBeInTheDocument();
  });

  it.each([
    ["zh-CN", "注册不会自动上传本地内容", "此浏览器未检测到待同步记录", "2 条待同步记录", "核对当前组织"],
    ["en", "Registering won’t upload your local work", "No pending changes were detected", "this browser (2)", "check the current organization"],
  ] as const)("distinguishes a claim link from pending changes in %s", (locale, title, empty, count, organization) => {
    window.history.replaceState({}, "", "/auth/register?claim=1");
    const view = <I18nProvider initialLocale={locale}><Registration /></I18nProvider>;
    const first = render(view);
    const banner = screen.getByTestId("registration-guest-claim-banner");
    expect(banner).toHaveTextContent(title);
    expect(banner).toHaveTextContent(empty);
    first.unmount();

    window.history.replaceState({}, "", "/auth/register");
    for (const clientOpId of ["op-1", "op-2"]) {
      enqueueLocalSyncOp({ clientOpId, entityKind: "whiteboard_snapshot", entityId: "board-1", operation: "upsert", payload: {} });
    }
    render(view);
    const pending = screen.getByTestId("registration-guest-claim-banner");
    expect(pending).toHaveTextContent(title);
    expect(pending).toHaveTextContent(count);
    expect(pending).toHaveTextContent(organization);
    expect(apiRequest).not.toHaveBeenCalled();
  });
});

describe("registration verification queue", () => {
  function fillRegistration() {
    // open-self-serve-registration delta（issue #1929）：没有邀请码输入框了——默认路径
    // 就是开放注册，bootstrap 分支的覆盖在 bootstrap-first-admin.test.tsx。
    fireEvent.change(screen.getByLabelText("组织名称"), { target: { value: "Example Org" } });
    fireEvent.change(screen.getByLabelText("你的姓名"), { target: { value: "Lin" } });
    fireEvent.change(screen.getByLabelText("邮箱"), { target: { value: "lin@example.test" } });
    fireEvent.change(screen.getByLabelText("密码（至少 12 位）"), { target: { value: "correct-horse-battery-staple" } });
  }

  it("submits the signed registration API, then exposes queued and rate-limited resend states", async () => {
    vi.useFakeTimers();
    const pending = enqueueLocalSyncOp({ entityKind: "whiteboard_snapshot", entityId: "board-1", operation: "upsert", payload: {} });
    apiRequest
      .mockResolvedValueOnce({ userId: "user-1", orgId: "org-1", verificationDelivery: "queued" })
      .mockResolvedValueOnce({ verificationDelivery: "queued" });
    render(<Registration />);
    fillRegistration();
    await act(async () => {
      fireEvent.click(screen.getByTestId("registration-submit"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("registration-verification-queued")).toBeInTheDocument();
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(readPendingOutbox()).toEqual([pending]);
    expect(apiRequest).toHaveBeenNthCalledWith(1, "/auth/register-open", expect.objectContaining({
      method: "POST", sessionToken: null, body: expect.objectContaining({ email: "lin@example.test" }),
    }));
    expect(screen.getByTestId("registration-verification-resend")).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByTestId("registration-verification-resend")).not.toBeDisabled();
    await act(async () => {
      fireEvent.click(screen.getByTestId("registration-verification-resend"));
      await Promise.resolve();
    });
    expect(screen.getByText("新邮件已排队，请检查收件箱。")).toBeInTheDocument();
    expect(apiRequest).toHaveBeenNthCalledWith(2, "/auth/email-verifications/resend", {
      method: "POST", sessionToken: null, body: { email: "lin@example.test" },
    });
    expect(screen.getByTestId("registration-verification-resend")).toBeDisabled();
    expect(screen.getByTestId("registration-verification-resend")).toHaveTextContent("60 秒后");
    vi.useRealTimers();
  });

  it("keeps resend retryable when the queue endpoint is unavailable", async () => {
    vi.useFakeTimers();
    apiRequest
      .mockResolvedValueOnce({ userId: "user-1", orgId: "org-1", verificationDelivery: "queued" })
      .mockRejectedValueOnce(new Error("offline"));
    render(<Registration />);
    fillRegistration();
    await act(async () => {
      fireEvent.click(screen.getByTestId("registration-submit"));
      await Promise.resolve();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    await act(async () => {
      fireEvent.click(screen.getByTestId("registration-verification-resend"));
      await Promise.resolve();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("暂时无法重新发送");
    expect(screen.getByTestId("registration-verification-resend")).not.toBeDisabled();
    vi.useRealTimers();
  });
});

describe("public verification landing", () => {
  it("does not request automatic login when already authenticated", async () => {
    sessionState.status = "authenticated";
    window.history.replaceState({}, "", "/auth/verify-email?token=new-bearer");
    apiRequest.mockResolvedValueOnce({ status: "completed" });
    render(<EmailVerification />);
    await screen.findByTestId("email-verification-success");
    expect(apiRequest).toHaveBeenCalledWith("/auth/email-verifications/confirm", expect.objectContaining({
      body: { token: "new-bearer", autoStartSession: false },
    }));
    expect(startSession).not.toHaveBeenCalled();
  });

  it("offers login recovery after verification succeeded but session issuance failed", async () => {
    window.history.replaceState({}, "", "/auth/verify-email?token=new-bearer");
    apiRequest.mockRejectedValueOnce(new ApiError(503, "AUTH_SERVICE_UNAVAILABLE", {}));
    render(<EmailVerification />);
    await screen.findByTestId("email-verification-session-failed");
    expect(screen.getByTestId("email-verification-status")).toHaveTextContent("注册时的邮箱和密码");
    expect(screen.getByRole("link", { name: "前往登录" })).toHaveAttribute("href", "/login");
    expect(startSession).not.toHaveBeenCalled();
  });

  it("starts the verified session before navigating to projects without asking for a password", async () => {
    window.history.replaceState({}, "", "/auth/verify-email?token=new-bearer");
    const session = { sessionToken: "session-1", userId: "user-1", orgs: ["org-1"], expiresAt: "2027-01-01T00:00:00Z" };
    apiRequest.mockResolvedValueOnce({ status: "completed", session });
    // Keep navigation pending while proving that the standard session provider is invoked.
    startSession.mockImplementationOnce(() => new Promise(() => {}));
    render(<EmailVerification />);
    await waitFor(() => expect(startSession).toHaveBeenCalledWith(session));
    expect(apiRequest).toHaveBeenCalledWith("/auth/email-verifications/confirm", expect.objectContaining({
      body: { token: "new-bearer", autoStartSession: true },
    }));
    expect(screen.queryByTestId("login-password")).not.toBeInTheDocument();
  });

  it("does not replace a session established in another tab during verification", async () => {
    window.history.replaceState({}, "", "/auth/verify-email?token=new-bearer");
    window.localStorage.setItem("wsx.sessionToken", "another-session");
    apiRequest.mockResolvedValueOnce({ status: "completed", session: {
      sessionToken: "new-session", userId: "user-1", orgs: ["org-1"], expiresAt: "2027-01-01T00:00:00Z",
    } });
    render(<EmailVerification />);
    await screen.findByTestId("email-verification-success");
    expect(startSession).not.toHaveBeenCalled();
  });

  it("removes the bearer from history before the confirm request and renders completion", async () => {
    window.history.replaceState({}, "", "/auth/verify-email?token=secret-bearer&campaign=mail");
    apiRequest.mockImplementationOnce(async (_path: string, options: { body: { token: string } }) => {
      expect(window.location.href).not.toContain("secret-bearer");
      expect(window.location.search).toBe("?campaign=mail");
      expect(options.body.token).toBe("secret-bearer");
      return { status: "completed" };
    });
    render(<EmailVerification />);
    await waitFor(() => expect(screen.getByTestId("email-verification-status")).toHaveTextContent("现在可以返回"));
    expect(screen.getByTestId("email-verification-success")).toBeInTheDocument();
    expect(apiRequest).toHaveBeenCalledWith("/auth/email-verifications/confirm", expect.objectContaining({ sessionToken: null }));
  });

  it("shows the same safe invalid state for an absent or rejected token", async () => {
    window.history.replaceState({}, "", "/auth/verify-email?token=expired");
    apiRequest.mockRejectedValueOnce(new ApiError(400, "VERIFICATION_LINK_INVALID", {}));
    render(<EmailVerification />);
    await waitFor(() => expect(screen.getByTestId("email-verification-status")).toHaveTextContent("重新申请"));
    expect(screen.getByTestId("email-verification-invalid")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });
});
