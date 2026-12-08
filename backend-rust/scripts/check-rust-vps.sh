#!/usr/bin/env bash
set -euo pipefail

echo "=== 1. HEALTH & RAM NYATA RUST (PORT 4000) ==="
curl -fsS http://127.0.0.1:4000/api/health
echo ""

echo "=== 2. UJI TTS CACHE (Request 1: MISS -> Request 2: HIT) ==="
curl -sD - -o /dev/null "http://127.0.0.1:4000/api/tts?text=Assalamualaikum&lang=id" | grep -iE "HTTP/|content-type|x-tts-cache"
echo "---"
curl -sD - -o /dev/null "http://127.0.0.1:4000/api/tts?text=Assalamualaikum&lang=id" | grep -iE "HTTP/|content-type|x-tts-cache"

echo "=== 3. STATUS PM2 (root & deploy) ==="
pm2 list || true
su - deploy -c "pm2 list" 2>/dev/null || true

echo "=== 4. MEMORI VPS ==="
free -h
