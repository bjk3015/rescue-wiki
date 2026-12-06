CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER,
  level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 4),
  parent_level INTEGER GENERATED ALWAYS AS (level - 1) STORED,
  code TEXT NOT NULL CHECK (length(code) > 0 AND code NOT GLOB '*[^0-9]*'),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  CHECK ((level = 1 AND parent_id IS NULL) OR (level > 1 AND parent_id IS NOT NULL)),
  UNIQUE (id, level),
  UNIQUE (parent_id, code),
  FOREIGN KEY (parent_id, parent_level) REFERENCES categories (id, level)
) STRICT;

CREATE UNIQUE INDEX categories_root_code ON categories (code) WHERE parent_id IS NULL;

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('cover', 'inline_image', 'uploaded_pdf', 'generated_pdf', 'reference_pdf')),
  object_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  access_state TEXT NOT NULL DEFAULT 'pending' CHECK (access_state IN ('pending', 'private', 'approved', 'revoked')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (kind IN ('cover', 'inline_image') AND media_type IN ('image/jpeg', 'image/png', 'image/webp'))
    OR (kind IN ('uploaded_pdf', 'generated_pdf', 'reference_pdf') AND media_type = 'application/pdf')
  ),
  UNIQUE (id, kind)
) STRICT;

CREATE TABLE equipment (
  id TEXT PRIMARY KEY,
  public_slug TEXT NOT NULL UNIQUE CHECK (length(public_slug) > 0 AND public_slug NOT GLOB '*[^a-z0-9-]*'),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TEXT
) STRICT;

CREATE TRIGGER equipment_identity_immutable
BEFORE UPDATE OF id, public_slug ON equipment
WHEN NEW.id <> OLD.id OR NEW.public_slug <> OLD.public_slug
BEGIN
  SELECT RAISE(ABORT, 'equipment identity is immutable');
END;

CREATE TABLE equipment_revisions (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES equipment (id),
  revision_no INTEGER NOT NULL CHECK (revision_no > 0),
  category_id INTEGER NOT NULL REFERENCES categories (id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  manufacturer TEXT,
  model TEXT,
  service_life_years INTEGER CHECK (service_life_years > 0),
  cover_asset_id TEXT,
  cover_kind TEXT GENERATED ALWAYS AS ('cover') STORED,
  editor_id TEXT NOT NULL,
  change_note TEXT,
  based_on_revision_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sealed_at TEXT,
  edit_version INTEGER NOT NULL DEFAULT 0 CHECK (edit_version >= 0),
  UNIQUE (equipment_id, revision_no),
  UNIQUE (equipment_id, id),
  FOREIGN KEY (cover_asset_id, cover_kind) REFERENCES assets (id, kind),
  FOREIGN KEY (equipment_id, based_on_revision_id) REFERENCES equipment_revisions (equipment_id, id)
) STRICT;

CREATE UNIQUE INDEX equipment_one_draft ON equipment_revisions (equipment_id) WHERE sealed_at IS NULL;
CREATE INDEX equipment_revisions_category ON equipment_revisions (category_id);

CREATE TABLE equipment_publications (
  equipment_id TEXT PRIMARY KEY REFERENCES equipment (id),
  revision_id TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (equipment_id, revision_id) REFERENCES equipment_revisions (equipment_id, id)
) STRICT;

CREATE TABLE equipment_aliases (
  revision_id TEXT NOT NULL REFERENCES equipment_revisions (id) ON DELETE CASCADE,
  alias TEXT NOT NULL CHECK (length(trim(alias)) > 0),
  PRIMARY KEY (revision_id, alias)
) STRICT;

CREATE TABLE specification_rows (
  revision_id TEXT NOT NULL REFERENCES equipment_revisions (id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  label TEXT NOT NULL CHECK (length(trim(label)) > 0),
  value TEXT NOT NULL,
  PRIMARY KEY (revision_id, position)
) STRICT;

CREATE TABLE content_items (
  id TEXT PRIMARY KEY,
  revision_id TEXT NOT NULL REFERENCES equipment_revisions (id) ON DELETE CASCADE,
  section TEXT NOT NULL CHECK (section IN ('usage', 'maintenance', 'precautions', 'related', 'combined')),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  title TEXT NOT NULL,
  source TEXT,
  description TEXT,
  production_mode TEXT NOT NULL CHECK (production_mode IN ('upload', 'web')),
  document_json TEXT,
  document_schema_version INTEGER CHECK (document_schema_version > 0),
  uploaded_asset_id TEXT,
  generated_asset_id TEXT,
  upload_kind TEXT GENERATED ALWAYS AS ('uploaded_pdf') STORED,
  generated_kind TEXT GENERATED ALWAYS AS ('generated_pdf') STORED,
  CHECK ((document_json IS NULL) = (document_schema_version IS NULL)),
  CHECK (
    (production_mode = 'upload' AND uploaded_asset_id IS NOT NULL AND document_json IS NULL AND generated_asset_id IS NULL)
    OR (production_mode = 'web' AND uploaded_asset_id IS NULL AND (
      (section = 'combined' AND document_json IS NULL)
      OR (section <> 'combined' AND CASE WHEN json_valid(document_json)
        THEN json_extract(document_json, '$.type') IS 'doc' ELSE 0 END)
    ))
  ),
  CHECK (section <> 'combined' OR (production_mode = 'web' AND position = 0)),
  UNIQUE (revision_id, section, position),
  FOREIGN KEY (uploaded_asset_id, upload_kind) REFERENCES assets (id, kind),
  FOREIGN KEY (generated_asset_id, generated_kind) REFERENCES assets (id, kind)
) STRICT;

CREATE TABLE content_images (
  content_id TEXT NOT NULL REFERENCES content_items (id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL,
  asset_kind TEXT GENERATED ALWAYS AS ('inline_image') STORED,
  PRIMARY KEY (content_id, asset_id),
  FOREIGN KEY (asset_id, asset_kind) REFERENCES assets (id, kind)
) STRICT;

CREATE TABLE video_links (
  revision_id TEXT NOT NULL REFERENCES equipment_revisions (id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  title TEXT NOT NULL,
  source TEXT,
  description TEXT,
  url TEXT NOT NULL CHECK (url LIKE 'https://%'),
  PRIMARY KEY (revision_id, position)
) STRICT;

CREATE TABLE reference_documents (
  id TEXT PRIMARY KEY,
  deleted_at TEXT
) STRICT;

CREATE TABLE reference_versions (
  id TEXT PRIMARY KEY,
  reference_id TEXT NOT NULL REFERENCES reference_documents (id),
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  title TEXT NOT NULL,
  source TEXT,
  description TEXT,
  asset_id TEXT NOT NULL,
  asset_kind TEXT GENERATED ALWAYS AS ('reference_pdf') STORED,
  editor_id TEXT NOT NULL,
  change_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (reference_id, version_no),
  UNIQUE (reference_id, id),
  FOREIGN KEY (asset_id, asset_kind) REFERENCES assets (id, kind)
) STRICT;

CREATE TABLE reference_publications (
  reference_id TEXT PRIMARY KEY REFERENCES reference_documents (id),
  version_id TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (reference_id, version_id) REFERENCES reference_versions (reference_id, id)
) STRICT;

CREATE TABLE footnotes (
  content_id TEXT NOT NULL REFERENCES content_items (id) ON DELETE CASCADE,
  anchor_id TEXT NOT NULL,
  reference_id TEXT NOT NULL REFERENCES reference_documents (id),
  PRIMARY KEY (content_id, anchor_id)
) STRICT;

CREATE INDEX footnotes_reference ON footnotes (reference_id);

CREATE TABLE correction_requests (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL,
  reported_revision_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('error', 'correction')),
  message TEXT NOT NULL CHECK (length(trim(message)) > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'rejected')),
  resolution TEXT,
  handled_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at TEXT,
  FOREIGN KEY (equipment_id, reported_revision_id) REFERENCES equipment_revisions (equipment_id, id)
) STRICT;

CREATE INDEX correction_requests_queue ON correction_requests (status, created_at);

CREATE TABLE equipment_daily_views (
  equipment_id TEXT NOT NULL REFERENCES equipment (id),
  view_date TEXT NOT NULL CHECK (date(view_date, '+0 days') IS view_date),
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  PRIMARY KEY (equipment_id, view_date)
) STRICT;

CREATE INDEX equipment_daily_views_date ON equipment_daily_views (view_date);

CREATE TABLE site_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL CHECK (json_valid(value_json)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE VIEW public_equipment AS
SELECT e.public_slug, r.*, p.published_at
FROM equipment_publications AS p
JOIN equipment AS e ON e.id = p.equipment_id
JOIN equipment_revisions AS r ON r.id = p.revision_id
WHERE e.deleted_at IS NULL AND r.sealed_at IS NOT NULL;

CREATE VIEW public_reference_versions AS
SELECT v.*, p.published_at
FROM reference_publications AS p
JOIN reference_documents AS d ON d.id = p.reference_id
JOIN reference_versions AS v ON v.id = p.version_id
JOIN assets AS a ON a.id = v.asset_id
WHERE d.deleted_at IS NULL AND a.access_state = 'approved';

CREATE VIEW public_asset_ids AS
WITH public_items AS (
  SELECT c.* FROM content_items AS c
  JOIN public_equipment AS e ON e.id = c.revision_id
), linked AS (
  SELECT cover_asset_id AS asset_id FROM public_equipment
  UNION
  SELECT uploaded_asset_id FROM public_items
  UNION
  SELECT generated_asset_id FROM public_items
  UNION
  SELECT i.asset_id FROM content_images AS i JOIN public_items AS c ON c.id = i.content_id
  UNION
  SELECT asset_id FROM public_reference_versions
)
SELECT a.id, a.object_key, a.media_type, a.size_bytes
FROM assets AS a JOIN linked AS l ON l.asset_id = a.id
WHERE a.access_state = 'approved';

CREATE VIEW publishable_equipment_revisions AS
SELECT r.id, r.equipment_id, r.edit_version
FROM equipment_revisions AS r
JOIN equipment AS e ON e.id = r.equipment_id
LEFT JOIN assets AS cover ON cover.id = r.cover_asset_id
WHERE e.deleted_at IS NULL
  AND (r.cover_asset_id IS NULL OR cover.access_state = 'approved')
  AND EXISTS (
    SELECT 1 FROM content_items AS c WHERE c.revision_id = r.id AND c.section = 'combined'
  )
  AND NOT EXISTS (
    SELECT 1 FROM content_items AS c
    LEFT JOIN assets AS a ON a.id = coalesce(c.uploaded_asset_id, c.generated_asset_id)
    WHERE c.revision_id = r.id AND a.access_state IS NOT 'approved'
  )
  AND NOT EXISTS (
    SELECT 1 FROM content_items AS c
    JOIN content_images AS i ON i.content_id = c.id
    JOIN assets AS a ON a.id = i.asset_id
    WHERE c.revision_id = r.id AND a.access_state <> 'approved'
  )
  AND NOT EXISTS (
    SELECT 1 FROM content_items AS c
    JOIN footnotes AS f ON f.content_id = c.id
    LEFT JOIN public_reference_versions AS v ON v.reference_id = f.reference_id
    WHERE c.revision_id = r.id AND v.id IS NULL
  );

CREATE TRIGGER equipment_publication_insert
AFTER INSERT ON equipment_publications
BEGIN
  SELECT RAISE(ABORT, 'revision is not ready to publish')
    WHERE NOT EXISTS (SELECT 1 FROM publishable_equipment_revisions WHERE id = NEW.revision_id);
  UPDATE equipment_revisions SET sealed_at = NEW.published_at
    WHERE id = NEW.revision_id AND sealed_at IS NULL;
END;

CREATE TRIGGER equipment_publication_update
AFTER UPDATE ON equipment_publications
BEGIN
  SELECT RAISE(ABORT, 'revision is not ready to publish')
    WHERE NOT EXISTS (SELECT 1 FROM publishable_equipment_revisions WHERE id = NEW.revision_id);
  UPDATE equipment_revisions SET sealed_at = NEW.published_at
    WHERE id = NEW.revision_id AND sealed_at IS NULL;
END;

CREATE TRIGGER sealed_equipment_revision_immutable
BEFORE UPDATE ON equipment_revisions
WHEN OLD.sealed_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'sealed revision is immutable');
END;

CREATE TRIGGER sealed_equipment_revision_retained
BEFORE DELETE ON equipment_revisions
WHEN OLD.sealed_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'sealed revision must be retained');
END;
