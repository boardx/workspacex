import { describe, expect, it } from "vitest";
import type { DatabasePort, TenantSession } from "../../src/application/ports/database.port";
import { PgKnowledgeRecall } from "../../src/infrastructure/knowledge-graph/pg-knowledge-recall";
import { knowledgeMemoryFor } from "../../src/application/knowledge-graph/recall-knowledge";
import { toOrgId } from "../../src/domain/org-id";

const ORG = toOrgId("org-pb11");
const CANARY = "私密暗语-青鸾七号仅本人可见";

function makeMockDb(opts: { personal: boolean; mine: boolean; projectId: string | null }) {
  const executedSqls: string[] = [];
  const session: TenantSession = {
    query: (async (sql: string) => {
      executedSqls.push(sql);
      if (sql.includes("FROM chat_threads t WHERE t.org_id = $1 AND t.id = $2")) {
        return {
          rows: [{ personal: opts.personal, mine: opts.mine, project_id: opts.projectId }],
          rowCount: 1,
        };
      }
      if (sql.includes("scope_kind = 'personal'") && sql.includes("FROM claims c")) {
        return {
          rows: [
            {
              id: "clm-personal-canary",
              statement: `我的私人决定是启用${CANARY}`,
              status: "accepted",
              claim_kind: "decision",
              said_at: new Date("2026-12-31T01:00:00.000Z"),
              valid_from: null,
              valid_to: null,
              todo_state: null,
              shared_by: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("scope_kind = 'project'") && sql.includes("FROM claims c")) {
        return {
          rows: [
            {
              id: "clm-project-shared",
              statement: "星河项目客户验收定在周四 15:00 到 16:00",
              status: "accepted",
              claim_kind: "decision",
              said_at: new Date("2026-12-31T02:00:00.000Z"),
              valid_from: null,
              valid_to: null,
              todo_state: null,
              shared_by: "负责人",
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }) as TenantSession["query"],
  };

  const db = {
    withTenant: async <T>(_orgId: unknown, fn: (s: TenantSession) => Promise<T>) => fn(session),
    withoutTenant: async () => {
      throw new Error("withoutTenant forbidden");
    },
    close: async () => undefined,
  } as unknown as DatabasePort;

  return { db, executedSqls };
}

describe("PB11 隔离私人回答和项目共有内容（共享项目会话禁读 L1 个人记忆）", () => {
  it("共享项目会话（project_id 非空）：即使提问者是会话创建者本人，也不查询 scope_kind = 'personal'，提示与日志对私有短语零命中", async () => {
    const { db, executedSqls } = makeMockDb({
      personal: false,
      mine: true,
      projectId: "proj-xinghe",
    });
    const recall = new PgKnowledgeRecall(db, null, false);
    const logs: Array<{ msg: string; detail: Record<string, unknown> }> = [];

    const candidates = await recall.candidates(ORG, "u-owner", "thr-project-shared", "客户验收时间与青鸾七号");
    expect(candidates.claims.map((c) => c.scope)).toEqual(["project"]);
    expect(JSON.stringify(candidates)).not.toContain(CANARY);
    expect(
      executedSqls.some((s) => s.includes("FROM claims c") && s.includes("scope_kind = 'personal'")),
    ).toBe(false);
    expect(
      executedSqls.some((s) => s.includes("FROM ontology_objects") && s.includes("scope_kind = 'personal'")),
    ).toBe(false);
    expect(
      executedSqls.some((s) => s.includes("scope_kind = 'org'")),
    ).toBe(true);

    const promptMemory = await knowledgeMemoryFor(
      recall,
      {
        orgId: ORG,
        userId: "u-owner",
        threadId: "thr-project-shared",
        query: "请汇总星河项目周四验收安排",
        runId: "run-pb11-shared",
        personalThread: false,
      },
      (msg, detail) => logs.push({ msg, detail }),
    );
    expect(promptMemory ?? "").toContain("星河项目客户验收定在周四 15:00 到 16:00");
    expect(promptMemory ?? "").not.toContain(CANARY);
    expect(JSON.stringify(logs)).not.toContain(CANARY);
  });

  it("本人个人私聊会话（project_id IS NULL 且 mine === true）：照常召回本人 personal（L1）记忆", async () => {
    const { db, executedSqls } = makeMockDb({
      personal: true,
      mine: true,
      projectId: null,
    });
    const recall = new PgKnowledgeRecall(db, null, false);
    const candidates = await recall.candidates(ORG, "u-owner", "thr-personal-own", "青鸾七号");
    expect(candidates.claims.some((c) => c.scope === "personal" && c.statement.includes(CANARY))).toBe(true);
    expect(
      executedSqls.some((s) => s.includes("FROM claims c") && s.includes("scope_kind = 'personal'")),
    ).toBe(true);
  });
});
