# vici-qa-crm

Agent performance, live floor and call QA dashboard for a VICIdial call center.

vici-qa-crm reads data from our hosted VICIdial dialer through its Non-Agent API and turns it
into views for managers, HR and QA: who is on a call right now, how each agent spends the day,
how every call ended, and how well agents follow the script. Version 1 is read-only towards
VICIdial.

## Features (version 1)

- **Live floor:** every logged-in agent with status, pause code and time in status, refreshed
  every 30–60 seconds.
- **Agent performance:** calls, talk, pause, wait, dispo and dead time per agent and day.
- **Calls:** every call with agent, campaign, disposition and recording, plus a detail page
  with lead info and the call history of the number.
- **Transfers and callbacks:** daily transfers (`XFER`) and callbacks (`CALLBK`) per agent.
- **HR:** logged-in time, breaks by pause code, late logins and forgotten logouts.
- **QA:** recordings are transcribed, scored by AI against the campaign rules and flagged when
  the AI disagrees with the agent's disposition; QA staff review and override in a queue.
- **Roles:** admin, sales manager, team lead, HR, QA and agent, checked on the server.

## Architecture

```
               ┌──────────────────────────── server (fixed IP) ───────────────────────────┐
 Browser ───── │  apps/api  (Express)  ── serves the web app, REST API, recording proxy       │
 (React app)   │  apps/worker (Node)   ── VICIdial sync (own scheduler) + QA jobs (pg-boss)   │
               └───────────┬──────────────────────────────┬───────────────────────────────────┘
                           │                              │
                   Supabase (Postgres,            VICIdial Non-Agent API
                   Auth, Storage)                 (IP-whitelisted, read-only)
                                                          │
                                         Deepgram (transcription), OpenAI (QA scoring)
```

- The **worker** pulls data from VICIdial on a schedule and stores it in Postgres. Every sync is
  idempotent, so running a job twice never creates duplicates. The sync jobs use a small
  in-process scheduler (`setInterval` per job, see `apps/worker/src/config.ts`); every run is
  recorded in `sync_runs`. Only the worker calls the VICIdial API.
- The **api** serves the React app and a REST API to it. It verifies the Supabase login token
  and the user's role on every request, and streams recordings so the browser never sees
  VICIdial URLs or credentials.
- **Supabase** provides the Postgres database, user login and file storage.

## Tech stack

| Area | Tools |
| --- | --- |
| Frontend | React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, TanStack Query, Recharts |
| Backend | Node.js, Express, TypeScript, zod, pino, helmet |
| Background jobs | Own in-process scheduler for the VICIdial sync; pg-boss (queue in Postgres) for the QA jobs later |
| Database | Supabase Postgres with Prisma |
| Auth | Supabase Auth (email and password, invite only) |
| AI | Deepgram (speech to text), OpenAI (QA scoring) |
| Tooling | npm workspaces, tsx, vitest, ESLint, Prettier |

## Repository layout

```
vici-qa-crm/
├── apps/
│   ├── web/        @vici/web     React frontend
│   ├── api/        @vici/api     Express REST API
│   └── worker/     @vici/worker  Sync and QA jobs
├── packages/
│   ├── shared/     @vici/shared  VICIdial client, parsers, schemas, shared types
│   └── db/         @vici/db      Prisma schema, migrations and client
├── docs/           Project context and decisions
├── .env.example    Server environment template
└── package.json    Workspace root and scripts
```

This is an npm workspaces monorepo: one `npm install` at the root installs every package, and
packages import each other by name (for example `import { ... } from "@vici/shared"`).

## Getting started

### Prerequisites

- Node.js 22 or newer and npm 11 or newer
- A Supabase project (free plan is enough for development)
- Access to the VICIdial Non-Agent API: the machine must be on the dialer's IP whitelist, and you
  need a VICIdial user with API access and "View Reports"

### 1. Clone and install

```bash
git clone https://github.com/asif-zulfiqar/vici-qa-crm.git
cd vici-qa-crm
npm install
```

`npm install` installs every workspace and runs `prisma generate`, which creates the typed
database client in `packages/db/src/generated` (not committed).

### 2. Environment files

```bash
cp .env.example .env                       # server values (api, worker, Prisma)
cp apps/web/.env.example apps/web/.env     # public frontend values
```

Where to find each Supabase value:

| Variable | Supabase dashboard |
| --- | --- |
| `DATABASE_URL` | Connect → Transaction pooler (port 6543), add `?pgbouncer=true` |
| `DIRECT_URL` | Connect → Session pooler or Direct connection (port 5432) |
| `SUPABASE_URL`, `VITE_SUPABASE_URL` | Project Settings → API → Project URL |
| `SUPABASE_SECRET_KEY` | Project Settings → API Keys → Secret key (server only) |
| `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys → Publishable key |

Replace `[YOUR-PASSWORD]` in both connection strings with the database password. The VICIdial
values go in the root `.env` too.

### 3. Database

Skip this step if you are pointing at a Supabase project that is already set up.

```bash
npm run db:migrate              # creates all tables and enables row level security
npm run db:seed                 # roles, permissions and VICIdial statuses (safe to re-run)
npm run check -w @vici/db       # should print: database OK
```

In Supabase → Authentication → Sign In / Providers, turn off "Allow new users to sign up".
Users are invited by an admin.

### 4. Run

```bash
npm run dev
```

| Service | URL |
| --- | --- |
| Web app | http://localhost:5173 |
| API | http://localhost:4000 (health check: `/api/health`) |

In development, Vite forwards `/api` requests to the API, so the web app and API share one
origin.

### 5. Check

```bash
npm run typecheck
npm test
npm run probe -w @vici/shared   # calls the real dialer; needs a whitelisted IP
```

## Environment variables

Server values live in the root `.env` and are read by the api and the worker. Public frontend
values live in `apps/web/.env`. Never commit either file.

| Variable | Used by | Description |
| --- | --- | --- |
| `VICIDIAL_BASE_URL` | worker | VICIdial base URL, e.g. `https://<host>/vicidial` |
| `VICIDIAL_API_USER` / `VICIDIAL_API_PASS` | worker | VICIdial API user (reporting rights only). Only the worker calls VICIdial |
| `VICIDIAL_SOURCE` | worker | Label sent with every API call |
| `DATABASE_URL` | api, worker | Supabase transaction pooler connection (port 6543) |
| `DIRECT_URL` | Prisma CLI | Supabase direct connection for migrations (port 5432) |
| `SUPABASE_URL` | api | Supabase project URL; the api checks login tokens with the project's public keys (`/auth/v1/.well-known/jwks.json`) |
| `SUPABASE_SECRET_KEY` | api (optional) | Supabase secret key (server only). Used only to create logins (`POST /api/admin/users`); without it that route answers 503 and the rest of the api runs |
| `SUPABASE_PUBLISHABLE_KEY` | `dev:token` | Supabase publishable key, for the development login helper |
| `AUDIO_LINK_SECRET` | api | 64 hex characters that sign the 5-minute audio links (see [Recordings](#recordings)) |
| `RECORDING_HOSTS` | api | Host name(s) of the recording server, comma-separated; the api fetches recordings only from these |
| `RECORDING_HOST_MAP` | api | Optional `<ip>=<name>` pairs: the raw IP in VICIdial's recording URLs is replaced by the name on the server's certificate |
| `DEEPGRAM_API_KEY` | worker | Speech to text |
| `OPENAI_API_KEY` | worker | QA scoring |
| `PORT` | api | API port, default 4000 |
| `TRUST_PROXY` | api | Proxies in front of the api to trust for the visitor's IP (rate limit). Empty locally; `1` on Vercel |
| `LOG_LEVEL` | api, worker | `debug`, `info` (default), `warn` or `error`; `debug` also shows every VICIdial request |
| `APP_TIMEZONE` / `REF_TIMEZONE` | all | Display timezones (America/New_York, Asia/Karachi) |
| `VITE_SUPABASE_URL` | web | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | web | Supabase publishable key (safe in the browser) |

## Scripts

Run from the repository root.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts api, worker and web together |
| `npm run typecheck` | Type-checks every workspace |
| `npm test` | Runs the test suite |
| `npm run build` | Builds the web app for production |
| `npm run build -w @vici/api` | Bundles the api into `apps/api/dist/index.js` (what Vercel runs; see [Deploy on Vercel](#deploy-on-vercel-testing)) |
| `npm run db:migrate` | Applies the committed database migrations |
| `npm run sync:once -w @vici/worker` | Runs every sync job once for today, prints a summary and exits |
| `npm run sync:once -w @vici/worker -- --date=2026-11-24` | The same for a past day (no live floor) |
| `npm run outcomes:check -w @vici/worker -- --limit=30` | Read only: for calls without a disposition, how far VICIdial's log row is from the recording start (default 100 calls) |
| `npm run store:check -w @vici/worker` | Runs every bulk database write of the worker twice on the real database inside one transaction, checks there are no duplicates, then rolls back (nothing is saved). Stop the worker first |
| `npm run probe -w @vici/shared -- --save --date=2026-11-25` | Read only: also saves VICIdial's `call_dispo_report` answer as the parser's test fixture 
| `npm run admin:promote -w @vici/db -- --email=person@example.com` | Makes that user an admin (they must have logged in once); writes an `audit_log` row |
| `npm run dev:token -w @vici/api` | Development only: logs in with email and password and prints an access token for curl |

Do not run `sync:once` while the worker is running: two processes means twice the load on the
dialer.

### Filling past days (backfill)

`sync:once --date=YYYY-MM-DD` fills one past day: agent totals, every recording and its
outcome, the lead history and leads of its calls (no limit per run here), callbacks and
transfers, and VICIdial's disposition counts. What it cannot fill: the live-floor readings
(VICIdial keeps no history of them), so for a day the worker was not running there are no pause
codes, time in DISPO, first / last seen, status bands, hourly values or call campaigns. Stop the
worker, then one command per day, for example 26-29 Nov:

```bash
npm run sync:once -w @vici/worker -- --date=2026-11-26
npm run sync:once -w @vici/worker -- --date=2026-11-27
npm run sync:once -w @vici/worker -- --date=2026-11-28
npm run sync:once -w @vici/worker -- --date=2026-11-29
```

A new user who logs in gets the role `pending` (no access) until an admin gives them a role. The
first admin is made with `admin:promote` in a terminal, never over HTTP. The token printed by
`dev:token` is a login: never paste it anywhere.

## Users and permissions

- Every feature is a permission (`calls.view`, `calls.listen`, `users.manage`, ...). A role
  gives a set of them; an admin can grant or remove any single permission for one user
  (an override). The api reads them from the database on every request, so a change works on
  the user's next click, without logging in again.
- `calls.view_pii`: without it, phone numbers show only their last 4 digits and lead ids are
  hidden. `data.all_teams`: without it, a user sees only the agents of their own team (the
  profile's team = the VICIdial user group). A user without a team and without this
  permission sees no agent data at all. (An agent with only `agents.view_own` sees their own
  stats, by the profile's VICIdial user.)
- After pulling new code, run `npm run db:seed` once: it adds new permissions to their default
  roles, and never puts back a permission an admin removed.
- The seed also adds the default outcome categories (only when there are none) and the default
  status mappings (only for statuses without a mapping).
- An admin can create a user (`POST /api/admin/users`, needs `SUPABASE_SECRET_KEY`): the login is
  made in Supabase, already confirmed, with a temporary password shown once. `/api/me` then
  says `mustChangePassword: true`; the dashboard asks for a new password and calls
  `POST /api/me/password-changed`.
- Admin routes (`/api/admin/...`): users and overrides (`users.manage`), outcome categories,
  status names and status mappings (`outcomes.manage`), settings (`settings.manage`). Every
  change writes an `audit_log` row in the same transaction. Nobody can deactivate themselves
  or take `users.manage` away from themselves, and the last user who can manage users cannot
  lose it: the api answers 409 with a message instead.

## Recordings

The browser's `<audio>` element cannot send our login header, so playing a recording takes two
steps:

1. `POST /api/calls/:recordingId/audio-link` (needs `calls.listen`) returns
   `{ url: "/api/audio/<token>", expiresAt }` and writes an `audit_log` row `call.listen`.
2. `<audio src="/api/audio/<token>">` plays it. The token is signed with `AUDIO_LINK_SECRET`,
   works for 5 minutes and only for that user. On every request the api checks the token,
   checks that the user still has `calls.listen` and may see that agent's calls, then streams
   the file from the recording server (with `Range`, so the user can jump in the recording).

Make the secret once and put it in the root `.env`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The browser never sees the recording URL (it holds the customer's phone number). TLS
certificate checks stay on; if the recording server's certificate does not match, the stream
answers 502 and the api log shows the reason.

## Deploy on Vercel (testing)

Two of the three parts run on Vercel, as two projects from the same GitHub repo:

| Part | Vercel project | Root Directory | What Vercel makes of it |
| --- | --- | --- | --- |
| Dashboard (`apps/web`) | project 1 | `apps/web` | A static site (Vite build) |
| API (`apps/api`) | project 2 | `apps/api` | One function running the Express app (`src/index.ts`, bundled into `dist/index.js`), in Portland (`pdx1`, next to the database) |
| Worker (`apps/worker`) | none | | Stays on the computer whose IP DialerGiants whitelisted: it runs all the time and needs a fixed IP |

The browser only talks to the dashboard's address: `apps/web/vercel.json` forwards `/api/*` to
the API project (no CORS), with CDN caching of those answers switched off. Every other path that
is not a file gets `index.html`, so a refresh on `/calls?...` works.

Files: `apps/web/vercel.json` (forwarding), `apps/api/vercel.json` (region, build command
`npm run build`, output `dist`) and `apps/api/build.mjs`. Vercel compiles each TypeScript file on
its own, which breaks our imports and the workspace packages that export TypeScript source, so
`build.mjs` bundles the api with esbuild into one file; npm packages stay outside the bundle and
Vercel copies them into the function. Locally the api still runs from source (`npm run dev`).
Secrets go only into the Vercel dashboard (Settings → Environment Variables), never into a file
in the repo.

### 1. API project (first: the dashboard needs its address)

1. vercel.com → **Add New… → Project** → import the GitHub repo.
2. **Project Name**: for example `vici-qa-crm-api`.
3. **Root Directory** → Edit → choose `apps/api` → Continue. Leave "Include files outside the
   root directory" on (the api uses `packages/db` and `packages/shared`).
4. **Framework Preset**: Express (detected). Leave Build and Output Settings as they are:
   `apps/api/vercel.json` sets the build command and the output folder.
5. **Environment Variables**: add the API rows of the table below.
6. **Deploy**. Then copy the production domain (Project → Domains, for example
   `vici-qa-crm-api.vercel.app`).
7. Settings → General → **Node.js Version**: the newest offered (we develop on Node 26).

### 2. Point the dashboard at the API

In `apps/web/vercel.json` replace `REPLACE-WITH-API-DOMAIN.vercel.app` with the API domain from
step 6 (only the host, the `/api/:path*` part stays). Commit and push.

### 3. Dashboard project

1. **Add New… → Project** → the same repo again.
2. **Project Name**: for example `vici-qa-crm`.
3. **Root Directory**: `apps/web`. **Framework Preset**: Vite (detected). Leave the rest.
4. **Environment Variables**: the two `VITE_` rows below.
5. **Deploy**.
6. Supabase dashboard → Authentication → URL Configuration: add the dashboard URL to the
   Redirect URLs (and as Site URL if this is the main address). Password login works without
   it; e-mail links (password reset) need it.

### Environment variables on Vercel

| Variable | Project | Value |
| --- | --- | --- |
| `DATABASE_URL` | API | Same as the local `.env` (transaction pooler, port 6543, `?pgbouncer=true`) |
| `SUPABASE_URL` | API | Same as the local `.env` |
| `AUDIO_LINK_SECRET` | API | Same as local, or a new one (links made by one server then do not work on the other, which is harmless) |
| `RECORDING_HOSTS` | API | Same as the local `.env` |
| `RECORDING_HOST_MAP` | API | Same as the local `.env` (leave it out if empty) |
| `SUPABASE_SECRET_KEY` | API | Same as the local `.env`; optional (without it creating users answers 503) |
| `LOG_LEVEL` | API | `info` |
| `TRUST_PROXY` | API | `1` (Vercel only; keep it empty locally) |
| `VITE_SUPABASE_URL` | Dashboard | Same as `apps/web/.env` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Dashboard | Same as `apps/web/.env` |

Not on Vercel: `VICIDIAL_*` (only the worker calls VICIdial), `DIRECT_URL` (migrations run from
your computer with `npm run db:migrate`), `SUPABASE_PUBLISHABLE_KEY`, `DEEPGRAM_API_KEY`,
`OPENAI_API_KEY`, `PORT`.

### Check before deploying (on your computer)

`npx vercel build` builds a project the way Vercel does, without deploying. On Windows it needs
Developer Mode (Settings → System → For developers), because the CLI makes symlinks.

```bash
cd apps/api && npx vercel link && npx vercel build   # then the same in apps/web
```

`vercel build` first runs the project's install (`npm install`) and build. The output lands in
`.vercel/output` (git-ignored); the api is one function in `.vercel/output/functions/index.func`.
Never run `vercel deploy`: pushing to GitHub deploys.

### After deploying

1. `https://<api domain>/api/health` → `{"ok":true,...}`.
2. Dashboard URL → login → the live floor shows data (the worker on your computer keeps filling
   the database).
3. A recording plays. If the recording server only lets whitelisted IPs in, the api on Vercel
   is refused (502, api log `recording not streamed` with the reason): then we need Vercel
   Static IPs (paid) or a server for the api.
4. Vercel → API project → Logs: most requests well under 1 s.
5. Rate limit per visitor: in the browser's Network tab, a `/api/...` answer has the header
   `RateLimit: ...; r=<left>`. Open the dashboard on two different internet connections (laptop
   and phone on mobile data): each should count down on its own. If both count down together,
   the api sees every visitor as the same Vercel IP; tell the developer (the limit would then
   be per user instead).

## When something does not work

See [`docs/DEBUGGING.md`](docs/DEBUGGING.md): from what you see (a status code, an empty page,
a failed sync) to the place to look and the file that owns it.

## VICIdial integration

- Read-only in version 1: no function that changes data in VICIdial is ever called.
- Requests use POST with a form body, so credentials never appear in URLs or server logs.
- At most about one request per second, and no polling faster than every 30 seconds, because
  VICIdial has no rate limiting or caching of its own.
- VICIdial server time is US Eastern; everything is stored in UTC.

See [`docs/PROJECT_CONTEXT.md`](docs/PROJECT_CONTEXT.md) for the API behaviour observed on our
server and the decisions behind the design.

## Security

- Secrets are only in `.env` files on the server, never in code, the database or the browser.
- Roles are enforced in the API on every request.
- Logs redact passwords, tokens and API keys.
- Recordings and customer data are only shown to signed-in users with the right role.

## Status

In development. A test deployment runs on Vercel (see [Deploy on Vercel](#deploy-on-vercel-testing));
instructions for the production server will be added once it is set up.