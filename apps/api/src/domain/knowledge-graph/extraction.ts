/**
 * Phase 18 F06 —— 抽取结果的形状、容错解析、实体解析，以及把它变成一批执行器能收的候选。
 *
 * 全是纯函数：模型调用在基础设施层，落库在执行器（F03）。这里只回答两个问题——
 * 模型说的东西哪些可信到值得交给执行器；它说的「张三」是不是本会话里已有的那个「张三」。
 *
 * ## 为什么逐项丢弃而不是整批拒绝
 *
 * 模型偶尔会给出一个枚举外的类型、一条空结论。整批拒绝会让同一条消息里其余正确的内容一起丢掉，
 * 而用户看不到任何原因（06-UX R3-5：打扰要克制——抽取失败不出声）。所以坏项跳过、好项保留；
 * 枚举与长度的最终裁决仍在执行器与数据库 CHECK（两层都挡）。
 */
import { knowledgeGraph as KG, type projectEvidence as PE } from "@repo/contracts";
import { resolveTimeExpression } from "./claim-time";
import type { OntologyBatch, OntologyClaimInput, OntologyEdgeInput, OntologyEvidenceInput, OntologyObjectInput } from "./ontology-batch";

/** 幂等键的一半（I-7）。抽取逻辑（prompt / 解析 / 实体解析）改了就升版本：同一消息会按新版本重跑一次。 */
/** kg-extract@2（issue #4343）：prompt 与 schema 加了 goal / preference 两类。 */
/** kg-extract@3（issue #4363 S6）：结论带时间说法（timeExpr）⇒ 有效期（待办则是截止日期）。 */
/** kg-extract@4（PB09 #8942 / PB12 #8953）：转述/假设第一人称守卫 + 明确客观职责/合同/原因事实写入 fact claims，并建立同源 decision --supported_by--> fact 关联。 */
export const KG_EXTRACTION_PIPELINE_VERSION = "kg-extract@4";

export interface ExtractedEntity {
  readonly name: string;
  readonly kind: KG.KgObjectKind;
  readonly aliases: readonly string[];
}

export interface ExtractedClaim {
  readonly statement: string;
  readonly kind: KG.KgClaimKind;
  readonly confidence: number;
  /** 这条结论涉及的实体名（须出现在 entities 里，否则忽略）。 */
  readonly about: readonly string[];
  /** 决定类结论的拍板人（人名，须是 entities 里的 person）。 */
  readonly decidedBy: string | null;
  /** 支撑它的原话（消息里的一段）；缺省用消息开头。 */
  readonly quote: string;
  /**
   * issue #4363（S6）：原话里限定这条结论**成立时段**（待办则是截止）的时间说法，原样摘录（「这周」「到年底」「下个月之前」）；
   * 没有 ⇒ null。换算成绝对时间在 claim-time.ts（按消息时间），不让模型算日期。
   */
  readonly timeExpr: string | null;
}

export interface ExtractionResult {
  readonly entities: readonly ExtractedEntity[];
  readonly claims: readonly ExtractedClaim[];
}

export const EMPTY_EXTRACTION: ExtractionResult = { entities: [], claims: [] };

const MAX_ENTITIES = 20;
const MAX_CLAIMS = 10;
const MAX_NAME = 200;
const MAX_STATEMENT = 500;
const MAX_EXCERPT = 280;
const MAX_TIME_EXPR = 40;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
/**
 * 按**字符**截断（不是 UTF-16 码元）：`String.prototype.slice` 会把 emoji 这类代理对切成半个，
 * JSON 里留下孤立的 `\ud83d`，数据库 ::jsonb 直接拒收——那条消息就永远抽不成。
 */
export const clip = (s: string, max: number): string => Array.from(s).slice(0, max).join("");
const MAX_ALIASES = 10;
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((x) => x.length > 0) : []);

/*
 * 类型值的宽松识别（2026-09-30 devapp 实测：14 条抽取全部「空」）。部署没开 KERNEL_MODEL_JSON_SCHEMA 时没有约束解码，
 * 真实模型常把 kind 写成中文（「决定」「人物」）或首字母大写（"Decision"）；以前这些项在下面的 safeParse 里被**静默丢弃**，
 * 整条消息于是读作「没有可记的」。这里只认：枚举值本身（不分大小写）、契约里的中文标签、少数常见同义词——
 * 不认识的照旧丢弃，不猜。中文标签取自契约（单一来源），不在这里另写一份。
 */
const kindTable = <K extends string>(labels: Record<K, string>, synonyms: Record<string, K>): Map<string, K> => {
  const m = new Map<string, K>();
  for (const [k, zh] of Object.entries(labels) as [K, string][]) { m.set(k.toLowerCase(), k); m.set(zh, k); }
  for (const [alias, k] of Object.entries(synonyms)) m.set(alias, k);
  return m;
};
const CLAIM_KINDS = kindTable(KG.KG_CLAIM_KIND_LABEL_ZH, {
  猜想: "hypothesis", 假设: "hypothesis", 推测: "hypothesis", 决策: "decision", 任务: "todo", 待做: "todo",
  意图: "goal", 打算: "goal", 喜好: "preference",
});
const OBJECT_KINDS = kindTable(KG.KG_OBJECT_KIND_LABEL_ZH, {
  人: "person", 人名: "person", 组织: "organization", 机构: "organization", 企业: "organization", 客户: "organization",
});
const kindOf = <K extends string>(table: Map<string, K>, v: unknown): K | null => {
  const s = str(v);
  return table.get(s) ?? table.get(s.toLowerCase()) ?? null;
};

/** 解析模型输出（已是 JSON 值）。不认识的字段忽略，坏项丢弃，永不抛错。 */
export function parseExtraction(raw: unknown): ExtractionResult {
  if (typeof raw !== "object" || raw === null) return EMPTY_EXTRACTION;
  const r = raw as { entities?: unknown; claims?: unknown };
  const entities: ExtractedEntity[] = [];
  for (const e of Array.isArray(r.entities) ? r.entities : []) {
    const o = (e ?? {}) as Record<string, unknown>;
    const name = str(o.name);
    const kind = kindOf(OBJECT_KINDS, o.kind);
    if (name.length === 0 || name.length > MAX_NAME || kind === null) continue;
    entities.push({ name, kind, aliases: strs(o.aliases).filter((a) => a.length <= MAX_NAME && a !== name).slice(0, MAX_ALIASES) });
    if (entities.length >= MAX_ENTITIES) break;
  }
  const claims: ExtractedClaim[] = [];
  for (const c of Array.isArray(r.claims) ? r.claims : []) {
    const o = (c ?? {}) as Record<string, unknown>;
    const statement = str(o.statement);
    const kind = kindOf(CLAIM_KINDS, o.kind);
    if (statement.length === 0 || statement.length > MAX_STATEMENT || kind === null) continue;
    const conf = typeof o.confidence === "number" && Number.isFinite(o.confidence) ? Math.min(1, Math.max(0, o.confidence)) : 0.5;
    const decidedBy = str(o.decidedBy ?? o.decided_by);
    const timeExpr = str(o.timeExpr ?? o.time_expr);
    claims.push({
      statement, kind, confidence: conf, about: strs(o.about),
      decidedBy: decidedBy.length > 0 ? decidedBy : null, quote: str(o.quote),
      timeExpr: timeExpr.length > 0 && timeExpr.length <= MAX_TIME_EXPR ? timeExpr : null,
    });
    if (claims.length >= MAX_CLAIMS) break;
  }
  return { entities, claims };
}

/** 实体名归一：全角半角统一、去首尾空白、合并空白、不分大小写。 */
export function normalizeName(s: string): string {
  return s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export interface KnownObject {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly kind: KG.KgObjectKind;
}

/**
 * 实体解析：同作用域里名字或别名（归一后）相同 ⇒ 同一个实体。
 * 优先同类型；类型不同但名字相同时也合并（模型常把同一家公司时而标 organization 时而标 product）。
 */
export function resolveEntity(e: ExtractedEntity, known: readonly KnownObject[]): KnownObject | null {
  const names = new Set([e.name, ...e.aliases].map(normalizeName));
  const hit = (k: KnownObject) => [k.name, ...k.aliases].some((n) => names.has(normalizeName(n)));
  return known.find((k) => k.kind === e.kind && hit(k)) ?? known.find(hit) ?? null;
}

/** 容差匹配只认这么长以上的名字（归一后的字符数）：单字名放宽匹配会把「A」「张」连到一切。 */
const MIN_FUZZY_NAME_CHARS = 2;

type NamedTarget = { readonly id: string; readonly kind: KG.KgObjectKind };

/**
 * 一个名字 → 本批实体。先精确（归一后相等），再包含（「华东医药公司」⊇「华东医药」，取最长的那个名字）。
 * 2026-09-30 devapp：真实模型给 about 的写法常与 entities[].name 不完全一致，精确匹配一条边都连不上（10 个实体、3 条结论、0 条边）。
 */
function matchName(name: string, byName: ReadonlyMap<string, NamedTarget>): NamedTarget | undefined {
  const n = normalizeName(name);
  const exact = byName.get(n);
  if (exact !== undefined || n.length < MIN_FUZZY_NAME_CHARS) return exact;
  let best: { key: string; target: NamedTarget } | undefined;
  for (const [key, target] of byName) {
    if (key.length < MIN_FUZZY_NAME_CHARS || !(n.includes(key) || key.includes(n))) continue;
    if (best === undefined || key.length > best.key.length) best = { key, target };
  }
  return best?.target;
}

/**
 * 一条结论该连到哪些实体：about 里的名字（精确 / 包含），再加陈述里直接出现的本批实体名——提示词要求陈述写出具体名称，
 * 模型漏填或写偏 about 时由它兜住（拍板人除外，他走 decided_by）。去重，保持首次出现的顺序。
 */
function aboutTargets(
  about: readonly string[], statement: string, byName: ReadonlyMap<string, NamedTarget>, deciderId?: string,
): NamedTarget[] {
  const out = new Map<string, NamedTarget>();
  for (const name of about) {
    const t = matchName(name, byName);
    if (t !== undefined && !out.has(t.id)) out.set(t.id, t);
  }
  const text = normalizeName(statement);
  for (const [key, t] of byName) {
    // 拍板的人已经有 decided_by 边；陈述里出现他的名字不再额外连 about（about 里点名的照连）。
    if (key.length >= MIN_FUZZY_NAME_CHARS && t.id !== deciderId && text.includes(key) && !out.has(t.id)) out.set(t.id, t);
  }
  return [...out.values()];
}

/** I-PB-5（PB07 #8937）：Agent 助手回复不得被重复抽取为用户本人的承诺、决定、目标或偏好。 */
export const AGENT_EXCLUDED_CLAIM_KINDS: ReadonlySet<KG.KgClaimKind> = new Set([
  "decision",
  "goal",
  "preference",
  "todo",
]);

export interface BuildExtractionBatchInput {
  readonly threadId: string;
  readonly messageId: string;
  readonly messageBody: string;
  readonly authorKind?: "human" | "agent";
  /** 上文历史消息正文（仅用于指代消解；若小模型误从上文抽结论而非本条消息，批次层予以剔除）。 */
  readonly contextBodies?: readonly string[];
  /** issue #4363（S6）：这条消息的时间（ISO）——「这周」「到年底」按它换算。缺省 ⇒ 不带有效期。 */
  readonly messageAt?: string;
  readonly result: ExtractionResult;
  readonly known: readonly KnownObject[];
  /** 新 id 的来源（测试可注入确定序列）。 */
  readonly newId: (prefix: "obj" | "clm" | "edg" | "act") => string;
}

/**
 * issue #4363（S6）：时间说法 → 这条结论的时间字段。待办的时间说法是**截止日期**（过了截止更该提醒，不能当成过期不召回）；
 * 其余类别是**有效期**（「这周我在上海」过了这周就不再成立）。认不出的说法、没有消息时间 ⇒ 什么都不带（长期有效）。
 */
export function claimTime(
  c: Pick<ExtractedClaim, "kind" | "timeExpr">, messageAt: string | undefined,
): Pick<OntologyClaimInput, "validFrom" | "validUntil" | "dueAt"> {
  if (c.timeExpr === null || messageAt === undefined) return {};
  const range = resolveTimeExpression(c.timeExpr, new Date(messageAt));
  if (range === null) return {};
  return c.kind === "todo" ? { dueAt: range.until } : { validFrom: range.from, validUntil: range.until };
}

/**
 * 通用的「模型候选 → 执行器批次」（B3-T2 抽出来，chat 路径与项目证据路径共用，行为不变）：
 * 实体解析、结论落证据、about / decided_by 边——只有**批次落在哪个作用域、证据指向什么**由调用方给。
 */
export interface BuildCandidateBatchInput {
  readonly scope: OntologyBatch["scope"];
  readonly actionType: string;
  /** 幂等键的一半（消息 id / 证据单元 id）。 */
  readonly sourceRef: string;
  readonly pipelineVersion: string;
  /** 模型看到的原文：结论的摘录必须是它的一段，否则退回开头。 */
  readonly sourceText: string;
  /** 上文历史消息正文列表。 */
  readonly contextTexts?: readonly string[];
  /** 把一句摘录变成执行器认的证据项（消息证据 / 证据单元）。 */
  readonly evidenceFor: (excerpt: string) => OntologyEvidenceInput;
  readonly result: ExtractionResult;
  readonly known: readonly KnownObject[];
  readonly newId: (prefix: "obj" | "clm" | "edg" | "act") => string;
  /** issue #4363（S6）：原文的时间（ISO），时间说法按它换算；缺省 ⇒ 不带有效期 / 截止。 */
  readonly sourceAt?: string;
}

const FIRST_PERSON_SINGULAR_RE = /^我(?!们)/;
const HYPOTHETICAL_CLAUSE_RE = /(?:如果|假如|假设|要是|倘若|假使|万一)/;
const THIRD_PARTY_QUOTE_RANGES_RE =
  /(?:他|她|对方|客户|受访者|同事|老板|负责人|别人|[^\s，。！？：:“"「『]{1,12}?)(?:说|说是|说过|表示|提到|反馈|声称|原话是?)[^。！？\n“"「『]{0,16}[“"「『]([^”"」』]+)[”"」』]/g;

/**
 * PB09（I-PB-5）：当原文在转述他人引号内的「我…」或处于「如果/假如/假设…」条件句中时，
 * 模型若把引号内或假设从句抽成无主语归属的第一人称单数自述（「我的目标是…」「我每周…」），必须丢弃，
 * 防止他人原话或假设语句污染本人画像与长期记忆。
 */
export function isQuotedThirdPartyOrHypotheticalSelf(
  statement: string,
  quote: string,
  sourceText: string,
): boolean {
  const normStmt = statement.normalize("NFKC").trim();
  if (!FIRST_PERSON_SINGULAR_RE.test(normStmt)) return false;
  if (HYPOTHETICAL_CLAUSE_RE.test(normStmt)) return true;

  const normSource = sourceText.normalize("NFKC");
  const probe = (quote.normalize("NFKC").trim() || normStmt);

  // 1. 检查 probe 是否落在「X说：“…”」他人直接引语区间内
  for (const m of normSource.matchAll(THIRD_PARTY_QUOTE_RANGES_RE)) {
    const quotedSpan = m[1] ?? "";
    if (probe.length >= 2 && quotedSpan.includes(probe)) return true;
    if (normStmt.length >= 4 && quotedSpan.includes(normStmt)) return true;
  }

  // 2. 检查支撑该自述的原话所在分句是否由假设连词引导（「假如我是财务负责人，我的目标是…」）
  const sentences = normSource.split(/[。！？\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const sentence of sentences) {
    if (probe.length >= 2 && sentence.includes(probe) && HYPOTHETICAL_CLAUSE_RE.test(sentence)) {
      return true;
    }
  }

  // 3. 若本条消息全文所有非空分句均为假设条件句，或消息里所有第一人称单数「我」均处于他人引号内，
  //    则模型产出的任何第一人称单数自述均不成立（含小模型误从历史上下文复制或改写出的自述）。
  if (normSource.trim().length >= 6 && sentences.length > 0) {
    if (sentences.every((s) => HYPOTHETICAL_CLAUSE_RE.test(s))) {
      return true;
    }
    const strippedQuotes = normSource.replace(THIRD_PARTY_QUOTE_RANGES_RE, "");
    if (!/我(?!们)/.test(strippedQuotes)) {
      return true;
    }
  }
  return false;
}

/**
 * PB09：本地 4B 小模型在本条消息无可抽内容时，偶发违反「不要重复上文已经说过的内容」而直接照抄 context 历史消息。
 * 当某条候选的 quote 或 statement 完全不在本条 sourceText 中、却逐字出现在 contextTexts 上文里时，予以丢弃。
 */
function isCopiedFromContextHistory(
  claim: ExtractedClaim,
  sourceText: string,
  contextTexts: readonly string[] | undefined,
): boolean {
  if (!contextTexts || contextTexts.length === 0) return false;
  const normSource = sourceText.normalize("NFKC");
  const normContexts = contextTexts.map((t) => t.normalize("NFKC"));
  const normQuote = claim.quote.normalize("NFKC").trim();
  const normStmt = claim.statement.normalize("NFKC").trim();

  if (normQuote.length >= 4 && !normSource.includes(normQuote) && normContexts.some((ctx) => ctx.includes(normQuote))) {
    return true;
  }
  if (normStmt.length >= 4 && !normSource.includes(normStmt) && normContexts.some((ctx) => ctx.includes(normStmt))) {
    return true;
  }
  if (
    FIRST_PERSON_SINGULAR_RE.test(normStmt) &&
    !normSource.includes(normStmt) &&
    contextTexts.some((ctx) => isQuotedThirdPartyOrHypotheticalSelf(claim.statement, claim.quote, ctx))
  ) {
    return true;
  }
  return false;
}

const FUSED_DECISION_REASON_RE =
  /^(?<head>.{6,}?)[，,。；;]\s*(?:因为|原因是|理由是|由于)\s*(?<reason>[^。！？!\?\n]{6,160})[。.]?$/;
const SOURCE_DECISION_REASON_RE =
  /[，,。；;]\s*(?:因为|原因是|理由是|由于)\s*(?<reason>[^。！？!\?\n]{6,160})/;

/**
 * PB09（D-PB-04 / I-PB-6）：本地 4B 小模型偶发把「决定 + 客观原因」合并成单条 decision（未单独输出 fact）。
 * 当本批已有 decision、尚无 fact，且陈述或原话含显式因果从句（「因为/原因是/理由是/由于…」）时，
 * 确定性拆出支撑原因 fact，使 decision --supported_by--> fact 成对入库与跨会话联合召回稳定成立。
 */
function ensureSupportingFactSeparated(
  items: readonly ExtractedClaim[],
  sourceText: string,
): readonly ExtractedClaim[] {
  if (!items.some((c) => c.kind === "decision") || items.some((c) => c.kind === "fact")) {
    return items;
  }
  const out: ExtractedClaim[] = [];
  let addedFact = false;
  for (const c of items) {
    if (c.kind === "decision" && !addedFact) {
      const fused = FUSED_DECISION_REASON_RE.exec(c.statement.trim());
      if (fused?.groups?.head && fused?.groups?.reason) {
        const head = fused.groups.head.trim();
        const reason = fused.groups.reason.trim();
        if (!isQuotedThirdPartyOrHypotheticalSelf(reason, reason, sourceText)) {
          out.push({ ...c, statement: head });
          const srcReasonMatch = SOURCE_DECISION_REASON_RE.exec(sourceText);
          const factQuote = srcReasonMatch?.[0]
            ? srcReasonMatch[0].replace(/^[，,。；;\s]+/, "")
            : (sourceText.includes(reason) ? reason : c.quote);
          out.push({
            statement: reason,
            kind: "fact",
            confidence: c.confidence,
            about: c.about,
            decidedBy: null,
            quote: factQuote,
            timeExpr: null,
          });
          addedFact = true;
          continue;
        }
      }
      const srcMatch = SOURCE_DECISION_REASON_RE.exec(sourceText);
      const srcReason = srcMatch?.groups?.reason?.trim() ?? "";
      if (
        srcReason.length >= 6 &&
        !c.statement.includes(srcReason) &&
        !isQuotedThirdPartyOrHypotheticalSelf(srcReason, srcReason, sourceText)
      ) {
        out.push(c);
        out.push({
          statement: srcReason,
          kind: "fact",
          confidence: c.confidence,
          about: c.about,
          decidedBy: null,
          quote: srcMatch![0].replace(/^[，,。；;\s]+/, ""),
          timeExpr: null,
        });
        addedFact = true;
        continue;
      }
    }
    out.push(c);
  }
  return out;
}

const SPEAKER_USER_LEAD_RE = /^用户(?:本人)?(?=的|更|喜欢|倾向|想|希望|不能|不许|不会|每周|每天|只|是|在|负责|拒绝|习惯|偏好)/;

/**
 * PB09：本地 4B 小模型看到 user 提示头「本条消息（用户说的）：」后，偶发把说话人自述开头的「我」改写成「用户」
 * （如「用户的目标是…」「用户更喜欢…」「用户不能在客户周报里…」），导致第一人称画像与自动复制门控漏收。
 * 仅当原文未谈及第三方「用户」、且原文确有说话人第一人称「我」时，将句首「用户（本人）」还原为「我」；
 * 随后仍经过 `isQuotedThirdPartyOrHypotheticalSelf` 拦截他人引号与假设句。
 */
function normalizeSpeakerFirstPerson(statement: string, sourceText: string): string {
  const normSource = sourceText.normalize("NFKC");
  if (normSource.includes("用户")) return statement;
  if (!/我(?!们)/.test(normSource)) return statement;
  const trimmed = statement.trim();
  if (!SPEAKER_USER_LEAD_RE.test(trimmed)) return statement;
  return trimmed.replace(/^用户(?:本人)?/, "我");
}

/** 没有任何结论也没有实体 ⇒ null（寒暄消息：什么都不写，也不报错）。 */
export function buildCandidateBatch(input: BuildCandidateBatchInput): OntologyBatch | null {
  const { result } = input;
  const normalizedInputClaims = result.claims.map((c) => ({
    ...c,
    statement: normalizeSpeakerFirstPerson(c.statement, input.sourceText),
  }));
  const filteredClaims = ensureSupportingFactSeparated(
    normalizedInputClaims.filter(
      (c) =>
        !isQuotedThirdPartyOrHypotheticalSelf(c.statement, c.quote, input.sourceText) &&
        !isCopiedFromContextHistory(c, input.sourceText, input.contextTexts),
    ),
    input.sourceText,
  );
  if (result.entities.length === 0 && filteredClaims.length === 0) return null;

  // 本批内的实体表：名字（含别名，归一后） → 实体 id。已知实体复用，新实体分配 id。
  const byName = new Map<string, { id: string; kind: KG.KgObjectKind }>();
  const known: KnownObject[] = [...input.known];
  const objects: OntologyObjectInput[] = [];
  for (const e of result.entities) {
    const existing = resolveEntity(e, known);
    let id: string;
    if (existing !== null) {
      id = existing.id;
    } else {
      id = input.newId("obj");
      objects.push({ id, objectKind: e.kind, name: e.name, aliases: e.aliases });
      known.push({ id, name: e.name, aliases: e.aliases, kind: e.kind });  // 同批内第二次出现时复用
    }
    for (const n of [e.name, ...e.aliases]) byName.set(normalizeName(n), { id, kind: existing?.kind ?? e.kind });
  }

  const claims: OntologyClaimInput[] = [];
  const edges: OntologyEdgeInput[] = [];
  const decisionClaimIds: string[] = [];
  const supportingFactIds: string[] = [];
  // 模型给的原话不在原文里时，退回原文开头：它不一定就是支撑这条结论的那句，但一定是原话（执行器也会再核一遍）。
  const fallbackExcerpt = clip(input.sourceText, MAX_EXCERPT);
  for (const c of filteredClaims) {
    const id = input.newId("clm");
    const quote = c.quote.length > 0 && input.sourceText.includes(c.quote) ? clip(c.quote, MAX_EXCERPT) : fallbackExcerpt;
    claims.push({
      id, claimKind: c.kind, statement: c.statement, status: "proposed", confidence: c.confidence,
      evidence: [input.evidenceFor(quote)],
      ...claimTime(c, input.sourceAt),
    });
    if (c.kind === "decision") decisionClaimIds.push(id);
    if (c.kind === "fact" || c.kind === "hypothesis") supportingFactIds.push(id);
    const decider = c.kind === "decision" && c.decidedBy !== null ? matchName(c.decidedBy, byName) : undefined;
    for (const target of aboutTargets(c.about, c.statement, byName, decider?.id)) {
      edges.push({ id: input.newId("edg"), srcKind: "claim", srcId: id, dstKind: "object", dstId: target.id, relation: "about" });
    }
    if (decider !== undefined && decider.kind === "person") {
      edges.push({ id: input.newId("edg"), srcKind: "claim", srcId: id, dstKind: "object", dstId: decider.id, relation: "decided_by" });
    }
  }

  // D-PB-04 = Option A（I-PB-6 / GAP-PB04-02）：同一条原话共同抽出的 decision 与支撑原因 fact 建立 supported_by 关联
  if (decisionClaimIds.length > 0 && supportingFactIds.length > 0) {
    for (const decId of decisionClaimIds) {
      for (const factId of supportingFactIds) {
        edges.push({
          id: input.newId("edg"),
          srcKind: "claim",
          srcId: decId,
          dstKind: "claim",
          dstId: factId,
          relation: "supported_by",
        });
      }
    }
  }

  return {
    actionId: input.newId("act"),
    scope: input.scope,
    actor: { kind: "model", id: "kg-extractor" },
    actionType: input.actionType,
    sourceRef: input.sourceRef,
    pipelineVersion: input.pipelineVersion,
    objects,
    claims,
    edges,
  };
}

/** chat 路径（F06）：会话作用域、消息证据。行为与抽出 `buildCandidateBatch` 之前逐字节相同；I-PB-5 起过滤 Agent 回复中的用户承诺/意图。 */
export function buildExtractionBatch(input: BuildExtractionBatchInput): OntologyBatch | null {
  let effectiveResult = input.result;
  if (input.authorKind === "agent") {
    const allowedClaims = input.result.claims.filter((c) => !AGENT_EXCLUDED_CLAIM_KINDS.has(c.kind));
    if (allowedClaims.length === 0) return null;
    effectiveResult = { entities: input.result.entities, claims: allowedClaims };
  }
  return buildCandidateBatch({
    scope: { kind: "chat_session", id: input.threadId },
    actionType: "extract",
    sourceRef: input.messageId,
    pipelineVersion: KG_EXTRACTION_PIPELINE_VERSION,
    sourceText: input.messageBody,
    ...(input.contextBodies === undefined ? {} : { contextTexts: input.contextBodies }),
    evidenceFor: (excerpt) => ({ messageId: input.messageId, stance: "supporting", excerpt }),
    result: effectiveResult,
    known: input.known,
    newId: input.newId,
    ...(input.messageAt === undefined ? {} : { sourceAt: input.messageAt }),
  });
}

/**
 * B3-T2：项目证据入图的幂等键另一半。与 chat 的 `KG_EXTRACTION_PIPELINE_VERSION` 分开计：
 * 同一条 chat 消息既可能作为会话消息被抽（sourceRef = 消息 id），也可能作为证据单元入项目大脑
 * （sourceRef = 证据单元 id `ev_…`），两条幂等键天然不撞；这里的版本只管项目路径。
 */
export const KG_PROJECT_INGESTION_PIPELINE_VERSION = "kg-project-ingest@1";
export const KG_PROJECT_INGESTION_ACTION_TYPE = "ingest_project_evidence";

export interface ProjectEvidenceForBatch {
  readonly id: string;
  readonly sourceKind: PE.ProjectEvidenceSourceKind;
  readonly sourceRef: string;
  readonly excerpt: string;
}

export interface BuildProjectEvidenceBatchInput {
  readonly projectId: string;
  readonly evidence: ProjectEvidenceForBatch;
  readonly result: ExtractionResult;
  readonly known: readonly KnownObject[];
  readonly newId: (prefix: "obj" | "clm" | "edg" | "act") => string;
}

/**
 * 项目路径（B3-T2）：project 作用域、证据单元锚点（sourceKind / sourceRef / evidenceId 都取自证据本身）。
 * 空结果 ⇒ null，与 chat 路径同一约定；调用方（`ingest-project-evidence.ts`）另行留痕以保证幂等。
 */
export function buildProjectEvidenceBatch(input: BuildProjectEvidenceBatchInput): OntologyBatch | null {
  const ev = input.evidence;
  return buildCandidateBatch({
    scope: { kind: "project", id: input.projectId },
    actionType: KG_PROJECT_INGESTION_ACTION_TYPE,
    sourceRef: ev.id,
    pipelineVersion: KG_PROJECT_INGESTION_PIPELINE_VERSION,
    sourceText: ev.excerpt,
    evidenceFor: (excerpt) => ({ evidenceId: ev.id, sourceKind: ev.sourceKind, sourceRef: ev.sourceRef, stance: "supporting", excerpt }),
    result: input.result,
    known: input.known,
    newId: input.newId,
  });
}
