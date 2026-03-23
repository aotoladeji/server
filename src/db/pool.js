'use strict';

const { Pool } = require('pg');
require('dotenv').config();

const sslEnabled = String(process.env.DB_SSL || '').toLowerCase() === 'true';
const poolConfig = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      database: process.env.DB_NAME || 'attendance_db',
      user: process.env.DB_USER || 'attendance_user',
      password: process.env.DB_PASSWORD || '',
    };

if (sslEnabled) {
  poolConfig.ssl = { rejectUnauthorized: false };
}

const pool = new Pool({
  ...poolConfig,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

pool.on('error', (err) => {
  console.error('Unexpected DB pool error:', err.message);
});

// Convenience: run a parameterised query
async function query(text, params) {
  const start = Date.now();
  const result = await pool.query(text, params);
  if (process.env.NODE_ENV === 'development') {
    console.debug(`[DB] ${(Date.now() - start)}ms — ${text.slice(0, 80)}`);
  }
  return result;
}

// Convenience: get a client for transactions
async function getClient() {
  return pool.connect();
}

module.exports = { query, getClient, pool };
