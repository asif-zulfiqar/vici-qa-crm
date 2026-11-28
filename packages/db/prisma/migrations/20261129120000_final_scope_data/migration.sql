-- Final scope data (Task 03c Step B): lead history, leads and hourly agent totals.
-- The SQL below the header is what `prisma migrate diff` generates for the schema change.
-- dispo_report_counts comes in its own migration once call_dispo_report is verified on our
-- dialer. No data repair: Step A showed the match window is right (see the task file).

-- CreateTable
CREATE TABLE "lead_calls" (
    "phone" TEXT NOT NULL,
    "call_date" TIMESTAMPTZ(3) NOT NULL,
    "vicidial_user" TEXT NOT NULL,
    "call_status" TEXT,
    "length_sec" INTEGER,
    "hangup_reason" TEXT,
    "list_id" TEXT,
    "lead_status" TEXT,
    "raw" JSONB NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lead_calls_pkey" PRIMARY KEY ("phone","call_date","vicidial_user")
);

-- CreateTable
CREATE TABLE "leads" (
    "lead_id" TEXT NOT NULL,
    "list_id" TEXT,
    "status" TEXT,
    "phone" TEXT,
    "vendor_lead_code" TEXT,
    "source_id" TEXT,
    "first_name" TEXT,
    "last_name" TEXT,
    "address1" TEXT,
    "address2" TEXT,
    "city" TEXT,
    "state" TEXT,
    "postal_code" TEXT,
    "email" TEXT,
    "called_count" INTEGER,
    "last_local_call_time" TIMESTAMPTZ(3),
    "entry_date" TIMESTAMPTZ(3),
    "raw" JSONB NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("lead_id")
);

-- CreateTable
CREATE TABLE "agent_hour_stats" (
    "vicidial_user" TEXT NOT NULL,
    "stat_date" DATE NOT NULL,
    "hour" INTEGER NOT NULL,
    "calls" INTEGER NOT NULL,
    "talk_sec" INTEGER NOT NULL,
    "pause_sec" INTEGER NOT NULL,
    "wait_sec" INTEGER NOT NULL,
    "dispo_sec" INTEGER NOT NULL,
    "dead_sec" INTEGER NOT NULL,
    "logged_in_sec" INTEGER NOT NULL,
    "taken_at" TIMESTAMPTZ(3) NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agent_hour_stats_pkey" PRIMARY KEY ("vicidial_user","stat_date","hour")
);

-- CreateIndex
CREATE INDEX "lead_calls_call_date_idx" ON "lead_calls"("call_date");

-- CreateIndex
CREATE INDEX "leads_phone_idx" ON "leads"("phone");

-- CreateIndex
CREATE INDEX "agent_hour_stats_stat_date_idx" ON "agent_hour_stats"("stat_date");

-- Row Level Security on every new table, like in the init migration: no policies, so
-- Supabase's public REST API cannot read them; Prisma connects as the owner.
ALTER TABLE "lead_calls" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent_hour_stats" ENABLE ROW LEVEL SECURITY;
