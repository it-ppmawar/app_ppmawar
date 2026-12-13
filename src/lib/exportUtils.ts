import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export interface ExportOptions {
  title: string;
  subtitle?: string;
  period?: string;
  columns: string[];
  rows: any[][];
  filename: string;
  orientation?: 'portrait' | 'landscape';
  chartImg?: string;
  stats?: {
    hadir: number;
    izin: number;
    sakit: number;
    alpha: number;
    total: number;
    persentase: number;
  };
}

/**
 * Membersihkan emoji dan karakter di luar WinAnsi/ASCII yang tidak didukung oleh font standar jsPDF (Helvetica)
 * agar tidak menghasilkan karakter rusak seperti Ø=Üs, '(, Ø>ÝÕ pada dokumen PDF.
 */
export function sanitizeTextForPDF(text: string): string {
  if (!text) return '';
  return text
    .replace(/[\u{1F300}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA70}-\u{1FAFF}\u{FE00}-\u{FE0F}]/gu, '')
    .split('\n')
    .map(line => line.trim().replace(/\s+/g, ' '))
    .join('\n')
    .trim();
}

/**
 * Mengonversi elemen SVG menjadi URL data PNG resolusi tinggi (2x)
 * dengan latar belakang putih serta atribut font/warna eksplisit agar teks sumbu tidak terpotong di PDF.
 */
export function svgToDataUrl(svgId: string): Promise<string | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const el = document.getElementById(svgId) as SVGSVGElement | null;
  if (!el) return Promise.resolve(null);

  const cloned = el.cloneNode(true) as SVGSVGElement;

  cloned.querySelectorAll('line').forEach((line) => {
    const stroke = line.getAttribute('stroke');
    if (!stroke || stroke === 'currentColor') {
      line.setAttribute('stroke', '#e2e8f0');
    }
  });

  cloned.querySelectorAll('text').forEach((text) => {
    const fill = text.getAttribute('fill');
    if (!fill || fill === 'currentColor') {
      text.setAttribute('fill', '#64748b');
    }
    if (!text.getAttribute('font-family')) {
      text.setAttribute('font-family', 'Arial, Helvetica, sans-serif');
    }
    if (!text.getAttribute('font-size')) {
      text.setAttribute('font-size', '11');
    }
    if (!text.getAttribute('font-weight')) {
      text.setAttribute('font-weight', '600');
    }
  });

  const vb = el.viewBox?.baseVal;
  const width = vb?.width || 800;
  const height = vb?.height || 210;

  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('width', String(width));
  bgRect.setAttribute('height', String(height));
  bgRect.setAttribute('fill', '#ffffff');
  cloned.insertBefore(bgRect, cloned.firstChild);

  cloned.setAttribute('width', String(width));
  cloned.setAttribute('height', String(height));

  const serialized = new XMLSerializer().serializeToString(cloned);
  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** Menggambar bar legenda warna garis grafik tren kehadiran (Hadir, Izin, Sakit, Alpha, Target 85%) di PDF. */
function drawTrendChartLegend(doc: jsPDF, startY: number, pageWidth: number): number {
  const items: Array<{
    label: string;
    stroke: [number, number, number];
    fill: [number, number, number];
    text: [number, number, number];
    kind: 'dot' | 'dash';
  }> = [
    { label: 'Hadir', stroke: [16, 185, 129], fill: [236, 253, 245], text: [6, 95, 70], kind: 'dot' },
    { label: 'Izin', stroke: [59, 130, 246], fill: [239, 246, 255], text: [30, 64, 175], kind: 'dot' },
    { label: 'Sakit', stroke: [249, 115, 22], fill: [255, 247, 237], text: [154, 52, 18], kind: 'dot' },
    { label: 'Alpha', stroke: [239, 68, 68], fill: [254, 242, 242], text: [153, 27, 27], kind: 'dot' },
    { label: 'Target 85%', stroke: [245, 158, 11], fill: [255, 251, 235], text: [146, 64, 14], kind: 'dash' },
  ];

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);

  const pillH = 5.2;
  const gap = 2.4;
  const widths = items.map((item) => {
    const markerW = item.kind === 'dash' ? 4.4 : 3.2;
    return 2.6 + markerW + 1.4 + doc.getTextWidth(item.label) + 2.4;
  });
  const totalW = widths.reduce((sum, w) => sum + w, 0) + gap * (items.length - 1);
  let curX = Math.max(14, (pageWidth - totalW) / 2);
  const centerY = startY + pillH / 2;

  items.forEach((item, idx) => {
    const w = widths[idx];
    doc.setFillColor(...item.fill);
    doc.setDrawColor(...item.stroke);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([], 0);
    doc.roundedRect(curX, startY, w, pillH, 1.4, 1.4, 'FD');

    if (item.kind === 'dot') {
      doc.setFillColor(...item.stroke);
      doc.circle(curX + 3.4, centerY, 0.95, 'F');
      doc.setTextColor(...item.text);
      doc.text(item.label, curX + 5.8, startY + 3.55);
    } else {
      doc.setDrawColor(...item.stroke);
      doc.setLineWidth(0.55);
      doc.setLineDashPattern([1.2, 0.8], 0);
      doc.line(curX + 2.4, centerY, curX + 6.4, centerY);
      doc.setLineDashPattern([], 0);
      doc.setTextColor(...item.text);
      doc.text(item.label, curX + 7.6, startY + 3.55);
    }

    curX += w + gap;
  });

  // Reset style agar elemen berikutnya tidak terpengaruh warna badge
  doc.setDrawColor(0, 0, 0);
  doc.setFillColor(255, 255, 255);
  doc.setTextColor(0, 0, 0);
  doc.setLineWidth(0.1);
  doc.setLineDashPattern([], 0);

  return startY + pillH + 2;
}

/** Menulis footer standar resmi PPMA pada seluruh halaman dokumen PDF. */
function drawPdfFooter(doc: jsPDF): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const totalPages = (doc as any).internal.getNumberOfPages();
  const footerY = pageHeight - 8;

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setFont('courier', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text('Sistem Aplikasi Layanan Akademik', 14, footerY - 3.3);
    doc.text("Pondok Pesantren Matholi'ul Anwar", 14, footerY);
    doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - 14, footerY, { align: 'right' });
  }
}

export const exportToPDF = (options: ExportOptions & { previewOnly?: boolean }): string | void => {
  const { title, subtitle, period, columns, rows, filename, orientation, previewOnly, chartImg, stats } = options;

  const doc = new jsPDF({ orientation: orientation || 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  
  // Header
  doc.setFontSize(15);
  doc.setFont('courier', 'bold');
  doc.text(sanitizeTextForPDF(title), pageWidth / 2, 16, { align: 'center' });
  
  doc.setFontSize(9);
  doc.setFont('courier', 'normal');
  
  // Info
  let startY = 24;
  if (subtitle) {
    const cleanSubtitle = sanitizeTextForPDF(subtitle);
    const subLines = cleanSubtitle.split('\n');
    subLines.forEach(line => {
      if (line.trim()) {
        doc.text(line.trim(), 14, startY);
        startY += 4.5;
      }
    });
  }
  if (period) {
    const cleanPeriod = sanitizeTextForPDF(period);
    const periodLines = cleanPeriod.split('\n');
    periodLines.forEach(line => {
      if (line.trim()) {
        doc.text(`Periode: ${line.trim()}`, 14, startY);
        startY += 4.5;
      }
    });
  }

  // Ringkasan Statistik Presensi jika disediakan
  if (stats) {
    startY += 1;
    doc.setFontSize(9);
    doc.setFont('courier', 'bold');
    doc.text('I. RINGKASAN KEHADIRAN:', 14, startY);
    startY += 2.5;

    const statsHead = [['Hadir', 'Izin', 'Sakit', 'Alpha', 'Total Sesi', 'Tingkat Kehadiran']];
    const statsBody = [[
      `${stats.hadir} sesi`,
      `${stats.izin} sesi`,
      `${stats.sakit} sesi`,
      `${stats.alpha} sesi`,
      `${stats.total} sesi`,
      `${stats.persentase}% ${stats.persentase >= 85 ? '(Disiplin Baik)' : '(Perlu Ditingkatkan)'}`
    ]];

    autoTable(doc, {
      head: statsHead,
      body: statsBody,
      startY: startY,
      theme: 'grid',
      styles: { font: 'courier', fontSize: 7.5, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1, halign: 'center' },
      headStyles: { font: 'courier', fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0], halign: 'center' },
      bodyStyles: { font: 'courier' }
    });

    startY = (doc as any).lastAutoTable.finalY + 5;
  }

  // Sisipkan Gambar Grafik Tren jika disediakan
  if (chartImg) {
    if (startY > pageHeight - 102) {
      doc.addPage();
      startY = 18;
    }
    doc.setFontSize(9);
    doc.setFont('courier', 'bold');
    doc.text(`${stats ? 'II' : 'I'}. GRAFIK TREN KEHADIRAN HARIAN (%):`, 14, startY);
    startY += 2.5;
    startY = drawTrendChartLegend(doc, startY, pageWidth);

    try {
      doc.addImage(chartImg, 'PNG', 14, startY, pageWidth - 28, 58);
      startY += 62;
    } catch (e) {
      console.warn('Gagal menyisipkan grafik ke dokumen PDF:', e);
    }
  }

  // Jika posisi Y sudah terlalu dekat ke batas bawah halaman, buat halaman baru untuk tabel rincian
  if (startY > pageHeight - 67) {
    doc.addPage();
    startY = 18;
  }

  if (stats || chartImg) {
    doc.setFontSize(9);
    doc.setFont('courier', 'bold');
    const sectionNum = (stats && chartImg) ? 'III' : (stats || chartImg) ? 'II' : '';
    doc.text(`${sectionNum}. CATATAN RINCIAN PRESENSI SESI:`, 14, startY);
    startY += 3;
  }

  const cleanColumns = columns.map(c => typeof c === 'string' ? sanitizeTextForPDF(c) : c);
  const cleanRows = rows.map(r => r.map(cell => typeof cell === 'string' ? sanitizeTextForPDF(cell) : cell));
  
  autoTable(doc, {
    head: [cleanColumns],
    body: cleanRows,
    startY: startY + (stats || chartImg ? 0 : 2),
    theme: 'grid',
    styles: { font: 'courier', fontSize: 8, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
    headStyles: { font: 'courier', fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0] },
    bodyStyles: { font: 'courier' }
  });

  // Footer Penomoran Halaman Dokumen
  drawPdfFooter(doc);

  if (previewOnly) {
    const blobURL = doc.output('bloburl');
    return blobURL.toString();
  } else {
    doc.save(`${filename}.pdf`);
  }
};

export interface StatsExportOptions {
  title: string;
  subtitle?: string;
  period?: string;
  donutChartImg?: string;
  trendChartImg?: string;
  summary: {
    totalOrang: number;
    totalPresensi: number;
    totalHadir: number;
    totalIzin: number;
    totalSakit: number;
    totalAlpha: number;
    pctHadir: number;
    pctIzin: number;
    pctSakit: number;
    pctAlpha: number;
  };
  trendRows?: {
    tanggal: string;
    hadir: number;
    izin: number;
    sakit: number;
    alpha: number;
    total: number;
    pctHadir: number;
    pctIzin?: number;
    pctSakit?: number;
    pctAlpha?: number;
  }[];
  listAlpha?: {
    nama: string;
    identifier?: string;
    alpha: number;
    hadir?: number;
  }[];
  listTeladan?: {
    nama: string;
    identifier?: string;
    hadir: number;
  }[];
  detailTable?: {
    columns: string[];
    rows: any[][];
  };
  filename: string;
  previewOnly?: boolean;
}

export const exportStatsPDF = (options: StatsExportOptions): string | void => {
  const { title, subtitle, period, donutChartImg, trendChartImg, summary, trendRows, listAlpha, listTeladan, detailTable, filename, previewOnly } = options;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Header Title
  doc.setFontSize(14);
  doc.setFont('courier', 'bold');
  doc.text(sanitizeTextForPDF(title), 105, 16, { align: 'center' });

  doc.setFontSize(8.5);
  doc.setFont('courier', 'normal');
  let startY = 23;
  if (subtitle) {
    const cleanSubtitle = sanitizeTextForPDF(subtitle);
    cleanSubtitle.split('\n').forEach(line => {
      if (line.trim()) {
        doc.text(line.trim(), 14, startY);
        startY += 4.5;
      }
    });
  }
  if (period) {
    const cleanPeriod = sanitizeTextForPDF(period);
    cleanPeriod.split('\n').forEach(line => {
      if (line.trim()) {
        doc.text(`Periode: ${line.trim()}`, 14, startY);
        startY += 4.5;
      }
    });
  }
  startY += 2;

  // I. RINGKASAN INDIKATOR KINERJA KEHADIRAN (KPI) & PROPORSI
  doc.setFontSize(9.5);
  doc.setFont('courier', 'bold');
  doc.text('I. RINGKASAN INDIKATOR KINERJA & PROPORSI KEHADIRAN', 14, startY);
  startY += 3;

  const kpiHead = [['Indikator Status', 'Jumlah Absensi', 'Rasio (%)', 'Standar & Catatan']];
  const kpiRows = [
    [
      'Tingkat Kehadiran (Hadir)',
      `${summary.totalHadir} absensi`,
      `${summary.pctHadir.toFixed(1)}%`,
      summary.pctHadir >= 85 ? 'MEMENUHI TARGET (>= 85%)' : 'DI BAWAH TARGET (< 85%)'
    ],
    [
      'Tingkat Izin Resmi (Izin)',
      `${summary.totalIzin} absensi`,
      `${summary.pctIzin.toFixed(1)}%`,
      'Izin Resmi Terkonfirmasi'
    ],
    [
      'Tingkat Sakit (Sakit)',
      `${summary.totalSakit} absensi`,
      `${summary.pctSakit.toFixed(1)}%`,
      'Kondisi Medis / Istirahat'
    ],
    [
      'Tingkat Bolos / Tanpa Keterangan (Alpha)',
      `${summary.totalAlpha} absensi`,
      `${summary.pctAlpha.toFixed(1)}%`,
      summary.totalAlpha === 0 ? 'TERTIB (NIHIL ALPHA)' : 'PERLU PEMBINAAN KHUSUS'
    ],
    [
      'TOTAL SELURUH PRESENSI',
      `${summary.totalPresensi} total absensi`,
      '100.0%',
      `${summary.totalOrang} Individu Terdata`
    ]
  ];

  const hasDonut = Boolean(donutChartImg);

  autoTable(doc, {
    head: kpiHead,
    body: kpiRows,
    startY: startY,
    theme: 'grid',
    margin: { left: 14, right: hasDonut ? 66 : 14 },
    styles: { font: 'courier', fontSize: 7.5, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
    headStyles: { font: 'courier', fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0] },
    bodyStyles: { font: 'courier' }
  });

  if (hasDonut && donutChartImg) {
    try {
      doc.addImage(donutChartImg, 'PNG', 148, startY - 1, 48, 48);
    } catch (e) {
      console.warn('Failed to add donut chart image to PDF', e);
    }
  }

  startY = Math.max((doc as any).lastAutoTable.finalY, hasDonut ? startY + 49 : 0) + 7;

  // II. GRAFIK & RIWAYAT TREN KEHADIRAN HARIAN
  if (trendRows && trendRows.length > 0) {
    if (startY > 195) {
      doc.addPage();
      startY = 20;
    }

    doc.setFontSize(9.5);
    doc.setFont('courier', 'bold');
    doc.text(`II. GRAFIK & RIWAYAT TREN KEHADIRAN HARIAN (${trendRows.length} Sesi)`, 14, startY);
    startY += 2.5;

    if (trendChartImg) {
      startY = drawTrendChartLegend(doc, startY, doc.internal.pageSize.getWidth());
      try {
        doc.addImage(trendChartImg, 'PNG', 14, startY, 182, 62);
        startY += 65;
      } catch (e) {
        console.warn('Failed to add trend chart image to PDF', e);
      }
    }

    if (startY > 225) {
      doc.addPage();
      startY = 20;
    }

    const trendHead = [['No', 'Tanggal Sesi', 'Hadir', 'Izin', 'Sakit', 'Alpha', 'Total', '% Hadir', 'Keterangan']];
    const trendBody = trendRows.map((r, idx) => {
      const pct = r.pctHadir ?? (r.total > 0 ? (r.hadir / r.total) * 100 : 0);
      return [
        idx + 1,
        r.tanggal,
        `${r.hadir} abs`,
        `${r.izin} abs`,
        `${r.sakit} abs`,
        `${r.alpha} abs`,
        r.total,
        `${pct.toFixed(1)}%`,
        pct >= 85 ? 'Disiplin Baik' : 'Di Bawah 85%'
      ];
    });

    autoTable(doc, {
      head: trendHead,
      body: trendBody,
      startY: startY,
      theme: 'grid',
      styles: { font: 'courier', fontSize: 7, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
      headStyles: { font: 'courier', fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0] },
      bodyStyles: { font: 'courier' }
    });

    startY = (doc as any).lastAutoTable.finalY + 7;
  }

  // III. EVALUASI KEDISIPLINAN INDIVIDU
  if (startY > 210) {
    doc.addPage();
    startY = 20;
  }

  doc.setFontSize(9.5);
  doc.setFont('courier', 'bold');
  doc.text('III. EVALUASI KEDISIPLINAN INDIVIDU', 14, startY);
  startY += 4;

  // A. Alpha Terbanyak
  doc.setFontSize(8.5);
  doc.setFont('courier', 'bold');
  doc.text('A. Perhatian Khusus: Catatan Alpha Tertinggi', 14, startY);
  startY += 2.5;

  if (!listAlpha || listAlpha.length === 0) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.text('- MasyaAllah! Seluruh santri/pengajar tertib (Nihil catatan bolos/alpha).', 18, startY);
    startY += 6;
  } else {
    const alphaHead = [['No', 'Nama Lengkap', 'NIS / NIP', 'Jumlah Alpha', 'Rekomendasi Tindak Lanjut']];
    const alphaBody = listAlpha.slice(0, 10).map((item, idx) => [
      idx + 1,
      sanitizeTextForPDF(item.nama),
      item.identifier || '-',
      `${item.alpha}x Alpha`,
      'Pembinaan Wali Kelas / Asrama'
    ]);

    autoTable(doc, {
      head: alphaHead,
      body: alphaBody,
      startY: startY,
      theme: 'grid',
      styles: { font: 'courier', fontSize: 7.5, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
      headStyles: { font: 'courier', fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0] },
      bodyStyles: { font: 'courier' }
    });

    startY = (doc as any).lastAutoTable.finalY + 6;
  }

  // B. Disiplin Tertinggi
  if (startY > 225) {
    doc.addPage();
    startY = 20;
  }

  doc.setFontSize(8.5);
  doc.setFont('courier', 'bold');
  doc.text('B. Apresiasi: Disiplin Tertinggi (Nihil Catatan Alpha)', 14, startY);
  startY += 2.5;

  if (!listTeladan || listTeladan.length === 0) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.text('- Belum ada data catatan santri teladan pada periode ini.', 18, startY);
    startY += 6;
  } else {
    const teladanHead = [['No', 'Nama Lengkap', 'NIS / NIP', 'Kehadiran', 'Keterangan Apresiasi']];
    const teladanBody = listTeladan.slice(0, 10).map((item, idx) => [
      idx + 1,
      sanitizeTextForPDF(item.nama),
      item.identifier || '-',
      `${item.hadir}x Hadir`,
      'Teladan Tertib (0 Alpha)'
    ]);

    autoTable(doc, {
      head: teladanHead,
      body: teladanBody,
      startY: startY,
      theme: 'grid',
      styles: { font: 'courier', fontSize: 7.5, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
      headStyles: { font: 'courier', fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0] },
      bodyStyles: { font: 'courier' }
    });

    startY = (doc as any).lastAutoTable.finalY + 6;
  }

  // IV. LAMPIRAN DAFTAR RINCIAN (Jika Mode Keduanya)
  if (detailTable && detailTable.rows.length > 0) {
    doc.addPage();
    doc.setFontSize(12);
    doc.setFont('courier', 'bold');
    doc.text('LAMPIRAN: DAFTAR RINCIAN PRESENSI INDIVIDU', 105, 16, { align: 'center' });
    doc.setFontSize(8);
    doc.setFont('courier', 'normal');
    doc.text(`Total Individu: ${detailTable.rows.length} Data`, 14, 22);

    const cleanColumns = detailTable.columns.map(c => typeof c === 'string' ? sanitizeTextForPDF(c) : c);
    const cleanRows = detailTable.rows.map(r => r.map(cell => typeof cell === 'string' ? sanitizeTextForPDF(cell) : cell));

    autoTable(doc, {
      head: [cleanColumns],
      body: cleanRows,
      startY: 25,
      theme: 'grid',
      styles: { font: 'courier', fontSize: 7, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1 },
      headStyles: { font: 'courier', fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0] },
      bodyStyles: { font: 'courier' }
    });
  }

  // Footer Page Numbers
  drawPdfFooter(doc);

  if (previewOnly) {
    const blobURL = doc.output('bloburl');
    return blobURL.toString();
  } else {
    doc.save(`${filename}.pdf`);
  }
};

export const exportToExcel = (options: ExportOptions) => {
  const { title, subtitle, period, columns, rows, filename } = options;
  
  const headerData: any[][] = [
    [title],
  ];
  if (subtitle) {
    subtitle.split('\n').forEach(line => {
      if (line.trim()) headerData.push([line.trim()]);
    });
  }
  if (period) headerData.push([`Periode: ${period}`]);
  headerData.push([]); // Empty row
  headerData.push(columns);

  const ws = XLSX.utils.aoa_to_sheet([...headerData, ...rows]);
  
  // Basic column width auto-adjustment
  const colWidths = columns.map(c => ({ wch: Math.max(c.length, 12) }));
  ws['!cols'] = colWidths;

  // Terapkan font Courier New untuk seluruh sel Excel
  if (ws['!ref']) {
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let R = range.s.r; R <= range.e.r; ++R) {
      for (let C = range.s.c; C <= range.e.c; ++C) {
        const cellRef = XLSX.utils.encode_cell({ r: R, c: C });
        if (ws[cellRef]) {
          ws[cellRef].s = {
            font: {
              name: 'Courier New',
              sz: R === 0 ? 12 : 10,
              bold: R === 0 || R === headerData.length - 1
            }
          };
        }
      }
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Data");
  
  XLSX.writeFile(wb, `${filename}.xlsx`);
};

// ─── Jadwal Matrix (Pivot) PDF Export ────────────────────────────────────────
// Format: Baris = Kelas (kiri), Kolom = Hari (atas), Sel = Mapel + Guru + Jam
export interface MatrixExportOptions {
  title: string;
  subtitle?: string;
  institution?: string;
  orientation: 'landscape' | 'portrait';
  /** Config setiap baris kelas: key = DB class key, label = teks singkat */
  klasList: { key: string; label: string }[];
  /** Config setiap kolom hari */
  hariList: { key: string; label: string }[];
  /** Map data sel: key = `${hariKey}_${kelasKey}` */
  cellData: { [key: string]: { mapel: string; guruCode: string; jam: string } | null };
  /** Legenda kode guru */
  teacherLegend: { code: string; nama: string }[];
  /** Catatan tambahan di bawah tabel */
  notes?: string[];
  filename: string;
  previewOnly?: boolean;
  /** Menampilkan NGAJI UMUM pada hari Senin (khusus Madin) */
  hasNgajiUmum?: boolean;
}

export const exportMatrixPDF = (options: MatrixExportOptions): string | void => {
  const {
    title, subtitle, institution, orientation,
    klasList, hariList, cellData,
    teacherLegend, notes, filename, previewOnly,
    hasNgajiUmum
  } = options;

  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = orientation === 'landscape' ? 297 : 210;
  const pageHeight = orientation === 'landscape' ? 210 : 297;
  const marginL = 10;
  const marginR = 10;
  const contentWidth = pageWidth - marginL - marginR;

  let curY = 12;

  // ── Header Institusi ────────────────────────────────────────────────────────
  if (institution) {
    doc.setFontSize(9);
    doc.setFont('courier', 'normal');
    doc.setTextColor(80, 80, 80);
    doc.text(institution, pageWidth / 2, curY, { align: 'center' });
    curY += 5;
  }

  // ── Judul ───────────────────────────────────────────────────────────────────
  doc.setFontSize(13);
  doc.setFont('courier', 'bold');
  doc.setTextColor(0, 80, 40);
  doc.text(title, pageWidth / 2, curY, { align: 'center' });
  curY += 5;

  if (subtitle) {
    doc.setFontSize(9);
    doc.setFont('courier', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(subtitle, pageWidth / 2, curY, { align: 'center' });
    curY += 5;
  }

  // Garis pemisah header
  doc.setDrawColor(0, 120, 60);
  doc.setLineWidth(0.5);
  doc.line(marginL, curY, pageWidth - marginR, curY);
  curY += 4;

  // ── Tabel Pivot ─────────────────────────────────────────────────────────────
  // Header: KELAS | Hari1 | Hari2 | ...
  const tableHead = [['KELAS', ...hariList.map(h => h.label)]];

  const tableBody: any[][] = klasList.map(kelas => {
    const row: any[] = [kelas.label];
    hariList.forEach(hari => {
      if (hasNgajiUmum && hari.key === 'Senin') {
        row.push('NGAJI\nUMUM');
      } else {
        const cell = cellData[`${hari.key}_${kelas.key}`];
        if (cell) {
          row.push(`${cell.mapel}\n[${cell.guruCode}]  ${cell.jam}`);
        } else {
          row.push('-');
        }
      }
    });
    return row;
  });

  // Lebar kolom
  const kelasColWidth = orientation === 'landscape' ? 26 : 22;
  const hariCols = hariList.length;
  const hariColWidth = (contentWidth - kelasColWidth) / hariCols;

  // Buat columnStyles dinamis
  const columnStyles: any = {
    0: {
      fillColor: [230, 255, 240],
      fontStyle: 'bold',
      textColor: [0, 80, 30],
      halign: 'center',
      cellWidth: kelasColWidth,
      fontSize: 7.5,
    },
  };
  hariList.forEach((h, i) => {
    if (hasNgajiUmum && h.key === 'Senin') {
      columnStyles[i + 1] = {
        cellWidth: hariColWidth,
        fillColor: [220, 255, 235],
        fontStyle: 'bold',
        textColor: [0, 100, 50],
      };
    } else {
      columnStyles[i + 1] = { cellWidth: hariColWidth };
    }
  });

  autoTable(doc, {
    head: tableHead,
    body: tableBody,
    startY: curY,
    margin: { left: marginL, right: marginR },
    theme: 'grid',
    styles: {
      font: 'courier',
      fontSize: 7,
      textColor: [20, 20, 20],
      lineColor: [180, 180, 180],
      lineWidth: 0.2,
      cellPadding: 2,
      valign: 'middle',
      halign: 'center',
      overflow: 'linebreak',
      minCellHeight: 11,
    },
    headStyles: {
      font: 'courier',
      fillColor: [0, 100, 50],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
      valign: 'middle',
      minCellHeight: 9,
    },
    columnStyles,
    didParseCell: (data: any) => {
      if (data.section === 'body' && data.column.index > 0) {
        const val = (data.cell.raw || '') as string;
        if (val && val !== '-' && val !== 'NGAJI\nUMUM') {
          data.cell.styles.fillColor = [245, 255, 250];
        }
      }
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY ?? curY + 10;
  curY = finalY + 6;

  // ── Legenda Guru ─────────────────────────────────────────────────────────────
  if (teacherLegend.length > 0 && curY < pageHeight - 30) {
    doc.setFontSize(8);
    doc.setFont('courier', 'bold');
    doc.setTextColor(0, 80, 40);
    doc.text('KODE GURU / ASATIDZAH:', marginL, curY);
    curY += 4;

    doc.setFont('courier', 'normal');
    doc.setTextColor(30, 30, 30);
    doc.setFontSize(6.5);

    const colsPerRow = orientation === 'landscape' ? 5 : 3;
    const legendColWidth = contentWidth / colsPerRow;
    teacherLegend.forEach((t, i) => {
      const col = i % colsPerRow;
      const row = Math.floor(i / colsPerRow);
      const x = marginL + col * legendColWidth;
      const y = curY + row * 4;
      if (y < pageHeight - 20) {
        doc.text(`[${t.code}]  ${t.nama}`, x, y);
      }
    });

    curY += Math.ceil(teacherLegend.length / colsPerRow) * 4 + 4;
  }

  // ── Catatan ──────────────────────────────────────────────────────────────────
  if (notes && notes.length > 0 && curY < pageHeight - 15) {
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.2);
    doc.line(marginL, curY - 1, pageWidth - marginR, curY - 1);
    doc.setFontSize(7.5);
    doc.setFont('courier', 'bold');
    doc.setTextColor(100, 60, 0);
    doc.text('CATATAN:', marginL, curY + 2);
    curY += 5;

    doc.setFont('courier', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.setFontSize(7);
    notes.forEach((note, i) => {
      const lines = doc.splitTextToSize(`${i + 1}. ${note}`, contentWidth);
      lines.forEach((line: string) => {
        if (curY < pageHeight - 12) {
          doc.text(line, marginL, curY);
          curY += 3.5;
        }
      });
    });
  }

  // ── Footer ───────────────────────────────────────────────────────────────────
  doc.setFontSize(7);
  doc.setFont('courier', 'italic');
  doc.setTextColor(150, 150, 150);
  const printDate = new Date().toLocaleDateString('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).replace(/^Minggu,/i, 'Ahad,').replace(/^Minggu /i, 'Ahad ');
  doc.text(`Dicetak: ${printDate}`, pageWidth / 2, pageHeight - 6, { align: 'center' });

  if (previewOnly) {
    return doc.output('bloburl').toString();
  } else {
    doc.save(`${filename}.pdf`);
  }
};

export const exportMatrixExcel = (options: MatrixExportOptions) => {
  const {
    title, subtitle, institution,
    klasList, hariList, cellData,
    teacherLegend, notes, filename,
    hasNgajiUmum
  } = options;

  const headerData: any[][] = [];
  if (institution) headerData.push([institution]);
  headerData.push([title]);
  if (subtitle) headerData.push([subtitle]);
  headerData.push([]); // Empty row

  // Table Header
  const tableHead = ['KELAS', ...hariList.map(h => h.label.replace(/\n/g, ' '))];
  headerData.push(tableHead);

  // Table Body
  const tableBody: any[][] = klasList.map(kelas => {
    const row: any[] = [kelas.label];
    hariList.forEach(hari => {
      if (hasNgajiUmum && hari.key === 'Senin') {
        row.push('NGAJI UMUM');
      } else {
        const cell = cellData[`${hari.key}_${kelas.key}`];
        if (cell) {
          row.push(`${cell.mapel}\n[${cell.guruCode}] ${cell.jam}`);
        } else {
          row.push('-');
        }
      }
    });
    return row;
  });

  const wsData = [...headerData, ...tableBody];
  
  // Teacher Legend
  if (teacherLegend.length > 0) {
    wsData.push([]);
    wsData.push(['KODE GURU / ASATIDZAH:']);
    const legendRows: any[][] = [];
    for (let i = 0; i < teacherLegend.length; i += 5) {
      legendRows.push(teacherLegend.slice(i, i + 5).map(t => `[${t.code}] ${t.nama}`));
    }
    wsData.push(...legendRows);
  }

  // Notes
  if (notes && notes.length > 0) {
    wsData.push([]);
    wsData.push(['CATATAN:']);
    notes.forEach((note, i) => {
      wsData.push([`${i + 1}. ${note}`]);
    });
  }

  const ws = XLSX.utils.aoa_to_sheet(wsData);

  // Terapkan font Courier New untuk seluruh sel
  if (ws['!ref']) {
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let R = range.s.r; R <= range.e.r; ++R) {
      for (let C = range.s.c; C <= range.e.c; ++C) {
        const cellRef = XLSX.utils.encode_cell({ r: R, c: C });
        if (ws[cellRef]) {
          ws[cellRef].s = {
            font: {
              name: 'Courier New',
              sz: 9
            }
          };
        }
      }
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Jadwal");
  XLSX.writeFile(wb, `${filename}.xlsx`);
};
