const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { pool, initDb } = require('./db');

const BASE_URL = process.env.BASE_URL || 'http://localhost';
const app = express();
app.use(express.json());

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'event' }));

async function withQr(event) {
  const link = `${BASE_URL}/guest.html?code=${event.code}`;
  return { ...event, link, qr: await QRCode.toDataURL(link) };
}

// Header X-User-Id diisi Traefik setelah token lolos ForwardAuth.
app.post('/api/events', async (req, res) => {
  const userId = req.headers['x-user-id'];
  const name = String((req.body || {}).name || '').trim().slice(0, 100);
  const quota = Number((req.body || {}).quota || 5);
  if (!userId) return res.status(401).json({ error: 'Belum login' });
  if (!name || !Number.isInteger(quota) || quota < 1 || quota > 50) {
    return res.status(400).json({ error: 'Nama acara wajib diisi, kuota 1 sampai 50' });
  }
  const code = crypto.randomBytes(4).toString('hex');
  await pool.query('INSERT INTO events (user_id, code, name, quota) VALUES (?, ?, ?, ?)', [userId, code, name, quota]);
  res.status(201).json(await withQr({ code, name, quota }));
});

app.get('/api/events', async (req, res) => {
  const [rows] = await pool.query('SELECT code, name, quota FROM events WHERE user_id = ? ORDER BY id DESC', [
    req.headers['x-user-id'] || 0,
  ]);
  res.json(await Promise.all(rows.map(withQr)));
});

// Hanya untuk service lain di jaringan Docker (tidak diarahkan oleh Traefik).
app.get('/internal/events/:code', async (req, res) => {
  const [rows] = await pool.query('SELECT code, name, quota FROM events WHERE code = ?', [req.params.code]);
  if (!rows[0]) return res.status(404).json({ error: 'Acara tidak ditemukan' });
  res.json(rows[0]);
});

initDb(`CREATE TABLE IF NOT EXISTS events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  code CHAR(8) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  quota INT NOT NULL
)`).then(() => app.listen(3000, () => console.log('event-service di port 3000')));
