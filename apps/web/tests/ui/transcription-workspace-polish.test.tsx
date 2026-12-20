import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RealtimeTranscriptionWorkspace } from "@/components/rec/realtime-transcription-workspace";
import { distillModuleInsightsToBrain, type DistillModuleOutcome } from "@/lib/kg-cross-module-distill";

vi.mock("@/lib/kg-cross-module-distill", () => ({ distillModuleInsightsToBrain: vi.fn() }));

const session = {
  sessionId: "review", name: "周会", tags: [], status: "idle" as const, durationMs: 5000,
  createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:05Z", content: "核对交付日期。",
};
const props = { session, sessionToken: "test-session", onBack: vi.fn(), onStart: vi.fn(), onStop: vi.fn() };
const distill = vi.mocked(distillModuleInsightsToBrain);
const saved: DistillModuleOutcome = { ok: true, claimsWritten: 2, mode: "cloud-personal" };
const brainButton = () => screen.getByRole("button", { name: "沉淀至大脑" });

afterEach(() => {
  distill.mockReset();
  vi.useRealTimers();
});

it.each(["unsuccessful", "rejected"])("allows retrying a save to Brain with the current transcript and session (%s)", async failure => {
  if (failure === "unsuccessful") distill.mockResolvedValueOnce({ ...saved, ok: false, claimsWritten: 0 });
  else distill.mockRejectedValueOnce(new Error("offline"));
  distill.mockResolvedValueOnce(saved);
  const view = render(<RealtimeTranscriptionWorkspace {...props} />);
  fireEvent.click(brainButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("未能沉淀到大脑，请重试");
  expect(brainButton()).toBeEnabled();
  fireEvent.click(brainButton());
  expect(await screen.findByRole("button", { name: "已沉淀 2 条" })).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(distill).toHaveBeenCalledTimes(2);
  expect(distill).toHaveBeenLastCalledWith({
    sourceKind: "transcript", sourceRef: session.sessionId, sourceTitle: session.name,
    text: session.content, sessionToken: props.sessionToken,
  });
  view.rerender(<RealtimeTranscriptionWorkspace {...props} session={{ ...session, content: "已校对正文。" }} />);
  expect(brainButton()).toBeEnabled();
});

it.each([true, false])("ignores a late Brain response for replaced text (ok=%s)", async ok => {
  let settle!: (result: DistillModuleOutcome) => void;
  distill.mockImplementationOnce(() => new Promise<DistillModuleOutcome>(resolve => { settle = resolve; }));
  const view = render(<RealtimeTranscriptionWorkspace {...props} />);
  fireEvent.click(brainButton());
  const busy = screen.getByRole("button", { name: "沉淀中…" });
  expect(busy).toBeDisabled();
  expect(busy).toHaveAttribute("aria-busy", "true");
  view.rerender(<RealtimeTranscriptionWorkspace {...props} session={{ ...session, content: "新正文。" }} />);
  await act(async () => { settle({ ...saved, ok, claimsWritten: ok ? 2 : 0 }); });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(brainButton()).toBeEnabled();
});

it("freezes the elapsed time and announces finalization only once", () => {
  vi.useFakeTimers();
  const view = render(<RealtimeTranscriptionWorkspace {...props} streamState="recording" />);
  act(() => { vi.advanceTimersByTime(3000); });
  expect(screen.getByRole("timer")).toHaveAccessibleName(/00:03/);
  view.rerender(<RealtimeTranscriptionWorkspace {...props} streamState="stopping" />);
  act(() => { vi.advanceTimersByTime(2000); });
  expect(screen.getByRole("timer")).toHaveTextContent("00:03");
  expect(screen.getAllByText("正在收尾")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "正在收尾" })).toBeDisabled();
});

it("keeps exports available without inviting repeat writes to an unsupported endpoint", async () => {
  distill.mockResolvedValueOnce({ ok: false, unavailable: true, claimsWritten: 0, mode: "cloud-personal" });
  render(<RealtimeTranscriptionWorkspace {...props} />);
  fireEvent.click(brainButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("当前服务不支持沉淀至大脑");
  expect(brainButton()).toBeDisabled();
  expect(screen.getByRole("button", { name: "下载纯文本文件" })).toBeEnabled();
});
