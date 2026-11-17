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
const C = { paper: '#ffffff', ink: '#171d2b', dim: '#4b5567', muted: '#626c7d', accent: '#2854d8', soft: '#edf2ff', line: '#e2e6ed' };
const FONTS = {
  sans: '@fontsource/inter/files/inter-latin-400-normal.woff2',
  sansBold: '@fontsource/inter/files/inter-latin-600-normal.woff2',
  mono: '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
};
type FontKey = keyof typeof FONTS;

// resvg reads TTF files, not woff2, and its fontBuffers option ignores weights and fitTo:
// decompress the fonts into a temp folder once per build and pass file paths.
let fontsPromise: Promise<{ files: string[]; parsed: Record<FontKey, opentype.Font> }> | undefined;
const fonts = () =>
  (fontsPromise ??= (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brand-fonts-'));
    process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
    const files: string[] = [];
    const parsed = {} as Record<FontKey, opentype.Font>;
    // One at a time: wawoff2 reuses its wasm memory between calls.
    for (const [key, f] of Object.entries(FONTS) as [FontKey, string][]) {
      const ttf = Buffer.from(await wawoff2.decompress(readFileSync(join(root, 'node_modules', f))));
      const file = join(dir, `${key}.ttf`);
      writeFileSync(file, ttf);
      files.push(file);
      parsed[key] = opentype.parse(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength) as ArrayBuffer);
    }
    return { files, parsed };
  })());

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const renderPng = async (svg: string, width: number) =>
  new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { fontFiles: (await fonts()).files, loadSystemFonts: false, defaultFontFamily: 'Inter' },
  })
    .render()
    .asPng();

/** The monogram is rendered as paths so it stays sharp without loading a font. */
export const faviconSvg = async ({ rounded = true } = {}) => {
  const font = (await fonts()).parsed.mono;
  const size = 32;
  const box = font.getPath('AB', 0, 0, size).getBoundingBox();
  const x = (64 - (box.x2 - box.x1)) / 2 - box.x1;
  const y = (64 - (box.y2 - box.y1)) / 2 - box.y1;
  const d = font.getPath('AB', x, y, size).toPathData(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${rounded ? 6 : 0}" fill="${C.paper}"/><rect x="3" y="3" width="58" height="58" rx="${rounded ? 4 : 0}" fill="none" stroke="${C.accent}" stroke-width="2"/><path d="${d}" fill="${C.accent}"/></svg>`;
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

/** The conversational introduction and inline portrait mirror the home page. */
export const ogSvg = async () => {
  const { parsed } = await fonts();
  const photo = readFileSync(join(root, 'src/assets/andrei.jpg')).toString('base64');
  const size = 62;
  const spacing = -1.5;
  const width = (text: string) => parsed.sans.getAdvanceWidth(text, size) + spacing * [...text].length;
  const lead = `I’m ${profile.name.split(' ')[0]}`;
  const photoX = 70 + width(lead) + 12;
  const afterPhoto = photoX + 76;
  const highlight = `${profile.devices} devices`;
  const line2 = 'Engineer keeping ';
  const highlightX = 70 + width(line2);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs><clipPath id="avatar"><circle cx="${photoX + 30}" cy="183" r="30"/></clipPath></defs>
  <rect width="1200" height="630" fill="${C.paper}"/>
  <text x="70" y="97" font-family="IBM Plex Mono" font-size="17" fill="${C.muted}">// HELLO, NICE TO MEET YOU</text>
  <rect x="${highlightX - 3}" y="230" width="${width(highlight) + 8}" height="65" rx="4" fill="${C.soft}"/>
  <text font-family="Inter" font-size="${size}" letter-spacing="${spacing}" fill="${C.ink}">
    <tspan x="70" y="205">${esc(lead)}</tspan><tspan x="${afterPhoto}" y="205">a Senior DevOps</tspan>
    <tspan x="70" y="285">${esc(line2 + highlight)}</tspan>
    <tspan x="70" y="365">online, and Romania’s first</tspan>
    <tspan x="70" y="445" fill="${C.accent}">${esc(profile.award.name)}.</tspan>
  </text>
  <circle cx="${photoX + 30}" cy="183" r="34" fill="${C.soft}"/>
  <image x="${photoX}" y="153" width="60" height="60" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo}"/>
  <line x1="70" x2="1130" y1="520" y2="520" stroke="${C.line}"/>
  <text x="70" y="573" font-family="Inter" font-weight="600" font-size="21" fill="${C.ink}">${esc(profile.name)}</text>
  <text x="260" y="573" font-family="Inter" font-size="20" fill="${C.dim}">${esc(profile.role)} · ${esc(profile.location.city)}</text>
  <text x="1130" y="573" text-anchor="end" font-family="IBM Plex Mono" font-size="17" fill="${C.accent}">${esc(new URL(profile.url).hostname)}</text>
</svg>`;
};
