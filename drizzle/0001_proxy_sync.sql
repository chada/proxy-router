ALTER TABLE `proxy_sources` ADD COLUMN `exclude_pattern` text DEFAULT '' NOT NULL;
ALTER TABLE `proxy_sources` ADD COLUMN `node_count` integer DEFAULT 0 NOT NULL;
ALTER TABLE `proxy_sources` ADD COLUMN `last_synced_at` text;
ALTER TABLE `proxy_sources` ADD COLUMN `last_sync_status` text DEFAULT 'pending' NOT NULL;
ALTER TABLE `proxy_sources` ADD COLUMN `last_sync_error` text;
ALTER TABLE `proxy_sources` ADD COLUMN `userinfo_header` text;
