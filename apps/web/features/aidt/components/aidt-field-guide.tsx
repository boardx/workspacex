"use client";

import { isAidtProblemControlText } from "@repo/contracts/aidt-stages";
import { isAidtCandidateRequest } from "@repo/contracts/aidt-candidate-request";
import { AidtMaterialProgress } from "./aidt-material-progress";
import { createPortal } from "react-dom";
import { WorkshopMaterialsContext, DirectOutputContext } from "./aidt-card-layout";
import { GuideSnapshotContext, rememberGuide } from "../lib/aidt-guide-cache";
import * as React from "react";
import Link from "next/link";
import { ChatHostTextActionContext } from "@/components/chat/chat-host-panel";
import { useCopilotKitV2RunRestore } from "@/lib/copilotkit-v2-run-restore";
import { readAidtStage } from "../lib/live-aidt-stages";
import { interviewDirectCommand, consentForMime, interviewMaterialState, isAidtProtectiveMaterialCommand, isAidtRawMaterialCommand, parseMaterialConsent, updateMaterialConsent } from "../lib/aidt-interview-material-dialogue";
import { GuideLabelledAnswerContext, AidtMaterialPreflight, AidtMaterialTurnContext, AidtNativeTurnContext, AidtStepAgentContext } from "./aidt-native-turn-context";
import { AIDT_GUIDE_FIELDS, aidtObservationGuideField, aidtGuideDisplayValue, type AidtGuideCommand, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { useOptionalCopilotKitV2AgentSelection } from "@/lib/copilotkit-v2-agent-selection";
import { ReadonlyChatMessages } from "@/components/chat/shared-chat-messages";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { requestAidtGuide, type AidtGuideScope } from "../lib/live-aidt-guide";
import { AIDT_STEPS } from "../lib/project-aidt";

import { requestsInterviewOutline } from "@repo/contracts/aidt-workshop/interview-outline";
import { AidtGuideTurn } from "./aidt-guide-turn";
import { AidtInterviewQuestionList } from "./aidt-interview-guide-export";
import { useAidtInterviewMaterialChat, type AidtInterviewMaterialChatOptions } from "./use-aidt-interview-material-chat";

import { AidtOutputSheet } from "./aidt-output-sheet";
import { useAidtSheetTemplate } from "../lib/aidt-sheet-template";
import { problemDirectionDocument } from "../lib/aidt-output-documents-model";
import { AIDT_SHEET_SUBTITLES } from "@repo/contracts/aidt-sheet-templates";

function ProblemDirectionPreview({ fields, revision }: { fields: Record<string, string>; revision: number }) {
  const result = useAidtSheetTemplate("1-1");
  if (result.status === "loading") return <p>正在读取问题方向卡模板…</p>;
  if (!result.template) return <button onClick={result.status === "error" ? result.retry : undefined}>重新读取问题方向卡模板</button>;
  const doc = problemDirectionDocument(fields);
  return <AidtOutputSheet document={doc} template={result.template} subtitle={AIDT_SHEET_SUBTITLES["1-1"]}
    values={doc.values} version={revision} editRevision={0} draft />;
}

type Props = AidtGuideScope & {
  readOnly: boolean;
  interviewMaterials?: AidtInterviewMaterialChatOptions;
  artifactRevision?: number;
  artifactConfirmed?: boolean;
  testMaterialsConfirmed?: boolean;
  onConfirmTestMaterials?: (state: AidtGuideState, signal: AbortSignal) => Promise<void>;
  verificationConfirmed?: boolean;
  onConfirmVerification?: (state: AidtGuideState, signal: AbortSignal) => Promise<void>;
  workshopHref?: string;
  entityTitle?: string;
  expectedOutput?: string;
  onGenerate?: (state: AidtGuideState, signal: AbortSignal) => Promise<void>;
  onArtifactChanged: (write?: { before: number; after: number }) => void;
  onProgressChanged?: () => void;
};

import { aidtOutputNames } from "../lib/aidt-output-names";

export function AidtFieldGuide(props: Props) {
  const { projectId, stageId, entityId, sessionToken } = props;
  return <GuideSession key={JSON.stringify([projectId, stageId, entityId, sessionToken])} {...props} />;
}

// Historical guide turns are protected by this guide's evidence permissions. Their
// only UI consumer is this disclosure; never copy them into the native Chat thread.
function GuideArchive({ exchanges }: { exchanges: NonNullable<AidtGuideState["exchanges"]> }) {
  const [open, setOpen] = React.useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">历史步骤引导</summary>
    {open && <ReadonlyChatMessages messages={exchanges.flatMap(({ student, assistant }) => [
      { authorKind: "human" as const, text: student, attachments: [] },
      { authorKind: "agent" as const, text: assistant, attachments: [] },
    ])} />}
  </details>;
}

function GuideSession({ projectId, stageId, entityId, sessionToken, readOnly, artifactRevision, artifactConfirmed,
  expectedOutput, interviewMaterials, onGenerate, onArtifactChanged, onProgressChanged,
  verificationConfirmed, onConfirmVerification, workshopHref, testMaterialsConfirmed, onConfirmTestMaterials }: Props) {
  const actor = useOptionalSession()?.session;
  const scope = React.useMemo(() => ({ projectId, stageId, entityId, sessionToken }), [projectId, stageId, entityId, sessionToken]);
  const preflight = React.useContext(AidtMaterialPreflight);
  const labelledAnswer = React.useContext(GuideLabelledAnswerContext);
  const materialSlot = React.useContext(WorkshopMaterialsContext);
  const conversationOnly = stageId === 2 && !!preflight;
  const materials = useAidtInterviewMaterialChat(interviewMaterials, preflight?.restrictions, conversationOnly);
  const snapshots = React.useContext(GuideSnapshotContext);
  const snapshotKey = JSON.stringify([stageId, entityId, readOnly]);
  const [state, setState] = React.useState<AidtGuideState | undefined>(() => {
    const entry = snapshots?.get(snapshotKey);
    return entry && entry.until > Date.now() && (artifactRevision === undefined || entry.state.artifactRevision === artifactRevision) ? entry.state : undefined;
  });
  const stepAgent = React.useContext(AidtStepAgentContext);
  const selection = useOptionalCopilotKitV2AgentSelection();
  const waitingForStepAgent = stepAgent === null || (!!stepAgent && selection?.selectedAgentId !== stepAgent);
  const materialTurn = React.useContext(AidtMaterialTurnContext);
  const [completedMaterial, setCompletedMaterial] = React.useState<string>();
  const [readMaterial, setReadMaterial] = React.useState<string>();
  const abandoned = React.useRef(new Set<string>());
  if (materialTurn && (waitingForStepAgent || readOnly)) abandoned.current.add(materialTurn.runId);
  const materialRun = materialTurn && !abandoned.current.has(materialTurn.runId) && !waitingForStepAgent && !readOnly && interviewMaterials
    && !isAidtProtectiveMaterialCommand(materialTurn.text) ? materialTurn.runId : null;
  useCopilotKitV2RunRestore(materialRun, sessionToken, outcome => {
    if (materialRun && outcome.kind === "settled" && outcome.view.status === "succeeded"
      && outcome.view.runId === materialRun && outcome.view.threadId === materialTurn?.threadId) setCompletedMaterial(materialRun);
  }, materialTurn?.id);
  const host = React.useContext(ChatHostTextActionContext);
  const turn = React.useContext(AidtNativeTurnContext);
  const [error, setError] = React.useState("");
  const [reading, setReading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [refresh, reload] = React.useReducer((n: number) => n + 1, 0);
  const operation = React.useRef<AbortController | null>(null);
  const activeRead = React.useRef<AbortController | null>(null);
  const observed = React.useRef<{ turn: number; head: number }>();
  const callbacks = React.useRef({ onArtifactChanged, onProgressChanged });
  callbacks.current = { onArtifactChanged, onProgressChanged };
  const pendingCommand = React.useRef<AidtGuideCommand>();
  React.useEffect(() => {
    const onFocus = () => { if (!operation.current) reload(); };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      operation.current?.abort();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, []);
  React.useEffect(() => {
    const controller = new AbortController();
    activeRead.current = controller;
    setReading(true);
    setState(previous => previous?.exchanges ? { ...previous, exchanges: undefined } : previous);
    void requestAidtGuide(scope, controller.signal).then(next => {
      if (controller.signal.aborted) return;
      const previous = observed.current;
      observed.current = { turn, head: next.artifactRevision };
      rememberGuide(snapshots, snapshotKey, next);
      setState(next);
      setReadMaterial(completedMaterial);
      setError("");
      const settled = previous && previous.turn !== turn;
      if (settled && previous.head !== next.artifactRevision) {
        callbacks.current.onArtifactChanged({ before: previous.head, after: next.artifactRevision });
      } else if (artifactRevision !== undefined && artifactRevision < next.artifactRevision) {
        // Recovery or another tab can advance the stage without a local turn.
        // Refresh the workspace's selector and saved material controls.
        callbacks.current.onArtifactChanged();
      } else if (settled) callbacks.current.onProgressChanged?.();
    }).catch(cause => {
      if (!controller.signal.aborted) { snapshots?.delete(snapshotKey); setState(undefined); setError(guideError(cause, "暂时无法读取本轮进度。")); }
    }).finally(() => { if (!controller.signal.aborted) setReading(false); });
    return () => controller.abort();
  }, [scope, turn, refresh, artifactRevision, completedMaterial, snapshots, snapshotKey]);

  const materialAction = React.useRef(materials.handleMessage);
  materialAction.current = materials.handleMessage;
  const outlineHintId = React.useId();
  const editOutlineButton = React.useRef<HTMLButtonElement>(null);
  const closeOutlineEditor = () => {
    setOutlineEdit(null);
    requestAnimationFrame(() => editOutlineButton.current?.focus());
  };
  const [outlineEdit, setOutlineEdit] = React.useState<{ revision: number; value: string } | null>(null);
  const [discoveryPrompt, setDiscoveryPrompt] = React.useState("");
  const directCommand = React.useRef<(text: string) => Promise<boolean>>();
  React.useLayoutEffect(() => {
    if (!preflight) return;
    preflight.current = async ({ text, attachmentMimes }) => {
      if (!interviewMaterials || readOnly || !entityId) throw new Error("当前无法更新访谈授权，请核对卡片。");
      if (!attachmentMimes.length && await directCommand.current?.(text)) return "handled";
      if (isAidtProtectiveMaterialCommand(text) && !await materialAction.current(text)) throw new Error("当前材料操作尚未完成。");
      let { stage } = await readAidtStage(projectId, 2, sessionToken);
      const interview = stage && interviewMaterialState(stage.content.draft, entityId, projectId)?.interview;
      if (interview?.guideConfirmed && interview.kind !== "observation" && !parseMaterialConsent(text) && attachmentMimes.some(mime => mime.startsWith("audio/")) &&
          !(interview.consent?.audio && interview.consent.asr && interview.consent.notes)) {
        await materialAction.current("上传访谈录音");
        ({ stage } = await readAidtStage(projectId, 2, sessionToken));
      }
      const material = stage && interviewMaterialState(stage.content.draft, entityId, projectId);
      const edit = parseMaterialConsent(text);
      if (!stage || !material || (edit && updateMaterialConsent(material.interview.consent, edit) !== material.interview.consent)) {
        callbacks.current.onArtifactChanged();
        throw new Error("材料授权尚未核实，请重新核对后发送。");
      }
      if (isAidtRawMaterialCommand(text) || attachmentMimes.length) {
        if (!material.interview.guideConfirmed) throw new Error("请先确认本次访谈提纲或观察计划，再发送原件。");
        if ((isAidtRawMaterialCommand(text) && !material.interview.consent?.notes)
          || attachmentMimes.some(mime => !consentForMime(material.interview.consent, mime)))
          throw new Error("请先核对这类研究材料的共享授权。");
        if (attachmentMimes.some(mime => mime.startsWith("audio/")) && (!material.interview.consent?.asr || !material.interview.consent.notes))
          throw new Error("上传录音会自动转为文字，请先记录共享文字记录和在线转写授权。");
        if (/^(?:摘录|定位)[：:]/u.test(text) && !material.source) throw new Error("请先关联可访问的研究原件。");
      }
      return stage.revision;
    };
    return () => { preflight.current = null; };
  }, [preflight, Boolean(interviewMaterials), readOnly, projectId, sessionToken, entityId]);
  const materialOwner = React.useRef<{ run: string | null; epoch: number; consent?: string }>();
  if (materialOwner.current?.run !== materialRun) materialOwner.current = { run: materialRun, epoch: materials.restrictions.current, consent: materials.consentVersion };
  React.useEffect(() => {
    if (!materialTurn || !materialRun || readMaterial !== materialRun || reading || !state
      || (artifactRevision !== undefined && artifactRevision !== state.artifactRevision)
      || materialOwner.current?.epoch !== materials.restrictions.current || materialOwner.current?.consent !== materials.consentVersion
      || state.currentField?.id === "interviewQuestions" || state.round || !materialTurn.consume()) return;
    let active = true;
    async function linkAttachments(turn: NonNullable<typeof materialTurn>) {
      if (!turn.hasDocument && !turn.hasImage) return materialAction.current(turn.text);
      if (turn.hasDocument) await materials.attachChatDocument(turn.id);
      if (turn.hasImage) await materials.attachChatPhoto(turn.threadId, turn.id);
      return true;
    }
    void linkAttachments(materialTurn).then(handled => { if (handled && active) reload(); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "本次材料操作未完成。"); });
    return () => { active = false; };
  }, [materialRun, readMaterial, reading, artifactRevision, state?.artifactRevision, state?.currentField?.id, state?.round?.phase, materials.consentVersion]);

  const step = AIDT_STEPS.find(item => item.id === stageId);
  const output = expectedOutput || aidtOutputNames[stageId];
  const round = stageId === 1 && artifactConfirmed ? undefined : state?.round;
  const fields = AIDT_GUIDE_FIELDS[stageId].map(field => materials.observation ? aidtObservationGuideField(field) : field);
  const label = (id: string) => fields.find(field => field.id === id)?.label || id;
  const publishOutput = React.useContext(DirectOutputContext);
  const partialRows = round?.phase === "closed" && round.mode === "direct" && !artifactConfirmed && state
    ? JSON.stringify([...Object.entries(state.confirmed).map(([id, value]) => [label(id), aidtGuideDisplayValue(id, value)]),
      ...round.missing.map(id => [label(id), "待补充"])]) : null;
  const problemPreview = stageId === 1 && partialRows ? JSON.stringify(state?.confirmed) : null;
  React.useEffect(() => {
    if (!publishOutput || !partialRows) return;
    const rows: [string, string][] = JSON.parse(partialRows);
    publishOutput(problemPreview ? <ProblemDirectionPreview fields={JSON.parse(problemPreview)} revision={artifactRevision ?? 0} /> : <article className="space-y-3"><h2 className="font-semibold">{output}</h2><p>按本轮材料生成 · 待核对</p>
      <dl>{rows.map(([name, value], index) => <div key={index} className="mb-3"><dt className="font-medium">{name}</dt><dd className="whitespace-pre-wrap">{value}</dd></div>)}</dl></article>);
    return () => publishOutput(null);
  }, [publishOutput, partialRows, output, problemPreview, artifactRevision]);

  const eligible = state?.phase === "ready" && !state.waitingFor && !round?.missing.length && !round?.blockers.length;
  const needsTestMaterials = stageId === 6 && onConfirmTestMaterials && !testMaterialsConfirmed
    && ["testGoal", "testTask", "testQuestions", "testObservation"].every(id => state?.confirmed[id]);
  const needsVerification = stageId === 5 && onConfirmVerification && !verificationConfirmed && state?.phase === "ready";
  const disabled = readOnly || busy || reading || !!host?.running || materials.busy;
  const canGenerate = eligible && !needsTestMaterials && !needsVerification && !artifactConfirmed && !!onGenerate;

  async function act(action: "requestEnd" | "resumeRound" | "confirmRound" | "generate" | "endDirect" | "infer" | "verification" | "materials", propagate = false) {
    if (!state || disabled || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    activeRead.current?.abort();
    setBusy(true);
    setError("");
    try {
      if (action === "infer") {
        if (waitingForStepAgent || !host?.available || host.occupied || host.projectId !== projectId || !await host.sendText("请推理补充剩余信息")) {
          throw new Error("这条选择尚未发送，请核对当前对话后重试。");
        }
      } else if (action === "verification" || action === "materials") {
        await (action === "verification" ? onConfirmVerification : onConfirmTestMaterials)?.(state, controller.signal);
        if (!controller.signal.aborted) onArtifactChanged();
      } else {
        let next = state;
        if (action !== "generate") {
          const previous = pendingCommand.current;
          const command = previous?.action === action && previous.expectedRevision === state.revision
            && previous.expectedArtifactRevision === state.artifactRevision ? previous
            : { action, operationId: crypto.randomUUID(), expectedRevision: state.revision, expectedArtifactRevision: state.artifactRevision };
          pendingCommand.current = command;
          next = await requestAidtGuide(scope, controller.signal, command);
          if (controller.signal.aborted) return;
          activeRead.current?.abort();
          setReading(false);
          // Public mutations update round controls immediately. Only a fresh
          // authorized read can populate the legacy archive.
          if (state.exchanges?.length || next.exchanges?.length) reload();
          next = { ...next, exchanges: undefined };
          rememberGuide(snapshots, snapshotKey, next);
          setState(next);
          pendingCommand.current = undefined;
        }
        if ((action === "confirmRound" || action === "generate") && canGenerate && next.round?.phase === "closed"
          && !next.round.blockers.length && !next.round.missing.length && next.phase === "ready" && !next.waitingFor) {
          await onGenerate!(next, controller.signal);
          if (!controller.signal.aborted) onArtifactChanged();
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(guideError(cause, cause instanceof Error ? cause.message : "操作尚未完成，请重试。"));
        if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) setState(undefined);
        if (cause instanceof ApiError && cause.status === 409) { pendingCommand.current = undefined; reload(); }
      }
      if (propagate) throw cause;
    } finally {
      if (!controller.signal.aborted) { operation.current = null; setBusy(false); }
    }
  }
  async function saveDirectField(command: AidtGuideCommand, confirmEntry = false) {
    const controller = new AbortController();
    operation.current = controller;
    activeRead.current?.abort();
    setBusy(true);
    try {
      let next = await requestAidtGuide(scope, controller.signal, command);
      if (confirmEntry && command.action === "propose" && !controller.signal.aborted) {
        if (next.proposal?.fieldId !== command.fieldId) throw new Error("当前任务已更新");
        next = await requestAidtGuide(scope, controller.signal, {
          action: "confirm", fieldId: command.fieldId, expectedRevision: next.revision, operationId: crypto.randomUUID(),
        });
      }
      if (!controller.signal.aborted) { rememberGuide(snapshots, snapshotKey, next); setState(next); }
    } catch (cause) {
      if (!controller.signal.aborted && cause instanceof ApiError && cause.status === 409) reload();
      throw cause;
    } finally {
      if (!controller.signal.aborted) { operation.current = null; setBusy(false); }
    }
  }
  React.useLayoutEffect(() => {
    if (!labelledAnswer || (stageId !== 1 && stageId !== 5)) return;
    labelledAnswer.current = async text => {
      const field = state?.currentField;
      const match = /^([^：:\n]+)[：:]\s*(.+)$/su.exec(text);
      if (!field || !state || (artifactConfirmed && stageId !== 1) || (match && field.label !== match[1]?.trim()) ||
          (!match && (stageId !== 1 || isAidtProblemControlText(text) || isAidtCandidateRequest(text, "problem") || /^(?:请解释|请针对|确认生成产物|结束本轮|继续补充)/u.test(text))) ||
          state.round || state.proposal || readOnly || waitingForStepAgent) return false;
      if (disabled || operation.current) throw new Error("请等当前材料保存完成后再发送。");
      await saveDirectField({action: "propose", fieldId: field.id, value: (match?.[2] ?? text).trim(),
        expectedRevision: state.revision, operationId: crypto.randomUUID()}, true);
      onArtifactChanged();
      return true;
    };
    return () => { labelledAnswer.current = null; };
  });
  directCommand.current = async text => {
    if (stageId === 2 && !materials.observation && !waitingForStepAgent && !artifactConfirmed &&
      !state?.round && !state?.proposal && state?.currentField?.id === "interviewQuestions" && requestsInterviewOutline(text)) {
      if (disabled || operation.current) throw new Error("请等当前步骤保存完成后再拟题。");
      await saveDirectField({ action: "message", value: text.trim(), expectedRevision: state.revision,
        expectedArtifactRevision: state.artifactRevision, operationId: crypto.randomUUID() });
      return true;
    }
    if (stageId === 2 && /^一句原话[：:]/u.test(text.trim()) && await materialAction.current(text)) return true;
    const command = interviewDirectCommand(text);
    if (!command || waitingForStepAgent) return false;
    if (command === "recording") return materialAction.current(text);
    if (command === "selectSource" || command === "photoChoice") {
      if (await materialAction.current(text)) return true;
      if (command !== "photoChoice" || !/^跳过[。！!]?$/u.test(text.trim())) return false;
    }
    if (!state || disabled || operation.current) throw new Error("请等当前步骤读取或保存完成后再继续。");
    if (command === "navigation" || command === "photoChoice") {
      if (!state.confirmed.interviewQuestions) return false;
      await saveDirectField({action: "message", value: text, expectedRevision: state.revision, expectedArtifactRevision: state.artifactRevision, operationId: crypto.randomUUID()});
      return true;
    }
    if (command === "resume" && round) { await act("resumeRound", true); return true; }
    if (command === "reviewFinding" || command === "endDirect") {
      if (artifactConfirmed) return true;
      if (!round || round.phase === "choosing") await act("endDirect", true);
      return true;
    }
    if (command === "resume") return false;
    if ((command === "confirmOutline" || command === "confirm") && state.proposal?.fieldId === "interviewQuestions") {
      await saveDirectField({action: "message", value: text, expectedRevision: state.revision, expectedArtifactRevision: state.artifactRevision, operationId: crypto.randomUUID()});
      onArtifactChanged();
      return true;
    }
    if (command === "confirmOutline") return false;
    if (command === "prepareFinding" || command === "fillField") {
      if (command === "fillField" && (round || !state.currentField || state.proposal || state.waitingFor))
        throw new Error(state.waitingFor || "请先核对当前草稿，再填写下一项。");
      if (round && round.phase !== "choosing" && !canGenerate) await act("resumeRound", true);
      else if (canGenerate && !round) await act("endDirect", true);
      else if (!round && !state.proposal && state.currentField && interviewMaterials && entityId) {
        const material = interviewMaterialState(interviewMaterials.draft, entityId, projectId);
        const field = state.currentField;
        const excerpt = material?.recognized?.text || (material?.transcript?.checked ? material.transcript.text : "");
        const quote = excerpt.split(/\r?\n/u).map(line => line.replace(/^\s*\[[^\]]+\]\s*/u, "").trim())
          .find(line => line.length >= 4 && line.length <= field.maxLength);
        const value = command === "fillField" ? text.trim().replace(/^填写[：:]\s*/u, "") : state.suggestedValue || (field.id === "participant" ? material?.interview.displayName :
          field.id === "goal" ? material?.interview.topic : field.id === "quote" ? quote : undefined);
        if (value && value.length > field.maxLength) throw new Error("请将" + label(field.id) + "控制在 " + field.maxLength + " 字以内。");
        if (value && !state.waitingFor) {
          await saveDirectField({action: "propose", fieldId: field.id, expectedRevision: state.revision, value, operationId: crypto.randomUUID()});
        }
      }
      setDiscoveryPrompt("请核对下方内容。有待核对的建议时回复「确认」。需要补充时，回复「填写：」加上你的内容。");
      return true;
    }
    if (command === "confirm" && state.proposal && state.proposal.fieldId !== "interviewQuestions") {
      await saveDirectField({action: "confirm", fieldId: state.proposal.fieldId, expectedRevision: state.revision, operationId: crypto.randomUUID()});
      onArtifactChanged();
      return true;
    }
    if ((command === "confirm" || command === "confirmFinding") && canGenerate && !round) { await act("endDirect", true); return true; }
    if ((command === "confirm" || command === "confirmFinding") && round?.phase === "review") {
      await act("confirmRound", true);
      return true;
    }
    if (command === "confirm" && (!canGenerate || !round || round.phase === "choosing")) return false;
    if (artifactConfirmed) return true;
    if (disabled || !state || !canGenerate || !round || round.phase === "choosing")
      throw new Error("请先核对发现卡草稿。步骤进度中会显示还需补充的内容。");
    await act(round.phase === "review" ? "confirmRound" : "generate", true);
    return true;
  };
  const outlinePending = stageId === 2 && !artifactConfirmed && !state?.confirmed.interviewQuestions &&
    (state?.proposal?.fieldId === "interviewQuestions" || state?.currentField?.id === "interviewQuestions");
  const interviewFlow = stageId === 2 && !!interviewMaterials && !materials.observation;
  const phaseNames = ["制定访谈问题（2–1）", "执行录音访谈", "制作人物发现卡（2–2）"];
  const materialPrompt = conversationOnly && !!state?.confirmed.interviewQuestions && !!materials.prompt;
  const outlineName = materials.observation ? "观察计划" : "访谈提纲";
  const turnField = state?.currentField;
  // A reviewed idea sheet may still have unfinished discussion fields that block its brainstorm round.
  const pendingIdeaField = stageId === 4 && (state?.revision ?? 0) > 0
    && (turnField?.id === "usage" || turnField?.id === "verificationGoal");
  const showTurn = !!turnField && !outlinePending && (!artifactConfirmed || pendingIdeaField || stageId === 1) && !round && !state?.waitingFor
    && (!materialPrompt || (turnField.id === "quote" && materials.hasTranscriptExcerpt));
  const progressFields = interviewFlow ? fields.filter(field => !["interviewQuestions", "observationFinding"].includes(field.id)).map(field =>
    field.id === "goal" ? { ...field, label: "想了解什么" } : field.id === "quote" ? { ...field, label: "一句原话" } : field) : fields;
  const interview = materials.interview;
  const confirmed = { ...state?.confirmed,
    quote: materials.savedFinding?.quote || state?.confirmed.quote || "",
    context: materials.savedFinding?.context || state?.confirmed.context || "",
    participant: state?.confirmed.participant || interview?.participantRole || interview?.displayName || "",
    goal: state?.confirmed.goal || interview?.goal || (interview?.guideConfirmed ? interview.adopted : ""),
  };
  const progressState = state && interviewFlow ? { ...state, confirmed, currentField: progressFields.find(field => !confirmed[field.id as keyof typeof confirmed]) ?? null } : state;
  const progress = progressState && state && <AidtMaterialProgress state={progressState} fields={progressFields} showUpcoming={stageId === 1 || interviewFlow}
    disabled={disabled} edit={!readOnly && (showTurn || outlinePending) ? async (field, value, revision) => {
      if (operation.current || disabled || revision !== state.revision) throw new Error("任务已更新");
      await saveDirectField({action: "propose", fieldId: field.id, value, expectedRevision: revision, operationId: crypto.randomUUID()}, true);
      onArtifactChanged();
    } : undefined} />;
  return <section data-testid="aidt-field-guide" aria-label="步骤进度" className="space-y-3 px-3 py-3 text-14">
    {materialSlot ? createPortal(progress, materialSlot) : progress}
    {interviewFlow ? <p aria-label="访谈提示">{materials.interviewPhase === 1
      ? "请明确访谈对象和想了解什么，再核对访谈提纲（2–1）。"
      : materials.interviewPhase === 2 ? "访谈提纲（2–1）已确认。现在可以开始录音或提交访谈笔记。"
      : "请选取受访者原话并补充当时情境，制作人物发现卡（2–2）。"}</p> : <header aria-label="本步引导" className="space-y-2">
      <h2 className="flex items-center gap-2 text-16 font-semibold"><span aria-hidden className="rounded-full bg-primary/10 px-2 py-1 text-12 text-primary">AI</span>AIDT · {step?.title ?? "生成项目报告"}</h2>
      <p>{step?.summary ?? "汇总前六步成果，完成项目报告。"}</p>
      <p>{artifactConfirmed ? "已生成：" : "最终产出："}{output}</p>
      <p>{step?.opening ?? "请逐章核对小组的项目报告，再确认并导出。"}</p>
      {stageId === 1 && state && fields.filter(field => state.confirmed[field.id]).map(field =>
        <div key={field.id} className="space-y-2">
          <p>{field.prompt}</p>
          <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-xl bg-muted px-3 py-2">{state.confirmed[field.id]}</p>
        </div>)}
      {stageId === 1 && showTurn && turnField && <p>{turnField.prompt}</p>}
      {showTurn && turnField && <p className="text-12 text-muted-foreground">每轮只提示当前需要的一项。当前输入：<strong>{turnField.label}</strong>。</p>}
    </header>}
    {state && <>
      {!!state.exchanges?.length && !reading && <GuideArchive exchanges={state.exchanges} />}
      {discoveryPrompt && !outlinePending && !artifactConfirmed && <p role="status">{discoveryPrompt}</p>}
      {showTurn && turnField && (!materialSlot || !!state.proposal) && <AidtGuideTurn key={JSON.stringify([turnField.id, state.revision])} field={turnField}
        composerAvailable={!readOnly && !waitingForStepAgent && !!host?.available && !host.occupied && host.projectId === projectId}
        draftKey={actor?.userId && actor.currentOrgId ? JSON.stringify(["aidt-answer", actor.currentOrgId, actor.userId, projectId, stageId, entityId, turnField.id, state.revision]) : undefined}
        proposal={state.proposal?.value} suggestedValue={state.suggestedValue} readOnly={readOnly} disabled={disabled}
        ask={!waitingForStepAgent && host?.available && !host.occupied && host.projectId === projectId ? async () => {
          if (operation.current || disabled) return;
          const question = state.proposal
            ? `请针对「${turnField.label}」给一条追问，帮我们检查这份回答。由小组决定是否修改。`
            : `请解释「${turnField.label}」需要怎样的材料，并给一个讨论提示。由我们自己回答。`;
          try {
            if (!await host.sendText(question)) setError("追问尚未发送，请稍后重试。");
          } catch { setError("追问发送失败，请重试。"); }
        } : undefined}
        submit={async (action, value) => {
          if (disabled || operation.current) return;
          setError("");
          const base = { fieldId: turnField.id, expectedRevision: state.revision, operationId: crypto.randomUUID() };
          try {
            await saveDirectField(action === "confirm" ? { ...base, action } : { ...base, action, value });
            if (action === "confirm") onArtifactChanged();
            return true;
          } catch (cause) { setError(guideError(cause, "本轮回答未保存，请核对后重试。")); }
        }} />}
      {interviewFlow && <ol aria-label="访谈阶段" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        {phaseNames.map((name, index) => <li key={name} className="flex items-center gap-2" aria-current={index + 1 === materials.interviewPhase ? "step" : undefined}>
          {index > 0 && <span aria-hidden="true" className="text-muted-foreground">→</span>}
          {index === 1 && materials.interviewPhase === 3 ? <button type="button" disabled={materials.busy} onClick={materials.returnToRecording} className="rounded-full border bg-white px-3 py-1 text-13 font-semibold transition-colors hover:bg-muted">2 {name}</button> : <span className={"rounded-full border px-3 py-1 text-13 font-semibold " + (index + 1 === materials.interviewPhase
            ? "border-inverse bg-inverse text-inverse-foreground" : index + 1 < materials.interviewPhase
              ? "border-success bg-muted text-success" : "bg-white text-muted-foreground")}>
            {index + 1 < materials.interviewPhase ? "✓" : index + 1} {name}
          </span>}</li>)}
      </ol>}
      {outlinePending && <section aria-label={"核对" + outlineName} className={interviewFlow ? "space-y-2 rounded-xl border border-border bg-white p-4 shadow-sm" : "space-y-2"}>
        {interviewFlow && <h3 className="font-semibold">阶段 1/3 · 制定访谈问题</h3>}
        <h3 className="font-medium">{state.proposal ? "核对" + outlineName : materials.observation ? "准备观察计划" : "你们最想问受访者什么？"}</h3>
        {state.proposal?.fieldId === "interviewQuestions" && <AidtInterviewQuestionList adopted={state.proposal.value} observation={materials.observation} />}
        <p>{round ? "回复「继续补充」返回提纲。" : state.proposal ? "可以说想改哪一题，或回复「确认」采用。" : "写下你们想问的问题，也可以说「帮我拟几个」。"}</p>
      </section>}
      {outlinePending && !materials.observation && !readOnly && !round && !waitingForStepAgent && <div className="space-y-2">
        {state.proposal?.fieldId === "interviewQuestions" && outlineEdit?.revision === state.revision
          ? <><label className="block">编辑访谈提纲<textarea autoFocus disabled={disabled} aria-describedby={outlineHintId} aria-invalid={!outlineEdit.value.trim()}
              onKeyDown={event => { if (event.key === "Escape" && !disabled) { event.preventDefault(); event.stopPropagation(); closeOutlineEditor(); } }}
              className="block w-full rounded-lg border p-2" rows={7} maxLength={1000}
              value={outlineEdit.value} onChange={event => setOutlineEdit({ revision: state.revision, value: event.target.value })} /></label>
              <p id={outlineHintId} className="text-12 text-muted-foreground">{outlineEdit.value.trim() ? "每行填写一个问题。" : "请至少填写一个问题。"} {outlineEdit.value.length} / 1000 字</p>
              <Button variant="primary" size="sm" disabled={disabled || !outlineEdit.value.trim()} onClick={() => {
                if (operation.current) return;
                void saveDirectField({ action: "propose", fieldId: "interviewQuestions", expectedRevision: state.revision,
                  operationId: crypto.randomUUID(), value: outlineEdit.value.trim() }).then(closeOutlineEditor).catch(cause => setError(guideError(cause, "提纲修改未保存。")));
              }}>{busy ? "正在保存…" : "保存修改并核对"}</Button>
              <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={closeOutlineEditor}>取消编辑</Button></>
          : <div className="flex flex-wrap gap-2"><Button size="sm" variant="primary" disabled={disabled} onClick={() => {
              const text = state.proposal ? "确认访谈提纲" : "帮我拟几个";
              void directCommand.current?.(text).catch(cause => setError(guideError(cause, "提纲操作未完成，请重试。")));
            }}>{state.proposal ? "确认访谈提纲" : "用问题模板拟提纲"}</Button>
            {state.proposal && <Button ref={editOutlineButton} size="sm" variant="ghost" disabled={disabled} onClick={() => {
              setOutlineEdit({ revision: state.revision, value: state.proposal!.value });
            }}>编辑问题</Button>}</div>}
      </div>}
      {!showTurn && !round && !outlinePending && !artifactConfirmed && !state.proposal && !materialPrompt && <p>{state.waitingFor || state.currentField?.prompt}</p>}
      {!interviewFlow && state.confirmed.interviewQuestions && stageId === 2 && <details data-testid="aidt-approved-outline"><summary>已确认的{materials.observation ? "观察计划" : "访谈提纲"}</summary>
        <AidtInterviewQuestionList adopted={state.confirmed.interviewQuestions} observation={materials.observation} /></details>}
      {materials.recordForm}
      {interviewFlow && materials.interviewPhase === 2 ? <section className="space-y-3 rounded-xl border bg-white p-4 shadow-sm">
        <h3 className="font-semibold">阶段 2/3 · 执行录音访谈（实时转录）</h3>
        <p>按右侧提纲开展访谈。现场访谈可录音并实时转写；已有录音可作为对话附件发送并转写。已有文字笔记可直接粘贴到下方。</p>
        {materials.composerTools}{materials.notesPanel}{materials.transcript}
      </section> : interviewFlow && materials.interviewPhase === 3 ? <section className="space-y-3 rounded-xl border bg-white p-4 shadow-sm">
        <h3 className="font-semibold">阶段 3/3 · 制作人物发现卡（2–2）</h3>
        {materials.discoveryPanel}
      </section> : <>{materials.transcript}{materials.composerTools}</>}

      {!interviewFlow && !round && !!Object.keys(state.confirmed).length && !artifactConfirmed && <details className="text-13"><summary className="cursor-pointer">已核对的材料（{Object.keys(state.confirmed).length}）</summary><dl className="mt-2 space-y-2">{Object.entries(state.confirmed).map(([id, value]) => <div key={id}><dt className="font-medium">{label(id)}</dt><dd className="whitespace-pre-wrap break-words">{aidtGuideDisplayValue(id, value)}</dd></div>)}</dl></details>}
      {stageId === 2 && canGenerate && !round && <p>发现卡已准备好。回复「核对发现卡」查看摘要。</p>}
      {needsTestMaterials && !readOnly && <Button variant="primary" size="sm" disabled={disabled} onClick={() => void act("materials")}>确认测试材料</Button>}
      {needsVerification && !readOnly && <Button variant="primary" size="sm" disabled={disabled} onClick={() => void act("verification")}>确认验证问题</Button>}
      {verificationConfirmed && workshopHref && <Link className="text-primary underline" href={workshopHref}>继续制作原型</Link>}
      {!outlinePending && round?.phase === "choosing" && <section aria-label="结束前核对材料" className="space-y-1">
        {round.missing.length > 0 && <p>生成{output}还需补充：{round.missing.map(label).join("、")}。</p>}
        {round.blockers.map(reason => <p key={reason}>{reason}</p>)}
        <p>{round.missing.length || round.blockers.length ? "选「继续补充」可回到当前任务；直接结束将按现有材料生成产物，缺项标为待补充。" : "材料已齐，可以直接结束并核对本轮摘要。"}</p>
      </section>}
      {round && round.phase !== "choosing" && <section aria-label="本轮摘要" className="space-y-2">
        <h3 className="font-medium">{round.phase === "closed" ? "本轮已结束" : "核对本轮摘要"}</h3>
        <p className="text-muted-foreground">{round.mode === "infer" ? "已选择让 AI 推理补充。" : "已保留下列小组材料。"}</p>
        <dl>{Object.entries(state.confirmed).map(([id, value]) => <div key={id}><dt className="text-muted-foreground">{label(id)}</dt><dd className="whitespace-pre-wrap">{aidtGuideDisplayValue(id, value)}</dd></div>)}</dl>
        {round.suggestions.length > 0 && <div><p>AI 推测，尚待验证</p><ul>{round.suggestions.map(item => <li key={item.fieldId}>{label(item.fieldId)}：{item.value}</li>)}</ul></div>}
        {round.missing.length > 0 && <p>尚缺：{round.missing.map(label).join("、")}</p>}
        {round.blockers.map(value => <p key={value}>{value}</p>)}
      </section>}
      {stageId === 2 && round && !artifactConfirmed && <p>{round.phase === "choosing" ? "回复「直接结束」查看现有材料，或说「帮我推理补充」。" : round.phase === "review" ? "回复「确认发现卡」保存本轮摘要，或说「继续补充」返回修改。" : "已保存本轮摘要。回复「继续补充」可回到访谈。"}</p>}
      {!(stageId === 1 && artifactConfirmed) && !readOnly && !conversationOnly && !outlinePending && <div className="flex flex-wrap gap-2">
        {!round && (!materialSlot || Object.keys(state.confirmed).length > 0) && <Button size="sm" disabled={disabled} onClick={() => void act(canGenerate ? "endDirect" : "requestEnd")}>结束本轮</Button>}
        {round?.phase === "choosing" && waitingForStepAgent && (stepAgent && selection
          ? <Button size="sm" disabled={disabled} onClick={() => selection.setSelectedAgentId(stepAgent)}>切回本步骤 Agent 以推理补充</Button>
          : <p role="status">推理补充需要本步骤的 Agent，当前可直接结束。</p>)}
        {round?.phase === "choosing" && !waitingForStepAgent &&
          <Button size="sm" disabled={disabled || !host?.available || host.occupied} onClick={() => void act("infer")}>让 AI 推理补充</Button>}
        {round?.phase === "choosing" && <Button size="sm" disabled={disabled} onClick={() => void act("endDirect")}>直接结束</Button>}
        {round?.phase === "review" && <Button size="sm" variant="primary" data-testid="aidt-guide-confirm" disabled={disabled} onClick={() => void act("confirmRound")}>
          {canGenerate ? "确认并生成" + output : "确认结束本轮"}</Button>}
        {round?.phase === "closed" && canGenerate && <Button size="sm" disabled={disabled} onClick={() => void act("generate")}>生成{output}</Button>}
        {round && <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void act("resumeRound")}>继续补充</Button>}
      </div>}
    </>}
    {!state && reading && <p role="status">正在读取本轮进度…</p>}
    {error && <p role="alert">{error} <Button variant="ghost" size="sm" disabled={busy} onClick={reload}>重新读取</Button></p>}
  </section>;
}

function guideError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 402) return "当前可用额度不足，恢复额度后可以重发这条消息。";
    if (error.reasonCode === "AIDT_STAGE_SOURCE_STALE") return "上一步的成果已有新版本，请回到步骤目录核对引用。";
    if (error.reasonCode === "AIDT_STAGE_PREREQUISITE") return "请先完成前序步骤的成果确认，再回到这张卡片。";
    if (error.reasonCode === "AIDT_STAGE_READONLY") return "当前步骤暂不能提交。请核对原件的读取权限、共享授权和摘录校对状态；项目或组织已归档、冻结时也会暂停写入。";
    if (error.status === 403) return "当前账号没有这张卡片的操作权限。";
    if (error.status === 409) return "小组进度已变化。请核对最新对话后重试。";
    if (error.status === 404) return "这张卡片已不可用。";
    if (error.status === 400 || error.status === 422) return "这条消息暂时无法保存。请核对内容后重试。";
  }
  return fallback;
}
