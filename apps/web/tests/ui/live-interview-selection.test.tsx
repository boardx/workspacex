import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ItvLivePage from "@/app/itv/live/page";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { getInterview, listInterviews } from "@/lib/live-interviews";

vi.mock("@/lib/live-interviews", () => ({ getInterview: vi.fn(), listInterviews: vi.fn(), login: vi.fn() }));
afterEach(() => { cleanup(); localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY); });

it("keeps the selected interview when the previous detail request fails later", async () => {
  localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "local-session");
  const row = (id: string) => ({ interviewId: id, title: id, sourceKind: "human" as const, archived: false, tags: [], whenAt: null, scope: {kind: "none" as const, projectId: null, researchProjectId: null} });
  vi.mocked(listInterviews).mockResolvedValue({ items: [row("older"), row("selected")], nextCursor: null, emptyBecauseNoData: false, counts: {human: 2,virtual: 0} });
  let fail!: (error: Error) => void;
  vi.mocked(getInterview).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }))
    .mockResolvedValueOnce({...row("selected"), startedAt: null, outlineId: null, outlineStatus: null, appliedTemplateVersionId: null});
  render(<ItvLivePage />);
  fireEvent.click(await screen.findByTestId("live-itv-refresh"));
  fireEvent.click(await screen.findByTestId("live-itv-open-older"));
  fireEvent.click(screen.getByTestId("live-itv-open-selected"));
  expect(await screen.findByTestId("live-itv-detail-card")).toHaveTextContent("selected");
  await act(async () => fail(new Error("late failure")));
  expect(screen.queryByTestId("live-itv-detail-error")).not.toBeInTheDocument();
});
