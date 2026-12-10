PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  hiring_manager_id TEXT NOT NULL,
  competencies_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  slack_id TEXT UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('coordinator', 'panelist', 'hiring_manager')),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  competency_ids_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS candidates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role_id TEXT NOT NULL REFERENCES roles(id),
  stage TEXT NOT NULL CHECK (stage IN ('applied', 'interviewing', 'decision', 'closed'))
);

CREATE TABLE IF NOT EXISTS interviews (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES candidates(id),
  role_id TEXT NOT NULL REFERENCES roles(id),
  round TEXT NOT NULL,
  start_utc TEXT NOT NULL,
  end_utc TEXT NOT NULL,
  meeting_link TEXT,
  calendar_event_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'confirmed', 'completed', 'cancelled', 'rescheduling')),
  version INTEGER NOT NULL CHECK (version >= 1)
);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  interview_id TEXT NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id),
  rsvp TEXT NOT NULL CHECK (rsvp IN ('pending', 'accepted', 'declined')),
  focus_competency_ids_json TEXT NOT NULL,
  UNIQUE (interview_id, person_id)
);

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  interview_id TEXT NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  panelist_id TEXT NOT NULL REFERENCES people(id),
  raw_text TEXT NOT NULL,
  ratings_json TEXT NOT NULL,
  strengths_json TEXT NOT NULL,
  concerns_json TEXT NOT NULL,
  recommendation TEXT CHECK (recommendation IN ('strong_yes', 'yes', 'no', 'strong_no') OR recommendation IS NULL),
  explanation TEXT,
  flags_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('missing', 'needs_detail', 'complete')),
  follow_up_rounds INTEGER NOT NULL DEFAULT 0,
  confirmed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (interview_id, panelist_id)
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  unique_key TEXT NOT NULL UNIQUE,
  interview_id TEXT NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id),
  type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'cancelled', 'failed', 'escalated')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  action TEXT NOT NULL CHECK (action IN ('panelist_change', 'reschedule', 'cancel_interview', 'calendar_write', 'candidate_message')),
  interview_id TEXT NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  interview_version INTEGER NOT NULL,
  proposed_changes_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  notify_targets_json TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'stale', 'executing', 'completed', 'failed_pending_retry')),
  expires_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  execution_error TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  time TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_states (
  dedup_key TEXT PRIMARY KEY,
  payload_hash TEXT NOT NULL,
  last_sent_at TEXT NOT NULL
);
