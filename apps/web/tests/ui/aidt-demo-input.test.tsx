import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AidtDemoInput } from "@/features/aidt/components/aidt-demo-input";

it("fills one item at a time and advances only after it appears in the user's chat history", () => {
  const offer = vi.fn<() => "accepted" | "occupied">().mockReturnValueOnce("accepted").mockReturnValueOnce("occupied").mockReturnValue("accepted");
  const { rerender } = render(<AidtDemoInput stageId={1} messages={[]} busy={false} offer={offer} />);
  const button = screen.getByRole("button", { name: "填入演示资料" });
  fireEvent.click(button);
  fireEvent.click(button);
  const initial = "目标用户：宁波算力园区的电网值班员和算力运营员\n（演示资料）";
  expect(offer).toHaveBeenNthCalledWith(1, initial);
  expect(offer).toHaveBeenNthCalledWith(2, initial);
  expect(screen.getByRole("status")).toHaveTextContent("输入框中已有内容");

  rerender(<AidtDemoInput stageId={1} messages={[{ role: "user", content: initial }]} busy={false} offer={offer} />);
  fireEvent.click(button);
  expect(offer).toHaveBeenNthCalledWith(3, "具体场景：晚高峰时，一批可延期的模型训练与实时推理同时占用算力\n（演示资料）");
});
