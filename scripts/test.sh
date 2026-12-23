#!/usr/bin/env bash
# Uji endpoint lewat Traefik. Pakai: bash scripts/test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PORT=$(grep '^HTTP_PORT=' .env | cut -d= -f2)
BASE="http://localhost:${PORT:-80}"
EMAIL="uji$(date +%s)@contoh.com"
FOTO="scripts/contoh.jpg"
field() { sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\).*/\1/p"; }

echo "1. Tanpa token harus ditolak (401)"
curl -s -o /dev/null -w "   status %{http_code}\n" "$BASE/api/events"

echo "2. Daftar dan login"
BODY="{\"email\":\"$EMAIL\",\"password\":\"rahasia123\"}"
curl -s -H 'Content-Type: application/json' -d "$BODY" "$BASE/api/auth/register"; echo
TOKEN=$(curl -s -H 'Content-Type: application/json' -d "$BODY" "$BASE/api/auth/login" | field token)

echo "3. Buat acara dengan token"
CODE=$(curl -s -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" \
  -d '{"name":"Acara Uji","quota":2}' "$BASE/api/events" | field code)
echo "   kode acara: $CODE"

echo "4. Upload foto sebagai tamu (ketiga harus ditolak karena kuota 2)"
for i in 1 2 3; do
  curl -s -F "code=$CODE" -F guestId=uji -F guestName=Penguji -F "photo=@$FOTO;type=image/jpeg" "$BASE/api/media"; echo
done

echo "5. Tunggu worker, lalu ambil galeri"
sleep 3
curl -s "$BASE/api/gallery/$CODE"; echo
echo "Buka di browser: $BASE/gallery.html?code=$CODE"
