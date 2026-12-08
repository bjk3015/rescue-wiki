ALTER TABLE content_items ADD COLUMN editor_key TEXT;
CREATE UNIQUE INDEX content_editor_key ON content_items(revision_id, editor_key) WHERE editor_key IS NOT NULL;

CREATE TABLE equipment_assets (
  asset_id TEXT PRIMARY KEY REFERENCES assets(id),
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  verified_at TEXT,
  cleanup_candidate_at TEXT
) STRICT;
CREATE INDEX equipment_assets_owner ON equipment_assets(equipment_id);
