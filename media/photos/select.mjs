// Downloads the chosen photos at full size, crops them to 16:9 and records their licence and credits.
// Reads /tmp/photos/candidates.json (from fetch.mjs) and src/data/photo-choices.json (post slug → "theme-index").
// Writes src/assets/devlog/photos/<theme-index>.jpg and src/data/photo-credits.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const candidates = JSON.parse(await readFile('/tmp/photos/candidates.json', 'utf8'));
const choices = JSON.parse(await readFile('src/data/photo-choices.json', 'utf8'));
const creditsFile = 'src/data/photo-credits.json';
const credits = JSON.parse(await readFile(creditsFile, 'utf8').catch(() => '{}'));
await mkdir('src/assets/devlog/photos', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const key of new Set(Object.values(choices))) {
  if (credits[key]) continue;
  const [, theme, i] = key.match(/^(.*)-(\d+)$/);
  const c = candidates[theme]?.find((x) => x.i === Number(i));
  if (!c) throw new Error(`no candidate ${key}`);
  let buf;
  for (let attempt = 0; attempt < 4 && !buf; attempt++) {
    const res = await fetch(c.url, { headers: { 'User-Agent': 'andreibadescu.com devlog asset pipeline' } });
    if (res.ok) buf = Buffer.from(await res.arrayBuffer());
    else await sleep(5000 * (attempt + 1));
  }
  await sharp(buf).rotate().resize(1600, 900, { fit: 'cover', position: 'attention' }).jpeg({ quality: 80, mozjpeg: true }).toFile(`src/assets/devlog/photos/${key}.jpg`);
  credits[key] = { title: c.title, creator: c.creator, creatorUrl: c.creator_url, license: c.license, licenseVersion: c.license_version, licenseUrl: c.license_url, source: c.landing, provider: c.source };
  console.log('saved', key, c.license, c.license_version);
}
await writeFile(creditsFile, JSON.stringify(credits, null, 2) + '\n');
