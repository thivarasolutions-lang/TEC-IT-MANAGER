# TEC IT Manager (light version)

Static HTML + one Supabase Edge Function + 3 database tables. No build step, no framework - pages open instantly.
Built on the same pattern as the TEC Gate / student barcode project (Supabase + Vercel + password login).

## What it does
| Page | Who | What |
|---|---|---|
| `index.html` Dashboard | staff / admin | Totals, problem list with one-tap *Service* / *Enable*, recent activity, by category & location |
| `assets.html` | staff view, **admin edit** | Search + filter 1000s of assets instantly, add / edit / delete, **Excel import**, export, template, history |
| `scan.html` | staff / admin | Camera (or USB gun) scan -> asset card -> **Not working / Under service / Enable (Working)** |
| `a.html?c=CODE` | **anyone** (QR opens this) | Phone camera scan -> see status -> *Report a problem* without login. Staff can log in here and change status |
| `labels.html` | staff / admin | Print A4 QR sticker sheets (3 x 62 x 30 mm) |
| `users.html` | admin | Create staff / admin logins, reset password, disable |

Status flow: `working` -> (report or scan) `not_working` -> `under_service` -> **Enable** -> `working`. Every change is saved in `it_events` (who, when, note, via scan/web/public).
Only admin can mark an asset **Scrapped**, edit details, import or delete.

## Setup (15 minutes)
1. **Supabase** -> new project (Region: Mumbai). SQL Editor -> run `supabase/migrations/202612160001_it_schema.sql`.
2. **Edge Function secrets** (Supabase -> Edge Functions -> Secrets, or CLI):
   ```
   npx supabase login
   npx supabase link --project-ref YOUR_REF
   npx supabase secrets set ADMIN_PASSWORD=choose-one TOKEN_SECRET=40-random-characters STAFF_PASSWORD=optional-shared
   npx supabase functions deploy it-api --no-verify-jwt
   ```
3. Edit **`supabase-config.js`**: Project URL (`.../functions/v1/it-api`) and the **publishable/anon** key. (Never put the service_role key here.)
4. Push to GitHub -> Vercel -> import repo -> Deploy (framework: *Other*, no build command). Optionally set `IT_SITE_URL` in `supabase-config.js` to your final domain so QR codes always use it.
5. Open the site -> login "Shared password - Admin" -> **Assets -> Import Excel** (use *Template*). Rows without a code get PC-0001, PR-0001 ... automatically.
6. **QR Labels** -> print -> stick on every system. Done.

## Why it is fast
- Browser keeps the asset list cached; every page paints instantly from cache, then refreshes silently. Search / filters run in the browser (no server call per keystroke).
- No spinners or heavy animations, no framework, scripts < 40 KB total. Excel library loads only when you click Import/Export; QR camera library only on browsers without `BarcodeDetector`.
- Edge Function handles login in one request (CORS preflight cached 2 h). Set `IT_REGION` to the region of your database.

## Security notes
- Tables have Row Level Security ON with **no policies**: the browser cannot read data directly; everything goes through `it-api`.
- Public QR page shows only code / item / location / status - never cost, serial or remarks. A public report only works while the asset is *working* (cannot overwrite staff updates).
- Tokens are HMAC-signed (12 h). Personal passwords are PBKDF2-hashed; 5 wrong passwords lock the account for 10 min; disable/reset logs a user out within ~30 s.

## Move data from the older Next.js IT app
Export from Supabase (table `assets` joined with locations) or from the old app's Export -> open in Excel -> match the template columns -> Import.

## Files
```
index.html assets.html scan.html a.html labels.html users.html   pages
common.css common.js api.js auth.js status.js                    shared code
supabase-config.js vercel.json manifest.webmanifest icons        config
supabase/migrations/202612160001_it_schema.sql                   database
supabase/functions/it-api/index.ts                               server (login, assets, scan status, import, users)
```
