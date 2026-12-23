type SqlExecutor = {
  query: (sql: string, values?: any[]) => Promise<any>;
  execute?: (sql: string, values?: any[]) => Promise<any>;
};

export type AbsensiTableName =
  | 'absensi'
  | 'absensi_kegiatan'
  | 'absensi_quran'
  | 'absensi_kamar'
  | 'absensi_hijriyah';

interface TableUniqueSpec {
  table: AbsensiTableName;
  pkCol: string;
  schedCol: string;
  indexName: string;
  hasStatusPriority: boolean;
}

const TABLE_SPECS: Record<AbsensiTableName, TableUniqueSpec> = {
  absensi: {
    table: 'absensi',
    pkCol: 'absensi_id',
    schedCol: 'jadwal_madin_id',
    indexName: 'uq_absensi_jadwal_murid_tgl',
    hasStatusPriority: true,
  },
  absensi_kegiatan: {
    table: 'absensi_kegiatan',
    pkCol: 'absensi_kegiatan_id',
    schedCol: 'kegiatan_id',
    indexName: 'uq_absensi_keg_murid_tgl',
    hasStatusPriority: true,
  },
  absensi_quran: {
    table: 'absensi_quran',
    pkCol: 'absensi_quran_id',
    schedCol: 'jadwal_quran_id',
    indexName: 'uq_absensi_quran_murid_tgl',
    hasStatusPriority: true,
  },
  absensi_kamar: {
    table: 'absensi_kamar',
    pkCol: 'absensi_kamar_id',
    schedCol: 'kamar_id',
    indexName: 'uq_absensi_kamar_murid_tgl',
    hasStatusPriority: false,
  },
  absensi_hijriyah: {
    table: 'absensi_hijriyah',
    pkCol: 'absensi_hijriyah_id',
    schedCol: 'jadwal_hijriyah_id',
    indexName: 'uq_absensi_hijriyah_jadwal_murid_tgl',
    hasStatusPriority: true,
  },
};

export type AbsensiUniqueMap = Record<AbsensiTableName, boolean>;

const ensuredCache = new Map<AbsensiTableName, boolean>();
const inFlightCache = new Map<AbsensiTableName, Promise<boolean>>();

async function hasMatchingUniqueIndex(
  executor: SqlExecutor,
  spec: TableUniqueSpec
): Promise<boolean> {
  const [rows] = await executor.query(
    `SELECT INDEX_NAME, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') AS cols
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND NON_UNIQUE = 0
     GROUP BY INDEX_NAME`,
    [spec.table]
  );

  if (!Array.isArray(rows)) return false;

  const expectedCols = [spec.schedCol, 'murid_id', 'tanggal'].sort().join(',');
  return rows.some((r: any) => {
    const colList = String(r.cols || '')
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join(',');
    return colList === expectedCols;
  });
}

async function deduplicateTable(
  executor: SqlExecutor,
  spec: TableUniqueSpec
): Promise<void> {
  if (spec.hasStatusPriority) {
    // Pertahankan status terbaik (Hadir > Izin > Sakit > Alpha), lalu ID terbaru bila setara
    const rankExpr = (alias: string) =>
      `CASE LOWER(TRIM(COALESCE(${alias}.status, ''))) WHEN 'hadir' THEN 4 WHEN 'izin' THEN 3 WHEN 'sakit' THEN 2 ELSE 1 END`;

    await executor.query(
      `DELETE t1 FROM ${spec.table} t1
       INNER JOIN ${spec.table} t2
         ON t1.${spec.schedCol} = t2.${spec.schedCol}
        AND t1.murid_id = t2.murid_id
        AND t1.tanggal = t2.tanggal
        AND (
          ${rankExpr('t1')} < ${rankExpr('t2')}
          OR (${rankExpr('t1')} = ${rankExpr('t2')} AND t1.${spec.pkCol} < t2.${spec.pkCol})
        )`
    );
  } else {
    // Untuk absensi_kamar: pertahankan baris terbaru (ID terbesar)
    await executor.query(
      `DELETE t1 FROM ${spec.table} t1
       INNER JOIN ${spec.table} t2
         ON t1.${spec.schedCol} = t2.${spec.schedCol}
        AND t1.murid_id = t2.murid_id
        AND t1.tanggal = t2.tanggal
        AND t1.${spec.pkCol} < t2.${spec.pkCol}`
    );
  }
}

async function ensureSingleTableUniqueKey(
  executor: SqlExecutor,
  spec: TableUniqueSpec
): Promise<boolean> {
  try {
    if (await hasMatchingUniqueIndex(executor, spec)) {
      ensuredCache.set(spec.table, true);
      return true;
    }

    await deduplicateTable(executor, spec);

    try {
      await executor.query(
        `ALTER TABLE ${spec.table} ADD UNIQUE KEY ${spec.indexName} (${spec.schedCol}, murid_id, tanggal)`
      );
    } catch (alterErr: any) {
      // Kode MySQL 1061 = Duplicate key name (kemungkinan dibuat bersamaan oleh worker lain)
      if (alterErr?.errno !== 1061 && alterErr?.code !== 'ER_DUP_KEYNAME') {
        throw alterErr;
      }
    }

    const verified = await hasMatchingUniqueIndex(executor, spec);
    if (verified) {
      ensuredCache.set(spec.table, true);
    }
    return verified;
  } catch (err: any) {
    console.warn(`[ensureAbsensiUniqueKeys] Gagal memastikan UNIQUE KEY pada ${spec.table}:`, err?.message || err);
    return false;
  }
}

/**
 * Memastikan tabel absensi santri memiliki UNIQUE KEY pada (jadwal_id, murid_id, tanggal)
 * agar tahan terhadap scan ganda maupun race condition dari dua perangkat bersamaan.
 */
export async function ensureAbsensiUniqueKeys(
  executor: SqlExecutor
): Promise<AbsensiUniqueMap> {
  const tables = Object.keys(TABLE_SPECS) as AbsensiTableName[];
  const result = {} as AbsensiUniqueMap;

  await Promise.all(
    tables.map(async (table) => {
      if (ensuredCache.get(table) === true) {
        result[table] = true;
        return;
      }

      let pending = inFlightCache.get(table);
      if (!pending) {
        pending = ensureSingleTableUniqueKey(executor, TABLE_SPECS[table]).finally(() => {
          inFlightCache.delete(table);
        });
        inFlightCache.set(table, pending);
      }
      result[table] = await pending;
    })
  );

  return result;
}

export type RecordAttendanceOutcome =
  | { outcome: 'recorded' }
  | { outcome: 'already_hadir'; existingStatus: string; existingKeterangan: string }
  | { outcome: 'preserved_izin_sakit'; existingStatus: string; existingKeterangan: string };

/**
 * Mencatat kehadiran santri secara aman tanpa menimpa status Hadir/Izin/Sakit
 * dan tanpa membuat baris ganda (atomic via INSERT IGNORE + UNIQUE KEY bila tersedia).
 */
export async function recordStudentAttendance(
  executor: SqlExecutor,
  opts: {
    table: Exclude<AbsensiTableName, 'absensi_kamar' | 'absensi_hijriyah'>;
    schedId: number;
    muridId: number;
    tanggal: string;
    keterangan: string;
    hasUniqueKey: boolean;
  }
): Promise<RecordAttendanceOutcome> {
  const spec = TABLE_SPECS[opts.table];

  const classifyExisting = (row: any): RecordAttendanceOutcome => {
    const rawStatus = String(row?.status || '').trim();
    const stLower = rawStatus.toLowerCase();
    const ket = String(row?.keterangan || '').trim();
    if (stLower === 'izin' || stLower === 'sakit') {
      return {
        outcome: 'preserved_izin_sakit',
        existingStatus: stLower === 'izin' ? 'Izin' : 'Sakit',
        existingKeterangan: ket,
      };
    }
    return {
      outcome: 'already_hadir',
      existingStatus: rawStatus || 'Hadir',
      existingKeterangan: ket,
    };
  };

  if (opts.hasUniqueKey) {
    // 1. Coba INSERT IGNORE secara atomik — bila baris belum ada, langsung tercatat Hadir
    const [insertRes] = await executor.query(
      `INSERT IGNORE INTO ${spec.table} (${spec.schedCol}, murid_id, tanggal, status, keterangan)
       VALUES (?, ?, ?, 'Hadir', ?)`,
      [opts.schedId, opts.muridId, opts.tanggal, opts.keterangan]
    );
    if (Number(insertRes?.affectedRows || 0) > 0) {
      return { outcome: 'recorded' };
    }

    // 2. Jika sudah ada tapi masih Alpha/kosong (mis. dari auto-alpha), promosikan ke Hadir
    const [updateRes] = await executor.query(
      `UPDATE ${spec.table}
       SET status = 'Hadir', keterangan = ?
       WHERE ${spec.schedCol} = ? AND murid_id = ? AND tanggal = ?
         AND (LOWER(TRIM(COALESCE(status, ''))) IN ('alpha', 'alpa', '') OR status IS NULL)`,
      [opts.keterangan, opts.schedId, opts.muridId, opts.tanggal]
    );
    if (Number(updateRes?.affectedRows || 0) > 0) {
      return { outcome: 'recorded' };
    }

    // 3. Sudah Hadir / Izin / Sakit — jangan ditimpa!
    const [existingRows] = await executor.query(
      `SELECT status, keterangan FROM ${spec.table}
       WHERE ${spec.schedCol} = ? AND murid_id = ? AND tanggal = ?
       LIMIT 1`,
      [opts.schedId, opts.muridId, opts.tanggal]
    );
    return classifyExisting(Array.isArray(existingRows) ? existingRows[0] : null);
  }

  // Fallback jika UNIQUE KEY belum berhasil dibuat (mis. batasan hak DDL DB)
  const [existingRows] = await executor.query(
    `SELECT ${spec.pkCol} AS pk_id, status, keterangan FROM ${spec.table}
     WHERE ${spec.schedCol} = ? AND murid_id = ? AND tanggal = ?
     LIMIT 1`,
    [opts.schedId, opts.muridId, opts.tanggal]
  );

  if (!Array.isArray(existingRows) || existingRows.length === 0) {
    await executor.query(
      `INSERT INTO ${spec.table} (${spec.schedCol}, murid_id, tanggal, status, keterangan)
       VALUES (?, ?, ?, 'Hadir', ?)`,
      [opts.schedId, opts.muridId, opts.tanggal, opts.keterangan]
    );
    return { outcome: 'recorded' };
  }

  const row = existingRows[0];
  const stLower = String(row.status || '').trim().toLowerCase();
  if (stLower === 'alpha' || stLower === 'alpa' || stLower === '') {
    await executor.query(
      `UPDATE ${spec.table} SET status = 'Hadir', keterangan = ? WHERE ${spec.pkCol} = ?`,
      [opts.keterangan, row.pk_id]
    );
    return { outcome: 'recorded' };
  }

  return classifyExisting(row);
}

/**
 * Mencatat absensi kamar harian secara aman (opsional, hanya dipanggil saat toggle aktif).
 */
export async function recordKamarAttendance(
  executor: SqlExecutor,
  opts: {
    kamarId: number;
    muridId: number;
    tanggal: string;
    waktu: string;
    hasUniqueKey: boolean;
  }
): Promise<'masuk' | 'update_keluar'> {
  if (opts.hasUniqueKey) {
    const [insertRes] = await executor.query(
      `INSERT IGNORE INTO absensi_kamar (kamar_id, murid_id, tanggal, waktu_masuk, status)
       VALUES (?, ?, ?, ?, 'Masuk')`,
      [opts.kamarId, opts.muridId, opts.tanggal, opts.waktu]
    );
    if (Number(insertRes?.affectedRows || 0) > 0) {
      return 'masuk';
    }
    await executor.query(
      `UPDATE absensi_kamar SET waktu_keluar = ?, status = 'Masuk'
       WHERE murid_id = ? AND kamar_id = ? AND tanggal = ?`,
      [opts.waktu, opts.muridId, opts.kamarId, opts.tanggal]
    );
    return 'update_keluar';
  }

  const [existingKamar] = await executor.query(
    'SELECT absensi_kamar_id FROM absensi_kamar WHERE murid_id = ? AND kamar_id = ? AND tanggal = ? LIMIT 1',
    [opts.muridId, opts.kamarId, opts.tanggal]
  );
  if (!Array.isArray(existingKamar) || existingKamar.length === 0) {
    await executor.query(
      'INSERT INTO absensi_kamar (kamar_id, murid_id, tanggal, waktu_masuk, status) VALUES (?, ?, ?, ?, ?)',
      [opts.kamarId, opts.muridId, opts.tanggal, opts.waktu, 'Masuk']
    );
    return 'masuk';
  }
  await executor.query(
    'UPDATE absensi_kamar SET waktu_keluar = ?, status = ? WHERE absensi_kamar_id = ?',
    [opts.waktu, 'Masuk', existingKamar[0].absensi_kamar_id]
  );
  return 'update_keluar';
}
