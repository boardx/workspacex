/**
 * F161 `getUsageReport` -- Read use case for the "Usage Monitoring" tab.
 *
 * This layer does only two things: translate the window into a start timestamp, and shape the
 * repository's raw aggregates into a matrix. **Shares are computed once here** (not on the
 * frontend) -- computing on the frontend would invite two rounding conventions shown side by side
 * on the same screen.
 */
import type { OrgId } from "../../domain/org-id";
import type { UsageAggregateRepository, UsageWindowKey } from "./token-quota-ports";

export interface GetUsageReportOutput {
  readonly window: UsageWindowKey;
  readonly totalTokens: number;
  readonly callCount: number;
  readonly failedCallCount: number;
  readonly activeMemberCount: number;
  readonly models: readonly string[];
  readonly rows: readonly {
    readonly userId: string;
    readonly displayName: string;
    readonly perModel: readonly number[];
    readonly total: number;
  }[];
  readonly distribution: readonly {
    readonly modelId: string;
    readonly tokens: number;
    readonly share: number;
  }[];
}

export async function getUsageReport(
  deps: { readonly repo: UsageAggregateRepository },
  input: { readonly orgId: OrgId; readonly window: UsageWindowKey },
): Promise<GetUsageReportOutput> {
  const agg = await deps.repo.readUsage(input.orgId, input.window);

  /*
   * Column order: descending by total usage of that model within the window.
   * ⚠ Do not use a hardcoded model list (like the fixed five columns in `lib/mock/admin-limits.USAGE_MATRIX_MODELS`):
   *   hardcoded columns keep showing five empty columns after an org switches models, while the
   *   model actually in use has no column at all. When there are zero calls in the window,
   *   `models` is empty -- the UI renders an empty state instead of five zeros.
   */
  const byModel = new Map<string, number>();
  for (const c of agg.cells) byModel.set(c.modelId, (byModel.get(c.modelId) ?? 0) + c.tokens);
  const models = [...byModel.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);

  const byUser = new Map<string, { displayName: string; perModel: number[]; total: number }>();
  for (const c of agg.cells) {
    const row = byUser.get(c.userId)
      ?? { displayName: c.displayName, perModel: models.map(() => 0), total: 0 };
    const idx = models.indexOf(c.modelId);
    if (idx >= 0) row.perModel[idx] = (row.perModel[idx] ?? 0) + c.tokens;
    row.total += c.tokens;
    byUser.set(c.userId, row);
  }

  const rows = [...byUser.entries()]
    .map(([userId, r]) => ({ userId, displayName: r.displayName, perModel: r.perModel, total: r.total }))
    .sort((a, b) => b.total - a.total);

  const totalTokens = agg.totalTokens;
  const distribution = models.map((modelId) => {
    const tokens = byModel.get(modelId) ?? 0;
    // Record share as 0 instead of NaN when denominator is 0 -- NaN renders as blank in the UI,
    // looking like "this row has no data" when actually "the whole window has no data".
    return { modelId, tokens, share: totalTokens === 0 ? 0 : tokens / totalTokens };
  });

  return {
    window: input.window,
    totalTokens,
    callCount: agg.callCount,
    failedCallCount: agg.failedCallCount,
    activeMemberCount: byUser.size,
    models,
    rows,
    distribution,
  };
}
