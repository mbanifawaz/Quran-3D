// The daily reminder: a Cloudflare Worker that wakes the app of each reader who asked for it, at their time.
// The push is empty. The app itself writes the words, on the device, so nothing about the reading passes here.
// Kept for each device: its push address, the time, the time zone, the next reminder, and when the app last asked.
// It also counts visits to the app: one total, with nothing about who visited.

const PER_RUN = 45;                 // the free plan allows 50 outgoing requests in a run
const UNSEEN_DAYS = 180;            // a device whose app was not opened for so long is forgotten
const MINUTE = 60000, DAY = 1440;

// Only the push services of the browsers. Anything else would let a stranger use this server to call other sites.
const HOSTS = ['fcm.googleapis.com', 'jmt17.google.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'], SUFFIXES = ['.push.apple.com', '.notify.windows.com'];
export function pushAddress(text) {
  if (typeof text !== 'string' || text.length > 1024) return null;
  let u; try { u = new URL(text); } catch { return null; }
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && (HOSTS.includes(u.hostname) || SUFFIXES.some(s => u.hostname.endsWith(s))) ? u.href : null;
}

// ---------- time ----------
const clocks = new Map();
/** Date and time on the wall in a time zone. Throws for a zone that does not exist. */
function wall(tz, ms) {
  if (!clocks.has(tz)) clocks.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
  const p = Object.fromEntries(clocks.get(tz).formatToParts(ms).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00Z') + n * DAY * MINUTE).toISOString().slice(0, 10);
/** The moment, in minutes since 1970, when it is this day and time in the zone. Right across summer time too. */
function moment(day, time, tz) {
  const want = Date.parse(`${day}T${time}Z`); let at = want;
  for (let i = 0; i < 2; i++) { const w = wall(tz, at); at += want - Date.parse(`${w.day}T${w.time}Z`); }
  return Math.round(at / MINUTE);
}
/** The next reminder after now. With `from`, not before that day: today's wird is finished already. */
export function nextTime(time, tz, now, from = null) {
  const today = wall(tz, now).day; let day = from && from > today ? from : today;
  if (moment(day, time, tz) <= now / MINUTE) day = addDays(day, 1);
  return moment(day, time, tz);
}

// ---------- sending ----------
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const text = o => b64(new TextEncoder().encode(JSON.stringify(o)));
const passes = new Map();   // one signed pass for each push service, used for half a day
/** The signature by which a push service knows this server (VAPID, RFC 8292). */
async function pass(origin, env, now) {
  const had = passes.get(origin);
  if (had && had.until > now) return had.value;
  const jwk = JSON.parse(env.VAPID_KEY), key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const body = `${text({ typ: 'JWT', alg: 'ES256' })}.${text({ aud: origin, exp: Math.floor(now / 1000) + 20 * 3600, sub: env.SITE })}`;
  const sign = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body));
  const bytes = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  const value = `vapid t=${body}.${b64(sign)}, k=${b64(new Uint8Array([4, ...bytes(jwk.x), ...bytes(jwk.y)]))}`;
  passes.set(origin, { value, until: now + 12 * 3600000 });
  return value;
}
async function send(endpoint, env, now) {
  try {
    const r = await fetch(endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { authorization: await pass(new URL(endpoint).origin, env, now), ttl: String(4 * 3600), urgency: 'high', topic: 'wird', 'content-length': '0' } });
    await r.body?.cancel();
    return r.status;
  } catch (e) { console.warn('push failed:', e.message); return 0; }
}
/** Every minute: the reminders that are due. More than one run can send go out in the next minutes, oldest first. */
async function run(env, now) {
  const minute = Math.floor(now / MINUTE);
  const { results } = await env.DB.prepare('SELECT endpoint, time, tz, tries FROM reminders WHERE next_at <= ? ORDER BY next_at LIMIT ?').bind(minute, PER_RUN).all();
  if (results.length) {
    // The next day is written first, so a run that breaks off never reminds twice.
    await env.DB.batch(results.map(r => env.DB.prepare('UPDATE reminders SET next_at = ?, tries = 0 WHERE endpoint = ?').bind(nextTime(r.time, r.tz, now), r.endpoint)));
    const after = (await Promise.all(results.map(async r => {
      const status = await send(r.endpoint, env, now);
      if (status === 404 || status === 410) return env.DB.prepare('DELETE FROM reminders WHERE endpoint = ?').bind(r.endpoint);   // turned off, or the app was removed
      if (status >= 200 && status < 300) return null;
      console.warn('push service answered', status, new URL(r.endpoint).hostname);
      return (status === 0 || status === 429 || status >= 500) && r.tries < 3 ? env.DB.prepare('UPDATE reminders SET next_at = ?, tries = ? WHERE endpoint = ?').bind(minute + 5, r.tries + 1, r.endpoint) : null;
    }))).filter(Boolean);
    if (after.length) await env.DB.batch(after);
  }
  if (minute % DAY === 180) await env.DB.prepare('DELETE FROM reminders WHERE seen < ?').bind(Math.floor(minute / DAY) - UNSEEN_DAYS).run();
}

// ---------- the app asks ----------
/** The number of visits. POST adds one, GET only reads, also from the address bar. The app adds at most one a day for each device. */
async function visits(request, env) {
  if (request.method === 'OPTIONS') return [204];
  if (!['GET', 'POST'].includes(request.method)) return [405];
  const add = request.method === 'POST';
  if (add && request.headers.get('origin') !== env.ORIGIN) return [403];
  const { success } = await env.VISIT_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'none' });
  if (!success) return [429];
  const { results } = await env.DB.prepare(add ? "INSERT INTO counts (name, n) VALUES ('visits', 1) ON CONFLICT (name) DO UPDATE SET n = n + 1 RETURNING n" : "SELECT n FROM counts WHERE name = 'visits'").all();
  return [200, { visits: results[0]?.n ?? 0 }];
}
async function answer(request, env, now) {
  const { pathname } = new URL(request.url);
  if (pathname === '/visits') return visits(request, env);
  if (pathname !== '/reminder') return [404];
  if (request.method === 'OPTIONS') return [204];
  if (!['PUT', 'DELETE'].includes(request.method)) return [405];
  if (request.headers.get('origin') !== env.ORIGIN) return [403];
  const { success } = await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'none' });
  if (!success) return [429];
  const raw = await request.text(); let d;
  if (raw.length > 2000) return [413];
  try { d = JSON.parse(raw); } catch { return [400]; }
  const endpoint = pushAddress(d?.endpoint);
  if (!endpoint) return [400];
  if (request.method === 'DELETE') { await env.DB.prepare('DELETE FROM reminders WHERE endpoint = ?').bind(endpoint).run(); return [200, {}]; }
  const { time, tz, from = null } = d;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || typeof tz !== 'string' || tz.length > 60) return [400];
  let next;
  try {
    if (from !== null && (!/^\d{4}-\d\d-\d\d$/.test(from) || from > addDays(wall(tz, now).day, 2))) return [400];
    next = nextTime(time, tz, now, from);
  } catch { return [400]; }   // no such time zone or day
  await env.DB.prepare('INSERT INTO reminders (endpoint, time, tz, next_at, tries, seen) VALUES (?, ?, ?, ?, 0, ?) ON CONFLICT (endpoint) DO UPDATE SET time = excluded.time, tz = excluded.tz, next_at = excluded.next_at, tries = 0, seen = excluded.seen')
    .bind(endpoint, time, tz, next, Math.floor(now / MINUTE / DAY)).run();
  return [200, { next: next * MINUTE }];
}

export default {
  async fetch(request, env) {
    let status, body;
    try { [status, body] = await answer(request, env, Date.now()); } catch (e) { console.error(e); status = 500; }
    return new Response(body ? JSON.stringify(body) : null, { status, headers: { 'access-control-allow-origin': env.ORIGIN, 'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'origin', ...body && { 'content-type': 'application/json', 'cache-control': 'no-store' } } });
  },
  async scheduled(event, env) { await run(env, Math.max(event.scheduledTime, Date.now())); },
};
