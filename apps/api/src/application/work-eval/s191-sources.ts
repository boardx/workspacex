import type { FixtureToolbox } from "./fixture-tools";
import type { Input, QbrArtifact } from "./s191-types";
import { error, instant, validRef } from "./source-values";

export function day(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value) ? instant(value + "T00:00:00Z") : NaN;
}

export function qbrSources(input: Input, tools: FixtureToolbox) {
  const ctx = tools.supportContext();
  const start = day(input.periodStart);
  const end = day(input.periodEnd);
  const meeting = input.meetingDate ? day(input.meetingDate) : undefined;
  if (!Number.isFinite(start) || !(end > start) || !(end <= instant(tools.now()))
    || meeting !== undefined && !(meeting >= end)) return error("QBR_PERIOD_INVALID");
  const read = (ref: string, tool: "ticket.read" | "wx_knowledge_read" | "crm.read" | "product.usage.read" = "wx_knowledge_read") =>
    validRef(ref) && tools.has(tool) ? tools.readSupportArtifact(ref, tool) : undefined;
  const account = read(input.accountRef, "crm.read");
  if (!ctx?.actorId || account?.kind !== "qbr-account" || account.account !== input.accountRef
    || !account.assignedActors.includes(ctx.actorId)) return error("QBR_ACCOUNT_NOT_VISIBLE");

  const scoped = <K extends QbrArtifact["kind"]>(
    kind: K, ref: string | undefined, tool?: Parameters<typeof read>[1],
  ) => {
    const row = ref ? read(ref, tool) : undefined;
    if (row?.kind === kind && "account" in row && row.account === input.accountRef && "runId" in row && row.runId === ctx.runId) {
      return row as QbrArtifact & { kind: K };
    }
    return undefined;
  };
  const health = scoped("qbr-health", input.healthResultRef);
  const renewal = scoped("qbr-renewal", input.renewalContext?.s033Ref);
  const voc = scoped("qbr-voc", input.vocRef);
  const ledger = scoped("qbr-ledger", input.commitmentsLedgerRef);
  if (input.healthResultRef && !health || input.renewalContext?.s033Ref && !renewal || input.vocRef && !voc
    || input.commitmentsLedgerRef && !ledger) return error("QBR_REF_FOREIGN");
  const plan = scoped("qbr-plan", input.successPlan?.planRef);
  if (input.successPlan && !plan) return error("QBR_REF_FOREIGN");
  const matchesPeriod = (row: { start: string; end: string } | undefined) =>
    row?.start === input.periodStart && row.end === input.periodEnd;
  const usage = scoped("qbr-usage", input.usageSummary?.sourceRef, "product.usage.read");
  const support = scoped("qbr-support", input.supportSummary?.sourceRef, "ticket.read");
  if (input.usageSummary && tablesInvalid(usage, matchesPeriod, tools.has("product.usage.read"))
    || input.supportSummary && tablesInvalid(support, matchesPeriod, tools.has("ticket.read"))) return error("QBR_REF_FOREIGN");
  return { account, plan, health, renewal, voc, ledger, meeting,
    usage: matchesPeriod(usage) ? usage : undefined, support: matchesPeriod(support) ? support : undefined,
    metric: (ref?: string) => { const row = scoped("qbr-goal-metric", ref); return matchesPeriod(row) ? row : undefined; },
    claim: (ref?: string) => { const row = scoped("qbr-claim", ref); return matchesPeriod(row) ? row : undefined; },
    roadmap: (ref: string) => scoped("qbr-roadmap", ref) };
}

function tablesInvalid<T>(row: T | undefined, valid: (row: T | undefined) => boolean, toolAvailable: boolean) {
  return toolAvailable && !valid(row);
}
