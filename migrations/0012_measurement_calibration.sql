-- STEP 6-3D: administrator-only calibration, certificates and projects.
CREATE TABLE measurement_projects (
 id TEXT PRIMARY KEY,
 station_id TEXT NOT NULL REFERENCES measurement_org_units(id),
 year INTEGER NOT NULL CHECK(year BETWEEN 2000 AND 2200),
 period TEXT NOT NULL CHECK(period IN ('first','second','other')),
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
 starts_on TEXT, ends_on TEXT,
 agency TEXT NOT NULL DEFAULT '',
 budget_krw INTEGER CHECK(budget_krw IS NULL OR budget_krw>=0),
 state TEXT NOT NULL DEFAULT 'planned' CHECK(state IN ('planned','active','completed','cancelled')),
 copied_from_id TEXT REFERENCES measurement_projects(id),
 version INTEGER NOT NULL DEFAULT 0,
 updated_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(starts_on IS NULL OR ends_on IS NULL OR starts_on<=ends_on)
) STRICT;
CREATE INDEX measurement_projects_year ON measurement_projects(station_id,year DESC,period,state);
CREATE TABLE measurement_project_targets (
 project_id TEXT NOT NULL REFERENCES measurement_projects(id),
 device_id TEXT NOT NULL REFERENCES measurement_devices(id),
 station_id_at_add TEXT NOT NULL REFERENCES measurement_org_units(id),
 department_id_at_add TEXT NOT NULL REFERENCES measurement_org_units(id),
 department_name_at_add TEXT NOT NULL,
 added_by TEXT NOT NULL,
 added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 removed_at TEXT,
 removed_by TEXT,
 PRIMARY KEY(project_id,device_id)
) STRICT;
CREATE INDEX measurement_targets_device ON measurement_project_targets(device_id,project_id);
CREATE TRIGGER measurement_target_validate BEFORE INSERT ON measurement_project_targets
WHEN NOT EXISTS(SELECT 1 FROM measurement_projects p JOIN measurement_devices d ON d.id=NEW.device_id
 WHERE p.id=NEW.project_id AND p.station_id=d.station_id AND d.retired_at IS NULL
 AND NEW.station_id_at_add=d.station_id AND NEW.department_id_at_add=d.department_id)
BEGIN SELECT RAISE(ABORT,'invalid project target'); END;
CREATE TABLE measurement_calibration_events (
 id TEXT PRIMARY KEY,
 device_id TEXT NOT NULL REFERENCES measurement_devices(id),
 project_id TEXT REFERENCES measurement_projects(id),
 kind TEXT NOT NULL CHECK(kind IN ('inspection','calibration')),
 performed_on TEXT NOT NULL,
 agency TEXT NOT NULL CHECK(length(trim(agency)) BETWEEN 1 AND 200),
 result TEXT NOT NULL CHECK(length(trim(result)) BETWEEN 1 AND 200),
 certificate_number TEXT NOT NULL DEFAULT '',
 cost_krw INTEGER CHECK(cost_krw IS NULL OR cost_krw>=0),
 notes TEXT NOT NULL DEFAULT '',
 next_due_on TEXT,
 station_id_at_event TEXT NOT NULL REFERENCES measurement_org_units(id),
 department_id_at_event TEXT NOT NULL REFERENCES measurement_org_units(id),
 station_name_at_event TEXT NOT NULL,
 department_name_at_event TEXT NOT NULL,
 supersedes_event_id TEXT UNIQUE REFERENCES measurement_calibration_events(id),
 request_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 editor_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(request_id,device_id)
) STRICT;
CREATE INDEX measurement_calibration_device ON measurement_calibration_events(device_id,performed_on DESC,created_at DESC);
CREATE INDEX measurement_calibration_project ON measurement_calibration_events(project_id,performed_on DESC);
CREATE TRIGGER measurement_calibration_validate BEFORE INSERT ON measurement_calibration_events
WHEN (NEW.supersedes_event_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM measurement_calibration_events e
 WHERE e.id=NEW.supersedes_event_id AND e.device_id=NEW.device_id))
 OR (NEW.project_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM measurement_project_targets t
 WHERE t.project_id=NEW.project_id AND t.device_id=NEW.device_id AND t.removed_at IS NULL))
BEGIN SELECT RAISE(ABORT,'invalid calibration link'); END;
CREATE TABLE measurement_certificates (
 id TEXT PRIMARY KEY,
 station_id TEXT NOT NULL REFERENCES measurement_org_units(id),
 asset_id TEXT NOT NULL REFERENCES assets(id),
 certificate_number TEXT NOT NULL DEFAULT '',
 agency TEXT NOT NULL DEFAULT '',
 issued_on TEXT,
 replaces_certificate_id TEXT REFERENCES measurement_certificates(id),
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE INDEX measurement_certificates_station ON measurement_certificates(station_id,created_at DESC);
CREATE TABLE measurement_event_certificates (
 event_id TEXT NOT NULL REFERENCES measurement_calibration_events(id),
 certificate_id TEXT NOT NULL REFERENCES measurement_certificates(id),
 linked_by TEXT NOT NULL,
 linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(event_id,certificate_id)
) STRICT;
CREATE TRIGGER measurement_event_certificate_station BEFORE INSERT ON measurement_event_certificates
WHEN NOT EXISTS(SELECT 1 FROM measurement_calibration_events e JOIN measurement_certificates c
 ON c.id=NEW.certificate_id WHERE e.id=NEW.event_id AND e.station_id_at_event=c.station_id)
BEGIN SELECT RAISE(ABORT,'certificate station mismatch'); END;
CREATE TABLE measurement_project_files (
 id TEXT PRIMARY KEY,
 project_id TEXT NOT NULL REFERENCES measurement_projects(id),
 asset_id TEXT NOT NULL REFERENCES assets(id),
 kind TEXT NOT NULL CHECK(kind IN ('official','report')),
 replaces_file_id TEXT REFERENCES measurement_project_files(id),
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE INDEX measurement_project_files_project ON measurement_project_files(project_id,kind,created_at DESC);
-- Keep measurement references separate to avoid expanding the existing compound view beyond D1 limits.
CREATE VIEW measurement_internal_asset_references AS
SELECT asset_id FROM measurement_certificates
UNION ALL SELECT asset_id FROM measurement_project_files;
