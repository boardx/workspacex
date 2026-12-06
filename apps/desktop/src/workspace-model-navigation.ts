export const OPEN_LOCAL_MODELS = "workspaceX:open-local-models";

export function isLocalModelWindowOrigin(senderUrl: string, localWebUrl: string): boolean {
  if (!URL.canParse(senderUrl) || !URL.canParse(localWebUrl)) return false;
  const local = new URL(localWebUrl);
  return local.protocol === "http:"
    && local.hostname === "127.0.0.1"
    && new URL(senderUrl).origin === local.origin;
}
