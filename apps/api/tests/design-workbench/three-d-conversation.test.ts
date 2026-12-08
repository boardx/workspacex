import { describe, expect, it, vi } from "vitest";
import { designWorkbench as C } from "@repo/contracts";
import { planThreeD, ThreeDModelUnavailable } from "../../src/application/design-workbench/three-d-conversation";

const input: C.ThreeDConversation = {
  name: "飞船",
  scene: [],
  turns: [
    { role: "user", text: "宇宙飞船" },
    { role: "assistant", text: "大概的尺寸与用途是什么？" },
    { role: "user", text: "100 米的长宽高，从地球发到火星" },
  ],
};
const config = { provider: "model", modelId: "test" };
const physicalPlan = {
  kind: "plan",
  message: "火星运输飞船概念",
  plan: {
    prompt: "长宽高均 100 米的火星运输飞船概念",
    search: "spacecraft",
    referenceLength: null,
    variants: ["explorer", "transport"].map((profile) => ({
      title: profile, why: "不同船体轮廓", placement: "beside", replacePartId: null,
      recipe: { shape: "spacecraft", width: 100_000, depth: 100_000, height: 100_000, hole: 0, wall: 1, profile },
    })),
  },
};
const completion = (value: unknown) => ({ text: JSON.stringify(value) });

describe("3D models from conversation", () => {
  it("builds a 1:100 spacecraft plan from the original physical dimensions", async () => {
    expect(C.ThreeDReply.safeParse(physicalPlan).success).toBe(false);
    const complete = vi.fn().mockResolvedValue(completion(physicalPlan));
    const reply = await planThreeD({ complete }, config, input);
    expect(reply.kind).toBe("plan");
    if (reply.kind !== "plan") return;
    expect(reply.plan).toMatchObject({
      scaleDenominator: 100,
      variants: [
        { recipe: { width: 1000, height: 1000, depth: 1000, profile: "explorer" } },
        { recipe: { width: 1000, height: 1000, depth: 1000, profile: "transport" } },
      ],
    });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("repairs one malformed completion with the same user and scene context", async () => {
    const complete = vi.fn().mockResolvedValueOnce({ text: "truncated", truncated: true })
      .mockResolvedValueOnce(completion(physicalPlan));
    expect((await planThreeD({ complete }, config, input)).kind).toBe("plan");
    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1]?.[0].user).toBe(complete.mock.calls[0]?.[0].user);
  });

  it("preserves new questions and does not retry an upstream transport failure", async () => {
    const followup = { kind: "question", message: "希望什么尺寸？" };
    const complete = vi.fn().mockResolvedValueOnce(completion(followup)).mockRejectedValueOnce(new Error("upstream"));
    await expect(planThreeD({ complete }, config, input)).resolves.toEqual(followup);
    await expect(planThreeD({ complete }, config, input)).rejects.toBeInstanceOf(ThreeDModelUnavailable);
    expect(complete).toHaveBeenCalledTimes(2);
  });
});
