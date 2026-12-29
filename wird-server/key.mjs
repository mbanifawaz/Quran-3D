// Makes the key that signs the reminders, once, outside the repository. Prints only the public half, which js/reminder.js needs.
// Keep the file: with another key, every reader would have to turn the reminder on again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const file = path.join(os.homedir(), '.config/quran3d-wird/key.json');
const run = process.argv[1] === import.meta.filename;
if (run && !fs.existsSync(file)) {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({ kty, crv, x, y, d }), { mode: 0o600, flag: 'wx' });
}
if (run) {
  const { x, y } = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('base64url'));
}
