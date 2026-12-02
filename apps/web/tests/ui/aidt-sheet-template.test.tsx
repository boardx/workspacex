import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultAidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import { useAidtSheetTemplate } from "@/features/aidt/lib/aidt-sheet-template";
import { listCanvasTemplates, type CanvasTemplate } from "@/lib/live-canvas";

const session = vi.hoisted(() => ({ currentOrgId: "org-a", userId: "user-a", sessionToken: "session-a" }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session }) }));
vi.mock("@/lib/live-canvas", () => ({ listCanvasTemplates: vi.fn() }));

const fixture: CanvasTemplate = {
  ...defaultAidtSheetTemplate("1-1"), platform: true, version: 8, status: "published", builtin: false,
  visibility: "org-wide", underlyingType: "canvas", usageCount: 0, tags: ["AIDT"], promptText: "",
  recommendAfter: [], layoutSource: "builtin-derived", createdAt: "", updatedAt: "",
};
beforeEach(() => {
  vi.resetAllMocks();
  session.currentOrgId = "org-a";
});

it("uses the adopted published version and refreshes layout changes when the user returns", async () => {
  const own = { ...fixture, platform: false, version: 2, title: "学校选题卡" };
  const api = vi.mocked(listCanvasTemplates);
  api.mockResolvedValueOnce({ templates: [fixture, { ...own, version: 3, status: "draft" }, own] });
  const hook = renderHook(() => useAidtSheetTemplate("1-1"));
  expect(hook.result.current).toEqual({ status: "loading" });
  await waitFor(() => expect(hook.result.current).toEqual({ status: "ready", template: own }));
  expect(api).toHaveBeenCalledWith({ orgId: session.currentOrgId, filter: "published", forBinding: true });
  const changed = { ...own, version: 3, sections: [...own.sections].reverse() };
  api.mockResolvedValueOnce({ templates: [fixture, changed] });
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(hook.result.current).toEqual({ status: "ready", template: own, refreshing: true });
  await waitFor(() => expect(hook.result.current).toEqual({ status: "ready", template: changed }));
  api.mockRejectedValueOnce(new Error("access changed"));
  act(() => { window.dispatchEvent(new Event("focus")); });
  await waitFor(() => expect(hook.result.current.status).toBe("error"));
  expect(hook.result.current).toMatchObject({ template: changed });
  api.mockResolvedValueOnce({ templates: [] });
  act(() => { const failed = hook.result.current; if (failed.status === "error") failed.retry(); });
  expect(hook.result.current).toEqual({ status: "ready", template: changed, refreshing: true });
  await waitFor(() => expect(hook.result.current).toEqual({ status: "ready", template: defaultAidtSheetTemplate("1-1") }));
});

it("never shows a prior org's resolved layout after switching to an offline session", async () => {
  const api = vi.mocked(listCanvasTemplates);
  let resolve!: (value: { templates: CanvasTemplate[] }) => void;
  api.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockRejectedValueOnce(new Error("offline"));
  const hook = renderHook(() => useAidtSheetTemplate("1-1"));
  session.currentOrgId = "org-b";
  hook.rerender();
  await act(async () => { resolve({ templates: [{ ...fixture, title: "其他组织的资源" }] }); });
  expect(hook.result.current.status).toBe("error");
  expect(hook.result.current).not.toHaveProperty("template");
});

it("clears a resolved organization layout immediately on a session switch", async () => {
  const api = vi.mocked(listCanvasTemplates);
  api.mockResolvedValueOnce({ templates: [fixture] });
  const hook = renderHook(() => useAidtSheetTemplate("1-1"));
  await waitFor(() => expect(hook.result.current.status).toBe("ready"));
  let reject!: (reason: Error) => void;
  api.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  session.currentOrgId = "org-b";
  hook.rerender();
  expect(hook.result.current).toEqual({ status: "loading" });
  await act(async () => { reject(new Error("unavailable")); });
  expect(hook.result.current).toEqual({ status: "error", retry: expect.any(Function) });
});
