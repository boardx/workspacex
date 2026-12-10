import { afterEach, expect, it, vi } from "vitest";
import { resolveWechatProfile } from "../../src/infrastructure/auth/wechat-profile";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  ["union-1", "union-1", true],
  [undefined, "union-1", true],
  [undefined, undefined, false],
  ["union-1", "union-2", false],
])("checks token and profile UnionID (%s, %s)", async (tokenId, profileId, accepts) => {
  vi.stubEnv("WECHAT_APP_ID", "test-app");
  vi.stubEnv("WECHAT_APP_SECRET", "test-secret");
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "test", openid: "open", unionid: tokenId }))
    .mockResolvedValueOnce(Response.json({ openid: "open", unionid: profileId, nickname: "Alice" })));
  const result = resolveWechatProfile("code");
  if (accepts) await expect(result).resolves.toEqual({ unionId: "union-1", displayName: "Alice" });
  else await expect(result).rejects.toThrow();
});
