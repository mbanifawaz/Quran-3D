// Recitation data: the reciters, ayah and word timings from mp3quran.net, and the surahs a reader saved on this device.
// MP3Quran allows anyone to copy its material. Files are kept byte for byte as they were sent.
import { online, request } from './net.js';
const API = 'https://api.mp3quran.net/v4/';
const STORE = 'quran3d-audio', HERE = new URL('../saved-recitations/', import.meta.url).href;   // addresses in our own cache only

/** With `ready`, a saved answer is used at once and renewed in the background. */
async function json(path, { patient = false, ready = false, signal } = {}) {
  const url = API + path, cache = await globalThis.caches?.open('quran3d-audio-info').catch(() => null);
  const old = ready && await cache?.match(url);
  if (old) {
    if (online()) request(url).then(r => r.ok && cache.put(url, r)).catch(() => {});
    return (await old.json()).data;
  }
  try {
    let r = await request(url, { signal });
    for (let i = 0; patient && r.status === 429 && i < 4; i++) { await new Promise(ok => setTimeout(ok, 1000 * (+r.headers.get('retry-after') || 20))); signal?.throwIfAborted(); r = await request(url, { signal }); }
    if (!r.ok) throw Object.assign(new Error(r.status + ' ' + url), { status: r.status });
    cache?.put(url, r.clone()).catch(() => {});
    return (await r.json()).data;
  } catch (e) {
    const old = await cache?.match(url);
    if (old) return (await old.json()).data;
    throw e;
  }
}
/** Complete Hafs recitations that have timings. */
export async function reciters(lang) {
  const list = await json(`recitations?all=true&riwayah=hafs_an_asim&has=ayah_timings&locale=${lang}`, { ready: true });
  return list.filter(r => r.code && r.reciter?.name && r.coverage?.complete).map(r => ({ code: r.code, name: r.reciter.name, style: r.style, base: r.audio?.base, file: r.audio?.files?.original }));
}
/** One surah as MP3Quran publishes it: {url, ayahs, words}. For saving, missing word timings must be a real answer, not a bad connection. */
export async function published(code, s, ayahCount, { saving = false, signal } = {}) {
  const base = `recitations/${code}/surahs/${s}`, how = { patient: saving, signal };
  const [info, ayahs, words] = await Promise.all([json(base, how), json(base + '/ayah-timings', how), json(base + '/word-timings', how).catch(e => { if (saving && e.status !== 404) throw e; return { words: [] }; })]);
  // Some reciters repeat an ayah, and it is then listed again.
  const at = ayahs.ayahs.filter(r => r[2] > r[1]).sort((x, y) => x[1] - y[1]);
  if (new Set(at.map(r => r[0]).filter(a => a > 0)).size !== ayahCount) throw new Error('timings do not cover the surah');
  return { url: info.files.original.url, ayahs: at, words: words.words };
}

// ---------- saved on this device ----------
const index = new Map();   // code → Map(surah → bytes)
const soundKey = (code, s) => `${HERE}${code}/${s}.mp3`, dataKey = (code, s, bytes) => `${HERE}${code}/${s}.json?bytes=${bytes}`;
/** Read what is saved. The data file is written last, so a surah counts only when it is complete. */
export async function readSaved() {
  index.clear();
  try {
    if (!await caches.has(STORE)) return index;
    for (const { url } of await (await caches.open(STORE)).keys()) {
      const m = url.startsWith(HERE) && url.slice(HERE.length).match(/^(.+)\/(\d+)\.json\?bytes=(\d+)$/);
      if (m) index.set(m[1], (index.get(m[1]) ?? new Map()).set(+m[2], +m[3]));
    }
  } catch { /* storage is blocked */ }
  return index;
}
export const savedList = () => index;
export const isSaved = (code, s) => !!index.get(code)?.has(s);
/** A saved surah, ready to play: {url, ayahs, words}. The caller revokes the address. Null when it is not there. */
export async function saved(code, s) {
  const bytes = index.get(code)?.get(s);
  if (!bytes) return null;
  try {
    const cache = await caches.open(STORE), [sound, data] = await Promise.all([cache.match(soundKey(code, s)), cache.match(dataKey(code, s, bytes))]);
    const blob = await sound.blob(), rest = await data.json();
    if (blob.size !== bytes) throw new Error('saved recitation is damaged');
    return { ...rest, url: URL.createObjectURL(blob) };
  } catch (e) { console.warn(e); await remove(code, s); return null; }
}
export async function remove(code, s) {
  const cache = await caches.open(STORE), mine = `${HERE}${code}/`;
  for (const k of await cache.keys()) if (k.url.startsWith(mine) && (s === undefined || k.url.startsWith(`${mine}${s}.`))) await cache.delete(k);
  await readSaved();
}
/** Size of one surah in bytes, asked from the file server. Null when it does not say. */
const sizes = new Map();
export async function sizeOf(reciter, s) {
  if (isSaved(reciter.code, s)) return index.get(reciter.code).get(s);
  if (!reciter.base || !reciter.file) return null;
  const url = reciter.base + reciter.file.replace(/\{surah[^}]*\}/, String(s).padStart(3, '0'));
  if (!sizes.has(url)) { const n = +(await request(url, { method: 'HEAD' }).then(r => r.ok && r.headers.get('content-length')).catch(() => 0)); if (!n) return null; sizes.set(url, n); }
  return sizes.get(url);
}
/** Save one surah. progress(bytes so far, all bytes or 0). Nothing is left behind when it does not finish. */
export async function save(code, s, ayahCount, { progress, signal }) {
  if (isSaved(code, s)) return;
  const { url, ayahs, words } = await published(code, s, ayahCount, { saving: true, signal });
  const cache = await caches.open(STORE), ctl = new AbortController(), stop = () => ctl.abort(signal.reason);
  let got = 0, quietFor; const alive = () => { clearTimeout(quietFor); quietFor = setTimeout(() => ctl.abort(new Error('the file server went silent')), 30000); };
  if (signal.aborted) stop(); signal.addEventListener('abort', stop); alive();
  try {
    const r = await request(url, { signal: ctl.signal, wait: 7200000 }), all = +r.headers.get('content-length') || 0;
    if (!r.ok || !r.body) throw new Error(r.status + ' ' + url);
    const counted = r.body.pipeThrough(new TransformStream({ transform(part, out) { ctl.signal.throwIfAborted(); alive(); got += part.byteLength; progress?.(got, all); out.enqueue(part); } }));
    await cache.put(soundKey(code, s), new Response(counted, { headers: { 'content-type': 'audio/mpeg' } }));
    if (!got || (all && got !== all)) throw new Error('incomplete file: ' + url);
    await cache.put(dataKey(code, s, got), new Response(JSON.stringify({ ayahs, words })));
  } catch (e) { await cache.delete(soundKey(code, s)).catch(() => {}); throw e; } finally { clearTimeout(quietFor); signal.removeEventListener('abort', stop); }
  await readSaved();
}
