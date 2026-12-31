/* =========================================================
   FlightBrief — publication sur Discord (v2.3)
   ---------------------------------------------------------
   Passe par un webhook de salon créé par le pilote (Discord → Paramètres du salon →
   Intégrations → Webhooks) : ni bot, ni compte à connecter. L'adresse du webhook vaut mot de
   passe : elle est chiffrée sur le disque (voir main.js) et ne revient jamais dans l'interface.
   ========================================================= */
const WEBHOOK_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+\/?$/;
const isWebhookUrl = u => WEBHOOK_RE.test(String(u || '').trim());

function parseImage(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  return m ? { type: 'image/' + m[1], ext: m[1] === 'jpeg' ? 'jpg' : m[1], buf: Buffer.from(m[2], 'base64') } : null;
}

// image : { type, ext, buf } ; null = message seul (test du webhook).
async function postDiscord(fetchFn, url, text, image) {
  if (!isWebhookUrl(url)) return { ok: false, error: "Configure d'abord ton webhook Discord (Réglages → Application)." };
  const form = new FormData();
  // parse: [] : un indicatif ou un texte contenant @everyone ne notifie personne.
  form.append('payload_json', JSON.stringify({ username: 'FlightBrief', content: String(text || '').slice(0, 1900), allowed_mentions: { parse: [] } }));
  if (image) form.append('files[0]', new Blob([image.buf], { type: image.type }), 'flightbrief.' + image.ext);
  let res;
  try { res = await fetchFn(url, { method: 'POST', body: form }); }
  catch (e) { return { ok: false, error: 'Discord injoignable : ' + (e.message || e) }; }
  if (res.ok) return { ok: true };
  if (res.status === 401 || res.status === 404) return { ok: false, error: "Ce webhook n'existe plus : crée-en un nouveau dans Discord." };
  if (res.status === 413) return { ok: false, error: 'Image trop lourde pour ce salon Discord.' };
  if (res.status === 429) return { ok: false, error: 'Trop de publications à la suite : réessaie dans un instant.' };
  return { ok: false, error: 'Discord a répondu HTTP ' + res.status };
}

module.exports = { isWebhookUrl, parseImage, postDiscord };
