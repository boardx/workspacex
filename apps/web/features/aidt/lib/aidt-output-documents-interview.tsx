import { AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX } from "@repo/contracts/aidt-test-research";
import { readAidtSituationDiagram } from "@repo/contracts/aidt-workshop/aidt-situation-diagram";
import { AidtNativeTranscript } from "../components/aidt-native-transcript";
import { AidtSituationDiagram } from "../components/aidt-situation-diagram";
import { interviewQuestionColumns } from "@repo/contracts/aidt-workshop/interview-outline";
import { AidtResearchMaterialPreview } from "../components/aidt-research-material";
import { getAidtInterviewFinding, interviewDocumentText, interviewAudioText, isAidtObservation, readAidtInterviewMaterials, readAidtInterviewPhoto, readAidtInterviewTranscript } from "./aidt-interviews";
import { hasAidtGuideArtifact } from "./aidt-guide-artifact";
import { readPreparedAidtInterview } from "./aidt-output-documents-preparation";
import { OutputImage, OutputNotes } from "./aidt-output-documents-media";
import { outputDocument, type AidtOutputDocumentInput } from "./aidt-output-documents-model";

export async function interviewDocuments({ stage, entityId, sessionToken }: AidtOutputDocumentInput) {
  const { projectId, content: { draft } } = stage;
  const interview = readPreparedAidtInterview(stage, entityId);
  if (!interview) return [];
  const observation = isAidtObservation(interview);
  const subject = observation ? "观察" : "访谈";
  const synthetic = Object.hasOwn(draft.fields, AIDT_INTERVIEW_SYNTHETIC_ASR_PREFIX + entityId);
  const [primary, secondary] = interviewQuestionColumns(interview.adopted);
  const guide = outputDocument("2-1", observation ? "观察计划与关注点" : "访谈提纲", {
    primary: observation ? interview.adopted : primary?.items.map((text, i) => `${i + 1}. ${text}`).join("\n"), secondary: observation ? "" : secondary?.items.map((text, i) => `${i + 1}. ${text}`).join("\n"),
  }, { footnote: [interview.code, interview.displayName, interview.topic].filter(Boolean).join(" · "),
    ...(observation ? { labels: { primary: "观察计划", secondary: "补充关注点" } } : {}) });

  if (!interview.consent?.notes || !await hasAidtGuideArtifact(stage, 2, entityId)) return [guide];
  const finding = getAidtInterviewFinding(draft, interview);
  const transcript = readAidtInterviewTranscript(draft.fields, entityId);
  const original = readAidtInterviewMaterials(draft.fields, entityId, projectId).find(item => item.key === transcript?.sourceKey);
  const recognized = interviewDocumentText(draft.fields, entityId) ?? interviewAudioText(draft.fields, entityId, projectId);
  if (!transcript || (!recognized && (!original || !transcript.checked || !transcript.locator.trim() || !transcript.text.trim()
    || original.reference.mime.startsWith("image/") || (original.reference.mime.startsWith("audio/") && !interview.consent.audio)))) return [guide];
  const quote = !observation && transcript.text.includes(finding.quote.trim()) ? finding.quote.trim() : "";
  const headline = finding.headlineKind === "student-summary" ? finding.headline.trim() : "";
  const photo = readAidtInterviewPhoto(draft, interview, projectId);
  const attachment = interview.consent.photos ? finding.photoAttachment : undefined;
  const diagram = readAidtSituationDiagram(draft, entityId);
  const label = synthetic ? "合成转写摘录" : "受访者原话";
  const media = (photo || attachment || diagram) ? { photo: <>
    {(photo || attachment) && <OutputImage projectId={projectId} reference={photo?.reference} attachment={attachment}
      alt={interview.code + " 的授权" + subject + "照片"} />}
    {diagram && <AidtSituationDiagram nodes={diagram} />}
  </> } : undefined;
  return [guide, outputDocument("2-2", observation ? "观察发现卡" : "人物发现卡", {
    photo: "", quote: observation ? transcript.text : quote, scene: finding.context, behavior: headline,
  }, {
    media, readOnlyKeys: ["photo"], evidenceKeys: ["quote"],
    labels: observation ? { quote: "观察记录摘录", behavior: "观察发现" } : { quote: label, behavior: "学生概括 / 观察到的行为" },
    footnote: [interview.code, interview.participantRole, synthetic && "合成音频软件测试 · 非真人访谈，内容不作为真实用户证据。"].filter(Boolean).join(" · "),
    details: <OutputNotes title="发现详情与来源" rows={[
      [label, quote], ["摘录", transcript.text], ["材料定位", (original?.reference.name ?? recognized?.name) + " · " + transcript.locator],
      ["学生的解释", draft.fields["interviewInterpretation:" + entityId]],
    ]}>{original && <details><summary className="cursor-pointer">查看{subject}原件</summary>
      <AidtResearchMaterialPreview projectId={projectId} reference={original.reference} quote={quote || undefined} /></details>}
      {transcript.nativeAudio && sessionToken && <AidtNativeTranscript projectId={projectId} entityId={entityId} sessionToken={sessionToken}
        name={transcript.nativeAudio.name} hash={transcript.nativeAudio.transcriptHash} />}</OutputNotes>,
  })];
}
