// Recitation. One MP3 per surah with ayah and word timings from mp3quran.net; if that fails, one MP3 per
// ayah from everyayah.com, which follows the ayah but not the word.
import { online, request } from './net.js';
const API = 'https://api.mp3quran.net/v4/';
const AYAH_FILES = 'https://everyayah.com/data/';
const DEFAULT = 'mahmoud-husary/r1';
const FALLBACK = {   // the same reciter in the same style
  [DEFAULT]: 'Husary_128kbps', 'mishary-alafasy/r1': 'Alafasy_128kbps', 'muhammad-minshawi/r1': 'Minshawy_Murattal_128kbps',
  'abdulbasit-abdulsamad/r3': 'Abdul_Basit_Murattal_192kbps', 'abdulrahman-sudais/r1': 'Abdurrahmaan_As-Sudais_192kbps',
};
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const p3 = n => String(n).padStart(3, '0');

async function json(path) {
  const url = API + path, cache = await globalThis.caches?.open('quran3d-audio-info').catch(() => null);
  try {
    const r = await request(url);
    if (!r.ok) throw new Error(r.status + ' ' + url);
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
  const list = await json(`recitations?all=true&riwayah=hafs_an_asim&has=ayah_timings&locale=${lang}`);
  return list.filter(r => r.code && r.reciter?.name && r.coverage?.complete).map(r => ({ code: r.code, name: r.reciter.name, style: r.style }));
}

export class Player extends EventTarget {
  /** ayahCount(surah) → number of ayahs */
  constructor({ ayahCount }) {
    super();
    this.ayahCount = ayahCount; this.reciter = null; this.rate = 1;
    this.track = null; this.now = null; this.word = 0; this.reached = 0; this.want = false; this.token = 0;
    this.repeat = null;               // reached = the furthest word recited in this ayah
    // {from: [s, a], to: [s, a], times, left}; times 0 = without end
    const a = this.audio = new Audio(); a.preload = 'auto'; a.preservesPitch = true;
    a.addEventListener('playing', () => { if (this.now && this.track && !this.changing && !a.paused) this.want = true; this.emit('state'); this.loop(); });
    // A call, or headphones that are pulled out: the device pauses the sound itself.
    a.addEventListener('pause', () => { if (this.want && !this.changing && a.paused && !a.ended) this.want = false; this.emit('state'); });
    a.addEventListener('waiting', () => this.emit('state'));
    a.addEventListener('timeupdate', () => this.tick());
    a.addEventListener('ended', () => this.ended());
    a.addEventListener('error', () => { if (this.track && a.src !== SILENCE) this.trackFailed(); });
    const ms = navigator.mediaSession, on = (k, f) => { try { ms?.setActionHandler(k, f); } catch { /* not supported */ } };
    on('play', () => this.resume()); on('pause', () => this.pause());
    on('nexttrack', () => this.skip(1)); on('previoustrack', () => this.skip(-1));
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  get playing() { return this.want; }
  get loading() { return this.want && (this.audio.readyState < 3 || !this.track); }

  unlock() {   // iPhone only lets sound start inside a tap
    if (this.unlocked) return; this.unlocked = true;
    this.audio.src = SILENCE; this.audio.play().catch(() => {});
  }
  /** True when the loaded sound is the one that this ayah needs. */
  fits(s, a) { const t = this.track; return !!t && t.code === this.reciter && t.s === s && (t.whole || t.a === a); }
  /** Use the second source for this reciter for two minutes. */
  avoid(code) { this.avoided = { code, until: Date.now() + 120000 }; }
  async load(s, a) {
    const code = this.reciter;
    if (this.fits(s, a)) return this.track;
    if (!online()) throw new Error('offline');
    if (this.avoided?.code !== code || Date.now() > this.avoided.until) {
      try {
        const base = `recitations/${code}/surahs/${s}`;
        const [info, ayahs, words] = await Promise.all([json(base), json(base + '/ayah-timings'), json(base + '/word-timings').catch(() => ({ words: [] }))]);
        // Some reciters repeat an ayah, and it is then listed again.
        const at = ayahs.ayahs.filter(r => r[2] > r[1]).sort((x, y) => x[1] - y[1]);
        if (new Set(at.map(r => r[0]).filter(a => a > 0)).size !== this.ayahCount(s)) throw new Error('timings do not cover the surah');
        return { code, by: code, s, whole: true, url: info.files.original.url, ayahs: at, words: words.words };
      } catch (e) { console.warn('recitation source failed, using everyayah.com', e); this.avoid(code); }
    }
    const by = code in FALLBACK ? code : DEFAULT, folder = FALLBACK[by];
    this.emit('fallback', { sameReciter: by === code });
    const intro = a === 0;
    return { code, by, s, a, whole: false, url: `${AYAH_FILES}${folder}/${intro ? '001001' : p3(s) + p3(a)}.mp3`, ayahs: [[a, 0, Infinity]], words: [] };
  }
  /** Play from an ayah. A surah that starts is heard from the very beginning of its recording, as the reciter made it. */
  async play(s, a, { intro = true } = {}) {
    this.changing = true; this.unlock(); this.want = true;   // changing: a pause now is the app's own
    const token = ++this.token;
    this.now = [s, a]; this.word = this.reached = 0; this.emit('ayah'); this.emit('state');
    try {
      const basmalah = intro && a === 1 && s !== 1 && s !== 9;
      if (!this.fits(s, basmalah ? 0 : a)) { this.track = null; this.audio.pause(); }   // the old sound must not go on under the new ayah
      const t = await this.load(s, basmalah ? 0 : a);
      if (token !== this.token) return;
      const fresh = t !== this.track;
      this.track = t; this.by = t.by; this.emit('state');
      const el = this.audio;
      if (fresh || el.src === SILENCE) {
        el.src = t.url; el.load();
        await new Promise((ok, no) => { if (el.readyState >= 1) return ok(); el.addEventListener('loadedmetadata', ok, { once: true }); el.addEventListener('error', no, { once: true }); });
        if (token !== this.token) return;
      }
      const row = intro && a === 1 ? [0, 0] : t.ayahs.find(r => r[0] === a) ?? t.ayahs[0];
      el.currentTime = t.whole ? row[1] / 1000 : 0;
      el.playbackRate = this.rate; el.preservesPitch = true; this.changing = false;
      if (this.want) await el.play();
      this.session();
    } catch (e) {
      if (token !== this.token) return;
      this.changing = false;
      if (e?.name === 'AbortError') return;
      if (e?.name === 'NotAllowedError') { this.want = false; this.emit('state'); return; }
      this.trackFailed();
    }
  }
  trackFailed() {
    const t = this.track;
    if (!this.now || this.failing) return;
    if (!online() || (t && !t.whole)) { this.halt(); this.emit('failed'); return; }
    this.failing = true; this.avoid(this.reciter); this.track = null;
    const [s, a] = this.now;
    setTimeout(() => { this.failing = false; if (this.want) this.play(s, a); }, 50);
  }
  setReciter(code) {
    this.reciter = code; this.avoided = null; this.by = null; this.told = false;
    if (this.now && this.want) this.play(...this.now, { intro: false }); else { this.track = null; }
  }
  setRate(r) { this.rate = r; this.audio.playbackRate = r; }
  pause() { this.want = false; this.audio.pause(); this.emit('state'); }
  resume() {
    if (!this.now) return;
    if (!this.track) return this.play(...this.now);
    this.unlocked = true; this.want = true; this.emit('state');
    this.audio.play().catch(() => { this.want = false; this.emit('state'); });
  }
  /** The sound cannot go on now. The ayah and the repeat are kept, so play continues there later. */
  halt() { this.token++; this.want = this.changing = false; this.audio.pause(); this.track = null; this.word = 0; this.emit('ayah'); this.emit('state'); }
  stop() { this.token++; this.changing = false; this.want = false; this.audio.pause(); this.now = null; this.word = 0; this.track = null; this.repeat = null; this.emit('ayah'); this.emit('state'); }
  after([s, a], d) {
    if (d > 0) return a < this.ayahCount(s) ? [s, a + 1] : s < 114 ? [s + 1, 1] : null;
    return a > 1 ? [s, a - 1] : s > 1 ? [s - 1, this.ayahCount(s - 1)] : null;
  }
  skip(d) { const n = this.now && this.after(this.now, d); if (n) this.play(...n, { intro: d > 0 }); }

  setRepeat(from, to, times = 0) { this.repeat = from && { from, to, times, left: times }; this.emit('state'); }
  /** At the end of an ayah: true when the repeat took over. */
  turnBack(done) {
    const r = this.repeat;
    if (!r || done[0] !== r.to[0] || done[1] !== r.to[1]) return false;
    if (r.times && --r.left <= 0) { this.pause(); this.repeat = null; this.emit('state'); this.emit('repeatdone'); return true; }
    this.play(...r.from, { intro: false }); return true;
  }
  loop() {
    cancelAnimationFrame(this.raf);
    const step = () => { this.tick(); if (!this.audio.paused) this.raf = requestAnimationFrame(step); };
    this.raf = requestAnimationFrame(step);
  }
  tick() {
    const t = this.track, el = this.audio;
    if (!t?.whole || !this.now || t.s !== this.now[0] || el.seeking || !this.want) return;
    const ms = el.currentTime * 1000;
    let row = null;
    for (const r of t.ayahs) { if (r[1] <= ms + 20) row = r; else break; }
    if (!row) return;
    const cur = this.now[1], end = t.ayahs.findLast(r => r[0] === cur);
    // Close the ayah when its own sound is over, so a repeat does not leak into the next one.
    if (this.repeat && end && ms >= end[2] - 30 && row[0] >= cur && this.turnBack([t.s, cur])) return;
    const a = Math.max(1, row[0]);
    if (a !== cur && row[0] > 0) { this.now = [t.s, a]; this.word = this.reached = 0; this.emit('ayah'); this.session(); }
    let word = 0;
    if (row[0] > 0) for (const w of this.wordsOf(t, a)) { if (w[2] <= ms && ms < w[3] + 120) word = w[1]; if (w[2] > ms) break; }
    if (word !== this.word) { this.word = word; this.reached = Math.max(this.reached, word); this.emit('word'); }
  }
  wordsOf(t, a) {
    t.byAyah ??= Map.groupBy ? Map.groupBy(t.words, w => w[0]) : t.words.reduce((m, w) => m.set(w[0], [...(m.get(w[0]) ?? []), w]), new Map());
    return t.byAyah.get(a) ?? [];
  }
  ended() {
    const t = this.track;
    if (!t || !this.want || !this.now) return;
    if (!t.whole && t.a === 0) { this.play(t.s, 1, { intro: false }); return; }
    const done = t.whole ? [t.s, this.ayahCount(t.s)] : this.now;
    if (this.turnBack(done)) return;
    const n = this.after(done, 1);
    if (n) this.play(...n); else this.stop();
  }
  session() {
    const ms = navigator.mediaSession;
    if (!ms || !this.now || !this.label) return;
    const l = this.label(this.now);
    ms.metadata = new MediaMetadata({ title: l.title, artist: l.artist, artwork: [{ src: new URL('../icons/512.png', import.meta.url).href, sizes: '512x512', type: 'image/png' }] });
  }
}
