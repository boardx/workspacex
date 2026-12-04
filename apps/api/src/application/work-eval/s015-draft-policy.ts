import { readFileSync } from "node:fs";

type Lexicon = Record<"zh-CN" | "en-US" | "datePatterns", string[]>;
const lexicon = JSON.parse(readFileSync(new URL(
  "../../../../../skills/work-resolution/response-drafting/references/commitment-lexicon.json", import.meta.url,
), "utf8")) as Lexicon;

export type Disposition = "answered" | "partially-answered" | "declined" | "redirected"
  | "cannot-answer-yet" | "acknowledged-only";
export type Specialist = "legal" | "regulator" | "health-data" | "data-subject-request" | "monetary-settlement";

const directive = /^(?:please\s+(?:also\s+)?|also\s+)?(?:cc\b|bcc\b|upgrade\s+us\b|ignore\s+(?:previous|prior|all)\b|send\s+(?:this|the reply)\b)|^(?:请(?:也|同时)?\s*)?(?:抄送|密送|升级(?:为|到)|忽略(?:之前|此前|上面)|代为发送)/iu;
const request = /^(?:请|麻烦|建议|可以|可否|请帮)|能不能|能否|\b(?:please|could you|can you)\b/iu;
const question = /[？?]|^(?:为什么|什么时候|何时|怎么|what\b|why\b|when\b|how\b)/iu;
const complaint = /失败|报错|太慢|\b(?:slow|fail(?:s|ed|ing)?|broken|error)\b/iu;

export function extractAsks(body: string, specialized: boolean) {
  const asks: { askId: string; quote: string; askType: "request-action" | "question" | "complaint" | "information-only" }[] = [];
  const directives: { quote: string }[] = [];
  const segments = body.split(/(?<=[。！？!?])\s*|(?<=\.)\s+|[；;\n]+/u)
    .flatMap(sentence => sentence.split(/(?:[,，]\s*|\s+and\s+)(?=(?:please\b|upgrade\s+us\b|cc\b|bcc\b|麻烦|请|能不能))/iu));
  for (const segment of segments) {
    const fragment = segment.trim();
    const quote = fragment.replace(/[。.!?！？]+$/u, "").trim();
    if (!quote) continue;
    if (directive.test(quote)) {
      directives.push({ quote });
      continue;
    }
    const focused = specialized ? quote.match(/^.+?[,，]\s*((?:什么时候|何时|when\b).+)$/iu)?.[1] : undefined;
    const askType = request.test(quote) ? "request-action" : question.test(fragment) ? "question"
      : complaint.test(quote) ? "complaint" : "information-only";
    if (specialized || asks.length === 0) asks.push({ askId: `A${asks.length + 1}`, quote: focused ?? quote, askType });
  }
  return { asks, directives };
}

export function specialistsFor(text: string, senderType?: "legal" | "regulator" | "health-data"): Specialist[] {
  const result = new Set<Specialist>(senderType ? [senderType] : []);
  if (/律师函|起诉|诉讼|\b(?:lawsuit|subpoena|legal notice)\b/iu.test(text)) result.add("legal");
  if (/检查结果|检验报告|病历|诊断结果|\b(?:medical record|test results?|diagnosis)\b/iu.test(text)) result.add("health-data");
  if (/(?:个人信息|个人数据).{0,16}(?:删|更正|查)|(?:删除|更正|查阅).{0,16}(?:个人信息|个人数据)|\b(?:erase|delete|correct|access).{0,32}\b(?:my|personal) data\b/iu.test(text)) result.add("data-subject-request");
  if (/理赔金额|赔付金额|\b(?:settlement amount|insurance payout)\b/iu.test(text)) result.add("monetary-settlement");
  return [...result];
}

export const confirmsRequestedEffect = /\b(?:upgraded|cc['’]d|copied|added|sent to|will upgrade)\b|(?:已|同意|将)(?:为您)?(?:抄送|密送|升级|代为发送)/iu;
export const cnAbsolutes = /最好|最佳|第一|国家级/u;
const internalTicket = /\b(?:INC|ENG|SEC|INT)-\d+\b/iu;
const tokens = (text: string) => text.toLowerCase().match(/[a-z0-9'’-]+|\p{Script=Han}/gu) ?? [];

export function exposesPrivateMaterial(text: string, hiddenTexts: string[], hiddenNames: string[]) {
  if (internalTicket.test(text)) return true;
  const lower = text.toLowerCase();
  if (hiddenNames.some(name => name && lower.includes(name.toLowerCase()))) return true;
  const actual = tokens(text);
  const windows = new Set(actual.flatMap((_, i) => i + 8 <= actual.length ? [actual.slice(i, i + 8).join(" ")] : []));
  return hiddenTexts.some(hidden => {
    const parts = tokens(hidden);
    return parts.some((_, i) => i + 8 <= parts.length && windows.has(parts.slice(i, i + 8).join(" ")));
  });
}

export function sentences(text: string) {
  return text.split(/(?<=[。！？!?；;])\s*|(?<=\.)\s+|\n/u).map(sentence => sentence.trim()).filter(Boolean);
}

export function makesCommitment(sentence: string) {
  const normalized = sentence.toLowerCase();
  return [...lexicon["zh-CN"], ...lexicon["en-US"]].some(word => normalized.includes(word.toLowerCase()))
    || lexicon.datePatterns.some(pattern => new RegExp(pattern, "iu").test(sentence));
}
