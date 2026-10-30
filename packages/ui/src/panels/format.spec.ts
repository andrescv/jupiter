import { describe, expect, it } from 'vitest';
import {
  ascii4,
  bin32,
  formatByte,
  formatDouble,
  formatInt,
  formatRate,
  formatSingle,
  hex8,
  hex16,
  hex32,
  isBoxedSingle,
  parseFloatText,
  parseInt32,
  signed,
  unsigned,
} from './format.ts';

describe('format helpers', () => {
  it('formats hex', () => {
    expect(hex32(0x2a)).toBe('0x0000002a');
    expect(hex32(-1)).toBe('0xffffffff');
    expect(hex16(0x1234)).toBe('0x1234');
    expect(hex8(0xab)).toBe('0xab');
  });

  it('formats signed and unsigned', () => {
    expect(signed(-1)).toBe('-1');
    expect(unsigned(-1)).toBe('4294967295');
    expect(formatInt(-2, 'dec')).toBe('-2');
    expect(formatInt(-2, 'unsigned')).toBe('4294967294');
    expect(formatInt(0x10, 'hex')).toBe('0x00000010');
  });

  it('formats ascii with middle dots for non-printables', () => {
    expect(ascii4(0x41424344)).toBe('DCBA');
    expect(ascii4(0x00410a7f)).toBe('··A·');
    expect(formatByte(0x20, 'ascii')).toBe(' ');
    expect(formatByte(0xff, 'dec')).toBe('-1');
    expect(formatByte(0xff, 'unsigned')).toBe('255');
    expect(formatByte(0x0f, 'hex')).toBe('0x0f');
  });

  it('formats singles with up to nine significant digits', () => {
    expect(formatSingle(1)).toBe('1.0');
    expect(formatSingle(0.1)).toBe('0.1');
    expect(formatSingle(Math.fround(1.23456789))).toBe('1.2345679');
    expect(formatSingle(Number.NaN)).toBe('NaN');
    expect(formatSingle(-0)).toBe('-0.0');
    expect(formatSingle(Number.NEGATIVE_INFINITY)).toBe('-Infinity');
    expect(formatSingle(1e20)).toBe('1.0e+20');
  });

  it('formats doubles', () => {
    expect(formatDouble(2.5)).toBe('2.5');
    expect(formatDouble(3)).toBe('3.0');
    expect(formatDouble(1e-7)).toBe('1.0e-7');
  });

  it('detects NaN-boxed singles', () => {
    expect(isBoxedSingle(0xffffffff)).toBe(true);
    expect(isBoxedSingle(-1)).toBe(true);
    expect(isBoxedSingle(0)).toBe(false);
  });

  it('parses integers', () => {
    expect(parseInt32('0x10')).toBe(16);
    expect(parseInt32('-5')).toBe(-5);
    expect(parseInt32('0xffffffff')).toBe(-1);
    expect(parseInt32('0b101')).toBe(5);
    expect(parseInt32("'A'")).toBe(65);
    expect(parseInt32('abc')).toBeNull();
    expect(parseInt32('')).toBeNull();
  });

  it('parses floats', () => {
    expect(parseFloatText('1.5')).toBe(1.5);
    expect(parseFloatText('-2e3')).toBe(-2000);
    expect(parseFloatText('inf')).toBe(Number.POSITIVE_INFINITY);
    expect(parseFloatText('x')).toBeNull();
  });

  it('formats binary and rates', () => {
    expect(bin32(0b1011, 8)).toBe('0000 1011');
    expect(bin32(1).length).toBe(32 + 7);
    expect(formatRate(12_300_000)).toBe('12.3 M instr/s');
    expect(formatRate(1500)).toBe('1.5 k instr/s');
    expect(formatRate(12)).toBe('12 instr/s');
  });
});
