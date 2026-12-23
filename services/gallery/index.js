const express = require('express');
const http = require('http');
const mqtt = require('mqtt');
const { WebSocketServer } = require('ws');
const { pool, initDb } = require('./db');
const { initBucket, get } = require('./storage');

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
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'gallery' }));

app.get('/api/gallery/:code', async (req, res) => {
  try {
    const check = await fetch(`${EVENT_URL}/internal/events/${encodeURIComponent(req.params.code)}`);
    if (check.status === 404) return res.status(401).json({ error: 'Kode acara tidak valid' });
    if (!check.ok) return res.status(502).json({ error: 'Event service bermasalah' });
    const event = await check.json();
    const [photos] = await pool.query(
      "SELECT id, guest_name AS guestName FROM media WHERE event_code = ? AND status = 'ready' ORDER BY id DESC",
      [req.params.code]
    );
    res.json({ name: event.name, photos });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat galeri' });
  }
});

app.get('/api/gallery/:code/:size/:id', async (req, res) => {
  const { code, size, id } = req.params;
  if (!['thumb', 'full'].includes(size)) return res.status(404).end();
  const [rows] = await pool.query("SELECT id FROM media WHERE id = ? AND event_code = ? AND status = 'ready'", [id, code]);
  if (!rows[0]) return res.status(404).end();
  try {
    const object = await get(`${size}/${rows[0].id}`);
    res.type('jpeg');
    object.Body.pipe(res);
  } catch {
    res.status(404).end();
  }
});

wss.on('connection', (socket, req) => {
  socket.code = new URL(req.url, 'http://x').searchParams.get('code');
});

Promise.all([initDb(SCHEMA), initBucket()]).then(() => {
  const broker = mqtt.connect(process.env.MQTT_URL || 'mqtt://mosquitto:1883');
  broker.on('connect', () => broker.subscribe('media/processed', { qos: 1 }));
  // Pesan MQTT diteruskan ke browser lewat WebSocket.
  broker.on('message', (topic, message) => {
    const { id, code } = JSON.parse(message);
    for (const socket of wss.clients) {
      if (socket.code === code && socket.readyState === 1) socket.send(JSON.stringify({ id }));
    }
  });
  server.listen(3000, () => console.log('gallery-service di port 3000'));
});
