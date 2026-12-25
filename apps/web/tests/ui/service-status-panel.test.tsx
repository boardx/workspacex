import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceStatusPanel } from "@/components/admin/service-status-panel";
import { I18nProvider } from "@/lib/i18n/provider";
import { getServiceStatus, type ServiceStatus } from "@/lib/system-uptime";

vi.mock("@/lib/system-uptime", () => ({ getServiceStatus: vi.fn() }));
const load = vi.mocked(getServiceStatus);
const generatedAt = "2026-12-25T03:02:01.000Z";
const emptyDays = Array.from({ length: 30 }, (_, i) => ({
  date: new Date(Date.parse(generatedAt) - (29 - i) * 86_400_000).toISOString().slice(0, 10),
  checks: 0, downChecks: 0,
}));
const web: ServiceStatus["services"][number] = {
  id: "web", status: "up", checkedAt: generatedAt, latencyMs: 86, availability: 99.9,
  days: [
    ...emptyDays.slice(0, -2),
    { date: "2026-12-24", checks: 800, downChecks: 1 },
    { date: "2026-12-25", checks: 200, downChecks: 0 },
  ],
};
const healthy: ServiceStatus = { generatedAt, services: [web], incidents: [] };

afterEach(() => {
  load.mockReset();
  vi.useRealTimers();
});

describe("ServiceStatusPanel", () => {
  it("shows measured availability and lets a single slider inspect partial failures and gaps", async () => {
    load.mockResolvedValue(healthy);
    render(<ServiceStatusPanel />);
    expect(screen.getByTestId("loading")).toBeInTheDocument();
    const bar = await screen.findByRole("slider", { name: "网页访问每日探测结果" });
    expect(screen.getByRole("heading", { name: "所有服务运行正常" })).toBeInTheDocument();
    expect(screen.getByText("可用率 99.90%")).toBeInTheDocument();
    expect(screen.getByText("响应 86 毫秒")).toBeInTheDocument();
    expect(screen.getByText("近 30 天暂无故障记录。")).toBeInTheDocument();
    expect(bar).toHaveAttribute("aria-valuetext", expect.stringContaining("2026-12-25"));
    expect(bar).toHaveAttribute("max", "29");
    fireEvent.change(bar, { target: { value: "28" } });
    expect(bar).toHaveAttribute("aria-valuetext", "2026-12-24 · 共 800 次，失败 1 次");
    fireEvent.change(bar, { target: { value: "27" } });
    expect(bar).toHaveAttribute("aria-valuetext", "2026-12-23 · 无数据");
  });

  it("prioritizes an outage, lists both active and resolved incidents and renders English", async () => {
    const began = "2026-12-24T17:30:00.000Z";
    load.mockResolvedValue({
      generatedAt,
      services: [web, { ...web, id: "api", status: "down" }, { ...web, id: "agent", status: "degraded" }],
      incidents: [
        { service: "api", startedAt: generatedAt, resolvedAt: null },
        { service: "web", startedAt: began, resolvedAt: generatedAt },
      ],
    });
    render(<I18nProvider initialLocale="en"><ServiceStatusPanel /></I18nProvider>);
    expect(await screen.findByRole("heading", { name: "Partial service outage" })).toBeInTheDocument();
    expect(screen.getByText("Agent runtime")).toBeInTheDocument();
    expect(screen.getByText("Degraded")).toBeInTheDocument();
    expect(screen.getByText("Recovery not confirmed")).toBeInTheDocument();
    const resolved = screen.getByText("Resolved").closest("li")!;
    expect(resolved.querySelectorAll("time")).toHaveLength(2);
    expect(resolved.querySelector("time")).toHaveAttribute("datetime", began);
    expect(resolved.querySelectorAll("time")[1]).toHaveAttribute("datetime", generatedAt);
    expect(document.body.textContent).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it("does not present unknown, missing or stale checks as operational", async () => {
    load.mockResolvedValueOnce({ ...healthy, services: [] }).mockResolvedValueOnce({
      ...healthy, services: [web, { ...web, id: "agent", status: "unknown", latencyMs: 777, availability: null, days: emptyDays }],
    });
    render(<ServiceStatusPanel />);
    expect(await screen.findByTestId("empty")).toBeInTheDocument();
    expect(screen.queryByText("所有服务运行正常")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    expect(await screen.findByText("部分服务状态待确认")).toBeInTheDocument();
    expect(screen.queryByText("响应 777 毫秒")).toBeNull();
    expect(screen.getByText("可用率 —")).toBeInTheDocument();
  });

  it("does not round a single failed minute up to full availability", async () => {
    load.mockResolvedValue({ ...healthy, services: [{ ...web, availability: 100 * 43_199 / 43_200 }] });
    render(<ServiceStatusPanel />);
    expect(await screen.findByText("可用率 99.998%")).toBeInTheDocument();
  });

  it("automatically refreshes, clears a false all-clear on failure, and retries manually", async () => {
    vi.useFakeTimers();
    load.mockResolvedValueOnce(healthy).mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce({
      ...healthy, services: [{ ...web, status: "degraded" }],
    });
    render(<ServiceStatusPanel />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText("所有服务运行正常")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).not.toHaveTextContent("private");
    expect(screen.queryByText("所有服务运行正常")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "重试" })); });
    expect(screen.getByText("部分服务运行不稳定")).toBeInTheDocument();
  });

  it("aborts hanging checks, ignores late responses and stops polling on unmount", async () => {
    vi.useFakeTimers();
    let resolve!: (data: ServiceStatus) => void;
    load.mockImplementation(() => new Promise(done => { resolve = done; }));
    const view = render(<ServiceStatusPanel />);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(load.mock.calls[0]?.[0]?.aborted).toBe(true);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await act(async () => { resolve(healthy); });
    expect(screen.queryByText("所有服务运行正常")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    view.unmount();
    expect(load.mock.calls[1]?.[0]?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
