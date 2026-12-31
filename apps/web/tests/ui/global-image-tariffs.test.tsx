import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { globalImageTariffOperations, nativeTariffOperations, operations } from "@repo/contracts/billing-consumption";
import { ConsumptionSettingsPanel } from "@/components/admin/consumption-settings-panel";
import { GlobalImageTariffsPanel } from "@/components/admin/global-image-tariffs-panel";
import { I18nProvider } from "@/lib/i18n/provider";

const auth = vi.hoisted(() => ({
  status: "authenticated",
  session: { userId: "operator", currentOrgId: "org-a", sessionToken: "session-a" },
}));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => auth,
  useSession: () => auth,
}));

const request = vi.fn<(url: string, options: RequestInit) => Promise<Response>>();
const empty = { scope: "global", revision: null, items: [] };
const pack = { sku: "cn-basic", kind: "credit_topup", currency: "CNY", amountMinor: 1000, credits: 120 };
const catalog = { version: "cn-v3", market: "cn", enabledProviders: [], products: [{ ...pack, sku: "plus", amountMinor: 5000 }, pack] };
const active = {
  scope: "global",
  revision: "rev-1",
  items: [
    { modelId: "z-image-turbo", customerAmountMinor: "25", hundredthsPerQuantum: "300" },
    { modelId: "qwen-image-3.0", customerAmountMinor: "50", hundredthsPerQuantum: "600" },
    { modelId: "qwen-image-3.0-pro", customerAmountMinor: "100", hundredthsPerQuantum: "1200" },
  ].map((row) => ({
    ...row, modelProvider: "bailian-image", currency: "CNY", unit: "image", quantum: "1",
    version: "fixed-" + row.modelId, catalogVersion: "cn-v3",
  })),
};
const writes = () => request.mock.calls.filter(([, options]) => options.method === "PUT");
const review = () => screen.findByRole("button", { name: "核对并启用生图费率" });
function draft() {
  request.mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json(catalog));
  render(<GlobalImageTariffsPanel market="cn" />);
}
async function confirm() {
  fireEvent.click(await review());
  fireEvent.click(screen.getByTestId("platform-change-confirm"));
}

beforeEach(() => {
  auth.status = "authenticated";
  auth.session = { userId: "operator", currentOrgId: "org-a", sessionToken: "session-a" };
  request.mockReset();
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the live CN basis in consumption settings and verifies all three published rows before reporting success", async () => {
  let saved = false;
  request.mockImplementation(async (url, options) => {
    const { pathname, searchParams } = new URL(url, location.href);
    if (pathname.endsWith(operations.getPlatformSettings.path)) return Response.json({ creditPreflightEnabled: true });
    if (pathname.endsWith(nativeTariffOperations.listNativeTariffs.path)) return Response.json({ items: [] });
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer session-a");
    if (pathname.endsWith(nativeTariffOperations.getImagePricingBasis.path)) {
      expect(searchParams.get("orgId")).toBe("org-a");
      return Response.json(catalog);
    }
    expect(pathname.endsWith(globalImageTariffOperations.list.path)).toBe(true);
    expect(searchParams.has("orgId")).toBe(false);
    if (options.method === "PUT") {
      saved = true;
      return Response.json(active);
    }
    return Response.json(saved ? { ...active, items: [...active.items].reverse() } : empty);
  });
  render(<ConsumptionSettingsPanel market="cn" />);
  const button = await review();
  expect(screen.getByText(/cn-basic.*CNY 10.00.*120/)).toBeTruthy();
  fireEvent.click(button);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/所有个人和组织.*AIDT/)).toBeTruthy();
  for (const price of ["0.25", "0.50", "1.00"]) expect(dialog.getByText(price)).toBeTruthy();
  expect(dialog.getByText(/cn-v3/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "取消" }));
  expect(writes()).toHaveLength(0);
  await confirm();
  expect(await screen.findByText("全局生图费率已启用")).toBeTruthy();
  expect(screen.getByText(/rev-1/)).toBeTruthy();
  expect(screen.getByText("12.00")).toBeTruthy();
  expect(writes()).toHaveLength(1);
  expect(JSON.parse(String(writes()[0]![1].body))).toEqual({ expectedRevision: null, expectedCatalogVersion: "cn-v3" });
  expect(request.mock.calls.at(-1)?.[1].method).toBe("GET");
  expect(screen.queryByText("核对并启用生图费率")).toBeNull();
});

it("directs US operators to China and never reactivates a complete schedule", async () => {
  request.mockResolvedValueOnce(Response.json(active));
  const panel = (market: "us" | "cn") =>
    <I18nProvider initialLocale="en"><GlobalImageTariffsPanel market={market} /></I18nProvider>;
  const view = render(panel("us"));
  expect(screen.getByText(/Switch to the China market/)).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  view.rerender(panel("cn"));
  expect(await screen.findByText("Global image pricing is active")).toBeTruthy();
  expect(screen.getByText(/cn-v3/)).toBeTruthy();
  expect(screen.queryByText("Review and activate pricing")).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([401, 403])("removes the panel after HTTP %i", async (status) => {
  request.mockResolvedValueOnce(Response.json({}, { status }));
  const view = render(<GlobalImageTariffsPanel market="cn" />);
  await act(async () => {});
  expect(view.container.textContent).toBe("");
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  { ...catalog, products: [] },
  { ...catalog, products: [pack, { ...pack, sku: "tied" }] },
  { ...catalog, market: "us", products: [{ ...pack, currency: "USD" }] },
])("rejects an unusable CN pricing basis %#", async (quote) => {
  request.mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json(quote));
  render(<GlobalImageTariffsPanel market="cn" />);
  expect((await screen.findByRole("alert")).textContent).toContain("最低价人民币充值包");
  expect(screen.queryByText("核对并启用生图费率")).toBeNull();
  expect(writes()).toHaveLength(0);
});

it.each([409, 503])("requires an explicit reload after a failed activation (%i)", async (status) => {
  draft();
  request.mockResolvedValueOnce(Response.json({}, { status })).mockResolvedValueOnce(Response.json(active));
  await confirm();
  expect((await screen.findByRole("alert")).textContent).toContain(status === 409 ? "版本已变更" : "写入权限");
  expect(request).toHaveBeenCalledTimes(3);
  expect(screen.queryByText("核对并启用生图费率")).toBeNull();
  fireEvent.click(screen.getByText("重新读取费率"));
  expect(await screen.findByText("全局生图费率已启用")).toBeTruthy();
  expect(writes()).toHaveLength(1);
});

it.each([
  empty,
  { ...active, revision: "newer" },
  { ...active, items: active.items.slice(1) },
  { ...active, items: active.items.map((item) => ({ ...item, hundredthsPerQuantum: "999" })) },
])("fails closed on a missing, changed or incomplete readback %#", async (readback) => {
  draft();
  request.mockResolvedValueOnce(Response.json(active)).mockResolvedValueOnce(Response.json(readback));
  await confirm();
  expect((await screen.findByRole("alert")).textContent).toContain("未能核实");
  expect(screen.queryByText("全局生图费率已启用")).toBeNull();
  expect(writes()).toHaveLength(1);
});

it("discards a pending confirmation when the active organization changes", async () => {
  request.mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json(catalog))
    .mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json({ ...catalog, version: "cn-v4" }));
  const view = render(<GlobalImageTariffsPanel market="cn" />);
  fireEvent.click(await review());
  auth.session.currentOrgId = "org-b";
  view.rerender(<GlobalImageTariffsPanel market="cn" />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await screen.findByText(/cn-v4/)).toBeTruthy();
  expect(request.mock.calls.at(-1)?.[0]).toContain("orgId=org-b");
  expect(writes()).toHaveLength(0);
});

it("aborts an in-flight activation on a session change and prevents stale readback", async () => {
  let finish!: (value: Response) => void;
  request.mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json(catalog))
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(Response.json({}, { status: 403 }));
  const view = render(<GlobalImageTariffsPanel market="cn" />);
  await confirm();
  auth.session.sessionToken = "session-b";
  view.rerender(<GlobalImageTariffsPanel market="cn" />);
  expect(writes()[0]?.[1].signal?.aborted).toBe(true);
  await act(async () => finish(Response.json(active)));
  expect(view.container.textContent).toBe("");
  expect(request).toHaveBeenCalledTimes(4);
});
