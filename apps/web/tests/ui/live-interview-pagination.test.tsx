import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ItvLivePage from "@/app/itv/live/page";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { listInterviews, type InterviewRow } from "@/lib/live-interviews";

vi.mock("@/lib/live-interviews", () => ({ listInterviews: vi.fn(), login: vi.fn(), getInterview: vi.fn() }));
afterEach(() => { cleanup(); localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY); });

it("appends distinct interviews from the next cursor", async () => {
  localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "local-session");
  const row = (id: string): InterviewRow => ({
    interviewId: id, title: id, sourceKind: "human", tags: [], archived: false, whenAt: null,
    scope: { kind: "none", projectId: null, researchProjectId: null },
  });
  const counts = { human: 2, virtual: 0 };
  vi.mocked(listInterviews).mockResolvedValueOnce({items: [row("one")], nextCursor: "page-two", emptyBecauseNoData: false, counts})
    .mockResolvedValueOnce({items: [row("one"), row("two")], nextCursor: null, emptyBecauseNoData: false, counts});
  render(<ItvLivePage />);
  fireEvent.click(await screen.findByTestId("live-itv-refresh"));
  fireEvent.click(await screen.findByTestId("live-itv-more"));
  expect(await screen.findByTestId("live-itv-open-two")).toBeVisible();
  expect(screen.getAllByTestId("live-itv-open-one")).toHaveLength(1);
  expect(listInterviews).toHaveBeenLastCalledWith(expect.objectContaining({cursor: "page-two"}));
  expect(screen.queryByTestId("live-itv-more")).toBeNull();
});
