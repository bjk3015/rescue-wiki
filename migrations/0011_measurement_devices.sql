-- STEP 6-3C: internal measurement inventory only. No public inventory view is created.
CREATE TABLE measurement_org_units (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES measurement_org_units(id),
  unit_type TEXT NOT NULL CHECK(unit_type IN ('station','department')),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT 'migration',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK((unit_type='station' AND parent_id IS NULL) OR (unit_type='department' AND parent_id IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX measurement_org_names ON measurement_org_units(coalesce(parent_id,''),name);
CREATE INDEX measurement_org_parent ON measurement_org_units(parent_id,active,sort_order);
CREATE TRIGGER measurement_org_parent_insert BEFORE INSERT ON measurement_org_units
WHEN NEW.unit_type='department' AND NOT EXISTS(SELECT 1 FROM measurement_org_units p WHERE p.id=NEW.parent_id AND p.unit_type='station')
BEGIN SELECT RAISE(ABORT,'invalid station'); END;
CREATE TRIGGER measurement_org_parent_update BEFORE UPDATE OF parent_id,unit_type ON measurement_org_units
WHEN NEW.unit_type='department' AND NOT EXISTS(SELECT 1 FROM measurement_org_units p WHERE p.id=NEW.parent_id AND p.unit_type='station')
BEGIN SELECT RAISE(ABORT,'invalid station'); END;

CREATE TABLE measurement_lookup_values (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('classification','status','type')),
  scope_station_id TEXT REFERENCES measurement_org_units(id),
  code TEXT NOT NULL CHECK(length(trim(code)) BETWEEN 1 AND 80),
  label TEXT NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 150),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT 'migration',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE UNIQUE INDEX measurement_lookup_codes ON measurement_lookup_values(kind,coalesce(scope_station_id,''),code);
CREATE UNIQUE INDEX measurement_lookup_labels ON measurement_lookup_values(kind,coalesce(scope_station_id,''),label);
CREATE INDEX measurement_lookup_filter ON measurement_lookup_values(kind,active,sort_order);

INSERT INTO measurement_org_units(id,unit_type,name) VALUES('station-jungbu','station','중부소방서');
INSERT INTO measurement_org_units(id,parent_id,unit_type,name,sort_order) VALUES
  ('dept-rescue','station-jungbu','department','구조대',1),
  ('dept-response','station-jungbu','department','현장대응단',2),
  ('dept-jungang','station-jungbu','department','중앙119안전센터',3),
  ('dept-bumin','station-jungbu','department','부민119안전센터',4),
  ('dept-chungmu','station-jungbu','department','충무119안전센터',5),
  ('dept-choryang','station-jungbu','department','초량119안전센터',6),
  ('dept-changseon','station-jungbu','department','창선119안전센터',7);
INSERT INTO measurement_lookup_values(id,kind,code,label,sort_order) VALUES
  ('class-01','classification','dose','개인선량계/개인선량계(신규)',1),
  ('class-02','classification','gas','복합가스측정기/복합가스측정기(신규)',2),
  ('class-03','classification','thermal','적외선 열화상카메라/적외선 열화상카메라(신규)',3),
  ('class-04','classification','current','잔류전류감지기/잔류전류감지기(신규)',4),
  ('class-05','classification','ph','PH 측정기/PH 측정기(신규)',5),
  ('class-06','classification','leak','누전계/누전계(신규)',6),
  ('class-07','classification','multi','멀티테스터기/멀티테스터기(신규)',7),
  ('class-08','classification','static','정전기측정장치/정전기측정장치(신규)',8),
  ('class-09','classification','clamp','클램프(후크)메타/클램프(후크)메타(신규)',9),
  ('class-10','classification','wind','풍량풍속계/풍량풍속계(신규)',10),
  ('status-use','status','use','사용',1),
  ('type-general','type','general','일반',1);

CREATE TABLE measurement_devices (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL REFERENCES measurement_models(id),
  station_id TEXT NOT NULL REFERENCES measurement_org_units(id),
  department_id TEXT NOT NULL REFERENCES measurement_org_units(id),
  classification_id TEXT NOT NULL REFERENCES measurement_lookup_values(id),
  status_id TEXT NOT NULL REFERENCES measurement_lookup_values(id),
  type_id TEXT NOT NULL REFERENCES measurement_lookup_values(id),
  management_number TEXT,
  serial_number TEXT NOT NULL CHECK(length(serial_number) <= 200),
  manufactured_on TEXT,
  issued_on TEXT,
  retired_at TEXT,
  version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
  change_kind TEXT NOT NULL DEFAULT 'registration' CHECK(change_kind IN ('registration','correction','transfer','repair','return','retire')),
  change_on TEXT NOT NULL,
  change_details TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(management_number IS NULL OR length(trim(management_number)) BETWEEN 1 AND 100)
) STRICT;
CREATE UNIQUE INDEX measurement_management_number ON measurement_devices(station_id,management_number) WHERE management_number IS NOT NULL;
CREATE INDEX measurement_devices_department ON measurement_devices(station_id,department_id,status_id);
CREATE INDEX measurement_devices_model ON measurement_devices(model_id);
CREATE INDEX measurement_devices_classification ON measurement_devices(classification_id);
CREATE TRIGGER measurement_devices_validate_insert BEFORE INSERT ON measurement_devices
WHEN NOT EXISTS(SELECT 1 FROM measurement_models WHERE id=NEW.model_id AND deleted_at IS NULL)
  OR NOT EXISTS(SELECT 1 FROM measurement_org_units WHERE id=NEW.station_id AND unit_type='station')
  OR NOT EXISTS(SELECT 1 FROM measurement_org_units WHERE id=NEW.department_id AND unit_type='department' AND parent_id=NEW.station_id)
  OR NOT EXISTS(SELECT 1 FROM measurement_lookup_values WHERE id=NEW.classification_id AND kind='classification')
  OR NOT EXISTS(SELECT 1 FROM measurement_lookup_values WHERE id=NEW.status_id AND kind='status')
  OR NOT EXISTS(SELECT 1 FROM measurement_lookup_values WHERE id=NEW.type_id AND kind='type')
BEGIN SELECT RAISE(ABORT,'invalid measurement device selection'); END;
CREATE TRIGGER measurement_devices_validate_update BEFORE UPDATE OF model_id,station_id,department_id,classification_id,status_id,type_id ON measurement_devices
WHEN NOT EXISTS(SELECT 1 FROM measurement_models WHERE id=NEW.model_id AND deleted_at IS NULL)
  OR NOT EXISTS(SELECT 1 FROM measurement_org_units WHERE id=NEW.station_id AND unit_type='station')
  OR NOT EXISTS(SELECT 1 FROM measurement_org_units WHERE id=NEW.department_id AND unit_type='department' AND parent_id=NEW.station_id)
  OR NOT EXISTS(SELECT 1 FROM measurement_lookup_values WHERE id=NEW.classification_id AND kind='classification')
  OR NOT EXISTS(SELECT 1 FROM measurement_lookup_values WHERE id=NEW.status_id AND kind='status')
  OR NOT EXISTS(SELECT 1 FROM measurement_lookup_values WHERE id=NEW.type_id AND kind='type')
BEGIN SELECT RAISE(ABORT,'invalid measurement device selection'); END;

CREATE TABLE measurement_schedules (
  device_id TEXT NOT NULL REFERENCES measurement_devices(id),
  kind TEXT NOT NULL CHECK(kind IN ('calibration','inspection')),
  interval_months INTEGER CHECK(interval_months IS NULL OR interval_months BETWEEN 1 AND 240),
  legacy_last_on TEXT,
  next_due_on TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','import')),
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(device_id,kind)
) STRICT;
CREATE INDEX measurement_schedules_due ON measurement_schedules(kind,next_due_on);

CREATE TABLE measurement_device_events (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES measurement_devices(id),
  event_type TEXT NOT NULL CHECK(event_type IN ('registration','correction','transfer','repair','return','retire','schedule_change')),
  occurred_on TEXT NOT NULL,
  details TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT NOT NULL,
  editor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE INDEX measurement_events_device ON measurement_device_events(device_id,occurred_on,created_at);
CREATE TRIGGER measurement_device_registered AFTER INSERT ON measurement_devices
BEGIN
  INSERT INTO measurement_device_events(id,device_id,event_type,occurred_on,details,after_json,editor_id)
  VALUES(lower(hex(randomblob(16))),NEW.id,'registration',NEW.change_on,NEW.change_details,
    json_object('stationId',NEW.station_id,'departmentId',NEW.department_id,'statusId',NEW.status_id,'serialNumber',NEW.serial_number),NEW.updated_by);
END;
CREATE TRIGGER measurement_device_changed AFTER UPDATE OF model_id,station_id,department_id,classification_id,status_id,type_id,management_number,serial_number,manufactured_on,issued_on,retired_at ON measurement_devices
BEGIN
  INSERT INTO measurement_device_events(id,device_id,event_type,occurred_on,details,before_json,after_json,editor_id)
  VALUES(lower(hex(randomblob(16))),NEW.id,NEW.change_kind,NEW.change_on,NEW.change_details,
    json_object('modelId',OLD.model_id,'stationId',OLD.station_id,'departmentId',OLD.department_id,'classificationId',OLD.classification_id,'statusId',OLD.status_id,'typeId',OLD.type_id,'managementNumber',OLD.management_number,'serialNumber',OLD.serial_number,'manufacturedOn',OLD.manufactured_on,'issuedOn',OLD.issued_on,'retiredAt',OLD.retired_at),
    json_object('modelId',NEW.model_id,'stationId',NEW.station_id,'departmentId',NEW.department_id,'classificationId',NEW.classification_id,'statusId',NEW.status_id,'typeId',NEW.type_id,'managementNumber',NEW.management_number,'serialNumber',NEW.serial_number,'manufacturedOn',NEW.manufactured_on,'issuedOn',NEW.issued_on,'retiredAt',NEW.retired_at),NEW.updated_by);
END;
CREATE TRIGGER measurement_schedule_changed AFTER UPDATE OF interval_months,legacy_last_on,next_due_on ON measurement_schedules
WHEN NEW.interval_months IS NOT OLD.interval_months OR NEW.legacy_last_on IS NOT OLD.legacy_last_on OR NEW.next_due_on IS NOT OLD.next_due_on
BEGIN
  INSERT INTO measurement_device_events(id,device_id,event_type,occurred_on,details,before_json,after_json,editor_id)
  VALUES(lower(hex(randomblob(16))),NEW.device_id,'schedule_change',date('now'),'교정 일정 수정',
    json_object('months',OLD.interval_months,'lastOn',OLD.legacy_last_on,'nextOn',OLD.next_due_on),
    json_object('months',NEW.interval_months,'lastOn',NEW.legacy_last_on,'nextOn',NEW.next_due_on),NEW.updated_by);
END;

CREATE TABLE measurement_audit_log (
  id TEXT PRIMARY KEY,
  target_kind TEXT NOT NULL CHECK(target_kind IN ('org_unit','lookup')),
  target_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('create','update','deactivate','reactivate')),
  before_json TEXT,
  after_json TEXT NOT NULL,
  editor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TRIGGER measurement_org_audit_insert AFTER INSERT ON measurement_org_units
BEGIN
  INSERT INTO measurement_audit_log(id,target_kind,target_id,action,after_json,editor_id)
  VALUES(lower(hex(randomblob(16))),'org_unit',NEW.id,'create',json_object('name',NEW.name,'active',NEW.active,'parentId',NEW.parent_id),NEW.updated_by);
END;
CREATE TRIGGER measurement_org_audit_update AFTER UPDATE OF name,active,sort_order,parent_id ON measurement_org_units
BEGIN
  INSERT INTO measurement_audit_log(id,target_kind,target_id,action,before_json,after_json,editor_id)
  VALUES(lower(hex(randomblob(16))),'org_unit',NEW.id,CASE WHEN NEW.active=0 AND OLD.active=1 THEN 'deactivate' WHEN NEW.active=1 AND OLD.active=0 THEN 'reactivate' ELSE 'update' END,
    json_object('name',OLD.name,'active',OLD.active,'parentId',OLD.parent_id),json_object('name',NEW.name,'active',NEW.active,'parentId',NEW.parent_id),NEW.updated_by);
END;
CREATE TRIGGER measurement_lookup_audit_insert AFTER INSERT ON measurement_lookup_values
BEGIN
  INSERT INTO measurement_audit_log(id,target_kind,target_id,action,after_json,editor_id)
  VALUES(lower(hex(randomblob(16))),'lookup',NEW.id,'create',json_object('kind',NEW.kind,'label',NEW.label,'active',NEW.active),NEW.updated_by);
END;
CREATE TRIGGER measurement_lookup_audit_update AFTER UPDATE OF label,active,sort_order ON measurement_lookup_values
BEGIN
  INSERT INTO measurement_audit_log(id,target_kind,target_id,action,before_json,after_json,editor_id)
  VALUES(lower(hex(randomblob(16))),'lookup',NEW.id,CASE WHEN NEW.active=0 AND OLD.active=1 THEN 'deactivate' WHEN NEW.active=1 AND OLD.active=0 THEN 'reactivate' ELSE 'update' END,
    json_object('kind',OLD.kind,'label',OLD.label,'active',OLD.active),json_object('kind',NEW.kind,'label',NEW.label,'active',NEW.active),NEW.updated_by);
END;
