const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME,
  port: process.env.DB_PORT || 3306,
  charset: 'utf8mb4',
  // DATE/DATETIME chegam como texto ("2026-11-21"), sem conversao de fuso.
  dateStrings: true,
  waitForConnections: true,
  connectionLimit: 10
});

module.exports = pool;
