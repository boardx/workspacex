import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InterviewExpertsStep } from "@/components/itv/interview-experts-step";

afterEach(cleanup);
const document = { documentId: "experts", step: "experts" as const, version: 1, contentHash: "a".repeat(64), evidenceMode: "simulated" as const, references: [], markdown: "## [A](#expert-a)\n\nfirst\n\n## [B](#expert-b)\n\nlast" };

it("preserves section separators when reordering an expert without a final newline", () => {
  const change = vi.fn();
  render(<InterviewExpertsStep document={document} directory={[]} pending={false} onChange={change} onConfirm={vi.fn()}/>);
  fireEvent.click(screen.getByRole("button", { name: "上移专家 B" }));
  expect(change).toHaveBeenCalledWith("## [B](#expert-b)\n\nlast\n\n## [A](#expert-a)\n\nfirst");
});

it("discards an abandoned suggestion after another profile dialog opens", async () => {
  let reject!: (reason: Error) => void;
  const suggest = () => new Promise<string>((_, fail) => { reject = fail; });
  render(<InterviewExpertsStep document={document} directory={[]} pending={false} onChange={vi.fn()} onConfirm={vi.fn()} onSuggestVirtual={suggest}/>);
  const open = screen.getByRole("button", { name: "添加虚拟专家" });
  fireEvent.click(open);
  fireEvent.change(screen.getByRole("textbox", { name: "想添加怎样的专家" }), { target: { value: "护理" } });
  fireEvent.click(screen.getByRole("button", { name: "AI 生成专家画像" }));
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  fireEvent.click(open);
  await act(async () => reject(new Error("unavailable")));
  expect(screen.getByRole("dialog")).not.toHaveTextContent("生成失败");
  expect(screen.getByRole("textbox", { name: "专家名称" })).toBeEnabled();
});
