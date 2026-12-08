#!/usr/bin/env bash
set -euo pipefail

CONF="/etc/nginx/conf.d/app_ppmawar.conf"
BAK="/etc/nginx/conf.d/app_ppmawar.conf.bak_pre_face1b"

cp "$CONF" "$BAK"
echo "Backup Nginx tersimpan di $BAK"

python3 - <<'PYEOF'
path = "/etc/nginx/conf.d/app_ppmawar.conf"
with open(path, "r", encoding="utf-8") as f:
    text = f.read()

marker = "# --- FASE 1B RUST FACE ENGINE (port 4000) ---"
if marker in text:
    print("Blok Fase 1b Face Engine sudah terpasang di Nginx.")
else:
    snippet = """    # --- FASE 1B RUST FACE ENGINE (port 4000) ---
    location = /api/face/status {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location = /api/face/match {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    # --- AKHIR FASE 1B RUST FACE ENGINE ---

"""
    target = "    location / {"
    if target not in text:
        raise SystemExit("Blok '    location / {' tidak ditemukan di app_ppmawar.conf!")
    new_text = text.replace(target, snippet + target, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(new_text)
    print("Blok Fase 1b Face Engine berhasil disisipkan ke Nginx.")
PYEOF

if ! nginx -t; then
  echo "Config Nginx gagal! Mengembalikan backup..."
  cp "$BAK" "$CONF"
  exit 1
fi

systemctl reload nginx
sleep 1
echo "=== LIVE CHECK HTTPS FASE 1B FACE ENGINE ==="
curl -sS https://app.ppmawar.or.id/api/rust-health
echo ""
echo "=== CHECK /api/face/status TANPA LOGIN (HARUS 401) ==="
curl -s -w "\nHTTP %{http_code}\n" https://app.ppmawar.or.id/api/face/status
echo "=== CHECK /api/face/match TANPA LOGIN (HARUS 401) ==="
curl -s -X POST -H "Content-Type: application/json" -d '{"descriptor":[]}' -w "\nHTTP %{http_code}\n" https://app.ppmawar.or.id/api/face/match
