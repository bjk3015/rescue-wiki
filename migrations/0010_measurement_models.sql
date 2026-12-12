-- STEP 6-3B: public model information only. Physical devices and calibration remain future work.
CREATE TABLE measurement_models (
  id TEXT PRIMARY KEY,
  public_slug TEXT NOT NULL UNIQUE,
  source_equipment_id TEXT REFERENCES equipment(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TEXT,
  CHECK (length(public_slug) > 0 AND public_slug NOT GLOB '*[^a-z0-9-]*')
) STRICT;
CREATE UNIQUE INDEX measurement_source_unique ON measurement_models(source_equipment_id)
  WHERE source_equipment_id IS NOT NULL AND deleted_at IS NULL;
CREATE TABLE measurement_model_revisions (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL REFERENCES measurement_models(id),
  revision_no INTEGER NOT NULL CHECK(revision_no > 0),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  manufacturer TEXT,
  model_name TEXT,
  cover_asset_id TEXT REFERENCES assets(id),
  specs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(specs_json)),
  usage_text TEXT NOT NULL DEFAULT '',
  maintenance_text TEXT NOT NULL DEFAULT '',
  precautions_text TEXT NOT NULL DEFAULT '',
  videos_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(videos_json)),
  editor_id TEXT NOT NULL,
  edit_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sealed_at TEXT,
  UNIQUE(model_id,revision_no),
  UNIQUE(model_id,id)
) STRICT;
CREATE UNIQUE INDEX measurement_one_draft ON measurement_model_revisions(model_id) WHERE sealed_at IS NULL;
CREATE TABLE measurement_model_publications (
  model_id TEXT PRIMARY KEY REFERENCES measurement_models(id),
  revision_id TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(model_id,revision_id) REFERENCES measurement_model_revisions(model_id,id)
) STRICT;
CREATE TABLE measurement_model_files (
  revision_id TEXT NOT NULL REFERENCES measurement_model_revisions(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  section TEXT NOT NULL CHECK(section IN ('usage','maintenance','precautions','related')),
  title TEXT NOT NULL CHECK(length(trim(title)) > 0),
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(revision_id,asset_id)
) STRICT;
CREATE TABLE measurement_model_assets (
  model_id TEXT NOT NULL REFERENCES measurement_models(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  PRIMARY KEY(model_id,asset_id)
) STRICT;
CREATE VIEW public_measurement_models AS
SELECT m.id AS model_id,m.public_slug,m.source_equipment_id,r.id AS revision_id,
 r.name,r.manufacturer,r.model_name,r.cover_asset_id,r.specs_json,r.usage_text,
 r.maintenance_text,r.precautions_text,r.videos_json,r.updated_at
FROM measurement_models m JOIN measurement_model_publications p ON p.model_id=m.id
JOIN measurement_model_revisions r ON r.id=p.revision_id
WHERE m.deleted_at IS NULL AND r.sealed_at IS NOT NULL
 AND (m.source_equipment_id IS NULL OR EXISTS (
   SELECT 1 FROM public_equipment e WHERE e.equipment_id=m.source_equipment_id));
DROP VIEW asset_references;
CREATE VIEW asset_references AS
SELECT asset_id FROM equipment_asset_references
UNION ALL SELECT asset_id FROM revision_asset_references
UNION ALL SELECT combined_asset_id FROM pdf_generation_jobs WHERE combined_asset_id IS NOT NULL AND state='ready'
UNION ALL SELECT cover_asset_id FROM measurement_model_revisions WHERE cover_asset_id IS NOT NULL
UNION ALL SELECT asset_id FROM measurement_model_files;
