import { dateBoundary, normalized, publicUrl, safeText, validDomain, validRegistry } from "./s021-company-evidence";

export interface ProspectRef { sourceId: string; versionId: string; citationAnchor: string; accessibleAt: string }
export type Dimension = "industry" | "size" | "geo" | "tech" | "org-type" | "trigger" | "other";
export interface Criterion { id: string; dimension: Dimension; predicate: string; origin: "evidence" | "stated"; evidenceRef?: ProspectRef; required: boolean }
export interface ProspectHint { name: string; domain?: string; registryId?: string; leadId?: string }
export interface ProspectEntity { id: string; displayName: string; legalName?: string; domains?: string[]; registryId?: string }
interface Observation { anchor: string; quote: string }
export interface ProspectFact extends Observation { dimension: Dimension; value: string }
export interface ProspectSignal extends Observation {
  kind: "funding" | "hiring" | "expansion" | "tender" | "leadership" | "tech-change" | "other";
  observedAt: string;
}
export interface ProspectPage {
  entityId: string;
  url: string;
  state: "ok" | "unavailable";
  facts?: ProspectFact[];
  signals?: ProspectSignal[];
  snippet?: string;
}
export interface ProspectSeed { band: "top" | "bottom"; facts: ProspectFact[] }
export type SuppressionReason = "do-not-contact" | "competitor" | "restricted-industry";
export interface ProspectFixture {
  directory?: ProspectEntity[];
  web?: { state: "ok" | "unavailable"; candidates: ProspectHint[] };
  suppression?: { state: "ok" | "denied"; entries: Record<string, SuppressionReason> };
  crm?: { state: "ok" | "denied"; entries: Record<string, "customer" | "open-opportunity"> };
}

const privateProfile = /(?:linkedin\.com\/(?:in|pub)\/|(?:twitter|facebook|instagram|x)\.com\/|wechat\s*(?:id|号)|(?<!\d)(?:\(?\d{3}\)?[ .-])\d{3}[ .-]\d{4}(?!\d))/iu;
export const outputSafe = (value: string) => safeText(value) && !privateProfile.test(value);
export const domain = (value?: string) => {
  const host = value?.trim().toLowerCase();
  return host && validDomain(host) && outputSafe(host) ? host : undefined;
};
export const registry = (value?: string) => {
  const id = value?.trim().toUpperCase();
  return id && validRegistry({ scheme: "cn-uscc", value: id }) ? id : undefined;
};
const companyName = (value: string) => normalized(value).replace(/(?:有限责任公司|股份有限公司|有限公司|coltd|incorporated|corporation|inc|llc|ltd)$/u, "");

export function resolveProspect(hint: ProspectHint, entities: ProspectEntity[], jurisdiction: "CN" | "US") {
  const host = domain(hint.domain);
  const id = jurisdiction === "CN" ? registry(hint.registryId) : undefined;
  const byHost = host ? entities.filter(row => row.domains?.some(item => domain(item) === host)) : [];
  const byRegistry = id ? entities.filter(row => registry(row.registryId) === id) : [];
  if (byRegistry.length && byHost.length && !byRegistry.some(row => byHost.includes(row))) {
    return { count: new Set([...byRegistry, ...byHost]).size };
  }
  const name = companyName(hint.name);
  const byName = name ? entities.filter(row => [row.displayName, row.legalName].some(item => item && companyName(item) === name)) : [];
  const candidates = byRegistry.length ? byRegistry : byHost.length ? byHost : id || host ? [] : byName;
  return { count: candidates.length, entity: candidates.length === 1 ? candidates[0] : undefined };
}

/** Parse the intake table without interpreting formula cells or exposing ignored columns. */
export function readProspectCsv(text: string): ProspectHint[] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let state: "start" | "unquoted" | "quoted" | "closed" = "start";
  const endField = () => { row.push(field.trim()); field = ""; state = "start"; };
  const endRow = () => { endField(); if (row.some(Boolean)) rows.push(row); row = []; };
  const body = text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  for (let index = 0; index < body.length; index++) {
    const char = body[index]!;
    if (state === "quoted") {
      if (char === '"' && body[index + 1] === '"') { field += char; index++; }
      else if (char === '"') state = "closed";
      else field += char;
    } else if (char === ",") endField();
    else if (char === "\n") endRow();
    else if (char === '"' && state === "start") state = "quoted";
    else if (char === '"' || state === "closed") return null;
    else { field += char; state = "unquoted"; }
  }
  if (state === "quoted") return null;
  endRow();
  const header = rows.shift()?.map(normalized);
  if (!header || new Set(header).size !== header.length || !header.includes("company") || rows.some(item => item.length !== header.length)) return null;
  return rows.map(item => ({
    name: item[header.indexOf("company")] ?? "",
    domain: item[header.indexOf("domain")],
    registryId: item[header.indexOf("registryid")],
    leadId: item[header.indexOf("leadid")],
  }));
}

export function observationRef(
  document: { sourceId: string; versionId: string; body: string }, item: Observation, now: string,
): ProspectRef | undefined {
  if (![document.sourceId, document.versionId, item.anchor, item.quote].every(outputSafe)
    || item.quote.length < 3 || !document.body.split(/\r?\n/u).some(line => line.trim() === item.quote)) return;
  return { sourceId: document.sourceId, versionId: document.versionId, citationAnchor: item.anchor, accessibleAt: now };
}

export const eligiblePage = (page: ProspectPage) => outputSafe(page.url) && !!publicUrl(page.url) && !/\.pdf(?:[?#]|$)/iu.test(page.url);

export function criterionMatch(criterion: Criterion, value: string, eventDate?: string, asOf?: number): boolean | undefined {
  if (criterion.dimension === "size") {
    const range = /^(?:员工\s*|employees?\s+)?(\d+)\s*[-–—至]\s*(\d+)$/iu.exec(criterion.predicate.normalize("NFKC").trim());
    if (range) return /^\d+$/u.test(value) ? Number(value) >= Number(range[1]) && Number(value) <= Number(range[2]) : undefined;
  }
  if (criterion.dimension === "trigger") {
    const period = /^(?:近\s*(\d+)\s*[个]?月(?:有)?\s*(.+)|(.+) in the (?:last|past) (\d+) months?)$/iu.exec(criterion.predicate.trim());
    if (period) {
      const observed = eventDate ? dateBoundary(eventDate) : null;
      if (observed === null || asOf === undefined || observed > asOf || normalized(period[2] ?? period[3]!) !== normalized(value)) return;
      const threshold = new Date(asOf);
      const day = threshold.getUTCDate();
      threshold.setUTCDate(1);
      threshold.setUTCMonth(threshold.getUTCMonth() - Number(period[1] ?? period[4]));
      const lastDay = new Date(Date.UTC(threshold.getUTCFullYear(), threshold.getUTCMonth() + 1, 0)).getUTCDate();
      threshold.setUTCDate(Math.min(day, lastDay));
      return observed >= threshold.getTime();
    }
  }
  return normalized(criterion.predicate) === normalized(value);
}
