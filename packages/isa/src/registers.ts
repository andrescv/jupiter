/** Register naming tables (numeric and ABI) for integer, floating-point and CSR registers. */

/** ABI names of the 32 integer registers, indexed by register number. */
export const X_ABI: readonly string[] = [
  'zero',
  'ra',
  'sp',
  'gp',
  'tp',
  't0',
  't1',
  't2',
  's0',
  's1',
  'a0',
  'a1',
  'a2',
  'a3',
  'a4',
  'a5',
  'a6',
  'a7',
  's2',
  's3',
  's4',
  's5',
  's6',
  's7',
  's8',
  's9',
  's10',
  's11',
  't3',
  't4',
  't5',
  't6',
];

/** ABI names of the 32 floating-point registers, indexed by register number. */
export const F_ABI: readonly string[] = [
  'ft0',
  'ft1',
  'ft2',
  'ft3',
  'ft4',
  'ft5',
  'ft6',
  'ft7',
  'fs0',
  'fs1',
  'fa0',
  'fa1',
  'fa2',
  'fa3',
  'fa4',
  'fa5',
  'fa6',
  'fa7',
  'fs2',
  'fs3',
  'fs4',
  'fs5',
  'fs6',
  'fs7',
  'fs8',
  'fs9',
  'fs10',
  'fs11',
  'ft8',
  'ft9',
  'ft10',
  'ft11',
];

const xByName = new Map<string, number>();
const fByName = new Map<string, number>();
for (let i = 0; i < 32; i++) {
  xByName.set(`x${i}`, i);
  xByName.set(X_ABI[i]!, i);
  fByName.set(`f${i}`, i);
  fByName.set(F_ABI[i]!, i);
}
xByName.set('fp', 8);

/** Integer register number for a name (`x8`, `s0`, `fp`), or -1. */
export function xRegister(name: string): number {
  return xByName.get(name.toLowerCase()) ?? -1;
}

/** Floating-point register number for a name (`f8`, `fs0`), or -1. */
export function fRegister(name: string): number {
  return fByName.get(name.toLowerCase()) ?? -1;
}

/** Name of integer register `i` (masked to 0..31): ABI name by default, else `x<i>`. */
export function xName(i: number, abi = true): string {
  return abi ? X_ABI[i & 31]! : `x${i & 31}`;
}

/** Name of floating-point register `i` (masked to 0..31): ABI name by default, else `f<i>`. */
export function fName(i: number, abi = true): string {
  return abi ? F_ABI[i & 31]! : `f${i & 31}`;
}

/** CSR numbers implemented by the simulator. */
export const CSR_FFLAGS = 0x001;
export const CSR_FRM = 0x002;
export const CSR_FCSR = 0x003;
export const CSR_CYCLE = 0xc00;
export const CSR_TIME = 0xc01;
export const CSR_INSTRET = 0xc02;
export const CSR_CYCLEH = 0xc80;
export const CSR_TIMEH = 0xc81;
export const CSR_INSTRETH = 0xc82;

/** CSR number by lowercase name. */
export const CSR_NAMES: ReadonlyMap<string, number> = new Map([
  ['fflags', CSR_FFLAGS],
  ['frm', CSR_FRM],
  ['fcsr', CSR_FCSR],
  ['cycle', CSR_CYCLE],
  ['time', CSR_TIME],
  ['instret', CSR_INSTRET],
  ['cycleh', CSR_CYCLEH],
  ['timeh', CSR_TIMEH],
  ['instreth', CSR_INSTRETH],
]);

const csrNameByNumber = new Map<number, string>();
for (const [name, num] of CSR_NAMES) csrNameByNumber.set(num, name);

/** CSR number for a name (case-insensitive), or -1. */
export function csrNumber(name: string): number {
  return CSR_NAMES.get(name.toLowerCase()) ?? -1;
}

/** Name of a CSR, or `0x` + 3 hex digits when it has no known name. */
export function csrName(num: number): string {
  return csrNameByNumber.get(num) ?? '0x' + num.toString(16).padStart(3, '0');
}

/** fflags bits. */
export const FF_NX = 1;
export const FF_UF = 2;
export const FF_OF = 4;
export const FF_DZ = 8;
export const FF_NV = 16;

/** Rounding modes. */
export const RM_RNE = 0;
export const RM_RTZ = 1;
export const RM_RDN = 2;
export const RM_RUP = 3;
export const RM_RMM = 4;
export const RM_DYN = 7;

/** Rounding mode names indexed by `rm` encoding; 5 and 6 are reserved. */
export const RM_NAMES: readonly string[] = ['rne', 'rtz', 'rdn', 'rup', 'rmm', '', '', 'dyn'];

/** Rounding mode encoding for a name (`rne`, `rtz`, ..., `dyn`), or -1. */
export function roundingModeNumber(name: string): number {
  const i = RM_NAMES.indexOf(name.toLowerCase());
  return i;
}
