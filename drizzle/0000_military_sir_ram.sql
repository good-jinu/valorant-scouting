CREATE TABLE `artifacts` (
	`dataset` text NOT NULL,
	`name` text NOT NULL,
	`content_type` text NOT NULL,
	`body` blob NOT NULL,
	`import_id` integer NOT NULL,
	PRIMARY KEY(`dataset`, `name`),
	FOREIGN KEY (`import_id`) REFERENCES `imports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dataset` text NOT NULL,
	`schema_version` integer NOT NULL,
	`file_name` text NOT NULL,
	`sha256` text NOT NULL,
	`source` text NOT NULL,
	`produced_at` text NOT NULL,
	`artifact_count` integer NOT NULL,
	`imported_at` text NOT NULL
);
