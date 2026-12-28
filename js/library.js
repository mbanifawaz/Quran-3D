// Tafsirs and books of word meanings from Quranpedia.net (الموسوعة القرآنية, by the makers of Quran.ws).
// One book is read ayah by ayah, or saved surah by surah, well inside the limit of 300 requests a minute. Afterwards only the
// surahs that Quranpedia has corrected are asked for again. The text is kept as it was sent.
import { online, request } from './net.js';
const API = 'https://api.quranpedia.net/', DUMPS = 'https://quranpedia.net/dumps/';
const STORE = 'quran3d-books', HERE = new URL('../saved-books/', import.meta.url).href;   // addresses in our own cache only
const WORDS = 5;   // Quranpedia's category "ألفاظ القرآن"
const PART = 50;   // the most ayahs in one answer with a tafsir
const shelf = () => globalThis.caches?.open(STORE).catch(() => null);

/** A saved answer is used at once and renewed in the background. */
async function json(url) {
  const cache = await shelf(), old = await cache?.match(url);
  const latest = async () => {
    const r = await request(url);
    if (!r.ok) throw new Error(r.status + ' ' + url);
    const copy = r.clone(), data = await r.json();
    await cache?.put(url, copy).catch(() => {});
    return data;
  };
  if (!old) return latest();
  if (online()) latest().catch(() => {});
  return old.json();
}

let listing;
/** Every book: [{key, id, title, author, lang, dir, words, bytes}]. `bytes` is about the size of the download, or 0 when it is not known. */
export function books() {
  return listing ??= (async () => {
    const [{ data }, words, sizes] = await Promise.all([json(API + 'v2/tafsirs'), json(`${API}v2/books?category=${WORDS}&has_text=1&per_page=100`).then(x => new Set(x.data.map(b => b.id))).catch(() => new Set()), json(DUMPS + 'manifest.json').then(x => new Map(x.files.map(f => [+f.name.match(/^tafsir-book-(\d+)\./)?.[1], f.bytes]))).catch(() => new Map())]);
    // QuranEnc's own books are read from QuranEnc.
    const list = data.filter(b => b.id && b.name_ar + b.name_en && b.source?.name !== 'QuranEnc.com').map(b => ({
      key: 'qp-' + b.id, id: b.id, lang: b.language, dir: b.direction, words: words.has(b.id), bytes: sizes.get(b.id) < 40e6 ? sizes.get(b.id) : 0,   // the few larger files repeat their pages many times
      title: { ar: b.name_ar || b.name_en, en: b.name_en || b.name_ar }, author: { ar: b.author_ar || b.author_en || '', en: b.author_en || b.author_ar || '' },
    }));
    if (!list.length) throw new Error('no books in the list');
    return list;
  })().catch(e => { listing = null; throw e; });
}
export const page = id => 'https://quranpedia.net/book/' + id;

// ---------- saved on this device ----------
const infoKey = id => `${HERE}${id}/info`, suraKey = (id, s, date) => `${HERE}${id}/${s}?date=${date}`;
const pack = text => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
const unpack = async r => JSON.parse(await new Response((await r.blob()).stream().pipeThrough(new DecompressionStream('gzip'))).text());
let index = null;
/** Map of id → {date, bytes}. The information is written last, so a book counts only when it is complete. */
export function saved() {
  return index ??= (async () => {
    const all = new Map();
    if (await globalThis.caches?.has(STORE).catch(() => false)) {
      const cache = await shelf();
      for (const k of await cache?.keys() ?? []) { const id = k.url.startsWith(HERE) && +k.url.slice(HERE.length).match(/^(\d+)\/info$/)?.[1]; if (id) all.set(id, await (await cache.match(k)).json()); }
    }
    return all;
  })();
}
export async function remove(id) {
  const cache = await shelf();
  await cache.delete(infoKey(id));
  for (const k of await cache.keys()) if (k.url.startsWith(`${HERE}${id}/`)) await cache.delete(k);
  index = null;
}
const recent = new Map();   // the last answers, so that going back to an ayah is quick
/** What a book says on an ayah: {text, version}. The text is empty when it says nothing. A saved book is used first. */
export async function read(id, s, a) {
  const mine = (await saved()).get(id);
  if (mine) {
    try { const { texts, ayahs } = await unpack(await (await shelf()).match(suraKey(id, s), { ignoreSearch: true })); return { text: texts[ayahs[a]] ?? '', version: mine.date }; }
    catch (e) { console.warn('saved book is damaged', id, e); await remove(id); }
  }
  const url = `${API}v2/ayahs/${s}:${a}?tafsirs=${id}`;
  if (!recent.has(url)) {
    const r = await request(url);
    if (!r.ok) throw new Error(r.status + ' ' + url);
    recent.set(url, (await r.json()).data.tafsirs?.find(x => x.id === id)?.text ?? '');
    if (recent.size > 40) recent.delete(recent.keys().next().value);
  }
  return { text: recent.get(url), version: null };
}
const today = () => new Date().toISOString().slice(0, 10);
const pause = (ms, signal) => new Promise((ok, no) => { const end = () => { clearTimeout(timer); no(signal.reason); }, timer = setTimeout(() => { signal?.removeEventListener('abort', end); ok(); }, ms); signal?.addEventListener('abort', end, { once: true }); });
/** One surah of a book, packed. `count` is its number of ayahs. */
async function surah(id, s, count, signal) {
  const texts = [], ayahs = {};
  for (let from = 1; from <= count; from += PART) {
    const url = `${API}v2/surahs/${s}/ayahs?tafsirs=${id}&from=${from}&to=${Math.min(count, from + PART - 1)}`, began = Date.now();
    let r = await request(url, { signal, wait: 40000 });
    for (let i = 0; r.status === 429 && i < 4; i++) { await pause(1000 * (+r.headers.get('retry-after') || 20), signal); r = await request(url, { signal, wait: 40000 }); }
    if (!r.ok) throw new Error(r.status + ' ' + url);
    const { data } = await r.json();
    if (data.length !== Math.min(count, from + PART - 1) - from + 1 || !data.every((x, i) => x.surah === s && x.ayah === from + i)) throw new Error('surah text check failed: ' + url);
    for (const x of data) {
      const text = x.tafsirs?.find(b => b.id === id)?.text;
      if (!text) continue;
      if (texts.at(-1) !== text) texts.push(text);   // a passage on several ayahs is sent with each of them, and kept once
      ayahs[x.ayah] = texts.length - 1;
    }
    await pause(Math.max(0, 800 - (Date.now() - began)), signal);   // three at once: 225 a minute at most
  }
  return pack(JSON.stringify({ texts, ayahs }));
}
/** Save a whole book. `counts` has the number of ayahs of each surah. A stopped download goes on the same day where it was. */
export async function save(id, counts, { progress = () => {}, signal } = {}) {
  if (!globalThis.CompressionStream) throw new Error('this browser is too old to save books');
  const cache = await shelf(), date = today(), stop = new AbortController(), end = () => stop.abort(signal.reason);
  signal?.throwIfAborted(); signal?.addEventListener('abort', end, { once: true });
  const left = counts.map((n, i) => [i + 1, n]), all = counts.reduce((x, n) => x + Math.ceil(n / PART), 0); let done = 0, bytes = 0;
  try {
    for (const k of await cache.keys()) if (k.url.startsWith(`${HERE}${id}/`) && !k.url.endsWith('?date=' + date)) await cache.delete(k);
    await Promise.all([1, 2, 3].map(async () => {
      while (left.length) {
        const [s, n] = left.shift(), key = suraKey(id, s, date);
        let b = await (await cache.match(key))?.blob();
        if (!b) { b = await surah(id, s, n, stop.signal); await cache.put(key, new Response(b)); }
        bytes += b.size; done += Math.ceil(n / PART); progress(done / all);
      }
    }));
    await cache.put(infoKey(id), new Response(JSON.stringify({ date, bytes })));
  } catch (e) { stop.abort(e); throw e; } finally { signal?.removeEventListener('abort', end); index = null; }
}
/** Ask what Quranpedia has corrected since each copy, and read those surahs again. A book that it has removed is deleted. */
export async function renew(counts) {
  const mine = await saved(), cache = await shelf(); let failed = null;
  for (const [id, info] of mine) if (info.date !== today()) await renewOne(id, info, counts, cache).catch(e => { failed = e; });   // the others go on
  index = null;
  if (failed) throw failed;
}
async function renewOne(id, info, counts, cache) {
  const r = await request(`${API}v2/changes?since=${info.date}`);
  if (!r.ok) throw new Error(r.status + ' changes');
  const { data, meta } = await r.json(), date = String(meta.until).slice(0, 10);
  if (data.removed.books.includes(id)) return remove(id);
  for (const s of new Set(data.changed.book_texts.filter(x => x.book_id === id).flatMap(x => x.surahs))) {
    const key = suraKey(id, s, today()), old = (await cache.keys()).filter(k => k.url.startsWith(`${HERE}${id}/${s}?`) && k.url !== key);
    await cache.put(key, new Response(await surah(id, s, counts[s - 1])));
    for (const k of old) await cache.delete(k);
  }
  await cache.put(infoKey(id), new Response(JSON.stringify({ ...info, date })));
}
