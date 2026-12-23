const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool, initDb } = require('./db');

const SECRET = process.env.JWT_SECRET;
const app = express();
app.use(express.json());

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'auth' }));

app.post('/api/auth/register', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Email wajib diisi dan password minimal 6 karakter' });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    await pool.query('INSERT INTO users (email, password_hash) VALUES (?, ?)', [email, hash]);
    res.status(201).json({ message: 'Akun dibuat' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email sudah terdaftar' });
    console.error(err);
    res.status(500).json({ error: 'Gagal membuat akun' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [String(email)]);
  if (!rows[0] || !(await bcrypt.compare(String(password), rows[0].password_hash))) {
    return res.status(401).json({ error: 'Email atau password salah' });
  }
  const token = jwt.sign({ uid: rows[0].id, email: rows[0].email }, SECRET, { expiresIn: '8h' });
  res.json({ token });
});

// Dipanggil oleh middleware ForwardAuth milik Traefik.
app.all('/api/auth/verify', (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    const data = jwt.verify(token, SECRET);
    res.set('X-User-Id', String(data.uid)).status(200).end();
  } catch {
    res.status(401).json({ error: 'Token tidak valid. Silakan login.' });
  }
});

initDb(`CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL
)`).then(() => app.listen(3000, () => console.log('auth-service di port 3000')));
