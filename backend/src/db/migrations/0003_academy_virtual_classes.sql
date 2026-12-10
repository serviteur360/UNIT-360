CREATE TABLE academy_live_sessions (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  cohort_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  provider TEXT NOT NULL CHECK(provider IN ('zoom','teams','external')),
  provider_meeting_id TEXT,
  join_url TEXT,
  host_url TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lubumbashi',
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK(status IN ('scheduled','live','completed','cancelled')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(course_id) REFERENCES academy_courses(id),
  FOREIGN KEY(cohort_id) REFERENCES academy_cohorts(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  CHECK(ends_at > starts_at)
);

CREATE INDEX idx_academy_live_sessions_course
ON academy_live_sessions(course_id, starts_at);

CREATE TABLE academy_live_attendance (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at TEXT,
  left_at TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK(source IN ('manual','provider')),
  marked_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(session_id) REFERENCES academy_live_sessions(id),
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(marked_by) REFERENCES users(id),
  UNIQUE(session_id, user_id)
);

CREATE INDEX idx_academy_live_attendance_session
ON academy_live_attendance(session_id);
