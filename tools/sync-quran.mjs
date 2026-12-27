// Takes one official quran.ws release into ./quran, unchanged and SHA-256 verified.
//   node tools/sync-quran.mjs            newest release
//   node tools/sync-quran.mjs v0.9.0     a given release
// Nothing in ./quran is edited by hand. index.json is derived mechanically from the release's own files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const CDN = 'https://cdn.quran.ws/qvp/';
const out = path.join(import.meta.dirname, '..', 'quran');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return Buffer.from(await r.arrayBuffer()); };
const must = (ok, msg) => { if (!ok) throw new Error('CHECK FAILED: ' + msg); };

const version = process.argv[2] || JSON.parse(await get(CDN + 'latest.json')).version;
const manifest = JSON.parse(await get(`${CDN}${version}/manifest.json`));
must(manifest.release.format_version === 1, 'page format this app understands');
const hashes = manifest.release.files;

console.log('Downloading', version, Math.round(manifest.bundle.bytes / 1e6) + ' MB');
const packed = await get(`${CDN}${version}/${manifest.bundle.name}`);
must(sha(packed) === manifest.bundle.sha256, 'bundle digest');
const tar = zlib.brotliDecompressSync(packed, { maxOutputLength: 400e6 });
must(sha(tar) === manifest.bundle.decoded.sha256, 'decoded bundle digest');

// Minimal ustar reader.
const files = new Map();
for (let at = 0; at + 512 <= tar.length;) {
  const str = (o, n) => tar.subarray(at + o, at + o + n).toString().replace(/\0.*$/s, '');
  const name = str(0, 100);
  if (!name) break;
  const size = parseInt(str(124, 12), 8) || 0, type = str(156, 1), prefix = str(345, 155);
  if (type === '0' || type === '') files.set((prefix ? prefix + '/' : '') + name, tar.subarray(at + 512, at + 512 + size));
  at += 512 + Math.ceil(size / 512) * 512;
}
const find = n => { for (const [k, v] of files) if (k === n || k.endsWith('/' + n)) return v; };
const take = n => { const b = find(n); must(b, n + ' is in the bundle'); must(sha(b) === hashes[n], n + ' digest'); return b; };

const pages = [...Array(604)].map((_, i) => String(i + 1).padStart(3, '0'));
const keep = new Map(pages.map(p => [`pages/${p}.qvp`, take(`${p}.qvp`)]));
keep.set('atlas.qva', take('atlas.qva'));
keep.set('surah-names.woff2', take('surah-names/surah-names.woff2'));
const names = JSON.parse(take('surah-names/map.json'));
const atlas = JSON.parse(take('atlas.json'));

// One row per ayah: [surah, ayah, page, printed text, search text]
const ayahs = new Map();
let words = 0;
for (const [i, p] of pages.entries()) {
  for (const [key, w] of Object.entries(JSON.parse(take(`${p}.words.json`)))) {
    const [s, a] = key.split(':').map(Number);
    const row = ayahs.get(`${s}:${a}`) ?? [s, a, i + 1, [], []];
    row[3].push(w.rasm_uthmani); row[4].push(w.search);
    ayahs.set(`${s}:${a}`, row); words++;
  }
}
const rows = [...ayahs.values()].map(r => [r[0], r[1], r[2], r[3].join(' '), r[4].join(' ')]);
must(rows.length === 6236, `6236 ayahs (got ${rows.length})`);
must(words === 77432, `77432 words (got ${words})`);
must(names.surahs.length === 114 && names.surahs.every(s => rows.filter(r => r[0] === s.surah).length === s.ayah_count), 'ayah count of every surah');
must(rows.every((r, i) => i === 0 || (r[0] === rows[i - 1][0] ? r[1] === rows[i - 1][1] + 1 : r[0] === rows[i - 1][0] + 1 && r[1] === 1)), 'ayahs in order');
must(atlas.pages.length === 604, '604 pages in the atlas');
must(pages.every(p => /^[0-9a-f]{64}$/.test(hashes[`${p}.qvl`])), 'digest of every letter layer');

keep.set('index.json', Buffer.from(JSON.stringify({ version, surahs: names.surahs, ayahs: rows })));
keep.set('release.json', Buffer.from(JSON.stringify({ version, source: `${CDN}${version}/`, taken: new Date().toISOString().slice(0, 10), files: Object.fromEntries([...keep].map(([k, v]) => [k, sha(v)])), letters: pages.map(p => hashes[`${p}.qvl`]) }, null, 1)));

fs.rmSync(out, { recursive: true, force: true });
for (const [k, v] of keep) { const f = path.join(out, k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, v); }
fs.writeFileSync(path.join(out, 'NOTICE.md'), `# Quran data

Mushaf page data ${version} by Quran.ws, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Source: ${CDN}${version}/ Modified: no
for the page files, the atlas and the surah name font. \`index.json\` (the text of each ayah, joined from the release's word files) and
\`release.json\` (digests) are built from the release by \`tools/sync-quran.mjs\`, with no wording changed.

The page artwork is the Madinah mushaf (Hafs, 1441 AH) of the King Fahd Glorious Qur'an Printing Complex, and the
text comes from the Complex too. Its terms (reproduced in \`vendor/quran-engine/LICENSE\`) allow free use, including in websites and
software, and prohibit printing mushafs in Saudi Arabia outside the Complex and importing them there for sale.
`);
console.log('OK', version, rows.length, 'ayahs', words, 'words', Math.round([...keep.values()].reduce((n, b) => n + b.length, 0) / 1e6) + ' MB');
