import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUi } from '../stores/ui.ts';
import { usePlatform } from './context.ts';

export function AboutDialog() {
  const open = useUi((s) => s.aboutOpen);
  const set = useUi((s) => s.set);
  const platform = usePlatform();
  return (
    <Dialog open={open} onOpenChange={(o) => set({ aboutOpen: o })}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Jupiter {platform.app.version}</DialogTitle>
          <DialogDescription>
            RISC-V assembler and runtime simulator for education. GPL-3.0.
          </DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
