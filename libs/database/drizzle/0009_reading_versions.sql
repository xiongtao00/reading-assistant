CREATE TABLE IF NOT EXISTS "reading_document_version" (
  "id" text PRIMARY KEY NOT NULL,
  "document_id" text NOT NULL REFERENCES "reading_document"("id") ON DELETE CASCADE,
  "fingerprint" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "reading_document_version_document_idx" ON "reading_document_version" ("document_id");
CREATE UNIQUE INDEX IF NOT EXISTS "reading_document_version_content_idx" ON "reading_document_version" ("document_id", "fingerprint");
