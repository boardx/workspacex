/**
 * `listOwnActivity` (#638 delta, iteration 2) -- Self-service activity log with cursor pagination.
 *
 * Reuses the shared `queryProvenance`/`ProvenanceReader.query` instead of inventing a new query surface
 * (provenance bundle header X-2 verbatim: "the sole audit retrieval surface"), filtering by
 * `actorId = session subject`. Because `queryProvenance` already established "viewing one's own history
 * needs no role" (`ownHistoryOnly` branch), this calls the reader directly without repeating that role
 * check -- `userId` comes from the session subject, never the request body, so it is inherently self-only.
 *
 * `summary` is a display sentence derived from `type`/`target` (closed enum → closed copy table).
 *
 * Iteration 4 fix (usability defect caught by independent review, not covered by the 10-point scorecard):
 * although the header claimed "closed enum → closed copy table", `summarize()` originally returned
 * `` `${e.type} · ${e.target.kind}:${e.target.id}` `` -- exposing raw internal IDs (`account:u-b257a0c0…`)
 * so users could not tell what changed. Replaced with a real 6-entry copy table that reads `detail`
 * (prior worry about coupling to another bundle's internal fields was over-cautious -- these `detail` fields
 * are defined and written by the same use cases that emit provenance; the copy table is closed and gracefully
 * falls back to value-less copy when `detail` fields are absent).
 */
import type { z } from "zod";
import { identity } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import type { ProvenanceEventRecord, ProvenanceReader } from "../provenance/ports";

export interface ListOwnActivityDeps {
  readonly reader: ProvenanceReader;
}

export type ListOwnActivityInput = Readonly<z.infer<typeof identity.operations.listOwnActivity.in> & {
  userId: string;
  orgId: OrgId;
}>;
export type OwnActivityEvent = z.infer<typeof identity.operations.listOwnActivity.out>["events"][number];
export type ListOwnActivityOutput = Readonly<z.infer<typeof identity.operations.listOwnActivity.out>>;

export async function listOwnActivity(
  deps: ListOwnActivityDeps,
  input: ListOwnActivityInput,
): Promise<ListOwnActivityOutput> {
  const page = await deps.reader.query(input.orgId, {
    actorId: input.userId,
    limit: input.limit,
    cursor: input.cursor ?? undefined,
  });

  return {
    events: page.events.map((e) => {
      const display = input.displayFormat === identity.OWN_ACTIVITY_DISPLAY_FORMAT ? activityDisplay(e) : undefined;
      return {
        eventId: e.id, kind: e.type, occurredAt: e.at, summary: summarize(e),
        ...(display === undefined ? {} : { display }),
      };
    }),
    nextCursor: page.nextCursor,
  };
}

function summarize(e: ProvenanceEventRecord): string {
  const detail = (e.detail ?? {}) as Record<string, unknown>;

  switch (e.type) {
    case "profile-renamed": {
      const displayName = typeof detail.displayName === "string" ? detail.displayName : null;
      return displayName ? `显示名改为"${displayName}"` : "修改了显示名";
    }
    case "avatar-changed": {
      // `update-own-profile.ts`'s null branch (clear avatar) and non-null branch (set/change avatar) share
      // the same event type and are distinguished by `detail.cleared` -- without checking it, both would
      // say "changed avatar" even after the user cleared it (caught in review round 2; see PR #860).
      return detail.cleared === true ? "清除了头像" : "更换了头像";
    }
    case "password-changed":
      return "修改了密码";
    case "team-created": {
      const name = typeof detail.name === "string" ? detail.name : null;
      return name ? `创建了团队"${name}"` : "创建了团队";
    }
    case "team-renamed": {
      const name = typeof detail.name === "string" ? detail.name : null;
      return name ? `把团队改名为"${name}"` : "修改了团队名称";
    }
    case "team-deleted": {
      const name = typeof detail.name === "string" ? detail.name : null;
      return name ? `删除了团队"${name}"` : "删除了团队";
    }
    default:
      // Defensive fallback: should never happen (the 6 types are a closed enum), but if a new event type
      // is added without updating the copy table, degrade gracefully instead of crashing or showing `undefined`.
      return `执行了操作：${e.type}`;
  }
}

/** Stable templates plus whitelisted values; legacy requests retain the exact old shape. */
function activityDisplay(e: ProvenanceEventRecord): OwnActivityEvent["display"] {
  const detail = e.detail ?? {};
  switch (e.type) {
    case "profile-renamed":
      return { code: e.type, params: typeof detail.displayName === "string" ? { displayName: detail.displayName } : {} };
    case "avatar-changed":
      return { code: e.type, params: { cleared: detail.cleared === true } };
    case "password-changed":
      return { code: e.type, params: {} };
    case "team-created":
    case "team-renamed":
    case "team-deleted":
      return { code: e.type, params: typeof detail.name === "string" ? { name: detail.name } : {} };
    default:
      return undefined;
  }
}
