/* =========================================================
   THEME / ADMIN
   ========================================================= */
const presetThemes = {
  cockpit: {
    label:'Cockpit Nuit', sub:'Thème par défaut, esthétique avionique',
    swatches:['#0a0d11','#12171c','#ffb020','#54d6e8'],
    theme: {...defaultTheme}
  },
  blueglass: {
    label:'Blue Glass — DA Stream', sub:'Calé sur ton overlay "Le stream va commencer"',
    swatches:['#080f1a','#111d30','#f5a623','#3b7fe8'],
    theme: {
      bg:'#080f1a', panel:'#111d30', text:'#ffffff', textSec:'#70747a',
      vfr:'#f5a623', ifr:'#3b7fe8',
      fontDisplay:"'Evogria','Space Grotesk',sans-serif", fontMono:"'JetBrains Mono',monospace", fontBody:"'Roboto',sans-serif",
      radius:18, glow:true,
      cardWidth:820, cardHeight:0, fontScale:100,
      showAircraft:true, showAltitude:true, showDuration:true,
      showWeather:true, showApproach:true, showNotes:true
    }
  }
};

function renderThemePresets(){
  el('themePresets').innerHTML = Object.entries(presetThemes).map(([key, p]) => `
    <div class="theme-preset-card" onclick="applyPreset('${key}')">
      <div class="swatch-row">${p.swatches.map(s => `<span class="swatch-dot" style="background:${s}"></span>`).join('')}</div>
      <div class="label">${p.label}</div>
      <div class="sub">${p.sub}</div>
    </div>`).join('');
}

async function applyPreset(key){
  const preset = presetThemes[key];
  if(!preset) return;
  db.theme = {...preset.theme};
  loadThemeIntoAdmin(db.theme);
  applyTheme(db.theme);
  await saveDbNow();
}

function applyTheme(t){
  const r = document.documentElement.style;
  r.setProperty('--cockpit-night', t.bg);
  r.setProperty('--panel-bezel', t.panel);
  r.setProperty('--panel-bezel-2', t.panel);
  r.setProperty('--text-primary', t.text);
  // Interface : le texte secondaire du thème est éclairci si besoin pour rester lisible. La carte OBS garde la couleur choisie.
  r.setProperty('--text-secondary', FBStage.readable(t.textSec, t.panel, t.text));
  r.setProperty('--ink-vfr', FBStage.inkOn(t.vfr));
  r.setProperty('--ink-ifr', FBStage.inkOn(t.ifr));
  r.setProperty('--accent-vfr', t.vfr);
  r.setProperty('--accent-ifr', t.ifr);
  r.setProperty('--font-display', t.fontDisplay);
  r.setProperty('--font-mono', t.fontMono);
  r.setProperty('--font-body', t.fontBody);
  r.setProperty('--radius', t.radius + 'px');
  r.setProperty('--font-scale', (t.fontScale || 100) / 100);

  const card = el('card');
  card.style.setProperty('--text-secondary', t.textSec);
  card.style.width = (t.cardWidth || 820) + 'px';
  if(t.cardHeight && t.cardHeight > 0){
    card.style.height = t.cardHeight + 'px';
    card.style.overflow = 'hidden';
  } else {
    card.style.height = 'auto';
    card.style.overflow = 'visible';
  }

  card.classList.toggle('no-glow', !t.glow);
  card.classList.toggle('no-border', !t.cardBorder);
  card.classList.toggle('no-shadow', !t.cardShadow);
  card.classList.toggle('transparent-bg', !!t.cardTransparentBg);
  el('cardHeader').classList.toggle('align-center', t.headerAlign === 'center');
  el('tilesGrid').classList.toggle('cols-2', t.tileColumns === 2);
  const brand = el('brandTag');
  if(t.brandText && t.brandText.trim()){
    brand.textContent = t.brandText.trim();
    brand.classList.remove('hidden');
  } else {
    brand.classList.add('hidden');
  }

  el('tileAircraft').style.display = t.showAircraft ? '' : 'none';
  el('tileAltitude').style.display = t.showAltitude ? '' : 'none';
  el('tileDuration').style.display = t.showDuration ? '' : 'none';
  el('tileWeather').style.display = t.showWeather ? '' : 'none';
  el('tileApproach').style.display = t.showApproach ? '' : 'none';
  el('notesBar').style.display = t.showNotes ? '' : 'none';

  setFlightRules(state.rules);
}

function bindAdminControls(){
  const map = {
    thBg:'bg', thPanel:'panel', thText:'text', thTextSec:'textSec',
    thVfr:'vfr', thIfr:'ifr', thFontDisplay:'fontDisplay', thFontMono:'fontMono', thFontBody:'fontBody'
  };
  Object.entries(map).forEach(([elemId, key]) => {
    el(elemId).addEventListener('input', () => {
      db.theme[key] = el(elemId).value;
      applyTheme(db.theme);
      queueSaveDb();
    });
  });
  el('thWidth').addEventListener('input', () => {
    db.theme.cardWidth = parseInt(el('thWidth').value, 10) || defaultTheme.cardWidth;
    applyTheme(db.theme);
    queueSaveDb();
  });
  el('thHeight').addEventListener('input', () => {
    db.theme.cardHeight = parseInt(el('thHeight').value, 10) || 0;
    applyTheme(db.theme);
    queueSaveDb();
  });
  el('thFontScale').addEventListener('input', () => {
    db.theme.fontScale = parseInt(el('thFontScale').value, 10);
    el('thFontScaleVal').textContent = db.theme.fontScale + '%';
    updateRangeFill(el('thFontScale'));
    applyTheme(db.theme);
    queueSaveDb();
  });
  el('thRadius').addEventListener('input', () => {
    db.theme.radius = parseInt(el('thRadius').value, 10);
    el('thRadiusVal').textContent = db.theme.radius + 'px';
    updateRangeFill(el('thRadius'));
    applyTheme(db.theme);
    queueSaveDb();
  });
  const switches = { thGlow:'glow', thCardBorder:'cardBorder', thCardShadow:'cardShadow', thCardTransparentBg:'cardTransparentBg', thShowAircraft:'showAircraft', thShowAltitude:'showAltitude', thShowDuration:'showDuration', thShowApproach:'showApproach', thShowWeather:'showWeather', thShowNotes:'showNotes' };
  Object.entries(switches).forEach(([elemId, key]) => {
    el(elemId).addEventListener('change', () => {
      db.theme[key] = el(elemId).checked;
      applyTheme(db.theme);
      queueSaveDb();
    });
  });
  el('thBrandText').addEventListener('input', () => {
    db.theme.brandText = el('thBrandText').value;
    applyTheme(db.theme);
    queueSaveDb();
  });
}

function setHeaderAlign(align){
  db.theme.headerAlign = align;
  el('thHeaderAlignToggle').dataset.align = align;
  document.querySelectorAll('#thHeaderAlignToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && align==='left') || (i===1 && align==='center')) b.classList.add('active-vfr');
  });
  applyTheme(db.theme);
  queueSaveDb();
}

function setTileColumns(cols){
  db.theme.tileColumns = cols;
  el('thTileColumnsToggle').dataset.cols = cols;
  document.querySelectorAll('#thTileColumnsToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && cols===2) || (i===1 && cols===3)) b.classList.add('active-vfr');
  });
  applyTheme(db.theme);
  queueSaveDb();
}

function loadThemeIntoAdmin(t){
  el('thBg').value = t.bg; el('thPanel').value = t.panel; el('thText').value = t.text; el('thTextSec').value = t.textSec;
  el('thVfr').value = t.vfr; el('thIfr').value = t.ifr;
  el('thFontDisplay').value = t.fontDisplay; el('thFontMono').value = t.fontMono; el('thFontBody').value = t.fontBody;
  el('thWidth').value = t.cardWidth || 820;
  el('thHeight').value = t.cardHeight || 0;
  el('thFontScale').value = t.fontScale || 100; el('thFontScaleVal').textContent = (t.fontScale || 100) + '%';
  el('thRadius').value = t.radius; el('thRadiusVal').textContent = t.radius + 'px';
  updateRangeFill(el('thFontScale'));
  updateRangeFill(el('thRadius'));
  el('thGlow').checked = t.glow;
  el('thCardBorder').checked = t.cardBorder !== false;
  el('thCardShadow').checked = t.cardShadow !== false;
  el('thCardTransparentBg').checked = !!t.cardTransparentBg;
  el('thBrandText').value = t.brandText || '';
  el('thHeaderAlignToggle').dataset.align = t.headerAlign || 'left';
  document.querySelectorAll('#thHeaderAlignToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && (t.headerAlign||'left')==='left') || (i===1 && t.headerAlign==='center')) b.classList.add('active-vfr');
  });
  el('thTileColumnsToggle').dataset.cols = t.tileColumns || 3;
  document.querySelectorAll('#thTileColumnsToggle button').forEach((b,i) => {
    b.classList.remove('active-vfr','active-ifr');
    if((i===0 && t.tileColumns===2) || (i===1 && (t.tileColumns||3)===3)) b.classList.add('active-vfr');
  });
  el('thShowAircraft').checked = t.showAircraft; el('thShowAltitude').checked = t.showAltitude; el('thShowDuration').checked = t.showDuration;
  el('thShowWeather').checked = t.showWeather; el('thShowApproach').checked = t.showApproach; el('thShowNotes').checked = t.showNotes;
}

async function resetTheme(){
  if(!confirm('Réinitialiser toutes les couleurs, polices et options de disposition ?')) return;
  db.theme = {...defaultTheme};
  loadThemeIntoAdmin(db.theme);
  applyTheme(db.theme);
  await saveDbNow();
}

