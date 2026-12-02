import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AidtCardArtifact } from "@/features/aidt/components/aidt-card-artifact";
import { AidtTestResultReadError, outputDocument, type AidtOutputDocument } from "@/features/aidt/lib/aidt-output-documents-model";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/features/aidt/lib/aidt-output-documents", () => ({ readAidtOutputDocuments: load }));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: { userId: "student", currentOrgId: "class", sessionToken: "token" } }),
}));
vi.mock("@/features/aidt/components/aidt-output-actions", () => ({
  AidtOutputActions: ({ document }: { document: AidtOutputDocument }) => <textarea aria-label={document.title} defaultValue="" />,
}));

it("keeps the mounted preparation editor while retrying the separate formal feedback read", async () => {
  const checklist = outputDocument("6-1", "测试问题清单", {});
  const blank = outputDocument("6-2", "现场填写稿", {}, { id: "6-2:blank" });
  const feedback = outputDocument("6-2", "已确认反馈", {});
  let finish!: (docs: AidtOutputDocument[]) => void;
  load.mockRejectedValueOnce(new AidtTestResultReadError([checklist, blank], new Error("连接失败")))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const stage: AidtSharedStage = {
    projectId: "project", stageId: 6, revision: 2, sourceStageRevisions: [], updatedBy: "student", updatedAt: "2026-12-01T00:00:00Z",
    content: { schemaVersion: 1, draft: { fields: {}, ideas: [], selectedIdeaId: "" } },
  };
  render(<AidtCardArtifact step={6} stage={stage} entityId="test" />);
  const editor = await screen.findByRole("textbox", { name: "现场填写稿" });
  fireEvent.change(editor, { target: { value: "尚未保存的记录" } });
  fireEvent.click(screen.getByRole("button", { name: "重试读取测试反馈" }));
  expect(screen.getByRole("textbox", { name: "现场填写稿" })).toBe(editor);

  finish([checklist, blank, feedback]);
  await screen.findByRole("textbox", { name: "已确认反馈" });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("textbox", { name: "现场填写稿" })).toBe(editor);
  expect((editor as HTMLTextAreaElement).value).toBe("尚未保存的记录");
});
