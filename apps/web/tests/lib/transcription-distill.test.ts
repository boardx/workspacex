import { afterEach, expect, it, vi } from "vitest";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";

vi.mock("@/lib/api-client", () => ({ apiBaseUrl: () => "/api" }));
afterEach(() => { vi.unstubAllGlobals(); });

it.each([404, 405, 501])("stops the batch when the personal action endpoint reports %s", async status => {
  const request = vi.fn().mockResolvedValue({ ok: false, status });
  vi.stubGlobal("fetch", request);
  const result = await distillModuleInsightsToBrain({
    sourceKind: "transcript", sourceTitle: "评审", sourceRef: "session-a", sessionToken: "test-only",
    text: "第一条记录足够构成一个完整的候选。\n第二条记录不应重复提交给未支持的接口。",
  });
  expect(result).toMatchObject({ ok: false, claimsWritten: 0, unavailable: true });
  const writes = request.mock.calls.filter(([path]) => path === "/api/knowledge-graph/personal/actions");
  expect(writes).toHaveLength(1);
  expect(writes[0]?.[1].headers.Authorization).toBe("Bearer test-only");
});
