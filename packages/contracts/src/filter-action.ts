/**
 * Five filter actions — **closed enum, single source of truth** (UC-0.2 R3 step 3 / F11).
 *
 * ## Why this file exists separately
 *
 * It was previously declared in **two** places: `context-pack.ts` used
 * `recall / downweight / exclude / paired / lead`, while `apps/web/lib/mock/brain.ts` used
 * `recall / downweight / exclude / pair / clue` — the last two keys mismatched silently until
 * someone tried to correlate the UI's paired badge with `paired` in `items[].retrievalReasons`.
 *
 * Following the same pattern as `omission-reason.ts`, **key + display label + explanation** are
 * centralized here: `context-pack.ts` builds the `FilterAction` Zod enum from these keys, and the
 * frontend reads display labels from here.
 *
 * ## Why `tracedIn` is functional, not decorative
 *
 * The five actions leave traces in **different** places (see `KNOWN_CONTRACT_GAPS.G1` in
 * `context-pack.ts`): four of them include the candidate in `items[]`, so their traces live in
 * `items[].retrievalReasons`; `exclude` keeps the candidate **out** of `items[]`, so its trace
 * can only live in `omissions[]`. Encoding this as a field enables mechanical assertions that all
 * five actions are traced rather than silently dropping the fifth.
 */

/** Which section of a Context Pack records the trace for a given filter action. See file header. */
export type FilterActionTraceSite = "items" | "omissions";

export const FILTER_ACTIONS = {
  recall: {
    label: "召回",
    explain: "只取「生效」「待复核」两态；待复核仍进候选，但不参与定题强度计算",
    tracedIn: "items",
  },
  downweight: {
    label: "降权",
    explain: "适用范围不匹配（如「波兰不在本项目范围」）→ 标「跨范围引用」后降权保留——降权不等于排除",
    tracedIn: "items",
  },
  exclude: {
    label: "排除",
    /**
     * WARNING: Excluded candidates are **not in `items[]`**, so their traces can only appear in
     * `omissions[]`. Withdrawn entries are permanently excluded, while their counter-example text
     * is recalled separately as a lesson — that second entry is a distinct candidate traced under
     * `recall`, not `exclude`.
     */
    explain: "已撤销条目永久排除；其反例文本作为「教训」另行召回（那是另一条候选）",
    tracedIn: "omissions",
  },
  paired: {
    label: "成对",
    explain: "冲突事实的两条同时注入，引擎不替人选——两侧都标记，只标一侧会让这一对看起来像「正文 + 反驳」",
    tracedIn: "items",
  },
  lead: {
    label: "线索",
    explain: "图谱路径只给固定加成，不单独决定结果",
    tracedIn: "items",
  },
} as const satisfies Record<string, { label: string; explain: string; tracedIn: FilterActionTraceSite }>;

export type FilterActionKey = keyof typeof FILTER_ACTIONS;

export const FILTER_ACTION_KEYS = Object.keys(FILTER_ACTIONS) as FilterActionKey[];

/** Actions whose traces are recorded in `items[].retrievalReasons`. */
export const ITEM_TRACED_ACTIONS: FilterActionKey[] = FILTER_ACTION_KEYS.filter(
  (k) => FILTER_ACTIONS[k].tracedIn === "items",
);

/** Actions whose traces can only appear in `omissions[]` — non-emptiness here is evidence of gap G1. */
export const OMISSION_TRACED_ACTIONS: FilterActionKey[] = FILTER_ACTION_KEYS.filter(
  (k) => FILTER_ACTIONS[k].tracedIn === "omissions",
);

export function filterActionLabel(a: FilterActionKey): string {
  return FILTER_ACTIONS[a].label;
}

export function filterActionExplain(a: FilterActionKey): string {
  return FILTER_ACTIONS[a].explain;
}

export function filterActionTracedIn(a: FilterActionKey): FilterActionTraceSite {
  return FILTER_ACTIONS[a].tracedIn;
}
