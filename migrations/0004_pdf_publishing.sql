CREATE TABLE reference_asset_checks (
  asset_id TEXT PRIMARY KEY REFERENCES assets(id),
  reference_id TEXT NOT NULL,
  verified_at TEXT,
  cleanup_candidate_at TEXT
) STRICT;

CREATE TRIGGER used_reference_keep_public
BEFORE DELETE ON reference_publications
WHEN EXISTS (
  SELECT 1 FROM footnotes f JOIN content_items c ON c.id = f.content_id
  JOIN public_equipment e ON e.id = c.revision_id WHERE f.reference_id = OLD.reference_id
)
BEGIN
  SELECT RAISE(ABORT, 'reference is used by published equipment');
END;

CREATE TRIGGER referenced_document_keep_active
BEFORE UPDATE OF deleted_at ON reference_documents
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL AND EXISTS (
  SELECT 1 FROM footnotes f JOIN content_items c ON c.id=f.content_id
  JOIN public_equipment e ON e.id=c.revision_id WHERE f.reference_id=OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'reference is used by published equipment');
END;

CREATE VIEW revision_pdf_references AS
SELECT DISTINCT c.revision_id, f.reference_id, v.id AS version_id
FROM content_items c JOIN footnotes f ON f.content_id = c.id
LEFT JOIN public_reference_versions v ON v.reference_id = f.reference_id;

CREATE TABLE pdf_generation_jobs (
  id TEXT PRIMARY KEY,
  revision_id TEXT NOT NULL REFERENCES equipment_revisions(id),
  edit_version INTEGER NOT NULL,
  publication_id TEXT REFERENCES equipment_revisions(id),
  reference_snapshot TEXT NOT NULL CHECK (json_valid(reference_snapshot)),
  state TEXT NOT NULL CHECK (state IN ('running', 'ready', 'failed')),
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  finished_at INTEGER,
  browser_ms INTEGER NOT NULL DEFAULT 0,
  error TEXT
) STRICT;
CREATE INDEX pdf_jobs_revision ON pdf_generation_jobs(revision_id, edit_version, started_at DESC);
CREATE INDEX pdf_jobs_usage ON pdf_generation_jobs(started_at DESC);

CREATE TABLE pdf_generated_files (
  asset_id TEXT PRIMARY KEY REFERENCES assets(id),
  job_id TEXT NOT NULL REFERENCES pdf_generation_jobs(id),
  content_id TEXT NOT NULL,
  page_count INTEGER NOT NULL CHECK(page_count > 0),
  UNIQUE(job_id, content_id)
) STRICT;
