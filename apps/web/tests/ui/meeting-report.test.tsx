import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Report } from "@/components/workspace-messaging/meeting/report";

vi.mock("@/lib/workspace-messaging/meeting-api", () => ({
  MEETING_FINALIZATION_MS: 30000,
  getMeeting: async () => ({
    title: "项目周会",
    startedAt: "2026-01-01T01:00:00Z",
    endedAt: "2026-01-01T01:01:00Z",
    participants: [{ displayName: "甲" }, { displayName: "乙" }],
    segments: ["甲", "乙"].map((displayName, i) => ({
      segmentId: "1",
      userId: "speaker-" + i,
      displayName,
      text: "我来跟进。",
      startMs: 1000 * i,
    })),
  }),
}));
vi.mock("@/lib/workspace-messaging/meeting-report", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace-messaging/meeting-report")>()),
  localMeetingSummary: async () => null,
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("同一句承诺由两个人分别提出时，勾选和 Markdown 导出只影响对应的人", async () => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
  render(<Report id="meeting" token="token" close={vi.fn()} shared={vi.fn()} />);
  const tasks = await screen.findAllByRole("checkbox");
  expect(tasks).toHaveLength(2);
  fireEvent.click(tasks[0]!);
  expect(tasks[0]).toBeChecked();
  expect(tasks[1]).not.toBeChecked();

  let file: Blob | undefined;
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL(blob: Blob) {
        file = blob;
        return "blob:meeting";
      }
      static revokeObjectURL() {}
    },
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: /导出/ }));
  vi.advanceTimersByTime(1000);
  vi.useRealTimers();
  expect(file).toBeDefined();
  const reader = new FileReader();
  const markdown = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(file!);
  });
  expect(markdown).toContain("- [x] 我来跟进。 · 甲");
  expect(markdown).toContain("- [ ] 我来跟进。 · 乙");
});
