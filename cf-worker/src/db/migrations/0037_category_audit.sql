-- Category maintenance audit. Additive: no financial rows are changed by this table.
CREATE TABLE category_audit (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  action TEXT NOT NULL,
  source_id TEXT,
  target_id TEXT,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  payload TEXT
);
--> statement-breakpoint
CREATE INDEX category_audit_group_created_idx ON category_audit (group_id, created_at);
--> statement-breakpoint
CREATE INDEX category_audit_group_source_idx ON category_audit (group_id, source_id);
