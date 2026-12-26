/**
 * F122 → F185（2026-08-16 delta）→ #7309 → #7304 ——
 * `pg-project-list-repository.ts` 在 `lint-permission-paths.mjs` 白名单里那条豁免的
 * **强制前提**（不是一句声明）。
 *
 * 那条豁免的论证是「这个文件只投影 `project_memberships` / `general_project_members` /
 * `projects` / `general_projects` / `organizations` / `project_tags` / `project_list_recency` / `credentials` 里的
 * 入列与展示元数据，不含内容摘要（D-18 边界）」。标签只读 `tag` 一列，最近更新时间只读
 * 项目本身的元数据，不含聊天、画板等子内容活动；成员展示名与头像指针只出现在**参与者**
 * 那段查询里，管理段不读成员身份。
 * 这条断言把论证钉成可执行的东西：
 *   ① 该文件里**没有**任何写语句（INSERT/UPDATE/DELETE）——纯读；
 *   ② 仓储返回的每一行**只有** `id/name/kind/status/orgStatus/tags/updatedAt/members/aidtCover`，
 *      不得另加内容摘要、计数或子资源活动；
 *   ③ 只出现允许的表，不读任何子内容；管理段不 JOIN `credentials`。
 * 少了这条测试，`lint-permission-paths.mjs` 里那条白名单只是一句没人验证的承诺——
 * 明天有人往这个文件加一条 `SELECT ... FROM artifacts` 也不会有任何东西报警。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(
  new URL("../../src/infrastructure/project/pg-project-list-repository.ts", import.meta.url),
);

function codeLines(body: string): string[] {
  return body.split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l));
}

describe("F122/F185 白名单豁免的强制前提：项目列表仓储只读、只投影容器元数据", () => {
  it("① 没有任何写语句", () => {
    const code = codeLines(readFileSync(SRC, "utf8")).join("\n");
    expect(code).not.toMatch(/\bINSERT\s+INTO\b/i);
    expect(code).not.toMatch(/\bUPDATE\s+\w+\s+SET\b/i);
    expect(code).not.toMatch(/\bDELETE\s+FROM\b/i);
    // 非空转：文件确实有 SELECT，不是整个文件是空的。
    expect(code).toMatch(/\bSELECT\b/i);
  });

  it("② toListRow 的输出恰好九个键", () => {
    const code = readFileSync(SRC, "utf8");
    const m = /function toListRow\(r: ProjectListSqlRow\): ProjectListRow \{\s*return \{([^}]*)\};/.exec(code);
    expect(m, "toListRow 的实现应能被本断言解析——形状变了，本断言也要跟着看一遍").not.toBeNull();
    const keys = [...(m![1]!.matchAll(/(\w+):/g))].map((x) => x[1]);
    expect(keys.sort()).toEqual(
      ["aidtCover", "id", "kind", "members", "name", "orgStatus", "status", "tags", "updatedAt"].sort(),
    );
  });

  it("③ 只查允许的表，成员身份字段受限，管理段不 JOIN credentials", () => {
    const code = codeLines(readFileSync(SRC, "utf8")).join("\n");
    expect([...new Set([...code.matchAll(/\bc\.(\w+)/g)].map((match) => match[1]))].sort())
      .toEqual(["avatar_artifact_id", "display_name", "user_id"]);
    expect(code).toContain("pm.user_id = $1");
    expect(code).toContain("gm.user_id = $1");
    const refs = new Set(
      [...code.matchAll(/\b(?:FROM|JOIN)\s+(\w+)/gi)].map((m) => m[1]!.toLowerCase()),
    );
    expect([...refs].sort()).toEqual(
      [
        "credentials",
        "general_project_members",
        "general_projects",
        "organizations",
        "project_list_recency",
        "project_memberships",
        "project_tags",
        "projects",
      ].sort(),
    );
    expect(code.match(/LEFT JOIN project_list_recency recent ON recent\.project_id = p\.id AND recent\.org_id = p\.org_id/g)).toHaveLength(1);
  });

  it("only requests the AIDT thumbnail when opted in and matches both project and tenant", () => {
    const code = codeLines(readFileSync(SRC, "utf8")).join("\n");
    expect([...new Set([...code.matchAll(/\bgp\.(\w+)/g)].map(match => match[1]))].sort())
      .toEqual(["aidt_cover", "id", "org_id"]);
    expect(code).toContain("query.includeAidtCover ?");
    expect(code).toContain("marker.project_id = p.id AND marker.org_id = p.org_id AND marker.tag = $3");
    expect(code).toContain("gp.id = p.id AND gp.org_id = p.org_id");
  });

  it("④ project_tags 只经相关子查询读一列 tag，不是 JOIN（不会把别的容器的标签混进来）", () => {
    const code = readFileSync(SRC, "utf8");
    expect(code).toMatch(/SELECT\s+array_agg\(pt\.tag[\s\S]{0,80}FROM\s+project_tags\s+pt\s+WHERE\s+pt\.project_id\s*=\s*p\.id/i);
    expect(code).not.toMatch(/JOIN\s+project_tags/i);
  });
});
