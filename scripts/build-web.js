/* Version en ligne : assemble docs/app/ (publié par GitHub Pages) à partir de renderer/ et web/.
   node scripts/build-web.js          -> à relancer après toute modification de l'interface
   test/web.test.js échoue si docs/app/ n'est plus à jour. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf-8').replace(/\r\n/g, '\n');
const SKIP = /^(mobile|efb-sim|public-logbook)(\/|$)|-overlay\.html$|^(obs|index)\.html$/; // servis par l'appli, sans objet en ligne

function walk(rel) {
  return fs.readdirSync(path.join(root, 'renderer', rel), { withFileTypes: true }).flatMap(e => {
    const r = rel ? rel + '/' + e.name : e.name;
    return SKIP.test(r) ? [] : e.isDirectory() ? walk(r) : [r];
  });
}
// Modules de l'appli réutilisés tels quels, avec des équivalents navigateur de fs, path et Buffer.
function bundle(version) {
  const mods = { './wx': 'web/wx.js', './clean': 'web/clean.js', './online': 'web/online.js' };
  ['flydata', 'suggest', 'cabin-geo', 'atc', 'events', 'discord', 'bugreport'].forEach(m => { mods['./' + m] = m + '.js'; });
  return `/* Généré par scripts/build-web.js : ne pas modifier. */
(function(){
'use strict';
const VERSION = ${JSON.stringify(version)}, FILES = {}, cache = {};
const base = p => String(p).split('/').pop();
const native = {
  path: { join: (...p) => p.filter(Boolean).join('/'), dirname: p => String(p).split('/').slice(0, -1).join('/') },
  fs: { readFileSync: p => { if (!(base(p) in FILES)) throw new Error('absent : ' + p); return FILES[base(p)]; }, statSync: p => { throw new Error('absent : ' + p); }, mkdirSync() {}, writeFileSync() {} }
};
const Buffer = { from: b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0)) };
const require = n => {
  if (native[n]) return native[n];
  if (n === './renderer/i18n.js') return window.FBI18N;
  if (!cache[n]) { cache[n] = { exports: {} }; MODS[n](cache[n], cache[n].exports); }
  return cache[n].exports;
};
const MODS = {
${Object.entries(mods).map(([k, f]) => `${JSON.stringify(k)}: function(module, exports){\n${read(f)}\n}`).join(',\n')}
};
require('./online');
})();
`;
}
function build() {
  const version = JSON.parse(read('package.json')).version, out = new Map();
  walk('').forEach(f => out.set(f, fs.readFileSync(path.join(root, 'renderer', f))));
  out.set('icon.png', fs.readFileSync(path.join(root, 'docs', 'icon.png')));
  out.set('online.js', Buffer.from(bundle(version)));
  const html = read('renderer/index.html')
    .replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<link rel="icon" href="icon.png">\n<script src="online.js"></script>')
    .replace(/\.\.\/build\/icon\.png/g, 'icon.png')
    .replace(/((?:src|href)=")((?!https?:)[\w./-]+\.(?:js|css))"/g, `$1$2?v=${version}"`); // pas de vieux fichiers en cache après une mise à jour
  out.set('index.html', Buffer.from(html));
  return out;
}
module.exports = { build };

if (require.main === module) {
  const dir = path.join(root, 'docs', 'app'), files = build();
  fs.rmSync(dir, { recursive: true, force: true });
  let size = 0;
  for (const [f, buf] of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), buf); size += buf.length; }
  console.log(`docs/app : ${files.size} fichiers, ${(size / 1048576).toFixed(1)} Mo`);
}
