# `ppmawar-rust` — Backend & Sidecar Rust (Fase 0 + Fase 1)

Layanan backend Rust berbasis **Axum + Tokio + SQLx + Moka** untuk **App PP. Matholi'ul Anwar** yang dirancang mengikuti pola *Strangler Fig* (migrasi bertahap tanpa downtime berdampingan dengan Next.js).

## Endpoint yang Tersedia (Fase 1)

| Method & Path | Fungsi | Peningkatan Utama |
| :--- | :--- | :--- |
| `GET /api/health` | Status kesehatan & metrik nyata | Melaporkan RSS RAM real (MB), jumlah klien SSE aktif, hit/miss TTS cache, dan pool DB |
| `GET /api/panggilan/stream` | SSE real-time perangkat TOA | **O(1) shared dispatcher** (1 loop untuk seluruh server, 0 query DB saat idle, bounded channel per klien) |
| `POST /api/panggilan/stream` | Snapshot antrean panggilan `pending` | Kompatibel 1:1 dengan Next.js |
| `GET/POST/DELETE /api/panggilan/devices` | Heartbeat & monitoring perangkat TOA | Kompatibel 1:1 dengan Next.js |
| `GET /api/tts` | Proxy Google TTS (`audio/mpeg`) | **Bounded Moka Cache** (maks 32 MB RAM, TTL 24 jam) + header `X-TTS-Cache: HIT/MISS` |
| `POST /api/internal/panggilan/notify` | Pemicu instan dispatcher SSE | Bangunkan hub dalam <1 ms setelah `INSERT` dari Next.js (`x-cron-secret`) |
| `POST /api/internal/cron/auto-alpha` | Pemicu manual uji Auto-Alpha | Dilindungi `x-cron-secret`, memakai **batch multi-row `INSERT IGNORE`** |
| `GET /.well-known/assetlinks.json` | Android App Links | Kompatibel 1:1 dengan `server.js` |
| `GET /.well-known/apple-app-site-association` | iOS Universal Links | Kompatibel 1:1 dengan `server.js` |

## Menjalankan Secara Lokal

```powershell
cd backend-rust
cargo test
cargo clippy --all-targets -- -D warnings
cargo run
```

Secara default aplikasi berjalan di `http://127.0.0.1:4000` dan otomatis membaca kredensial DB dari `.env.local` / `.env` milik proyek root.

## Integrasi Reverse Proxy Nginx di VPS (`/etc/nginx/conf.d/app_ppmawar.conf`)

VPS menggunakan **OpenCloudOS 9 (x86_64)** dengan **Nginx + Certbot SSL** dan **PM2** (`app-ppmawar`, `wa-bot`).
Binary yang dibangun oleh `.github/workflows/deploy-rust.yml` memakai target **`x86_64-unknown-linux-musl` (100% static binary)** sehingga tidak pernah bentrok versi `glibc` antara runner Ubuntu 24.04 dan OpenCloudOS 9.

Setelah `ppmawar-rust` aktif di port `4000` (via PM2) dan lolos tes `curl http://127.0.0.1:4000/api/health`, backup dulu `/etc/nginx/conf.d/app_ppmawar.conf` lalu tambahkan blok berikut di dalam blok `server` HTTPS (`listen 443 ssl`) tepat di atas `location /`:

```nginx
# 1. SSE Panggilan TOA -> Rust (wajib matikan buffering!)
location = /api/panggilan/stream {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
}

# 2. Heartbeat Device TOA & TTS Cache -> Rust
location = /api/panggilan/devices {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location = /api/tts {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
}

# 3. Health check terpisah khusus sidecar Rust (opsional untuk monitoring)
location = /api/rust-health {
    proxy_pass http://127.0.0.1:4000/api/health;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
}
```

Semua path lain tetap jatuh ke blok `location /` yang meneruskan ke Next.js di `http://127.0.0.1:3001`.
