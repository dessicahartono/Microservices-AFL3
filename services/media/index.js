const express = require('express');
const multer = require('multer');
const mqtt = require('mqtt');
const { pool, initDb } = require('./db');
const { initBucket, put } = require('./storage');

const SCHEMA = `CREATE TABLE IF NOT EXISTS media (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_code CHAR(8) NOT NULL,
  guest_id VARCHAR(64) NOT NULL,
  guest_name VARCHAR(50) NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'processing',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (event_code, guest_id)
)`;

const EVENT_URL = process.env.EVENT_URL || 'http://event-service:3000';
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const broker = mqtt.connect(process.env.MQTT_URL || 'mqtt://mosquitto:1883');

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'media' }));

app.post('/api/media', upload.single('photo'), async (req, res) => {
  try {
    const code = String(req.body.code || '');
    const guestId = String(req.body.guestId || '').slice(0, 64);
    const guestName = String(req.body.guestName || 'Tamu').slice(0, 50);
    if (!req.file || !['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) {
      return res.status(400).json({ error: 'Kirim satu foto JPG, PNG, atau WebP' });
    }
    if (!guestId) return res.status(400).json({ error: 'guestId wajib diisi' });

    // Komunikasi antar service lewat REST API.
    const check = await fetch(`${EVENT_URL}/internal/events/${encodeURIComponent(code)}`);
    if (check.status === 404) return res.status(401).json({ error: 'Kode acara tidak valid' });
    if (!check.ok) return res.status(502).json({ error: 'Event service bermasalah' });
    const event = await check.json();

    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM media WHERE event_code = ? AND guest_id = ?',
      [code, guestId]
    );
    if (total >= event.quota) return res.status(429).json({ error: 'Jatah fotomu sudah habis' });

    const [result] = await pool.query('INSERT INTO media (event_code, guest_id, guest_name) VALUES (?, ?, ?)', [
      code,
      guestId,
      guestName,
    ]);
    const id = result.insertId;
    try {
      await put(`original/${id}`, req.file.buffer, req.file.mimetype);
    } catch (err) {
      await pool.query('DELETE FROM media WHERE id = ?', [id]);
      throw err;
    }
    // Beri tahu worker lewat MQTT.
    broker.publish('media/uploaded', JSON.stringify({ id, code }), { qos: 1 });
    res.status(202).json({ id, sisa: event.quota - total - 1 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Upload gagal' });
  }
});

app.use((err, req, res, next) => res.status(400).json({ error: 'File terlalu besar atau tidak valid' }));

Promise.all([initDb(SCHEMA), initBucket()]).then(() =>
  app.listen(3000, () => console.log('media-service di port 3000'))
);
