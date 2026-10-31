ALTER TABLE "reading_document" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;
ALTER TABLE "reading_document" ADD COLUMN IF NOT EXISTS "purge_at" timestamp with time zone;
