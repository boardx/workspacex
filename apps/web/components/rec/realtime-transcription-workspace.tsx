"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { ArrowDown, ArrowLeft, BrainCircuit, Check, ChevronDown, ChevronUp, Copy, Download, FileText, ListOrdered, Mic, PanelRightClose, PanelRightOpen, Pencil, Search, Square, Star, X } from "lucide-react";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";
import { personalRealtimeTranscription as C } from "@repo/contracts";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WorkflowActionButton, WorkflowActionBar } from "@/components/research-studio/research-workflow-actions";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { LocalMicrophoneCheck } from "./local-microphone-check";
import { LocalModelManagerButton } from "@/components/shell/local-model-manager-button";
import { TermCorrectionDialog } from "./term-correction-dialog";
import { TranscriptSynthesisStudio, type CanvasTemplateKey, type SummaryTemplateKey, type SynthesisSkillOption } from "./transcript-synthesis-studio";
import { MicDevicePicker } from "@/components/chat/chat-composer-pickers";
import type { AudioInputDevice } from "@/lib/live-recording";
import type { PersonalTermCorrection, RealtimeAsrStreamState } from "@/lib/realtime-asr.types";
import { formatRecordingElapsed, type RealtimeAsrFlowState } from "@/lib/realtime-asr-flow";
import { synthesizePersonalTranscription } from "@/lib/live-personal-transcriptions";
import {
  buildTimelineSegmentsFromFinalized,
  formatTranscriptTimestamp,
  synthesizeLocalTranscriptFallback,
  type PersonalTranscriptionSegment,
  type PersonalTranscriptionSynthesisOutput,
  type TranscriptSkillDeliverable,
} from "@/lib/transcript-local-synthesis";
import {
  materializeTranscriptToWhiteboard,
  readLinkedTranscriptBoards,
  type LinkedTranscriptBoard,
} from "@/lib/transcript-whiteboard-bridge";
import {
  launchTranscriptChatWithSkill,
  loadRealSynthesisSkillEntries,
  rankSkillEntriesForTranscript,
} from "@/lib/transcript-skill-runner";
import {
  computeTranscriptStats,
  formatPersonalTranscriptMarkdown,
  searchTranscriptMatches,
  transcriptMatchOffsets,
  triggerTextDownload,
} from "@/lib/transcript-workspace-tools";

function inferPresetTemplates(tags: readonly string[] | undefined): {
  readonly summary: SummaryTemplateKey;
  readonly canvas: CanvasTemplateKey;
} {
  const joined = (tags ?? []).join(" ").toLowerCase();
  if (joined.includes("访谈") || joined.includes("interview") || joined.includes("调研")) {
    return { summary: "interview_insights", canvas: "customer_journey" };
  }
  if (joined.includes("共创") || joined.includes("workshop") || joined.includes("脑暴")) {
    return { summary: "workshop_synthesis", canvas: "affinity_diagram" };
  }
  if (joined.includes("会议") || joined.includes("meeting")) {
    return { summary: "executive_brief", canvas: "action_board" };
  }
  return { summary: "executive_brief", canvas: "mind_map" };
}

type PersonalTranscriptionDetail = z.infer<typeof C.PersonalTranscriptionDetail>;

export function RealtimeTranscriptionWorkspace(props: React.ComponentProps<typeof TranscriptionSession>) {
  return <TranscriptionSession key={props.session.sessionId} {...props} />;
}

function TranscriptionSession({
  session,
  sessionToken,
  orgId,
  userId,
  projectId,
  liveSegments = [],
  onNavigate,
  onBack,
  streamState = "idle",
  interimSegment = "",
  flowState = "normal",
  errorMessage,
  errorIdentity,
  reconnectableError = false,
  reconnecting = false,
  connectionNotice,
  projectLinkFailed = false,
  cloudNote = false,
  onRetrySave,
  localOnly = false,
  signInRequired = false,
  onStart,
  onStop,
  onSaveContent,
  correction,
  onCorrectionChange,
  onRename,
  onReconnect,
  inputLevel = 0,
  devices = [],
  selectedDeviceId = null,
  onSelectDevice = () => undefined,
}: {
  session: PersonalTranscriptionDetail;
  sessionToken?: string | null;
  orgId?: string | null;
  userId?: string | null;
  projectId?: string | null;
  liveSegments?: readonly PersonalTranscriptionSegment[];
  onNavigate?: (href: string) => void;
  onBack: () => void;
  streamState?: RealtimeAsrStreamState;
  interimSegment?: string;
  flowState?: RealtimeAsrFlowState;
  errorMessage?: string | null;
  errorIdentity?: string | null;
  reconnectableError?: boolean;
  reconnecting?: boolean;
  connectionNotice?: string | null;
  projectLinkFailed?: boolean;
  cloudNote?: boolean;
  onRetrySave?: () => void;
  localOnly?: boolean;
  signInRequired?: boolean;
  onStart: () => void;
  onStop: () => void;
  onSaveContent?: (content: string) => Promise<void>;
  correction?: PersonalTermCorrection;
  onCorrectionChange?: (rule?: PersonalTermCorrection) => void;
  onRename?: (name: string) => Promise<void>;
  onReconnect?: () => void;
  inputLevel?: number;
  devices?: readonly AudioInputDevice[];
  selectedDeviceId?: string | null;
  onSelectDevice?: (deviceId: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const presetTemplates = React.useMemo(() => inferPresetTemplates(session.tags), [session.tags]);
  const [copilotOpen, setCopilotOpen] = React.useState(true);
  const [readingView, setReadingView] = React.useState<"plain" | "timeline">("plain");
  const [highlightedSegmentId, setHighlightedSegmentId] = React.useState<string | null>(null);
  const [summaryTemplate, setSummaryTemplate] = React.useState<SummaryTemplateKey>(presetTemplates.summary);
  const [canvasTemplate, setCanvasTemplate] = React.useState<CanvasTemplateKey>(presetTemplates.canvas);
  const [autoPulseEnabled, setAutoPulseEnabled] = React.useState(true);
  const [remoteSynthesis, setRemoteSynthesis] = React.useState<PersonalTranscriptionSynthesisOutput | null>(null);
  const [synthesizing, setSynthesizing] = React.useState(false);
  const [orgSkills, setOrgSkills] = React.useState<SynthesisSkillOption[]>([]);
  const [skillsLoading, setSkillsLoading] = React.useState(false);
  const [skillDeliverable, setSkillDeliverable] = React.useState<TranscriptSkillDeliverable | null>(null);
  const [runningSkillId, setRunningSkillId] = React.useState<string | null>(null);
  const [openingChatSkillId, setOpeningChatSkillId] = React.useState<string | null>(null);
  const [creatingCanvas, setCreatingCanvas] = React.useState(false);
  const [askingQuestion, setAskingQuestion] = React.useState(false);
  const [timelineSpeakerFilter, setTimelineSpeakerFilter] = React.useState<string>("all");
  const [timelineFocusOnly, setTimelineFocusOnly] = React.useState<"all" | "starred" | "insights">("all");
  const [starredSegmentIds, setStarredSegmentIds] = React.useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(`wsx.rec.starred.${session.sessionId}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const [linkedBoards, setLinkedBoards] = React.useState<readonly LinkedTranscriptBoard[]>(() =>
    readLinkedTranscriptBoards(session.sessionId),
  );
  const lastPulseAtRef = React.useRef(0);
  const lastPulsedSegmentCountRef = React.useRef(0);

  React.useEffect(() => {
    setLinkedBoards(readLinkedTranscriptBoards(session.sessionId));
    setSkillDeliverable(null);
    setRemoteSynthesis(null);
    setHighlightedSegmentId(null);
    setTimelineSpeakerFilter("all");
    setTimelineFocusOnly("all");
    try {
      const raw = window.localStorage.getItem(`wsx.rec.starred.${session.sessionId}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setStarredSegmentIds(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []);
    } catch {
      setStarredSegmentIds([]);
    }
    lastPulseAtRef.current = 0;
    lastPulsedSegmentCountRef.current = 0;
  }, [session.sessionId]);

  function toggleStarSegment(segmentId: string) {
    setStarredSegmentIds((prev) => {
      const next = prev.includes(segmentId)
        ? prev.filter((id) => id !== segmentId)
        : [...prev, segmentId];
      try {
        window.localStorage.setItem(`wsx.rec.starred.${session.sessionId}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }

  React.useEffect(() => {
    setRemoteSynthesis(null);
    setSkillDeliverable(null);
  }, [session.content]);

  const timelineSegments = React.useMemo(
    () =>
      buildTimelineSegmentsFromFinalized({
        finalizedText: session.content,
        durationMs: session.durationMs,
        liveSegments,
      }),
    [session.content, session.durationMs, liveSegments],
  );

  const localSynthesis = React.useMemo(
    () =>
      synthesizeLocalTranscriptFallback({
        sessionId: session.sessionId,
        title: session.name,
        finalizedText: session.content,
        durationMs: session.durationMs,
        isLiveSnapshot: streamState === "recording" || streamState === "stopping",
        input: {
          mode: streamState === "recording" ? "live_pulse" : "full_summary",
          templateId: summaryTemplate,
          canvasTemplateId: canvasTemplate,
          locale: locale === "zh-CN" ? "zh-CN" : "en-US",
          liveSegments: liveSegments.length > 0 ? [...liveSegments] : undefined,
        },
      }),
    [session.sessionId, session.name, session.content, session.durationMs, streamState, summaryTemplate, canvasTemplate, locale, liveSegments],
  );

  const effectiveSynthesis = remoteSynthesis ?? localSynthesis;

  const requestRemoteSynthesis = React.useCallback(
    async (mode: "live_pulse" | "full_summary") => {
      if (!sessionToken || localOnly || (!session.content.trim() && liveSegments.length === 0)) return;
      setSynthesizing(true);
      try {
        const res = await synthesizePersonalTranscription(
          session.sessionId,
          {
            mode,
            templateId: summaryTemplate,
            canvasTemplateId: canvasTemplate,
            locale: locale === "zh-CN" ? "zh-CN" : "en-US",
            ...(liveSegments.length > 0 ? { liveSegments: [...liveSegments] } : {}),
          },
          sessionToken,
        );
        setRemoteSynthesis(res);
      } catch {
        // Silently preserve deterministic synthesis when offline or unconfigured
      } finally {
        setSynthesizing(false);
      }
    },
    [sessionToken, localOnly, session.sessionId, session.content, summaryTemplate, canvasTemplate, locale, liveSegments],
  );

  // Automatic real-time rolling pulse: triggers every >= 3 new finalized segments with >= 20s cooldown
  React.useEffect(() => {
    if (streamState !== "recording" || !autoPulseEnabled || !sessionToken || localOnly) return;
    const count = timelineSegments.length;
    if (count === 0 || count - lastPulsedSegmentCountRef.current < 3) return;
    const now = Date.now();
    const elapsed = now - lastPulseAtRef.current;
    const fire = () => {
      lastPulseAtRef.current = Date.now();
      lastPulsedSegmentCountRef.current = count;
      void requestRemoteSynthesis("live_pulse");
    };
    if (elapsed >= 20_000) {
      fire();
      return;
    }
    const timer = window.setTimeout(fire, 20_000 - elapsed);
    return () => window.clearTimeout(timer);
  }, [streamState, autoPulseEnabled, sessionToken, localOnly, timelineSegments.length, requestRemoteSynthesis]);

  // Post-session synthesis refresh once finalized content is available in idle mode
  React.useEffect(() => {
    if (streamState !== "idle" || !sessionToken || localOnly || !session.content.trim()) return;
    const timer = window.setTimeout(() => {
      void requestRemoteSynthesis("full_summary");
    }, 120);
    return () => window.clearTimeout(timer);
  }, [streamState, sessionToken, localOnly, session.content, summaryTemplate, canvasTemplate, requestRemoteSynthesis]);

  // Load real organization-enabled WorkspaceX Skills
  React.useEffect(() => {
    if (!sessionToken || localOnly || !orgId || orgId === "guest-local-org") {
      setOrgSkills([]);
      return;
    }
    let active = true;
    setSkillsLoading(true);
    void loadRealSynthesisSkillEntries(orgId, locale)
      .then((entries) => {
        if (!active) return;
        setOrgSkills(
          entries.map((e) => ({
            skillId: e.skillId,
            stableCode: e.stableCode,
            name: e.name,
            description: e.description,
            orgId: e.orgId,
            tags: e.tags,
            enabled: e.enabled,
            mountableInChat: e.mountableInChat,
            category: e.category,
            archetype: e.archetype,
          })),
        );
      })
      .catch(() => {
        if (active) setOrgSkills([]);
      })
      .finally(() => {
        if (active) setSkillsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken, localOnly, orgId, locale]);

  const rankedSkills = React.useMemo(
    () => rankSkillEntriesForTranscript(orgSkills, session.content, session.tags ?? [], locale),
    [orgSkills, session.content, session.tags, locale],
  );

  function navigateTo(href: string) {
    if (onNavigate) {
      onNavigate(href);
      return;
    }
    if (typeof window !== "undefined") {
      window.location.assign(href);
    }
  }

  function handleJumpToTimestamp(timestampMs: number) {
    if (timelineSegments.length === 0) return;
    setSearchQuery("");
    setReadingView("timeline");
    let best = timelineSegments[0]!;
    let minDiff = Math.abs(best.startMs - timestampMs);
    for (const seg of timelineSegments) {
      const diff = Math.abs(seg.startMs - timestampMs);
      if (diff < minDiff) {
        best = seg;
        minDiff = diff;
      }
    }
    setHighlightedSegmentId(best.segmentId);
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-segment-id="${best.segmentId}"]`);
      el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }, 40);
  }

  async function handleAskQuestion(question: string) {
    const q = question.trim();
    if (!q || !sessionToken || localOnly) return;
    setAskingQuestion(true);
    try {
      const res = await synthesizePersonalTranscription(
        session.sessionId,
        {
          mode: streamState === "recording" ? "live_pulse" : "full_summary",
          templateId: summaryTemplate,
          canvasTemplateId: canvasTemplate,
          question: q,
          locale: locale === "zh-CN" ? "zh-CN" : "en-US",
          ...(liveSegments.length > 0 ? { liveSegments: [...liveSegments] } : {}),
        },
        sessionToken,
      );
      setRemoteSynthesis(res);
    } catch {
      // Studio automatically computes offline grounded answer when remote unavailable
    } finally {
      setAskingQuestion(false);
    }
  }

  async function handleRunSkillInline(skillId: string, options: { redactPii: boolean }) {
    const chosen = rankedSkills.find((s) => s.skillId === skillId);
    setRunningSkillId(skillId);
    try {
      if (sessionToken && !localOnly) {
        const res = await synthesizePersonalTranscription(
          session.sessionId,
          {
            mode: "skill_brief",
            templateId: summaryTemplate,
            canvasTemplateId: canvasTemplate,
            skillId,
            skillName: chosen?.name ?? skillId,
            skillInstructions: chosen?.description,
            redactPii: options.redactPii,
            locale: locale === "zh-CN" ? "zh-CN" : "en-US",
            ...(liveSegments.length > 0 ? { liveSegments: [...liveSegments] } : {}),
          },
          sessionToken,
        );
        if (res.skillDeliverable) {
          setSkillDeliverable(res.skillDeliverable);
          return;
        }
      }
      const localRes = synthesizeLocalTranscriptFallback({
        sessionId: session.sessionId,
        title: session.name,
        finalizedText: session.content,
        durationMs: session.durationMs,
        input: {
          mode: "skill_brief",
          templateId: summaryTemplate,
          canvasTemplateId: canvasTemplate,
          skillId,
          skillName: chosen?.name ?? skillId,
          redactPii: options.redactPii,
          locale: locale === "zh-CN" ? "zh-CN" : "en-US",
          liveSegments: liveSegments.length > 0 ? [...liveSegments] : undefined,
        },
      });
      setSkillDeliverable(localRes.skillDeliverable);
    } catch {
      const fallbackRes = synthesizeLocalTranscriptFallback({
        sessionId: session.sessionId,
        title: session.name,
        finalizedText: session.content,
        durationMs: session.durationMs,
        input: {
          mode: "skill_brief",
          skillId,
          skillName: chosen?.name ?? skillId,
          redactPii: options.redactPii,
          locale: locale === "zh-CN" ? "zh-CN" : "en-US",
        },
      });
      setSkillDeliverable(fallbackRes.skillDeliverable);
    } finally {
      setRunningSkillId(null);
    }
  }

  async function handleOpenSkillInChat(skillId: string, options: { redactPii: boolean }) {
    const chosen = rankedSkills.find((s) => s.skillId === skillId);
    setOpeningChatSkillId(skillId);
    try {
      const launched = await launchTranscriptChatWithSkill({
        skillId,
        skillName: chosen?.name ?? skillId,
        title: session.name,
        finalizedText: session.content,
        synthesis: effectiveSynthesis,
        redactPii: options.redactPii,
        locale,
        orgId,
        userId,
        projectId,
      });
      navigateTo(launched.chatHref);
    } finally {
      setOpeningChatSkillId(null);
    }
  }

  async function handleCreateWhiteboard(selectedTemplate: CanvasTemplateKey, fabricMarkdown?: string) {
    const canvasSource =
      effectiveSynthesis.canvas.templateId === selectedTemplate
        ? effectiveSynthesis.canvas
        : synthesizeLocalTranscriptFallback({
            sessionId: session.sessionId,
            title: session.name,
            finalizedText: session.content,
            durationMs: session.durationMs,
            input: {
              canvasTemplateId: selectedTemplate,
              templateId: summaryTemplate,
              locale: locale === "zh-CN" ? "zh-CN" : "en-US",
              liveSegments: liveSegments.length > 0 ? [...liveSegments] : undefined,
            },
          }).canvas;
    setCreatingCanvas(true);
    try {
      const board = await materializeTranscriptToWhiteboard({
        sessionId: session.sessionId,
        canvas: canvasSource,
        fabricMarkdown,
        orgId: localOnly ? null : orgId,
        userId: localOnly ? null : userId,
        projectId,
        forceGuest: Boolean(localOnly),
      });
      setLinkedBoards(readLinkedTranscriptBoards(session.sessionId));
      navigateTo(board.url);
    } finally {
      setCreatingCanvas(false);
    }
  }
  const [distillingBrain, setDistillingBrain] = React.useState(false);
  const [brainResult, setBrainResult] = React.useState<number | "error" | "unavailable" | null>(null);
  const brainRevision = React.useRef(0);
  React.useEffect(() => {
    brainRevision.current++;
    setBrainResult(null);
  }, [session.name, session.content, sessionToken]);

  async function saveToBrain() {
    const revision = brainRevision.current;
    setDistillingBrain(true);
    setBrainResult(null);
    try {
      const result = await distillModuleInsightsToBrain({
        sourceKind: "transcript", sourceRef: session.sessionId, sourceTitle: session.name,
        text: session.content, sessionToken,
      });
      if (revision === brainRevision.current) setBrainResult(result.ok ? result.claimsWritten : result.unavailable ? "unavailable" : "error");
    } catch {
      if (revision === brainRevision.current) setBrainResult("error");
    } finally {
      setDistillingBrain(false);
    }
  }
  const recording = reconnecting || streamState === "recording" || streamState === "stopping" || session.status === "recording";
  const busy = streamState === "connecting" || streamState === "stopping";
  const [checkingMic, setCheckingMic] = React.useState(false);
  const micCheckOpener = React.useRef<HTMLButtonElement>(null);
  const restoreMicFocus = React.useRef(false);
  React.useEffect(() => {
    if (!checkingMic && restoreMicFocus.current) {
      restoreMicFocus.current = false;
      micCheckOpener.current?.focus();
    }
  }, [checkingMic]);
  React.useEffect(() => { if (recording || busy) setCheckingMic(false); }, [recording, busy]);
  const selectedDevice = devices.find((device) => device.deviceId === selectedDeviceId);
  const inputDeviceName = selectedDeviceId === null
    ? devices.find((device) => device.deviceId === "default")?.label || t("rec.micCheck.defaultUnknown")
    : selectedDevice ? selectedDevice.label || t("audioInput.anonymous", { count: devices.indexOf(selectedDevice) + 1 }) : t("rec.micCheck.unknown");
  const [renaming, setRenaming] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState(session.name);
  const [nameError, setNameError] = React.useState<MessageKey | null>(null);
  const [savingName, setSavingName] = React.useState(false);
  const renameInput = React.useRef<HTMLInputElement>(null);
  const renameErrorId = React.useId();
  const renamePending = React.useRef(false);
  const titleButtonRef = React.useRef<HTMLButtonElement>(null);
  const restoreTitleFocus = React.useRef(false);
  React.useEffect(() => {
    if (renaming || !restoreTitleFocus.current) return;
    restoreTitleFocus.current = false;
    const button = titleButtonRef.current;
    if (button?.isConnected && !button.disabled) button.focus();
  }, [renaming]);
  React.useEffect(() => { if (renaming) renameInput.current?.select(); }, [renaming]);
  const beginRename = () => {
    if (!onRename || renamePending.current || recording || busy || editing) return;
    restoreTitleFocus.current = true;
    setNameDraft(session.name); setNameError(null); setRenaming(true);
  };
  async function saveName() {
    const name = nameDraft.trim();
    if (!onRename || renamePending.current || recording || busy) return;
    if (!C.operations.updatePersonalTranscriptionMetadata.in.shape.name.safeParse(name).success) {
      setNameError("rec.workspace.invalidName"); renameInput.current?.focus(); return;
    }
    if (name === session.name) { setRenaming(false); return; }
    renamePending.current = true; setSavingName(true); setNameError(null);
    try { await onRename(name); setRenaming(false); }
    catch { setNameError("rec.workspace.nameFailed"); }
    finally { renamePending.current = false; setSavingName(false); }
  }
  const [editing, setEditing] = React.useState(false);
  const editButtonRef = React.useRef<HTMLButtonElement>(null);
  const editorRef = React.useRef<HTMLTextAreaElement>(null);
  const editOffset = React.useRef<number>();
  const restoreEditFocus = React.useRef(false);
  const editSessionRef = React.useRef(session.sessionId);
  React.useEffect(() => {
    if (editing || !restoreEditFocus.current) return;
    if (editSessionRef.current !== session.sessionId) {
      restoreEditFocus.current = false;
      return;
    }
    const button = editButtonRef.current;
    if (!button?.isConnected) return;
    if (button.disabled) {
      // User navigation takes priority over a delayed restoration after recording.
      const cancelRestore = () => { restoreEditFocus.current = false; };
      document.addEventListener("focusin", cancelRestore);
      return () => document.removeEventListener("focusin", cancelRestore);
    }
    restoreEditFocus.current = false;
    if (document.activeElement === document.body || document.activeElement === button) button.focus();
  }, [editing, recording, busy, onSaveContent, session.sessionId]);
  const [draft, setDraft] = React.useState(session.content);
  const [pendingTerm, setPendingTerm] = React.useState<PersonalTermCorrection>();
  const [beforeCorrection, setBeforeCorrection] = React.useState<{ text: string; rule?: PersonalTermCorrection }>();
  const visibleTerm = editing ? pendingTerm : correction;
  const captureReturnBlocked = streamState === "recording" || streamState === "stopping";
  const editOriginal = React.useRef(session.content);
  const changedDuringEdit = editing && editOriginal.current !== session.content && draft !== session.content;
  const dirtyDraft = !!onRetrySave || (editing && draft !== session.content) || (renaming && nameDraft !== session.name);
  React.useEffect(() => {
    if (!dirtyDraft && !captureReturnBlocked) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirtyDraft, captureReturnBlocked]);
  const [saving, setSaving] = React.useState(false);
  const savePending = React.useRef(false);
  const [downloadFailed, setDownloadFailed] = React.useState(false);
  const [saveError, setSaveError] = React.useState<MessageKey | null>(null);
  const [copiedText, setCopiedText] = React.useState<string | null>(null);
  const [copyError, setCopyError] = React.useState<MessageKey | null>(null);
  const [copying, setCopying] = React.useState(false);
  const returnBlocked = captureReturnBlocked || editing || renaming;
  const returnHint = captureReturnBlocked ? t("rec.workspace.stopBeforeBack")
    : saving ? t("rec.workspace.savingBeforeBack") : t("rec.workspace.editBeforeBack");
  const reconnectOpener = React.useRef<HTMLElement | null>(null);
  const [errorDialogDismissed, setErrorDialogDismissed] = React.useState(false);
  React.useEffect(() => { if (!editing) setDraft(session.content); }, [editing, session.content]);
  const errorDialogIdentity = errorIdentity ?? errorMessage;
  React.useEffect(() => { if (errorDialogIdentity) setErrorDialogDismissed(false); }, [errorDialogIdentity]);
  const canStop = recording || streamState === "connecting";
  const activeInterim = streamState === "error" ? "" : interimSegment;
  const visibleContent = [session.content, activeInterim].filter(Boolean).join(session.content && activeInterim ? " " : "");
  const copyText = editing ? draft : session.content;
  const copied = copiedText === copyText;
  React.useEffect(() => {
    if (copiedText === null) return;
    const timer = window.setTimeout(() => setCopiedText(null), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedText]);
  const followingRef = React.useRef(true);
  const [scrolledAway, setScrolledAway] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [matchIndex, setMatchIndex] = React.useState(0);
  const searchCountId = React.useId();
  const activeMark = React.useRef<HTMLElement>(null);
  const [elapsedMs, setElapsedMs] = React.useState(0);
  const elapsedRef = React.useRef(0);
  React.useEffect(() => {
    if (streamState !== "recording") {
      if (streamState === "idle") {
        elapsedRef.current = 0;
        setElapsedMs(0);
      }
      return;
    }
    const startedAt = Date.now() - elapsedRef.current;
    const timer = window.setInterval(() => {
      const next = Date.now() - startedAt;
      elapsedRef.current = next;
      setElapsedMs(next);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [streamState]);
  const transcriptStats = React.useMemo(() => computeTranscriptStats(copyText), [copyText]);
  const matches = React.useMemo(() => transcriptMatchOffsets(session.content, searchQuery), [session.content, searchQuery]);
  const activeIndex = Math.max(0, Math.min(matchIndex, matches.length - 1));
  const searchResult = React.useMemo(
    () => searchTranscriptMatches(session.content, searchQuery, activeIndex, matches),
    [session.content, searchQuery, activeIndex, matches],
  );
  function moveMatch(step: number) {
    if (matches.length) setMatchIndex((activeIndex + step + matches.length) % matches.length);
  }
  function changeSearch(value: string) {
    setSearchQuery(value);
    setMatchIndex(0);
  }
  React.useEffect(() => { followingRef.current = true; setScrolledAway(false); }, [session.sessionId]);
  const transcriptScrollRef = React.useRef<HTMLDivElement>(null);
  const followTranscript = streamState === "recording" || streamState === "stopping";
  const browsingMatches = !editing && matches.length > 0;
  React.useEffect(() => {
    const body = transcriptScrollRef.current;
    if (followTranscript && !browsingMatches && followingRef.current && body) body.scrollTop = body.scrollHeight;
  }, [followTranscript, browsingMatches, visibleContent, session.sessionId]);
  React.useEffect(() => {
    const body = transcriptScrollRef.current;
    const mark = activeMark.current;
    if (!browsingMatches || !body || !mark) return;
    // Resizing the reading pane (e.g. when recording starts) can hide the hit.
    // Observe its viewport, not the growing text, so new words do not steal scroll.
    const reveal = () => {
      const hit = activeMark.current?.getBoundingClientRect();
      const viewport = body.getBoundingClientRect();
      if (hit && (hit.top < viewport.top || hit.bottom > viewport.bottom)) {
        body.scrollTop += hit.top - viewport.top - (body.clientHeight - hit.height) / 2;
      }
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(body);
    return () => observer.disconnect();
  }, [browsingMatches, activeIndex, searchQuery]);

  function beginEdit() {
    editSessionRef.current = session.sessionId;
    restoreEditFocus.current = true;
    editOffset.current = matches[activeIndex];
    editOriginal.current = session.content;
    setSaveError(null);
    setDraft(session.content);
    setEditing(true);
  }

  React.useEffect(() => {
    const editor = editorRef.current;
    const offset = editOffset.current;
    if (!editing || !editor || offset === undefined) return;
    // Textarea indices use LF even for a CRLF export. Keep the caret collapsed
    // so the first keystroke cannot silently replace the search result.
    const start = editOriginal.current.slice(0, offset).replace(/\r\n?/g, "\n").length;
    editor.setSelectionRange(start, start);
    if (editor.scrollHeight <= editor.clientHeight) return;
    // Measure the wrapped lines up to the caret using the editor's typography.
    const probe = editor.cloneNode(false) as HTMLTextAreaElement;
    probe.removeAttribute("data-testid");
    probe.removeAttribute("autofocus");
    probe.value = editor.value.slice(0, start + 1);
    Object.assign(probe.style, { position: "absolute", visibility: "hidden", width: editor.offsetWidth + "px", height: "0", minHeight: "0" });
    editor.after(probe);
    editor.scrollTop = probe.scrollHeight - editor.clientHeight / 2;
    probe.remove();
  }, [editing]);

  function exportTranscript(format: "md" | "txt") {
    if (!copyText) return;
    const safeName = (session.name || "transcript").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80);
    setDownloadFailed(false);
    try {
      if (format === "md") {
        triggerTextDownload(
          `${safeName}.md`,
          formatPersonalTranscriptMarkdown(session.name, copyText, session.updatedAt),
          "text/markdown;charset=utf-8",
        );
      } else {
        triggerTextDownload(`${safeName}.txt`, copyText, "text/plain;charset=utf-8");
      }
    } catch {
      setDownloadFailed(true);
    }
  }

  async function copyContent() {
    if (copying) return;
    setCopying(true);
    setCopiedText(null);
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(copyText);
      setCopiedText(copyText);
    } catch {
      setCopyError("rec.workspace.copyFailed");
    } finally {
      setCopying(false);
    }
  }

  const readingHint = localOnly ? t(signInRequired ? "rec.workspace.guestHint" : "rec.workspace.localHint")
    : editing ? t("rec.workspace.editHint")
    : recording || busy ? t("rec.workspace.recordingHint")
    : (errorMessage || onRetrySave) && visibleContent ? t("rec.workspace.unconfirmed")
    : visibleContent ? t("rec.workspace.savedHint") : t("rec.workspace.emptyHint");

  const saveBlocked = saving || changedDuringEdit || recording || busy;
  function finishEditing() {
    setPendingTerm(undefined);
    setBeforeCorrection(undefined);
    setSaveError(null);
    setEditing(false);
  }
  async function saveContent() {
    if (!onSaveContent || saveBlocked || savePending.current) return;
    if (draft === session.content) { finishEditing(); return; }
    savePending.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveContent(draft);
      if (pendingTerm) onCorrectionChange?.(pendingTerm);
      finishEditing();
    } catch {
      setSaveError("rec.workspace.saveFailed");
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  }

  return (
    <section data-testid="rec-live-workspace" className="flex h-full flex-col overflow-y-auto bg-background p-3 sm:p-4 md:px-6">
      <div className="mx-auto flex min-h-0 w-full max-w-screen-xl flex-1 flex-col gap-2 sm:gap-4">
        <header className="flex shrink-0 flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-3 md:flex-1">
            <Button data-testid="rec-live-back" type="button" variant="ghost" size="icon" title={t("rec.workspace.back")} aria-label={t("rec.workspace.back")} disabled={returnBlocked} aria-describedby={returnBlocked ? "rec-return-hint" : undefined} onClick={onBack}>
              <ArrowLeft aria-hidden className="h-4 w-4" />
            </Button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {renaming ? <div className="flex w-full min-w-0 flex-wrap items-center gap-1">
                  <Input ref={renameInput} aria-invalid={nameError === "rec.workspace.invalidName" || undefined} aria-describedby={nameError ? renameErrorId : undefined} aria-label={t("rec.workspace.name")} autoFocus maxLength={C.operations.updatePersonalTranscriptionMetadata.in.shape.name.maxLength ?? undefined} readOnly={savingName}
                    value={nameDraft} onChange={(event) => { setNameDraft(event.target.value); setNameError(null); }}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                      if (event.key === "Enter") { event.preventDefault(); void saveName(); }
                      if (event.key === "Escape" && !savingName) { setRenaming(false); setNameError(null); }
                    }} className="min-w-0 flex-1 text-16 sm:text-20" />
                  <Button size="icon" className="size-10 sm:size-8" variant="ghost" aria-label={t("rec.workspace.saveName")} disabled={savingName} onClick={() => void saveName()}><Check aria-hidden className="h-4 w-4" /></Button>
                  <Button size="icon" className="size-10 sm:size-8" variant="ghost" aria-label={t("rec.workspace.cancelName")} disabled={savingName} onClick={() => { setRenaming(false); setNameError(null); }}><X aria-hidden className="h-4 w-4" /></Button>
                  {nameError && <p id={renameErrorId} role="alert" className="w-full text-12 text-destructive">{t(nameError)}</p>}
                </div> : <h1 aria-label={session.name} data-testid="rec-live-title" onDoubleClick={beginRename} className="min-w-0 truncate text-24 font-semibold tracking-tight md:text-30">
                  {onRename ? <button ref={titleButtonRef} type="button" aria-label={t("rec.workspace.rename")} disabled={recording || busy || editing}
                    title={`${session.name} · ${t(recording || busy ? "rec.workspace.stopBeforeRename" : "rec.workspace.rename")}`}
                    className="group flex max-w-full items-center gap-2 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={beginRename}>
                    <span className="truncate">{session.name}</span>
                    {!recording && !busy && !editing && <Pencil aria-hidden className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />}
                  </button> : session.name}
                </h1>}
              </div>
            </div>
          </div>
          <div className={`${editing && !canStop && !checkingMic ? "hidden sm:flex" : "flex"} w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 md:w-auto md:max-w-[65%] md:justify-end`}>
            <MicDevicePicker devices={devices} selectedDeviceId={selectedDeviceId}
              disabled={recording || busy} onSelect={onSelectDevice} testIdPrefix="rec" side="down" />
            <Button ref={micCheckOpener} type="button" size="sm" variant="outline" disabled={recording || busy || checkingMic} onClick={() => setCheckingMic(true)}>{t("rec.micCheck.open")}</Button>
            {!editing && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="rec-copilot-toggle"
                onClick={() => setCopilotOpen((prev) => !prev)}
              >
                {copilotOpen ? (
                  <PanelRightClose aria-hidden className="size-4" />
                ) : (
                  <PanelRightOpen aria-hidden className="size-4" />
                )}
                {t(copilotOpen ? "rec.copilot.toggleHide" : "rec.copilot.toggleShow")}
              </Button>
            )}
            <div className={streamState === "recording" || streamState === "stopping" ? "inline-flex items-center gap-2" : "hidden"}>
              <div className={streamState === "recording" ? "flex items-end gap-0.5" : "hidden"} role="meter" aria-label={t("rec.workspace.level")}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(inputLevel * 100)}
                data-testid="rec-live-input-level">
                {([
                  { threshold: 0.15, height: "h-2" },
                  { threshold: 0.35, height: "h-3" },
                  { threshold: 0.6, height: "h-4" },
                  { threshold: 0.85, height: "h-5" },
                ] as const).map(({ threshold, height }) => (
                  <span key={threshold} aria-hidden data-level-threshold={threshold}
                    className={`w-1 rounded-full transition-colors ${height} ${inputLevel >= threshold ? "bg-success" : "bg-muted"}`} />
                ))}
              </div>
              {(streamState === "recording" || streamState === "stopping") && (
                <span
                  data-testid="rec-live-elapsed"
                  role="timer" aria-label={`${t("studioSuite.rec.recordingDuration")} ${formatRecordingElapsed(elapsedMs)}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-0.5 font-mono text-12 font-medium tabular-nums text-destructive"
                >
                  {streamState === "recording" && <span className="size-1.5 rounded-full bg-destructive motion-safe:animate-pulse" aria-hidden />}
                  {formatRecordingElapsed(elapsedMs)}
                </span>
              )}
            </div>
            {(reconnecting || streamState === "connecting" || (streamState === "recording" && flowState === "slow")) && <span role="status" className="text-12 text-muted-foreground">
              {reconnecting ? t("rec.workspace.reconnecting") : streamState === "connecting" ? t("rec.workspace.connecting") : t("rec.workspace.slow")}
            </span>}
            <WorkflowActionButton
              data-testid="rec-live-toggle"
              icon={streamState === "connecting" ? <X aria-hidden className="size-4" />
                : canStop ? <Square aria-hidden className="size-3.5 fill-current" />
                : !localOnly ? <Mic aria-hidden className="size-4" /> : undefined}
              aria-live="polite"
              className="h-10 w-full sm:ml-auto sm:h-9 sm:w-auto md:ml-1"
              type="button"
              variant={recording ? "destructive" : "primary"}
              disabled={streamState === "stopping" || renaming || checkingMic || ((editing || localOnly) && !canStop)}
              aria-describedby={checkingMic && !localOnly ? "rec-check-hint" : localOnly && !canStop ? "rec-local-hint" : editing && !canStop ? "rec-edit-capture-hint" : undefined}
              loading={streamState === "stopping"}
              onClick={canStop ? onStop : onStart}
            >
              {localOnly && !canStop ? t("rec.workspace.localToggle") : reconnecting ? t("rec.workspace.stop") : streamState === "connecting" ? t("rec.workspace.cancelConnection") : streamState === "stopping" ? t("rec.workspace.stopping") : recording ? t("rec.workspace.stop") : session.content ? t("rec.workspace.resume") : t("rec.workspace.start")}
            </WorkflowActionButton>
            <p data-testid="rec-input-device-name" className="w-full break-words text-12 text-muted-foreground md:text-right">{t("rec.micCheck.device", { name: inputDeviceName })}</p>
          </div>
        </header>

        {checkingMic && !recording && !busy && <LocalMicrophoneCheck localOnly={localOnly} key={session.sessionId} deviceId={selectedDeviceId} onClose={() => { restoreMicFocus.current = true; setCheckingMic(false); }} />}

        {editing && !canStop && !localOnly && <p id="rec-edit-capture-hint" className="sr-only">{t("rec.workspace.editCaptureHint")}</p>}
        {returnBlocked && <p id="rec-return-hint" className={captureReturnBlocked || editing ? "sr-only" : "text-12 text-muted-foreground"}>{returnHint}</p>}
        {typeof brainResult === "string" && !editing && <p role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-13 text-destructive">
          {t(brainResult === "unavailable" ? "rec.workspace.brainUnavailable" : "rec.workspace.brainFailed")}
        </p>}
        {downloadFailed && <p role="alert" className="text-12 text-destructive">{t("rec.workspace.downloadFailed")}</p>}
        {copyError && <p role="alert" data-testid="rec-live-copy-error" className="rounded-md border border-destructive px-3 py-2 text-12 text-destructive">{t(copyError)}</p>}
        {(errorMessage || saveError) && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive px-3 py-2 text-12 text-destructive">
            <p role="alert" data-testid="rec-live-error">{errorMessage || (saveError ? t(saveError) : null)}</p>
            {errorIdentity === "rec.error.localAsrUnavailable" && <LocalModelManagerButton />}
          </div>
        )}
        {projectLinkFailed && <p role="alert" data-testid="rec-project-link-error" className="text-12 text-destructive">{t("rec.history.projectLinkFailed")}</p>}
        {cloudNote && <div className="flex flex-wrap items-center gap-2 text-12 text-muted-foreground">
          {t("rec.workspace.cloudNote")}
          {onRetrySave && !editing && <Button type="button" size="sm" variant="outline" onClick={onRetrySave}>{t("rec.workspace.retrySave")}</Button>}
        </div>}
        {connectionNotice && <p role="status" className="text-12 text-muted-foreground">{connectionNotice}</p>}

        <div className={`grid min-h-0 flex-1 grid-cols-1 gap-4 ${copilotOpen && !editing ? "lg:grid-cols-12" : ""}`}>
        <Card className={`flex min-w-0 flex-1 flex-col p-3 sm:p-4 ${editing ? "min-h-80" : "min-h-64"} ${copilotOpen && !editing ? "lg:col-span-7" : ""}`} data-testid="rec-live-transcript">
          <div className="shrink-0 border-b border-border pb-2 sm:pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-16 font-semibold">{t("rec.workspace.transcript")}</h2>
                  {editing && dirtyDraft && <span className="rounded-full bg-muted px-2 py-0.5 text-12">{t("rec.term.unsaved")}</span>}
                  {transcriptStats.wordCount > 0 && (
                    <span data-testid="rec-live-stats" className="text-12 text-muted-foreground tabular-nums">
                      {t("studioSuite.rec.liveStats", {
                        words: transcriptStats.wordCount.toLocaleString(locale),
                        chars: transcriptStats.characterCount.toLocaleString(locale),
                        minutes: transcriptStats.readingMinutes,
                      })}
                    </span>
                  )}
                  {!editing && timelineSegments.length > 0 && (
                    <div className="inline-flex items-center gap-1 rounded-md bg-muted/60 p-0.5">
                      <Button
                        type="button"
                        size="xs"
                        variant={readingView === "plain" ? "primary" : "ghost"}
                        data-testid="rec-view-plain"
                        onClick={() => setReadingView("plain")}
                      >
                        <FileText aria-hidden className="size-3" />
                        {t("rec.view.plain")}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant={readingView === "timeline" ? "primary" : "ghost"}
                        data-testid="rec-view-timeline"
                        onClick={() => setReadingView("timeline")}
                      >
                        <ListOrdered aria-hidden className="size-3" />
                        {t("rec.view.timeline")}
                      </Button>
                    </div>
                  )}
                </div>
                <p data-testid="rec-live-reading-hint" id={localOnly ? "rec-local-hint" : undefined} className="mt-1 text-12 text-muted-foreground">{readingHint}{activeInterim && <> {t("rec.workspace.confirmedOnly")}</>}</p>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <WorkflowActionButton data-testid="rec-live-copy" type="button" variant="outline"
                  icon={copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
                  disabled={!copyText} loading={copying} onClick={() => void copyContent()}>
                  {copied ? t("rec.workspace.copied") : t("rec.workspace.copy")}
                </WorkflowActionButton>
                {!editing && (copyText || recording || busy) && (
                  <>
                    <Button data-testid="rec-live-export-md" type="button" size="md" variant="outline"
                      title={t("rec.workspace.downloadMd")} aria-label={t("rec.workspace.downloadMd")}
                      disabled={!copyText} onClick={() => exportTranscript("md")}>
                      <Download aria-hidden className="size-4" />.md
                    </Button>
                    <Button data-testid="rec-live-export-txt" type="button" size="md" variant="outline"
                      title={t("rec.workspace.downloadTxt")} aria-label={t("rec.workspace.downloadTxt")}
                      disabled={!copyText} onClick={() => exportTranscript("txt")}>
                      <Download aria-hidden className="size-4" />.txt
                    </Button>
                    {!localOnly && copyText && <Button
                      data-testid="rec-live-distill-brain"
                      type="button"
                      size="md"
                      variant="outline"
                      disabled={!copyText.trim() || recording || busy || distillingBrain || brainResult === "unavailable"}
                      aria-busy={distillingBrain}
                      aria-live="polite"
                      onClick={() => void saveToBrain()}
                    >
                      <BrainCircuit aria-hidden className="size-4" />
                      {distillingBrain ? t("rec.workspace.brainBusy") : typeof brainResult === "number"
                        ? t("rec.workspace.brainDone", { count: brainResult })
                        : t("rec.workspace.brain")}
                    </Button>}
                  </>
                )}
                {onCorrectionChange && !localOnly && !saveBlocked && !renaming && (
                  <TermCorrectionDialog draft={editing ? draft : undefined} onApply={(rule, replacement, resume) => {
                    if (replacement === undefined) return onCorrectionChange(rule);
                    setSaveError(null);
                    setBeforeCorrection({ text: draft, rule: pendingTerm });
                    setDraft(replacement);
                    if (resume) setPendingTerm(rule);
                  }} />
                )}
                {editing && beforeCorrection && <Button type="button" variant="outline" disabled={saving || changedDuringEdit}
                  onClick={() => {
                    setDraft(beforeCorrection.text);
                    setPendingTerm(beforeCorrection.rule);
                    setBeforeCorrection(undefined);
                    setSaveError(null);
                    editorRef.current?.focus();
                  }}>{t("rec.term.undo")}</Button>}
                {!editing && <WorkflowActionButton ref={editButtonRef} data-testid="rec-live-edit" type="button" variant="outline"
                  disabled={recording || busy || renaming || !onSaveContent} onClick={beginEdit}>
                  <Pencil aria-hidden className="h-4 w-4" />{t("rec.workspace.edit")}
                </WorkflowActionButton>}
              </div>
            </div>
            {visibleTerm && onCorrectionChange && !localOnly && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-12">
                <span role="status" className="min-w-0 [overflow-wrap:anywhere]">
                  {t(editing ? "rec.term.pending" : "rec.term.active")} {visibleTerm.from} → {visibleTerm.to}
                </span>
                <Button type="button" size="sm" variant="ghost" disabled={saving}
                  onClick={() => {
                    if (editing) { setPendingTerm(undefined); setBeforeCorrection(undefined); }
                    else onCorrectionChange(undefined);
                  }}>
                  {t(recording || busy ? "rec.term.removeLater" : "rec.term.remove")}
                </Button>
              </div>
            )}
            {!editing && session.content && (
              <div className="mt-2 flex flex-wrap items-center gap-2 sm:mt-3">
                <div className="relative min-w-32 flex-1">
                  <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => changeSearch(event.target.value)}
                    aria-describedby={searchQuery.trim() ? searchCountId : undefined}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                      if (event.key === "Enter") {
                        event.preventDefault();
                        moveMatch(event.shiftKey ? -1 : 1);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        changeSearch("");
                      }
                    }}
                    placeholder={t("studioSuite.rec.searchPlaceholder")}
                    aria-label={t("studioSuite.rec.searchAria")}
                    data-testid="rec-live-search"
                    className="h-10 pl-8 text-13 sm:h-9"
                  />
                </div>
                {searchQuery.trim() && (
                  <div className="flex items-center gap-1">
                    <span id={searchCountId} role="status" data-testid="rec-live-search-count" className="text-12 text-muted-foreground tabular-nums">
                      {matches.length === 0 ? t("rec.workspace.noHit") : matches.length > 1
                        ? <>
                          <span className="sr-only sm:not-sr-only">{t("rec.workspace.matchPosition", { index: activeIndex + 1, total: matches.length })}</span>
                          <span aria-hidden className="sm:hidden">{activeIndex + 1}/{matches.length}</span>
                        </>
                        : t("studioSuite.rec.searchMatches", { count: matches.length })}
                    </span>
                    {matches.length > 1 && <>
                      <Button type="button" size="icon" className="size-10 sm:size-8" variant="ghost" aria-label={t("rec.workspace.previousMatch")} title={t("rec.workspace.previousMatch") + " · Shift+Enter"} onClick={() => moveMatch(-1)}>
                        <ChevronUp aria-hidden className="h-4 w-4" />
                      </Button>
                      <Button type="button" size="icon" className="size-10 sm:size-8" variant="ghost" aria-label={t("rec.workspace.nextMatch")} title={t("rec.workspace.nextMatch") + " · Enter"} onClick={() => moveMatch(1)}>
                        <ChevronDown aria-hidden className="h-4 w-4" />
                      </Button>
                    </>}
                  </div>
                )}
              </div>
            )}
          </div>

          {editing ? (
            <div className="mt-4 flex min-h-0 flex-1 flex-col">
              {changedDuringEdit && <p role="alert" className="text-sm text-destructive">{t("rec.workspace.editConflict")}</p>}
              <Textarea ref={editorRef} autoFocus aria-label={t("rec.workspace.content")} data-testid="rec-live-editor" readOnly={saving} value={draft} onChange={(event) => { setSaveError(null); setBeforeCorrection(undefined); setDraft(event.target.value); }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
                    event.preventDefault();
                    void saveContent();
                  } else if (event.key === "Escape" && !saving) {
                    event.preventDefault();
                    finishEditing();
                  }
                }}
                className="min-h-24 flex-1 text-base leading-8" />
              <WorkflowActionBar placement="footer" className="grid grid-cols-2 sm:flex [&>button]:h-10 sm:[&>button]:h-9">
                <WorkflowActionButton type="button" variant="outline" disabled={saving} onClick={finishEditing}>
                  <X aria-hidden className="h-4 w-4" />{t("common.cancel")}
                </WorkflowActionButton>
                <WorkflowActionButton data-testid="rec-live-save" aria-keyshortcuts="Control+s Meta+s" type="button" variant="primary" disabled={saveBlocked} loading={saving}
                  onClick={() => void saveContent()}>
                  {saving ? t("rec.workspace.saving") : t("studio.save")}
                  {!saving && <kbd aria-hidden className="hidden font-sans text-11 opacity-80 sm:inline">Ctrl/⌘ S</kbd>}
                </WorkflowActionButton>
              </WorkflowActionBar>
            </div>
          ) : visibleContent ? (
            <div className="mt-2 flex min-h-24 min-w-0 flex-1 flex-col sm:mt-4">
              <div ref={transcriptScrollRef} onScroll={event => {
                  const body = event.currentTarget;
                  const atBottom = body.scrollHeight - body.clientHeight - body.scrollTop <= 4;
                  followingRef.current = atBottom;
                  setScrolledAway(!atBottom);
                }} data-testid="rec-live-scroll" role="region"
                aria-label={t("rec.workspace.transcript")} tabIndex={0}
                className="min-h-0 min-w-0 flex-1 overflow-y-auto rounded-lg bg-card p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {readingView === "timeline" && !searchQuery.trim() && timelineSegments.length > 0 ? (
                  <div data-testid="rec-timeline-list" className="flex flex-col gap-2.5 p-1">
                    <div
                      data-testid="rec-timeline-filter-bar"
                      className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant={timelineSpeakerFilter === "all" && timelineFocusOnly === "all" ? "secondary" : "ghost"}
                          data-testid="rec-speaker-filter-all"
                          onClick={() => {
                            setTimelineSpeakerFilter("all");
                            setTimelineFocusOnly("all");
                          }}
                        >
                          {locale === "zh-CN" ? "全部原声" : "All"}
                        </Button>
                        {effectiveSynthesis.speakers.length > 1 &&
                          effectiveSynthesis.speakers.slice(0, 6).map((sp, sIdx) => (
                            <Button
                              key={sp.speaker}
                              type="button"
                              size="xs"
                              variant={timelineSpeakerFilter === sp.speaker ? "primary" : "ghost"}
                              data-testid={`rec-speaker-filter-${sIdx}`}
                              onClick={() =>
                                setTimelineSpeakerFilter((cur) => (cur === sp.speaker ? "all" : sp.speaker))
                              }
                            >
                              {`${sp.speaker} (${sp.turns})`}
                            </Button>
                          ))}
                        <Button
                          type="button"
                          size="xs"
                          variant={timelineFocusOnly === "insights" ? "primary" : "ghost"}
                          data-testid="rec-filter-insights"
                          onClick={() =>
                            setTimelineFocusOnly((cur) => (cur === "insights" ? "all" : "insights"))
                          }
                        >
                          {locale === "zh-CN" ? "决策与待办" : "Key Insights"}
                        </Button>
                        {starredSegmentIds.length > 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant={timelineFocusOnly === "starred" ? "primary" : "ghost"}
                            data-testid="rec-filter-starred"
                            onClick={() =>
                              setTimelineFocusOnly((cur) => (cur === "starred" ? "all" : "starred"))
                            }
                          >
                            <Star aria-hidden className="size-3 fill-current" />
                            {`${locale === "zh-CN" ? "星标" : "Starred"} (${starredSegmentIds.length})`}
                          </Button>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="rec-pin-latest-moment"
                        onClick={() => {
                          const latest = timelineSegments[timelineSegments.length - 1];
                          if (latest) {
                            if (!starredSegmentIds.includes(latest.segmentId)) {
                              toggleStarSegment(latest.segmentId);
                            }
                            setHighlightedSegmentId(latest.segmentId);
                          }
                        }}
                      >
                        <Star aria-hidden className="size-3" />
                        {locale === "zh-CN" ? "标记最新重点" : "Star Latest"}
                      </Button>
                    </div>

                    {timelineSegments
                      .filter((seg) => {
                        if (timelineSpeakerFilter !== "all" && seg.speaker !== timelineSpeakerFilter) {
                          return false;
                        }
                        if (timelineFocusOnly === "starred") {
                          return starredSegmentIds.includes(seg.segmentId);
                        }
                        if (timelineFocusOnly === "insights") {
                          return (
                            effectiveSynthesis.decisions.some((d) => d.segmentId === seg.segmentId) ||
                            effectiveSynthesis.actionItems.some((a) => a.segmentId === seg.segmentId) ||
                            effectiveSynthesis.risks.some((r) => r.segmentId === seg.segmentId)
                          );
                        }
                        return true;
                      })
                      .map((seg) => {
                      const isHighlighted = highlightedSegmentId === seg.segmentId;
                      const isStarred = starredSegmentIds.includes(seg.segmentId);
                      const isDec = effectiveSynthesis.decisions.some((d) => d.segmentId === seg.segmentId);
                      const isAct = effectiveSynthesis.actionItems.some((a) => a.segmentId === seg.segmentId);
                      const isRisk = effectiveSynthesis.risks.some((r) => r.segmentId === seg.segmentId);
                      return (
                        <div
                          key={seg.segmentId}
                          data-segment-id={seg.segmentId}
                          data-testid={`rec-timeline-seg-${seg.ordinal}`}
                          onClick={() => setHighlightedSegmentId(seg.segmentId)}
                          className={`flex flex-col gap-1 rounded-lg border p-3 transition-colors ${
                            isHighlighted
                              ? "border-primary bg-accent/40 ring-2 ring-primary"
                              : "border-border bg-background hover:bg-muted/40"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-muted px-2 py-0.5 font-mono text-11 text-primary">
                                {formatTranscriptTimestamp(seg.startMs)}
                              </span>
                              <span className="text-12 font-semibold text-foreground">{seg.speaker}</span>
                              {isDec && <Badge tone="success">{locale === "zh-CN" ? "决策" : "Decision"}</Badge>}
                              {isAct && <Badge tone="warning">{locale === "zh-CN" ? "待办" : "Action"}</Badge>}
                              {isRisk && <Badge tone="danger">{locale === "zh-CN" ? "痛点" : "Risk"}</Badge>}
                            </div>
                            <Button
                              type="button"
                              size="xs"
                              variant={isStarred ? "secondary" : "ghost"}
                              data-testid={`rec-star-seg-${seg.ordinal}`}
                              aria-pressed={isStarred}
                              aria-label={locale === "zh-CN" ? "星标重点原声" : "Star key moment"}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleStarSegment(seg.segmentId);
                              }}
                              className="h-6 px-1.5"
                            >
                              <Star aria-hidden className={`size-3.5 ${isStarred ? "fill-current text-primary" : "text-muted-foreground"}`} />
                            </Button>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-14 leading-7 text-foreground [overflow-wrap:anywhere]">
                            {seg.text}
                          </p>
                        </div>
                      );
                    })}
                    {activeInterim && (
                      <div className="rounded-lg border border-dashed border-border bg-muted/20 p-3">
                        <span data-testid="rec-live-interim" className="text-14 text-muted-foreground underline decoration-dashed underline-offset-4">
                          {activeInterim}
                        </span>
                      </div>
                    )}
                    <p data-testid="rec-live-content" className="sr-only">{session.content}</p>
                  </div>
                ) : (
                  <p data-testid="rec-live-content" className="w-full whitespace-pre-wrap text-left break-words text-base leading-8 [overflow-wrap:anywhere]">
                    {searchQuery.trim()
                      ? searchResult.parts.map((part, i) =>
                          part.match
                            ? <mark key={i} ref={part.active ? activeMark : undefined} aria-current={part.active || undefined}
                                className={part.active ? "rounded bg-primary text-primary-foreground" : "rounded bg-accent text-accent-foreground"}>{part.text}</mark>
                            : <React.Fragment key={i}>{part.text}</React.Fragment>,
                        )
                      : session.content}
                    {session.content && activeInterim ? " " : ""}
                    {activeInterim && <span data-testid="rec-live-interim" className="text-muted-foreground underline decoration-dashed underline-offset-4">{activeInterim}</span>}
                  </p>
                )}
              </div>
              {followTranscript && (scrolledAway || browsingMatches) && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-testid="rec-live-jump-latest"
                  onClick={() => {
                    changeSearch("");
                    followingRef.current = true;
                    setScrolledAway(false);
                    if (transcriptScrollRef.current) {
                      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
                    }
                  }}
                  className="mt-1 shrink-0 self-end"
                >
                  <ArrowDown aria-hidden className="mr-1 h-3.5 w-3.5" />{t("studioSuite.rec.jumpLatest")}
                </Button>
              )}
            </div>
          ) : (
            <div className="flex min-h-32 flex-1 flex-col items-center justify-center gap-4 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Mic aria-hidden className="h-5 w-5" />
              </span>
              <div>
                <p className="text-14 font-medium">{streamState === "connecting" ? t("rec.workspace.awaitMic")
                  : streamState === "stopping" ? t("rec.workspace.awaitFinal")
                  : recording ? t("rec.workspace.waiting") : t("rec.workspace.empty")}</p>
                {!recording && !busy && !localOnly && !checkingMic && onSaveContent &&
                  <p className="mt-1.5 max-w-sm text-13 leading-5 text-muted-foreground">{t("rec.workspace.emptyGuide")}</p>}
              </div>
            </div>
          )}
        </Card>

        {copilotOpen && !editing && (
          <aside className="min-w-0 lg:col-span-5">
            <TranscriptSynthesisStudio
              orgId={orgId ?? "guest-local-org"}
              userId={localOnly ? null : userId}
              projectId={projectId}
              locale={locale}
              sessionId={session.sessionId}
              sessionToken={sessionToken}
              title={session.name}
              finalizedText={session.content}
              durationMs={session.durationMs}
              liveSegments={liveSegments}
              synthesis={effectiveSynthesis}
              synthesizing={synthesizing}
              enableLivePulse
              isRecording={streamState === "recording" || streamState === "stopping"}
              autoPulseEnabled={autoPulseEnabled}
              onToggleAutoPulse={() => setAutoPulseEnabled((prev) => !prev)}
              onRefreshSynthesis={() =>
                void requestRemoteSynthesis(streamState === "recording" ? "live_pulse" : "full_summary")
              }
              initialSummaryTemplate={presetTemplates.summary}
              initialCanvasTemplate={presetTemplates.canvas}
              onSummaryTemplateChange={setSummaryTemplate}
              onCanvasTemplateChange={setCanvasTemplate}
              skills={rankedSkills}
              skillsLoading={skillsLoading}
              skillDeliverable={skillDeliverable}
              runningSkillId={runningSkillId}
              openingChatSkillId={openingChatSkillId}
              onJumpToTimestamp={handleJumpToTimestamp}
              onRunSkill={(skillId, opts) => void handleRunSkillInline(skillId, opts)}
              onOpenSkillInChat={(skillId, opts) => void handleOpenSkillInChat(skillId, opts)}
              onCreateCanvas={(tpl, fabricMd) => void handleCreateWhiteboard(tpl, fabricMd)}
              creatingCanvas={creatingCanvas}
              linkedBoards={linkedBoards}
              onBoardLinked={() => setLinkedBoards(readLinkedTranscriptBoards(session.sessionId))}
              onNavigate={navigateTo}
              askingQuestion={askingQuestion}
              onAskQuestion={(q) => void handleAskQuestion(q)}
              onExportMarkdown={(md) => {
                const safe = (session.name || "transcript-summary").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 72);
                triggerTextDownload(`${safe}-summary.md`, md, "text/markdown;charset=utf-8");
              }}
              onExportActionsCsv={(csv) => {
                const safe = (session.name || "transcript-actions").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 72);
                triggerTextDownload(`${safe}-actions.csv`, csv, "text/csv;charset=utf-8");
              }}
            />
          </aside>
        )}
        </div>
      </div>
      <Dialog open={reconnectableError && Boolean(errorMessage) && !errorDialogDismissed} onOpenChange={(open) => { if (!open) setErrorDialogDismissed(true); }}>
        <DialogContent onOpenAutoFocus={() => { reconnectOpener.current = window.document.activeElement as HTMLElement | null; }}
          onCloseAutoFocus={event => { const target = reconnectOpener.current; if (target?.isConnected && !target.matches(":disabled")) { event.preventDefault(); target.focus(); } }}
          data-testid="rec-live-reconnect-dialog" className="max-w-md">
          <DialogTitle>{t("rec.workspace.connectionError")}</DialogTitle>
          <DialogDescription>{t("rec.workspace.reconnectHint")}</DialogDescription>
          <WorkflowActionBar placement="footer">
            <WorkflowActionButton type="button" variant="outline" onClick={() => setErrorDialogDismissed(true)}>{t("rec.workspace.dismiss")}</WorkflowActionButton>
            <WorkflowActionButton data-testid="rec-live-reconnect" type="button" variant="primary" disabled={!onReconnect}
              onClick={() => { setErrorDialogDismissed(true); onReconnect?.(); }}>{t("rec.workspace.reconnect")}</WorkflowActionButton>
          </WorkflowActionBar>
        </DialogContent>
      </Dialog>
    </section>
  );
}
