-- STEP 9: station password login. No credential is seeded; Access administrators set it in the UI.
CREATE TABLE admin_station_credentials (
  station_id TEXT PRIMARY KEY REFERENCES measurement_org_units(id),
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  iterations INTEGER NOT NULL CHECK(iterations >= 600000),
  version INTEGER NOT NULL DEFAULT 1,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE admin_sessions (
  session_hash TEXT PRIMARY KEY,
  station_id TEXT NOT NULL REFERENCES measurement_org_units(id),
  kind TEXT NOT NULL CHECK(kind IN ('shared','access')),
  email TEXT,
  access_sub TEXT,
  credential_version INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);
CREATE INDEX admin_sessions_station ON admin_sessions(station_id,kind);

CREATE TABLE admin_login_attempts (
  station_id TEXT NOT NULL REFERENCES measurement_org_units(id),
  client_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  blocked_until INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(station_id,client_hash)
) STRICT;
CREATE INDEX admin_login_attempts_expiry ON admin_login_attempts(window_start);
