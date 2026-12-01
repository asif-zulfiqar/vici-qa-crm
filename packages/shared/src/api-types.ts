// Response bodies of the api routes. TYPES ONLY, no runtime code: the api builds its responses
// with these types and the web app reads them, so every field name has one source of truth.
// Change a field here and both sides stop compiling until they agree.
//
// - Timestamps are ISO strings in UTC ("2026-11-25T15:00:00.000Z"). Show them in US Eastern
//   with Pakistan time beside.
// - Days are US Eastern calendar days "YYYY-MM-DD".
// - Durations are whole seconds.
// - Phone and lead id come masked when the user lacks `calls.view_pii` (never unmask them).
import type { SettingKey, SettingValues } from "./settings";
import type { SyncJobName } from "./sync-jobs";

// ---------------------------------------------------------------------------
// Common
// ---------------------------------------------------------------------------

export type ApiErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "too_many_requests"
  | "internal"
  /** The recording server (or Supabase Auth) did not answer as expected. */
  | "bad_gateway"
  /** A feature that is not set up on this server (e.g. creating users without SUPABASE_SECRET_KEY). */
  | "service_unavailable";

/** Every error response. `issues` only on 400 (where and what, never the value). */
export type ApiError = {
  error: {
    code: ApiErrorCode;
    message: string;
    issues?: { path: string; message: string }[];
    /** Only on 500: give it to the developer to find the log line. */
    requestId?: string;
  };
};

/** A page of a list. `page` starts at 1. */
export type Paged<T> = { items: T[]; page: number; pageSize: number; total: number };

/** GET /api/health (no login). */
export type HealthResponse = { ok: true; app: string; time: string };

// ---------------------------------------------------------------------------
// Me
// ---------------------------------------------------------------------------

/** GET /api/me. A user with no permissions (role `pending`) waits for an admin. */
export type MeResponse = {
  id: string;
  email: string;
  fullName: string | null;
  role: { key: string; name: string };
  vicidialUser: string | null;
  team: string | null;
  active: boolean;
  /**
   * true: the user logged in with a temporary password from an admin. Show only the "choose a
   * new password" page; after supabase.auth.updateUser succeeds, call POST /api/me/password-changed.
   */
  mustChangePassword: boolean;
  /** Sorted permission keys, e.g. "calls.view". For hiding menus; the api checks every route. */
  permissions: string[];
};

/** POST /api/me/password-changed (any logged-in user, no body): clears mustChangePassword. Answers MeResponse. */
export type PasswordChangedResponse = MeResponse;

// ---------------------------------------------------------------------------
// Live floor (R5, R6)
// ---------------------------------------------------------------------------

/** Team tiles. `other` is DISPO, DEAD and anything else, so the parts add up to `loggedIn`. */
export type FloorSummary = { loggedIn: number; inCall: number; waiting: number; paused: number; other: number };

export type LiveFloorAgent = {
  vicidialUser: string;
  fullName: string | null;
  /** VICIdial user group (team). */
  userGroup: string | null;
  campaignId: string | null;
  /** READY, INCALL, PAUSED, QUEUE, CLOSER, DISPO, DEAD, ... */
  status: string;
  /** Why the agent is paused (BREAK, LUNCH, LOGIN = paused since login). */
  pauseCode: string | null;
  callsToday: number | null;
  /** Seconds in this status (and pause code) at `asOf`. Count up from there between refreshes. */
  secondsInStatus: number;
  /**
   * false: the status may have started earlier than `secondsInStatus` says (the readings start
   * after a gap, or the look-back ends), so show it as at least that long ("38:01+").
   */
  statusStartKnown: boolean;
};

/** GET /api/live-floor?team= */
export type LiveFloorResponse = {
  /** Time of the newest data. null: no live floor data at all. */
  asOf: string | null;
  /** True when `asOf` is older than 2 minutes: show a warning, not old data as if live. */
  stale: boolean;
  agents: LiveFloorAgent[];
  summary: FloorSummary;
};

// ---------------------------------------------------------------------------
// Agents (R1, R4)
// ---------------------------------------------------------------------------

export type AgentListItem = {
  vicidialUser: string;
  fullName: string | null;
  userGroup: string | null;
  active: boolean;
  lastSeenAt: string;
};

/** GET /api/agents?team= */
export type AgentsResponse = { items: AgentListItem[] };

/** Logged in = pause + wait + talk + dispo + dead. */
export type AgentTimes = {
  calls: number;
  loggedInSec: number;
  talkSec: number;
  pauseSec: number;
  waitSec: number;
  dispoSec: number;
  deadSec: number;
};

export type AgentDay = AgentTimes & { vicidialUser: string; fullName: string | null; statDate: string };

export type AgentTotal = AgentTimes & { vicidialUser: string; fullName: string | null; days: number };

/** GET /api/agents/daily?from=&to=&agent=&team= */
export type AgentsDailyResponse = {
  from: string;
  to: string;
  /** One row per agent per day, by day then agent. */
  days: AgentDay[];
  /** One row per agent over the whole range. */
  totals: AgentTotal[];
};

// ---------------------------------------------------------------------------
// Calls (R7, R8)
// ---------------------------------------------------------------------------

/** A business outcome category (R16), from the status mapping. */
export type OutcomeRef = { key: string; name: string; color: string | null; isSuccess: boolean };

export type CallItem = {
  /** The call's id in every route (/api/calls/:recordingId). */
  recordingId: string;
  startedAt: string;
  vicidialUser: string;
  campaignId: string | null;
  listId: string | null;
  /** Full number, or "•••-•••-2100" without calls.view_pii. */
  phone: string | null;
  /** null when masked (then leadMasked is true) or unknown. */
  leadId: string | null;
  leadMasked: boolean;
  /** Recording length. */
  durationSec: number | null;
  /** Call length from VICIdial's call log. */
  callLengthSec: number | null;
  /** Raw VICIdial status (NI, SALE, ...); null while the sync has not found it yet. */
  status: string | null;
  statusName: string | null;
  /** null: no mapping for this status. */
  outcome: OutcomeRef | null;
  /** AGENT or CALLER (who hung up). */
  hangupReason: string | null;
};

/**
 * GET /api/calls?from=&to=&agent=&team=&campaign=&status=&outcome=&minLengthSec=&hasStatus=yes|no&page=&pageSize=
 * Newest first.
 */
export type CallsResponse = Paged<CallItem>;

/** GET /api/calls/:recordingId. `otherCalls`: same phone, newest first, at most 50. */
export type CallDetailResponse = { call: CallItem; otherCalls: CallItem[] };

/**
 * POST /api/calls/:recordingId/audio-link (needs `calls.listen`).
 * Put `url` ("/api/audio/<token>") in `<audio src>`. It works for 5 minutes and only for this
 * user. Ask for a new link after `expiresAt`, or when playback fails with 403.
 */
export type AudioLinkResponse = { url: string; expiresAt: string };

// ---------------------------------------------------------------------------
// Sync health (R23)
// ---------------------------------------------------------------------------

export type SyncRunStatus = "running" | "success" | "failed";

export type SyncRun = {
  id: number;
  job: string;
  startedAt: string;
  finishedAt: string | null;
  status: SyncRunStatus;
  rowsWritten: number;
  error: string | null;
  /** Expected gaps the next run fixes; the run is still a success. */
  notes: string | null;
};

export type SyncJobHealth = {
  job: SyncJobName;
  intervalMs: number;
  lastRun: SyncRun | null;
  lastSuccessAt: string | null;
  /** Last success older than 3 intervals (or never). */
  late: boolean;
};

/** GET /api/sync/health */
export type SyncHealthResponse = {
  asOf: string;
  jobs: SyncJobHealth[];
  /** VICIdial's own disposition counts vs ours: today, then yesterday. */
  dispoCheck: DispoCheckDay[];
  /** Today's periods over 2 minutes without a successful live-floor run. */
  snapshotGaps: SnapshotGap[];
  /** Show a banner on every page: a job is late, the last live-floor run failed, or dispoCheck is not ok. */
  banner: boolean;
  /** Why `banner` is true, in words ("job calls is late"). */
  bannerReasons: string[];
};

/** One status of one day: VICIdial's count (call_dispo_report) vs the calls in our database. */
export type DispoCheckRow = {
  status: string;
  statusName: string | null;
  vicidial: number;
  ours: number;
  /** ours - vicidial */
  difference: number;
  /** false when the difference is over 5% of VICIdial's count and over 3 calls. */
  ok: boolean;
};

export type DispoCheckDay = {
  /** Eastern day "YYYY-MM-DD". */
  day: string;
  /** false: no counts from VICIdial for this day yet (rows is empty, ok is true). */
  available: boolean;
  ok: boolean;
  rows: DispoCheckRow[];
};

export type SnapshotGap = { start: string; end: string; seconds: number };

/** GET /api/sync/runs?job=&status=&page=&pageSize= (newest first) */
export type SyncRunsResponse = Paged<SyncRun>;

// ---------------------------------------------------------------------------
// Admin: users and permissions (R21). Every write answers with the changed object, and a 409
// `conflict` (with a message to show) when it would lock the last admin out.
// ---------------------------------------------------------------------------

/** A per-user change to one feature: granted true = given, false = taken away. */
export type AdminOverride = { permissionKey: string; granted: boolean; createdAt: string; createdBy: string | null };

export type AdminUser = {
  id: string;
  email: string;
  fullName: string | null;
  role: { key: string; name: string };
  vicidialUser: string | null;
  team: string | null;
  active: boolean;
  /** Still on the temporary password from the admin. */
  mustChangePassword: boolean;
  createdAt: string;
  overrides: AdminOverride[];
  /** Effective permissions (role + grants - removals; none when inactive), sorted. */
  permissions: string[];
};

/**
 * GET /api/admin/users (by email).
 * PATCH /api/admin/users/:id and PUT / DELETE /api/admin/users/:id/overrides/:permissionKey
 * answer with the changed user: one AdminUser.
 */
export type AdminUsersResponse = { items: AdminUser[] };

export type AdminRole = {
  key: string;
  name: string;
  description: string | null;
  /** Made by the seed. */
  isSystem: boolean;
  permissions: string[];
  userCount: number;
};

/** POST /api/admin/users (users.manage): body. email is stored in lower case. */
export type AdminCreateUserRequest = {
  email: string;
  roleKey: string;
  fullName?: string | null;
  team?: string | null;
  vicidialUser?: string | null;
};

/**
 * POST /api/admin/users answers 201 with the new user and a temporary password. Show the
 * password ONCE (it is never stored or sent again); the user must change it at first login.
 * 409: the email already has a login. 503 `service_unavailable`: user creation is not set up.
 */
export type AdminCreateUserResponse = { user: AdminUser; temporaryPassword: string };

/** GET /api/admin/roles (by name) */
export type AdminRolesResponse = { items: AdminRole[] };

/** GET /api/admin/permissions (by key) */
export type AdminPermissionsResponse = { items: { key: string; description: string }[] };

// ---------------------------------------------------------------------------
// Admin: outcome categories and status mapping (R16)
// ---------------------------------------------------------------------------

export type AdminOutcomeCategory = {
  id: number;
  /** Never changes after creation. */
  key: string;
  name: string;
  /** "#RRGGBB" */
  color: string | null;
  isSuccess: boolean;
  sortOrder: number;
  /** Categories are deactivated, never deleted. */
  active: boolean;
  mappingCount: number;
};

/**
 * GET /api/admin/outcome-categories (by sortOrder, then name).
 * POST answers 201 with one AdminOutcomeCategory; PATCH answers with one.
 */
export type AdminOutcomeCategoriesResponse = { items: AdminOutcomeCategory[] };

/** status -> category; campaignId "*" = every campaign without its own mapping. */
export type AdminStatusMapping = {
  id: number;
  status: string;
  campaignId: string;
  category: { id: number; key: string; name: string };
};

export type AdminStatus = {
  status: string;
  name: string | null;
  firstSeenAt: string;
  /** Calls in our database with this status. */
  callCount: number;
  mappings: AdminStatusMapping[];
};

/**
 * GET /api/admin/statuses (by status). PATCH /api/admin/statuses/:status answers with one
 * AdminStatus. PUT /api/admin/status-mappings answers with one AdminStatusMapping;
 * DELETE /api/admin/status-mappings/:id answers 204.
 */
export type AdminStatusesResponse = { items: AdminStatus[] };

// ---------------------------------------------------------------------------
// Admin: settings (R22). The keys, types and defaults are in @vici/shared settings.ts.
// ---------------------------------------------------------------------------

export type AdminSetting = {
  [K in SettingKey]: {
    key: K;
    description: string;
    value: SettingValues[K];
    defaultValue: SettingValues[K];
    /** Nothing stored yet (value = defaultValue). */
    isDefault: boolean;
    updatedAt: string | null;
    /** Profile id of the admin who changed it last. */
    updatedBy: string | null;
  };
}[SettingKey];

/** GET /api/admin/settings (every registry key). PUT /api/admin/settings/:key answers with one AdminSetting. */
export type AdminSettingsResponse = { items: AdminSetting[] };

// ---------------------------------------------------------------------------
// Outcome categories for filters (Calls page dropdown)
// ---------------------------------------------------------------------------

/** A category for a filter or a legend. `active: false` = deactivated, but old calls may still have it. */
export type OutcomeCategoryOption = OutcomeRef & { active: boolean };

/** GET /api/outcome-categories (calls.view), by sortOrder, then name. Inactive ones included. */
export type OutcomeCategoriesResponse = { items: OutcomeCategoryOption[] };

// ---------------------------------------------------------------------------
// Task 05: metrics (per hour, day, week, month)
//
// Common query of every /api/metrics route:
//   from, to   Eastern days "YYYY-MM-DD" (to defaults to from), at most 93 days; period=hour: 7
//   period     hour | day | week | month   (default day)
//   agent, team, campaign
// Team scope and agents.view_own apply as on the other routes. With `format=csv` (and
// reports.export) a route answers a CSV file instead of JSON: no JSON type for that.
// ---------------------------------------------------------------------------

export type MetricPeriod = "hour" | "day" | "week" | "month";

/**
 * One time bucket, US Eastern.
 * `bucket` is its label: "2026-11-25 14:00" (hour 14:00-15:00), "2026-11-25" (day),
 * "2026-11-23" (the week's Monday), "2026-11" (month).
 * `start` is the bucket's first moment as an ISO string in UTC (for charts and sorting).
 */
export type Bucket = { bucket: string; start: string };

/** Every metrics response starts with the range it answers for. */
export type MetricsRange = { from: string; to: string; period: MetricPeriod };

/** One agent in a row. */
export type AgentRef = { vicidialUser: string; fullName: string | null };

/** Shares are fractions 0..1 of the logged-in time; null when there is no logged-in time. */
export type AgentMetricValues = AgentTimes & {
  /** Distinct phone numbers called. */
  numbersDialed: number;
  /** talkSec / calls; null when there are no calls. */
  talkPerCallSec: number | null;
  talkShare: number | null;
  pauseShare: number | null;
  waitShare: number | null;
};

export type AgentMetricRow = AgentRef & Bucket & AgentMetricValues;

/** All agents together in one bucket. `agents`: how many had logged-in time. */
export type AgentMetricTotal = Bucket & AgentMetricValues & { agents: number };

/** GET /api/metrics/agents (agents.view / agents.view_own) */
export type MetricsAgentsResponse = MetricsRange & {
  /** One row per agent per bucket (by bucket, then agent). */
  rows: AgentMetricRow[];
  /** One row per bucket. */
  totals: AgentMetricTotal[];
  /** Per bucket: totals divided by `agents` (the average agent). */
  teamAverage: AgentMetricTotal[];
};

export type TalkScatterPoint = AgentRef & {
  calls: number;
  talkSec: number;
  loggedInSec: number;
  /** null when there are no calls. */
  talkPerCallSec: number | null;
  /** Talk seconds per logged-in hour; null when there is no logged-in time. */
  talkPerLoggedInHourSec: number | null;
};

/** GET /api/metrics/talk-scatter (agents.view): one point per agent over the whole range. */
export type MetricsTalkScatterResponse = { from: string; to: string; points: TalkScatterPoint[] };

/** Seconds of one pause code. `code: null` = paused without a code. */
export type PauseCodeSeconds = { code: string | null; seconds: number };

export type PauseMetricRow = AgentRef & Bucket & { totalSec: number; byCode: PauseCodeSeconds[] };

/**
 * GET /api/metrics/pauses (agents.view / agents.view_own), from live-floor snapshots (each
 * snapshot counts until the next one, at most 2 minutes). `byCode` is sorted by seconds.
 */
export type MetricsPausesResponse = MetricsRange & {
  /** Every code in the answer, sorted (null last). */
  codes: (string | null)[];
  rows: PauseMetricRow[];
  totals: (Bucket & { totalSec: number; byCode: PauseCodeSeconds[] })[];
};

export type StatusCount = { status: string | null; statusName: string | null; calls: number };
/** `outcome: null` = calls whose status has no mapping. */
export type OutcomeCount = { outcome: OutcomeRef | null; calls: number };

export type DispositionValues = {
  calls: number;
  byStatus: StatusCount[];
  byOutcome: OutcomeCount[];
  /** Time in DISPO, from snapshots. */
  dispoSec: number;
};

/** GET /api/metrics/dispositions (calls.view) */
export type MetricsDispositionsResponse = MetricsRange & {
  rows: (AgentRef & Bucket & DispositionValues)[];
  totals: (Bucket & DispositionValues)[];
};

export type TimesheetDay = AgentRef & {
  day: string;
  /** First and last live-floor reading of the day (about 30 s accurate); null without readings. */
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  loggedInSec: number;
};

/** GET /api/metrics/timesheet?from=&to=&agent=&team= (agents.view / hr.view). No `period`: always per day. */
export type MetricsTimesheetResponse = {
  from: string;
  to: string;
  /** By day, then agent. */
  rows: TimesheetDay[];
  totals: (AgentRef & { days: number; loggedInSec: number })[];
  grandTotal: { agents: number; days: number; loggedInSec: number };
};

/** GET /api/metrics/logged-in?period=day|month (agents.view): distinct agents logged in. */
export type MetricsLoggedInResponse = {
  from: string;
  to: string;
  period: "day" | "month";
  buckets: (Bucket & { agents: number; vicidialUsers: string[] })[];
};

/**
 * successes = calls whose outcome category is marked success (appointments).
 * contacts = calls whose category is not one of no_answer, voicemail, ringing, dead_call; a
 * call without a category is not a contact. conversion = successes / contacts (null at 0).
 */
export type ResultValues = { calls: number; successes: number; contacts: number; conversion: number | null };

/** GET /api/metrics/results (transfers.view) */
export type MetricsResultsResponse = MetricsRange & {
  rows: (AgentRef & Bucket & ResultValues)[];
  totals: (Bucket & ResultValues)[];
};

// ---------------------------------------------------------------------------
// Task 05: one agent
// ---------------------------------------------------------------------------

/** A stretch of time in one status (and pause code), from live-floor snapshots. */
export type StatusBand = {
  status: string;
  pauseCode: string | null;
  campaignId: string | null;
  start: string;
  end: string;
  seconds: number;
};

export type TimelineCall = {
  recordingId: string;
  startedAt: string;
  durationSec: number | null;
  status: string | null;
  statusName: string | null;
  outcome: OutcomeRef | null;
};

/** GET /api/agents/:user/timeline?day= (agents.view / agents.view_own) */
export type AgentTimelineResponse = AgentRef & {
  day: string;
  bands: StatusBand[];
  calls: TimelineCall[];
};

/** GET /api/live-floor/agents/:user (live_floor.view) */
export type LiveAgentResponse = AgentRef & {
  /** Same rules as LiveFloorResponse. */
  asOf: string | null;
  stale: boolean;
  /** null: not logged in now. */
  agent: LiveFloorAgent | null;
  /** Today's bands so far. */
  bands: StatusBand[];
  /** Today's totals from the agent-stats sync (every 5 minutes); null before the first run. */
  today: AgentTimes | null;
};

// ---------------------------------------------------------------------------
// Task 05: lead history, alerts, callbacks
// ---------------------------------------------------------------------------

/**
 * The lead (lead_all_info). Without calls.view_pii: phone shows its last 4 digits, names,
 * address and email are null, leadId is null, and `piiMasked` is true. City and state stay.
 */
export type LeadInfo = {
  leadId: string | null;
  piiMasked: boolean;
  listId: string | null;
  status: string | null;
  statusName: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  email: string | null;
  vendorLeadCode: string | null;
  sourceId: string | null;
  calledCount: number | null;
  lastLocalCallTime: string | null;
  entryDate: string | null;
};

/** One call to the lead's phone, from VICIdial's call log (phone_number_log). */
export type LeadCall = {
  callDate: string;
  vicidialUser: string;
  status: string | null;
  statusName: string | null;
  outcome: OutcomeRef | null;
  lengthSec: number | null;
  hangupReason: string | null;
  listId: string | null;
  /** Our recording of this call, when we have it (for the player). */
  recordingId: string | null;
};

export type LeadCallback = {
  callbackAt: string;
  vicidialUser: string | null;
  status: string | null;
  /** null when masked. */
  comments: string | null;
};

/**
 * GET /api/leads/:leadId and GET /api/calls/:recordingId/lead (calls.view).
 * The second one is for users without calls.view_pii, who never see a lead id.
 * Only calls by agents in the user's team scope are listed.
 */
export type LeadResponse = {
  /** null: not in our database yet (the worker fetches it with the next calls run). */
  lead: LeadInfo | null;
  timesDialed: number;
  /** Newest first. */
  calls: LeadCall[];
  firstStatus: string | null;
  latestStatus: string | null;
  totalTalkSec: number;
  latestCallTalkSec: number | null;
  /** The newest callback; null when there is none. */
  callback: LeadCallback | null;
};

export type LiveAlertKind = "pause" | "wait" | "dispo";

export type LiveAlert = AgentRef & {
  userGroup: string | null;
  kind: LiveAlertKind;
  status: string;
  pauseCode: string | null;
  secondsInStatus: number;
  /** As in LiveFloorAgent: false = at least `secondsInStatus` ("38:01+"). */
  statusStartKnown: boolean;
  limitSec: number;
};

/** GET /api/alerts/live?team= (live_floor.view). Limits (seconds) from the alerts.* settings. */
export type LiveAlertsResponse = {
  asOf: string | null;
  stale: boolean;
  /** Longest over the limit first. */
  alerts: LiveAlert[];
  limits: Record<LiveAlertKind, number>;
};

export type CallbackState = "due_today" | "upcoming" | "missed";

export type CallbackItem = {
  /** null when masked (leadMasked true). */
  leadId: string | null;
  leadMasked: boolean;
  /** Last 4 digits only without calls.view_pii. */
  phone: string | null;
  callbackAt: string;
  vicidialUser: string | null;
  fullName: string | null;
  status: string | null;
  /** null when masked. */
  comments: string | null;
  state: CallbackState;
};

/**
 * GET /api/callbacks?agent=&team= (callbacks.view). Due today and missed are by Eastern day;
 * missed = the time has passed and the lead is still CALLBK.
 */
export type CallbacksResponse = {
  asOf: string;
  dueToday: CallbackItem[];
  upcoming: CallbackItem[];
  missed: CallbackItem[];
  /** vicidialUser "" = callbacks for anyone (no agent). */
  perAgent: (AgentRef & { dueToday: number; upcoming: number; missed: number })[];
};
