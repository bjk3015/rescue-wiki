-- STEP 6-4: existing internal records remain private until individually approved.
ALTER TABLE measurement_devices ADD COLUMN calibration_public INTEGER NOT NULL DEFAULT 0 CHECK(calibration_public IN (0,1));
ALTER TABLE measurement_projects ADD COLUMN public_visible INTEGER NOT NULL DEFAULT 0 CHECK(public_visible IN (0,1));
CREATE INDEX measurement_devices_public_calibration ON measurement_devices(calibration_public,model_id,department_id);
CREATE INDEX measurement_projects_public_calibration ON measurement_projects(public_visible,year DESC);
