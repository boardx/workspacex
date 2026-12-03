/** The list exposes member display metadata only on the participant query. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(
  new URL("../../src/infrastructure/project/pg-project-list-repository.ts", import.meta.url),
);

function codeLines(body: string): string[] {
  return body.split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l));
}

describe("F122/F185 白名单豁免的强制前提：pg-project-list-repository.ts 只读、限制投影字段", () => {
  it("① 没有任何写语句", () => {
    const code = codeLines(readFileSync(SRC, "utf8")).join("\n");
    expect(code).not.toMatch(/\bINSERT\s+INTO\b/i);
    expect(code).not.toMatch(/\bUPDATE\s+\w+\s+SET\b/i);
    expect(code).not.toMatch(/\bDELETE\s+FROM\b/i);
    // 非空转：文件确实有 SELECT，不是整个文件是空的。
    expect(code).toMatch(/\bSELECT\b/i);
  });

  it("② toListRow 的仅投影项目元数据和成员预览", () => {
    const code = readFileSync(SRC, "utf8");
    const m = /function toListRow\(r: ProjectListSqlRow\): ProjectListRow \{\s*return \{([^}]*)\};/.exec(code);
    expect(m, "toListRow 的实现应能被本断言解析——形状变了，本断言也要跟着看一遍").not.toBeNull();
    const keys = [...(m![1]!.matchAll(/(\w+):/g))].map((x) => x[1]);
    expect(keys.sort()).toEqual(["members", "id", "kind", "name", "orgStatus", "status", "tags"].sort());
  });

  it("③ 限制表和成员身份字段", () => {
    const code = codeLines(readFileSync(SRC, "utf8")).join("\n");
    expect([...new Set([...code.matchAll(/\bc\.(\w+)/g)].map(match => match[1]))].sort())
      .toEqual(["avatar_artifact_id", "display_name", "user_id"]);
    expect(code.slice(code.indexOf("if (query.isManager)"))).not.toMatch(/JOIN credentials/i);
    const refs = new Set(
      [...code.matchAll(/\b(?:FROM|JOIN)\s+(\w+)/gi)].map((m) => m[1]!.toLowerCase()),
    );
    expect([...refs].sort()).toEqual(
      ["credentials", "general_project_members", "organizations", "project_memberships", "project_tags", "projects"].sort(),
    );
  });

  it("④ project_tags 只经相关子查询读一列 tag，不是 JOIN（不会把别的容器的标签混进来）", () => {
    const code = readFileSync(SRC, "utf8");
    expect(code).toMatch(/SELECT\s+array_agg\(pt\.tag[\s\S]{0,80}FROM\s+project_tags\s+pt\s+WHERE\s+pt\.project_id\s*=\s*p\.id/i);
    expect(code).not.toMatch(/JOIN\s+project_tags/i);
  });
});
