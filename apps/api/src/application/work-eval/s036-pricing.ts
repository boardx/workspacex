import { currencyArithmetic, removeIncludedTax, roundRate, withinDiscount } from "./s031-forecast-arithmetic";
import type { Catalog, Contract, Input, ProposalFixture, Tier } from "./s036-proposal-types";
export const approvalOrder: Tier[] = ["none", "manager", "deal-desk", "finance-exec", "out-of-policy"];
const currency = /^[A-Z]{3}$/u;
const amount = (value: number) => Number.isFinite(value) && value >= 0;
export function priceProposal(input: Input, book: Catalog, bands?: ProposalFixture["bands"], contract?: Contract) {
  const fail = (code: string, detail: string) => ({ code, detail });
  const entries = new Map(book.entries.map(row => [row.sku, row]));
  const contractLines = new Map(contract?.items.map(row => [row.sku,row]));
  if (entries.size !== book.entries.length || contractLines.size !== (contract?.items.length ?? 0)) return fail("INVARIANT_VIOLATION", "I1 requires unique catalogue and contract SKUs.");
  const missing = [...new Set(input.requestedLines.filter(row => !entries.has(row.sku)).map(row => row.sku))];
  if (missing.length) return fail("SKU_UNKNOWN", `Unknown catalogue SKU: ${missing.join(", ")}.`);
  const selected = input.requestedLines.map(row => entries.get(row.sku)!);
  if (selected.some(row => row.currency !== input.currency || !currency.test(row.currency)) || contract && contract.currency !== input.currency) {
    return fail("CURRENCY_MISMATCH", "The selected catalogue lines or contract use a different currency.");
  }
  if (selected.some((row, i) => row.listUnitPrice === 0 && (input.requestedLines[i]?.requestedNetUnitPrice ?? 0) !== 0)) {
    return fail("INVARIANT_VIOLATION", "I1 a zero-price catalogue SKU cannot acquire a caller-defined price.");
  }
  const taxBasis = selected[0]!.taxBasis;
  if (selected.some(row => row.taxBasis !== taxBasis || !Number.isSafeInteger(row.cycleMonths) || row.cycleMonths <= 0 || !amount(row.listUnitPrice))
    || book.taxRate !== undefined && (!amount(book.taxRate) || book.taxRate > 1)
    || !Number.isSafeInteger(book.paymentTermsDays) || book.paymentTermsDays < 0
    || contract?.items.some(row => !amount(row.unitPrice) || !amount(row.quantity))
    || bands?.items.some(row => row.ceiling < 0 || row.ceiling > 1 || !Number.isFinite(row.ceiling))) {
    return fail("INVARIANT_VIOLATION", "I2 requires consistent tax basis and valid service pricing terms.");
  }
  const policy = (bands?.items ?? []).slice().sort((a,b) => a.ceiling - b.ceiling || approvalOrder.indexOf(a.tier) - approvalOrder.indexOf(b.tier));
  if (policy.some((row, i) => i > 0 && (row.ceiling === policy[i - 1]!.ceiling
    || approvalOrder.indexOf(row.tier) < approvalOrder.indexOf(policy[i - 1]!.tier)))) {
    return fail("INVARIANT_VIOLATION", "I3 approval bands must have unique ceilings and may not lower approvals at higher discounts.");
  }
  const math = currencyArithmetic(input.currency);
  let subtotal = 0n;
  const lines = input.requestedLines.map((row,i) => {
    const base = selected[i]!;
    const current = contractLines.get(row.sku) ?? (base.replacesSku && contractLines.get(base.replacesSku) || undefined);
    const net = row.requestedNetUnitPrice ?? base.listUnitPrice;
    const discountPct = base.listUnitPrice === 0 ? 0 : Number((1 - net / base.listUnitPrice).toFixed(14));
    const approvalTier: Tier = net >= base.listUnitPrice ? "none" : policy.find(band => withinDiscount(base.listUnitPrice, net, band.ceiling))?.tier ?? "out-of-policy";
    const lineTotal = math.extended(net, row.quantity, row.termMonths, base.cycleMonths);
    subtotal += lineTotal;
    return { priceLineId: `line-${i + 1}`, sku: row.sku, quantity: row.quantity, unit: base.unit,
      listUnitPrice: base.listUnitPrice, netUnitPrice: net, discountPct, termMonths: row.termMonths,
      lineTotal: math.money(lineTotal).amount, approvalTier,
      ...(contract && { lineKind: !current ? "new-sku" : base.replacesSku === current.sku ? "upgrade"
        : base.renewalCarry ? "renewal-carry" : "quantity-add",
        ...(current && { currentUnitPrice: current.unitPrice, priceErosion: net < current.unitPrice }) }),
    };
  });
  const requiredApprovalTier = lines.reduce<Tier>((tier,row) => approvalOrder.indexOf(row.approvalTier) > approvalOrder.indexOf(tier) ? row.approvalTier : tier,"none");
  const netSubtotal = taxBasis === "ex-tax" ? subtotal : book.taxRate === undefined ? null : removeIncludedTax(subtotal, book.taxRate);
  const tax = book.taxRate === undefined ? null : taxBasis === "ex-tax" ? roundRate(subtotal, book.taxRate) : subtotal - netSubtotal!;
  return { price: { currency: input.currency, taxBasis, lines, subtotalExTax: netSubtotal === null ? null : math.money(netSubtotal).amount,
    taxAmount: tax === null ? "not-computed" : math.money(tax).amount,
    total: math.money(taxBasis === "ex-tax" ? subtotal + (tax ?? 0n) : subtotal).amount,
    billingFrequency: book.billingFrequency, paymentTermsDays: book.paymentTermsDays, requiredApprovalTier } };
}
