/** Message protocol between the UI (or CLI tests) and the simulator worker. Types only. */
import type { AssembleOptions, Diagnostic, SourceFile } from '@jupitersim/asm';
import type { LinkOptions, Program } from '@jupitersim/link';
import type {
  CacheBlockView,
  CacheConfig,
  CacheStats,
  DecodedView,
  SimError,
  SimOptions,
  StepDelta,
} from '@jupitersim/sim';

export interface PageSnapshot {
  index: number;
  bytes: Uint8Array;
}

export interface Snapshot {
  step: number;
  pc: number;
  x: Int32Array;
  /** Raw f registers (lo, hi words). */
  fw: Uint32Array;
  fcsr: number;
  heap: number;
  /** Dirty pages since the last snapshot (all pages on `full`). */
  pages: PageSnapshot[];
  cache: { config: CacheConfig; stats: CacheStats; blocks: CacheBlockView[] } | null;
  stop: number;
  trap: SimError | null;
  exitCode: number;
  halted: boolean;
  canStepBack: boolean;
  breakpoints: number[];
  instret: number;
}

export type Request =
  | { id: number; type: 'assemble'; files: SourceFile[]; asm?: AssembleOptions; link?: LinkOptions }
  | { id: number; type: 'load'; options?: SimOptions }
  | { id: number; type: 'step' }
  | { id: number; type: 'stepBack' }
  | { id: number; type: 'reset' }
  | { id: number; type: 'run'; sliceSize?: number }
  | { id: number; type: 'pause' }
  | { id: number; type: 'input'; text: string }
  | { id: number; type: 'breakpoint'; op: 'add' | 'remove' | 'toggle' | 'clear'; pc?: number }
  | { id: number; type: 'snapshot'; full?: boolean }
  | { id: number; type: 'readMemory'; addr: number; length: number }
  | { id: number; type: 'writeWord'; addr: number; value: number }
  | {
      id: number;
      type: 'setRegister';
      index: number;
      value: number;
      fp?: boolean;
      lo?: number;
      hi?: number;
    }
  | { id: number; type: 'decode'; pc: number }
  | { id: number; type: 'delta' }
  | { id: number; type: 'cache'; config: Partial<CacheConfig> | null };

export interface AssembleResult {
  program: Program | null;
  diagnostics: Diagnostic[];
}

export type ResultOf<T extends Request['type']> = T extends 'assemble'
  ? AssembleResult
  : T extends
        | 'load'
        | 'step'
        | 'stepBack'
        | 'reset'
        | 'snapshot'
        | 'cache'
        | 'writeWord'
        | 'setRegister'
        | 'breakpoint'
    ? Snapshot
    : T extends 'readMemory'
      ? Uint8Array
      : T extends 'decode'
        ? DecodedView | null
        : T extends 'delta'
          ? StepDelta | null
          : T extends 'run' | 'pause' | 'input'
            ? undefined
            : never;

/** Request payload (without id) for each request type, used for typed `SimClient.request` calls. */
export type RequestMap = { [K in Request['type']]: Omit<Extract<Request, { type: K }>, 'id'> };

export type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { message: string; diagnostics?: Diagnostic[] } };

export type Event =
  | { type: 'stdout'; text: string }
  | { type: 'stderr'; text: string }
  | { type: 'needInput'; kind: 'line' | 'char' }
  | { type: 'stopped'; snapshot: Snapshot }
  | { type: 'progress'; instret: number; ips: number }
  | { type: 'warning'; message: string };

export type WorkerMessage =
  | { kind: 'response'; response: Response }
  | { kind: 'event'; event: Event };

/** Minimal transferable type so this package needs no DOM lib. */
export type TransferableLike = ArrayBuffer | object;

export interface PortLike {
  postMessage(msg: unknown, transfer?: TransferableLike[]): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}
