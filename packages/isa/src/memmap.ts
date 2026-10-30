/** Jupiter memory map (byte-compatible with Jupiter 3.1). */

/** Start of the text segment and reset PC. */
export const TEXT_START = 0x00010000;
/** Reset value of `gp`. Nothing is placed there in the `jupiter` layout. */
export const GLOBAL_POINTER = 0x10008000;
/** Reset value of `sp`. */
export const STACK_POINTER = 0xbffffff0;
/** Reserved ranges fault on any access. */
export const RESERVED_LOW_START = 0x00000000;
export const RESERVED_LOW_END = 0x0000ffff;
export const RESERVED_HIGH_START = 0xbffffff4;
export const RESERVED_HIGH_END = 0xffffffff;
/** `standard` layout: data segments start here. */
export const STANDARD_DATA_START = 0x10000000;

export type LayoutKind = 'jupiter' | 'standard';
