import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SessionProvider } from "@/components/session/session-provider";
import { LoginForm } from "@/components/entry/login-form";
import { ModelRoutingPolicyPanel } from "@/components/shell/model-routing-policy-panel";
import { CreditFailureDetails } from "@/components/billing/credit-consumption-notice";
import { EditionProvider } from "@/lib/edition";
import { ApiError, SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { createDefaultPolicyForPreset, readCachedModelRoutingPolicy } from "@/lib/model-routing-policy";

const login = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", async original => ({ ...await original<typeof import("@/lib/auth")>(), login }));

const regions = { cn: "https://app.workspacex.cn", us: "https://app.workspacex.us", devapp: "https://devapp.boardx.us" };
let current: keyof typeof regions;
let rejectChange: boolean;
const api = vi.fn<typeof fetch>(async (input, init) => {
  if (input === "/_core/mode") {
    expect(init?.credentials).toBe("omit");
    if (init?.method === "POST") {
      if (rejectChange) return new Response(null, { status: 500 });
      current = JSON.parse(String(init.body)).cloud_region;
    }
    return Response.json({ ok: true, cloud_region: current, cloud_origin: regions[current], regions, cloud_region_selectable: true });
  }
  if (input === "/v1/runtime/policy") {
    if (init?.method === "POST") return new Response(null, { status: 503 });
    return Response.json({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
  }
  return Response.json({ ok: true, ollama_running: true, models: [], pulls: {} });
});

beforeEach(() => {
  current = "cn";
  rejectChange = false;
  window.localStorage.clear();
  api.mockClear();
  login.mockReset().mockRejectedValue(new Error("fixture"));
  vi.stubGlobal("fetch", api);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function renderLocal(child: React.ReactNode) {
  render(<EditionProvider edition="local"><SessionProvider>{child}</SessionProvider></EditionProvider>);
}

it("switches the signed-out desktop to the billing service before accepting new credentials", async () => {
  renderLocal(<LoginForm state="default" />);
  const select = await screen.findByTestId("login-cloud-service");
  await waitFor(() => expect(select).toBeEnabled());
  expect(select).toHaveValue("cn");
  const password = screen.getByTestId("login-password");
  fireEvent.change(password, { target: { value: "previous" } });
  fireEvent.change(select, { target: { value: "devapp" } });
  expect(password).toHaveValue("");
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  await waitFor(() => expect(select).toHaveValue("devapp"));
  expect(api).toHaveBeenCalledWith("/_core/mode", expect.objectContaining({
    method: "POST", body: JSON.stringify({ cloud_region: "devapp" }), credentials: "omit",
  }));
  expect(login).not.toHaveBeenCalled();
  fireEvent.change(screen.getByTestId("login-email"), { target: { value: "test@example.com" } });
  fireEvent.change(password, { target: { value: "new" } });
  fireEvent.click(screen.getByTestId("login-submit"));
  await waitFor(() => expect(login).toHaveBeenCalledWith("test@example.com", "new", regions.devapp));
  expect(current).toBe("devapp");
});

it("submits the desktop WebView's autofilled values even without input events", async () => {
  renderLocal(<LoginForm state="default" />);
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  (screen.getByTestId("login-email") as HTMLInputElement).value = "test@example.com";
  (screen.getByTestId("login-password") as HTMLInputElement).value = "autofill-test";
  fireEvent.submit(screen.getByTestId("login-form"));
  await waitFor(() => expect(login).toHaveBeenCalledWith("test@example.com", "autofill-test", regions.cn));
});

it("distinguishes missing organization access from a credential failure", async () => {
  login.mockResolvedValueOnce({ orgs: [], userId: "test-user" });
  renderLocal(<LoginForm state="default" />);
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  fireEvent.submit(screen.getByTestId("login-form"));
  expect(await screen.findByTestId("login-error")).toHaveTextContent("没有可用组织");
  expect(screen.getByTestId("login-submit")).toBeEnabled();
});

it("does not submit a password when the desktop cannot verify its configured service", async () => {
  api.mockResolvedValueOnce(new Response(null, { status: 503 }));
  renderLocal(<LoginForm state="default" />);
  expect(await screen.findByText(/无法确认账号服务/)).toBeInTheDocument();
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  fireEvent.submit(screen.getByTestId("login-form"));
  expect(login).not.toHaveBeenCalled();
});

it.each(["write error", "new session", "service changed elsewhere"])("keeps credentials local after %s", async scenario => {
  renderLocal(<LoginForm state="default" />);
  const select = await screen.findByTestId("login-cloud-service");
  await waitFor(() => expect(select).toBeEnabled());
  if (scenario === "service changed elsewhere") {
    current = "us";
    fireEvent.click(screen.getByTestId("login-submit"));
  } else {
    rejectChange = scenario === "write error";
    if (!rejectChange) window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "other-tab");
    fireEvent.change(select, { target: { value: "devapp" } });
  }
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeDisabled());
  expect(await screen.findByText(/无法确认账号服务/)).toBeInTheDocument();
  expect(login).not.toHaveBeenCalled();
  if (!rejectChange) expect(api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});

it("shows the real account service for B and does not activate an unconfirmed policy", async () => {
  current = "devapp";
  const onPolicySaved = vi.fn();
  renderLocal(<ModelRoutingPolicyPanel onPolicySaved={onPolicySaved} />);
  expect(screen.getByTestId("policy-save-btn-top")).toBeDisabled();
  expect(screen.getByTestId("policy-preset-hybrid-cn")).toBeDisabled();
  await waitFor(() => expect(screen.getByTestId("policy-save-btn")).toBeEnabled());
  fireEvent.click(screen.getByTestId("policy-preset-hybrid-cn"));
  expect(screen.getByText(/尚未保存 · B/)).toBeVisible();
  expect(await screen.findByTestId("desktop-credit-source")).toHaveTextContent("devapp.boardx.us");
  fireEvent.click(screen.getByTestId("policy-save-btn"));
  await waitFor(() => expect(screen.getByTestId("policy-save-status-top")).toHaveTextContent("未能确认"));
  expect(onPolicySaved).not.toHaveBeenCalled();
  expect(readCachedModelRoutingPolicy().preset).toBe("local-only");
});

it("offers account verification next to a real personal credit failure", async () => {
  renderLocal(<CreditFailureDetails notice={{ code: "credit_required", ownerType: "user", rechargePath: "/billing" }} />);
  expect(await screen.findByText(/app.workspacex.cn/)).toBeInTheDocument();
  expect(screen.getByText("核对账号服务")).toHaveAttribute("href", "/settings/models");
  expect(screen.getByText("前往充值")).toHaveAttribute("href", "/billing");
});

it("does not probe or switch desktop services on the website", () => {
  render(<SessionProvider><LoginForm state="default" /></SessionProvider>);
  expect(screen.queryByTestId("login-cloud-service")).toBeNull();
  expect(api.mock.calls.some(([input]) => input === "/_core/mode")).toBe(false);
});

const temporary = () => Response.json({
  ok: true, cloud_region: "cn", cloud_origin: "http://127.0.0.1:43111", regions,
  cloud_region_selectable: false, cloud_region_recoverable: true,
});

async function fillLogin() {
  renderLocal(<LoginForm state="default" />);
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  fireEvent.change(screen.getByTestId("login-email"), { target: { value: "test@example.com" } });
  fireEvent.change(screen.getByTestId("login-password"), { target: { value: "secret" } });
}

it("recovers a displaced gateway on the same page without posting to the temporary address", async () => {
  await fillLogin();
  api.mockResolvedValueOnce(temporary()).mockResolvedValueOnce(temporary());
  fireEvent.click(screen.getByTestId("login-submit"));
  fireEvent.click(await screen.findByRole("button", { name: "刷新" }));
  const picker = screen.getByTestId("login-cloud-service");
  await waitFor(() => expect(picker).toHaveValue(""));
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  expect(screen.getByTestId("login-email")).toHaveValue("test@example.com");
  expect(screen.getByTestId("login-password")).toHaveValue("");
  expect(login).not.toHaveBeenCalled();
  fireEvent.change(picker, { target: { value: "cn" } });
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  expect(picker).toHaveValue("cn");
  expect(api).toHaveBeenCalledWith("/_core/mode", expect.objectContaining({
    method: "POST", body: JSON.stringify({ cloud_region: "cn" }),
  }));
  expect(login).not.toHaveBeenCalled();
});

it("offers a real choice after a full reload on a temporary service, without assuming CN", async () => {
  api.mockResolvedValueOnce(temporary());
  renderLocal(<LoginForm state="default" />);
  const picker = await screen.findByTestId("login-cloud-service");
  await waitFor(() => expect(picker).toBeEnabled());
  expect(picker).toHaveValue("");
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  fireEvent.change(picker, { target: { value: "us" } });
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  expect(picker).toHaveValue("us");
});

it.each(["cn", "us"] as const)("keeps the last selection on repeated errors and verifies %s before retrying", async region => {
  await fillLogin();
  api.mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  fireEvent.click(screen.getByTestId("login-submit"));
  const refresh = await screen.findByRole("button", { name: "刷新" });
  fireEvent.click(refresh);
  await waitFor(() => expect(refresh).toBeEnabled());
  expect(screen.getByTestId("login-cloud-service")).toHaveValue("cn");
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  current = region;
  fireEvent.click(refresh);
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  expect(screen.getByTestId("login-cloud-service")).toHaveValue(region);
  expect(screen.getByTestId("login-password")).toHaveValue(region === "cn" ? "secret" : "");
  expect(login).not.toHaveBeenCalled();
  if (region === "cn") {
    fireEvent.click(screen.getByTestId("login-submit"));
    await waitFor(() => expect(login).toHaveBeenCalledTimes(1));
  }
});

it.each([404, 200])("does not turn a missing desktop gateway contract (%s) into unchecked login", async status => {
  vi.stubGlobal("__TAURI__", { core: {} });
  api.mockResolvedValueOnce(Response.json({ ok: true }, { status }));
  renderLocal(<LoginForm state="default" />);
  const refresh = await screen.findByRole("button", { name: "刷新" });
  expect(screen.getByTestId("login-cloud-service")).toBeDisabled();
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  fireEvent.click(refresh);
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  expect(screen.getByTestId("login-cloud-service")).toHaveValue("cn");
});

it("respects an explicitly fixed gateway and checks that it stays fixed", async () => {
  const fixed = () => Response.json({
    ok: true, cloud_region_selectable: false, cloud_region_recoverable: false,
    cloud_origin: "https://accounts.example.test",
  });
  api.mockResolvedValueOnce(fixed()).mockResolvedValueOnce(fixed());
  await fillLogin();
  expect(screen.queryByTestId("login-cloud-service")).toBeNull();
  fireEvent.click(screen.getByTestId("login-submit"));
  await waitFor(() => expect(login).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByTestId("login-submit"));
  expect(await screen.findByText(/无法确认账号服务/)).toBeVisible();
  expect(login).toHaveBeenCalledTimes(1);
});

it("returns from password reset to a usable picker when the gateway changes", async () => {
  await fillLogin();
  fireEvent.click(screen.getByTestId("login-forgot-link"));
  fireEvent.change(screen.getByTestId("login-forgot-email"), { target: { value: "test@example.com" } });
  api.mockResolvedValueOnce(temporary()).mockResolvedValueOnce(temporary());
  fireEvent.click(screen.getByTestId("login-forgot-submit"));
  fireEvent.click(await screen.findByRole("button", { name: "刷新" }));
  await waitFor(() => expect(screen.getByTestId("login-cloud-service")).toHaveValue(""));
  expect(screen.queryByTestId("login-forgot-panel")).toBeNull();
  expect(api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});

it("does not resend the password after a service change", async () => {
  login.mockRejectedValueOnce(new ApiError(403, "EMAIL_NOT_VERIFIED", null));
  await fillLogin();
  fireEvent.click(screen.getByTestId("login-submit"));
  const resend = await screen.findByTestId("login-verification-resend");
  current = "us";
  fireEvent.click(resend);
  expect(await screen.findByText(/无法确认账号服务/)).toBeVisible();
  expect(resend).toBeDisabled();
  expect(api.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});

it("does not install a late fixed-service session after the gateway changed", async () => {
  const fixed = () => Response.json({ ok: true, cloud_region_selectable: false, cloud_origin: "https://fixed.example" });
  api.mockResolvedValueOnce(fixed()).mockResolvedValueOnce(fixed());
  login.mockResolvedValueOnce({ sessionToken: "stale", orgs: ["org"], userId: "user" });
  await fillLogin();
  fireEvent.click(screen.getByTestId("login-submit"));
  expect(await screen.findByText(/无法确认账号服务/)).toBeVisible();
  expect(window.localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBeNull();
});

it("keeps WebView autofill on the same verified service without automatically resubmitting", async () => {
  renderLocal(<LoginForm state="default" />);
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  const email = screen.getByTestId("login-email") as HTMLInputElement;
  const password = screen.getByTestId("login-password") as HTMLInputElement;
  email.value = "test@example.com";
  password.value = "autofill";
  api.mockResolvedValueOnce(new Response(null, { status: 503 }));
  fireEvent.submit(screen.getByTestId("login-form"));
  fireEvent.click(await screen.findByRole("button", { name: "刷新" }));
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  expect(email).toHaveValue("test@example.com");
  expect(password).toHaveValue("autofill");
  expect(login).not.toHaveBeenCalled();
});

it("does not clear a newer session on refresh or submit credentials over it", async () => {
  await fillLogin();
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "other-session");
  fireEvent.click(screen.getByTestId("login-submit"));
  const refresh = await screen.findByRole("button", { name: "刷新" });
  fireEvent.click(refresh);
  await waitFor(() => expect(refresh).toBeEnabled());
  expect(window.localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBe("other-session");
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  expect(login).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "退出并选择服务" }));
  await waitFor(() => expect(screen.getByTestId("login-submit")).toBeEnabled());
  expect(screen.getByTestId("login-password")).toHaveValue("");
});

it("asks for confirmation if the gateway changed between verification and credential dispatch", async () => {
  login.mockRejectedValueOnce(new ApiError(409, "ACCOUNT_SERVICE_CHANGED", null));
  await fillLogin();
  fireEvent.click(screen.getByTestId("login-submit"));
  const refresh = await screen.findByRole("button", { name: "刷新" });
  expect(screen.getByTestId("login-submit")).toBeDisabled();
  current = "us";
  fireEvent.click(refresh);
  await waitFor(() => expect(screen.getByTestId("login-cloud-service")).toHaveValue("us"));
  expect(screen.getByTestId("login-password")).toHaveValue("");
  expect(login).toHaveBeenCalledTimes(1);
});
