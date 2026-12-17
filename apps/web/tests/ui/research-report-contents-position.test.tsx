import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ResearchReportContents } from "@/components/research-studio/research-report-contents";

it("locates a nested note and updates the active chapter after scrolling", async () => {
  const report = { title: "Study", summary: "Summary", sections: [{ sectionId: "a", title: "Chapter", body: "## Topic\nText" }], references: [] };
  render(<><ResearchReportContents report={report} headings={{ summary: "Summary", introduction: "Introduction", conclusion: "Conclusion", references: "References", contents: "Contents" }} />
    <section id="research-report-summary"><span id="note-ref">Note</span></section>
    <section id="research-report-section-0"><h4 id="research-report-section-0-subsection-0">Topic</h4></section></>);
  try {
    window.history.replaceState(null, "", "#note-ref");
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(screen.getByRole("link", { name: "Summary" })).toHaveAttribute("aria-current", "location");
    vi.spyOn(document.getElementById("research-report-section-0")!, "getBoundingClientRect").mockReturnValue({ top: -1 } as DOMRect);
    const subsection = document.getElementById("research-report-section-0-subsection-0")!;
    vi.spyOn(subsection, "getBoundingClientRect").mockReturnValue({ top: 100 } as DOMRect);
    subsection.style.scrollMarginTop = "320px";
    fireEvent.scroll(document);
    await waitFor(() => expect(screen.getByRole("link", { name: "1. Chapter" })).toHaveAttribute("aria-current", "location"));
  } finally {
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  }
});

it("filters long contents, recovers from no matches and preserves the original numbering", () => {
  const sections = Array.from({ length: 8 }, (_, i) => ({ sectionId: String(i), title: "Topic " + i, body: "body" }));
  render(<ResearchReportContents report={{ title: "Study", summary: "", sections, references: [] }}
    headings={{ summary: "Summary", introduction: "Introduction", conclusion: "Conclusion", references: "References", contents: "Contents" }} />);
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "TOPIC 7" } });
  expect(screen.getByRole("link")).toHaveAttribute("href", "#research-report-section-7");
  fireEvent.change(input, { target: { value: "unmatched" } });
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getAllByRole("link")).toHaveLength(8);
});
