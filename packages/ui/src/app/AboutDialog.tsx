import logo from '@/assets/logo.svg';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import { useUi } from '../stores/ui.ts';
import { formatShortcut, SPEC_URL } from './actions.ts';
import { usePlatform } from './context.ts';

const REPO_URL = 'https://github.com/andrescv/jupiter';
const LICENSE_URL = 'https://github.com/andrescv/jupiter/blob/main/LICENSE';

const SHORTCUTS: { title: string; shortcut: string }[] = [
  { title: 'Assemble', shortcut: 'F6' },
  { title: 'Run', shortcut: 'F5' },
  { title: 'Step', shortcut: 'F10' },
  { title: 'Back-step', shortcut: 'Shift+F10' },
  { title: 'Stop', shortcut: 'Shift+F5' },
  { title: 'Reset', shortcut: 'Mod+Shift+F5' },
  { title: 'Editor', shortcut: 'Mod+1' },
  { title: 'Simulator', shortcut: 'Mod+2' },
  { title: 'Console', shortcut: 'Mod+`' },
  { title: 'Command palette', shortcut: 'Mod+K' },
];

export function AboutDialog() {
  const open = useUi((s) => s.aboutOpen);
  const set = useUi((s) => s.set);
  const platform = usePlatform();
  const isMac = platform.app.platform === 'darwin';
  const link = (url: string) => () => platform.app.openExternal(url);
  return (
    <Dialog open={open} onOpenChange={(o) => set({ aboutOpen: o })}>
      <DialogContent className="text-sm sm:max-w-md">
        <DialogHeader className="items-center text-center">
          <img src={logo} alt="" width={96} height={96} className="size-24" draggable={false} />
          <DialogTitle className="text-xl">Jupiter</DialogTitle>
          <DialogDescription>
            Version {platform.app.version}
            {platform.app.kind === 'web' ? ' (web)' : ''}
          </DialogDescription>
        </DialogHeader>
        <p className="text-center text-muted-foreground">
          An open source RISC-V assembler and runtime simulator built for teaching: RV32 with the I,
          M, A, F, D, C, Zicsr, Zifencei and Zb* extensions, step-by-step execution with
          back-stepping, a cache simulator and an instruction inspector.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" size="sm" onClick={link(REPO_URL)}>
            GitHub
          </Button>
          <Button variant="outline" size="sm" onClick={link(SPEC_URL)}>
            RISC-V specification
          </Button>
          <Button variant="outline" size="sm" onClick={link(LICENSE_URL)}>
            License (GPL-3.0)
          </Button>
        </div>
        <Separator />
        <div>
          <h4 className="mb-2 font-medium">Keyboard shortcuts</h4>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5">
            {SHORTCUTS.map((s) => (
              <li key={s.title} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{s.title}</span>
                <KbdGroup>
                  <Kbd>{formatShortcut(s.shortcut, isMac)}</Kbd>
                </KbdGroup>
              </li>
            ))}
          </ul>
        </div>
        <Separator />
        <p className="text-center text-muted-foreground text-xs">
          Built with {platform.app.kind === 'electron' ? 'Electron, ' : ''}React and CodeMirror.
          Copyright © Andrés Castellanos.
        </p>
      </DialogContent>
    </Dialog>
  );
}
