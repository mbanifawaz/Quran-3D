// The daily reminder as a notification. The server (wird-server/) only wakes the app at the chosen time;
// sw.js then shows words that are kept on the device. Nothing is sent unless the reader turns this on.
import * as store from './store.js';
import * as net from './net.js';

const KEY = 'BBhZhPswEwFW5P3KGR8T6F271qKn4GnLvEISBwIBGW6mi_iF0Fp-t3NeVuudJQ3rzzPC115iEnQsBeS3892HTKM';   // the public half; the other half is only on the server
const SERVER = ['localhost', '127.0.0.1'].includes(location.hostname) ? new URL('wird-api/reminder', document.baseURI).href : 'https://wird.quran-3d.workers.dev/reminder';
const NOTE = 'quran3d-wird';   // the cache in which sw.js finds the words
export const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isOn = () => store.get('remind').on;
export const blocked = () => able() && Notification.permission === 'denied';
/** True when the server knows what was chosen last. */
export const settled = () => !waiting;
let waiting = false, job = Promise.resolve();

const ask = (method, body) => net.request(SERVER, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => { if (!r.ok) throw new Error(`reminder server: ${r.status}`); });
async function subscription() {
  const reg = await navigator.serviceWorker.ready, had = await reg.pushManager.getSubscription(), options = { userVisibleOnly: true, applicationServerKey: KEY };
  if (had) return had;
  return reg.pushManager.subscribe(options);
}
/** Ask for permission. This must be the first thing after the press, or iPhone refuses. Resolves to 'on', 'blocked' or 'failed'. */
export async function turnOn(want) {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'off';
  store.set('remind', { on: true, sent: null });
  await sync(want);
  if (store.get('remind').sent) return 'on';
  store.set('remind', { on: false, sent: null }); await sync(want);
  return 'failed';
}
export async function turnOff(want) { store.set('remind', { ...store.get('remind'), on: false }); await sync(want); }

/**
 * Bring the server in line with the choices: want is {active, time, from}, where from is the first day to remind on.
 * Asks only when something changed, or once a week so that the server knows the app is still used. Without a connection it is tried again later.
 */
export const sync = want => job = job.then(() => align(want)).catch(e => { waiting = true; console.warn(e); });
async function align({ active, time, from }) {
  const was = store.get('remind');
  if (!able() || (!was.on && !was.sent)) { waiting = false; return; }
  if (was.on && active && Notification.permission === 'granted') {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone, sub = await subscription();
    const state = { endpoint: sub.endpoint, time, tz, from }, sign = JSON.stringify([state, Math.floor(Date.now() / 604800000)]);
    if (sign !== was.sent) { waiting = true; await ask('PUT', state); store.set('remind', { ...store.get('remind'), sent: sign }); }
  } else if (was.sent) {
    waiting = true;
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await ask('DELETE', { endpoint: sub.endpoint }).catch(e => console.warn(e)); await sub.unsubscribe(); }   // without a subscription nothing arrives, and the server forgets it at the next try
    store.set('remind', { ...store.get('remind'), sent: null });
  }
  waiting = false;
}
let kept = '';
/** The words for the next notification, for sw.js: {day, today, later}. */
export async function keepNote(note) {
  const s = JSON.stringify(note);
  if (s === kept || !isOn()) return;
  try { await (await caches.open(NOTE)).put('wird-note', new Response(s)); kept = s; } catch { /* no room, or blocked */ }
}
