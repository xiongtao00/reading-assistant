CREATE TABLE IF NOT EXISTS "reading_sync_operation" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "document_id" text NOT NULL REFERENCES "reading_document"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "reading_sync_operation_document_idx" ON "reading_sync_operation" ("owner_id", "document_id");
ALTER TABLE "reading_sync_operation" ADD COLUMN IF NOT EXISTS "deleted_ids" jsonb NOT NULL DEFAULT '[]'::jsonb;
