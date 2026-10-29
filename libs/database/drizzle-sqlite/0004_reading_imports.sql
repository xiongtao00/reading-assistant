CREATE TABLE IF NOT EXISTS `reading_import_snapshot` (
	`document_id` text PRIMARY KEY NOT NULL,
	`snapshot_id` text NOT NULL,
	`parser_id` text NOT NULL,
	`parser_version` text NOT NULL,
	`model_version` integer NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `reading_document`(`id`) ON UPDATE no action ON DELETE cascade
);
