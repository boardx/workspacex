import { contextBridge, ipcRenderer } from "electron";
import {
  CANCEL_DESKTOP_UPDATE,
  CANCEL_LOCAL_SPEECH,
  CHECK_DESKTOP_UPDATE,
  CHECK_LOCAL_VOICE,
  CONSUME_LOCAL_SESSION,
  DOWNLOAD_DESKTOP_UPDATE,
  GET_DESKTOP_UPDATE_STATUS,
  GET_DESKTOP_VERSION,
  GET_WORKSPACE_MODE,
  INSTALL_DESKTOP_UPDATE,
  OPEN_EXTERNAL_URL,
  OPEN_LOCAL_MODELS,
  SIGN_IN_LOCAL_WORKSPACE,
  SPEAK_LOCALLY,
  SWITCH_TO_LOCAL_WORKSPACE,
  SWITCH_TO_ONLINE_WORKSPACE,
} from "./workspace-model-navigation";

export { CONSUME_LOCAL_SESSION, SIGN_IN_LOCAL_WORKSPACE };
export const CANCEL_LOCAL_MODEL_PULL = "workspaceX:cancel-local-model-pull";
export const DELETE_LOCAL_MODEL = "workspaceX:delete-local-model";
export const GET_LOCAL_MODEL_DISK_SPACE = "workspaceX:get-local-model-disk-space";

export interface LocalModelDiskSpaceRequest {
  requiredDiskBytes?: number | null;
  required_disk_bytes?: number | null;
}

export interface DesktopUpdateDownloadRequest {
  url: string;
  version?: string | null;
  filename?: string | null;
  arch?: string | null;
  declaredArch?: string | null;
  expected_sha256?: string | null;
  expectedSha256?: string | null;
}

export type PreloadIpcInvoker = (channel: string, ...args: unknown[]) => Promise<unknown>;

export function buildWorkspaceXDesktopBridge(invoke: PreloadIpcInvoker) {
  return {
    openLocalModels: () => invoke(OPEN_LOCAL_MODELS),
    cancelLocalModelPull: (modelId: string) => invoke(CANCEL_LOCAL_MODEL_PULL, modelId),
    cancelModelPull: (modelId: string) => invoke(CANCEL_LOCAL_MODEL_PULL, modelId),
    deleteLocalModel: (modelId: string) => invoke(DELETE_LOCAL_MODEL, modelId),
    deleteModel: (modelId: string) => invoke(DELETE_LOCAL_MODEL, modelId),
    getLocalModelDiskSpace: (req?: LocalModelDiskSpaceRequest) =>
      invoke(GET_LOCAL_MODEL_DISK_SPACE, req),
    checkModelDiskSpace: (req?: LocalModelDiskSpaceRequest) =>
      invoke(GET_LOCAL_MODEL_DISK_SPACE, req),
    checkLocalVoice: () => invoke(CHECK_LOCAL_VOICE),
    speakLocally: (text: string) => invoke(SPEAK_LOCALLY, text),
    cancelLocalSpeech: () => invoke(CANCEL_LOCAL_SPEECH),
    getDesktopVersion: () => invoke(GET_DESKTOP_VERSION),
    checkDesktopUpdate: () => invoke(CHECK_DESKTOP_UPDATE),
    openExternalUrl: (url: string) => invoke(OPEN_EXTERNAL_URL, url),
    downloadDesktopUpdate: (req: DesktopUpdateDownloadRequest) =>
      invoke(DOWNLOAD_DESKTOP_UPDATE, req),
    getDesktopUpdateStatus: () => invoke(GET_DESKTOP_UPDATE_STATUS),
    installDesktopUpdate: (filePath?: string | null) => invoke(INSTALL_DESKTOP_UPDATE, filePath),
    cancelDesktopUpdate: () => invoke(CANCEL_DESKTOP_UPDATE),
    switchToOnlineWorkspace: (url?: string) => invoke(SWITCH_TO_ONLINE_WORKSPACE, url),
    switchToLocalWorkspace: () => invoke(SWITCH_TO_LOCAL_WORKSPACE),
    getWorkspaceMode: () => invoke(GET_WORKSPACE_MODE),
    consumeLocalSession: () => invoke(CONSUME_LOCAL_SESSION),
    signInLocalWorkspace: () => invoke(SIGN_IN_LOCAL_WORKSPACE),
  };
}

if (
  typeof contextBridge?.exposeInMainWorld === "function"
  && typeof ipcRenderer?.invoke === "function"
) {
  contextBridge.exposeInMainWorld(
    "workspaceXDesktop",
    buildWorkspaceXDesktopBridge((channel, ...args) => ipcRenderer.invoke(channel, ...args)),
  );
}
