# Supabase setup

This project can run without Supabase. Supabase enables:

- account login/signup
- cloud save per save slot
- rolling restore snapshots
- public pokegang_leaderboard
- online gang competition / raids
- public gang profile API, including a read-only vivarium snapshot for OBS browser sources

## 1. Create the local config

Create `config.js` at the repo root. Keep it local; it is ignored by Git.

```js
export const SUPABASE_URL = 'https://your-project.supabase.co';
export const SUPABASE_ANON_KEY = 'your-anon-or-publishable-key';
```

`export` is required: `app.js` loads this file via `await import('./config.js')`, a real ES module import — without `export`, the import silently succeeds with an empty module (no error, no warning) and `cfg.SUPABASE_URL` is just `undefined`, so cloud features stay disabled with no clue why.

Only use the browser-safe anon/publishable key here. Never put a `service_role` key in this file.

## 2. Create the database schema

Open the Supabase Dashboard for the project, then go to SQL Editor and run:

[supabase-schema.sql](./supabase-schema.sql)

The schema creates every table currently used by the frontend:

- `pokegang_saves`: current cloud save per authenticated user and save slot
- `pokegang_save_snapshots`: recent restore points
- `pokegang_players`: authenticated account stats row, including the opt-in public profile columns (`public_profile`, `profile_token`, `showcase_data`, `boss_team_data`, `badges_data`) and `vivarium_data` (a small, already-resolved snapshot of the vivarium — residents, eligible cameos, background — pushed roughly once a minute while playing, consumed by `gang/live.html`)
- `pokegang_leaderboard`: public all-time/monthly pokegang_leaderboard
- `pokegang_gang_defenses`: published PvP defenses, including the active 3-Pokémon Boss team and up to three defender agents in `defense_agent`
- `pokegang_gang_raids`: PvP raid records and defender acknowledgements

The SQL is written to be rerunnable for normal updates: it uses `create table if not exists`, adds missing columns, enables RLS, drops/recreates the expected policies, and creates useful indexes.

## 3. RLS model

Supabase recommends enabling Row Level Security on tables exposed through the Data API. The SQL does that for every table in `public`.

Access model:

- `pokegang_saves`, `pokegang_save_snapshots`, `pokegang_players`: authenticated users can only read/write their own rows.
- `pokegang_leaderboard`: public read only. Direct browser writes are revoked — all writes go through the `pokegang-leaderboard-submit` Edge Function (service role), which validates, sanitizes (anti-XSS) and clamps the payload. Anonymous players are still supported via a local browser token; the function links `user_id` only when a valid access token is supplied.
- `pokegang_gang_defenses`: public read, authenticated pokegang_players write only their own published defense. The `defense_agent` column stores a JSON array of up to 3 defender agents; legacy rows can still contain a single object and are handled by the app.
- `pokegang_gang_raids`: authenticated attackers can insert raids; attackers and defenders can read their raids; defenders can only update `seen_by_defender` to acknowledge raids. PvP raids do not transfer reputation anymore, only money rewards and penalties are recorded.

Scope note: the leaderboard write path now goes through an Edge Function that
sanitizes names (kills stored XSS) and clamps numeric fields, and revokes direct
browser writes. This stops injection and blatant garbage, and prevents overwriting
another authenticated player's row. It is NOT full score anti-cheat: the game is
100% client-side, so a determined client can still report inflated-but-well-formed
stats. True score verification would require moving game logic server-side.

Rollout order (important): deploy the Edge Function FIRST, then run the schema SQL
(which revokes direct writes). Reversing the order makes leaderboard writes fail
silently until the function is live.

  supabase functions deploy pokegang-leaderboard-submit
  # then re-run docs/supabase-schema.sql in the SQL editor

## 4. Auth settings

Enable the auth providers you want in Supabase Authentication. The current UI uses email/password:

- sign up: `auth.signUp({ email, password, options: { emailRedirectTo } })`
- sign in: `auth.signInWithPassword({ email, password })`
- sign out: `auth.signOut()`

If email confirmations are enabled, new users may need to confirm their email before login works.

### Confirmation e-mail redirect (must be configured in the Dashboard too)

`signUp` passes an explicit `emailRedirectTo` computed by
`modules/systems/authRedirect.js` (`resolveAuthRedirectUrl()`):

| Page the player signs up from | Confirmation link returns to |
|---|---|
| `pokegang.sterenna.fr` | `https://pokegang.sterenna.fr/` |
| itch.io iframe (`*.itch.zone`, `*.hwcdn.st`, `*.itch.io`) | `https://sterenna.itch.io/pokegang` |
| any other unknown host | `https://pokegang.sterenna.fr/` |
| `lab.sterenna.fr` (QA) | `https://lab.sterenna.fr/` |
| `localhost`, `127.0.0.1`, `*.localhost` | the current origin (any port) |

Without `emailRedirectTo`, Supabase uses the project's **Site URL**; a project left on its
default points that at `http://localhost:3000`, which is how a player received a
confirmation link to localhost. The code now always names a target, but Supabase only
honours it if it is allow-listed, and silently falls back to the Site URL otherwise.
PokéGang talks to **two different Supabase projects**, with **separate accounts**:

| Where the player is | Supabase project | Credentials come from | Site URL measured on 2026-12-02 |
|---|---|---|---|
| `pokegang.sterenna.fr` (web) | `nmdjrcswlnydglrxaivx` (shared with Nitro) | `https://nitro.sterenna.fr/shared/config.js` | `https://nitro.sterenna.fr/` |
| itch.io build | `ojklmobvafovftqvevzh` (dedicated PokéGang project) | bundled in `modules/nitro/nitro-supabase.js` | **`http://localhost:3000`** (project default — the reported bug) |
| `lab.sterenna.fr` (QA) | none (Nitro only allows the production origin) | — | — |
| local dev | `ojklmobvafovftqvevzh` via `config.js` | `config.js` | same as itch |

An account created on itch does **not** exist on the website, and vice versa. The two projects must
each be configured. The probe that produced the table above needs no account:
`curl -sI "<project-url>/auth/v1/verify?token=x&type=signup&redirect_to=<url>"` redirects to
`redirect_to` if it is allow-listed, otherwise to the Site URL.

So, **in the Supabase Dashboard** (Authentication → URL Configuration):

- Project `ojklmobv…` (itch): set **Site URL** to a real page (the itch game page, or the website),
  never localhost.
- Project `nmdjrcsw…` (web, shared with Nitro): **leave the Site URL alone** (Nitro uses it); only
  add the Redirect URLs below so the game's explicit target is honoured.

Redirect URLs, on both projects:

1. (Site URL rule above.)
2. **Redirect URLs** must contain:
   - `https://pokegang.sterenna.fr/**`
   - `https://lab.sterenna.fr/**` (QA previews)
   - `http://localhost:*/**` and `http://127.0.0.1:*/**` (local development only; leave them
     out of a production-only project if you do not want dev sign-ups).
3. Check the *Confirm signup* e-mail template still uses `{{ .ConfirmationURL }}` (not a
   hand-written `http://localhost…` link).

Note: the client is created with `detectSessionInUrl: false`, so after confirming, the player
lands on the game and signs in once with their password; the session is not auto-created
from the link.

## 5. Smoke test

After running the SQL and creating `config.js`:

1. Open the game.
2. Go to `Compte`.
3. Create an account or sign in.
4. Trigger a save and confirm no Supabase error is shown.
5. Open `Raids`, set the active Boss team in `Gang` if needed, then publish the base. The defense uses the 3-Pokémon Boss team plus up to 3 defender agents.
6. In Supabase Table Editor, verify rows appear in `pokegang_saves`, `pokegang_leaderboard`, and `pokegang_gang_defenses`.
7. Confirm a raid record stores `rep_delta = 0` and only money is transferred on raid results.

The PvP list only shows real opponents if at least two different authenticated users have published bases.

## 6. Vivarium live overlay (OBS)

`gang/live.html` is a third static entry point, separate from the main game and from `/gang/`. It never reads `localStorage` — an OBS browser source runs on an isolated Chromium (CEF) profile that never shares `localStorage['pokeforge.v6']` with the streamer's regular browser, even on the same machine, so the usual `/gang/` pattern (read the save directly) cannot work there. It fetches a read-only vivarium snapshot over the network instead, polling `GET /pokegang-api/vivarium?token=` every ~35s.

Setup:

1. Deploy the updated Edge Function (adds the `/vivarium` route):

   ```
   supabase functions deploy pokegang-api
   ```

2. Re-run [supabase-schema.sql](./supabase-schema.sql) — adds the `vivarium_data` column on `pokegang_players`. Order doesn't matter here (unlike the leaderboard hardening above): this column has no RLS policy of its own, it's covered by the existing `players_select_public` policy.
3. In-game, go to `Compte` and enable "Profil public activé" (same opt-in as the public gang API / leaderboard) — this is what unlocks the vivarium push, not a separate toggle. Copy the generated token.
4. Open `gang/live.html?token=<ton_token>` as an OBS Browser Source (or in a normal tab to preview). The background is transparent by default unless a zone background is equipped in `/gang/`'s vitrine panel.

The push itself (`supaUpdateVivarium()` in `modules/systems/cloudAccount.js`, registered as the `vivariumSync` Scheduler task, `TICK_VIVARIUM_SYNC_MS` in `data/gameplay-config-data.js`) only runs while the main game tab is open and the player is signed in with a public profile — it stops as soon as either condition is false, and the overlay simply keeps showing its last successfully fetched snapshot.

For the OBS scene setup itself (recommended Browser Source dimensions, which settings to uncheck, troubleshooting), see [obs-setup.md](./obs-setup.md).

## 7. Creator overview dashboard

[docs/stats.html](./stats.html) is an internal, unlisted page answering "is anyone playing, and how far are they getting" — aggregated entirely from data already collected by the leaderboard/account flows, no new client-side tracking added. It reads four views defined in the schema (daily active players, new players per day, reputation distribution, region-unlock funnel).

Setup: just re-run [supabase-schema.sql](./supabase-schema.sql) — this adds a `created_at` column on `pokegang_leaderboard` (needed to tell new vs. returning players apart) plus the four `pokegang_stats_*` views, all read-only aggregates. No Edge Function deploy needed; the page queries the views directly through the same public REST endpoint the game already uses, with the anon key.

Known gap: the region funnel view only covers **authenticated accounts** (`pokegang_players`) — anonymous leaderboard entries don't carry `regions_data` today, so it undercounts the true player base. Good enough to spot obvious drop-off points between regions, not a precise total.

## Reference

- Supabase RLS documentation: https://supabase.com/docs/guides/database/postgres/row-level-security
