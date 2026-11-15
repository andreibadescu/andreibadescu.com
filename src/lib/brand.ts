/**
 * Build-time renderer for the link-preview image and the icons (Node only: imported by the endpoints in
 * src/pages, never by a browser script). Set in the site's own fonts and read from the profile, so the
 * LinkedIn preview always matches the page.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import opentype from 'opentype.js';
import wawoff2 from 'wawoff2';
import { profile } from '@/data/profile';

const root = process.cwd();
const C = { bg: '#07070a', line: 'rgba(255,255,255,0.09)', ink: '#ededf0', dim: '#a6a6b0', faint: '#8b8b96', gold: '#f3c969', glow: '#6d8dff' };
const FONTS = [
  '@fontsource/geist/files/geist-latin-400-normal.woff2',
  '@fontsource/geist/files/geist-latin-600-normal.woff2',
  '@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2',
];

// resvg reads TTF files, not woff2, and its fontBuffers option ignores weights and fitTo:
// decompress the fonts into a temp folder once per build and pass file paths.
let fontsPromise: Promise<{ files: string[]; regular: opentype.Font; semibold: opentype.Font }> | undefined;
const fonts = () =>
  (fontsPromise ??= (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brand-fonts-'));
    process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
    const files: string[] = [];
    const buffers: Buffer[] = [];
    // One at a time: wawoff2 reuses its wasm memory between calls.
    for (const f of FONTS) {
      const ttf = Buffer.from(await wawoff2.decompress(readFileSync(join(root, 'node_modules', f))));
      const file = join(dir, `${files.length}.ttf`);
      writeFileSync(file, ttf);
      files.push(file);
      buffers.push(ttf);
    }
    const parse = (b: Buffer) => opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    return { files, regular: parse(buffers[0]!), semibold: parse(buffers[1]!) };
  })());

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const renderPng = async (svg: string, width: number) =>
  new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { fontFiles: (await fonts()).files, loadSystemFonts: false, defaultFontFamily: 'Geist' },
  })
    .render()
    .asPng();

/** The nav mark: "AB" in Geist SemiBold, as paths, with the gold dot. Looks the same everywhere without fonts. */
export const faviconSvg = async ({ rounded = true } = {}) => {
  const { semibold } = await fonts();
  const size = 29;
  const box = semibold.getPath('AB', 0, 0, size).getBoundingBox();
  const x = (60 - (box.x2 - box.x1)) / 2 - box.x1;
  const y = (64 - (box.y2 - box.y1)) / 2 - box.y1;
  const d = semibold.getPath('AB', x, y, size).toPathData(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${rounded ? 16 : 0}" fill="${C.bg}"/><path d="${d}" fill="${C.ink}"/><circle cx="${(x + box.x2 - box.x1 + box.x1 + 4.5).toFixed(1)}" cy="${(y + box.y2 - 2.6).toFixed(1)}" r="2.6" fill="${C.gold}"/></svg>`;
};

/** A 32 px PNG wrapped in an ICO container. */
export const faviconIco = async () => {
  const png = await renderPng(await faviconSvg(), 32);
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(32, 6); // width
  header.writeUInt8(32, 7); // height
  header.writeUInt8(0, 8); // palette
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18); // offset
  return Buffer.concat([header, png]);
};

const star = (cx: number, cy: number, r: number, fill: string) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
  });
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${fill}" stroke-width="${(r * 0.18).toFixed(1)}" stroke-linejoin="round"/>`;
};

/** The 1200 × 630 Open Graph image: the hero, condensed. */
export const ogSvg = async () => {
  const { regular, semibold } = await fonts();
  const photo = readFileSync(join(root, 'src/assets/andrei.jpg')).toString('base64');
  const pill = `${profile.award.name} · ${profile.award.claim}`;
  const cx = 985;
  const cy = 300;
  const chips: [string, string, number, number][] = [
    ['Kubernetes', '#4f86ff', cx - 150, cy - 105],
    ['Terraform', '#a47be8', cx + 40, cy - 190],
    ['Argo CD', '#ef7b4d', cx + 95, cy + 92],
    ['Azure', '#3aa0ff', cx - 165, cy + 140],
  ];
  const stars = [
    [120, 60], [470, 40], [700, 120], [1130, 70], [560, 560], [860, 590], [40, 300], [1160, 520], [640, 330],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="blue" cx="0.15" cy="0.05" r="0.6"><stop offset="0" stop-color="${C.glow}" stop-opacity="0.32"/><stop offset="1" stop-color="${C.glow}" stop-opacity="0"/></radialGradient>
    <radialGradient id="warm" cx="0.82" cy="0.45" r="0.42"><stop offset="0" stop-color="${C.gold}" stop-opacity="0.16"/><stop offset="1" stop-color="${C.gold}" stop-opacity="0"/></radialGradient>
    <linearGradient id="gold" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff1c7"/><stop offset="0.4" stop-color="#f3c969"/><stop offset="1" stop-color="#d9a441"/></linearGradient>
    <linearGradient id="sheen" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9c9d1"/></linearGradient>
    <radialGradient id="medal" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#fff6d8"/><stop offset="0.4" stop-color="#f3c969"/><stop offset="1" stop-color="#b9842c"/></radialGradient>
    <radialGradient id="halo" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${C.gold}" stop-opacity="0.5"/><stop offset="1" stop-color="${C.gold}" stop-opacity="0"/></radialGradient>
    <clipPath id="avatar"><circle cx="112" cy="530" r="32"/></clipPath>
  </defs>
  <rect width="1200" height="630" fill="${C.bg}"/>
  <rect width="1200" height="630" fill="url(#blue)"/>
  <rect width="1200" height="630" fill="url(#warm)"/>
  ${stars.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.2" fill="#fff" fill-opacity="0.45"/>`).join('')}

  <g fill="none" stroke="${C.line}" stroke-width="1.5">
    <circle cx="${cx}" cy="${cy}" r="125"/>
    <circle cx="${cx}" cy="${cy}" r="200" stroke-dasharray="5 7"/>
    <circle cx="${cx}" cy="${cy}" r="275"/>
  </g>
  <circle cx="${cx}" cy="${cy}" r="120" fill="url(#halo)"/>
  <circle cx="${cx}" cy="${cy}" r="56" fill="url(#medal)" stroke="#ffe9ad" stroke-opacity="0.6" stroke-width="2"/>
  ${star(cx, cy + 2, 24, '#3a2a06')}
  <circle cx="${cx + 125}" cy="${cy}" r="4" fill="${C.gold}"/>
  <circle cx="${cx - 141}" cy="${cy + 141}" r="3.5" fill="#fff"/>
  ${chips
    .map(([name, color, x, y]) => {
      const w = 46 + semibold.getAdvanceWidth(name, 17);
      return `<g><rect x="${x}" y="${y}" width="${w.toFixed(0)}" height="38" rx="19" fill="#101016" stroke="rgba(255,255,255,0.12)"/><circle cx="${x + 19}" cy="${y + 19}" r="5" fill="${color}"/><text x="${x + 32}" y="${y + 25}" font-family="Geist" font-weight="600" font-size="17" fill="${C.ink}">${esc(name)}</text></g>`;
    })
    .join('')}

  <rect x="80" y="70" width="${(70 + regular.getAdvanceWidth(pill, 19)).toFixed(0)}" height="44" rx="22" fill="${C.gold}" fill-opacity="0.08" stroke="${C.gold}" stroke-opacity="0.4"/>
  <circle cx="103" cy="92" r="14" fill="${C.gold}"/>
  ${star(103, 93, 8, C.bg)}
  <text x="128" y="99" font-family="Geist" font-weight="400" font-size="19" fill="${C.gold}">${esc(pill)}</text>

  <text font-family="Geist" font-weight="600" font-size="70" letter-spacing="-3" fill="url(#sheen)">
    <tspan x="76" y="208">Reliable platforms</tspan>
    <tspan x="76" y="284">for systems that</tspan>
  </text>
  <text x="74" y="372" font-family="Instrument Serif" font-style="italic" font-size="92" fill="url(#gold)">can’t go down.</text>

  <circle cx="112" cy="530" r="35" fill="none" stroke="${C.gold}" stroke-opacity="0.6" stroke-width="2"/>
  <image x="80" y="498" width="64" height="64" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo}"/>
  <text x="164" y="524" font-family="Geist" font-weight="600" font-size="26" fill="${C.ink}">${esc(profile.name)}</text>
  <text x="164" y="556" font-family="Geist" font-weight="400" font-size="19" fill="${C.faint}">${esc(profile.role)} · andreibadescu.com</text>
</svg>`;
};
