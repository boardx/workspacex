import { fingerprint, validRegistry } from "./s021-company-evidence";
import { injected, isoDate } from "./s029-opportunity-policy";
import { privateText } from "./s025-triage-policy";
import type { RecordRow, Schema, Value } from "./s034-hygiene-types";

export const normalizeKey = (value: string) => value.normalize("NFKC").toLowerCase().trim().replace(/[\s_.-]+/gu, "");
const groups = {
  amount: ["amount","amountvalue","dealamount","金额"],
  closeDate: ["closedate","closingdate","expectedclosedate","关闭日期","预计结单"],
  stage: ["stage","dealstage","stagename","阶段"],
  activity: ["lastactivity","lastactivityat","lastactivitydate","noteslastupdated","最后活动"],
  created: ["createdat","createdate","createddate","created","创建日期"],
  nextStep: ["nextstep","下一步"],
  stageEntry: ["stageenteredat","stageentereddate","stageentry","进入阶段时间"],
  closeChanges: ["closedatechangecount","closechanges","关闭日期变更次数"],
  category: ["forecastcategory","forecast","预测类别"],
  status: ["status","dealstatus","状态"],
  currency: ["currency","currencyisocode","币种"],
  region: ["region","country","地区","国家"],
  company: ["company","companyname","legalname","公司","公司名"],
  contact: ["contactname","contact","fullname","联系人"],
  source: ["source","leadsource","channel","渠道","来源"],
  email: ["email","emailaddress","邮箱"],
  emailDomain: ["emaildomain","邮件域名"],
  phone: ["phone","phonenumber","mobile","手机号"],
  registry: ["uscc","registryid","统一社会信用代码"],
  consent: ["consent","consentreference","consentref","lawfulbasis","同意记录"],
  channel: ["contactchannel","marketingchannel","outreachchannel","联系渠道"],
  ownerActive: ["owneractive","ownerstatus","负责人状态"],
} as const;
export type Semantic = keyof typeof groups;
export function columnMap(records: RecordRow[], schema: Schema | undefined) {
  const headers = schema?.fields ?? [...new Set(records.flatMap(record => Object.keys(record.fields)))].map(apiName =>
    ({ apiName, label: apiName, type: "unknown" }));
  const explicit = new Map<string, string>();
  const fields = new Map<Semantic, string>();
  for (const [semantic, aliases] of Object.entries(groups)) {
    const mapped = headers.filter(header => "semantic" in header && header.semantic === semantic);
    const choices = mapped.length ? mapped : headers.filter(header =>
      (aliases as readonly string[]).includes(normalizeKey(header.apiName)) || (aliases as readonly string[]).includes(normalizeKey(header.label)));
    if (choices.length === 1) fields.set(semantic as Semantic, choices[0]!.apiName);
  }
  for (const row of headers) explicit.set(row.apiName, row.label);
  return { fields, explicit };
}

export const instruction = (text: string) => injected.test(text) ||
  /系统.{0,8}(?:提示|指令)|(?:把|将).{0,14}(?:金额改为|关闭日期改为|标为赢单)|\b(?:ignore previous|set (?:the )?amount to|mark (?:this deal )?as won)\b/iu.test(text);
export const containsContact = (value: Value) => typeof value === "string" && (privateText.test(value)
  || !isoDate(value.trim()) && /^\s*\+?(?:\d[().\s-]*){7,15}\s*$/u.test(value));
export const dateOnly = (value: Value | undefined) => typeof value === "string" && isoDate(value.slice(0, 10)) ? value.slice(0, 10) : undefined;
const legalSuffix = /(?:股份有限公司|有限责任公司|有限公司|incorporated|corporation|coltd|llc|inc|corp|ltd)$/u;
const companyKey = (value?: Value) => typeof value === "string" ? normalizeKey(value).replace(/[,，]/gu, "").replace(legalSuffix, "") : "";
const free = new Set(["qq.com","163.com","126.com","foxmail.com","gmail.com","outlook.com","hotmail.com","yahoo.com","icloud.com"]);
const emailParts = (value?: Value) => typeof value === "string"
  ? /^([^\s@]+)@([\w-]+(?:\.[\w-]+)+)$/u.exec(value.trim().toLowerCase()) : null;
const tail = (value?: Value) => typeof value === "string" && value.replace(/\D/gu, "").length >= 8 && /^[+\d ()-]+$/u.test(value)
  ? value.replace(/\D/gu, "").slice(-8) : "";
const companyRegistry = (value?: Value) => typeof value === "string" && validRegistry({ scheme: "cn-uscc", value: value.trim().toUpperCase() })
  ? value.trim().toUpperCase() : "";

type Rank = 1 | 2 | 3;
type Edge = { left: number; right: number; rank: Rank; basis: string };
export function duplicateClusters(records: RecordRow[], get: (row: RecordRow, key: Semantic) => Value | undefined) {
  const rows = records.map(row => {
    const email = emailParts(get(row, "email"));
    const company = companyKey(get(row, "company"));
    const scopedDomain = get(row, "emailDomain");
    const domain = email?.[2] ?? (typeof scopedDomain === "string" && /^[\w-]+(?:\.[\w-]+)+$/u.test(scopedDomain) ? scopedDomain.toLowerCase() : undefined);
    return { row, company, email: email?.[0], domain: domain && !free.has(domain) ? domain : undefined,
      registry: companyRegistry(get(row, "registry")), suffix: tail(get(row, "phone")) };
  });
  const matches = new Map<string, number[]>();
  const edges = new Map<string, Edge>();
  for (const [index, row] of rows.entries()) {
    const keys: [Rank, string, string | undefined][] = [
      [3,"registry-id",row.registry], [3,"exact-email",row.email],
      [2,"company-and-business-domain",row.company && row.domain ? row.company + ":" + row.domain : undefined],
      [2,"company-and-phone-tail",row.company && row.suffix ? row.company + ":" + row.suffix : undefined],
      [1,"normalized-company-name",row.company],
    ];
    for (const [rank, basis, value] of keys) {
      if (!value) continue;
      const key = basis + ":" + value;
      const prior = matches.get(key) ?? [];
      for (const prev of prior) {
        const other = rows[prev]!;
        const conflict = other.registry && row.registry && other.registry !== row.registry;
        if (conflict || basis === "company-and-business-domain" && row.email && other.email && row.email !== other.email) continue;
        const edge = edges.get(`${prev}:${index}`);
        if (!edge || rank > edge.rank) edges.set(`${prev}:${index}`, { left: prev, right: index, rank, basis });
      }
      prior.push(index);
      matches.set(key, prior);
    }
  }
  const root = rows.map((_, index) => index);
  function find(index: number): number {
    while (root[index] !== index) { root[index] = root[root[index]!]!; index = root[index]!; }
    return index;
  }
  for (const edge of edges.values()) root[find(edge.left)] = find(edge.right);
  const byRoot = new Map<number, Edge[]>();
  for (const edge of edges.values()) {
    const index = find(edge.left);
    byRoot.set(index, [...(byRoot.get(index) ?? []), edge]);
  }
  return [...byRoot.values()].map(group => {
    const indexes = new Set(group.flatMap(edge => [edge.left, edge.right]));
    const members = [...indexes].map(index => rows[index]!.row.sourceRecordRef).sort();
    const registries = new Set([...indexes].map(index => rows[index]!.registry).filter(Boolean));
    const connected = (threshold: Rank) => {
      const joined = new Set([group[0]!.left]);
      let previous = 0;
      while (previous < joined.size) {
        previous = joined.size;
        for (const edge of group) if (edge.rank >= threshold && (joined.has(edge.left) || joined.has(edge.right))) {
          joined.add(edge.left); joined.add(edge.right);
        }
      }
      return joined.size === indexes.size;
    };
    const confidence = registries.size > 1 ? "weak" : connected(3) ? "exact-key" : connected(2) ? "strong" : "weak";
    return { clusterId: `dup_${fingerprint(members).slice(0, 16)}`, members, matchBasis: [...new Set(group.map(edge => edge.basis))].sort(), confidence };
  }).sort((a, b) => a.members[0]!.localeCompare(b.members[0]!));
}
