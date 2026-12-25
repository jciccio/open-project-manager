-- AlterTable
ALTER TABLE "Project" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "statusNote" TEXT;

-- Backfill existing archived projects
UPDATE "Project" SET "status" = 'ARCHIVED' WHERE "isArchived" = true;
