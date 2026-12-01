import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AidtStageInput, AidtEntityIntakeInput } from "@/features/aidt/components/aidt-intake-input";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest }));

it("offers an empty field prefix in stages without an intake cursor", () => {
  const offer = vi.fn<() => "accepted" | "occupied">().mockReturnValueOnce("accepted").mockReturnValueOnce("occupied").mockReturnValue("accepted");
  const { rerender } = render(<AidtStageInput stageId={4} messages={[]} busy={false} offer={offer} />);
  const button = screen.getByRole("button", { name: "填写当前项" });
  fireEvent.click(button);
  fireEvent.click(button);
  const initial = "速写点子：";
  expect(offer).toHaveBeenNthCalledWith(1, initial);
  expect(offer).toHaveBeenNthCalledWith(2, initial);
  expect(screen.getByRole("status")).toHaveTextContent("输入框中已有内容");

  rerender(<AidtStageInput stageId={4} messages={[{ role: "user", content: initial + "现场手绘的排班图" }]} busy={false} offer={offer} />);
  fireEvent.click(screen.getByRole("button", { name: "填写当前项" }));
  expect(offer).toHaveBeenNthCalledWith(3, "改造点子：");
});

it("offers only the Step 3 entity's current server field and hides the input action for a saved review checkpoint", async () => {
  apiRequest.mockReset()
    .mockResolvedValueOnce({ phase: "collecting", revision: 3, nextField: { id: "personaSituation", label: "典型情境" } })
    .mockResolvedValueOnce({ phase: "reviewing", revision: 4, nextField: null })
    .mockResolvedValueOnce({ phase: "collecting", revision: 4, nextField: { id: "hmwText", label: "HMW 问题" } });
  const offer = vi.fn(() => "accepted" as const);
  const props = { projectId: "project", stageId: 3 as const, sessionToken: "token", refreshKey: 0, busy: false, offer };
  const { rerender } = render(<AidtEntityIntakeInput {...props} entityId="persona" revision={3} />);
  fireEvent.click(await screen.findByRole("button", { name: "填写当前项" }));
  expect(offer).toHaveBeenCalledTimes(1);
  expect(offer.mock.lastCall).toEqual(["典型情境："]);
  expect(apiRequest).toHaveBeenLastCalledWith("/projects/project/aidt/stages/3/entities/persona/intake", expect.anything());

  await act(async () => rerender(<AidtEntityIntakeInput {...props} entityId="persona" revision={4} />));
  expect(screen.queryByRole("button", { name: "填写当前项" })).not.toBeInTheDocument();

  rerender(<AidtEntityIntakeInput {...props} entityId="hmw" revision={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "填写当前项" }));
  expect(offer.mock.lastCall).toEqual(["HMW 问题："]);
  expect(apiRequest).toHaveBeenLastCalledWith("/projects/project/aidt/stages/3/entities/hmw/intake", expect.anything());
});

it("reads the current field, re-reads after a send at the same revision, and hides the input action while reviewing", async () => {
  apiRequest.mockReset().mockResolvedValueOnce({ phase: "collecting", revision: 4, nextField: { id: "scene", label: "具体场景" } })
    .mockResolvedValueOnce({ phase: "collecting", revision: 4, nextField: { id: "initial", label: "遇到的问题" } })
    .mockResolvedValue({ phase: "reviewing", revision: 4, nextField: null });
  const offer = vi.fn(() => "accepted" as const);
  const props = { projectId: "project", entityId: "problem", stageId: 1 as const, sessionToken: "token", revision: 4, busy: false, offer };
  const { rerender } = render(<AidtEntityIntakeInput {...props} refreshKey={0} />);
  fireEvent.click(await screen.findByRole("button", { name: "填写当前项" }));
  expect(apiRequest).toHaveBeenCalledWith("/projects/project/aidt/stages/1/entities/problem/intake", expect.objectContaining({ method: "GET", sessionToken: "token" }));
  expect(offer).toHaveBeenLastCalledWith("具体场景：");
  rerender(<AidtEntityIntakeInput {...props} refreshKey={1} />);
  expect(screen.queryByRole("button", { name: "填写当前项" })).not.toBeInTheDocument();
  await screen.findByText("当前输入 · 遇到的问题");
  fireEvent.click(screen.getByRole("button", { name: "填写当前项" }));
  expect(offer).toHaveBeenLastCalledWith("遇到的问题：");
  await act(async () => rerender(<AidtEntityIntakeInput {...props} refreshKey={2} />));
  expect(apiRequest).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("button", { name: "填写当前项" })).not.toBeInTheDocument();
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
  const { rerender } = render(<AidtEntityIntakeInput {...props} entityId="previous" />);
  rerender(<AidtEntityIntakeInput {...props} entityId="current" />);
  const alert = await screen.findByRole("alert");
  await act(async () => releaseStale({ phase: "collecting", revision: 7, nextField: { id: "participant", label: "访谈对象" } }));
  expect(screen.queryByText("当前输入 · 访谈对象")).not.toBeInTheDocument();
  fireEvent.click(within(alert).getByRole("button", { name: "重试" }));
  fireEvent.click(await screen.findByRole("button", { name: "填写当前项" }));
  expect(offer).toHaveBeenCalledTimes(1);
  expect(offer.mock.lastCall).toEqual(["一句原话："]);
  await act(async () => rerender(<AidtEntityIntakeInput {...props} entityId="current" revision={8} />));
  expect(apiRequest).toHaveBeenLastCalledWith("/projects/project/aidt/stages/2/entities/current/intake", expect.anything());
  expect(screen.queryByRole("button", { name: "填写当前项" })).not.toBeInTheDocument();
});
