import { constraintMatch } from "./s066-framing";
import type { Draft, Focus, Parked, ProvocationKind, Test, Theme } from "./s066-types";

const themeNames: Record<Theme, [string, string]> = {
  readiness: ["在开始前获得必要线索", "Find the information needed to get started"],
  execution: ["顺利完成关键步骤", "Complete the key step"],
  recovery: ["受阻后恢复任务", "Recover after the task stalls"],
  risk: ["明确责任和允许的风险", "Clarify responsibility and acceptable risk"],
  learning: ["用实际经历辨认卡点", "Use observed experience to locate the obstacle"],
};
const challengeKinds: ProvocationKind[] = ["who-hates-it", "opposite-true", "10x", "what-we-miss"];
const standardThemes: Theme[] = ["readiness", "execution", "recovery", "risk", "learning"];

export function challenge(drafts: Draft[], focus: Focus, zh: boolean) {
  return drafts.map(({ idea, theme }, i) => {
    const kind = challengeKinds[i % challengeKinds.length] ?? "what-we-miss";
    const frame = themeNames[theme][zh ? 0 : 1];
    const label = idea.title;
    const lines = zh ? {
      "who-hates-it": `对“${label}”的反方论证：${focus.actor}里谁会因为${frame}而被迫承担额外动作，原来的处理方式为何仍更合适？`,
      "opposite-true": `若相反的做法能更顺利地${frame}，“${label}”依赖的边界条件在哪些真实任务里不成立？`,
      "10x": `如果相关任务的量增加一个数量级，“${label}”最先在哪个环节失效，谁需要接管？`,
      "what-we-miss": `“${label}”可能忽略了非典型案例。要验证${frame}，哪些参与者和失败经历还没有被听见？`,
    } : {
      "who-hates-it": `The strongest objection to “${label}”: who among ${focus.actor} would incur extra work, and when would their existing workflow be better?`,
      "opposite-true": `If the opposite of “${label}” works better, which real cases show the assumed condition was absent?`,
      "10x": `If the volume of this task grows by an order of magnitude, where does “${label}” fail first and who would take over?`,
      "what-we-miss": `Which atypical users or interrupted tasks would expose the main weakness of “${label}”?`,
    };
    return { ideaId: idea.ideaId, kind, text: lines[kind] };
  });
}

function testFor(theme: Theme, demandUnknown: boolean, sample: Draft): Test {
  if (demandUnknown) return { form: "5-interviews", signal: "stated-interest", weakSignal: true };
  const form = theme === "readiness" ? "paper-prototype" : theme === "execution" ? sample.idea.axes.approach === "process" ? "concierge" : "paper-prototype"
    : theme === "recovery" ? "wizard-of-oz" : theme === "risk" ? "desk-research" : "data-pull";
  const signal = theme === "risk" ? "stated-interest" : "commitment";
  return { form, signal, weakSignal: signal === "stated-interest" };
}

export function converge(drafts: Draft[], focus: Focus, favorites: Set<string>, soft: string[], zh: boolean, demandUnknown: boolean) {
  const hard = drafts.filter(row => row.idea.hardConstraintConflict);
  const parked: Parked[] = hard.map(row => ({ ideaId: row.idea.ideaId, reason: "hard-constraint" }));
  const isFavorite = (row: Draft) => favorites.has(row.idea.ideaId) || row.idea.mergedFrom?.some(id => favorites.has(id)) === true;
  const pool = new Map<Theme, Draft[]>();
  for (const row of drafts) {
    if (row.idea.hardConstraintConflict) continue;
    if (!isFavorite(row) && soft.some(rule => constraintMatch(rule, row.idea.mechanism)
      || /(?:预算.{0,8}(?:有限|固定)|不能重做|\b(?:budget is fixed|no redesign)\b)/iu.test(rule) && row.idea.axes.scope === "bet")) {
      parked.push({ ideaId: row.idea.ideaId, reason: "soft-constraint" });
      continue;
    }
    const group = pool.get(row.theme) ?? [];
    group.push(row);
    pool.set(row.theme, group);
  }
  const championedThemes = standardThemes.filter(theme => pool.get(theme)?.some(isFavorite));
  const tooManyChampions = championedThemes.length > 3;
  const selectedThemes = tooManyChampions ? [] : [...new Set([...championedThemes,
    ...standardThemes.filter(theme => pool.has(theme))])].slice(0, 3);
  const shortlist = selectedThemes.flatMap(theme => {
    const rows = pool.get(theme) ?? [];
    const sample = rows.find(isFavorite) ?? rows[0];
    if (!sample) return [];
    const category = demandUnknown ? "business" : theme === "execution" ? "adoption" : theme === "risk" ? "feasibility"
      : theme === "recovery" ? "solution" : "problem";
    const first = themeNames[theme][zh ? 0 : 1];
    const assumption = zh ? demandUnknown ? "在实际试用后，团队是否愿意采取可验证的按席位采购动作？"
      : `${focus.actor}当前最关键的不确定点，是否真的能通过“${sample.idea.title}”改变实际行为？`
      : demandUnknown ? "Will a team make a verifiable per-seat purchase commitment after actual trial use?"
      : `Will “${sample.idea.title}” change an actual behavior of ${focus.actor} in this situation?`;
    const humanChoice = rows.some(isFavorite);
    return [{ ideaIds: rows.map(row => row.idea.ideaId), theme: first,
      whyInteresting: zh ? `这一方向聚焦${first}，可以比较${focus.actor}实际完成任务的方式${humanChoice ? "，并保留用户希望深入的方向" : ""}。`
        : `This direction helps compare how ${focus.actor} actually complete the task${humanChoice ? " and preserves the direction the user wants to investigate" : ""}.`,
      userChampioned: humanChoice, riskiestAssumption: { text: assumption, category },
      cheapestTest: testFor(theme, demandUnknown, sample), handoff: { to: "S071", hypothesis: assumption },
    }];
  });
  for (const [theme, rows] of pool) if (!selectedThemes.includes(theme)) {
    for (const row of rows) parked.push({ ideaId: row.idea.ideaId, reason: "user-deferred" });
  }
  return { shortlist, parked, tooManyChampions };
}
