import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUi } from '../stores/ui.ts';

export function SettingsDialog() {
  const open = useUi((s) => s.settingsOpen);
  const set = useUi((s) => s.set);
  return (
    <Dialog open={open} onOpenChange={(o) => set({ settingsOpen: o })}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Simulator and editor preferences.</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
