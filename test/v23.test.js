// Tests v2.3 : retouche, watermark réversible, Discord, parkings : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fb23-'));

test('retouche : réglages neutres sans effet, exposition, noir et blanc, cadre', () => {
  const P = require('../renderer/photo.js');
  const px = () => new Uint8ClampedArray([10, 100, 200, 255]);
  assert.deepStrictEqual([...P.adjustPixels(px(), P.effective(P.newEdit()))], [10, 100, 200, 255]);
  assert.deepStrictEqual([...P.adjustPixels(px(), { ...P.ADJUST, exposure: 50 })], [20, 200, 255, 255]);
  const bw = P.adjustPixels(px(), { ...P.ADJUST, saturation: -100 });
  assert.ok(bw[0] === bw[1] && bw[1] === bw[2]);
  assert.strictEqual(P.effective({ filter: 'bw', adjust: { saturation: -50 } }).saturation, -100);
  const c = P.centeredCrop(1, 1600, 900);
  assert.ok(Math.abs(c.w * 1600 - c.h * 900) < 1e-6 && c.h === 1 && Math.abs(c.x - (1 - c.w) / 2) < 1e-9);
});

test("captures : l'original survit à plusieurs retouches et se restaure", () => {
  const { Shots } = require('../shots');
  const s = new Shots({}, tmp()), name = 'FB_2026-12-22_10-00-00.jpg', file = path.join(s.dir, name);
  fs.mkdirSync(s.dir); fs.writeFileSync(file, 'ORIG');
  const read = () => Buffer.from(s.original(name).dataUrl.split(',')[1], 'base64').toString();
  assert.ok(s.saveEdit(name, Buffer.from('A'), { n: 1 }).ok);
  assert.ok(s.saveEdit(name, Buffer.from('B'), { n: 2 }).ok);
  assert.strictEqual(fs.readFileSync(file, 'utf-8'), 'B');
  assert.strictEqual(read(), 'ORIG');
  assert.deepStrictEqual(s.original(name).edit, { n: 2 });
  assert.strictEqual(s.list().length, 1);
  s.saveEdit(name, null);
  assert.strictEqual(fs.readFileSync(file, 'utf-8'), 'ORIG');
  assert.strictEqual(s.original(name).edit, null);
  assert.strictEqual(s.saveEdit('../x.jpg', Buffer.from('A')).ok, false);
  assert.ok(s.remove(name));
  assert.deepStrictEqual(fs.readdirSync(path.join(s.dir, 'originals')), []);
});

test('Discord : adresses acceptées, envoi, erreurs', async () => {
  const D = require('../discord'), url = 'https://discord.com/api/webhooks/123/abc-D_e';
  assert.ok(D.isWebhookUrl(url) && D.isWebhookUrl('https://ptb.discord.com/api/v10/webhooks/1/a'));
  ['http://discord.com/api/webhooks/1/a', 'https://discord.com.evil.io/api/webhooks/1/a', 'https://evil.io/?https://discord.com/api/webhooks/1/a', ''].forEach(u => assert.ok(!D.isWebhookUrl(u), u));
  let sent;
  const r = await D.postDiscord(async (u, o) => { sent = o; return { ok: true, status: 200 }; }, url, 'AFR1 @everyone', D.parseImage('data:image/png;base64,AAAA'));
  assert.ok(r.ok);
  assert.deepStrictEqual(JSON.parse(sent.body.get('payload_json')).allowed_mentions, { parse: [] });
  assert.strictEqual(sent.body.get('files[0]').name, 'flightbrief.png');
  assert.strictEqual((await D.postDiscord(async () => ({ ok: false, status: 404 }), url, 'x')).ok, false);
  assert.strictEqual((await D.postDiscord(() => assert.fail('ne doit pas partir'), '', 'x')).ok, false);
});

const APT = ['1300  49.01 2.54 -87.7 gate heavy|jets E10', '1301 E airline afr baw', '1300 49.02 2.55 10 gate jets C5', '1301 C airline afr',
  '1300 49.03 2.56 10 gate jets C6', '1301 C airline ezy', '1300 49.03 2.57 10 tie_down jets F1', '1301 F cargo fdx', '1300 49 2 0 gate jets M1', '1301 E military'].join('\n');
test('parkings : taille suffisante, compagnie en premier, militaire exclu', () => {
  const S = require('../stands'), all = S.parseStands(APT);
  assert.deepStrictEqual(all.map(s => s.name), ['E10', 'C5', 'C6', 'F1']);
  assert.strictEqual(all[0].hdg, 272);
  assert.deepStrictEqual(S.pickStands(all, S.standCode('A20N'), 'AFR').map(s => s.name), ['C5', 'E10', 'C6', 'F1']);
  assert.deepStrictEqual(S.pickStands(all, S.standCode('B77W'), 'BAW').map(s => s.name), ['E10', 'F1']);
  assert.strictEqual(S.standCode('XXXX', 'jumbo'), 'F');
  assert.strictEqual(S.standCode('XXXX', ''), null);
});
test('parkings : téléchargement, cache, hors ligne', async () => {
  const S = require('../stands'), { zip } = require('../zip'), dir = tmp();
  const blob = zip([{ name: 'LFPG.txt', data: 'x' }, { name: 'LFPG.dat', data: APT }]).toString('base64');
  let calls = 0;
  const ok = async u => { calls++; return { ok: true, status: 200, json: async () => /airport/.test(u) ? { airport: { recommendedSceneryId: 7 } } : { scenery: { masterZipBlob: blob } } }; };
  const q = { icao: 'lfpg', airline: 'afr', type: 'A320' };
  assert.strictEqual((await S.findStands(ok, dir, q)).list[0].name, 'C5');
  await S.findStands(ok, dir, q);
  assert.strictEqual(calls, 2);
  const f = path.join(dir, 'LFPG.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), at: 0 }));
  assert.ok((await S.findStands(async () => { throw new Error('offline'); }, dir, q)).ok);
  assert.strictEqual((await S.findStands(async () => ({ status: 404 }), dir, { ...q, icao: 'ZZZZ' })).ok, false);
  assert.strictEqual((await S.findStands(ok, dir, { ...q, icao: '../..' })).ok, false);
});
