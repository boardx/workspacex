import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { adminCatalogOperations as catalog } from "@repo/contracts/billing-pricing";
import { ProductCatalogSettings } from "@/components/admin/product-catalog-settings";
import { ApiError } from "@/lib/api-client";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(),
  apiRequest: request,
}));

const product = catalog.update.out.parse({
  sku: "pro-us-month-v1", kind: "subscription", owner: "user", cycle: "month",
  currency: "USD", market: "us", revision: "a".repeat(64),
  values: { amountMinor: 2900, baseCredits: 100, bonusCredits: 0, enabled: true, teamTerms: null },
});
const initial = { writable: true, items: [product] };
const price = () => screen.getByRole("spinbutton", { name: "价格 (USD)" });
const save = () => screen.getByRole("button", { name: "保存并生效" });

async function openEditor() {
  render(<ProductCatalogSettings market="us" kind="subscription" />);
  const trigger = await screen.findByRole("button", { name: "编辑" });
  fireEvent.click(trigger);
  await screen.findByRole("dialog", { name: "编辑商品 · pro-us-month-v1" });
  return trigger;
}

afterEach(() => { cleanup(); request.mockReset(); });

describe("商品目录侧栏", () => {
  it("聚焦价格，等值输入和撤销更改不写入，Esc 归还焦点", async () => {
    request.mockResolvedValueOnce(initial);
    const trigger = await openEditor();
    expect(price()).toHaveFocus();
    expect(save()).toBeDisabled();
    for (const original of ["29", "29.00"]) {
      fireEvent.change(price(), { target: { value: "29.01" } });
      expect(save()).toBeEnabled();
      fireEvent.change(price(), { target: { value: original } });
      expect(save()).toBeDisabled();
      fireEvent.submit(price().closest("form")!);
    }
    const enabled = screen.getByRole("checkbox", { name: "上架" });
    fireEvent.click(enabled);
    expect(save()).toBeEnabled();
    fireEvent.click(enabled);
    expect(save()).toBeDisabled();
    fireEvent.keyDown(price(), { key: "Escape" });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("修改后按 Esc 可继续编辑或明确放弃，不发写请求", async () => {
    request.mockResolvedValueOnce(initial);
    const trigger = await openEditor();
    fireEvent.change(price(), { target: { value: "29.01" } });
    fireEvent.keyDown(price(), { key: "Escape" });
    const confirm = await screen.findByRole("dialog", { name: "放弃商品修改？" });
    fireEvent.click(within(confirm).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(price()).toHaveFocus());
    expect(price()).toHaveValue(29.01);
    fireEvent.keyDown(price(), { key: "Escape" });
    fireEvent.click(await screen.findByRole("button", { name: "放弃修改" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("保存只发送一次，锁定输入和退出，重开后不保留旧回执", async () => {
    let resolve!: (out: typeof product) => void;
    const pending = new Promise<typeof product>(done => { resolve = done; });
    request.mockResolvedValueOnce(initial).mockReturnValueOnce(pending);
    const trigger = await openEditor();
    fireEvent.change(price(), { target: { value: "29.01" } });
    const form = price().closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(price()).toBeDisabled();
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
    expect(request).toHaveBeenCalledTimes(2);
    const values = { ...product.values, amountMinor: 2901 };
    expect(request).toHaveBeenLastCalledWith(catalog.update.path, {
      method: "PATCH", body: { market: "us", sku: product.sku, expectedRevision: product.revision, values },
    });
    resolve({ ...product, values, revision: "b".repeat(64) });
    expect(await screen.findByRole("status")).toHaveTextContent("已保存");
    await waitFor(() => expect(trigger).toHaveFocus());
    fireEvent.click(trigger);
    expect(price()).toHaveValue(29.01);
    expect(save()).toBeDisabled();
    expect(screen.queryByText(/已保存/)).toBeNull();
  });

  it("冲突时可在抽屉中刷新商品，必须使用新版本重新修改", async () => {
    const latest = { ...product, revision: "c".repeat(64), values: { ...product.values, amountMinor: 3000 } };
    request.mockResolvedValueOnce(initial).mockRejectedValueOnce(new ApiError(409, "CONFLICT", {}))
      .mockResolvedValueOnce({ writable: true, items: [latest] })
      .mockResolvedValueOnce({ ...latest, values: { ...latest.values, amountMinor: 3001 } });
    await openEditor();
    fireEvent.change(price(), { target: { value: "29.01" } });
    fireEvent.click(save());
    const dialog = within(screen.getByRole("dialog"));
    expect(await dialog.findByRole("alert")).toHaveTextContent("配置已被修改");
    expect(price()).toHaveValue(29.01);
    expect(save()).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "刷新配置" }));
    await waitFor(() => expect(price()).toHaveValue(30));
    expect(price()).toHaveFocus();
    expect(save()).toBeDisabled();
    fireEvent.change(price(), { target: { value: "30.01" } });
    fireEvent.click(save());
    await screen.findByRole("status");
    expect(request).toHaveBeenLastCalledWith(catalog.update.path, expect.objectContaining({
      body: expect.objectContaining({ expectedRevision: latest.revision }),
    }));
  });

  it("商品写入连接不可用时禁用编辑", async () => {
    request.mockResolvedValueOnce({ ...initial, writable: false });
    render(<ProductCatalogSettings market="us" kind="subscription" />);
    expect(await screen.findByRole("button", { name: "编辑" })).toBeDisabled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
