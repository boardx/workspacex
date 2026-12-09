"use client";

import * as React from "react";
import { AidtNotesDiscovery } from "./aidt-notes-discovery";
import { getAidtInterviewFinding } from "../lib/aidt-interviews";
import { AidtNativeTranscript } from "./aidt-native-transcript";
import { AidtSituationDiagram } from "./aidt-situation-diagram";
import { readAidtSituationDiagram, setAidtSituationDiagram } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { apiRequest } from "@/lib/api-client";
import { AIDT_INTERVIEW_DOCUMENT_PATH, pastedAidtInterviewOriginal, type NativeInterviewDocumentRead } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { loadAidtImageAttachments } from "../lib/aidt-image-attachments";
import { isAidtInterviewOutlineEdit } from "@repo/contracts/aidt-workshop/guide";
import { Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AidtInterviewRecorder, type AidtRecordedInterview, type AidtInterviewRecorderActions } from "./aidt-interview-recorder";
import { AidtResearchMaterialPreview } from "./aidt-research-material";
import {
  aidtInterviewFindingDiagram, writeAidtInterviewFinding, aidtInterviewMaterialKey, readAidtInterviewAudio, setAidtInterviewPhoto, writeAidtInterview, writeAidtInterviewAudio,
  writeAidtInterviewMaterial, writeAidtInterviewTranscript,
} from "../lib/aidt-interviews";
import {
  consentForMime, interviewPhotoCommand, materialConsentScopes, interviewMaterialState, materialClarification, materialConsentLabels, nextMaterialPrompt,
  parseMaterialConsent, transcriptReply, updateMaterialConsent,
} from "../lib/aidt-interview-material-dialogue";
import { readAidtResearchMaterial, uploadAidtResearchMaterial, type AidtResearchMaterialReference } from "../lib/aidt-research-materials";
import type { AidtUiStageDraft } from "../lib/aidt-ui-drafts";

export type AidtInterviewMaterialChatOptions = {
  projectId: string; entityId: string; sessionToken: string; readOnly: boolean; draft: AidtUiStageDraft;
  saveDraft: (change: (draft: AidtUiStageDraft) => AidtUiStageDraft) => Promise<boolean>;
};
type MaterialState = NonNullable<ReturnType<typeof interviewMaterialState>>;
type Change = (old: AidtUiStageDraft, current: MaterialState) => AidtUiStageDraft;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const blankExcerpt = (sourceKey: string) => ({ sourceKey, locator: "", text: "", checked: false });
const fileTypes = { notes: ".txt,.md,.csv,.pdf,.docx", photos: ".png,.jpg,.jpeg,.webp,.gif", audio: ".wav,.mp3" };
const stale = "研究记录已变化或材料暂未保存。请核对最新记录后重试。";

export function useAidtInterviewMaterialChat(options?: AidtInterviewMaterialChatOptions, sharedRestrictions?: { current: number }, conversationOnly = false) {
  const state = options && interviewMaterialState(options.draft, options.entityId, options.projectId);
  const scope = JSON.stringify([options?.projectId, options?.entityId, options?.sessionToken, options?.readOnly]);
  const active = React.useRef<AbortController | null>(null);
  const uploading = React.useRef<AbortController | null>(null);
  const recorder = React.useRef<AidtInterviewRecorderActions>(null);
  const [pendingRecording, setPendingRecording] = React.useState<{scope: string; timed: boolean} | null>(null);
  const [notesRoute, setNotesRoute] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState("");
  const fileInput = React.useRef<HTMLInputElement>(null);
  const localRestrictions = React.useRef(0);
  const restrictions = sharedRestrictions ?? localRestrictions;
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState("");
  const [error, setError] = React.useState("");
  const [openPreview, setOpenPreview] = React.useState("");
  const [showConsent, setShowConsent] = React.useState(false);
  const latest = React.useRef({ options, scope });
  latest.current = { options, scope };
  React.useEffect(() => {
    setBusy(false);
    setFeedback("");
    setError("");
    setOpenPreview("");
    setNotes("");
    setNotesRoute(null);
    setPendingRecording(null);
    setShowConsent(false);
    return () => { active.current?.abort(); active.current = null; };
  }, [scope]);
  const observation = state?.interview.kind === "observation";
  const workshopInterview = conversationOnly && !observation;
  const interviewId = state?.interview.id;
  const projectId = options?.projectId;
  const needsDefaultConsent = workshopInterview && state?.interview.guideConfirmed && !state.interview.consent && !options?.readOnly;
  const initialized = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!needsDefaultConsent || !interviewId || !projectId || initialized.current === scope) return;
    initialized.current = scope;
    const settings = { notes: true, photos: true, audio: true, capture: true, asr: true, observedAt: new Date().toISOString() };
    void latest.current.options?.saveDraft(draft => {
      const current = interviewMaterialState(draft, interviewId, projectId)?.interview;
      return current?.guideConfirmed && !current.consent ? writeAidtInterview(draft, { ...current, consent: settings }) : draft;
    }).then(saved => { if (!saved && latest.current.scope === scope) setError(stale); }).catch(() => { if (latest.current.scope === scope) setError(stale); });
  }, [needsDefaultConsent, interviewId, projectId, scope]);
  const activity = observation ? "观察" : "访谈";
  const consent = state?.interview.consent;
  React.useEffect(() => () => { uploading.current?.abort(); }, [scope, consent?.observedAt, state?.interview.guideConfirmed]);
  React.useEffect(() => {
    if (pendingRecording?.scope === scope && pendingRecording != null && consent?.capture && consent.asr && recorder.current && !busy) {
      setPendingRecording(null);
      void recorder.current.start(true, pendingRecording.timed);
    }
  }, [scope, consent, busy, pendingRecording]);
  const prompt = state && !options?.readOnly ? nextMaterialPrompt(state) : null;

  async function save(change: Change, optionsForChange?: { independentOfTranscript: true }) {
    const live = latest.current;
    if (live.scope !== scope || !live.options || live.options.readOnly || !options || !state) throw new Error(stale);
    const ok = await live.options.saveDraft(old => {
      const current = interviewMaterialState(old, options.entityId, options.projectId);
      return current && same(state.interview.consent, current.interview.consent) && (optionsForChange?.independentOfTranscript || same(state.transcript, current.transcript))
        ? change(old, current) : old;
    });
    if (!ok) throw new Error(stale);
  }

  async function execute(work: (signal: AbortSignal) => Promise<void>) {
    if (active.current || !options || options.readOnly) throw new Error("请等当前材料保存完成后重试。");
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    try { await work(controller.signal); }
    finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }

  async function attach(source: AidtResearchMaterialReference, recording?: AidtRecordedInterview, pasted?: string) {
    if (!options) throw new Error(stale);
    const { entityId: id, projectId } = options;
    await save((old, current) => {
      const permitted = current.interview.consent;
      if (!current.interview.guideConfirmed || source.projectId !== projectId || !consentForMime(permitted, source.mime)
        || (recording && !permitted?.capture)) return old;
      const key = aidtInterviewMaterialKey(id, recording ? encodeURIComponent(source.runId)
        : encodeURIComponent(source.artifactId) + ":" + encodeURIComponent(source.versionId));
      const linked = recording ? writeAidtInterviewAudio(old, id, key, source, recording)
        : writeAidtInterviewMaterial(old, id, key, JSON.stringify(source));
      if (linked === old) return old;
      if (source.mime.startsWith("image/")) return setAidtInterviewPhoto(linked, id, key, projectId);
      if (!permitted?.notes || current.transcript?.sourceKey === key) return linked;
      if (pasted) return writeAidtInterviewTranscript(linked, id, {
        sourceKey: key, locator: "粘贴原文开头", text: pasted.slice(0,1700).replace(/[\uD800-\uDBFF]$/u, ""), checked: false, pasted: true,
      }, projectId);
      const excerpt = blankExcerpt(key);
      if (permitted.asr && recording) excerpt.text = recording.draftTranscript;
      return writeAidtInterviewTranscript(linked, id, excerpt, projectId);
    });
    if (recording || pasted) setNotesRoute(scope);
  }

  async function upload(file: File, signal: AbortSignal, pasted?: string) {
    if (!options || !state?.interview.guideConfirmed) throw new Error(observation ? "请先确认本次观察计划。" : "请先确认本次访谈提纲。");
    const extension = "." + file.name.split(".").at(-1)?.toLowerCase();
    const kind = Object.entries(fileTypes).find(([, types]) => types.split(",").includes(extension))?.[0] as keyof typeof fileTypes | undefined;
    if (!kind || !consent?.[kind] || (file.type && !consentForMime(consent, file.type))) throw new Error("请先核对该文件类型的共享授权，或选择支持的材料格式。");
    const controller = active.current;
    if (!controller || signal !== controller.signal) throw new Error(stale);
    uploading.current = controller;
    try {
      const context = { projectId: options.projectId, sessionToken: options.sessionToken, signal };
      const receipt = await uploadAidtResearchMaterial(context, file, "use-existing");
      signal.throwIfAborted();
      const { reference } = await readAidtResearchMaterial(context, receipt);
      signal.throwIfAborted();
      await attach(reference, undefined, pasted);
    } finally {
      if (uploading.current === controller) uploading.current = null;
    }
  }

  async function attachChatDocument(clientMessageId: string) {
    if (!options || !state?.interview.guideConfirmed || !state.interview.consent?.notes) return false;
    const { projectId, entityId, sessionToken } = options;
    await execute(async signal => {
      const path = AIDT_INTERVIEW_DOCUMENT_PATH.replace(":projectId", encodeURIComponent(projectId))
        .replace(":entityId", encodeURIComponent(entityId)).replace(":clientMessageId", encodeURIComponent(clientMessageId));
      const { pin, text } = await apiRequest<NativeInterviewDocumentRead>(path, { method: "GET", sessionToken, signal });
      signal.throwIfAborted();
      if (!text.trim()) {
        setFeedback("已收到「" + pin.name + "」，目前还没有可用的识别文字。请从文件中复制访谈记录，发送「原文：」加上文字。");
        return;
      }
      await save((old, current) => current.interview.guideConfirmed && current.interview.consent?.notes
        ? writeAidtInterviewTranscript(old, entityId, { sourceKey: aidtInterviewMaterialKey(entityId, "chat-" + pin.attachmentId),
          locator: "文档识别摘录", text, checked: false, nativeDocument: pin }, projectId) : old);
      setFeedback("已关联「" + pin.name + "」并读取文档摘录。");
    });
    return true;
  }

  async function attachChatPhoto(threadId: string, clientMessageId: string) {
    if (!options || !clientMessageId || !state?.interview.guideConfirmed || !state.interview.consent?.photos) return false;
    await execute(async signal => {
      const [photo] = await loadAidtImageAttachments({ projectId: options.projectId, sessionToken: options.sessionToken, threadId, clientMessageId, signal });
      signal.throwIfAborted();
      if (!photo) throw new Error("无法关联本条消息的照片。请核对上传状态后重试。");
      await save((old, current) => {
        if (!current.interview.guideConfirmed || !current.interview.consent?.photos) return old;
        return writeAidtInterviewFinding(old, current.interview, {
          photoAttachment: { threadId, attachmentId: photo.attachmentId, name: photo.name },
        });
      }, { independentOfTranscript: true });
    });
    setFeedback("现场照片已关联到这张发现卡。");
    return true;
  }

  async function persistFinding(patch: Parameters<typeof writeAidtInterviewFinding>[2]) {
    if (!consent?.notes && !window.confirm("已获得受访者授权，在小组内共享文字记录吗？")) throw new Error("尚未保存。");
    await execute(() => save((old, current) => {
      const interview = current.interview;
      if (!interview.guideConfirmed) throw new Error(stale);
      const withConsent = interview.consent?.notes ? old : writeAidtInterview(old, {...interview, consent: {...interview.consent, notes:true, audio:!!interview.consent?.audio, photos:!!interview.consent?.photos, observedAt:new Date().toISOString()}});
      return writeAidtInterviewFinding(withConsent, interview, patch);
    }));
  }

  async function handleMessage(message: string, timed = false) {
    if (!options || !state || options.readOnly) return false;
    const { entityId: id, projectId } = options;
    const text = message.trim();
    const manualQuote = /^一句原话[：:]\s*(.+)$/su.exec(text)?.[1];
    if (manualQuote && !observation) {
      if (!state.interview.guideConfirmed) throw new Error("请先确认访谈提纲，再保存受访者原话。");
      if (manualQuote.length > 800) throw new Error("请选择 800 字以内的一句原话。");
      await persistFinding({quote:manualQuote});
      setNotesRoute(scope);
      return true;
    }
    if (isAidtInterviewOutlineEdit(text)) return false;
    if (conversationOnly && !observation && state.interview.guideConfirmed && ["上传访谈录音", "开始录音", "开始录音并转写"].includes(text)) {
      const start = text !== "上传访谈录音";
      if (!(consent?.audio && (!start || consent.capture) && consent.notes && consent.asr)) {
        const permissions = start ? "共享文字记录、共享原始录音、在此录音、在线转写" : "共享文字记录、共享原始录音、在线转写";
        if (!window.confirm("受访者同意" + permissions + "吗？")) throw new Error("操作已取消，录音尚未上传或开启。");
        await handleMessage("已获授权：" + permissions);
      }
      if (start) {
        if (recorder.current && consent?.asr) await recorder.current.start(true, timed);
        else setPendingRecording({ scope, timed });
      }
      return true;
    }
    const edit = parseMaterialConsent(text);
    if (edit) {
      const next = updateMaterialConsent(consent ?? null, edit);
      if (!edit.enabled || edit.exclusive) {
        restrictions.current++;
        if (uploading.current) {
          uploading.current.abort();
          if (active.current === uploading.current) active.current = null;
          uploading.current = null;
          setBusy(false);
        }
        if (consent?.capture && !next?.capture || consent?.asr && !next?.asr) await recorder.current?.stop();
      }
      if (next !== consent) await execute(() => save((old, current) => {
        let draft = writeAidtInterview(old, { ...current.interview, consent: next ?? (workshopInterview ? {notes:false, photos:false, audio:false, capture:false, asr:false, observedAt:new Date().toISOString()} : null) });
        for (const item of current.materials) {
          if (!consentForMime(next, item.reference.mime)) draft = writeAidtInterviewMaterial(draft, id, item.key, "");
        }
        if ((current.source && (!next?.notes || !consentForMime(next, current.source.reference.mime)))
          || (current.transcript?.nativeAudio && (!next?.notes || !next?.audio || !next?.asr))
          || (current.transcript?.nativeDocument && !next?.notes)) {
          draft = writeAidtInterviewTranscript(draft, id, blankExcerpt(""), projectId);
        }
        return draft;
      }));
      setFeedback(edit.notesOnly ? "已记录只允许记笔记。若要在项目内共享笔记，请先确认也已获准共享文字记录。"
        : next === consent ? "当前记录已符合这项授权选择。" : !edit.enabled ? "已按你的消息撤回相应授权。" : "已记录授权。");
      setShowConsent(false);
      return true;
    }
    const original = pastedAidtInterviewOriginal(message);
    if (original !== undefined) {
      if (!original) throw new Error("请在「原文：」后粘贴真实" + activity + "记录。");
      if (!consent?.notes) throw new Error("请先核对共享文字记录的授权。");
      const notes = original;
      await execute(signal => upload(new File([notes], state.interview.code + "-" + activity + "记录.txt", { type: "text/plain" }), signal, observation ? undefined : notes));
      return true;
    }
    if (!state.interview.guideConfirmed) return false;
    const photoChoice = interviewPhotoCommand(text);
    if (/^跳过[。！!]?$/u.test(text) && (state.photo || state.interview.photoChoice)) return false;
    if (photoChoice && !observation && (state.source || state.recognized)) {
      if (photoChoice === "upload") {
        setFeedback(consent?.photos ? "请在聊天中附上现场照片并发送。" : "请先取得受访者授权，再回复「已获授权：共享照片」并附上现场照片。");
        return true;
      }
      await execute(() => save((old, current) => {
        if ((!current.source && !current.recognized) || !current.interview.consent?.notes) return old;
        const updated = writeAidtInterview(old, { ...current.interview, photoChoice });
        if (photoChoice === "skip") return current.interview.photoChoice === "diagram" ? setAidtSituationDiagram(updated, id, "") : updated;
        const excerpt = current.recognized?.text || (current.transcript?.checked && current.transcript.text);
        const card = old.discoveryCards?.find(item => item.id === id);
        if (!excerpt && !card?.quote) {
          const nodes = ["访谈主题 · " + current.interview.topic, "记录来源 · " + (current.source?.reference.name ?? current.recognized?.name)];
          return setAidtSituationDiagram(updated, id, nodes.map(node => Array.from(node.replace(/\s+/gu, " ")).slice(0, 29).join("")).join("\n"));
        }
        const diagram = aidtInterviewFindingDiagram(card?.context || current.interview.topic, card?.quote || excerpt || "");
        return setAidtSituationDiagram(updated, id, card?.quote ? diagram : diagram.replace("受访者原话 · ", "材料摘录 · "));
      }));
      setFeedback(photoChoice === "skip" ? "已跳过照片，可以继续整理发现。" : "已根据本次访谈材料生成情境示意图。");
      return true;
    }
    if (["开始录音", "开始录音并转写", "停止录音", "保存录音"].includes(text)) {
      if (!recorder.current || !consent?.audio || !consent.capture) throw new Error("请先核对共享原始录音、在此录音两项授权。");
      if (text === "开始录音并转写" && !consent.asr) throw new Error("请先核对在线转写授权。");
      if (text === "停止录音") await recorder.current.stop();
      else if (text === "保存录音") await recorder.current.save();
      else await recorder.current.start(text === "开始录音并转写");
      return true;
    }
    if (text === "授权范围" || text === "查看授权") { setShowConsent(true); return true; }
    const select = /^(?:使用|选择)(?:原件|材料)[：:\s]*([\s\S]+)$/u.exec(text);
    if (select) {
      if (!consent?.notes) throw new Error("请先核对共享文字记录的授权。");
      const name = select[1]!.trim();
      const matches = /^\d+$/u.test(name) ? state.materials.slice(Number(name) - 1, Number(name))
        : state.materials.filter(item => item.reference.name === name);
      const source = matches.length === 1 && matches[0];
      if (!source || source.reference.mime.startsWith("image/")) throw new Error("请使用本次" + activity + "的文字或音频原件编号，如「使用原件 1」。");
      if (state.source?.key !== source.key) await execute(() => save((old, current) => {
        if (!current.materials.some(item => item.key === source.key)) return old;
        const excerpt = blankExcerpt(source.key);
        const audio = current.interview.consent?.asr && readAidtInterviewAudio(old.fields, source.key);
        if (audio && audio.transcriptionStatus !== "incomplete") excerpt.text = audio.draftTranscript;
        return writeAidtInterviewTranscript(old, id, excerpt, projectId);
      }));
      return true;
    }
    if (!state.transcript || !state.source) return false;
    if (!text) return false;
    if (state.recognized && !/^(?:定位|摘录)[：:]/u.test(text)) return false;
    const explanation = materialClarification(text, state.transcript);
    if (explanation) { setFeedback(explanation); return true; }
    const updated = transcriptReply(text, state.transcript);
    if (!updated) return false;
    await execute(() => save(old => writeAidtInterviewTranscript(old, id, updated, projectId)));
    setFeedback("");
    return true;
  }

  const allowed = Object.entries(fileTypes).filter(([key]) => consent?.[key as keyof typeof fileTypes]).map(([, value]) => value).join(",");
  const report = (cause: unknown) => { if (latest.current.scope === scope) setError(cause instanceof Error ? cause.message : "材料保存失败，请重试。"); };
  const composerTools = options && state && !options.readOnly && state.interview.guideConfirmed ? <div className="flex min-w-0 flex-wrap items-center gap-1">
    {conversationOnly && !observation && !state.transcript && !(consent?.audio && consent.capture && consent.asr) &&
      <Button type="button" variant="primary" disabled={busy} onClick={() => void handleMessage("开始录音并转写").catch(report)}>🎙 开始访谈录音（持续转录）</Button>}
    {conversationOnly && !observation && !consent?.capture && <span className="text-13 tabular-nums">00:00</span>}
    {!workshopInterview && <Button type="button" size="xs" variant="ghost" aria-expanded={showConsent} onClick={() => setShowConsent(value => !value)}>授权范围</Button>}
    {!conversationOnly && <>
    {allowed && <><input aria-label={"附上" + activity + "原件"} type="file" ref={fileInput} className="sr-only" tabIndex={-1} accept={allowed} disabled={busy}
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void execute(signal => upload(file, signal)).catch(report);
      }} />
      <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => fileInput.current?.click()}><Paperclip aria-hidden className="size-4" />附上原件</Button></>}</>}
    {consent?.audio && consent.capture && <AidtInterviewRecorder conversationOnly={conversationOnly && observation} observation={observation} actionsRef={recorder} key={scope + consent.observedAt} participantCode={state.interview.code}
      projectId={options.projectId} sessionToken={options.sessionToken} disabled={busy} asrAllowed={!!consent.asr}
      onAttached={recording => execute(() => attach(recording.source, recording))} />}
  </div> : null;

  const interviewPhase = !state?.interview.guideConfirmed ? 1 : notesRoute === "record:" + scope ? 2 : state.source || state.recognized || notesRoute === scope ? 3 : 2;
  const recordForm = options && !options.readOnly && !observation && state?.interview.guideConfirmed &&
    <form id={"aidt-interview-record-" + options.entityId} onSubmit={event => {
      event.preventDefault();
      if (busy) return;
      void handleMessage("开始录音并转写", true).catch(report);
    }} />;
  const finding = state && options && getAidtInterviewFinding(options.draft, state.interview);
  const discoveryPanel = state && options && finding && <AidtNotesDiscovery key={scope + Boolean(consent?.notes)}
    scene={consent?.notes ? finding.context : ""} behavior={consent?.notes && finding.headlineKind === "student-summary" ? finding.headline : ""}
    quote={consent?.notes ? finding.quote : ""} excerpt={consent?.notes ? state.transcript?.text ?? "" : ""} disabled={options.readOnly || busy}
    returnToRecording={() => setNotesRoute("record:" + scope)}
    save={(scene, behavior, quote) => persistFinding({context:scene, headline:behavior, headlineKind:"student-summary", ...(quote !== undefined && {quote})})} uploadPhoto={async file => {
      if (!consent?.photos && !window.confirm("已获得受访者授权，在小组内共享现场照片吗？")) throw new Error("尚未上传。");
      await execute(async signal => {
        const ctx = {projectId:options.projectId, sessionToken:options.sessionToken, signal};
        const receipt = await uploadAidtResearchMaterial(ctx, file, "use-existing");
        const {reference} = await readAidtResearchMaterial(ctx, receipt);
        signal.throwIfAborted();
        await save((old, current) => {
          const interview = current.interview;
          if (!interview.guideConfirmed || reference.projectId !== options.projectId || !reference.mime.startsWith("image/")) throw new Error(stale);
          const withConsent = interview.consent?.photos ? old : writeAidtInterview(old, {...interview, consent:{...interview.consent, photos:true, notes:!!interview.consent?.notes, audio:!!interview.consent?.audio, observedAt:new Date().toISOString()}});
          const key = aidtInterviewMaterialKey(interview.id, encodeURIComponent(reference.artifactId) + ":" + encodeURIComponent(reference.versionId));
          return setAidtInterviewPhoto(writeAidtInterviewMaterial(withConsent, interview.id, key, JSON.stringify(reference)), interview.id, key, options.projectId);
        });
      });
    }} />;
  const notesPanel = options && !options.readOnly && interviewPhase === 2 && <div className="space-y-3">
    <textarea aria-label="访谈记录" rows={5} className="block w-full rounded-lg border bg-white p-3" value={notes}
      placeholder="直接输入或粘贴访谈记录…" onChange={event => setNotes(event.target.value)} disabled={busy} />
    <Button type="button" variant="primary" disabled={!notes.trim() || busy} onClick={() => {
      if (!consent?.notes) { setShowConsent(true); setFeedback("请先核对共享文字记录的授权。"); return; }
      void handleMessage("原文：" + notes).then(saved => { if (saved) setNotes(""); }).catch(report);
    }}>提交访谈记录并提炼原话 → 进入阶段 3</Button>
    {conversationOnly && !observation && <Button type="button" variant="outline" disabled={busy} onClick={() => setNotesRoute(interviewPhase === 2 ? scope : null)}>{interviewPhase === 2 ? "已有访谈笔记，直接去阶段 3 制作发现卡 →" : "返回录音访谈"}</Button>}
  </div>;
  const generatedDiagram = state?.interview.photoChoice === "diagram" && options && readAidtSituationDiagram(options.draft, options.entityId);
  const transcript = state && options && state.interview.guideConfirmed ? <section aria-label={activity + "材料对话"} className="space-y-3 text-14">
    {feedback && <p role="status">{feedback}</p>}
    {generatedDiagram && <AidtSituationDiagram nodes={generatedDiagram} />}
    {state.transcript?.nativeDocument && <details><summary>查看文档识别摘录 · {state.transcript.nativeDocument.name}</summary>
      <p className="whitespace-pre-wrap break-words">{state.transcript.text}</p></details>}
    {state.photo && <p>已关联现场照片。</p>}
    {!!consent && !conversationOnly && <p className="text-muted-foreground">已记录的授权：{materialConsentLabels(consent).join("、")}。</p>}
    {state.materials.map(({key, reference}, index) => <details key={key} open={openPreview === key} onToggle={event => {
      const opened = event.currentTarget.open;
      setOpenPreview(value => opened ? key : value === key ? "" : value);
    }}>
      <summary className="cursor-pointer break-words">原件 {index + 1} · {reference.name}</summary>
      {openPreview === key && <AidtResearchMaterialPreview projectId={options.projectId} reference={reference} quote={state.source?.key === key ? state.transcript?.text : undefined} />}
    </details>)}
    {state.materials.length > 1 && !options.readOnly && <p className="text-muted-foreground">可回复「使用原件」加编号，切换摘录来源。</p>}
    {state.transcript?.nativeAudio && <AidtNativeTranscript projectId={options.projectId} entityId={options.entityId} sessionToken={options.sessionToken}
      hash={state.transcript.nativeAudio.transcriptHash} name={state.transcript.nativeAudio.name} />}
    {state.source && <p className="whitespace-pre-wrap break-words">摘录来源：{state.source.reference.name}{state.transcript?.locator && " · " + state.transcript.locator}
      {state.transcript?.text && "\n" + state.transcript.text}{state.transcript?.checked && "\n已对照原件校对。"}</p>}
    {!workshopInterview && showConsent && !options.readOnly && <fieldset disabled={busy} className="flex flex-wrap gap-3">
      <legend>按实际取得的授权选择</legend>
      {Object.entries(materialConsentScopes).map(([key, label]) => <label key={key} className="inline-flex items-center gap-1">
        <input type="checkbox" checked={!!consent?.[key as keyof typeof materialConsentScopes]}
          onChange={event => { void handleMessage((event.currentTarget.checked ? "已获授权：" : "撤回授权：") + label).catch(report); }} />{label}</label>)}
    </fieldset>}
    {prompt && !(conversationOnly && !observation && interviewPhase === 2) && <p>{prompt}</p>}
    {consent?.capture && !options.readOnly && <p className="text-12 text-muted-foreground">可回复「开始录音」{consent.asr && "或「开始录音并转写」"}，结束时回复「停止录音」，回听后回复「保存录音」。</p>}
    {busy && <p role="status">正在保存{activity}材料…</p>}
    {error && <p role="alert">{error}</p>}
  </section> : null;
  return { returnToRecording: () => setNotesRoute("record:" + scope), savedFinding: consent?.notes ? finding : undefined, interview: state?.interview, discoveryPanel, interviewPhase, recordForm, notesPanel, handleMessage, attachChatDocument, attachChatPhoto, transcript, composerTools, busy, prompt, observation, hasTranscriptExcerpt: !!state?.transcript?.text.trim(), consentVersion: consent?.observedAt, restrictions };
}
