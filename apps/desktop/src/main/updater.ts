import type { UpdaterStatus } from '@jupitersim/ui/platform';
import { BrowserWindow, ipcMain } from 'electron';

function broadcast(status: UpdaterStatus): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('updater:status', status);
}

export function registerUpdater(isPackaged: boolean): void {
  if (!isPackaged) {
    ipcMain.handle('updater:check', () =>
      broadcast({ state: 'none', message: 'Updates are only available in packaged builds.' }),
    );
    ipcMain.handle('updater:download', () => undefined);
    ipcMain.handle('updater:install', () => undefined);
    return;
  }
  // Loaded lazily so a missing/broken updater never blocks startup.
  void import('electron-updater').then(({ autoUpdater }) => {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('checking-for-update', () => broadcast({ state: 'checking' }));
    autoUpdater.on('update-available', (i) =>
      broadcast({ state: 'available', version: i.version }),
    );
    autoUpdater.on('update-not-available', () => broadcast({ state: 'none' }));
    autoUpdater.on('download-progress', (p) =>
      broadcast({ state: 'downloading', percent: p.percent }),
    );
    autoUpdater.on('update-downloaded', (i) =>
      broadcast({ state: 'downloaded', version: i.version }),
    );
    autoUpdater.on('error', (e) => broadcast({ state: 'error', message: e.message }));
    ipcMain.handle('updater:check', () => autoUpdater.checkForUpdates().then(() => undefined));
    ipcMain.handle('updater:download', () => autoUpdater.downloadUpdate().then(() => undefined));
    ipcMain.handle('updater:install', () => autoUpdater.quitAndInstall());
  });
}
