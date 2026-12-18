"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Bot,
  FilePlus2,
  GitCompare,
  Layers,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";
import {
  BRAIN_PHASE_SPECS,
  BRAIN_STEP_CODES,
  PROJECT_BRAIN_ERROR_MESSAGES,
  isAiAllowedForBrainStep,
  resolveBilingualText,
  type AiRunScope,
  type BoardNote,
  type BrainStepCode,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import type {
  LocalBrainAiOutput,
  LocalBrainArtifactRecord,
  PickedCoCreationNote,
} from "@/lib/live-project-brain";
import { BRAIN_THEME } from "./brain-theme";

export type BrainSidebarTab = "qa" | "cocreation" | "progress";

export interface BrainRightSidebarProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly isEn: boolean;
  readonly readOnly: boolean;
  readonly activeTab: BrainSidebarTab;
  readonly pickedNotes: readonly PickedCoCreationNote[];
  readonly scratchpadDraft: string;
  readonly aiOutputs: readonly LocalBrainAiOutput[];
  readonly artifacts: readonly LocalBrainArtifactRecord[];
  readonly promptInputRef?: React.RefObject<HTMLTextAreaElement>;
  readonly onTabChange: (tab: BrainSidebarTab) => void;
  readonly onRunAiQa: (input: {
    brainStepCode: BrainStepCode;
    scope: AiRunScope;
    instruction: string;
  }) => Promise<void>;
  readonly onConvertAiOutputToNote: (output: LocalBrainAiOutput) => void;
  readonly onUnpickNote: (note: BoardNote) => void;
  readonly onScratchpadChange: (draft: string) => void;
  readonly onPublishSynthesis: (title: string, body: string) => Promise<void>;
  readonly onJumpToView: (view: "consulting_path" | "deliverables" | "decisions") => void;
}

export function BrainRightSidebar({
  snapshot,
  isEn,
  readOnly,
  activeTab,
  pickedNotes,
  scratchpadDraft,
  aiOutputs,
  artifacts,
  promptInputRef,
  onTabChange,
  onRunAiQa,
  onConvertAiOutputToNote,
  onUnpickNote,
  onScratchpadChange,
  onPublishSynthesis,
  onJumpToView,
}: BrainRightSidebarProps) {
  const [selectedStepCode, setSelectedStepCode] = React.useState<BrainStepCode>(
    snapshot.selectedStepCodes[0] ?? "01.1",
  );
  const [scope, setScope] = React.useState<AiRunScope>("full_canvas");
  const [instruction, setInstruction] = React.useState("");
  const [aiBusy, setAiBusy] = React.useState(false);
  const [aiError, setAiError] = React.useState<string | null>(null);

  const [synthTitle, setSynthTitle] = React.useState("");
  const [synthBusy, setSynthBusy] = React.useState(false);
  const [kgSyncBusy, setKgSyncBusy] = React.useState(false);
  const [kgSyncCount, setKgSyncCount] = React.useState<number | null>(null);

  const aiPermitted = isAiAllowedForBrainStep(selectedStepCode);
  const noteById = React.useMemo(
    () => new Map(snapshot.notes.map((n) => [n.id, n])),
    [snapshot.notes],
  );

  const acceptedStepsCount = snapshot.stepRuns.filter((s) => s.state === "accepted").length;
  const totalStepsCount = snapshot.stepRuns.length;
  const needsReviewCount =
    snapshot.stepRuns.filter((s) => s.state === "needs_review").length +
    artifacts.filter((a) => a.needsReview).length +
    snapshot.notes.filter((n) => n.archivedAt === null && n.evidenceRefs.some((r) => r.revokedAt !== null)).length;
  const openObjectionsCount = snapshot.blockingObjections.filter((o) => o.status !== "resolved").length;

  const activeRun =
    snapshot.stepRuns.find((s) => s.state !== "accepted" && s.state !== "blocked") ??
    snapshot.stepRuns[0];
  const currentPhaseCode = (activeRun?.brainStepCode.split(".")[0] ?? "01") as keyof typeof BRAIN_PHASE_SPECS;
  const currentPhaseTitle = resolveBilingualText(
    BRAIN_PHASE_SPECS[currentPhaseCode].title,
    isEn ? "en" : "zh-CN",
  );

  async function handleExecuteAi() {
    if (!aiPermitted || readOnly || instruction.trim().length === 0 || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    try {
      await onRunAiQa({
        brainStepCode: selectedStepCode,
        scope,
        instruction: instruction.trim(),
      });
      setInstruction("");
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI execution blocked");
    } finally {
      setAiBusy(false);
    }
  }

  async function handlePublishSynthesisClick() {
    if (readOnly || synthBusy) return;
    const body =
      scratchpadDraft.trim() ||
      pickedNotes.map((p) => `• ${p.frozenTitle} (rev#${p.frozenRev})`).join("\n");
    if (!body) return;
    const title =
      synthTitle.trim() ||
      (isEn
        ? `Co-Creation Synthesis (${pickedNotes.length} refs)`
        : `共创合成结论（引用 ${pickedNotes.length} 张便签）`);
    setSynthBusy(true);
    try {
      await onPublishSynthesis(title, body);
      setSynthTitle("");
    } finally {
      setSynthBusy(false);
    }
  }

  const stepOptions =
    snapshot.selectedStepCodes.length > 0 ? snapshot.selectedStepCodes : BRAIN_STEP_CODES;

  return (
    <aside
      data-testid="project-brain-right-sidebar"
      style={{
        width: "356px",
        backgroundColor: "#11172A",
        color: "#F8FAFC",
        borderColor: "rgba(120, 241, 220, 0.18)",
      }}
      className="flex shrink-0 flex-col border-l"
    >
      {/* 3-Tab Header */}
      <div
        role="tablist"
        aria-label={isEn ? "Project Brain Sidebar" : "项目大脑右侧栏"}
        style={{ borderColor: "rgba(148, 163, 184, 0.2)" }}
        className="grid grid-cols-3 border-b p-1.5 gap-1 text-11"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "qa"}
          data-testid="brain-sidebar-tab-qa"
          onClick={() => onTabChange("qa")}
          style={{
            backgroundColor: activeTab === "qa" ? "rgba(120, 241, 220, 0.18)" : "transparent",
            color: activeTab === "qa" ? "#78F1DC" : "#94A3B8",
          }}
          className="rounded-control px-2 py-1.5 font-semibold transition-colors"
        >
          {isEn ? "Brain Q&A" : "项目大脑问答"}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "cocreation"}
          data-testid="brain-sidebar-tab-cocreation"
          onClick={() => onTabChange("cocreation")}
          style={{
            backgroundColor: activeTab === "cocreation" ? "rgba(196, 180, 255, 0.20)" : "transparent",
            color: activeTab === "cocreation" ? "#C4B4FF" : "#94A3B8",
          }}
          className="rounded-control px-2 py-1.5 font-semibold transition-colors"
        >
          {isEn ? `Co-Create (${pickedNotes.length})` : `共创工作台 (${pickedNotes.length})`}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "progress"}
          data-testid="brain-sidebar-tab-progress"
          onClick={() => onTabChange("progress")}
          style={{
            backgroundColor: activeTab === "progress" ? "rgba(154, 206, 255, 0.18)" : "transparent",
            color: activeTab === "progress" ? "#9ACEFF" : "#94A3B8",
          }}
          className="rounded-control px-2 py-1.5 font-semibold transition-colors"
        >
          {isEn ? "Progress" : "交付进度"}
        </button>
      </div>

      {/* Tab 1: Brain Q&A */}
      {activeTab === "qa" && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-12" data-testid="brain-sidebar-panel-qa">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span style={{ color: BRAIN_THEME.textMuted }} className="text-10">
                {isEn ? "Context Scope (AT-08)" : "推演检索范围 (AT-08)"}
              </span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as AiRunScope)}
                data-testid="brain-qa-scope-select"
                style={{ backgroundColor: BRAIN_THEME.canvasNavy, color: BRAIN_THEME.textPrimary, borderColor: "rgba(148,163,184,0.3)" }}
                className="h-8 rounded-control border px-2 text-11"
              >
                <option value="full_canvas">{isEn ? "Full Canvas" : "全画布 (full_canvas)"}</option>
                <option value="picked_only">
                  {isEn ? `Picked Sticky Notes (${pickedNotes.length})` : `已拾取便利贴 (${pickedNotes.length})`}
                </option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span style={{ color: BRAIN_THEME.textMuted }} className="text-10">
                {isEn ? "Active Step Gate" : "绑定方法步骤"}
              </span>
              <select
                value={selectedStepCode}
                onChange={(e) => setSelectedStepCode(e.target.value as BrainStepCode)}
                data-testid="brain-qa-step-select"
                style={{ backgroundColor: BRAIN_THEME.canvasNavy, color: BRAIN_THEME.textPrimary, borderColor: "rgba(148,163,184,0.3)" }}
                className="h-8 rounded-control border px-2 text-11 font-mono"
              >
                {stepOptions.map((code) => (
                  <option key={code} value={code}>
                    {code} {!isAiAllowedForBrainStep(code) ? (isEn ? "(0-AI)" : "(禁AI)") : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!aiPermitted && (
            <div
              role="alert"
              data-testid="brain-qa-zero-ai-guard"
              style={{ backgroundColor: "rgba(127, 29, 29, 0.42)", borderColor: "#FF7A90", color: "#FECDD3" }}
              className="flex items-start gap-2 rounded-card border p-2.5 text-11"
            >
              <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong className="font-semibold">
                  HUMAN_ONLY_AI_FORBIDDEN ({selectedStepCode}):{" "}
                </strong>
                <span>
                  {resolveBilingualText(
                    PROJECT_BRAIN_ERROR_MESSAGES.HUMAN_ONLY_AI_FORBIDDEN,
                    isEn ? "en" : "zh-CN",
                  )}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <textarea
              ref={promptInputRef}
              rows={3}
              disabled={!aiPermitted || readOnly}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              data-testid="brain-qa-prompt-input"
              placeholder={
                !aiPermitted
                  ? isEn
                    ? "Zero-LLM hard gate active for steps 09.2 / 09.3"
                    : "步骤 09.2 / 09.3 纯人工零模型硬门禁生效中，已物理禁用 AI 调用"
                  : isEn
                    ? "Ask grounded question across A1 notes & verified evidence..."
                    : "基于画布便签与已授权证据提问（输出自动标为内部草稿）..."
              }
              style={{ backgroundColor: "#090D1B", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
              className="rounded-control border p-2 text-11 disabled:bg-disabled disabled:text-disabled-foreground"
            />

            <button
              type="button"
              disabled={!aiPermitted || readOnly || instruction.trim().length === 0 || aiBusy}
              data-testid="brain-qa-run-btn"
              onClick={() => void handleExecuteAi()}
              style={
                aiPermitted && !readOnly && instruction.trim().length > 0
                  ? { backgroundColor: "#78F1DC", color: "#090D1B" }
                  : undefined
              }
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-control px-3 text-11 font-semibold transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
            >
              <Bot aria-hidden className="h-3.5 w-3.5" />
              <span>
                {!aiPermitted
                  ? isEn
                    ? "AI Disabled on Release/Takeover Gate"
                    : "09.2/09.3 接管门禁已物理禁用 AI"
                  : aiBusy
                    ? isEn
                      ? "Synthesizing..."
                      : "受限推演中..."
                    : isEn
                      ? "Run Grounded Brain Q&A"
                      : "运行溯源项目大脑问答"}
              </span>
            </button>

            {aiError && (
              <p role="alert" data-testid="brain-qa-error" style={{ color: BRAIN_THEME.danger }} className="text-11">
                {aiError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span style={{ color: BRAIN_THEME.textMuted }} className="text-10 font-semibold uppercase tracking-wide">
              {isEn ? "Grounded AI Draft Responses" : "带溯源引用的推演草稿记录"}
            </span>
            {aiOutputs.length === 0 ? (
              <p style={{ borderColor: "rgba(148,163,184,0.18)", color: BRAIN_THEME.textMuted }} className="rounded-card border p-3 text-11">
                {isEn
                  ? "Select scope and ask a question to synthesize cited A1 notes and evidence."
                  : "选择全画布或已拾取便签范围并输入问题，即可生成带引用出处的内部草稿。"}
              </p>
            ) : (
              aiOutputs.map((out) => (
                <div
                  key={out.aiRunId}
                  data-testid="brain-qa-output-card"
                  style={{ backgroundColor: BRAIN_THEME.canvasNavy, borderColor: "rgba(120,241,220,0.24)" }}
                  className="flex flex-col gap-2 rounded-card border p-2.5 text-11"
                >
                  <div style={{ color: BRAIN_THEME.cyan }} className="flex items-center justify-between text-10">
                    <span className="font-mono">
                      {out.brainStepCode} · {out.scope}
                    </span>
                    <span>private_draft</span>
                  </div>
                  <p style={{ color: BRAIN_THEME.textSecondary }} className="leading-relaxed">
                    {isEn ? out.answerEn : out.answerZh}
                  </p>
                  <div className="flex flex-wrap gap-1 text-10" data-testid="brain-qa-citations">
                    {out.citedNoteIds.map((nid) => (
                      <span
                        key={nid}
                        style={{ backgroundColor: "rgba(120,241,220,0.12)", color: "#78F1DC" }}
                        className="rounded-sm px-1.5 py-0.5 font-mono"
                      >
                        note:{nid}
                      </span>
                    ))}
                    {out.citedEvidenceIds.map((eid) => (
                      <span
                        key={eid}
                        style={{ backgroundColor: "rgba(196,180,255,0.14)", color: "#C4B4FF" }}
                        className="rounded-sm px-1.5 py-0.5 font-mono"
                      >
                        ev:{eid}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={readOnly}
                    data-testid="brain-qa-convert-note-btn"
                    onClick={() => onConvertAiOutputToNote(out)}
                    style={{ backgroundColor: "rgba(196,180,255,0.18)", color: "#C4B4FF" }}
                    className="inline-flex items-center justify-center gap-1 rounded-control px-2.5 py-1 text-11 font-semibold transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
                  >
                    <FilePlus2 aria-hidden className="h-3.5 w-3.5" />
                    <span>{isEn ? "Convert to Sticky Note (AI Draft)" : "转为画布便利贴（标记为内部草稿）"}</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Co-Creation Desk (AT-07) */}
      {activeTab === "cocreation" && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-12" data-testid="brain-sidebar-panel-cocreation">
          <div className="flex items-center justify-between">
            <span style={{ color: BRAIN_THEME.purple }} className="inline-flex items-center gap-1.5 text-11 font-semibold">
              <BookmarkCheck aria-hidden className="h-3.5 w-3.5" />
              {isEn ? "Private Picked Notes (Frozen sourceRev)" : "私人已拾取便签（冻结拾取时刻 sourceRev）"}
            </span>
          </div>

          {pickedNotes.length === 0 ? (
            <p style={{ borderColor: "rgba(148,163,184,0.18)", color: BRAIN_THEME.textMuted }} className="rounded-card border p-3 text-11">
              {isEn
                ? "Click 'Pick' on any A1 sticky note to freeze its revision into your private Co-Creation Desk."
                : "点击任意画布便利贴上的「拾取到共创台」，即可冻结当前修订版并在私人草稿区合成推演。"}
            </p>
          ) : (
            <div className="flex flex-col gap-2" data-testid="cocreation-picked-list">
              {pickedNotes.map((picked) => {
                const liveNote = noteById.get(picked.noteId);
                const revMoved = Boolean(liveNote && liveNote.rev > picked.frozenRev);
                return (
                  <div
                    key={picked.noteId}
                    data-testid="cocreation-picked-item"
                    style={{ backgroundColor: BRAIN_THEME.canvasNavy, borderColor: revMoved ? BRAIN_THEME.amber : "rgba(148,163,184,0.22)" }}
                    className="flex flex-col gap-1 rounded-card border p-2.5 text-11"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span style={{ color: BRAIN_THEME.blue }} className="font-mono text-10" data-testid="cocreation-frozen-rev">
                        {picked.noteId} @ frozen rev#{picked.frozenRev}
                      </span>
                      {liveNote && (
                        <button
                          type="button"
                          aria-label={isEn ? "Remove picked note" : "移除已拾取便签"}
                          data-testid={`cocreation-unpick-${picked.noteId}`}
                          onClick={() => onUnpickNote(liveNote)}
                          style={{ color: BRAIN_THEME.textMuted }}
                          className="rounded-sm p-0.5 transition-colors"
                        >
                          <Trash2 aria-hidden className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <strong style={{ color: BRAIN_THEME.textPrimary }} className="font-semibold">
                      {picked.frozenTitle}
                    </strong>
                    {revMoved && liveNote && (
                      <div
                        data-testid="cocreation-rev-diff-badge"
                        style={{ backgroundColor: "rgba(255, 229, 141, 0.16)", color: "#FFE58D" }}
                        className="flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-10 font-semibold"
                      >
                        <GitCompare aria-hidden className="h-3 w-3 shrink-0" />
                        <span>
                          {isEn
                            ? `Board updated to rev#${liveNote.rev} (diff vs frozen rev#${picked.frozenRev})`
                            : `画布原贴已演进至 rev#${liveNote.rev}（与拾取冻结版 rev#${picked.frozenRev} 存在版本差异）`}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-col gap-2 border-t pt-2" style={{ borderColor: "rgba(148,163,184,0.18)" }}>
            <span style={{ color: BRAIN_THEME.textSecondary }} className="text-11 font-semibold">
              {isEn ? "Private Synthesis Scratchpad (internal_draft)" : "私人共创合成草稿台 (internal_draft)"}
            </span>
            <input
              type="text"
              disabled={readOnly}
              value={synthTitle}
              onChange={(e) => setSynthTitle(e.target.value)}
              data-testid="cocreation-synthesis-title"
              placeholder={isEn ? "Synthesis headline..." : "输入合成结论标题..."}
              style={{ backgroundColor: "#090D1B", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
              className="h-8 rounded-control border px-2 text-11"
            />
            <textarea
              rows={4}
              disabled={readOnly}
              value={scratchpadDraft}
              onChange={(e) => onScratchpadChange(e.target.value)}
              data-testid="cocreation-scratchpad-input"
              placeholder={
                isEn
                  ? "Draft private synthesis across picked notes before publishing to the shared A1 board..."
                  : "在此撰写私人合成推演草稿（未发布前对客户侧不可见）..."
              }
              style={{ backgroundColor: "#090D1B", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
              className="rounded-control border p-2 text-11"
            />
            <button
              type="button"
              disabled={readOnly || synthBusy || (pickedNotes.length === 0 && scratchpadDraft.trim().length === 0)}
              data-testid="cocreation-publish-btn"
              onClick={() => void handlePublishSynthesisClick()}
              style={{ backgroundColor: "#C4B4FF", color: "#090D1B" }}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-control px-3 text-11 font-semibold transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
            >
              <Sparkles aria-hidden className="h-3.5 w-3.5" />
              <span>
                {isEn
                  ? "Publish Synthesis to A1 Board (project_shared)"
                  : "发布合成结论上墙（转为共享便签 + 版本引用边）"}
              </span>
            </button>
            <button
              type="button"
              disabled={kgSyncBusy || (pickedNotes.length === 0 && scratchpadDraft.trim().length === 0 && snapshot.notes.length === 0)}
              data-testid="project-brain-sync-kg-btn"
              onClick={() => {
                const body =
                  scratchpadDraft.trim() ||
                  pickedNotes.map((p) => p.frozenTitle).join("\n") ||
                  snapshot.notes.filter((n) => n.archivedAt === null).slice(0, 6).map((n) => n.title).join("\n");
                if (!body) return;
                setKgSyncBusy(true);
                void distillModuleInsightsToBrain({
                  sourceKind: "whiteboard",
                  sourceRef: snapshot.boardId,
                  sourceTitle: resolveBilingualText(snapshot.title, isEn ? "en" : "zh-CN"),
                  text: body,
                })
                  .then((res) => {
                    if (res.ok) setKgSyncCount(res.claimsWritten);
                  })
                  .finally(() => setKgSyncBusy(false));
              }}
              style={{ backgroundColor: "rgba(120, 241, 220, 0.16)", color: "#78F1DC", borderColor: "rgba(120, 241, 220, 0.35)" }}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-control border px-3 text-11 font-semibold transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
            >
              <span>
                {kgSyncBusy
                  ? (isEn ? "Syncing to Global Brain…" : "同步至全局知识大脑中…")
                  : kgSyncCount !== null
                    ? (isEn ? `Synced ${kgSyncCount} Claims to Brain` : `已同步 ${kgSyncCount} 条项目结论至全局知识大脑`)
                    : (isEn ? "Sync Synthesis to Global Brain" : "同步项目结论至全局知识大脑")}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Tab 3: Delivery Progress */}
      {activeTab === "progress" && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-12" data-testid="brain-sidebar-panel-progress">
          <div
            style={{ backgroundColor: BRAIN_THEME.canvasNavy, borderColor: "rgba(120,241,220,0.24)" }}
            className="rounded-card border p-3"
          >
            <span style={{ color: BRAIN_THEME.textMuted }} className="text-10 uppercase">
              {isEn ? "Current Engagement Phase" : "当前所处咨询阶段"}
            </span>
            <h4 style={{ color: BRAIN_THEME.cyan }} className="mt-1 text-14 font-bold">
              Phase {currentPhaseCode} · {currentPhaseTitle}
            </h4>
            <p className="mt-1 font-mono text-12" data-testid="brain-progress-step-count">
              {isEn
                ? `Accepted Steps: ${acceptedStepsCount} / ${totalStepsCount}`
                : `已独立复核通过步骤：${acceptedStepsCount} / ${totalStepsCount}`}
            </p>
            <div style={{ backgroundColor: BRAIN_THEME.trackDark }} className="mt-2 h-2 w-full overflow-hidden rounded-full">
              <div
                style={{
                  width: `${totalStepsCount > 0 ? Math.round((acceptedStepsCount / totalStepsCount) * 100) : 0}%`,
                  backgroundColor: BRAIN_THEME.cyan,
                }}
                className="h-full transition-all"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div
              style={{ backgroundColor: BRAIN_THEME.canvasNavy, borderColor: "rgba(255,122,144,0.3)" }}
              className="rounded-card border p-2.5"
            >
              <p style={{ color: BRAIN_THEME.textMuted }} className="text-10">
                {isEn ? "Blocking Objections" : "未解除阻塞异议"}
              </p>
              <strong style={{ color: openObjectionsCount > 0 ? BRAIN_THEME.danger : BRAIN_THEME.cyan }} className="text-16 font-bold">
                {openObjectionsCount}
              </strong>
            </div>

            <div
              style={{ backgroundColor: BRAIN_THEME.canvasNavy, borderColor: "rgba(255,229,141,0.3)" }}
              className="rounded-card border p-2.5"
            >
              <p style={{ color: BRAIN_THEME.textMuted }} className="text-10">
                {isEn ? "Stale needs_review" : "撤回待重审项"}
              </p>
              <strong style={{ color: needsReviewCount > 0 ? BRAIN_THEME.amber : BRAIN_THEME.cyan }} className="text-16 font-bold">
                {needsReviewCount}
              </strong>
            </div>
          </div>

          {needsReviewCount > 0 && (
            <div
              style={{ backgroundColor: "rgba(255, 229, 141, 0.14)", color: "#FFE58D" }}
              className="flex items-center gap-1.5 rounded-card p-2.5 text-11"
            >
              <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
              <span>
                {isEn
                  ? `${needsReviewCount} item(s) flagged needs_review due to upstream evidence revocation.`
                  : `${needsReviewCount} 项产物或步骤因上游引用证据撤回已标记为 needs_review。`}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5 pt-1">
            <button
              type="button"
              data-testid="brain-progress-jump-path"
              onClick={() => onJumpToView("consulting_path")}
              style={{ backgroundColor: "#090D1B", color: "#E2E8F0", borderColor: "rgba(148,163,184,0.24)" }}
              className="flex items-center justify-between rounded-control border px-3 py-2 text-11 font-medium transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Layers aria-hidden className="h-3.5 w-3.5" />
                {isEn ? "Open 30-Step Consulting Path" : "进入 30 步咨询路径与角色挑战"}
              </span>
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="brain-progress-jump-deliverables"
              onClick={() => onJumpToView("deliverables")}
              style={{ backgroundColor: "#090D1B", color: "#E2E8F0", borderColor: "rgba(148,163,184,0.24)" }}
              className="flex items-center justify-between rounded-control border px-3 py-2 text-11 font-medium transition-colors"
            >
              <span>{isEn ? "Open Deliverables & Evidence Picker" : "进入成果证据库与防自审签核"}</span>
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="brain-progress-jump-decisions"
              onClick={() => onJumpToView("decisions")}
              style={{ backgroundColor: "#090D1B", color: "#E2E8F0", borderColor: "rgba(148,163,184,0.24)" }}
              className="flex items-center justify-between rounded-control border px-3 py-2 text-11 font-medium transition-colors"
            >
              <span>{isEn ? "Open Controlled Release & Blind Takeover" : "进入双签放行与 09.2 纯人工盲演"}</span>
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
