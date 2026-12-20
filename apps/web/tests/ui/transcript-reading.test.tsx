import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { RealtimeTranscriptionWorkspace } from "@/components/rec/realtime-transcription-workspace";
import { computeTranscriptStats, formatPersonalTranscriptMarkdown } from "@/lib/transcript-workspace-tools";

const session = {
  sessionId: "recording", name: "一场讨论", status: "idle" as const, durationMs: 0, tags: [],
  createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:03:00Z",
  content: "第一项。第二项。第三项。",
};
const props = { onBack: vi.fn(), onStart: vi.fn(), onStop: vi.fn(), session };
function search(query: string) {
  const input = screen.getByTestId("rec-live-search");
  fireEvent.change(input, { target: { value: query } });
  return input;
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("transcript reading and export", () => {
  it("keeps unconfirmed speech visible but out of the clipboard and downloads", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      const view = render(<RealtimeTranscriptionWorkspace {...props} streamState="recording" interimSegment="猜测" />);
      expect(screen.getByText("猜测")).toBeVisible();
      fireEvent.click(screen.getByTestId("rec-live-copy"));
      await screen.findByText("已复制");
      expect(writeText).toHaveBeenCalledWith(session.content);
      view.rerender(<RealtimeTranscriptionWorkspace {...props} session={{ ...session, content: "" }} streamState="recording" interimSegment="猜测" />);
      for (const id of ["copy", "export-md", "export-txt"]) expect(screen.getByTestId("rec-live-" + id)).toBeDisabled();
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("preserves leading spaces and trailing lines in both exports", () => {
    vi.useFakeTimers();
    const content = "    缩进\n\n";
    const blobs: BlobPart[][] = [];
    const BlobClass = Blob;
    vi.stubGlobal("Blob", class extends BlobClass {
      constructor(parts: BlobPart[]) { super(parts); blobs.push(parts); }
    });
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL() { return "blob:sample"; }
      static revokeObjectURL() {}
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<RealtimeTranscriptionWorkspace {...props} session={{ ...session, content }} />);
    fireEvent.click(screen.getByTestId("rec-live-export-txt"));
    vi.advanceTimersByTime(1_000);
    expect(blobs[0]?.join("")).toBe(content);
    expect(formatPersonalTranscriptMarkdown(session.name, content)).toMatch(/    缩进\n\n$/);
  });

  it("shows a recoverable download error and always removes the temporary link", () => {
    vi.useFakeTimers();
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL() { return "blob:sample"; }
      static revokeObjectURL = revoke;
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementationOnce(() => { throw new Error("blocked"); }).mockImplementation(() => {});
    render(<RealtimeTranscriptionWorkspace {...props} />);
    fireEvent.click(screen.getByTestId("rec-live-export-txt"));
    expect(screen.getByRole("alert")).toHaveTextContent("下载失败");
    expect(document.querySelector("a[download]")).toBeNull();
    expect(revoke).toHaveBeenCalledWith("blob:sample");
    fireEvent.click(screen.getByTestId("rec-live-export-md"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(revoke).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1_000);
    expect(revoke).toHaveBeenCalledTimes(2);
  });

  it("counts mixed languages and supplementary characters without splitting surrogate pairs", () => {
    expect(computeTranscriptStats("𠮷 北京 café мир مرحبا")).toMatchObject({ wordCount: 6, characterCount: 19 });
  });

  it("moves between matches and wraps using Enter and Shift+Enter", () => {
    render(<RealtimeTranscriptionWorkspace {...props} />);
    const input = search("项");
    const marks = screen.getByTestId("rec-live-content").querySelectorAll("mark");
    expect(marks[0]).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(marks[2]).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(marks[0]).toHaveAttribute("aria-current", "true");
    fireEvent.click(screen.getByRole("button", { name: "下一处匹配" }));
    expect(marks[1]).toHaveAttribute("aria-current", "true");
  });

  it("announces the current match and clears the search without exiting the workspace", () => {
    render(<RealtimeTranscriptionWorkspace {...props} />);
    const input = search("项");
    const count = screen.getByTestId("rec-live-search-count");
    expect(count).toHaveAttribute("role", "status");
    expect(input).toHaveAttribute("aria-describedby", count.id);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
    expect(screen.queryByTestId("rec-live-search-count")).toBeNull();
  });

  it("can navigate every hit while bounding the number of mounted marks", () => {
    const content = "中".repeat(2_000);
    render(<RealtimeTranscriptionWorkspace {...props} session={{ ...session, content }} />);
    const input = search("中");
    const body = screen.getByTestId("rec-live-content");
    expect(body.querySelectorAll("mark").length).toBeLessThanOrEqual(101);
    expect(body.textContent).toBe(content);
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(body.lastElementChild).toHaveAttribute("aria-current", "true");
    expect(body.textContent).toBe(content);
  });

  it("keeps live updates from pulling the reader off a match and resumes at the latest text", () => {
    const view = render(<RealtimeTranscriptionWorkspace {...props} streamState="recording" />);
    const body = screen.getByTestId("rec-live-scroll");
    Object.defineProperty(body, "scrollHeight", { configurable: true, value: 800 });
    search("第一");
    body.scrollTop = 45;
    view.rerender(<RealtimeTranscriptionWorkspace {...props} streamState="recording" interimSegment="新增" />);
    expect(body.scrollTop).toBe(45);
    fireEvent.click(screen.getByTestId("rec-live-jump-latest"));
    expect(body.scrollTop).toBe(800);
    expect(screen.getByTestId("rec-live-search")).toHaveValue("");
  });

  it("keeps an IME candidate Escape from discarding corrections", () => {
    render(<RealtimeTranscriptionWorkspace {...props} onSaveContent={vi.fn()} />);
    fireEvent.click(screen.getByTestId("rec-live-edit"));
    const editor = screen.getByTestId("rec-live-editor");
    fireEvent.change(editor, { target: { value: "校对草稿" } });
    fireEvent.keyDown(editor, { key: "Escape", isComposing: true });
    expect(editor).toBeInTheDocument();
    expect(editor).toHaveValue("校对草稿");
  });

  it("does not submit edits during composition or after a capture has taken over", () => {
    const onSaveContent = vi.fn();
    const view = render(<RealtimeTranscriptionWorkspace {...props} onSaveContent={onSaveContent} />);
    fireEvent.click(screen.getByTestId("rec-live-edit"));
    const editor = screen.getByTestId("rec-live-editor");
    fireEvent.change(editor, { target: { value: "校对草稿" } });
    fireEvent.keyDown(editor, { key: "s", ctrlKey: true, keyCode: 229 });
    view.rerender(<RealtimeTranscriptionWorkspace {...props} onSaveContent={onSaveContent} streamState="recording" />);
    expect(screen.getByTestId("rec-live-save")).toBeDisabled();
    fireEvent.keyDown(editor, { key: "s", metaKey: true });
    expect(onSaveContent).not.toHaveBeenCalled();
  });
});

describe("proofreading a search result", () => {
  it("places the caret on the current match after CRLF normalization without selecting text", () => {
    render(<RealtimeTranscriptionWorkspace {...props} session={{ ...session, content: "计划一\r\n📝计划二" }} onSaveContent={vi.fn()} />);
    fireEvent.keyDown(search(" 计划 "), { key: "Enter" });
    fireEvent.click(screen.getByTestId("rec-live-edit"));
    const editor = screen.getByRole("textbox", { name: "逐字稿正文" }) as HTMLTextAreaElement;
    expect(editor).toHaveFocus();
    expect(editor.selectionStart).toBe(editor.value.lastIndexOf("计划"));
    expect(editor.selectionEnd).toBe(editor.selectionStart);
    fireEvent.keyDown(editor, { key: "Escape" });
    expect(screen.getByRole("status")).toHaveTextContent("第 2 处");
  });

  it("reveals a clipped hit on resize and releases its observer on clearing the query", () => {
    const disconnect = vi.fn();
    const observe = vi.fn();
    let resized: (() => void) | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resized = callback; }
      observe = observe;
      disconnect = disconnect;
    });
    render(<RealtimeTranscriptionWorkspace {...props} />);
    const field = search("第二");
    const body = screen.getByTestId("rec-live-scroll");
    expect(observe).toHaveBeenCalledWith(body);
    const hit = body.querySelector("mark")!;
    vi.spyOn(body, "getBoundingClientRect").mockReturnValue({ top: 400, bottom: 500 } as DOMRect);
    vi.spyOn(hit, "getBoundingClientRect").mockReturnValue({ top: 540, height: 20, bottom: 560 } as DOMRect);
    Object.defineProperty(body, "clientHeight", { value: 100 });
    resized!();
    expect(body.scrollTop).toBe(100);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(disconnect).toHaveBeenCalled();
  });
});

describe("undoing a correction", () => {
  const draft = { ...props, onSaveContent: vi.fn().mockResolvedValue(undefined), onCorrectionChange: vi.fn() };
  function replace(from: string, to: string) {
    fireEvent.click(screen.getByRole("button", { name: "专名纠正" }));
    fireEvent.change(screen.getByLabelText("识别错词"), { target: { value: from } });
    fireEvent.change(screen.getByLabelText("正确专名"), { target: { value: to } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "全部替换到草稿" }));
  }

  it("restores both the earlier text and the rule to be enabled after saving", async () => {
    render(<RealtimeTranscriptionWorkspace {...draft} />);
    fireEvent.click(screen.getByTestId("rec-live-edit"));
    replace("第一", "开头");
    replace("第二", "中间");
    expect(screen.getByTestId("rec-live-editor")).toHaveValue("开头项。中间项。第三项。");
    fireEvent.click(screen.getByRole("button", { name: "撤销上次替换" }));
    expect(screen.getByTestId("rec-live-editor")).toHaveValue("开头项。第二项。第三项。");
    expect(screen.getByTestId("rec-live-editor")).toHaveFocus();
    fireEvent.click(screen.getByTestId("rec-live-save"));
    await screen.findByTestId("rec-live-edit");
    expect(draft.onCorrectionChange).toHaveBeenCalledWith({ from: "第一", to: "开头" });
  });

  it("cannot overwrite later typing with a stale undo snapshot", () => {
    render(<RealtimeTranscriptionWorkspace {...draft} />);
    fireEvent.click(screen.getByTestId("rec-live-edit"));
    replace("第一", "开头");
    expect(screen.getByText("未保存")).toBeVisible();
    fireEvent.change(screen.getByTestId("rec-live-editor"), { target: { value: "后来输入的内容" } });
    expect(screen.queryByRole("button", { name: "撤销上次替换" })).toBeNull();
  });
});
