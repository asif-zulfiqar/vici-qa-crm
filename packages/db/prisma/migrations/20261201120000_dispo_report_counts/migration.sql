-- VICIdial's own disposition counts (call_dispo_report), Task 03c Step B part 4.
-- The SQL below the header is what `prisma migrate diff` generates for the schema change.

-- CreateTable
CREATE TABLE "dispo_report_counts" (
    "stat_date" DATE NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dispo_report_counts_pkey" PRIMARY KEY ("stat_date","campaign_id","status")
);

-- Row Level Security, like every other table (no policies: Supabase's public REST API cannot
-- read it; Prisma connects as the owner).
ALTER TABLE "dispo_report_counts" ENABLE ROW LEVEL SECURITY;
