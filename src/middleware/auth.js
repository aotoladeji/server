'use strict';

const { verifyAccessToken } = require('../utils/jwt');

/**
 * Middleware: require a valid JWT access token.
 * Attaches { sub, role, name } to req.user.
 */
function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Missing or invalid Authorization header.' });
  }

  const token = authHeader.slice(7);
  try {
    req.user = verifyAccessToken(token);
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Access token expired. Please refresh.', expired: true });
    }
    return res.status(401).json({ success: false, message: 'Invalid access token.' });
  }
}

/**
 * Middleware: require a specific role ('student' or 'lecturer').
 */
function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      return res.status(403).json({ success: false, message: `Access denied. ${role} role required.` });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
