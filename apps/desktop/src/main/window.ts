import { join } from 'node:path';
import { BrowserWindow, nativeTheme, screen, shell } from 'electron';
import { store, type WindowState } from './settings.ts';

let mainWindow: BrowserWindow | null = null;

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

function restoreBounds(): WindowState {
  const saved = store.get('window');
  const displays = screen.getAllDisplays();
  const visible =
    saved.x !== undefined &&
    saved.y !== undefined &&
    displays.some(
      (d) =>
        saved.x! >= d.bounds.x - 50 &&
        saved.y! >= d.bounds.y - 50 &&
        saved.x! < d.bounds.x + d.bounds.width &&
        saved.y! < d.bounds.y + d.bounds.height,
    );
  return visible ? saved : { width: saved.width, height: saved.height, maximized: saved.maximized };
}

export function createMainWindow(): BrowserWindow {
  const bounds = restoreBounds();
  const win = new BrowserWindow({
    show: false,
    width: bounds.width,
    height: bounds.height,
    ...(bounds.x !== undefined && bounds.y !== undefined ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: 900,
    minHeight: 600,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#18181b' : '#ffffff',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 12, y: 10 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      v8CacheOptions: 'bypassHeatCheck',
      spellcheck: false,
    },
  });
  mainWindow = win;
  if (bounds.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  const persist = () => {
    if (win.isDestroyed()) return;
    const b = win.getNormalBounds();
    store.set('window', {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      maximized: win.isMaximized(),
    });
  };
  let timer: NodeJS.Timeout | null = null;
  const debounced = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(persist, 300);
  };
  win.on('resize', debounced);
  win.on('move', debounced);
  win.on('close', persist);
  win.on('closed', () => {
    mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadURL('app://jupiter/index.html');
  }
  return win;
}
