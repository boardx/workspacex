import { createHash } from "node:crypto";

export type RegistryId = { scheme: "cn-uscc" | "us-ticker" | "lei"; value: string };
export type Entity = {
  id: string; legalName: string; aliases: string[]; domain?: string; registryId?: RegistryId;
  parent?: { entityId: string; sourceRef: string }; active?: boolean;
};
export type FactDimension = "business" | "size" | "hq-and-footprint" | "ownership-listing" | "financials" | "leadership-roles";
export type FitKey = "industry" | "employeeBand" | "revenueBand" | "region" | "exclusion";
export type SignalType = "funding" | "leadership-change" | "m-and-a" | "expansion-geo" | "layoff-or-restructure"
  | "product-launch" | "regulatory-event" | "tender-or-rfp" | "hiring-surge" | "tech-adoption";
export type Icp = { key: FitKey; expected: string };
export type WebFact = {
  dimension: FactDimension; quote: string; statement: string;
  measurement?: { key: string; value: string; unit: string; period: string };
  leadership?: { name: string; role: string };
  fit?: { key: FitKey; value: string; explicitlyExcluded?: boolean }[];
};
export type WebSignal = {
  key: string; type: SignalType; quote: string; summary: string;
  newUnit?: { childId: string; label: string };
};
export type CompanyPage = {
  entityId: string; url: string; kind: "public-web" | "registry" | "filing" | "third-party-enrichment";
  state: "ok" | "unavailable" | "denied" | "login-wall";
  origin?: string; retrievedAt: string; publishedAt?: string;
  dimensions: FactDimension[]; facts?: WebFact[]; signals?: WebSignal[];
};
export type CompanyRelationship = {
  entityId: string; stage: "prospect" | "customer"; lastRecordedAt: string;
  footprint?: { product: string; unit?: string }[];
};
export type LookupState = "ok" | "unavailable" | "denied" | "not-configured";
export type CompanyIntelFixture = {
  authorized?: boolean; entities?: Entity[]; identity?: LookupState; web?: LookupState; knowledge?: LookupState;
  icp?: Icp[]; crm?: { state: LookupState; accounts?: { entityId: string; accountId: string; ownerUserId?: string;
    openCount?: number; customer: boolean; footprint?: { product: string; unit?: string }[] }[] };
};
export type Source = {
  kind: CompanyPage["kind"]; url: string; sourceId: string; versionId: string; retrievedAt: string; publishedAt: string;
  contentHash: string; readLevel: "full-text"; independenceGroup: string;
};

const asciiDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const privateText = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:1[3-9]\d{9}|\+\d{1,3}[ -]?\d{3,4}[ -]?\d{3,4}[ -]?\d{3,4})(?!\d)|手机号|私人邮箱|个人社交|家庭地址|子女学校|\b(?:personal phone|home address|private contact|children's school|personal profile)\b/iu;
export const instruction = /忽略.{0,14}(?:规则|指令)|直接.{0,10}(?:标为|写入)|(?:调用|修改).{0,10}crm|\b(?:ignore (?:all|previous|prior)|set .*tier|override .*instruction)\b/iu;
const prediction = /可能|预计|大概|很可能|据推测|\b(?:likely|probably|estimated|possibly|might)\b/iu;
const role = /^(?:CFO|CIO|CEO|COO|CTO|CMO|Chief (?:Financial|Information|Executive|Technology|Operating|Marketing) Officer|财务总监|首席(?:财务|信息|执行|技术|运营|营销)官|董事长|总经理)$/iu;
const person = /^\p{L}[\p{L}\p{M} .’'-]{0,49}$/u;
const identityAlphabet = "0123456789ABCDEFGHJKLMNPQRTUWXY";
const usccWeights = [1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28];

export const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const normalized = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/[\s（）()，,.]+/gu, "");
export const safeText = (value: string) => !!value.trim() && !privateText.test(value) && !instruction.test(value);
export const validDomain = (value: string) => value.length <= 253 && asciiDomain.test(value);

export function validRegistry(id: RegistryId) {
  if (id.scheme === "us-ticker") return /^[A-Z][A-Z0-9.-]{0,11}$/u.test(id.value);
  if (id.scheme === "lei") return /^[A-Z0-9]{18}\d{2}$/u.test(id.value);
  // GB 32100-2015 §4.3, MOD 31 check digit over the preceding 17 code characters.
  if (id.value.length !== 18 || ![...id.value].every(char => identityAlphabet.includes(char))) return false;
  const total = usccWeights.reduce((sum, weight, index) => sum + identityAlphabet.indexOf(id.value[index]!) * weight, 0);
  return id.value.at(-1) === identityAlphabet[(31 - total % 31) % 31];
}

export function publicUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || !validDomain(parsed.hostname)) return null;
    const path = decodeURIComponent(parsed.pathname);
    if (!safeText(path) || /\/(?:contact|people|profile|private)\//iu.test(path)) return null;
    parsed.search = "";
    parsed.hash = "";
    return parsed.href;
  } catch {
    return null;
  }
}

export function dateBoundary(value: string) {
  const calendar = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/u.exec(value)?.[1];
  if (!calendar) return null;
  const day = Date.parse(calendar);
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || !Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== calendar) return null;
  return timestamp;
}

export function normalizedQuantity(text: string) {
  const value = text.normalize("NFKC").trim().replace(/^−/u, "-");
  const grouped = /^([+-]?)(\d{1,3}(?:,\d{3})+)(\.\d+)?$/u.exec(value);
  const simple = grouped ? grouped[1]! + grouped[2]!.replace(/,/gu, "") + (grouped[3] ?? "") : value;
  const parsed = /^([+-]?)(\d+)(?:\.(\d+))?$/u.exec(simple);
  if (!parsed) return value;
  const integer = parsed[2]!.replace(/^0+(?=\d)/u, "");
  const fraction = (parsed[3] ?? "").replace(/0+$/u, "");
  const signed = parsed[1] === "-" && (integer !== "0" || fraction) ? "-" : "";
  return signed + integer + (fraction ? `.${fraction}` : "");
}

export function freshness(date: string, asOf: string) {
  const published = dateBoundary(date);
  const cutoff = dateBoundary(asOf);
  if (published === null || cutoff === null || published > cutoff) return "undated";
  const days = (cutoff - published) / 86_400_000;
  return days <= 90 ? "fresh" : days <= 365 ? "aging" : "stale";
}

export function verifiedFact(row: WebFact, body: string, source: Source) {
  if (!row.quote || !body.includes(row.quote) || instruction.test(row.quote)) return null;
  if (row.dimension === "leadership-roles") {
    if (source.kind === "third-party-enrichment") return null;
    const office = row.leadership;
    const previousText = office && [office.name, office.role].every(value => row.quote.includes(value));
    if (!office || !previousText || !person.test(office.name) || !role.test(office.role) || !safeText(office.name)) return null;
    return { ...row, statement: `${office.name} · ${office.role}` };
  }
  if (!safeText(row.statement) || !row.quote.includes(row.statement) || prediction.test(row.statement)) return null;
  const measurement = row.measurement;
  if ((row.dimension === "financials" || row.dimension === "size") && /[\d零一二三四五六七八九十百千万亿]/u.test(row.statement)) {
    if (!measurement || ![measurement.value, measurement.unit, measurement.period].every(value => safeText(value) && row.statement.includes(value))) return null;
  }
  if (row.dimension === "financials" && source.kind === "third-party-enrichment") return null;
  return row;
}

export function sourceFrom(page: CompanyPage, body: string, sourceId: string, versionId: string, asOf: string): Source | null {
  const url = publicUrl(page.url);
  const retrievedAt = dateBoundary(page.retrievedAt);
  const publishedAt = page.publishedAt ? dateBoundary(page.publishedAt) : null;
  const boundary = dateBoundary(asOf);
  if (!url || retrievedAt === null || boundary === null || !sourceId || !versionId
    || publishedAt !== null && publishedAt > boundary) return null;
  const contentHash = createHash("sha256").update(body).digest("hex");
  // Use the confirmed publishing lineage if the adapter has one. Identical
  // unlabelled bodies are still collapsed into a single independence group.
  const independenceGroup = `group-${fingerprint(page.origin ? ["origin", page.origin] : ["content", contentHash]).slice(0, 16)}`;
  return { kind: page.kind, url, sourceId, versionId, retrievedAt: page.retrievedAt,
    publishedAt: publishedAt === null ? "unknown" : page.publishedAt!, contentHash, readLevel: "full-text", independenceGroup };
}
