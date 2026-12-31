// v2.7 — Page de téléchargement : version affichée, choix de la release, liens : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'docs', f), 'utf-8').replace(/\r\n/g, '\n');
const { version } = require('../package.json');

test('version écrite dans la page = package.json (sinon : node scripts/build-docs.js)', () => {
  for (const f of ['index.html', 'en/index.html', 'es/index.html']) {
    const html = read(f).split('<script>\nconst REPO')[0];
    assert.match(html.match(/id="pillNew"[^]*?<\/a>/)[0], new RegExp('v' + version.replace(/\./g, '\\.')), f);
    assert.ok(html.match(/id="newsTitle">([^<]*)/)[1].includes(version), f);
    assert.strictEqual(html.match(/class="news-item/g).length, 3, f);
  }
});

test('release : la plus récente stable avec un installeur, sinon aucune', () => {
  const pick = new Function(read('index.html').match(/function pickRelease[^]*?\n}\n/)[0] + 'return pickRelease;')();
  const exe = { name: 'FlightBrief-Setup.exe' }, R = (tag_name, assets, o) => ({ tag_name, assets, ...o });
  const list = [R('v3', [exe], { prerelease: true }), R('v2.9', [{ name: 'source.zip' }]), R('v2.8', [{ name: 'portable.exe' }, exe]), R('v2.7', [exe])];
  assert.deepStrictEqual([pick(list).release.tag_name, pick(list).asset.name], ['v2.8', exe.name]);
  assert.strictEqual(pick([R('v1', [])]), null);
  assert.strictEqual(pick(null), null);
});

test('ancres et fichiers liés existent', () => {
  for (const dir of ['', 'en/', 'es/']) for (const page of ['index.html', 'fonctionnalites.html']) {
    const html = read(dir + page);
    for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|mailto:|data:)/.test(url) || url === '#') continue;
      const [file, hash] = url.split('#'), target = file ? path.posix.join(dir, file) : dir + page;
      const f = /\/$|^\.?$/.test(target) ? path.posix.join(target, 'index.html') : target;
      assert.ok(fs.existsSync(path.join(__dirname, '..', 'docs', f)), `${dir}${page} → ${url}`);
      if (hash && f.endsWith('.html')) assert.ok(read(f).includes(`id="${hash}"`), `${dir}${page} → ${url}`);
    }
  }
});

test('sous-titres de la vidéo : mêmes temps dans les trois langues, tous traduits, 45 s au plus', () => {
  const cues = l => read(`img/demo-${l}.vtt`).trim().split('\n\n').slice(1).map(c => c.split('\n'));
  const fr = cues('fr'), sec = t => t.split(':').reduce((a, x) => a * 60 + +x, 0);
  let last = 0;
  for (const [time, text] of fr) { const [a, b] = time.split(' --> ').map(sec); assert.ok(a >= last && b > a && b <= 45 && text, time); last = b; }
  for (const l of ['en', 'es']) cues(l).forEach(([time, text], i) => { assert.strictEqual(time, fr[i][0]); assert.notStrictEqual(text, fr[i][1]); });
});
