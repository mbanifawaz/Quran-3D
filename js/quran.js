// Quran data. The bundled copy in ./quran is an official quran.ws release, checked by SHA-256.
// When online, a newer official release is used for the pages if it passes the same checks.
import { online, request } from './net.js';
import { QvpEngine, wasmUrl } from '../vendor/quran-engine/index.js';

const CDN = 'https://cdn.quran.ws/';
const PAGE_CACHE = 'quran3d-pages', CDN_CACHE = 'quran3d-cdn';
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
/** On the very first visit the offline worker is not in charge yet, so what is read then is saved here. */
const alone = () => 'serviceWorker' in navigator && !navigator.serviceWorker.controller;
async function keep(url, bytes) {
  try { await (await caches.open(PAGE_CACHE)).put(url, new Response(bytes)); } catch { /* no room, or blocked */ }
}
/** A bundled file. A damaged copy in the offline cache is thrown away and fetched once more. */
async function local(name, signal) {
  const url = `${LOCAL}${name}?v=${release.version}`, hash = release.files[name];
  const first = alone();   // asked before: the worker can take charge while the file is on its way
  try { const b = await bytesOf(url, hash, { signal }); if (first) keep(url, b.slice()); return b; } catch (e) {
    const cache = signal?.aborted ? null : await globalThis.caches?.open(PAGE_CACHE).catch(() => null);
    if (!await cache?.delete(url)) throw e;
    return bytesOf(url, hash, { signal, cache: 'reload' });
  }
}

const has = async (name, url) => { try { return !!await (await caches.open(name)).match(url); } catch { return false; } };
let cdnPause = 0;   // after a failure, pages are drawn without this source for a minute
/** Fetch from the CDN once, keep the verified bytes in our own cache. */
async function cdnBytes(url, hash, signal) {
  if (!hash) throw new Error('no digest published: ' + url);
  const cache = await globalThis.caches?.open(CDN_CACHE).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) {
    const b = new Uint8Array(await hit.arrayBuffer());
    if (!globalThis.crypto?.subtle || await sha256(b) === hash) return b;
    await cache.delete(url);   // damaged
  }
  if (Date.now() < cdnPause) throw new Error('page source not answering: ' + url);
  const b = await bytesOf(url, hash, { wait: 8000, signal }).catch(e => { if (!signal?.aborted) cdnPause = Date.now() + 60000; throw e; });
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
  if (!/^v\d+\.\d+\.\d+$/.test(version)) return null;
  const base = `${CDN}qvp/${version}/`;
  prune(u => u.includes('/qvp/') && !u.startsWith(base) && !u.startsWith(release.source));
  if (!newer(version, release.version)) return null;
  const m = await request(base + 'manifest.json').then(r => r.json());
  if (m.release.format_version !== 1 || m.release.pages !== PAGES) return null;
  remote = { version, base, files: m.release.files };
  return version;
}
/** Forget saved files of releases that are no longer used. */
async function prune(old) {
  const cache = await globalThis.caches?.open(CDN_CACHE).catch(() => null);
  for (const k of await cache?.keys() ?? []) if (old(k.url)) await cache.delete(k);
}
export const dataVersion = () => (remote ?? release).version;

/** Load one printed page. The caller frees it. Never returns a page that fails its checks. */
export async function loadPage(n, { letters = false, signal } = {}) {
  const name = pad(n) + '.qvp';
  let from = remote, page = null;
  if (remote && !await has(CDN_CACHE, remote.base + name) && await has(PAGE_CACHE, `${LOCAL}pages/${name}?v=${release.version}`)) {
    cdnBytes(remote.base + name, remote.files[name]).catch(() => {});   // the saved page now, the newer one next time
    from = null;
  }
  if (from) {
    try { page = checked(await cdnBytes(remote.base + name, remote.files[name], signal), n); } catch (e) { signal?.throwIfAborted(); console.warn('using the bundled page', n, e); from = null; }
  }
  page ??= checked(await local('pages/' + name, signal), n);
  if (letters) {
    try {
      if (!page.attachLetters(await lettersOf(n, from, signal))) throw new Error('the engine refused it');
    } catch (e) {
      if (signal?.aborted) { page.free(); throw e; }
      console.warn('no letter layer', n, e);
    }
  }
  return page;
}
/** The letter layer of a page, which the tajweed colours need. */
const lettersOf = (n, from, signal) => cdnBytes(`${from?.base ?? release.source}${pad(n)}.qvl`, from ? from.files[`${pad(n)}.qvl`] : release.letters[n - 1], signal);
function checked(bytes, n) {
  const page = engine.loadPage(bytes);
  const first = page.words[0], last = page.words.at(-1), want = atlas.pageRange(n);
  const ok = page.page === n && first.surah === want.first[0] && first.ayah === want.first[1] && last.surah === want.last[0] && last.ayah === want.last[1];
  if (!ok) { page.free(); throw new Error('page content check failed: ' + n); }
  return page;
}

const TAJWEED = 'dar-al-maarifa.qtd';
/** The printed tajweed colours of Dar al-Maarifa. A saved copy is used at once, and a newer one is fetched for the next time. */
export function tajweed() {
  return tajweedPromise ??= (async () => {
    cdnPause = 0;   // the reader asked for it: try at once
    const cache = await globalThis.caches?.open(CDN_CACHE).catch(() => null), key = (await cache?.keys() ?? []).findLast(k => k.url.endsWith('/' + TAJWEED));
    if (key) {
      try {
        const scheme = engine.loadTajweed(new Uint8Array(await (await cache.match(key)).arrayBuffer()));
        if (online()) latestTajweed().catch(() => {});
        return scheme;
      } catch { await cache.delete(key); }
    }
    return engine.loadTajweed(await latestTajweed());
  })().catch(e => { tajweedPromise = null; throw e; });
}
async function latestTajweed() {
  const { version } = await request(CDN + 'tajweed/latest.json', { wait: 8000 }).then(r => r.json());
  if (!/^v\d+\.\d+\.\d+$/.test(version)) throw new Error('unexpected tajweed version');
  const base = `${CDN}tajweed/${version}/`, { files } = await request(base + 'manifest.json', { wait: 8000 }).then(r => r.json());
  const bytes = await cdnBytes(base + TAJWEED, files.find(f => f.name === TAJWEED)?.sha256);
  prune(u => u.endsWith('.qtd') && !u.startsWith(base));
  return bytes;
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

// Surah names are written in many ways: al-Baqarah, Yaseen, "سورة الكهف". These keys are only compared, never shown.
const nameKeys = s => {
  const latin = x => x.replace(/[^a-z]/g, '').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/ou/g, 'u').replace(/(.)\1+/g, '$1').replace(/h$/, '');
  const q = s.toLowerCase().trim().replace(/^(surat|surah|sura|soorah)\s+/, '');
  return [latin(q), latin(q.replace(/^a[a-z]{1,2}[-\s'’]+/, '')), latin(q.replace(/^al/, ''))].filter(k => k.length > 1);
};
// Arabic typed without hamza, with ه for ة, with or without ال: البقره, الاسراء, بقرة.
const arabicKey = s => s.replace(/[\u0610-\u061a\u0640\u064b-\u065f\u0670\s]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
const noAl = s => s.replace(/^ال(?=..)/, '');
function findSurahs(query) {
  const q = query.replace(/^سور[ةه]\s+/, ''), found = atlas.searchSurahs(q), keys = nameKeys(q), ar = noAl(arabicKey(q));
  const arabic = s => noAl(arabicKey(s.arabic));
  const near = atlas.surahs().filter(s => { const [name] = nameKeys(s.latin); return keys.some(k => name.startsWith(k)) || (ar.length > 1 && arabic(s).startsWith(ar)); });
  const exact = atlas.surahs().filter(s => keys.includes(nameKeys(s.latin)[0]) || arabic(s) === ar);
  return [...new Map([...exact, ...found, ...near].map(s => [s.number, s])).values()].slice(0, 8);
}

/** Find a page number, "4:101", a surah name, "البقرة 255", or words of the text. */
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
  const named = q.match(/^(.*?[^\d\s:：،,\-])[\s:：،,\-]*(?:\s(?:[آاأ]ي[ةه]|ayah?|verse)\s*)?(\d+)$/i), of = named && findSurahs(named[1])[0];
  if (of && +named[2] >= 1 && +named[2] <= of.ayahCount) {
    out.push({ kind: 'ayah', surah: of.number, ayah: +named[2], page: atlas.pageOf(of.number, +named[2]) });
    return out;
  }
  for (const s of findSurahs(q)) out.push({ kind: 'surah', surah: s.number, page: s.page });
  let ayahs;
  try { ({ ayahs } = await index()); } catch (e) { console.warn('no search index', e); out.failed = true; return out; }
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

/** Put every bundled page in the offline cache (the service worker reads it from there). */
export async function downloadAll(progress) {
  await each(PAGES, 6, savePage, progress);
}
async function savePage(n) {
  const cache = await caches.open(PAGE_CACHE), name = `pages/${pad(n)}.qvp`, url = `${LOCAL}${name}?v=${release.version}`;
  if (await cache.match(url)) return;
  const bytes = await local(name);
  if (!await cache.match(url)) await cache.put(url, new Response(bytes));   // no worker in charge yet, or it had no room
}
/** The pages of these surahs, so that a saved recitation can also be read offline. */
export async function savePagesOf(surahs) {
  const pages = new Set();
  for (const s of surahs) for (let n = atlas.pageOf(s, 1), end = s < 114 ? atlas.pageOf(s + 1, 1) : PAGES; n <= end; n++) pages.add(n);
  const list = [...pages];
  await each(list.length, 6, i => savePage(list[i - 1]), () => {});
}
/** The tajweed colours for the bundled pages, which are the ones used offline. */
export async function downloadTajweed(progress) {
  cdnPause = 0;
  await tajweed();
  await each(PAGES, 6, n => lettersOf(n), progress);
  if ((await saved()).tajweed !== PAGES) throw new Error('not every page was saved');
}
/** Run job(1..count), a few at a time. The first failure stops the rest, and nothing is reported after it. */
async function each(count, atOnce, job, progress) {
  let next = 1, done = 0, failed = false;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (!failed && next <= count) {
      try { await job(next++); } catch (e) { failed = true; throw e; }
      if (!failed) progress(++done / count);
    }
  }));
}

/** What is really saved on this device. */
export async function saved() {
  const keys = async name => await caches.has(name) ? (await (await caches.open(name)).keys()).map(r => r.url) : [];
  const [files, cdn] = await Promise.all([keys(PAGE_CACHE), keys(CDN_CACHE)]);
  const here = files.filter(u => u.endsWith('?v=' + release.version));
  return {
    index: ['atlas.qva', 'index.json'].every(f => here.some(u => u.includes('/' + f))),
    pages: here.filter(u => /\/pages\/\d{3}\.qvp/.test(u)).length,
    tajweed: cdn.some(u => u.endsWith('.qtd')) ? cdn.filter(u => u.startsWith(release.source) && u.endsWith('.qvl')).length : 0,
  };
}

// ---------- tafsir and translations, from QuranEnc.com ----------
// Its lists, titles and versions are used as they come, because it may change them at any time.
// Its terms: no change to the text, name the publisher and QuranEnc, show the version, stay up to date.
const ENC = 'https://quranenc.com/api/v1/', TEXTS = 'quran3d-texts';
export const MUYASSAR = 'arabic_moyassar', WORDS = 'arabic_seraj';
/** The Arabic books of QuranEnc, which its list of translations leaves out. Named as it names them. */
export const BOOKS = [
  { key: WORDS, words: true, short: { ar: 'معاني الكلمات', en: 'Word meanings' }, title: { ar: 'معاني الكلمات، من كتاب السراج في بيان غريب القرآن', en: 'Word meanings, from the book As-Siraj fi Bayan Gharib al-Quran (Arabic)' } },
  { key: MUYASSAR, short: { ar: 'الميسر', en: 'Al-Muyassar' }, title: { ar: 'التفسير الميسر', en: 'Tafsir al-Muyassar (Arabic)' } },
  { key: 'arabic_mokhtasar', short: { ar: 'المختصر', en: 'Al-Mukhtasar' }, title: { ar: 'المختصر في تفسير القرآن الكريم', en: 'Al-Mukhtasar fi Tafsir al-Quran al-Karim (Arabic)' } },
  { key: 'arabic_yaseer', short: { ar: 'بيان المعاني', en: 'Bayan al-Maani' }, title: { ar: 'بيان معاني القرآن الكريم', en: 'Bayan Maani al-Quran al-Karim (Arabic)' } },
  { key: 'arabic_nafahat', short: { ar: 'النفحات المكية', en: 'An-Nafahat al-Makkiyyah' }, title: { ar: 'النفحات المكية - محمد بن صالح الشاوي', en: 'An-Nafahat al-Makkiyyah, Muhammad ibn Salih ash-Shawi (Arabic)' } },
];
export const bookPage = key => 'https://quranenc.com/ar/browse/' + key;
const texts = () => globalThis.caches?.open(TEXTS).catch(() => null);
const suraUrl = (key, version, s) => `${ENC}translation/sura/${key}/${s}?v=${version ?? ''}`;

/**
 * Every published translation, as QuranEnc describes it: [{key, language_iso_code, direction, version, title}].
 * A saved list is used at once and renewed in the background.
 */
const lists = {};
export function translations(lang) {
  return lists[lang] ??= (async () => {
    const url = `${ENC}translations/list?localization=${lang}`, cache = await texts();
    const read = async r => { const l = (await r.json()).translations.filter(x => x?.key && x.title); if (!l.length) throw new Error('no translations in the list'); return l; };
    const latest = async () => {
      const r = await request(url);
      if (!r.ok) throw new Error(r.status + ' ' + url);
      const copy = r.clone(), list = await read(r);
      await cache?.put(url, copy).catch(() => {});
      return list;
    };
    const old = await cache?.match(url).then(r => r && read(r)).catch(() => null);
    if (!old) return latest();
    if (online()) latest().then(l => { lists[lang] = Promise.resolve(l); }).catch(() => {});
    return old;
  })().catch(e => { delete lists[lang]; throw e; });
}
/** The current version number of one text, as QuranEnc publishes it. Null when it cannot be known. */
const versions = {};
export function versionOf(key) {
  return versions[key] ??= (async () => {
    const url = `${ENC}translations/updates?key=${key}`, cache = await texts(), old = await cache?.match(url);
    const read = async r => { const { version } = await r.json(); if (!/^\d+(\.\d+)*$/.test(version)) throw new Error('no version for ' + key); return String(version); };
    try {
      const r = await request(url, { wait: old ? 4000 : 8000 }), copy = r.clone(), version = await read(r);
      await cache?.put(url, copy).catch(() => {});
      return version;
    } catch { delete versions[key]; return old ? read(old).catch(() => null) : null; }
  })();
}
/**
 * One surah of a tafsir or translation: {rows: [[text, footnotes], ...] by ayah, version}. The text is kept as it was sent.
 * A saved copy of the current version is used first. When QuranEnc gives no version, the network is asked first.
 * If the network or its answer fails, any saved copy is used.
 */
export async function suraText(key, version, s) {
  const cache = await texts(), url = suraUrl(key, version, s), hit = version && await cache?.match(url);
  if (hit) return { rows: await hit.json(), version };
  const old = (await cache?.keys() ?? []).find(k => k.url.startsWith(url.split('?')[0] + '?'));
  try {
    const r = await request(url.split('?')[0], { wait: old ? 4000 : 20000 });
    if (!r.ok) throw new Error(r.status + ' ' + url);
    const { result } = await r.json();
    if (result.length !== atlas.surah(s).ayahCount || !result.every((x, i) => +x.sura === s && +x.aya === i + 1 && typeof x.translation === 'string')) throw new Error('surah text check failed: ' + url);
    const rows = result.map(x => [x.translation, x.footnotes ?? '']);
    await cache?.put(url, new Response(JSON.stringify(rows))).catch(() => {});
    return { rows, version };
  } catch (e) {
    if (!old) throw e;
    return { rows: await (await cache.match(old)).json(), version: new URL(old.url).searchParams.get('v') };
  }
}
/** For reading: a saved copy at once, renewed in the background when QuranEnc has another version. */
export async function readText(key, s) {
  const cache = await texts(), start = suraUrl(key, '', s), old = (await cache?.keys() ?? []).findLast(k => k.url.startsWith(start));
  if (!old) return suraText(key, await versionOf(key), s);
  const rows = await (await cache.match(old)).json(), version = new URL(old.url).searchParams.get('v') || null;
  if (online()) versionOf(key).then(async now => { if (now && now !== version && (await suraText(key, now, s)).version === now) await cache.delete(old); }).catch(() => {});
  return { rows, version };
}
/** How many of the 114 surahs are saved: in this version, or in any when `version` is left out. */
export async function savedText(key, version) {
  if (!await globalThis.caches?.has(TEXTS)) return 0;
  const mine = (await (await texts()).keys()).map(r => r.url).filter(u => u.includes(`/${key}/`) && (version === undefined || u.endsWith('?v=' + (version ?? ''))));
  return new Set(mine.map(u => u.split('?')[0])).size;
}
/** The texts that are saved whole: Set of keys. */
export async function savedTexts() {
  const count = {};
  if (await globalThis.caches?.has(TEXTS).catch(() => false)) for (const u of new Set((await (await texts()).keys()).map(r => r.url.split('?')[0]))) { const k = u.match(/\/sura\/([^/]+)\/\d+$/)?.[1]; if (k) count[k] = (count[k] ?? 0) + 1; }
  return new Set(Object.keys(count).filter(k => count[k] === 114));
}
export async function removeText(key) {
  const cache = await texts();
  for (const k of await cache.keys()) if (k.url.includes(`/sura/${key}/`)) await cache.delete(k);
}
export async function saveText(key, version, progress) {
  await each(114, 4, s => suraText(key, version, s), progress);
  if (await savedText(key, version) !== 114) throw new Error('not every surah was saved');
  const cache = await texts();   // older versions of the same text are replaced
  for (const k of await cache.keys()) if (k.url.includes(`/${key}/`) && !k.url.endsWith('?v=' + (version ?? ''))) await cache.delete(k);
}
