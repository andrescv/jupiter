import { describe, expect, test } from 'bun:test';
import pkg from '../package.json' with { type: 'json' };
import { builderConfig, stagedPackage } from './builder-config.ts';

describe('stagedPackage', () => {
  test('ships no runtime dependencies and pins electron exactly', () => {
    const staged = stagedPackage(pkg);
    expect('dependencies' in staged).toBe(false);
    expect(staged.devDependencies).toEqual({ electron: pkg.devDependencies.electron });
    expect(staged.main).toBe('out/main/index.js');
    expect(staged.version).toBe(pkg.version);
  });

  test('rejects a version range for electron', () => {
    expect(() => stagedPackage({ ...pkg, devDependencies: { electron: '^45.0.0' } })).toThrow(
      /exact electron version/,
    );
  });
});

describe('builderConfig', () => {
  test('packages only the bundle and never rebuilds native modules', () => {
    const c = builderConfig('45.2.0', false);
    expect(c.files).toEqual(['out/**', 'package.json']);
    expect(c.asar).toBe(true);
    expect(c.npmRebuild).toBe(false);
    expect(c.electronVersion).toBe('45.2.0');
    expect(c.mac.notarize).toBe(false);
    expect(builderConfig('45.2.0', true).mac.notarize).toBe(true);
  });

  test('is plain JSON', () => {
    const c = builderConfig('45.2.0', false);
    expect(JSON.parse(JSON.stringify(c))).toEqual(c);
  });
});
