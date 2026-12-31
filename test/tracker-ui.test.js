// v2.6 — État affiché par le panneau de suivi, du toucher à la clôture : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = f => fs.readFileSync(path.join(__dirname, '..', 'renderer', f), 'utf-8').replace(/\r\n/g, '\n');
function panel() {
  const els = {}, on = {}, el = id => els[id] || (els[id] = { textContent: '', classList: { s: new Set(), toggle(c, v) { v ? this.s.add(c) : this.s.delete(c); }, contains(c) { return this.s.has(c); }, add() {}, remove() {} } });
  const map = src('app/track-map.js'), v18 = src('v18.js');
  const cut = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return s.slice(a, b + to.length); };
  const ctx = vm.createContext({ el, show() {}, updateBriefingSaveVisibility() {}, renderLiveOverlayPreview() {}, pushLiveOverlayTelemetry() {}, renderTrkResultPanel() {}, _overlayTelemetry: {}, _pendingManualStop: false,
    window: { tracker: new Proxy({}, { get: (_, k) => k.startsWith('on') ? fn => { on[k] = fn; } : () => {} }) } });
  vm.runInContext(['let _trackerConnectedState, _lastTrackedFlight, _livePath, _liveProgress;',
    cut(map, 'function setTrkStopVisible', '\n}\n'), cut(map, 'function setTrackerUiConnected', '\n}\n'),
    cut(map, '  window.tracker.onFlightLanded(', '\n  });\n'), cut(map, '  window.tracker.onFlightEnd(', '\n  });\n'), cut(v18, 'window.tracker.onFlightRejected(', '\n  });\n'),
    'setTrackerUiConnected(true, true); setTrkStopVisible(true);'].join('\n'), ctx);
  return { on, state: () => [el('trkStatusText').textContent, !el('trkStopRow').classList.contains('hidden')] };
}
const FLYING = ['Vol en cours de tracking…', true], WAITING = ['Connecté — en attente du décollage', false];

test('après le toucher le vol reste « en cours », jusqu\'à sa clôture', () => {
  const p = panel();
  p.on.onFlightLanded({}); assert.deepStrictEqual(p.state(), FLYING);
  p.on.onFlightEnd({}); assert.deepStrictEqual(p.state(), WAITING);
});
test('vol trop court : le panneau revient en attente du décollage', () => {
  const p = panel();
  p.on.onFlightLanded({}); p.on.onFlightRejected({ airSec: 40, result: {} }); assert.deepStrictEqual(p.state(), WAITING);
});
