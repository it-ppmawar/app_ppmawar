import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { sanitizeTextForPDF } from '@/lib/exportUtils';
import {
  calcNilaiAkhir,
  calcPredikat,
  calcPredikatFromInput,
  isEmptyPredikat,
  isEmptyScoreVal,
} from '@/lib/penilaian/calcNilai';

export interface MatrixMapelCol {
  key: string;
  mata_pelajaran: string;
  kitab?: string;
  guru_id?: number | null;
  guru_nama?: string;
  guru_code?: string;
  can_edit: boolean;
  filled_count?: number;
  total_santri?: number;
}

export interface MatrixMuridRow {
  murid_id: number;
  nama: string;
  nis: string;
  foto?: string;
  nama_kelas?: string;
  kehadiran_persen?: number;
  kehadiran_hadir?: number;
  kehadiran_total?: number;
}

export interface MatrixCellData {
  harian: string;
  lisan: string;
  uas: string;
  akhir: string;
  predikat: string;
  catatan: string;
}

export type MatrixScoreMode = 'akhir' | 'harian' | 'lisan' | 'uas';

function safeFileSegment(text: string): string {
  return sanitizeTextForPDF(text || 'Kelas')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || 'Kelas';
}

function formatNum(val: unknown): string {
  if (isEmptyScoreVal(val)) return '-';
  const num = Number(val);
  if (!Number.isFinite(num)) return '-';
  return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, '');
}

/** Menghitung ringkasan nilai satu santri lintas seluruh mapel kelas. */
export function computeMuridMatrixSummary(
  muridId: number,
  mapels: MatrixMapelCol[],
  cells: Record<number, Record<string, MatrixCellData>>
) {
  const row = cells[muridId] || {};
  let filledCount = 0;
  let sumAkhir = 0;
  let akhirCount = 0;

  for (const col of mapels) {
    const cell = row[col.key];
    if (!cell) continue;
    const hasAny =
      !isEmptyScoreVal(cell.harian) ||
      !isEmptyScoreVal(cell.lisan) ||
      !isEmptyScoreVal(cell.uas) ||
      !isEmptyScoreVal(cell.akhir);
    if (hasAny) filledCount++;

    if (!isEmptyScoreVal(cell.akhir)) {
      const n = Number(cell.akhir);
      if (Number.isFinite(n)) {
        sumAkhir += n;
        akhirCount++;
      }
    }
  }

  const average = akhirCount > 0 ? Math.round((sumAkhir / akhirCount) * 100) / 100 : null;
  const predikat = average !== null ? (average === 0 ? 'E' : calcPredikat(average)) : '-';
  return {
    filledCount,
    totalMapel: mapels.length,
    average,
    predikat,
  };
}

/** Mengekspor Leger Matriks Kelas (Santri × Mapel) ke PDF Landscape. */
export function exportMatrixPenilaianPDF(params: {
  kelasNama: string;
  semester: string;
  tahunAjaran: string;
  mapels: MatrixMapelCol[];
  murids: MatrixMuridRow[];
  cells: Record<number, Record<string, MatrixCellData>>;
  mode?: MatrixScoreMode;
  previewOnly?: boolean;
}): { url: string; title: string } | null {
  const {
    kelasNama,
    semester,
    tahunAjaran,
    mapels,
    murids,
    cells,
    mode = 'akhir',
    previewOnly = false,
  } = params;

  if (!murids.length) return null;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: mapels.length > 10 ? 'a3' : 'a4',
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const modeLabel =
    mode === 'harian'
      ? 'NILAI HARIAN'
      : mode === 'lisan'
        ? 'NILAI LISAN'
        : mode === 'uas'
          ? 'NILAI UAS'
          : 'NILAI AKHIR';
  const semLabel = semester === '1' ? '1 (Ganjil)' : '2 (Genap)';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(17, 24, 39);
  doc.text(`LEGER MATRIKS ${modeLabel}`, pageWidth / 2, 13, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(55, 65, 81);
  doc.text(
    `Pondok Pesantren Matholi'ul Anwar — Madrasah Diniyah`,
    pageWidth / 2,
    18.5,
    { align: 'center' }
  );

  doc.setFontSize(8.5);
  doc.setTextColor(75, 85, 99);
  doc.text(
    `Kelas: ${sanitizeTextForPDF(kelasNama)}   |   Semester ${semLabel}   |   TA ${tahunAjaran}   |   ${murids.length} Santri · ${mapels.length} Mapel`,
    pageWidth / 2,
    23.5,
    { align: 'center' }
  );

  const headRow = [
    'No',
    'Nama Santri',
    'NIS',
    ...mapels.map(m => {
      const cleanName = sanitizeTextForPDF(m.mata_pelajaran);
      const code = m.guru_code ? `\n(${m.guru_code})` : '';
      return `${cleanName}${code}`;
    }),
    'Lengkap',
    'Rerata',
    'Pred.',
  ];

  const bodyRows = murids.map((m, idx) => {
    const row = cells[m.murid_id] || {};
    const summary = computeMuridMatrixSummary(m.murid_id, mapels, cells);
    const scores = mapels.map(col => {
      const c = row[col.key];
      if (!c) return '-';
      const raw =
        mode === 'harian'
          ? c.harian
          : mode === 'lisan'
            ? c.lisan
            : mode === 'uas'
              ? c.uas
              : c.akhir;
      return formatNum(raw);
    });
    return [
      String(idx + 1),
      sanitizeTextForPDF(m.nama || '-'),
      m.nis || '-',
      ...scores,
      `${summary.filledCount}/${summary.totalMapel}`,
      summary.average !== null ? formatNum(summary.average) : '-',
      summary.predikat,
    ];
  });

  // Baris rata-rata kelas per mata pelajaran
  const avgRow = [
    '',
    'Rata-rata Kelas',
    '',
    ...mapels.map(col => {
      let sum = 0;
      let count = 0;
      for (const m of murids) {
        const c = cells[m.murid_id]?.[col.key];
        const raw =
          mode === 'harian'
            ? c?.harian
            : mode === 'lisan'
              ? c?.lisan
              : mode === 'uas'
                ? c?.uas
                : c?.akhir;
        if (!isEmptyScoreVal(raw)) {
          const n = Number(raw);
          if (Number.isFinite(n)) {
            sum += n;
            count++;
          }
        }
      }
      return count > 0 ? formatNum(Math.round((sum / count) * 10) / 10) : '-';
    }),
    '',
    (() => {
      let sum = 0;
      let count = 0;
      for (const m of murids) {
        const s = computeMuridMatrixSummary(m.murid_id, mapels, cells);
        if (s.average !== null) {
          sum += s.average;
          count++;
        }
      }
      return count > 0 ? formatNum(Math.round((sum / count) * 10) / 10) : '-';
    })(),
    '',
  ];

  const colStyles: Record<number, any> = {
    0: { halign: 'center', cellWidth: 8 },
    1: { halign: 'left', cellWidth: mapels.length > 10 ? 48 : 42 },
    2: { halign: 'center', cellWidth: 20 },
  };
  const summaryStart = 3 + mapels.length;
  colStyles[summaryStart] = { halign: 'center', cellWidth: 14, fontStyle: 'bold' };
  colStyles[summaryStart + 1] = { halign: 'center', cellWidth: 14, fontStyle: 'bold' };
  colStyles[summaryStart + 2] = { halign: 'center', cellWidth: 12, fontStyle: 'bold' };

  const dynamicFontSize = mapels.length > 12 ? 6.5 : mapels.length > 8 ? 7.2 : 8;

  autoTable(doc, {
    startY: 28,
    head: [headRow],
    body: bodyRows,
    foot: [avgRow],
    theme: 'grid',
    styles: {
      fontSize: dynamicFontSize,
      cellPadding: 1.4,
      halign: 'center',
      valign: 'middle',
      lineColor: [209, 213, 219],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [180, 83, 9],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: dynamicFontSize,
    },
    footStyles: {
      fillColor: [254, 243, 199],
      textColor: [120, 53, 15],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [250, 250, 249],
    },
    columnStyles: colStyles,
    margin: { left: 10, right: 10, bottom: 14 },
  });

  // Legenda Kode Guru di bawah tabel jika ruang cukup
  const finalY = (doc as any).lastAutoTable?.finalY || 180;
  const gurus = mapels.filter(m => m.guru_code && m.guru_nama);
  if (gurus.length > 0 && finalY + 14 < doc.internal.pageSize.getHeight() - 8) {
    doc.setFontSize(7);
    doc.setTextColor(75, 85, 99);
    const legendText = gurus
      .map(m => `${m.guru_code}: ${sanitizeTextForPDF(m.guru_nama || '-')} (${sanitizeTextForPDF(m.mata_pelajaran)})`)
      .join('  •  ');
    const wrapped = doc.splitTextToSize(`Kode Pengampu: ${legendText}`, pageWidth - 20);
    doc.text(wrapped, 10, finalY + 6);
  }

  const filename = `Leger_Matriks_${safeFileSegment(kelasNama)}_Sem${semester}_${safeFileSegment(tahunAjaran)}.pdf`;

  if (previewOnly) {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    return {
      url,
      title: `Preview Leger Matriks — ${sanitizeTextForPDF(kelasNama)}`,
    };
  }

  doc.save(filename);
  return null;
}

function buildMatrixSheet(
  mapels: MatrixMapelCol[],
  murids: MatrixMuridRow[],
  cells: Record<number, Record<string, MatrixCellData>>,
  mode: MatrixScoreMode,
  kelasNama: string,
  semester: string,
  tahunAjaran: string,
  includeSummary: boolean,
  isTemplate: boolean
) {
  const modeTitle =
    mode === 'harian'
      ? 'NILAI HARIAN'
      : mode === 'lisan'
        ? 'NILAI UJIAN LISAN'
        : mode === 'uas'
          ? 'NILAI UAS'
          : 'NILAI AKHIR (OTOMATIS / MANUAL)';
  const semLabel = semester === '1' ? 'Semester 1 (Ganjil)' : 'Semester 2 (Genap)';

  const headerRow = [
    'No',
    'NIS',
    'Nama Santri',
    ...mapels.map(m => m.mata_pelajaran),
    ...(includeSummary ? ['Lengkap', 'Rerata Akhir', 'Predikat'] : []),
  ];

  const dataRows = murids.map((m, idx) => {
    const row = cells[m.murid_id] || {};
    const summary = computeMuridMatrixSummary(m.murid_id, mapels, cells);
    const vals = mapels.map(col => {
      const c = row[col.key];
      if (!c) return '';
      const raw =
        mode === 'harian'
          ? c.harian
          : mode === 'lisan'
            ? c.lisan
            : mode === 'uas'
              ? c.uas
              : c.akhir;
      if (isEmptyScoreVal(raw)) return '';
      const n = Number(raw);
      return Number.isFinite(n) ? n : '';
    });

    return [
      idx + 1,
      m.nis || '',
      m.nama || '',
      ...vals,
      ...(includeSummary
        ? [
            `${summary.filledCount}/${summary.totalMapel}`,
            summary.average !== null ? summary.average : '',
            summary.predikat !== '-' ? summary.predikat : '',
          ]
        : []),
    ];
  });

  const aoa: any[][] = [
    [`${isTemplate ? 'TEMPLAT IMPOR' : 'LEGER MATRIKS'} — ${modeTitle}`],
    [`Kelas: ${kelasNama} | ${semLabel} | Tahun Ajaran: ${tahunAjaran}`],
    isTemplate
      ? ['Isi angka 0-100 pada sel mapel. Jangan ubah kolom NIS, Nama Santri, dan baris header mapel. Sel kosong tidak menghapus data lama.']
      : ["Pondok Pesantren Matholi'ul Anwar — Madrasah Diniyah (Komponen: Harian, Lisan, UAS — rata-rata seimbang)"],
    [],
    headerRow,
    ...dataRows,
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 30 },
    ...mapels.map(m => ({ wch: Math.max(12, Math.min(24, m.mata_pelajaran.length + 4)) })),
    ...(includeSummary ? [{ wch: 10 }, { wch: 13 }, { wch: 10 }] : []),
  ];
  return ws;
}

/** Mengekspor Leger Matriks Kelas multi-sheet (Nilai Akhir, Harian, UAS, Pengampu) ke Excel (.xlsx). */
export function exportMatrixPenilaianExcel(params: {
  kelasNama: string;
  semester: string;
  tahunAjaran: string;
  mapels: MatrixMapelCol[];
  murids: MatrixMuridRow[];
  cells: Record<number, Record<string, MatrixCellData>>;
}) {
  const { kelasNama, semester, tahunAjaran, mapels, murids, cells } = params;
  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(mapels, murids, cells, 'akhir', kelasNama, semester, tahunAjaran, true, false),
    'Nilai Akhir'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(mapels, murids, cells, 'harian', kelasNama, semester, tahunAjaran, false, false),
    'Harian'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(mapels, murids, cells, 'lisan', kelasNama, semester, tahunAjaran, false, false),
    'Lisan'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(mapels, murids, cells, 'uas', kelasNama, semester, tahunAjaran, false, false),
    'UAS'
  );

  const guruSheetData = [
    ['DAFTAR MATA PELAJARAN & PENGAMPU'],
    [`Kelas: ${kelasNama} | Semester ${semester} | TA ${tahunAjaran}`],
    [],
    ['Kode', 'Mata Pelajaran', 'Kitab', 'Guru Pengampu', 'Terisi', 'Total Santri'],
    ...mapels.map(m => [
      m.guru_code || '-',
      m.mata_pelajaran,
      m.kitab || '-',
      m.guru_nama || '-',
      m.filled_count ?? 0,
      m.total_santri ?? murids.length,
    ]),
  ];
  const wsGuru = XLSX.utils.aoa_to_sheet(guruSheetData);
  wsGuru['!cols'] = [{ wch: 8 }, { wch: 24 }, { wch: 22 }, { wch: 28 }, { wch: 10 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsGuru, 'Pengampu');

  const filename = `Leger_Matriks_${safeFileSegment(kelasNama)}_Sem${semester}_${safeFileSegment(tahunAjaran)}.xlsx`;
  XLSX.writeFile(wb, filename);
}

/** Mengunduh templat Excel siap isi / revisi untuk Matriks Kelas tertentu. */
export function downloadMatrixTemplateExcel(params: {
  kelasNama: string;
  semester: string;
  tahunAjaran: string;
  mapels: MatrixMapelCol[];
  murids: MatrixMuridRow[];
  cells: Record<number, Record<string, MatrixCellData>>;
}) {
  const { kelasNama, semester, tahunAjaran, mapels, murids, cells } = params;
  // Hanya sertakan kolom mapel yang boleh diedit oleh pengguna saat membuat templat
  const editableMapels = mapels.filter(m => m.can_edit);
  const targetMapels = editableMapels.length > 0 ? editableMapels : mapels;
  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(targetMapels, murids, cells, 'harian', kelasNama, semester, tahunAjaran, false, true),
    'Harian'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(targetMapels, murids, cells, 'lisan', kelasNama, semester, tahunAjaran, false, true),
    'Lisan'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(targetMapels, murids, cells, 'uas', kelasNama, semester, tahunAjaran, false, true),
    'UAS'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildMatrixSheet(targetMapels, murids, cells, 'akhir', kelasNama, semester, tahunAjaran, false, true),
    'Nilai Akhir'
  );

  const guideData = [
    ['PETUNJUK PENGISIAN TEMPLAT NILAI MATRIKS KELAS'],
    [`Kelas: ${kelasNama} | Semester ${semester} | Tahun Ajaran: ${tahunAjaran}`],
    [],
    ['1. Gunakan sheet "Harian" untuk Nilai Harian.'],
    ['2. Gunakan sheet "Lisan" untuk Nilai Ujian Lisan (kosongkan untuk mapel non-lisan).'],
    ['3. Gunakan sheet "UAS" untuk Nilai UAS.'],
    ['4. Sheet "Nilai Akhir" bersifat opsional (override manual). Jika dibiarkan kosong, sistem menghitung rata-rata seimbang komponen yang terisi (Harian, Lisan, UAS).'],
    ['4. Masukkan angka rentang 0 sampai 100 (boleh desimal, misalnya 85.5).'],
    ['5. Jangan mengubah header nama mata pelajaran serta kolom NIS / Nama Santri agar pencocokan berjalan tepat.'],
    ['6. Nilai yang sudah tersimpan saat ini sudah dimuat sebagai isi awal. Sel kosong tidak menghapus data lama.'],
    ['7. Simpan berkas dalam format .xlsx lalu unggah melalui tombol "Impor" di sub-tab Matriks Kelas.'],
    [],
    ['DAFTAR MAPEL PADA TEMPLAT INI:'],
    ['Kode', 'Mata Pelajaran', 'Pengampu'],
    ...targetMapels.map(m => [m.guru_code || '-', m.mata_pelajaran, m.guru_nama || '-']),
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideData);
  wsGuide['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 34 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  const filename = `Templat_Matriks_Nilai_${safeFileSegment(kelasNama)}_Sem${semester}_${safeFileSegment(tahunAjaran)}.xlsx`;
  XLSX.writeFile(wb, filename);
}

export interface MatrixImportChange {
  murid_id: number;
  murid_nama: string;
  mapel_key: string;
  mata_pelajaran: string;
  harian: string;
  lisan: string;
  uas: string;
  akhir: string;
  predikat: string;
  catatan: string;
}

export interface MatrixImportPreview {
  changes: MatrixImportChange[];
  matchedStudents: number;
  matchedMapels: string[];
  ignoredReadOnlyCount: number;
  invalidValueWarnings: string[];
  unmatchedStudents: string[];
  unmatchedColumns: string[];
  sheetsParsed: string[];
}

function cleanNameStr(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Membaca file Excel (multi-sheet Harian/UAS/Nilai Akhir maupun 1-sheet Santri × Mapel) untuk pratinjau impor. */
export async function parseMatrixImportExcel(params: {
  file: File;
  mapels: MatrixMapelCol[];
  murids: MatrixMuridRow[];
  existingCells: Record<number, Record<string, MatrixCellData>>;
}): Promise<MatrixImportPreview> {
  const { file, mapels, murids, existingCells } = params;
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });

  const nisMap = new Map<string, MatrixMuridRow>();
  const exactNameMap = new Map<string, MatrixMuridRow>();
  const cleanNameMap = new Map<string, MatrixMuridRow>();
  murids.forEach(m => {
    if (m.nis) nisMap.set(String(m.nis).trim().toLowerCase(), m);
    if (m.nama) {
      exactNameMap.set(m.nama.trim().toLowerCase(), m);
      cleanNameMap.set(cleanNameStr(m.nama), m);
    }
  });

  const mapelByKey = new Map<string, MatrixMapelCol>();
  mapels.forEach(col => {
    mapelByKey.set(col.key.toLowerCase(), col);
    mapelByKey.set(col.mata_pelajaran.trim().toLowerCase(), col);
  });

  const skipSheetNames = ['petunjuk', 'pengampu', 'guide', 'info'];
  const skipCols = new Set(['no', 'no.', 'nis', 'nama', 'nama santri', 'santri', 'kelas', 'lengkap', 'rerata', 'rerata akhir', 'rata-rata', 'predikat', 'pred.', 'kamar', 'alamat']);

  const mergedUpdates = new Map<string, {
    murid: MatrixMuridRow;
    col: MatrixMapelCol;
    harian?: string;
    lisan?: string;
    uas?: string;
    akhir?: string;
  }>();

  const matchedStudentIds = new Set<number>();
  const matchedMapelSet = new Set<string>();
  const unmatchedStudentSet = new Set<string>();
  const unmatchedColSet = new Set<string>();
  const invalidWarnings: string[] = [];
  const sheetsParsed: string[] = [];
  let ignoredReadOnlyCount = 0;

  for (const sheetName of wb.SheetNames) {
    const sLower = sheetName.trim().toLowerCase();
    if (skipSheetNames.some(skip => sLower.includes(skip))) continue;

    let field: MatrixScoreMode | null = null;
    if (sLower.includes('harian')) field = 'harian';
    else if (sLower.includes('lisan')) field = 'lisan';
    else if (sLower.includes('uas')) field = 'uas';
    else if (sLower.includes('akhir') || sLower.includes('leger')) field = 'akhir';
    else if (wb.SheetNames.length === 1) field = 'akhir';
    else continue;

    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
    if (!rows || rows.length === 0) continue;

    // Cari baris header (mengandung NIS atau Nama Santri)
    let headerIdx = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const cellsLower = rows[i].map((c: any) => String(c || '').trim().toLowerCase());
      if (cellsLower.some(c => c === 'nis' || c === 'nama santri' || c === 'nama')) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) continue;

    sheetsParsed.push(`${sheetName} → ${field === 'harian' ? 'Harian' : field === 'lisan' ? 'Lisan' : field === 'uas' ? 'UAS' : 'Nilai Akhir'}`);
    const headerRow = rows[headerIdx].map((c: any) => String(c || '').trim());
    const nisColIdx = headerRow.findIndex(h => h.toLowerCase() === 'nis');
    const nameColIdx = headerRow.findIndex(h => ['nama santri', 'nama', 'santri'].includes(h.toLowerCase()));

    const mapelCols: Array<{ colIdx: number; col: MatrixMapelCol }> = [];
    headerRow.forEach((h, colIdx) => {
      if (!h) return;
      const hLower = h.toLowerCase();
      if (skipCols.has(hLower)) return;
      const matched = mapelByKey.get(hLower);
      if (matched) {
        mapelCols.push({ colIdx, col: matched });
        matchedMapelSet.add(matched.mata_pelajaran);
      } else {
        unmatchedColSet.add(h);
      }
    });

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const rowData = rows[r];
      if (!rowData || rowData.every(v => String(v ?? '').trim() === '')) continue;

      const rawNis = nisColIdx >= 0 ? String(rowData[nisColIdx] ?? '').trim() : '';
      const rawName = nameColIdx >= 0 ? String(rowData[nameColIdx] ?? '').trim() : '';
      if (!rawNis && !rawName) continue;
      if (rawName.toLowerCase().startsWith('rata-rata')) continue;

      let student: MatrixMuridRow | undefined;
      if (rawNis) student = nisMap.get(rawNis.toLowerCase());
      if (!student && rawName) student = exactNameMap.get(rawName.toLowerCase());
      if (!student && rawName) student = cleanNameMap.get(cleanNameStr(rawName));

      if (!student) {
        unmatchedStudentSet.add(rawName || rawNis);
        continue;
      }
      matchedStudentIds.add(student.murid_id);

      for (const { colIdx, col } of mapelCols) {
        const rawCell = rowData[colIdx];
        const strVal = String(rawCell ?? '').trim().replace(',', '.');
        if (strVal === '' || strVal === '-') continue;

        const num = Number(strVal);
        if (!Number.isFinite(num) || num < 0 || num > 100) {
          invalidWarnings.push(`${sheetName} · ${student.nama} · ${col.mata_pelajaran}: "${strVal}" (harus angka 0–100)`);
          continue;
        }

        if (!col.can_edit) {
          ignoredReadOnlyCount++;
          continue;
        }

        const key = `${student.murid_id}::${col.key}`;
        const prev = mergedUpdates.get(key) || { murid: student, col };
        prev[field] = String(Math.round(num * 100) / 100);
        mergedUpdates.set(key, prev);
      }
    }
  }

  const changes: MatrixImportChange[] = [];
  for (const item of mergedUpdates.values()) {
    const existing = existingCells[item.murid.murid_id]?.[item.col.key] || {
      harian: '',
      lisan: '',
      uas: '',
      akhir: '',
      predikat: '',
      catatan: '',
    };

    const nextHarian = item.harian !== undefined ? item.harian : existing.harian;
    const nextLisan = item.lisan !== undefined ? item.lisan : existing.lisan;
    const nextUas = item.uas !== undefined ? item.uas : existing.uas;

    let nextAkhir = existing.akhir;
    if (item.akhir !== undefined) {
      nextAkhir = item.akhir;
    } else if (item.harian !== undefined || item.lisan !== undefined || item.uas !== undefined) {
      const auto = calcNilaiAkhir({ harian: nextHarian, lisan: nextLisan, uas: nextUas });
      nextAkhir = auto !== null ? String(auto) : '';
    }

    const nextPred = !isEmptyScoreVal(nextAkhir)
      ? calcPredikatFromInput(nextAkhir, '-')
      : !isEmptyPredikat(existing.predikat)
        ? existing.predikat
        : '-';

    const changed =
      nextHarian !== existing.harian ||
      nextLisan !== existing.lisan ||
      nextUas !== existing.uas ||
      nextAkhir !== existing.akhir;
    if (!changed) continue;

    changes.push({
      murid_id: item.murid.murid_id,
      murid_nama: item.murid.nama,
      mapel_key: item.col.key,
      mata_pelajaran: item.col.mata_pelajaran,
      harian: nextHarian,
      lisan: nextLisan,
      uas: nextUas,
      akhir: nextAkhir,
      predikat: nextPred,
      catatan: existing.catatan || '',
    });
  }

  return {
    changes,
    matchedStudents: matchedStudentIds.size,
    matchedMapels: Array.from(matchedMapelSet),
    ignoredReadOnlyCount,
    invalidValueWarnings: invalidWarnings.slice(0, 20),
    unmatchedStudents: Array.from(unmatchedStudentSet).slice(0, 20),
    unmatchedColumns: Array.from(unmatchedColSet).slice(0, 20),
    sheetsParsed,
  };
}
