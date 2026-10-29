CREATE TABLE IF NOT EXISTS "reading_import_snapshot" (
	"document_id" text PRIMARY KEY NOT NULL REFERENCES "reading_document"("id") ON DELETE cascade,
	"snapshot_id" text NOT NULL,
	"parser_id" text NOT NULL,
	"parser_version" text NOT NULL,
	"model_version" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
