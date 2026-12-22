/* Météo de la version en ligne. aviationweather.gov refuse les appels venant d'un site web : les METAR
   viennent de VATSIM et les TAF de MET Norway, remis au format d'aviationweather.gov attendu par l'interface. */

// « 222000Z » -> secondes Unix. Le mois n'est pas dans le message : on prend la date la plus proche de maintenant.
function dayTime(dd, hh, mm, now) {
  const n = new Date(now), at = m => Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + m, +dd, +hh, +mm);
  return [-1, 0, 1].map(at).reduce((a, b) => Math.abs(b - now) < Math.abs(a - now) ? b : a) / 1000;
}
const temp = s => s == null ? null : +s.replace('M', '-');

function parseMetar(raw, now = Date.now()) {
  const body = raw.replace(/\s(RMK|TEMPO|BECMG|NOSIG)\b.*$/s, ''), id = /^(?:METAR |SPECI )?([A-Z][A-Z0-9]{3}) (\d\d)(\d\d)(\d\d)Z/.exec(body);
  if (!id) return null;
  const w = /\s(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)\b/.exec(body), k = w && w[4] === 'MPS' ? 1.94384 : 1;
  const t = /\s(M?\d\d)\/(M?\d\d)?(?=\s|$)/.exec(body), q = /\s([QA])(\d{4})\b/.exec(body);
  const sm = /\s(?:(\d+) )?([PM])?(\d+)(?:\/(\d+))?SM\b/.exec(body), m = /\s(\d{4})(?:NDV)?(?=\s|$)/.exec(body.replace(/\s\d{4}\/\d{4}/g, ' ')), cavok = /\sCAVOK\b/.test(body);
  const miles = sm ? (+sm[1] || 0) + sm[3] / (sm[4] || 1) : cavok ? 6.21 : m ? (m[1] === '9999' ? 6.21 : m[1] / 1609.34) : null;
  const clouds = [...body.matchAll(/\s(FEW|SCT|BKN|OVC|VV)(\d{3})/g)].map(c => ({ cover: c[1], base: c[2] * 100 }));
  const ceil = Math.min(Infinity, ...clouds.filter(c => /BKN|OVC|VV/.test(c.cover)).map(c => c.base)), v = miles == null ? Infinity : miles;
  return {
    icaoId: id[1], rawOb: raw, obsTime: dayTime(id[2], id[3], id[4], now),
    wdir: w ? (w[1] === 'VRB' ? 'VRB' : +w[1]) : null, wspd: w ? Math.round(w[2] * k) : null, wgst: w && w[3] ? Math.round(w[3] * k) : null,
    visib: sm ? (sm[2] === 'P' || miles >= 10 ? '10+' : +miles.toFixed(2)) : miles == null ? null : miles >= 6.2 ? '6+' : +miles.toFixed(2),
    temp: t ? temp(t[1]) : null, dewp: t ? temp(t[2]) : null, altim: q ? (q[1] === 'Q' ? +q[2] : Math.round(q[2] / 100 * 338.639) / 10) : null,
    clouds, fltCat: miles == null && !clouds.length ? null : ceil < 500 || v < 1 ? 'LIFR' : ceil < 1000 || v < 3 ? 'IFR' : ceil <= 3000 || v <= 5 ? 'MVFR' : 'VFR'
  };
}
// MET Norway renvoie les derniers bulletins à la suite, chacun terminé par « = » : le plus récent est le dernier.
function parseTaf(text, now = Date.now()) {
  const raw = String(text).split('=').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).pop();
  const p = raw && /\s(\d\d)(\d\d)\/(\d\d)(\d\d)\b/.exec(raw);
  return raw ? { rawTAF: raw, validTimeFrom: p ? dayTime(p[1], p[2], 0, now) : null, validTimeTo: p ? dayTime(p[3], p[4], 0, now) : null } : null;
}

const WX = 'https://aviationweather.gov/api/data/';
async function fetchWx(fetchFn, url, nameOf) {
  const u = new URL(url), ids = (u.searchParams.get('ids') || '').toUpperCase().split(',').filter(i => /^[A-Z0-9]{3,4}$/.test(i));
  if (!ids.length) return [];
  const taf = u.pathname.endsWith('/taf');
  const res = await fetchFn(taf ? 'https://api.met.no/weatherapi/tafmetar/1.0/taf.txt?icao=' + ids[0] : 'https://metar.vatsim.net/' + ids.join(','));
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text();
  if (taf) return [parseTaf(text)].filter(Boolean);
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => parseMetar(l)).filter(Boolean).map(m => ({ ...m, name: nameOf(m.icaoId) }));
}
module.exports = { parseMetar, parseTaf, fetchWx, WX };
