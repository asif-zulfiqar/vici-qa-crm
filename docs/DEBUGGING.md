# Debugging: from what you see to where to look

A short map for when something does not work. Find what you see, then go to the place to look
and the file that owns it. Never paste tokens, passwords or phone numbers into a chat or an
issue while you debug.

The path of every piece of data:

```
VICIdial ──(worker, every 30 s .. 15 min)──> Postgres ──(api, on each request)──> browser
            errors: worker log + sync_runs              errors: status code + api log
```

So: **wrong or missing data** usually starts in the worker (sections 4 and 5), **an error on a
page** in the api (sections 1–3).

## 1. First look: the browser's Network tab

1. Open the page, press F12, open **Network**, choose **Fetch/XHR**, reload.
2. Click the red (or suspicious) `/api/...` request.
3. **Headers**: the status code (see section 2) and `X-Request-Id` (every api response has
   one; see section 3).
4. **Response**: every api error has the same shape:

   ```json
   { "error": { "code": "forbidden", "message": "you do not have permission for this" } }
   ```

   A 400 also lists `issues` (`{ "path": "query.to", "message": "must not be before from" }`):
   where the problem is and what is wrong, never the value. A 500 also has `requestId`.
5. **No `error.code` in the response at all** (an empty body or an HTML page): the request
   did not reach our api. In development, look at the `npm run dev` terminal for
   `[vite] http proxy error` (the api is not running or crashed at start, see section 3).

A request that answers **200 with an empty list** is not an error: see "Empty page" below.

## 2. API status codes

| Code | `error.code` | What it means | Usual cause, what to check | Owner file(s) |
|---|---|---|---|---|
| 400 | `bad_request` | An input (query, params, body) failed its check | Read `issues`: path + message. A day must be `YYYY-MM-DD`, `from <= to`, at most 93 days, `pageSize` at most 200. Body not JSON or `Content-Type` missing | the route in `apps/api/src/routes/*.ts`; shared pieces `apps/api/src/lib/query.ts`, `apps/api/src/http/validate.ts`; settings values `packages/shared/src/settings.ts` |
| 401 | `unauthorized` | No login, or the token is expired or not ours | Log in again (a token lasts about 1 hour). If every request gives 401: `SUPABASE_URL` in `.env`, and the JWKS URL (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`) must show keys | `apps/api/src/auth/token.ts`, `apps/api/src/middleware/require-auth.ts` |
| 403 | `forbidden` | Logged in, but without the permission this route names | Call `GET /api/me` and read `permissions`. Role `pending` has none; an inactive user has none; an override may remove one (`/api/admin/users`). On `/api/audio/...`: the link expired (5 minutes) or is not valid, so ask for a new one | `apps/api/src/http/route.ts`, `apps/api/src/services/access.ts`, `packages/db/src/permissions.ts`; audio: `apps/api/src/routes/audio.ts`, `apps/api/src/auth/audio-link.ts` |
| 404 | `not_found` | `no such route`: wrong path or method. `no such call`: it does not exist **or** belongs to another team (on purpose the same answer). Admin: `no such user / permission / category / status / mapping / setting` | Check the path; check the user's team and `data.all_teams` | `apps/api/src/create-app.ts` (routes), `apps/api/src/routes/*.ts`, `apps/api/src/lib/agent-scope.ts` |
| 409 | `conflict` | The change is refused, the message says why | Lock-out: you cannot deactivate yourself, take `users.manage` from yourself, or leave nobody with `users.manage`. A category key already used; a category still used by mappings. On `/api/me`: the email belongs to another account (a user deleted and made again in Supabase) | `apps/api/src/lib/lockout.ts`, `apps/api/src/routes/admin-*.ts`, `apps/api/src/middleware/load-access.ts` |
| 413 | `payload_too_large` | Request body over 100 kb | No normal request is that big: look for a bug that sends a whole list | `apps/api/src/create-app.ts` (`express.json` limit), `apps/api/src/http/errors.ts` |
| 429 | `too_many_requests` | More than 300 requests in a minute from one IP | A page that refreshes in a loop (look at the Network tab: the same request again and again) | `apps/api/src/create-app.ts` (`rateLimit`) |
| 500 | `internal` | A bug or the database is unreachable | Take `requestId` and find its line in the api log (section 3). The response never has details, by design | the file named in the log's stack trace |
| 502 | `bad_gateway` | On `/api/audio/...`: the recording server failed. On `POST /api/admin/users`: Supabase Auth did not create the login (the api log line `Supabase did not create the login` has the status and Supabase's error code) | The api log line `recording not streamed` has a `reason` (section 3) | `apps/api/src/routes/audio.ts`, `apps/api/src/lib/recording-fetch.ts`, `apps/api/src/services/recordings.ts`; `apps/api/src/routes/admin-users.ts` |
| 503 | `service_unavailable` | A feature not set up on this server: creating users without `SUPABASE_SECRET_KEY` | Put the secret key in the root `.env` and restart the api | `apps/api/src/env.ts`, `apps/api/src/services/auth-admin.ts` |

### Empty page (200, but no rows)

| What you see | Why | Where to look |
|---|---|---|
| Live floor, agents or calls empty for one user, full for an admin | Team scope: without `data.all_teams` a user sees only their team (profile `team` = VICIdial user group); no team = nothing. An agent with only `agents.view_own` needs `vicidialUser` on the profile | `/api/admin/users` (team, vicidialUser, permissions); `apps/api/src/lib/agent-scope.ts`, `apps/api/src/services/scope.ts` |
| Phone shows `•••-•••-1234`, lead id empty | Masking: the user lacks `calls.view_pii` (not a bug) | `apps/api/src/lib/mask.ts` |
| Live floor `asOf: null` or `stale: true` | No recent live-floor data: the worker is not running, or job `live-floor` fails | section 5, job `live-floor` |
| Calls without status or outcome | The worker has not found the call's disposition yet (it waits 2 minutes, tries 5 times), or the status has no mapping (`outcome: null`) | `sync_runs` job `calls`; `apps/worker/src/jobs/calls.ts`, `apps/worker/src/config.ts` (`outcomes`); mappings in `/api/admin/statuses` |
| Everything empty for every user | The worker never synced, or the date filter is wrong (days are US Eastern) | section 5 |

## 3. The api log and the request id

The api writes one JSON line per request (pino), with a request id (shortened here; the real
line also has `time`, `pid` and `hostname`):

```json
{"level":30,"req":{"id":"4f1c...","method":"GET","url":"/api/calls"},"res":{"statusCode":200},"msg":"request completed"}
```

- Every response carries the same id in the `X-Request-Id` header; a 500 also has it in the
  body as `requestId`.
- To find a request: search the log for its id. The `request failed` line next to it has the
  error and its stack trace. To keep a log you can search, run the api alone with
  `npm run dev -w @vici/api | Tee-Object api.log`, then `Select-String -Path api.log -Pattern <id>`.
- Never in the log, by design: the `Authorization` header, request bodies, query strings
  (they can hold phone numbers), audio tokens (shown as `/api/audio/[token]`), recording URLs.

| Log message | Meaning | Owner file |
|---|---|---|
| `api not started: check these variables in the root .env: X` | A value in `.env` is missing or wrong (the message names it, never its value) | `apps/api/src/env.ts` |
| `request failed` (level 50) | The 500 of that request id, with the error | `apps/api/src/http/errors.ts` |
| `recording not streamed`, `reason`: | The audio stream failed (502, or 404 for `upstream_not_found`) | `apps/api/src/routes/audio.ts` |
| · `host_not_allowed` | The stored URL's host is not in `RECORDING_HOSTS` (after `RECORDING_HOST_MAP`), or not https / default port | `apps/api/src/lib/recording-fetch.ts`, `.env` |
| · `timeout` | No answer from the recording server within 30 s | `apps/api/src/routes/audio.ts` |
| · `fetch_failed` + `code` | `ENOTFOUND` (DNS), `ECONNREFUSED`, `ERR_TLS_CERT_ALTNAME_INVALID` (certificate is for another name: check `RECORDING_HOST_MAP`), `CERT_HAS_EXPIRED`. TLS checks are never turned off | `apps/api/src/services/recordings.ts` |
| · `upstream_status` + `upstreamStatus` | The recording server answered something else than 200/206 (or a redirect) | `apps/api/src/routes/audio.ts` |
| · `upstream_not_found` | The recording server has no such file (our answer: 404) | |
| · `stream_broke` | The connection broke in the middle of a file | |
| `stored setting is no longer valid, using its default` | A saved setting no longer fits its schema | `packages/shared/src/settings.ts` |

## 4. The worker log

One line per event, fields as `key=value`:

```
2026-11-25T16:50:00.000Z WARN  job failed job=calls rows=12 ms=3400 error="recording_lookup 1004: network: request failed"
```

| Log message | Meaning |
|---|---|
| `job finished` / `job failed` | One run of a job; the same result is in `sync_runs` (section 5) |
| `vicidial call failed fn=... kind=...` | One VICIdial request failed; `kind` below |
| `vicidial request failed, retrying` | A network error or HTTP 5xx; tried again after 1 s and 2 s before it fails |
| `previous run still going, tick skipped` | A job took longer than its interval; harmless now and then |
| `tick crashed` | A bug in a job outside its own error handling: read the error |
| A write error that says `deadlock detected` or `could not serialize` | Two jobs wrote the same rows at once; every bulk write is retried once by itself (`apps/worker/src/write-retry.ts`). Seen again and again: look at what else writes those rows |
| `marked runs of a stopped worker as failed` | At start: runs left `running` by a worker that was stopped mid-run |
| `could not save the run result` | The database was unreachable at the end of a run |

`LOG_LEVEL=debug` also prints every VICIdial request (`vicidial call fn=... ms=... rows=...`).

### VICIdial error kinds

The `kind` in `vicidial call failed` and in `sync_runs.error` (`<function> ...: <kind>: <reason>`).

| Kind | What it means | What to check |
|---|---|---|
| `network` | The request did not reach VICIdial, or the connection broke | Is this machine's IP whitelisted on the dialer? Is `VICIDIAL_BASE_URL` right? Is the dialer up? |
| `timeout` | No answer within 20 s | The dialer is slow or overloaded; not retried, the next run tries again |
| `http` | HTTP status not 2xx (`HTTP 503`) | 5xx: the dialer has a problem (retried). 4xx: wrong URL |
| `parse` | The answer was not in the expected format | VICIdial changed its output or sent an error page. Compare with the fixtures in `packages/shared/test/fixtures` and the parser in `packages/shared/src/vicidial/parsers/` |
| `auth` | Wrong API user or password | `VICIDIAL_API_USER` / `VICIDIAL_API_PASS` in `.env` (redacted in every log) |
| `permission` | The API user may not use this function | The VICIdial user's API access and "View Reports" rights (user level) |
| `not_available` | The function does not exist on this VICIdial build (`NO FUNCTION SPECIFIED`, like `users_list`) | Not a bug in our code: the dialer is older than the function |
| `invalid_params` | VICIdial (or our own check) refused the parameters | The parameters built in `packages/shared/src/vicidial/client.ts` |
| `api` | Any other `ERROR` from VICIdial | Read the reason |

Owner files: `packages/shared/src/vicidial/transport.ts` (POST, timeout, retries: network,
timeout, http), `packages/shared/src/vicidial/client.ts` (functions, password redaction,
kinds), `packages/shared/src/vicidial/errors.ts` (the kinds, `redactSecrets`).

## 5. `sync_runs`: what every job did

Every job run writes one row: `job`, `started_at`, `finished_at`, `status`
(`running` / `success` / `failed`), `rows_written`, `error`, `notes`. The sync health page
(`/api/sync/health`) shows the last run of every job and `late: true` when the last success
is older than 3 intervals.

- `error`: why the run **failed**, one part per problem, joined with `; `
  (`recording_lookup 1004: network: request failed`). One agent failing does not stop the
  others, so a failed run can still have written rows.
- `notes`: expected gaps the next run fixes; the run is still a **success**
  (`recording_lookup 1004: 2 recording(s) without a URL`: the call or upload was not finished).
- Phone numbers are replaced by `[number]` and passwords by `[REDACTED]` before a row is saved.
- A row stuck on `running`: the worker was stopped in the middle; the next start marks it
  failed.

Useful queries (Supabase → SQL editor):

```sql
-- the last failures
select job, started_at, rows_written, error, notes
from sync_runs where status = 'failed' order by started_at desc limit 20;

-- the last success of every job
select job, max(started_at) filter (where status = 'success') as last_success
from sync_runs group by job order by job;
```

| Owner | File |
|---|---|
| Writes the `sync_runs` row, cleans error and notes | `apps/worker/src/run-job.ts`, `apps/worker/src/jobs/context.ts` (`describeError`, `hidePhones`) |
| What each job does and which problems/notes it gives | `apps/worker/src/jobs/*.ts` |
| Job intervals | `packages/shared/src/sync-jobs.ts` (`syncJobIntervalsMs`, used by worker and api) |
| Other limits (outcome lookups, retention, nightly hour) | `apps/worker/src/config.ts` |
| Schedule and overlap guard | `apps/worker/src/schedule.ts`, `apps/worker/src/scheduler.ts` |
| Database writes | `apps/worker/src/store.ts`; the bulk SQL in `apps/worker/src/store-sql.ts` and `bulk-sql.ts` (check them on the real database with `npm run store:check -w @vici/worker`) |

## 6. Who owns what

| Part | Folder | Start reading at |
|---|---|---|
| VICIdial client and parsers | `packages/shared/src/vicidial/` | `client.ts` |
| Shared response types, settings registry, job intervals | `packages/shared/src/` | `api-types.ts`, `settings.ts`, `sync-jobs.ts` |
| Database schema, migrations, permissions, seed | `packages/db/` | `prisma/schema.prisma`, `src/permission-keys.ts`, `src/seed-rules.ts` |
| Sync jobs | `apps/worker/src/` | `index.ts`, `schedule.ts`, `jobs/` |
| API: request order, login, permissions | `apps/api/src/` | `create-app.ts`, `http/route.ts`, `middleware/` |
| API: data routes and their rules | `apps/api/src/routes/`, `apps/api/src/lib/` | the route file named in the path |
| API: database reads and writes | `apps/api/src/services/` | `read-store.ts`, `admin-store.ts`, `recordings.ts` |
| Dashboard | `apps/web/` | |
