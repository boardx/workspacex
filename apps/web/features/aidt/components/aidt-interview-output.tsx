"use client";

import { aidtInterviewTitle } from "@repo/contracts/aidt-stages";
import { readAidtSituationDiagram } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { AidtSituationDiagram } from "./aidt-situation-diagram";
import { AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX } from "@repo/contracts/aidt-test-research";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { previewAidtPdf } from "../lib/aidt-print-preview";
import type { AidtUiStageDraft } from "../lib/aidt-ui-drafts";
import { getAidtInterviewFinding, interviewAudioText, interviewDocumentText, hasAidtInterviewFinding, isAidtInterviewConfirmed, isAidtObservation, readAidtInterviews, readAidtInterviewTranscript, readAidtInterviewMaterials, readAidtInterviewPhoto } from "../lib/aidt-interviews";
import { AidtWorkshopSheet } from "./aidt-workshop-sheet";
import { AidtInterviewGuideExport, AidtInterviewQuestionList } from "./aidt-interview-guide-export";

import { AidtImageAttachmentPreview, type AidtImageAttachmentState } from "./aidt-image-attachment-picker";
import { AidtResearchMaterialPreview } from "./aidt-research-material";

export function AidtInterviewOutput({ projectId, entityId, draft, savedDraft = draft, guided = false, displayOnly = false, frozenSourceId, photoAllowed = true, notesAllowed = true, audioAllowed = true }: {
  projectId: string; entityId: string; draft: AidtUiStageDraft; savedDraft?: AidtUiStageDraft | null; guided?: boolean; displayOnly?: boolean; frozenSourceId?: string | null; photoAllowed?: boolean; notesAllowed?: boolean; audioAllowed?: boolean;
}) {
  const interview = readAidtInterviews(draft.fields).find(item => item.id === entityId);
  const printable = React.useRef<HTMLDivElement>(null);
  const live = React.useRef({ draft, savedDraft, projectId, entityId, photoAllowed, notesAllowed, audioAllowed });
  live.current = { draft, savedDraft, projectId, entityId, photoAllowed, notesAllowed, audioAllowed };
  const [image, setImage] = React.useState<{ key: string; state: AidtImageAttachmentState } | null>(null);
  const [showSource, setShowSource] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  if (!interview) return <p role="status">找不到此访谈的产物。</p>;
  const observation = isAidtObservation(interview);
  const synthetic = Object.hasOwn(draft.fields, AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX + entityId);
  const subject = observation ? "观察" : "访谈";
  const finding = getAidtInterviewFinding(draft, interview);
  const diagram = notesAllowed ? readAidtSituationDiagram(draft, entityId) : null;
  const transcript = readAidtInterviewTranscript(draft.fields, entityId);
  const saved = savedDraft && readAidtInterviews(savedDraft.fields).find(item => item.id === entityId);
  const guideConfirmed = Boolean(interview.guideConfirmed && interview.adopted.trim() && saved?.guideConfirmed
    && saved.adopted === interview.adopted && saved.original === interview.original && saved.goal === interview.goal && saved.topic === interview.topic);
  const savedFinding = Boolean(notesAllowed && guideConfirmed && interview.consent?.notes && savedDraft && saved
    && isAidtInterviewConfirmed(draft.fields, entityId) && isAidtInterviewConfirmed(savedDraft.fields, entityId)
    && JSON.stringify(finding) === JSON.stringify(getAidtInterviewFinding(savedDraft, saved))
    && JSON.stringify(diagram) === JSON.stringify(readAidtSituationDiagram(savedDraft, entityId))
    && JSON.stringify(transcript) === JSON.stringify(readAidtInterviewTranscript(savedDraft.fields, entityId))
    && JSON.stringify(saved.consent) === JSON.stringify(interview.consent)
    && JSON.stringify(readAidtInterviewPhoto(draft, interview, projectId)) === JSON.stringify(readAidtInterviewPhoto(savedDraft, saved, projectId))
    && draft.fields["interviewInterpretation:" + entityId] === savedDraft.fields["interviewInterpretation:" + entityId]);
  const material = readAidtInterviewMaterials(draft.fields, entityId, projectId).find(item => item.key === transcript?.sourceKey);
  const reviewedMaterial = notesAllowed && transcript?.checked && transcript.text.trim() && transcript.locator.trim() && interview.consent?.notes
    && material && !material.reference.mime.startsWith("image/") && (!material.reference.mime.startsWith("audio/") || (audioAllowed && interview.consent.audio)) ? material : null;
  const recognized = notesAllowed && (interviewDocumentText(draft.fields, entityId) || (audioAllowed && interviewAudioText(draft.fields, entityId, projectId)));
  const quote = !observation && finding.quote.trim() && (reviewedMaterial || recognized) && transcript?.text.includes(finding.quote.trim()) ? finding.quote.trim() : "";
  const summary = observation || finding.headlineKind === "student-summary" ? finding.headline.trim() : "";
  const headline = quote || summary;
  const noteAccess = notesAllowed && (!(transcript?.nativeAudio || material?.reference.mime.startsWith("audio/")) || audioAllowed);
  const hasFinding = noteAccess && Boolean(interview.consent?.notes) && hasAidtInterviewFinding(draft, interview);
  const selectedPhoto = readAidtInterviewPhoto(draft, interview, projectId);
  const photo = photoAllowed ? selectedPhoto : undefined;
  const chatPhoto = photoAllowed && interview.consent?.photos ? finding.photoAttachment : undefined;
  const photoKey = JSON.stringify([projectId, entityId, photo?.reference, chatPhoto]);
  const photoState = image?.key === photoKey ? image.state : undefined;
  const confirmed = noteAccess && savedFinding && (!guided || observation || synthetic || Boolean(quote && (diagram || (!selectedPhoto && !finding.photoAttachment) || (photoState?.src && !photoState.failed))));
  const onImageState = (state: AidtImageAttachmentState) => setImage(previous =>
    previous?.key === photoKey && previous.state.src === state.src && previous.state.failed === state.failed
      ? previous : { key: photoKey, state },
  );
  const interpretation = draft.fields["interviewInterpretation:" + entityId];
  const frozenPhoto = Boolean(frozenSourceId && photo?.reference.artifactId === frozenSourceId);
  const frozenSource = notesAllowed && material && material.reference.artifactId === frozenSourceId && interview.consent?.notes
    && !material.reference.mime.startsWith("image/") && (!material.reference.mime.startsWith("audio/") || (audioAllowed && interview.consent.audio)) ? material.reference : null;
  const findingBody = <div className="space-y-3">
        {synthetic && <p className="text-12 text-muted-foreground">合成音频软件测试 · 非真人访谈，内容不作为真实用户证据。</p>}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          {(!confirmed || observation) && <h4 className="font-medium">{interview.code} · {observation ? "观察发现卡" : "人物发现卡"}</h4>}
          {hasFinding && <p className="text-12 text-muted-foreground">{confirmed ? "已核对" : "草稿"}</p>}
        </div>
        <div className="grid gap-3 [@container(min-width:24rem)]:grid-cols-2">
        {photo || chatPhoto ? <figure className="row-span-2 rounded-md bg-muted/30 p-2">
          {photo ? <AidtResearchMaterialPreview projectId={projectId} reference={photo.reference}
            alt={`${interview.code} 的授权${subject}照片`} onImageState={onImageState} />
            : chatPhoto && <AidtImageAttachmentPreview projectId={projectId} reference={chatPhoto} alt={`${interview.code} 的授权${subject}照片`} onState={onImageState} />}
          {interview.participantRole && <figcaption className="mt-2 break-words text-center text-13">{interview.participantRole}</figcaption>}
        </figure> : !diagram && <p className="rounded-md border border-dashed border-border px-3 py-2 text-12 text-muted-foreground">
          暂无授权照片。
        </p>}
        {diagram && <AidtSituationDiagram nodes={diagram} />}
        {hasFinding ? <>
          {headline && <div className="space-y-1">
            <p className="text-12 text-muted-foreground">{quote ? synthetic ? "合成转写摘录" : "受访者原话" : "学生概括"}</p>
            {quote
              ? <blockquote className="break-words border-l-2 border-border pl-3 text-16 font-medium">“{quote}”</blockquote>
              : <p className="whitespace-pre-wrap break-words text-16 font-medium">{summary}</p>}
          </div>}
          {!observation && !quote && <p className="text-12 text-muted-foreground">{synthetic ? "暂无已校对的合成转写摘录。" : "暂无已校对的受访者原话。"}</p>}
          <div className="space-y-1"><h5 className="text-13 font-medium">{confirmed && !observation ? "当时发生了什么 / 观察到的行为" : "具体情况"}</h5>
            <p className="whitespace-pre-wrap break-words text-13">{finding.context.trim() || "待记录具体情况。"}</p>
          </div>
          <details className="text-13 [@container(min-width:24rem)]:col-span-2">
            <summary className="cursor-pointer">发现详情与来源</summary>
            <dl>
              {quote && summary && summary !== quote && <div className="mt-2">
                <dt className="text-12 text-muted-foreground">学生概括</dt><dd className="whitespace-pre-wrap break-words">{summary}</dd>
              </div>}
              {interpretation && <div className="mt-2">
                <dt className="text-12 text-muted-foreground">学生的解释</dt><dd className="whitespace-pre-wrap break-words">{interpretation}</dd>
              </div>}
              <div className="mt-2">
                <dt className="text-12 text-muted-foreground">材料定位</dt>
                <dd className="break-words">{reviewedMaterial ? [reviewedMaterial.reference.name, transcript?.locator].filter(Boolean).join(" · ") : recognized ? recognized.name + " · " + recognized.locator : "待校对原件及位置。"}</dd>
              </div>
            </dl>
          </details>
        </> : <p className="text-13 text-muted-foreground">尚无{subject}发现。{reviewedMaterial ? "摘录已校对，请在 Chat 中说说你观察到了什么。" : ""}</p>}
        </div>
      </div>;
  return <section aria-label={`本次${subject}产物`} data-testid="aidt-interview-output" className="space-y-5">
    <h3 className="text-16 font-semibold">{observation ? interview.displayName || interview.code : aidtInterviewTitle(interview.code, interview.displayName)} · {subject}产物</h3>
    {frozenSourceId && !frozenPhoto && (frozenSource ? <AidtResearchMaterialPreview projectId={projectId} reference={frozenSource} quote={quote} /> : <p role="alert">此访谈版本无法查看该原件。</p>)}
    <section data-testid="aidt-interview-question-list" className="space-y-2">
      {guideConfirmed && !observation ? <AidtWorkshopSheet code="2-1" note={interview.code + " · 学生已确认"}>
        <AidtInterviewQuestionList adopted={interview.adopted} />
      </AidtWorkshopSheet> : <>
        <h4 className="font-medium">{observation ? "观察计划与关注点" : "访谈问题清单"}</h4>
        <p className="text-12 text-muted-foreground">{guideConfirmed ? "学生已确认" : "待确认草稿"}</p>
        <AidtInterviewQuestionList adopted={interview.adopted} observation={observation} />
      </>}
      {!displayOnly && guideConfirmed && <AidtInterviewGuideExport kind={observation ? "observation" : "interview"} scopeKey={entityId} guide={interview.original} adoptedGuide={interview.adopted} metadata={[interview.code, interview.topic].filter(Boolean).join("\n")} />}
    </section>
    <section data-testid="aidt-interview-finding" className="space-y-2 border-t border-border pt-4">
      <div ref={printable}><AidtWorkshopSheet code="2-2" confirmed={confirmed && !observation} note={interview.code + " · 已核对"}>{findingBody}</AidtWorkshopSheet></div>
      {!displayOnly && hasFinding && reviewedMaterial && !frozenSourceId && <>
        <Button variant="ghost" size="sm" aria-expanded={showSource === reviewedMaterial.key}
          onClick={() => setShowSource(showSource === reviewedMaterial.key ? null : reviewedMaterial.key)}>
          {showSource === reviewedMaterial.key ? `收起${subject}原件` : `查看${subject}原件`}
        </Button>
        {showSource === reviewedMaterial.key && <AidtResearchMaterialPreview projectId={projectId} reference={reviewedMaterial.reference} quote={quote} />}
      </>}
      {!displayOnly && confirmed && <Button variant="outline" size="sm" disabled={Boolean(photo || chatPhoto) && !photoState?.src && !photoState?.failed} onClick={async () => {
        const element = printable.current;
        if (!element) return;
        setError("");
        const document = element.cloneNode(true) as HTMLElement;
        document.querySelector("[data-aidt-sheet-wordmark]")?.replaceWith("WorkspaceX");
        document.querySelectorAll("details").forEach(detail => { detail.open = true; });
        const photoPreview = document.querySelector("figure:not([aria-label='情境示意图'])");
        if (photoPreview && photoState?.failed) photoPreview.textContent = "授权照片暂不可读取。";
        photoPreview?.querySelector("details")?.remove();
        photoPreview?.querySelector("a[download]")?.remove();
        const printedPhoto = document.querySelector<HTMLImageElement>("figure img");
        if (printedPhoto) printedPhoto.style.cssText = "max-width:100%;max-height:70mm;object-fit:contain";
        try { await previewAidtPdf(document, interview.code + (observation ? " 观察发现卡" : " 人物发现卡"), {
          isCurrent: () => printable.current === element && draft === live.current.draft && savedDraft === live.current.savedDraft
            && projectId === live.current.projectId && entityId === live.current.entityId && photoAllowed === live.current.photoAllowed
            && notesAllowed === live.current.notesAllowed && audioAllowed === live.current.audioAllowed,
        }); }
        catch { setError("打印预览未能打开，请重试。"); }
      }}>{observation ? "导出观察发现卡 PDF" : "导出人物发现卡 PDF"}</Button>}
      {error && <p role="alert">{error}</p>}
    </section>
  </section>;
}
