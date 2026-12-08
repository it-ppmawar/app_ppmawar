import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { requireAttendanceOperator } from '@/lib/auth/attendanceAuth';
import pool from '@/lib/db';
import { RowDataPacket, ResultSetHeader } from 'mysql2';

export async function GET(request: Request) {
  try {
    const auth = await requireAttendanceOperator(request, { allowQuickToken: true });
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.message, message: auth.message },
        { status: auth.status }
      );
    }

    // Ensure murid_face table exists
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS murid_face (
        murid_id INT PRIMARY KEY,
        descriptor JSON NOT NULL,
        foto_source VARCHAR(255) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    const { searchParams } = new URL(request.url);
    const jenis_kelamin = searchParams.get('jenis_kelamin');
    const kelas_madin_id = searchParams.get('kelas_madin_id');
    const kelas_quran_id = searchParams.get('kelas_quran_id');
    const kamar_id = searchParams.get('kamar_id');

    let sql = `
      SELECT mf.murid_id, m.nama, m.jenis_kelamin, m.nis, mf.descriptor, mf.foto_source, mf.updated_at
      FROM murid_face mf
      JOIN murid m ON mf.murid_id = m.murid_id
      WHERE 1=1
    `;
    const params: any[] = [];

    // Jika diakses lewat tautan pintasan /absen/quick (quick_token), batasi data wajah HANYA
    // ke santri pada kelas/kamar jadwal tersebut (lebih aman & jauh lebih ringan di HP).
    if (auth.mode === 'quick_token' && auth.quickPayload) {
      const { tipe, jadwal_id } = auth.quickPayload;
      if (tipe === 'madin') {
        const [primaryRows] = await pool.execute<RowDataPacket[]>(
          'SELECT jadwal_id, guru_id, hari, jam_mulai, jam_selesai, kelas_madin_id FROM jadwal_madin WHERE jadwal_id = ? LIMIT 1',
          [jadwal_id]
        );
        if (primaryRows.length === 0) {
          return NextResponse.json({ success: true, count: 0, data: [] });
        }
        const p = primaryRows[0];
        const [combRows] = await pool.execute<RowDataPacket[]>(
          'SELECT DISTINCT kelas_madin_id FROM jadwal_madin WHERE (guru_id = ? OR jadwal_id = ?) AND hari = ? AND jam_mulai = ? AND jam_selesai = ?',
          [p.guru_id || 0, p.jadwal_id, p.hari, p.jam_mulai, p.jam_selesai]
        );
        const kelasIds = Array.from(
          new Set([p.kelas_madin_id, ...combRows.map(r => r.kelas_madin_id)].filter(Boolean))
        );
        if (kelasIds.length === 0) {
          return NextResponse.json({ success: true, count: 0, data: [] });
        }
        const ph = kelasIds.map(() => '?').join(',');
        sql += ` AND (m.kelas_madin_id IN (${ph}) OR m.kelas_madin_2_id IN (${ph}))`;
        params.push(...kelasIds, ...kelasIds);
      } else if (tipe === 'quran') {
        const [primaryRows] = await pool.execute<RowDataPacket[]>(
          'SELECT id, guru_id, hari, jam_mulai, jam_selesai, kelas_quran_id FROM jadwal_quran WHERE id = ? LIMIT 1',
          [jadwal_id]
        );
        if (primaryRows.length === 0) {
          return NextResponse.json({ success: true, count: 0, data: [] });
        }
        const p = primaryRows[0];
        const [combRows] = await pool.execute<RowDataPacket[]>(
          'SELECT DISTINCT kelas_quran_id FROM jadwal_quran WHERE (guru_id = ? OR id = ?) AND hari = ? AND jam_mulai = ? AND jam_selesai = ?',
          [p.guru_id || 0, p.id, p.hari, p.jam_mulai, p.jam_selesai]
        );
        const kelasIds = Array.from(
          new Set([p.kelas_quran_id, ...combRows.map(r => r.kelas_quran_id)].filter(Boolean))
        );
        if (kelasIds.length === 0) {
          return NextResponse.json({ success: true, count: 0, data: [] });
        }
        const ph = kelasIds.map(() => '?').join(',');
        sql += ` AND m.kelas_quran_id IN (${ph})`;
        params.push(...kelasIds);
      } else if (tipe === 'kegiatan') {
        const [kegRows] = await pool.execute<RowDataPacket[]>(
          'SELECT kamar_id FROM jadwal_kegiatan WHERE kegiatan_id = ? LIMIT 1',
          [jadwal_id]
        );
        if (kegRows.length === 0 || !kegRows[0].kamar_id) {
          return NextResponse.json({ success: true, count: 0, data: [] });
        }
        sql += ' AND m.kamar_id = ?';
        params.push(kegRows[0].kamar_id);
      } else {
        return NextResponse.json({ success: true, count: 0, data: [] });
      }
    }

    if (jenis_kelamin) {
      sql += ' AND m.jenis_kelamin = ?';
      params.push(jenis_kelamin);
    }

    if (kelas_madin_id) {
      sql += ' AND m.kelas_madin_id = ?';
      params.push(kelas_madin_id);
    }

    if (kelas_quran_id) {
      sql += ' AND m.kelas_quran_id = ?';
      params.push(kelas_quran_id);
    }

    if (kamar_id) {
      sql += ' AND m.kamar_id = ?';
      params.push(kamar_id);
    }

    sql += ' ORDER BY m.nama ASC';

    const [rows] = await pool.execute<RowDataPacket[]>(sql, params);

    // Format descriptor from JSON string or object to array
    const formatted = rows.map(r => ({
      murid_id: r.murid_id,
      nama: r.nama,
      nis: r.nis,
      jenis_kelamin: r.jenis_kelamin,
      foto_source: r.foto_source,
      descriptor: typeof r.descriptor === 'string' ? JSON.parse(r.descriptor) : r.descriptor,
      updated_at: r.updated_at
    }));

    return NextResponse.json({ success: true, count: formatted.length, data: formatted });
  } catch (error: any) {
    console.error('Error fetching face descriptors:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token);
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401 });

    const { role } = payload as any;
    if (role !== 'admin' && role !== 'staff' && role !== 'guru' && role !== 'pengurus_asrama') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const { murid_id, descriptor, foto_source } = body;

    if (
      !murid_id ||
      !descriptor ||
      !Array.isArray(descriptor) ||
      descriptor.length !== 128 ||
      !descriptor.every((v: unknown) => typeof v === 'number' && Number.isFinite(v))
    ) {
      return NextResponse.json(
        { error: 'Parameter murid_id dan descriptor (array 128 angka valid) wajib diisi' },
        { status: 400 }
      );
    }

    const descriptorJson = JSON.stringify(descriptor);

    const sql = `
      INSERT INTO murid_face (murid_id, descriptor, foto_source)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE descriptor = VALUES(descriptor), foto_source = VALUES(foto_source), updated_at = NOW()
    `;

    await pool.execute<ResultSetHeader>(sql, [murid_id, descriptorJson, foto_source || null]);

    // Trigger instant reload pada FaceIndex di sidecar Rust (non-blocking, tidak menggagalkan enrollment)
    const rustBase = process.env.RUST_INTERNAL_URL || 'http://127.0.0.1:4000';
    const cronSecret = process.env.CRON_SECRET || '';
    fetch(`${rustBase}/api/internal/face/reload`, {
      method: 'POST',
      headers: cronSecret ? { 'x-cron-secret': cronSecret } : undefined,
      signal: AbortSignal.timeout(2000),
    }).catch(() => {});

    return NextResponse.json({ success: true, message: `Vektor wajah murid_id ${murid_id} berhasil disimpan` });
  } catch (error: any) {
    console.error('Error saving face descriptor:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
