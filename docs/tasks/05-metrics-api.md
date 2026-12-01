# Task 05: API for metrics, lead history, alerts and exports

## Summary

Task 04 built the API foundation and the first routes. This task adds the routes the final
scope's v1 needs (`docs/owner/final-scope-2026-11-25.pdf`), except AI QA:

- every per-agent metric per **hour, day, week and month**, per agent and for all agents;
- time sheet, pause per pause code, time per disposition, agents logged in per day/month;
- one agent's timeline and live details, lead history, live alerts;
- CSV export of every list, and the disposition cross-check on the sync health page.

It builds on Task 03c's tables (`agent_hour_stats`, `lead_calls`, `leads`,
`dispo_report_counts`). All rules of Task 04 apply: deny by default, permission per route,
zod on every input, masking (`calls.view_pii`), team scope (`data.all_teams`), the API never
calls VICIdial.

## Common query parameters

Every metrics route accepts:

| Parameter | Meaning |
|---|---|
| `from`, `to` | Eastern days, `YYYY-MM-DD`, max 93 days (hour period: max 7 days) |
| `period` | `hour`, `day`, `week` (Monday start) or `month` |
| `agent`, `team`, `campaign` | Filters (team = user group) |

Buckets are Eastern time. Each response has `rows` (one per agent per bucket), `totals` (all
agents per bucket) and, where it makes sense, `teamAverage`. Every time value is in seconds;
the dashboard formats it.

## Where the numbers come from

| Measure | Day / week / month | Hour |
|---|---|---|
| calls, talk, pause, wait, dispo, dead, logged-in | `agent_daily_stats` (summed) | `agent_hour_stats` (difference between hours) |
| calls per hour, numbers dialed (distinct phones), talk per call | `calls` | `calls` |
| pause per pause code, time in DISPO, first / last seen | live-floor snapshots | snapshots |

Snapshot rule (one pure function, tested): each snapshot stands for the time until the
agent's next snapshot, capped at 2 minutes (longer = a gap, not counted). This is about 30 s
accurate, as the scope says.

**Changed on 1 Dec (as built, `apps/api/src/lib/spans.ts`):** a reading counts only when the
same agent's next reading comes within 2 minutes; a longer gap counts nothing, and an agent's
last reading counts nothing (there is no next one). A span belongs to the bucket in which it
starts. VICIdial's time totals are per agent, not per campaign: with `campaign`, the agents and
time routes keep the agents that had calls in that campaign, but their times stay whole; the
call-based values (numbers dialed, dispositions, results) and the reading-based ones (pause
codes, DISPO) are filtered by the campaign itself.

## Routes

| Method and path | Permission | Returns |
|---|---|---|
| `GET /api/metrics/agents` | `agents.view` / `agents.view_own` | per agent per bucket: calls, numbers dialed, logged-in, talk, pause, wait, dispo, dead, talk per call, utilisation (talk / login, pause / login, wait / login); totals; team average |
| `GET /api/metrics/talk-scatter` | `agents.view` | per agent over the range: talk per call and talk per logged-in hour |
| `GET /api/metrics/pauses` | `agents.view` / `agents.view_own` | per agent per bucket: seconds per pause code |
| `GET /api/metrics/dispositions` | `calls.view` | per agent per bucket: calls per status and per outcome category, and time in DISPO |
| `GET /api/metrics/timesheet` | `agents.view` / `hr.view` | per agent per day: first seen, last seen, logged-in total; grand totals |
| `GET /api/metrics/logged-in` | `agents.view` | distinct agents logged in per day or month (`period` = day or month only) |
| `GET /api/metrics/results` | `transfers.view` | per agent per bucket: appointments (outcome categories marked success), contacts, conversion |
| `GET /api/agents/:user/timeline?day=` | `agents.view` / `agents.view_own` | one day: status bands from snapshots + one mark per call (start, length, status) |
| `GET /api/live-floor/agents/:user` | `live_floor.view` | latest snapshot, today's status bands, today's totals (this replaces calling `agent_status`) |
| `GET /api/leads/:leadId` | `calls.view` | lead fields, times dialed, each call (time, agent, status, length), first vs latest disposition, total talk vs latest call's talk, callback |
| `GET /api/alerts/live` | `live_floor.view` | agents now over a limit: paused, waiting (READY) or in DISPO for longer than the settings allow |
| `GET /api/callbacks` | `callbacks.view` | due today, upcoming, missed (still CALLBK and the time has passed), per agent |

**Changed on 1 Dec (as built):**
- Bucket labels: `"2026-11-25 14:00"`, `"2026-11-25"`, the week's Monday, `"2026-11"`; `start` is
  UTC. On the November DST day hour 01 happens twice and is one bucket.
- `teamAverage` = the bucket's totals divided by the agents with logged-in time.
- `/metrics/timesheet` has no `period` (always per day); a day is listed when it has stats or
  readings. `/metrics/logged-in` counts agents with logged-in time in `agent_daily_stats` (more
  reliable than readings) and takes `period` day or month only.
- `/metrics/results`: `successes` (categories marked success, the appointments), `contacts`,
  `conversion` = successes / contacts.
- Added `GET /api/calls/:recordingId/lead` (same answer as `/api/leads/:leadId`) for users
  without `calls.view_pii`, who never see a lead id. A lead with no call in the user's scope
  answers 404 (users who see every team also get a lead that has only calls). The history lists
  only calls by agents in the scope (so `timesDialed` counts those), finds the phone with and
  without a leading 1, and links each log row to our recording with the sync's match rule.
  Without `calls.view_pii`: phone last 4 digits, names, address, postal code, email, vendor lead
  code and callback comments hidden; city, state and source stay.
- `/api/callbacks`: a callback is open while VICIdial has not set it INACTIVE and the lead is
  still CALLBK (unknown lead status = open). Due today = later today; missed = time passed
  (last 30 days); upcoming = after today. A callback for "anyone" (no agent) is shown only to
  users who see every team; in `perAgent` it is `vicidialUser: ""`.
- `/api/alerts/live`: READY and CLOSER both count as waiting.
- `/api/live-floor/agents/:user`: `today` comes from today's `agent_daily_stats`.

**Changed on 1 Dec:** `statusStartKnown` on `LiveFloorAgent` and `LiveAlert`: false when the
current status may have started earlier than `secondsInStatus` (the readings start after a gap
of more than 2 minutes, or the look-back runs out), so the dashboard shows "38:01+".
- Metrics read at most 200,000 calls per request (more -> 400, choose a smaller range).

`contacts` = calls whose outcome category is not one of: No answer, Voicemail, Ringing,
Dead call (categories by key, see the seed below). A call without a mapped category is not a
contact.

## Sync health additions

Extend `GET /api/sync/health`:

- `dispoCheck`: for today and yesterday, per status: VICIdial's count
  (`dispo_report_counts`) vs ours (`calls`), and the difference. `ok: false` when any status
  differs by more than 5% (or 3 calls).
- `snapshotGaps`: today's periods longer than 2 minutes without a successful live-floor run.
- `banner`: true when a job is late, the last live-floor run failed, or `dispoCheck` is not ok.
  The dashboard shows a banner from it on every page.

**Changed on 1 Dec (as built):** `dispoCheck` is today, then yesterday; a day without counts
from VICIdial is `available: false` (not a problem). Our side counts the calls with a status
(started that Eastern day), VICIdial's side sums every campaign. Gaps also count from the start
of the day to the first successful run and from the last run to now. `bannerReasons` says why.
The four fields are now required in `SyncHealthResponse`.

## Settings registry additions

| Key | Type | Default |
|---|---|---|
| `alerts.pause_max_minutes` | integer 1–240 | `15` |
| `alerts.wait_max_minutes` | integer 1–240 | `10` |
| `alerts.dispo_max_minutes` | integer 1–60 | `2` |

## Seed: default outcome categories

Add these only if `outcome_categories` is empty (never overwrite an admin's work):
Appointment set (success), Callback, Potential, Email or number collected, Not interested,
No answer, Voicemail, Ringing, Dead call.

Default mappings, only where none exists: `SALE` → Appointment set, `CALLBK` → Callback,
`NI` → Not interested, `N` → No answer, `A` → Voicemail, `DAIR` → Dead call. Every other
status stays unmapped until the owner answers (the scope lists this question for day 4).

**Changed on 1 Dec (as built, `packages/db/src/seed-rules.ts`):** keys `appointment_set`,
`callback`, `potential`, `email_or_number_collected`, `not_interested`, `no_answer`,
`voicemail`, `ringing`, `dead_call` (non-contacts: the last four). A default mapping is added
only when the status exists, the category key exists and the status has no `"*"` mapping.

## CSV export

- Every list and metrics route accepts `format=csv` and then also needs `reports.export`.
- CSV = the full result for the filters (no paging), max 50,000 rows (more → 400 asking for a
  smaller range). Same masking as JSON. File name like `agents-2026-11-20_2026-11-26.csv`.
- Stream it; first line = headers; times in Eastern with a second column in Pakistan time.
- PDF is made in the dashboard (Task 06).

**Changed on 1 Dec (as built, `apps/api/src/lib/csv.ts`):** `format=csv` works on `/api/calls`,
`/api/agents/daily`, `/api/sync/runs`, every `/api/metrics` route and `/api/callbacks`
(`format` other than json or csv -> 400). The file starts with a UTF-8 byte order mark (Excel),
uses CRLF line ends, and a text cell starting with = + - @ gets a leading ' (no spreadsheet
formulas from data). It is written in chunks with backpressure; the rows are built in memory
first (at most 50,000).

## Tests

- Hour values from cumulative rows, including a missed hour.
- Week buckets start Monday (Eastern); month buckets; a range over a DST change.
- Snapshot durations with the 2-minute cap.
- Contacts and conversion from categories.
- Alerts against the settings limits.
- Lead history: masked without `calls.view_pii`.
- CSV: needs `reports.export`, masked, headers, 50,000-row limit.
- dispoCheck thresholds.
- Team scope and own scope on every new route.

## Done when

- `npm run typecheck` and `npm test` pass.
- With `npm run dev` and an admin token, each route above returns real data for today, and
  `format=csv` downloads a file.
- `/api/sync/health` shows `dispoCheck` for today with small or no differences.
