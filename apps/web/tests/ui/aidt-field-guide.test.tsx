import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AIDT_GUIDE_FIELDS, type AidtGuideCommand, type AidtGuideStage, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtFieldGuide } from "@/features/aidt/components/aidt-field-guide";
import { ApiError } from "@/lib/api-client";
import { requestAidtGuide, type AidtGuideScope } from "@/features/aidt/lib/live-aidt-guide";

vi.mock("@/features/aidt/lib/live-aidt-guide", () => ({ requestAidtGuide: vi.fn() }));
const request = vi.mocked(requestAidtGuide);
const scope: AidtGuideScope = { projectId: "classroom", entityId: "research-card", stageId: 1, sessionToken: "session" };
const makeState = (stageId: AidtGuideStage): AidtGuideState => ({
  stageId, revision: 0, phase: "collecting", confirmed: {}, currentField: AIDT_GUIDE_FIELDS[stageId][0],
  proposal: null, artifactRevision: 3, waitingFor: null,
});
const stages = [1, 2, 3, 4, 5, 6, 7] as const;
it.each(stages)("opens the server's current question and waits for human review in step %i", async stageId => {
  request.mockReset();
  let stored = makeState(stageId);
  const field = stored.currentField!;
  const onArtifactChanged = vi.fn();
  const entry = { ...scope, stageId };
  const studentText = "小组写下的现场记录";
  request.mockImplementation(async (_, _signal, command?: AidtGuideCommand) => {
    if (command?.action === "propose") stored = { ...stored, phase: "reviewing", revision: 1, proposal: { fieldId: field.id, value: command.value } };
    if (command?.action === "confirm") stored = { ...stored, phase: "ready", revision: 2, currentField: null, proposal: null, artifactRevision: 4, confirmed: { [field.id]: studentText } };
    return stored;
  });
  const draw = () => render(<AidtFieldGuide {...entry} readOnly={false} onArtifactChanged={onArtifactChanged} />);
  let ui = draw();
  const input = await screen.findByRole("textbox", { name: field.label });
  expect(input).toHaveValue("");
  expect(screen.queryByRole("button", { name: "确认并继续" })).toBeNull();
  fireEvent.change(input, { target: { value: studentText } });
  fireEvent.click(screen.getByRole("button", { name: "提交本项" }));
  expect(await screen.findByTestId("aidt-guide-proposal")).toHaveTextContent(studentText);
  expect(onArtifactChanged).not.toHaveBeenCalled();
  expect(request.mock.calls.at(-1)?.[2]).toMatchObject({ action: "propose", fieldId: field.id, expectedRevision: 0, value: studentText });
  ui.unmount();
  ui = draw();
  fireEvent.click(await screen.findByRole("button", { name: "确认并继续" }));
  await waitFor(() => expect(onArtifactChanged).toHaveBeenCalledTimes(1));
  expect(request.mock.calls.at(-1)?.[2]).toMatchObject({ action: "confirm", fieldId: field.id, expectedRevision: 1 });
  expect(await screen.findByText("已确认 1 项")).toBeVisible();
  ui.unmount();
});

it("preserves an unsent correction after a conflict and uses only the new entity's state after navigation", async () => {
  request.mockReset();
  let revision = 0;
  const current = makeState(1);
  request.mockImplementation(async (scope, _signal, command) => {
    if (command) { revision++; throw new ApiError(409, "AIDT_STAGE_REVISION_CONFLICT", {}); }
    return { ...current, revision, suggestedValue: scope.entityId === "other" ? "另一张卡的材料" : undefined };
  });
  const props = { ...scope, readOnly: false, onArtifactChanged: vi.fn() };
  const ui = render(<AidtFieldGuide {...props} />);
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "我的修改" } });
  fireEvent.click(screen.getByRole("button", { name: "提交本项" }));
  await screen.findByRole("button", { name: "查看最新记录" });
  expect(screen.getByRole("textbox")).toHaveValue("我的修改");
  expect(screen.getByRole("button", { name: "提交本项" })).toBeDisabled();
  ui.rerender(<AidtFieldGuide {...props} entityId="other" />);
  await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue("另一张卡的材料"));
  ui.rerender(<AidtFieldGuide {...props} entityId="other" readOnly />);
  expect(screen.queryByRole("button", { name: "提交本项" })).toBeNull();
});
