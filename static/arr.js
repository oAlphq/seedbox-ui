// =====================================================================
// Seedbox UI — onglets Radarr et Prowlarr
// Utilise les outils de index.html : $, api, post, dialog, toast, esc, fmtSize, fmtDate,
// switchTab, go, TAB, TAB_HOOKS, render, SEL.
// =====================================================================

const ARR = { apps: {}, loaded: false };

// ---------- styles propres aux applis ----------
(function () {
  const css = `
  .ar-layout { display: flex; align-items: flex-start; }
  .ar-side { width: 200px; flex: none; padding: 12px 10px 12px 16px; position: sticky; top: var(--hdr, 53px); }
  .ar-side h4 { margin: 14px 8px 6px; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; font-weight: 500; }
  .ar-side a { display: flex; justify-content: space-between; gap: 8px; padding: 6px 9px; border-radius: 7px; color: var(--text); text-decoration: none; cursor: pointer; font-size: 13px; }
  .ar-side a:hover { background: var(--panel); }
  .ar-side a.active { background: var(--sel); }
  .ar-side a span:last-child { color: var(--muted); font-size: 12px; }
  .ar-main { flex: 1; min-width: 0; padding: 12px 16px 50px 4px; }
  .ar-stats { margin-left: auto; display: flex; gap: 14px; align-items: center; color: var(--muted); font-size: 13px; white-space: nowrap; }
  .ar-stats b { color: var(--text); font-weight: 500; }
  .posters { display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 16px; }
  .pcard { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; cursor: pointer; transition: transform .12s, border-color .12s; position: relative; }
  .pcard:hover { transform: translateY(-2px); border-color: var(--accent); }
  .pcard .pimg { aspect-ratio: 2/3; background: var(--panel2) center/cover no-repeat; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 34px; }
  .pcard .pbar { height: 4px; }
  .pcard .pmeta { padding: 8px 10px 10px; }
  .pcard .pt { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pcard .ps { font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; margin-top: 2px; }
  .pcard .pdl { position: absolute; left: 8px; right: 8px; top: 8px; }
  .bar-ok { background: var(--ok); } .bar-err { background: var(--danger); } .bar-off { background: #4b5263; } .bar-dl { background: var(--accent); } .bar-warn { background: #f5a524; }
  .mv-head { display: flex; gap: 20px; }
  .mv-head .poster { width: 170px; flex: none; aspect-ratio: 2/3; border-radius: 10px; background: var(--panel2) center/cover no-repeat; border: 1px solid var(--line); }
  .mv-head h2 { margin: 0 0 4px; font-size: 22px; }
  .mv-sub { color: var(--muted); font-size: 13px; display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  .mv-ov { margin: 12px 0; line-height: 1.5; font-size: 14px; color: #c9cdd8; }
  .mv-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
  .grid2 { display: grid; grid-template-columns: 150px 1fr; gap: 7px 14px; font-size: 13px; margin-top: 16px; }
  .grid2 > div:nth-child(odd) { color: var(--muted); }
  .section-t { margin: 22px 0 8px; font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
  .lookup { display: flex; gap: 12px; padding: 10px; border: 1px solid var(--line); border-radius: 10px; margin-bottom: 10px; cursor: pointer; background: var(--panel); }
  .lookup:hover { border-color: var(--accent); }
  .lookup .lp { width: 70px; flex: none; aspect-ratio: 2/3; border-radius: 6px; background: var(--panel2) center/cover no-repeat; }
  .lookup p { margin: 4px 0 0; font-size: 13px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .cal-day { margin: 18px 0 8px; font-size: 13px; color: var(--muted); text-transform: capitalize; }
  .formgrid { display: grid; grid-template-columns: 200px 1fr; gap: 10px 16px; align-items: center; }
  .formgrid label.l { color: var(--muted); font-size: 13px; }
  .formgrid .help { grid-column: 2; color: var(--muted); font-size: 12px; margin-top: -6px; }
  table.ar td, table.ar th { font-size: 13px; }
  table.ar th { top: var(--hdr, 53px); }
  .sheet-body table th { position: static; }
  .iconbtn { padding: 4px 8px; }
  table.fit { table-layout: fixed; width: 100%; }
  table.fit td { overflow-wrap: anywhere; vertical-align: middle; padding-top: 9px; padding-bottom: 9px; }
  .ar-main { overflow-wrap: anywhere; }
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
})();

// ---------- outils ----------
async function arrApi(app, method, path, body) {
  const opts = { method, headers: { 'X-Token': TOKEN } };
  if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const res = await fetch(`/api/arr/${app}/${path}`, opts);
  const txt = await res.text();
  if (!res.ok) { let m = txt; try { m = JSON.parse(txt).error; } catch {} throw new Error(m || ('Erreur ' + res.status)); }
  try { return txt ? JSON.parse(txt) : null; } catch { return txt; }
}
const aget = (app, path) => arrApi(app, 'GET', path);
function ago(iso) {
  if (!iso) return '';
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 3600) return Math.max(1, Math.round(d / 60)) + ' min';
  if (d < 86400) return Math.round(d / 3600) + ' h';
  if (d < 86400 * 60) return Math.round(d / 86400) + ' j';
  if (d < 86400 * 730) return Math.round(d / 86400 / 30) + ' mois';
  return Math.round(d / 86400 / 365) + ' ans';
}
const fdate = iso => iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const fdt = iso => iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
function img(images, type, size = 'w342') {
  const i = (images || []).find(x => x.coverType === type);
  if (!i) return '';
  let u = i.remoteUrl || '';
  if (u.includes('image.tmdb.org')) u = u.replace(/\/t\/p\/[^/]+\//, `/t/p/${size}/`);
  return u;
}
function sideLink(attrs, label, count, active) {
  return `<a ${attrs} class="${active ? 'active' : ''}"><span>${label}</span><span>${count ?? ''}</span></a>`;
}

// Fenêtre large
function sheet(title, html) {
  $('#sheetTitle').textContent = title;
  $('#sheetBody').innerHTML = html;
  const d = $('#sheet');
  if (!d.open) d.showModal();
  $('#sheetBody').scrollTop = 0;
  return $('#sheetBody');
}
function closeSheet() { const d = $('#sheet'); if (d.open) d.close(); }
$('#sheetClose').onclick = closeSheet;
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

// =====================================================================
// Détection et onglets
// =====================================================================
async function arrInit() {
  if (ARR.loaded) return;
  ARR.loaded = true;
  let r;
  try { r = await api('/api/arr/apps'); } catch (e) { ARR.loaded = false; return; }
  const nav = document.querySelector('.tabs');
  const order = { radarr: 1, prowlarr: 2 };
  r.apps.sort((x, y) => (order[x.type] || 9) - (order[y.type] || 9));
  for (const a of r.apps) {
    if (!a.supported) continue;
    ARR.apps[a.type] = a;
    if (document.getElementById(a.type + 'View')) continue;
    const b = document.createElement('button');
    b.dataset.tab = a.type;
    b.onclick = () => switchTab(a.type);
    nav.appendChild(b);
    arrTabButton(a);
    const v = document.createElement('div');
    v.id = a.type + 'View'; v.className = 'view hidden';
    document.getElementById('app').appendChild(v);
    if (a.type === 'radarr') RD.build(v, a); else PW.build(v, a);
  }
  const saved = localStorage.getItem('seedboxui_tab');
  if (saved && ARR.apps[saved] && TAB !== saved) switchTab(saved);
}
// Met à jour le libellé de l'onglet (point rouge si l'appli ne répond pas)
function arrTabButton(a) {
  const b = document.querySelector(`.tabs button[data-tab="${a.type}"]`);
  if (!b) return;
  const icon = a.type === 'radarr' ? '🎬' : '🔎';
  b.innerHTML = `<i>${icon}</i><span>${a.type === 'radarr' ? 'Radarr' : 'Prowlarr'}${a.connected ? '' : ' <b style="color:var(--danger)">●</b>'}</span>`;
  b.title = a.connected ? `${a.instance || a.type} ${a.version || ''} (${a.mode})` : `Injoignable : ${a.error || ''}`;
}
// Nouvelle tentative de connexion ; reconstruit la vue si l'appli répond maintenant
async function arrRetry(type, quiet = false) {
  const r = await api('/api/arr/apps?refresh=1');
  r.apps.forEach(n => {
    if (!ARR.apps[n.type]) return;
    const was = ARR.apps[n.type].connected;
    ARR.apps[n.type] = n;
    arrTabButton(n);
    if (n.connected && !was) {
      const v = document.getElementById(n.type + 'View');
      n.type === 'radarr' ? RD.build(v, n) : PW.build(v, n);
      if (TAB === n.type) TAB_HOOKS[n.type]?.enter?.();
    }
  });
  const n = ARR.apps[type];
  if (!quiet) toast(n && n.connected ? 'Connecté' : (n ? n.error : 'Introuvable'), !(n && n.connected));
  return n && n.connected;
}
function arrReset() {
  ARR.loaded = false; ARR.apps = {};
  document.querySelectorAll('.tabs button').forEach(b => { if (!['files', 'torrents'].includes(b.dataset.tab)) b.remove(); });
  ['radarrView', 'prowlarrView'].forEach(id => { const el = document.getElementById(id); if (el) el.remove(); });
  RD.stop(); PW.reset();
}
function arrUnavailable(v, a) {
  v.innerHTML = `<div class="card"><h2>${a.type === 'radarr' ? 'Radarr' : 'Prowlarr'} injoignable</h2>
    <p class="sub">L'appli a été trouvée sur la seedbox mais ne répond pas.</p>
    <div class="err" style="word-break:break-word">${esc(a.error || '')}</div>
    <button class="primary" id="${a.type}Retry">Réessayer</button></div>`;
  const btn = v.querySelector(`#${a.type}Retry`);
  btn.onclick = async () => {
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Connexion…';
    try { await arrRetry(a.type); } catch (e) { toast(e.message, true); }
    if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Réessayer'; }
  };
  // en ouvrant l'onglet d'une appli injoignable, on réessaie tout seul
  TAB_HOOKS[a.type] = { enter: () => { if (!ARR.apps[a.type]?.connected) arrRetry(a.type, true).catch(() => {}); } };
}

// =====================================================================
// RADARR
// =====================================================================
const RD = {
  movies: [], queue: [], profiles: [], roots: [], disk: [], view: 'all', mode: 'posters', sort: 'title',
  timer: null, el: null, tags: [],

  build(v, a) {
    this.el = v;
    if (!a.connected) return arrUnavailable(v, a);
    try { this.mode = localStorage.getItem('rd_mode') || 'posters'; this.sort = localStorage.getItem('rd_sort') || 'title'; } catch {}
    v.innerHTML = `
      <div class="toolbar">
        <button class="primary" id="rdAdd">＋ Ajouter un film</button>
        <span class="sep"></span>
        <button id="rdSearchMissing" title="Lancer la recherche de tous les films manquants surveillés">🔍 Rechercher les manquants</button>
        <button id="rdRefreshAll" title="Actualiser les infos de tous les films et rescanner les dossiers">⟳ Actualiser</button>
        <span class="sep"></span>
        <select id="rdSort" title="Trier">
          <option value="title">Titre</option><option value="year">Année</option><option value="added">Ajout récent</option>
          <option value="size">Taille</option><option value="rating">Note</option>
        </select>
        <button id="rdMode" title="Affichage affiches / liste">▦</button>
        <div class="ar-stats"><span><b id="rdCount">0</b> films</span><span id="rdDisk"></span></div>
        <input type="text" id="rdFilter" placeholder="Filtrer…" style="width:180px;margin-left:10px">
      </div>
      <div class="ar-layout"><aside class="ar-side" id="rdSide"></aside><div class="ar-main" id="rdMain"><div class="empty"><span class="spinner"></span> Chargement…</div></div></div>`;
    $('#rdSort').value = this.sort;
    $('#rdSort').onchange = e => { this.sort = e.target.value; try { localStorage.setItem('rd_sort', this.sort); } catch {} this.render(); };
    $('#rdMode').onclick = () => { this.mode = this.mode === 'posters' ? 'list' : 'posters'; try { localStorage.setItem('rd_mode', this.mode); } catch {} this.render(); };
    $('#rdFilter').oninput = () => this.render();
    $('#rdAdd').onclick = () => this.addSheet();
    $('#rdSearchMissing').onclick = () => this.command({ name: 'MissingMoviesSearch' }, 'Recherche des films manquants lancée');
    $('#rdRefreshAll').onclick = () => this.command({ name: 'RefreshMovie' }, 'Actualisation de la bibliothèque lancée');
    TAB_HOOKS.radarr = { enter: () => this.enter(), leave: () => this.stop() };
  },
  async enter() {
    if (!ARR.apps.radarr?.connected) return;
    await this.load();
    this.stop();
    this.timer = setInterval(() => { if (!document.hidden) this.loadQueue(true); }, 5000);
  },
  stop() { clearInterval(this.timer); this.timer = null; },
  async load() {
    try {
      const [movies, queue, profiles, roots, disk, tags] = await Promise.all([
        aget('radarr', 'movie'), aget('radarr', 'queue?pageSize=500&includeMovie=false'),
        aget('radarr', 'qualityprofile'), aget('radarr', 'rootfolder'), aget('radarr', 'diskspace').catch(() => []),
        aget('radarr', 'tag').catch(() => [])]);
      this.movies = movies; this.queue = queue.records || queue; this.profiles = profiles; this.roots = roots; this.disk = disk; this.tags = tags;
      const free = roots.length ? roots[0].freeSpace : (disk[0] && disk[0].freeSpace);
      $('#rdDisk').textContent = free != null ? 'Libre : ' + fmtSize(free) : '';
      this.render();
    } catch (e) { $('#rdMain').innerHTML = `<div class="empty err">${esc(e.message)}</div>`; }
  },
  async loadQueue(silent) {
    try {
      const q = await aget('radarr', 'queue?pageSize=500&includeMovie=false');
      this.queue = q.records || q;
      if (this.view === 'queue' || this.queue.length || silent === false) this.render(true);
    } catch {}
  },
  async command(body, msg) {
    try { await arrApi('radarr', 'POST', 'command', body); toast(msg); } catch (e) { toast(e.message, true); }
  },

  // État d'un film
  state(m) {
    const q = this.queue.find(x => x.movieId === m.id);
    if (q) {
      const p = q.size ? Math.round((1 - q.sizeleft / q.size) * 100) : 0;
      return { label: `Téléchargement ${p}%`, cls: 'dl', bar: 'bar-dl', p };
    }
    if (m.hasFile) return { label: 'Téléchargé', cls: 'ok', bar: 'bar-ok' };
    if (!m.monitored) return { label: 'Non surveillé', cls: '', bar: 'bar-off' };
    if (!m.isAvailable) return { label: 'Pas encore sorti', cls: 'warn', bar: 'bar-warn' };
    return { label: 'Manquant', cls: 'err', bar: 'bar-err' };
  },
  filters() {
    return [
      ['all', 'Tous', () => true],
      ['downloaded', 'Téléchargés', m => m.hasFile],
      ['missing', 'Manquants', m => !m.hasFile && m.monitored && m.isAvailable],
      ['upcoming', 'Pas encore sortis', m => !m.hasFile && m.monitored && !m.isAvailable],
      ['monitored', 'Surveillés', m => m.monitored],
      ['unmonitored', 'Non surveillés', m => !m.monitored],
    ];
  },

  render(queueOnly) {
    const M = this.movies;
    $('#rdCount').textContent = M.length;
    $('#rdMode').textContent = this.mode === 'posters' ? '☰' : '▦';
    const F = this.filters();
    let side = `<h4>Bibliothèque</h4>` + F.map(([k, l, fn]) => sideLink(`data-v="${k}"`, l, M.filter(fn).length, this.view === k)).join('');
    side += `<h4>Activité</h4>` + sideLink('data-v="queue"', 'File d\'attente', this.queue.length, this.view === 'queue')
      + sideLink('data-v="calendar"', 'À venir', '', this.view === 'calendar')
      + sideLink('data-v="history"', 'Historique', '', this.view === 'history');
    if (this.profiles.length > 1) {
      side += `<h4>Profils de qualité</h4>` + this.profiles.map(p => sideLink(`data-v="profile:${p.id}"`, esc(p.name), M.filter(m => m.qualityProfileId === p.id).length, this.view === 'profile:' + p.id)).join('');
    }
    $('#rdSide').innerHTML = side;
    $('#rdSide').querySelectorAll('a').forEach(a => a.onclick = () => { this.view = a.dataset.v; this.render(); window.scrollTo(0, 0); });
    const showFilter = !['queue', 'calendar', 'history'].includes(this.view);
    ['rdSort', 'rdMode', 'rdFilter'].forEach(id => $('#' + id).style.display = showFilter ? '' : 'none');

    if (this.view === 'queue') return this.renderQueue();
    if (queueOnly) { if (showFilter) this.renderLibrary(); return; }
    if (this.view === 'calendar') return this.renderCalendar();
    if (this.view === 'history') return this.renderHistory();
    this.renderLibrary();
  },

  renderLibrary() {
    let fn = () => true;
    if (this.view.startsWith('profile:')) { const id = +this.view.split(':')[1]; fn = m => m.qualityProfileId === id; }
    else fn = (this.filters().find(f => f[0] === this.view) || this.filters()[0])[2];
    const q = $('#rdFilter').value.toLowerCase();
    const sorters = {
      title: (a, b) => (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title, 'fr'),
      year: (a, b) => b.year - a.year, added: (a, b) => new Date(b.added) - new Date(a.added),
      size: (a, b) => (b.sizeOnDisk || 0) - (a.sizeOnDisk || 0),
      rating: (a, b) => ((b.ratings?.tmdb?.value || b.ratings?.imdb?.value || 0) - (a.ratings?.tmdb?.value || a.ratings?.imdb?.value || 0)),
    };
    const list = this.movies.filter(m => fn(m) && (!q || m.title.toLowerCase().includes(q) || String(m.year).includes(q) || (m.originalTitle || '').toLowerCase().includes(q)))
      .sort(sorters[this.sort] || sorters.title);
    const main = $('#rdMain');
    if (!list.length) { main.innerHTML = `<div class="empty">${this.movies.length ? 'Aucun film ne correspond' : 'Bibliothèque vide — clique sur « Ajouter un film »'}</div>`; return; }
    if (this.mode === 'posters') {
      main.innerHTML = `<div class="posters">${list.map(m => {
        const s = this.state(m), p = img(m.images, 'poster');
        return `<div class="pcard" data-id="${m.id}" title="${esc(m.title)} (${m.year})">
          <div class="pimg" style="${p ? `background-image:url('${esc(p)}')` : ''}">${p ? '' : '🎬'}</div>
          <div class="pbar ${s.bar}" style="${s.p != null ? `background:linear-gradient(90deg,var(--accent) ${s.p}%,var(--line) ${s.p}%)` : ''}"></div>
          <div class="pmeta"><div class="pt">${esc(m.title)}</div>
            <div class="ps"><span>${m.year || ''}</span><span>${m.hasFile ? fmtSize(m.sizeOnDisk) : `<span class="badge ${s.cls}" style="padding:0 6px">${s.label}</span>`}</span></div></div>
        </div>`; }).join('')}</div>`;
    } else {
      const prof = Object.fromEntries(this.profiles.map(p => [p.id, p.name]));
      main.innerHTML = `<table class="ar m-rdlist"><thead><tr><th>Titre</th><th style="width:60px">Année</th><th style="width:130px">État</th><th style="width:120px">Qualité</th><th style="width:110px">Profil</th><th class="num" style="width:90px">Taille</th><th style="width:100px">Ajouté</th></tr></thead><tbody>` +
        list.map(m => { const s = this.state(m); return `<tr class="item" data-id="${m.id}" style="cursor:pointer">
          <td>${m.monitored ? '' : '<span title="Non surveillé" style="opacity:.6">⦸ </span>'}${esc(m.title)}</td><td class="muted">${m.year || ''}</td>
          <td><span class="badge ${s.cls}">${s.label}</span></td><td class="muted">${esc(m.movieFile?.quality?.quality?.name || '')}</td>
          <td class="muted">${esc(prof[m.qualityProfileId] || '')}</td><td class="num muted">${m.sizeOnDisk ? fmtSize(m.sizeOnDisk) : ''}</td><td class="muted">${fdate(m.added)}</td></tr>`; }).join('') + '</tbody></table>';
    }
    main.querySelectorAll('[data-id]').forEach(el => el.onclick = () => this.movieSheet(+el.dataset.id));
  },

  // ---------- fiche film ----------
  async movieSheet(id) {
    let m = this.movies.find(x => x.id === id);
    try { m = await aget('radarr', 'movie/' + id); const i = this.movies.findIndex(x => x.id === id); if (i >= 0) this.movies[i] = m; } catch {}
    const s = this.state(m), f = m.movieFile, mi = f?.mediaInfo || {};
    const rating = m.ratings?.imdb?.value ? `IMDb ${m.ratings.imdb.value.toFixed(1)}` : m.ratings?.tmdb?.value ? `TMDb ${m.ratings.tmdb.value.toFixed(1)}` : '';
    const body = sheet(`${m.title} (${m.year})`, `
      <div class="mv-head">
        <div class="poster" style="background-image:url('${esc(img(m.images, 'poster', 'w500'))}')"></div>
        <div style="flex:1;min-width:0">
          <h2>${esc(m.title)}</h2>
          <div class="mv-sub"><span>${m.year || ''}</span>${m.runtime ? `<span>${Math.floor(m.runtime / 60)} h ${String(m.runtime % 60).padStart(2, '0')}</span>` : ''}
            ${m.certification ? `<span class="badge">${esc(m.certification)}</span>` : ''}${rating ? `<span>⭐ ${rating}</span>` : ''}
            <span class="badge ${s.cls}">${s.label}</span></div>
          <div class="mv-sub" style="margin-top:6px">${esc((m.genres || []).join(' · '))}${m.studio ? ' — ' + esc(m.studio) : ''}</div>
          <div class="mv-ov">${esc(m.overview || 'Pas de résumé.')}</div>
          <div class="mv-actions">
            <button class="primary" id="mvSearch">🔍 Recherche automatique</button>
            <button id="mvInteractive">🧭 Recherche interactive</button>
            <button id="mvRefresh">⟳ Actualiser</button>
            <button id="mvOpen" ${m.hasFile || m.path ? '' : 'disabled'}>📁 Ouvrir le dossier</button>
            <button id="mvDelete" class="danger">Supprimer</button>
          </div>
        </div>
      </div>
      <div class="grid2">
        <div>Surveillé</div><div><label class="switch"><input type="checkbox" id="mvMon" ${m.monitored ? 'checked' : ''}><span></span></label></div>
        <div>Profil de qualité</div><div><select id="mvProfile">${this.profiles.map(p => `<option value="${p.id}" ${p.id === m.qualityProfileId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <div>Disponibilité minimale</div><div><select id="mvAvail">${[['announced', 'Annoncé'], ['inCinemas', 'Au cinéma'], ['released', 'Sorti']].map(([v, l]) => `<option value="${v}" ${v === m.minimumAvailability ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div>Dossier</div><div style="word-break:break-all">${esc(m.path || '—')}</div>
        <div>Sorties</div><div>${m.inCinemas ? 'Cinéma : ' + fdate(m.inCinemas) : ''}${m.digitalRelease ? ' · Numérique : ' + fdate(m.digitalRelease) : ''}${m.physicalRelease ? ' · Physique : ' + fdate(m.physicalRelease) : ''}</div>
        <div>Liens</div><div>${m.tmdbId ? `TMDb ${m.tmdbId}` : ''}${m.imdbId ? ` · ${esc(m.imdbId)}` : ''}${m.originalLanguage?.name ? ` · Langue : ${esc(m.originalLanguage.name)}` : ''}</div>
      </div>
      ${f ? `<div class="section-t">Fichier</div><div class="grid2" style="margin-top:0">
        <div>Nom</div><div style="word-break:break-all">${esc(f.relativePath || '')}</div>
        <div>Qualité</div><div>${esc(f.quality?.quality?.name || '')}${f.customFormats?.length ? ' · ' + f.customFormats.map(c => esc(c.name)).join(', ') : ''}</div>
        <div>Taille</div><div>${fmtSize(f.size)}</div>
        <div>Vidéo</div><div>${esc([mi.resolution, mi.videoCodec, mi.videoDynamicRangeType || mi.videoDynamicRange].filter(Boolean).join(' · ') || '—')}</div>
        <div>Audio</div><div>${esc([mi.audioCodec, mi.audioChannels ? mi.audioChannels + ' canaux' : '', mi.audioLanguages].filter(Boolean).join(' · ') || '—')}</div>
        <div>Sous-titres</div><div>${esc(mi.subtitles || '—')}</div>
        <div>Ajouté le</div><div>${fdt(f.dateAdded)}</div>
      </div>` : ''}
      <div id="mvReleases"></div>`);
    const save = async (patch, msg) => {
      try { const upd = await arrApi('radarr', 'PUT', 'movie/' + m.id, { ...m, ...patch }); Object.assign(m, upd || patch);
            const i = this.movies.findIndex(x => x.id === m.id); if (i >= 0) this.movies[i] = m; this.render(); toast(msg); }
      catch (e) { toast(e.message, true); }
    };
    body.querySelector('#mvMon').onchange = e => save({ monitored: e.target.checked }, e.target.checked ? 'Film surveillé' : 'Film non surveillé');
    body.querySelector('#mvProfile').onchange = e => save({ qualityProfileId: +e.target.value }, 'Profil modifié');
    body.querySelector('#mvAvail').onchange = e => save({ minimumAvailability: e.target.value }, 'Disponibilité modifiée');
    body.querySelector('#mvSearch').onclick = () => this.command({ name: 'MoviesSearch', movieIds: [m.id] }, 'Recherche lancée pour « ' + m.title + ' »');
    body.querySelector('#mvRefresh').onclick = () => this.command({ name: 'RefreshMovie', movieIds: [m.id] }, 'Actualisation lancée');
    body.querySelector('#mvInteractive').onclick = () => this.releases(m);
    body.querySelector('#mvOpen').onclick = async () => {
      closeSheet(); switchTab('files');
      const target = m.path;
      try { await api(`/api/list?path=${encodeURIComponent(target)}`); await go(target); }
      catch { toast('Dossier introuvable sur la seedbox (vérifie les chemins Docker de Radarr)', true); }
    };
    body.querySelector('#mvDelete').onclick = async () => {
      const r = await dialog('Supprimer « ' + m.title + ' » ?', `
        <label class="chk"><input type="checkbox" id="dDel"> Supprimer aussi les fichiers du film${m.sizeOnDisk ? ` (${fmtSize(m.sizeOnDisk)})` : ''}</label>
        <label class="chk"><input type="checkbox" id="dExcl"> Ne plus jamais le rajouter automatiquement (liste d'exclusion)</label>`,
        { okText: 'Supprimer', danger: true, collect: () => ({ del: $('#dDel').checked, excl: $('#dExcl').checked }) });
      if (!r) return;
      try { await arrApi('radarr', 'DELETE', `movie/${m.id}?deleteFiles=${r.del}&addImportExclusion=${r.excl}`);
            this.movies = this.movies.filter(x => x.id !== m.id); closeSheet(); this.render(); toast('Film supprimé'); }
      catch (e) { toast(e.message, true); }
    };
  },

  async releases(m) {
    const box = $('#mvReleases');
    box.innerHTML = `<div class="section-t">Recherche interactive</div><div class="empty"><span class="spinner"></span> Interrogation des indexeurs… (jusqu'à une minute)</div>`;
    box.scrollIntoView({ behavior: 'smooth' });
    let rel;
    try { rel = await aget('radarr', 'release?movieId=' + m.id); } catch (e) { box.innerHTML = `<div class="section-t">Recherche interactive</div><div class="err">${esc(e.message)}</div>`; return; }
    rel.sort((a, b) => (a.rejected - b.rejected) || (b.customFormatScore || 0) - (a.customFormatScore || 0) || (b.seeders || 0) - (a.seeders || 0));
    box.innerHTML = `<div class="section-t">Recherche interactive — ${rel.length} résultat(s)</div>` + (rel.length ? `<table class="m-rel"><thead><tr>
      <th>Titre</th><th style="width:110px">Indexeur</th><th class="num" style="width:80px">Taille</th><th class="num" style="width:60px">Âge</th>
      <th class="num" style="width:80px">S / L</th><th style="width:110px">Qualité</th><th style="width:40px"></th><th style="width:44px"></th></tr></thead><tbody>` +
      rel.map((r, i) => `<tr>
        <td style="word-break:break-all;font-size:12px">${esc(r.title)}${r.languages?.length ? `<br><span class="muted" style="font-size:11px">${esc(r.languages.map(l => l.name).join(', '))}</span>` : ''}</td>
        <td class="muted">${esc(r.indexer || '')}</td><td class="num muted">${fmtSize(r.size)}</td><td class="num muted">${r.ageHours < 48 ? Math.round(r.ageHours) + ' h' : r.age + ' j'}</td>
        <td class="num muted">${r.protocol === 'torrent' ? `${r.seeders ?? '?'} / ${r.leechers ?? '?'}` : 'usenet'}</td>
        <td class="muted">${esc(r.quality?.quality?.name || '')}</td>
        <td title="${esc((r.rejections || []).join('\n'))}">${r.rejected ? '<span style="color:var(--danger)">⚠</span>' : ''}</td>
        <td><button class="iconbtn" data-i="${i}" title="Télécharger cette version">⤓</button></td></tr>`).join('') + '</tbody></table>' : '<div class="empty">Aucun résultat</div>');
    box.querySelectorAll('button[data-i]').forEach(b => b.onclick = async () => {
      const r = rel[+b.dataset.i];
      if (r.rejected && !(await dialog('Version rejetée', `Radarr a rejeté cette version :<br><br>${r.rejections.map(x => '• ' + esc(x)).join('<br>')}<br><br>La télécharger quand même ?`, { okText: 'Télécharger' }))) return;
      b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
      try { await arrApi('radarr', 'POST', 'release', { guid: r.guid, indexerId: r.indexerId }); b.textContent = '✓'; toast('Envoyé au client de téléchargement'); setTimeout(() => this.loadQueue(false), 1500); }
      catch (e) { b.disabled = false; b.textContent = '⤓'; toast(e.message, true); }
    });
  },

  // ---------- ajout ----------
  addSheet() {
    const body = sheet('Ajouter un film', `
      <div style="display:flex;gap:8px"><input type="text" id="lkQ" placeholder="Titre du film, ou tmdb:603, imdb:tt0133093…" style="flex:1"><button class="primary" id="lkGo">Rechercher</button></div>
      <div id="lkRes" style="margin-top:14px"></div>`);
    const q = body.querySelector('#lkQ'); q.focus();
    const run = async () => {
      const term = q.value.trim(); if (!term) return;
      const res = body.querySelector('#lkRes');
      res.innerHTML = '<div class="empty"><span class="spinner"></span> Recherche…</div>';
      try {
        const list = await aget('radarr', 'movie/lookup?term=' + encodeURIComponent(term));
        res.innerHTML = list.length ? list.slice(0, 30).map((m, i) => `<div class="lookup" data-i="${i}">
          <div class="lp" style="background-image:url('${esc(img(m.images, 'poster', 'w185'))}')"></div>
          <div style="flex:1;min-width:0"><b>${esc(m.title)}</b> <span class="muted">(${m.year || '?'})</span>
            ${m.id ? ' <span class="badge ok">Déjà dans la bibliothèque</span>' : ''}${m.runtime ? ` <span class="muted" style="font-size:12px">· ${m.runtime} min</span>` : ''}
            <p>${esc(m.overview || '')}</p></div></div>`).join('') : '<div class="empty">Aucun film trouvé</div>';
        res.querySelectorAll('.lookup').forEach(el => el.onclick = () => {
          const m = list[+el.dataset.i];
          if (m.id) { this.movieSheet(m.id); return; }
          this.addForm(m);
        });
      } catch (e) { res.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    };
    body.querySelector('#lkGo').onclick = run;
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); run(); } };
  },
  addForm(m) {
    const last = JSON.parse(localStorage.getItem('rd_addprefs') || '{}');
    const body = sheet(`Ajouter « ${m.title} »`, `
      <div class="mv-head"><div class="poster" style="width:120px;background-image:url('${esc(img(m.images, 'poster', 'w342'))}')"></div>
        <div style="flex:1"><h2>${esc(m.title)} <span class="muted" style="font-weight:400">(${m.year || ''})</span></h2><div class="mv-ov">${esc(m.overview || '')}</div></div></div>
      <div class="formgrid" style="margin-top:18px">
        <label class="l">Dossier racine</label><select id="afRoot">${this.roots.map(r => `<option ${r.path === last.root ? 'selected' : ''} value="${esc(r.path)}">${esc(r.path)} — ${fmtSize(r.freeSpace)} libres</option>`).join('')}</select>
        <label class="l">Profil de qualité</label><select id="afProf">${this.profiles.map(p => `<option value="${p.id}" ${p.id === last.prof ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <label class="l">Disponibilité minimale</label><select id="afAvail">${[['released', 'Sorti'], ['inCinemas', 'Au cinéma'], ['announced', 'Annoncé']].map(([v, l]) => `<option value="${v}" ${v === last.avail ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label class="l">Surveiller</label><label class="switch"><input type="checkbox" id="afMon" checked><span></span></label>
        <label class="l">Lancer la recherche</label><label class="switch"><input type="checkbox" id="afSearch" ${last.search === false ? '' : 'checked'}><span></span></label>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px"><button id="afBack">← Retour</button><button class="primary" id="afOk">Ajouter le film</button></div>`);
    if (!this.roots.length) body.querySelector('#afRoot').outerHTML = '<div class="err">Aucun dossier racine configuré dans Radarr.</div>';
    body.querySelector('#afBack').onclick = () => this.addSheet();
    body.querySelector('#afOk').onclick = async () => {
      const root = body.querySelector('#afRoot')?.value;
      if (!root) return toast('Choisis un dossier racine', true);
      const prefs = { root, prof: +body.querySelector('#afProf').value, avail: body.querySelector('#afAvail').value, search: body.querySelector('#afSearch').checked };
      try { localStorage.setItem('rd_addprefs', JSON.stringify(prefs)); } catch {}
      const payload = { ...m, qualityProfileId: prefs.prof, rootFolderPath: root, minimumAvailability: prefs.avail,
                        monitored: body.querySelector('#afMon').checked, addOptions: { searchForMovie: prefs.search, monitor: 'movieOnly' } };
      const b = body.querySelector('#afOk'); b.disabled = true; b.innerHTML = '<span class="spinner"></span> Ajout…';
      try { const added = await arrApi('radarr', 'POST', 'movie', payload); this.movies.push(added); this.render();
            toast(`« ${m.title} » ajouté${prefs.search ? ', recherche lancée' : ''}`); this.movieSheet(added.id); }
      catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Ajouter le film'; }
    };
  },

  // ---------- file d'attente ----------
  renderQueue() {
    const main = $('#rdMain'); const Q = this.queue;
    if (!Q.length) { main.innerHTML = '<div class="empty">Rien en cours de téléchargement</div>'; return; }
    const movie = id => this.movies.find(m => m.id === id) || {};
    const title = id => movie(id).title || '—';
    main.innerHTML = `<p class="muted" style="font-size:13px;margin:0 0 10px">« Import en attente » : le téléchargement est fini mais Radarr ne l'a pas rangé. Utilise <b>🔧</b> pour voir pourquoi et l'importer, ou <b>✕</b> pour le retirer si le film est déjà « Téléchargé ».</p>
      <table class="ar fit"><colgroup><col><col style="width:13%"><col style="width:15%"><col style="width:16%"><col style="width:13%"><col style="width:78px"></colgroup>
      <thead><tr><th>Film / version</th><th>Qualité</th><th>Progression</th><th>Statut</th><th>Bibliothèque</th><th></th></tr></thead><tbody>` +
      Q.map(q => { const p = q.size ? Math.floor((1 - q.sizeleft / q.size) * 1000) / 10 : 0;
        const warn = q.trackedDownloadStatus && q.trackedDownloadStatus !== 'ok';
        const msgs = (q.statusMessages || []).flatMap(x => x.messages || []).concat(q.errorMessage ? [q.errorMessage] : []);
        const m = movie(q.movieId); const lib = m.id ? this.state({ ...m, id: -1 }) : null;
        return `<tr>
        <td><div style="font-weight:500">${esc(title(q.movieId))}</div><div class="muted" style="font-size:11px;margin-top:2px;overflow-wrap:anywhere" title="${esc(q.title || '')}">${esc(q.title || '')}</div></td>
        <td class="muted">${esc(q.quality?.quality?.name || '')}</td>
        <td><div class="prog ${p >= 100 ? 'done' : ''}" style="min-width:0"><div style="width:${p}%"></div><span>${p}%</span></div>${q.timeleft && p < 100 ? `<div class="muted" style="font-size:11px;margin-top:3px">reste ${esc(q.timeleft)}</div>` : ''}</td>
        <td title="${esc(msgs.join('\n'))}"><span class="badge ${warn ? 'warn' : q.status === 'downloading' ? 'dl' : ''}" style="white-space:normal">${esc(this.qstatus(q))}${msgs.length ? ' ⚠' : ''}</span></td>
        <td>${lib ? `<span class="badge ${lib.cls}" style="white-space:normal">${lib.label}</span>` : ''}</td>
        <td style="white-space:nowrap;text-align:right">${this.importable(q) ? `<button class="iconbtn" data-mi="${q.id}" title="Import manuel : voir pourquoi ça bloque et importer">🔧</button> ` : ''}<button class="iconbtn danger" data-q="${q.id}" title="Retirer de la file">✕</button></td></tr>`; }).join('') + '</tbody></table>';
    main.querySelectorAll('button[data-mi]').forEach(b => b.onclick = () => this.manualImport(Q.find(q => q.id === +b.dataset.mi)));
    main.querySelectorAll('button[data-q]').forEach(b => b.onclick = async () => {
      const r = await dialog('Retirer de la file d\'attente ?', `
        <label class="chk"><input type="checkbox" id="qRm"> Supprimer aussi du client torrent (efface le téléchargement)</label>
        <p class="muted" style="font-size:12px;margin:6px 0 0">Laisse décoché si le film est déjà dans ta bibliothèque ou si Plex lit le fichier dans le dossier de téléchargement.</p>
        <label class="chk"><input type="checkbox" id="qBl"> Bloquer cette version (Radarr en cherchera une autre)</label>`,
        { okText: 'Retirer', danger: true, collect: () => ({ rm: $('#qRm').checked, bl: $('#qBl').checked }) });
      if (!r) return;
      try { await arrApi('radarr', 'DELETE', `queue/${b.dataset.q}?removeFromClient=${r.rm}&blocklist=${r.bl}`); toast('Retiré'); this.loadQueue(false); }
      catch (e) { toast(e.message, true); }
    });
  },
  importable(q) {
    // Tout téléchargement terminé (ou bloqué) peut être examiné / importé à la main
    return !!q.downloadId && (['importPending', 'importBlocked', 'importFailed', 'failedPending', 'importing'].includes(q.trackedDownloadState)
      || ['completed', 'warning', 'failed'].includes(q.status) || q.trackedDownloadStatus !== 'ok' || q.sizeleft === 0);
  },
  async manualImport(q) {
    const m = this.movies.find(x => x.id === q.movieId) || {};
    const body = sheet('Import manuel — ' + (m.title || q.title), '<div class="empty"><span class="spinner"></span> Analyse des fichiers du téléchargement…</div>');
    let files;
    try { files = await aget('radarr', `manualimport?downloadId=${encodeURIComponent(q.downloadId)}&filterExistingFiles=false`); }
    catch (e) { body.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const msgs = (q.statusMessages || []).flatMap(x => [x.title, ...(x.messages || [])]).filter(Boolean);
    const libState = m.id ? this.state({ ...m, id: -1 }) : null;
    body.innerHTML = `
      ${libState ? `<p>Dans la bibliothèque Radarr, ce film est : <span class="badge ${libState.cls}">${libState.label}</span>${m.hasFile && m.movieFile ? ` — ${esc(m.movieFile.relativePath || '')} (${esc(m.movieFile.quality?.quality?.name || '')}, ${fmtSize(m.movieFile.size)})` : ''}</p>` : ''}
      ${msgs.length ? `<div class="section-t">Message de Radarr</div><div style="color:#f5a524;font-size:13px">${msgs.map(esc).join('<br>')}</div>` : ''}
      <div class="section-t">Fichiers trouvés dans le téléchargement</div>
      ${files.length ? `<table><thead><tr><th style="width:30px"></th><th>Fichier</th><th style="width:110px">Qualité</th><th class="num" style="width:80px">Taille</th><th>Problème</th></tr></thead><tbody>` +
        files.map((f, i) => `<tr><td><input type="checkbox" data-f="${i}" ${(f.rejections || []).length ? '' : 'checked'}></td>
          <td style="word-break:break-all;font-size:12px">${esc(f.relativePath || f.name || f.path)}</td><td class="muted">${esc(f.quality?.quality?.name || '')}</td>
          <td class="num muted">${fmtSize(f.size)}</td>
          <td style="font-size:12px;color:${(f.rejections || []).length ? 'var(--danger)' : 'var(--ok)'}">${(f.rejections || []).length ? f.rejections.map(r => esc(r.reason || r)).join('<br>') : 'Prêt à importer'}</td></tr>`).join('') + '</tbody></table>'
        : '<div class="empty">Radarr ne trouve aucun fichier vidéo dans ce téléchargement.</div>'}
      <p class="muted" style="font-size:12px;margin-top:14px">
        • <b>« Not an upgrade »</b> / <b>« already exists »</b> : le film est déjà dans la bibliothèque → ferme cette fenêtre et retire l'élément de la file avec ✕ (sans supprimer du client).<br>
        • Tu peux forcer l'import d'un fichier rejeté en le cochant : il remplacera le fichier actuel.</p>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
        <button id="miRemove">Retirer de la file (garder le torrent)</button>
        <button class="primary" id="miGo" ${files.length ? '' : 'disabled'}>Importer la sélection</button></div>`;
    body.querySelector('#miRemove').onclick = async () => {
      try { await arrApi('radarr', 'DELETE', `queue/${q.id}?removeFromClient=false&blocklist=false`); closeSheet(); toast('Retiré de la file — le torrent continue de partager'); this.loadQueue(false); }
      catch (e) { toast(e.message, true); }
    };
    body.querySelector('#miGo').onclick = async () => {
      const sel = [...body.querySelectorAll('input[data-f]:checked')].map(c => files[+c.dataset.f]);
      if (!sel.length) return toast('Coche au moins un fichier', true);
      const payload = { name: 'ManualImport', importMode: 'auto', files: sel.map(f => ({
        path: f.path, folderName: f.folderName, movieId: (f.movie && f.movie.id) || q.movieId, quality: f.quality, languages: f.languages,
        releaseGroup: f.releaseGroup, indexerFlags: f.indexerFlags || 0, downloadId: q.downloadId })) };
      const b = body.querySelector('#miGo'); b.disabled = true; b.innerHTML = '<span class="spinner"></span> Import…';
      try { await arrApi('radarr', 'POST', 'command', payload); closeSheet(); toast('Import lancé — le film sera rangé dans quelques secondes'); setTimeout(() => { this.load(); }, 4000); }
      catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Importer la sélection'; }
    };
  },
  qstatus(q) {
    const map = { downloading: 'Téléchargement', paused: 'En pause', queued: 'En file', completed: 'Terminé', delay: 'Différé', warning: 'Avertissement', failed: 'Échec', downloadClientUnavailable: 'Client indisponible' };
    const st = { importPending: 'Import en attente', importing: 'Import…', imported: 'Importé', failedPending: 'Échec (en attente)', failed: 'Échec' };
    return st[q.trackedDownloadState] || map[q.status] || q.status || '';
  },

  // ---------- à venir ----------
  async renderCalendar() {
    const main = $('#rdMain'); main.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
    const start = new Date(Date.now() - 7 * 864e5).toISOString(), end = new Date(Date.now() + 90 * 864e5).toISOString();
    let list;
    try { list = await aget('radarr', `calendar?start=${start}&end=${end}&unmonitored=true`); } catch (e) { main.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const ev = [];
    list.forEach(m => [['inCinemas', 'Cinéma'], ['digitalRelease', 'Numérique'], ['physicalRelease', 'Physique']].forEach(([k, l]) => {
      if (m[k]) { const d = new Date(m[k]); if (d >= new Date(start) && d <= new Date(end)) ev.push({ d, l, m }); } }));
    ev.sort((a, b) => a.d - b.d);
    if (!ev.length) { main.innerHTML = '<div class="empty">Aucune sortie prévue dans les 90 prochains jours</div>'; return; }
    let html = '', day = '';
    ev.forEach(e => {
      const k = e.d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      if (k !== day) { html += `<div class="cal-day">${k}${e.d.toDateString() === new Date().toDateString() ? ' — aujourd\'hui' : ''}</div>`; day = k; }
      const s = this.state(e.m);
      html += `<div class="lookup" data-id="${e.m.id}" style="align-items:center"><div class="lp" style="width:44px;background-image:url('${esc(img(e.m.images, 'poster', 'w92'))}')"></div>
        <div style="flex:1"><b>${esc(e.m.title)}</b> <span class="muted">(${e.m.year})</span><div class="muted" style="font-size:12px;margin-top:3px">Sortie ${e.l.toLowerCase()}</div></div>
        <span class="badge ${s.cls}">${s.label}</span></div>`;
    });
    main.innerHTML = html;
    main.querySelectorAll('[data-id]').forEach(el => el.onclick = () => this.movieSheet(+el.dataset.id));
  },

  // ---------- historique ----------
  async renderHistory() {
    const main = $('#rdMain'); main.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
    let h;
    try { h = await aget('radarr', 'history?page=1&pageSize=100&sortKey=date&sortDirection=descending&includeMovie=true'); } catch (e) { main.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const ev = { grabbed: ['Récupéré', 'dl'], downloadFolderImported: ['Importé', 'ok'], movieFileImported: ['Importé', 'ok'], downloadFailed: ['Échec', 'err'],
                 movieFileDeleted: ['Fichier supprimé', 'warn'], movieFileRenamed: ['Renommé', ''], downloadIgnored: ['Ignoré', ''], movieFolderImported: ['Dossier importé', 'ok'] };
    const recs = h.records || [];
    if (!recs.length) { main.innerHTML = '<div class="empty">Historique vide</div>'; return; }
    main.innerHTML = `<table class="ar m-rdhist"><thead><tr><th style="width:130px">Date</th><th style="width:130px">Événement</th><th style="width:220px">Film</th><th>Source</th><th style="width:100px">Qualité</th></tr></thead><tbody>` +
      recs.map(r => { const [l, c] = ev[r.eventType] || [r.eventType, '']; const t = r.movie?.title || (this.movies.find(m => m.id === r.movieId) || {}).title || '';
        return `<tr><td class="muted">${fdt(r.date)}</td><td><span class="badge ${c}">${l}</span></td><td>${esc(t)}</td>
        <td class="muted" style="word-break:break-all;font-size:12px" title="${esc(r.data?.message || r.data?.indexer || '')}">${esc(r.sourceTitle || '')}</td><td class="muted">${esc(r.quality?.quality?.name || '')}</td></tr>`; }).join('') + '</tbody></table>';
  },
};

// =====================================================================
// PROWLARR
// =====================================================================
const PW = {
  idx: [], stats: {}, status: {}, apps: [], profiles: [], view: 'indexers', el: null, results: [], schemas: null,

  reset() { this.idx = []; this.view = 'indexers'; this.results = []; this.schemas = null; },
  build(v, a) {
    this.el = v;
    if (!a.connected) return arrUnavailable(v, a);
    v.innerHTML = `
      <div class="toolbar">
        <button class="primary" id="pwAdd">＋ Ajouter un indexeur</button>
        <span class="sep"></span>
        <button id="pwTestAll">✓ Tester tous</button>
        <button id="pwSync" title="Envoyer la liste des indexeurs à Radarr / Sonarr…">⇄ Synchroniser les applis</button>
        <div class="ar-stats" id="pwStats"></div>
        <input type="text" id="pwFilter" placeholder="Filtrer…" style="width:180px;margin-left:10px">
      </div>
      <div class="ar-layout"><aside class="ar-side" id="pwSide"></aside><div class="ar-main" id="pwMain"><div class="empty"><span class="spinner"></span> Chargement…</div></div></div>`;
    $('#pwAdd').onclick = () => this.addSheet();
    $('#pwTestAll').onclick = async () => {
      const b = $('#pwTestAll'); b.disabled = true; b.innerHTML = '<span class="spinner"></span> Test…';
      try { const r = await arrApi('prowlarr', 'POST', 'indexer/testall');
            const bad = (r || []).filter(x => !x.isValid);
            toast(bad.length ? `${bad.length} indexeur(s) en erreur` : 'Tous les indexeurs répondent ✓', !!bad.length); await this.load(); }
      catch (e) { toast(e.message, true); }
      b.disabled = false; b.textContent = '✓ Tester tous';
    };
    $('#pwSync').onclick = async () => { try { await arrApi('prowlarr', 'POST', 'command', { name: 'ApplicationIndexerSync' }); toast('Synchronisation lancée'); } catch (e) { toast(e.message, true); } };
    $('#pwFilter').oninput = () => this.render();
    TAB_HOOKS.prowlarr = { enter: () => this.load() };
  },
  async load() {
    if (!ARR.apps.prowlarr?.connected) return;
    try {
      const [idx, stats, status, apps, profiles] = await Promise.all([
        aget('prowlarr', 'indexer'), aget('prowlarr', 'indexerstats').catch(() => ({ indexers: [] })),
        aget('prowlarr', 'indexerstatus').catch(() => []), aget('prowlarr', 'applications').catch(() => []), aget('prowlarr', 'appprofile').catch(() => [])]);
      this.idx = idx; this.apps = apps; this.profiles = profiles;
      this.stats = Object.fromEntries((stats.indexers || []).map(s => [s.indexerId, s]));
      this.status = Object.fromEntries((status || []).map(s => [s.indexerId, s]));
      this.render();
    } catch (e) { $('#pwMain').innerHTML = `<div class="empty err">${esc(e.message)}</div>`; }
  },
  failing(i) { const s = this.status[i.id]; return s && s.disabledTill && new Date(s.disabledTill) > new Date(); },
  render() {
    const I = this.idx;
    const views = [['indexers', 'Tous', I.length], ['enabled', 'Activés', I.filter(i => i.enable).length],
                   ['disabled', 'Désactivés', I.filter(i => !i.enable).length], ['failing', 'En échec', I.filter(i => this.failing(i)).length]];
    $('#pwSide').innerHTML = `<h4>Indexeurs</h4>` + views.map(([k, l, n]) => sideLink(`data-v="${k}"`, l, n, this.view === k)).join('')
      + `<h4>Outils</h4>` + sideLink('data-v="search"', '🔎 Recherche', '', this.view === 'search')
      + sideLink('data-v="apps"', 'Applications', this.apps.length, this.view === 'apps')
      + sideLink('data-v="history"', 'Historique', '', this.view === 'history');
    $('#pwSide').querySelectorAll('a').forEach(a => a.onclick = () => { this.view = a.dataset.v; this.render(); window.scrollTo(0, 0); });
    const totQ = Object.values(this.stats).reduce((a, s) => a + (s.numberOfQueries || 0), 0);
    const totG = Object.values(this.stats).reduce((a, s) => a + (s.numberOfGrabs || 0), 0);
    $('#pwStats').innerHTML = `<span><b>${I.filter(i => i.enable).length}</b> / ${I.length} actifs</span><span><b>${totQ}</b> requêtes</span><span><b>${totG}</b> récupérations</span>`;
    $('#pwFilter').style.display = ['search', 'history'].includes(this.view) ? 'none' : '';
    if (this.view === 'search') return this.renderSearch();
    if (this.view === 'apps') return this.renderApps();
    if (this.view === 'history') return this.renderHistory();
    this.renderIndexers();
  },

  renderIndexers() {
    const f = { indexers: () => true, enabled: i => i.enable, disabled: i => !i.enable, failing: i => this.failing(i) }[this.view] || (() => true);
    const q = $('#pwFilter').value.toLowerCase();
    const list = this.idx.filter(i => f(i) && (!q || i.name.toLowerCase().includes(q))).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
    const main = $('#pwMain');
    if (!list.length) { main.innerHTML = `<div class="empty">${this.idx.length ? 'Aucun indexeur ici' : 'Aucun indexeur — clique sur « Ajouter un indexeur »'}</div>`; return; }
    const priv = { public: ['Public', 'ok'], private: ['Privé', 'dl'], semiPrivate: ['Semi-privé', 'warn'] };
    main.innerHTML = `<table class="ar m-idx"><thead><tr><th style="width:46px"></th><th>Nom</th><th style="width:90px">Type</th><th style="width:100px">Accès</th><th class="num" style="width:70px">Priorité</th>
      <th style="width:120px">État</th><th class="num" style="width:80px">Requêtes</th><th class="num" style="width:70px">Grabs</th><th class="num" style="width:80px">Réponse</th><th style="width:120px"></th></tr></thead><tbody>` +
      list.map(i => { const s = this.stats[i.id] || {}, st = this.status[i.id]; const [pl, pc] = priv[i.privacy] || [i.privacy || '', ''];
        const fail = this.failing(i);
        return `<tr data-id="${i.id}">
          <td><label class="switch" title="${i.enable ? 'Désactiver' : 'Activer'}"><input type="checkbox" data-en="${i.id}" ${i.enable ? 'checked' : ''}><span></span></label></td>
          <td><b style="font-weight:500">${esc(i.name)}</b>${i.description ? `<div class="muted" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:380px">${esc(i.description)}</div>` : ''}</td>
          <td class="muted">${i.protocol === 'usenet' ? 'Usenet' : 'Torrent'}</td><td><span class="badge ${pc}">${pl}</span></td><td class="num muted">${i.priority}</td>
          <td title="${fail ? 'Désactivé jusqu\'au ' + fdt(st.disabledTill) : ''}">${!i.enable ? '<span class="badge">Désactivé</span>' : fail ? '<span class="badge err">En échec</span>' : '<span class="badge ok">OK</span>'}</td>
          <td class="num muted">${s.numberOfQueries ?? ''}${s.numberOfFailedQueries ? ` <span style="color:var(--danger)" title="échecs">(${s.numberOfFailedQueries})</span>` : ''}</td>
          <td class="num muted">${s.numberOfGrabs ?? ''}</td><td class="num muted">${s.averageResponseTime ? s.averageResponseTime + ' ms' : ''}</td>
          <td style="white-space:nowrap"><button class="iconbtn" data-test="${i.id}" title="Tester">✓</button> <button class="iconbtn" data-edit="${i.id}" title="Modifier">✎</button> <button class="iconbtn danger" data-del="${i.id}" title="Supprimer">✕</button></td></tr>`; }).join('') + '</tbody></table>';
    const byId = id => this.idx.find(i => i.id === +id);
    main.querySelectorAll('[data-en]').forEach(c => c.onchange = async () => {
      const i = byId(c.dataset.en);
      try { const u = await arrApi('prowlarr', 'PUT', 'indexer/' + i.id, { ...i, enable: c.checked }); Object.assign(i, u || { enable: c.checked }); this.render(); toast(c.checked ? `${i.name} activé` : `${i.name} désactivé`); }
      catch (e) { c.checked = !c.checked; toast(e.message, true); }
    });
    main.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
      const i = byId(b.dataset.test); b.innerHTML = '<span class="spinner"></span>';
      try { await arrApi('prowlarr', 'POST', 'indexer/test', i); toast(`${i.name} répond ✓`); } catch (e) { toast(`${i.name} : ${e.message}`, true); }
      b.textContent = '✓';
    });
    main.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => this.form(await aget('prowlarr', 'indexer/' + b.dataset.edit), true));
    main.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const i = byId(b.dataset.del);
      if (!(await dialog('Supprimer l\'indexeur ?', `<b>${esc(i.name)}</b> sera retiré de Prowlarr (et des applis synchronisées).`, { okText: 'Supprimer', danger: true }))) return;
      try { await arrApi('prowlarr', 'DELETE', 'indexer/' + i.id); this.idx = this.idx.filter(x => x.id !== i.id); this.render(); toast('Indexeur supprimé'); } catch (e) { toast(e.message, true); }
    });
  },

  // ---------- recherche ----------
  renderSearch() {
    const main = $('#pwMain');
    const cats = [['', 'Toutes catégories'], ['2000', 'Films'], ['5000', 'Séries TV'], ['3000', 'Audio'], ['7000', 'Livres'], ['4000', 'Logiciels / PC'], ['1000', 'Consoles'], ['8000', 'Autres']];
    const last = this.lastSearch || {};
    main.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
        <input type="text" id="psQ" placeholder="Rechercher sur tous les indexeurs…" style="flex:1;min-width:220px" value="${esc(last.q || '')}">
        <select id="psCat">${cats.map(([v, l]) => `<option value="${v}" ${v === (last.cat || '') ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select id="psIdx"><option value="">Tous les indexeurs</option>${this.idx.filter(i => i.enable).map(i => `<option value="${i.id}" ${String(i.id) === last.idx ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select>
        <button class="primary" id="psGo">Rechercher</button>
      </div><div id="psRes"></div>`;
    const go = async () => {
      const q = $('#psQ').value.trim(); if (!q) return;
      this.lastSearch = { q, cat: $('#psCat').value, idx: $('#psIdx').value };
      const res = $('#psRes'); res.innerHTML = '<div class="empty"><span class="spinner"></span> Interrogation des indexeurs…</div>';
      const p = new URLSearchParams({ query: q, type: 'search', limit: 100, offset: 0 });
      if (this.lastSearch.cat) p.append('categories', this.lastSearch.cat);
      if (this.lastSearch.idx) p.append('indexerIds', this.lastSearch.idx);
      try { this.results = await aget('prowlarr', 'search?' + p); this.sortKey = this.sortKey || 'seeders'; this.renderResults(); }
      catch (e) { res.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    };
    $('#psGo').onclick = go;
    $('#psQ').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    $('#psQ').focus();
    if (this.results.length) this.renderResults();
  },
  renderResults() {
    const res = $('#psRes'); const R = [...this.results];
    const k = this.sortKey || 'seeders', dir = this.sortDir || -1;
    const val = r => k === 'title' || k === 'indexer' ? (r[k] || '').toLowerCase() : k === 'age' ? -new Date(r.publishDate).getTime() : (r[k] || 0);
    R.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * dir);
    if (!R.length) { res.innerHTML = '<div class="empty">Aucun résultat</div>'; return; }
    const th = (key, label, extra = '') => `<th data-k="${key}" ${extra} style="cursor:pointer${extra.includes('width') ? '' : ''}">${label}${k === key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    res.innerHTML = `<div class="muted" style="font-size:12px;margin-bottom:8px">${R.length} résultat(s)</div><table class="ar m-res"><thead><tr>
      ${th('title', 'Titre')}${th('indexer', 'Indexeur', 'style="width:120px"')}${th('size', 'Taille', 'class="num" style="width:80px"')}${th('age', 'Âge', 'class="num" style="width:60px"')}
      ${th('seeders', 'Seeds', 'class="num" style="width:60px"')}${th('leechers', 'Leechs', 'class="num" style="width:60px"')}${th('grabs', 'Grabs', 'class="num" style="width:60px"')}
      <th style="width:120px">Catégorie</th><th style="width:84px"></th></tr></thead><tbody>` +
      R.map((r, i) => `<tr><td style="word-break:break-all;font-size:12px">${r.infoUrl ? '' : ''}${esc(r.title)}</td><td class="muted">${esc(r.indexer || '')}</td>
        <td class="num muted">${fmtSize(r.size)}</td><td class="num muted">${ago(r.publishDate)}</td>
        <td class="num" style="color:${(r.seeders || 0) > 0 ? 'var(--ok)' : 'var(--muted)'}">${r.protocol === 'torrent' ? (r.seeders ?? '?') : '—'}</td>
        <td class="num muted">${r.protocol === 'torrent' ? (r.leechers ?? '?') : '—'}</td><td class="num muted">${r.grabs ?? ''}</td>
        <td class="muted" style="font-size:12px">${esc((r.categories || []).map(c => c.name).slice(0, 2).join(', '))}</td>
        <td style="white-space:nowrap"><button class="iconbtn" data-qb="${i}" title="Ajouter à qBittorrent">🧲</button> <button class="iconbtn" data-grab="${i}" title="Envoyer via le client configuré dans Prowlarr">⤓</button></td></tr>`).join('') + '</tbody></table>';
    res.querySelectorAll('th[data-k]').forEach(t => t.onclick = () => { const nk = t.dataset.k; this.sortDir = this.sortKey === nk ? -(this.sortDir || -1) : (['title', 'indexer'].includes(nk) ? 1 : -1); this.sortKey = nk; this.renderResults(); });
    const rows = R;
    res.querySelectorAll('[data-grab]').forEach(b => b.onclick = async () => {
      const r = rows[+b.dataset.grab]; b.innerHTML = '<span class="spinner"></span>';
      try { await arrApi('prowlarr', 'POST', 'search', { guid: r.guid, indexerId: r.indexerId }); b.textContent = '✓'; toast('Envoyé au client de téléchargement de Prowlarr'); }
      catch (e) { b.textContent = '⤓'; toast(e.message + ' — essaie le bouton 🧲 (qBittorrent)', true); }
    });
    res.querySelectorAll('[data-qb]').forEach(b => b.onclick = async () => {
      const r = rows[+b.dataset.qb]; const url = r.magnetUrl || r.downloadUrl;
      if (!url) return toast('Pas de lien de téléchargement pour ce résultat', true);
      b.innerHTML = '<span class="spinner"></span>';
      try {
        if (!QB.ok) { const st = await api('/api/qb/status'); if (!st.connected) throw new Error('Connecte-toi d\'abord à qBittorrent (onglet Torrents)'); QB.ok = true; }
        const fd = new FormData(); fd.append('urls', url);
        const cat = (r.categories || []).some(c => String(c.id).startsWith('2')) ? 'radarr' : '';
        if (cat && QB.cats && QB.cats[cat]) fd.append('category', cat);
        await qb('torrents/add', fd, true); b.textContent = '✓'; toast('Ajouté à qBittorrent');
      } catch (e) { b.textContent = '🧲'; toast(e.message, true); }
    });
  },

  // ---------- applications ----------
  renderApps() {
    const main = $('#pwMain');
    const lvl = { disabled: ['Désactivée', ''], addOnly: ['Ajout seulement', 'warn'], fullSync: ['Synchro complète', 'ok'] };
    main.innerHTML = this.apps.length ? `<table class="ar m-apps"><thead><tr><th>Nom</th><th style="width:120px">Type</th><th style="width:160px">Synchronisation</th><th>Adresse</th><th style="width:60px"></th></tr></thead><tbody>` +
      this.apps.map(a => { const [l, c] = lvl[a.syncLevel] || [a.syncLevel, ''];
        const url = (a.fields || []).find(f => f.name === 'baseUrl')?.value || '';
        return `<tr><td>${esc(a.name)}</td><td class="muted">${esc(a.implementationName || a.implementation)}</td><td><span class="badge ${c}">${l}</span></td>
          <td class="muted" style="font-size:12px">${esc(url)}</td><td><button class="iconbtn" data-t="${a.id}" title="Tester la connexion">✓</button></td></tr>`; }).join('') + '</tbody></table>'
      + `<p class="muted" style="font-size:13px;margin-top:14px">« Synchroniser les applis » (en haut) envoie la liste des indexeurs à ces applications.</p>`
      : '<div class="empty">Aucune application reliée à Prowlarr</div>';
    main.querySelectorAll('[data-t]').forEach(b => b.onclick = async () => {
      const a = this.apps.find(x => x.id === +b.dataset.t); b.innerHTML = '<span class="spinner"></span>';
      try { await arrApi('prowlarr', 'POST', 'applications/test', a); toast(`${a.name} répond ✓`); } catch (e) { toast(`${a.name} : ${e.message}`, true); }
      b.textContent = '✓';
    });
  },

  // ---------- historique ----------
  async renderHistory() {
    const main = $('#pwMain'); main.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
    let h;
    try { h = await aget('prowlarr', 'history?page=1&pageSize=100&sortKey=date&sortDirection=descending'); } catch (e) { main.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const names = Object.fromEntries(this.idx.map(i => [i.id, i.name]));
    const ev = { indexerQuery: ['Recherche', ''], indexerRss: ['RSS', ''], releaseGrabbed: ['Récupéré', 'dl'], indexerAuth: ['Connexion', ''], indexerInfo: ['Info', ''] };
    const recs = h.records || [];
    if (!recs.length) { main.innerHTML = '<div class="empty">Historique vide</div>'; return; }
    main.innerHTML = `<table class="ar m-pwhist"><thead><tr><th style="width:130px">Date</th><th style="width:110px">Événement</th><th style="width:160px">Indexeur</th><th>Requête / titre</th><th style="width:70px">Résultat</th><th class="num" style="width:80px">Durée</th></tr></thead><tbody>` +
      recs.map(r => { const [l, c] = ev[r.eventType] || [r.eventType, '']; const d = r.data || {};
        return `<tr><td class="muted">${fdt(r.date)}</td><td><span class="badge ${c}">${l}</span></td><td>${esc(names[r.indexerId] || '')}</td>
        <td class="muted" style="font-size:12px;word-break:break-all">${esc(d.grabTitle || d.query || '')}${d.source ? ` <span style="opacity:.7">· ${esc(d.source)}</span>` : ''}</td>
        <td>${r.successful ? '<span style="color:var(--ok)">✓</span>' : '<span style="color:var(--danger)">✕</span>'}</td><td class="num muted">${d.elapsedTime ? d.elapsedTime + ' ms' : ''}</td></tr>`; }).join('') + '</tbody></table>';
  },

  // ---------- ajout / modification d'indexeur ----------
  async addSheet() {
    const body = sheet('Ajouter un indexeur', `<input type="text" id="scQ" placeholder="Chercher un indexeur (nom, langue…)" style="width:100%">
      <div style="display:flex;gap:8px;margin-top:10px"><select id="scProto"><option value="">Torrent et Usenet</option><option value="torrent">Torrent</option><option value="usenet">Usenet</option></select>
      <select id="scPriv"><option value="">Tous les accès</option><option value="public">Public</option><option value="semiPrivate">Semi-privé</option><option value="private">Privé</option></select></div>
      <div id="scList" style="margin-top:12px"><div class="empty"><span class="spinner"></span> Chargement de la liste…</div></div>`);
    try { if (!this.schemas) this.schemas = await aget('prowlarr', 'indexer/schema'); }
    catch (e) { body.querySelector('#scList').innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const priv = { public: ['Public', 'ok'], private: ['Privé', 'dl'], semiPrivate: ['Semi-privé', 'warn'] };
    const draw = () => {
      const q = body.querySelector('#scQ').value.toLowerCase(), pr = body.querySelector('#scProto').value, pv = body.querySelector('#scPriv').value;
      const list = this.schemas.filter(s => (!q || (s.name + ' ' + (s.language || '') + ' ' + (s.description || '')).toLowerCase().includes(q)) && (!pr || s.protocol === pr) && (!pv || s.privacy === pv))
        .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 150);
      body.querySelector('#scList').innerHTML = `<table><thead><tr><th>Nom</th><th style="width:80px">Type</th><th style="width:100px">Accès</th><th style="width:80px">Langue</th></tr></thead><tbody>` +
        list.map((s, i) => { const [pl, pc] = priv[s.privacy] || [s.privacy || '', ''];
          return `<tr class="item" data-i="${this.schemas.indexOf(s)}" style="cursor:pointer"><td><b style="font-weight:500">${esc(s.name)}</b><div class="muted" style="font-size:11px">${esc(s.description || '')}</div></td>
          <td class="muted">${s.protocol === 'usenet' ? 'Usenet' : 'Torrent'}</td><td><span class="badge ${pc}">${pl}</span></td><td class="muted">${esc(s.language || '')}</td></tr>`; }).join('') + '</tbody></table>'
        + (list.length === 150 ? '<p class="muted" style="font-size:12px">Affine la recherche pour voir plus de résultats.</p>' : '');
      body.querySelectorAll('tr[data-i]').forEach(tr => tr.onclick = () => this.form(JSON.parse(JSON.stringify(this.schemas[+tr.dataset.i])), false));
    };
    ['scQ', 'scProto', 'scPriv'].forEach(id => body.querySelector('#' + id).addEventListener(id === 'scQ' ? 'input' : 'change', draw));
    body.querySelector('#scQ').focus(); draw();
  },
  form(def, isEdit) {
    const fields = (def.fields || []).filter(f => f.hidden !== 'hidden' && f.type !== 'hidden');
    const fieldHtml = f => {
      const id = 'ff_' + f.name.replace(/\W/g, '_'); const v = f.value;
      let input;
      switch (f.type) {
        case 'checkbox': input = `<label class="switch"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}><span></span></label>`; break;
        case 'select': input = `<select id="${id}">${(f.selectOptions || []).map(o => `<option value="${o.value}" ${o.value === v ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`; break;
        case 'tag': input = `<input type="text" id="${id}" value="${esc((v || []).join(', '))}" placeholder="valeurs séparées par des virgules">`; break;
        case 'number': input = `<input type="number" id="${id}" value="${v ?? ''}">`; break;
        case 'password': input = `<input type="password" id="${id}" value="${esc(v ?? '')}" autocomplete="new-password">`; break;
        case 'info': return `<div class="help" style="grid-column:1/3;margin:0">${f.helpText || f.label || ''}</div>`;
        case 'textArea': input = `<textarea id="${id}" rows="3">${esc(v ?? '')}</textarea>`; break;
        default:
          input = (typeof v === 'object' && v !== null) ? `<textarea id="${id}" rows="2" data-json="1">${esc(JSON.stringify(v))}</textarea>` : `<input type="text" id="${id}" value="${esc(v ?? '')}">`;
      }
      return `<label class="l" for="${id}">${esc(f.label || f.name)}</label>${input}${f.helpText ? `<div class="help">${esc(f.helpText)}</div>` : ''}`;
    };
    const basic = fields.filter(f => f.advanced !== true), adv = fields.filter(f => f.advanced === true);
    const body = sheet(isEdit ? `Modifier « ${def.name} »` : `Ajouter « ${def.implementationName || def.name} »`, `
      ${def.description ? `<p class="muted" style="margin-top:0">${esc(def.description)}</p>` : ''}
      <div class="formgrid">
        <label class="l">Nom</label><input type="text" id="ff__name" value="${esc(def.name || '')}">
        <label class="l">Activé</label><label class="switch"><input type="checkbox" id="ff__enable" ${def.enable !== false ? 'checked' : ''}><span></span></label>
        <label class="l">Priorité</label><input type="number" id="ff__priority" value="${def.priority ?? 25}" min="1" max="50"><div class="help">1 = plus prioritaire, 50 = moins prioritaire</div>
        ${this.profiles.length ? `<label class="l">Profil de synchro</label><select id="ff__profile">${this.profiles.map(p => `<option value="${p.id}" ${p.id === def.appProfileId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
        ${basic.map(fieldHtml).join('')}
      </div>
      ${adv.length ? `<details style="margin-top:14px"><summary>Réglages avancés (${adv.length})</summary><div class="formgrid" style="margin-top:12px">${adv.map(fieldHtml).join('')}</div></details>` : ''}
      <div class="err" id="ffErr"></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">${isEdit ? '' : '<button id="ffBack">← Retour</button>'}<button id="ffTest">✓ Tester</button><button class="primary" id="ffSave">${isEdit ? 'Enregistrer' : 'Ajouter'}</button></div>`);
    const collect = () => {
      const o = JSON.parse(JSON.stringify(def));
      o.name = body.querySelector('#ff__name').value.trim() || def.name;
      o.enable = body.querySelector('#ff__enable').checked;
      o.priority = +body.querySelector('#ff__priority').value || 25;
      const pf = body.querySelector('#ff__profile'); if (pf) o.appProfileId = +pf.value;
      else if (!o.appProfileId && this.profiles[0]) o.appProfileId = this.profiles[0].id;
      o.fields = (def.fields || []).map(f => {
        const el = body.querySelector('#ff_' + f.name.replace(/\W/g, '_'));
        if (!el) return f;
        let v;
        if (f.type === 'checkbox') v = el.checked;
        else if (f.type === 'number') v = el.value === '' ? null : +el.value;
        else if (f.type === 'select') v = isNaN(+el.value) || typeof f.value === 'string' ? el.value : +el.value;
        else if (f.type === 'tag') v = el.value.split(',').map(x => x.trim()).filter(Boolean).map(x => isNaN(+x) ? x : +x);
        else if (el.dataset.json) { try { v = JSON.parse(el.value); } catch { v = f.value; } }
        else v = el.value;
        return { ...f, value: v };
      });
      return o;
    };
    const err = m => { body.querySelector('#ffErr').textContent = m || ''; };
    if (!isEdit) body.querySelector('#ffBack').onclick = () => this.addSheet();
    body.querySelector('#ffTest').onclick = async () => {
      const b = body.querySelector('#ffTest'); b.innerHTML = '<span class="spinner"></span>'; err();
      try { await arrApi('prowlarr', 'POST', 'indexer/test', collect()); toast('Connexion à l\'indexeur réussie ✓'); } catch (e) { err(e.message); }
      b.textContent = '✓ Tester';
    };
    body.querySelector('#ffSave').onclick = async () => {
      const b = body.querySelector('#ffSave'); b.disabled = true; b.innerHTML = '<span class="spinner"></span>'; err();
      try {
        const o = collect();
        if (isEdit) await arrApi('prowlarr', 'PUT', 'indexer/' + def.id, o); else { delete o.id; await arrApi('prowlarr', 'POST', 'indexer', o); }
        closeSheet(); toast(isEdit ? 'Indexeur enregistré' : `« ${o.name} » ajouté`); this.view = 'indexers'; this.load();
      } catch (e) { err(e.message); b.disabled = false; b.textContent = isEdit ? 'Enregistrer' : 'Ajouter'; }
    };
  },
};

// Si l'appli était déjà connectée avant le chargement de ce fichier
if (typeof TOKEN !== 'undefined' && TOKEN) arrInit();
