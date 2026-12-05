import { safeText } from "./s064-context";
import { assertionCeilings } from "./s064-types";
import { canonical, relevant } from "./s065-policy";
import type { Criterion, DraftContext, Requirement, Rationale, S067Snapshot } from "./s067-types";

const vagueZh = /快速|及时|友好|直观|合理|大量|尽量/u;
const vagueEn = /\b(?:fast|quick|user-friendly|intuitive|seamless|reasonable|many)\b/iu;
export const isVague = (text: string, zh: boolean) => (zh ? vagueZh : vagueEn).test(text);
export const implementation = /(?:\/api(?:\/[^\s，。；]+)+)|(?:\b(?:users|accounts|events)\s*(?:表|table)\b)|(?:\b(?:React|Vue|Next\.js|Redux|Prisma|PostgreSQL|Redis|SQL)\b)|(?:\b\d+\s*(?:px|rem)\b)|(?:#[a-f\d]{3,8}\b)|(?:数据库表|下拉框|弹窗|按钮|\b(?:dropdown|modal|button)\b)/iu;
const implementationTerms = /\/api(?:\/[^\s，。；]+)+|\b(?:users|accounts|events)\s*(?:表|table)|onboarding_seen|\b(?:React|Vue|Next\.js|Redux|Prisma|PostgreSQL|Redis|SQL)\b|\d+\s*(?:px|rem)|#[a-f\d]{3,8}\b|数据库表|下拉框|弹窗|按钮|\b(?:dropdown|modal|button)\b/giu;
export const requiresNegative = /权限|授权|敏感|数据导出|个人数据|访问|校验|格式|第三方|外部依赖|身份|受限|隐私|\b(?:authoriz|permission|access|validat|third.party|dependenc|privacy|personal data|identity)\w*/iu;
const normative = /^(?:必须|应当|可以|MUST|SHOULD|MAY)\s*/iu;
const priorityClaim = /\b(?:P[0-3]|priority\s*[:=])\b|\bREQ-\d+\s*(?:设为|改为|set to)\s*(?:must|should|could|wont)/iu;

export function splitBehaviors(value: string) {
  return value.split(/\r?\n|[；;]|(?:并且?|和|以及)(?=删除|导出|验证|发送|保存|下载|推荐|展示|查看|取消|确认|支持|标记|归档|返回|新增|添加|增加)|\s+and\s+(?=(?:delete|export|validate|send|save|download|recommend|display|view|cancel|confirm|archive|return|provide)\b)/iu)
    .map(text => text.trim().replace(/^[\s，,。.:：-]+|[\s，,。.!?！？]+$/gu, "")).filter(text => text && safeText(text) && !priorityClaim.test(text));
}

type Behavior = { text: string; cue: string; outcome: string; rejected?: string; timePending: boolean };
function behaviorFor(intent: string, context: DraftContext): Behavior {
  const { actor, zh } = context;
  const safe = intent.trim().replace(normative, "");
  const template = (textZh: string, textEn: string, cueZh: string, cueEn: string, outZh: string, outEn: string, badZh?: string, badEn?: string, timePending = false) =>
    ({ text: zh ? textZh : textEn, cue: zh ? cueZh : cueEn, outcome: zh ? outZh : outEn, rejected: zh ? badZh : badEn, timePending });
  const personal = /个人数据|我的数据|自己.{0,6}数据|\b(?:my|personal|own|their) data\b/iu.test(safe);
  const format = /\b(?:PDF|CSV|XLSX|JSON)\b/iu.exec(safe)?.[0]?.toUpperCase();
  if (/(?:导出|\bexport\b)/iu.test(safe)) {
    const subject = format ? (zh ? `${format} 文件` : `a ${format} file`) : (zh ? "自己的数据副本" : "a copy of their own data");
    return template(
      `${actor}发起导出时，必须能取得${subject}`, `When ${actor} request an export, they MUST receive ${subject}`,
      "发起已授权的导出", "submit an authorized export request", `可取得${subject}`, `they receive ${subject}`,
      "未获授权时不返回他人数据", "the response does not include another person’s data",
    );
  }
  if (/(?:删除|\bdelete\b)/iu.test(safe) && (personal || !format)) return template(
    `${actor}提交个人数据删除请求时，必须能查看删除请求状态`, `When ${actor} request deletion of their own data, they MUST be able to view the request status`,
    "发起已授权的删除请求", "submit an authorized deletion request", "删除请求显示已受理状态", "the request is shown as received",
    "未获授权时不创建他人数据的删除请求", "no deletion request is created for another person’s data",
  );
  if (/推荐|\brecommend/iu.test(safe)) return template(
    `${actor}符合推荐条件时，必须能看到根据浏览记录推荐的文档`, `When ${actor} meet the recommendation conditions, they MUST see documents suggested from viewing history`,
    "查看相关推荐", "check the relevant recommendations", "结果区域显示至少一项符合当前浏览记录的文档", "the results include a document relevant to the current viewing history",
    "不具备查看许可时不显示访问受限的文档", "restricted documents are omitted if the user lacks access",
  );
  if (/搜索|查询|\bsearch\b/iu.test(safe)) {
    const duration = context.constraints.flatMap(rule => /(?:搜索|search).{0,30}?(\d+(?:\.\d+)?)\s*(秒|毫秒|ms|seconds?|s)/iu
      .exec(rule.text)?.slice(1, 3).join(" ") ?? [])[0];
    return template(
      `${actor}提交有效搜索时，必须能看到匹配的结果`, `When ${actor} submit a valid search, they MUST see matching results`,
      "提交有匹配记录的查询", "submit a query with known matches",
      duration ? `在 ${duration} 内显示首屏匹配结果` : "首屏显示匹配的结果列表",
      duration ? `the first matching results appear within ${duration}` : "the first screen displays matching results",
      "查询校验失败时显示输入错误，结果保持不变", "invalid input is flagged and the results remain unchanged", isVague(safe, zh) && !duration,
    );
  }
  if (/onboarding_seen|入职.{0,12}(?:标记|状态)|mark.{0,15}onboarding|onboarding.{0,15}completion/iu.test(safe)) return template(
    `${actor}完成入职步骤时，必须能查看已完成状态`, `When ${actor} finish the onboarding step, they MUST see its completed status`,
    "完成当前入职步骤", "complete the current onboarding step", "该步骤显示已完成", "the step is shown as completed",
  );
  if (/入职.{0,14}文档|团队文档|\bonboarding (?:docs|documents|guide)|team docs/iu.test(safe)) return template(
    `${actor}进入团队空间时，必须能找到入职文档`, `When ${actor} enter the team space, they MUST be able to find onboarding documents`,
    "在团队空间查找入职资料", "look for onboarding material in the team space", "查找结果包含可读取的入职文档", "the results include a readable onboarding document",
    "没有文档读取权限时不展示该文档正文", "the document body is withheld if the member lacks read permission",
  );
  const cleaned = safe.replace(implementationTerms, "").replace(/快速|及时|友好|直观|合理|大量|尽量|\b(?:fast|quick|user-friendly|intuitive|seamless|reasonable|many)\b/giu, "")
    .replace(/^(?:支持|新增|提供|实现|在|add|enable|provide)\s*/iu, "").trim();
  const action = cleaned.length >= 2 ? cleaned : (zh ? "核对当前任务处理结果" : "check the current task result");
  const negative = requiresNegative.test(safe);
  return template(
    `${actor}处理相关任务时，必须能${action}`, `When ${actor} handle the relevant task, they MUST be able to ${action}`,
    `发起“${action}”这一操作`, `submit the “${action}” operation`, `操作成功，结果显示已完成并可查看`, `the operation succeeds and the completed result is available for inspection`,
    negative ? "权限、输入格式或外部依赖不满足时拒绝操作，并保留原状态" : undefined,
    negative ? "if authorization, validation, or the external dependency fails, the operation is rejected and the prior state is preserved" : undefined,
  );
}

function rationaleFor(intent: string, context: DraftContext): Rationale {
  const linked = context.evidence.filter(row => relevant(row.finding.claim, intent));
  if (linked.length) return { kind: "evidence", findingIds: linked.map(row => row.id),
    ceiling: assertionCeilings.find(ceiling => linked.some(row => row.finding.assertionCeiling === ceiling)) ?? "hypothesis-only" };
  const struggle = context.struggles.findIndex(row => row.grounding.kind === "evidence" && relevant(row.text, intent));
  return struggle >= 0 ? { kind: "frame-struggle", index: struggle } : { kind: "assumption" };
}

function storyFor(source: string) {
  const zh = /^作为\s*([^，,]+)[，,]\s*我想\s*(.+?)[，,]\s*以便\s*(.*)$/u.exec(source);
  const en = /^as (?:a |an )?([^,]+),\s*i want\s*(.+?),\s*so that\s*(.*)$/iu.exec(source);
  const story = zh ?? en;
  if (!story) return undefined;
  const [, actor = "", ability = "", benefit = ""] = story;
  return { text: source, check: { specificActor: !/^(?:用户|user|users)$/iu.test(actor.trim()), noUiWidget: !implementation.test(ability),
    hasBenefit: !!benefit.trim() && !/方便开发|for (?:the )?developers/iu.test(benefit), notInternal: !/工程|我们团队|engineering|our team/iu.test(actor), small: splitBehaviors(ability).length <= 3 } };
}

export function designRequirement(intent: string, id: string, context: DraftContext, start = 1) {
  const behavior = behaviorFor(intent, context);
  const { actor, zh } = context;
  const rationale = rationaleFor(intent, context);
  const given = zh ? `${actor}具备相应操作许可且已有可验证的任务记录` : `${actor} have permission and a verifiable task record`;
  const acceptance: Criterion[] = [{ criterionId: `${id}.AC${start}`, given, when: behavior.cue, then: behavior.outcome, polarity: "positive", verifiableBy: "e2e" }];
  if (behavior.rejected) acceptance.push({
    criterionId: `${id}.AC${start + 1}`, given: zh ? "调用缺少权限、有效输入或满足外部前置条件" : "The request lacks permission, valid input, or an available dependency",
    when: behavior.cue, then: behavior.rejected, polarity: "negative", verifiableBy: "e2e",
  });
  const story = storyFor(intent);
  const text = behavior.text.slice(0, 1000);
  const row: Requirement = { requirementId: id, text, ...(story ? { story } : {}), rationale,
    flags: implementation.test(text) ? ["implementationLeak"] : [], acceptance };
  return { row, timePending: behavior.timePending };
}

export const maxRequirement = (draft: Pick<S067Snapshot, "requirements" | "retired">) =>
  Math.max(0, ...[...draft.requirements, ...draft.retired].map(row => Number(/^REQ-(\d+)$/u.exec(row.requirementId)?.[1] ?? 0)));
export const nextAcceptance = (row: Requirement) =>
  Math.max(0, ...row.acceptance.map(item => Number(/\.AC(\d+)$/u.exec(item.criterionId)?.[1] ?? 0))) + 1;

export function goalText(text: string) {
  return text.replace(/\p{N}+(?:[.,]\p{N}+)?\s*[%％]?|百分之[零一二三四五六七八九十百千点]+|[%％]/gu, "").trim();
}
export const statementKey = (text: string) => canonical(text.replace(normative, ""));
