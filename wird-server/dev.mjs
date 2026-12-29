// The reminder server on this computer, for dev-server.mjs: the same worker.js, with SQLite in memory in place of D1.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';
import { file } from './key.mjs';

export function database() {
  const db = new DatabaseSync(':memory:'); db.exec(fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8'));
  const prepare = sql => { let args = []; const q = { bind: (...a) => { args = a; return q; }, run: async () => db.prepare(sql).run(...args), all: async () => ({ results: db.prepare(sql).all(...args) }) }; return q; };
  return { prepare, batch: async list => { for (const q of list) await q.run(); } };
}
export function local(origin) {
  const env = { DB: database(), ORIGIN: origin, SITE: 'https://mbanifawaz.github.io/Quran-3D/', VAPID_KEY: fs.readFileSync(file, 'utf8'), LIMIT: { limit: async () => ({ success: true }) }, VISIT_LIMIT: { limit: async () => ({ success: true }) } };
  setInterval(() => worker.scheduled({ scheduledTime: Date.now() }, env).catch(console.error), 5000).unref();
  return async (req, res, at) => {
    const body = []; for await (const c of req) body.push(c);
    const r = await worker.fetch(new Request(new URL(at, origin), { method: req.method, headers: { ...req.headers, origin }, body: body.length ? Buffer.concat(body) : undefined }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
  };
}
