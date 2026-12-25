-- AlterTable
ALTER TABLE "Project" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "Project" ADD COLUMN "statusNote" TEXT;

-- Backfill existing archived projects
UPDATE "Project" SET "status" = 'ARCHIVED' WHERE "isArchived" = 1;
