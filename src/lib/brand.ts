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
const C = { paper: '#f7f4ee', ink: '#1b1a17', dim: '#45423c', muted: '#6b675f', accent: '#1f5a43', soft: '#e2ede6', line: '#ddd8ce' };
const FONTS = {
  sans: '@fontsource/inter/files/inter-latin-400-normal.woff2',
  sansBold: '@fontsource/inter/files/inter-latin-600-normal.woff2',
  serif: '@fontsource/fraunces/files/fraunces-latin-500-normal.woff2',
  serifItalic: '@fontsource/fraunces/files/fraunces-latin-500-italic.woff2',
  serifBold: '@fontsource/fraunces/files/fraunces-latin-600-normal.woff2',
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

/** "AB" in Fraunces, as paths, on the forest green. Looks the same everywhere without fonts. */
export const faviconSvg = async ({ rounded = true } = {}) => {
  const font = (await fonts()).parsed.serifBold;
  const size = 32;
  const box = font.getPath('AB', 0, 0, size).getBoundingBox();
  const x = (64 - (box.x2 - box.x1)) / 2 - box.x1;
  const y = (64 - (box.y2 - box.y1)) / 2 - box.y1;
  const d = font.getPath('AB', x, y, size).toPathData(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${rounded ? 16 : 0}" fill="${C.accent}"/><path d="${d}" fill="${C.paper}"/></svg>`;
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

/** The 1200 × 630 Open Graph image: the hero sentence, with the photo inline as on the page. */
export const ogSvg = async () => {
  const { parsed } = await fonts();
  const photo = readFileSync(join(root, 'src/assets/andrei.jpg')).toString('base64');
  const size = 62;
  const ls = -1.2; // letter-spacing, applied by the renderer to every character
  const width = (text: string) => parsed.serif.getAdvanceWidth(text, size) + ls * [...text].length;
  const lead = 'I’m Andrei';
  const x0 = 80;
  const y1 = 228;
  const photoX = x0 + width(lead) + 14;
  const photoR = 29;
  const afterPhoto = photoX + photoR * 2 + 14;
  const highlight = `${profile.devices} devices`;
  const line2a = 'Engineer keeping ';
  const hlX = x0 + width(line2a);
  const hlW = width(highlight);
  const lh = 78;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs><clipPath id="avatar"><circle cx="${photoX + photoR}" cy="${y1 - 21}" r="${photoR}"/></clipPath></defs>
  <rect width="1200" height="630" fill="${C.paper}"/>
  <line x1="${x0}" x2="${x0 + 44}" y1="112" y2="112" stroke="${C.line}" stroke-width="2"/>
  <text x="${x0 + 60}" y="119" font-family="Inter" font-size="22" fill="${C.muted}">Hello, nice to meet you</text>

  <rect x="${(hlX - 3).toFixed(1)}" y="${y1 + lh - 20}" width="${(hlW + 6).toFixed(0)}" height="21" fill="${C.soft}"/>
  <text font-family="Fraunces" font-weight="500" font-size="${size}" letter-spacing="${ls}" fill="${C.ink}">
    <tspan x="${x0}" y="${y1}">${esc(lead)}</tspan><tspan x="${afterPhoto.toFixed(0)}" y="${y1}">a Senior DevOps</tspan>
    <tspan x="${x0}" y="${y1 + lh}">${esc(line2a)}${esc(highlight)}</tspan>
    <tspan x="${x0}" y="${y1 + lh * 2}">online, and Romania’s first</tspan>
  </text>
  <text x="${x0}" y="${y1 + lh * 3}" font-family="Fraunces" font-style="italic" font-weight="500" font-size="${size}" letter-spacing="${ls}" fill="${C.accent}">${esc(profile.award.name)}.</text>
  <circle cx="${photoX + photoR}" cy="${y1 - 21}" r="${photoR + 5}" fill="${C.soft}"/>
  <image x="${photoX}" y="${y1 - 21 - photoR}" width="${photoR * 2}" height="${photoR * 2}" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo}"/>

  <line x1="${x0}" x2="1120" y1="535" y2="535" stroke="${C.line}" stroke-width="1.5"/>
  <text x="${x0}" y="578" font-family="Inter" font-weight="600" font-size="22" fill="${C.ink}">${esc(profile.name)}</text>
  <text x="${x0 + parsed.sansBold.getAdvanceWidth(profile.name, 22) + 14}" y="578" font-family="Inter" font-size="22" fill="${C.muted}">${esc(profile.role)} · ${esc(profile.location.city)}</text>
  <text x="1120" y="578" text-anchor="end" font-family="Inter" font-size="22" fill="${C.accent}">andreibadescu.com</text>
</svg>`;
};
