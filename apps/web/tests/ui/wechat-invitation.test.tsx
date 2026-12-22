import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ActivatePage from "@/app/(entry)/auth/activate/page";
import LoginPage from "@/app/(entry)/login/page";
import { WechatLogin } from "@/components/entry/wechat-login";
import { I18nProvider } from "@/lib/i18n/provider";

const auth = vi.hoisted(() => ({
  token: null as string | null,
  startSession: vi.fn(),
  request: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    status: auth.token ? "authenticated" : "anonymous",
    session: auth.token ? { userId: "user", sessionToken: auth.token } : null,
    startSession: auth.startSession,
  }),
}));
vi.mock("@/lib/api-client", async (original) => ({
  ...await original<typeof import("@/lib/api-client")>(),
  apiRequest: auth.request,
  getStoredSessionToken: () => auth.token,
}));

const lt = "invite & token";
const next = "/auth/activate?lt=invite%20%26%20token";
const login = { sessionToken: "wechat-session", userId: "user", orgs: ["personal"], expiresAt: "2099-01-01T00:00:00Z" };

beforeEach(() => {
  vi.stubEnv("WECHAT_APP_ID", "wx-test");
  vi.stubGlobal("location", { ...window.location, origin: window.location.origin, assign: auth.navigate });
  auth.token = null;
  auth.navigate.mockReset();
  auth.request.mockReset().mockResolvedValue(login);
  auth.startSession.mockReset().mockImplementation(async () => { auth.token = login.sessionToken; });
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function scan() {
  const view = render(<ActivatePage searchParams={{ lt }} />);
  fireEvent.click(screen.getByRole("button", { name: "通过微信扫码加入组织" }));
  expect(auth.request).not.toHaveBeenCalled();
  const url = new URL(auth.navigate.mock.calls[0]![0]);
  expect(url.origin + url.pathname).toBe("https://open.weixin.qq.com/connect/qrconnect");
  expect(url.searchParams.get("redirect_uri")).toBe(window.location.origin + "/login");
  expect(url.href).not.toContain("invite");
  const state = url.searchParams.get("state")!;
  expect(state).toBeTruthy();
  view.unmount();
  auth.navigate.mockClear();
  return state;
}

function callback(state: string, code?: string) {
  const searchParams = { state, code };
  vi.stubGlobal("location", { ...window.location, pathname: "/login", replace: auth.navigate });
  return render(<StrictMode><LoginPage searchParams={searchParams} /></StrictMode>);
}

it("offers WeChat in both anonymous modes, localizes it, and respects single-invite precedence and configuration", () => {
  const view = render(<I18nProvider initialLocale="en"><ActivatePage searchParams={{ lt }} /></I18nProvider>);
  fireEvent.click(screen.getByTestId("link-activate-mode-existing"));
  expect(screen.getByTestId("link-activate-wechat")).toHaveTextContent(/WeChat/);
  fireEvent.change(screen.getByTestId("language-switcher"), { target: { value: "zh-CN" } });
  expect(screen.getByTestId("link-activate-wechat")).toHaveTextContent("通过微信扫码加入组织");
  view.rerender(<ActivatePage searchParams={{ t: "personal", lt }} />);
  expect(screen.queryByTestId("link-activate-wechat")).toBeNull();
  auth.token = "existing";
  view.rerender(<ActivatePage searchParams={{ lt }} />);
  expect(screen.queryByTestId("link-activate-wechat")).toBeNull();
  auth.token = null;
  vi.stubEnv("WECHAT_APP_ID", "");
  view.rerender(<ActivatePage searchParams={{ lt }} />);
  expect(screen.queryByTestId("link-activate-wechat")).toBeNull();
});

it("exchanges only the code once, returns for confirmation and rejects replay", async () => {
  const state = scan();
  const view = callback(state, "authorized");
  await waitFor(() => expect(auth.navigate).toHaveBeenCalledWith(next));
  expect(auth.request).toHaveBeenCalledTimes(1);
  expect(auth.request).toHaveBeenCalledWith("/auth/wechat/login", { method: "POST", body: { code: "authorized" }, sessionToken: null });
  expect(auth.startSession).toHaveBeenCalledWith(login, { expectedToken: null });
  view.unmount();
  auth.token = null;
  callback(state, "replay");
  await screen.findByRole("alert");
  expect(auth.request).toHaveBeenCalledTimes(1);
});

it("does not confirm with another tab's token before the session provider catches up", () => {
  auth.token = "wechat-session";
  render(<ActivatePage searchParams={{ lt }} />);
  auth.token = "other-account";
  fireEvent.click(screen.getByTestId("link-activate-submit"));
  expect(screen.getByRole("alert")).toHaveTextContent("会话已失效");
  expect(auth.request).not.toHaveBeenCalled();
});

it.each([["/projects", "/projects"], ["//outside.example", "/home"]])(
  "keeps normal WeChat login redirects local for %s", async (requested, expected) => {
    const view = render(<WechatLogin appId="wx-test" next={requested} />);
    fireEvent.click(screen.getByRole("button", { name: "微信扫码登录" }));
    const state = new URL(auth.navigate.mock.calls[0]![0]).searchParams.get("state")!;
    view.unmount();
    auth.navigate.mockClear();
    callback(state, "authorized");
    await waitFor(() => expect(auth.navigate).toHaveBeenCalledWith(expected));
    expect(auth.request).toHaveBeenCalledTimes(1);
  },
);

it.each(["mismatch", "expired", "cancel", "another-account", "unavailable"])("does not accept an invitation after %s", async (reason) => {
  const state = scan();
  if (reason === "another-account") auth.token = "other-account";
  if (reason === "expired") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 601_000);
  if (reason === "unavailable") auth.request.mockRejectedValueOnce(new Error("unavailable"));
  callback(reason === "mismatch" ? state + "x" : state, reason === "cancel" ? undefined : "returned-code");
  await screen.findByRole("alert");
  expect(auth.request).toHaveBeenCalledTimes(reason === "unavailable" ? 1 : 0);
  expect(auth.startSession).not.toHaveBeenCalled();
  expect(auth.navigate).not.toHaveBeenCalled();
  if (reason !== "mismatch") expect(screen.getByRole("link", { name: "返回邀请页" })).toHaveAttribute("href", next);
});
