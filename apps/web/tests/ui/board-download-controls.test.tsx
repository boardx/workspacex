import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BoardDownloadControls } from "../../components/whiteboard/board-download-controls";
const renderImage = vi.hoisted(() => vi.fn());
vi.mock("../../components/whiteboard/board-canonical-image", () => ({ renderCanonicalBoardImage: renderImage }));
vi.mock("@/lib/canvas/export-image", () => ({ buildPdfFromPng: vi.fn(async () => ({ output: () => new Blob(["pdf"], { type: "application/pdf" }) })) }));
beforeEach(() => { vi.clearAllMocks(); URL.createObjectURL = vi.fn(() => "blob:board-export"); URL.revokeObjectURL = vi.fn(); vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {}); });
describe("Board download controls", () => {
  it("exports full canonical content without requiring a selection", async () => {
    renderImage.mockResolvedValue({ blob: new Blob(["png"], { type: "image/png" }), width: 500, height: 300 });
    const objects: never[] = [];
    render(<BoardDownloadControls boardId="board" title="Board" objects={objects}/>);
    expect(screen.getByRole("region", { name: "导出整张白板" })).toHaveTextContent("当前视野之外的对象");
    expect(screen.getByRole("button", { name: "下载单页 PDF" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "下载 PNG 图片" }));
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce());
    expect(screen.getByRole("status")).toHaveTextContent("已发起下载：Board.png");
    expect(renderImage).toHaveBeenCalledWith(expect.objectContaining({ boardId: "board", objects }));
    expect(screen.queryByText("演示视图")).toBeNull();
  });
  it("keeps both download buttons disabled during rendering and reports asset errors without downloading placeholders", async () => {
    let reject!: (reason: Error) => void;
    renderImage.mockReturnValue(new Promise((_, failure) => { reject = failure; }));
    render(<BoardDownloadControls boardId="board" title="Board" objects={[]}/>);
    fireEvent.click(screen.getByTestId("board-download-png"));
    expect(screen.getByTestId("board-download-pdf").hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("正在准备 PNG");
    reject(new Error("IMAGE_ACCESS_DENIED"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("下载失败"));
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "下载 PNG 图片" })).toBeEnabled();
  });
});

it("releases a cancelled board download and ignores its late completion while the new board exports", async () => {
  let finishOld!: (value: unknown) => void, finishNew!: (value: unknown) => void;
  renderImage.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
  const view = render(<BoardDownloadControls boardId="old-board" title="Old" objects={[]}/>);
  fireEvent.click(screen.getByTestId("board-download-png"));
  const oldSignal = renderImage.mock.calls[0]![0].signal as AbortSignal;
  expect(screen.getByTestId("board-download-png").hasAttribute("disabled")).toBe(true);
  view.rerender(<BoardDownloadControls boardId="new-board" title="New" objects={[]}/>);
  expect(oldSignal.aborted).toBe(true);
  expect(screen.getByTestId("board-download-png").hasAttribute("disabled")).toBe(false);
  fireEvent.click(screen.getByTestId("board-download-png"));
  expect(renderImage.mock.calls[1]![0].boardId).toBe("new-board");
  const image = { blob: new Blob(["png"], { type: "image/png" }), width: 500, height: 300 };
  await act(async () => { finishOld(image); });
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByTestId("board-download-png").hasAttribute("disabled")).toBe(true);
  await act(async () => { finishNew(image); });
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
  expect(screen.getByTestId("board-download-png").hasAttribute("disabled")).toBe(false);
});
