import type { DecodedView } from '@jupitersim/sim';
import { useEffect, useState } from 'react';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import { useSimTick } from './useSim.ts';

/**
 * Decode the instruction at `pc` through the worker. Re-decodes when the pc or the machine
 * state changes (self-modifying code), but not on every frame while the program is running.
 * The last result for the same pc is kept while a new decode is in flight.
 */
export function useDecoded(client: SimulatorClient, pc: number | null): DecodedView | null {
  const tick = useSimTick(client);
  const stateKey = client.status === 'running' ? -1 : tick;
  const [state, setState] = useState<{ pc: number; view: DecodedView | null } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: stateKey forces a re-decode
  useEffect(() => {
    if (pc === null || client.program === null) {
      setState(null);
      return;
    }
    let cancelled = false;
    void client
      .decode(pc)
      .then((view) => {
        if (!cancelled) setState({ pc, view });
      })
      .catch(() => {
        if (!cancelled) setState({ pc, view: null });
      });
    return () => {
      cancelled = true;
    };
  }, [client, pc, stateKey]);
  return state !== null && state.pc === pc ? state.view : null;
}
