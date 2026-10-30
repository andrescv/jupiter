import { createContext, useContext } from 'react';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import type { Platform } from '../platform/types.ts';

export const PlatformContext = createContext<Platform | null>(null);
export const ClientContext = createContext<SimulatorClient | null>(null);

export function usePlatform(): Platform {
  const p = useContext(PlatformContext);
  if (p === null) throw new Error('PlatformContext missing');
  return p;
}

export function useClient(): SimulatorClient {
  const c = useContext(ClientContext);
  if (c === null) throw new Error('ClientContext missing');
  return c;
}
