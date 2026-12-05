const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mysql = require('mysql2/promise');

const config = (extra = {}) => ({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  dateStrings: true, // DATE columns come back as 'YYYY-MM-DD'
  ...extra,
});
const DB_NAME = process.env.DB_NAME || 'evdone';

module.exports = { config, DB_NAME, createPool: () => mysql.createPool(config({ database: DB_NAME, connectionLimit: 10 })), mysql };
