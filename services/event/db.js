const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql',
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 5,
});

// MySQL bisa lebih lambat siap daripada service, jadi dicoba berulang.
async function initDb(sql) {
  for (;;) {
    try {
      if (sql) await pool.query(sql);
      else await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.log('Menunggu database:', err.code || err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

module.exports = { pool, initDb };
