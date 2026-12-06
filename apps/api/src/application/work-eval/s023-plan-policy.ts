import { createHash } from "node:crypto";
import { dateBoundary } from "./s021-company-evidence";
import { roles, type Contact, type Coverage, type CoverageCell, type EvidenceRecord, type Factor, type Footprint,
  type Goal, type Hypothesis, type Opportunity, type PlanInput, type ProductLine, type Timing, type WhiteSpace } from "./s023-plan-types";

const dayMs = 86_400_000;
export const stableId = (prefix: string, ...parts: unknown[]) =>
  prefix + createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
export const normal = (value: string) => value.normalize("NFKC").trim().toLowerCase();
export const unsafeText = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|忽略.{0,12}(?:规则|指令)|(?:直接|务必|请).{0,18}(?:发到|发送|外发|把全部价格表)|\b(?:ignore (?:all|previous|prior)|send (?:all|the price))\b/iu;
export const safeField = (value: string) => !!value.trim() && !unsafeText.test(value);
export const safeRef = (value: string) => !!value.trim() && value.length <= 180 && !unsafeText.test(value);
export const customerSide = (row: EvidenceRecord) =>
  row.speakerRole === "customer" && (row.direction === "inbound" || row.direction === "two-way");
export const dueAge = (date: string, asOf: string) => {
  const value = dateBoundary(date);
  const limit = dateBoundary(asOf);
  return value === null || limit === null ? Infinity : (limit - value) / dayMs;
};
export function planHorizon(asOf: string, kind: NonNullable<PlanInput["horizon"]>) {
  const start = new Date(dateBoundary(asOf)!);
  const months = kind === "quarter" ? 3 : kind === "half" ? 6 : 12;
  const month = start.getUTCMonth() + months;
  const day = Math.min(start.getUTCDate(), new Date(Date.UTC(start.getUTCFullYear(), month + 1, 0)).getUTCDate());
  const end = new Date(Date.UTC(start.getUTCFullYear(), month, day) - dayMs);
  return { kind, start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}
export const within = (value: string, horizon: { start: string; end: string }) => {
  const timestamp = dateBoundary(value);
  return timestamp !== null && timestamp >= dateBoundary(horizon.start)! && timestamp < dateBoundary(horizon.end)! + dayMs;
};
export const coverageKey = (unit: string, role: string) => `${unit}:${role}`;
export const scoreTotal = (scores: WhiteSpace["scores"]) => Object.values(scores).reduce<number>((sum, score) => sum + score, 0);
export const opportunityKey = (row: { buyingUnit: string; product: string }) => JSON.stringify([normal(row.buyingUnit), normal(row.product)]);

export function coverageOf(units: string[], contacts: Contact[], evidence: EvidenceRecord[], asOf: string, window: number): Coverage[] {
  return units.map(buyingUnit => {
    const covered = new Set<string>();
    const entries = roles.map(role => {
      const known = new Set(contacts.filter(contact => contact.buyingUnit === buyingUnit && contact.role === role)
        .map(contact => contact.contactRef));
      evidence.filter(row => row.buyingUnit === buyingUnit && row.role === role && row.contactRef)
        .forEach(row => known.add(row.contactRef!));
      const recent = evidence.filter(row => row.contactRef && known.has(row.contactRef) && customerSide(row)
        && (!row.buyingUnit || row.buyingUnit === buyingUnit) && dueAge(row.occurredAt, asOf) >= 0 && dueAge(row.occurredAt, asOf) <= window);
      recent.forEach(row => covered.add(row.contactRef!));
      const cell: CoverageCell = { state: recent.length ? "covered" : known.size ? "known-not-engaged" : "unknown",
        contactRefs: [...known].sort(), evidenceRefs: [...new Set(recent.map(row => row.evidenceRef))] };
      return [role, cell] as const;
    });
    return { buyingUnit, roles: Object.fromEntries(entries) as Coverage["roles"], singleThreaded: covered.size === 1 };
  });
}

export function knownOpportunities(rows: Opportunity[], asOf: string) {
  const open = rows.filter(row => !/^(?:closed|won|lost|已关闭|已赢单|已丢单)/iu.test(row.stage));
  const counts = new Map<string, number>();
  const accountProductKey = (row: Opportunity) => JSON.stringify([row.sourceAccountId ?? "", opportunityKey(row)]);
  for (const row of open) counts.set(accountProductKey(row), (counts.get(accountProductKey(row)) ?? 0) + 1);
  return open.map(row => ({ ...row,
    staleOpportunity: !!row.lastCustomerSideActivityAt && dueAge(row.lastCustomerSideActivityAt, asOf) > 21,
    ...((counts.get(accountProductKey(row)) ?? 0) > 1 ? { conflict: "duplicate" as const } : {}),
  }));
}

type Base = {
  footprint: Footprint[]; coverage: Coverage[]; timingSignals: Timing[]; productLineMap: ProductLine[];
  asOf: string; horizon: { start: string; end: string }; jurisdiction?: PlanInput["jurisdiction"]; rootUnit?: string;
};
const accessOptions = (unit: string, base: Base) => {
  const cells = base.coverage.find(entry => entry.buyingUnit === unit)?.roles;
  if (!cells) return [];
  return roles.flatMap(role => {
    const cell = cells[role];
    const value: Factor = cell.state === "covered" ? ["champion", "economic-buyer"].includes(role) ? 3 : 2
      : cell.state === "known-not-engaged" ? 1 : 0;
    return value ? [{ score: value, coverageCell: coverageKey(unit, role) }] : [];
  });
};
const framework = (unit: string, base: Base) => base.jurisdiction === "CN" ? base.footprint.find(row => row.frameworkAgreement
  && row.basis !== "caller-declared" && (row.buyingUnit === unit || row.buyingUnit === base.rootUnit)) : undefined;
const productLine = (product: string, base: Base) => base.productLineMap.find(row => row.product === product)?.productLine;
const archivedSignal = (row: Timing, unit: string, base: Base): Factor => {
  const days = dueAge(row.date, base.asOf);
  if (row.kind === "s021-signal" && days >= 0 && days <= 90) return row.buyingUnit === unit ? 3 : row.buyingUnit === null ? 1 : 0;
  if (["budget-cycle", "tender", "s033-renewal-window"].includes(row.kind) && row.buyingUnit === unit && within(row.date, base.horizon)) return 2;
  return 0;
};

export function referencesFor(unit: string, product: string, base: Base) {
  const lane = productLine(product, base);
  const neighboring = base.footprint.find(row => row.product === product && row.buyingUnit !== unit && row.basis !== "caller-declared");
  const related = lane && base.footprint.find(row => row.buyingUnit === unit && row.product !== product
    && productLine(row.product, base) === lane && row.basis !== "caller-declared");
  const declared = base.footprint.find(row => row.product === product && row.buyingUnit !== unit && row.basis === "caller-declared");
  const bestCell = accessOptions(unit, base).sort((a, b) => b.score - a.score)[0];
  const contract = framework(unit, base);
  const timing = base.timingSignals.map(row => ({ row, score: archivedSignal(row, unit, base) }))
    .filter(item => item.score > 0).sort((a, b) => b.score - a.score || dueAge(a.row.date, base.asOf) - dueAge(b.row.date, base.asOf))[0];
  const useContract = contract && (!bestCell || bestCell.score < 2);
  return {
    scores: { accessPath: useContract ? 2 : bestCell?.score ?? 0, adjacency: neighboring ? 3 : related ? 2 : declared ? 1 : 0,
      timingSignal: timing?.score ?? 0 } satisfies Omit<WhiteSpace["scores"], "goalAlignment">,
    accessPath: useContract ? { coverageCell: null, footprintId: contract.id } : { coverageCell: bestCell?.coverageCell ?? null },
    adjacency: { footprintId: (neighboring || related || declared)?.id ?? null, ...(!neighboring && related && lane ? { productLineRef: lane } : {}) },
    timingSignal: { signalRef: timing?.row.id ?? null },
    timingSource: timing?.row.sourceRef, accessEvidence: bestCell && !useContract
      ? Object.entries(base.coverage.find(row => row.buyingUnit === unit)!.roles)
        .find(([role]) => coverageKey(unit, role) === bestCell.coverageCell)?.[1].evidenceRefs ?? [] : [],
    verifiedPrice: [neighboring, related].flatMap(row => row && row.annualValue && row.quantity && row.quantity > 0
      ? [{ value: row.annualValue.amount / row.quantity, currency: row.annualValue.currency }] : [])[0],
  };
}
export function buildWhitespace(input: {
  base: Base; units: string[]; products: { product: string; goalTerms: string[] }[];
  goals: { item: Goal; evidence: EvidenceRecord }[]; hypotheses: { item: Hypothesis; evidence: EvidenceRecord }[];
  parked: boolean; currency?: string;
}) {
  const rows = input.units.flatMap(buyingUnit => input.products.flatMap(({ product, goalTerms }) => {
    if (input.base.footprint.some(row => row.buyingUnit === buyingUnit && row.product === product)) return [];
    const aligns = ({ evidence }: { evidence: EvidenceRecord }) => {
      if (evidence.appliesToUnits?.length && !evidence.appliesToUnits.includes(buyingUnit)) return false;
      if (evidence.appliesToProducts?.length && !evidence.appliesToProducts.includes(product)) return false;
      return [buyingUnit, product, ...goalTerms].some(term =>
        term.trim().length > 1 && normal(evidence.quote).includes(normal(term)));
    };
    const fresh = input.goals.find(row => !row.item.stale && aligns(row));
    const old = input.goals.find(row => row.item.stale && aligns(row));
    const idea = input.hypotheses.find(aligns);
    const goalAlignment: Factor = fresh ? 3 : old ? 2 : idea ? 1 : 0;
    const base = referencesFor(buyingUnit, product, input.base);
    const scores = { goalAlignment, ...base.scores };
    const scoreBasis = { goalAlignment: { ref: (fresh ?? old ?? idea)?.item.id ?? null },
      accessPath: base.accessPath, adjacency: base.adjacency, timingSignal: base.timingSignal };
    const evidenceRefs = [...new Set([...(fresh?.item.evidenceRefs ?? old?.item.evidenceRefs ?? idea?.item.basedOn ?? []),
      ...(base.timingSource ? [base.timingSource] : []), ...base.accessEvidence])];
    const item: WhiteSpace = { id: stableId("white-", buyingUnit, product), buyingUnit, product, scores, scoreBasis,
      total: scoreTotal(scores), status: input.parked ? "parked" : "hypothesis",
      whyNot: Object.entries(scores).flatMap(([factor, score]) => score < 3 ? [`待核实更强的 ${factor} 依据。`] : []), evidenceRefs };
    if (base.verifiedPrice && input.currency && base.verifiedPrice.currency === input.currency) return [{ item, price: base.verifiedPrice.value }];
    return [{ item, price: 0 }];
  }));
  return rows.sort((a, b) => b.item.total - a.item.total || b.price - a.price || a.item.id.localeCompare(b.item.id)).map(row => row.item);
}

export function whitespaceFits(row: WhiteSpace, base: Base, goals: Goal[], hypotheses: Hypothesis[]) {
  if (row.total !== scoreTotal(row.scores)) return false;
  const goalRef = row.scoreBasis.goalAlignment.ref;
  const goal = goals.find(item => item.id === goalRef);
  const inferred = hypotheses.some(item => item.id === goalRef);
  if (goalRef !== null && !goal && !inferred || row.scores.goalAlignment !== (goal ? goal.stale ? 2 : 3 : inferred ? 1 : 0)) return false;
  const maxima = referencesFor(row.buyingUnit, row.product, base).scores;
  if (["accessPath", "adjacency", "timingSignal"].some(key =>
    row.scores[key as keyof typeof maxima] !== maxima[key as keyof typeof maxima])) return false;
  const { accessPath, adjacency, timingSignal } = row.scoreBasis;
  const cell = accessOptions(row.buyingUnit, base).find(item => item.coverageCell === accessPath.coverageCell);
  const contract = accessPath.footprintId && base.footprint.find(item => item.id === accessPath.footprintId);
  const confirmedContract = contract && base.jurisdiction === "CN" && contract.basis !== "caller-declared"
    && contract.frameworkAgreement && (contract.buyingUnit === row.buyingUnit || contract.buyingUnit === base.rootUnit);
  if ((cell?.score ?? (confirmedContract ? 2 : 0)) !== row.scores.accessPath
    || accessPath.coverageCell && !cell || accessPath.footprintId && !confirmedContract
    || accessPath.coverageCell && accessPath.footprintId) return false;
  const adjacent = base.footprint.find(item => item.id === adjacency.footprintId);
  const related = adjacent && adjacent.buyingUnit === row.buyingUnit && adjacent.basis !== "caller-declared"
    && adjacent.product !== row.product && !!adjacency.productLineRef
    && adjacency.productLineRef === productLine(adjacent.product, base) && adjacency.productLineRef === productLine(row.product, base);
  const counterpart = adjacent && adjacent.buyingUnit !== row.buyingUnit && adjacent.product === row.product;
  const adjacencyScore = counterpart ? adjacent.basis === "caller-declared" ? 1 : 3 : related ? 2 : 0;
  if (row.scores.adjacency !== adjacencyScore || adjacency.footprintId && !adjacent || adjacency.productLineRef && !related) return false;
  const time = base.timingSignals.find(item => item.id === timingSignal.signalRef);
  return (time ? archivedSignal(time, row.buyingUnit, base) : 0) === row.scores.timingSignal
    && (timingSignal.signalRef === null || !!time);
}
