/* Shared helpers: nav bar, badges, toast, fast asset cache (stale-while-revalidate). */
window.IT = (function () {
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LABEL = { working: 'Working', not_working: 'Not working', under_service: 'Under service', scrapped: 'Scrapped' };
  const badge = s => '<span class="badge b-' + esc(s) + '">' + esc(LABEL[s] || s) + '</span>';
  const fmt = v => v ? new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : '';
  const fmtD = v => v ? new Date(v).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '';
  const siteUrl = () => (window.IT_SITE_URL || location.origin).replace(/\/$/, '');
  const qrLink = code => siteUrl() + '/a?c=' + encodeURIComponent(code);

  function nav(active) {
    const admin = window.IT_AUTH && window.IT_AUTH.role() === 'admin';
    const L = [['./', 'Dashboard', 'home'], ['assets', 'Assets', 'assets'], ['scan', '📷 Scan', 'scan'], ['labels', 'QR Labels', 'labels']];
    if (admin) L.push(['users', 'Users', 'users']);
    const s = window.IT_AUTH && window.IT_AUTH.session();
    const h = document.createElement('header'); h.className = 'top noprint';
    h.innerHTML = '<div class="in"><img src="icon-192.png" alt=""><b>TEC IT Manager</b><nav>' +
      L.map(l => '<a href="' + l[0] + '"' + (l[2] === active ? ' class="on"' : '') + '>' + l[1] + '</a>').join('') +
      (s ? '<a href="#" id="itOut">Logout (' + esc(s.name) + ')</a>' : '') + '</nav></div>';
    document.body.insertBefore(h, document.body.firstChild);
    const o = h.querySelector('#itOut'); if (o) o.onclick = e => { e.preventDefault(); window.IT_AUTH.logout(); };
  }
  let tt;
  function toast(t, ms) { let el = $('itToast'); if (!el) { el = document.createElement('div'); el.id = 'itToast'; el.className = 'toast'; document.body.appendChild(el); } el.textContent = t; el.hidden = false; clearTimeout(tt); tt = setTimeout(() => { el.hidden = true; }, ms || 2200); }

  /* Cached asset list: pages paint instantly from the last copy, then refresh from the server. */
  const CK = 'itAssetsV1'; let mem = null;
  function cached() { if (mem) return mem; try { const c = JSON.parse(localStorage.getItem(CK) || 'null'); if (c && Array.isArray(c.rows)) return (mem = c.rows); } catch (_) {} return null; }
  function setCache(rows) { mem = rows; try { localStorage.setItem(CK, JSON.stringify({ at: Date.now(), rows })); } catch (_) {} }
  async function loadAssets(onData) {
    const c = cached(); if (c && onData) onData(c, true);
    const r = await window.IT_API({ action: 'list' });
    if (r && r.ok) { setCache(r.assets); if (onData) onData(r.assets, false); return r.assets; }
    if (!c) toast((r && r.message) || 'Could not load assets', 4000);
    return c || [];
  }
  function patchCache(code, patch) { const c = cached(); if (!c) return; const a = c.find(x => x.code === code); if (a) { Object.assign(a, patch); setCache(c); } }
  const uniq = (rows, k) => [...new Set(rows.map(r => r[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return { $, esc, badge, LABEL, fmt, fmtD, nav, toast, siteUrl, qrLink, loadAssets, cached, setCache, patchCache, uniq };
})();
