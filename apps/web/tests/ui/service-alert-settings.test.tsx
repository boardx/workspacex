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
  expect(await screen.findByText("未设置收件人")).toBeVisible();
});

it("does not claim delivery is enabled without a configured mail transport", async () => {
  apiRequest.mockResolvedValue({ ...initial, mailConfigured: false, recipients: ["ops@example.org"] });
  render(<ServiceAlertSettings />);
  expect(await screen.findByRole("alert")).toHaveTextContent("尚未配置");
  expect(screen.queryByText(/已启用/)).toBeNull();
});
