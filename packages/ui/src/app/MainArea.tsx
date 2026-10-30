import { useUi } from '../stores/ui.ts';
import type { ActionDef } from './actions.ts';
import { EditorView } from './EditorView.tsx';
import { SimulatorView } from './SimulatorView.tsx';

/** Both views stay mounted so the editor keeps its state while the simulator is shown. */
export function MainArea({ actions }: { actions: Map<string, ActionDef> }) {
  const view = useUi((s) => s.view);
  return (
    <div className="relative h-full">
      <div className={view === 'editor' ? 'h-full' : 'hidden'}>
        <EditorView actions={actions} />
      </div>
      <div className={view === 'simulator' ? 'h-full' : 'hidden'}>
        <SimulatorView />
      </div>
    </div>
  );
}
