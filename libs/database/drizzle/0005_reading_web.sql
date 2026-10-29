CREATE TABLE IF NOT EXISTS "reading_web_image" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL CONSTRAINT "reading_web_image_document_id_reading_document_id_fk" REFERENCES "reading_document"("id") ON DELETE cascade,
	"path" text NOT NULL,
	"media_type" text NOT NULL,
	"data" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reading_web_page" (
	"document_id" text PRIMARY KEY NOT NULL CONSTRAINT "reading_web_page_document_id_reading_document_id_fk" REFERENCES "reading_document"("id") ON DELETE cascade,
	"url" text NOT NULL,
	"fetched_at" text NOT NULL,
	"checked_at" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reading_web_page_url_idx" ON "reading_web_page" ("url");
