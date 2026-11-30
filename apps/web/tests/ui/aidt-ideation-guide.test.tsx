import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AIDT_CRAZY_EIGHTS_DURATION_MS, AIDT_GUIDED_BRAINSTORM_METHOD, type AidtBrainstorm, type AidtGuidedBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { AidtGuidedIdeation } from "../../features/aidt/components/aidt-guided-ideation";
import { AidtIdeationGuide } from "../../features/aidt/components/aidt-ideation-guide";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest }));

it("starts Crazy 8s and shows the chosen SCAMPER prompt for a recorded idea", () => {
  render(<AidtIdeationGuide hmw="怎样让学生更愿意表达？" ideas={[{ id: "idea-1", title: "搭档代读" }]} />);
  fireEvent.click(screen.getByRole("button", { name: "开始 Crazy 8s" }));
  expect(screen.getByRole("timer").textContent).toContain("第 1 / 8 格");
  fireEvent.click(screen.getByRole("button", { name: "进入分享" }));
  expect(screen.queryByRole("timer")).toBeNull();
  fireEvent.change(screen.getByLabelText("改造起点"), { target: { value: "idea-1" } });
  fireEvent.change(screen.getByLabelText("改造维度"), { target: { value: "E · 去除" } });
  expect(screen.getByText(/搭档代读 · 去掉哪一步/)).toBeTruthy();
});

it("records a student idea and preserves the input when the shared save fails", async () => {
  const onRecord = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<AidtIdeationGuide hmw="怎样让学生更愿意表达？" ideas={[]} onRecord={onRecord} />);
  fireEvent.click(screen.getByRole("button", { name: "进入分享" }));
  const title = screen.getByLabelText("速写点子名称") as HTMLInputElement;
  fireEvent.change(title, { target: { value: "匿名留言" } });
  fireEvent.change(screen.getByLabelText("帮助谁、怎么帮"), { target: { value: "学生通过匿名便签表达想法。" } });
  fireEvent.click(screen.getByRole("button", { name: "记录为候选" }));
  await screen.findByText(/点子未保存/);
  expect(title.value).toBe("匿名留言");
  fireEvent.click(screen.getByRole("button", { name: "记录为候选" }));
  await waitFor(() => expect(title.value).toBe(""));
  expect(onRecord).toHaveBeenLastCalledWith({ title: "匿名留言", description: "学生通过匿名便签表达想法。" });
});

it("uses the persisted Crazy 8s timer and exposes sharing only after it starts", async () => {
  const timer = { endsAtMs: 3_480_000, remainingMs: AIDT_CRAZY_EIGHTS_DURATION_MS };
  apiRequest.mockReset().mockResolvedValueOnce({ timer: null, nowMs: 3_000_000, canControl: true })
    .mockResolvedValueOnce({ timer, nowMs: 3_000_000, canControl: true })
    .mockResolvedValueOnce({ timer, nowMs: 3_120_000, canControl: true });
  const onAction = vi.fn().mockResolvedValue(true);
  const props = { projectId: "project", sessionToken: "token", session: guidedSession({ phase: "sketching", variants: [] }), ideas: [], disabled: false, onAction };
  const first = render(<AidtGuidedIdeation {...props} />);
  expect(screen.queryByRole("button", { name: "进入分享" })).toBeNull();
  expect(screen.queryByLabelText("改造起点")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "开始 Crazy 8s" }));
  await waitFor(() => expect(screen.getByRole("timer")).toHaveTextContent("第 1 / 8 格 · 08:00"));
  expect(apiRequest).toHaveBeenLastCalledWith("/projects/project/aidt/stages/4/entities/brainstorm-test/timer", {
    method: "POST", body: { action: "start", durationMs: AIDT_CRAZY_EIGHTS_DURATION_MS }, sessionToken: "token",
  });
  first.unmount();
  render(<AidtGuidedIdeation {...props} />);
  await waitFor(() => expect(screen.getByRole("timer")).toHaveTextContent("第 3 / 8 格 · 06:00"));
  fireEvent.click(screen.getByRole("button", { name: "进入分享" }));
  expect(onAction).toHaveBeenCalledWith({ kind: "share" });
});

it("fills a single field selected by the server, records it explicitly, and reads the new phase", async () => {
  apiRequest.mockReset().mockResolvedValueOnce({ revision: 4, phase: "collecting", nextField: { id: "sketchIdea", label: "速写点子" } })
    .mockResolvedValueOnce({ revision: 6, phase: "collecting", nextField: { id: "scamperIdea", label: "改造点子" } });
  const onAction = vi.fn().mockResolvedValue(true);
  const props = { projectId: "project", sessionToken: "token", ideas: [], disabled: false, onAction };
  const sharing = guidedSession({ phase: "sharing", variants: [] });
  const { rerender } = render(<AidtGuidedIdeation {...props} session={sharing} revision={4} />);
  expect(screen.queryByLabelText("改造维度")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "填入演示资料" }));
  expect((screen.getByLabelText("速写点子") as HTMLTextAreaElement).value).toMatch(/^共享供电窗口时间轴｜[^\n]+$/u);
  expect(onAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "记录为候选" }));
  expect(onAction).toHaveBeenCalledWith({ kind: "record-sketch", idea: {
    id: expect.stringMatching(/^brainstorm-test-/u), title: "共享供电窗口时间轴", description: expect.any(String),
  } });
  await waitFor(() => expect(screen.getByLabelText("速写点子")).toHaveValue(""));
  const sketch = { id: "sketch-one", title: "共享供电窗口时间轴", description: "查看可用时间窗口。" };
  rerender(<AidtGuidedIdeation {...props} session={{ ...sharing, candidates: [sketch.id] }} ideas={[sketch]} revision={5} />);
  fireEvent.change(screen.getByLabelText("改造起点"), { target: { value: sketch.id } });
  expect(onAction).toHaveBeenLastCalledWith({ kind: "choose-seed", ideaId: sketch.id });
  await waitFor(() => expect(screen.queryByText("正在保存活动进度…")).toBeNull());
  apiRequest.mockResolvedValue({ revision: 6, phase: "collecting", nextField: { id: "scamperIdea", label: "改造点子" } });
  rerender(<AidtGuidedIdeation {...props} session={guidedSession({ phase: "scamper", variants: [], seedIdeaId: sketch.id, dimension: "C" }, [sketch.id])} ideas={[sketch]} revision={6} />);
  expect(screen.queryByLabelText("速写点子")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "填入演示资料" }));
  expect((screen.getByLabelText("改造点子") as HTMLTextAreaElement).value).toMatch(/^共享时间轴与双岗确认｜[^\n]+$/u);
  expect(screen.queryByRole("button", { name: "结束改造，进入筛选" })).toBeNull();
});

function guidedSession(guided: AidtGuidedBrainstorm, candidates: string[] = []): AidtBrainstorm & { guided: AidtGuidedBrainstorm } {
  return { id: "brainstorm-test", source: { id: "hmw-test", revision: 2, text: "怎样帮助值班员协调排期？" },
    method: AIDT_GUIDED_BRAINSTORM_METHOD, guided, count: 5, candidates };
}
