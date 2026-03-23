'use strict';

const express = require('express');
const { body, validationResult } = require('express-validator');
const { query } = require('../db/pool');
const { requireAuth, requireRole } = require('../middleware/auth');
const { dualGeofenceCheck } = require('../utils/geo');

const router = express.Router();

// -----------------------------------------------------------------------
// POST /api/attendance/mark
//
// Student marks their attendance.
//
// Body:
//   sessionId     {string}   - the 6-char session ID
//   latitude      {number}   - student's GPS latitude
//   longitude     {number}   - student's GPS longitude
//   phoneApproved {boolean}  - did the phone-side geofence check pass?
//   method        {string?}  - 'PHONE_LINK' | 'PHONE_FINGERPRINT' (default: PHONE_LINK)
//
// Dual validation rule:
//   BOTH phoneApproved == true AND server-side check must pass.
//   If either fails → attendance NOT marked.
// -----------------------------------------------------------------------
router.post(
  '/mark',
  requireAuth,
  requireRole('student'),
  [
    body('sessionId').trim().notEmpty().withMessage('sessionId required.'),
    body('latitude').isFloat({ min: -90, max: 90 }).withMessage('Valid latitude required.'),
    body('longitude').isFloat({ min: -180, max: 180 }).withMessage('Valid longitude required.'),
    body('phoneApproved').isBoolean().withMessage('phoneApproved (boolean) required.'),
    body('method').optional().isIn(['PHONE_LINK', 'PHONE_FINGERPRINT']),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const {
      sessionId,
      latitude,
      longitude,
      phoneApproved,
      method = 'PHONE_FINGERPRINT',
    } = req.body;

    const studentId = req.user.sub; // from JWT

    try {
      // 1. Load session
      const sessionResult = await query(
        `SELECT * FROM sessions WHERE session_id = $1`,
        [sessionId]
      );
      if (sessionResult.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Session not found.' });
      }
      const session = sessionResult.rows[0];

      if (!session.active) {
        return res.status(410).json({ success: false, message: 'This session has ended.' });
      }

      // 2. Verify student exists
      const studentResult = await query(
        `SELECT student_id, full_name FROM students WHERE student_id = $1`,
        [studentId]
      );
      if (studentResult.rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'Student account not found. Please contact your lecturer.',
        });
      }
      const student = studentResult.rows[0];

      // 3. Dual geofence check — BOTH phone and server must approve
      const geo = dualGeofenceCheck(session, latitude, longitude, phoneApproved);

      if (!geo.allowed) {
        return res.status(403).json({
          success: false,
          message: geo.reason,
          distance: geo.distance,
          limit: Math.round(session.geofence_radius),
          geofenceFailed: true,
        });
      }

      // 4. Mark attendance (INSERT ... ON CONFLICT DO NOTHING for duplicate safety)
      const insertResult = await query(
        `INSERT INTO attendance_records
           (session_id, student_id, method, marks, student_lat, student_lon, distance_m)
         VALUES ($1, $2, $3, 1, $4, $5, $6)
         ON CONFLICT (session_id, student_id) DO NOTHING
         RETURNING id`,
        [sessionId, studentId, method, latitude, longitude, geo.distance]
      );

      if (insertResult.rows.length === 0) {
        // Conflict — already marked
        return res.status(409).json({
          success: false,
          message: 'Attendance already marked for this session.',
          duplicate: true,
        });
      }

      return res.json({
        success: true,
        message: `Attendance marked for ${student.full_name}`,
        name: student.full_name,
        distance: geo.distance,
        sessionId,
      });

    } catch (err) {
      console.error('[attendance/mark]', err);
      return res.status(500).json({ success: false, message: 'Server error marking attendance.' });
    }
  }
);

// -----------------------------------------------------------------------
// GET /api/attendance/history
// Student views their own attendance history.
// -----------------------------------------------------------------------
router.get('/history', requireAuth, requireRole('student'), async (req, res) => {
  try {
    const result = await query(
      `SELECT ar.session_id, s.course_code, s.course_name,
              ar.method, ar.marks, ar.distance_m, ar.marked_at,
              s.started_at
       FROM attendance_records ar
       JOIN sessions s ON s.session_id = ar.session_id
       WHERE ar.student_id = $1
       ORDER BY ar.marked_at DESC
       LIMIT 100`,
      [req.user.sub]
    );
    return res.json({ success: true, records: result.rows });
  } catch (err) {
    console.error('[attendance/history]', err);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
