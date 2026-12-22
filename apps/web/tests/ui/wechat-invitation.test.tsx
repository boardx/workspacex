import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ActivatePage from "@/app/(entry)/auth/activate/page";
import LoginPage from "@/app/(entry)/login/page";
import { WechatLogin } from "@/components/entry/wechat-login";
import { ApiError } from "@/lib/api-client";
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

const joined = {
  userId: login.userId, orgId: "invited", orgRole: "consultant", teamId: "", sessionId: "new-id",
  session: { ...login, sessionToken: "invited-session", orgs: ["invited"] },
};

beforeEach(() => {
  vi.stubEnv("WECHAT_APP_ID", "wx-test");
  vi.stubGlobal("location", { ...window.location, origin: window.location.origin, assign: auth.navigate });
  auth.token = null;
  auth.navigate.mockReset();
  auth.request.mockReset().mockResolvedValue(login);
  auth.startSession.mockReset().mockImplementation(async (session: typeof login) => { auth.token = session.sessionToken; });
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

it("accepts once with the scanned identity, starts only the invited session and rejects replay", async () => {
  const state = scan();
  auth.request.mockResolvedValueOnce(login).mockResolvedValueOnce(joined);
  const view = callback(state, "authorized");
  await waitFor(() => expect(auth.navigate).toHaveBeenCalledWith("/projects"));
  expect(auth.navigate).toHaveBeenCalledTimes(1);
  expect(auth.request.mock.calls).toEqual([
    ["/auth/wechat/login", { method: "POST", body: { code: "authorized" }, sessionToken: null }],
    ["/org-invites/accept-via-link", { method: "POST", body: { token: lt }, sessionToken: login.sessionToken }],
  ]);
  expect(auth.startSession).toHaveBeenCalledTimes(1);
  expect(auth.startSession).toHaveBeenCalledWith({ ...joined.session, orgs: ["invited", "personal"] }, { expectedToken: null });
  view.unmount();
  auth.token = null;
  callback(state, "replay");
  await screen.findByRole("alert");
  expect(auth.request).toHaveBeenCalledTimes(2);
});

it("does not accept when another window signs in during WeChat authorization", async () => {
  const state = scan();
  auth.request.mockImplementationOnce(async () => { auth.token = "other-account"; return login; });
  callback(state, "authorized");
  expect(await screen.findByRole("alert")).toHaveTextContent("当前登录账号已变化");
  expect(auth.request).toHaveBeenCalledTimes(1);
  expect(auth.startSession).not.toHaveBeenCalled();
  expect(auth.navigate).not.toHaveBeenCalled();
});

it.each([
  ["INVITE_NOT_FOUND", "链接无效或已失效"],
  ["QUOTA_EXHAUSTED", "组织成员配额已满"],
  ["AUTH_SERVICE_UNAVAILABLE", "自动登录未完成"],
])("explains %s without entering another organization or repeating acceptance", async (reason, message) => {
  const state = scan();
  auth.request.mockResolvedValueOnce(login).mockRejectedValueOnce(new ApiError(400, reason, {}));
  callback(state, "authorized");
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(auth.request).toHaveBeenCalledTimes(2);
  expect(auth.startSession).not.toHaveBeenCalled();
  expect(auth.navigate).not.toHaveBeenCalled();
  if (reason === "AUTH_SERVICE_UNAVAILABLE") expect(screen.getByRole("link")).toHaveAttribute("href", "/login");
});

it.each(["user", "organization", "concurrent"])("rejects a %s mismatch on invitation acceptance", async (kind) => {
  const state = scan();
  auth.request.mockResolvedValueOnce(login).mockImplementationOnce(async () => {
    if (kind === "concurrent") auth.token = "another-account";
    if (kind === "user") return { ...joined, session: { ...joined.session, userId: "other" } };
    if (kind === "organization") return { ...joined, orgId: "different" };
    return joined;
  });
  callback(state, "authorized");
  await screen.findByRole("alert");
  expect(auth.request).toHaveBeenCalledTimes(2);
  expect(auth.startSession).not.toHaveBeenCalled();
  expect(auth.navigate).not.toHaveBeenCalled();
});

it("offers login recovery without repeating a completed join if session startup fails", async () => {
  const state = scan();
  auth.request.mockResolvedValueOnce(login).mockResolvedValueOnce(joined);
  auth.startSession.mockRejectedValueOnce(new Error("identity unavailable"));
  callback(state, "authorized");
  expect(await screen.findByRole("alert")).toHaveTextContent("自动登录未完成");
  expect(screen.getByRole("link")).toHaveAttribute("href", "/login");
  expect(auth.request).toHaveBeenCalledTimes(2);
  expect(auth.navigate).not.toHaveBeenCalled();
});

it("does not confirm with another tab's token before the session provider catches up", () => {
  auth.token = "wechat-session";
  render(<ActivatePage searchParams={{ lt }} />);
  auth.token = "other-account";
  fireEvent.click(screen.getByTestId("link-activate-submit"));
  expect(screen.getByRole("alert")).toHaveTextContent("会话已失效");
  expect(auth.request).not.toHaveBeenCalled();
});

it.each([[next, next], ["/projects", "/projects"], ["//outside.example", "/home"]])(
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
