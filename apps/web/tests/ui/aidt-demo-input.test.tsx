import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AidtDemoInput, AidtEntityDemoInput } from "@/features/aidt/components/aidt-demo-input";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest }));

it("preserves the existing demo sequence in stages without an intake cursor", () => {
  const offer = vi.fn<() => "accepted" | "occupied">().mockReturnValueOnce("accepted").mockReturnValueOnce("occupied").mockReturnValue("accepted");
  const { rerender } = render(<AidtDemoInput stageId={4} messages={[]} busy={false} offer={offer} />);
  const button = screen.getByRole("button", { name: "填入演示资料" });
  fireEvent.click(button);
  fireEvent.click(button);
  const initial = "速写点子：用一条共享时间轴显示供电窗口\n（演示资料）";
  expect(offer).toHaveBeenNthCalledWith(1, initial);
  expect(offer).toHaveBeenNthCalledWith(2, initial);
  expect(screen.getByRole("status")).toHaveTextContent("输入框中已有内容");

  rerender(<AidtDemoInput stageId={4} messages={[{ role: "user", content: initial }]} busy={false} offer={offer} />);
  fireEvent.click(screen.getByRole("button", { name: "填入演示资料" }));
  expect(offer).toHaveBeenNthCalledWith(3, "改造点子：组合时间轴与双岗确认，把决定交给看到同一排期的两位值班员\n（演示资料）");
});

it("offers only the Step 3 entity's current server field and hides the demo for a saved review checkpoint", async () => {
  apiRequest.mockReset()
    .mockResolvedValueOnce({ phase: "collecting", revision: 3, nextField: { id: "personaSituation", label: "典型情境" } })
    .mockResolvedValueOnce({ phase: "reviewing", revision: 4, nextField: null })
    .mockResolvedValueOnce({ phase: "collecting", revision: 4, nextField: { id: "hmwText", label: "HMW 问题" } });
  const offer = vi.fn(() => "accepted" as const);
  const props = { projectId: "project", stageId: 3 as const, sessionToken: "token", refreshKey: 0, busy: false, offer };
  const { rerender } = render(<AidtEntityDemoInput {...props} entityId="persona" revision={3} />);
  fireEvent.click(await screen.findByRole("button", { name: "填入演示资料" }));
  expect(offer).toHaveBeenCalledTimes(1);
  expect(offer.mock.lastCall).toEqual([expect.stringMatching(/^典型情境：[^\n]+\n（演示资料）$/u)]);
  expect(apiRequest).toHaveBeenLastCalledWith("/projects/project/aidt/stages/3/entities/persona/intake", expect.anything());

  await act(async () => rerender(<AidtEntityDemoInput {...props} entityId="persona" revision={4} />));
  expect(screen.queryByRole("button", { name: "填入演示资料" })).not.toBeInTheDocument();

  rerender(<AidtEntityDemoInput {...props} entityId="hmw" revision={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "填入演示资料" }));
  expect(offer.mock.lastCall).toEqual([expect.stringMatching(/^HMW 问题：[^\n]+\n（演示资料）$/u)]);
  expect(apiRequest).toHaveBeenLastCalledWith("/projects/project/aidt/stages/3/entities/hmw/intake", expect.anything());
});

it("reads the current field, re-reads after a send at the same revision, and hides the demo while reviewing", async () => {
  apiRequest.mockReset().mockResolvedValueOnce({ phase: "collecting", revision: 4, nextField: { id: "scene", label: "具体场景" } })
    .mockResolvedValueOnce({ phase: "collecting", revision: 4, nextField: { id: "initial", label: "遇到的问题" } })
    .mockResolvedValue({ phase: "reviewing", revision: 4, nextField: null });
  const offer = vi.fn(() => "accepted" as const);
  const props = { projectId: "project", entityId: "problem", stageId: 1 as const, sessionToken: "token", revision: 4, busy: false, offer };
  const { rerender } = render(<AidtEntityDemoInput {...props} refreshKey={0} />);
  fireEvent.click(await screen.findByRole("button", { name: "填入演示资料" }));
  expect(apiRequest).toHaveBeenCalledWith("/projects/project/aidt/stages/1/entities/problem/intake", expect.objectContaining({ method: "GET", sessionToken: "token" }));
  expect(offer).toHaveBeenLastCalledWith("具体场景：晚高峰时，一批可延期的模型训练与实时推理同时占用算力\n（演示资料）");
  rerender(<AidtEntityDemoInput {...props} refreshKey={1} />);
  expect(screen.queryByRole("button", { name: "填入演示资料" })).not.toBeInTheDocument();
  await screen.findByText("当前示例 · 遇到的问题");
  fireEvent.click(screen.getByRole("button", { name: "填入演示资料" }));
  expect(offer).toHaveBeenLastCalledWith("遇到的问题：两边无法及时确认供电余量和可改期时间\n（演示资料）");
  await act(async () => rerender(<AidtEntityDemoInput {...props} refreshKey={2} />));
  expect(apiRequest).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("button", { name: "填入演示资料" })).not.toBeInTheDocument();
});

it("ignores a previous entity's response and retries the current Step 2 cursor after a failure", async () => {
  let releaseStale!: (value: unknown) => void;
  apiRequest.mockReset()
    .mockImplementationOnce(() => new Promise(resolve => { releaseStale = resolve; }))
    .mockRejectedValueOnce(new Error("Failed to read intake"))
    .mockResolvedValueOnce({ phase: "collecting", revision: 7, nextField: { id: "quote", label: "一句原话" } })
    .mockResolvedValue({ phase: "confirmed", revision: 8, nextField: null });
  const offer = vi.fn(() => "accepted" as const);
  const props = { projectId: "project", stageId: 2 as const, sessionToken: "token", revision: 7, refreshKey: 0, busy: false, offer };
  const { rerender } = render(<AidtEntityDemoInput {...props} entityId="previous" />);
  rerender(<AidtEntityDemoInput {...props} entityId="current" />);
  const alert = await screen.findByRole("alert");
  await act(async () => releaseStale({ phase: "collecting", revision: 7, nextField: { id: "participant", label: "访谈对象" } }));
  expect(screen.queryByText("当前示例 · 访谈对象")).not.toBeInTheDocument();
  fireEvent.click(within(alert).getByRole("button", { name: "重试" }));
  fireEvent.click(await screen.findByRole("button", { name: "填入演示资料" }));
  expect(offer).toHaveBeenCalledTimes(1);
  expect(offer.mock.lastCall).toEqual(["一句原话：我敢挪训练任务，但得先知道能挪多久。\n（演示资料）"]);
  await act(async () => rerender(<AidtEntityDemoInput {...props} entityId="current" revision={8} />));
  expect(apiRequest).toHaveBeenLastCalledWith("/projects/project/aidt/stages/2/entities/current/intake", expect.anything());
  expect(screen.queryByRole("button", { name: "填入演示资料" })).not.toBeInTheDocument();
});
