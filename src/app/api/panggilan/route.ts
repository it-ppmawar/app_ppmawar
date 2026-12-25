import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { getRequestToken } from '@/lib/auth/requestToken';
import { RowDataPacket } from 'mysql2';
import {
  checkJamTerlarang,
  JAM_TERLARANG_SETTING_KEY,
  sanitizeJamTerlarangConfig,
  shouldRestrictRoleForJamTerlarang,
} from '@/lib/panggilan/jamTerlarang';
import { sendPanggilanPushToPetugas } from '@/lib/panggilan/sendPanggilanPush';
import { resolveAsrama } from '@/lib/auth/resolveAsrama';
import { checkServerTextFilter } from '@/lib/panggilan/textFilterServer';
import { buildCombinedTtsText, sanitizeTtsSegments } from '@/lib/panggilan/bellChimes';
import { ensurePanggilanRutinDB } from '@/lib/panggilan/ensurePanggilanRutinDB';

const ALLOWED_ROLES = ['admin', 'staff', 'pengasuh', 'pengurus_asrama', 'wali_murid', 'wali_alumni', 'petugas_panggilan', 'petugas_panggilan_umum', 'petugas'];

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function isAllowed(role: string): boolean {
  return ALLOWED_ROLES.some(r => role.toLowerCase().includes(r) || role === r);
}

function formatWibHHMMFromEpoch(epochSec: unknown, fallback?: string | null): string | null {
  const num = Number(epochSec);
  if (!Number.isFinite(num) || num <= 0) {
    return fallback ?? null;
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(num * 1000));
  const hour = parts.find(p => p.type === 'hour')?.value;
  const minute = parts.find(p => p.type === 'minute')?.value;
  if (!hour || !minute) return fallback ?? null;
  return `${hour}:${minute}`;
}

function epochSecToIso(epochSec: unknown): string | null {
  const num = Number(epochSec);
  if (!Number.isFinite(num) || num <= 0) return null;
  return new Date(num * 1000).toISOString();
}

function getWibDayEpochRange(dateStr: string): { startSec: number; endSec: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const startMs = Date.parse(`${dateStr}T00:00:00+07:00`);
  if (Number.isNaN(startMs)) return null;
  const startSec = Math.floor(startMs / 1000);
  return { startSec, endSec: startSec + 86400 };
}

// GET — Daftar panggilan (dengan filter asrama, status, tanggal)
export async function GET(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401 });

    if (!isAllowed(payload.role)) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const filterAsrama = searchParams.get('asrama') || '';
    const filterStatus = searchParams.get('status') || '';
    const filterDate = searchParams.get('tanggal') || '';
    const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 200);

    let where = '1=1';
    const params: any[] = [];

    // Wali murid hanya lihat panggilan milik santrinya sendiri
    if (payload.role === 'wali_murid' || payload.role === 'wali_alumni') {
      if (!payload.muridId) return NextResponse.json({ success: true, data: [] });
      where += ' AND p.santri_id = ?';
      params.push(payload.muridId);
    }

    if (filterAsrama) {
      if (filterStatus === 'pending') {
        where += ' AND (p.nama_asrama = ? OR p.nama_asrama IS NULL OR p.nama_asrama = "")';
      } else {
        where += ' AND p.nama_asrama = ?';
      }
      params.push(filterAsrama);
    }
    if (filterStatus) {
      where += ' AND p.status = ?';
      params.push(filterStatus);
    }

    const todayWib = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const targetDate = filterDate || todayWib;
    const range = getWibDayEpochRange(targetDate);
    if (range) {
      where += ' AND p.created_at >= FROM_UNIXTIME(?) AND p.created_at < FROM_UNIXTIME(?)';
      params.push(range.startSec, range.endSec);
    } else {
      where += ' AND DATE(p.created_at) = ?';
      params.push(targetDate);
    }

    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT p.*, 
              UNIX_TIMESTAMP(p.created_at) as created_at_epoch,
              UNIX_TIMESTAMP(p.dibacakan_at) as dibacakan_at_epoch,
              DATE_FORMAT(p.created_at, '%H:%i') as jam_panggilan,
              DATE_FORMAT(p.dibacakan_at, '%H:%i') as jam_dibacakan
       FROM panggilan_santri p
       WHERE ${where}
       ORDER BY p.created_at DESC
       LIMIT ${limit}`,
      params
    );

    const normalizedRows = rows.map((row) => {
      const { created_at_epoch, dibacakan_at_epoch, ...rest } = row as any;
      return {
        ...rest,
        created_at_iso: epochSecToIso(created_at_epoch),
        dibacakan_at_iso: epochSecToIso(dibacakan_at_epoch),
        jam_panggilan: formatWibHHMMFromEpoch(created_at_epoch, rest.jam_panggilan) || '',
        jam_dibacakan: formatWibHHMMFromEpoch(dibacakan_at_epoch, rest.jam_dibacakan),
      };
    });

    return NextResponse.json({ success: true, data: normalizedRows });
  } catch (error: any) {
    console.error('[API Panggilan GET]', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// POST — Buat panggilan baru
export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401 });

    if (!isAllowed(payload.role)) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
    }

    const body = await request.json();
    const {
      santri_id,
      format_id,
      tujuan,
      teks_panggilan,
      target_asrama,
      bahasa: reqBahasa,
      jenis_suara: reqJenisSuara,
      pengulangan = 1,
      volume = 1.0,
      rate = 0.88,
    } = body;

    const segmenTts = sanitizeTtsSegments(body.segmen_tts);
    const rawCleanTeks = typeof teks_panggilan === 'string' ? teks_panggilan.trim() : '';
    const cleanTeks = segmenTts.length > 0 ? buildCombinedTtsText(segmenTts, rawCleanTeks) : rawCleanTeks;
    if (!cleanTeks) {
      return NextResponse.json({ error: 'Teks panggilan wajib diisi' }, { status: 400 });
    }

    const filterCheck = await checkServerTextFilter([
      cleanTeks,
      tujuan,
      body.pemanggil,
      ...segmenTts.map((s) => s.teks),
    ]);
    if (filterCheck.blocked) {
      return NextResponse.json(
        {
          error: filterCheck.pesan,
          filtered: true,
          matched_masked: filterCheck.maskedWords,
        },
        { status: 400 }
      );
    }

    // Ambil bahasa & jenis_suara dari format (jika format_id diisi), dengan fallback dari request
    const validBahasa = ['id', 'ar', 'en', 'jv'];
    const validSuara = ['pria', 'wanita', 'auto'];
    let bahasaPanggilan = validBahasa.includes(reqBahasa) ? reqBahasa : 'id';
    let jenisSuaraPanggilan = validSuara.includes(reqJenisSuara) ? reqJenisSuara : 'auto';
    if (format_id) {
      try {
        const [fRows]: any = await pool.execute(
          'SELECT bahasa, jenis_suara FROM format_panggilan WHERE id = ? LIMIT 1',
          [format_id]
        );
        if (fRows.length > 0) {
          bahasaPanggilan = fRows[0].bahasa || bahasaPanggilan;
          if (fRows[0].jenis_suara && fRows[0].jenis_suara !== 'auto') {
            jenisSuaraPanggilan = fRows[0].jenis_suara;
          }
        }
      } catch (_) {}
    }

    const roleLower = String(payload.role || '').toLowerCase();
    const isWaliOrAlumni = roleLower === 'wali_murid' || roleLower === 'wali_alumni' || roleLower === 'alumni';

    let santri: {
      murid_id: number;
      nama: string;
      nama_panggilan: string;
      kamar_id: number | null;
      nama_kamar: string | null;
      nama_asrama: string | null;
    };

    if (santri_id) {
      // Wali murid hanya boleh panggil santri miliknya
      if ((roleLower === 'wali_murid' || roleLower === 'wali_alumni') && Number(payload.muridId) !== Number(santri_id)) {
        return NextResponse.json({ error: 'Akses ditolak: bukan santri Anda' }, { status: 403 });
      }

      // Ambil data santri
      const [santriRows] = await pool.execute<RowDataPacket[]>(
        `SELECT m.murid_id, m.nama, m.nama_panggilan, m.kamar_id,
                k.nama_kamar, k.nama_asrama
         FROM murid m
         LEFT JOIN kamar k ON m.kamar_id = k.kamar_id
         WHERE m.murid_id = ? LIMIT 1`,
        [santri_id]
      );

      if (santriRows.length === 0) {
        return NextResponse.json({ error: 'Santri tidak ditemukan' }, { status: 404 });
      }

      const row = santriRows[0];
      santri = {
        murid_id: Number(row.murid_id),
        nama: row.nama,
        nama_panggilan: row.nama_panggilan || row.nama,
        kamar_id: row.kamar_id || null,
        nama_kamar: row.nama_kamar || null,
        nama_asrama: row.nama_asrama || null,
      };
    } else {
      // Tanpa pilih santri (pengumuman / panggilan teks bebas) — hanya untuk internal pesantren, bukan wali/alumni
      if (isWaliOrAlumni) {
        return NextResponse.json({ error: 'Pilih santri terlebih dahulu' }, { status: 400 });
      }

      let resolvedTargetAsrama: string | null =
        typeof target_asrama === 'string' && target_asrama.trim() ? target_asrama.trim() : null;

      if (roleLower.includes('pengurus_asrama') && !['admin', 'staff'].includes(roleLower)) {
        const userAsrama = await resolveAsrama(
          payload.userId || payload.id || 0,
          payload.role || '',
          payload.username || '',
          payload.namaAsrama || payload.asrama || null
        );
        if (userAsrama) {
          resolvedTargetAsrama = userAsrama;
        }
      }

      santri = {
        murid_id: 0,
        nama: 'Pengumuman TOA',
        nama_panggilan: 'Pengumuman TOA',
        kamar_id: null,
        nama_kamar: null,
        nama_asrama: resolvedTargetAsrama,
      };
    }

    // ── Pembatasan Jam Terlarang / Jam Tenang Panggilan (Sholat & Kegiatan Aktif) ──
    try {
      const userId = payload.userId || payload.id;
      let effectiveRole = String(payload.role || '');
      let isPengasuhFlag = Boolean(payload.isPengasuh || payload.is_pengasuh);

      if (userId) {
        try {
          const [uRows] = await pool.execute<RowDataPacket[]>(
            'SELECT role, is_pengasuh FROM users WHERE id = ? LIMIT 1',
            [userId]
          );
          if (uRows.length > 0) {
            if (uRows[0].role) effectiveRole = String(uRows[0].role);
            if (uRows[0].is_pengasuh) isPengasuhFlag = true;
          }
        } catch (_) {}
      }

      const [jamRows] = await pool.execute<RowDataPacket[]>(
        'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = ? LIMIT 1',
        [JAM_TERLARANG_SETTING_KEY]
      );
      if (jamRows.length > 0 && jamRows[0].nilai) {
        const jamConfig = sanitizeJamTerlarangConfig(jamRows[0].nilai);
        if (shouldRestrictRoleForJamTerlarang(effectiveRole, isPengasuhFlag, jamConfig)) {
          const check = checkJamTerlarang(jamConfig);
          if (check.blocked) {
            return NextResponse.json({
              error: check.pesan,
              jam_terlarang: true,
              jam_terlarang_slot: check.slot,
              waktu_wib: check.waktuWib,
            }, { status: 403 });
          }
        }
      }
    } catch (jamErr) {
      console.warn('[API Panggilan Jam Check]', jamErr);
    }

    // ── Location Radius Check: khusus wali murid & alumni jika radius_panggilan_wali aktif ──
    if (isWaliOrAlumni) {
      try {
        const [settingRows] = await pool.execute<RowDataPacket[]>(
          'SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ("lat_pesantren", "lng_pesantren", "radius_absen", "radius_panggilan_wali")'
        );
        const settingsMap: Record<string, string> = {};
        settingRows.forEach(r => { settingsMap[r.nama_pengaturan] = r.nilai; });

        const isRadiusActive = settingsMap['radius_panggilan_wali'] !== '0'; // default aktif jika belum diset '0'
        const targetLat = parseFloat((settingsMap['lat_pesantren'] || '').toString().replace(',', '.').trim());
        const targetLng = parseFloat((settingsMap['lng_pesantren'] || '').toString().replace(',', '.').trim());
        const maxRadius = parseFloat((settingsMap['radius_absen'] || '').toString().replace(',', '.').trim());

        if (isRadiusActive && !isNaN(targetLat) && !isNaN(targetLng) && !isNaN(maxRadius) && maxRadius > 0) {
          const rawUserLat = body.lokasi_lat ?? body.lat ?? '';
          const rawUserLng = body.lokasi_lng ?? body.lng ?? '';

          const userLat = parseFloat(rawUserLat.toString().replace(',', '.').trim());
          const userLng = parseFloat(rawUserLng.toString().replace(',', '.').trim());

          if (isNaN(userLat) || isNaN(userLng)) {
            return NextResponse.json({
              error: 'Panggilan Ditolak: Lokasi GPS HP/perangkat Anda belum diizinkan atau tidak terdeteksi. Aktifkan izin lokasi (GPS) untuk melakukan pemanggilan.',
              need_gps: true
            }, { status: 400 });
          }

          const distanceMeters = calculateDistanceMeters(userLat, userLng, targetLat, targetLng);
          if (distanceMeters > maxRadius) {
            const distText = distanceMeters >= 1000 
              ? `${(distanceMeters / 1000).toFixed(2)} km` 
              : `${Math.round(distanceMeters)} meter`;
            const radiusText = maxRadius >= 1000 
              ? `${(maxRadius / 1000).toFixed(2)} km` 
              : `${Math.round(maxRadius)} meter`;

            return NextResponse.json({
              error: `Panggilan Ditolak: Jarak lokasi Anda (${distText}) berada di luar batas radius pesantren (maksimal ${radiusText}). Panggilan hanya dapat dilakukan saat sudah tiba di lokasi pesantren.`,
              di_luar_radius: true,
              jarak_meter: Math.round(distanceMeters),
              radius_meter: Math.round(maxRadius)
            }, { status: 403 });
          }
        }
      } catch (locErr) {
        console.warn('[API Panggilan Loc Check]', locErr);
      }
    }

    // ── Cooldown check: wali & pengurus tidak boleh kirim terlalu sering ──
    const isWali = payload.role === 'wali_murid' || payload.role === 'wali_alumni';
    const isPengurus = payload.role.includes('pengurus_asrama');

    if (isWali || isPengurus) {
      const settingKey = isWali ? 'jeda_panggilan_wali' : 'jeda_panggilan_pengurus';
      try {
        const [[settingRow]] = await pool.execute<RowDataPacket[]>(
          'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = ? LIMIT 1',
          [settingKey]
        );
        const jedaMenit = parseInt((settingRow as any)?.nilai || '0');
        if (jedaMenit > 0) {
          // Cek panggilan terakhir dari user ini
          const [[lastRow]] = await pool.execute<RowDataPacket[]>(
            `SELECT created_at FROM panggilan_santri
             WHERE dipanggil_oleh = ? AND created_at >= NOW() - INTERVAL ? MINUTE
             ORDER BY created_at DESC LIMIT 1`,
            [payload.userId || 0, jedaMenit]
          );
          if ((lastRow as any)?.created_at) {
            const lastTime = new Date((lastRow as any).created_at).getTime();
            const sisaMs = (jedaMenit * 60 * 1000) - (Date.now() - lastTime);
            const sisaMenit = Math.ceil(sisaMs / 60000);
            const sisaDetik = Math.ceil(sisaMs / 1000);
            return NextResponse.json({
              error: `Mohon tunggu ${sisaMenit > 1 ? sisaMenit + ' menit' : sisaDetik + ' detik'} lagi sebelum mengirim panggilan berikutnya`,
              cooldown: true,
              sisa_detik: Math.max(0, Math.ceil(sisaMs / 1000)),
              jeda_menit: jedaMenit,
            }, { status: 429 });
          }
        }
      } catch (_) { /* skip jika setting belum ada */ }
    }

    // Ambil nama pemanggil
    let namaPemanggil = payload.username;
    try {
      if (payload.role === 'guru' && payload.guruId) {
        const [g]: any = await pool.execute('SELECT nama FROM guru WHERE guru_id = ? LIMIT 1', [payload.guruId]);
        if (g.length > 0) namaPemanggil = g[0].nama;
      } else if ((payload.role === 'wali_murid' || payload.role === 'wali_alumni') && payload.muridId) {
        const [m]: any = await pool.execute('SELECT nama_wali FROM murid WHERE murid_id = ? LIMIT 1', [payload.muridId]);
        if (m.length > 0) namaPemanggil = m[0].nama_wali;
      } else if (payload.userId) {
        const [u]: any = await pool.execute('SELECT nama FROM users WHERE id = ? LIMIT 1', [payload.userId]);
        if (u.length > 0 && u[0].nama) namaPemanggil = u[0].nama;
      }
    } catch (_) {}

    // Pastikan kolom segmen_tts tersedia
    await ensurePanggilanRutinDB().catch(() => {});

    const effectiveBahasa = segmenTts.length > 0 ? segmenTts[0].bahasa : bahasaPanggilan;
    const segmenTtsJson = segmenTts.length > 1 ? JSON.stringify(segmenTts) : null;

    // Coba simpan segmen_tts + volume/rate ke kolom extra jika ada, fallback bertingkat bila kolom belum tersedia
    let insertResult: any;
    try {
      [insertResult] = await pool.execute(
        `INSERT INTO panggilan_santri 
          (santri_id, santri_nama, santri_nama_panggilan, kamar_id, nama_kamar, nama_asrama, 
           dipanggil_oleh, peran_pemanggil, nama_pemanggil, format_id, teks_panggilan, tujuan, pengulangan, bahasa, segmen_tts, jenis_suara, volume, rate, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          santri.murid_id,
          santri.nama,
          santri.nama_panggilan || santri.nama,
          santri.kamar_id || null,
          santri.nama_kamar || null,
          santri.nama_asrama || null,
          payload.userId || 0,
          payload.role,
          namaPemanggil,
          format_id || null,
          cleanTeks,
          tujuan || null,
          pengulangan ?? 1,
          effectiveBahasa,
          segmenTtsJson,
          jenisSuaraPanggilan,
          Math.min(Math.max(parseFloat(volume) || 1.0, 0), 1),
          Math.min(Math.max(parseFloat(rate) || 0.88, 0.5), 2.0),
        ]
      );
    } catch (_) {
      // Fallback: tanpa kolom segmen_tts/volume/rate (jika kolom belum ada di DB)
      [insertResult] = await pool.execute(
        `INSERT INTO panggilan_santri 
          (santri_id, santri_nama, santri_nama_panggilan, kamar_id, nama_kamar, nama_asrama, 
           dipanggil_oleh, peran_pemanggil, nama_pemanggil, format_id, teks_panggilan, tujuan, pengulangan, bahasa, jenis_suara, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          santri.murid_id,
          santri.nama,
          santri.nama_panggilan || santri.nama,
          santri.kamar_id || null,
          santri.nama_kamar || null,
          santri.nama_asrama || null,
          payload.userId || 0,
          payload.role,
          namaPemanggil,
          format_id || null,
          cleanTeks,
          tujuan || null,
          pengulangan ?? 1,
          effectiveBahasa,
          jenisSuaraPanggilan,
        ]
      );
    }
    const result = insertResult;

    // Kirim Web Push Notification ber-prioritas tinggi ke perangkat petugas_panggilan (tetap masuk saat HP tertidur/aplikasi ditutup)
    let pushInfo = { sent: 0, targeted: 0 };
    try {
      pushInfo = await sendPanggilanPushToPetugas({
        callId: Number(result.insertId),
        santriNama: santri.nama,
        namaKamar: santri.nama_kamar || null,
        namaAsrama: santri.nama_asrama || null,
        tujuan: tujuan || null,
        teksPanggilan: cleanTeks,
        namaPemanggil,
      });
    } catch (_) {}

    const successMessage = santri.murid_id > 0
      ? `Panggilan untuk ${santri.nama} berhasil dikirim!`
      : `Panggilan pengumuman berhasil dikirim ke TOA${santri.nama_asrama ? ` (${santri.nama_asrama})` : ''}!`;

    return NextResponse.json({ 
      success: true, 
      message: successMessage,
      id: result.insertId,
      asrama: santri.nama_asrama,
      push_sent: pushInfo.sent,
      push_targeted: pushInfo.targeted,
    });
  // eslint-disable-next-line
  } catch (error: any) {
    console.error('[API Panggilan POST]', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
