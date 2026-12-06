import { contextBridge, ipcRenderer } from "electron";
import { OPEN_LOCAL_MODELS } from "./workspace-model-navigation";

contextBridge.exposeInMainWorld("workspaceXDesktop", {
  openLocalModels: () => ipcRenderer.invoke(OPEN_LOCAL_MODELS),
});
