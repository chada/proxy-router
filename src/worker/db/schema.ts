import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const ruleSets = sqliteTable("rule_sets", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull().default("custom"),
  description: text("description").notNull().default(""),
  ruleCount: integer("rule_count").notNull().default(0),
  contentHash: text("content_hash").notNull().default(""),
  lastSyncedAt: text("last_synced_at"),
  lastSyncStatus: text("last_sync_status").notNull().default("pending"),
  lastSyncError: text("last_sync_error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const ruleSources = sqliteTable("rule_sources", {
  id: text("id").primaryKey(),
  ruleSetId: text("rule_set_id")
    .notNull()
    .references(() => ruleSets.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  parserType: text("parser_type").notNull(),
  url: text("url"),
  inlineContent: text("inline_content").notNull().default(""),
  groupName: text("group_name").notNull().default("Core"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const rulePatches = sqliteTable("rule_patches", {
  id: text("id").primaryKey(),
  ruleSetId: text("rule_set_id")
    .notNull()
    .references(() => ruleSets.id, { onDelete: "cascade" }),
  action: text("action").notNull(), // "include" | "exclude"
  ruleType: text("rule_type").notNull(),
  value: text("value").notNull(),
  noResolve: integer("no_resolve", { mode: "boolean" }).notNull().default(false),
  comment: text("comment").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const proxySources = sqliteTable("proxy_sources", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // "subscription" | "static"
  encryptedPayload: text("encrypted_payload").notNull(),
  providerInterval: integer("provider_interval").notNull().default(3600),
  healthCheckUrl: text("health_check_url")
    .notNull()
    .default("https://www.gstatic.com/generate_204"),
  prefix: text("prefix").notNull().default(""),
  dialerProxy: text("dialer_proxy").notNull().default(""),
  excludePattern: text("exclude_pattern").notNull().default(""),
  nodeCount: integer("node_count").notNull().default(0),
  lastSyncedAt: text("last_synced_at"),
  lastSyncStatus: text("last_sync_status").notNull().default("pending"),
  lastSyncError: text("last_sync_error"),
  userinfoHeader: text("userinfo_header"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  token: text("token").notNull().unique(),
  targetClient: text("target_client").notNull(), // "clash" | "openclash" | "shadowrocket"
  finalPolicy: text("final_policy").notNull().default("PROXY"),
  proxySourceIdsJson: text("proxy_source_ids_json").notNull().default("[]"),
  proxyGroupsJson: text("proxy_groups_json").notNull().default("[]"),
  routingRulesJson: text("routing_rules_json").notNull().default("[]"),
  clientPresetJson: text("client_preset_json").notNull().default("{}"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  fetchCount: integer("fetch_count").notNull().default(0),
  lastFetchedAt: text("last_fetched_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const syncLogs = sqliteTable("sync_logs", {
  id: text("id").primaryKey(),
  ruleSetId: text("rule_set_id").references(() => ruleSets.id, { onDelete: "cascade" }),
  trigger: text("trigger").notNull(), // "cron" | "manual" | "seed"
  status: text("status").notNull(), // "ok" | "partial" | "error"
  ruleCount: integer("rule_count").notNull().default(0),
  durationMs: integer("duration_ms").notNull().default(0),
  message: text("message").notNull().default(""),
  createdAt: text("created_at").notNull(),
});
