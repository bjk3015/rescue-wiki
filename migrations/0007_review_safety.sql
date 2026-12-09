ALTER TABLE insight_posts ADD COLUMN footnotes TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(footnotes));

CREATE TABLE insight_revisions (
  post_id TEXT NOT NULL REFERENCES insight_posts(id),
  version INTEGER NOT NULL,
  category_id TEXT NOT NULL REFERENCES insight_categories(id),
  title TEXT NOT NULL,
  document TEXT NOT NULL CHECK (json_valid(document)),
  plain_text TEXT NOT NULL,
  pinned INTEGER NOT NULL CHECK (pinned IN (0,1)),
  footnotes TEXT NOT NULL CHECK (json_valid(footnotes)),
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id,version)
) STRICT;

CREATE TABLE insight_publications (
  post_id TEXT PRIMARY KEY REFERENCES insight_posts(id),
  version INTEGER NOT NULL,
  FOREIGN KEY (post_id,version) REFERENCES insight_revisions(post_id,version)
) STRICT;

INSERT INTO insight_revisions
  SELECT id,version,category_id,title,document,plain_text,pinned,footnotes,coalesce(published_at,updated_at)
  FROM insight_posts WHERE state='published';
INSERT INTO insight_publications SELECT post_id,version FROM insight_revisions;

CREATE TABLE insight_view_windows (
  post_id TEXT NOT NULL REFERENCES insight_posts(id),
  visitor_digest TEXT NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (post_id,visitor_digest)
) STRICT;
CREATE INDEX insight_view_windows_age ON insight_view_windows(viewed_at);
CREATE TRIGGER insight_view_count AFTER INSERT ON insight_view_windows
BEGIN
  UPDATE insight_posts SET views=views+1 WHERE id=NEW.post_id;
END;

CREATE TABLE asset_removals (
  asset_id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL UNIQUE,
  backup_key TEXT UNIQUE,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  removed_at TEXT
) STRICT;

CREATE VIEW equipment_asset_references AS
SELECT cover_asset_id AS asset_id FROM equipment_revisions WHERE cover_asset_id IS NOT NULL
UNION ALL SELECT uploaded_asset_id FROM content_items WHERE uploaded_asset_id IS NOT NULL
UNION ALL SELECT generated_asset_id FROM content_items WHERE generated_asset_id IS NOT NULL
UNION ALL SELECT asset_id FROM content_images;

CREATE VIEW revision_asset_references AS
SELECT asset_id FROM reference_versions
UNION ALL SELECT f.asset_id FROM pdf_generated_files f JOIN pdf_generation_jobs j ON j.id=f.job_id
  WHERE j.state='ready' OR (j.state='running' AND j.expires_at>=unixepoch()*1000)
UNION ALL SELECT n.value FROM insight_posts p, json_tree(p.document) n WHERE n.key='assetId'
UNION ALL SELECT n.value FROM insight_revisions v, json_tree(v.document) n WHERE n.key='assetId';

CREATE VIEW asset_references AS
SELECT asset_id FROM equipment_asset_references
UNION ALL SELECT asset_id FROM revision_asset_references;

-- Validate in the transaction that changes a draft. A concurrent cleanup cannot leave a dangling image.
CREATE TRIGGER insight_draft_images BEFORE UPDATE OF document ON insight_posts
WHEN EXISTS (
  SELECT 1 FROM json_tree(NEW.document) n WHERE n.key='assetId' AND NOT EXISTS (
    SELECT 1 FROM insight_assets i JOIN assets a ON a.id=i.asset_id
    WHERE i.post_id=NEW.id AND i.asset_id=n.value AND a.access_state='private'
  )
)
BEGIN
  SELECT RAISE(ABORT,'invalid insight image');
END;
