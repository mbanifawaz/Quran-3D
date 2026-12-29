import * as quran from './quran.js';
import * as store from './store.js';
import * as visits from './visits.js';
import * as net from './net.js';
import { Book } from './book.js';
import { Player } from './player.js';
import * as sound from './recitations.js';
import * as library from './library.js';
import { drawPage, lift, THEMES } from './page-art.js';
import { T, CREDITS, NOTICE } from './i18n.js';
import * as wird from './wird.js';
import { createWird } from './wird-ui.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let lang = store.get('lang'), theme = store.get('theme'), book, player, selected = null, following = true, held = false, hifz = false, shown = new Set(), picked = false, scheme = null, reciterList = null, wirdUi = null;
const t = k => T[lang][k] ?? k;
const num = n => lang === 'ar' ? String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]) : String(n);
const digits = s => lang === 'ar' ? num(s).replace('.', '٫') : String(s);
const arNum = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const surah = n => quran.atlas.surah(n);
const surahName = n => lang === 'ar' ? surah(n).arabic : surah(n).latin;
const refText = (s, a) => `${surahName(s)} ${num(a)}`;
const firstAyah = page => quran.atlas.pageRange(page).first;

let toastTimer;
/** With `keep`, the message stays until hush() or the next one. A tap closes it. */
function toast(text, action, onAction, keep = false, ms = action ? 6000 : 2800) {
  toast.kept = keep;
  const x = $('toast'), home = document.querySelector('dialog[open]') ?? document.body;   // an open panel covers everything outside it
  if (x.parentNode !== home) home.append(x);
  x.textContent = text; x.onclick = () => x.classList.remove('on');
  if (action) { const b = el('button', '', action); b.onclick = onAction; x.append(b); }
  x.classList.add('on'); clearTimeout(toastTimer);
  if (!keep) toastTimer = setTimeout(() => x.classList.remove('on'), ms);
}
function hush() { if (toast.kept) { toast.kept = false; $('toast').classList.remove('on'); } }

// ---------- language and theme ----------
function applyLang() {
  document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('app');
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll('[data-label]')) { e.setAttribute('aria-label', t(e.dataset.label)); e.title = t(e.dataset.label); }
  for (const e of document.querySelectorAll('[data-ph]')) e.placeholder = t(e.dataset.ph);
  for (const b of $('langs').children) { b.classList.toggle('on', b.dataset.lang === lang); b.setAttribute('aria-pressed', b.dataset.lang === lang); }
  // The recitation buttons follow the reading direction: the next ayah is on the left in Arabic and on the right in English.
  const [left, right] = lang === 'ar' ? ['nextAyah', 'prevAyah'] : ['prevAyah', 'nextAyah'];
  $('playPause').before($(left)); $('playPause').after($(right));
  for (const id of ['rN', 'sSpeed', 'sSleep']) for (const o of $(id).options) if (o.value !== '0') o.textContent = digits(o.value) + (id === 'sSpeed' ? '×' : '');
  creditsReel();
  $('credits').replaceChildren(...CREDITS.map(([url, name, what, licence]) => {
    const li = el('li'), a = el('a', '', name[lang]); a.href = url; a.target = '_blank'; a.rel = 'noopener';
    li.append(a, el('span', '', what[lang]));
    if (licence) { const l = el('a', '', 'CC BY 4.0'); l.href = licence; l.target = '_blank'; l.rel = 'noopener license'; li.append(l); }
    return li;
  }));
  $('nApp').replaceChildren(...NOTICE.app.map(x => el('li', '', x[lang])));
  $('nSources').replaceChildren(...NOTICE.sources.map(([url, name, says]) => {
    const li = el('li'), a = el('a', '', name[lang] ?? name); a.href = url; a.target = '_blank'; a.rel = 'noopener';
    li.append(a, el('span', '', says[lang])); return li;
  }));
}
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = { light: '#0f2a24', sepia: '#2a1e12', night: '#070a09' }[theme];
  for (const b of $('themes').children) { b.classList.toggle('on', b.dataset.theme === theme); b.setAttribute('aria-pressed', b.dataset.theme === theme); }
  $('night').setAttribute('aria-pressed', theme === 'night');
}
function setTheme(name) { if (name !== 'night') store.set('dayTheme', name); theme = name; store.set('theme', name); applyTheme(); legend(); book.setTheme(THEMES[name]); }

// ---------- page ----------
async function draw(canvas, n, signal, pause) {
  const page = await quran.loadPage(n, { letters: !!scheme, signal });
  try {
    const [s, a] = firstAyah(n);
    // The page labels are always Arabic, as in the printed mushaf.
    return await drawPage(canvas, page, THEMES[theme], { surah: 'سورة ' + surah(s).arabic, juz: 'الجزء ' + arNum(quran.atlas.juzOf(s, a)), page: arNum(n) }, scheme, pause);
  } finally { page.free(); }
}
let asked = null;   // asked: the ayah a surah or juz was opened at, which can start in the middle of a page
const here = () => asked && quran.atlas.pageOf(...asked) === book.page ? asked : firstAyah(book.page);
const marked = () => book.visiblePages().find(p => store.get('bookmarks').some(b => b.page === p && !b.s));
function onPage() {
  if (book.closed) return coverText();
  const n = book.page, [s, a] = here();
  store.set('page', n); moveReading(n);
  $('surahName').replaceChildren(el('i', '', lang === 'ar' ? 'سورة ' : 'Surah '), surahName(s));
  const juz = num(quran.atlas.juzOf(s, a));
  $('where').replaceChildren(el('span', 'long', `${t('page')} ${num(n)} · ${t('juz')} ${juz}${reading() ? ` · ${reading().name}` : ''}${wirdUi?.where() ?? ''}`), el('span', 'short', `${t('pageShort')} ${num(n)} · ${t('juzShort')} ${juz}`));
  $('bookmark').setAttribute('aria-pressed', !!marked());
  if (selected && !book.visiblePages().includes(quran.atlas.pageOf(...selected))) select(null);   // its page was turned away
  if (picked && !asked && player.now && book.visiblePages().includes(quran.atlas.pageOf(...player.now))) { picked = false; nowAyah(); }
  if (!book.missing) hush(); else if (net.online()) book.retry(); else pageFailed();   // it can have failed before it came into view
  readerText(); updateFollow(); keepAwake(); placeBar(); wirdUi?.line();
}
function pageFailed() { toast(t(net.online() ? 'pageError' : 'needNet'), t('retry'), () => book.retry(), true); }
/** The framed credits beside the closed mushaf. The text is there twice, so the loop has no seam. */
function creditsReel() {
  const parts = [0, 1].map(() => {
    const d = el('div', 'part');
    d.append(el('b', 'name', t('app')), el('p', 'author', t('createdBy')), el('i', 'rule'), el('h3', '', t('sources')));
    for (const [url, name, what] of CREDITS) { const a = el('a', '', name[lang]); a.href = url; a.target = '_blank'; a.rel = 'noopener'; d.append(a, el('p', '', what[lang])); }
    d.append(el('i', 'rule'), el('h3', '', t('notice')), el('p', '', t('noticeShort')), el('i', 'rule'));
    return d;
  });
  parts[1].inert = true; parts[1].setAttribute('aria-hidden', 'true');
  $('reelRoll').replaceChildren(...parts);
}
function visitsText() {
  const n = visits.total();
  const count = lang === 'ar' ? num(n.toLocaleString('en')).replaceAll(',', '٬') : n.toLocaleString('en'), says = `${t('visits')} ${count}`;
  $('visits').hidden = !n; $('visits').lastElementChild.textContent = count; $('visits').title = says; $('visits').setAttribute('aria-label', says);
  $('visits').onclick = () => toast(`${says}. ${t('visitsInfo')}`, null, null, false, 6000);
}
/** The closed mushaf offers the last page and the newest bookmarks. */
function coverText() {
  visitsText();
  const n = book.page, [s] = here();
  const now = reading();
  $('continueAt').textContent = `${now ? now.name + ' · ' : ''}${lang === 'ar' ? 'سورة ' : 'Surah '}${surahName(s)} · ${t('page')} ${num(n)}`;
  // Today's wird comes first, then the other readings, then the newest bookmarks.
  const plans = wird.plans(), today = wirdUi?.chips() ?? [];
  const others = store.get('readings').filter(r => r !== now && r.id !== now?.id && !plans[r.id]).slice(0, Math.max(0, 4 - today.length));
  $('coverMarks').replaceChildren(...today, ...[...others, ...store.get('bookmarks').slice(0, Math.max(0, 3 - others.length - today.length))].map(b => {
    const k = el('button'), i = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    u.setAttribute('href', b.id ? '#i-book' : '#i-mark'); i.append(u);
    k.append(i, el('span', '', b.id ? `${b.name} · ${t('page')} ${num(b.page)}` : b.s ? refText(b.s, b.a) : `${surahName(firstAyah(b.page)[0])} · ${t('page')} ${num(b.page)}`));
    k.onclick = () => { if (b.id) { openReading(b); return; } leaveReading(b.page); pick(b.page, b.s ? [b.s, b.a] : null); if (b.s) book.addEventListener('opened', () => select([b.s, b.a]), { once: true }); if (b.page === book.page) book.open(); else book.go(b.page); };
    return k;
  }));
}
async function readerText() {
  // Real text of the open pages for screen readers.
  const pages = book.visiblePages();
  const { ayahs } = await quran.index().catch(() => ({ ayahs: [] }));
  if (pages.join() !== book.visiblePages().join()) return;
  $('reader').replaceChildren(...pages.map(p => {
    const sec = el('section'); sec.append(el('h2', '', `صفحة ${arNum(p)}`));
    for (const r of ayahs.filter(r => r[2] === p)) {
      const p = el('p'), b = el('button', '', `${r[3]} ﴿${arNum(r[1])}﴾`); b.tabIndex = -1; b.onclick = () => { select([r[0], r[1]]); $('abPlay').focus(); };
      p.append(b); sec.append(p);
    }
    return sec;
  }));
}
/** The pages being read now: in view and drawn, with nothing over them and no recitation. */
const beingRead = () => document.hidden || book.closed || book.turn || book.missing || book.cinema || player.playing || document.querySelector('dialog[open]') ? [] : book.visiblePages();
/** Go on with a wird: its reading opens at the first page that is still to be read. */
function goWird(id) {
  const p = wird.plan(id), at = p.next, named = id === 'main' ? null : +id;
  store.set('reading', named); if (named) store.set('readings', store.get('readings').map(r => r.id === named ? { ...r, page: at, at: Date.now() } : r));
  goPage(at, p.mark);
}
function goPage(n, ayah = null) {
  for (const d of panels()) d.close();   // the wird is opened from Settings, which would stay on top
  asked = null; held = false; following = !player.playing; pick(n, ayah);
  if (ayah && book.closed) book.addEventListener('opened', () => select(ayah), { once: true });
  if (n !== book.page) book.go(n); else if (book.closed) book.open(); else onPage();
  if (ayah && !book.closed) select(ayah);
}
/** The reader chose a place while the recitation rests: play starts there. Turning pages by hand does not count. */
function pick(page, ayah = null) {
  picked = !!player.now && !player.playing && (ayah ? String(ayah) !== String(player.now) : quran.atlas.pageOf(...player.now) !== page);
  nowAyah();
}
const startAt = () => selected ?? (picked ? null : player.now) ?? here();
function userGo(n, ayah = null) { leaveReading(n); asked = null; held = false; following = !player.playing; pick(n, ayah); book.go(n); }
function userStep(d) { held = false; following = !player.playing; book.step(d); }
function updateFollow() {
  const now = player?.now;
  $('follow').hidden = !(now && player.playing && !following && !selected && (book.zoomed || book.tall || !book.visiblePages().includes(quran.atlas.pageOf(...now))));
}

// ---------- ayah selection, memorisation ----------
function marks() {
  const now = player.now;
  book.mark({
    ayah: selected ?? now, word: now && player.word ? [...now, player.word] : null,
    cover: hifz ? w => !shown.has(`${w.s}:${w.a}`) && !(now && player.playing && now[0] === w.s && (w.a < now[1] || (w.a === now[1] && w.w <= player.reached))) : null,
  });
}
function select(a) {
  const inBar = !a && $('ayahBar').contains(document.activeElement);
  // While an ayah is chosen the view stays with it; afterwards it goes back to the recitation.
  if (a && player.playing && following) { held = true; following = false; } else if (!a && held) { held = false; following = true; }
  selected = a; $('ayahBar').hidden = !a;
  if (a) { $('ayahRef').textContent = refText(...a); book.reveal(a); placeBar(); $('follow').hidden = true; } else updateFollow();
  marks();
  if (inBar) focusBar();
}
/** Keyboard focus for the open mushaf: play, or the index while there is no sound. */
function focusBar() { if (tv()) { document.activeElement?.blur(); return; } if (!document.querySelector('dialog[open]')) $(noSound() ? 'openIndex' : 'playPause').focus(); }
/** The ayah bar moves to the top when it would cover the chosen ayah. */
function placeBar() {
  if (selected) $('ayahBar').classList.toggle('high', book.ayahBottom(selected) > 1 - ($('ayahBar').offsetHeight + $('player').offsetHeight + 12) / innerHeight);
}
/** Up and down: the neighbouring ayah, recited when a recitation is playing, selected when not. */
function stepAyah(d) {
  if (player.playing && d && !selected) { following = true; player.skip(d); return; }
  const a = selected ? (d ? player.after(selected, d) : selected) : player.now && !picked && book.visiblePages().includes(quran.atlas.pageOf(...player.now)) ? player.now : here();
  if (!a) return;
  const p = quran.atlas.pageOf(...a);
  if (!book.visiblePages().includes(p) || (book.single && p !== book.page)) userGo(p);
  select(a); $(noSound() ? 'abMark' : 'abPlay').focus();
}
function onTap({ word }) {
  if (hifz && word) { const k = `${word.s}:${word.a}`; shown.has(k) ? shown.delete(k) : shown.add(k); marks(); return; }
  if (word) { selected && selected[0] === word.s && selected[1] === word.a ? select(null) : select([word.s, word.a]); return; }
  if (selected) { select(null); return; }
  bare(!document.body.classList.contains('bare'));
}
let told = false;
/** Hide the bars, or show them again. The first time says how they come back. */
function bare(on) {
  document.body.classList.toggle('bare', on);
  if (on && !told) { told = true; toast(t('bareHint')); }
}
function toggleHifz() {
  hifz = !hifz; shown.clear(); select(null); $('hide').setAttribute('aria-pressed', hifz);
  if (hifz) toast(t('hifzHint'));
}

// ---------- readings: several places, each moving on by itself ----------
const reading = () => { const id = store.get('reading'); return id === null ? null : store.get('readings').find(r => r.id === id) ?? null; };
/** Turning the pages moves the open reading. */
function moveReading(n) {
  const r = reading();
  if (!r || r.page === n) return;
  if (Math.abs(n - r.page) > 10) { leaveReading(n); return; }   // brought here by something else, such as a recitation of another place
  store.set('readings', store.get('readings').map(x => x.id === r.id ? { ...x, page: n, at: Date.now() } : x));
}
/** Going to a far page leaves the open reading, so that its place is not lost. */
function leaveReading(n) {
  const r = reading();
  if (!r || Math.abs(n - r.page) <= 2) return;
  store.set('reading', null);
  toast(`${t('readingKept')} «${r.name}»: ${t('page')} ${num(r.page)}`, t('goBack'), () => openReading(r));
}
function openReading({ id }) {
  store.set('reading', id); const { page } = reading();
  if (page !== book.page) userGo(page); else if (book.closed) book.open(); else onPage();
}
function addReading(name) {
  const list = store.get('readings'), id = Math.max(Date.now(), ...list.map(r => r.id + 1));
  store.set('readings', [{ id, name: name.trim() || `${t('readingName')} ${num(list.length + 1)}`, page: book.page, at: id }, ...list]); store.set('reading', id);
  onPage(); toast(`${reading().name}: ${t('readingOn')}`);
}
function removeReading(r) {
  const back = wird.snapshot(), before = store.get('readings'), open = store.get('reading');
  store.set('readings', before.filter(x => x.id !== r.id)); if (open === r.id) store.set('reading', null);
  wird.removePlan(r.id); onPage();
  toast(`${t('removed')}: ${r.name}`, t('undo'), () => { back(); store.set('readings', [r, ...store.get('readings')]); if (open === r.id && Math.abs(book.page - r.page) <= 2) store.set('reading', r.id); onPage(); if ($('dIndex').open) renderIndex(); });
}
/** The list of readings, with a field for a new one. */
function readingRows() {
  const form = el('form', 'newread'), name = el('input'), add = el('button', 'primary', t('newReading')), now = reading();
  name.type = 'text'; name.maxLength = 30; name.autocomplete = 'off'; name.placeholder = t('readingHint'); name.setAttribute('aria-label', t('readingHint'));
  form.append(name, add); form.onsubmit = e => { e.preventDefault(); addReading(name.value); renderIndex(); };
  return [el('h3', '', t('readings')), el('p', 'note', t('readingsNote')), form, ...[...store.get('readings')].sort((a, b) => b.at - a.at).map(r => item({
    title: r.name, sub: `${surahName(firstAyah(r.page)[0])} · ${t('page')} ${num(r.page)} · ${num(Math.round(r.page / 6.04))}%${wird.plans()[r.id] ? ` · ${wirdUi.summary(r.id)}` : ''}`, on: r.id === now?.id,
    go: () => { $('dIndex').close(); openReading(r); }, del: () => { removeReading(r); renderIndex(); document.querySelector('[data-tab=marks]').focus(); },
  }))];
}

// ---------- bookmarks ----------
function toggleMark(entry) {
  const list = store.get('bookmarks'), same = b => b.page === entry.page && b.s === entry.s && b.a === entry.a, had = list.some(same);
  store.set('bookmarks', had ? list.filter(b => !same(b)) : [{ ...entry, at: Date.now() }, ...list]);
  toast(t(had ? 'removed' : 'saved'));
  $('bookmark').setAttribute('aria-pressed', !!marked());
}

// ---------- panels ----------
function open(d) { if (!d.open) d.showModal(); layered(); }
/**
 * Back closes what is on top (a panel, the cinematic recitation, the full screen) before it leaves the app. Each of
 * these has its own entry in the history, because a TV browser sends no key for Back.
 */
const panels = () => [...document.querySelectorAll('dialog[open]')];
const fullAlone = () => !!document.fullscreenElement && !(book?.cinema && wentFull);
const layers = () => panels().length + !!book?.cinema + fullAlone();
let layerTimer = 0, goingBack = false;
function layered() {
  clearTimeout(layerTimer);
  layerTimer = setTimeout(() => {
    if (goingBack) return;                                    // popstate looks again
    const now = layers(), had = history.state?.layer ?? 0;
    for (let i = had + 1; i <= now; i++) history.pushState({ layer: i }, '');
    if (now < had) { goingBack = true; history.go(now - had); }
  }, 100);
}
addEventListener('popstate', () => {
  const keep = history.state?.layer ?? 0;
  if (!goingBack) for (let i = layers(); i > keep; i--) {
    const top = panels().at(-1);
    if (top) top.close(); else if (book.cinema) stopCinema(); else document.exitFullscreen().catch(() => {});
  }
  goingBack = false; layered();
});
document.addEventListener('close', layered, true);
document.addEventListener('fullscreenchange', layered);
for (const d of document.querySelectorAll('dialog')) {
  const h = d.querySelector('h2'); h.id ||= d.id + 'Title'; d.setAttribute('aria-labelledby', h.id);
  d.querySelector('.x').onclick = () => d.close();
  d.addEventListener('close', () => { if (d.contains($('toast'))) document.body.append($('toast')); });
  d.addEventListener('click', e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } });
}
let tab = 'surahs';
function item({ n, title, sub, glyph, quranText, go, on, del }) {
  const wrap = el('div', 'item' + (on ? ' on' : '')), b = el('button', 'item'); b.style.padding = 0; b.style.background = 'none';
  if (n !== undefined) b.append(el('span', 'num', n));
  const x = el('span', 'txt'); x.append(el('b', '', title));
  if (quranText) { const q = el('span', 'quran', quranText); q.lang = 'ar'; q.dir = 'rtl'; x.append(q); }
  if (sub) x.append(el('small', '', sub)); b.append(x);
  if (glyph) { const g = el('span', 'sn', glyph); g.setAttribute('aria-hidden', 'true'); b.append(g); }
  b.onclick = go; wrap.append(b);
  if (del) { const k = el('button', 'icon del', '×'); k.setAttribute('aria-label', t('delete')); k.onclick = del; wrap.append(k); }
  return wrap;
}
const jump = (page, ayah, choose = true) => () => {
  $('dIndex').close(); userGo(page, ayah); asked = ayah ?? null; select(choose && ayah ? ayah : null);
  if (page === book.page && !book.closed) onPage();
};
/** 7 آيات but 20 آية, by the last two digits. */
const ayahs = n => t(n % 100 >= 3 && n % 100 <= 10 ? 'ayahsFew' : 'ayahsMany');
function surahItem(s) {
  return item({
    n: num(s.number), title: lang === 'ar' ? s.arabic : s.latin, sub: `${lang === 'ar' ? '' : s.english + ' · '}${t(s.place)} · ${num(s.ayahCount)} ${ayahs(s.ayahCount)} · ${t('page')} ${num(s.page)}`,
    glyph: String.fromCodePoint(0xE000 + s.number), on: here()[0] === s.number, go: jump(s.page, [s.number, 1], false),
  });
}
function renderIndex() {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  const list = $('list');
  if (tab === 'surahs') list.replaceChildren(...quran.atlas.surahs().map(surahItem));
  if (tab === 'juz') list.replaceChildren(...Array.from({ length: 30 }, (_, i) => {
    const j = quran.atlas.juz(i + 1);
    return item({ n: num(i + 1), title: `${t('juz')} ${num(i + 1)}`, sub: `${refText(j.surah, j.ayah)} · ${t('page')} ${num(j.page)}`, on: quran.atlas.juzOf(...here()) === i + 1, go: jump(j.page, [j.surah, j.ayah], false) });
  }));
  if (tab === 'marks') {
    const m = store.get('bookmarks');
    list.replaceChildren(...readingRows(), el('h3', '', t('pageMarks')), ...(m.length ? m.map(b => item({
      title: b.s ? refText(b.s, b.a) : `${t('page')} ${num(b.page)}`, sub: `${b.s ? `${t('page')} ${num(b.page)}` : surahName(firstAyah(b.page)[0])} · ${new Date(b.at).toLocaleDateString(lang === 'ar' ? 'ar-JO-u-nu-arab' : 'en-GB')}`,
      go: jump(b.page, b.s ? [b.s, b.a] : null), del: () => { store.set('bookmarks', store.get('bookmarks').filter(x => x.at !== b.at)); renderIndex(); onPage(); ($('list').querySelector('.del') ?? document.querySelector('[data-tab=marks]')).focus(); },
    })) : [el('p', 'empty', t('noMarks'))]));
  }
  list.querySelector('.on')?.scrollIntoView({ block: 'center' });
}
let searchTimer;
function onSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = $('q').value;
    if (!q.trim()) { renderIndex(); return; }
    const found = await quran.search(q).catch(e => { console.warn(e); return Object.assign([], { failed: true }); });
    if (q !== $('q').value) return;
    for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', 'false');
    const rows = found.map(r => r.kind === 'surah' ? surahItem(surah(r.surah))
      : r.kind === 'page' ? item({ title: `${t('page')} ${num(r.page)}`, sub: surahName(firstAyah(r.page)[0]), go: jump(r.page) })
      : item({ title: refText(r.surah, r.ayah), quranText: r.text, sub: `${t('page')} ${num(r.page)}`, go: jump(r.page, [r.surah, r.ayah]) }));
    if (found.failed) rows.push(el('p', 'empty', t('searchError')));
    if (found.total) rows.push(el('p', 'empty', `${num(found.total)} ${t('results')}`));
    $('list').replaceChildren(...(rows.length ? rows : [el('p', 'empty', t('noResults'))])); $('list').scrollTop = 0;
  }, 160);
}
function openIndex(focus) {
  $('q').value = ''; $('pageSlider').value = book.page; $('pageLabel').textContent = `${t('page')} ${num(book.page)}`;
  open($('dIndex')); renderIndex(); if (focus) $('q').focus(); else $('dIndex').querySelector('.x').focus(); }

/** Keys of the books that are shown with an ayah. Until the reader chooses: al-Muyassar, and in Arabic the word meanings too. */
const chosen = () => store.get('books') ?? (lang === 'ar' ? [quran.WORDS, quran.MUYASSAR] : [quran.MUYASSAR]);
const books = () => quran.BOOKS.filter(b => chosen().includes(b.key));   // those of QuranEnc
/** The buttons over a tafsir: QuranEnc's books and those the reader added from Quranpedia. Word meanings come first. */
const onShelf = () => [...quran.BOOKS, ...store.get('shelf')].sort((a, b) => !!b.words - !!a.words);
function setBook(key, on) {
  const now = chosen().filter(k => k !== key);
  store.set('books', on ? [...now, key] : now); offlineList(); netState();
  if (on) renewDownloads();   // a mushaf that is kept whole keeps QuranEnc's chosen books too
}
/** What a book says on an ayah, as nodes: {nodes, version}. */
async function bookText(b, s, a) {
  if (b.id) {
    const { text, version } = await library.read(b.id, s, a);
    return { nodes: text.trim() ? [text.trim()] : [], version };
  }
  const { rows, version } = await quran.readText(b.key, s), text = rows[a - 1][0];
  if (!text.trim()) return { nodes: [], version };
  // Each line of the word meanings is "word: meaning". Only the look changes, not the text.
  return { version, nodes: !b.words ? [text] : text.split('\n').flatMap((line, i) => { const n = line.indexOf(':'); return [i ? '\n' : '', el('b', '', n < 0 ? '' : line.slice(0, n)), n < 0 ? line : line.slice(n)]; }) };
}
async function openTafsir() {
  if (!selected) return;
  const [s, a] = selected, key = `${s}:${a}`, run = String(Math.random()), mine = () => $('dTafsir').dataset.run === run;
  $('dTafsir').dataset.run = run; $('tRef').textContent = refText(s, a);
  for (const id of ['tText', 'tEn', 'tNotes', 'tName', 'tSource']) $(id).textContent = '';
  const shelf = onShelf(), keys = chosen(), more = el('button', '', t('moreBooks'));
  more.onclick = openBooks; more.setAttribute('aria-haspopup', 'dialog');
  $('tPick').replaceChildren(...shelf.map(b => {
    const on = keys.includes(b.key), x = el('button', on ? 'on' : '', (b.short ?? b.title)[lang]); x.setAttribute('aria-pressed', on);
    x.onclick = () => { const i = [...$('tPick').children].indexOf(x); setBook(b.key, !on); openTafsir(); $('tPick').children[i].focus(); };
    return x;
  }), more);
  const from = { enc: el('span', '', t('trSource')), qp: el('span', '', t('qpSource')) };
  $('tSource').append(from.enc, from.qp); from.qp.hidden = true;
  $('tBooks').replaceChildren(...shelf.filter(b => keys.includes(b.key)).map(b => {
    const box = el('section'), head = el('h3', '', b.title[lang]), text = el('p', '', t('loading')), edition = el('span'), page = el('a', '', b.title[lang]), by = b.id ? from.qp : from.enc;
    if (b.author?.[lang]) head.append(el('small', '', ` · ${b.author[lang]}`));
    text.lang = b.lang ?? 'ar'; text.dir = b.dir ?? 'rtl'; box.append(head, text);
    page.href = b.id ? library.page(b.id) : quran.bookPage(b.key); page.target = '_blank'; page.rel = 'noopener'; by.hidden = false; by.append(' · ', page, edition);
    bookText(b, s, a).then(({ nodes, version }) => {
      if (!mine()) return;
      if (version) edition.textContent = ` · ${t(b.id ? 'savedOn' : 'version')} ${version}`;
      if (nodes.length) text.replaceChildren(...nodes); else if (b.words) box.hidden = true; else text.textContent = t('noText');   // most ayahs have no rare word
    }).catch(e => { console.warn(e); if (mine()) text.textContent = t('needNet'); });
    return box;
  }));
  open($('dTafsir'));
  quran.index().then(d => { if (mine()) $('tText').textContent = d.byKey.get(key)[3]; }).catch(() => {});
  const x = await translation();
  if (!mine()) return;
  if (!x && store.get('translation') && !net.online()) { $('tName').textContent = t('translation'); $('tEn').dir = 'auto'; $('tEn').textContent = t('needNet'); }
  if (!x) return;
  $('tName').textContent = x.title; $('tEn').textContent = t('loading');
  for (const e of [$('tEn'), $('tNotes')]) { e.dir = x.direction === 'rtl' || x.direction === 'ltr' ? x.direction : 'auto'; e.lang = x.language_iso_code ?? ''; }
  try {
    const { rows, version } = await quran.readText(x.key, s);
    if (!mine()) return;
    [$('tEn').textContent, $('tNotes').textContent] = rows[a - 1];
    from.enc.append(` · ${x.title}${version ? ` · ${t('version')} ${version}` : ''}`);
  } catch { if (mine()) $('tEn').textContent = t('needNet'); }
}
/** The chosen translation, or null when none is chosen or QuranEnc no longer has it. */
async function translation() {
  const list = await quran.translations(lang).catch(() => []);
  return list.find(x => x.key === store.get('translation')) ?? null;
}
async function translationSettings() {
  let list = await quran.translations(lang).catch(() => null); const now = await translation();
  $('sTr').disabled = !list; if (!list) $('sTr').replaceChildren(new Option(t('needNet')));
  if (list && !net.online()) { const have = await quran.savedTexts(); list = list.filter(x => have.has(x.key) || x === now); }
  if (list) $('sTr').replaceChildren(new Option(t('noTranslation'), '', !now, !now), ...translationGroups(list, now));
}
/** Options for a translation list, under the names of their languages. */
function translationGroups(list, now) {
  // Titles are QuranEnc's own. The group heading is the browser's name for the language code, or the code itself.
  const name = c => { try { return new Intl.DisplayNames([lang], { type: 'language' }).of(c); } catch { return c ?? ''; } };
  const groups = new Map();
  for (const x of list) groups.set(x.language_iso_code, [...groups.get(x.language_iso_code) ?? [], x]);
  return [...groups].map(([c, all]) => [name(c), all]).sort((a, b) => a[0].localeCompare(b[0], lang)).map(([label, all]) => {
    const g = el('optgroup'); g.label = label; g.append(...all.map(x => new Option(x.title, x.key, x === now, x === now))); return g;
  });
}
async function setTranslation(key) { store.set('translation', key); await translationSettings(); offlineList(); }
/** True when the tafsir and the chosen translation are wholly on this device. */
async function textsSaved() {
  const x = await translation();
  for (const b of books()) if (await quran.savedText(b.key, await quran.versionOf(b.key) ?? undefined) !== 114) return false;
  return !x || await quran.savedText(x.key, x.version) === 114;
}
// ---------- recitation ----------
const styleName = r => T[lang].styles[r.style] ?? r.style;
async function loadReciters() {
  reciterList = null;
  try { reciterList = await sound.reciters(lang); } catch { /* offline */ }
  showReciter();
}
function showReciter() {
  // The voice that is heard, which is another one while a second source stands in.
  const code = player.by ?? player.reciter, r = reciterList?.find(r => r.code === code);
  $('reciterName').textContent = r ? r.name : reciterList || player.by ? code : t('reciters');
}
/** For comparing names: without spaces, marks, or the usual differences in Arabic spelling. */
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u0640-\u065f\s'’-]/g, '').replace(/[ٱأإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
function renderReciters() {
  if (!reciterList) { $('rlist').replaceChildren(el('p', 'empty', t('needNet'))); loadReciters().then(() => reciterList && renderReciters()); return; }
  const away = !net.online(), mine = r => sound.savedList().get(r.code)?.size ?? 0;
  const q = plain($('rq').value), found = reciterList.filter(r => (!away || mine(r)) && (!q || plain(r.name).includes(q) || plain(r.code).includes(q)));
  if (!found.length) { $('rlist').replaceChildren(el('p', 'empty', t('noResults'))); return; }
  $('rlist').replaceChildren(...found.map(r => item({
    title: r.name, sub: styleName(r) + (mine(r) ? ` · ${t('allSaved').replace(/ ✓$/, '')}: ${surahCount(mine(r))}` : ''), on: r.code === player.reciter,
    go: () => { store.set('reciter', r.code); player.setReciter(r.code); showReciter(); $('dReciters').close(); },
  })));
  $('rlist').querySelector('.on')?.scrollIntoView({ block: 'center' });
}
function playFrom(a) { following = true; select(null); player.play(...a); }
function playPause() {
  if (noSound()) { toast(t('needNet')); return; }
  if (player.playing) player.pause();
  else if (player.now && !selected && !picked) { player.resume(); onAyah(); }   // onAyah: back to its page
  else playFrom(startAt());
}
function onAyah() {
  if (book.touched && player.playing) { nowAyah(); marks(); return; }   // never turn the page under a finger: 'released' comes back here
  if (player.now && following) {
    const p = quran.atlas.pageOf(...player.now);
    if (!book.visiblePages().includes(p)) book.go(p); else if (book.single && p !== book.page) book.go(p);
  }
  if (player.now && following) book.reveal(player.now);
  nowAyah(); marks(); updateFollow();
}
function nowAyah() { $('nowAyah').textContent = player.now && !picked ? refText(...player.now) : ''; }
function onWord() { if (player.word && following) book.reveal(player.now, player.word); marks(); }
function onState() {
  if (player.playing && picked) { picked = false; nowAyah(); }
  showReciter();
  $('ppIcon').setAttribute('href', player.playing ? '#i-pause' : '#i-play');
  $('playPause').classList.toggle('busy', player.loading);
  $('openRepeat').setAttribute('aria-pressed', !!player.repeat);
  updateFollow(); keepAwake();
  if (!player.now) stopCinema();                         // the end of the Quran
}
function fillRepeat(s, a, b) { $('rS').value = s; $('rA').value = a; $('rB').value = b; $('rA').max = $('rB').max = surah(s).ayahCount; }
function openRepeat() {
  if (noSound()) { toast(t('needNet')); return; }
  $('rS').replaceChildren(...quran.atlas.surahs().map(s => { const o = el('option', '', `${num(s.number)}. ${lang === 'ar' ? s.arabic : s.latin}`); o.value = s.number; return o; }));
  const [s, a] = startAt(); fillRepeat(s, a, a); open($('dRepeat'));
}
// ---------- cinematic recitation ----------
// Uses the chosen reciter, speed and look. Starts at the chosen ayah, the one being recited, or the top of the page.
let wentFull = false;
function startCinema() {
  if (noSound()) { toast(t('needNet')); return; }
  if (book.cinema) return;
  const from = startAt();
  following = true; select(null);
  if (!(player.playing && player.now)) { if (player.now && String(player.now) === String(from) && !book.closed) player.resume(); else player.play(...from); }
  book.setCinema(true); document.body.classList.add('cinema'); $('cineStop').hidden = false; $('cineStop').focus();
  if (book.closed) book.open();
  onAyah(); layered();
  const root = document.documentElement;
  if (root.requestFullscreen && !document.fullscreenElement && !standalone) root.requestFullscreen({ navigationUI: 'hide' }).then(() => { if (book.cinema) wentFull = true; else document.exitFullscreen(); }).catch(() => {});
}
function stopCinema() {
  if (!book?.cinema) return;
  book.setCinema(false); document.body.classList.remove('cinema', 'bare'); $('cineStop').hidden = true; layered();
  if (player.playing) player.pause();
  if (wentFull && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  wentFull = false; if (!book.closed) focusBar();
}
/** Recitations without word timings: the camera moves along the ayah with the sound. */
function driftCinema() {
  const el = player.audio, tr = player.track;
  if (!book.cinema || !player.now || !tr || player.word) return;
  const row = tr.whole ? tr.ayahs.findLast(r => r[0] === player.now[1]) : [0, 0, el.duration * 1000];
  if (!row || player.reached || (tr.whole && player.wordsOf(tr, player.now[1]).length)) return;
  const part = (el.currentTime * 1000 - row[1]) / (row[2] - row[1]);
  if (part >= 0 && part <= 1 && (tr.whole || tr.a === player.now[1])) book.reveal(player.now, 0, part);
}

function startRepeat(from, to, times) { following = true; select(null); player.setRepeat(from, to, times); player.play(...from); }

let wake;
async function keepAwake() {
  const want = !document.hidden && store.get('keepAwake');
  clearTimeout(keepAwake.timer);
  // Released after ten quiet minutes unless a recitation is playing.
  if (want && !player?.playing && !job && !bookJob && !downloading) keepAwake.timer = setTimeout(() => { wake?.release(); wake = null; }, 600000);
  if (!want) { wake?.release(); wake = null; return; }
  if (keepAwake.asking || (wake && !wake.released)) return;
  keepAwake.asking = true; wake = await navigator.wakeLock?.request('screen').catch(() => null); keepAwake.asking = false;
  if (document.hidden || !store.get('keepAwake')) { wake?.release(); wake = null; }
}
let sleepTimer;
function setSleep(min) { clearTimeout(sleepTimer); if (+min) sleepTimer = setTimeout(() => { if (player.playing) { stopCinema(); player.pause(); toast(t('slept')); } $('sSleep').value = 0; }, min * 60000); }

let tajweedTurn = 0;
async function setTajweed(on, quiet = false) {
  const turn = ++tajweedTurn;
  let next = null;
  $('sTajweed').checked = on;
  if (on) {
    try { next = await quran.tajweed(); } catch { if (turn === tajweedTurn) { if (!quiet) toast(t('needNet')); $('sTajweed').checked = false; } }
    if (turn !== tajweedTurn) return;   // switched again while it was loading
  }
  scheme = next;
  if (!on || scheme) store.set('tajweed', !!scheme);
  legend();
  book?.redraw();
}
/** The colour key, in the same shades as the page. */
function legend() {
  $('legend').hidden = !scheme;
  if (scheme) $('legend').replaceChildren(...scheme.header.legend.map(l => { const s = el('span'), i = el('i'); i.style.background = THEMES[theme].dark ? lift(parseInt(l.color.slice(1, 7), 16) * 256) : l.color; s.append(i, l.label?.[lang] ?? l.label?.ar ?? ''); return s; }));
}

// ---------- install, offline, updates ----------
let installEvent;
/** Android without a touch screen is a TV; some TV browsers do not say so. Our own TV app ends its name with " TV". */
const androidTv = /Android/.test(navigator.userAgent) && (navigator.maxTouchPoints === 0 || /TV\b/.test(navigator.userAgent));
if (/Android.* TV$/.test(navigator.userAgent)) $('tvApp').hidden = true;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('install').hidden = androidTv; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').onclick = async () => { await installEvent?.prompt(); installEvent = null; $('install').hidden = true; };
const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
if (!standalone && (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)))   // an iPad calls itself a Mac
  $('iosHint').hidden = false;

let downloading = false;
async function saveBook(key, progress = () => {}) {
  const v = await quran.versionOf(key);
  if (await quran.savedText(key, v ?? undefined) < 114) await quran.saveText(key, v, progress);
}
async function offlineList() {
  const s = globalThis.caches ? await quran.saved().catch(() => null) : null;
  const app = !!navigator.serviceWorker?.controller;
  const x = await translation(), counts = await Promise.all([...books(), ...(x ? [x] : [])].map(b => quran.savedText(b.key))).catch(() => [0]);
  const texts = counts.length ? Math.min(...counts) : 0, voices = [...sound.savedList().values()].reduce((n, m) => n + m.size, 0);
  const rows = [
    ['offApp', app], ['offMine', app], ['offIndex', app && s?.index],
    ['offPages', app && s?.pages > 0, `${num(s?.pages ?? 0)} ${t('offOf')} ${num(quran.PAGES)}`],
    ['offTajweed', app && s?.tajweed > 0, `${num(s?.tajweed ?? 0)} ${t('offOf')} ${num(quran.PAGES)}`],
    ['offTafsir', app && texts === 114, texts ? `${num(texts)} ${t('offOf')} ${num(114)}` : t('offNo')], ['offAudio', app && voices > 0, voices ? surahCount(voices) : t('offNo')],
  ];
  $('offList').replaceChildren(...rows.map(([k, yes, note]) => { const li = el('li', yes ? 'yes' : ''); li.append(el('i', '', yes ? '✓' : '✕'), el('span', '', t(k))); if (note) li.append(el('small', '', note)); return li; }));
  const most = s?.pages >= quran.PAGES && await textsSaved().catch(() => false), all = most && s.tajweed >= quran.PAGES;
  if (!downloading) { $('offline').disabled = all; $('offline').textContent = t(all ? 'offlineDone' : most ? 'offlineRest' : 'offline'); }
}
/** Offline hides the sound controls when no surah is saved, but never while a recitation that is already loaded is still playing. */
function soundState() {
  const none = !net.online() && !player.playing && !sound.savedList().size;
  document.body.classList.toggle('nosound', none);
  if (none) for (const d of ['dReciters', 'dRepeat']) if ($(d).open) $(d).close();
}
const noSound = () => document.body.classList.contains('nosound');
function netState() {
  const on = net.online(), b = $('net');
  document.body.classList.toggle('nonet', !on); soundState();
  if (on) document.body.classList.remove('notafsir');
  else Promise.all([...quran.BOOKS.map(b => quran.savedText(b.key)), library.saved().then(m => m.size)]).catch(() => []).then(n => document.body.classList.toggle('notafsir', !net.online() && !n.some(Boolean)));
  if (on) document.body.classList.remove('notajweed');
  else quran.saved().catch(() => null).then(s => document.body.classList.toggle('notajweed', !net.online() && !scheme && !s?.tajweed));
  if (on && store.get('tajweed') && !scheme && book) setTajweed(true, true);
  if (on && book?.failed.size) book.retry();
  b.classList.toggle('off', !on); b.setAttribute('aria-pressed', String(!on)); b.title = t('netHint');
  $('netText').textContent = t(on ? 'online' : 'offBadge'); b.querySelector('use').setAttribute('href', on ? '#i-net' : '#i-nonet');
}
/** The top bar switch: cuts this app's network so offline use can be tried without touching the device. */
async function switchNet() {
  if (!net.switchedOff() && !navigator.onLine) { toast(t('netDevice')); return; }
  const off = !net.switchedOff();
  await net.setOff(off);
  if (off) { job?.ctl.abort(); if (!player.track?.saved) { stopCinema(); player.halt(); } toast(t('netOff'), t('netShow'), async () => { await openSettings(); $('offFold').open = true; $('offTitle').scrollIntoView({ block: 'start' }); }); }
  else { if (!player.track?.saved) player.setReciter(player.reciter); toast(t('netOn')); if (!reciterList) loadReciters(); }
  netState(); offlineList(); book.redraw();
}
/** One button saves the mushaf, the tafsir, the chosen translation and the tajweed colours. Recitations have their own panel. */
async function downloadMushaf() {
  const b = $('offline'); b.disabled = true; downloading = true;
  try {
    await navigator.storage?.persist?.();
    await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(no, 15000, new Error('the offline worker did not start')))]);
    await quran.index();
    const show = p => { b.textContent = `${t('loading')} ${num(Math.round(p * 100))}%`; }, x = await translation();
    await quran.downloadAll(p => show(p * 0.5));
    for (const [i, b] of books().entries()) await saveBook(b.key, p => show(0.5 + (i + p) / books().length * 0.2));
    if (x) await quran.saveText(x.key, x.version, p => show(0.7 + p * 0.15));
    await quran.downloadTajweed(p => show(0.85 + p * 0.15));
    downloading = false; await offlineList(); netState(); renewDownloads();
  } catch (e) { console.warn(e); downloading = false; b.textContent = t('offlineFail'); b.disabled = false; }
}
/**
 * What was downloaded whole stays whole and current without being asked: a text that has a new version is fetched again
 * and replaces the old one, and so are the pages that an app update changed. Recitations never change.
 */
let renewing = false;
async function renewDownloads() {
  if (renewing || downloading || savingText || bookJob || !net.online() || navigator.connection?.saveData) return;
  renewing = true;
  try {
    const s = await quran.saved(), whole = store.get('whole'), now = { pages: whole.pages || s.pages >= quran.PAGES, tajweed: whole.tajweed || s.tajweed >= quran.PAGES };
    if (now.pages !== whole.pages || now.tajweed !== whole.tajweed) store.set('whole', now);   // remembered, because an update can remove some of them
    if (now.pages && s.pages < quran.PAGES) await quran.downloadAll(() => {});
    if (now.tajweed && s.tajweed < quran.PAGES) await quran.downloadTajweed(() => {});
    await quran.savePagesOf(new Set([...sound.savedList().values()].flatMap(x => [...x.keys()])));   // a recitation comes with its pages
    if (now.pages) for (const b of books()) await saveBook(b.key);
    for (const key of await quran.savedTexts()) {
      const v = await quran.versionOf(key);
      if (v && await quran.savedText(key, v) < 114) await quran.saveText(key, v, () => {});
    }
    if (Date.now() - store.get('booksChecked') > 864e5) { await library.renew(ayahCounts()); store.set('booksChecked', Date.now()); }
  } catch (e) { console.warn('downloads will be renewed later', e); }
  renewing = false;
}
// ---------- downloads: recitations and more translations ----------
const surahCount = n => lang !== 'ar' ? `${n} ${n === 1 ? 'surah' : 'surahs'}` : n === 1 ? 'سورة واحدة' : n === 2 ? 'سورتان' : `${num(n)} ${n % 100 >= 3 && n % 100 <= 10 ? 'سور' : 'سورة'}`;
const amount = b => b >= 1e9 ? `${digits((b / 1e9).toFixed(1))} ${t('gb')}` : `${digits(b < 1e7 ? (b / 1e6).toFixed(1) : Math.round(b / 1e6))} ${t('mb')}`;
const voice = code => reciterList?.find(r => r.code === code);
const voiceName = code => { const r = voice(code); return r ? `${r.name} · ${styleName(r)}` : code; };
let job = null, savingText = false, what = 'surah', sizeTurn = 0;
/** The surahs that the panel asks for. A juz means every surah that has an ayah in it. */
function wanted() {
  if (what === 'all') return Array.from({ length: 114 }, (_, i) => i + 1);
  const n = +$('vPick').value || 1;
  if (what === 'surah') return [n];
  const from = quran.atlas.juz(n).surah, next = n < 30 ? quran.atlas.juz(n + 1) : null, to = next ? next.surah - (next.ayah === 1 ? 1 : 0) : 114;
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
const room = async () => { const e = await navigator.storage?.estimate?.().catch(() => null); return e?.quota ? Math.max(0, e.quota - e.usage) : null; };
/** Total size of the surahs that are still to be fetched, or null when the server does not say. */
async function sizeOfAll(r, list, turn) {
  let sum = 0, known = true, i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (i < list.length && known && turn === sizeTurn) { const b = await sound.sizeOf(r, list[i++]); if (b) sum += b; else known = false; } }));
  return known ? sum : null;
}
function savedPicks() {
  $('vWhat').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.what === what); b.setAttribute('aria-pressed', b.dataset.what === what); });
  $('vPickRow').hidden = what === 'all'; $('vPickName').textContent = t(what === 'juz' ? 'juz' : 'surah');
  const [s, a] = player.now ?? firstAyah(book.page), at = what === 'juz' ? quran.atlas.juzOf(s, a) : s;
  if (what !== 'all') $('vPick').replaceChildren(...Array.from({ length: what === 'juz' ? 30 : 114 }, (_, i) => new Option(what === 'juz' ? `${t('juz')} ${num(i + 1)}` : `${num(i + 1)}. ${surahName(i + 1)}`, i + 1, i + 1 === at, i + 1 === at)));
}
async function savedState() {
  const turn = ++sizeTurn, go = $('vGo'); $('vBar').hidden = !job;
  for (const x of [$('vR'), $('vPick'), ...$('vWhat').children]) x.disabled = !!job;
  go.classList.toggle('primary', !job); go.textContent = t(job ? 'cancel' : 'download'); go.disabled = !job && !voice($('vR').value);
  if (job) return;
  const r = voice($('vR').value), list = wanted(), left = list.filter(s => !sound.isSaved(r?.code, s));
  if (!r) { $('vSize').textContent = t('needNet'); return; }
  if (!left.length) { $('vSize').textContent = t('allSaved'); go.disabled = true; return; }
  $('vSize').textContent = t('sizeWait');
  const [size, free] = await Promise.all([sizeOfAll(r, left, turn), room()]);
  if (turn !== sizeTurn || job) return;
  $('vSize').textContent = [surahCount(left.length), size ? `${t('size')}: ${amount(size)}` : t('sizeUnknown'), ...(free === null ? [] : [`${t('room')}: ${amount(free)}`])].join(' · ');
  if (size && free !== null && size > free) { $('vSize').textContent += ` · ${t('noRoom')}`; go.disabled = true; }
}
function savedLists() {
  const opened = new Set([...$('vList').querySelectorAll('details[open]')].map(d => d.dataset.code));
  const all = [...sound.savedList()].sort((a, b) => voiceName(a[0]).localeCompare(voiceName(b[0]), lang));
  $('vList').replaceChildren(...all.map(([code, surahs]) => {
    const d = el('details', 'saved'), head = el('summary'), total = [...surahs.values()].reduce((x, y) => x + y, 0); d.dataset.code = code; d.open = opened.has(code);
    head.append(el('b', '', voiceName(code)), el('small', '', `${surahCount(surahs.size)} · ${amount(total)}`));
    const wipe = el('button', 'wide', t('deleteAll'));
    wipe.onclick = async () => { if (!wipe.sure) { wipe.sure = true; wipe.textContent = t('deleteSure'); return; } await sound.remove(code); savedChanged(); };
    d.append(head, ...[...surahs].sort((a, b) => a[0] - b[0]).map(([s, b]) => item({ n: num(s), title: surahName(s), sub: amount(b), go: () => { $('dSaved').close(); $('dSettings').close(); store.set('reciter', code); player.setReciter(code); showReciter(); playFrom([s, 1]); }, del: async () => { await sound.remove(code, s); savedChanged(); } })), wipe);
    return d;
  }));
  if (!all.length) $('vList').append(el('p', 'note', t('noneSaved')));
}
function savedChanged() { savedLists(); savedState(); soundState(); offlineList(); }
async function savedTranslations() {
  const list = await quran.translations(lang).catch(() => []), have = await quran.savedTexts(), rest = list.filter(x => !have.has(x.key) && x.key !== quran.MUYASSAR), was = $('vT').value, now = rest.find(x => x.key === was) ?? rest.find(x => x.key === store.get('translation')) ?? null;
  $('vT').replaceChildren(...translationGroups(rest, now)); if (!savingText) { $('vTGo').disabled = !rest.length; $('vTGo').textContent = t('download'); }
  const mine = list.filter(x => have.has(x.key) && x.key !== quran.MUYASSAR);
  $('vTList').replaceChildren(...mine.map(x => item({ title: x.title, sub: `${t('version')} ${x.version}`, on: x.key === store.get('translation'), go: async () => { await setTranslation(x.key); savedTranslations(); }, del: async () => { await quran.removeText(x.key); savedTranslations(); offlineList(); } })));
  if (!mine.length) $('vTList').append(el('p', 'note', t('noTexts')));
}
async function saveTranslation() {
  const list = await quran.translations(lang).catch(() => []), x = list.find(x => x.key === $('vT').value), b = $('vTGo');
  if (!x || savingText) return;
  savingText = b.disabled = $('vT').disabled = true;
  try { await navigator.storage?.persist?.(); await quran.saveText(x.key, x.version, p => { b.textContent = `${t('loading')} ${num(Math.round(p * 100))}%`; }); toast(t('saveDone')); }
  catch (e) { console.warn(e); toast(t('saveFail')); }
  savingText = $('vT').disabled = false; await savedTranslations(); offlineList();
}
/** Surah after surah, each one whole. Those already saved are passed over, so a stopped download goes on where it was. */
async function saveRecitation() {
  if (job) { job.ctl.abort(); return; }
  const r = voice($('vR').value), list = wanted().filter(s => !sound.isSaved(r.code, s));
  if (!list.length) return;
  const me = job = { ctl: new AbortController() };
  let end = 'saveDone'; $('vSize').textContent = t('loading'); savedState(); keepAwake();
  const bar = (i, part, note) => { const p = Math.round((i + part) / list.length * 100); $('vBar').style.setProperty('--done', p + '%'); $('vBar').setAttribute('aria-valuenow', p); $('vSize').textContent = `${num(i + 1)} ${t('offOf')} ${num(list.length)} · ${surahName(list[i])}${note}`; };
  try {
    await navigator.storage?.persist?.();
    for (const l of ['ar', 'en']) sound.reciters(l).catch(() => {});   // the names, for use offline in either language
    for (const [i, s] of list.entries()) {
      bar(i, 0, '');
      await sound.save(r.code, s, surah(s).ayahCount, { signal: me.ctl.signal, progress: (got, all) => bar(i, all ? got / all : 0, ` · ${amount(got)}${all ? ` / ${amount(all)}` : ''}`) });
      await quran.savePagesOf([s]);
      savedLists(); offlineList();
    }
  } catch (e) { console.warn(e); end = me.ctl.signal.aborted ? '' : e?.name === 'QuotaExceededError' ? 'noRoom' : 'saveFail'; }
  job = null; $('vBar').style.setProperty('--done', '0%'); if (end) toast(t(end));
  savedChanged(); keepAwake(); renew();
}
async function openSaved() {
  open($('dSaved'));
  if (!reciterList) await loadReciters();
  if (!job) { $('vR').replaceChildren(...(reciterList ?? []).map(r => new Option(`${r.name} · ${styleName(r)}`, r.code, r.code === player.reciter, r.code === player.reciter))); savedPicks(); }
  savedLists(); savedState(); savedTranslations();
}
// ---------- the library: tafsirs and books of word meanings ----------
let bookJob = null, bookTurn = 0;
const ayahCounts = () => quran.atlas.surahs().map(s => s.ayahCount);
async function openBooks() { open($('dBooks')); $('bq').value = ''; await renderBooks(); }
async function renderBooks() {
  const turn = ++bookTurn;
  if (!$('blist').childElementCount) $('blist').replaceChildren(el('p', 'empty', t('loading')));
  const [more, have, texts] = await Promise.all([library.books().catch(() => null), library.saved(), quran.savedTexts()]);
  if (turn !== bookTurn) return;
  const all = [...quran.BOOKS, ...more ?? store.get('shelf')], away = !net.online(), q = plain($('bq').value), keys = chosen(), kept = b => b.id ? have.has(b.id) : texts.has(b.key);
  const found = all.filter(b => (!away || kept(b)) && (!q || [b.title.ar, b.title.en, b.author?.ar, b.author?.en, b.short?.ar].some(x => x && plain(x).includes(q))));
  const row = b => {
    const mine = kept(b), busy = bookJob?.key === b.key, size = mine ? have.get(b.id)?.bytes : b.bytes;
    const r = item({
      title: b.title[lang], on: keys.includes(b.key), go: () => { shelve(b, !chosen().includes(b.key)); renderBooks(); },
      sub: [b.author?.[lang], b.id ? 'Quranpedia' : 'QuranEnc', mine && t('isSaved'), size && (mine ? amount(size) : `${t('approx')} ${amount(size)}`)].filter(Boolean).join(' · '),
      del: mine && !busy ? async () => { if (b.id) await library.remove(b.id); else await quran.removeText(b.key); offlineList(); netState(); renderBooks(); } : null,
    });
    r.querySelector('button').setAttribute('aria-pressed', keys.includes(b.key));
    if (!mine && !away) {
      const get = el('button', 'icon'); get.innerHTML = `<svg><use href="#i-${busy ? 'x' : 'down'}"/></svg>`; get.setAttribute('aria-label', `${t(busy ? 'cancel' : 'download')}: ${b.title[lang]}`);
      get.disabled = !!bookJob && !busy; get.onclick = () => busy ? bookJob.ctl.abort() : saveBookOf(b); r.append(get);
      if (busy) { bookJob.note = r.querySelector('small'); bookJob.note.className = 'busy'; bookJob.show(); }
    }
    return r;
  };
  const group = (name, list) => list.length ? [el('h3', '', t(name)), ...list.map(row)] : [], arabic = b => (b.lang ?? 'ar') === 'ar', top = $('blist').scrollTop;
  $('blist').replaceChildren(el('p', 'note', t(more || away ? 'booksNote' : 'needNet')), ...group('wordBooks', found.filter(b => b.words)), ...group('tafsirBooks', found.filter(b => !b.words && arabic(b))), ...group('otherBooks', found.filter(b => !b.words && !arabic(b))), ...found.length ? [] : [el('p', 'empty', t('noResults'))]);
  $('blist').scrollTop = top;
}
/** Show a book with the ayahs, or stop showing it. */
function shelve(b, on) {
  if (b.id) store.set('shelf', [...store.get('shelf').filter(x => x.key !== b.key), ...on ? [b] : []]);
  setBook(b.key, on);
}
async function saveBookOf(b) {
  if (bookJob) return;
  const free = await room();
  if (free !== null && b.bytes * 1.5 > free) { toast(t('noRoom')); return; }
  const me = bookJob = { key: b.key, ctl: new AbortController(), part: 0, show: () => { if (me.note) me.note.textContent = `${t('loading')} ${num(Math.round(me.part * 100))}%`; } }, progress = p => { me.part = p; me.show(); };
  let end = 'saveDone'; renderBooks(); keepAwake();
  try {
    await navigator.storage?.persist?.();
    if (b.id) await library.save(b.id, ayahCounts(), { progress, signal: me.ctl.signal }); else await saveBook(b.key, p => { me.ctl.signal.throwIfAborted(); progress(p); });
    if (!chosen().includes(b.key)) shelve(b, true);
  } catch (e) { console.warn(e); end = me.ctl.signal.aborted ? '' : e?.name === 'QuotaExceededError' ? 'noRoom' : 'saveFail'; }
  bookJob = null; if (end) toast(t(end));
  offlineList(); netState(); renderBooks(); keepAwake(); renew();
}
function wireSaved() {
  $('openBooks').onclick = $('sBooks').onclick = openBooks; $('sReciter').onclick = () => $('openReciters').click();
  $('dReciters').addEventListener('close', () => { $('sReciter').textContent = $('reciterName').textContent; });
  const sizes = [...document.querySelectorAll('.sizes button')];   // in Settings and over the tafsir
  const size = () => { const v = store.get('textSize') ?? (tv() ? 1.25 : 1); document.documentElement.style.setProperty('--text', v); for (const b of sizes) { b.classList.toggle('on', +b.dataset.size === v); b.setAttribute('aria-pressed', +b.dataset.size === v); } };
  for (const b of sizes) b.onclick = () => { store.set('textSize', +b.dataset.size); size(); };
  size(); $('bq').oninput = renderBooks;
  $('dBooks').addEventListener('close', () => { if ($('dTafsir').open) openTafsir(); });
  $('openSaved').onclick = openSaved; $('vGo').onclick = saveRecitation; $('vTGo').onclick = saveTranslation;
  $('vR').onchange = $('vPick').onchange = savedState;
  for (const b of $('vWhat').children) b.onclick = () => { what = b.dataset.what; savedPicks(); savedState(); };
}
/**
 * The app always runs its latest version. A new one is fetched in the background and takes over by itself at a quiet
 * moment: behind the loading screen, on the closed mushaf, or while the app is out of sight.
 */
let fresh = null, stale = false, asleep = 0;
const quiet = () => !player?.playing && !player?.loading && !downloading && !job && !bookJob && !savingText && !document.querySelector('dialog[open]')
  && (!$('splash').classList.contains('gone') || document.hidden || (book.closed && !book.turn));
function renew() {
  if (!(stale || fresh) || !quiet()) return;
  if (!stale) { fresh.postMessage('activate'); return; }        // answered by controllerchange
  stale = false;
  try {
    if (book) sessionStorage.setItem('quran3d.open', JSON.stringify({ open: !book.closed, now: player.now, repeat: player.repeat, picked, asked, selected, hifz, shown: [...shown] }));
  } catch { /* private mode */ }
  location.reload();
}
function worker() {
  if (!('serviceWorker' in navigator)) return;
  let had = !!navigator.serviceWorker.controller;   // false only until the first install is in charge
  navigator.serviceWorker.addEventListener('controllerchange', () => { fresh = null; if (had) { stale = true; renew(); } had = true; });
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const found = () => { if (reg.waiting && reg.active) { fresh = reg.waiting; renew(); } };
    const watch = () => reg.installing?.addEventListener('statechange', found);
    found(); watch();                                           // it can already be on its way
    reg.addEventListener('updatefound', watch);
    // An app that stays open looks again when it comes back into view.
    asleep = Date.now();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && net.online() && Date.now() - asleep > 1200000) { asleep = Date.now(); reg.update().catch(() => {}); } });
  }).catch(e => console.warn('service worker', e));
  document.addEventListener('visibilitychange', renew);
  document.addEventListener('close', () => setTimeout(renew), true);   // a panel was closed
}

const wirdState = () => { $('sWird').textContent = wirdUi.summary(reading()?.id ?? 'main') || t('choose'); };
function openSettings() {
  $('closeBook').hidden = book.closed; $('sReciter').textContent = $('reciterName').textContent;
  wirdState(); translationSettings(); $('ver').textContent = `${t('dataVer')}: ${quran.dataVersion()}`; open($('dSettings'));
  return offlineList();
}
/** What's new, read from CHANGELOG.md: "## date", then "### language", then "- line". */
async function openNews() {
  open($('dNews'));
  try {
    const text = await net.request('CHANGELOG.md').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }), out = [];
    for (const day of text.split(/^## /m).slice(1)) {
      const part = day.split(/^### /m).find(p => p.startsWith(lang === 'ar' ? 'العربية' : 'English')), list = el('ul');
      if (!part) continue;
      list.append(...[...part.matchAll(/^- (.+)$/gm)].map(m => el('li', '', m[1])));
      out.push(el('h3', '', new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-ca-gregory' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(day.slice(0, 10)))), list);
    }
    $('newsList').replaceChildren(...out);
  } catch (e) { console.warn(e); $('newsList').replaceChildren(el('p', 'empty', t('needNet'))); }
}
// ---------- TV remote: arrows and OK only ----------
const tv = () => androidTv || /\bTV\b|SmartTV|GoogleTV|BRAVIA|\bAFT|Tizen|Web0S/i.test(navigator.userAgent) || matchMedia('(any-pointer: none)').matches;
const reachable = boxes => boxes.flatMap(b => [b, ...b.querySelectorAll('*')]).filter(x => x.matches('button,a[href],input,select,summary') && !x.disabled && !x.closest('[inert]') && (x.tagName === 'SUMMARY' || !x.closest('details:not([open])')) && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
/** Focus the nearest control in that direction. */
function moveFocus(from, all, dx, dy, side = 2) {
  const mid = r => [(r.left + r.right) / 2, (r.top + r.bottom) / 2], a = from.getBoundingClientRect(), [ax, ay] = mid(a);
  let best = null, least = Infinity;
  for (const x of all) {
    if (x === from) continue;
    const r = x.getBoundingClientRect(), [bx, by] = mid(r), ahead = dx ? (bx - ax) * dx : (by - ay) * dy;
    if (ahead < 4) continue;
    const aside = dx ? Math.max(0, r.top - a.bottom, a.top - r.bottom) * 6 + Math.abs(by - ay) * 0.3 : Math.max(0, r.left - a.right, a.left - r.right) * side + Math.abs(bx - ax) * 0.1;
    if (ahead + aside < least) { least = ahead + aside; best = x; }
  }
  best?.focus();
}
/** Up and down in a panel: to the next control when it is near, else through the text, so that a long tafsir can be read. */
function moveInPanel(now, panel, dy) {
  const all = reachable([panel]), box = panel.querySelector('.scroll,.list');
  if (!box || (dy > 0 ? box.scrollTop + box.clientHeight >= box.scrollHeight - 2 : box.scrollTop <= 0)) { moveFocus(now, all, 0, dy, 0.1); return; }
  const v = box.getBoundingClientRect(), within = more => all.filter(x => { const r = x.getBoundingClientRect(); return box.contains(x) && x !== now && r.bottom > v.top + 4 - more && r.top < v.bottom - 4 + more; });
  const r = now.getBoundingClientRect(), left = box.contains(now) && (r.bottom < v.top || r.top > v.bottom);   // the text was scrolled away from the control
  if (left) (dy > 0 ? within(0)[0] : within(0).at(-1))?.focus({ preventScroll: true }); else moveFocus(now, within(v.height * 0.3), 0, dy, 0.1);   // row by row, wherever the control of a row stands
  if (left || document.activeElement === now) box.scrollBy({ top: dy * v.height * 0.6, behavior: reduced.matches ? 'auto' : 'smooth' });
}
/**
 * With only a remote every control can be reached. On the mushaf, left and right turn the page, up and down go to the bars, and OK
 * opens the ayah menu, where up and down choose the ayah. True when the key was used.
 */
function remote(e) {
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0], now = document.activeElement, panel = now?.closest('dialog[open]') ?? panels().at(-1);   // the one on top holds the focus
  const ok = e.key === 'Enter', arrow = dx || dy;
  if (panel) {
    if (ok && now.tagName === 'SELECT') { try { now.showPicker(); return true; } catch { return false; } }
    if (!arrow || (dx && now.tagName === 'INPUT' && now.type !== 'checkbox')) return false;
    if (dy) moveInPanel(now, panel, dy); else moveFocus(now, reachable([panel]), dx, 0);
    return true;
  }
  if (book.cinema) return false;
  if (book.closed) { if (!arrow) return false; if ($('cover').contains(now) || $('reel').contains(now)) moveFocus(now, reachable([$('cover'), $('reel')]), dx, dy); else $('openBook').focus(); return true; }
  if (document.body.classList.contains('bare') && dy) { bare(false); return true; }
  if ($('ayahBar').contains(now)) { if (dx) moveFocus(now, reachable([$('ayahBar')]), dx, 0); return !!dx; }   // up and down: stepAyah
  const top = $('top').contains(now), low = $('player').contains(now) || now === $('view3d'), chip = now === $('follow');
  if (top || low || chip) {
    if (dx) moveFocus(now, reachable(top ? [$('top')] : low ? [$('player'), $('view3d')] : []), dx, 0);
    else if (dy) { if (top ? dy < 0 : low && dy > 0) return true; if (chip && dy > 0) $(noSound() ? 'openIndex' : 'playPause').focus(); else now.blur(); }
    return !!arrow;
  }
  if (dy < 0) $('openIndex').focus();
  else if (dy > 0) (!$('follow').hidden ? $('follow') : reachable([$('player'), $('view3d')]).find(x => x.id === 'playPause') ?? $('view3d')).focus();
  else if (ok && (now === document.body || !now)) stepAyah(0);
  else return false;
  return true;
}

// ---------- start ----------
function wire() {
  $('openIndex').onclick = () => openIndex(false); $('openSearch').onclick = () => openIndex(true);
  $('q').oninput = onSearch; $('rq').oninput = renderReciters;
  for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => { tab = b.dataset.tab; $('q').value = ''; renderIndex(); };
  document.querySelector('[role=tablist]').onkeydown = e => {
    const all = [...document.querySelectorAll('[data-tab]')], d = { ArrowRight: 1, ArrowLeft: -1 }[e.key] * (lang === 'ar' ? -1 : 1), to = all[(all.indexOf(e.target) + d + all.length) % all.length];
    if (d) { e.preventDefault(); to.click(); to.focus(); }
  };
  $('pageSlider').oninput = e => { const n = +e.target.value; $('pageLabel').textContent = `${t('page')} ${num(n)} · ${surahName(firstAyah(n)[0])}`; };
  $('pageSlider').onchange = e => userGo(+e.target.value);
  $('next').onclick = () => userStep(1); $('prev').onclick = () => userStep(-1);
  $('bookmark').onclick = () => toggleMark({ page: marked() ?? book.page });
  $('night').onclick = () => setTheme(theme === 'night' ? store.get('dayTheme') ?? 'light' : 'night');
  $('hide').onclick = toggleHifz; $('follow').onclick = () => { following = true; onAyah(); };
  $('openSettings').onclick = document.querySelector('.settings').onclick = openSettings;
  $('abPlay').onclick = () => playFrom(selected); $('abLoop').onclick = () => startRepeat(selected, selected, 0);
  $('abTafsir').onclick = openTafsir; $('sTr').onchange = e => setTranslation(e.target.value);
  for (const b of document.querySelectorAll('.news')) b.onclick = openNews;
  for (const b of document.querySelectorAll('.notice')) b.onclick = () => open($('dNotice'));
  $('tLang').onclick = () => { $('dTafsir').close(); $('openSettings').click(); $('sTr').scrollIntoView({ block: 'center' }); $('sTr').focus(); };
  $('abClose').onclick = () => select(null);
  $('abMark').onclick = () => toggleMark({ page: quran.atlas.pageOf(...selected), s: selected[0], a: selected[1] });
  $('abCopy').onclick = async () => {
    const [s, a] = selected;
    try { const d = await quran.index(); await navigator.clipboard.writeText(`﴿${d.byKey.get(`${s}:${a}`)[3]}﴾ [${surah(s).arabic}: ${arNum(a)}]`); toast(t('copied')); } catch (e) { console.warn(e); }
  };
  $('playPause').onclick = playPause; $('nextAyah').onclick = () => { following = true; player.skip(1); }; $('prevAyah').onclick = () => { following = true; player.skip(-1); };
  $('openReciters').onclick = () => { $('rq').value = ''; open($('dReciters')); renderReciters(); };
  $('openRepeat').onclick = openRepeat; $('cinema').onclick = startCinema; $('cineStop').onclick = stopCinema;
  $('rS').onchange = () => fillRepeat($('rS').value, 1, surah(+$('rS').value).ayahCount);
  for (const b of document.querySelectorAll('[data-range]')) b.onclick = () => {
    const [s, a] = startAt();
    if (b.dataset.range === 'ayah') fillRepeat(s, a, a);
    if (b.dataset.range === 'surah') fillRepeat(s, 1, surah(s).ayahCount);
    if (b.dataset.range === 'page') { const r = quran.atlas.pageRange(quran.atlas.pageOf(s, a)); fillRepeat(s, r.first[0] === s ? r.first[1] : 1, r.last[0] === s ? r.last[1] : surah(s).ayahCount); }
  };
  $('rStart').onclick = () => {
    const s = +$('rS').value, max = surah(s).ayahCount, a = +$('rA').value, b = +$('rB').value, good = n => Number.isInteger(n) && n >= 1 && n <= max;
    if (!good(a) || !good(b) || b < a) { toast(t(good(a) && good(b) ? 'rangeOrder' : 'rangeMax').replace('{n}', num(max))); $(good(a) ? 'rB' : 'rA').focus(); return; }
    $('dRepeat').close(); startRepeat([s, a], [s, b], +$('rN').value);
  };
  $('rStop').onclick = () => { player.setRepeat(null); $('dRepeat').close(); };
  for (const b of $('themes').children) b.onclick = () => setTheme(b.dataset.theme);
  for (const b of $('langs').children) b.onclick = () => { lang = b.dataset.lang; store.set('lang', lang); applyLang(); applyTheme(); onPage(); nowAyah(); if (selected) $('ayahRef').textContent = refText(...selected); loadReciters(); legend(); translationSettings(); offlineList(); netState(); wirdUi.language(); wirdState(); };
  $('sTurn').checked = store.get('turn3d'); $('sTurn').onchange = e => { store.set('turn3d', e.target.checked); book.turn3d = e.target.checked; };
  $('sTajweed').onchange = e => setTajweed(e.target.checked);
  $('sAwake').checked = store.get('keepAwake'); $('sAwake').onchange = e => { store.set('keepAwake', e.target.checked); keepAwake(); };
  $('sSpeed').value = store.get('speed'); $('sSpeed').onchange = e => { store.set('speed', +e.target.value); player.setRate(+e.target.value); };
  $('sSleep').onchange = e => setSleep(+e.target.value);
  $('zIn').onclick = () => book.setZoom(book.goal.zoom * 1.3); $('zOut').onclick = () => book.setZoom(book.goal.zoom / 1.3);
  $('offline').onclick = downloadMushaf; wireSaved();
  $('openBook').onclick = () => book.open(); $('closeTop').onclick = () => book.close(); $('closeBook').onclick = () => { $('dSettings').close(); book.close(); };
  $('view3d').onclick = () => { book.setView3d(!book.view3d); store.set('view3d', book.view3d); $('view3d').setAttribute('aria-pressed', book.view3d); };
  $('sClosed').checked = store.get('startClosed'); $('sClosed').onchange = e => store.set('startClosed', e.target.checked);
  $('net').onclick = switchNet; addEventListener('online', netState); addEventListener('offline', netState); netState();
  $('full').hidden = !document.documentElement.requestFullscreen || standalone;
  $('full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  document.addEventListener('visibilitychange', keepAwake);
  navigator.serviceWorker?.addEventListener('message', e => { if (e.data === 'wird') toWird(); });
  addEventListener('hashchange', () => { if (location.hash === '#wird') { linkedPage(); toWird(); return; } const n = linkedPage(); if (n) userGo(n); });
  addEventListener('mousemove', e => { if (document.body.classList.contains('bare') && !book.touched && (e.clientY < 60 || e.clientY > innerHeight - 60)) bare(false); });
  addEventListener('keydown', e => {
    if (e.key === 'Tab') { bare(false); return; }
    if (!e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && tv() && remote(e)) { e.preventDefault(); return; }
    if (document.querySelector('dialog[open]') || /INPUT|SELECT/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openIndex(true); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (book.cinema) {   // Enter presses the button that covers the screen
      const c = { ' ': playPause, Escape: stopCinema, ArrowDown: () => player.skip(1), ArrowLeft: () => player.skip(1), ArrowUp: () => player.skip(-1), ArrowRight: () => player.skip(-1) }[e.key] ?? (e.code === 'KeyM' && stopCinema);
      if (c) { e.preventDefault(); c(); }
      return;
    }
    const onButton = e.target.closest?.('button,a');
    if (book.closed) {   // the cover: open, look up, night, full screen
      if ((e.key === ' ' || e.key === 'Enter') && !onButton) { e.preventDefault(); book.open(); return; }
      if (!['ArrowLeft', 'PageDown', 'Home', 'End', '/'].includes(e.key) && !['KeyC', 'KeyN', 'KeyF', 'KeyM'].includes(e.code)) return;
    }
    const k = {
      ArrowLeft: () => userStep(1), PageDown: () => userStep(1), ArrowRight: () => userStep(-1), PageUp: () => userStep(-1), Home: () => userGo(1), End: () => userGo(604),
      ArrowDown: () => stepAyah(1), ArrowUp: () => stepAyah(-1), Escape: () => { select(null); bare(false); }, '/': () => openIndex(true), '+': () => book.setZoom(book.goal.zoom * 1.3), '=': () => book.setZoom(book.goal.zoom * 1.3), '-': () => book.setZoom(book.goal.zoom / 1.3), 0: () => book.setZoom(1),
    }[e.key] ?? { KeyN: () => $('night').click(), KeyB: () => $('bookmark').click(), KeyL: openRepeat, KeyM: startCinema, KeyH: () => bare(!document.body.classList.contains('bare')), KeyF: () => $('full').click(), KeyV: () => $('view3d').click(), KeyC: () => book.closed ? book.open() : book.close() }[e.code];
    if (e.key === ' ' && !onButton) { e.preventDefault(); playPause(); } else if (k) { e.preventDefault(); k(); }
  });
}

/** From the reminder: today's wird, whatever was open. */
function toWird() { for (const d of panels()) d.close(); if (book.cinema) stopCinema(); wirdUi.openToday(); }
/** A link such as #p=255 opens that page once; then the address is clean again. */
function linkedPage() {
  const n = +location.hash.match(/^#p=(\d+)$/)?.[1];
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  return n >= 1 && n <= quran.PAGES ? n : 0;
}
/** The bar on the loading screen. Waits until it is painted, because the steps after it keep the device busy. */
function loaded(part) {
  $('load').style.setProperty('--done', part); $('load').setAttribute('aria-valuenow', Math.round(part * 100));
  return new Promise(r => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 100); });
}
/** After the app renewed itself in the background, everything is found as it was left. */
function reopened() {
  try { const was = JSON.parse(sessionStorage.getItem('quran3d.open')); sessionStorage.removeItem('quran3d.open'); return was === 1 ? { open: true } : was; } catch { return null; }
}
async function start() {
  $('slow').remove();
  document.documentElement.classList.toggle('tv', tv()); applyLang(); applyTheme(); worker();
  // Fonts are waited for a moment only; a missing one must not stop the mushaf.
  const fonts = Promise.allSettled([document.fonts.load('600 20px "IBM Plex Sans Arabic"', 'سورة ٠١٢'), document.fonts.load('600 20px "IBM Plex Sans Arabic"', 'A1'), document.fonts.load('100px "Amiri Quran"', 'القرآن الكريم')]);
  loaded(0.15); let ready = 0; const step = () => loaded(++ready === 1 ? 0.3 : 0.45);
  await Promise.all([quran.init().then(step), Promise.race([fonts, new Promise(r => setTimeout(r, 5000))]).then(step)]);
  player = new Player({ ayahCount: n => surah(n).ayahCount });
  player.reciter = store.get('reciter'); player.setRate(store.get('speed'));
  player.label = ([s, a]) => ({ title: refText(s, a), artist: $('reciterName').textContent });
  const was = reopened(), wirdCall = location.hash === '#wird', page = linkedPage() || store.get('page');
  book = new Book($('book'), { page, draw, theme: THEMES[theme], turn3d: store.get('turn3d') && !reduced.matches, view3d: store.get('view3d'), closed: store.get('startClosed') && !was?.open });
  book.addEventListener('closed', () => setTimeout(renew, 1500)); player.addEventListener('state', () => { if (!player.playing) setTimeout(renew, 1500); });
  const covered = on => { document.body.classList.toggle('closed', on); if (on) { select(null); coverText(); } };
  book.addEventListener('opening', () => covered(false)); book.addEventListener('closed', () => covered(true)); book.addEventListener('closing', () => { select(null); if (player.playing) player.pause(); });
  // Opening and closing hide the button that was used, so the focus moves on.
  const lost = () => document.activeElement === document.body || getComputedStyle(document.activeElement).visibility === 'hidden' || $('cover').contains(document.activeElement);
  book.addEventListener('opened', () => setTimeout(() => { if (!book.closed && lost()) focusBar(); }, 100));
  book.addEventListener('closed', () => setTimeout(() => { if (book.closed && !document.querySelector('dialog[open]')) $('openBook').focus(); }, 100));
  $('view3d').setAttribute('aria-pressed', book.view3d);
  const insets = () => book.setInsets($('top').offsetHeight, $('player').offsetHeight);
  insets(); addEventListener('resize', insets); document.fonts.ready.then(insets);
  book.addEventListener('page', onPage); book.addEventListener('drawn', () => { if (selected) { book.reveal(selected); placeBar(); } if (!book.missing) hush(); }); book.addEventListener('tap', e => onTap(e.detail));
  let again;
  book.addEventListener('pageerror', e => {
    if (book.visiblePages().includes(e.detail)) pageFailed();
    clearTimeout(again); again = setTimeout(() => { if (net.online() && book.failed.size) book.retry(); }, 20000);
  });
  book.addEventListener('released', () => { if (player.playing && following) onAyah(); });
  // Zooming keeps following the recitation. Moving the page by hand, or turning it, stops that.
  book.addEventListener('moved', () => { if (player.playing) { following = held = false; updateFollow(); } });
  player.addEventListener('ayah', onAyah); player.addEventListener('word', onWord); player.addEventListener('state', onState); player.addEventListener('state', soundState);
  player.addEventListener('failed', () => { stopCinema(); toast(t(net.online() || !sound.savedList().size ? 'audioError' : 'notSaved')); }); player.addEventListener('repeatdone', () => { stopCinema(); toast(t('repeatDone')); });
  player.audio.addEventListener('timeupdate', driftCinema); book.addEventListener('closing', stopCinema);
  document.addEventListener('fullscreenchange', () => { if (wentFull && !document.fullscreenElement) stopCinema(); });   // Esc or Back left the full screen
  player.addEventListener('fallback', e => { if (!player.told) { player.told = true; toast(t(e.detail.sameReciter ? 'fallbackSame' : 'fallbackOther')); } });
  wird.init(quran.atlas); quran.index().then(d => wird.setLengths(d.ayahs)).catch(() => {});
  wirdUi = createWird({
    t, num, digits, el, open, toast, surahName, refText, firstAyah, go: goWird, goPage: n => { leaveReading(n); goPage(n); }, select, selected: () => selected, active: () => String(reading()?.id ?? 'main'), reading: beingRead,
    changed: () => { if (book.closed) coverText(); else onPage(); if ($('dSettings').open) wirdState(); },
  });
  wire();
  if (was) {
    player.now = was.now ?? null; player.repeat = was.repeat ?? null; picked = !!was.picked; asked = was.asked ?? null;
    if (was.hifz) { hifz = true; shown = new Set(was.shown); $('hide').setAttribute('aria-pressed', true); }
  }
  onPage(); loadReciters(); covered(book.closed); layered();
  sound.readSaved().then(soundState);
  setTimeout(renewDownloads, 8000); addEventListener('online', () => setTimeout(renewDownloads, 8000));
  if (was) { if (was.selected && !book.closed) select(was.selected); nowAyah(); marks(); onState(); }
  if (store.get('tajweed') && !net.online()) setTajweed(true, true);   // online, netState() has asked already
  const gone = () => { $('splash').classList.add('gone'); if (wirdCall) toWird(); };
  const drawn = book.closed ? null : new Promise(r => { book.addEventListener('drawn', r, { once: true }); setTimeout(r, 6000); });
  await loaded(0.7);
  Promise.all([book.test(n => loaded(0.7 + 0.25 * n)), drawn]).then(() => loaded(1)).then(gone);
  if (net.online()) visits.visit().then(visitsText).catch(e => console.warn(e));
  if (net.online()) quran.checkForUpdate().then(v => { if (v) book.redraw(); }).catch(() => {});
  // For checks from the browser console.
  globalThis.quran3d = { book, player, quran, wird };
}
start().catch(e => {
  console.error(e);
  const again = el('button', 'wide', t('retry')); again.onclick = () => location.reload();
  $('load').hidden = true; $('splashText').className = ''; $('splashText').textContent = t(/webgl/i.test(e?.message) ? 'noWebgl' : 'startError'); $('splashText').after(again);
});
