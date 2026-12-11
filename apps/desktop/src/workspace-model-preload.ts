import { contextBridge, ipcRenderer } from "electron";
import {
  CANCEL_LOCAL_SPEECH,
  CHECK_DESKTOP_UPDATE,
  CHECK_LOCAL_VOICE,
  GET_DESKTOP_VERSION,
  OPEN_LOCAL_MODELS,
  SPEAK_LOCALLY,
} from "./workspace-model-navigation";

contextBridge.exposeInMainWorld("workspaceXDesktop", {
  openLocalModels: () => ipcRenderer.invoke(OPEN_LOCAL_MODELS),
  checkLocalVoice: () => ipcRenderer.invoke(CHECK_LOCAL_VOICE),
  speakLocally: (text: string) => ipcRenderer.invoke(SPEAK_LOCALLY, text),
  cancelLocalSpeech: () => ipcRenderer.invoke(CANCEL_LOCAL_SPEECH),
  getDesktopVersion: () => ipcRenderer.invoke(GET_DESKTOP_VERSION),
  checkDesktopUpdate: () => ipcRenderer.invoke(CHECK_DESKTOP_UPDATE),
});
