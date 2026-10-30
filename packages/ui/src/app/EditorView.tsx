import type { ActionDef } from './actions.ts';

export function EditorView(_props: { actions: Map<string, ActionDef> }) {
  return <div className="h-full p-2 text-muted-foreground text-xs">Editor</div>;
}
