/* =========================================================
   FlightBrief 2.6 — texte des publications Discord
   ---------------------------------------------------------
   Remplit un modèle ({callsign}, {dep}…) avec les données d'un vol. Règle : rien d'inventé et
   jamais de variable brute dans un message publié. Une donnée absente emporte avec elle le bout
   de phrase qui la présentait, son séparateur et, s'il ne reste rien, sa ligne.
   Fonctions pures, testées dans test/discord-text.test.js.
   ========================================================= */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory();
  else root.FBDiscord = factory();
})(typeof self !== 'undefined' ? self : this, function(){
  'use strict';
  const MAX = 1900; // Discord refuse au-delà de 2 000 ; marge gardée, même limite dans discord.js
  const VARS = {
    callsign: 'Indicatif', aircraft: 'Appareil', registration: 'Immatriculation', airline: 'Compagnie (code OACI)', dep: 'Départ (OACI)', arr: 'Arrivée (OACI)',
    departure_name: 'Nom du départ', arrival_name: "Nom de l'arrivée", route: 'Route', altitude: 'Altitude', speed: 'Vitesse', phase: 'Phase de vol', distance: 'Distance',
    duration: 'Durée', eta: "Heure d'arrivée estimée", runway: 'Piste', fpm: "Taux d'atterrissage", gforce: 'Facteur de charge', grade: "Note d'atterrissage", date: 'Date', time: 'Heure',
    simulator: 'Simulateur', network: 'Réseau', pilot: 'Pilote'
  };
  const DEFAULTS = {
    shot: '📷 {callsign} · {dep} → {arr}',
    landing: '🛬 {callsign} · {dep} → {arr} · {fpm} · {grade}'
  };
  const VAR_RE = /\{([a-z_]+)\}/gi;
  const SEP_RE = /( [·|•→\-–—] )/;
  const clean = v => (v == null || (typeof v === 'number' && !isFinite(v)) ? '' : String(v).replace(/\s+/g, ' ').trim());

  // Variables inconnues d'un modèle (faute de frappe), pour prévenir dans l'éditeur.
  const unknown = tpl => [...new Set([...String(tpl || '').matchAll(VAR_RE)].map(m => m[1].toLowerCase()).filter(k => !(k in VARS)))];

  function segment(text, vars){
    let used = 0, missing = 0;
    const out = text.replace(VAR_RE, (m, k) => { const v = clean(vars[k.toLowerCase()]); used++; if(!v) missing++; return v; });
    if(!missing) return { keep: true, text };
    const words = /[\p{L}\p{N}]/u.test(text.replace(VAR_RE, ''));
    if(missing < used && !words) return { keep: true, text: text.replace(VAR_RE, (m, k) => clean(vars[k.toLowerCase()]) ? m : '') };
    // Segment retiré : on ne garde que l'emoji de tête et les marques de mise en forme ouvertes/fermées.
    const lead = /^[\p{Extended_Pictographic}\uFE0F\u200D\s*_~|>#]*/u.exec(text)[0], tail = /[*_~|]*$/.exec(text.slice(lead.length))[0];
    return { keep: false, lead, tail };
  }
  function line(src, vars){
    if(!VAR_RE.test(src)) { VAR_RE.lastIndex = 0; return src; }
    VAR_RE.lastIndex = 0;
    const parts = src.split(SEP_RE);
    let out = '', kept = 0, glue = '';
    for(let i = 0; i < parts.length; i += 2){
      const s = segment(parts[i], vars);
      if(s.keep){ out += (kept ? (parts[i - 1] || '') : glue) + s.text; if(!kept) glue = ''; kept++; }
      else if(!kept) glue += s.lead + s.tail;
      else out += s.tail;
    }
    if(!kept) return null;
    out = out.replace(/\(\s*\)|\[\s*\]/g, '').replace(/(\*\*|__|~~|\|\|)\s*\1/g, '').replace(/[ \t]{2,}/g, ' ').replace(/ +([,.])/g, '$1').trimEnd();
    // Valeurs posées en une passe, à la fin : une valeur qui contiendrait « {dep} » reste du texte.
    return out.replace(VAR_RE, (m, k) => clean(vars[k.toLowerCase()]));
  }
  function fill(tpl, vars){
    return String(tpl || '').replace(/\r\n?/g, '\n').split('\n').map(l => line(l, vars || {})).filter(l => l != null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  // Publication automatique : un message trop long devient le modèle court d'origine.
  function auto(tpl, kind, vars){
    const text = fill(tpl, vars);
    return text.length <= MAX ? { text, shortened: false } : { text: fill(DEFAULTS[kind], vars).slice(0, MAX), shortened: true };
  }

  // Aperçu : sous-ensemble du Markdown de Discord, texte toujours échappé.
  function preview(text){
    const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const inline = s => s.replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<u>$1</u>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/\|\|(.+?)\|\|/g, '<span class="dc-spoiler">$1</span>').replace(/\*([^*\n]+)\*/g, '<i>$1</i>').replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, '$1<i>$2</i>');
    return esc(text).split('\n').map(l => {
      const h = /^(#{1,3}) (.+)/.exec(l); if(h) return `<div class="dc-h${h[1].length}">${inline(h[2])}</div>`;
      const q = /^&gt; (.*)/.exec(l); if(q) return `<div class="dc-q">${inline(q[1])}</div>`;
      const li = /^[-*] (.+)/.exec(l); if(li) return `<div>• ${inline(li[1])}</div>`;
      return `<div>${inline(l) || '&nbsp;'}</div>`;
    }).join('');
  }
  return { MAX, VARS, DEFAULTS, fill, auto, unknown, preview };
});
