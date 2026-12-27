-- Transaction and verification are managed by the migration runner.
CREATE TABLE observation_binding (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES observation_source(id),
  launch_id TEXT NOT NULL REFERENCES launch_session(id),
  stream_key TEXT NOT NULL,
  verified_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL CHECK(expires_at_ms > verified_at_ms),
  UNIQUE(source_id, stream_key),
  UNIQUE(launch_id)
) STRICT;

CREATE TABLE observation_segment (
  source_stream_id TEXT NOT NULL REFERENCES source_stream(id),
  external_segment_key TEXT NOT NULL,
  viewing_session_id TEXT NOT NULL UNIQUE REFERENCES viewing_session(id),
  PRIMARY KEY(source_stream_id, external_segment_key)
) STRICT, WITHOUT ROWID;

INSERT INTO schema_migration(version,name,applied_at_ms)
VALUES (2, '002_observation_binding', unixepoch()*1000);
PRAGMA user_version = 2;
