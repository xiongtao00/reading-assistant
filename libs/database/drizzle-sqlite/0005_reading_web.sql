CREATE TABLE IF NOT EXISTS `reading_web_image` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`path` text NOT NULL,
	`media_type` text NOT NULL,
	`data` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `reading_document`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reading_web_page` (
	`document_id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`fetched_at` text NOT NULL,
	`checked_at` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `reading_document`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reading_web_page_url_idx` ON `reading_web_page` (`url`);