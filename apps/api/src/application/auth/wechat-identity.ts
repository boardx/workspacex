export const WECHAT_IDENTITY = Symbol("WechatIdentity");
export type ResolveWechatUser = (authorizationCode: string) => Promise<string>;
