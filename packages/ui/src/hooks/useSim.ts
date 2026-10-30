import { useSyncExternalStore } from 'react';
import type { SimulatorClient } from '../core/SimulatorClient.ts';

/** Re-render on every simulator tick; returns the tick so callers can use it as a memo key. */
export function useSimTick(client: SimulatorClient): number {
  return useSyncExternalStore(
    (cb) => client.subscribe(cb),
    () => client.tick,
    () => client.tick,
  );
}
