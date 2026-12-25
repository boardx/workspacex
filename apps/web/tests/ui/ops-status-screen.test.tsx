/**
 * OPS-1 —— 平台后台「运营状态」屏。
 *
 * 2026-09-03 人类反馈：「测试邮件的功能不要放在系统异常下面，放到平台后台的一个
 * 新的菜单叫运营状态」——`TestMailPanel` 从旧 `feedback-screen.tsx` 挪到这里，这个文件
 * 是那组用例（成功/失败/非超管）搬家后的落点。原用例曾在 `admin-feedback-live.test.tsx`
 * 头注编号⑥；那个文件已随 B3.6 旧屏退役一并删除（测试邮件相关的两条早在搬家时移除）。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const apiRequest = vi.fn();
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return { ...actual, apiRequest: (...a: unknown[]) => apiRequest(...a) };
});

import { OpsStatusScreen } from "@/components/admin/ops-status-screen";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("OPS-1 运营状态屏——测试邮件", () => {
  it("超管发一封：成功显示收件人与供应商回执，失败显示契约码与归类", async () => {
    const { ApiError } = await import("@/lib/api-client");
    let attempt = 0;
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: { to?: string } }) => {
      if (path === "/system/mail/test") {
        attempt += 1;
        if (attempt === 1) {
          expect(opts?.body).toEqual({}); // 留空 = 发给当前账号，不传 to
          return { sentTo: "admin@example.com", subject: "WorkspaceX 测试邮件 2026-09-02T10:00:00.000Z", providerMessageId: "cf-1", sentAt: "2026-09-02T10:00:00.000Z" };
        }
        expect(opts?.body).toEqual({ to: "ops@example.com" });
        throw new ApiError(503, "MAIL_SEND_FAILED", { reasonCode: "MAIL_SEND_FAILED", category: "provider_http_502" });
      }
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    expect(screen.getByRole("link", { name: "服务状态" })).toHaveAttribute("href", "/status");
    expect(screen.getByRole("link", { name: "上报设置" })).toHaveAttribute("href", "/platform-admin/telemetry");
    fireEvent.click(screen.getByTestId("admin-ops-status-test-mail-send"));
    const sent = await screen.findByTestId("admin-ops-status-test-mail-sent");
    expect(sent.textContent).toContain("admin@example.com");
    expect(sent.textContent).toContain("cf-1");

    fireEvent.change(screen.getByTestId("admin-ops-status-test-mail-to"), { target: { value: "ops@example.com" } });
    fireEvent.click(screen.getByTestId("admin-ops-status-test-mail-send"));
    const failed = await screen.findByTestId("admin-ops-status-test-mail-failed");
    expect(failed.textContent).toContain("MAIL_SEND_FAILED");
    expect(failed.textContent).toContain("provider_http_502");
  });

  it("非超管点发送：403 NOT_PLATFORM_SUPERUSER 渲染成一句身份说明，不是通用失败文案", async () => {
    const { ApiError } = await import("@/lib/api-client");
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/system/mail/test") throw new ApiError(403, "NOT_PLATFORM_SUPERUSER", {});
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    fireEvent.click(screen.getByTestId("admin-ops-status-test-mail-send"));
    const failed = await screen.findByTestId("admin-ops-status-test-mail-failed");
    expect(failed.textContent).toContain("仅平台运维");
  });
});

/**
 * 「忘记密码限流状态」（issue #2632）——一次真实支持事故的直接产物,见组件文件头注。
 */
describe("OPS-1 运营状态屏——忘记密码限流状态", () => {
  it("未注册邮箱：明确说查不到账号，不是发信失败", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/auth/password-reset/inspect-throttle") {
        return {
          registered: false, issuedInLast24h: 0, dailyCap: 5, overDailyCap: false,
          lastIssuedAt: null, cooldownSeconds: 60, cooling: false, cooldownEndsAt: null,
        };
      }
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    fireEvent.change(screen.getByTestId("admin-ops-status-reset-throttle-email"), { target: { value: "nobody@example.com" } });
    fireEvent.click(screen.getByTestId("admin-ops-status-reset-throttle-check"));
    const unregistered = await screen.findByTestId("admin-ops-status-reset-throttle-unregistered");
    expect(unregistered.textContent).toContain("查不到对应账号");
  });

  it("已超过每日上限：明确说明新请求会被无声跳过——正是这次事故的真实成因", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/auth/password-reset/inspect-throttle") {
        return {
          registered: true, issuedInLast24h: 5, dailyCap: 5, overDailyCap: true,
          lastIssuedAt: "2026-09-04T11:00:00.000Z", cooldownSeconds: 60, cooling: false, cooldownEndsAt: null,
        };
      }
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    fireEvent.change(screen.getByTestId("admin-ops-status-reset-throttle-email"), { target: { value: "usam@boardx.us" } });
    fireEvent.click(screen.getByTestId("admin-ops-status-reset-throttle-check"));
    const result = await screen.findByTestId("admin-ops-status-reset-throttle-result");
    expect(result.textContent).toContain("5");
    expect(result.textContent).toContain("已到每日上限");
  });

  it("正在冷却：显示还要等到几点才会再发", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/auth/password-reset/inspect-throttle") {
        return {
          registered: true, issuedInLast24h: 1, dailyCap: 5, overDailyCap: false,
          lastIssuedAt: "2026-09-04T11:59:50.000Z", cooldownSeconds: 60, cooling: true,
          cooldownEndsAt: "2026-09-04T12:00:50.000Z",
        };
      }
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    fireEvent.change(screen.getByTestId("admin-ops-status-reset-throttle-email"), { target: { value: "a@b.com" } });
    fireEvent.click(screen.getByTestId("admin-ops-status-reset-throttle-check"));
    const result = await screen.findByTestId("admin-ops-status-reset-throttle-result");
    expect(result.textContent).toContain("冷却内");
  });

  it("没有被限流：明确说明问题不在这里，把排查方向指回发信通路本身", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/auth/password-reset/inspect-throttle") {
        return {
          registered: true, issuedInLast24h: 1, dailyCap: 5, overDailyCap: false,
          lastIssuedAt: "2026-09-04T09:00:00.000Z", cooldownSeconds: 60, cooling: false, cooldownEndsAt: null,
        };
      }
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    fireEvent.change(screen.getByTestId("admin-ops-status-reset-throttle-email"), { target: { value: "a@b.com" } });
    fireEvent.click(screen.getByTestId("admin-ops-status-reset-throttle-check"));
    const result = await screen.findByTestId("admin-ops-status-reset-throttle-result");
    expect(result.textContent).toContain("当前没有被限流");
  });

  it("非超管查询：403 渲染成一句身份说明", async () => {
    const { ApiError } = await import("@/lib/api-client");
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/auth/password-reset/inspect-throttle") throw new ApiError(403, "NOT_PLATFORM_SUPERUSER", {});
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    fireEvent.change(screen.getByTestId("admin-ops-status-reset-throttle-email"), { target: { value: "a@b.com" } });
    fireEvent.click(screen.getByTestId("admin-ops-status-reset-throttle-check"));
    const failed = await screen.findByTestId("admin-ops-status-reset-throttle-failed");
    expect(failed.textContent).toContain("仅平台运维");
  });
});

/**
 * 「服务可用性」（issue #2645）——运营状态屏的红绿 bar + 精确可用性百分比，见组件
 * 文件头 2026-09-04 一节。
 */
describe("OPS-1 运营状态屏——服务可用性", () => {
  it("已配置且有数据：红绿 bar 按数量渲染，百分比精确到小数点后两位", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/system/uptime") {
        return {
          service: "dev_app",
          configured: true,
          target: "https://dev.example.test/",
          windowHours: 24,
          bucketMinutes: 15,
          buckets: [
            { from: "2026-09-04T00:00:00.000Z", to: "2026-09-04T00:15:00.000Z", checks: 1, downChecks: 0, status: "up" },
            { from: "2026-09-04T00:15:00.000Z", to: "2026-09-04T00:30:00.000Z", checks: 1, downChecks: 1, status: "down" },
            { from: "2026-09-04T00:30:00.000Z", to: "2026-09-04T00:45:00.000Z", checks: 0, downChecks: 0, status: "no_data" },
            { from: "2026-09-04T00:45:00.000Z", to: "2026-09-04T01:00:00.000Z", checks: 1, downChecks: 0, status: "up" },
          ],
          totalChecks: 3,
          upChecks: 2,
          availabilityPercent: 66.67,
        };
      }
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    const bar = await screen.findByTestId("admin-ops-status-uptime-bar");
    expect(screen.getAllByTestId("admin-ops-status-uptime-segment-up")).toHaveLength(2);
    expect(screen.getAllByTestId("admin-ops-status-uptime-segment-down")).toHaveLength(1);
    expect(screen.getAllByTestId("admin-ops-status-uptime-segment-empty")).toHaveLength(1);
    expect(bar.children).toHaveLength(4);
    const timeline = screen.getByRole("slider", { name: "服务可用性时间线" });
    fireEvent.change(timeline, { target: { value: "0" } });
    expect(timeline).toHaveAttribute("aria-valuetext", screen.getByTestId("uptime-selection").textContent ?? "");
    expect(screen.getByTestId("admin-ops-status-uptime-target").textContent).toContain("https://dev.example.test/");
    const percent = screen.getByTestId("admin-ops-status-uptime-percent");
    expect(percent.textContent).toContain("66.67%");
    expect(percent.textContent).toContain("3 次探活中 2 次可用");
  });

  it("未配置探活目标：明确说明未配置，不是渲染一条空 bar", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/system/uptime") {
        return { service: "public_app", configured: false, target: null, windowHours: 24, bucketMinutes: 15, buckets: [], totalChecks: 0, upChecks: 0, availabilityPercent: null };
      }
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    const unconfigured = await screen.findByTestId("admin-ops-status-uptime-unconfigured");
    expect(unconfigured.textContent).toContain("DEV_APP_UPTIME_URL");
    expect(screen.queryByTestId("admin-ops-status-uptime-bar")).toBeNull();
  });

  it("非超管：403 渲染成一句身份说明", async () => {
    const { ApiError } = await import("@/lib/api-client");
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/system/uptime") throw new ApiError(403, "NOT_PLATFORM_SUPERUSER", {});
      return {};
    });

    render(<OpsStatusScreen state="default" />);
    const failed = await screen.findByTestId("admin-ops-status-uptime-failed");
    expect(failed.textContent).toContain("仅平台运维");
  });
});

describe("platform operator diagnostics", () => {
  const initialUrl = window.location.href;
  const initialState = window.history.state;
  afterEach(() => window.history.replaceState(initialState, "", initialUrl));

  it("restores safe tabs and navigates history without reloading panels or exposing diagnostic fields", () => {
    apiRequest.mockResolvedValue({});
    window.history.replaceState({ source: "admin" }, "", "/platform-admin/ops-status?org=demo&tab=mail#health");
    render(<OpsStatusScreen state="default" />);
    const active = (name: string) => expect(screen.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
    active("邮件诊断");
    const reads = apiRequest.mock.calls.length;
    const input = screen.getByTestId("admin-ops-status-test-mail-to");
    fireEvent.change(input, { target: { value: "local@example.org" } });
    for (const [name, value] of [["模型消费", "cost"], ["记忆管理", "memory"], ["服务可用性", "uptime"]] as const) {
      fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
      active(name);
      expect(window.location.search).toBe("?org=demo&tab=" + value);
      expect(window.location.hash).toBe("#health");
      expect(window.history.state).toEqual({ source: "admin" });
    }
    for (const [value, name] of [["cost", "模型消费"], ["memory", "记忆管理"], ["other", "服务可用性"], ["mail", "邮件诊断"]] as const) {
      window.history.replaceState(null, "", "?tab=" + value);
      fireEvent(window, new PopStateEvent("popstate"));
      active(name);
    }
    expect(screen.getByTestId("admin-ops-status-test-mail-to")).toHaveValue("local@example.org");
    expect(apiRequest).toHaveBeenCalledTimes(reads);
  });

  it("validates both diagnostic addresses on blur, allows a blank test recipient and clears errors on correction", () => {
    apiRequest.mockResolvedValue({});
    window.history.replaceState(null, "", "?tab=mail");
    render(<OpsStatusScreen state="default" />);
    const mail = screen.getByTestId("admin-ops-status-test-mail-to");
    const throttle = screen.getByTestId("admin-ops-status-reset-throttle-email");
    fireEvent.blur(mail);
    expect(mail).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByTestId("admin-ops-status-test-mail-send")).toBeEnabled();
    expect(screen.getByTestId("admin-ops-status-reset-throttle-check")).toBeDisabled();
    for (const input of [mail, throttle]) {
      fireEvent.change(input, { target: { value: "bad@address" } });
      fireEvent.blur(input);
      expect(input).toHaveAccessibleDescription("请填写有效的邮箱地址。");
      fireEvent.submit(input.closest("form")!);
      expect(input).toHaveFocus();
      fireEvent.change(input, { target: { value: "valid@example.org" } });
      expect(input).toHaveAttribute("aria-invalid", "false");
      expect(input).not.toHaveAttribute("aria-describedby");
    }
    expect(apiRequest.mock.calls.flat()).not.toContain("/system/mail/test");
    expect(apiRequest.mock.calls.flat()).not.toContain("/auth/password-reset/inspect-throttle");
  });

  it("uses both contract validators, locks the address and prevents repeat submissions", async () => {
    let done!: (value: unknown) => void;
    const pending = new Promise((resolve) => { done = resolve; });
    apiRequest.mockImplementation(async (path: string) => path === "/system/mail/test" ? pending : {});
    render(<OpsStatusScreen state="default" />);
    for (const id of ["test-mail-to", "reset-throttle-email"]) {
      const input = screen.getByTestId(`admin-ops-status-${id}`);
      fireEvent.change(input, { target: { value: "bad@address" } });
      fireEvent.submit(input.closest("form")!);
      expect(input).toHaveAccessibleDescription("请填写有效的邮箱地址。");
    }
    expect(apiRequest.mock.calls.flat()).not.toContain("/auth/password-reset/inspect-throttle");
    const field = screen.getByTestId("admin-ops-status-test-mail-to");
    fireEvent.change(field, { target: { value: "ops@example.org" } });
    fireEvent.submit(field.closest("form")!);
    fireEvent.submit(field.closest("form")!);
    expect(apiRequest.mock.calls.filter(([path]) => path === "/system/mail/test")).toHaveLength(1);
    expect(field).toHaveAttribute("readonly");
    done({ sentTo: "ops@example.org", subject: "Test", sentAt: "2026-12-15T15:24:33Z", providerMessageId: null });
    expect(await screen.findByTestId("admin-ops-status-test-mail-sent")).toHaveTextContent(":33");
    expect(field).not.toHaveAttribute("readonly");
  });

  it("isolates uptime failure, refresh and interval filters from the operator's draft", async () => {
    let reads = 0;
    apiRequest.mockImplementation(async (path: string) => {
      if (path !== "/system/uptime") return {};
      if (++reads === 1) throw new Error("sensitive provider detail");
      return {
        configured: true, target: null, windowHours: 24, bucketMinutes: 15, availabilityPercent: null,
        totalChecks: 1, upChecks: 1, buckets: [
          { from: "2026-09-04T00:00:00Z", to: "2026-09-04T00:15:00Z", checks: 1, downChecks: 0, status: "up" },
          { from: "2026-09-04T00:15:00Z", to: "2026-09-04T00:30:00Z", checks: 0, downChecks: 0, status: "no_data" },
        ],
      };
    });
    render(<OpsStatusScreen state="default" />);
    const input = screen.getByTestId("admin-ops-status-test-mail-to");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "邮件诊断" }), { button: 0 });
    expect(input).toBeVisible();
    fireEvent.change(input, { target: { value: "draft@example.org" } });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "服务可用性" }), { button: 0 });
    expect(await screen.findByTestId("admin-ops-status-uptime-failed")).not.toHaveTextContent("sensitive");
    fireEvent.click(screen.getByText("刷新可用性"));
    expect(await screen.findByTestId("admin-ops-status-uptime-percent")).toHaveTextContent("暂无百分比");
    expect(screen.getByText("无记录时段 1 个")).toBeVisible();
    fireEvent.click(screen.getByText("查看分时明细"));
    expect(screen.getByRole("list", { name: "查看分时明细" }).children).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("仅显示中断或无记录时段"));
    expect(screen.getByRole("list", { name: "查看分时明细" }).children).toHaveLength(2);
    expect(input).toHaveValue("draft@example.org");
  });
});

it("navigates interruptions separately from missing checks and can return to current status", async () => {
  apiRequest.mockImplementation(async (path: string) => path === "/system/uptime" ? {
    configured: true, target: null, windowHours: 24, bucketMinutes: 15, availabilityPercent: 50, totalChecks: 2, upChecks: 1,
    buckets: [
      { from: "2026-09-04T00:00:00Z", to: "2026-09-04T00:15:00Z", checks: 1, downChecks: 1, status: "down" },
      { from: "2026-09-04T00:15:00Z", to: "2026-09-04T00:30:00Z", checks: 0, downChecks: 0, status: "no_data" },
      { from: "2026-09-04T00:30:00Z", to: "2026-09-04T00:45:00Z", checks: 1, downChecks: 0, status: "up" },
    ],
  } : {});
  render(<OpsStatusScreen state="default" />);
  const slider = await screen.findByRole("slider");
  fireEvent.click(screen.getByRole("button", { name: "上个异常时段" }));
  expect(slider).toHaveValue("1");
  fireEvent.click(screen.getByText("查看分时明细"));
  fireEvent.click(screen.getByLabelText("仅看中断"));
  const list = screen.getByRole("list", { name: "查看分时明细" });
  expect(list.children).toHaveLength(1);
  fireEvent.click(list.querySelector("button")!);
  expect(slider).toHaveValue("0");
  fireEvent.click(screen.getByRole("button", { name: "回到最新" }));
  expect(slider).toHaveValue("2");
  fireEvent.click(screen.getByRole("button", { name: "上个异常时段" }));
  expect(slider).toHaveValue("0");
  expect(screen.getByRole("button", { name: "下个异常时段" })).toBeDisabled();
  fireEvent.click(screen.getByLabelText("仅看中断"));
  fireEvent.click(screen.getByRole("button", { name: "下个异常时段" }));
  expect(slider).toHaveValue("1");
});

it("preserves the selected time and interruption filter across rolling windows, never showing stale checks on failure", async () => {
  let reads = 0;
  apiRequest.mockImplementation(async (path: string) => {
    if (path !== "/system/uptime") return {};
    reads++;
    if (reads === 3) throw new Error("stale outage");
    const start = Date.parse("2026-09-04T00:00:00Z") + (reads === 1 ? 0 : reads === 2 ? 16 : 90) * 60_000;
    const time = (index: number) => new Date(start + index * 15 * 60_000).toISOString();
    return {
      configured: true, target: null, windowHours: 24, bucketMinutes: 15,
      availabilityPercent: reads === 4 ? 100 : 0, totalChecks: 1, upChecks: reads === 4 ? 1 : 0,
      buckets: Array.from({ length: 4 }, (_, index) => {
        const checked = index === (reads === 1 ? 1 : 0);
        return {
          from: time(index), to: time(index + 1), checks: checked ? 1 : 0,
          downChecks: checked && reads !== 4 ? 1 : 0, status: !checked ? "no_data" : reads === 4 ? "up" : "down",
        };
      }),
    };
  });
  render(<OpsStatusScreen state="default" />);
  fireEvent.click(await screen.findByText("查看分时明细"));
  fireEvent.click(screen.getByLabelText("仅看中断"));
  fireEvent.click(screen.getByRole("button", { name: "上个异常时段" }));
  expect(screen.getByRole("slider")).toHaveValue("1");
  expect(screen.getByRole("button", { name: "下个异常时段" })).toBeDisabled();
  fireEvent.click(screen.getByText("刷新可用性"));
  expect(await screen.findByRole("slider")).toHaveValue("0");
  expect(screen.getByText("查看分时明细").closest("details")).toHaveAttribute("open");
  expect(screen.getByLabelText("仅看中断")).toBeChecked();
  expect(screen.getByRole("list", { name: "查看分时明细" }).children).toHaveLength(1);
  expect(screen.getByTestId("uptime-selection")).toHaveTextContent("中断 1/1");
  fireEvent.click(screen.getByText("刷新可用性"));
  expect(await screen.findByTestId("admin-ops-status-uptime-failed")).not.toHaveTextContent("stale outage");
  expect(screen.queryByTestId("admin-ops-status-uptime-bar")).toBeNull();
  expect(screen.queryByTestId("uptime-selection")).toBeNull();
  fireEvent.click(screen.getByText("刷新可用性"));
  expect(await screen.findByRole("slider")).toHaveValue("3");
  expect(screen.getByLabelText("仅看中断")).toBeChecked();
  expect(screen.getByRole("button", { name: "上个异常时段" })).toBeDisabled();
  expect(screen.queryByRole("list", { name: "查看分时明细" })).toBeNull();
});
