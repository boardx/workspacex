// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import {
  StudioWriter,
  getStudio,
  listStudios,
  putStudio,
  removeLocalStudio,
} from "@/components/itv/studio/studio-store";
import type { StudioData } from "@/components/itv/studio/studio-types";

const base: StudioData = {
  mode: "real",
  title: "夜班访谈",
  brief: "核实交接过程",
  tags: ["夜班"],
  stage: "real-people",
  payload: {},
  summary: { people: 0, done: 0, total: 0, recordings: 0, roster: "" },
};
describe("访谈草稿", () => {
  it("在途保存期间只提交最后一次修改，并串行传递版本号", async () => {
    const write = vi.fn(async (version: number, _data: StudioData) => ({ version: version + 1 }));
    const writer = new StudioWriter(2, base, write);
    writer.edit({ stage: "real-guide" });
    const saving = writer.flush();
    writer.edit({ stage: "real-run" });
    writer.edit({ payload: { note: "第三次修改" } });
    expect(writer.flush()).toBe(saving);
    expect(await saving).toBe(4);
    expect(write.mock.calls.map(([v, data]) => [v, data.stage, data.payload])).toEqual([
      [2, "real-guide", {}],
      [3, "real-run", { note: "第三次修改" }],
    ]);
    expect(writer.dirty).toBe(false);
  });

  it("写入异常后保存最新输入，不跳过版本或覆盖他人的更新", async () => {
    const write = vi.fn(async (version: number, _data: StudioData) => ({ version: version + 1 }));
    write.mockRejectedValueOnce(new Error("offline"));
    const writer = new StudioWriter(3, base, write);
    writer.edit({ stage: "real-guide" });
    await expect(writer.flush()).rejects.toThrow("offline");
    expect(writer.dirty).toBe(true);
    writer.edit({ brief: "修订后的研究目标" });
    expect(await writer.flush()).toBe(4);
    expect(write).toHaveBeenLastCalledWith(3, { ...base, stage: "real-guide", brief: "修订后的研究目标" });
  });

  it("区分本机账号，恢复真人和模拟访谈，拒绝过期修改，删除时只移除指定访谈", async () => {
    const id = "guest-itv-scope";
    const second = "guest-itv-sim";
    const real = { ...base, payload: { members: [{ code: "P01" }] } };
    const sim = { ...base, mode: "sim" as const, stage: "sim-people" };
    await putStudio("alice", id, 0, real);
    await putStudio("alice", second, 0, sim);
    expect(await getStudio("alice", id)).toEqual({ version: 1, data: real });
    expect(await getStudio("bob", id)).toEqual({ version: 0, data: null });
    await expect(putStudio("alice", id, 0, base)).rejects.toMatchObject({ status: 409 });
    const cards = await listStudios("alice", [id, second]);
    expect(cards.get(id)?.data).not.toHaveProperty("payload");
    expect(cards.get(second)?.data.mode).toBe("sim");
    removeLocalStudio("alice", id);
    expect((await getStudio("alice", id)).data).toBeNull();
    expect((await getStudio("alice", second)).data).toEqual(sim);
    removeLocalStudio("alice", second);
  });
});
