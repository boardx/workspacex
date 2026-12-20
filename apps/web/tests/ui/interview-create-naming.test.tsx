import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DigitalInterviewCreateModal } from "@/components/itv/digital-interview-create-modal";

const api = vi.hoisted(() => ({
  suggest: vi.fn(),
  scope: vi.fn(),
  draft: vi.fn(),
  save: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/components/itv/studio/name-api", () => ({ suggestInterviewNames: api.suggest }));
vi.mock("@/components/itv/studio/studio-store", () => ({ studioScope: api.scope, putStudio: api.save }));
vi.mock("@/lib/itv-guest-runtime", () => ({ createDigitalInterviewDraft: api.draft }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));

const names = ["德国采购决策链", "供应商入围条件", "采购评估流程"];
const topic = "德国企业如何采购？哪些因素影响供应商入围？";
const field = (id: string) => screen.getByTestId(id);
const click = (id: string) => fireEvent.click(field(id));
const fill = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });

function open() {
  const close = vi.fn();
  render(<DigitalInterviewCreateModal open onOpenChange={close} projectId="prj-eu" />);
  return close;
}

beforeEach(() => {
  vi.resetAllMocks();
  api.scope.mockReturnValue("test");
  api.suggest.mockResolvedValue(names);
  api.draft.mockResolvedValue({ interviewId: "itv-new" });
  api.save.mockResolvedValue({ version: 1 });
});

it("uses the topic until the user edits the name, without sending drafts to the model", () => {
  open();
  click("ai-name");
  expect(field("goal")).toHaveFocus();
  expect(field("goal")).toHaveAttribute("aria-invalid", "true");
  fill("goal", topic);
  expect(field("itv-create-name")).toHaveValue("德国企业如何采购");
  fill("goal", "名".repeat(70));
  expect(field("itv-create-name")).toHaveValue("名".repeat(60));
  fill("itv-create-name", "德国采购 · 第二轮");
  fill("goal", "谁拥有否决权？");
  expect(field("itv-create-name")).toHaveValue("德国采购 · 第二轮");
  fill("itv-create-name", "");
  expect(field("itv-create-name")).toHaveAttribute("aria-invalid", "true");
  expect(field("to-sim-people")).toBeDisabled();
  expect(field("to-real-people")).toBeDisabled();
  expect(api.suggest).not.toHaveBeenCalled();
  expect(api.draft).not.toHaveBeenCalled();
});

it("offers three scoped suggestions, keeps the original while browsing and allows undo", async () => {
  open();
  fill("goal", topic);
  fill("itv-create-name", "原始标题");
  click("ai-name");
  await screen.findByTestId("name-option-0");
  expect(api.suggest).toHaveBeenCalledWith(topic, "prj-eu", expect.any(AbortSignal), "zh-CN");
  expect(screen.getAllByTestId(/^name-option-/).map((el) => el.textContent)).toEqual(names);
  expect(field("itv-create-name")).toHaveValue("原始标题");
  expect(field("name-option-0")).toHaveFocus();
  fireEvent.keyDown(field("name-option-0"), { key: "ArrowDown" });
  expect(field("name-option-1")).toHaveFocus();
  click("name-option-1");
  await waitFor(() => expect(field("itv-create-name")).toHaveFocus());
  expect(field("itv-create-name")).toHaveValue("供应商入围条件");
  expect(screen.queryByTestId("name-option-0")).toBeNull();
  fill("goal", "哪些因素影响供应商入围？");
  expect(field("itv-create-name")).toHaveValue("供应商入围条件");
  click("undo-name");
  expect(field("itv-create-name")).toHaveValue("原始标题");
  expect(api.draft).not.toHaveBeenCalled();
});

it("cancels a pending request on Escape and ignores late results without quitting creation", async () => {
  let finish!: (names: string[]) => void;
  api.suggest.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const close = open();
  fill("goal", topic);
  click("ai-name");
  await waitFor(() => expect(api.suggest).toHaveBeenCalledOnce());
  const signal: AbortSignal = api.suggest.mock.calls[0]![2];
  expect(signal.aborted).toBe(false);
  fireEvent.keyDown(field("ai-name"), { key: "Escape" });
  await waitFor(() => expect(signal.aborted).toBe(true));
  expect(field("ai-name")).toHaveFocus();
  fill("itv-create-name", "手工标题");
  await act(async () => finish(names));
  expect(screen.queryByTestId("name-option-0")).toBeNull();
  expect(field("itv-create-name")).toHaveValue("手工标题");
  expect(close).not.toHaveBeenCalled();
});

it("keeps an editable title on AI failure and saves a revised suggestion independently from the topic", async () => {
  api.suggest.mockRejectedValueOnce(new Error("private provider detail"));
  open();
  fill("goal", topic);
  fill("itv-create-name", "草稿名");
  click("ai-name");
  const error = await screen.findByRole("alert");
  expect(error).toHaveTextContent("已保留原名");
  expect(error).not.toHaveTextContent("private provider detail");
  expect(field("itv-create-name")).toHaveValue("草稿名");
  expect(field("itv-create-name")).toBeEnabled();
  click("retry-name");
  fireEvent.click(await screen.findByTestId("name-option-2"));
  expect(field("itv-create-name")).toHaveValue("采购评估流程");
  fill("itv-create-name", "采购评估流程 · 复访");
  click("to-real-people");
  await waitFor(() => expect(api.push).toHaveBeenCalledWith("/itv/itv-new/setup?projectId=prj-eu"));
  expect(api.draft).toHaveBeenCalledTimes(1);
  expect(api.draft).toHaveBeenCalledWith(expect.objectContaining({ name: "采购评估流程 · 复访" }));
  expect(api.save).toHaveBeenCalledWith(
    "test",
    "itv-new",
    0,
    expect.objectContaining({
      title: "采购评估流程 · 复访",
      brief: topic,
      mode: "real",
      stage: "real-people",
    }),
  );
});

it("never sends a guest topic to AI and leaves local naming available", () => {
  api.scope.mockReturnValue("guest");
  open();
  fill("goal", topic);
  click("ai-name");
  expect(screen.getByText(/登录后可用 AI/)).toBeVisible();
  expect(api.suggest).not.toHaveBeenCalled();
  expect(field("itv-create-name")).toBeEnabled();
  expect(field("to-sim-people")).toBeEnabled();
});

it("keeps the created draft name when editing the topic after a workspace save failure", async () => {
  api.save.mockRejectedValueOnce(new Error("unavailable"));
  open();
  fill("goal", topic);
  click("to-sim-people");
  expect(await screen.findByRole("alert")).toHaveTextContent("工作区保存失败");
  expect(field("itv-create-name")).toBeDisabled();
  expect(screen.queryByTestId("ai-name")).toBeNull();
  fill("goal", "复访供应商");
  expect(field("itv-create-name")).toHaveValue("德国企业如何采购");
  click("to-sim-people");
  await waitFor(() => expect(api.push).toHaveBeenCalledOnce());
  expect(api.draft).toHaveBeenCalledOnce();
  expect(api.save).toHaveBeenLastCalledWith(
    "test",
    "itv-new",
    0,
    expect.objectContaining({
      title: "德国企业如何采购",
      brief: "复访供应商",
    }),
  );
});

it("restores automatic naming after undoing a suggestion on an untouched name", async () => {
  open();
  fill("goal", topic);
  click("ai-name");
  fireEvent.click(await screen.findByTestId("name-option-0"));
  click("undo-name");
  fill("goal", "复访采购经理。谁参与审批？");
  expect(field("itv-create-name")).toHaveValue("复访采购经理");
});

it("does not send the topic again if the account or project changes", async () => {
  const modal = (projectId: string) => (
    <DigitalInterviewCreateModal open onOpenChange={vi.fn()} projectId={projectId} />
  );
  const screen1 = render(modal("p1"));
  fill("goal", topic);
  click("ai-name");
  await screen.findByTestId("name-option-0");
  screen1.rerender(modal("p2"));
  expect(field("ai-name")).toHaveAttribute("aria-expanded", "false");
  screen1.rerender(modal("p1"));
  expect(screen.queryByTestId("name-option-0")).toBeNull();
  expect(api.suggest).toHaveBeenCalledOnce();
});
