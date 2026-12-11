export const OPEN_LOCAL_MODELS = "workspaceX:open-local-models";
export const CHECK_LOCAL_VOICE = "workspaceX:check-local-voice";
export const SPEAK_LOCALLY = "workspaceX:speak-locally";
export const CANCEL_LOCAL_SPEECH = "workspaceX:cancel-local-speech";
export const GET_DESKTOP_VERSION = "workspaceX:get-desktop-version";
export const CHECK_DESKTOP_UPDATE = "workspaceX:check-desktop-update";

export function isLocalModelWindowOrigin(senderUrl: string, localWebUrl: string): boolean {
  if (!URL.canParse(senderUrl) || !URL.canParse(localWebUrl)) return false;
  const local = new URL(localWebUrl);
  return local.protocol === "http:"
    && local.hostname === "127.0.0.1"
    && new URL(senderUrl).origin === local.origin;
}
