# Galeri Foto Acara

Aplikasi web berbasis microservices untuk mengumpulkan foto dari tamu acara. Penyelenggara membuat acara dan membagikan kode QR, tamu mengunggah foto dari browser tanpa membuat akun, lalu foto muncul di galeri secara langsung.

Proyek ini dibuat untuk tugas **AFL-3** mata kuliah **Microservices Development**.

## Daftar Isi

- [Fitur](#fitur)
- [Arsitektur](#arsitektur)
- [Teknologi](#teknologi)
- [Menjalankan Proyek](#menjalankan-proyek)
- [Dokumentasi API](#dokumentasi-api)
- [Pengujian](#pengujian)
- [Monitoring](#monitoring)
- [Struktur Folder](#struktur-folder)
- [Pemecahan Masalah](#pemecahan-masalah)
- [Batasan](#batasan)
- [Penulis](#penulis)

## Fitur

- Registrasi dan login penyelenggara dengan JWT.
- Pembuatan acara beserta kode QR dan kuota foto per tamu.
- Unggah foto JPG, PNG, atau WebP hingga 10 MB tanpa akun.
- Pemrosesan foto di latar belakang: ubah ukuran, watermark, dan thumbnail.
- Galeri yang diperbarui secara langsung melalui WebSocket.
- Pemantauan host dan container dengan Prometheus dan Grafana.

## Arsitektur

```mermaid
flowchart LR
    Browser --> Traefik[Traefik<br/>API Gateway]

    Traefik --> Frontend
    Traefik --> Auth[auth-service]
    Traefik --> Event[event-service]
    Traefik --> Media[media-service]
    Traefik --> Gallery[gallery-service]
    Traefik -. ForwardAuth .-> Auth

    Media -- REST --> Event
    Gallery -- REST --> Event

    Media -- media/uploaded --> MQTT[Mosquitto<br/>MQTT]
    MQTT -- media/uploaded --> Worker[worker]
    Worker -- media/processed --> MQTT
    MQTT -- media/processed --> Gallery

    Auth --> MySQL[(MySQL)]
    Event --> MySQL
    Media --> MySQL
    Gallery --> MySQL
    Worker --> MySQL

    Media --> Storage[(SeaweedFS<br/>S3)]
    Worker --> Storage
    Gallery --> Storage
```

### Alur unggah foto

1. `media-service` memeriksa kode acara ke `event-service` melalui REST, lalu memeriksa kuota tamu.
2. Foto asli disimpan di SeaweedFS dan pesan `media/uploaded` dikirim ke Mosquitto.
3. `worker` mengubah ukuran foto, menambahkan watermark, dan membuat thumbnail.
4. `worker` mengirim pesan `media/processed`, yang diteruskan `gallery-service` ke browser melalui WebSocket.

### Daftar container

| Container | Peran |
|---|---|
| `traefik` | API gateway, routing, dan ForwardAuth |
| `frontend` | Halaman web statis (Nginx) |
| `auth-service` | Registrasi, login, dan verifikasi token |
| `event-service` | Pengelolaan acara dan kode QR |
| `media-service` | Penerimaan foto dan pemeriksaan kuota |
| `gallery-service` | Data galeri dan notifikasi WebSocket |
| `worker` | Pemrosesan foto |
| `mysql` | Basis data relasional |
| `storage` | Penyimpanan objek yang kompatibel dengan S3 (SeaweedFS) |
| `mosquitto` | Broker MQTT |
| `node-exporter` | Metrik host |
| `cadvisor` | Metrik container |
| `prometheus` | Pengumpulan metrik |
| `grafana` | Dashboard monitoring |

## Teknologi

| Bagian | Teknologi |
|---|---|
| Backend | Node.js 22, Express |
| Frontend | HTML, CSS, JavaScript, Nginx |
| API gateway | Traefik 3.6 |
| Basis data | MySQL 8.4 |
| Penyimpanan objek | SeaweedFS 4.56 |
| Komunikasi | REST, MQTT (Mosquitto 2), WebSocket |
| Pemrosesan gambar | Sharp |
| Monitoring | Prometheus, Grafana, Node Exporter, cAdvisor |
| Deployment | Docker Compose |

## Menjalankan Proyek

### Prasyarat

- Docker Desktop, atau Docker Engine dengan Docker Compose v2
- Git dan Bash
- Port `80` dan `8081` tidak sedang digunakan

### Langkah instalasi

1. Clone repositori:

   ```bash
   git clone https://github.com/dessicahartono/Microservices-AFL3.git
   cd Microservices-AFL3
   ```

2. Salin contoh konfigurasi, lalu ganti setiap nilai `ganti_...` di `.env`:

   ```bash
   cp .env.example .env
   ```

   Untuk `PROMETHEUS_AUTH`, buat hash password dengan perintah berikut, lalu tempel hasilnya setelah `admin:` di dalam tanda kutip tunggal:

   ```bash
   openssl passwd -apr1
   ```

3. Build dan jalankan semua container:

   ```bash
   bash scripts/deploy.sh
   ```

4. Pastikan semua container berjalan:

   ```bash
   docker compose ps
   ```

### Alamat layanan

| Layanan | Alamat | Akses |
|---|---|---|
| Aplikasi | <http://localhost> | Daftar akun baru |
| Dashboard Traefik | <http://localhost:8081/dashboard/> | Tanpa login, hanya dari komputer lokal |
| Grafana | <http://localhost/grafana/> | `admin` dan nilai `GRAFANA_PASSWORD` |
| Prometheus | <http://localhost/prometheus/targets> | `admin` dan password yang dipakai untuk membuat `PROMETHEUS_AUTH` |

### Memindai QR dari ponsel

Ubah `BASE_URL` di `.env` menjadi alamat IP komputer, misalnya `http://192.168.1.10`, lalu jalankan kembali `bash scripts/deploy.sh`. Di macOS, alamat IP dapat dilihat dengan `ipconfig getifaddr en0`. Ponsel dan komputer harus berada di jaringan Wi-Fi yang sama.

### Menghentikan aplikasi

```bash
docker compose down
```

Tambahkan opsi `-v` untuk sekaligus menghapus seluruh data yang tersimpan.

## Dokumentasi API

| Method | Endpoint | Autentikasi | Keterangan |
|---|---|---|---|
| `POST` | `/api/auth/register` | - | Membuat akun |
| `POST` | `/api/auth/login` | - | Mengembalikan token JWT yang berlaku 8 jam |
| `GET` | `/api/events` | Bearer token | Menampilkan acara milik pengguna |
| `POST` | `/api/events` | Bearer token | Membuat acara |
| `POST` | `/api/media` | Kode acara | Mengunggah foto |
| `GET` | `/api/gallery/{code}` | Kode acara | Menampilkan daftar foto |
| `GET` | `/api/gallery/{code}/{size}/{id}` | Kode acara | Mengambil foto; `size` berisi `thumb` atau `full` |
| `WS` | `/ws?code={code}` | - | Menerima notifikasi foto baru |

### Contoh request

Login:

```bash
curl -X POST http://localhost/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"rahasia123"}'
```

Membuat acara dengan kuota 1 sampai 50 foto per tamu:

```bash
curl -X POST http://localhost/api/events \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"name":"Seminar Kampus","quota":5}'
```

Mengunggah foto:

```bash
curl -X POST http://localhost/api/media \
  -F "code=<KODE_ACARA>" \
  -F "guestId=tamu-01" \
  -F "guestName=Budi" \
  -F "photo=@foto.jpg;type=image/jpeg"
```

## Pengujian

Setelah semua container berjalan, jalankan:

```bash
bash scripts/test.sh
```

| Skenario | Hasil yang diharapkan |
|---|---|
| Mengakses acara tanpa token | Ditolak dengan status `401` |
| Registrasi, login, dan membuat acara | Kode acara diterima |
| Mengunggah dua foto dengan kuota 2 | Kedua foto diterima |
| Mengunggah foto ketiga | Ditolak karena kuota habis |
| Membuka galeri setelah foto diproses | Dua foto ditampilkan |

Pengujian ini menambahkan akun, acara, dan foto uji ke basis data.

## Monitoring

Prometheus mengumpulkan metrik setiap 10 detik dari Prometheus sendiri, Traefik, Node Exporter, dan cAdvisor. Grafana menyediakan dua dashboard yang dimuat otomatis: **Monitoring Host** dan **Monitoring Container**.

Pada Docker Desktop, Node Exporter mengukur mesin virtual Linux milik Docker, bukan sistem operasi komputer secara langsung.

## Struktur Folder

```text
.
├── .env.example          # Contoh konfigurasi
├── docker-compose.yml
├── frontend/             # Halaman penyelenggara, tamu, dan galeri
├── monitoring/           # Konfigurasi Prometheus dan Grafana
├── mosquitto/            # Konfigurasi broker MQTT
├── scripts/              # Skrip deployment dan pengujian
└── services/
    ├── auth/
    ├── event/
    ├── gallery/
    ├── media/
    └── worker/
```

## Pemecahan Masalah

| Masalah | Solusi |
|---|---|
| Port 80 sudah digunakan | Ubah `HTTP_PORT` di `.env`, misalnya `8088`, dan sesuaikan `BASE_URL` menjadi `http://localhost:8088` |
| Port 8081 sudah digunakan | Ubah port dashboard Traefik di `docker-compose.yml` |
| Data container kosong di Grafana | Di Docker Desktop, buka **Settings > General**, nonaktifkan **Use containerd for pulling and storing images**, lalu jalankan ulang aplikasi |
| Sebuah layanan gagal berjalan | Periksa log dengan `docker compose logs <nama-service>` |

## Batasan

Proyek ini ditujukan untuk pembelajaran dan belum siap untuk lingkungan produksi:

- Koneksi masih menggunakan HTTP tanpa TLS.
- Broker MQTT menerima koneksi anonim di jaringan internal Docker.
- Semua layanan menggunakan satu basis data MySQL.
- Kuota tamu bergantung pada `guestId` yang dikirim oleh klien.

## Penulis

[Dessica Hartono](https://github.com/dessicahartono)
