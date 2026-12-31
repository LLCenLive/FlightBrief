// v2.6 — Stockage : trajets GPS gardés à part, format du fichier inchangé : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { DataStore } = require('../backups');

const track = n => Array.from({ length: n }, (_, i) => ({ lat: 48 + i / 100, lon: 0, altFt: i, phase: i ? 'air' : 'liftoff', ts: i }));
const DB = { logbook: [
  { id: 'a', remarks: 'piège "path":[{"lat":1}] et "path":{"$ref":"L1"}', trackData: { path: track(3), phases: [] } },
  { id: 'b', trackData: null }, { id: 'c', trackData: { distanceNm: 5, path: track(2) } }, { id: 'd', trackData: { path: [] } }], theme: { a: 'é' } };
const mk = (data, pretty) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-')); if (data) fs.writeFileSync(path.join(d, 'flightbrief-data.json'), JSON.stringify(data, null, pretty)); return d; };
const disk = d => JSON.parse(fs.readFileSync(path.join(d, 'flightbrief-data.json'), 'utf8'));
const settle = async s => { while (s._writing) await new Promise(r => setTimeout(r, 5)); };

for (const pretty of [0, 2]) test('aller-retour sans perte (fichier ' + (pretty ? 'indenté, anciennes versions' : 'compact') + ')', async () => {
  const d = mk(DB, pretty), s = new DataStore(d);
  const light = JSON.parse(s.load());
  assert.ok(light.logbook[0].trackData.path.$ref);
  assert.deepStrictEqual(s.points(light.logbook[0].trackData.path), DB.logbook[0].trackData.path);
  assert.deepStrictEqual(s.full(), DB);
  light.theme.a = 'b';
  s.saveText(JSON.stringify(light)); await settle(s);
  assert.deepStrictEqual(disk(d), { ...DB, theme: { a: 'b' } });
});

test('nouveau vol : trajet joint une fois, puis simple repère ; vol supprimé', async () => {
  const d = mk(DB), s = new DataStore(d), light = JSON.parse(s.load());
  light.logbook.push({ id: 'n', trackData: { path: { $ref: 'N1x', points: track(4) } } });
  s.saveText(JSON.stringify(light)); await settle(s);
  assert.deepStrictEqual(disk(d).logbook[4].trackData.path, track(4));
  light.logbook[4].trackData.path = { $ref: 'N1x' };
  light.logbook.shift();
  s.saveText(JSON.stringify(light)); await settle(s);
  assert.deepStrictEqual(disk(d).logbook.map(f => f.id), ['b', 'c', 'd', 'n']);
  assert.deepStrictEqual(disk(d).logbook[3].trackData.path, track(4));
});

test('repère inconnu ou périmé : sauvegarde refusée, fichier intact', async () => {
  const d = mk(DB), s = new DataStore(d), old = s.load();
  s.load(); // une autre lecture : les anciens repères ne valent plus rien
  assert.throws(() => s.saveText(old.replace('"é"', '"x"')), /Trajet manquant/);
  await settle(s);
  assert.deepStrictEqual(disk(d), DB);
});

test('fermeture pendant une écriture : la dernière version est sur le disque', async () => {
  const d = mk(DB), s = new DataStore(d), light = JSON.parse(s.load());
  for (const v of ['1', '2', '3']) { light.theme.a = v; s.saveText(JSON.stringify(light)); }
  s.flushSync();
  assert.strictEqual(disk(d).theme.a, '3');
  await settle(s);
  assert.strictEqual(disk(d).theme.a, '3', "l'écriture en cours n'écrase pas la version plus récente");
});

test('fichier abîmé : copie de côté, reprise de la dernière sauvegarde ; restauration manuelle', async () => {
  const d = mk(DB), s0 = new DataStore(d);
  const light = JSON.parse(s0.load()); light.theme.a = 'z'; s0.saveText(JSON.stringify(light)); await settle(s0);
  assert.strictEqual(s0.list().length, 1, 'copie du jour');
  fs.writeFileSync(path.join(d, 'flightbrief-data.json'), '{"logbook":[{"id":');
  const s = new DataStore(d); s.load();
  assert.ok(s.lastRecovery && s.lastRecovery.corruptCopy);
  assert.strictEqual(s.full().logbook.length, 4);
  s.saveText(JSON.stringify({ ...JSON.parse(s._text), logbook: [] })); await settle(s);
  assert.strictEqual(disk(d).logbook.length, 0);
  s.restore(s.list()[0].name);
  s.saveText('{"logbook":[]}'); // l'ancienne page ne doit pas écraser la restauration
  await settle(s);
  assert.strictEqual(disk(d).logbook.length, 4);
  assert.strictEqual(new DataStore(mk(null)).load(), null, 'première utilisation');
});
