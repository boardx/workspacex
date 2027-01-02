export const OPEN_LOCAL_MODELS = "workspaceX:open-local-models";
export const CHECK_LOCAL_VOICE = "workspaceX:check-local-voice";
export const SPEAK_LOCALLY = "workspaceX:speak-locally";
export const CANCEL_LOCAL_SPEECH = "workspaceX:cancel-local-speech";
export const GET_DESKTOP_VERSION = "workspaceX:get-desktop-version";
export const CHECK_DESKTOP_UPDATE = "workspaceX:check-desktop-update";
export const OPEN_EXTERNAL_URL = "workspaceX:open-external-url";
export const DOWNLOAD_DESKTOP_UPDATE = "workspaceX:download-desktop-update";
export const GET_DESKTOP_UPDATE_STATUS = "workspaceX:get-desktop-update-status";
export const INSTALL_DESKTOP_UPDATE = "workspaceX:install-desktop-update";
export const CANCEL_DESKTOP_UPDATE = "workspaceX:cancel-desktop-update";
export const SWITCH_TO_ONLINE_WORKSPACE = "workspaceX:switch-to-online-workspace";
export const SWITCH_TO_LOCAL_WORKSPACE = "workspaceX:switch-to-local-workspace";
export const GET_WORKSPACE_MODE = "workspaceX:get-workspace-mode";
export const CONSUME_LOCAL_SESSION = "workspaceX:consume-local-session";
export const SIGN_IN_LOCAL_WORKSPACE = "workspaceX:sign-in-local-workspace";

export function isLocalModelWindowOrigin(senderUrl: string, localWebUrl: string): boolean {
  if (!URL.canParse(senderUrl) || !URL.canParse(localWebUrl)) return false;
  const local = new URL(localWebUrl);
  return local.protocol === "http:"
    && local.hostname === "127.0.0.1"
    && new URL(senderUrl).origin === local.origin;
}

export function parseOnlineWorkspaceUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !URL.canParse(trimmed)) return null;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  return parsed.toString();
}
