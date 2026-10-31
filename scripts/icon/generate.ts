#!/usr/bin/env bun
/**
 * Generates the Jupiter icon as SVG: a low-poly planet with banded colors, lit from the
 * top-right, over a rounded dark tile. Deterministic (seeded), so re-running yields the
 * same art. Writes:
 *   logos/svg/icon.svg   tile + planet (app icon: Dock, taskbar, installers)
 *   logos/svg/logo.svg   planet only, transparent (in-app, README, favicon)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SIZE = 1024;
const C = SIZE / 2;

// ----- seeded RNG (mulberry32) -----
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ----- Bowyer-Watson Delaunay -----
type Pt = [number, number];
type Tri = [number, number, number];

function circumcircle(a: Pt, b: Pt, c: Pt) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const a2 = a[0] ** 2 + a[1] ** 2;
  const b2 = b[0] ** 2 + b[1] ** 2;
  const c2 = c[0] ** 2 + c[1] ** 2;
  const x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { x, y, r2: (a[0] - x) ** 2 + (a[1] - y) ** 2 };
}

function delaunay(points: Pt[]): Tri[] {
  const pts = points.slice();
  const n = pts.length;
  const M = 1e5;
  pts.push([-M, -M], [M, -M], [0, M]);
  let tris: Tri[] = [[n, n + 1, n + 2]];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const bad: Tri[] = [];
    const keep: Tri[] = [];
    for (const t of tris) {
      const cc = circumcircle(pts[t[0]]!, pts[t[1]]!, pts[t[2]]!);
      ((p[0] - cc.x) ** 2 + (p[1] - cc.y) ** 2 < cc.r2 ? bad : keep).push(t);
    }
    const edges = new Map<string, [number, number] | null>();
    for (const t of bad) {
      for (const [u, v] of [
        [t[0], t[1]],
        [t[1], t[2]],
        [t[2], t[0]],
      ] as [number, number][]) {
        const k = u < v ? `${u}-${v}` : `${v}-${u}`;
        edges.set(k, edges.has(k) ? null : [u, v]);
      }
    }
    for (const e of edges.values()) if (e) keep.push([e[0], e[1], i]);
    tris = keep;
  }
  return tris.filter((t) => t.every((v) => v < n));
}

// ----- geometry: points on a disc, denser toward the rim so the silhouette stays round -----
const rand = rng(20241031);
const R = 372; // planet radius
const CX = C + 8;
const CY = C + 4;
const points: Pt[] = [];
const RIM = 64;
for (let i = 0; i < RIM; i++) {
  const t = (i / RIM) * Math.PI * 2;
  // jitter radially: exactly cocircular points are degenerate for Delaunay; the disc clip hides the overshoot
  const r = R + 2 + rand() * 6;
  points.push([CX + r * Math.cos(t), CY + r * Math.sin(t)]);
}
const RING2 = 40;
for (let i = 0; i < RING2; i++) {
  const t = ((i + 0.5) / RING2) * Math.PI * 2;
  const r = R * (0.86 + rand() * 0.05);
  points.push([CX + r * Math.cos(t), CY + r * Math.sin(t)]);
}
// interior: poisson-ish rejection sampling
const inner: Pt[] = [];
const MIN_D = 78;
let tries = 0;
while (inner.length < 90 && tries < 20000) {
  tries++;
  const a = rand() * Math.PI * 2;
  const r = Math.sqrt(rand()) * R * 0.84;
  const p: Pt = [CX + r * Math.cos(a), CY + r * Math.sin(a)];
  if (inner.every((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 > MIN_D ** 2)) inner.push(p);
}
points.push(...inner);
const tris = delaunay(points);

// ----- colour: latitude bands + Lambert shading from a top-right light -----
type RGB = [number, number, number];
const BANDS: { at: number; c: RGB }[] = [
  { at: -1.0, c: [255, 170, 70] },
  { at: -0.6, c: [255, 122, 20] },
  { at: -0.35, c: [255, 196, 90] },
  { at: -0.1, c: [232, 88, 28] },
  { at: 0.15, c: [255, 160, 60] },
  { at: 0.4, c: [204, 66, 36] },
  { at: 0.7, c: [156, 40, 86] },
  { at: 1.0, c: [112, 28, 104] },
];
function band(lat: number): RGB {
  for (let i = 1; i < BANDS.length; i++) {
    const a = BANDS[i - 1]!;
    const b = BANDS[i]!;
    if (lat <= b.at) {
      const k = (lat - a.at) / (b.at - a.at);
      return [0, 1, 2].map((j) => a.c[j]! + (b.c[j]! - a.c[j]!) * k) as RGB;
    }
  }
  return BANDS[BANDS.length - 1]!.c;
}
const LIGHT = norm([0.55, -0.6, 0.6]);
function norm(v: number[]) {
  const l = Math.hypot(...v);
  return v.map((x) => x / l) as [number, number, number];
}
function hex(c: RGB) {
  return `#${c
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

const facets: string[] = [];
for (const t of tris) {
  const p = t.map((i) => points[i]!);
  const cx = (p[0]![0] + p[1]![0] + p[2]![0]) / 3;
  const cy = (p[0]![1] + p[1]![1] + p[2]![1]) / 3;
  const nx = (cx - CX) / R;
  const ny = (cy - CY) / R;
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  // tilt the bands ~12° like Jupiter's visible axis
  const lat = ny * Math.cos(0.21) + nx * Math.sin(0.21);
  const base = band(lat + (rand() - 0.5) * 0.12);
  const lambert = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
  const shade = 0.5 + 0.6 * lambert + (rand() - 0.5) * 0.07;
  // slight cool tint in shadow
  const col: RGB = [base[0] * shade, base[1] * shade, base[2] * shade + (1 - lambert) * 14];
  facets.push(
    `<polygon points="${p.map((q) => `${q![0].toFixed(1)},${q![1].toFixed(1)}`).join(' ')}" fill="${hex(col)}"/>`,
  );
}

// ----- composition -----
const planet = `
  <defs>
    <clipPath id="disc"><circle cx="${CX}" cy="${CY}" r="${R}"/></clipPath>
    <radialGradient id="glow" cx="${CX}" cy="${CY}" r="${R * 1.55}" gradientUnits="userSpaceOnUse">
      <stop offset="0.55" stop-color="#ff7a1a" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sheen" cx="${CX - R * 0.45}" cy="${CY - R * 0.5}" r="${R * 1.2}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff" stop-opacity="0.1"/>
      <stop offset="0.6" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="moon" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f4f1ff"/>
      <stop offset="1" stop-color="#9b94c9"/>
    </linearGradient>
  </defs>
  <circle cx="${CX}" cy="${CY}" r="${R * 1.55}" fill="url(#glow)"/>
  <g clip-path="url(#disc)" shape-rendering="crispEdges">
    <circle cx="${CX}" cy="${CY}" r="${R}" fill="#8a2e5a"/>
    ${facets.join('\n    ')}
    <circle cx="${CX}" cy="${CY}" r="${R}" fill="url(#sheen)"/>
  </g>
  <!-- Galilean moons: one in front, two trailing -->
  <circle cx="${CX - R * 1.08}" cy="${CY + R * 0.78}" r="44" fill="url(#moon)"/>
  <circle cx="${CX + R * 1.02}" cy="${CY - R * 0.92}" r="30" fill="url(#moon)"/>
  <circle cx="${CX + R * 0.55}" cy="${CY + R * 1.18}" r="18" fill="url(#moon)"/>
`;

const tile = `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1b1f33"/>
      <stop offset="1" stop-color="#0a0c17"/>
    </linearGradient>
  </defs>
  <rect width="${SIZE}" height="${SIZE}" rx="${Math.round(SIZE * 0.2237)}" fill="url(#bg)"/>
`;

const stars = (() => {
  const r = rng(7);
  const out: string[] = [];
  for (let i = 0; i < 46; i++) {
    const x = r() * SIZE;
    const y = r() * SIZE;
    if ((x - CX) ** 2 + (y - CY) ** 2 < (R * 1.25) ** 2) continue;
    const s = 1.5 + r() * 2.5;
    out.push(
      `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${s.toFixed(1)}" fill="#fff" opacity="${(0.25 + r() * 0.5).toFixed(2)}"/>`,
    );
  }
  return out.join('\n  ');
})();

const svg = (title: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}"><title>${title}</title>${body}</svg>\n`;

const outDir = join(import.meta.dir, '../../logos/svg');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'icon.svg'), svg('Jupiter', tile + stars + planet));
writeFileSync(join(outDir, 'logo.svg'), svg('Jupiter', planet));
console.log(`wrote ${outDir}/icon.svg and logo.svg (${tris.length} facets)`);
