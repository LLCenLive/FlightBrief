/* =========================================================
   FlightBrief — retouche des captures (v2.3)
   ---------------------------------------------------------
   FBPhoto.render(image, retouche, options) -> canvas. La retouche est un simple objet, gardé à
   côté de l'image d'origine (voir shots.js) : on peut donc toujours revenir dessus, watermark
   compris. Les pixels sont calculés ici plutôt qu'avec ctx.filter, que Safari ne gère pas.
   ========================================================= */
(function(root){
'use strict';
const ADJUST = { exposure: 0, contrast: 0, saturation: 0, warmth: 0, shadows: 0, vignette: 0 }; // de -100 à 100 (vignette : 0 à 100)
// Un filtre = des réglages ajoutés à ceux des curseurs.
const FILTERS = {
  none:   { label: 'Aucun' },
  vivid:  { label: 'Éclatant', contrast: 14, saturation: 32, shadows: 10 },
  golden: { label: 'Heure dorée', warmth: 38, saturation: 14, exposure: 6, contrast: 6 },
  cold:   { label: 'Haute altitude', warmth: -30, contrast: 10, saturation: 6 },
  cinema: { label: 'Cinéma', contrast: 24, saturation: -18, warmth: 8, shadows: -14, vignette: 34 },
  retro:  { label: 'Rétro', contrast: -16, saturation: -30, warmth: 30, shadows: 26, vignette: 22 },
  bw:     { label: 'Noir et blanc', saturation: -100, contrast: 16 }
};
const WATERMARK = { on: true, logo: true, name: true, app: true, text: '', pos: 'br', opacity: 90 };
const newEdit = wm => ({ filter: 'none', adjust: { ...ADJUST }, crop: null, wm: { ...WATERMARK, ...(wm || {}) } });

function effective(edit){
  const f = FILTERS[edit.filter] || FILTERS.none, out = {};
  for(const k in ADJUST) out[k] = Math.max(-100, Math.min(100, (+(edit.adjust || {})[k] || 0) + (f[k] || 0)));
  return out;
}
// px : tableau RGBA, modifié sur place.
function adjustPixels(px, a){
  if(!a.exposure && !a.contrast && !a.saturation && !a.warmth && !a.shadows) return px;
  const gain = Math.pow(2, a.exposure / 50), con = a.contrast >= 0 ? 1 + a.contrast / 60 : 1 + a.contrast / 130;
  const lut = w => { const t = new Float32Array(256); for(let i = 0; i < 256; i++) t[i] = (i * gain * w - 128) * con + 128; return t; };
  const R = lut(1 + a.warmth / 400), G = lut(1), B = lut(1 - a.warmth / 400), sat = 1 + a.saturation / 100, sh = a.shadows * 0.7;
  for(let i = 0; i < px.length; i += 4){
    let r = R[px[i]], g = G[px[i + 1]], b = B[px[i + 2]];
    let l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if(sh){ const d = 1 - Math.max(0, Math.min(255, l)) / 255, add = sh * d * d; r += add; g += add; b += add; l += add; }
    px[i] = l + (r - l) * sat; px[i + 1] = l + (g - l) * sat; px[i + 2] = l + (b - l) * sat; // Uint8Clamped : borné tout seul
  }
  return px;
}
// Plus grand cadre centré au rapport demandé, en fractions de l'image.
function centeredCrop(ratio, w, h){
  const cw = Math.min(1, ratio * h / w), ch = Math.min(1, w / ratio / h);
  return { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch };
}

const FONT = '"Space Grotesk", "Segoe UI", system-ui, sans-serif';
function drawWatermark(ctx, wm, logo){
  const name = wm.name ? String(wm.text || '').trim() : '', showLogo = wm.logo && logo;
  if(!wm.on || (!name && !wm.app && !showLogo)) return;
  const W = ctx.canvas.width, H = ctx.canvas.height, u = Math.min(W, H * 1.6) / 100, pad = u * 2.4;
  ctx.save();
  ctx.globalAlpha = Math.max(0.1, Math.min(1, (+wm.opacity || 90) / 100));
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  const big = u * 3, small = wm.app ? u * 1.75 : u * 2.6, icon = showLogo ? u * 5.2 : 0, gap = icon ? u * 1.2 : 0;
  const fBig = `700 ${big}px ${FONT}`, fSmall = `600 ${small}px ${FONT}`;
  ctx.font = fBig; const wFlight = ctx.measureText('Flight').width, wApp = wm.app ? wFlight + ctx.measureText('Brief').width : 0;
  let shown = name; ctx.font = fSmall;
  while(shown.length > 1 && ctx.measureText(shown).width > W * 0.6) shown = shown.slice(0, -1);
  const textW = Math.max(wApp, shown ? ctx.measureText(shown).width : 0);
  const textH = (wm.app ? big : 0) + (shown ? small * (wm.app ? 1.3 : 1) : 0), boxH = Math.max(icon, textH), boxW = icon + (textW ? gap + textW : 0);
  const x = /r$/.test(wm.pos) ? W - pad - boxW : pad, y = /^t/.test(wm.pos) ? pad : H - pad - boxH;
  ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = u * 1.1; ctx.shadowOffsetY = u * 0.15;
  if(showLogo){ // coins arrondis : le fichier de l'icône a des coins blancs
    ctx.save(); ctx.beginPath(); ctx.roundRect(x, y + (boxH - icon) / 2, icon, icon, icon * 0.2); ctx.fill(); ctx.clip();
    ctx.shadowColor = 'transparent'; ctx.drawImage(logo, x, y + (boxH - icon) / 2, icon, icon); ctx.restore();
  }
  const tx = x + icon + gap; let ty = y + (boxH - textH) / 2;
  if(wm.app){
    ty += big * 0.82; ctx.font = fBig;
    ctx.fillStyle = '#fff'; ctx.fillText('Flight', tx, ty);
    const g = ctx.createLinearGradient(tx + wFlight, 0, tx + wApp, 0); g.addColorStop(0, '#54d6e8'); g.addColorStop(1, '#39e88f');
    ctx.fillStyle = g; ctx.fillText('Brief', tx + wFlight, ty);
    ty += big * 0.18 + small * 1.12;
  } else ty += small * 0.82;
  if(shown){ ctx.font = fSmall; ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillText(shown, tx, ty); }
  ctx.restore();
}

// o : { logo, maxW, full } ; full = image entière sans watermark (réglage du cadre).
function render(img, edit, o){
  o = o || {};
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const c = (!o.full && edit.crop) || { x: 0, y: 0, w: 1, h: 1 };
  const sw = Math.max(1, Math.round(c.w * iw)), sh = Math.max(1, Math.round(c.h * ih)), k = Math.min(1, (o.maxW || Infinity) / sw);
  const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
  const ctx = cv.getContext('2d', { willReadFrequently: true }), a = effective(edit);
  ctx.drawImage(img, c.x * iw, c.y * ih, sw, sh, 0, 0, cv.width, cv.height);
  const data = ctx.getImageData(0, 0, cv.width, cv.height); adjustPixels(data.data, a); ctx.putImageData(data, 0, 0);
  if(a.vignette > 0){
    const r = Math.hypot(cv.width, cv.height) / 2, g = ctx.createRadialGradient(cv.width / 2, cv.height / 2, r * 0.45, cv.width / 2, cv.height / 2, r);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${a.vignette / 125})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, cv.width, cv.height);
  }
  if(!o.full) drawWatermark(ctx, edit.wm, o.logo);
  return cv;
}

const api = { ADJUST, FILTERS, WATERMARK, FONT, newEdit, effective, adjustPixels, centeredCrop, drawWatermark, render };
if(typeof module !== 'undefined' && module.exports) module.exports = api;
else root.FBPhoto = api;
})(typeof window !== 'undefined' ? window : globalThis);
