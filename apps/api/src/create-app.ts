// Builds the Express app from its dependencies. No listen() here: tests call createApp with
// fakes, index.ts with the real token check and database.
//
// Order of every request:
//   helmet -> request log (request id) -> rate limit (/api) -> JSON body (100 kb)
//   -> /api/health (public)
//   -> /api/audio/:token (no login: the signed token is the permission, see routes/audio.ts)
//   -> requireAuth (401) -> loadAccess -> route permission (403) -> handler
//   -> error handler (one JSON shape)
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { Logger } from "pino";
import { APP_NAME, type HealthResponse } from "@vici/shared";
import type { TokenVerifier } from "./auth/token";
import { errorBody, errorHandler, HttpError, notFoundHandler } from "./http/errors";
import { requestLogger } from "./http/request-log";
import { createProtectedRoutes, type RouteInfo } from "./http/route";
import { loadAccess } from "./middleware/load-access";
import { requireAuth } from "./middleware/require-auth";
import { adminOutcomeRoutes } from "./routes/admin-outcomes";
import { adminSettingRoutes } from "./routes/admin-settings";
import { adminUserRoutes } from "./routes/admin-users";
import { agentDetailRoutes } from "./routes/agent-detail";
import { agentRoutes } from "./routes/agents";
import { alertRoutes } from "./routes/alerts";
import { audioLinkRoutes, audioStreamHandler, type AudioDeps } from "./routes/audio";
import { callbackRoutes } from "./routes/callbacks";
import { callRoutes } from "./routes/calls";
import { leadRoutes } from "./routes/leads";
import { liveFloorRoutes } from "./routes/live-floor";
import { meRoutes } from "./routes/me";
import { metricsRoutes } from "./routes/metrics";
import { outcomeCategoryRoutes } from "./routes/outcome-categories";
import { syncRoutes } from "./routes/sync";
import type { AccessService } from "./services/access";
import type { AdminStore } from "./services/admin-store";
import type { AuthAdmin } from "./services/auth-admin";
import type { ReadStore } from "./services/read-store";

export type AppDeps = {
  verifyToken: TokenVerifier;
  access: AccessService;
  /** Database reads of the data routes. */
  store: ReadStore;
  /** Recording links and the recording server. */
  audio: AudioDeps;
  /** Database reads and writes of the admin routes. */
  admin: AdminStore;
  /** Supabase Auth admin (creating logins); null when SUPABASE_SECRET_KEY is not set. */
  authAdmin?: AuthAdmin | null;
  logger: Logger;
  /** The clock (tests pass a fixed time). */
  now?: () => Date;
  /** Requests per minute per IP on /api. */
  rateLimitPerMinute?: number;
  /** Proxies in front of the api to trust for the visitor's IP (env TRUST_PROXY); 0 = none. */
  trustProxy?: number;
};

export function createApp(deps: AppDeps): { app: express.Express; routes: RouteInfo[] } {
  const app = express();
  app.disable("x-powered-by");
  // Behind Vercel the connection comes from its proxy; with 1 trusted hop req.ip is the visitor's
  // IP from X-Forwarded-For, so the rate limit counts each visitor, not the proxy.
  if (deps.trustProxy) app.set("trust proxy", deps.trustProxy);

  app.use(helmet());
  app.use(requestLogger(deps.logger));
  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: deps.rateLimitPerMinute ?? 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json(errorBody(new HttpError(429, "too_many_requests", "too many requests, try again in a minute")));
      },
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req, res) => {
    const body: HealthResponse = { ok: true, app: APP_NAME, time: new Date().toISOString() };
    res.json(body);
  });

  const data = { store: deps.store, now: deps.now ?? (() => new Date()) };
  app.get("/api/audio/:token", audioStreamHandler({ ...data, access: deps.access, audio: deps.audio }));

  // Everything else under /api needs a login and names its permission.
  const { router, r, routes } = createProtectedRoutes();
  meRoutes(r, deps.admin);
  liveFloorRoutes(r, data);
  agentRoutes(r, data);
  callRoutes(r, data);
  outcomeCategoryRoutes(r, data);
  agentDetailRoutes(r, data);
  metricsRoutes(r, data);
  leadRoutes(r, data);
  alertRoutes(r, data);
  callbackRoutes(r, data);
  audioLinkRoutes(r, data, deps.audio);
  syncRoutes(r, data);
  adminUserRoutes(r, deps.admin, deps.authAdmin ?? null);
  adminOutcomeRoutes(r, deps.admin);
  adminSettingRoutes(r, deps.admin);

  app.use("/api", requireAuth(deps.verifyToken), loadAccess(deps.access), router);
  app.use("/api", notFoundHandler);
  app.use(errorHandler);

  return { app, routes };
}
