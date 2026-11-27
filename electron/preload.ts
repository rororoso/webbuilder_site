import { contextBridge, ipcRenderer } from "electron";
import type { DesktopAPI } from "../src/shared/api";
import type { AgentAPI, AgentEvent, AgentProvider } from "../src/shared/agent";
const agent = (provider: AgentProvider): AgentAPI => ({
  connect: () => ipcRenderer.invoke(provider + ":connect"),
  login: () => ipcRenderer.invoke(provider + ":login"),
  send: (request) => ipcRenderer.invoke(provider + ":send", request),
  stop: () => ipcRenderer.invoke(provider + ":stop"),
  reset: () => ipcRenderer.invoke(provider + ":reset"),
  respond: (id, answer) =>
    ipcRenderer.invoke(provider + ":respond", id, answer),
  onEvent: (listener) => {
    const receive = (_event: Electron.IpcRendererEvent, value: AgentEvent) =>
      listener(value);
    ipcRenderer.on(provider + ":event", receive);
    return () => ipcRenderer.removeListener(provider + ":event", receive);
  },
});
const api: DesktopAPI = {
  codex: agent("codex"),
  gemini: agent("gemini"),
  open: () => ipcRenderer.invoke("project:open"),
  save: (p, as) => ipcRenderer.invoke("project:save", p, as),
  importHtml: () => ipcRenderer.invoke("html:import"),
  export: (p) => ipcRenderer.invoke("html:export", p),
  assets: () => ipcRenderer.invoke("assets:open"),
  confirmDiscard: () => ipcRenderer.invoke("project:discard"),
  dirty: (dirty) => ipcRenderer.send("project:dirty", dirty),
  external: (url) => ipcRenderer.invoke("external:open", url),
  publishPreview: (p) => ipcRenderer.invoke("preview:publish", p),
};
contextBridge.exposeInMainWorld("desktop", api);
