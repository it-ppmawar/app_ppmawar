import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { ensureHijriDB } from '@/lib/ensureHijriDB';
import { formatMinutesToHHMM, parseTimeToMinutes } from '@/lib/hijriCore';

export const dynamic = 'force-dynamic';
const NO_CACHE = { 'Cache-Control': 'no-store, max-age=0, must-revalidate' };

async function getAuth() {
  const cookieStore = await cookies();
  const token = cookieStore.get('token')?.value;
  if (!token) return null;
  return verifyToken(token) as any;
}

function normalizeTime(raw: any): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  return null;
}

/**
 * GET /api/jadwal/periode
 * - Mengembalikan daftar seluruh periode khusus + jumlah override masing-masing
 * - Jika ?periode_id=X dikirim, mengembalikan detail override & daftar jadwal_quran / madin / kegiatan
 *   agar admin bisa melakukan pergeseran jam satuan maupun massal (bulk shift).
 */
export async function GET(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_CACHE });

    await ensureHijriDB();
    const { searchParams } = new URL(request.url);
    const periodeIdParam = searchParams.get('periode_id');

    const [periodes] = await pool.execute<RowDataPacket[]>(
      `SELECT p.*,
              DATE_FORMAT(p.tgl_m_mulai, '%Y-%m-%d') AS tgl_m_mulai,
              DATE_FORMAT(p.tgl_m_selesai, '%Y-%m-%d') AS tgl_m_selesai,
              (SELECT COUNT(*) FROM jadwal_reguler_override o WHERE o.periode_id = p.id) AS jumlah_override
       FROM jadwal_periode_khusus p
       ORDER BY p.aktif DESC, p.id DESC`
    );

    let overrides: RowDataPacket[] = [];
    let quranSchedules: RowDataPacket[] = [];
    let madinSchedules: RowDataPacket[] = [];
    let kegiatanSchedules: RowDataPacket[] = [];

    if (periodeIdParam) {
      const pid = parseInt(periodeIdParam, 10);
      if (Number.isFinite(pid) && pid > 0) {
        const [ovRows] = await pool.execute<RowDataPacket[]>(
          'SELECT * FROM jadwal_reguler_override WHERE periode_id = ? ORDER BY tipe, jadwal_id',
          [pid]
        );
        overrides = ovRows.map((o) => ({
          ...o,
          jam_mulai_override: o.jam_mulai_override ? String(o.jam_mulai_override).slice(0, 5) : null,
          jam_selesai_override: o.jam_selesai_override ? String(o.jam_selesai_override).slice(0, 5) : null,
        })) as any;
      }

      const [qRows] = await pool.execute<RowDataPacket[]>(
        `SELECT j.id AS jadwal_id, j.hari, j.jam_mulai, j.jam_selesai, j.mata_pelajaran,
                q.nama_kelas, g.nama AS guru_nama
         FROM jadwal_quran j
         LEFT JOIN kelas_quran q ON j.kelas_quran_id = q.id
         LEFT JOIN guru g ON j.guru_id = g.guru_id
         ORDER BY j.jam_mulai, j.hari, q.nama_kelas`
      );
      quranSchedules = qRows.map((r) => ({
        ...r,
        jam_mulai: String(r.jam_mulai || '').slice(0, 5),
        jam_selesai: String(r.jam_selesai || '').slice(0, 5),
      })) as any;

      const [mRows] = await pool.execute<RowDataPacket[]>(
        `SELECT j.jadwal_id, j.hari, j.jam_mulai, j.jam_selesai, j.mata_pelajaran,
                m.nama_kelas, g.nama AS guru_nama
         FROM jadwal_madin j
         LEFT JOIN kelas_madin m ON j.kelas_madin_id = m.kelas_id
         LEFT JOIN guru g ON j.guru_id = g.guru_id
         ORDER BY j.jam_mulai, j.hari, m.nama_kelas`
      );
      madinSchedules = mRows.map((r) => ({
        ...r,
        jam_mulai: String(r.jam_mulai || '').slice(0, 5),
        jam_selesai: String(r.jam_selesai || '').slice(0, 5),
      })) as any;

      const [kRows] = await pool.execute<RowDataPacket[]>(
        `SELECT jk.kegiatan_id AS jadwal_id, jk.hari, jk.jam_mulai, jk.jam_selesai,
                jk.nama_kegiatan AS mata_pelajaran, k.nama_kamar AS nama_kelas, g.nama AS guru_nama
         FROM jadwal_kegiatan jk
         LEFT JOIN kamar k ON jk.kamar_id = k.kamar_id
         LEFT JOIN guru g ON jk.guru_id = g.guru_id
         ORDER BY jk.jam_mulai, jk.hari, k.nama_kamar`
      );
      kegiatanSchedules = kRows.map((r) => ({
        ...r,
        jam_mulai: String(r.jam_mulai || '').slice(0, 5),
        jam_selesai: String(r.jam_selesai || '').slice(0, 5),
      })) as any;
    }

    return NextResponse.json(
      {
        success: true,
        periodes,
        overrides,
        schedules: periodeIdParam
          ? { quran: quranSchedules, madin: madinSchedules, kegiatan: kegiatanSchedules }
          : undefined,
      },
      { headers: NO_CACHE }
    );
  } catch (err: any) {
    console.error('[GET /api/jadwal/periode]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500, headers: NO_CACHE });
  }
}

/**
 * POST /api/jadwal/periode — Membuat periode khusus baru (mis. "Ramadhan 1448 H")
 */
export async function POST(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    await ensureHijriDB();
    const b = await request.json();
    const nama = String(b.nama_periode || '').trim();
    if (!nama) {
      return NextResponse.json({ success: false, error: 'Nama periode wajib diisi' }, { status: 400 });
    }

    const allowedBatas = ['hijriyah', 'masehi', 'manual'];
    const modeBatas = allowedBatas.includes(b.mode_batas) ? b.mode_batas : 'hijriyah';
    const allowedMode = ['normal', 'libur', 'override'];

    const [res]: any = await pool.execute(
      `INSERT INTO jadwal_periode_khusus (
         nama_periode, aktif, mode_batas, tahun_hijriyah, bulan_hijriyah,
         tgl_h_mulai, tgl_h_selesai, tgl_m_mulai, tgl_m_selesai,
         madin_mode, quran_mode, kegiatan_mode, hijriyah_aktif, catatan
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        nama,
        b.aktif ? 1 : 0,
        modeBatas,
        b.tahun_hijriyah ? parseInt(String(b.tahun_hijriyah), 10) : null,
        b.bulan_hijriyah ? parseInt(String(b.bulan_hijriyah), 10) : null,
        b.tgl_h_mulai ? parseInt(String(b.tgl_h_mulai), 10) : 1,
        b.tgl_h_selesai ? parseInt(String(b.tgl_h_selesai), 10) : 30,
        b.tgl_m_mulai && /^\d{4}-\d{2}-\d{2}$/.test(b.tgl_m_mulai) ? b.tgl_m_mulai : null,
        b.tgl_m_selesai && /^\d{4}-\d{2}-\d{2}$/.test(b.tgl_m_selesai) ? b.tgl_m_selesai : null,
        allowedMode.includes(b.madin_mode) ? b.madin_mode : 'libur',
        allowedMode.includes(b.quran_mode) ? b.quran_mode : 'override',
        allowedMode.includes(b.kegiatan_mode) ? b.kegiatan_mode : 'normal',
        b.hijriyah_aktif === false || b.hijriyah_aktif === 0 ? 0 : 1,
        b.catatan ? String(b.catatan).trim() : null,
      ]
    );

    return NextResponse.json({ success: true, id: res.insertId, message: `Periode "${nama}" berhasil dibuat` });
  } catch (err: any) {
    console.error('[POST /api/jadwal/periode]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}

/**
 * PUT /api/jadwal/periode
 * action:
 * - 'update_periode': update detail/toggle aktif periode
 * - 'upsert_override': ubah jam/libur 1 baris jadwal reguler
 * - 'bulk_shift': geser massal jam jadwal (offset menit atau set tetap) tanpa menyentuh jadwal asli!
 * - 'delete_override': hapus 1 override
 * - 'clear_overrides': hapus semua override pada periode (opsional filter tipe)
 */
export async function PUT(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    await ensureHijriDB();
    const b = await request.json();
    const action = String(b.action || 'update_periode');
    const allowedTipe = ['madin', 'quran', 'kegiatan'];

    if (action === 'update_periode') {
      const id = parseInt(String(b.id || ''), 10);
      if (!Number.isFinite(id) || id <= 0) {
        return NextResponse.json({ success: false, error: 'ID periode tidak valid' }, { status: 400 });
      }
      const allowedBatas = ['hijriyah', 'masehi', 'manual'];
      const allowedMode = ['normal', 'libur', 'override'];

      if (b.toggle_aktif_only === true) {
        await pool.execute('UPDATE jadwal_periode_khusus SET aktif = ? WHERE id = ?', [b.aktif ? 1 : 0, id]);
        return NextResponse.json({ success: true, message: 'Status aktif periode diperbarui' });
      }

      await pool.execute(
        `UPDATE jadwal_periode_khusus SET
           nama_periode = ?, aktif = ?, mode_batas = ?, tahun_hijriyah = ?, bulan_hijriyah = ?,
           tgl_h_mulai = ?, tgl_h_selesai = ?, tgl_m_mulai = ?, tgl_m_selesai = ?,
           madin_mode = ?, quran_mode = ?, kegiatan_mode = ?, hijriyah_aktif = ?, catatan = ?
         WHERE id = ?`,
        [
          String(b.nama_periode || '').trim() || 'Periode Khusus',
          b.aktif ? 1 : 0,
          allowedBatas.includes(b.mode_batas) ? b.mode_batas : 'hijriyah',
          b.tahun_hijriyah ? parseInt(String(b.tahun_hijriyah), 10) : null,
          b.bulan_hijriyah ? parseInt(String(b.bulan_hijriyah), 10) : null,
          b.tgl_h_mulai ? parseInt(String(b.tgl_h_mulai), 10) : 1,
          b.tgl_h_selesai ? parseInt(String(b.tgl_h_selesai), 10) : 30,
          b.tgl_m_mulai && /^\d{4}-\d{2}-\d{2}$/.test(b.tgl_m_mulai) ? b.tgl_m_mulai : null,
          b.tgl_m_selesai && /^\d{4}-\d{2}-\d{2}$/.test(b.tgl_m_selesai) ? b.tgl_m_selesai : null,
          allowedMode.includes(b.madin_mode) ? b.madin_mode : 'libur',
          allowedMode.includes(b.quran_mode) ? b.quran_mode : 'override',
          allowedMode.includes(b.kegiatan_mode) ? b.kegiatan_mode : 'normal',
          b.hijriyah_aktif === false || b.hijriyah_aktif === 0 ? 0 : 1,
          b.catatan ? String(b.catatan).trim() : null,
          id,
        ]
      );
      return NextResponse.json({ success: true, message: 'Periode khusus berhasil diperbarui' });
    }

    if (action === 'upsert_override') {
      const periodeId = parseInt(String(b.periode_id || ''), 10);
      const tipe = String(b.tipe || '');
      const jadwalId = parseInt(String(b.jadwal_id || ''), 10);
      if (!periodeId || !allowedTipe.includes(tipe) || !jadwalId) {
        return NextResponse.json({ success: false, error: 'Parameter override tidak lengkap' }, { status: 400 });
      }
      await pool.execute(
        `INSERT INTO jadwal_reguler_override
           (periode_id, tipe, jadwal_id, is_libur, jam_mulai_override, jam_selesai_override, hari_override, keterangan)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           is_libur = VALUES(is_libur),
           jam_mulai_override = VALUES(jam_mulai_override),
           jam_selesai_override = VALUES(jam_selesai_override),
           hari_override = VALUES(hari_override),
           keterangan = VALUES(keterangan)`,
        [
          periodeId,
          tipe,
          jadwalId,
          b.is_libur ? 1 : 0,
          normalizeTime(b.jam_mulai_override),
          normalizeTime(b.jam_selesai_override),
          b.hari_override ? String(b.hari_override).trim() : null,
          b.keterangan ? String(b.keterangan).trim().slice(0, 255) : null,
        ]
      );
      return NextResponse.json({ success: true, message: 'Override jadwal berhasil disimpan' });
    }

    if (action === 'bulk_shift') {
      const periodeId = parseInt(String(b.periode_id || ''), 10);
      const tipe = String(b.tipe || 'quran');
      const shiftMode = b.shift_mode === 'set_fixed' ? 'set_fixed' : 'offset_minutes';
      const deltaMinutes = parseInt(String(b.delta_minutes || '0'), 10);
      const filterStartFrom = normalizeTime(b.filter_start_from);
      const filterStartTo = normalizeTime(b.filter_start_to);
      const fixedStart = normalizeTime(b.jam_mulai_override);
      const fixedEnd = normalizeTime(b.jam_selesai_override);

      if (!periodeId || !allowedTipe.includes(tipe)) {
        return NextResponse.json({ success: false, error: 'Parameter geser massal tidak valid' }, { status: 400 });
      }
      if (shiftMode === 'set_fixed' && (!fixedStart || !fixedEnd)) {
        return NextResponse.json({ success: false, error: 'Isi jam mulai dan jam selesai baru' }, { status: 400 });
      }
      if (shiftMode === 'offset_minutes' && (!Number.isFinite(deltaMinutes) || deltaMinutes === 0)) {
        return NextResponse.json({ success: false, error: 'Isi pergeseran menit (selain 0)' }, { status: 400 });
      }

      const tbl = tipe === 'madin' ? 'jadwal_madin' : tipe === 'quran' ? 'jadwal_quran' : 'jadwal_kegiatan';
      const pk = tipe === 'madin' ? 'jadwal_id' : tipe === 'quran' ? 'id' : 'kegiatan_id';

      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT ${pk} AS jadwal_id, jam_mulai, jam_selesai FROM ${tbl}`);
      const fromMin = filterStartFrom ? parseTimeToMinutes(filterStartFrom) : null;
      const toMin = filterStartTo ? parseTimeToMinutes(filterStartTo) : null;

      let count = 0;
      for (const r of rows) {
        const origStartMin = parseTimeToMinutes(String(r.jam_mulai || ''));
        const origEndMin = parseTimeToMinutes(String(r.jam_selesai || ''));
        if (origStartMin === null || origEndMin === null) continue;
        if (fromMin !== null && origStartMin < fromMin) continue;
        if (toMin !== null && origStartMin > toMin) continue;

        let newStart = fixedStart;
        let newEnd = fixedEnd;
        if (shiftMode === 'offset_minutes') {
          newStart = `${formatMinutesToHHMM(origStartMin + deltaMinutes)}:00`;
          newEnd = `${formatMinutesToHHMM(origEndMin + deltaMinutes)}:00`;
        }

        const ket =
          shiftMode === 'offset_minutes'
            ? `Geser otomatis ${deltaMinutes > 0 ? '+' : ''}${deltaMinutes} mnt`
            : `Ubah jam massal`;

        await pool.execute(
          `INSERT INTO jadwal_reguler_override
             (periode_id, tipe, jadwal_id, is_libur, jam_mulai_override, jam_selesai_override, keterangan)
           VALUES (?, ?, ?, 0, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             is_libur = 0,
             jam_mulai_override = VALUES(jam_mulai_override),
             jam_selesai_override = VALUES(jam_selesai_override),
             keterangan = VALUES(keterangan)`,
          [periodeId, tipe, r.jadwal_id, newStart, newEnd, ket]
        );
        count++;
      }

      // Otomatis pastikan mode tipe pada periode menjadi 'override' agar langsung aktif
      const modeCol = tipe === 'madin' ? 'madin_mode' : tipe === 'quran' ? 'quran_mode' : 'kegiatan_mode';
      if (count > 0) {
        await pool.execute(`UPDATE jadwal_periode_khusus SET ${modeCol} = 'override' WHERE id = ?`, [periodeId]);
      }

      return NextResponse.json({
        success: true,
        affected: count,
        message: count > 0
          ? `${count} jadwal ${tipe} berhasil digeser tanpa mengubah jadwal reguler asli.`
          : 'Tidak ada jadwal yang cocok dengan filter rentang jam tersebut.',
      });
    }

    if (action === 'delete_override') {
      const ovId = parseInt(String(b.id || ''), 10);
      if (!ovId) return NextResponse.json({ success: false, error: 'ID override tidak valid' }, { status: 400 });
      await pool.execute('DELETE FROM jadwal_reguler_override WHERE id = ?', [ovId]);
      return NextResponse.json({ success: true, message: 'Override jadwal dihapus (kembali ke jam reguler)' });
    }

    if (action === 'clear_overrides') {
      const periodeId = parseInt(String(b.periode_id || ''), 10);
      const tipe = b.tipe && allowedTipe.includes(String(b.tipe)) ? String(b.tipe) : null;
      if (!periodeId) return NextResponse.json({ success: false, error: 'ID periode tidak valid' }, { status: 400 });
      if (tipe) {
        await pool.execute('DELETE FROM jadwal_reguler_override WHERE periode_id = ? AND tipe = ?', [periodeId, tipe]);
      } else {
        await pool.execute('DELETE FROM jadwal_reguler_override WHERE periode_id = ?', [periodeId]);
      }
      return NextResponse.json({ success: true, message: 'Override berhasil direset' });
    }

    return NextResponse.json({ success: false, error: 'Aksi tidak dikenali' }, { status: 400 });
  } catch (err: any) {
    console.error('[PUT /api/jadwal/periode]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    await ensureHijriDB();
    const { searchParams } = new URL(request.url);
    const id = parseInt(searchParams.get('id') || '', 10);
    if (!id) return NextResponse.json({ success: false, error: 'ID periode tidak valid' }, { status: 400 });

    await pool.execute('DELETE FROM jadwal_reguler_override WHERE periode_id = ?', [id]);
    await pool.execute('DELETE FROM jadwal_periode_khusus WHERE id = ?', [id]);
    return NextResponse.json({ success: true, message: 'Periode khusus beserta override-nya berhasil dihapus' });
  } catch (err: any) {
    console.error('[DELETE /api/jadwal/periode]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}
