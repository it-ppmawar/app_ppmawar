import { exportToExcel, exportToPDF, sanitizeTextForPDF } from '@/lib/exportUtils';
import { isEmptyScoreVal } from '@/lib/penilaian/calcNilai';

export interface PenilaianScoreEntry {
  harian?: string | number | null;
  lisan?: string | number | null;
  uts?: string | number | null;
  uas?: string | number | null;
  akhir?: string | number | null;
  predikat?: string | null;
  catatan?: string | null;
}

export interface ExportPenilaianParams {
  format: 'pdf' | 'excel';
  previewOnly?: boolean;
  muridList: any[];
  scores: Record<number, PenilaianScoreEntry>;
  kelasNama: string;
  selectedMapel: string;
  selectedKitab?: string;
  semester: string;
  tahunAjaran: string;
  isSemuaKelasMode: boolean;
  isLegerMode: boolean;
  guruNama?: string;
}

function formatScoreCell(val: unknown, fallback = '-'): string {
  if (val === null || val === undefined || String(val).trim() === '') return fallback;
  return String(val);
}

/**
 * Mengekspor daftar nilai santri (per mapel atau mode leger kolektif) ke PDF/Excel.
 * Mengembalikan object URL saat `format === 'pdf'` dan `previewOnly === true`.
 */
export function exportPenilaianList(params: ExportPenilaianParams): { url: string; title: string } | null {
  const {
    format,
    previewOnly = false,
    muridList,
    scores,
    kelasNama,
    selectedMapel,
    selectedKitab,
    semester,
    tahunAjaran,
    isSemuaKelasMode,
    isLegerMode,
    guruNama,
  } = params;

  if (!muridList || muridList.length === 0) return null;

  const cleanKelas = sanitizeTextForPDF(kelasNama || 'Kelas Madin') || 'Kelas Madin';
  const cleanMapel = sanitizeTextForPDF(
    isLegerMode ? 'Semua Mata Pelajaran (Leger Kolektif)' : selectedMapel || 'Mata Pelajaran'
  );
  const cleanKitab = selectedKitab && !isLegerMode ? sanitizeTextForPDF(selectedKitab) : '';

  const title = isLegerMode ? 'LEGER REKAPITULASI NILAI SANTRI' : 'DAFTAR NILAI MATA PELAJARAN SANTRI';
  const subtitleLines = [
    `Kelas Madin: ${cleanKelas}`,
    `Mata Pelajaran: ${cleanMapel}${cleanKitab ? ` (${cleanKitab})` : ''}`,
    guruNama ? `Pengampu: ${sanitizeTextForPDF(guruNama)}` : '',
    `Jumlah Santri: ${muridList.length} Santri`,
  ].filter(Boolean);
  const subtitle = subtitleLines.join('\n');
  const semesterLabel = semester === '1' ? '1 (Ganjil)' : '2 (Genap)';
  const period = `Semester ${semesterLabel} · TA ${tahunAjaran}`;

  const columns = [
    'No',
    'Nama Santri',
    'NIS',
    ...(isSemuaKelasMode ? ['Kelas'] : []),
    'Hadir',
    'Harian',
    'Lisan',
    'UTS',
    'UAS',
    'Nilai Akhir',
    'Predikat',
    isLegerMode ? 'Kelengkapan' : 'Catatan',
  ];

  const rows = muridList.map((m, idx) => {
    const s = scores[m.murid_id] || {};
    const hadir = `${m.kehadiran_persen ?? 100}%`;
    const harian = formatScoreCell(s.harian ?? m.nilai_harian);
    const lisan = !isEmptyScoreVal(s.lisan ?? m.nilai_lisan) ? String(s.lisan ?? m.nilai_lisan) : '-';
    const uts = formatScoreCell(s.uts ?? m.nilai_uts);
    const uas = formatScoreCell(s.uas ?? m.nilai_uas);
    const akhir = formatScoreCell(s.akhir ?? m.nilai_akhir);
    const predikat = formatScoreCell(s.predikat ?? m.predikat);
    const catatan = isLegerMode
      ? sanitizeTextForPDF(String(m.catatan || 'Belum Ada Nilai'))
      : sanitizeTextForPDF(String(s.catatan ?? m.catatan ?? '-')) || '-';

    return [
      idx + 1,
      sanitizeTextForPDF(m.nama || '-'),
      m.nis || '-',
      ...(isSemuaKelasMode ? [sanitizeTextForPDF(m.nama_kelas || cleanKelas)] : []),
      hadir,
      harian,
      lisan,
      uts,
      uas,
      akhir,
      predikat,
      catatan,
    ];
  });

  const safeKelas = cleanKelas.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeMapel = (isLegerMode ? 'Leger' : cleanMapel).replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTa = String(tahunAjaran || '').replace(/[^a-zA-Z0-9_-]/g, '-');
  const filename = `Nilai_${safeKelas}_${safeMapel}_Sem${semester}_${safeTa}`;

  if (format === 'excel') {
    exportToExcel({ title, subtitle, period, columns, rows, filename });
    return null;
  }

  const result = exportToPDF({
    title,
    subtitle,
    period,
    columns,
    rows,
    filename,
    orientation: 'landscape',
    previewOnly,
  });

  if (previewOnly && result) {
    return {
      url: result,
      title: isLegerMode ? 'Preview PDF Leger Nilai' : `Preview PDF Nilai — ${cleanMapel}`,
    };
  }
  return null;
}
