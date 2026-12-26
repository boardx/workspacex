import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AIDT_GROUP_BODY_LIMIT_BYTES, operations } from "@repo/contracts/aidt-groups";
import { apiUrl } from "@/lib/api-client";
import {
  CloudAidtWorkshopStore, createStarterWorkshop, getCloudAidtStore, type CloudWorkshop,
} from "./cloud-aidt-store";
import { cleanGroupArtifact } from "./group-artifact";
import { executeGroupOperation, usesPrototypePlans } from "./group-execution";

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
type GroupBody = Record<string, unknown>;
export type WorkshopHandler = (
  request: NextRequest, segments: string[], store: CloudAidtWorkshopStore, groupBody?: GroupBody,
) => Promise<NextResponse>;

function failure(status: number): NextResponse {
  const [code, error] = ({
    400: ["AIDT_GROUP_INVALID", "小组工作坊请求无效，请检查项目和小组。"],
    401: ["UNAUTHORIZED", "请重新登录后进入小组。"],
    403: ["AIDT_GROUP_FORBIDDEN", "无权访问此小组，请联系项目管理员。"],
    404: ["AIDT_GROUP_NOT_FOUND", "未找到此小组，请返回项目列表。"],
    409: ["AIDT_GROUP_REVISION_CONFLICT", "小组内容已被其他成员修改，请保留未保存的内容并刷新后再试。"],
    413: ["AIDT_GROUP_TOO_LARGE", "小组工作坊内容过大，请压缩图片后重试。"],
  }[status] ?? ["AIDT_GROUP_UNAVAILABLE", "小组工作坊暂时无法同步，请稍后重试。"]);
  return NextResponse.json({ ok: false, code, error }, {
    status: status >= 400 && status < 500 ? status : 502,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function groupUrl(projectId: string, groupId: string): string {
  const path = operations.read.path
    .replace(":projectId", encodeURIComponent(projectId))
    .replace(":groupId", encodeURIComponent(groupId));
  // Docker uses the private API service. Single-host installs expose a local
  // port. In browser tests apiUrl includes the same-origin proxy prefix.
  const internal = process.env.API_INTERNAL_URL?.trim().replace(/\/+$/, "");
  const port = process.env.APP_API_PORT?.trim();
  const base = internal || (port && /^\d+$/.test(port) ? "http://127.0.0.1:" + port : "");
  const url = new URL(base ? base + path : apiUrl(path));
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid group API configuration");
  }
  return url.href;
}

// An explicit allowlist prevents legacy member/share handlers or their
// optimistic catch-all responses from ever seeing a project group.
function allowed(method: Method, segments: string[], groupId: string): boolean {
  if (segments[0] !== "workshops" || segments.some((segment) => !/^[\w-]+$/.test(segment))) return false;
  if (segments.length === 1) return method === "GET";
  if (segments[1] !== groupId) return false;
  const path = segments.slice(2).join("/");
  if (method === "GET") return !path || path === "report/markdown";
  if (method === "PATCH") return !path;
  if (method === "PUT") return path === "report" || /^artifacts\/\d+$/.test(path);
  return method === "POST" && (/^steps\/[0-5]\/[\w-]+$/.test(path) || /^report\/(generate|fact)$/.test(path));
}

function restore(data: z.infer<typeof operations.read.out>): CloudWorkshop {
  const { workshop, group, projectName, memberNames } = data;
  const ws = workshop
    ? workshop as unknown as CloudWorkshop // Contract validates the Studio envelope and preserves per-step extensions.
    : { ...createStarterWorkshop(), id: group.id, createdAt: group.updatedAt, updatedAt: group.updatedAt, tags: [] };
  ws.title = projectName;
  ws.teamName = group.name;
  if (group.tags) ws.tags = group.tags;
  ws.members = memberNames.join("、");
  for (const cards of [ws.artifacts.drafts, ws.artifacts.saved]) {
    cards.forEach((html, i) => { if (html) cards[i] = cleanGroupArtifact(html); });
  }
  return ws;
}

const enginePatch = z.object({
  engine: z.object({
    port: z.number().int().optional(), model: z.string().optional(), lang: z.string().optional(),
  }).strict(),
}).strict();

export async function withWorkshopStore(
  method: Method, request: NextRequest, segments: string[], handle: WorkshopHandler,
): Promise<NextResponse> {
  const projectId = request.headers.get("x-aidt-project-id");
  const groupId = request.headers.get("x-aidt-group-id");
  const revision = request.headers.get("x-aidt-revision");
  if (projectId === null && groupId === null && revision === null && !request.headers.has("x-aidt-execution") &&
      !request.nextUrl.pathname.startsWith("/aidt-cloud-bridge/") &&
      !request.nextUrl.searchParams.has("projectWorkshop")) {
    return handle(request, segments, getCloudAidtStore());
  }
  if (!projectId || !/^[\w:-][\w.:-]{0,199}$/.test(projectId) ||
      !groupId || !/^[\w-]{1,200}$/.test(groupId) || !allowed(method, segments, groupId)) return failure(400);
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer [^\s,]+$/i.test(authorization)) return failure(401);
  if (revision === null ? method !== "GET" : !/^(0|[1-9]\d{0,9})$/.test(revision)) return failure(400);
  if (Number(request.headers.get("content-length")) > AIDT_GROUP_BODY_LIMIT_BYTES) return failure(413);
  let body: GroupBody;
  try {
    // An empty POST (e.g. entering a step) can still have a stream in Next.
    const raw = await request.text();
    if (Buffer.byteLength(raw) > AIDT_GROUP_BODY_LIMIT_BYTES) return failure(413);
    body = raw ? z.record(z.unknown()).parse(JSON.parse(raw)) : {};
  } catch {
    return failure(400);
  }
  if (("projectId" in body && body.projectId !== projectId) ||
      ("groupId" in body && body.groupId !== groupId) ||
      ("workshopId" in body && body.workshopId !== groupId) ||
      (method === "PATCH" && !enginePatch.safeParse(body).success) ||
      (segments[2] === "artifacts" && typeof body.html !== "string")) return failure(400);

  try {
    const url = groupUrl(projectId, groupId);
    const options = { cache: "no-store", redirect: "error" } as const;
    const read = await fetch(url, { ...options, method: operations.read.method, headers: { authorization } });
    if (!read.ok) return failure(read.status);
    const data = operations.read.out.parse(await read.json());
    const { group } = data;
    if (group.id !== groupId || (data.workshop && data.workshop.id !== groupId)) return failure(502);
    if (!group.canOpen) return failure(403);
    if (revision !== null && revision !== String(group.revision)) return failure(409);

    // Each request owns this store and its one validated snapshot. The API
    // checks membership again and compares revisions atomically on save.
    const workshop = restore(data);
    const store = new CloudAidtWorkshopStore(workshop, cleanGroupArtifact);
    const previousEngine = workshop.engine;
    const execution = request.headers.get("x-aidt-execution");
    const result = method === "POST" ? await executeGroupOperation({
      execution, segments, body, workshop, authorization,
      revision: group.revision, url, signal: request.signal, failure,
      edit: () => handle(request, segments, store, body),
      restore: snapshot => restore({ ...data, workshop: snapshot }),
    }) : await handle(request, segments, store, body);
    if (!result.ok) return result;
    let current = group.revision;
    const unchangedEngine = method === "PATCH" && JSON.stringify(previousEngine) === JSON.stringify(workshop.engine);
    // UI generation returns a plan. Only the rendered image creates a version.
    const readOnly = method === "GET" || unchangedEngine || segments[4] === "enter" ||
      (segments[3] === "4" && segments[4] === "action" && body.action === "generate_prototype_image" &&
        usesPrototypePlans(execution, body)) ||
      (segments[3] === "1" && segments[4] === "action" && body.action === "suggest_quote_hint");
    if (!readOnly) {
      const payload = JSON.stringify({ revision: current, workshop });
      if (Buffer.byteLength(payload) > AIDT_GROUP_BODY_LIMIT_BYTES) return failure(413);
      const write = await fetch(url, {
        ...options, method: operations.save.method,
        headers: { authorization, "content-type": "application/json" },
        body: payload,
      });
      if (!write.ok) return failure(write.status);
      const saved = operations.save.out.parse(await write.json()).group;
      if (saved.id !== groupId || !saved.canOpen || saved.revision !== current + 1) return failure(502);
      current = saved.revision;
    }
    result.headers.set("x-aidt-revision", String(current));
    result.headers.set("Cache-Control", "private, no-store");
    return result;
  } catch {
    // Network errors and invalid upstream payloads may contain private details.
    return failure(502);
  }
}
