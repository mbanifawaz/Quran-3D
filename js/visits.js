// The number of visits on the closed mushaf. A device counts once a day; nothing about the reader is sent.
import * as store from './store.js';
import * as net from './net.js';

const SERVER = ['localhost', '127.0.0.1'].includes(location.hostname) ? new URL('wird-api/visits', document.baseURI).href : 'https://wird.quran-3d.workers.dev/visits';
/** The last number known, also without a connection. 0 when there is none. */
export const total = () => store.get('visits').n;
/** Count this visit when it is the first one today, and learn the new number. Failing is harmless: the next start tries again. */
export async function visit() {
  const d = new Date(), day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, had = store.get('visits');
  const r = await net.request(SERVER, { method: had.day === day ? 'GET' : 'POST' });
  if (!r.ok) throw new Error(`visits: ${r.status}`);
  const n = (await r.json()).visits;
  if (Number.isSafeInteger(n)) store.set('visits', { day, n });
}
