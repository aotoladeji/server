'use strict';

require('dotenv').config();
const express    = require('express');
const helmet     = require('helmet');
const cors       = require('cors');
const rateLimit  = require('express-rate-limit');

const authRoutes       = require('./routes/auth');
const sessionsRoutes   = require('./routes/sessions');
const attendanceRoutes = require('./routes/attendance');

const app  = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

// -----------------------------------------------------------------------
// Security middleware
// -----------------------------------------------------------------------
app.use(helmet());
app.use(cors({
  origin: '*',   // tighten in production to your domain
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting — prevent brute-force on login
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  message: { success: false, message: 'Too many login attempts. Try again in 15 minutes.' },
});

// Attendance marking limiter — prevent spam
const attendLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  message: { success: false, message: 'Too many requests. Please wait a moment.' },
});

// -----------------------------------------------------------------------
// Body parser
// -----------------------------------------------------------------------
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: false }));

// -----------------------------------------------------------------------
// Routes
// -----------------------------------------------------------------------
app.use('/api/auth',       loginLimiter,  authRoutes);
app.use('/api/sessions',                  sessionsRoutes);
app.use('/api/attendance', attendLimiter, attendanceRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.method} ${req.path} not found.` });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('[Unhandled error]', err);
  res.status(500).json({ success: false, message: 'Internal server error.' });
});

// -----------------------------------------------------------------------
// Start
// -----------------------------------------------------------------------
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Attendance server running on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
});

module.exports = app;
