ALTER TABLE "reading_document" ADD COLUMN IF NOT EXISTS "sync_mode" text NOT NULL DEFAULT 'local';
