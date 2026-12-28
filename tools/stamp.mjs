// Writes the list of app files and a version made from their contents into sw.js.
//   node tools/stamp.mjs           update sw.js
//   node tools/stamp.mjs --check   fail when sw.js is out of date
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root = path.join(import.meta.dirname, '..');
const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]);
const files = ['index.html', 'CHANGELOG.md', 'manifest.webmanifest', ...['css', 'js', 'icons', 'vendor'].flatMap(walk), 'quran/release.json', 'quran/surah-names.woff2'].filter(f => !/LICENSE|OFL/.test(f)).sort();
const swPath = path.join(root, 'sw.js'), old = fs.readFileSync(swPath, 'utf8');
const body = old.replace(/^const VERSION = .*$/m, "const VERSION = 'X';").replace(/^const SHELL = .*$/m, 'const SHELL = [];');
const h = crypto.createHash('sha256').update(body);
for (const f of files) h.update(f).update(fs.readFileSync(path.join(root, f)));
const now = body.replace("const VERSION = 'X';", `const VERSION = '${h.digest('hex').slice(0, 12)}';`).replace('const SHELL = [];', `const SHELL = ${JSON.stringify(['./', ...files.filter(f => f !== 'index.html')])};`);
if (process.argv.includes('--check')) { if (now !== old) { console.error('sw.js is out of date: run node tools/stamp.mjs'); process.exit(1); } console.log('sw.js is current'); }
else { fs.writeFileSync(swPath, now); console.log('sw.js stamped,', files.length, 'files'); }
