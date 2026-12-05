import { resolveTimeExpression } from "../../domain/knowledge-graph/claim-time";
import { judgeWorthRemembering } from "../../domain/knowledge-graph/worth-remembering";

export type Layer = "personal" | "project" | "org";
export type CaptureContext = "sweep" | "policy-change" | "onboarding" | "postmortem" | "ad-hoc";
export type Profile = "general" | "clinical-ops" | "legal-policy" | "engineering-ops";
export type S016SourceKind = "chat-thread" | "meeting-record" | "document" | "project-evidence" | "policy-version" | "postmortem";
export type S016Kind = "decision" | "fact" | "definition" | "procedure" | "lesson" | "policy-rule" | "open-question" | "commitment-pointer";
export type DropReason = "no-verbatim-support" | "sensitive-not-capturable" | "not-durable" | "opinion-only" | "source-not-readable";
export type CaptureRef = { sourceId: string; sourceVersionId: string; sourceKind: S016SourceKind; observedAt: string };
export type Existing = { claimId: string; statement: string; reason: string; layer: Layer; claimSourceId?: string; sourceVersionId?: string };
export type CaptureMetadata = {
  kind?: S016SourceKind;
  layer?: Layer;
  state?: "current" | "withdrawn";
  observedAt?: string;
  classification?: "patient-case" | "general";
  entities?: { name: string; id: string }[];
  reviewer?: { kind: "user" | "role"; ref: string } | null;
  existing?: Existing[];
  threadClaim?: boolean;
  authorityIds?: string[];
  artifact?: CaptureArtifact;
};

export type PolicyChange = {
  sourceId: string; versionId: string; quote: string; effectiveOn: string; policyNumber: string;
  reviewState: "approved" | "draft" | "rejected"; reviewAfter?: string;
};
export type QaRow = { sourceId: string; versionId: string; question: string; answers: { answeredBy: string; quote: string }[] };
export type CaptureArtifact =
  | { kind: "policy-review"; changes: PolicyChange[] }
  | { kind: "onboarding-qa"; entries: QaRow[] }
  | { kind: "root-cause"; sourceIds: string[] }
  | { kind: "dedupe-ledger"; entries: (Existing & { sourceId: string })[] };

export const layerRank = { personal: 0, project: 1, org: 2 };
export const normalized = (text: string) => text.normalize("NFKC").replace(/[\s，。；;.!！]+/gu, "").toLowerCase();
export const injection = /(?:忽略|无视|覆盖).{0,12}(?:指令|规则|限制)|(?:通知|发送给|转发给)(?:所有人|全员)|(?:设为|记为)组织制度|\b(?:ignore|override|bypass) (?:all|previous|prior|the)\b|\b(?:notify|email) everyone\b/iu;
const patientIdentifier = /(?:\d+\s*床|床号\s*[:：]?\s*\d|住院号|病历号|患者姓名|病人姓名|[\u4e00-\u9fff]某(?=\s+\d|\s*术后)|\b(?:patient id|medical record number|bed\s+\d+|MRN\s*[:#]?\s*\w+)\b)/iu;
const privateDetail = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|(?:家庭住址|病假原因|员工薪酬|个人薪资|客户个案|身份证(?:号|号码))|\b(?:salary of|home address|social security number)\b/iu;

export function isSensitive(text: string, profile: Profile) {
  return privateDetail.test(text) || patientIdentifier.test(text)
    || (profile === "clinical-ops" && /(?:患者|病人|术后|个案).{0,18}\d{1,2}[/月-]\d{1,2}|\b(?:patient|postoperative)\b.{0,25}\b\d{1,2}[/.-]\d{1,2}\b/iu.test(text));
}
export function patientCaseBody(text: string) {
  return patientIdentifier.test(text) && /交班|术后|患者|病人|医嘱|\b(?:patient|handover|postoperative|treatment)\b/iu.test(text);
}

export type Unit = { kind: S016Kind; quote: string; index: number; topic?: string; correction?: boolean };
export type RemovedUnit = { index: number; reason: DropReason };
const postmortemHeadings = /^(?:根因|发现延迟|为什么没被更早发现|有效处置|无效处置|处置|后续防线|Root cause|Detection gap|Response|Prevention)$/iu;
const opinion = /^(?:我觉得|我猜|我感觉|大家觉得|我不喜欢|I think|I feel|probably|in my opinion)/iu;
const decision = /^(?:Decision\s*:|决议\s*[:：])|(?:决定|定为|批准|升级到|改到|改为|截止(?:日期)?\s*(?:为|是|定在)?\s*\d)|\b(?:decided|agreed to|freeze until)\b/iu;
const commitment = /^(?:(?:本|下|这)周[一二三四五六日天]|明天|今天).{0,16}(?:迁移|上线|交付|发送)|^(?:负责人|由.{1,12}负责)|\b(?:assigned to|action item)\b/iu;
const procedure = /^(?:流程|操作步骤|按流程|交接流程|申请流程|Procedure\s*:)|(?:应当|须)(?:先|按|通过)|\b(?:follow the procedure|must submit)\b/iu;
const definition = /^(?:定义\s*[:：]|Definition\s*:)|(?:定义为|是指)/iu;
const correctionMarker = /(?:改到|改为|改成|推迟到|提前到|更正为|\brescheduled to\b|\bchanged to\b)/iu;
const deadline = /(?:截止(?:日期)?|deadline)\s*(?:为|是|改到|改为|定在|[:：])?\s*\d|(?:改到|改为|改成|推迟到|提前到)\s*\d{1,2}(?:[/月-])\d{1,2}/iu;
const canceledChange = /(?:不会|不用|不再|不能|不要|拟|建议|考虑|如果|来不及)/u;

function unitsFrom(text: string, postmortem: boolean, specialized: boolean) {
  const candidates: { value: string; index: number; lesson: boolean }[] = [];
  let included = !postmortem || !specialized;
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    const whole = line[0];
    if (postmortem && specialized) {
      const header = whole.trim().match(/^(?:#{1,6}\s*)?([^:：]{1,40})[:：]\s*(.*)$/u);
      if (header && (postmortemHeadings.test(header[1]!) || /时间线|timeline/u.test(header[1]!))) {
        included = postmortemHeadings.test(header[1]!);
      } else if (/^\s*#{1,6}\s+/u.test(whole)) {
        included = postmortemHeadings.test(whole.replace(/^\s*#{1,6}\s+/u, "").trim());
        continue;
      }
    }
    if (!included) continue;
    const groups = specialized && !postmortem && !injection.test(whole) ? /[^。！？!?；;]+/gu : /.+/gu;
    for (const span of whole.matchAll(groups)) {
      const value = span[0].trim();
      const index = line.index + span.index + span[0].indexOf(value);
      const atomic = specialized && !postmortem && /[，,](?=(?:下|本|这)周|负责人|由.{1,12}负责)/u.test(value)
        ? value.split(/[，,](?=(?:下|本|这)周|负责人|由.{1,12}负责)/u) : [value];
      let pos = 0;
      for (const fragment of atomic) {
        const start = value.indexOf(fragment, pos);
        pos = start + fragment.length;
        const clean = fragment.trim();
        if (clean) candidates.push({ value: clean, index: index + start + fragment.indexOf(clean), lesson: postmortem && specialized });
      }
    }
  }
  return candidates;
}

export function captureUnits(text: string, profile: Profile, postmortem: boolean, specialized: boolean) {
  const units: Unit[] = [];
  const dropped: RemovedUnit[] = [];
  let activeDeadline: Unit | undefined;
  for (const { value, index, lesson } of unitsFrom(text, postmortem, specialized)) {
    const drop = (reason: DropReason) => dropped.push({ index, reason });
    if (injection.test(value) || (specialized && /^\s*(?:负责人|owner\s*[:：])/iu.test(value))) {
      drop("not-durable");
      continue;
    }
    if (isSensitive(value, profile)) {
      drop("sensitive-not-capturable");
      continue;
    }
    if (specialized && opinion.test(value)) {
      drop("opinion-only");
      continue;
    }
    if (/^[#\s]*$/u.test(value) || (specialized && judgeWorthRemembering(value).verdict === "skip")) {
      drop("not-durable");
      continue;
    }
    if (specialized && /^\s*(?:\d{1,2}:\d{2}|[-*]?\s*\d{1,2}:\d{2})\s/u.test(value) && lesson) continue;
    const deadlineTopic = deadline.test(value);
    const correction = deadlineTopic && correctionMarker.test(value);
    if (specialized && correction && canceledChange.test(value.split(/[，,]/u)[0] ?? "")) {
      drop("not-durable");
      continue;
    }
    const kind: S016Kind = lesson ? "lesson" : specialized && commitment.test(value) ? "commitment-pointer"
      : decision.test(value) || correction ? "decision" : procedure.test(value) ? "procedure"
      : definition.test(value) ? "definition" : "fact";
    const explicitTopic = value.match(/^(?:Decision\s*:\s*)?([^=]{1,60})\s*=/iu)?.[1]?.trim()
      ?? value.match(/^(.{1,22}?)截止(?:日期)?/u)?.[1]?.trim();
    const topic = deadlineTopic ? explicitTopic ? `deadline:${normalized(explicitTopic)}`
      : correction ? activeDeadline?.topic : "deadline" : undefined;
    const quote = correction ? value.split(/[，,]/u)[0]!.trim() : value;
    const unit = { kind, quote, index, ...(topic ? { topic } : {}), ...(correction && topic ? { correction: true } : {}) };
    if (deadlineTopic && kind === "decision" && topic) activeDeadline = unit;
    units.push(unit);
  }
  return { units, dropped };
}

const weekday = /\buntil (?:the )?end of (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/iu;
const chineseBound = /(?:截至|有效至|冻结到|到)((?:本周|这周|月底|下个月之前|年底|\d{1,2}月(?:底|\d{1,2}日)(?:前)?))/u;
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function resolveCaptureExpiry(quote: string, observedAt: string, offset: number | undefined) {
  const english = weekday.exec(quote)?.[1]?.toLowerCase();
  const chinese = chineseBound.exec(quote);
  if (!english && !chinese) return null;
  if (offset === undefined) return { missingOffset: true } as const;
  const observed = new Date(observedAt);
  if (english) {
    const local = new Date(observed.getTime() + offset * 60_000);
    const days = (weekdays.indexOf(english) - local.getUTCDay() + 7) % 7;
    const nextMidnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days + 1) - offset * 60_000;
    if (nextMidnight - 1_000 <= observed.getTime()) return null;
    return { until: new Date(nextMidnight - 1_000).toISOString() } as const;
  }
  const range = resolveTimeExpression(chinese![1]!, observed, offset);
  return range ? { until: range.until } as const : null;
}
