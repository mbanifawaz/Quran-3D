// The panel of the daily reading, its buttons on the closed mushaf, and the line that fills while reading.
import * as wird from './wird.js';
import * as store from './store.js';
import * as reminder from './reminder.js';

const $ = id => document.getElementById(id), DAYS = [7, 10, 15, 20, 30, 40, 60, 90, 120, 180, 365];
let x, which = 'main', amount = 5, month = null;   // x: what main.js lends, see createWird
const ar = () => document.documentElement.lang === 'ar';
/** ٣ صفحات but ١٢ صفحة: in Arabic the word follows the number. */
function counted(n, one, two, few, many) {
  if (n === 1) return x.t(one);
  if (ar() && n === 2) return x.t(two);
  return `${x.digits(n)} ${x.t(Number.isInteger(n) && (n % 100 >= 3 && n % 100 <= 10) ? few : many)}`;
}
const pages = n => counted(n, 'page1', 'page2', 'pageFew', 'pageMany'), days = n => counted(n, 'day1', 'day2', 'dayFew', 'dayMany');
const date = (key, how = { day: 'numeric', month: 'long', year: 'numeric' }) => new Intl.DateTimeFormat(ar() ? 'ar-EG-u-ca-gregory' : 'en-GB', how).format(wird.dateOf(key));
const span = (a, b) => a === b ? `${x.t('page')} ${x.num(a)}` : `${x.t('pagesFrom')} ${x.num(a)} ${x.t('to')} ${x.num(b)}`;
const nameOf = id => id === 'main' ? '' : store.get('readings').find(r => String(r.id) === id)?.name ?? '';

/** Today's portion in words: {title, left}. */
function today(p) {
  if (p.finished) return { title: x.t('khatmaDone'), left: '' };
  const { left } = wird.progress(p), { from, to } = p.today;
  return { title: left ? span(Math.max(p.next, from), to) : x.t('wirdDone'), left: left ? `${x.t('left')} ${pages(left)}` : '' };
}
/** What the plan is: "5 pages a day", or "Khatma by 28 January". */
function summary(p) {
  if (!p) return '';
  if (p.kind === 'khatma') return p.finished ? x.t('khatmaDone') : `${x.t('khatmaBy')} ${date(p.end)}`;
  return `${p.unit === 'page' ? pages(p.n) : `${x.num(p.n)} × ${x.t('u_' + p.unit)}`} ${x.t('daily')}`;
}
/** A button of the closed mushaf. */
function chip(icon, text, go, done) {
  const k = x.el('button', done ? 'wird done' : 'wird'), i = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', icon); i.append(u); k.append(i, x.el('span', '', text)); k.onclick = go;
  return k;
}

export function createWird(lent) {
  x = lent;
  const act = f => { const undo = wird.snapshot(), r = f(); return { r, undo: () => { undo(); refresh(); } }; };
  const refresh = () => { line(); remind(); x.changed(); if ($('dWird').open) render(); };
  const say = r => { if (r) x.toast(x.t(r === 'khatma' ? 'khatmaDone' : 'wirdDone')); };

  /** The thin line under the top bar, and the words beside the page number. */
  function line() {
    const p = wird.plan(x.active()), show = !!p && !p.finished, { total, left } = show ? wird.progress(p) : {};
    $('wLine').hidden = $('abWird').hidden = !show;
    if (show) $('wLine').style.setProperty('--done', `${100 * (total - left) / total}%`);
  }
  const where = () => { const p = wird.plan(x.active()); if (!p || p.finished) return ''; const { total, left } = wird.progress(p); return ` · ${x.t('wird')} ${x.num(total - left)}/${x.num(total)}`; };

  /** Buttons for the closed mushaf: each plan, then al-Kahf and al-Mulk in their time. */
  function chips() {
    const plans = Object.keys(wird.plans()).map(id => [id, wird.plan(id)]).filter(([id, p]) => !p.finished && (id === 'main' || nameOf(id)));
    const open = ([, p]) => wird.progress(p).left > 0;
    return [...plans.sort((a, b) => open(b) - open(a)).slice(0, 4).map(([id, p]) => {
      const w = today(p), done = !w.left;
      return chip(done ? '#i-check' : '#i-book', `${nameOf(id) || x.t('wird')} · ${w.title}${w.left ? ` · ${w.left}` : ''}`, () => done ? openPanel(id) : x.go(id), done);
    }), ...Object.keys(wird.FIXED).flatMap(name => {
      const left = wird.fixedLeft(name);
      return left?.length ? [chip('#i-book', `${x.t('surah')} ${x.surahName(wird.FIXED[name])} · ${x.t('left')} ${pages(left.length)}`, () => x.goPage(left[0]))] : [];
    })];
  }

  // ---------- the panel ----------
  const kind = () => $('wKind').querySelector('.on').dataset.kind;
  const setKind = k => { for (const b of $('wKind').children) { b.classList.toggle('on', b.dataset.kind === k); b.setAttribute('aria-pressed', b.dataset.kind === k); } };
  const end = () => $('wDays').value === 'date' ? $('wEnd').value : wird.addDays(wird.dayKey(), $('wDays').value - 1);
  const place = () => which === 'main' ? store.get('page') : store.get('readings').find(r => String(r.id) === which)?.page ?? 1;
  const from = () => ({ start: 1, here: place(), keep: wird.plan(which)?.next })[$('wFrom').value] ?? 1;
  const choice = () => ({ kind: kind(), unit: $('wUnit').value, n: amount, end: kind() === 'khatma' ? end() : null });
  /** The choices as they are now, with what they come to. */
  function choices() {
    const khatma = kind() === 'khatma', c = choice(), good = !khatma || (c.end && c.end >= wird.dayKey());
    $('wAmount').hidden = khatma; $('wKhatma').hidden = !khatma; $('wEndRow').hidden = $('wDays').value !== 'date';
    $('wN').textContent = x.num(amount); $('wSave').disabled = !good;
    if (!good) { $('wPace').textContent = x.t('dateLater'); return; }
    const n = wird.pace(c, from()), rest = wird.LAST - from() + 1, last = wird.addDays(wird.dayKey(), Math.ceil(rest / n) - 1);
    $('wPace').textContent = khatma ? `${x.t('nearly')} ${pages(n)} ${x.t('daily')} · ${date(c.end)} · ${days(wird.daysBetween(wird.dayKey(), c.end) + 1)}` : `${x.t('nearly')} ${pages(n)} ${x.t('daily')} · ${x.t('endsAbout')} ${date(last)}`;
  }
  function form(p) {
    setKind(p?.kind ?? 'amount'); $('wUnit').value = p?.unit ?? 'page'; amount = p?.kind === 'amount' ? p.n : 5;
    const left = p?.end ? wird.daysBetween(wird.dayKey(), p.end) + 1 : 30;
    $('wDays').value = DAYS.includes(left) ? left : 'date'; $('wEnd').min = wird.dayKey(); $('wEnd').value = p?.end && left > 0 ? p.end : wird.addDays(wird.dayKey(), 29);
    const keep = p && !p.finished, opts = [...keep ? [['keep', `${x.t('fromKeep')} (${x.num(p.next)})`]] : [], ['start', x.t('fromStart')], ['here', `${x.t('fromHere')} (${x.num(place())})`]];
    $('wFrom').replaceChildren(...opts.map(([v, s]) => { const o = x.el('option', '', s); o.value = v; return o; }));
    $('wFrom').value = keep ? 'keep' : p?.finished || place() === 1 ? 'start' : 'here';
    $('wSave').textContent = x.t(p ? 'saveWird' : 'startWird'); $('wStop').hidden = !p;
    choices();
  }
  function oldTime() {
    const was = store.get('reminded'), [h, m] = (was ?? '0:0').split(':').map(Number);
    $('wOld').hidden = !was || was === store.get('remindAt');
    $('wOld').textContent = x.t('oldTime').replace('{t}', new Intl.DateTimeFormat(ar() ? 'ar-EG' : 'en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(2026, 0, 1, h, m)));
  }
  function render(fresh) {
    const p = wird.plan(which), list = store.get('readings');
    $('wWhichRow').hidden = !list.length;
    $('wWhich').replaceChildren(...[['main', x.t('mainReading')], ...list.map(r => [String(r.id), r.name])].map(([v, s]) => { const o = x.el('option', '', s); o.value = v; return o; })); $('wWhich').value = which;
    $('wCard').hidden = !p;
    if (p) {
      const w = today(p), { total, left } = wird.progress(p), late = p.kind === 'khatma' && !p.finished && p.end < wird.dayKey();
      $('wToday').textContent = w.left ? `${x.t('wirdToday')}: ${w.title}` : w.title; $('wLeft').textContent = [w.left, summary(p)].filter(Boolean).join(' · ');
      $('wAt').textContent = p.finished ? '' : late ? x.t('dateOver') : `${p.mark ? `${x.t('stoppedAt')} ${x.refText(...p.mark)}` : `${x.t('placeAt')} ${x.num(p.next)} · ${x.surahName(x.firstAyah(p.next)[0])}`}`;
      $('wBar').style.setProperty('--done', `${100 * (total - left) / total}%`); $('wBar').setAttribute('aria-valuenow', Math.round(100 * (total - left) / total));
      $('wGo').hidden = !!p.finished; $('wGo').textContent = x.t(left ? 'goWird' : 'readMore'); $('wDone').hidden = !left;
    }
    if (fresh) { form(p); $('wEdit').open = !p || !!p.finished; $('wEditName').textContent = x.t(p ? 'editWird' : 'newWird'); }
    for (const b of document.querySelectorAll('[data-fixed]')) b.checked = wird.fixed(b.dataset.fixed).on;
    oldTime(); remindState(); calendar();
  }
  /** One month of the days that were read. */
  function calendar() {
    const now = wird.dayKey(); month ??= now.slice(0, 7);
    const log = wird.days(), first = wird.dateOf(month + '-01'), n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(), lead = ar() ? (first.getDay() + 1) % 7 : first.getDay();   // the week starts on Saturday in Arabic
    $('hMonth').textContent = date(month + '-01', { month: 'long', year: 'numeric' }); $('hNext').disabled = month >= now.slice(0, 7);
    const names = Array.from({ length: 7 }, (_, i) => date(wird.addDays(ar() ? '2026-01-03' : '2026-01-04', i), { weekday: 'narrow' }));
    let sum = 0, count = 0;
    $('hGrid').replaceChildren(...names.map(s => x.el('i', '', s)), ...Array.from({ length: lead }, () => x.el('span')), ...Array.from({ length: n }, (_, i) => {
      const key = `${month}-${String(i + 1).padStart(2, '0')}`, r = log[key] ?? 0, d = x.el('span', (r ? 'read' : '') + (key === now ? ' now' : ''), x.num(i + 1));
      if (r) { sum += r; count++; d.append(x.el('small', '', x.num(r))); d.setAttribute('aria-label', `${date(key)}: ${pages(r)}`); d.setAttribute('role', 'img'); }
      return d;
    }));
    $('hSum').textContent = count ? `${days(count)} · ${pages(sum)}` : x.t('noDays');
    const k = wird.khatmas();
    $('hKhatmas').replaceChildren(...k.map(h => x.el('li', '', `${h.name || x.t('khatma')}: ${date(h.from)} – ${date(h.to)}`))); $('hKhatmasName').hidden = !k.length;
  }
  function openPanel(id = x.active()) { which = String(id); month = null; render(true); x.open($('dWird')); $('dWird').querySelector('.scroll').scrollTop = 0; }

  $('wDays').replaceChildren(...DAYS.map(n => { const o = x.el('option'); o.value = n; return o; }), Object.assign(x.el('option'), { value: 'date' }));
  function language() {
    for (const o of $('wDays').options) o.textContent = o.value === 'date' ? x.t('pickDate') : days(+o.value);
    if ($('dWird').open) render(true);
    if (ready) remind();
  }
  let ready = false;
  for (const b of $('wKind').children) b.onclick = () => { setKind(b.dataset.kind); choices(); };
  for (const id of ['wUnit', 'wDays', 'wEnd', 'wFrom']) $(id).onchange = choices;
  $('wLess').onclick = () => { amount = Math.max(1, amount - 1); choices(); }; $('wPlus').onclick = () => { amount = Math.min(60, amount + 1); choices(); };
  $('wWhich').onchange = e => { which = e.target.value; render(true); };
  $('wSave').onclick = () => {
    const { undo } = act(() => wird.setPlan(which, choice(), from()));
    render(true); refresh(); $('dWird').querySelector('.scroll').scrollTop = 0; $('wGo').focus(); x.toast(x.t('wirdSaved'), x.t('undo'), () => { undo(); if ($('dWird').open) render(true); });
  };
  $('wStop').onclick = () => { const { undo } = act(() => wird.removePlan(which)); render(true); refresh(); x.toast(x.t('wirdStopped') + (store.get('reminded') ? `. ${x.t('alsoCalendar')}` : ''), x.t('undo'), () => { undo(); if ($('dWird').open) render(true); }); };
  $('wGo').onclick = () => x.go(which);
  $('wDone').onclick = () => { const { r, undo } = act(() => wird.finishToday(which, nameOf(which))); refresh(); $('wGo').focus(); x.toast(x.t(r === 'khatma' ? 'khatmaDone' : 'wirdDone'), x.t('undo'), undo); };
  for (const b of document.querySelectorAll('[data-fixed]')) b.onchange = () => { wird.setFixed(b.dataset.fixed, b.checked); refresh(); };
  const step = d => { const m = wird.dateOf(month + '-01'); m.setMonth(m.getMonth() + d); month = wird.dayKey(m).slice(0, 7); calendar(); };
  $('hPrev').onclick = () => step(-1); $('hNext').onclick = () => step(1);

  // ---------- the reminder ----------
  /** Plans that still run, by name; the general one has no name. */
  const running = () => Object.keys(wird.plans()).filter(id => id === 'main' || nameOf(id)).map(id => [id, wird.plan(id)]).filter(([, p]) => !p.finished);
  function wanted() {
    const all = running(), done = all.every(([, p]) => !wird.progress(p).left);
    return { active: all.length > 0, time: store.get('remindAt'), from: done ? wird.addDays(wird.dayKey(), 1) : null };   // finished today: from tomorrow on
  }
  /** Tell the server and leave the words for the notification. Quick when nothing changed. */
  async function remind() {
    if (!reminder.able()) return;
    const all = running(), title = x.t('noteTitle'), todo = all.filter(([, p]) => wird.progress(p).left);
    const words = todo.map(([id, p]) => { const w = today(p); return `${all.length > 1 ? `${nameOf(id) || x.t('mainReading')}: ` : ''}${w.title} · ${w.left}`; });
    reminder.keepNote({ lang: ar() ? 'ar' : 'en', day: wird.dayKey(), today: { title, body: words.join('\n') || x.t('wirdDone') }, later: { title, body: x.t('noteBody') } });
    await reminder.sync(wanted()); remindState();
  }
  const iphone = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function remindState(busy) {
    const on = reminder.isOn(), can = reminder.able();
    $('wRemind').checked = on || !!busy; $('wRemind').disabled = !can || !!busy;
    $('wState').textContent = x.t(!can ? (iphone ? 'remindIos' : 'remindNo') : reminder.blocked() ? 'remindBlocked' : !on ? 'remindInfo' : reminder.settled() ? 'remindOn' : 'remindWait');
  }
  $('wRemind').onchange = async e => {
    if (!e.target.checked) { await reminder.turnOff(wanted()); remindState(); return; }
    if (!running().length) { e.target.checked = false; x.toast(x.t('remindNeeds')); return; }
    remindState(true);
    const r = await reminder.turnOn(wanted()).catch(err => { console.warn(err); return 'failed'; });
    remindState(); if (r === 'failed') x.toast(x.t('remindFail')); if (r === 'on') remind(); $('wRemind').focus();
  };
  addEventListener('online', () => setTimeout(remind, 3000)); setTimeout(remind, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) remind(); });   // a new day, or another time zone
  /** From the notification: the first wird that is still to be read. */
  function openToday() { const [todo] = running().filter(([, p]) => wird.progress(p).left); if (todo) x.go(todo[0]); else openPanel(); }
  $('wTime').value = store.get('remindAt'); $('wTime').onchange = e => { if (e.target.value) store.set('remindAt', e.target.value); oldTime(); remind(); };
  // The app cannot change an event in the calendar, so it says when the two differ.
  const added = () => { store.set('reminded', $('wTime').value || '20:00'); oldTime(); };
  const event = () => [$('wTime').value || '20:00', x.t('eventTitle'), `${x.t('eventText')}\n${location.origin}${location.pathname}`];
  $('wGoogle').onclick = () => { window.open(wird.googleLink(...event()), '_blank', 'noopener'); added(); };
  $('wFile').onclick = async () => {
    const file = new File([wird.calendarFile(...event())], 'wird.ics', { type: 'text/calendar' });
    // An installed app on iPhone cannot download files, so the file goes through the share sheet there.
    if (navigator.standalone && navigator.canShare?.({ files: [file] })) { if (await navigator.share({ files: [file] }).then(() => true, () => false)) added(); return; }
    const a = x.el('a'), url = URL.createObjectURL(file); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); added();
  };

  $('sWird').onclick = () => openPanel();
  $('abWird').onclick = () => {
    const at = x.selected(), id = x.active(), { r, undo } = act(() => wird.stopAt(id, ...at, nameOf(id)));
    x.select(null); refresh(); x.toast(r === 'khatma' ? x.t('khatmaDone') : `${x.t('stoppedAt')} ${x.refText(...at)}`, x.t('undo'), undo);
  };
  language(); ready = true;

  // One look a second: is a page being read? Not while a panel is open, a recitation plays, or the screen is off.
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), ms = Math.min(2000, now - last), seen = x.reading(); last = now;
    if (!seen.length) return;
    const id = x.active(), page = wird.tick(id, seen, ms);
    if (page) { say(wird.countPage(id, page, nameOf(id))); line(); remind(); x.changed(); }
  }, 1000);
  return { line, where, chips, openPanel, openToday, language, summary: id => summary(wird.plan(id)), today: id => { const p = wird.plan(id); return p && today(p); } };
}
