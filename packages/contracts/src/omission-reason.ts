/**
 * Context Pack omission reasons — **closed enum, single source of truth** (Decision D-U4, 2026-07-28).
 *
 * Background: UC-0.2 only specified that the omission list carries a reason without enumerating
 * categories. These 7 categories were introduced during implementation and ratified as a closed
 * enum with the rule: **adding a new category requires an ADR; no ad-hoc additions**.
 *
 * Why a closed enum rather than an open `{ category, detail: string }`: omission reasons provide
 * human-auditable explainability, not freeform logs. An open shape would proliferate dozens of
 * phrasings and make "why didn't AI read this?" unanswerable again.
 *
 * WARNING: This enum is the backend contract for `omissions[].reason` (UC-0.2). Keys use kebab-case
 * (wire format) and are shared by backend, frontend, research screens, and brain's "What AI Read"
 * view. `lint-omission-reason.mjs` mechanically rejects any reason literal outside this table.
 *
 * WARNING (2026-07-28 relocation, coherence review B-5): Originally lived in `apps/web/lib/`,
 * causing `packages/contracts` to reverse-import from `apps/web`. Moved here into the contracts
 * package; `apps/web/lib/omission-reason.ts` now re-exports it to preserve existing import paths.
 */

export const OMISSION_REASONS = {
  withdrawn: {
    label: "已撤回",
    /** One-sentence explanation of why the item was not read — written for end users, not developers. */
    explain: "来源方行使了撤回权，该证据已退出检索（D-13 撤回链第 02 步）",
    /** Compliance omission: **must always remain visible**, never collapsed by "show top N" truncation. */
    compliance: true,
  },
  expired: {
    label: "时效过期",
    explain: "超过有效期转为待复核（监管类 12 个月 / 市场数据 6 个月），引用时必须提示已过期",
    compliance: true,
  },
  unauthorized: {
    label: "无授权",
    explain: "当前身份不在该条目的可见性范围内——两层交集鉴权未通过（UC-0.3）",
    compliance: true,
  },
  "low-confidence": {
    label: "低置信",
    explain: "置信度低于本次装配的阈值，未纳入但可在明细里查看",
    compliance: false,
  },
  budget: {
    label: "预算截断",
    explain: "token 预算用尽，按相关度排序后被截断——不是不相关，是没装下",
    compliance: false,
  },
  deduped: {
    label: "去重",
    explain: "与已纳入的条目内容重复，保留了来源更可靠的那一份",
    compliance: false,
  },
  "out-of-scope": {
    label: "越出范围",
    explain: "不在本次检索的范围内（如跨项目、跨组织，或本轮限定的材料集之外）",
    compliance: false,
  },
  /**
   * WARNING: **Eighth reason, revision E-4 (2026-07-29, adopted by deduction; enum is closed, ADR needed)**.
   *
   * I-1 states that unlocatable items must either land in `omissions` or throw `ANCHOR_MISSING`,
   * yet none of the original seven reasons represented "unlocatable" — leaving such items neither
   * cited nor explained, which is exactly the state I-2 aims to eliminate.
   *
   * WARNING: `compliance: false` is intentional: anchor resolution failure is a **technical** issue,
   * not a compliance omission; marking it `true` would crowd out genuine withdrawn/expired items in
   * the always-visible section.
   */
  unlocatable: {
    label: "无法定位",
    explain: "找不到可用的锚点（页码/时间码/消息/图像区域），无法给出可回溯的引用位置",
    compliance: false,
  },
} as const satisfies Record<string, { label: string; explain: string; compliance: boolean }>;

export type OmissionReason = keyof typeof OMISSION_REASONS;

export const OMISSION_REASON_KEYS = Object.keys(OMISSION_REASONS) as OmissionReason[];

/** Compliance omission reasons — must **never** be hidden by UI collapsing or truncation. */
export const COMPLIANCE_REASONS: OmissionReason[] = OMISSION_REASON_KEYS.filter(
  (k) => OMISSION_REASONS[k].compliance,
);

export function omissionLabel(r: OmissionReason): string {
  return OMISSION_REASONS[r].label;
}

export function omissionExplain(r: OmissionReason): string {
  return OMISSION_REASONS[r].explain;
}

export function isComplianceOmission(r: OmissionReason): boolean {
  return OMISSION_REASONS[r].compliance;
}
