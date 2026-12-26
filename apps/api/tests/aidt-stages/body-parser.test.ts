import { project } from "@repo/contracts";
import { AIDT_COVER_MAX_CHARS } from "@repo/contracts/aidt-cover";
import { AIDT_GROUP_MEMBER_LIMIT, operations as groups } from "@repo/contracts/aidt-groups";
import { AIDT_OUTPUT_EDIT_PATH } from "@repo/contracts/aidt-workshop/output-edits";
import express, { json, type Request, type Response, type NextFunction } from "express";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { HttpException } from "@nestjs/common";
import { registerAidtStageBodyParser } from "../../src/interface/middleware/aidt-stages-body-parser";

async function withParser(run: (base: string) => Promise<void>) {
  const app = express();
  registerAidtStageBodyParser(app);
  app.use(json());
  app.put(["/projects/:projectId/aidt/stages/:stageId", AIDT_OUTPUT_EDIT_PATH], (_request, response) => response.json({ accepted: true }));
  app.post("/ordinary", (_request, response) => response.json({ accepted: true }));
  app.patch(project.operations.updateAidtProject.path, (request, response) => {
    const accepted = project.operations.updateAidtProject.in.safeParse({ ...request.body, ...request.params }).success;
    response.status(accepted ? 200 : 400).json({ accepted });
  });
  app.put(groups.edit.path, (request, response) => {
    const accepted = groups.edit.in.safeParse(request.body).success;
    response.status(accepted ? 200 : 400).json({ accepted });
  });
  for (const operation of [project.operations.createProject, groups.create]) {
    app.post(operation.path, (request, response) => {
      const accepted = operation.in.safeParse(request.body).success;
      response.status(accepted ? 200 : 400).json({ accepted });
    });
  }
  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    response.status(error instanceof HttpException ? error.getStatus() : 413).json({ rejected: true });
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); }
  finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
}
it("allows the approved stage envelope without broadening ordinary endpoint limits", async () => {
  await withParser(async (base) => {
    const body = JSON.stringify({ text: "x".repeat(150 * 1024) });
    const stage = await fetch(`${base}/projects/group/aidt/stages/1`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
    expect(stage.status).toBe(200); expect(await stage.json()).toEqual({ accepted: true });
    const edit = await fetch(`${base}/projects/group/aidt/stages/6/entities/group-report/outputs/7-1/revisions/1/edits`,
      { method: "PUT", headers: { "Content-Type": "application/json" }, body });
    expect(edit.status).toBe(200); expect(await edit.json()).toEqual({ accepted: true });
    const ordinary = await fetch(`${base}/ordinary`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    expect(ordinary.status).toBe(413); await ordinary.arrayBuffer();
  });
});
it("rejects an oversized UTF-8 stage body even when its character count is below the limit", async () => {
  await withParser(async (base) => {
    const body = JSON.stringify({ text: "中".repeat(90000) });
    expect(body.length).toBeLessThan(256 * 1024);
    const result = await fetch(`${base}/projects/group/aidt/stages/1`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
    expect(result.status).toBe(413); expect(await result.json()).toEqual({ rejected: true });
  });
});

it("fits a full group roster and cover without increasing project or ordinary limits", async () => {
  await withParser(async (base) => {
    const requestStatus = async (method: string, path: string, input: unknown) => {
      const response = await fetch(base + path, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      await response.arrayBuffer();
      return response.status;
    };
    const post = (path: string, input: unknown) => requestStatus("POST", path, input);
    // Nearest legal base64 length below the cover limit, including JPEG start and end markers.
    const prefix = "data:image/jpeg;base64,";
    const bytes = Math.floor((AIDT_COVER_MAX_CHARS - prefix.length) / 4) * 3;
    const cover = prefix + Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(bytes - 5), Buffer.from([255, 217])]).toString("base64");
    const projectInput = { orgId: "o", name: "项目", kind: "general", profile: "aidt", blueprintVersionId: null, aidtCover: cover };
    expect(await post("/projects", projectInput)).toBe(200);
    expect(await post("/projects", { ...projectInput, name: "x".repeat(20_000) })).toBe(413);
    expect(await post("/ordinary", projectInput)).toBe(413);

    const projectPath = project.operations.updateAidtProject.path.replace(":projectId", "p");
    expect(await requestStatus("PATCH", projectPath, { aidtCover: cover })).toBe(200);
    expect(await requestStatus("PATCH", projectPath, { aidtCover: cover, name: "x".repeat(20_000) })).toBe(413);

    const path = "/projects/p/aidt-groups";
    const memberIds = Array.from({ length: AIDT_GROUP_MEMBER_LIMIT }, (_, i) => String(i).padStart(36, "0"));
    const group = { name: "小组", memberIds, cover };
    expect(await post(path, group)).toBe(200);
    const detail = "中".repeat(500);
    const max = groups.create.in.parse({
      ...group, name: "组".repeat(120), description: detail, task: detail, scenario: detail,
      tags: Array.from({ length: 10 }, (_, i) => String(i).padEnd(32, "签")),
      memberIds: memberIds.map(id => id.padEnd(200, "\u0001")),
    });
    expect(await post(path, max)).toBe(200);
    const edited = await fetch(base + path + "/ws-a/details", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...max, previousMemberIds: max.memberIds, revision: 1 }),
    });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({ accepted: true });
    expect(await requestStatus("PUT", path + "/ws-a/details", {
      ...max, previousMemberIds: max.memberIds, revision: 1, description: "x".repeat(256 * 1024),
    })).toBe(413);
    expect(await post(path, { ...group, memberIds: [...memberIds, "extra"] })).toBe(400);
    expect(await post(path, { ...group, cover: cover + "AAAA" })).toBe(400);
    expect(await post(path, { ...group, description: "x".repeat(1024 * 1024) })).toBe(413);
  });
});
