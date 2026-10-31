import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import { queueOpenFiles, registerAppIpc } from './ipc/app.ts';
import { registerFsIpc } from './ipc/fs.ts';
import { buildMenu } from './menu.ts';
import { handleAppScheme, registerAppScheme } from './protocol.ts';
import { registerUpdater } from './updater.ts';
import { createMainWindow } from './window.ts';

const smokeTest = process.argv.includes('--smoke-test');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  try {
    const { enableCompileCache } = require('node:module') as { enableCompileCache?: () => void };
    enableCompileCache?.();
  } catch {
    /* older runtime */
  }
  registerAppScheme();

  const argvFiles = (argv: string[]) =>
    argv.slice(1).filter((a) => !a.startsWith('-') && /\.(s|asm|S)$/.test(a));
  const macOpenQueue: string[] = [];
  app.on('open-file', (e, path) => {
    e.preventDefault();
    if (app.isReady()) queueOpenFiles([path]);
    else macOpenQueue.push(path);
  });

  app.on('second-instance', (_e, argv) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    queueOpenFiles(argvFiles(argv));
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('dev.andrescv.jupiter');
    handleAppScheme(join(__dirname, '../renderer'));
    registerFsIpc();
    registerAppIpc([...argvFiles(process.argv), ...macOpenQueue]);
    registerUpdater(app.isPackaged);
    buildMenu();
    const win = createMainWindow();
    if (smokeTest) {
      const shot = process.argv
        .find((a) => a.startsWith('--screenshot='))
        ?.slice('--screenshot='.length);
      win.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          if (shot) {
            const image = await win.webContents.capturePage();
            const { writeFileSync } = require('node:fs') as typeof import('node:fs');
            writeFileSync(shot, image.toPNG());
          }
          app.exit(0);
        }, 1500);
      });
      win.webContents.once('did-fail-load', () => app.exit(2));
      setTimeout(() => app.exit(3), 15000);
    }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
