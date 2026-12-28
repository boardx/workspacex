import { createHash, webcrypto } from "node:crypto";
import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditionProvider } from "@/lib/edition";
import { GUEST_LOCAL_ORG_ID } from "@/lib/guest-workspace-store";
import { AIDT_PROJECT_TAG } from "@/features/aidt/lib/project-aidt";
import { AidtHome } from "@/features/aidt/entry/home";
import { AidtProjectWorkspace } from "@/features/aidt/entry/workspace";

const state = vi.hoisted(() => ({
  org: "o1", userId: "u", search: "", mode: "local-only", groups: vi.fn(), find: vi.fn(), overview: vi.fn(), membership: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.search) }));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({
    status: "authenticated",
    session: { userId: state.userId, sessionToken: "synthetic-token", orgIds: [state.org], currentOrgId: state.org },
    identity: { displayName: "小林", orgRole: "lead", org: { id: state.org, name: "School " + state.org, kind: "organization" } },
  }),
}));
vi.mock("@/features/aidt/lib/aidt-module-config", () => ({ isAidtModuleEnabled: () => true }));
vi.mock("@/features/aidt/lib/aidt-course-context", () => ({ loadAidtCourseGroups: state.groups }));
vi.mock("@/features/aidt/lib/aidt-project-membership", async original => ({
  ...await original<typeof import("@/features/aidt/lib/aidt-project-membership")>(),
  readAidtProjectMembership: state.membership,
}));
vi.mock("@/lib/live-projects", () => ({ findProject: state.find, getProjectOverview: state.overview }));
vi.mock("@/features/aidt/components/project-aidt", () => ({ ProjectAidt: () => null }));

const projectId = "proj-" + "a".repeat(32);
const project = {
  id: projectId, name: "本机示例", kind: "general", status: "active", readOnlyReason: null,
  members: [{ userId: "local-guest-user", displayName: "本地访客", avatarArtifactId: null }],
  tags: [AIDT_PROJECT_TAG, "课程：设计", "校园"],
};
const localProjects = "/_aidt/api/local-projects?orgId=o1";
const legacyProjects = "/_core/aidt/legacy-projects?orgId=o1";
const lobbySrc = "/_aidt/index.html?orgId=o1&legacyImport=1&view=workshop";
const requests = vi.fn<typeof fetch>();
const local = (child: React.ReactNode) => <EditionProvider edition="local">{child}</EditionProvider>;
const writes = () => requests.mock.calls.filter(([, init]) => init?.method === "POST");
async function requestImport(origin = window.location.origin, source?: Window) {
  const frame = await screen.findByTestId("aidt-studio-iframe") as HTMLIFrameElement;
  fireEvent(window, new MessageEvent("message", {
    data: { type: "wsx:aidt-previous-projects" }, origin, source: source ?? frame.contentWindow,
  }));
}
let existing: { id: string }[];
let another: boolean;
let oldEngine: boolean;
let wrongReceipt: boolean;
let legacyResult: "ok" | "broken" | "partial";
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_EDITION", "local");
  vi.stubEnv("NEXT_PUBLIC_AIDT_STUDIO_URL", "https://studio.invalid/");
  state.org = "o1"; state.userId = "u"; state.search = ""; state.mode = "local-only";
  existing = []; another = false; oldEngine = false; wrongReceipt = false; legacyResult = "ok";
  state.groups.mockResolvedValue([]);
  state.find.mockResolvedValue(project);
  state.overview.mockResolvedValue({ projectId, status: "active", name: project.name });
  state.membership.mockResolvedValue({ role: "owner", members: [] });
  requests.mockImplementation(async (url, init) => {
    if (url === "/_core/mode") return Response.json({ ok: true, mode: state.mode, cloud_region_selectable: true, aidt_legacy_import: state.mode === "local-only" });
    if (url === legacyProjects && legacyResult === "broken") return new Response(null, { status: 401 });
    if (url === legacyProjects) return Response.json([
      ...(legacyResult === "partial" ? [{ id: "no-fields" }] : []),
      project,
      ...(another ? [{ ...project, id: "proj-" + "d".repeat(32), name: "第二个旧项目" }] : []),
      { ...project, name: "云端", id: "prj-cloud" },
      { ...project, name: "普通", id: "proj-" + "b".repeat(32), tags: [] },
      { ...project, name: "归档", id: "proj-" + "c".repeat(32), status: "archived" },
    ]);
    if (url === "/_aidt/api/local-projects?orgId=" + state.org) {
      if (oldEngine) return new Response(null, { status: 404 });
      if (init?.method === "POST") return Response.json({ orgId: state.org, project: {
        orgId: state.org, id: wrongReceipt ? "wrong" : projectId, title: project.name,
      } });
      return Response.json({ orgId: state.org, projects: existing.map(row => ({ ...row, orgId: state.org })) });
    }
    if (String(url).endsWith("/aidt-groups?includeCreator=1")) return Response.json({ groups: state.search === "group=ws-a" ? [{
      id: "ws-a", name: "一组", memberIds: ["u"], revision: 0, canOpen: true,
      updatedAt: "2026-12-26T00:00:00.000Z", completedSteps: 0, reported: false,
    }] : [] });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", requests);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("replaces the local iframe when switching accounts or organizations, even for identical display names", async () => {
  vi.stubGlobal("crypto", webcrypto);
  state.userId = "user-one";
  const page = () => local(<AidtHome />);
  const { rerender } = render(page());
  async function checkActor() {
    const frame = await screen.findByTestId("aidt-studio-iframe") as HTMLIFrameElement;
    const port = { postMessage: vi.fn(), close: vi.fn() };
    fireEvent(window, new MessageEvent("message", {
      data: { type: "wsx:aidt-local-actor", orgId: state.org },
      source: frame.contentWindow, origin: window.location.origin, ports: [port as unknown as MessagePort],
    }));
    await waitFor(() => expect(port.close).toHaveBeenCalledOnce());
    expect(port.postMessage.mock.calls).toEqual([[{
      orgId: state.org, name: "小林",
      key: createHash("sha256").update(JSON.stringify([state.org, state.userId])).digest("hex"),
    }]]);
    expect(frame.outerHTML).not.toContain(state.userId);
    expect(frame.outerHTML).not.toContain("synthetic-token");
    return frame;
  }
  const first = await checkActor();
  state.userId = "user-two";
  rerender(page());
  const second = await checkActor();
  expect(second).not.toBe(first);
  state.org = "o2";
  rerender(page());
  expect(await checkActor()).not.toBe(second);
  expect(requests.mock.calls.some(([url]) => String(url).includes("/organizations/"))).toBe(false);
});

it("opens the lobby without scanning old projects and ignores untrusted import messages", async () => {
  legacyResult = "broken";
  render(local(<AidtHome />));
  const frame = await screen.findByTestId("aidt-studio-iframe");
  await requestImport("https://studio.invalid");
  await requestImport(window.location.origin, window);
  expect(requests.mock.calls.map(([url]) => url)).toEqual(["/_core/mode", localProjects]);
  expect(screen.queryByRole("alert")).toBeNull();
  await requestImport();
  expect(await screen.findByRole("alert")).toHaveTextContent("无法读取旧项目列表");
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(frame);
  expect(writes()).toHaveLength(0);
});

it("keeps the current directory without an import action on older gateways", async () => {
  requests.mockResolvedValueOnce(Response.json({ ok: true, mode: "local-only", cloud_region_selectable: true }));
  render(local(<AidtHome />));
  const frame = await screen.findByTestId("aidt-studio-iframe");
  expect(frame).toHaveAttribute("src", "/_aidt/index.html?orgId=o1&view=workshop");
  await requestImport();
  expect(requests.mock.calls.map(([url]) => url)).toEqual(["/_core/mode", localProjects]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("offers no import when there are no new records", async () => {
  existing = [{ id: projectId }];
  render(local(<AidtHome />));
  await requestImport();
  expect(await screen.findByText("没有可导入的旧项目。")).toBeVisible();
  expect(screen.queryByText(project.name)).toBeNull();
  expect(writes()).toHaveLength(0);
});

it("uses the desktop engine for signed-in local-only users and imports only after confirmation", async () => {
  render(local(<AidtHome />));
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", lobbySrc);
  await requestImport();
  const open = await screen.findByRole("button", { name: "在本机工作坊打开" });
  expect(screen.getByText(project.name)).toBeVisible();
  expect(screen.getByText(/当前组织在本机的项目列表/)).toBeVisible();
  expect(screen.queryByText("云端")).toBeNull();
  expect(screen.queryByText("普通")).toBeNull();
  expect(screen.queryByText("归档")).toBeNull();
  expect(writes()).toHaveLength(0);
  fireEvent.click(open);
  await waitFor(() => expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute("src", lobbySrc + "#project-" + projectId));
  expect(writes()).toHaveLength(1);
  expect(JSON.parse(String(writes()[0]?.[1]?.body))).toEqual({
    importId: projectId, title: project.name, members: [], tags: ["课程：设计", "校园"],
  });
  expect(state.groups).not.toHaveBeenCalled();
  for (const [url, init] of requests.mock.calls) {
    expect(["/_core/mode", legacyProjects, localProjects]).toContain(url);
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("Authorization")).toBe(url === legacyProjects ? "Bearer synthetic-token" : null);
  }
});

it("recovers a stuck project link, rejects wrong receipts, and retries with the same id", async () => {
  wrongReceipt = true;
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  fireEvent.click(await screen.findByRole("button", { name: "在本机工作坊打开" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("打开失败");
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  wrongReceipt = false;
  fireEvent.click(screen.getByRole("button", { name: "在本机工作坊打开" }));
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html?orgId=o1&view=workshop#project-" + projectId);
  expect(writes()).toHaveLength(2);
  expect(writes()[0]?.[1]?.body).toEqual(writes()[1]?.[1]?.body);
  expect(state.membership).not.toHaveBeenCalled();
  expect(state.find).not.toHaveBeenCalled();
});

it("directs users to check unassigned data when a previous import conflicts", async () => {
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  const open = await screen.findByRole("button", { name: "在本机工作坊打开" });
  requests.mockResolvedValueOnce(Response.json({ ok: true, mode: "local-only", aidt_legacy_import: true }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }));
  fireEvent.click(open);
  expect(await screen.findByRole("alert")).toHaveTextContent("未归属的本机项目");
  expect(screen.getByRole("link")).toHaveAttribute("href", "/aidt");
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  expect(writes()).toHaveLength(1);
});

it("reopens an already imported link without another write", async () => {
  existing = [{ id: projectId }];
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html?orgId=o1&view=workshop#project-" + projectId);
  expect(writes()).toHaveLength(0);
});

it("never probes the unscoped default org or falls back to a different project", async () => {
  state.org = GUEST_LOCAL_ORG_ID;
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  await screen.findByRole("alert");
  expect(requests.mock.calls.map(([url]) => url)).toEqual(["/_core/mode"]);
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  expect(writes()).toHaveLength(0);
});

it("remounts the local studio and reads only the new organization's catalog on switch", async () => {
  const { rerender } = render(local(<AidtHome />));
  const first = await screen.findByTestId("aidt-studio-iframe");
  expect(first).toHaveAttribute("data-organization-name", "School o1");
  state.org = "o2";
  rerender(local(<AidtHome />));
  const second = await screen.findByTestId("aidt-studio-iframe");
  expect(second).not.toBe(first);
  expect(second).toHaveAttribute("src", lobbySrc.replace("o1", "o2"));
  expect(second).toHaveAttribute("data-organization-name", "School o2");
  expect(requests.mock.calls.map(([url]) => url)).toEqual([
    "/_core/mode", localProjects, "/_core/mode", "/_aidt/api/local-projects?orgId=o2",
  ]);
});

it.each([{ projects: [] }, { orgId: "o1", projects: [{ id: projectId, orgId: "o2" }] }])(
  "does not open an unscoped or mixed catalog (%j)", async catalog => {
    requests.mockResolvedValueOnce(Response.json({ ok: true, mode: "local-only", aidt_legacy_import: true }))
      .mockResolvedValueOnce(Response.json(catalog));
    render(local(<AidtHome />));
    expect(await screen.findByRole("alert")).toHaveTextContent("更新客户端");
    expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
    expect(writes()).toHaveLength(0);
  },
);

it("reports a missing desktop engine and retries without creating projects", async () => {
  oldEngine = true;
  render(local(<AidtHome />));
  expect(await screen.findByRole("alert")).toHaveTextContent("更新");
  oldEngine = false;
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByTestId("aidt-studio-iframe");
  expect(writes()).toHaveLength(0);
});

it("keeps cloud membership and empty groups on authenticated desktop when cloud-online", async () => {
  state.mode = "cloud-online";
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  expect(await screen.findByText("项目里还没有小组")).toBeVisible();
  expect(state.membership).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  expect(requests.mock.calls.some(([url]) => url === localProjects)).toBe(false);
});

it("refreshes cloud invitations and group editing after project promotion without switching to local data", async () => {
  state.mode = "cloud-online";
  state.search = "members=1";
  let admin = false;
  const roster = () => [
    { userId: "teacher", role: "owner", displayName: "老师" },
    { userId: "u", role: "collaborator", displayName: "学生", aidtAdmin: admin },
  ];
  state.membership.mockImplementation(async () => ({ role: admin ? "admin" : "collaborator", members: roster() }));
  requests.mockImplementation(async url => {
    const path = new URL(String(url), window.location.origin).pathname;
    if (path === "/_core/mode") return Response.json({ ok: true, mode: state.mode });
    if (path.endsWith("/collaborators")) return Response.json({ members: roster() });
    if (path.endsWith("/invitations")) return Response.json({ invitations: [] });
    if (path.endsWith("/organizations/o1/members")) return Response.json({ members: [
      { userId: "new", displayName: "新同学", status: "active", email: "new@example.test" },
    ] });
    if (path.endsWith("/invitations/link")) return Response.json({
      invitationId: "link-1", inviteUrl: "https://example.test/projects/join?invite=example",
      expiresAt: "2099-01-20T12:00:00Z", replacedInvitationId: null,
    });
    if (path.endsWith("/aidt-groups")) return Response.json({ groups: [{
      id: "ws-a", name: "一组", memberIds: ["teacher"], creatorId: "teacher", revision: 0, canOpen: false,
      updatedAt: "2026-12-26T00:00:00.000Z", completedSteps: 0, reported: false,
    }] });
    return new Response(null, { status: 404 });
  });
  const { rerender } = render(local(<AidtProjectWorkspace projectId={projectId} />));
  expect(await screen.findByText("我")).toBeVisible();
  expect(screen.queryByTestId("aidt-invite-from-org")).toBeNull();
  expect(requests.mock.calls.some(([url]) => /organizations|invitations/.test(String(url)))).toBe(false);
  admin = true;
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  expect(await screen.findByTestId("aidt-invite-from-org")).toBeVisible();
  expect(screen.getByTestId("aidt-invite-by-link")).toBeVisible();
  expect(screen.getByRole("button", { name: "分配组员" })).toBeEnabled();
  fireEvent.click(await screen.findByRole("checkbox", { name: /新同学/ }));
  fireEvent.click(screen.getByTestId("project-invite-url-generate"));
  const issued = await screen.findByTestId("project-invite-url-value");
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await waitFor(() => expect(state.overview).toHaveBeenCalledTimes(3));
  expect(screen.getByTestId("project-invite-url-value")).toBe(issued);
  expect(screen.getByRole("checkbox", { name: /新同学/ })).toBeChecked();
  state.search = "";
  rerender(local(<AidtProjectWorkspace projectId={projectId} />));
  expect(await screen.findByRole("button", { name: "编辑小组 一组" })).toBeEnabled();
  admin = false;
  fireEvent.click(screen.getByRole("button", { name: "刷新小组" }));
  expect(await screen.findByRole("button", { name: "加入小组" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /编辑小组/ })).toBeNull();
  expect(requests.mock.calls.some(([url]) => String(url).includes("/_aidt/"))).toBe(false);
});

it("does not probe the desktop on the web even when an id looks like a local project", async () => {
  render(<AidtHome />);
  await screen.findByTestId("aidt-home-empty");
  expect(requests).not.toHaveBeenCalled();
});

it.each(["broken", "partial"] as const)("keeps the live workshop when previous data is %s, including on retry", async result => {
  legacyResult = result;
  render(local(<AidtHome />));
  const frame = await screen.findByTestId("aidt-studio-iframe");
  await requestImport();
  expect(await screen.findByRole("alert")).toHaveTextContent(result === "partial" ? "部分旧项目记录不完整" : "无法读取旧项目列表");
  if (result === "partial") expect(screen.getByText(project.name)).toBeVisible();
  legacyResult = "ok";
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  expect(await screen.findByText(project.name)).toBeVisible();
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(frame);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("does not reinterpret a group deep link as a local project", async () => {
  state.search = "group=cloud";
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  expect(await screen.findByRole("alert")).toHaveTextContent("云端模式");
  expect(requests.mock.calls.some(([url]) => url === localProjects)).toBe(false);
  expect(writes()).toHaveLength(0);
});

it("keeps the hosted flow on loopback local web with no gateway", async () => {
  requests.mockResolvedValueOnce(new Response(null, { status: 404 }));
  render(local(<AidtHome />));
  await screen.findByTestId("aidt-home-empty");
  expect(state.groups).toHaveBeenCalledOnce();
  expect(requests).toHaveBeenCalledTimes(1);
});

it("does not import a project if the gateway mode changed after the list loaded", async () => {
  render(local(<AidtHome />));
  await requestImport();
  const button = await screen.findByRole("button", { name: "在本机工作坊打开" });
  state.mode = "cloud-online";
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("打开失败");
  expect(writes()).toHaveLength(0);
});

it("cancels an in-flight confirmation when switching organizations", async () => {
  const { rerender } = render(local(<AidtHome />));
  await requestImport();
  const button = await screen.findByRole("button", { name: "在本机工作坊打开" });
  let finish!: (response: Response) => void;
  requests.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
  fireEvent.click(button);
  state.org = "o2";
  rerender(local(<AidtHome />));
  await act(async () => { finish(Response.json({ ok: true, mode: "local-only", cloud_region_selectable: true, aidt_legacy_import: true })); });
  expect(writes()).toHaveLength(0);
  expect(screen.queryByText(project.name)).toBeNull();
});

it("allows import after returning from the academy inside the local frame", async () => {
  state.search = "view=academy";
  render(local(<AidtHome />));
  const frame = await screen.findByTestId("aidt-studio-iframe") as HTMLIFrameElement;
  expect(frame).toHaveAttribute("data-local-directory", "true");
  expect(frame.getAttribute("src")).toContain("view=academy");
  await requestImport();
  expect(requests.mock.calls.filter(([url]) => url === legacyProjects)).toHaveLength(0);
  act(() => {
    frame.contentWindow!.location.hash = "#lobby";
    frame.contentWindow!.dispatchEvent(new Event("hashchange"));
  });
  await requestImport();
  expect(await screen.findByText(project.name)).toBeVisible();
});

it("keeps other old projects available after recovering one from the list", async () => {
  another = true;
  render(local(<AidtHome />));
  await requestImport();
  const open = await screen.findAllByRole("button", { name: "在本机工作坊打开" });
  expect(open).toHaveLength(2);
  fireEvent.click(open[0]!);
  await waitFor(() => expect(screen.getByTestId("aidt-studio-iframe").getAttribute("src")).toContain(projectId));
  const iframe = screen.getByTestId("aidt-studio-iframe") as HTMLIFrameElement;
  const studio = iframe.contentWindow!;
  function navigateTo(hash: string) {
    act(() => {
      studio.location.hash = hash;
      studio.dispatchEvent(new Event("hashchange"));
    });
  }
  navigateTo("#step-1");
  await requestImport();
  expect(screen.queryByRole("button", { name: "在本机工作坊打开" })).toBeNull();
  navigateTo("#lobby");
  expect(requests.mock.calls.filter(([url]) => url === legacyProjects)).toHaveLength(1);
  await requestImport();
  expect(await screen.findByText("第二个旧项目")).toBeVisible();
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(iframe);
  expect(screen.queryByText(project.name)).toBeNull();
  expect(screen.getByTestId("aidt-studio-back")).toHaveAttribute("href", "/home");
  expect(writes()).toHaveLength(1);
});

it("does not unmount a recording local workshop on a model change", async () => {
  render(local(<AidtHome />));
  const frame = await screen.findByTestId("aidt-studio-iframe");
  expect(screen.queryByTestId("aidt-desktop-sync")).toBeNull();
  state.mode = "cloud-online";
  act(() => { window.dispatchEvent(new Event("wsx:model-policy-changed")); });
  const change = await screen.findByRole("button", { name: "切换工作区" });
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(frame);
  fireEvent.click(change);
  expect(await screen.findByTestId("aidt-home-empty")).toBeVisible();
});

async function changeMode(mode: string) {
  state.mode = mode;
  await act(async () => { window.dispatchEvent(new Event("wsx:model-policy-changed")); });
}

it("keeps the same hosted group frame across mode changes and failed checks until explicitly leaving", async () => {
  state.mode = "cloud-online";
  state.search = "group=ws-a";
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  const frame = await screen.findByTestId("aidt-studio-iframe");
  const src = frame.getAttribute("src");
  await changeMode("invalid");
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(frame);
  await changeMode("local-only");
  expect(screen.getByRole("link", { name: "切换工作区" })).toHaveAttribute("href", "/aidt");
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(frame);
  expect(frame.getAttribute("src")).toBe(src);
  await changeMode("cloud-online");
  expect(screen.queryByRole("link", { name: "切换工作区" })).toBeNull();
  expect(screen.getByTestId("aidt-studio-iframe")).toBe(frame);
  expect(state.membership).toHaveBeenCalledOnce();
  expect(requests.mock.calls.some(([url]) => url === localProjects)).toBe(false);
  expect(writes()).toHaveLength(0);
});

it("switches the hosted lobby to the local directory immediately without an open project", async () => {
  state.mode = "cloud-online";
  render(local(<AidtHome />));
  await screen.findByTestId("aidt-home-empty");
  await changeMode("local-only");
  expect(await screen.findByTestId("aidt-studio-iframe")).toHaveAttribute("src", lobbySrc);
  expect(screen.queryByTestId("aidt-home-empty")).toBeNull();
  expect(writes()).toHaveLength(0);
});

it("does not mount either workspace when the initial gateway mode check fails", async () => {
  state.mode = "invalid";
  render(local(<AidtProjectWorkspace projectId={projectId} />));
  expect(await screen.findByRole("alert")).toHaveTextContent("无法确认客户端工作区模式");
  expect(screen.queryByTestId("aidt-studio-iframe")).toBeNull();
  expect(state.membership).not.toHaveBeenCalled();
  expect(requests.mock.calls.some(([url]) => url === localProjects)).toBe(false);
});
