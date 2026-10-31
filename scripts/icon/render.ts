#!/usr/bin/env bun
/**
 * Rasterizes logos/svg/*.svg into every surface that needs a bitmap:
 *   apps/desktop/build/icon.png        1024px tile (electron-builder derives .icns/.ico from it)
 *   apps/desktop/build/icon.icns       macOS bundle (via iconutil when available)
 *   apps/desktop/build/icons/*.png     Linux size set
 *   apps/web/public/favicon.svg, favicon-32.png, apple-touch-icon.png
 *   packages/ui/src/assets/logo.svg    in-app logo (planet only)
 *   logos/png/{icon,logo}.png          1024px previews
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const root = join(import.meta.dir, '../..');
const svgDir = join(root, 'logos/svg');
const iconSvg = readFileSync(join(svgDir, 'icon.svg'), 'utf8');
const logoSvg = readFileSync(join(svgDir, 'logo.svg'), 'utf8');

function png(svg: string, size: number): Buffer {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  return Buffer.from(r.render().asPng());
}
function out(rel: string, data: Buffer | string) {
  const p = join(root, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, data);
  console.log(`wrote ${rel}`);
}

// Desktop
out('apps/desktop/build/icon.png', png(iconSvg, 1024));
for (const s of [16, 32, 48, 64, 128, 256, 512, 1024])
  out(`apps/desktop/build/icons/${s}x${s}.png`, png(iconSvg, s));

// macOS .icns through iconutil (macOS only; electron-builder falls back to icon.png elsewhere)
if (process.platform === 'darwin') {
  const set = join(root, 'apps/desktop/build/icon.iconset');
  rmSync(set, { recursive: true, force: true });
  mkdirSync(set);
  for (const s of [16, 32, 128, 256, 512]) {
    writeFileSync(join(set, `icon_${s}x${s}.png`), png(iconSvg, s));
    writeFileSync(join(set, `icon_${s}x${s}@2x.png`), png(iconSvg, s * 2));
  }
  const res = Bun.spawnSync([
    'iconutil',
    '-c',
    'icns',
    set,
    '-o',
    join(root, 'apps/desktop/build/icon.icns'),
  ]);
  if (res.exitCode === 0) console.log('wrote apps/desktop/build/icon.icns');
  else console.error(res.stderr.toString());
  rmSync(set, { recursive: true, force: true });
}

// Web
out('apps/web/public/favicon.svg', iconSvg);
out('apps/web/public/favicon-32.png', png(iconSvg, 32));
out('apps/web/public/apple-touch-icon.png', png(iconSvg, 180));

// In-app
out('packages/ui/src/assets/logo.svg', logoSvg);
if (existsSync(join(root, 'packages/ui/src/assets/logo.png')))
  rmSync(join(root, 'packages/ui/src/assets/logo.png'));

// Previews
out('logos/png/icon.png', png(iconSvg, 1024));
out('logos/png/logo.png', png(logoSvg, 1024));
