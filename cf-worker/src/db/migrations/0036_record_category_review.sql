-- Additive review metadata for category sidecars. Existing rows stay trusted.
ALTER TABLE record_categories ADD COLUMN confidence INTEGER;
--> statement-breakpoint
ALTER TABLE record_categories ADD COLUMN review_state TEXT NOT NULL DEFAULT 'trusted';
--> statement-breakpoint
ALTER TABLE record_categories ADD COLUMN reviewed_at TEXT;
--> statement-breakpoint
CREATE INDEX record_categories_review_idx ON record_categories(group_id, review_state);
