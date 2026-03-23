'use strict';

const express  = require('express');
const bcrypt   = require('bcrypt');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { query } = require('../db/pool');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} = require('../utils/jwt');

const router = express.Router();

// -----------------------------------------------------------------------
// POST /api/auth/login
// Body: { identity, password, role }
//   identity = matric number (student) or staff_id (lecturer)
//   role     = 'student' | 'lecturer'
// -----------------------------------------------------------------------
router.post(
  '/login',
  [
    body('identity').trim().notEmpty().withMessage('Identity is required.'),
    body('password').notEmpty().withMessage('Password is required.'),
    body('role').isIn(['student', 'lecturer']).withMessage('role must be student or lecturer.'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { identity, password, role } = req.body;

    try {
      let userRow;

      if (role === 'student') {
        const result = await query(
          `SELECT s.id, s.student_id AS sub_id, s.full_name, s.password_hash,
                  s.department_id, s.level, d.name AS department
           FROM students s
           LEFT JOIN departments d ON d.id = s.department_id
           WHERE s.student_id = $1`,
          [identity]
        );
        userRow = result.rows[0];
      } else {
        const result = await query(
          `SELECT l.id, l.staff_id AS sub_id, l.full_name, l.password_hash,
                  l.department_id, d.name AS department
           FROM lecturers l
           LEFT JOIN departments d ON d.id = l.department_id
           WHERE l.staff_id = $1`,
          [identity]
        );
        userRow = result.rows[0];
      }

      if (!userRow) {
        // Generic message — don't reveal whether ID or password was wrong
        return res.status(401).json({ success: false, message: 'Invalid credentials.' });
      }

      const passwordMatch = await bcrypt.compare(password, userRow.password_hash);
      if (!passwordMatch) {
        return res.status(401).json({ success: false, message: 'Invalid credentials.' });
      }

      // Build tokens
      const tokenPayload = {
        sub:  userRow.sub_id,
        role,
        name: userRow.full_name,
      };
      const accessToken  = signAccessToken(tokenPayload);
      const refreshToken = signRefreshToken({ sub: userRow.sub_id, role });

      // Persist refresh token
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);
      await query(
        `INSERT INTO refresh_tokens (token, user_id, user_role, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [refreshToken, userRow.id, role, expiresAt]
      );

      // Build profile object (student gets extra fields)
      const profile = {
        id:         userRow.sub_id,
        name:       userRow.full_name,
        role,
        department: userRow.department || null,
      };
      if (role === 'student') {
        profile.level = userRow.level;
      }

      return res.json({
        success: true,
        accessToken,
        refreshToken,
        profile,
      });

    } catch (err) {
      console.error('[auth/login]', err);
      return res.status(500).json({ success: false, message: 'Server error during login.' });
    }
  }
);

// -----------------------------------------------------------------------
// POST /api/auth/refresh
// Body: { refreshToken }
// -----------------------------------------------------------------------
router.post('/refresh', async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return res.status(400).json({ success: false, message: 'refreshToken required.' });
  }

  try {
    const decoded = verifyRefreshToken(refreshToken);

    // Check token still exists in DB (allows server-side revocation)
    const result = await query(
      `SELECT id, expires_at FROM refresh_tokens WHERE token = $1`,
      [refreshToken]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Refresh token revoked or unknown.' });
    }
    if (new Date(result.rows[0].expires_at) < new Date()) {
      return res.status(401).json({ success: false, message: 'Refresh token expired. Please log in again.' });
    }

    // Issue new access token
    const newAccessToken = signAccessToken({
      sub:  decoded.sub,
      role: decoded.role,
    });

    return res.json({ success: true, accessToken: newAccessToken });

  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid refresh token.' });
  }
});

// -----------------------------------------------------------------------
// POST /api/auth/logout
// Invalidates the refresh token
// -----------------------------------------------------------------------
router.post('/logout', async (req, res) => {
  const { refreshToken } = req.body;
  if (refreshToken) {
    await query(`DELETE FROM refresh_tokens WHERE token = $1`, [refreshToken]).catch(() => {});
  }
  return res.json({ success: true, message: 'Logged out.' });
});

module.exports = router;
