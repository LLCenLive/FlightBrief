// Version en ligne : météo reformatée, fichiers générés à jour : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const Wx = require('../web/wx');
const now = Date.UTC(2026, 11, 22, 20, 30);

test('en ligne : METAR décodés comme aviationweather.gov', () => {
  const a = Wx.parseMetar('LFPG 222000Z 27005KT 9999 FEW026 05/04 Q1018 NOSIG', now);
  assert.deepStrictEqual([a.icaoId, a.obsTime, a.wdir, a.wspd, a.visib, a.temp, a.dewp, a.altim, a.fltCat], ['LFPG', 1797969600, 270, 5, '6+', 5, 4, 1018, 'VFR']);
  assert.deepStrictEqual(a.clouds, [{ cover: 'FEW', base: 2600 }]);
  const b = Wx.parseMetar('KJFK 221951Z 16006G18KT 1 1/2SM BR OVC004 07/M03 A3029 RMK AO2 SLP257 T00721028 $', now);
  assert.deepStrictEqual([b.wgst, b.visib, b.dewp, b.altim, b.fltCat], [18, 1.5, -3, 1025.7, 'LIFR']);
  const c = Wx.parseMetar('UUEE 222000Z VRB02MPS 2000 0600N SCT010 BKN020 M05/M06 Q1030 TEMPO 0400 FG', now);
  assert.deepStrictEqual([c.wdir, c.wspd, c.visib, c.temp, c.fltCat], ['VRB', 4, 1.24, -5, 'IFR']);
  const d = Wx.parseMetar('LFBO 312330Z AUTO 28010KT CAVOK 06/02 Q1022', Date.UTC(2027, 0, 1, 0, 10));
  assert.strictEqual(d.obsTime, Date.UTC(2026, 11, 31, 23, 30) / 1000);
  assert.strictEqual(d.fltCat, 'VFR');
  assert.strictEqual(Wx.parseMetar('No METAR available'), null);
});
test('en ligne : dernier TAF, adresses appelées', async () => {
  const t = Wx.parseTaf('LFPG 221100Z 2212/2318 34010KT=\nLFPG 221700Z 2218/2324 30008KT\n  9999=\n', now);
  assert.strictEqual(t.rawTAF, 'LFPG 221700Z 2218/2324 30008KT 9999');
  assert.strictEqual(t.validTimeTo, Date.UTC(2026, 11, 24) / 1000);
  assert.strictEqual(Wx.parseTaf(''), null);
  const seen = [], f = async u => { seen.push(u); return { ok: true, text: async () => 'LFPG 222000Z 27005KT 9999 05/04 Q1018\n' }; };
  assert.strictEqual((await Wx.fetchWx(f, Wx.WX + 'metar?ids=LFPG%2CLFBO&format=json', () => 'CDG'))[0].name, 'CDG');
  assert.deepStrictEqual(await Wx.fetchWx(f, Wx.WX + 'metar?ids=..%2Fx&format=json', () => ''), []);
  assert.deepStrictEqual(seen, ['https://metar.vatsim.net/LFPG,LFBO']);
});
test('en ligne : docs/app est à jour (sinon : node scripts/build-web.js)', () => {
  const dir = path.join(__dirname, '..', 'docs', 'app'), files = require('../scripts/build-web').build();
  const norm = b => b.includes(0) ? b.toString('latin1') : b.toString('utf-8').replace(/\r\n/g, '\n'); // fins de ligne : selon git
  for (const [f, buf] of files) assert.ok(norm(fs.readFileSync(path.join(dir, f))) === norm(buf), f + " n'est pas à jour");
});
test('en ligne : une sauvegarde piégée ne peut pas injecter de code', () => {
  const { clean } = require('../web/clean'), evil = "x');alert(1);('";
  const d = clean(JSON.parse(JSON.stringify({ logbook: [{ id: evil, aircraftId: 'h 1', dep: 'LFPG', distanceNm: 12, notes: 'vent < 10 kt <img src=x onerror=alert(1)>', aircraft: 'a" onmouseover="x' }], hangar: [{ id: 'h 1' }], ofp: { planHtml: '<b>x</b>' } })));
  assert.match(d.logbook[0].id, /^[\w-]+$/);
  assert.strictEqual(d.logbook[0].aircraftId, d.hangar[0].id);
  assert.ok(!/<img|onerror=/.test(d.logbook[0].notes) && d.logbook[0].notes.startsWith('vent < 10 kt'));
  assert.ok(!/onmouseover=/.test(d.logbook[0].aircraft));
  assert.strictEqual(d.logbook[0].distanceNm, 12);
  assert.strictEqual(d.ofp.planHtml, '<b>x</b>');
  const ok = { logbook: [{ id: 'imp1a-2', dep: 'LFPG', callsign: "L'été", trackData: { path: [[1, 2]] } }], careers: [] };
  assert.deepStrictEqual(clean(ok), ok);
});
test('events : liens et identifiants du réseau sans apostrophe ni guillemet', () => {
  const { https, normVatsim } = require('../events');
  assert.ok(!/['"<]/.test(https(`https://x.io/');alert(1);('"<b>`)));
  assert.strictEqual(https('javascript:alert(1)'), null);
  assert.strictEqual(https('https://my.vatsim.net/events/abc'), 'https://my.vatsim.net/events/abc');
  assert.strictEqual(normVatsim({ data: [{ id: "1');x('", start_time: '2026-12-22T10:00:00Z', end_time: '2026-12-22T12:00:00Z' }] })[0].id, 'vatsim-1x');
});
