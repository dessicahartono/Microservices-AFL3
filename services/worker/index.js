const mqtt = require('mqtt');
const sharp = require('sharp');
const { pool, initDb } = require('./db');
const { initBucket, put, get } = require('./storage');

const SCHEMA = `CREATE TABLE IF NOT EXISTS media (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_code CHAR(8) NOT NULL,
  guest_id VARCHAR(64) NOT NULL,
  guest_name VARCHAR(50) NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'processing',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX (event_code, guest_id)
)`;

const WATERMARK = process.env.WATERMARK || 'Galeri Acara';

async function process_(id, code) {
  const object = await get(`original/${id}`);
  const original = Buffer.from(await object.Body.transformToByteArray());

  const { data, info } = await sharp(original)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .toBuffer({ resolveWithObject: true });

  const size = Math.max(12, Math.round(info.width / 30));
  const stamp = Buffer.from(
    `<svg width="${info.width}" height="${info.height}"><text x="${info.width - size}" y="${info.height - size}"
      text-anchor="end" font-family="DejaVu Sans" font-size="${size}" fill="white" fill-opacity="0.8">${WATERMARK}</text></svg>`
  );
  const full = await sharp(data).composite([{ input: stamp }]).jpeg({ quality: 85 }).toBuffer();
  const thumb = await sharp(full).resize(400, 400, { fit: 'inside' }).jpeg({ quality: 75 }).toBuffer();

  await put(`full/${id}`, full, 'image/jpeg');
  await put(`thumb/${id}`, thumb, 'image/jpeg');
  await pool.query("UPDATE media SET status = 'ready' WHERE id = ?", [id]);
}

Promise.all([initDb(SCHEMA), initBucket()]).then(() => {
  // clientId tetap dan clean:false: pesan ditahan broker kalau worker sempat mati.
  const broker = mqtt.connect(process.env.MQTT_URL || 'mqtt://mosquitto:1883', { clientId: 'worker', clean: false });
  broker.on('connect', () => {
    broker.subscribe('media/uploaded', { qos: 1 });
    console.log('worker siap');
  });
  broker.on('message', async (topic, message) => {
    try {
      const { id, code } = JSON.parse(message);
      await process_(Number(id), code);
      broker.publish('media/processed', JSON.stringify({ id, code }), { qos: 1 });
      console.log('Foto selesai diproses:', id);
    } catch (err) {
      console.error('Gagal memproses foto:', err.message);
    }
  });
});
