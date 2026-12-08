ALTER TABLE correction_requests ADD COLUMN section TEXT NOT NULL DEFAULT 'other'
  CHECK (section IN ('specs','usage','maintenance','precautions','video','related','other'));
ALTER TABLE correction_requests ADD COLUMN handling_note TEXT;
ALTER TABLE pdf_generation_jobs ADD COLUMN service_origin TEXT;

CREATE TABLE correction_rate (
  bucket TEXT PRIMARY KEY,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 5)
) STRICT;

CREATE TABLE backup_runs (
  id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE view_windows (
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  visitor_digest TEXT NOT NULL,
  viewed_at INTEGER NOT NULL,
  view_date TEXT NOT NULL,
  PRIMARY KEY(equipment_id,visitor_digest)
) STRICT;
CREATE INDEX view_window_expiry ON view_windows(viewed_at);

CREATE TRIGGER count_public_view
AFTER INSERT ON view_windows
BEGIN
  INSERT INTO equipment_daily_views(equipment_id,view_date,view_count)
  VALUES (NEW.equipment_id,NEW.view_date,1)
  ON CONFLICT(equipment_id,view_date) DO UPDATE SET view_count=view_count+1;
END;
