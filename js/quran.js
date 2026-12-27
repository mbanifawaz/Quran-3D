// Quran data. The bundled copy in ./quran is an official quran.ws release, checked by SHA-256.
// When online, a newer official release is used for the pages if it passes the same checks.
import { request } from './net.js';
import { QvpEngine, wasmUrl } from '../vendor/quran-engine/index.js';

const CDN = 'https://cdn.quran.ws/';
const LOCAL = new URL('../quran/', import.meta.url).href;
export const PAGES = 604;

let engine, release, remote = null, indexPromise, tajweedPromise;
export let atlas;

const pad = n => String(n).padStart(3, '0');
async function sha256(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function bytesOf(url, hash, options) {
  const r = await request(url, options);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const b = new Uint8Array(await r.arrayBuffer());
  if (hash && globalThis.crypto?.subtle && await sha256(b) !== hash) throw new Error('digest mismatch: ' + url);
  return b;
}
const local = name => bytesOf(`${LOCAL}${name}?v=${release.version}`, release.files[name]);

let cdnPause = 0;   // after a failure, pages are drawn without this source for a minute
/** Fetch from the CDN once, keep the verified bytes in our own cache. */
async function cdnBytes(url, hash) {
  if (hash === null) throw new Error('no digest published: ' + url);
  const cache = await globalThis.caches?.open('quran3d-cdn').catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  if (Date.now() < cdnPause) throw new Error('page source not answering: ' + url);
  const b = await bytesOf(url, hash, { wait: 8000 }).catch(e => { cdnPause = Date.now() + 60000; throw e; });
  await cache?.put(url, new Response(b)).catch(() => {});
  return b;
}

export async function init() {
  const [wasm, rel] = await Promise.all([bytesOf(wasmUrl, null, { wait: 60000 }), request(LOCAL + 'release.json').then(r => r.json())]);
  release = rel;
  engine = await QvpEngine.init(wasm);
  atlas = engine.loadAtlas(await local('atlas.qva'));
}

const newer = (a, b) => {
  const [x, y] = [a, b].map(v => v.replace(/^v/, '').split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};
/** Look for a newer official release. Returns its version, or null when the bundled copy is current. */
export async function checkForUpdate() {
  const { version } = await request(CDN + 'qvp/latest.json', { cache: 'no-store', wait: 8000 }).then(r => r.json());
  if (!/^v\d+\.\d+\.\d+$/.test(version) || !newer(version, release.version)) return null;
  const base = `${CDN}qvp/${version}/`;
  const m = await request(base + 'manifest.json').then(r => r.json());
  if (m.release.format_version !== 1 || m.release.pages !== PAGES) return null;
  remote = { version, base, files: m.release.files };
  return version;
}
export const dataVersion = () => (remote ?? release).version;

/** Load one printed page. The caller frees it. Never returns a page that fails its checks. */
export async function loadPage(n, { letters = false } = {}) {
  const name = pad(n) + '.qvp';
  let from = remote, page = null;
  if (remote) {
    try { page = checked(await cdnBytes(remote.base + name, remote.files[name] ?? null), n); } catch (e) { console.warn('using the bundled page', n, e); from = null; }
  }
  page ??= checked(await local('pages/' + name), n);
  if (letters) {
    try {
      const base = from?.base ?? release.source;
      page.attachLetters(await cdnBytes(`${base}${pad(n)}.qvl`));
    } catch (e) { console.warn('no letter layer', n, e); }
  }
  return page;
}
function checked(bytes, n) {
  const page = engine.loadPage(bytes);
  const first = page.words[0], last = page.words.at(-1), want = atlas.pageRange(n);
  const ok = page.page === n && first.surah === want.first[0] && first.ayah === want.first[1] && last.surah === want.last[0] && last.ayah === want.last[1];
  if (!ok) { page.free(); throw new Error('page content check failed: ' + n); }
  return page;
}

/** The printed tajweed colours of Dar al-Maarifa. Needs the network the first time. */
export function tajweed() {
  return tajweedPromise ??= (async () => {
    const { version, manifest } = await request(CDN + 'tajweed/latest.json', { wait: 8000 }).then(r => r.json())
      .catch(() => ({ version: 'v0.3.0', manifest: CDN + 'tajweed/v0.3.0/manifest.json' }));
    if (!manifest.startsWith(CDN)) throw new Error('unexpected tajweed host');
    return engine.loadTajweed(await cdnBytes(`${CDN}tajweed/${version}/dar-al-maarifa.qtd`));
  })().catch(e => { tajweedPromise = null; throw e; });
}

/** Text index: {surahs, ayahs: [[surah, ayah, page, printed, search]]}, loaded on first use. */
export function index() {
  return indexPromise ??= local('index.json').then(b => {
    const d = JSON.parse(new TextDecoder().decode(b));
    d.byKey = new Map(d.ayahs.map(r => [`${r[0]}:${r[1]}`, r]));
    return d;
  }).catch(e => { indexPromise = null; throw e; });
}
const fromArabicDigits = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));

/** Find a page number, "4:101", a surah name, or words of the text. */
export async function search(query, limit = 60) {
  const q = fromArabicDigits(query.trim());
  if (!q) return [];
  const out = [];
  const ref = q.match(/^(\d+)\s*[:：\-/ ]\s*(\d+)$/);
  if (ref) {
    const page = atlas.pageOf(+ref[1], +ref[2]);
    if (page) out.push({ kind: 'ayah', surah: +ref[1], ayah: +ref[2], page });
    return out;
  }
  if (/^\d+$/.test(q)) {
    if (+q >= 1 && +q <= PAGES) out.push({ kind: 'page', page: +q });
    if (+q >= 1 && +q <= 114) out.push({ kind: 'surah', surah: +q, page: atlas.pageOfSurah(+q) });
    return out;
  }
  for (const s of atlas.searchSurahs(q).slice(0, 8)) out.push({ kind: 'surah', surah: s.number, page: s.page });
  const { ayahs } = await index();
  const strict = engine.normalize(q);
  if (strict.length < 2) return out;
  let hits = ayahs.filter(r => r[4].includes(strict));
  if (!hits.length) {
    const loose = engine.looseKey(q);
    if (loose.length > 1) hits = ayahs.filter(r => (r.loose ??= engine.looseKey(r[4])).includes(loose));
  }
  out.total = hits.length;
  for (const r of hits.slice(0, limit)) out.push({ kind: 'ayah', surah: r[0], ayah: r[1], page: r[2], text: r[3] });
  return out;
}

/** Put every bundled page in the offline cache (through the service worker). */
export async function downloadAll(onProgress, signal) {
  let done = 0, next = 1;
  const worker = async () => {
    while (next <= PAGES) {
      signal?.throwIfAborted();
      await local(`pages/${pad(next++)}.qvp`);
      onProgress(++done / PAGES);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

/** What is really saved on this device. */
export async function saved() {
  const keys = async name => await caches.has(name) ? (await (await caches.open(name)).keys()).map(r => r.url) : [];
  const [files, cdn] = await Promise.all([keys('quran3d-pages'), keys('quran3d-cdn')]);
  const here = files.filter(u => u.endsWith('?v=' + release.version));
  return {
    index: ['atlas.qva', 'index.json'].every(f => here.some(u => u.includes('/' + f))),
    pages: here.filter(u => /\/pages\/\d{3}\.qvp/.test(u)).length,
    tajweed: cdn.some(u => u.endsWith('.qtd')) ? cdn.filter(u => u.endsWith('.qvl')).length : 0,
  };
}

// ---------- tafsir and translations, from QuranEnc.com ----------
// Its lists, titles and versions are used as they come, because it may change them at any time.
// Its terms: no change to the text, name the publisher and QuranEnc, show the version, stay up to date.
const ENC = 'https://quranenc.com/api/v1/', TEXTS = 'quran3d-texts';
export const MUYASSAR = 'arabic_moyassar', MUYASSAR_PAGE = 'https://quranenc.com/ar/browse/arabic_moyassar';
const texts = () => globalThis.caches?.open(TEXTS).catch(() => null);
const suraUrl = (key, version, s) => `${ENC}translation/sura/${key}/${s}?v=${version ?? ''}`;

/** Every published translation, as QuranEnc describes it: [{key, language_iso_code, direction, version, title}]. */
const lists = {};
export function translations(lang) {
  return lists[lang] ??= (async () => {
    const url = `${ENC}translations/list?localization=${lang}`, cache = await texts();
    const read = async r => { const l = (await r.json()).translations.filter(x => x?.key && x.title); if (!l.length) throw new Error('no translations in the list'); return l; };
    try {
      const r = await request(url);
      if (!r.ok) throw new Error(r.status + ' ' + url);
      const copy = r.clone(), list = await read(r);
      await cache?.put(url, copy).catch(() => {});
      return list;
    } catch (e) {
      const old = await cache?.match(url);
      if (!old) throw e;
      return read(old);
    }
  })().catch(e => { delete lists[lang]; throw e; });
}
/**
 * One surah of a tafsir or translation: {rows: [[text, footnotes], ...] by ayah, version}. The text is kept as it was sent.
 * A saved copy of the current version is used first. When QuranEnc gives no version, the network is asked first.
 * If the network or its answer fails, any saved copy is used.
 */
export async function suraText(key, version, s) {
  const cache = await texts(), url = suraUrl(key, version, s), hit = version && await cache?.match(url);
  if (hit) return { rows: await hit.json(), version };
  try {
    const r = await request(url.split('?')[0]);
    if (!r.ok) throw new Error(r.status + ' ' + url);
    const { result } = await r.json();
    if (result.length !== atlas.surah(s).ayahCount || !result.every((x, i) => +x.sura === s && +x.aya === i + 1 && x.translation)) throw new Error('surah text check failed: ' + url);
    const rows = result.map(x => [x.translation, x.footnotes ?? '']);
    await cache?.put(url, new Response(JSON.stringify(rows))).catch(() => {});
    return { rows, version };
  } catch (e) {
    const old = (await cache?.keys() ?? []).find(k => k.url.startsWith(url.split('?')[0] + '?'));
    if (!old) throw e;
    return { rows: await (await cache.match(old)).json(), version: new URL(old.url).searchParams.get('v') };
  }
}
/** How many of the 114 surahs are saved: in this version, or in any when `version` is left out. */
export async function savedText(key, version) {
  if (!await globalThis.caches?.has(TEXTS)) return 0;
  const mine = (await (await texts()).keys()).map(r => r.url).filter(u => u.includes(`/${key}/`) && (version === undefined || u.endsWith('?v=' + (version ?? ''))));
  return new Set(mine.map(u => u.split('?')[0])).size;
}
export async function saveText(key, version, progress) {
  let next = 1, done = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next <= 114) { await suraText(key, version, next++); progress(++done / 114); } }));
  if (await savedText(key, version) !== 114) throw new Error('not every surah was saved');
  const cache = await texts();   // older versions of the same text are replaced
  for (const k of await cache.keys()) if (k.url.includes(`/${key}/`) && !k.url.endsWith('?v=' + (version ?? ''))) await cache.delete(k);
}
