CREATE TABLE IF NOT EXISTS `rule_sets` (
  `id` text PRIMARY KEY NOT NULL,
  `slug` text NOT NULL UNIQUE,
  `name` text NOT NULL,
  `category` text DEFAULT 'custom' NOT NULL,
  `description` text DEFAULT '' NOT NULL,
  `rule_count` integer DEFAULT 0 NOT NULL,
  `content_hash` text DEFAULT '' NOT NULL,
  `last_synced_at` text,
  `last_sync_status` text DEFAULT 'pending' NOT NULL,
  `last_sync_error` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `rule_sources` (
  `id` text PRIMARY KEY NOT NULL,
  `rule_set_id` text NOT NULL,
  `name` text NOT NULL,
  `parser_type` text NOT NULL,
  `url` text,
  `inline_content` text DEFAULT '' NOT NULL,
  `group_name` text DEFAULT 'Core' NOT NULL,
  `enabled` integer DEFAULT 1 NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`rule_set_id`) REFERENCES `rule_sets`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX IF NOT EXISTS `idx_rule_sources_rule_set_id` ON `rule_sources` (`rule_set_id`);

CREATE TABLE IF NOT EXISTS `rule_patches` (
  `id` text PRIMARY KEY NOT NULL,
  `rule_set_id` text NOT NULL,
  `action` text NOT NULL,
  `rule_type` text NOT NULL,
  `value` text NOT NULL,
  `no_resolve` integer DEFAULT 0 NOT NULL,
  `comment` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  FOREIGN KEY (`rule_set_id`) REFERENCES `rule_sets`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX IF NOT EXISTS `idx_rule_patches_rule_set_id` ON `rule_patches` (`rule_set_id`);

CREATE TABLE IF NOT EXISTS `proxy_sources` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `kind` text NOT NULL,
  `encrypted_payload` text NOT NULL,
  `provider_interval` integer DEFAULT 3600 NOT NULL,
  `health_check_url` text DEFAULT 'https://www.gstatic.com/generate_204' NOT NULL,
  `prefix` text DEFAULT '' NOT NULL,
  `dialer_proxy` text DEFAULT '' NOT NULL,
  `enabled` integer DEFAULT 1 NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `profiles` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `description` text DEFAULT '' NOT NULL,
  `token` text NOT NULL UNIQUE,
  `target_client` text NOT NULL,
  `final_policy` text DEFAULT 'PROXY' NOT NULL,
  `proxy_source_ids_json` text DEFAULT '[]' NOT NULL,
  `proxy_groups_json` text DEFAULT '[]' NOT NULL,
  `routing_rules_json` text DEFAULT '[]' NOT NULL,
  `client_preset_json` text DEFAULT '{}' NOT NULL,
  `enabled` integer DEFAULT 1 NOT NULL,
  `fetch_count` integer DEFAULT 0 NOT NULL,
  `last_fetched_at` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `sync_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `rule_set_id` text,
  `trigger` text NOT NULL,
  `status` text NOT NULL,
  `rule_count` integer DEFAULT 0 NOT NULL,
  `duration_ms` integer DEFAULT 0 NOT NULL,
  `message` text DEFAULT '' NOT NULL,
  `created_at` text NOT NULL,
  FOREIGN KEY (`rule_set_id`) REFERENCES `rule_sets`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX IF NOT EXISTS `idx_sync_logs_created_at` ON `sync_logs` (`created_at`);
