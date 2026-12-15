// =====================================================================
// Seedbox UI — gestes et mouvements (aucune logique métier ici)
//  • pastille glissante des contrôles segmentés
//  • feuilles iPhone à tirer vers le bas, avec élan et résistance
// =====================================================================
(function () {
  const small = window.matchMedia('(max-width: 760px)');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Safari iOS n'active :active au toucher que si la page écoute touchstart
  document.addEventListener('touchstart', () => {}, { passive: true });

  // ---------- contrôles segmentés ----------
  const sizes = new ResizeObserver(es => es.forEach(e => e.target.__thumb && e.target.__thumb(false)));
  function segmented(el) {
    if (el.__thumb) return;
    const thumb = document.createElement('span');
    thumb.className = 'thumb';
    el.prepend(thumb);
    let shown = false;
    const place = glide => {
      const on = el.querySelector('button.active, button.on');
      if (!on || !on.offsetWidth) { shown = false; return; }
      thumb.classList.toggle('ready', glide && shown && !calm.matches);
      thumb.style.width = on.offsetWidth + 'px';
      thumb.style.transform = `translateX(${on.offsetLeft}px)`;
      shown = true;
      if (el.classList.contains('tabs')) document.getElementById('curTab').textContent = on.querySelector('span').textContent;
    };
    el.__thumb = place;
    new MutationObserver(() => place(true)).observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], characterData: true });
    sizes.observe(el);
    place(false);
  }

  // ---------- hauteur de la barre d'outils visible : les en-têtes de colonnes se collent dessous ----------
  const bars = new ResizeObserver(() => {
    const tb = [...document.querySelectorAll('.toolbar')].find(t => t.offsetHeight);
    document.documentElement.style.setProperty('--tb', (tb ? tb.offsetHeight : 0) + 'px');
  });
  function scan() {
    document.querySelectorAll('.tabs, .seg, .dtabs').forEach(segmented);
    document.querySelectorAll('.toolbar').forEach(t => { if (!t.__seen) { t.__seen = true; bars.observe(t); } });
  }
  scan();
  new MutationObserver(scan).observe(document.getElementById('app'), { childList: true, subtree: true });

  // ---------- feuilles à tirer ----------
  // Ressort façon Apple : amortissement (1 = sans rebond) et réponse en secondes ; part de la position et de la vitesse réelles
  function spring(from, to, v, { damping = 1, response = .35 }, step, done) {
    const w = 2 * Math.PI / response;
    let x = from - to, last = performance.now(), id;
    const tick = now => {
      let dt = Math.min(.04, (now - last) / 1000); last = now;
      for (; dt > 0; dt -= 1 / 480) { const h = Math.min(dt, 1 / 480); v += (-w * w * x - 2 * damping * w * v) * h; x += v * h; }
      if (Math.abs(x) < .5 && Math.abs(v) < 8) { step(to); done && done(); return; }
      step(to + x); id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }
  const project = v => v / 1000 * .998 / (1 - .998);                           // où l'élan mènerait
  const rubber = (over, size) => over * size * .55 / (size + .55 * Math.abs(over));  // résistance en butée

  function draggable({ panel, handle, scroller, isOpen, close }) {
    let y = 0, stop = null, g = null;
    // Dans le contenu : tirer vers le bas ne déplace la feuille que si on est déjà tout en haut, sinon on défile
    if (scroller) {
      let t0 = null;
      scroller.addEventListener('touchstart', e => { t0 = e.touches.length === 1 && scroller.scrollTop <= 0 && !e.target.closest('textarea, pre') ? e.touches[0] : null; }, { passive: true });
      scroller.addEventListener('touchmove', e => {
        if (g && !g.pull && t0) {
          const dx = e.touches[0].clientX - t0.clientX, dy = e.touches[0].clientY - t0.clientY;
          g.pull = dy > Math.abs(dx);
          t0 = null;   // décidé dès le premier mouvement
        }
        const rien = scroller.scrollHeight <= scroller.clientHeight && !e.target.closest('textarea, pre');   // fiche courte : iOS ferait défiler la page derrière
        if (((g && g.pull) || rien) && e.cancelable) e.preventDefault();
      }, { passive: false });
    }
    const set = v => { y = v; panel.style.transform = `translateY(${v}px)`; };
    const release = () => { panel.style.transform = panel.style.transition = ''; y = 0; stop = null; };
    handle.addEventListener('pointerdown', e => {
      if (!small.matches || calm.matches || !isOpen() || (e.pointerType === 'mouse' && e.button) || e.target.closest('#sheetClose')) return;
      const live = new DOMMatrix(getComputedStyle(panel).transform).m42 || 0;   // position réellement affichée
      const moving = !!stop;
      if (stop) { stop(); stop = null; }
      g = { id: e.pointerId, y0: e.clientY, base: live, on: false, pull: !scroller || !scroller.contains(e.target), pts: [[e.timeStamp, e.clientY]], moving };
      if (moving) set(live);
    });
    const move = e => {
      if (!g || e.pointerId !== g.id || !g.pull) return;
      const d = e.clientY - g.y0;
      if (!g.on) {
        if (Math.abs(d) < 10) return;
        g.on = true; g.y0 += Math.sign(d) * 10;
        try { handle.setPointerCapture(e.pointerId); } catch {}
        panel.style.transition = 'none';
      }
      g.pts.push([e.timeStamp, e.clientY]);
      while (g.pts.length > 2 && e.timeStamp - g.pts[0][0] > 90) g.pts.shift();
      const p = g.base + e.clientY - g.y0;
      set(p < 0 ? rubber(p, panel.offsetHeight) : p);
    };
    const end = e => {
      if (!g || e.pointerId !== g.id) return;
      const { on, pts, moving } = g; g = null;
      if (!on && !moving) return;
      const a = pts[0], b = pts[pts.length - 1];
      const v = e.type === 'pointercancel' || e.timeStamp - b[0] > 80 ? 0 : (b[1] - a[1]) / Math.max(1, b[0] - a[0]) * 1000;
      const h = panel.offsetHeight + 60;
      if (on) swallowClick();
      panel.style.transition = 'none';
      if (y + project(v) > h / 2) stop = spring(y, h, Math.max(v, 0), { response: .3 }, set, () => { close(); requestAnimationFrame(() => requestAnimationFrame(release)); });
      else stop = spring(y, 0, v, { damping: Math.abs(v) > 300 ? .8 : 1 }, set, release);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    // Fermée puis rouverte pendant le retour : on repart d'un état propre
    return () => { if (stop) stop(); release(); };
  }
  // Après un glissement, le clic qui suit le relâchement ne doit pas déclencher un bouton
  function swallowClick() {
    const h = e => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', h, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', h, { capture: true }), 60);
  }

  const sheetEl = document.getElementById('sheet'), act = document.getElementById('actsheet');
  draggable({ panel: sheetEl, handle: sheetEl, scroller: document.getElementById('sheetBody'), isOpen: () => sheetEl.open, close: () => sheetEl.close() });
  draggable({ panel: act.querySelector('.box'), handle: act.querySelector('.box'), isOpen: () => act.classList.contains('open'), close: () => act.classList.remove('open') });
})();
