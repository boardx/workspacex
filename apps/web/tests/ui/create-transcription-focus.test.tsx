import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StudioHistoryHeader } from "@/components/studio/studio-history";
import { CreateTranscriptionDialog } from "@/components/rec/create-transcription-dialog";

function Harness({ onCreate = async () => undefined }: { onCreate?: () => Promise<void> }) {
  const [open, setOpen] = React.useState(false);
  const openerRef = React.useRef<HTMLButtonElement | null>(null);
  const openCreate: React.MouseEventHandler<HTMLButtonElement> = (event) => { openerRef.current = event.currentTarget; setOpen(true); };
  return <><StudioHistoryHeader business="转录" description="" createTestId="create" onCreate={openCreate} /><button data-testid="empty-create" onClick={openCreate}>空状态新建</button><CreateTranscriptionDialog openerRef={openerRef} open={open} onOpenChange={setOpen} onCreate={onCreate} /></>;
}
async function openDialog(id = "create") {
  const trigger = screen.getByTestId(id);
  // Pointer activation may leave focus on another control (Safari).
  fireEvent.click(trigger);
  await waitFor(() => expect(screen.getByLabelText("转录名称")).toHaveFocus());
  return trigger;
}
for (const action of ["cancel", "escape"] as const) it(`restores the history trigger after ${action}`, async () => {
  render(<Harness />);
  const trigger = await openDialog();
  expect(screen.getByRole("textbox", { name: "添加标签" })).toBeInTheDocument();
  if (action === "cancel") fireEvent.click(screen.getByRole("button", { name: "取消" }));
  else fireEvent.keyDown(screen.getByLabelText("转录名称"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(trigger).toHaveFocus());
});
it("does not reclaim trigger focus after successful creation", async () => {
  const onCreate = vi.fn(async () => undefined);
  render(<Harness onCreate={onCreate} />);
  const trigger = await openDialog();
  fireEvent.click(screen.getByRole("button", { name: "创建并进入" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(onCreate).toHaveBeenCalledTimes(1);
  expect(trigger).not.toHaveFocus();
});

it("explains a blank title and restores the original default without discarding a tag draft", async () => {
  const onCreate = vi.fn(async () => undefined);
  render(<Harness onCreate={onCreate} />);
  await openDialog();
  const name = screen.getByLabelText<HTMLInputElement>("转录名称");
  const initial = name.value;
  const submit = screen.getByRole("button", { name: "创建并进入" });
  const tag = screen.getByRole("textbox", { name: "添加标签" });
  fireEvent.change(tag, { target: { value: "访谈" } });
  expect(screen.getByText("创建时将一并添加此标签。")).toBeVisible();
  fireEvent.change(name, { target: { value: "   " } });
  expect(name).toBeInvalid();
  expect(name).toHaveAccessibleDescription("转录名称不能为空");
  expect(submit).toBeDisabled();
  const restore = screen.getByRole("button", { name: "恢复默认名称" });
  restore.focus();
  fireEvent.click(restore);
  expect(name).toHaveValue(initial);
  expect(name).toHaveFocus();
  expect(name).toBeValid();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(tag).toHaveValue("访谈");
  expect(onCreate).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(onCreate).toHaveBeenCalledWith({ name: initial, tags: ["访谈"] });
});

it("restores the empty-state pointer opener instead of an unrelated focused control", async () => {
  render(<Harness />);
  screen.getByTestId("create").focus();
  const trigger = await openDialog("empty-create");
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  await waitFor(() => expect(trigger).toHaveFocus());
});
