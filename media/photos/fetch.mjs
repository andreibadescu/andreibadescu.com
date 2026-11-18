// Finds openly licensed landscape photos on Wikimedia Commons for each theme in themes.json and builds
// contact sheets for choosing. Only CC BY, CC0 and public-domain images are kept: link previews are
// derivatives (cropped, darkened, with text), which share-alike licences would complicate.
// Usage: node media/photos/fetch.mjs [theme ...]   → /tmp/photos/candidates.json and /tmp/photos/sheet-N.png
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const UA = { 'User-Agent': 'andreibadescu.com devlog asset pipeline (https://andreibadescu.com)' };
const themes = JSON.parse(await readFile(new URL('./themes.json', import.meta.url), 'utf8'));
const only = process.argv.slice(2);
const dir = '/tmp/photos/cands';
await mkdir(dir, { recursive: true });
const previous = JSON.parse(await readFile('/tmp/photos/candidates.json', 'utf8').catch(() => '{}'));
const candidates = { ...previous };
const strip = (html = '') => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const allowed = (l = '') => /^(CC BY \d|CC0|Public domain|PD)/i.test(l) && !/SA/i.test(l);
for (const [theme, q] of Object.entries(themes)) {
  if (only.length && !only.includes(theme)) continue;
  const api = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=40&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1600`;
  const data = await (await fetch(api, { headers: UA })).json();
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index);
  const picks = pages
    .map((p) => ({ p, ii: p.imageinfo?.[0] }))
    .filter(({ ii }) => ii && ii.width >= 1600 && ii.width / ii.height > 1.3 && ii.width / ii.height < 2.1 && allowed(ii.extmetadata?.LicenseShortName?.value))
    .slice(0, 4);
  candidates[theme] = [];
  for (const [i, { p, ii }] of picks.entries()) {
    try {
      const buf = Buffer.from(await (await fetch(ii.thumburl, { headers: UA })).arrayBuffer());
      await sharp(buf).resize(320, 180, { fit: 'cover' }).jpeg({ quality: 80 }).toFile(`${dir}/${theme}-${i}.jpg`);
      const m = ii.extmetadata;
      candidates[theme].push({ i, url: ii.thumburl, title: strip(m.ObjectName?.value) || p.title.replace(/^File:/, ''), creator: strip(m.Artist?.value) || 'Unknown', license: m.LicenseShortName?.value, license_url: m.LicenseUrl?.value, landing: ii.descriptionurl, source: 'Wikimedia Commons', width: ii.width, height: ii.height });
    } catch (e) {
      console.log('skip', theme, i, e.message);
    }
  }
  console.log(theme, candidates[theme].length);
}
await writeFile('/tmp/photos/candidates.json', JSON.stringify(candidates, null, 1));
const names = Object.keys(candidates).filter((t) => candidates[t].length);
for (let s = 0; s * 8 < names.length; s++) {
  const rows = names.slice(s * 8, s * 8 + 8);
  const layers = [];
  rows.forEach((theme, r) => {
    layers.push({ input: Buffer.from(`<svg width="140" height="180"><text x="6" y="96" font-size="18" font-family="Helvetica" fill="#111">${theme}</text></svg>`), left: 0, top: r * 190 });
    for (const c of candidates[theme]) {
      layers.push({ input: `${dir}/${theme}-${c.i}.jpg`, left: 140 + c.i * 320, top: r * 190 });
      layers.push({ input: Buffer.from(`<svg width="40" height="30"><rect width="40" height="30" fill="#000" opacity="0.7"/><text x="13" y="22" font-size="20" font-family="Helvetica" fill="#fff">${c.i}</text></svg>`), left: 140 + c.i * 320, top: r * 190 });
    }
  });
  await sharp({ create: { width: 4 * 320 + 140, height: rows.length * 190, channels: 3, background: '#ffffff' } }).composite(layers).png().toFile(`/tmp/photos/sheet-${s}.png`);
}
console.log('sheets:', Math.ceil(names.length / 8));
