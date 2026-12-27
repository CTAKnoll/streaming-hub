-- Personal Streaming Hub — reference SQLite schema, migration 001
-- Companion to engineering specification v1.0. SQLite >= 3.38 (STRICT + JSON).
-- Install fresh with a migration runner; statements below are executable as one script.
-- UUIDs/opaque stable IDs are assigned by the application. UTC timestamps/positions use integer ms.
-- Cross-row semantic invariants, validated profile/launch association, corrections and pointer
-- transitions are enforced by transactional application use cases, NOT by ad-hoc renderer SQL.
PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;

CREATE TABLE schema_migration (
  version INTEGER PRIMARY KEY CHECK(version > 0),
  name TEXT NOT NULL,
  applied_at_ms INTEGER NOT NULL CHECK(applied_at_ms >= 0)
) STRICT;

CREATE TABLE app_setting (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL CHECK(json_valid(value_json)),
  updated_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE viewer (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL CHECK(length(trim(display_name)) > 0),
  created_at_ms INTEGER NOT NULL,
  archived_at_ms INTEGER
) STRICT;
CREATE TABLE viewer_set (
  id TEXT PRIMARY KEY,
  membership_key TEXT NOT NULL UNIQUE CHECK(json_valid(membership_key) AND json_type(membership_key)='array'),
  member_count INTEGER NOT NULL CHECK(member_count > 0),
  created_at_ms INTEGER NOT NULL,
  CHECK(json_array_length(membership_key)=member_count)
) STRICT;
CREATE TABLE viewer_set_member (
  viewer_set_id TEXT NOT NULL REFERENCES viewer_set(id),
  viewer_id TEXT NOT NULL REFERENCES viewer(id),
  PRIMARY KEY(viewer_set_id, viewer_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX viewer_set_member_by_viewer ON viewer_set_member(viewer_id, viewer_set_id);

CREATE TABLE service (
  id TEXT PRIMARY KEY,
  adapter_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  service_type TEXT NOT NULL CHECK(service_type IN ('web','local_server','desktop_app')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  config_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(config_json)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
) STRICT;
CREATE TABLE service_profile_reference (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  browser_kind TEXT NOT NULL,
  profile_directory_ref TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX service_profile_by_service ON service_profile_reference(service_id);
CREATE TABLE provider_viewing_profile (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  source_profile_key TEXT NOT NULL,
  label TEXT,
  observed_at_ms INTEGER NOT NULL,
  UNIQUE(service_id, source_profile_key)
) STRICT;
CREATE TABLE service_capability (
  service_id TEXT NOT NULL REFERENCES service(id),
  capability_key TEXT NOT NULL,
  verification_status TEXT NOT NULL CHECK(verification_status IN ('unverified','supported','unsupported')),
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(detail_json)),
  verified_at_ms INTEGER,
  PRIMARY KEY(service_id, capability_key)
) STRICT, WITHOUT ROWID;
CREATE TABLE entitlement_context (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  service_profile_id TEXT REFERENCES service_profile_reference(id),
  region TEXT NOT NULL CHECK(length(region)=2),
  tier_key TEXT,
  addons_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(addons_json) AND json_type(addons_json)='array'),
  provenance TEXT NOT NULL CHECK(provenance IN ('provider','manual','unknown')),
  effective_at_ms INTEGER NOT NULL,
  superseded_at_ms INTEGER,
  CHECK(superseded_at_ms IS NULL OR superseded_at_ms >= effective_at_ms)
) STRICT;
CREATE INDEX entitlement_service_time ON entitlement_context(service_id,region,effective_at_ms DESC);

CREATE TABLE media_work (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('movie','series','season','episode')),
  parent_work_id TEXT REFERENCES media_work(id),
  series_work_id TEXT REFERENCES media_work(id),
  title TEXT NOT NULL,
  original_title TEXT,
  first_release_date TEXT,
  season_number INTEGER,
  episode_number INTEGER,
  canonical_order INTEGER,
  series_lifecycle TEXT CHECK(series_lifecycle IN ('ongoing','finished','unknown')),
  episode_class TEXT CHECK(episode_class IN ('mainline','supplementary','unknown')),
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json)),
  metadata_detail TEXT NOT NULL DEFAULT 'light' CHECK(metadata_detail IN ('light','detailed')),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  CHECK((kind IN ('movie','series') AND parent_work_id IS NULL AND series_work_id IS NULL) OR
        (kind IN ('season','episode') AND series_work_id IS NOT NULL)),
  CHECK(parent_work_id IS NULL OR parent_work_id<>id),
  CHECK(series_work_id IS NULL OR series_work_id<>id)
) STRICT;
CREATE INDEX media_work_kind_title ON media_work(kind,title COLLATE NOCASE);
CREATE INDEX media_work_series_order ON media_work(series_work_id,canonical_order);
CREATE INDEX media_work_parent ON media_work(parent_work_id);
CREATE TABLE playback_timeline (
  id TEXT PRIMARY KEY,
  work_id TEXT REFERENCES media_work(id),
  scope_kind TEXT NOT NULL CHECK(scope_kind IN ('compatible','source_local','unresolved')),
  runtime_ms INTEGER CHECK(runtime_ms > 0),
  provenance_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(provenance_json)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX timeline_by_work ON playback_timeline(work_id);
CREATE TABLE media_edition (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES media_work(id),
  timeline_id TEXT REFERENCES playback_timeline(id),
  label TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json)),
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX edition_by_work ON media_edition(work_id);
CREATE TABLE source_media (
  id TEXT PRIMARY KEY,
  source_namespace TEXT NOT NULL,
  source_scope_key TEXT NOT NULL DEFAULT '',
  source_media_key TEXT NOT NULL,
  service_id TEXT REFERENCES service(id),
  media_kind_hint TEXT CHECK(media_kind_hint IN ('movie','series','season','episode','unknown')),
  title_hint TEXT,
  source_local_timeline_id TEXT REFERENCES playback_timeline(id),
  created_at_ms INTEGER NOT NULL,
  UNIQUE(source_namespace,source_scope_key,source_media_key)
) STRICT;
CREATE TABLE provider_media_mapping (
  ledger_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  source_media_id TEXT NOT NULL REFERENCES source_media(id),
  work_id TEXT REFERENCES media_work(id),
  edition_id TEXT REFERENCES media_edition(id),
  timeline_id TEXT REFERENCES playback_timeline(id),
  resolution_status TEXT NOT NULL CHECK(resolution_status IN ('resolved','partial','unresolved','retracted')),
  provenance_json TEXT NOT NULL CHECK(json_valid(provenance_json)),
  recorded_at_ms INTEGER NOT NULL,
  CHECK(resolution_status <> 'resolved' OR work_id IS NOT NULL)
) STRICT;
CREATE INDEX media_mapping_latest ON provider_media_mapping(source_media_id,ledger_seq DESC);
CREATE TABLE media_metadata_observation (
  id TEXT PRIMARY KEY,
  source_media_id TEXT REFERENCES source_media(id),
  work_id TEXT REFERENCES media_work(id),
  source_name TEXT NOT NULL,
  detail_level TEXT NOT NULL CHECK(detail_level IN ('light','detailed')),
  observed_at_ms INTEGER NOT NULL,
  metadata_json TEXT NOT NULL CHECK(json_valid(metadata_json)),
  CHECK(source_media_id IS NOT NULL OR work_id IS NOT NULL)
) STRICT;
CREATE INDEX metadata_by_work_time ON media_metadata_observation(work_id,observed_at_ms DESC);

CREATE TABLE launch_session (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  service_profile_id TEXT REFERENCES service_profile_reference(id),
  initial_viewer_set_id TEXT NOT NULL REFERENCES viewer_set(id),
  intended_work_id TEXT REFERENCES media_work(id),
  intended_edition_id TEXT REFERENCES media_edition(id),
  intended_timeline_id TEXT REFERENCES playback_timeline(id),
  intended_position_ms INTEGER CHECK(intended_position_ms >= 0),
  state TEXT NOT NULL CHECK(state IN ('preparing','waiting_window','active','return_requested','waiting_close','restoring','completed','failed','interrupted')),
  started_at_ms INTEGER NOT NULL,
  ended_at_ms INTEGER,
  end_reason TEXT,
  CHECK(ended_at_ms IS NULL OR ended_at_ms >= started_at_ms)
) STRICT;
CREATE INDEX launch_by_time ON launch_session(started_at_ms DESC);
CREATE INDEX launch_by_set ON launch_session(initial_viewer_set_id,started_at_ms DESC);
CREATE TABLE launch_transition (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  launch_id TEXT NOT NULL REFERENCES launch_session(id),
  state TEXT NOT NULL,
  occurred_at_ms INTEGER NOT NULL,
  reason_code TEXT,
  details_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details_json))
) STRICT;
CREATE INDEX launch_transition_order ON launch_transition(launch_id,seq);

CREATE TABLE observation_source (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  service_profile_id TEXT REFERENCES service_profile_reference(id),
  source_kind TEXT NOT NULL CHECK(source_kind IN ('extension','local_server','other')),
  credential_reference TEXT, -- reference only, never the credential itself
  created_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER
) STRICT;
CREATE TABLE source_stream (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES observation_source(id),
  external_stream_key TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  UNIQUE(source_id,external_stream_key)
) STRICT;
CREATE TABLE viewing_session (
  id TEXT PRIMARY KEY,
  source_stream_id TEXT NOT NULL REFERENCES source_stream(id),
  segment_number INTEGER NOT NULL CHECK(segment_number>=0),
  launch_id TEXT REFERENCES launch_session(id),
  source_media_id TEXT REFERENCES source_media(id),
  provider_profile_id TEXT REFERENCES provider_viewing_profile(id), -- optional observed source profile, never household attribution
  default_viewer_set_id TEXT REFERENCES viewer_set(id), -- NULL explicit unknown, not empty set
  association_provenance_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(association_provenance_json)),
  start_sequence INTEGER NOT NULL CHECK(start_sequence>=0),
  end_sequence_exclusive INTEGER,
  started_at_ms INTEGER NOT NULL,
  ended_at_ms INTEGER,
  lifecycle_status TEXT NOT NULL CHECK(lifecycle_status IN ('observing','ended','closed','interrupted','stale')),
  UNIQUE(source_stream_id,segment_number),
  CHECK(end_sequence_exclusive IS NULL OR end_sequence_exclusive > start_sequence),
  CHECK(ended_at_ms IS NULL OR ended_at_ms >= started_at_ms)
) STRICT;
CREATE INDEX viewing_by_launch ON viewing_session(launch_id,started_at_ms);
CREATE INDEX viewing_by_media ON viewing_session(source_media_id,started_at_ms);
CREATE INDEX viewing_by_provider_profile ON viewing_session(provider_profile_id,started_at_ms);
CREATE INDEX viewing_by_stream_seq ON viewing_session(source_stream_id,start_sequence);
CREATE TABLE playback_event (
  event_id TEXT PRIMARY KEY,
  protocol_version INTEGER NOT NULL CHECK(protocol_version > 0),
  source_stream_id TEXT NOT NULL REFERENCES source_stream(id),
  source_sequence INTEGER NOT NULL CHECK(source_sequence>=0),
  viewing_session_id TEXT NOT NULL REFERENCES viewing_session(id),
  source_media_id TEXT REFERENCES source_media(id),
  occurred_at_ms INTEGER NOT NULL,
  received_at_ms INTEGER NOT NULL,
  clock_epoch TEXT,
  monotonic_ms INTEGER CHECK(monotonic_ms >= 0),
  event_type TEXT NOT NULL CHECK(event_type IN ('MEDIA_IDENTIFIED','MEDIA_CHANGED','PLAY','RESUME','PAUSE','BUFFERING','PROGRESS','SEEK','RATE_CHANGED','ENDED','NEXT_EPISODE','SKIP_CREDITS','CREDITS_MARKER','STREAM_CLOSED')),
  position_ms INTEGER CHECK(position_ms >= 0),
  runtime_ms INTEGER CHECK(runtime_ms > 0),
  rate REAL CHECK(rate > 0),
  player_state TEXT CHECK(player_state IN ('playing','paused','buffering','seeking','ended','unknown')),
  foreground_state TEXT NOT NULL DEFAULT 'unknown' CHECK(foreground_state IN ('foreground','background','unknown')),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  accepted_payload_digest TEXT NOT NULL,
  provenance_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(provenance_json)),
  UNIQUE(source_stream_id,source_sequence)
) STRICT;
CREATE INDEX event_by_session_seq ON playback_event(viewing_session_id,source_sequence);
CREATE INDEX event_by_source_time ON playback_event(source_stream_id,occurred_at_ms,event_id);
CREATE INDEX event_by_received_time ON playback_event(received_at_ms);
-- Derived played intervals intentionally not materialized in migration 001.

CREATE TABLE import_offer_state (
  viewer_id TEXT NOT NULL REFERENCES viewer(id),
  service_id TEXT NOT NULL REFERENCES service(id),
  status TEXT NOT NULL CHECK(status IN ('offered','declined','accepted')),
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY(viewer_id,service_id)
) STRICT, WITHOUT ROWID;
CREATE TABLE import_run (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  provider_profile_id TEXT REFERENCES provider_viewing_profile(id),
  requesting_viewer_id TEXT REFERENCES viewer(id),
  assigned_viewer_set_id TEXT REFERENCES viewer_set(id),
  assignment_scope_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(assignment_scope_json)),
  importer_version TEXT NOT NULL,
  started_at_ms INTEGER NOT NULL,
  finished_at_ms INTEGER,
  status TEXT NOT NULL CHECK(status IN ('running','completed','partial','failed','cancelled')),
  diagnostics_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(diagnostics_json))
) STRICT;
CREATE INDEX import_run_service_time ON import_run(service_id,started_at_ms DESC);
CREATE TABLE import_record (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  provider_profile_id TEXT REFERENCES provider_viewing_profile(id),
  source_scope_key TEXT NOT NULL,
  identity_key TEXT NOT NULL,
  identity_confidence TEXT NOT NULL CHECK(identity_confidence IN ('stable_id','exact_fingerprint','ambiguous')),
  first_import_run_id TEXT NOT NULL REFERENCES import_run(id),
  default_viewer_set_id TEXT REFERENCES viewer_set(id),
  created_at_ms INTEGER NOT NULL,
  UNIQUE(service_id,source_scope_key,identity_key)
) STRICT;
CREATE TABLE import_record_revision (
  id TEXT PRIMARY KEY,
  import_record_id TEXT NOT NULL REFERENCES import_record(id),
  import_run_id TEXT NOT NULL REFERENCES import_run(id),
  source_media_id TEXT REFERENCES source_media(id),
  occurred_at_ms INTEGER,
  time_precision TEXT,
  reported_status TEXT NOT NULL CHECK(reported_status IN ('completed','started','progress','unknown')),
  reported_position_ms INTEGER CHECK(reported_position_ms>=0),
  reported_runtime_ms INTEGER CHECK(reported_runtime_ms>0),
  source_payload_json TEXT NOT NULL CHECK(json_valid(source_payload_json)),
  payload_digest TEXT NOT NULL,
  received_at_ms INTEGER NOT NULL,
  UNIQUE(import_record_id,payload_digest)
) STRICT;
CREATE INDEX import_revision_record_time ON import_record_revision(import_record_id,received_at_ms DESC);
CREATE TABLE import_run_record (
  import_run_id TEXT NOT NULL REFERENCES import_run(id),
  source_row_number INTEGER NOT NULL CHECK(source_row_number>=0),
  import_record_id TEXT NOT NULL REFERENCES import_record(id),
  revision_id TEXT NOT NULL REFERENCES import_record_revision(id),
  PRIMARY KEY(import_run_id,source_row_number)
) STRICT, WITHOUT ROWID;
CREATE TABLE reconciliation_link (
  ledger_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  import_record_id TEXT NOT NULL REFERENCES import_record(id),
  matched_viewing_session_id TEXT REFERENCES viewing_session(id),
  matched_import_record_id TEXT REFERENCES import_record(id),
  status TEXT NOT NULL CHECK(status IN ('matched','ambiguous','distinct','revoked')),
  method TEXT NOT NULL,
  confidence REAL CHECK(confidence>=0 AND confidence<=1),
  supersedes_id TEXT REFERENCES reconciliation_link(id),
  evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
  created_at_ms INTEGER NOT NULL,
  CHECK(matched_import_record_id IS NULL OR matched_import_record_id<>import_record_id),
  CHECK(status<>'matched' OR ((matched_viewing_session_id IS NOT NULL)+(matched_import_record_id IS NOT NULL)=1))
) STRICT;
CREATE INDEX reconciliation_by_import ON reconciliation_link(import_record_id,ledger_seq DESC);

CREATE TABLE manual_assertion (
  id TEXT PRIMARY KEY,
  viewer_set_id TEXT NOT NULL REFERENCES viewer_set(id),
  work_id TEXT NOT NULL REFERENCES media_work(id),
  edition_id TEXT REFERENCES media_edition(id),
  target_work_id TEXT REFERENCES media_work(id),
  timeline_id TEXT REFERENCES playback_timeline(id),
  assertion_kind TEXT NOT NULL CHECK(assertion_kind IN ('completed','started','last_episode','progress')),
  position_ms INTEGER CHECK(position_ms>=0),
  user_supplied_viewed_at_ms INTEGER,
  release_context_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(release_context_json)),
  recorded_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX manual_assertion_work ON manual_assertion(viewer_set_id,work_id,recorded_at_ms DESC);

CREATE TABLE correction (
  ledger_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  operation TEXT NOT NULL CHECK(operation IN ('assign_attribution','exclude','include','revoke')),
  target_kind TEXT CHECK(target_kind IN ('launch','viewing','stream','event','import_run','import_record','manual_assertion')),
  launch_id TEXT REFERENCES launch_session(id),
  viewing_session_id TEXT REFERENCES viewing_session(id),
  source_stream_id TEXT REFERENCES source_stream(id),
  event_id TEXT REFERENCES playback_event(event_id),
  import_run_id TEXT REFERENCES import_run(id),
  import_record_id TEXT REFERENCES import_record(id),
  assertion_id TEXT REFERENCES manual_assertion(id),
  start_sequence INTEGER CHECK(start_sequence>=0),
  end_sequence_exclusive INTEGER,
  assigned_viewer_set_id TEXT REFERENCES viewer_set(id),
  revoked_correction_id TEXT REFERENCES correction(id),
  reason_code TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details_json)),
  recorded_at_ms INTEGER NOT NULL,
  CHECK(start_sequence IS NULL OR (source_stream_id IS NOT NULL AND (end_sequence_exclusive IS NULL OR end_sequence_exclusive>start_sequence))),
  CHECK(end_sequence_exclusive IS NULL OR start_sequence IS NOT NULL),
  CHECK(operation='assign_attribution' OR assigned_viewer_set_id IS NULL),
  CHECK((operation='revoke' AND revoked_correction_id IS NOT NULL AND target_kind IS NULL AND
         launch_id IS NULL AND viewing_session_id IS NULL AND source_stream_id IS NULL AND event_id IS NULL AND import_run_id IS NULL AND import_record_id IS NULL AND assertion_id IS NULL)
     OR (operation<>'revoke' AND revoked_correction_id IS NULL AND target_kind IS NOT NULL AND
         (launch_id IS NOT NULL)+(viewing_session_id IS NOT NULL)+(source_stream_id IS NOT NULL)+(event_id IS NOT NULL)+(import_run_id IS NOT NULL)+(import_record_id IS NOT NULL)+(assertion_id IS NOT NULL)=1)),
  CHECK(target_kind IS NULL OR
        (target_kind='launch' AND launch_id IS NOT NULL) OR
        (target_kind='viewing' AND viewing_session_id IS NOT NULL) OR
        (target_kind='stream' AND source_stream_id IS NOT NULL) OR
        (target_kind='event' AND event_id IS NOT NULL) OR
        (target_kind='import_run' AND import_run_id IS NOT NULL) OR
        (target_kind='import_record' AND import_record_id IS NOT NULL) OR
        (target_kind='manual_assertion' AND assertion_id IS NOT NULL))
) STRICT;
CREATE INDEX correction_by_launch ON correction(launch_id,ledger_seq);
CREATE INDEX correction_by_viewing ON correction(viewing_session_id,ledger_seq);
CREATE INDEX correction_by_stream ON correction(source_stream_id,ledger_seq);
CREATE INDEX correction_by_event ON correction(event_id,ledger_seq);
CREATE INDEX correction_by_import ON correction(import_record_id,ledger_seq);
CREATE INDEX correction_by_import_run ON correction(import_run_id,ledger_seq);
CREATE INDEX correction_by_assertion ON correction(assertion_id,ledger_seq);
CREATE INDEX correction_by_revocation ON correction(revoked_correction_id);

CREATE TABLE resume_pointer_transition (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  viewer_set_id TEXT NOT NULL REFERENCES viewer_set(id),
  scope_work_id TEXT NOT NULL REFERENCES media_work(id),
  previous_pointer_json TEXT CHECK(previous_pointer_json IS NULL OR json_valid(previous_pointer_json)),
  next_pointer_json TEXT CHECK(next_pointer_json IS NULL OR json_valid(next_pointer_json)),
  reason_code TEXT NOT NULL CHECK(reason_code IN ('confirmed_playback','shared_advance','manual','import_seed','correction','mapping_resolution')),
  event_id TEXT REFERENCES playback_event(event_id),
  launch_id TEXT REFERENCES launch_session(id),
  correction_id TEXT REFERENCES correction(id),
  import_record_id TEXT REFERENCES import_record(id),
  assertion_id TEXT REFERENCES manual_assertion(id),
  provenance_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(provenance_json)),
  committed_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX pointer_transition_history ON resume_pointer_transition(viewer_set_id,scope_work_id,seq DESC);
CREATE INDEX pointer_transition_launch ON resume_pointer_transition(launch_id,seq);
CREATE TABLE resume_pointer (
  viewer_set_id TEXT NOT NULL REFERENCES viewer_set(id),
  scope_work_id TEXT NOT NULL REFERENCES media_work(id),
  target_work_id TEXT REFERENCES media_work(id),
  target_source_media_id TEXT REFERENCES source_media(id),
  edition_id TEXT REFERENCES media_edition(id),
  timeline_id TEXT REFERENCES playback_timeline(id),
  position_ms INTEGER CHECK(position_ms >= 0),
  updated_at_ms INTEGER NOT NULL,
  last_transition_id TEXT NOT NULL REFERENCES resume_pointer_transition(id),
  PRIMARY KEY(viewer_set_id,scope_work_id),
  CHECK(target_work_id IS NOT NULL OR target_source_media_id IS NOT NULL)
) STRICT, WITHOUT ROWID;

CREATE TABLE offer_observation (
  evidence_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  source_name TEXT NOT NULL,
  source_offer_key TEXT NOT NULL,
  service_id TEXT NOT NULL REFERENCES service(id),
  entitlement_context_id TEXT REFERENCES entitlement_context(id),
  source_media_id TEXT REFERENCES source_media(id),
  work_id TEXT REFERENCES media_work(id),
  edition_id TEXT REFERENCES media_edition(id),
  region TEXT NOT NULL CHECK(length(region)=2),
  offer_type TEXT NOT NULL CHECK(offer_type IN ('subscription','free','ads','rent','buy','addon','local','unknown')),
  availability_evidence TEXT NOT NULL CHECK(availability_evidence IN ('positive','negative','unknown','expired','removed')),
  tier_requirement TEXT,
  addon_requirement TEXT,
  price_minor_units INTEGER CHECK(price_minor_units>=0),
  currency TEXT CHECK(currency IS NULL OR length(currency)=3),
  direct_url TEXT,
  observed_at_ms INTEGER NOT NULL,
  received_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER,
  provenance_json TEXT NOT NULL CHECK(json_valid(provenance_json)),
  supersedes_id TEXT REFERENCES offer_observation(id),
  CHECK(source_media_id IS NOT NULL OR work_id IS NOT NULL),
  CHECK((price_minor_units IS NULL AND currency IS NULL) OR (price_minor_units IS NOT NULL AND currency IS NOT NULL))
) STRICT;
CREATE INDEX offer_by_work_region ON offer_observation(work_id,region,service_id,observed_at_ms DESC);
CREATE INDEX offer_by_source_key ON offer_observation(source_name,source_offer_key,evidence_seq DESC);
CREATE INDEX offer_by_source_media ON offer_observation(source_media_id,region,observed_at_ms DESC);
CREATE TABLE catalog_cache (
  cache_key TEXT PRIMARY KEY,
  source_name TEXT NOT NULL,
  fetched_at_ms INTEGER NOT NULL,
  fresh_until_ms INTEGER NOT NULL,
  retention_until_ms INTEGER,
  response_json TEXT NOT NULL CHECK(json_valid(response_json))
) STRICT;
CREATE INDEX catalog_cache_expiry ON catalog_cache(fresh_until_ms);
CREATE TABLE catalog_refresh_state (
  source_name TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  last_success_at_ms INTEGER,
  next_due_at_ms INTEGER NOT NULL,
  continuation_json TEXT CHECK(continuation_json IS NULL OR json_valid(continuation_json)),
  state TEXT NOT NULL CHECK(state IN ('idle','running','backoff','quota_exhausted','auth_required','failed')),
  diagnostics_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(diagnostics_json)),
  PRIMARY KEY(source_name,scope_key)
) STRICT, WITHOUT ROWID;
CREATE TABLE catalog_quota_window (
  source_name TEXT NOT NULL,
  window_start_at_ms INTEGER NOT NULL,
  window_end_at_ms INTEGER NOT NULL CHECK(window_end_at_ms > window_start_at_ms),
  credits_reserved INTEGER NOT NULL DEFAULT 0 CHECK(credits_reserved >= 0),
  configured_credit_limit INTEGER NOT NULL CHECK(configured_credit_limit>=0),
  PRIMARY KEY(source_name,window_start_at_ms),
  CHECK(credits_reserved<=configured_credit_limit)
) STRICT, WITHOUT ROWID;
CREATE TABLE watchlist_entry (
  viewer_set_id TEXT NOT NULL REFERENCES viewer_set(id),
  work_id TEXT NOT NULL REFERENCES media_work(id),
  added_at_ms INTEGER NOT NULL,
  sort_order INTEGER,
  PRIMARY KEY(viewer_set_id,work_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE review_offer (
  id TEXT PRIMARY KEY,
  launch_id TEXT NOT NULL UNIQUE REFERENCES launch_session(id),
  work_id TEXT NOT NULL REFERENCES media_work(id),
  offered_at_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('offered','dismissed','closed')),
  policy_version TEXT NOT NULL
) STRICT;
CREATE TABLE review_milestone (
  viewer_id TEXT NOT NULL REFERENCES viewer(id),
  work_id TEXT NOT NULL REFERENCES media_work(id),
  milestone_key TEXT NOT NULL,
  offer_id TEXT REFERENCES review_offer(id),
  reached_at_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('eligible','offered','dismissed','reviewed','coalesced')),
  PRIMARY KEY(viewer_id,work_id,milestone_key)
) STRICT, WITHOUT ROWID;
CREATE TABLE review_session (
  id TEXT PRIMARY KEY,
  viewer_id TEXT NOT NULL REFERENCES viewer(id),
  work_id TEXT NOT NULL REFERENCES media_work(id),
  edition_id TEXT REFERENCES media_edition(id),
  offer_id TEXT REFERENCES review_offer(id),
  launch_id TEXT REFERENCES launch_session(id),
  viewing_session_id TEXT REFERENCES viewing_session(id),
  initiation TEXT NOT NULL CHECK(initiation IN ('automatic','manual')),
  context_json TEXT NOT NULL CHECK(json_valid(context_json)),
  started_at_ms INTEGER NOT NULL,
  finished_at_ms INTEGER,
  status TEXT NOT NULL CHECK(status IN ('active','completed','abandoned'))
) STRICT;
CREATE INDEX review_by_viewer_work ON review_session(viewer_id,work_id,started_at_ms DESC);
CREATE TABLE rating_event (
  ledger_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  review_session_id TEXT NOT NULL REFERENCES review_session(id),
  viewer_id TEXT NOT NULL REFERENCES viewer(id),
  work_id TEXT NOT NULL REFERENCES media_work(id),
  edition_id TEXT REFERENCES media_edition(id),
  category TEXT NOT NULL CHECK(category IN ('liked','neutral','disliked')),
  occurred_at_ms INTEGER NOT NULL,
  context_json TEXT NOT NULL CHECK(json_valid(context_json))
) STRICT;
CREATE INDEX rating_by_viewer_work ON rating_event(viewer_id,work_id,ledger_seq DESC);
CREATE TABLE comparison_presentation (
  id TEXT PRIMARY KEY,
  review_session_id TEXT NOT NULL REFERENCES review_session(id),
  ordinal INTEGER NOT NULL CHECK(ordinal>=1),
  left_work_id TEXT NOT NULL REFERENCES media_work(id),
  left_edition_id TEXT REFERENCES media_edition(id),
  right_work_id TEXT NOT NULL REFERENCES media_work(id),
  right_edition_id TEXT REFERENCES media_edition(id),
  category TEXT NOT NULL CHECK(category IN ('liked','neutral','disliked')),
  pool_kind TEXT NOT NULL CHECK(pool_kind IN ('movie','series')),
  presented_at_ms INTEGER NOT NULL,
  policy_version TEXT NOT NULL,
  UNIQUE(review_session_id,ordinal)
) STRICT;
CREATE TABLE pairwise_comparison (
  ledger_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  presentation_id TEXT NOT NULL UNIQUE REFERENCES comparison_presentation(id),
  viewer_id TEXT NOT NULL REFERENCES viewer(id),
  outcome TEXT NOT NULL CHECK(outcome IN ('left','right','skip','unsuitable')),
  occurred_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX comparison_by_viewer_order ON pairwise_comparison(viewer_id,ledger_seq DESC);

CREATE TABLE model_version (
  id TEXT PRIMARY KEY,
  viewer_id TEXT NOT NULL REFERENCES viewer(id),
  media_kind TEXT NOT NULL CHECK(media_kind IN ('movie','series')),
  algorithm_version TEXT NOT NULL,
  feature_schema_version TEXT NOT NULL,
  as_of_ms INTEGER NOT NULL,
  evidence_digest TEXT NOT NULL,
  parameters_json TEXT NOT NULL CHECK(json_valid(parameters_json)),
  vocabulary_json TEXT NOT NULL CHECK(json_valid(vocabulary_json)),
  fit_json TEXT NOT NULL CHECK(json_valid(fit_json)),
  diagnostics_json TEXT NOT NULL CHECK(json_valid(diagnostics_json)),
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX model_by_viewer_version ON model_version(viewer_id,media_kind,created_at_ms DESC);
CREATE TABLE model_evaluation (
  id TEXT PRIMARY KEY,
  model_version_id TEXT REFERENCES model_version(id),
  algorithm_version TEXT NOT NULL,
  evaluation_at_ms INTEGER NOT NULL,
  split_json TEXT NOT NULL CHECK(json_valid(split_json)),
  metrics_json TEXT NOT NULL CHECK(json_valid(metrics_json))
) STRICT;

-- Raw evidence tables are append-only by application contract. Use explicit corrected records
-- instead of UPDATE/DELETE. These two essential source ledgers additionally reject accidental
-- mutations; a future user-authorized privacy purge must use a separately specified migration/
-- clean-database export path, not disable guards in ordinary ingestion.
CREATE TRIGGER playback_event_no_update BEFORE UPDATE ON playback_event BEGIN SELECT RAISE(ABORT,'playback_event is append-only'); END;
CREATE TRIGGER playback_event_no_delete BEFORE DELETE ON playback_event BEGIN SELECT RAISE(ABORT,'playback_event is append-only'); END;
CREATE TRIGGER correction_no_update BEFORE UPDATE ON correction BEGIN SELECT RAISE(ABORT,'correction is append-only'); END;
CREATE TRIGGER correction_no_delete BEFORE DELETE ON correction BEGIN SELECT RAISE(ABORT,'correction is append-only'); END;

INSERT INTO schema_migration(version,name,applied_at_ms) VALUES(1,'001_core_schema',CAST(strftime('%s','now') AS INTEGER)*1000);
PRAGMA user_version = 1;
COMMIT;
