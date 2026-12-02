import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultAidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import { AidtOutputActions } from "@/features/aidt/components/aidt-output-actions";
import { readAidtOutputEdits, saveAidtOutputEdits } from "@/features/aidt/lib/aidt-output-edits";
import { ApiError } from "@/lib/api-client";
import { previewAidtPdf } from "@/features/aidt/lib/aidt-print-preview";

vi.mock("@/features/aidt/lib/aidt-output-edits", () => ({ readAidtOutputEdits: vi.fn(), saveAidtOutputEdits: vi.fn() }));
vi.mock("@/features/aidt/lib/aidt-print-preview", () => ({ previewAidtPdf: vi.fn() }));
vi.mock("@/features/aidt/lib/aidt-sheet-template", () => ({ useAidtSheetTemplate: () => ({ status: "ready", template: defaultAidtSheetTemplate("1-1") }) }));
vi.mock("@/lib/i18n/provider", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const props = {
  document: { code: "1-1", id: "1-1", title: "问题方向卡", values: { scene: "图书馆", people: "学生" } },
  target: { projectId: "project", stageId: 1 as const, entityId: "question", templateId: "1-1", sourceRevision: 3 },
  token: "member",
};
const reader = vi.mocked(readAidtOutputEdits);
const writer = vi.mocked(saveAidtOutputEdits);
beforeEach(() => {
  vi.resetAllMocks();
  reader.mockResolvedValue({ revision: 0, fields: {} });
});

it("allows viewers to enlarge but withholds the sheet and PDF after consent is withdrawn", async () => {
  render(<AidtOutputActions {...props} canEdit={false} />);
  await screen.findByRole("article", { name: "问题方向卡" });
  expect(screen.queryByRole("button", { name: "编辑" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "放大" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("article")).toHaveTextContent("图书馆");
  expect(within(dialog).queryByRole("textbox")).toBeNull();
  fireEvent.click(within(dialog).getByTestId("dialog-close"));
  reader.mockRejectedValue(new Error("source unavailable"));
  fireEvent.click(screen.getByRole("button", { name: "导出 PDF / 打印" }));
  await screen.findByText(/无法读取当前产物/);
  expect(screen.queryByRole("article")).toBeNull();
  expect(previewAidtPdf).not.toHaveBeenCalled();
});

it("keeps unsaved input and merges another member's edits after a revision conflict", async () => {
  writer.mockRejectedValueOnce(new Error("conflict")).mockResolvedValueOnce({ revision: 2, fields: { people: "教师", scene: "阅览室" } });
  render(<AidtOutputActions {...props} canEdit />);
  await screen.findByRole("article");
  fireEvent.click(screen.getByRole("button", { name: "编辑" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox", { name: "具体场景" }), { target: { value: "阅览室" } });
  reader.mockResolvedValue({ revision: 1, fields: { people: "教师" } });
  const submit = within(dialog).getByRole("button", { name: "保存编辑" });
  fireEvent.click(submit);
  await within(dialog).findByText(/其他成员已更新/);
  expect(within(dialog).getByLabelText("具体场景")).toHaveValue("阅览室");
  expect(within(dialog).getByLabelText("目标用户")).toHaveValue("教师");
  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(writer).toHaveBeenLastCalledWith(props.target, { expectedRevision: 1, fields: { people: "教师", scene: "阅览室" } }, props.token, expect.anything());
  expect(screen.getByRole("article")).toHaveTextContent("阅览室");
});

it("closes an active editor when the server rejects access at save time", async () => {
  writer.mockRejectedValue(new ApiError(403, null, null));
  render(<AidtOutputActions {...props} canEdit />);
  await screen.findByRole("article");
  fireEvent.click(screen.getByRole("button", { name: "编辑" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("具体场景"), { target: { value: "版本修订" } });
  reader.mockRejectedValue(new ApiError(404, null, null));
  fireEvent.click(within(dialog).getByRole("button", { name: "保存编辑" }));
  await screen.findByText(/当前已无法访问/);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("article")).toBeNull();
});
