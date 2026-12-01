-- Forced password change for users an admin creates (POST /api/admin/users).
-- The SQL below the header is what `prisma migrate diff` generates. Existing users get false.
-- No new table, so Row Level Security from the init migration still covers it.

-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "must_change_password" BOOLEAN NOT NULL DEFAULT false;
