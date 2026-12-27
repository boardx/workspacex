import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ServiceAlertSettings } from "@/components/admin/service-alert-settings";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ apiRequest }));
afterEach(() => { cleanup(); apiRequest.mockReset(); });

const initial = {
  recipients: [], monitoringConfigured: true, mailConfigured: true, lastObservedAt: null, pendingRetries: 0,
};

it("validates before saving, reports the persisted count and can turn alerts off", async () => {
  apiRequest.mockImplementation(async (_path, opts) => ({ ...initial, ...opts?.body }));
  render(<ServiceAlertSettings />);
  const input = await screen.findByLabelText("告警收件人");
  const save = screen.getByRole("button", { name: "保存收件人" });
  fireEvent.change(input, { target: { value: "broken" } });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent("邮箱格式");
  expect(apiRequest).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { value: "One@example.org， two@example.org" } });
  fireEvent.click(save);
  expect(await screen.findByText("已启用，通知 2 位收件人")).toBeVisible();
  expect(apiRequest).toHaveBeenLastCalledWith("/system/service-alerts", {
    method: "PUT", body: { recipients: ["one@example.org", "two@example.org"] },
  });
  fireEvent.change(input, { target: { value: "" } });
  fireEvent.click(save);
  expect(await screen.findByRole("dialog")).toHaveTextContent("移除全部 2 位收件人");
  expect(apiRequest).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "确认关闭" }));
  expect(await screen.findByText("未设置收件人")).toBeVisible();
});

it("does not claim delivery is enabled without a configured mail transport", async () => {
  apiRequest.mockResolvedValue({ ...initial, mailConfigured: false, recipients: ["ops@example.org"] });
  render(<ServiceAlertSettings />);
  expect(await screen.findByRole("alert")).toHaveTextContent("尚未配置");
  expect(screen.queryByText(/已启用/)).toBeNull();
});

it("normalizes pasted rows, ignores no-op edits and restores the saved list", async () => {
  const current = { ...initial, recipients: ["one@example.org", "two@example.org"] };
  apiRequest.mockImplementation(async (_path, opts) => ({ ...current, ...opts?.body }));
  render(<ServiceAlertSettings />);
  const input = await screen.findByLabelText("告警收件人");
  const save = screen.getByRole("button", { name: "保存收件人" });
  fireEvent.change(input, { target: { value: "ONE@example.org\n two@example.org，one@EXAMPLE.org" } });
  expect(save).toBeDisabled();
  expect(screen.getByText("已合并重复地址")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "撤销更改" }));
  expect(input).toHaveValue(current.recipients.join(", "));
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: "a@example.org；B@example.org\n a@example.org" } });
  fireEvent.click(save);
  expect(await screen.findByText("已保存")).toBeVisible();
  expect(apiRequest).toHaveBeenCalledTimes(2);
  expect(apiRequest).toHaveBeenLastCalledWith("/system/service-alerts", {
    method: "PUT", body: { recipients: ["a@example.org", "b@example.org"] },
  });
});

it("distinguishes invalid mailboxes from the recipient limit and protects against accidental shutdown", async () => {
  apiRequest.mockResolvedValue({ ...initial, recipients: ["admin@example.org"] });
  render(<ServiceAlertSettings />);
  const input = await screen.findByLabelText("告警收件人");
  const save = screen.getByRole("button", { name: "保存收件人" });
  function submit(value: string) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(save);
  }
  submit("a@example.org,broken");
  expect(input).toHaveFocus();
  expect(input).toHaveAccessibleDescription(/broken/);
  submit(Array.from({ length: 11 }, (_, i) => i + "@example.org").join(";"));
  expect(screen.getByRole("alert")).toHaveTextContent("最多可添加 10");
  submit("，;；");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("请输入邮箱地址");
  submit("");
  expect(await screen.findByRole("dialog")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(input).toHaveValue("");
  expect(apiRequest).toHaveBeenCalledTimes(1);
});

it("keeps a failed draft available and retries the write without reloading the settings", async () => {
  apiRequest.mockResolvedValueOnce(initial).mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce({ ...initial, recipients: ["a@example.org"] });
  render(<ServiceAlertSettings />);
  const input = await screen.findByLabelText("告警收件人");
  fireEvent.change(input, { target: { value: "a@example.org" } });
  fireEvent.click(screen.getByRole("button", { name: "保存收件人" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("保留");
  expect(input).toHaveValue("a@example.org");
  fireEvent.click(screen.getByRole("button", { name: "重试保存" }));
  expect(await screen.findByText("已保存")).toBeVisible();
  expect(apiRequest).toHaveBeenCalledTimes(3);
  expect(apiRequest.mock.calls[2]).toEqual(apiRequest.mock.calls[1]);
});
