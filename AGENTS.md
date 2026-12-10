---
description: Aturan wajib otomatis commit dan push ke GitHub (branch main) setiap selesai melakukan perubahan kode di proyek app.ppmawar agar langsung terdeploy ke VPS.
---

# Aturan Otomatis Terapkan Perubahan via GitHub

Setiap kali selesai mengerjakan perubahan kode di repositori ini:

1. **Verifikasi terlebih dahulu** bahwa perubahan bebas error (minimal `node .\node_modules\typescript\bin\tsc --noEmit` lolos tanpa error).
2. **Otomatis commit & push ke GitHub (`origin/main`)** tanpa perlu menunggu diminta ulang oleh pengguna, kecuali pengguna secara eksplisit meminta agar tidak di-push terlebih dahulu.
   - Workflow `.github/workflows/deploy-vps.yml` akan otomatis berjalan saat ada push ke branch `main` untuk melakukan `git pull origin main`, `npm run build`, dan `pm2 restart` di server VPS.
3. **Jaga kebersihan commit (jangan campur perubahan lain)**:
   - Hanya commit file yang benar-benar terkait dengan tugas yang sedang dikerjakan.
   - Jika `HEAD` sedang berada di branch selain `main` atau working tree memiliki perubahan tidak terkait yang belum di-commit, gunakan `git worktree` sementara pada branch `main` (setelah `git fetch origin main`), salin hanya file yang diubah, lalu commit & push ke `origin/main` dan hapus worktree sementara tersebut agar perubahan lokal lain tetap aman.
4. **Laporkan ke pengguna** hash commit, branch tujuan (`main`), dan bahwa deployment otomatis via GitHub Actions telah terpicu.
