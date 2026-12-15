-- STEP 7-1: holdings belong to each equipment revision, so drafts do not alter the public version.
ALTER TABLE equipment_revisions ADD COLUMN departments_public INTEGER NOT NULL DEFAULT 0 CHECK(departments_public IN (0,1));
CREATE TABLE equipment_revision_departments (
  revision_id TEXT NOT NULL REFERENCES equipment_revisions(id) ON DELETE CASCADE,
  department_id TEXT NOT NULL REFERENCES measurement_org_units(id),
  PRIMARY KEY(revision_id, department_id)
) STRICT;
CREATE INDEX equipment_departments_by_unit ON equipment_revision_departments(department_id, revision_id);
