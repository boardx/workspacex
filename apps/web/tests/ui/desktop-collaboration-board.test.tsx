import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CollaborationRoom, roomBoards } from "@/components/desktop-collaboration/collaboration-room";
import type { PreviewBoardObject } from "@/components/whiteboard/fabric-preview/board-fabric-surface";

vi.mock("next/dynamic", () => ({
  default: () => function RenderedScene({ objects }: { objects: readonly PreviewBoardObject[] }) {
    return <div data-testid="projected-3d-board">{objects.map((note) => <span key={note.id}>{note.label}</span>)}</div>;
  },
}));

vi.mock("@/components/whiteboard/fabric-preview/board-fabric-surface", () => ({
  BoardFabricSurface: function RenderedFabricBoard({ externalObjects }: { externalObjects: readonly PreviewBoardObject[] }) {
    return <div data-testid="rendered-2d-board">{externalObjects.map((note) => <span key={note.id}>{note.label}</span>)}</div>;
  },
}));

function TestRoom() {
  const [objects, setObjects] = React.useState(roomBoards.online);
  return <CollaborationRoom mode="online" objects={objects} onObjects={setObjects} onLeave={() => {}} />;
}

describe("desktop prototype's shared whiteboard", () => {
  it("shows additions and text edits in both views, including boards with more than six objects", () => {
    render(<TestRoom />);
    fireEvent.click(screen.getByTestId("desktop-board-notes"));
    const editor = screen.getByTestId("desktop-shared-note-editor");
    fireEvent.change(editor, { target: { value: "从白板添加" } });
    fireEvent.click(screen.getByTestId("desktop-save-board-note"));
    expect(within(screen.getByTestId("rendered-2d-board")).getByText("从白板添加")).toBeVisible();

    fireEvent.click(screen.getByTestId("desktop-room-view-3d"));
    expect(within(screen.getByTestId("projected-3d-board")).getByText("从白板添加")).toBeVisible();
    fireEvent.change(editor, { target: { value: "从空间修改" } });
    fireEvent.click(screen.getByTestId("desktop-save-board-note"));
    for (const text of ["空间便签一", "空间便签二", "空间便签三"]) {
      fireEvent.click(screen.getByTestId("desktop-new-board-note"));
      fireEvent.change(editor, { target: { value: text } });
      fireEvent.click(screen.getByTestId("desktop-save-board-note"));
    }
    let board = within(screen.getByTestId("projected-3d-board"));
    expect(board.getByText("从空间修改")).toBeVisible();
    expect(board.getByText("确认底板孔距")).toBeVisible();
    expect(board.getByText("空间便签三")).toBeVisible();
    expect(screen.getByTestId("desktop-room-board-count")).toHaveTextContent("7 个白板对象");

    fireEvent.click(screen.getByTestId("desktop-room-view-2d"));
    board = within(screen.getByTestId("rendered-2d-board"));
    expect(board.queryByText("从白板添加")).toBeNull();
    expect(board.getByText("从空间修改")).toBeVisible();
    expect(board.getByText("空间便签三")).toBeVisible();
  });
});
