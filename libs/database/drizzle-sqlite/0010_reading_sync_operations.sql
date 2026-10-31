CREATE TABLE IF NOT EXISTS "reading_sync_operation" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "document_id" text NOT NULL REFERENCES "reading_document"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "created_at" integer NOT NULL
);
CREATE INDEX IF NOT EXISTS "reading_sync_operation_document_idx" ON "reading_sync_operation" ("owner_id", "document_id");
ALTER TABLE "reading_sync_operation" ADD COLUMN "deleted_ids" text NOT NULL DEFAULT '[]';
