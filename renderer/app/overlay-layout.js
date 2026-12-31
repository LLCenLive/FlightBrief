(function(){
'use strict';
const FBv15 = window.FBv15;
const $ = id => document.getElementById(id);

/* =========================================================
   5 ter. OUTIL LIVE — ordre des blocs, position à l'écran, mode « Libre » (v1.6)
   ========================================================= */
function loSaveAndPush(){ pushLiveOverlayConfig(); queueSaveDb(); }
function initLiveOverlayLayout(){
  const list = $('loFieldList');
  if(!list) return;
  // Lignes triées selon l'ordre enregistré.
  const order = normLiveOverlayOrder(db.liveOverlay.order);
  order.forEach(k => { const row = list.querySelector(`[data-key="${k}"]`); if(row) list.appendChild(row); });
  refreshCustomLabels();
  ['loCustom1', 'loCustom2'].forEach(id => el(id) && el(id).addEventListener('input', refreshCustomLabels));
  // Glisser-déposer (poignée ou ligne entière).
  let dragRow = null;
  list.addEventListener('dragstart', e => {
    const row = e.target.closest('.lo-sort');
    if(!row){ e.preventDefault(); return; }
    dragRow = row; row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try{ e.dataTransfer.setData('text/plain', row.dataset.key); }catch(err){ /* ignoré */ }
  });
  list.addEventListener('dragover', e => {
    if(!dragRow) return;
    e.preventDefault();
    const rows = [...list.querySelectorAll('.lo-sort:not(.dragging)')];
    const after = rows.find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    if(after) list.insertBefore(dragRow, after); else list.appendChild(dragRow);
  });
  const end = () => {
    if(!dragRow) return;
    dragRow.classList.remove('dragging'); dragRow = null;
    db.liveOverlay.order = [...list.querySelectorAll('.lo-sort')].map(r => r.dataset.key);
    renderLiveOverlayPreview(true); loSaveAndPush();
  };
  list.addEventListener('drop', e => { e.preventDefault(); end(); });
  list.addEventListener('dragend', end);
  // Position à l'écran (modes barre / bloc / cartes).
  const st = db.liveOverlay.style;
  const paintAnchor = () => $('loAnchor').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === (st.anchor || 'top-left')));
  $('loAnchor').querySelectorAll('button').forEach(b => b.onclick = () => { st.anchor = b.dataset.a; paintAnchor(); loSaveAndPush(); });
  paintAnchor();
  $('loMargin').value = st.margin != null ? st.margin : 18;
  $('loMarginVal').textContent = $('loMargin').value + ' px'; updateRangeFill($('loMargin'));
  $('loMargin').addEventListener('input', e => { st.margin = +e.target.value; $('loMarginVal').textContent = e.target.value + ' px'; updateRangeFill(e.target); loSaveAndPush(); });
  window.addEventListener('resize', debounce(() => { if(db.liveOverlay.style.layout === 'free') FBv15.renderFreeCanvas(); }, 150));
}
function refreshCustomLabels(){
  [1, 2].forEach(n => { const t = (el('loCustom' + n).value || '').trim(); const lab = $('loSortCustom' + n); if(lab) lab.textContent = t ? '« ' + (t.length > 22 ? t.slice(0, 22) + '…' : t) + ' »' : '(vide, non affiché)'; });
}
// Positions par défaut des blocs sans position : une colonne en haut à gauche.
FBv15.ensureFreePositions = function(){
  const cfg = db.liveOverlay;
  cfg.positions = cfg.positions || {};
  const blocks = liveOverlayBlocks(cfg);
  let y = 2;
  blocks.forEach(b => {
    if(!cfg.positions[b.key]) cfg.positions[b.key] = { x: 1.5, y };
    y = Math.max(y, cfg.positions[b.key].y) + 7.5;
  });
};
FBv15.freeAutoArrange = function(mode){
  const cfg = db.liveOverlay;
  const blocks = liveOverlayBlocks(cfg);
  cfg.positions = cfg.positions || {};
  if(mode === 'row'){
    // Mesure réelle des blocs dans l'éditeur pour les aligner bord à bord en bas de l'écran.
    const stage = $('loFreeCanvas').querySelector('.lo-free-stage');
    let x = 1.5;
    blocks.forEach(b => {
      const node = stage && stage.querySelector(`[data-key="${b.key}"]`);
      const w = node ? node.offsetWidth / 1920 * 100 : 8;
      cfg.positions[b.key] = { x: +x.toFixed(2), y: 91 };
      x += w + 0.6;
    });
  } else {
    blocks.forEach((b, i) => { cfg.positions[b.key] = { x: 1.5, y: 2 + i * 7.5 }; });
  }
  FBv15.renderFreeCanvas(); loSaveAndPush();
};
FBv15.renderFreeCanvas = function(){
  const wrap = $('loFreeCanvas');
  if(!wrap) return;
  const cfg = db.liveOverlay, t = _overlayTelemetry;
  FBv15.ensureFreePositions();
  const W = wrap.clientWidth || 860, k = W / 1920;
  wrap.style.height = Math.round(1080 * k) + 'px';
  const st = cfg.style;
  const cls = ['lo-bar', 'lo-cards', st.shadow !== false ? 'lo-shadow' : '', st.blur !== false ? 'lo-blur' : '', st.uppercase ? 'lo-uppercase' : ''].join(' ');
  wrap.innerHTML = `<div class="lo-free-stage" style="transform:scale(${k})"><i class="lo-guide v"></i><i class="lo-guide h"></i>${liveOverlayBlocks(cfg).map(b => {
    const p = cfg.positions[b.key];
    return `<div class="lo-free-block ${cls}" data-key="${b.key}" style="left:${p.x}%; top:${p.y}%">${b.html(t)}</div>`;
  }).join('')}</div>`;
  const stage = wrap.querySelector('.lo-free-stage');
  applyLiveOverlayStyleVars(stage, cfg);
  stage.classList.remove('lo-stack', 'lo-cards', 'lo-shadow', 'lo-blur', 'lo-uppercase', 'lo-divider');
  // Déplacement à la souris, avec aimantation sur une grille de 0,5 % et sur les centres.
  stage.querySelectorAll('.lo-free-block').forEach(node => {
    node.addEventListener('pointerdown', e => {
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      node.classList.add('moving');
      const key = node.dataset.key, start = { ...cfg.positions[key] }, sx = e.clientX, sy = e.clientY;
      const bw = node.offsetWidth / 1920 * 100, bh = node.offsetHeight / 1080 * 100;
      const gv = stage.querySelector('.lo-guide.v'), gh = stage.querySelector('.lo-guide.h');
      const move = ev => {
        let x = start.x + (ev.clientX - sx) / k / 1920 * 100, y = start.y + (ev.clientY - sy) / k / 1080 * 100;
        x = Math.max(0, Math.min(100 - bw, x)); y = Math.max(0, Math.min(100 - bh, y));
        let snapV = false, snapH = false;
        if($('loFreeSnap').checked){
          x = Math.round(x * 2) / 2; y = Math.round(y * 2) / 2;
          if(Math.abs(x + bw / 2 - 50) < 1){ x = 50 - bw / 2; snapV = true; }
          if(Math.abs(y + bh / 2 - 50) < 1.5){ y = 50 - bh / 2; snapH = true; }
        }
        gv.classList.toggle('on', snapV); gh.classList.toggle('on', snapH);
        cfg.positions[key] = { x: +x.toFixed(2), y: +y.toFixed(2) };
        node.style.left = x + '%'; node.style.top = y + '%';
      };
      const up = () => {
        node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', up);
        node.classList.remove('moving'); gv.classList.remove('on'); gh.classList.remove('on');
        loSaveAndPush();
      };
      node.addEventListener('pointermove', move); node.addEventListener('pointerup', up);
    });
  });
};

Object.assign(FBv15, { initLiveOverlayLayout });
})();
