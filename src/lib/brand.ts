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

/** Portrait on the left and the conversational introduction on the right, as on the home page. */
export const ogSvg = async () => {
  const { parsed } = await fonts();
  const photo = readFileSync(join(root, 'src/assets/andrei-portrait.jpg')).toString('base64');
  const size = 50;
  const spacing = -1.2;
  const x = 480;
  const width = (text: string) => parsed.sans.getAdvanceWidth(text, size) + spacing * [...text].length;
  const highlight = `${profile.devices} devices`;
  const lines = [`I’m ${profile.name.split(' ')[0]}, a Senior`, 'DevOps Engineer keeping', `${highlight} online,`, 'and Romania’s first'];
  const y = (i: number) => 196 + i * 66;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${C.paper}"/>
  <image x="0" y="0" width="420" height="630" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo}"/>
  <text x="${x}" y="110" font-family="IBM Plex Mono" font-size="16" fill="${C.muted}">// HELLO, NICE TO MEET YOU</text>
  <rect x="${x - 3}" y="${y(2) - 44}" width="${(width(highlight) + 8).toFixed(0)}" height="58" rx="4" fill="${C.soft}"/>
  <text font-family="Inter" font-size="${size}" letter-spacing="${spacing}" fill="${C.ink}">
    ${lines.map((l, i) => `<tspan x="${x}" y="${y(i)}">${esc(l)}</tspan>`).join('')}
    <tspan x="${x}" y="${y(4)}" fill="${C.accent}">${esc(profile.award.name)}.</tspan>
  </text>
  <line x1="${x}" x2="1130" y1="520" y2="520" stroke="${C.line}"/>
  <text x="${x}" y="566" font-family="Inter" font-weight="600" font-size="20" fill="${C.ink}">${esc(profile.name)}</text>
  <text x="1130" y="566" text-anchor="end" font-family="IBM Plex Mono" font-size="16" fill="${C.accent}">${esc(new URL(profile.url).hostname)}</text>
</svg>`;
};

/** Link preview for a devlog article: the title, wrapped to fit, with the author underneath. */
export const articleOgSvg = async ({ title, meta, background }: { title: string; meta: string; background?: string }) => {
  const { parsed } = await fonts();
  const photo = readFileSync(join(root, 'src/assets/andrei.jpg')).toString('base64');
  const bg = background ? readFileSync(join(root, background)).toString('base64') : undefined;
  const maxWidth = 1040;
  const wrap = (size: number) => {
    const lines: string[] = [];
    for (const word of title.split(' ')) {
      const line = lines.at(-1);
      if (line !== undefined && parsed.sansBold.getAdvanceWidth(`${line} ${word}`, size) <= maxWidth) lines[lines.length - 1] = `${line} ${word}`;
      else lines.push(word);
    }
    return lines;
  };
  let size = 72;
  let lines = wrap(size);
  while (lines.length > 3 && size > 48) lines = wrap((size -= 4));
  const lh = size * 1.18;
  const top = 290 - ((lines.length - 1) * lh) / 2;
  // With a cover: title on the left, the post's cover (its real screenshot, explainer or terminal) on the right.
  if (bg) {
    const narrow = (sz: number) => {
      const out: string[] = [];
      for (const word of title.split(' ')) {
        const line = out.at(-1);
        if (line !== undefined && parsed.sansBold.getAdvanceWidth(`${line} ${word}`, sz) <= 520) out[out.length - 1] = `${line} ${word}`;
        else out.push(word);
      }
      return out;
    };
    let sz = 58;
    let ls = narrow(sz);
    while (ls.length > 4 && sz > 34) ls = narrow((sz -= 4));
    const lh2 = sz * 1.16;
    // Centre the title block between the meta line (y≈104) and the divider (y=480), never touching the meta line.
    const top2 = Math.max(150 + sz * 0.8, 292 - ((ls.length - 1) * lh2) / 2 + sz * 0.35);
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <clipPath id="avatar"><circle cx="102" cy="547" r="30"/></clipPath>
    <clipPath id="cover"><rect x="640" y="150" width="500" height="281" rx="18"/></clipPath>
  </defs>
  <rect width="1200" height="630" fill="${C.paper}"/>
  <rect x="0" y="0" width="1200" height="8" fill="${C.accent}"/>
  <text x="72" y="104" font-family="IBM Plex Mono" font-size="20" fill="${C.accent}">// DEVLOG</text>
  <text x="200" y="104" font-family="IBM Plex Mono" font-size="20" fill="${C.muted}">${esc(meta.toUpperCase())}</text>
  <text font-family="Inter" font-weight="600" font-size="${sz}" letter-spacing="${(-sz * 0.025).toFixed(1)}" fill="${C.ink}">
    ${ls.map((l, i) => `<tspan x="72" y="${(top2 + i * lh2).toFixed(0)}">${esc(l)}</tspan>`).join('')}
  </text>
  <rect x="636" y="146" width="508" height="289" rx="21" fill="${C.line}"/>
  <image x="640" y="150" width="500" height="281" clip-path="url(#cover)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${bg}"/>
  <line x1="72" x2="1128" y1="480" y2="480" stroke="${C.line}"/>
  <image x="72" y="517" width="60" height="60" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo}"/>
  <text x="150" y="541" font-family="Inter" font-weight="600" font-size="22" fill="${C.ink}">${esc(profile.name)}</text>
  <text x="150" y="571" font-family="Inter" font-size="19" fill="${C.dim}">${esc(profile.role)} · ${esc(profile.award.name)}</text>
  <text x="1128" y="556" text-anchor="end" font-family="IBM Plex Mono" font-size="18" fill="${C.accent}">${esc(new URL(profile.url).hostname)}/devlog</text>
</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs><clipPath id="avatar"><circle cx="102" cy="547" r="30"/></clipPath></defs>
  <rect width="1200" height="630" fill="${C.paper}"/>
  <rect x="0" y="0" width="1200" height="8" fill="${C.accent}"/>
  <text x="72" y="104" font-family="IBM Plex Mono" font-size="20" fill="${C.accent}">// DEVLOG</text>
  <text x="200" y="104" font-family="IBM Plex Mono" font-size="20" fill="${C.muted}">${esc(meta.toUpperCase())}</text>
  <text font-family="Inter" font-weight="600" font-size="${size}" letter-spacing="${(-size * 0.025).toFixed(1)}" fill="${C.ink}">
    ${lines.map((l, i) => `<tspan x="72" y="${(top + i * lh).toFixed(0)}">${esc(l)}</tspan>`).join('')}
  </text>
  <line x1="72" x2="1128" y1="480" y2="480" stroke="${C.line}"/>
  <image x="72" y="517" width="60" height="60" clip-path="url(#avatar)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo}"/>
  <text x="150" y="541" font-family="Inter" font-weight="600" font-size="22" fill="${C.ink}">${esc(profile.name)}</text>
  <text x="150" y="571" font-family="Inter" font-size="19" fill="${C.dim}">${esc(profile.role)} · ${esc(profile.award.name)}</text>
  <text x="1128" y="556" text-anchor="end" font-family="IBM Plex Mono" font-size="18" fill="${C.accent}">${esc(new URL(profile.url).hostname)}/devlog</text>
</svg>`;
};
