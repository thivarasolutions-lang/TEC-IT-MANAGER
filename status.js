/* Status buttons used on scan / QR landing / asset modal.  IT.statusPanel(el, asset, via, onDone)
   Not working  |  Under service  |  Enable (working again)  | Scrapped (admin only) */
IT.statusPanel = function (el, a, via, onDone) {
  const admin = window.IT_AUTH && window.IT_AUTH.role() === 'admin';
  const B = [['working', '✅ Enable (Working)', 'ok'], ['under_service', '🛠 Under service', 'svc'], ['not_working', '⛔ Not working', 'bad']];
  if (admin) B.push(['scrapped', '🗑 Scrapped', 'sec']);
  const list = B.filter(b => b[0] !== a.status);
  list.sort((x, y) => (a.status === 'working' ? 0 : x[0] === 'working' ? -1 : 0) - (a.status === 'working' ? 0 : y[0] === 'working' ? -1 : 0));
  el.innerHTML = '<label>Note (what is wrong / what was done)</label><input id="spNote" maxlength="300" placeholder="e.g. No display, HDD failure, cartridge empty" value="' + IT.esc(a.status !== 'working' ? (a.status_note || '') : '') + '">' +
    '<div class="row">' + list.map(b => '<button class="btn ' + b[2] + '" data-s="' + b[0] + '">' + b[1] + '</button>').join('') + '</div><div id="spMsg"></div>';
  el.querySelectorAll('button[data-s]').forEach(btn => btn.onclick = async () => {
    const s = btn.dataset.s, note = el.querySelector('#spNote').value.trim();
    if (s === 'not_working' && !note) { el.querySelector('#spMsg').innerHTML = '<div class="msg err">Please write the problem in the note.</div>'; return; }
    el.querySelectorAll('button').forEach(x => x.disabled = true);
    const r = await window.IT_API({ action: 'setStatus', code: a.code, status: s, note, via });
    if (!r || !r.ok) { el.querySelectorAll('button').forEach(x => x.disabled = false); el.querySelector('#spMsg').innerHTML = '<div class="msg err">' + IT.esc((r && r.message) || 'Failed') + '</div>'; return; }
    const patch = { status: s, status_note: s === 'working' ? null : (note || null), status_at: new Date().toISOString() };
    IT.patchCache(a.code, patch); Object.assign(a, patch);
    if (onDone) onDone(a);
  });
};
