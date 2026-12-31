/* =========================================================
   APPLICATION MOBILE — activation du serveur local + QR code d'appairage
   ========================================================= */
let _mobileStatus = null;

function renderMobileQr(url){
  const box = el('mobileQr');
  if(!box) return;
  if(!url || typeof qrcode !== 'function'){ box.innerHTML = ''; return; }
  try{
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }catch(e){ box.innerHTML = '<div class="hint">QR code indisponible — copie le lien.</div>'; }
}

function applyMobileStatus(st){
  _mobileStatus = st;
  const enabled = !!db.mobile.enabled;
  el('mobileEnabled').checked = enabled;
  const msg = el('mobileStatusMsg');
  const details = el('mobileDetails');
  if(!enabled || !st){
    msg.textContent = 'Désactivé — ton logbook n\'est visible que sur ce PC.';
    msg.className = 'status-msg';
    details.classList.add('hidden');
    return;
  }
  if(st.error){
    msg.textContent = st.error;
    msg.className = 'status-msg err';
    details.classList.add('hidden');
    return;
  }
  if(!st.urls || !st.urls.length){
    msg.textContent = "Activé, mais aucune connexion réseau locale détectée sur ce PC (Wi-Fi / Ethernet).";
    msg.className = 'status-msg warn';
    details.classList.add('hidden');
    return;
  }
  msg.textContent = `Activé ✓ — installation sur le port ${st.port}, appli sécurisée (HTTPS) sur ${st.hostname}:${st.httpsPort}.`;
  const mdnsMsg = el('mobileMdnsMsg');
  if(mdnsMsg){ mdnsMsg.textContent = st.mdnsError || ''; mdnsMsg.classList.toggle('hidden', !st.mdnsError); }
  const caInfo = el('mobileCaInfo');
  if(caInfo) caInfo.innerHTML = st.caName ? `Certificat local : <b>${escapeHtml(st.caName)}</b> — empreinte SHA-256 <span style="font-family:var(--font-mono); font-size:10px;">${escapeHtml(st.caFingerprint || '')}</span>` : '';
  msg.className = 'status-msg ok';
  details.classList.remove('hidden');
  const sel = el('mobileUrlSelect');
  const previous = sel.value;
  sel.innerHTML = st.urls.map(u => `<option value="${escapeHtml(u.url)}">${escapeHtml(u.url.replace(/\/setup\?t=.*/, ''))} — ${escapeHtml(u.iface)}</option>`).join('');
  sel.value = st.urls.some(u => u.url === previous) ? previous : st.urls[0].url;
  renderMobileQr(sel.value);
}

async function setMobileEnabled(enabled){
  db.mobile.enabled = !!enabled;
  await saveDbNow();
  if(!window.mobile){ applyMobileStatus(null); return; }
  applyMobileStatus(await window.mobile.setEnabled(!!enabled));
}

async function regenMobileToken(){
  if(!window.mobile) return;
  if(!confirm('Générer un nouveau lien ? Les téléphones déjà configurés ne pourront plus synchroniser tant qu\'ils n\'auront pas rescanné le QR code (leurs données restent consultables).')) return;
  applyMobileStatus(await window.mobile.regenToken());
}

async function copyMobileLink(){
  const url = el('mobileUrlSelect').value;
  if(!url) return;
  if(window.api && window.api.copyToClipboard) await window.api.copyToClipboard(url);
  const msg = el('mobileStatusMsg');
  msg.textContent = 'Lien copié ✓ — envoie-le sur ton téléphone ou scanne le QR code.';
  msg.className = 'status-msg ok';
}

async function initMobilePanel(){
  if(!el('mobileEnabled')) return;
  el('mobileEnabled').addEventListener('change', e => setMobileEnabled(e.target.checked));
  el('mobileUrlSelect').addEventListener('change', e => renderMobileQr(e.target.value));
  if(!window.mobile){ el('mobileEnabled').disabled = true; applyMobileStatus(null); return; }
  window.mobile.onStatus(st => applyMobileStatus(st));
  // Réactivation automatique au lancement si l'utilisateur l'avait activé.
  applyMobileStatus(db.mobile.enabled ? await window.mobile.setEnabled(true) : await window.mobile.getStatus());
}

