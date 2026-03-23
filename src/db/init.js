'use strict';

const fs   = require('fs');
const path = require('path');
const { Pool } = require('pg');
require('dotenv').config();

const sslEnabled = String(process.env.DB_SSL || '').toLowerCase() === 'true';

function quoteIdentifier(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function getDbBaseConfig() {
  const baseConfig = {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  };

  if (sslEnabled) {
    baseConfig.ssl = { rejectUnauthorized: false };
  }

  return baseConfig;
}

async function ensureDatabaseExists(dbName) {
  const baseConfig = getDbBaseConfig();
  const maintenanceDb = process.env.DB_MAINTENANCE_DB || 'postgres';
  const adminPool = new Pool({ ...baseConfig, database: maintenanceDb });

  try {
    const { rowCount } = await adminPool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbName]
    );

    if (rowCount === 0) {
      await adminPool.query(`CREATE DATABASE ${quoteIdentifier(dbName)}`);
      console.log(`Database created: ${dbName}`);
    }
  } finally {
    await adminPool.end();
  }
}

async function init() {
  const dbName = process.env.DB_NAME || 'attendance_db';
  const schemaPath = path.join(__dirname, '..', '..', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const usingConnectionString = Boolean(process.env.DATABASE_URL);

  let pool;
  if (usingConnectionString) {
    const poolConfig = { connectionString: process.env.DATABASE_URL };
    if (sslEnabled) {
      poolConfig.ssl = { rejectUnauthorized: false };
    }
    pool = new Pool(poolConfig);
  } else {
    const baseConfig = getDbBaseConfig();
    await ensureDatabaseExists(dbName);
    pool = new Pool({ ...baseConfig, database: dbName });
  }

  console.log('Running schema.sql …');
  try {
    await pool.query(sql);
    console.log('Database initialised successfully.');
  } finally {
    await pool.end();
  }
}

init().catch((err) => {
  console.error('DB init failed:', err.message);
  process.exit(1);
});
