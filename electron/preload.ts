import { contextBridge, ipcRenderer } from "electron";
import type { LocalClawApi, RunMessage, SyncMessage } from "../shared/types";

const clientId = crypto.randomUUID();

const api: LocalClawApi = {
  clientId,
  platform: process.platform,
  getStatus: () => ipcRenderer.invoke("claude:status"),
  providersStatus: () => ipcRenderer.invoke("providers:status"),
  selectFolder: () => ipcRenderer.invoke("dialog:folder"),
  selectFiles: (defaultPath) => ipcRenderer.invoke("dialog:files", defaultPath),
  startRun: (opts) => ipcRenderer.invoke("claude:start", opts),
  cancelRun: (runId) => ipcRenderer.invoke("claude:cancel", runId),
  dbList: () => ipcRenderer.invoke("db:list"),
  dbSave: (c) => ipcRenderer.invoke("db:save", c, clientId),
  dbDelete: (id) => ipcRenderer.invoke("db:delete", id, clientId),
  busyList: () => ipcRenderer.invoke("claude:busy"),
  onSync: (cb) => {
    const h = (_: unknown, m: SyncMessage) => cb(m);
    ipcRenderer.on("sync:message", h);
    return () => ipcRenderer.removeListener("sync:message", h);
  },
  settingsGet: () => ipcRenderer.invoke("settings:get"),
  settingsSet: (k, v) => ipcRenderer.invoke("settings:set", k, v),
  fsList: (root, rel) => ipcRenderer.invoke("fs:list", root, rel),
  fsRead: (root, rel) => ipcRenderer.invoke("fs:read", root, rel),
  agentsStatus: (refresh) => ipcRenderer.invoke("agents:status", refresh === true),
  apiProvidersList: () => ipcRenderer.invoke("apiProviders:list"),
  apiProvidersSave: (p) => ipcRenderer.invoke("apiProviders:save", p),
  apiProvidersDelete: (id) => ipcRenderer.invoke("apiProviders:delete", id),
  integrationsList: () => ipcRenderer.invoke("integrations:list"),
  integrationsConnect: (id, values) => ipcRenderer.invoke("integrations:connect", id, values),
  integrationsDisconnect: (id) => ipcRenderer.invoke("integrations:disconnect", id),
  integrationsSetEnabled: (id, enabled) => ipcRenderer.invoke("integrations:setEnabled", id, enabled),
  pluginsList: () => ipcRenderer.invoke("plugins:list"),
  pluginsSave: (pl) => ipcRenderer.invoke("plugins:save", pl),
  pluginsDelete: (id) => ipcRenderer.invoke("plugins:delete", id),
  pluginsIsolate: (v) => ipcRenderer.invoke("plugins:isolate", v),
  setWindowTheme: (dark, dimmed) => ipcRenderer.invoke("window:theme", dark, dimmed === true),
  authGoogle: (cfg) => ipcRenderer.invoke("auth:google", cfg),
  authGithubStart: (cfg) => ipcRenderer.invoke("auth:githubStart", cfg),
  authGithubWait: (cfg) => ipcRenderer.invoke("auth:githubWait", cfg),
  authCancel: () => ipcRenderer.invoke("auth:cancel"),
  projectDefaultParent: () => ipcRenderer.invoke("project:defaultParent"),
  projectCreate: (opts) => ipcRenderer.invoke("project:create", opts),
  projectReveal: (dir) => ipcRenderer.invoke("project:reveal", dir),
  remoteGet: () => ipcRenderer.invoke("remote:get"),
  remoteSet: (cfg) => ipcRenderer.invoke("remote:set", cfg),
  remoteRegenerate: () => ipcRenderer.invoke("remote:regenerate"),
  remoteSetTunnelToken: (token) => ipcRenderer.invoke("remote:setTunnelToken", token),
  onRemoteChanged: (cb) => {
    const h = () => cb();
    ipcRenderer.on("remote:changed", h);
    return () => ipcRenderer.removeListener("remote:changed", h);
  },
  terminalCreate: (opts) => ipcRenderer.invoke("terminal:create", opts),
  terminalWrite: (id, data) => ipcRenderer.invoke("terminal:write", id, data),
  terminalResize: (id, cols, rows) => ipcRenderer.invoke("terminal:resize", id, cols, rows),
  terminalKill: (id) => ipcRenderer.invoke("terminal:kill", id),
  onTerminalData: (cb) => {
    const h = (_: unknown, m: { id: string; data: string }) => cb(m);
    ipcRenderer.on("terminal:data", h);
    return () => ipcRenderer.removeListener("terminal:data", h);
  },
  onTerminalExit: (cb) => {
    const h = (_: unknown, m: { id: string; code: number | null }) => cb(m);
    ipcRenderer.on("terminal:exit", h);
    return () => ipcRenderer.removeListener("terminal:exit", h);
  },
  onRunMessage: (cb) => {
    const h = (_: unknown, m: RunMessage) => cb(m);
    ipcRenderer.on("claude:message", h);
    return () => ipcRenderer.removeListener("claude:message", h);
  },
};

contextBridge.exposeInMainWorld("localclaw", api);
