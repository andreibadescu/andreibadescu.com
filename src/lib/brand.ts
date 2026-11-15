/**
 * Build-time renderer for the link-preview image and the icons (Node only: imported by the endpoints in
 * src/pages, never by a browser script). Text is set in the site's own fonts and read from the profile,
 * so the LinkedIn preview always matches the page.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import opentype from 'opentype.js';
import wawoff2 from 'wawoff2';
import { profile } from '@/data/profile';

const root = process.cwd();
const C = { bg: '#0a0d12', surface: '#10151d', line: '#33405a', ink: '#e7ecf3', dim: '#b0bacb', faint: '#8592a6', accent: '#7aa7ff', gold: '#f2c14e' };

// resvg reads TTF files, not woff2, and its fontBuffers option ignores weights and fitTo:
// decompress the site fonts into a temp folder once per build and pass file paths.
let fontsPromise: Promise<{ files: string[]; semibold: opentype.Font; regular: opentype.Font }> | undefined;
const fonts = () =>
  (fontsPromise ??= (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brand-fonts-'));
    process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
    const files: string[] = [];
    const buffers: Buffer[] = [];
    // One at a time: wawoff2 reuses its wasm memory between calls.
    for (const f of ['inter-400', 'inter-600', 'jetbrains-mono-500']) {
      const ttf = Buffer.from(await wawoff2.decompress(readFileSync(join(root, 'public/fonts', `${f}.woff2`))));
      const file = join(dir, `${f}.ttf`);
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
    font: { fontFiles: (await fonts()).files, loadSystemFonts: false, defaultFontFamily: 'Inter' },
  })
    .render()
    .asPng();

/** "AB" in Inter SemiBold, as paths, so the icon looks the same everywhere without fonts. */
export const faviconSvg = async ({ rounded = true } = {}) => {
  const { semibold } = await fonts();
  const size = 30;
  const box = semibold.getPath('AB', 0, 0, size).getBoundingBox();
  const x = (64 - (box.x2 - box.x1)) / 2 - box.x1;
  const y = (64 - (box.y2 - box.y1)) / 2 - box.y1;
  const d = semibold.getPath('AB', x, y, size).toPathData(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${rounded ? 14 : 0}" fill="${C.gold}"/><path d="${d}" fill="${C.bg}"/></svg>`;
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

const star = (cx: number, cy: number, r: number) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
  });
  return `<polygon points="${pts.join(' ')}" fill="${C.gold}"/>`;
};

/** The 1200 × 630 Open Graph image. */
export const ogSvg = async () => {
  const { regular } = await fonts();
  const photo = readFileSync(join(root, 'src/assets/andrei.jpg')).toString('base64');
  const golden = profile.certifications.flatMap((g) => g.items).filter((c) => c.golden).length;
  const pill = `${profile.award.name} · ${profile.award.claim}`;
  const pillW = Math.ceil(regular.getAdvanceWidth(pill, 26)) + 92;
  const stats = [
    [profile.devices, 'IoT devices'],
    [`${golden}/${golden}`, 'CNCF + LF certifications'],
    [`${profile.years} years`, 'enterprise DevOps'],
  ];
  const grid = [
    ...Array.from({ length: 28 }, (_, i) => `<line x1="${i * 44}" y1="0" x2="${i * 44}" y2="630"/>`),
    ...Array.from({ length: 15 }, (_, i) => `<line x1="0" y1="${i * 44}" x2="1200" y2="${i * 44}"/>`),
  ].join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="glow" cx="0.1" cy="0" r="0.7"><stop offset="0" stop-color="${C.accent}" stop-opacity="0.22"/><stop offset="1" stop-color="${C.accent}" stop-opacity="0"/></radialGradient>
    <radialGradient id="fade" cx="0.5" cy="0" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <mask id="gridmask"><rect width="1200" height="630" fill="url(#fade)"/></mask>
    <clipPath id="avatar"><circle cx="1000" cy="215" r="115"/></clipPath>
  </defs>
  <rect width="1200" height="630" fill="${C.bg}"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <g stroke="#ffffff" stroke-opacity="0.045" stroke-width="1" mask="url(#gridmask)">${grid}</g>

  <text x="80" y="112" font-family="JetBrains Mono" font-size="24" fill="${C.accent}">andreibadescu.com</text>
  <text x="80" y="238" font-family="Inter" font-weight="600" font-size="86" letter-spacing="-2" fill="${C.ink}">${esc(profile.name)}</text>
  <text x="80" y="300" font-family="Inter" font-size="38" fill="${C.dim}">${esc(profile.role)}</text>

  <rect x="80" y="342" width="${pillW}" height="58" rx="29" fill="${C.gold}" fill-opacity="0.1" stroke="${C.gold}" stroke-opacity="0.45" stroke-width="2"/>
  ${star(118, 371, 13)}
  <text x="146" y="380" font-family="Inter" font-size="26" fill="${C.gold}">${esc(pill)}</text>

  <circle cx="1000" cy="215" r="119" fill="${C.line}"/>
  <image x="885" y="100" width="230" height="230" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo}"/>

  <line x1="80" y1="460" x2="1120" y2="460" stroke="${C.line}" stroke-width="1"/>
  ${stats
    .map(
      ([value, label], i) =>
        `<text x="${80 + i * 340}" y="528" font-family="Inter" font-weight="600" font-size="44" letter-spacing="-1" fill="${C.ink}">${esc(value!)}</text>
  <text x="${80 + i * 340}" y="566" font-family="Inter" font-size="22" fill="${C.faint}">${esc(label!)}</text>`,
    )
    .join('\n  ')}
</svg>`;
};
