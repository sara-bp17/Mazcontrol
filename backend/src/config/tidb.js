const mysql = require('mysql2/promise');
console.log("HOST:", process.env.TIDB_HOST);
console.log("PORT:", process.env.TIDB_PORT);
console.log("USER:", process.env.TIDB_USER);
console.log("DATABASE:", process.env.TIDB_DATABASE);
const pool = mysql.createPool({
  host: process.env.TIDB_HOST,
  port: process.env.TIDB_PORT,
  user: process.env.TIDB_USER,
  password: process.env.TIDB_PASSWORD,
  database: process.env.TIDB_DATABASE,
  ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
  waitForConnections: true,
  connectionLimit: 10,
  connectTimeout: 10000
});

module.exports = pool;