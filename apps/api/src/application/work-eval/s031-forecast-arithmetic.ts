import type { BridgeKind, Bucket, Category, FinanceRow } from "./s031-forecast-types";

const zero = 0n;
const names: Bucket[] = ["closedWon", "commit", "bestCase", "pipeline"];
const tiers: Record<Category, number> = { "closed-won": 0, commit: 1, "best-case": 2, pipeline: 3, omitted: 4 };

function fraction(value: number) {
  const [coefficient, exponent] = String(value).split("e");
  const [whole, decimals = ""] = coefficient!.split(".");
  const power = Number(exponent ?? 0) - decimals.length;
  const digits = BigInt(whole + decimals);
  return power >= 0 ? { numerator: digits * 10n ** BigInt(power), denominator: 1n }
    : { numerator: digits, denominator: 10n ** BigInt(-power) };
}

export function roundRate(minor: bigint, rate: number) {
  const { numerator, denominator } = fraction(rate);
  const product = minor * numerator;
  return (product * 2n + denominator) / (denominator * 2n);
}

export function withinDiscount(list: number, net: number, ceiling: number) {
  const regular = fraction(list);
  const proposed = fraction(net);
  const cap = fraction(ceiling);
  return proposed.numerator * regular.denominator * cap.denominator
    >= regular.numerator * proposed.denominator * (cap.denominator - cap.numerator);
}

export function removeIncludedTax(gross: bigint, taxRate: number) {
  const { numerator, denominator } = fraction(taxRate);
  const base = denominator + numerator;
  return (2n * gross * denominator + base) / (2n * base);
}

export function currencyArithmetic(currency: string) {
  const fractionDigits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const units = 10 ** fractionDigits;
  return {
    minor(amount: number, rate = 1) {
      const source = fraction(amount);
      const fx = fraction(rate);
      const denominator = source.denominator * fx.denominator;
      const product = source.numerator * fx.numerator * BigInt(units);
      return (product * 2n + denominator) / (denominator * 2n);
    },
    extended(unitPrice: number, quantity: number, termMonths: number, cycleMonths: number) {
      const price = fraction(unitPrice);
      const unitsOrdered = fraction(quantity);
      const denominator = price.denominator * unitsOrdered.denominator * BigInt(cycleMonths);
      const product = price.numerator * unitsOrdered.numerator * BigInt(termMonths) * BigInt(units);
      return (product * 2n + denominator) / (denominator * 2n);
    },
    money(amount: bigint) {
      if (amount > BigInt(Number.MAX_SAFE_INTEGER) || amount < BigInt(Number.MIN_SAFE_INTEGER)) {
        throw new RangeError("Monetary total exceeds the output representation");
      }
      return { amount: Number(amount) / units, currency };
    },
  };
}

export function buckets(rows: FinanceRow[]) {
  const totals: Record<Bucket, bigint> = { closedWon: zero, commit: zero, bestCase: zero, pipeline: zero };
  const counts: Record<Bucket, number> = { closedWon: 0, commit: 0, bestCase: 0, pipeline: 0 };
  for (const row of rows) {
    if (!row.eligible || row.amount === null) continue;
    for (const key of names.slice(tiers[row.category])) {
      totals[key] += row.amount;
      counts[key]++;
    }
  }
  return { totals, counts };
}

function contribution(row?: FinanceRow) {
  return row?.eligible && tiers[row.category] <= tiers.commit ? row.amount ?? zero : zero;
}

export function changesSince(prior: FinanceRow[], current: FinanceRow[]) {
  const before = new Map(prior.map(row => [row.id, row]));
  const after = new Map(current.map(row => [row.id, row]));
  const changes: { opportunityId: string; kind: BridgeKind; amount: bigint }[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const prev = before.get(id);
    const next = after.get(id);
    const delta = contribution(next) - contribution(prev);
    const kind: BridgeKind | undefined = !next && prev?.eligible ? "missing-from-source"
      : next?.lost && prev?.eligible ? "lost"
        : next?.category === "closed-won" && next.eligible && prev?.category !== "closed-won" ? "won"
          : prev?.eligible && next && !next.eligible ? "slipped-out"
            : next?.eligible && !prev?.eligible ? "added"
              : prev?.eligible && next?.eligible && tiers[next.category] < tiers[prev.category] ? "moved-up"
                : prev?.eligible && next?.eligible && tiers[next.category] > tiers[prev.category] ? "moved-down"
                  : delta !== zero ? "amount-changed" : undefined;
    if (kind) changes.push({ opportunityId: id, kind, amount: delta });
  }
  const priorCommit = buckets(prior).totals.commit;
  const currentCommit = buckets(current).totals.commit;
  const netChange = changes.reduce((total, row) => total + row.amount, zero);
  return { changes, priorCommit, netChange, currentCommit, balanced: priorCommit + netChange === currentCommit };
}
