import * as React from "react";
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Material } from "@/components/research-studio/research-material";

const report = {
  title: "研究",
  summary: "摘要",
  references: [],
  sections: [
    { sectionId: "first", title: "甲", body: "前文" },
    { sectionId: "second", title: "乙", body: "**后文**补充" },
  ],
};
function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

it("counts visible text and sorts without changing the report", () => {
  render(<Material report={report} format="chart" />);
  click("按篇幅从长到短");
  expect(screen.getAllByRole("meter")[0]).toHaveAttribute("value", "4");
  expect(report.sections[0]?.title).toBe("甲");
});
it("retains answers across questions and clears them on restart", () => {
  render(<Material report={report} format="quiz" />);
  click(/^[A-Z]\. 乙$/);
  expect(screen.getByText(/请再试一次/)).toBeVisible();
  click(/^[A-Z]\. 甲$/);
  click("下一页");
  click("上一页");
  expect(screen.getByText(/回答正确/)).toBeVisible();
  click("重新开始");
  expect(screen.queryByText(/回答正确/)).toBeNull();
});
it("hides the next card and skips empty sections", () => {
  render(<Material report={report} format="cards" />);
  click("翻面查看内容");
  expect(screen.getByText("前文")).toBeVisible();
  click("下一页");
  expect(screen.queryByText("**后文**补充")).toBeNull();
  expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
});
it("stops owned speech when leaving audio", () => {
  const cancel = vi.fn();
  vi.stubGlobal("speechSynthesis", { speak: vi.fn(), cancel });
  vi.stubGlobal("SpeechSynthesisUtterance", class {});
  try {
    const { unmount } = render(<Material report={report} format="audio" />);
    click("朗读摘要");
    unmount();
    expect(cancel).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
