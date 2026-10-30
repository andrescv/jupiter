/** Web Worker entry: runs the simulator core off the UI thread. */
import { createWorkerMain } from '@jupitersim/worker';

createWorkerMain(
  self as unknown as {
    postMessage(m: unknown, t?: object[]): void;
    onmessage: ((e: { data: unknown }) => void) | null;
  },
);
