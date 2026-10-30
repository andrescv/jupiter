import type { JupiterBridge } from '@shared/ipc';
import { contextBridge, ipcRenderer } from 'electron';

const bridge: JupiterBridge = {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  on: (channel, cb) => {
    const handler = (_e: Electron.IpcRendererEvent, payload: unknown) => cb(payload as never);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.off(channel, handler);
  },
};

contextBridge.exposeInMainWorld('jupiter', bridge);
