import { ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { z } from "zod";

const tokenSchema = z.object({
  access_token: z.string().min(1),
  openid: z.string().min(1),
  unionid: z.string().min(1).optional(),
});
const profileSchema = z.object({
  openid: z.string().min(1),
  unionid: z.string().min(1).optional(),
  nickname: z.string().optional(),
});

async function requestWechat(path: string, parameters: Record<string, string>) {
  const url = new URL(path, "https://api.weixin.qq.com");
  url.search = new URLSearchParams(parameters).toString();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) throw new Error();
    return await response.json() as unknown;
  } catch {
    throw new ServiceUnavailableException("WeChat login unavailable");
  }
}

export async function resolveWechatProfile(code: string) {
  const appid = process.env.WECHAT_APP_ID;
  const secret = process.env.WECHAT_APP_SECRET;
  if (!appid || !secret) throw new ServiceUnavailableException("WeChat login unavailable");

  const token = tokenSchema.safeParse(await requestWechat("/sns/oauth2/access_token", {
    appid, secret, code, grant_type: "authorization_code",
  }));
  if (!token.success) throw new UnauthorizedException("WeChat authorization failed");

  const profile = profileSchema.safeParse(await requestWechat("/sns/userinfo", {
    access_token: token.data.access_token, openid: token.data.openid, lang: "zh_CN",
  }));
  if (!profile.success || profile.data.openid !== token.data.openid) {
    throw new UnauthorizedException("WeChat profile unavailable");
  }
  const unionId = profile.data.unionid ?? token.data.unionid;
  if (!unionId || (token.data.unionid && token.data.unionid !== unionId)) {
    throw new UnauthorizedException("WeChat UnionID unavailable");
  }
  return { unionId, displayName: profile.data.nickname?.trim() || "微信用户" };
}
