import type { ActionDef } from './actions.ts';

export function Sidebar(_props: { actions: Map<string, ActionDef> }) {
  return <div className="h-full bg-sidebar p-2 text-muted-foreground text-xs">Explorer</div>;
}
