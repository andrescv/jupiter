import { writeFile } from 'node:fs/promises';
import type { Settings, ThemePref } from '@jupitersim/ui/platform';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron';
import { setMenuState } from '../menu.ts';
import { store } from '../settings.ts';
import { allowPath } from './fs.ts';

export const pendingOpenFiles: string[] = [];
let rendererReady = false;

export function queueOpenFiles(files: string[]): void {
  for (const f of files) allowPath(f);
  const win = BrowserWindow.getAllWindows()[0];
  if (rendererReady && win) win.webContents.send('app:openFiles', files);
  else pendingOpenFiles.push(...files);
}

export function registerAppIpc(argvFiles: string[]): void {
  for (const f of argvFiles) allowPath(f);
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    argvFiles,
  }));
  ipcMain.handle('app:openExternal', (_e, url: string) => {
    if (/^https?:\/\//.test(url)) return shell.openExternal(url);
    return undefined;
  });
  ipcMain.handle('app:ready', (e) => {
    rendererReady = true;
    if (pendingOpenFiles.length) {
      e.sender.send('app:openFiles', pendingOpenFiles.splice(0));
    }
  });
  ipcMain.handle('window:setTitle', (e, title: string) =>
    BrowserWindow.fromWebContents(e.sender)?.setTitle(title),
  );
  ipcMain.handle('window:setEdited', (e, edited: boolean) =>
    BrowserWindow.fromWebContents(e.sender)?.setDocumentEdited(edited),
  );
  ipcMain.handle('menu:setState', (_e, s) => setMenuState(s));

  ipcMain.handle('dialog:openFiles', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'RISC-V Assembly', extensions: ['s', 'asm', 'S'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    for (const f of r.filePaths) allowPath(f);
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('dialog:openFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    allowPath(r.filePaths[0]);
    return r.filePaths[0];
  });
  ipcMain.handle('dialog:saveFile', async (e, suggested: string, text: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const r = await dialog.showSaveDialog(win, {
      defaultPath: suggested,
      filters: [{ name: 'RISC-V Assembly', extensions: ['s', 'asm'] }],
    });
    if (r.canceled || !r.filePath) return null;
    allowPath(r.filePath);
    await writeFile(r.filePath, text, 'utf8');
    return r.filePath;
  });
  ipcMain.handle(
    'dialog:confirm',
    async (
      e,
      opts: {
        title: string;
        message: string;
        buttons: string[];
        defaultId?: number;
        cancelId?: number;
      },
    ) => {
      const win = BrowserWindow.fromWebContents(e.sender)!;
      const r = await dialog.showMessageBox(win, {
        type: 'question',
        title: opts.title,
        message: opts.title,
        detail: opts.message,
        buttons: opts.buttons,
        defaultId: opts.defaultId ?? 0,
        cancelId: opts.cancelId ?? opts.buttons.length - 1,
        noLink: true,
      });
      return r.response;
    },
  );

  ipcMain.handle('settings:load', () => {
    const s = store.get('settings');
    if (s.lastFolder) allowPath(s.lastFolder);
    return s;
  });
  ipcMain.handle('settings:save', (_e, s: Settings) => store.set('settings', s));

  ipcMain.handle('theme:systemDark', () => nativeTheme.shouldUseDarkColors);
  ipcMain.handle('theme:apply', (_e, pref: ThemePref) => {
    nativeTheme.themeSource = pref;
  });
  nativeTheme.on('updated', () => {
    for (const w of BrowserWindow.getAllWindows())
      w.webContents.send('theme:changed', nativeTheme.shouldUseDarkColors);
  });
}
