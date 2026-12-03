import { hasAidtInterviewSyntheticAsr } from "@repo/contracts/aidt-test-research";
import {
  interviewDocumentText, interviewAudioText, readAidtInterviewPhoto, isAidtInterviewArchived, readAidtInterviewMaterials, readAidtInterviews, readAidtInterviewTranscript,
  type AidtInterview, type AidtInterviewTranscript,
} from "./aidt-interviews";
import type { AidtUiStageDraft } from "./aidt-ui-drafts";

export const materialConsentScopes = { notes: "共享文字记录", photos: "共享照片", audio: "共享原始录音", capture: "在此录音", asr: "在线转写" } as const;
type Scope = keyof typeof materialConsentScopes;
const scopes = Object.keys(materialConsentScopes) as Scope[];

export function materialConsentLabels(consent: AidtInterview["consent"]) {
  return scopes.filter(scope => consent?.[scope]).map(scope => materialConsentScopes[scope]);
}

type ConsentEdit = { enabled: boolean; changed: Scope[]; exclusive?: boolean; notesOnly?: boolean };
const scopeAliases: Record<string, Scope> = {
  共享文字访谈记录: "notes", 共享文字笔记: "notes", 共享访谈笔记: "notes", 分享文字记录: "notes",
  共享观察记录: "notes", 共享观察笔记: "notes", 共享现场照片: "photos", 共享访谈照片: "photos", 共享原始音频: "audio", 现场录音: "capture", 使用在线转写服务: "asr",
};
function permissionScope(name: string) {
  return scopes.find(key => materialConsentScopes[key] === name) ?? (Object.hasOwn(scopeAliases, name) ? scopeAliases[name] : undefined);
}

/** Only a whole affirmative statement can grant permissions. Personal note-taking and
 * recording are separate from sharing an original with other project members. */
export function parseMaterialConsent(text: string): ConsentEdit | null {
  const value = text.trim().replace(/[。！!]+$/u, "");
  if (/[？?]/u.test(value)) return null;
  const declaration = value.replace(/^(?:受访者|对方|被访者)(?:表示)?/u, "");
  if (/^(?:撤销|撤回|取消|拒绝)(?:全部|所有)(?:材料)?授权$/u.test(declaration)) return { enabled: false, changed: scopes };
  if (/^(?:只|仅)(?:允许|同意)(?:我(?:们)?)?(?:记笔记|做笔记|记录笔记)$/u.test(declaration)) {
    return { enabled: false, changed: scopes, notesOnly: true };
  }
  const match = /^(已获授权|撤回授权|撤销授权)[：:]\s*(.+)$/u.exec(value);
  const natural = match ? null : /^(只|仅)?(已同意|已允许|同意|允许|不同意|未同意|拒绝|不允许|撤回|撤销)(?:我(?:们)?)?(.+?)$/u.exec(declaration);
  if (!match && !natural) return null;
  const enabled = match ? match[1] === "已获授权" : /^(已同意|已允许|同意|允许)$/u.test(natural![2]!);
  const list = match ? match[2]! : natural![3]!.replace(/的授权$/u, "");
  if (!enabled && list === "全部") return { enabled, changed: scopes };
  const changed = list.split(/[、，,]|以及|和/u).map(part => permissionScope(part.trim()));
  if (changed.some(key => !key)) {
    if (!match) return null;
    throw new Error("请按实际情况列出授权项，用顿号分开：" + Object.values(materialConsentScopes).join("、") + "。");
  }
  return { enabled, changed: changed as Scope[], exclusive: Boolean(natural && natural[1]) };
}

export function interviewPhotoCommand(text: string) {
  const value = text.trim().replace(/[。！!]+$/u, "");
  if (/^(?:有照片|我有(?:现场)?照片|上传(?:现场|访谈)?照片)$/u.test(value)) return "upload";
  if (/^(?:没有照片|无照片|跳过(?:照片)?|不上传照片)$/u.test(value)) return "skip";
  if (/^(?:请|帮我)?(?:生成|绘制)(?:一张)?(?:情境|访谈)?示意图$/u.test(value)) return "diagram";
}

export function interviewDirectCommand(text: string) {
  const value = text.trim().replace(/[。！!]+$/u, "");
  if (["开始录音", "开始录音并转写", "停止录音", "保存录音"].includes(value)) return "recording";
  if (interviewPhotoCommand(value)) return "photoChoice";
  if (/^(?:请|直接)?确认(?:这张|本次|这份)?(?:人物)?发现卡$/u.test(value)) return "confirmFinding";
  if (/^(?:请|帮我)?(?:用(?:本次|这次)?访谈(?:的)?录音)?(?:整理|生成)(?:一张|这张)?发现卡$/u.test(value)) return "prepareFinding";
  if (/^填写[：:]\s*\S/u.test(value)) return "fillField";
  if (/^(?:请)?(?:返回|回到|退回|回退)(?:上一步|上一题|上一项)$|^(?:先)?跳过这(?:一题|一项|个问题)$/u.test(value)) return "navigation";
  if (value === "核对发现卡") return "reviewFinding";
  if (/^(?:用(?:现有|当前)材料)?直接结束(?:本轮)?$/u.test(value)) return "endDirect";
  if (value === "继续补充") return "resume";
  if (/^(?:确认提纲|确认访谈提纲|确认观察计划)$/u.test(value)) return "confirmOutline";
  if (value === "确认") return "confirm";
  if (/^(?:使用|选择)(?:原件|材料)[：:\s]*\d+$/u.test(value)) return "selectSource";
}

export function isAidtRawMaterialCommand(text: string) {
  return /^(?:原文|访谈笔记|访谈记录|观察笔记|摘录|定位)[：:]/u.test(text.trim());
}

/** These commands reduce access or stop capture before a new model run is admitted. */
export function isAidtProtectiveMaterialCommand(text: string) {
  if (text.trim() === "停止录音") return true;
  try {
    const edit = parseMaterialConsent(text);
    return !!edit && (!edit.enabled || !!edit.exclusive);
  } catch { return false; }
}

export function updateMaterialConsent(consent: AidtInterview["consent"], edit: ConsentEdit) {
  const flags = { notes: !!consent?.notes, photos: !!consent?.photos, audio: !!consent?.audio,
    capture: !!consent?.capture, asr: !!consent?.asr };
  if (edit.exclusive) for (const scope of scopes) flags[scope] = false;
  for (const scope of edit.changed) flags[scope] = edit.enabled;
  if (edit.enabled && ((!flags.audio && flags.capture) || (!flags.capture && flags.asr))) {
    throw new Error("在此录音需要先获准共享原始录音，在线转写还需获准在此录音。请只记录实际获得的各项授权。");
  }
  flags.capture &&= flags.audio;
  flags.asr &&= flags.capture;
  if (scopes.every(scope => flags[scope] === !!consent?.[scope])) return consent;
  if (!flags.notes && !flags.photos && !flags.audio) return null;
  return { ...flags, observedAt: new Date().toISOString() };
}

export function consentForMime(consent: AidtInterview["consent"], mime: string) {
  return !!(mime.startsWith("audio/") ? consent?.audio : mime.startsWith("image/") ? consent?.photos : consent?.notes);
}

export function interviewMaterialState(draft: AidtUiStageDraft, id: string, projectId: string) {
  const interview = readAidtInterviews(draft.fields).find(item => item.id === id);
  if (!interview || hasAidtInterviewSyntheticAsr(draft.fields, id) || isAidtInterviewArchived(draft.fields, id)) return null;
  const materials = readAidtInterviewMaterials(draft.fields, id, projectId).filter(({ reference }) => consentForMime(interview.consent, reference.mime));
  const saved = interview.consent?.notes ? readAidtInterviewTranscript(draft.fields, id) : null;
  const source = materials.find(item => item.key === saved?.sourceKey && !item.reference.mime.startsWith("image/"));
  const recognized = interviewAudioText(draft.fields, id, projectId) ?? interviewDocumentText(draft.fields, id);
  const transcript = source || recognized ? saved : null;
  const photo = readAidtInterviewPhoto(draft, interview, projectId)
    || (interview.consent?.photos && draft.discoveryCards?.find(card => card.id === id)?.photoAttachment);
  return { interview, materials, source, transcript, photo, recognized };
}

export const materialConsentHelp = (observation: boolean) => (observation ? "请核对现场材料的共享授权后回复，" : "请根据受访者的实际授权回复，") + "例如「已获授权：共享文字记录」。可选范围为共享文字记录、共享照片、共享原始录音、在此录音、在线转写。共享的原件会保存到项目，组织内有相应权限的成员可读取。可回复「撤回授权：共享文字记录」或「撤回授权：全部」。";

export function nextMaterialPrompt(state: NonNullable<ReturnType<typeof interviewMaterialState>>) {
  if (!state.interview.guideConfirmed) return null;
  const observation = state.interview.kind === "observation";
  if (!observation && !state.transcript) return "用提纲开展访谈。已有录音时，点对话框的回形针上传录音并发送；现在访谈可点「开始录音」。录音将转为访谈文字，也可以粘贴「原文：」和访谈记录。";
  if (!state.interview.consent?.notes) return materialConsentHelp(observation);
  if (!state.transcript) return observation
    ? "请附上现场观察笔记，或发送「原文：」并粘贴观察记录，包括时间、场景和实际看到的行为。"
    : "请附上访谈原件，或发送「原文：」并粘贴真实访谈记录。";
  if (!observation && !state.photo && !state.interview.photoChoice) return "有访谈现场照片吗？已获得共享照片授权时可直接在聊天中附上照片，也可回复「跳过照片」或「生成情境示意图」。";
  if (state.recognized) return null;
  if (!state.transcript.locator) return "这段摘录在原件的什么位置？请回复时间点、页码或段落。";
  if (!state.transcript.text) return "请按原件输入这个位置的摘录。";
  if (!state.transcript.checked) return "请对照原件核对上面的定位和摘录。无误请回复「已对照原件校对」，也可用「定位：」或「摘录：」更正。";
  return null;
}

export function materialClarification(text: string, current: AidtInterviewTranscript) {
  if (/^(定位|摘录)[：:]/u.test(text)) return;
  if (/^(?:请问)?(?:我(?:们)?(?:现在|接下来)?(?:要|该|应该)?做什么|下一步(?:怎么做|做什么|是什么)?|接下来(?:怎么做|做什么)?|然后呢|怎么操作)[？?。！!]*$/u.test(text.trim())) {
    if (!current.locator) return "请先发送这段话在原件里的位置，如「第 3 段」或「01:42」。";
    if (!current.text) return "请把这个位置的原文粘贴到输入框。";
    if (!current.checked) return "请对照原件核对上面的定位和摘录，无误后回复「已对照原件校对」。";
    return "请从已校对摘录中选一句受访者原话，输入「受访者原话：」加原句，再描述当时的情境。";
  }
  if (current.locator && current.text) return;
  if (!/[？?]$/u.test(text) && !/^(?:什么是|请问|怎么填写|如何填写|定位是什么意思)/u.test(text)) return;
  return !current.locator ? "定位是让人能在原件中找到这段摘录的位置，如第 3 段或 01:42。请发送实际位置。"
    : "摘录是定位处的原文。可发送「摘录：」加原句，包括原句中的问号。";
}

export function transcriptReply(text: string, current: AidtInterviewTranscript) {
  if (/^(?:我(?:们)?(?:确认)?)?已(?:经)?对照(?:原件|原文|原始材料)(?:校对|核对)(?:无误|过了|完成)?[。！!]?$/u.test(text)) {
    if (!current.locator.trim() || !current.text.trim()) throw new Error("请先给出原件定位和摘录，再确认校对。");
    return { ...current, checked: true };
  }
  const explicit = /^(定位|摘录)[：:]\s*([\s\S]*)$/u.exec(text);
  const field = explicit ? explicit[1] === "定位" ? "locator" : "text"
    : !current.locator ? "locator" : !current.text ? "text" : null;
  if (!field) return null;
  const value = (explicit ? explicit[2]! : text).trim();
  const limit = field === "locator" ? 120 : 1700;
  if (!value || value.length > limit) throw new Error(`请提供 1 至 ${limit} 字的${field === "locator" ? "原件定位" : "真实摘录"}。`);
  return { ...current, [field]: value, checked: false };
}
