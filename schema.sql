-- =============================================================
-- Attendance System — PostgreSQL Schema
-- =============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";  -- for gen_random_uuid()

-- -------------------------------------------------------------
-- departments
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(120) NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -------------------------------------------------------------
-- lecturers
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lecturers (
    id            SERIAL PRIMARY KEY,
    staff_id      VARCHAR(40)  NOT NULL UNIQUE,
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,   -- bcrypt
    department_id INT REFERENCES departments(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -------------------------------------------------------------
-- students
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
    id            SERIAL PRIMARY KEY,
    student_id    VARCHAR(40)  NOT NULL UNIQUE,   -- matric number
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,           -- bcrypt
    department_id INT REFERENCES departments(id),
    level         VARCHAR(10)  NOT NULL,           -- e.g. "300"
    card_number   VARCHAR(60),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -------------------------------------------------------------
-- sessions  (one per lecture)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
    id               SERIAL PRIMARY KEY,
    session_id       VARCHAR(20)  NOT NULL UNIQUE,   -- e.g. "ABX72J"
    lecturer_id      INT NOT NULL REFERENCES lecturers(id),
    course_code      VARCHAR(20)  NOT NULL,
    course_name      VARCHAR(120) NOT NULL,
    department_id    INT REFERENCES departments(id),
    level            VARCHAR(10)  NOT NULL,
    latitude         DOUBLE PRECISION NOT NULL,
    longitude        DOUBLE PRECISION NOT NULL,
    geofence_radius  DOUBLE PRECISION NOT NULL DEFAULT 50,
    link_enabled     BOOLEAN NOT NULL DEFAULT TRUE,
    attendance_link  TEXT,
    active           BOOLEAN NOT NULL DEFAULT TRUE,
    duration_minutes INT NOT NULL DEFAULT 60,
    started_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at         TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sessions_active ON sessions(active);
CREATE INDEX IF NOT EXISTS idx_sessions_dept   ON sessions(department_id, level, active);

-- -------------------------------------------------------------
-- attendance_records
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance_records (
    id           SERIAL PRIMARY KEY,
    session_id   VARCHAR(20) NOT NULL REFERENCES sessions(session_id),
    student_id   VARCHAR(40) NOT NULL REFERENCES students(student_id),
    method       VARCHAR(20) NOT NULL DEFAULT 'PHONE_LINK', -- PHONE_LINK | NFC | FINGERPRINT | MANUAL
    marks        INT NOT NULL DEFAULT 1,
    student_lat  DOUBLE PRECISION,
    student_lon  DOUBLE PRECISION,
    distance_m   DOUBLE PRECISION,   -- metres from classroom at mark time
    marked_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (session_id, student_id)   -- duplicate prevention
);

CREATE INDEX IF NOT EXISTS idx_att_session ON attendance_records(session_id);
CREATE INDEX IF NOT EXISTS idx_att_student ON attendance_records(student_id);

-- -------------------------------------------------------------
-- refresh_tokens  (for JWT refresh)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id          SERIAL PRIMARY KEY,
    token       TEXT NOT NULL UNIQUE,
    user_id     INT  NOT NULL,
    user_role   VARCHAR(20) NOT NULL,   -- 'student' | 'lecturer'
    expires_at  TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
