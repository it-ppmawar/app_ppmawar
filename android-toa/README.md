# PpMawar TOA — Aplikasi Android Khusus Penerima Panggilan

Aplikasi Android native ringan khusus perangkat penerima TOA asrama PpMawar (`id.or.ppmawar.toa`).

## Fitur Utama

- **Berjalan 24 Jam di Latar Belakang (`ForegroundService` `mediaPlayback` + `MediaSession`)**: Tetap menerima dan membunyikan panggilan meski layar mati lama, HP masuk mode *Doze*, berpindah aplikasi, atau di-*swipe* dari *Recent Apps*.
- **Otomatis Bangkit & Tembus Doze Mode**:
  - `MediaSession` native berstatus `STATE_PLAYING` agar Android 12–15 / Vivo / Oppo / Xiaomi tidak membekukan service `mediaPlayback`
  - **Hybrid Delivery**: SSE real-time (`/api/panggilan/stream`, `readTimeout` 45 detik) + **fallback atomic HTTP poll** (`POST /api/panggilan/toa/poll`) tiap 15 detik dan tiap wakeup alarm
  - **Mode Anti-Tidur Ekstrem (`AlarmClock`)**: membangunkan HP tiap 1 menit saat layar mati (termasuk di jaringan 4G seluler) selama izin Alarm Akurat diaktifkan
  - `START_STICKY` + penjadwalan ulang di `onTaskRemoved()`, `WatchdogReceiver`, dan `BootCompletedReceiver`
  - Panel **Diagnostik Latar Belakang** & tombol **Salin Log** untuk memantau waktu poll terakhir, status Doze, dan MediaSession
- **Koneksi Real-Time & Anti-Duplikasi**:
  - Terhubung langsung ke `/api/panggilan/stream` (SSE) dengan `PARTIAL_WAKE_LOCK` + `WifiLock`
  - Rekoneksi otomatis saat jaringan pulih (`NetworkCallback`) + heartbeat 30 detik ke `/api/panggilan/devices`
  - Konfirmasi status `selesai` (`PATCH /api/panggilan/{id}` dengan `Authorization: Bearer <token>`) dan antrean retry otomatis jika jaringan sempat putus
- **Audio Native Jernih & Kompatibel Bluetooth**:
  - Bel pembuka 3 nada (`D5 – F#5 – A5`)
  - Primary TTS via proxy `/api/tts` (mendukung Indonesia, Arab Fasih, Jawa Halus, Inggris) dengan penyesuaian `pitch` pria/wanita dan kecepatan bicara
  - Fallback otomatis ke Android `TextToSpeech` bawaan jika proxy gagal
  - **Bluetooth Keep-Alive** (opsional, aktif default) agar receiver Bluetooth murah tidak tidur / memotong suku kata awal
- **Login 1 Kali (Token 365 Hari)**: Menggunakan akun `petugas_panggilan`, `staff`, atau `admin` via endpoint `POST /api/panggilan/toa/login`. Akun petugas asrama otomatis terkunci ke asramanya.

## Cara Build APK Otomatis (Tanpa Android Studio)

Setiap push ke branch `main` yang mengubah folder `android-toa/` (atau menjalankan workflow secara manual) akan memicu GitHub Actions:

1. Buka tab **Actions** → pilih **Build Android TOA APK**.
2. Buka run terbaru → unduh artifact **`PpMawar-TOA-APK`**.
3. Ekstrak file ZIP → kirim **`PpMawar-TOA.apk`** ke HP TOA lalu install (*Izinkan dari sumber tidak dikenal*).

## Pemasangan & Pengaturan Wajib di HP TOA

1. Buka **PpMawar TOA**, login dengan akun petugas panggilan asrama (mis. `petugas_panggilan_asrama_a` atau akun admin/staff).
2. Ketuk **Izinkan** pada baris **Izin Notifikasi Siaga** (Android 13+).
3. Ketuk **Atur** pada baris **Optimasi Baterai** → pilih **Tidak dibatasi / Izinkan**.
4. Ketuk **Atur** pada baris **Izin Alarm Akurat (Anti-Doze)** (Android 12+) → izinkan **Alarm & Pengingat** agar Mode Anti-Tidur Ekstrem (`AlarmClock`) bisa membangunkan HP saat layar mati lama.
5. Khusus HP **Xiaomi/Redmi/Poco, Oppo/Realme, Vivo, Infinix**:
   - Aktifkan **Mulai otomatis (Autostart)**.
   - Buka *Recent Apps* → **kunci (gembok)** kartu `PpMawar TOA`.
6. Ketuk **Tes Suara & Bel TOA**, lalu ketuk **Aktifkan Siaga TOA**.
7. Setelah status **Online**, Anda bisa kembali ke layar utama, mematikan layar, atau meng-*swipe* aplikasi dari *Recent Apps*.

> **Catatan Batasan Sistem Android:** Menutup aplikasi dengan *swipe* dari *Recent Apps* aman dan layanan tetap berjalan. Namun menekan tombol sistem **"Paksa Berhenti" (*Force Stop*)** di menu *Pengaturan HP → Aplikasi* akan menghentikan seluruh layanan Android sampai aplikasi dibuka ulang secara manual.

## (Opsional) Signing Permanen untuk Update di Tempat

Secara default, GitHub Actions membuat APK *debug-signed* yang langsung bisa di-install. Agar pembaruan APK berikutnya dapat menimpa versi lama tanpa perlu *uninstall*, buat keystore sekali di komputer:

```bash
keytool -genkeypair -v -keystore toa-release.jks -alias ppmawar-toa -keyalg RSA -keysize 2048 -validity 10000
```

Lalu simpan 4 secret di GitHub Repository (**Settings → Secrets and variables → Actions**):

- `TOA_KEYSTORE_BASE64` — isi file `toa-release.jks` dalam format Base64 satu baris
- `TOA_KEYSTORE_PASSWORD` — password keystore
- `TOA_KEY_ALIAS` — `ppmawar-toa`
- `TOA_KEY_PASSWORD` — password key
