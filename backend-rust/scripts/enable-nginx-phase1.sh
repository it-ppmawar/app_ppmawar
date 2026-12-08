#!/usr/bin/env bash
set -euo pipefail

CONF="/etc/nginx/conf.d/app_ppmawar.conf"
BAK="/etc/nginx/conf.d/app_ppmawar.conf.bak_pre_rust"

if [ ! -f "$BAK" ]; then
  cp "$CONF" "$BAK"
  echo "Backup Nginx tersimpan di $BAK"
fi

python3 - <<'PYEOF'
path = "/etc/nginx/conf.d/app_ppmawar.conf"
with open(path, "r", encoding="utf-8") as f:
    text = f.read()

marker = "# --- FASE 1 RUST SIDECAR (port 4000) ---"
if marker in text:
    print("Blok Fase 1 Rust sudah terpasang di Nginx.")
else:
    snippet = """    # --- FASE 1 RUST SIDECAR (port 4000) ---
    location = /api/panggilan/stream {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
    }

    location = /api/panggilan/devices {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location = /api/tts {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location = /api/rust-health {
        proxy_pass http://127.0.0.1:4000/api/health;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }
    # --- AKHIR FASE 1 RUST ---

"""
    target = "    location / {"
    if target not in text:
        raise SystemExit("Blok '    location / {' tidak ditemukan di app_ppmawar.conf!")
    new_text = text.replace(target, snippet + target, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(new_text)
    print("Blok Fase 1 Rust berhasil disisipkan ke Nginx.")
PYEOF

if ! nginx -t; then
  echo "Config Nginx gagal! Mengembalikan backup..."
  cp "$BAK" "$CONF"
  exit 1
fi

systemctl reload nginx
echo "Nginx berhasil di-reload tanpa downtime!"

echo "=== LIVE CHECK HTTPS app.ppmawar.or.id ==="
curl -fsS https://app.ppmawar.or.id/api/rust-health
echo ""
curl -sD - -o /dev/null "https://app.ppmawar.or.id/api/tts?text=Assalamualaikum&lang=id" | grep -iE "HTTP/|content-type|x-tts-cache"
curl -fsS https://app.ppmawar.or.id/api/panggilan/devices | head -c 300
echo ""
