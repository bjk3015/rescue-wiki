-- STEP 6-3E: retain an atomic receipt for every confirmed import row.
CREATE TABLE measurement_import_receipts (
  request_key TEXT PRIMARY KEY,
  input_hash TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('create','update')),
  device_id TEXT NOT NULL REFERENCES measurement_devices(id),
  station_id TEXT NOT NULL REFERENCES measurement_org_units(id),
  editor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE INDEX measurement_import_receipts_device ON measurement_import_receipts(device_id);
