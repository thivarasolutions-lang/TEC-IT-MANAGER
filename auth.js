/* Login for every page.
   <script src="auth.js" data-role="staff">   staff OR admin may open
   <script src="auth.js" data-role="admin">   admin only
   <script src="auth.js" data-role="public">  nobody is forced to log in; call IT_AUTH.login() to show the form */
window.IT_AUTH = (function () {
  const KEY = 'itSession', tag = document.currentScript, need = (tag && tag.dataset.role) || 'staff';
  const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.token && s.exp > Date.now()) return s; } catch (_) {} return null; };
  const save = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) {} };
  const clear = () => { try { localStorage.removeItem(KEY); } catch (_) {} };
  const allowed = s => !!s && (need === 'public' || need === 'staff' || s.role === 'admin');

  const css = `#itLogin{position:fixed;inset:0;z-index:99999;background:rgba(45,10,29,.92);display:flex;align-items:center;justify-content:center;padding:16px;font-family:'Nunito Sans',Arial,sans-serif}
  #itLogin form{background:#fff;border-radius:16px;padding:22px 20px;width:100%;max-width:370px}
  #itLogin h2{margin:0 0 2px;color:#7d0040;font-size:21px}#itLogin p{margin:0 0 8px;color:#7a6571;font-size:14px}
  #itLogin label{display:block;font-weight:700;font-size:13px;margin:10px 0 3px}
  #itLogin input,#itLogin select{width:100%;padding:12px;font-size:16px;border:2px solid #d9c3cf;border-radius:10px}
  #itLogin .go{width:100%;margin-top:14px;padding:13px;border:0;border-radius:10px;background:#bb005c;color:#fff;font-weight:800;font-size:16px}
  #itLogin .go:disabled{opacity:.6}#itLogin .x{background:none;border:0;color:#7a6571;margin-top:8px;width:100%;font-size:14px}
  #itLogin .m{margin-top:8px;font-size:14px;min-height:18px;color:#c0002f;font-weight:700}`;

  function showLogin(note) {
    if (document.getElementById('itLogin')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const d = document.createElement('div'); d.id = 'itLogin';
    const opts = need === 'admin' ? '<option value="admin">Shared password - Admin</option>' : '<option value="staff">Shared password - Staff</option><option value="admin">Shared password - Admin</option>';
    d.innerHTML = '<form autocomplete="on"><h2>🔐 TEC IT Manager</h2><p>Thangavelu Engineering College</p>' +
      '<label>Login with</label><select id="itMode"><option value="user">My account (username)</option>' + opts + '</select>' +
      '<div id="itU"><label>Username</label><input id="itUser" autocomplete="username" autocapitalize="none" spellcheck="false"></div>' +
      '<div id="itN" hidden><label>Your name</label><input id="itName" autocomplete="name" placeholder="e.g. Murugan (lab)"></div>' +
      '<label>Password</label><input id="itPass" type="password" autocomplete="current-password" required>' +
      '<button class="go" type="submit">Login</button><div class="m" id="itMsg">' + (note || '') + '</div>' +
      (need === 'public' ? '<button type="button" class="x">Cancel</button>' : '') + '</form>';
    document.body.appendChild(d);
    const mode = d.querySelector('#itMode'), msg = d.querySelector('#itMsg');
    try { mode.value = localStorage.getItem('itMode') || 'user'; d.querySelector('#itUser').value = localStorage.getItem('itUserName') || ''; d.querySelector('#itName').value = localStorage.getItem('itName') || ''; } catch (_) {}
    const sync = () => { const u = mode.value === 'user'; d.querySelector('#itU').hidden = !u; d.querySelector('#itN').hidden = u; try { localStorage.setItem('itMode', mode.value); } catch (_) {} };
    mode.onchange = sync; sync();
    const x = d.querySelector('.x'); if (x) x.onclick = () => d.remove();
    d.querySelector('form').onsubmit = async ev => {
      ev.preventDefault(); const go = d.querySelector('.go'); go.disabled = true; msg.textContent = '';
      const pw = d.querySelector('#itPass').value;
      const body = mode.value === 'user' ? { action: 'login', username: d.querySelector('#itUser').value.trim(), password: pw }
        : { action: 'login', role: mode.value, name: d.querySelector('#itName').value.trim(), password: pw };
      const r = await window.IT_API(body); go.disabled = false;
      if (!r || !r.ok) { msg.textContent = (r && r.message) || 'Login failed.'; d.querySelector('#itPass').select(); return; }
      try { if (r.username) localStorage.setItem('itUserName', r.username); else localStorage.setItem('itName', r.name); } catch (_) {}
      save({ token: r.token, role: r.role, name: r.name, exp: r.expiresAt });
      location.reload();
    };
    setTimeout(() => d.querySelector(mode.value === 'user' && !d.querySelector('#itUser').value ? '#itUser' : '#itPass').focus(), 30);
  }

  const api = {
    need, session: load, token: () => (load() || {}).token || '', role: () => (load() || {}).role || '', name: () => (load() || {}).name || '',
    ok: () => allowed(load()), login: () => showLogin(''), logout: () => { clear(); location.reload(); },
    expired: () => { const had = !!load(); clear(); showLogin(had ? 'Session expired. Please log in again.' : ''); },
  };
  function boot() {
    const s = load();
    if (need === 'public') return;
    if (!allowed(s)) showLogin(s ? 'This login cannot open this page (admin only).' : '');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  return api;
})();
