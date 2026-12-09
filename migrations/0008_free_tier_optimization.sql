ALTER TABLE assets ADD COLUMN validation_version INTEGER;
ALTER TABLE pdf_generation_jobs ADD COLUMN input_hash TEXT;
ALTER TABLE pdf_generation_jobs ADD COLUMN combined_asset_id TEXT REFERENCES assets(id);
ALTER TABLE pdf_generation_jobs ADD COLUMN combined_pages INTEGER;
CREATE INDEX pdf_jobs_input ON pdf_generation_jobs(input_hash, layout_version, state);
CREATE INDEX asset_verified_hash ON assets(media_type, sha256, validation_version);

DROP VIEW publishable_equipment_revisions;
CREATE VIEW publishable_equipment_revisions AS
SELECT r.id, r.equipment_id, r.edit_version
FROM equipment_revisions r JOIN equipment e ON e.id=r.equipment_id
WHERE e.deleted_at IS NULL
  AND (r.cover_asset_id IS NULL OR EXISTS (SELECT 1 FROM assets a
    WHERE a.id=r.cover_asset_id AND a.access_state='approved'))
  AND NOT EXISTS (SELECT 1 FROM content_items c LEFT JOIN assets a ON a.id=c.uploaded_asset_id
    WHERE c.revision_id=r.id AND c.production_mode='upload' AND a.access_state IS NOT 'approved')
  AND NOT EXISTS (SELECT 1 FROM content_items c JOIN content_images i ON i.content_id=c.id
    JOIN assets a ON a.id=i.asset_id WHERE c.revision_id=r.id AND a.access_state<>'approved')
  AND NOT EXISTS (SELECT 1 FROM content_items c JOIN footnotes f ON f.content_id=c.id
    LEFT JOIN public_reference_versions v ON v.reference_id=f.reference_id
    WHERE c.revision_id=r.id AND v.id IS NULL);

CREATE VIEW current_equipment_pdfs AS
SELECT j.id AS job_id, j.revision_id, j.combined_asset_id AS asset_id, j.combined_pages AS pages, j.started_at
FROM pdf_generation_jobs j JOIN publishable_equipment_revisions r ON r.id=j.revision_id
JOIN assets a ON a.id=j.combined_asset_id AND a.kind='generated_pdf' AND a.access_state='approved'
JOIN equipment_assets ea ON ea.asset_id=a.id AND ea.equipment_id=r.equipment_id
WHERE j.state='ready' AND j.edit_version=r.edit_version AND j.reference_snapshot=(
  SELECT json_group_array(json_array(reference_id,version_id)) FROM (
    SELECT reference_id,version_id FROM revision_pdf_references WHERE revision_id=r.id ORDER BY reference_id
  )
);

DROP VIEW public_asset_ids;
CREATE VIEW public_asset_ids AS
WITH public_items AS (
  SELECT c.* FROM content_items c JOIN public_equipment e ON e.id=c.revision_id
), equipment_files AS (
  SELECT cover_asset_id AS asset_id FROM public_equipment
  UNION SELECT uploaded_asset_id FROM public_items
  UNION SELECT generated_asset_id FROM public_items
  UNION SELECT i.asset_id FROM content_images i JOIN public_items c ON c.id=i.content_id
), linked AS (
  SELECT asset_id FROM equipment_files
  UNION SELECT asset_id FROM public_reference_versions
  UNION SELECT p.asset_id FROM current_equipment_pdfs p JOIN public_equipment e ON e.id=p.revision_id
)
SELECT a.id,a.object_key,a.media_type,a.size_bytes FROM assets a JOIN linked l ON l.asset_id=a.id
WHERE a.access_state='approved';

DROP VIEW asset_references;
CREATE VIEW asset_references AS
SELECT asset_id FROM equipment_asset_references
UNION ALL SELECT asset_id FROM revision_asset_references
UNION ALL SELECT combined_asset_id FROM pdf_generation_jobs WHERE combined_asset_id IS NOT NULL AND state='ready';
