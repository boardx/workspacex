import { horizonIndex, type Loaded, type Schedule } from "./s069-plan";
import { rounded } from "./s069-sources";
import type { Change, Item, PriorItem } from "./s069-types";

function changesFor(prior?: PriorItem, item?: Item): Change[] {
  if (!prior) return ["added"];
  if (!item) return ["removed"];
  const changes: Change[] = [];
  if (prior.horizon !== item.horizon) changes.push("horizon-moved");
  if (prior.commitment !== item.commitment) changes.push("commitment-changed");
  if (prior.scopeCut !== item.scopeCut) changes.push("scope-cut");
  if (prior.targetWindow && item.targetWindow && prior.targetWindow !== item.targetWindow) changes.push("target-window-moved");
  return changes;
}

export function revision(context: Loaded, schedule: Schedule) {
  const old = context.prior?.items ?? [];
  if (!context.prior) return { changeLog: [], churnNow: null, whiplashFlag: false };
  const prior = new Map(old.map(row => [row.initiativeId, row]));
  const current = new Map(schedule.items.map(row => [row.initiativeId, row]));
  const oldCommitments = old.filter(row => row.horizon === "now" && row.commitment === "committed");
  const lost = oldCommitments.filter(row => current.get(row.initiativeId)?.commitment !== "committed").length;
  const churnNow = oldCommitments.length ? rounded(lost / oldCommitments.length) : null;
  const changeLog = [...new Set([...prior.keys(), ...current.keys()])].flatMap(id => {
    const before = prior.get(id);
    const after = current.get(id);
    const itemId = after?.itemId ?? before?.itemId;
    if (!itemId) return [];
    const evidence = context.evidence.filter(entry => entry.record.initiatives.includes(id));
    const delayed = before?.horizon === "now" && before.commitment === "committed" && (!after || horizonIndex[after.horizon] > 0);
    const affectedStakeholders = delayed ? [...new Set(before.requestedBy ?? [])] : [];
    return changesFor(before, after).map(change => ({ itemId, change, trigger: evidence[0]?.record.trigger ?? "strategy",
      evidenceRefs: evidence.map(entry => entry.ref), ...(evidence.length ? {} : { decidedBy: context.principal }), affectedStakeholders }));
  });
  return { changeLog, churnNow, whiplashFlag: (churnNow ?? 0) > .3 };
}

export function observations(context: Loaded, schedule: Schedule, whiplashFlag: boolean, zh: boolean) {
  const rows: { code: string; detail: string }[] = [];
  const add = (code: string, chinese: string, english: string) => rows.push({ code, detail: zh ? chinese : english });
  const { mix } = schedule.capacityLedger;
  if (mix.bet === 0) add("NO_BETS", "本期与下期没有战略押注。", "Now and Next contain no strategic bets.");
  if (mix.foundation === 0) add("NO_FOUNDATION", "本期与下期没有基础能力投入。", "Now and Next contain no foundation work.");
  if (schedule.items.some(row => row.outcomeLink === "unanchored")) add("UNANCHORED_SHARE",
    "若干举措缺少结果指标锚点，已延后。", "Initiatives without outcome anchors were deferred.");
  if (schedule.adjustments.some(row => row.rule === "C3")) add("OVERLOAD", "有举措因容量或截止约束延后。", "Some initiatives were deferred by capacity or deadline constraints.");
  const repeated = (context.prior?.churnNow ?? 0) > .3 && (context.prior?.previousChurnNow ?? 0) > .3;
  if (whiplashFlag || repeated) add("WHIPLASH", "近期本期承诺的变动率超过阈值。", "Recent changes to committed Now initiatives exceeded the churn threshold.");
  return rows;
}
