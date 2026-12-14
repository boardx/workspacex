import { contextBridge, ipcRenderer } from "electron";
import {
  CANCEL_DESKTOP_UPDATE,
  CANCEL_LOCAL_SPEECH,
  CHECK_DESKTOP_UPDATE,
  CHECK_LOCAL_VOICE,
  DOWNLOAD_DESKTOP_UPDATE,
  GET_DESKTOP_UPDATE_STATUS,
  GET_DESKTOP_VERSION,
  GET_WORKSPACE_MODE,
  INSTALL_DESKTOP_UPDATE,
  OPEN_EXTERNAL_URL,
  OPEN_LOCAL_MODELS,
  SPEAK_LOCALLY,
  SWITCH_TO_LOCAL_WORKSPACE,
  SWITCH_TO_ONLINE_WORKSPACE,
} from "./workspace-model-navigation";

contextBridge.exposeInMainWorld("workspaceXDesktop", {
  openLocalModels: () => ipcRenderer.invoke(OPEN_LOCAL_MODELS),
  checkLocalVoice: () => ipcRenderer.invoke(CHECK_LOCAL_VOICE),
  speakLocally: (text: string) => ipcRenderer.invoke(SPEAK_LOCALLY, text),
  cancelLocalSpeech: () => ipcRenderer.invoke(CANCEL_LOCAL_SPEECH),
  getDesktopVersion: () => ipcRenderer.invoke(GET_DESKTOP_VERSION),
  checkDesktopUpdate: () => ipcRenderer.invoke(CHECK_DESKTOP_UPDATE),
  openExternalUrl: (url: string) => ipcRenderer.invoke(OPEN_EXTERNAL_URL, url),
  downloadDesktopUpdate: (req: { url: string; version?: string | null; filename?: string | null; expected_sha256?: string | null }) =>
    ipcRenderer.invoke(DOWNLOAD_DESKTOP_UPDATE, req),
  getDesktopUpdateStatus: () => ipcRenderer.invoke(GET_DESKTOP_UPDATE_STATUS),
  installDesktopUpdate: (filePath?: string | null) => ipcRenderer.invoke(INSTALL_DESKTOP_UPDATE, filePath),
  cancelDesktopUpdate: () => ipcRenderer.invoke(CANCEL_DESKTOP_UPDATE),
  switchToOnlineWorkspace: (url?: string) => ipcRenderer.invoke(SWITCH_TO_ONLINE_WORKSPACE, url),
  switchToLocalWorkspace: () => ipcRenderer.invoke(SWITCH_TO_LOCAL_WORKSPACE),
  getWorkspaceMode: () => ipcRenderer.invoke(GET_WORKSPACE_MODE),
});
