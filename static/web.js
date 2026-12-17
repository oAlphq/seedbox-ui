// =====================================================================
// Seedbox UI — connexion web (mot de passe + Face ID / Touch ID) et installateur
// =====================================================================

// ---------- outils WebAuthn (clés d'accès) ----------
const B64U = {
  dec: s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)),
  enc: buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
};
const passkeySupported = () => !!(window.PublicKeyCredential && navigator.credentials);
async function platformAuthAvailable() {
  try { return passkeySupported() && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}
function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Macintosh/.test(ua)) return navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac';
  if (/Android/.test(ua)) return 'Android';
  return 'Navigateur';
}
async function jpost(url, body, withToken = false) {
  const h = { 'Content-Type': 'application/json' };
  if (withToken) h['X-Token'] = TOKEN;
  const res = await fetch(url, { method: 'POST', headers: h, body: JSON.stringify(body || {}) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || ('Erreur ' + res.status));
  return d;
}

// ---------- écran de connexion web ----------
async function showWebLogin(st) {
  TOKEN = null;
  $('#app').classList.add('hidden'); $('#login').classList.add('hidden'); $('#wlogin').classList.remove('hidden');
  $('#wWho').textContent = st.who || window.SEEDBOX_WHO || '';
  const canPk = (st.passkeys > 0) && passkeySupported();
  $('#wPasskey').classList.toggle('hidden', !canPk);
  $('#wOr').classList.toggle('hidden', !canPk);
  $('#wOr').style.display = canPk ? 'flex' : 'none';
  if (st.locked) $('#wErr').textContent = `Trop d'essais. Réessaie dans ${Math.max(1, Math.round(st.locked / 60))} min.`;
  if (!canPk) $('#wPass').focus();
}
async function afterWebLogin(r) {
  TOKEN = r.token; INFO = r.info;
  $('#wPass').value = '';
  showApp(); go(localStorage.getItem('seedboxui_cwd') || INFO.home, true);
  if (localStorage.getItem('seedboxui_tab') === 'torrents') switchTab('torrents');
  if (window.arrInit) arrInit();
}
$('#wForm').onsubmit = async e => {
  e.preventDefault();
  const b = $('#wBtn'); b.disabled = true; b.innerHTML = '<span class="spinner"></span>'; $('#wErr').textContent = '';
  try {
    const r = await jpost('/api/login', { password: $('#wPass').value });
    await afterWebLogin(r);
    // Proposer Face ID / Touch ID si cet appareil sait le faire et n'a pas encore de clé
    const st = await fetch('/api/passkeys', { headers: { 'X-Token': TOKEN } }).then(x => x.json()).catch(() => ({ passkeys: [] }));
    if (await platformAuthAvailable() && !localStorage.getItem('sbx_pk_' + deviceName()) && !localStorage.getItem('sbx_pk_skip')) {
      const ok = await dialog('Activer Face ID / Touch ID ?', `La prochaine fois, tu pourras te connecter d'un regard ou d'une empreinte, sans taper le mot de passe.<br><br><span class="muted" style="font-size:12px">${(st.passkeys || []).length} clé(s) déjà enregistrée(s) sur d'autres appareils.</span>`, { okText: 'Activer' });
      if (ok) await registerPasskey(); else try { localStorage.setItem('sbx_pk_skip', '1'); } catch {}
    }
  } catch (err) { $('#wErr').textContent = err.message; }
  b.disabled = false; b.textContent = 'Se connecter';
};
$('#wPasskey').onclick = async () => {
  $('#wErr').textContent = '';
  try {
    const { ticket, options: o } = await jpost('/api/passkey/login/begin');
    const cred = await navigator.credentials.get({ publicKey: {
      ...o, challenge: B64U.dec(o.challenge),
      allowCredentials: (o.allowCredentials || []).map(c => ({ ...c, id: B64U.dec(c.id) })) } });
    const r = await jpost('/api/passkey/login/finish', { ticket, credential: {
      id: cred.id, rawId: B64U.enc(cred.rawId), type: cred.type,
      response: { clientDataJSON: B64U.enc(cred.response.clientDataJSON), authenticatorData: B64U.enc(cred.response.authenticatorData),
                  signature: B64U.enc(cred.response.signature), userHandle: cred.response.userHandle ? B64U.enc(cred.response.userHandle) : null },
      clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {} } });
    await afterWebLogin(r);
  } catch (e) {
    $('#wErr').textContent = e.name === 'NotAllowedError' ? 'Authentification annulée.' : e.message;
  }
};
async function registerPasskey() {
  try {
    const { ticket, options: o } = await jpost('/api/passkey/register/begin', {}, true);
    const cred = await navigator.credentials.create({ publicKey: {
      ...o, challenge: B64U.dec(o.challenge), user: { ...o.user, id: B64U.dec(o.user.id) },
      excludeCredentials: (o.excludeCredentials || []).map(c => ({ ...c, id: B64U.dec(c.id) })) } });
    await jpost('/api/passkey/register/finish', { ticket, name: deviceName(), credential: {
      id: cred.id, rawId: B64U.enc(cred.rawId), type: cred.type,
      response: { clientDataJSON: B64U.enc(cred.response.clientDataJSON), attestationObject: B64U.enc(cred.response.attestationObject),
                  transports: cred.response.getTransports ? cred.response.getTransports() : [] },
      clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
      authenticatorAttachment: cred.authenticatorAttachment || undefined } }, true);
    try { localStorage.setItem('sbx_pk_' + deviceName(), '1'); } catch {}
    toast('Face ID / Touch ID activé pour cet appareil');
    return true;
  } catch (e) {
    toast(e.name === 'InvalidStateError' ? 'Cet appareil a déjà une clé d\'accès.' : e.name === 'NotAllowedError' ? 'Activation annulée.' : e.message, true);
    return false;
  }
}

// ---------- sécurité (version web) : section de la fenêtre Réglages ----------
function securitySection(body) {
  const draw = async () => {
    let list = [];
    try { list = (await fetch('/api/passkeys', { headers: { 'X-Token': TOKEN } }).then(x => x.json())).passkeys || []; } catch {}
    body.innerHTML = `
      <div class="section-t">Face ID / Touch ID (clés d'accès)</div>
      ${list.length ? `<table><tbody>${list.map(p => `<tr><td>${ic('key')} ${esc(p.name || 'Appareil')}</td><td class="muted">ajoutée le ${p.created ? new Date(p.created * 1000).toLocaleDateString('fr-FR') : '?'}</td>
        <td style="text-align:right"><button class="iconbtn danger" data-del="${esc(p.id)}">Retirer</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Aucune clé enregistrée : la connexion se fait seulement par mot de passe.</p>'}
      <div style="margin-top:12px"><button class="primary" id="secAdd" ${passkeySupported() ? '' : 'disabled'}>Activer sur cet appareil (${esc(deviceName())})</button></div>
      <div class="section-t">Sessions</div>
      <p class="muted" style="font-size:13px">Chaque appareil reste connecté 30 jours après sa dernière utilisation.</p>
      <button class="danger" id="secAll">Déconnecter tous les appareils</button>
      <div class="section-t">Sur l'iPhone</div>
      <p class="muted" style="font-size:13px">Dans Safari : bouton Partager → « Sur l'écran d'accueil ». Seedbox UI s'ouvrira alors comme une appli, en plein écran.</p>`;
    body.querySelector('#secAdd').onclick = async () => { if (await registerPasskey()) draw(); };
    body.querySelector('#secAll').onclick = async () => {
      if (!(await dialog('Déconnecter tous les appareils ?', 'Il faudra se reconnecter partout, y compris ici.', { okText: 'Déconnecter', danger: true }))) return;
      await jpost('/api/logout', { all: true }); location.reload();
    };
    body.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!(await dialog('Retirer cette clé ?', 'Cet appareil devra utiliser le mot de passe.', { okText: 'Retirer', danger: true }))) return;
      try { await jpost('/api/passkey/delete', { id: b.dataset.del }, true); draw(); } catch (e) { toast(e.message, true); }
    });
  };
  draw();
}

// ---------- réglages : langue, onglet Plex, (version web) sécurité ----------
$('#btnSettings').onclick = () => {
  const lang = document.documentElement.lang === 'en' ? 'en' : 'fr';
  const body = sheet('Réglages', `
    <div class="section-t" style="margin-top:0">Langue</div>
    <select id="setLang"><option value="fr">Français</option><option value="en">English</option></select>
    <div class="section-t">Onglet Plex</div>
    <label class="chk"><input type="checkbox" id="setPlexOpt"> Optimisation de la résolution</label>
    <p class="muted" style="font-size:13px">Activée : l'onglet Plex conseille le réglage de lecture film par film (conversion en 1080p sur batterie). Désactivée : simple bibliothèque, avec la qualité et les caractéristiques de chaque film.</p>
    ${SERVER_MODE ? '<div id="secBox"></div>' : ''}`);
  const sel = body.querySelector('#setLang'); sel.value = lang;
  sel.onchange = async () => { try { await post('/api/lang', { lang: sel.value }); location.reload(); } catch (e) { sel.value = lang; toast(e.message, true); } };
  const opt = body.querySelector('#setPlexOpt'); opt.checked = pxOpt();
  opt.onchange = () => pxSetOpt(opt.checked);
  if (SERVER_MODE) securitySection(body.querySelector('#secBox'));
};

// ---------- installateur (appli Mac) ----------
$('#btnDeploy').onclick = async () => {
  const st = await api('/api/deploy/status').catch(() => ({}));
  const url = `https://${INFO.username}.${INFO.host}/seedboxui/`;
  const body = sheet('Installer Seedbox UI sur la seedbox', `
    <p style="margin-top:0">Seedbox UI sera installé <b>directement sur ta seedbox</b> et accessible depuis ton iPhone (ou n'importe quel navigateur), même quand ce Mac est éteint :</p>
    <p style="font-size:16px;margin:10px 0 18px"><b>${esc(url)}</b></p>
    ${st.installed ? `<p class="badge ok" style="font-size:12px">Déjà installé — relancer met à jour les fichiers (tes clés Face ID sont conservées)</p>` : ''}
    <div class="formgrid" style="margin-top:12px">
      <label class="l">Mot de passe web</label><input type="password" id="dpPass" autocomplete="new-password" placeholder="${st.installed ? 'laisser vide pour garder l\'actuel' : '10 caractères minimum'}">
      <label class="l">Confirmer</label><input type="password" id="dpPass2" autocomplete="new-password">
      <div class="help">Utilisé pour se connecter depuis le web. Choisis-le différent du mot de passe SSH. Tu pourras ensuite activer Face ID sur l'iPhone.</div>
      <label class="l">Port</label><input type="number" id="dpPort" value="${st.port || 39864}">
      <div class="help">Un port libre de ta plage Ultra.cc (commande <code>app-ports free</code>).</div>
    </div>
    <div class="section-t">Ce qui va être fait</div>
    <ol class="muted" style="font-size:13px;line-height:1.7;margin:0;padding-left:20px">
      <li>Copie des fichiers dans <code>~/seedboxui-web</code></li><li>Installation de Python et des composants (1 à 3 min)</li>
      <li>Démarrage automatique (service systemd utilisateur)</li><li>Publication via nginx sur <code>/seedboxui/</code>, avec vérification et retour arrière en cas d'erreur</li></ol>
    <pre id="dpLog" class="hidden" style="margin-top:14px;max-height:260px"></pre>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px"><button class="primary" id="dpGo">${st.installed ? 'Mettre à jour' : 'Installer'}</button></div>`);
  const log = body.querySelector('#dpLog');
  const go = body.querySelector('#dpGo');
  const poll = async () => {
    const s = await api('/api/deploy/status').catch(e => ({ error: e.message }));
    log.classList.remove('hidden');
    log.textContent = (s.log || []).join('\n') || '…';
    log.scrollTop = log.scrollHeight;
    if (s.running) { setTimeout(poll, 1200); return; }
    go.disabled = false; go.textContent = 'Relancer';
    if (s.ok) {
      log.insertAdjacentHTML('afterend', `<div class="card" style="margin:16px 0 0;max-width:none;padding:18px">
        <b>Installé !</b><p style="margin:8px 0">Sur ton iPhone, ouvre dans Safari :<br><a href="${esc(s.url)}" target="_blank" style="color:var(--accent);font-size:16px">${esc(s.url)}</a></p>
        <p class="muted" style="font-size:13px;margin:0">Puis Partager → « Sur l'écran d'accueil », et active Face ID à la première connexion.</p></div>`);
    } else if (s.error) toast(s.error, true);
  };
  if (st.running) { go.disabled = true; go.innerHTML = '<span class="spinner"></span> En cours…'; poll(); }
  go.onclick = async () => {
    const p1 = body.querySelector('#dpPass').value, p2 = body.querySelector('#dpPass2').value;
    if (!st.installed && p1.length < 10) return toast('Choisis un mot de passe web d\'au moins 10 caractères', true);
    if (p1 && p1.length < 10) return toast('Le mot de passe doit faire au moins 10 caractères', true);
    if (p1 !== p2) return toast('Les deux mots de passe ne correspondent pas', true);
    go.disabled = true; go.innerHTML = '<span class="spinner"></span> Installation…';
    try { await post('/api/deploy', { password: p1, port: +body.querySelector('#dpPort').value }); poll(); }
    catch (e) { toast(e.message, true); go.disabled = false; go.textContent = 'Installer'; }
  };
};
