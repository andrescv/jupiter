import type { TrapKind } from '@jupitersim/isa';

export interface SimError {
  kind: TrapKind | 'ecall' | 'runtime';
  message: string;
  pc: number;
  addr?: number;
}

/** Why `run` returned. */
export const STOP_NONE = 0;
export const STOP_HALT = 1; // exit ecall
export const STOP_TRAP = 2; // SimError recorded
export const STOP_BREAKPOINT = 3;
export const STOP_NEED_INPUT = 4;
export const STOP_EBREAK = 5;
export const STOP_PAUSE = 6;
export const STOP_BUDGET = 7;
export const STOP_SLEEP = 8;

export type StopReason =
  | typeof STOP_NONE
  | typeof STOP_HALT
  | typeof STOP_TRAP
  | typeof STOP_BREAKPOINT
  | typeof STOP_NEED_INPUT
  | typeof STOP_EBREAK
  | typeof STOP_PAUSE
  | typeof STOP_BUDGET
  | typeof STOP_SLEEP;

export function stopReasonName(r: number): string {
  switch (r) {
    case STOP_HALT:
      return 'halt';
    case STOP_TRAP:
      return 'trap';
    case STOP_BREAKPOINT:
      return 'breakpoint';
    case STOP_NEED_INPUT:
      return 'need-input';
    case STOP_EBREAK:
      return 'ebreak';
    case STOP_PAUSE:
      return 'pause';
    case STOP_BUDGET:
      return 'budget';
    case STOP_SLEEP:
      return 'sleep';
    default:
      return 'none';
  }
}
