import type { MenuAction, MenuState } from '@jupitersim/ui/platform';
import { app, BrowserWindow, Menu, type MenuItemConstructorOptions, shell } from 'electron';

let state: MenuState = {
  hasProgram: false,
  running: false,
  canBackstep: false,
  hasFolder: false,
  dirty: false,
};

function send(action: MenuAction): void {
  BrowserWindow.getFocusedWindow()?.webContents.send('menu:action', action) ??
    BrowserWindow.getAllWindows()[0]?.webContents.send('menu:action', action);
}

function item(
  label: string,
  action: MenuAction,
  accelerator?: string,
  enabled = true,
): MenuItemConstructorOptions {
  const o: MenuItemConstructorOptions = { label, click: () => send(action), enabled };
  if (accelerator) o.accelerator = accelerator;
  return o;
}

export function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [];
  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        { label: 'About Jupiter', click: () => send('help.about') },
        { type: 'separator' },
        item('Settings…', 'view.settings', 'CmdOrCtrl+,'),
        item('Check for Updates…', 'help.checkUpdates'),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }
  template.push(
    {
      label: 'File',
      submenu: [
        item('New File', 'file.new', 'CmdOrCtrl+N'),
        item('Open File…', 'file.open', 'CmdOrCtrl+O'),
        item('Open Folder…', 'file.openFolder', 'CmdOrCtrl+Shift+O'),
        { type: 'separator' },
        item('Save', 'file.save', 'CmdOrCtrl+S'),
        item('Save As…', 'file.saveAs', 'CmdOrCtrl+Shift+S'),
        item('Save All', 'file.saveAll', 'CmdOrCtrl+Alt+S'),
        { type: 'separator' },
        item('Close Tab', 'file.closeTab', 'CmdOrCtrl+W'),
        item('Close Folder', 'file.closeFolder', undefined, state.hasFolder),
        ...(isMac
          ? []
          : [
              { type: 'separator' } as MenuItemConstructorOptions,
              item('Settings…', 'view.settings', 'CmdOrCtrl+,'),
              { role: 'quit' } as MenuItemConstructorOptions,
            ]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        item('Find', 'edit.find', 'CmdOrCtrl+F'),
        item('Replace', 'edit.replace', 'CmdOrCtrl+H'),
      ],
    },
    {
      label: 'Run',
      submenu: [
        item('Assemble', 'run.assemble', 'F6', !state.running),
        item('Run', 'run.run', 'F5', !state.running),
        item('Step', 'run.step', 'F10', !state.running),
        item('Back-step', 'run.backstep', 'Shift+F10', state.canBackstep && !state.running),
        item('Stop', 'run.stop', 'Shift+F5', state.running),
        item('Reset', 'run.reset', 'CmdOrCtrl+Shift+F5', state.hasProgram && !state.running),
        { type: 'separator' },
        item('Clear All Breakpoints', 'run.clearBreakpoints', undefined, state.hasProgram),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Editor', 'view.editor', 'CmdOrCtrl+1'),
        item('Simulator', 'view.simulator', 'CmdOrCtrl+2'),
        item('Toggle Console', 'view.console', 'CmdOrCtrl+`'),
        item('Toggle Sidebar', 'view.sidebar' as MenuAction, 'CmdOrCtrl+B'),
        item('Command Palette…', 'view.palette', 'CmdOrCtrl+K'),
        { type: 'separator' },
        {
          label: 'Theme',
          submenu: [
            item('Light', 'view.theme.light'),
            item('Dark', 'view.theme.dark'),
            item('System', 'view.theme.system'),
          ],
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as MenuItemConstructorOptions]),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        item('Documentation', 'help.docs'),
        item('RISC-V Specification', 'help.spec'),
        {
          label: 'Report an Issue…',
          click: () => void shell.openExternal('https://github.com/andrescv/jupiter/issues/new'),
        },
        ...(isMac
          ? []
          : [
              { type: 'separator' } as MenuItemConstructorOptions,
              item('Check for Updates…', 'help.checkUpdates'),
              item('About Jupiter', 'help.about'),
            ]),
      ],
    },
  );
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

export function setMenuState(next: MenuState): void {
  const changed = (Object.keys(next) as (keyof MenuState)[]).some((k) => next[k] !== state[k]);
  state = next;
  if (changed) buildMenu();
}
