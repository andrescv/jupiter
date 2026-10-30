import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command';
import { useUi } from '../stores/ui.ts';
import { type ActionDef, formatShortcut } from './actions.ts';
import { usePlatform } from './context.ts';

export function Palette({ actions }: { actions: ActionDef[] }) {
  const open = useUi((s) => s.paletteOpen);
  const set = useUi((s) => s.set);
  const isMac = usePlatform().app.platform === 'darwin';
  const groups = ['File', 'Edit', 'Run', 'View', 'Help'] as const;
  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => set({ paletteOpen: o })}
      title="Command Palette"
      description="Run a command"
    >
      <CommandInput placeholder="Type a command…" />
      <CommandList>
        <CommandEmpty>No matching command.</CommandEmpty>
        {groups.map((g) => (
          <CommandGroup key={g} heading={g}>
            {actions
              .filter((a) => a.group === g)
              .map((a) => (
                <CommandItem
                  key={a.id}
                  value={a.title}
                  disabled={a.enabled ? !a.enabled() : false}
                  onSelect={() => {
                    set({ paletteOpen: false });
                    void a.run();
                  }}
                >
                  {a.title}
                  {a.shortcut && (
                    <CommandShortcut>{formatShortcut(a.shortcut, isMac)}</CommandShortcut>
                  )}
                </CommandItem>
              ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
