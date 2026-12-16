import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/* ------------------------------------------------------------------ */
/*  Basics                                                             */
/* ------------------------------------------------------------------ */
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-region',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Access-Control-Max-Age': '7200', // browser remembers the permission check: 1 request per call instead of 2
};
const out = (x: unknown, status = 200) =>
  new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BUILD = '2026-12-16-it-v1';

const STATUSES = ['working', 'not_working', 'under_service', 'scrapped'] as const;
const cleanCode = (v: unknown) => String(v ?? '').trim().toUpperCase().replace(/[^A-Z0-9._\-/]/g, '').slice(0, 40);
const txt = (v: unknown, n = 200) => { const s = String(v ?? '').trim().slice(0, n); return s || null; };
const dt = (v: unknown) => { const s = String(v ?? '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return String(v ?? '').trim() !== '' && isFinite(n) ? n : null; };

/* ------------------------------------------------------------------ */
/*  Auth: password -> signed token (same design as the TEC gate app)   */
/*  Secrets: ADMIN_PASSWORD, TOKEN_SECRET, optional STAFF_PASSWORD     */
/* ------------------------------------------------------------------ */
const SESSION_MS = 12 * 60 * 60 * 1000;
const enc = new TextEncoder();
const b64u = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = (s: string) => b64u(enc.encode(s));
const fromB64uStr = (s: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const b64uToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function safeEqual(a: string, b: string) {
  const [x, y] = await Promise.all([hmac('cmp', a), hmac('cmp', b)]);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.min(x.length, y.length); i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
type Session = { r: 'admin' | 'staff'; n: string; e: number; u?: string; v?: number };
async function issueToken(s: Session, secret: string) {
  const body = b64uStr(JSON.stringify(s));
  return body + '.' + (await hmac(secret, body));
}
async function verifyToken(token: unknown, secret: string): Promise<Session | null> {
  try {
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig || !(await safeEqual(sig, await hmac(secret, body)))) return null;
    const s = JSON.parse(fromB64uStr(body)) as Session;
    return s.e > Date.now() && (s.r === 'admin' || s.r === 'staff') ? s : null;
  } catch (_) { return null; }
}
async function hashPassword(pw: string, salt?: string, iters = 100000) {
  const saltBytes = salt ? b64uToBytes(salt) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iters }, key, 256);
  return `pbkdf2$${iters}$${b64u(saltBytes)}$${b64u(bits)}`;
}
async function verifyPassword(pw: string, stored: string) {
  const [alg, it, salt] = String(stored || '').split('$');
  if (alg !== 'pbkdf2' || !it || !salt) return false;
  return safeEqual(await hashPassword(pw, salt, Number(it)), stored);
}

/* Enabled accounts + token_version cached 30 s per instance: a disabled / reset account stops working within ~30 s,
   but normal requests do not pay for an extra database call. */
let userCache: { at: number; map: Map<string, number> | null } = { at: 0, map: null };
async function userStillValid(db: any, uid: string, version: unknown) {
  if (userCache.map && Date.now() - userCache.at <= 30000 && userCache.map.get(uid) === version) return true;
  const { data, error } = await db.from('it_users').select('id,token_version').eq('enabled', true);
  if (error) return userCache.map ? userCache.map.get(uid) === version : true;
  userCache = { at: Date.now(), map: new Map((data || []).map((x: any) => [x.id, x.token_version])) };
  return userCache.map!.get(uid) === version;
}

/* ------------------------------------------------------------------ */
/*  Actions                                                            */
/* ------------------------------------------------------------------ */
const STAFF_ACTIONS = new Set(['whoami', 'list', 'lookup', 'setStatus', 'events', 'recentEvents']);
/* every other action after login = admin only: saveAsset, deleteAsset, importAssets, listUsers, saveUser */

const ASSET_COLS = 'code,category,name,brand,model,serial_no,location,department,status,status_note,status_at,purchase_date,cost,warranty_until,vendor,remarks,updated_at';
const PUBLIC_COLS = 'code,category,name,brand,model,location,department,status,status_note,status_at';

function assetFromInput(a: any) {
  return {
    code: cleanCode(a.code),
    category: txt(a.category, 40) || 'Computer',
    name: txt(a.name, 120), brand: txt(a.brand, 60), model: txt(a.model, 80), serial_no: txt(a.serial_no, 80),
    location: txt(a.location, 80), department: txt(a.department, 80),
    purchase_date: dt(a.purchase_date), cost: num(a.cost), warranty_until: dt(a.warranty_until),
    vendor: txt(a.vendor, 80), remarks: txt(a.remarks, 400),
  };
}
const PREFIX: Record<string, string> = { computer: 'PC', laptop: 'LT', printer: 'PR', ups: 'UPS', projector: 'PJ', network: 'NET', monitor: 'MON', scanner: 'SC', cctv: 'CCTV', router: 'RT', switch: 'SW' };
const prefixFor = (cat: string) => PREFIX[cat.toLowerCase()] || cat.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'IT';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return out({ ok: false, message: 'Use POST.' }, 405);
  try {
    const p = await req.json();
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceKey) return out({ ok: false, message: 'Server configuration incomplete (SUPABASE_URL / SERVICE_ROLE_KEY).' }, 500);
    const db = createClient(url, serviceKey, { auth: { persistSession: false } });
    const action = String(p.action || '');
    const tokenSecret = Deno.env.get('TOKEN_SECRET') || '';

    const logEvent = (code: string, from: string | null, to: string, note: string | null, by: string, via: string) =>
      db.from('it_events').insert({ code, from_status: from, to_status: to, note, by_name: by, via });

    /* ---------- public actions (no login) ---------- */
    if (action === 'ping') return out({ ok: true, time: new Date().toISOString(), version: BUILD });

    /* Public QR landing page: basic info only (no cost, serial, remarks). */
    if (action === 'publicAsset') {
      const { data, error } = await db.from('it_assets').select(PUBLIC_COLS).eq('code', cleanCode(p.code)).maybeSingle();
      if (error) throw error;
      return data ? out({ ok: true, asset: data }) : out({ ok: false, message: 'No asset with this code.' }, 404);
    }

    /* Anyone who scans the sticker can REPORT a problem (working -> not_working). Only staff can change it afterwards. */
    if (action === 'publicReport') {
      const code = cleanCode(p.code);
      const note = txt(p.note, 300);
      if (!note) return out({ ok: false, message: 'Please write what is wrong.' }, 400);
      const { data: a } = await db.from('it_assets').select('code,status').eq('code', code).maybeSingle();
      if (!a) return out({ ok: false, message: 'No asset with this code.' }, 404);
      if (a.status !== 'working') return out({ ok: false, message: 'This system is already reported / under service.' }, 409);
      const by = txt(p.name, 40) || 'Anonymous';
      await db.from('it_assets').update({ status: 'not_working', status_note: note, status_at: new Date().toISOString() }).eq('code', code);
      await logEvent(code, 'working', 'not_working', note, by, 'public');
      return out({ ok: true });
    }

    if (action === 'login') {
      if (!tokenSecret) return out({ ok: false, message: 'Server not configured: TOKEN_SECRET missing.' }, 500);
      if (p.username) {                                     // personal account
        const uname = String(p.username).trim().toLowerCase().slice(0, 40);
        const { data: u, error } = await db.from('it_users').select('*').eq('username', uname).maybeSingle();
        if (error) return out({ ok: false, message: 'Run supabase/migrations/202612160001_it_schema.sql first.' }, 500);
        if (u?.locked_until && new Date(u.locked_until).getTime() > Date.now()) {
          const mins = Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 60000);
          return out({ ok: false, code: 'LOCKED', message: `Too many wrong attempts. Try again in ${mins} minute(s).` }, 429);
        }
        const good = u ? await verifyPassword(String(p.password || ''), u.password_hash) : (await hashPassword('x'), false);
        if (!u || !good) {
          await sleep(500);
          if (u) {
            const n = (u.failed_count || 0) + 1;
            await db.from('it_users').update({ failed_count: n, locked_until: n >= 5 ? new Date(Date.now() + 10 * 60000).toISOString() : null }).eq('id', u.id);
          }
          return out({ ok: false, code: 'BAD_PASSWORD', message: 'Wrong username or password.' }, 401);
        }
        if (!u.enabled) return out({ ok: false, code: 'DISABLED', message: 'Account disabled. Contact the admin.' }, 403);
        await db.from('it_users').update({ failed_count: 0, locked_until: null, last_login_at: new Date().toISOString() }).eq('id', u.id);
        const s: Session = { r: u.role, n: u.display_name, e: Date.now() + SESSION_MS, u: u.id, v: u.token_version };
        return out({ ok: true, role: u.role, name: u.display_name, username: u.username, token: await issueToken(s, tokenSecret), expiresAt: s.e });
      }
      const role = p.role === 'admin' ? 'admin' : 'staff';  // shared password
      const expected = Deno.env.get(role === 'admin' ? 'ADMIN_PASSWORD' : 'STAFF_PASSWORD') || '';
      if (!expected) return out({ ok: false, message: `Server not configured: set ${role === 'admin' ? 'ADMIN_PASSWORD' : 'STAFF_PASSWORD'} secret.` }, 500);
      if (!(await safeEqual(String(p.password || ''), expected))) { await sleep(800); return out({ ok: false, code: 'BAD_PASSWORD', message: 'Wrong password.' }, 401); }
      const name = txt(p.name, 40) || (role === 'admin' ? 'Admin' : 'Staff');
      const s: Session = { r: role, n: name, e: Date.now() + SESSION_MS };
      return out({ ok: true, role, name, token: await issueToken(s, tokenSecret), expiresAt: s.e });
    }

    /* ---------- everything below needs a valid session ---------- */
    if (!tokenSecret) return out({ ok: false, message: 'Server not configured: TOKEN_SECRET missing.' }, 500);
    const session = await verifyToken(p.token, tokenSecret);
    if (!session) return out({ ok: false, code: 'AUTH', message: 'Please log in again.' }, 401);
    if (session.u && !(await userStillValid(db, session.u, session.v))) return out({ ok: false, code: 'AUTH', message: 'Your account was changed or disabled. Please log in again.' }, 401);
    if (session.r !== 'admin' && !STAFF_ACTIONS.has(action)) return out({ ok: false, code: 'FORBIDDEN', message: 'Admin login required for this action.' }, 403);
    const actor = session.n;

    if (action === 'whoami') return out({ ok: true, role: session.r, name: session.n, expiresAt: session.e });

    /* All assets in one call (a campus has a few thousand rows - the browser filters them instantly). */
    if (action === 'list') {
      const rows: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db.from('it_assets').select(ASSET_COLS).order('code').range(from, from + 999);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return out({ ok: true, assets: rows });
    }

    /* Scan result: one asset + its latest history. */
    if (action === 'lookup') {
      const code = cleanCode(p.code);
      const [a, e] = await Promise.all([
        db.from('it_assets').select(ASSET_COLS).eq('code', code).maybeSingle(),
        db.from('it_events').select('at,from_status,to_status,note,by_name,via').eq('code', code).order('at', { ascending: false }).limit(8),
      ]);
      if (a.error) throw a.error;
      return a.data ? out({ ok: true, asset: a.data, events: e.data || [] }) : out({ ok: false, code: 'NOT_FOUND', message: 'No asset with code ' + code }, 404);
    }

    /* The core of the system: Not working / Under service / Enable (working). */
    if (action === 'setStatus') {
      const code = cleanCode(p.code);
      const to = String(p.status);
      if (!(STATUSES as readonly string[]).includes(to)) return out({ ok: false, message: 'Invalid status.' }, 400);
      if (to === 'scrapped' && session.r !== 'admin') return out({ ok: false, code: 'FORBIDDEN', message: 'Only admin can mark an asset as scrapped.' }, 403);
      const { data: a } = await db.from('it_assets').select('status').eq('code', code).maybeSingle();
      if (!a) return out({ ok: false, message: 'No asset with this code.' }, 404);
      const note = to === 'working' ? (txt(p.note, 300) || null) : txt(p.note, 300);
      const { error } = await db.from('it_assets').update({ status: to, status_note: to === 'working' ? null : note, status_at: new Date().toISOString() }).eq('code', code);
      if (error) throw error;
      await logEvent(code, a.status, to, note, actor, p.via === 'scan' ? 'scan' : 'web');
      return out({ ok: true, status: to });
    }

    if (action === 'events') {
      const { data, error } = await db.from('it_events').select('at,from_status,to_status,note,by_name,via').eq('code', cleanCode(p.code)).order('at', { ascending: false }).limit(50);
      if (error) throw error;
      return out({ ok: true, events: data || [] });
    }
    if (action === 'recentEvents') {
      const { data, error } = await db.from('it_events').select('at,code,from_status,to_status,note,by_name,via').order('at', { ascending: false }).limit(Math.min(Number(p.limit) || 15, 100));
      if (error) throw error;
      return out({ ok: true, events: data || [] });
    }

    /* ---------- admin only ---------- */
    if (action === 'saveAsset') {
      const a = assetFromInput(p.asset || {});
      if (!a.code) return out({ ok: false, message: 'Asset code is required.' }, 400);
      const orig = cleanCode(p.originalCode);
      if (orig) {                                             // edit (code may be renamed)
        const { error } = await db.from('it_assets').update(a).eq('code', orig);
        if (error) return out({ ok: false, message: error.code === '23505' ? 'This code already exists.' : error.message }, 400);
        if (orig !== a.code) await db.from('it_events').update({ code: a.code }).eq('code', orig);
      } else {                                                // new
        const { error } = await db.from('it_assets').insert(a);
        if (error) return out({ ok: false, message: error.code === '23505' ? 'This code already exists.' : error.message }, 400);
        await logEvent(a.code, null, 'working', 'Asset added', actor, 'web');
      }
      return out({ ok: true, code: a.code });
    }

    if (action === 'deleteAsset') {
      const code = cleanCode(p.code);
      const { error } = await db.from('it_assets').delete().eq('code', code);
      if (error) throw error;
      await db.from('it_events').delete().eq('code', code);
      return out({ ok: true });
    }

    /* Excel import: the browser reads the sheet and sends it in chunks. Rows with a code are upserted (updated if the code exists);
       rows without a code get the next free code of their category (PC-0001, PR-0001 ...). */
    if (action === 'importAssets') {
      const rows: any[] = Array.isArray(p.rows) ? p.rows.slice(0, 1000) : [];
      if (!rows.length) return out({ ok: false, message: 'No rows.' }, 400);
      const items = rows.map((r) => ({ ...assetFromInput(r), raw: r }));
      const need = items.filter((i) => !i.code);
      const seq = new Map<string, number>();
      for (const pre of new Set(need.map((i) => prefixFor(i.category)))) {
        const { data } = await db.from('it_assets').select('code').like('code', pre + '-%').order('code', { ascending: false }).limit(300);
        let max = 0;
        (data || []).forEach((x: any) => { const m = String(x.code).match(/^[A-Z]+-(\d+)$/); if (m) max = Math.max(max, Number(m[1])); });
        seq.set(pre, max);
      }
      for (const i of need) { const pre = prefixFor(i.category); const n = (seq.get(pre) || 0) + 1; seq.set(pre, n); i.code = `${pre}-${String(n).padStart(4, '0')}`; }
      const seen = new Set<string>();
      const clean = items.filter((i) => (seen.has(i.code) ? false : (seen.add(i.code), true)));
      const withStatus = clean.map(({ raw, ...a }) => {
        const st = String(raw.status || '').toLowerCase().replace(/[\s-]+/g, '_');
        return { ...a, ...((STATUSES as readonly string[]).includes(st) ? { status: st } : {}) };
      });
      const { error } = await db.from('it_assets').upsert(withStatus, { onConflict: 'code' });
      if (error) return out({ ok: false, message: error.message }, 400);
      return out({ ok: true, saved: withStatus.length, skippedDuplicates: items.length - clean.length });
    }

    if (action === 'listUsers') {
      const { data, error } = await db.from('it_users').select('id,username,display_name,role,enabled,locked_until,last_login_at').order('username');
      if (error) throw error;
      return out({ ok: true, users: data || [] });
    }
    if (action === 'saveUser') {
      const u = p.user || {};
      const username = String(u.username || '').trim().toLowerCase();
      const role = u.role === 'admin' ? 'admin' : 'staff';
      if (u.id) {                                             // edit / reset password / enable / disable
        const upd: Record<string, unknown> = { display_name: txt(u.display_name, 40) || username, role, enabled: u.enabled !== false };
        if (u.password) {
          if (String(u.password).length < 6) return out({ ok: false, message: 'Password must be at least 6 characters.' }, 400);
          upd.password_hash = await hashPassword(String(u.password));
          upd.failed_count = 0; upd.locked_until = null;
        }
        const { data: cur } = await db.from('it_users').select('token_version').eq('id', u.id).maybeSingle();
        if (cur && (u.password || u.enabled === false)) upd.token_version = cur.token_version + 1;   // log them out everywhere
        const { error } = await db.from('it_users').update(upd).eq('id', u.id);
        if (error) throw error;
        userCache = { at: 0, map: null };
        return out({ ok: true });
      }
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) return out({ ok: false, message: 'Username: 3-30 letters/numbers (. _ - allowed).' }, 400);
      if (String(u.password || '').length < 6) return out({ ok: false, message: 'Password must be at least 6 characters.' }, 400);
      const { error } = await db.from('it_users').insert({ username, display_name: txt(u.display_name, 40) || username, role, password_hash: await hashPassword(String(u.password)) });
      if (error) return out({ ok: false, message: error.code === '23505' ? 'This username already exists.' : error.message }, 400);
      userCache = { at: 0, map: null };
      return out({ ok: true });
    }

    return out({ ok: false, message: `Action '${action}' not supported. Deploy the latest function: npx supabase functions deploy it-api` }, 400);
  } catch (e) {
    console.error(e);
    return out({ ok: false, message: String((e as Error)?.message || e) }, 500);
  }
});
