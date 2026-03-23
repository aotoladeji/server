'use strict';

const express = require('express');
const { body, param, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../db/pool');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Generate a short random session ID like "ABX72J"
function generateSessionId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

// -----------------------------------------------------------------------
// POST /api/sessions
// Lecturer creates a new session.
// Body: { courseCode, courseName, level, latitude, longitude,
//         geofenceRadius?, durationMinutes?, linkEnabled? }
// -----------------------------------------------------------------------
router.post(
  '/',
  requireAuth,
  requireRole('lecturer'),
  [
    body('courseCode').trim().notEmpty(),
    body('courseName').trim().notEmpty(),
    body('level').trim().notEmpty(),
    body('latitude').isFloat({ min: -90, max: 90 }),
    body('longitude').isFloat({ min: -180, max: 180 }),
    body('geofenceRadius').optional().isFloat({ min: 10, max: 500 }),
    body('durationMinutes').optional().isInt({ min: 5, max: 480 }),
    body('linkEnabled').optional().isBoolean(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const {
      courseCode,
      courseName,
      level,
      latitude,
      longitude,
      geofenceRadius  = 50,
      durationMinutes = 60,
      linkEnabled     = true,
    } = req.body;

    try {
      // Resolve lecturer's department_id
      const lecRow = await query(
        `SELECT id, department_id FROM lecturers WHERE staff_id = $1`,
        [req.user.sub]
      );
      if (lecRow.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Lecturer not found.' });
      }
      const lecturer    = lecRow.rows[0];
      const departmentId = lecturer.department_id;

      // Generate unique session ID (retry on collision)
      let sessionId;
      let attempts = 0;
      do {
        sessionId = generateSessionId();
        const existing = await query(
          `SELECT id FROM sessions WHERE session_id = $1`, [sessionId]
        );
        if (existing.rows.length === 0) break;
        attempts++;
      } while (attempts < 10);

      // Build the attendance link token
      const token = uuidv4().replace(/-/g, '').slice(0, 8);
      // NOTE: The tablet app will substitute its own IP/port.
      // The server stores a canonical placeholder; the tablet overwrites
      // attendanceLink with its LAN address after receiving this response.
      const attendanceLink = `/attend/${sessionId}-${token}`;

      const result = await query(
        `INSERT INTO sessions
           (session_id, lecturer_id, course_code, course_name,
            department_id, level, latitude, longitude,
            geofence_radius, link_enabled, attendance_link,
            active, duration_minutes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,$12)
         RETURNING *`,
        [
          sessionId, lecturer.id, courseCode, courseName,
          departmentId, level, latitude, longitude,
          geofenceRadius, linkEnabled, attendanceLink,
          durationMinutes,
        ]
      );

      return res.status(201).json({ success: true, session: result.rows[0] });

    } catch (err) {
      console.error('[sessions/create]', err);
      return res.status(500).json({ success: false, message: 'Failed to create session.' });
    }
  }
);

// -----------------------------------------------------------------------
// GET /api/sessions/active
// Student: returns active sessions matching their department + level.
// Lecturer: returns all their own active sessions.
// -----------------------------------------------------------------------
router.get('/active', requireAuth, async (req, res) => {
  try {
    let result;

    if (req.user.role === 'student') {
      // Get student's department_id and level
      const stuRow = await query(
        `SELECT department_id, level FROM students WHERE student_id = $1`,
        [req.user.sub]
      );
      if (stuRow.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Student not found.' });
      }
      const { department_id, level } = stuRow.rows[0];

      result = await query(
        `SELECT s.session_id, s.course_code, s.course_name,
                s.latitude, s.longitude, s.geofence_radius,
                s.duration_minutes, s.started_at, s.attendance_link,
                s.link_enabled, s.level,
                d.name AS department,
                l.full_name AS lecturer_name,
                -- has this student already marked?
                EXISTS (
                  SELECT 1 FROM attendance_records ar
                  WHERE ar.session_id = s.session_id
                    AND ar.student_id = $1
                ) AS already_marked
         FROM sessions s
         JOIN lecturers l ON l.id = s.lecturer_id
         LEFT JOIN departments d ON d.id = s.department_id
         WHERE s.active = TRUE
           AND s.department_id = $2
           AND s.level = $3
         ORDER BY s.started_at DESC`,
        [req.user.sub, department_id, level]
      );

    } else {
      // Lecturer: see their own sessions
      const lecRow = await query(
        `SELECT id FROM lecturers WHERE staff_id = $1`, [req.user.sub]
      );
      if (lecRow.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Lecturer not found.' });
      }
      result = await query(
        `SELECT s.*,
                d.name AS department,
                (SELECT COUNT(*) FROM attendance_records ar WHERE ar.session_id = s.session_id) AS marked_count
         FROM sessions s
         LEFT JOIN departments d ON d.id = s.department_id
         WHERE s.active = TRUE AND s.lecturer_id = $1
         ORDER BY s.started_at DESC`,
        [lecRow.rows[0].id]
      );
    }

    return res.json({ success: true, sessions: result.rows });

  } catch (err) {
    console.error('[sessions/active]', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch sessions.' });
  }
});

// -----------------------------------------------------------------------
// GET /api/sessions/:sessionId
// Get a single session's details (auth required).
// -----------------------------------------------------------------------
router.get('/:sessionId', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT s.*, d.name AS department, l.full_name AS lecturer_name
       FROM sessions s
       JOIN lecturers l ON l.id = s.lecturer_id
       LEFT JOIN departments d ON d.id = s.department_id
       WHERE s.session_id = $1`,
      [req.params.sessionId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Session not found.' });
    }
    return res.json({ success: true, session: result.rows[0] });
  } catch (err) {
    console.error('[sessions/get]', err);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// -----------------------------------------------------------------------
// PATCH /api/sessions/:sessionId/end
// Lecturer ends a session.
// -----------------------------------------------------------------------
router.patch(
  '/:sessionId/end',
  requireAuth,
  requireRole('lecturer'),
  async (req, res) => {
    try {
      // Verify ownership
      const result = await query(
        `UPDATE sessions
         SET active = FALSE, ended_at = NOW()
         WHERE session_id = $1
           AND lecturer_id = (SELECT id FROM lecturers WHERE staff_id = $2)
         RETURNING session_id`,
        [req.params.sessionId, req.user.sub]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Session not found or not yours.' });
      }
      return res.json({ success: true, message: 'Session ended.' });
    } catch (err) {
      console.error('[sessions/end]', err);
      return res.status(500).json({ success: false, message: 'Server error.' });
    }
  }
);

// -----------------------------------------------------------------------
// GET /api/sessions/:sessionId/roster
// Lecturer sees who has marked attendance.
// -----------------------------------------------------------------------
router.get(
  '/:sessionId/roster',
  requireAuth,
  requireRole('lecturer'),
  async (req, res) => {
    try {
      const result = await query(
        `SELECT ar.student_id, s.full_name, s.level,
                ar.method, ar.marks, ar.distance_m, ar.marked_at
         FROM attendance_records ar
         JOIN students s ON s.student_id = ar.student_id
         WHERE ar.session_id = $1
         ORDER BY ar.marked_at ASC`,
        [req.params.sessionId]
      );
      return res.json({ success: true, roster: result.rows, count: result.rows.length });
    } catch (err) {
      console.error('[sessions/roster]', err);
      return res.status(500).json({ success: false, message: 'Server error.' });
    }
  }
);

module.exports = router;
