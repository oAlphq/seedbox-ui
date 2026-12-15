// =====================================================================
// Seedbox UI — onglet Plex : meilleur réglage de lecture pour un MacBook Air
// =====================================================================

const PX = {
  ok: false, sections: [], items: {}, view: null, filter: 'all', el: null, details: {}, loading: false,
  settings: { mac: 'air13', power: 'battery' },   // appareil choisi + sur batterie / branché
};
try { Object.assign(PX.settings, JSON.parse(localStorage.getItem('px_settings') || '{}')); } catch {}

// Appareils : définition de l'écran, écran HDR ou non, tablette ou non
const MACS = {
  air13: { w: 2560, h: 1664, label: 'MacBook Air 13"', hdr: false, ipad: false },
  air15: { w: 2880, h: 1864, label: 'MacBook Air 15"', hdr: false, ipad: false },
  ipadpro11: { w: 2420, h: 1668, label: 'iPad Pro 11" (M5)', hdr: true, ipad: true },
};
const devName = st => (MACS[st.mac] || MACS.air13).label;
// Puce effective : l'iPad Pro M5 décode l'AV1 en matériel
const chipOf = st => (MACS[st.mac] || {}).ipad ? 'm3' : st.chip;
const pimg = (path, w = 240) => path ? `${BASE}/api/plex/img?w=${w}&path=${encodeURIComponent(path)}&t=${encodeURIComponent(TOKEN)}` : '';
async function pget(path) {
  const res = await fetch('/api/plex/raw/' + path.replace(/^\//, ''), { headers: { 'X-Token': TOKEN } });
  const txt = await res.text();
  if (!res.ok) { let m = txt; try { m = JSON.parse(txt).error; } catch {} throw new Error(m || ('Erreur ' + res.status)); }
  return JSON.parse(txt).MediaContainer || {};
}

// ---------------------------------------------------------------------------------------------
// Analyse d'une version (Media) : vidéo, pistes audio, sous-titres
// ---------------------------------------------------------------------------------------------
const HEAVY_AUDIO = ['dca', 'dts', 'dtshd', 'truehd', 'mlp', 'flac', 'pcm'];
function mediaInfo(m, detail) {
  const w = +m.width || ({ '4k': 3840, '1080': 1920, '720': 1280, '480': 720, sd: 720 }[m.videoResolution] || 0);
  const res = w >= 3000 || m.videoResolution === '4k' ? '4K' : w >= 1700 || m.videoResolution === '1080' ? '1080p'
            : w >= 1100 || m.videoResolution === '720' ? '720p' : 'SD';
  const streams = detail ? (detail.Part || []).flatMap(p => p.Stream || []) : [];
  const vs = streams.find(x => x.streamType === 1);
  const audios = streams.filter(x => x.streamType === 2);
  const subs = streams.filter(x => x.streamType === 3);
  let hdr = '';
  if (vs) {
    const t = (vs.displayTitle || '') + ' ' + (vs.extendedDisplayTitle || '');
    if (vs.DOVIPresent || /dovi|dolby vision/i.test(t)) hdr = 'Dolby Vision';
    else if (/hdr10\+/i.test(t)) hdr = 'HDR10+';
    else if (/hdr/i.test(t) || vs.colorTrc === 'smpte2084') hdr = 'HDR10';
    else if (/hlg/i.test(t) || vs.colorTrc === 'arib-std-b67') hdr = 'HLG';
  } else if (/main 10/i.test(m.videoProfile || '') && res === '4K') hdr = 'HDR ?';
  // Débit VIDÉO : celui qui compte pour choisir la conversion (le total inclut les pistes audio)
  const total = (+m.bitrate || 0) / 1000;
  let vMbps = vs && vs.bitrate ? vs.bitrate / 1000 : null, vExact = !!vMbps;
  if (!vMbps && total) {   // estimation sans la fiche détaillée : on retire l'audio probable
    const a = HEAVY_AUDIO.includes((m.audioCodec || '').toLowerCase()) ? 3 : 0.7;
    vMbps = Math.max(total - a, total * 0.6);
  }
  return { id: m.id, w, res, codec: (m.videoCodec || '').toLowerCase(), hdr, total, vMbps, vExact,
           audio: (m.audioCodec || '').toLowerCase(), audios, subs, detailed: !!vs,
           size: (m.Part || []).reduce((a, p) => a + (+p.size || 0), 0) };
}

// Piste audio la plus légère (AC3 / EAC3 / AAC), en français si possible
function bestAudio(v) {
  if (!v.audios.length) return null;
  const light = v.audios.filter(a => !HEAVY_AUDIO.includes((a.codec || '').toLowerCase()));
  const fr = x => /^fr/i.test(x.languageTag || x.languageCode || '') || /fran/i.test(x.language || '');
  const pick = light.find(fr) || light[0] || null;
  const heavyOnly = !light.length;
  const anyHeavy = v.audios.some(a => HEAVY_AUDIO.includes((a.codec || '').toLowerCase()));
  return { pick, heavyOnly, anyHeavy };
}
// Sous-titres : SRT plutôt que PGS (le PGS doit être incrusté par la seedbox pendant une conversion)
function bestSubs(v) {
  if (!v.subs.length) return null;
  const text = v.subs.filter(x => ['srt', 'subrip', 'ass', 'ssa', 'mov_text', 'vtt'].includes((x.codec || '').toLowerCase()));
  const image = v.subs.filter(x => ['pgs', 'hdmv_pgs_subtitle', 'vobsub', 'dvd_subtitle'].includes((x.codec || '').toLowerCase()));
  const fr = x => /^fr/i.test(x.languageTag || x.languageCode || '') || /fran/i.test(x.language || '');
  return { forced: text.find(x => fr(x) && x.forced), full: text.find(x => fr(x) && !x.forced), hasImage: image.length > 0, onlyImage: !text.length && image.length > 0 };
}

// ---------------------------------------------------------------------------------------------
// Le moteur — règles de la note « Batterie Mac » (10 déc.) :
//  • sur batterie : 4K → convertir en 1080p, débit selon le débit VIDÉO du fichier
//      < 6 Mbps → 1080p 10 Mbps · 6 à 15 → 1080p 12 Mbps · > 15 → 1080p 20 Mbps
//    (la conversion supprime aussi le traitement Dolby Vision / HDR fait par le Mac)
//  • branché : Play Original Quality
//  • déjà en 1080p ou moins : Original, rien à convertir
//  • audio AC3 / EAC3 plutôt que DTS-HD ; sous-titres SRT plutôt que PGS
// ---------------------------------------------------------------------------------------------
function convTarget(vMbps) {
  if (vMbps < 6) return { mbps: 10, label: '1080p HD · 10 Mbps' };
  if (vMbps <= 15) return { mbps: 12, label: '1080p HD (Medium) · 12 Mbps' };
  return { mbps: 20, label: '1080p HD (High) · 20 Mbps' };
}
function recommend(versions, st = PX.settings) {
  const dev = MACS[st.mac] || MACS.air13;
  const battery = st.power !== 'plugged';
  const ipad = dev.ipad;
  const f1 = x => x >= 10 ? Math.round(x) : x.toFixed(1).replace('.', ',');
  // Plusieurs versions : sur batterie on prend la 1080p si elle existe (aucune conversion), branché la meilleure
  const rank = v => ({ '4K': 4, '1080p': 3, '720p': 2, SD: 1 }[v.res] || 0);
  const sorted = [...versions].sort((a, b) => rank(b) - rank(a));
  const v1080 = versions.find(v => v.res === '1080p');
  const v = battery && v1080 ? v1080 : sorted[0];
  const lines = [];
  let verdict, setting, headline, chip;

  if (v.res === '4K' && battery) {
    const t = convTarget(v.vMbps || 8);
    verdict = 'conv' + t.mbps; chip = `1080p ${t.mbps}`;
    headline = `Sur batterie : convertir en 1080p ${t.mbps} Mbps`;
    setting = `Quality → Convert → ${t.label}`;
    lines.push({ k: '🎯', lvl: 'ok', t: `Débit vidéo du fichier : ${v.vMbps ? (v.vExact ? '' : '≈ ') + f1(v.vMbps) + ' Mbps' : 'inconnu'} → règle : ${v.vMbps < 6 ? 'moins de 6 Mbps → 10 Mbps' : v.vMbps <= 15 ? '6 à 15 Mbps → 12 Mbps' : 'plus de 15 Mbps → 20 Mbps'}. Plus haut ne serait pas plus beau, juste plus de Wi-Fi.` });
    lines.push({ k: '🔋', lvl: 'ok', t: v.hdr && v.hdr !== 'HDR ?'
      ? `Batterie : ton ${ipad ? 'iPad' : 'Mac'} reçoit du 1080p simple, sans ${v.hdr} — plus de conversion HDR image par image (c'est elle qui vidait la batterie : ~17 %/h mesuré en 4K Dolby Vision, contre ~10 %/h attendus en 1080p).`
      : `Batterie : du 1080p est bien plus léger à décoder et à recevoir que la 4K.` });
    lines.push({ k: '👁', lvl: 'ok', t: `Image : sur un écran de ${dev.w} px de large, la différence 4K / 1080p se voit à peine.${ipad && v.hdr && v.hdr !== 'HDR ?' ? ' Sur l\'iPad Pro tu perds en revanche le HDR, qui lui se voit : garde l\'Original si tu es branché.' : ''}` });
    if (v.total > v.vMbps * 1.6 && v.vExact) lines.push({ k: 'ℹ️', lvl: 'info', t: `Le débit total (${f1(v.total)} Mbps) est gonflé par les pistes audio : c'est bien le débit vidéo (${f1(v.vMbps)}) qui compte.` });
    lines.push({ k: '🗄', lvl: 'mid', t: 'La conversion est faite par la seedbox : si l\'image se fige ou charge souvent, descends d\'un cran.' });
  } else if (v.res === '4K') {
    verdict = 'orig'; chip = 'Original';
    headline = 'Branché : qualité originale';
    setting = 'Quality → Play Original Quality';
    lines.push({ k: '🔌', lvl: 'ok', t: `Sur secteur, la batterie ne compte plus : profite de la vraie 4K${v.hdr && v.hdr !== 'HDR ?' ? ' ' + v.hdr : ''}, sans conversion par la seedbox.` });
    if (versions.length > 1 && v1080) lines.push({ k: '🔋', lvl: 'info', t: 'Sur batterie, choisis plutôt la version 1080p de ce film (Lire la version…) : aucune conversion nécessaire.' });
    else { const t = convTarget(v.vMbps || 8); lines.push({ k: '🔋', lvl: 'info', t: `Sur batterie, passe en ${t.label}.` }); }
  } else {
    verdict = 'orig'; chip = 'Original';
    headline = versions.length > 1 && v === v1080 ? 'Choisis la version 1080p' : `Déjà en ${v.res} : rien à convertir`;
    setting = versions.length > 1 && v === v1080 ? `Lire la version… → 1080p, puis Play Original Quality` : 'Quality → Play Original Quality';
    lines.push({ k: '✅', lvl: 'ok', t: versions.length > 1 && v === v1080
      ? `Ce film existe aussi en 4K, mais la version 1080p se lit telle quelle : pas de conversion, pas de traitement HDR, batterie ménagée.`
      : `Fichier ${v.res} : lu tel quel, c'est le plus économe (pas de conversion, décodage léger).` });
    if (v.hdr && v.hdr !== 'HDR ?') lines.push({ k: '🎨', lvl: 'mid', t: `Ce fichier est en ${v.hdr} : ${ipad ? 'l\'écran de l\'iPad l\'affiche en vrai HDR' : 'le Mac doit l\'adapter à son écran, ce qui coûte un peu de batterie'}.` });
  }

  // Audio et sous-titres (fiche détaillée nécessaire)
  const au = bestAudio(v);
  if (au) {
    if (au.pick && au.anyHeavy) lines.push({ k: '🔊', lvl: 'ok', t: `Audio : choisis « ${au.pick.displayTitle || au.pick.title} » plutôt que la piste DTS / TrueHD, que ${ipad ? 'l\'iPad' : 'le processeur du Mac'} devrait décoder.` });
    else if (au.pick) lines.push({ k: '🔊', lvl: 'ok', t: `Audio : « ${au.pick.displayTitle || au.pick.title} », piste légère ✓` });
    else if (au.heavyOnly) lines.push({ k: '🔊', lvl: 'mid', t: 'Audio : uniquement des pistes DTS / TrueHD — plus gourmandes. Rien de mieux disponible pour ce film.' });
  }
  const sb = bestSubs(v);
  if (sb) {
    const choice = [sb.forced && `« ${sb.forced.displayTitle} » (forcés)`, sb.full && `« ${sb.full.displayTitle} » (complets)`].filter(Boolean);
    if (choice.length) lines.push({ k: '💬', lvl: 'ok', t: `Sous-titres : ${choice.join(' ou ')}${sb.hasImage ? ' — évite les PGS, que la seedbox doit incruster dans l\'image' : ''}.` });
    else if (sb.onlyImage) lines.push({ k: '💬', lvl: 'mid', t: 'Sous-titres : uniquement en PGS (image) — ils obligent la seedbox à les incruster, à éviter pendant une conversion.' });
  }
  if (!v.detailed && v.res === '4K') lines.push({ k: '⏳', lvl: 'info', t: 'Débit estimé : ouvre la fiche pour la valeur exacte (et les pistes audio / sous-titres).' });
  if (versions.length > 1) lines.unshift({ k: '🗂', lvl: 'info', t: `${versions.length} versions sur le serveur : ${versions.map(x => x.res + (x.hdr && x.hdr !== 'HDR ?' ? ' ' + x.hdr : '')).join(' / ')}.` });
  return { verdict, headline, setting, chip, lines, version: v, versions };
}

const VERDICT = {
  orig: { cls: 'ok', icon: '✓', short: 'Original' },
  conv10: { cls: 'dl', icon: '10', short: '1080p 10 Mbps' },
  conv12: { cls: 'dl', icon: '12', short: '1080p 12 Mbps' },
  conv20: { cls: 'warn', icon: '20', short: '1080p 20 Mbps' },
};
function itemReco(it) {
  const det = PX.details[it.ratingKey];
  const vs = (it.Media || []).map(m => mediaInfo(m, det && (det.Media || []).find(d => d.id === m.id)));
  return vs.length ? recommend(vs) : null;
}

// ---------------------------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------------------------
(function () {
  const css = `
    .px-badge { position: absolute; top: 7px; left: 7px; right: 7px; display: flex; justify-content: space-between; pointer-events: none; }
    .px-chip { font-size: 10.5px; font-weight: 600; padding: 2px 7px; border-radius: 999px; background: rgba(15,17,21,.82); border: 1px solid var(--line); backdrop-filter: blur(6px); }
    .px-chip.ok { color: var(--ok); border-color: rgba(48,164,108,.6); } .px-chip.warn { color: #f5a524; border-color: rgba(245,165,36,.6); }
    .px-chip.err { color: var(--danger); border-color: rgba(229,72,77,.6); }
    .px-reco { border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; background: var(--panel2); margin-top: 14px; }
    .px-reco h3 { margin: 0 0 4px; font-size: 16px; } .px-reco .set { font-size: 15px; margin: 8px 0 10px; }
    .px-reco .set b { color: var(--accent); }
    .px-line { display: flex; gap: 10px; font-size: 13px; line-height: 1.45; margin: 7px 0; }
    .px-line .k { width: 22px; flex: none; text-align: center; }
    .px-line.bad { color: #ff8a8d; } .px-line.warn { color: #f5c26b; }
    .px-tech { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .px-ep { display: flex; align-items: center; gap: 10px; padding: 8px 4px; border-bottom: 1px solid #1c2029; cursor: pointer; }
    .px-ep:hover { background: var(--panel); }
    .px-ep .n { width: 54px; flex: none; color: var(--muted); font-size: 12px; }
    .px-ep .t { flex: 1; min-width: 0; font-size: 13px; }
    .px-set select { max-width: 200px; }
    .seg { display: inline-flex; background: var(--bg); border: 1px solid var(--line); border-radius: 9px; padding: 3px; gap: 3px; }
    .seg button { border: none; background: transparent; padding: 5px 12px; border-radius: 6px; color: var(--muted); }
    .seg button.on { background: var(--panel2); color: var(--text); box-shadow: 0 0 0 1px var(--line); }
    .px-chip.dl { color: var(--accent); border-color: rgba(79,140,255,.6); }
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
})();

async function plexInit() {
  if (document.getElementById('plexView')) return;
  const nav = document.querySelector('.tabs');
  const b = document.createElement('button');
  b.dataset.tab = 'plex'; b.style.order = 9;
  b.innerHTML = '<i>🎞️</i><span>Plex</span>';
  b.onclick = () => switchTab('plex');
  nav.appendChild(b);
  const v = document.createElement('div');
  v.id = 'plexView'; v.className = 'view hidden';
  document.getElementById('app').appendChild(v);
  PX.el = v;
  TAB_HOOKS.plex = { enter: () => pxEnter() };
  if (localStorage.getItem('seedboxui_tab') === 'plex' && TAB !== 'plex') switchTab('plex');
}
function plexReset() {
  document.querySelector('.tabs button[data-tab="plex"]')?.remove();
  document.getElementById('plexView')?.remove();
  PX.ok = false; PX.sections = []; PX.items = {}; PX.details = {}; PX.view = null;
}
// Brancher Plex sur l'initialisation des autres onglets
{
  const _init = window.arrInit, _reset = window.arrReset;
  window.arrInit = async function () { plexInit(); return _init.apply(this, arguments); };
  window.arrReset = function () { plexReset(); return _reset.apply(this, arguments); };
}

async function pxEnter() {
  if (PX.ok) return;
  const v = PX.el;
  v.innerHTML = '<div class="card" style="text-align:center"><span class="spinner"></span> Connexion à Plex…</div>';
  let st;
  try { st = await api('/api/plex/status'); } catch (e) { st = { connected: false, error: e.message }; }
  if (!st.connected) return pxLogin(st);
  PX.ok = true; PX.server = st;
  pxBuild();
  try {
    const s = await pget('/library/sections');
    PX.sections = (s.Directory || []).filter(d => d.type === 'movie' || d.type === 'show');
    PX.view = PX.view || (PX.sections[0] && PX.sections[0].key);
    pxRender(); if (PX.view) pxLoadSection(PX.view);
  } catch (e) { $('#pxMain').innerHTML = `<div class="empty err">${esc(e.message)}</div>`; }
}

function pxLogin(st) {
  PX.el.innerHTML = `<div class="card">
    <h2>Plex</h2>
    <p class="sub">${st.needs_login ? 'Je n\'ai pas trouvé Plex sur la seedbox (ou son jeton). Connecte ton compte Plex pour continuer :' : 'Plex ne répond pas.'}</p>
    ${st.error ? `<div class="err" style="word-break:break-word">${esc(st.error)}</div>` : ''}
    <button class="primary" id="pxLink">Se connecter avec mon compte Plex</button>
    <button id="pxRetry" style="width:100%;margin-top:8px">Réessayer</button>
    <div id="pxPin" class="hint"></div></div>`;
  $('#pxRetry').onclick = async () => { PX.ok = false; await api('/api/plex/status?refresh=1').catch(() => {}); pxEnter(); };
  $('#pxLink').onclick = async () => {
    try {
      const p = await post('/api/plex/pin', {});
      $('#pxPin').innerHTML = `Une page Plex va s'ouvrir : connecte-toi et autorise « Seedbox UI ».<br>
        Si elle ne s'ouvre pas : <a href="${esc(p.url)}" target="_blank" style="color:var(--accent)">ouvrir la page de connexion Plex</a>
        <div style="margin-top:10px"><span class="spinner"></span> En attente de l'autorisation…</div>`;
      window.open(p.url, '_blank');
      const t0 = Date.now();
      const poll = async () => {
        if (Date.now() - t0 > 10 * 60 * 1000) { $('#pxPin').textContent = 'Délai dépassé, recommence.'; return; }
        const r = await api('/api/plex/pin/' + p.id).catch(() => ({}));
        if (r.done) { if (r.connected) { toast('Plex connecté ✓'); pxEnter(); } else $('#pxPin').textContent = r.error || 'Compte connecté, mais aucun serveur Plex joignable.'; return; }
        setTimeout(poll, 2000);
      };
      setTimeout(poll, 2500);
    } catch (e) { toast(e.message, true); }
  };
}

function pxBuild() {
  const s = PX.settings;
  PX.el.innerHTML = `
    <div class="toolbar px-set">
      <select id="pxMac"><option value="air13">💻 MacBook Air 13"</option><option value="air15">💻 MacBook Air 15"</option><option value="ipadpro11">📱 iPad Pro 11" (M5)</option></select>
      <div class="seg" id="pxPower"><button data-p="battery">🔋 Sur batterie</button><button data-p="plugged">🔌 Branché</button></div>
      <div class="ar-stats" id="pxStats"></div>
      <input type="text" id="pxFilter" placeholder="Filtrer…" style="width:170px;margin-left:10px">
    </div>
    <div class="ar-layout"><aside class="ar-side" id="pxSide"></aside><div class="ar-main" id="pxMain"><div class="empty"><span class="spinner"></span> Chargement…</div></div></div>`;
  $('#pxMac').value = MACS[s.mac] ? s.mac : 'air13';
  const save = () => { try { localStorage.setItem('px_settings', JSON.stringify(PX.settings)); } catch {} pxRender(); };
  const drawPower = () => document.querySelectorAll('#pxPower button').forEach(b => b.classList.toggle('on', b.dataset.p === (PX.settings.power || 'battery')));
  drawPower();
  $('#pxMac').onchange = () => { PX.settings.mac = $('#pxMac').value; save(); };
  document.querySelectorAll('#pxPower button').forEach(b => b.onclick = () => { PX.settings.power = b.dataset.p; drawPower(); save(); });
  $('#pxFilter').oninput = () => pxRender();
}

async function pxLoadSection(key) {
  const sec = PX.sections.find(s => s.key === key);
  if (!sec || PX.items[key]) { pxRender(); return; }
  $('#pxMain').innerHTML = '<div class="empty"><span class="spinner"></span> Lecture de la bibliothèque…</div>';
  try {
    const r = await pget(`/library/sections/${key}/all?type=${sec.type === 'movie' ? 1 : 2}&includeGuids=0`);
    PX.items[key] = r.Metadata || [];
    pxRender();
    if (sec.type === 'movie') pxDetailsBackground(PX.items[key]);
  } catch (e) { $('#pxMain').innerHTML = `<div class="empty err">${esc(e.message)}</div>`; }
}

// Les infos HDR / Dolby Vision ne sont que dans la fiche détaillée : on les charge en arrière-plan pour les 4K
async function pxDetailsBackground(items) {
  const todo = items.filter(it => (it.Media || []).some(m => m.videoResolution === '4k' || +m.width >= 3000) && !PX.details[it.ratingKey]);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const it = todo[i++];
      try { const d = await pget('/library/metadata/' + it.ratingKey); PX.details[it.ratingKey] = (d.Metadata || [])[0] || {}; } catch {}
      if (i % 6 === 0 && TAB === 'plex') pxRender();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (TAB === 'plex') pxRender();
}

function pxRender() {
  if (!$('#pxSide')) return;
  const items = PX.items[PX.view] || [];
  const sec = PX.sections.find(s => s.key === PX.view);
  const isMovie = sec && sec.type === 'movie';
  const recos = new Map(isMovie ? items.map(it => [it.ratingKey, itemReco(it)]) : []);
  const count = f => items.filter(it => f(recos.get(it.ratingKey))).length;
  const F = [['all', 'Tous', () => true], ['orig', '✓ Qualité originale', r => r && r.verdict === 'orig'],
             ['conv10', '1080p · 10 Mbps', r => r && r.verdict === 'conv10'], ['conv12', '1080p · 12 Mbps', r => r && r.verdict === 'conv12'],
             ['conv20', '1080p · 20 Mbps', r => r && r.verdict === 'conv20']];
  let side = '<h4>Bibliothèques</h4>' + PX.sections.map(s => sideLink(`data-sec="${s.key}"`, `${s.type === 'movie' ? '🎬' : '📺'} ${esc(s.title)}`, PX.items[s.key] ? PX.items[s.key].length : '', s.key === PX.view)).join('');
  if (isMovie) side += `<h4>${PX.settings.power === 'plugged' ? 'Réglage (branché)' : 'Réglage sur batterie'}</h4>` + F.map(([k, l, fn]) => sideLink(`data-f="${k}"`, l, count(fn), PX.filter === k)).join('');
  side += `<h4>Serveur</h4><div class="muted" style="font-size:12px;padding:0 9px">${esc(PX.server?.server || '')}${PX.server?.relay ? ' (relais Plex)' : ''}<br><a class="link" id="pxOut">Changer de compte</a></div>`;
  $('#pxSide').innerHTML = side;
  $('#pxSide').querySelectorAll('a[data-sec]').forEach(a => a.onclick = () => { PX.view = a.dataset.sec; PX.filter = 'all'; pxLoadSection(PX.view); });
  $('#pxSide').querySelectorAll('a[data-f]').forEach(a => a.onclick = () => { PX.filter = a.dataset.f; pxRender(); });
  $('#pxOut').onclick = async () => { await post('/api/plex/logout', {}); PX.ok = false; PX.items = {}; pxEnter(); };
  const scr = MACS[PX.settings.mac];
  $('#pxStats').innerHTML = `<span>Écran : <b>${scr.w}×${scr.h}</b></span>`;
  if (!sec) { $('#pxMain').innerHTML = '<div class="empty">Aucune bibliothèque de films ou de séries</div>'; return; }
  const q = $('#pxFilter').value.toLowerCase();
  const f = (F.find(x => x[0] === PX.filter) || F[0])[2];
  const list = items.filter(it => (!q || it.title.toLowerCase().includes(q)) && (!isMovie || f(recos.get(it.ratingKey))))
    .sort((a, b) => (a.titleSort || a.title).localeCompare(b.titleSort || b.title, 'fr'));
  if (!list.length) { $('#pxMain').innerHTML = `<div class="empty">${items.length ? 'Aucun titre ne correspond' : 'Bibliothèque vide'}</div>`; return; }
  $('#pxMain').innerHTML = `<div class="posters">${list.map(it => {
    const r = recos.get(it.ratingKey); const vd = r && VERDICT[r.verdict];
    const res = r ? r.version.res : '';
    return `<div class="pcard" data-k="${it.ratingKey}" title="${esc(it.title)}${it.year ? ` (${it.year})` : ''}">
      <div class="pimg" style="background-image:url('${pimg(it.thumb)}')"></div>
      ${r ? `<div class="px-badge"><span class="px-chip">${res}${r.versions.length > 1 ? ` +${r.versions.length - 1}` : ''}</span><span class="px-chip ${vd.cls}" title="${esc(r.headline)}">${vd.cls === 'ok' ? '✓' : '→ ' + r.chip}</span></div>` : ''}
      <div class="pmeta"><div class="pt">${esc(it.title)}</div>
        <div class="ps"><span>${it.year || (it.childCount ? it.childCount + ' saison(s)' : '')}</span><span>${r ? `<span style="color:var(--${vd.cls === 'ok' ? 'ok' : 'accent'})">${vd.short}</span>` : (it.leafCount ? it.leafCount + ' ép.' : '')}</span></div></div>
    </div>`; }).join('')}</div>`;
  $('#pxMain').querySelectorAll('[data-k]').forEach(el => el.onclick = () => isMovie ? pxMovie(el.dataset.k) : pxShow(el.dataset.k));
}

function recoHtml(r) {
  const vd = VERDICT[r.verdict]; const v = r.version;
  const f1 = x => x >= 10 ? Math.round(x) : x.toFixed(1).replace('.', ',');
  const chips = [v.res, v.hdr && v.hdr !== 'HDR ?' ? v.hdr : '', v.codec.toUpperCase(),
                 v.vMbps ? `vidéo ${v.vExact ? '' : '≈'}${f1(v.vMbps)} Mbps` : '', v.size ? fmtSize(v.size) : ''].filter(Boolean);
  return `<div class="px-reco">
    <h3><span class="badge ${vd.cls}" style="font-size:12px;margin-right:6px">${PX.settings.power === 'plugged' ? '🔌' : '🔋'}</span>${esc(r.headline)}</h3>
    <div class="set">Dans Plex : <b>${esc(r.setting)}</b></div>
    ${r.lines.map(l => `<div class="px-line ${l.lvl}"><span class="k">${l.k}</span><span>${esc(l.t)}</span></div>`).join('')}
    <div class="px-tech">${chips.map(c => `<span class="badge">${esc(c)}</span>`).join('')}</div>
    ${r.versions.length > 1 ? `<div class="section-t">Toutes les versions</div>${r.versions.map(x => `<div class="muted" style="font-size:12px;margin:3px 0">${x === v ? '→ ' : '• '}${esc([x.res, x.hdr && x.hdr !== 'HDR ?' ? x.hdr : '', x.codec.toUpperCase(), x.vMbps ? 'vidéo ' + f1(x.vMbps) + ' Mbps' : '', x.size ? fmtSize(x.size) : ''].filter(Boolean).join(' · '))}</div>`).join('')}` : ''}
  </div>`;
}

async function pxMovie(key) {
  const body = sheet('Plex', '<div class="empty"><span class="spinner"></span></div>');
  let it;
  try { it = (await pget('/library/metadata/' + key)).Metadata[0]; PX.details[key] = it; }
  catch (e) { body.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  const r = itemReco(it);
  $('#sheetTitle').textContent = `${it.title}${it.year ? ` (${it.year})` : ''}`;
  body.innerHTML = `<div class="mv-head">
      <div class="poster" style="background-image:url('${pimg(it.thumb, 400)}')"></div>
      <div style="flex:1;min-width:0"><h2>${esc(it.title)}</h2>
        <div class="mv-sub"><span>${it.year || ''}</span>${it.duration ? `<span>${Math.floor(it.duration / 3600000)} h ${String(Math.round(it.duration / 60000) % 60).padStart(2, '0')}</span>` : ''}${it.contentRating ? `<span class="badge">${esc(it.contentRating)}</span>` : ''}</div>
        <div class="mv-ov">${esc(it.summary || '')}</div>
        ${r ? recoHtml(r) : '<p class="muted">Pas d\'informations techniques sur ce fichier.</p>'}
      </div></div>`;
  pxRender();
}

async function pxShow(key) {
  const body = sheet('Plex', '<div class="empty"><span class="spinner"></span> Analyse des épisodes…</div>');
  let show, eps;
  try {
    [show, eps] = await Promise.all([pget('/library/metadata/' + key), pget(`/library/metadata/${key}/allLeaves`)]);
    show = (show.Metadata || [])[0] || {}; eps = eps.Metadata || [];
  } catch (e) { body.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  $('#sheetTitle').textContent = show.title || 'Série';
  const recos = eps.map(e => ({ e, r: itemReco(e) }));
  const counts = {}; recos.forEach(({ r }) => { if (r) counts[r.verdict] = (counts[r.verdict] || 0) + 1; });
  // Réglage dominant pour la série
  const main = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const sample = main && recos.find(x => x.r && x.r.verdict === main[0]).r;
  const seasons = {};
  recos.forEach(x => { (seasons[x.e.parentIndex ?? 0] = seasons[x.e.parentIndex ?? 0] || []).push(x); });
  body.innerHTML = `<div class="mv-head">
      <div class="poster" style="width:120px;background-image:url('${pimg(show.thumb, 300)}')"></div>
      <div style="flex:1;min-width:0"><h2>${esc(show.title || '')}</h2>
        <div class="mv-sub"><span>${show.year || ''}</span><span>${eps.length} épisode(s)</span>
          ${Object.entries(counts).map(([k, n]) => `<span class="badge ${VERDICT[k].cls}">${VERDICT[k].icon} ${n}</span>`).join('')}</div>
        ${sample ? `<p style="margin:12px 0 0">Pour la plupart des épisodes : <b style="color:var(--accent)">${esc(sample.setting)}</b>. Touche un épisode pour le détail.</p>` : ''}
      </div></div>
    ${Object.keys(seasons).sort((a, b) => a - b).map(s => `<div class="section-t">${+s === 0 ? 'Spéciaux' : 'Saison ' + s}</div>` +
      seasons[s].map(({ e, r }) => { const vd = r && VERDICT[r.verdict];
        return `<div class="px-ep" data-k="${e.ratingKey}"><span class="n">É${String(e.index ?? '?').padStart(2, '0')}</span>
          <span class="t">${esc(e.title)}</span>${r ? `<span class="badge">${r.version.res}</span> <span class="badge ${vd.cls}">${vd.icon} ${vd.short}</span>` : ''}</div>`; }).join('')).join('')}
    <div id="pxEpDetail"></div>`;
  body.querySelectorAll('.px-ep').forEach(el => el.onclick = async () => {
    const box = body.querySelector('#pxEpDetail');
    box.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
    try {
      const d = (await pget('/library/metadata/' + el.dataset.k)).Metadata[0]; PX.details[el.dataset.k] = d;
      const r = itemReco(d);
      box.innerHTML = `<div class="section-t">${esc(`S${String(d.parentIndex).padStart(2, '0')}E${String(d.index).padStart(2, '0')} — ${d.title}`)}</div>` + (r ? recoHtml(r) : '');
      box.scrollIntoView({ behavior: 'smooth' });
    } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  });
}

if (typeof TOKEN !== 'undefined' && TOKEN) plexInit();
