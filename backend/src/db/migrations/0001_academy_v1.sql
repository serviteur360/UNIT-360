CREATE TABLE academy_admins (
  user_id TEXT PRIMARY KEY,
  assigned_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (assigned_by) REFERENCES users(id)
);

CREATE TABLE academy_courses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  price REAL NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','published','archived')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE academy_cohorts (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  name TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','active','completed','archived')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (course_id) REFERENCES academy_courses(id)
);

CREATE TABLE academy_course_managers (
  course_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  assigned_by TEXT,
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (course_id,user_id),
  FOREIGN KEY (course_id) REFERENCES academy_courses(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (assigned_by) REFERENCES users(id)
);

CREATE TABLE academy_course_trainers (
  course_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  assigned_by TEXT,
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (course_id,user_id),
  FOREIGN KEY (course_id) REFERENCES academy_courses(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (assigned_by) REFERENCES users(id)
);

CREATE TABLE academy_modules (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (course_id) REFERENCES academy_courses(id)
);

CREATE TABLE academy_lessons (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT,
  visibility TEXT NOT NULL DEFAULT 'enrolled'
    CHECK (visibility IN ('public','enrolled','restricted')),
  weight REAL NOT NULL DEFAULT 1 CHECK (weight > 0),
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','published','archived')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (module_id) REFERENCES academy_modules(id)
);

CREATE TABLE academy_lesson_resources (
  id TEXT PRIMARY KEY,
  lesson_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT,
  storage_key TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (lesson_id) REFERENCES academy_lessons(id),
  FOREIGN KEY (uploaded_by) REFERENCES users(id)
);

CREATE TABLE academy_enrollments (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  cohort_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','suspended','completed','cancelled')),
  enrolled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT,
  UNIQUE (course_id,user_id),
  FOREIGN KEY (course_id) REFERENCES academy_courses(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (cohort_id) REFERENCES academy_cohorts(id)
);

CREATE TABLE academy_payments (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  amount REAL NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','submitted','verified','rejected','refunded')),
  evidence_storage_key TEXT,
  submitted_at TEXT,
  verified_by TEXT,
  verified_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (enrollment_id) REFERENCES academy_enrollments(id),
  FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE academy_payment_events (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  actor_id TEXT,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (payment_id) REFERENCES academy_payments(id),
  FOREIGN KEY (actor_id) REFERENCES users(id)
);

CREATE TABLE academy_progress (
  enrollment_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started','in_progress','completed')),
  progress_percent REAL NOT NULL DEFAULT 0
    CHECK (progress_percent >= 0 AND progress_percent <= 100),
  started_at TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (enrollment_id,lesson_id),
  FOREIGN KEY (enrollment_id) REFERENCES academy_enrollments(id),
  FOREIGN KEY (lesson_id) REFERENCES academy_lessons(id)
);

CREATE TABLE academy_competencies (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  expected_outcome TEXT,
  target_level TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (course_id) REFERENCES academy_courses(id)
);

CREATE TABLE academy_competency_evidence (
  id TEXT PRIMARY KEY,
  competency_id TEXT NOT NULL,
  enrollment_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','demonstrated','not_demonstrated')),
  evidence_text TEXT,
  evidence_storage_key TEXT,
  verified_by TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (competency_id) REFERENCES academy_competencies(id),
  FOREIGN KEY (enrollment_id) REFERENCES academy_enrollments(id),
  FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE academy_practical_activities (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  cohort_id TEXT,
  title TEXT NOT NULL,
  instructions TEXT,
  related_type TEXT CHECK (related_type IN ('PME','PROJECT')),
  related_id TEXT,
  due_date TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (course_id) REFERENCES academy_courses(id),
  FOREIGN KEY (cohort_id) REFERENCES academy_cohorts(id)
);

CREATE TABLE academy_activity_submissions (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL,
  enrollment_id TEXT NOT NULL,
  submission_text TEXT,
  evidence_storage_key TEXT,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','reviewed','returned')),
  feedback TEXT,
  reviewed_by TEXT,
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TEXT,
  FOREIGN KEY (activity_id) REFERENCES academy_practical_activities(id),
  FOREIGN KEY (enrollment_id) REFERENCES academy_enrollments(id),
  FOREIGN KEY (reviewed_by) REFERENCES users(id)
);

CREATE INDEX idx_academy_courses_status
ON academy_courses(status);

CREATE INDEX idx_academy_cohorts_course
ON academy_cohorts(course_id);

CREATE INDEX idx_academy_modules_course
ON academy_modules(course_id);

CREATE INDEX idx_academy_lessons_module
ON academy_lessons(module_id);

CREATE INDEX idx_academy_enrollments_user
ON academy_enrollments(user_id);

CREATE INDEX idx_academy_enrollments_cohort
ON academy_enrollments(cohort_id);

CREATE INDEX idx_academy_payments_status
ON academy_payments(status);

CREATE INDEX idx_academy_activities_course
ON academy_practical_activities(course_id);

CREATE INDEX idx_academy_submissions_enrollment
ON academy_activity_submissions(enrollment_id);
