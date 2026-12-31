// v2.7 — Continuité du hangar : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { aircraftPlace, aircraftStats } = require('../renderer/fb-shared.js');
const S = require('../stands');
const f = (id, date, arr, ts, parked) => ({ id, date, arr, trackData: ts ? { touchdown: { ts }, ...(parked ? { parked } : {}) } : undefined });

test('l\'avion est là où son dernier vol l\'a laissé, quel que soit l\'ordre du carnet', () => {
  const list = [f('b', '2026-12-10', 'LFBO', 10, { fuelLbs: 9000, stand: 'B12' }), f('a', '2026-12-30', 'lfmn'), f('c', '2026-12-01', 'LFPG')];
  assert.deepStrictEqual([aircraftPlace({}, list).icao, aircraftPlace({}, list).fuelLbs], ['LFMN', null]);
  const p = aircraftPlace({}, [list[2], list[0]]); assert.deepStrictEqual([p.icao, p.fuelLbs, p.stand], ['LFBO', 9000, 'B12']);
  assert.strictEqual(aircraftPlace({}, [f('x', '2026-12-10', 'LFPG', 5), f('y', '2026-12-10', 'EGLL', 9)]).icao, 'EGLL', 'même jour : heure du toucher');
  assert.strictEqual(aircraftPlace({}, [f('x', '2026-12-10', 'LFPG'), f('y', '2026-12-10', 'EGLL')]).icao, 'LFPG', 'même jour sans heure : premier du carnet');
  assert.strictEqual(aircraftPlace({}, []), null); assert.strictEqual(aircraftPlace({}, [f('z', '2026-12-10', '')]), null);
});
test('un déplacement vaut jusqu\'au vol suivant', () => {
  const a = { moved: { icao: 'LFPN', after: 'v1' } }, v1 = f('v1', '2026-12-10', 'LFBO');
  assert.deepStrictEqual([aircraftPlace(a, [v1]).icao, aircraftPlace(a, [v1]).moved], ['LFPN', true]);
  assert.strictEqual(aircraftPlace(a, [f('v2', '2026-12-11', 'LFMN'), v1]).icao, 'LFMN');
  assert.strictEqual(aircraftPlace({ moved: { icao: 'LFPN', after: null } }, []).icao, 'LFPN');
});
test('poste le plus proche, rien au-delà de 50 m, rien hors ligne', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-st-')), off = async () => { throw new Error('hors ligne'); };
  fs.writeFileSync(path.join(dir, 'LFBO.json'), JSON.stringify({ at: Date.now(), stands: [{ name: 'B12', lat: 43.63, lon: 1.37 }, { name: 'B14', lat: 43.6304, lon: 1.37 }] }));
  assert.deepStrictEqual(await S.nearestStand(off, dir, { icao: 'lfbo', lat: 43.63039, lon: 1.37 }), { ok: true, name: 'B14' });
  assert.deepStrictEqual(await S.nearestStand(off, dir, { icao: 'LFBO', lat: 43.64, lon: 1.37 }), { ok: true, name: null });
  assert.deepStrictEqual(await S.nearestStand(off, dir, { icao: 'LFMN', lat: 43, lon: 7 }), { ok: false });
  assert.deepStrictEqual(await S.nearestStand(off, dir, { icao: '../x', lat: 43, lon: 7 }), { ok: false });
  fs.rmSync(dir, { recursive: true });
});
test('un taux de 0 ft/min est une mesure manquée, pas le meilleur toucher', () => {
  const s = aircraftStats([0, -150, -250].map((r, i) => ({ id: 'v' + i, trackData: { landingRateFpm: r } })), () => null, 'medium');
  assert.deepStrictEqual([s.landingCount, s.bestLanding.fpm, s.avgLandingFpm], [2, -150, -200]);
});
