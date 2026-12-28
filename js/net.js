// Every network request passes here, so the offline switch in the top bar cuts them all.
// The switch is an empty cache with this name, because the offline worker (sw.js) can see that too.
const SWITCH = 'quran3d-offline-switch';
const cacheCall = async f => { try { return await f(globalThis.caches); } catch { return undefined; } };   // storage can be blocked
let off = await cacheCall(c => c.has(SWITCH)) ?? false;

/** True when the switch is on, whatever the device's own connection. */
export const switchedOff = () => off;
export const online = () => !off && navigator.onLine;
export async function setOff(on) {
  off = on;
  await cacheCall(c => on ? c.open(SWITCH) : c.delete(SWITCH));
}
function either(...signals) {
  if (AbortSignal.any) return AbortSignal.any(signals);
  const c = new AbortController();
  for (const s of signals) if (s.aborted) c.abort(s.reason); else s.addEventListener('abort', () => c.abort(s.reason), { once: true });
  return c.signal;
}
/** fetch(), except that nothing leaves the device while the switch is on, and a silent server is given up on. */
export async function request(url, { wait = 20000, signal, ...options } = {}) {
  const limit = AbortSignal.timeout(wait);
  if (!off) return fetch(url, { ...options, signal: signal ? either(signal, limit) : limit });
  const hit = await cacheCall(c => c.match(url));
  if (hit) return hit;
  throw new TypeError('offline switch is on: ' + url);
}
