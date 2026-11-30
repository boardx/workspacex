import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
const css = vi.hoisted(() => require.resolve("@copilotkit/react-core/v2/styles.css"));
vi.mock(css, () => ({}));
vi.mock("@/components/chat/subtask-run-live-panel", () => ({ SubtaskRunLivePanel: () => null }));
import { CopilotKit } from "@copilotkit/react-core/v2";
import type { ExecutionEvent } from "@repo/contracts/execution-journal";
import { I18nProvider, useI18n } from "@/lib/i18n/provider";
import { CopilotKitV2ToolRenderers } from "@/components/chat/copilotkit-v2-tool-renderers";
import { RunTracePanel } from "@/components/chat/workbench/run-trace-panel";
import { renderExecutionTool } from "@/components/chat/workbench/task-timeline";
function SwitchLanguage() { const { setLocale } = useI18n(); return <button onClick={() => setLocale("zh-CN")}>switch language</button>; }
const base = { runId: "raw-render-run", emittedAt: "2026-11-04T00:00:00Z" };
function show(events: ExecutionEvent[]) {
  render(<I18nProvider initialLocale="en"><SwitchLanguage /><CopilotKit runtimeUrl="/api/copilotkit" useSingleEndpoint={false}><CopilotKitV2ToolRenderers /><RunTracePanel runId={base.runId} events={events} expanded renderTool={renderExecutionTool} /></CopilotKit></I18nProvider>);
  screen.getAllByTestId("chat-task-workbench-event-row").forEach(row => fireEvent.click(row));
}
it("uses the actual SDK renderer with translated chrome and unchanged raw file identity", () => {
  show([{ ...base, seq: 1, kind: "tool_start", toolCallId: "raw-call", toolName: "read_file", args: { file_path: "/private/用户文件{count}.txt" } }]);
  const card = screen.getByTestId("copilotkit-v2-tool-generic");
  expect(within(card).getByText("Read file")).toBeTruthy(); expect(within(card).getByText("In progress")).toBeTruthy();
  expect(within(card).getByText("用户文件{count}.txt")).toBeTruthy();
  const status = card.getAttribute("data-tool-status");
  fireEvent.click(screen.getByRole("button", { name: "switch language" }));
  expect(screen.getByTestId("copilotkit-v2-tool-generic")).toBe(card); expect(card.getAttribute("data-tool-name")).toBe("read_file");
  expect(card.getAttribute("data-tool-status")).toBe(status); expect(within(card).getByText("读取文件")).toBeTruthy();
});
it("preserves authoritative failure and raw server result in the actual SDK renderer", () => {
  const result = "服务端原始错误 {count} 🌍";
  show([
    { ...base, seq: 1, kind: "tool_start", toolCallId: "failed-call", toolName: "custom_raw_tool", args: { unknown: "原始参数{count}" } },
    { ...base, seq: 2, kind: "tool_end", toolCallId: "failed-call", toolName: "custom_raw_tool", result, ok: false },
    { ...base, seq: 3, kind: "status", status: "failed" },
  ]);
  const card = screen.getByTestId("copilotkit-v2-tool-generic"); expect(card.getAttribute("data-tool-status")).toBe("failed");
  expect(within(card).getByLabelText("Failed")).toBeTruthy(); expect(within(card).getByText("custom_raw_tool")).toBeTruthy();
  const raw = screen.getByTestId("copilotkit-v2-tool-generic-result"); expect(raw.textContent).toBe(result);
  fireEvent.click(screen.getByRole("button", { name: "switch language" }));
  expect(screen.getByTestId("copilotkit-v2-tool-generic-result")).toBe(raw); expect(raw.textContent).toBe(result);
  expect(within(card).getByLabelText("失败")).toBeTruthy(); expect(card.getAttribute("data-tool-status")).toBe("failed");
});

it("renders a stored decision scenario summary and keeps the exact original result available", () => {
  const sha256 = "b".repeat(64);
  const result = JSON.stringify({ status: "draft", draft: {
    status: "needs-framing", mode: "framing-first", draft: true, request: "Frame a synthetic choice.",
    options: [], criteria: [], framingGaps: ["options"], ratings: [], evidenceReviewed: false,
    recommendation: "no-recommendation", distributionAllowed: false,
    scenarioPreparation: {
      optionId: "option-a", receipt: { trialRunId: "scenario-run", versionId: "v1", sha256 },
      conditionalRange: { minimum: 65, maximum: 130, downsideCount: 2 },
      draft: { ok: true, scope: "two-axis-provisional", method: "axes-2x2",
        focalQuestion: "What if demand changes?", decisionObject: "option-a", horizonUntil: "2026-08-01",
        source: { artifactId: "upload", versionId: "upload-v1", sha256 },
        warnings: ["W_PROBABILITY_OMITTED"], scenarios: [65,90,105,130].map((value, index) => ({
          assignment: [{ driverId: "demand", valueId: index < 2 ? "low" : "high" },
            { driverId: "supply", valueId: index % 2 ? "high" : "low" }],
          metric: { metricId: "output", baseline: 100, deltas: [value - 100, 0], result: value, unit: "items" },
          signposts: Array.from({ length: 2 }, () => ({ signal: "test", threshold: "test", observeVia: "log" })),
          isDownside: value < 100, probability: null,
        })),
      },
    },
  } });
  show([
    { ...base, seq: 1, kind: "tool_start", toolCallId: "scenario", toolName: "wx_decision_framing", args: {} },
    { ...base, seq: 2, kind: "tool_end", toolCallId: "scenario", toolName: "wx_decision_framing", result, ok: true },
  ]);
  const summary = screen.getByTestId("chat-decision-scenario");
  expect(within(summary).getByText("Option option-a · 65 to 130 items")).toBeTruthy();
  expect(within(summary).getByText("2 of 4 scenarios are worse than baseline")).toBeTruthy();
  expect(within(summary).getAllByRole("listitem")).toHaveLength(4);
  expect(screen.getByTestId("copilotkit-v2-tool-generic-result").textContent).toBe(result);
  fireEvent.click(screen.getByRole("button", { name: "switch language" }));
  expect(within(summary).getByText("情景假设摘要")).toBeTruthy();
});

it("keeps unknown or truncated framing output on the existing raw renderer", () => {
  const result = '{"status":"draft","draft":';
  show([
    { ...base, seq: 1, kind: "tool_start", toolCallId: "scenario", toolName: "wx_decision_framing", args: {} },
    { ...base, seq: 2, kind: "tool_end", toolCallId: "scenario", toolName: "wx_decision_framing", result, ok: true },
  ]);
  expect(screen.queryByTestId("chat-decision-scenario")).toBeNull();
  expect(screen.getByTestId("copilotkit-v2-tool-generic-result").textContent).toBe(result);
});

it("renders the exact W009 comparison stop as a localized review list without an approval action", () => {
  const result = JSON.stringify({ status: "draft", draft: {
    status: "framed-for-review", mode: "framing-first", draft: true, request: "Compare capacity options.",
    options: [{ optionId: "a", title: "Keep current volume", isBaseline: true }, { optionId: "b", title: "Change volume", isBaseline: false }],
    criteria: [{ criterionId: "volume", label: "Daily volume", direction: "higher-better" }],
    framingGaps: [], ratings: [], evidenceReviewed: false, recommendation: "no-recommendation", distributionAllowed: false,
    comparisonStop: {
      scope: "selected-comparison-cells-only", status: "insufficient-evidence", reviewedEvidenceAvailable: false,
      receipt: { trialRunId: "review-run", versionId: "review-v1", sha256: "a".repeat(64) },
      cells: [{ optionId: "b", criterionId: "volume", claimId: "claim-volume", evidenceNeededToUpgrade: "independent-claim-review" }],
    },
  } });
  show([
    { ...base, seq: 1, kind: "tool_start", toolCallId: "evidence-stop", toolName: "wx_decision_framing", args: {} },
    { ...base, seq: 2, kind: "tool_end", toolCallId: "evidence-stop", toolName: "wx_decision_framing", result, ok: true },
  ]);
  const review = screen.getByTestId("chat-decision-comparison-stop");
  expect(within(review).getByText("Insufficient evidence for selected comparisons")).toBeTruthy();
  expect(within(review).getByText("Change volume · Daily volume · Claim claim-volume")).toBeTruthy();
  expect(within(review).getByText("Receipt review-run")).toBeTruthy();
  expect(within(review).queryByRole("button")).toBeNull();
  expect(screen.queryByTestId("chat-decision-scenario")).toBeNull();
  expect(screen.getByTestId("copilotkit-v2-tool-generic-result").textContent).toBe(result);
  fireEvent.click(screen.getByRole("button", { name: "switch language" }));
  expect(within(review).getByText("所选比较项证据不足")).toBeTruthy();
});
