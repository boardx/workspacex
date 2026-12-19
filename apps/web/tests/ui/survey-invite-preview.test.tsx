import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SurveyRuntime } from "@repo/contracts/survey-runtime";
import { CollectionInvitation } from "@/components/survey/live/collection-invitation";
import { SurveyShareCode } from "@/components/survey/live/share-code";

const encode = vi.hoisted(() => vi.fn());
vi.mock("qrcode", () => ({ default: { toDataURL: encode } }));
const link = "https://example.test/surveys/batch%2B1";
const startsAt = "2098-09-01T04:00:00.000Z";
const expiresAt = "2098-09-30T09:00:00.000Z";
const doc = { markdown: "", revision: 1, updatedAt: startsAt, parseStatus: "valid" as const };
const publication: NonNullable<SurveyRuntime["publication"]> = {
  token: "batch+1", version: 1, status: "collecting", questions: [], startsAt, expiresAt,
  sourceSnapshot: {
    compiled: { title: "已发布调研", questions: [], template: { id: "report", title: "报告", sections: [] } },
    documents: {
      design: { ...doc, kind: "design" },
      publication: { ...doc, kind: "publication" },
      reportTemplate: { ...doc, kind: "report_template" },
    },
    contentHash: "d".repeat(64),
  },
};
const button = (name: string) => screen.getByRole("button", { name });
function showInvitation(writeText: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  render(<CollectionInvitation publication={publication} link={link} anonymity="anonymous" title="尚未发布的新标题" />);
}
afterEach(() => {
  vi.unstubAllGlobals();
  encode.mockReset();
});

it("previews the published snapshot and scheduled dates exactly as copied, without touching the clipboard on preview", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  showInvitation(writeText);
  const toggle = button("预览邀请文案");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  const preview = document.getElementById(toggle.getAttribute("aria-controls")!);
  expect(preview).toBeVisible();
  expect(preview).toHaveTextContent("已发布调研");
  expect(preview).not.toHaveTextContent("尚未发布的新标题");
  expect(preview).toHaveTextContent("匿名");
  expect(preview).toHaveTextContent(link);
  for (const instant of [startsAt, expiresAt]) {
    expect(preview).toHaveTextContent(new Date(instant).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "long" }));
  }
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(button("复制邀请文案"));
  expect(await screen.findByText("邀请文案已复制")).toBeVisible();
  expect(writeText).toHaveBeenCalledWith(preview!.textContent);
  fireEvent.click(button("收起预览"));
  expect(preview).not.toBeVisible();
});

it.each(["Escape", "button"])("selects the manual copy text and returns focus on dismissal with %s", async method => {
  const writeText = vi.fn().mockRejectedValue(new Error("clipboard denied"));
  showInvitation(writeText);
  const copy = button("复制邀请文案");
  fireEvent.click(button("预览邀请文案"));
  fireEvent.click(copy);
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "邀请文案" });
  expect(field).toHaveFocus();
  expect(field.selectionStart).toBe(0);
  expect(field.selectionEnd).toBe(field.value.length);
  expect(field).toHaveValue(writeText.mock.calls[0]![0]);
  if (method === "Escape") fireEvent.keyDown(field, { key: "Escape" });
  else fireEvent.click(button("收起复制框"));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(copy).toHaveFocus();
  expect(button("预览邀请文案")).toHaveAttribute("aria-expanded", "false");
});

it("removes stale downloads on size and link changes and generates print resolution", async () => {
  encode.mockResolvedValueOnce("data:image/png;base64,screen").mockResolvedValueOnce("data:image/png;base64,print");
  const ui = render(<SurveyShareCode link={link} />);
  fireEvent.click(button("生成二维码"));
  expect(await screen.findByRole("img")).toHaveAttribute("src", "data:image/png;base64,screen");
  fireEvent.change(screen.getByRole("combobox", { name: "二维码尺寸" }), { target: { value: "1024" } });
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(button("生成二维码"));
  expect(await screen.findByRole("img")).toHaveAttribute("src", "data:image/png;base64,print");
  expect(encode).toHaveBeenLastCalledWith(link, { errorCorrectionLevel: "M", margin: 4, width: 1024 });
  expect(screen.getByRole("link")).toHaveAttribute("download", "survey-qr-1024.png");
  ui.rerender(<SurveyShareCode link={link + "2"} />);
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

it("ignores late QR results even after returning to the original size", async () => {
  let finish!: (value: string) => void;
  encode.mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }));
  render(<SurveyShareCode link={link} />);
  fireEvent.click(button("生成二维码"));
  const size = screen.getByRole("combobox");
  fireEvent.change(size, { target: { value: "1024" } });
  fireEvent.change(size, { target: { value: "256" } });
  expect(button("生成二维码")).toBeEnabled();
  await act(async () => finish("data:image/png;base64,stale"));
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});
