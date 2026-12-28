import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CLOUD_REGION_ORIGINS } from "@repo/contracts/deployment";
import { LoginForm } from "@/components/entry/login-form";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { EditionProvider } from "@/lib/edition";
import { readLoginAccountHint } from "@/lib/login-identity-hint";

const auth = vi.hoisted(() => ({ request: vi.fn(), startSession: vi.fn() }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ status: "anonymous", session: null, startSession: auth.startSession }),
}));
vi.mock("@/lib/api-client", async original => ({
  ...await original<typeof import("@/lib/api-client")>(),
  apiRequest: auth.request,
}));

const login = { sessionToken: "wechat-session", userId: "user", orgs: ["personal"], expiresAt: "2099-01-01T00:00:00Z" };
const regions = { ...CLOUD_REGION_ORIGINS, devapp: "https://devapp.boardx.us" };
let current: keyof typeof regions;
const invoke = vi.fn();
const navigate = vi.fn();

beforeEach(() => {
  current = "cn";
  regions.cn = CLOUD_REGION_ORIGINS.cn;
  localStorage.clear();
  invoke.mockReset().mockResolvedValue("authorized");
  navigate.mockReset();
  auth.request.mockReset().mockResolvedValue(login);
  auth.startSession.mockReset().mockImplementation(async (session: typeof login) => {
    localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, session.sessionToken);
  });
  vi.stubGlobal("location", { ...window.location, assign: navigate, replace: navigate });
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  vi.stubGlobal("navigator", { locks: { request: (_key: string, run: () => unknown) => run() } });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    if (input !== "/_core/mode") throw new Error("Unexpected request");
    if (init?.method === "POST") current = JSON.parse(String(init.body)).cloud_region;
    return Response.json({ ok: true, cloud_region: current, cloud_origin: regions[current], regions, cloud_region_selectable: true });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

function renderLogin(next?: string) {
  render(<EditionProvider edition="local"><LoginForm state="default" next={next} /></EditionProvider>);
}

async function scan(next?: string) {
  renderLogin(next);
  fireEvent.click(await screen.findByTestId("login-desktop-wechat"));
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  expect(invoke.mock.calls[0]?.[0]).toBe("wechat_login_code");
}

it.each(["us", "devapp"] as const)("only offers native WeChat login when switching from %s to China", async region => {
  current = region;
  renderLogin();
  const select = await screen.findByTestId("login-cloud-service");
  await waitFor(() => expect(select).toBeEnabled());
  expect(screen.queryByTestId("login-desktop-wechat")).toBeNull();
  fireEvent.change(select, { target: { value: "cn" } });
  expect(await screen.findByTestId("login-desktop-wechat")).toBeEnabled();
  fireEvent.change(select, { target: { value: region } });
  await waitFor(() => expect(select).toHaveValue(region));
  expect(screen.queryByTestId("login-desktop-wechat")).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});

it.each(["missing bridge", "missing locks", "unexpected origin"])("keeps just email login available for CN with %s", async condition => {
  if (condition === "missing bridge") vi.stubGlobal("__TAURI__", undefined);
  else if (condition === "missing locks") vi.stubGlobal("navigator", {});
  else regions.cn = "https://other.example";
  renderLogin();
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  expect(screen.queryByTestId("login-desktop-wechat")).toBeNull();
});

it.each([["/aidt", "/aidt"], ["//outside.example", "/home"]])("exchanges a CN code and sanitizes next=%s", async (next, target) => {
  await scan(next);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(target));
  expect(auth.request).toHaveBeenCalledTimes(1);
  expect(auth.request).toHaveBeenCalledWith("/auth/wechat/login", {
    method: "POST", body: { code: "authorized" }, sessionToken: null, expectedAccountOrigin: regions.cn,
  });
  expect(auth.startSession).toHaveBeenCalledWith(login, { expectedToken: null });
  expect(readLoginAccountHint()).toMatchObject({ userId: login.userId, method: "wechat", email: null });
});

it.each(["cancel", "native failure", "exchange failure", "incomplete response"])("allows retry after %s without installing a session", async outcome => {
  if (outcome === "cancel") invoke.mockResolvedValueOnce(null);
  if (outcome === "native failure") invoke.mockRejectedValueOnce(new Error("native failure"));
  if (outcome === "exchange failure") auth.request.mockRejectedValueOnce(new Error("exchange failure"));
  if (outcome === "incomplete response") auth.request.mockResolvedValueOnce({ userId: login.userId });
  await scan();
  await waitFor(() => expect(screen.getByTestId("login-desktop-wechat")).toBeEnabled());
  expect(screen.getByTestId("login-submit")).toBeEnabled();
  if (outcome === "cancel") expect(screen.queryByTestId("login-error")).toBeNull();
  else expect(screen.getByTestId("login-error")).toHaveTextContent(/微信/);
  expect(auth.request).toHaveBeenCalledTimes(outcome === "cancel" || outcome === "native failure" ? 0 : 1);
  expect(auth.startSession).not.toHaveBeenCalled();
  expect(readLoginAccountHint()).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});

it.each(["region", "session"])("rejects a change of %s while the code is being exchanged", async change => {
  let finish!: (response: typeof login) => void;
  auth.request.mockReturnValueOnce(new Promise<typeof login>(resolve => { finish = resolve; }));
  await scan();
  await waitFor(() => expect(auth.request).toHaveBeenCalledTimes(1));
  if (change === "region") current = "us";
  else localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "other-session");
  await act(async () => { finish(login); });
  expect(auth.startSession).not.toHaveBeenCalled();
  expect(localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBe(change === "session" ? "other-session" : null);
  expect(readLoginAccountHint()).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});

it.each(["region", "session"])("rejects a late code when another window changes the %s during scanning", async change => {
  let finish!: (code: string) => void;
  invoke.mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }));
  await scan();
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  expect(screen.getByTestId("login-cloud-service")).toBeDisabled();
  if (change === "region") current = "us";
  else localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "other-session");
  await act(async () => { finish("authorized"); });
  expect(auth.request).not.toHaveBeenCalled();
  expect(auth.startSession).not.toHaveBeenCalled();
  expect(localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBe(change === "session" ? "other-session" : null);
  expect(navigate).not.toHaveBeenCalled();
});
