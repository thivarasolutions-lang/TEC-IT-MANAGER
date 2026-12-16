/* One tiny client for the it-api Edge Function. Token from auth.js is attached automatically. */
(function () {
  try { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = new URL(window.IT_API_URL).origin; l.crossOrigin = 'anonymous'; document.head.appendChild(l); } catch (_) {}
})();
window.IT_API = async function (payload) {
  const url = window.IT_API_URL, key = window.IT_ANON_KEY;
  if (!url || !key || /YOUR-PROJECT/.test(url)) return { ok: false, message: 'Supabase is not configured. Edit supabase-config.js.' };
  const body = Object.assign({}, payload || {});
  if (!body.token && window.IT_AUTH) body.token = window.IT_AUTH.token();
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(url, {
      method: 'POST', signal: ctl.signal, body: JSON.stringify(body),
      headers: Object.assign({ 'Content-Type': 'application/json', apikey: key }, window.IT_REGION ? { 'x-region': window.IT_REGION } : {}),
    });
    const text = await res.text(); let r;
    try { r = JSON.parse(text); } catch { return { ok: false, message: 'Server returned HTTP ' + res.status + '. Is the it-api function deployed?' }; }
    if (r && r.code === 'AUTH' && window.IT_AUTH && body.action !== 'login') window.IT_AUTH.expired();
    return res.ok ? r : Object.assign({}, r, { ok: false, message: r.message || 'HTTP ' + res.status });
  } catch (e) {
    return { ok: false, message: e.name === 'AbortError' ? 'Request timed out. Check your connection.' : 'Request failed: ' + e.message };
  } finally { clearTimeout(timer); }
};
