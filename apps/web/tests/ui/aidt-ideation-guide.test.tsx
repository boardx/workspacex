import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AidtIdeationGuide } from "../../features/aidt/components/aidt-ideation-guide";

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
