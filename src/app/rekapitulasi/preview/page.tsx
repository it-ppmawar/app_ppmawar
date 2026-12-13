'use client';

import React, { useEffect, useState, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Download, Printer, Calendar, Clock, User, CheckCircle2, XCircle, AlertCircle, HelpCircle, FileText, ArrowLeft, RefreshCw, Sparkles, MapPin, BookOpen, ShieldCheck, Sun, Moon, X, TrendingUp, CalendarDays, ArrowUp, ArrowDown, ArrowUpDown, ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { exportToPDF, exportToExcel } from '@/lib/exportUtils';

const AVATAR_COLORS = [
  '#2563eb', '#16a34a', '#9333ea', '#dc2626', '#ea580c',
  '#0891b2', '#65a30d', '#7c3aed', '#db2777', '#059669',
];

const getInitials = (nama: string): string => {
  if (!nama) return '?';
  const words = nama.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return nama.substring(0, 2).toUpperCase();
};

const getAvatarColor = (nama: string): string => {
  if (!nama) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < nama.length; i++) hash = nama.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};

const getFotoUrl = (fotoName: string | null, nis?: string) => {
  if (!fotoName || fotoName === '-') {
    if (nis) return `https://mawar.smartpesantren.id/sekretariat/berkas/Berkas_2026_${nis}.jpg`;
    return '';
  }
  if (fotoName.startsWith('http://') || fotoName.startsWith('https://')) return fotoName;
  if (fotoName.startsWith('foto_') || fotoName.startsWith('upload_') || fotoName.startsWith('profil_')) {
    return `/uploads/${fotoName}`;
  }
  const baseUrl = process.env.NEXT_PUBLIC_API_MITRA_FOTO_URL || 'https://mawar.smartpesantren.id/sekretariat/berkas/';
  const cleanFotoName = fotoName.startsWith('/') ? fotoName.substring(1) : fotoName;
  if (cleanFotoName.includes('sekretariat/berkas')) return `https://mawar.smartpesantren.id/${cleanFotoName}`;
  return `${baseUrl}${cleanFotoName}`;
};

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function AvatarWithFallback({
  src,
  nama,
  className,
  initialsClassName,
  onZoom,
  title,
}: {
  src: string;
  nama: string;
  className: string;
  initialsClassName?: string;
  onZoom?: (foto: { url: string; nama?: string }) => void;
  title?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showImg = Boolean(src) && !failed;

  return (
    <div
      onClick={e => {
        if (showImg && onZoom) {
          e.stopPropagation();
          onZoom({ url: src, nama });
        }
      }}
      style={!showImg ? { backgroundColor: getAvatarColor(nama) } : undefined}
      className={`${className} ${showImg && onZoom ? 'cursor-pointer hover:opacity-90' : ''}`}
      title={showImg && title ? title : nama}
    >
      {showImg ? (
        <img
          src={src}
          alt={nama}
          className="w-full h-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className={initialsClassName || 'text-white font-extrabold select-none'}>
          {getInitials(nama)}
        </span>
      )}
    </div>
  );
}

/**
 * Mengonversi elemen SVG menjadi URL data PNG resolusi tinggi (2x)
 * dengan latar belakang putih agar tajam dan rapi saat disematkan ke PDF.
 */
const svgToDataUrl = (svgId: string): Promise<string | null> => {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const el = document.getElementById(svgId) as SVGSVGElement | null;
  if (!el) return Promise.resolve(null);

  const cloned = el.cloneNode(true) as SVGSVGElement;

  cloned.querySelectorAll('line').forEach(line => {
    const stroke = line.getAttribute('stroke');
    if (!stroke || stroke === 'currentColor') {
      line.setAttribute('stroke', '#e2e8f0');
    }
  });

  cloned.querySelectorAll('text').forEach(text => {
    const fill = text.getAttribute('fill');
    if (!fill || fill === 'currentColor') {
      text.setAttribute('fill', '#64748b');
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

  return new Promise(resolve => {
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
};

function RekapPreviewContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('t') || searchParams.get('token') || '';

  const [loading, setLoading] = useState(true);
  const [logoLoaded, setLogoLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any[]>([]);
  const [murid, setMurid] = useState<any>(null);
  const [meta, setMeta] = useState<any>(null);
  const [backendTrend, setBackendTrend] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('semua');
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; nama?: string } | null>(null);
  const [imgError, setImgError] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  // Modal Detail Presensi Per Santri (saat klik nama / angka status di tampilan Guru Mapel)
  const [studentDetailModal, setStudentDetailModal] = useState<{
    item: any;
    data: any[];
    loading: boolean;
    error: string;
    activeStatus: string; // 'semua' | 'Hadir' | 'Izin' | 'Sakit' | 'Alpha'
  } | null>(null);
  const [detailSortField, setDetailSortField] = useState<'tanggal' | 'waktu' | 'mata_pelajaran' | 'status' | 'keterangan' | 'penginput'>('tanggal');
  const [detailSortOrder, setDetailSortOrder] = useState<'asc' | 'desc'>('desc');
  const [pdfPreviewModal, setPdfPreviewModal] = useState<{
    url: string;
    title: string;
    onDownload: () => void;
  } | null>(null);

  const toggleSectionCollapse = (key: string) => {
    setCollapsedSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // State Grafik Tren Kehadiran
  const [hoveredTrend, setHoveredTrend] = useState<any | null>(null);
  const [visibleTrendLines, setVisibleTrendLines] = useState<{
    hadir: boolean;
    izin: boolean;
    sakit: boolean;
    alpha: boolean;
  }>({
    hadir: true,
    izin: true,
    sakit: true,
    alpha: true,
  });

  const toggleTrendLine = (key: 'hadir' | 'izin' | 'sakit' | 'alpha') => {
    setVisibleTrendLines(prev => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pdfPreviewModal) {
        setPdfPreviewModal(null);
      } else if (zoomPhoto) {
        setZoomPhoto(null);
      } else if (studentDetailModal) {
        setStudentDetailModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pdfPreviewModal, zoomPhoto, studentDetailModal]);

  // Dark/Light Theme State
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (localStorage.theme === 'dark' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
        setIsDark(true);
        document.documentElement.classList.add('dark');
      } else {
        setIsDark(false);
        document.documentElement.classList.remove('dark');
      }
    }
  }, []);

  const toggleTheme = () => {
    if (isDark) {
      document.documentElement.classList.remove('dark');
      localStorage.theme = 'light';
      setIsDark(false);
    } else {
      document.documentElement.classList.add('dark');
      localStorage.theme = 'dark';
      setIsDark(true);
    }
  };

  useEffect(() => {
    if (!token) {
      setError('Tautan presensi tidak valid atau telah kedaluwarsa. Silakan hubungi pengurus pesantren.');
      setLoading(false);
      return;
    }

    setLoading(true);
    fetch(`/api/rekapitulasi/detail?token=${encodeURIComponent(token)}`)
      .then(res => res.json())
      .then(res => {
        if (res.success) {
          setData(res.data || []);
          setMurid(res.murid || null);
          setMeta(res.meta || null);
          if (res.trend && Array.isArray(res.trend)) {
            setBackendTrend(res.trend);
          }
        } else {
          setError(res.error || 'Gagal memuat detail rekapitulasi.');
        }
      })
      .catch(err => {
        setError('Terjadi kendala jaringan saat memuat data: ' + err.message);
      })
      .finally(() => setLoading(false));
  }, [token]);

  // Statistik Kehadiran
  const stats = useMemo(() => {
    let hadir = 0;
    let izin = 0;
    let sakit = 0;
    let alpha = 0;

    if (meta?.is_guru_mapel) {
      data.forEach(item => {
        hadir += Number(item.hadir || 0);
        izin += Number(item.izin || 0);
        sakit += Number(item.sakit || 0);
        alpha += Number(item.alpha || 0);
      });
      const total = hadir + izin + sakit + alpha;
      const persentase = total > 0 ? Math.round((hadir / total) * 100) : 0;
      return { hadir, izin, sakit, alpha, total, persentase };
    }

    data.forEach(item => {
      const s = (item.status || '').toLowerCase();
      if (s === 'hadir') hadir++;
      else if (s === 'izin') izin++;
      else if (s === 'sakit') sakit++;
      else if (s === 'alpha' || s === 'alpa' || s === '') alpha++;
    });

    const total = hadir + izin + sakit + alpha;
    const persentase = total > 0 ? Math.round((hadir / total) * 100) : 0;

    return { hadir, izin, sakit, alpha, total, persentase };
  }, [data, meta]);

  // State Pengurutan Tabel Detail
  type SortField = 'tanggal' | 'waktu' | 'mata_pelajaran' | 'status' | 'penginput';
  type SortOrder = 'asc' | 'desc';
  const [sortField, setSortField] = useState<SortField>('tanggal');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder(field === 'tanggal' ? 'desc' : 'asc');
    }
  };

  // State Pengurutan Tabel Santri Guru Mapel (Per Kelompok Kelas)
  type GuruSortField = 'no' | 'nama' | 'hadir' | 'izin' | 'sakit' | 'alpha' | 'total' | 'persentase';
  const [guruSortField, setGuruSortField] = useState<GuruSortField>('no');
  const [guruSortOrder, setGuruSortOrder] = useState<SortOrder>('asc');

  const handleGuruSort = (field: GuruSortField) => {
    if (guruSortField === field) {
      setGuruSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setGuruSortField(field);
      setGuruSortOrder(field === 'nama' || field === 'no' ? 'asc' : 'desc');
    }
  };

  // Filter & Urutkan Baris Data
  const filteredData = useMemo(() => {
    if (meta?.is_guru_mapel) {
      let base = data;
      if (statusFilter === 'hadir') {
        base = data.filter(item => (item.hadir ?? 0) > 0);
      } else if (statusFilter === 'izin') {
        base = data.filter(item => (item.izin ?? 0) > 0);
      } else if (statusFilter === 'sakit') {
        base = data.filter(item => (item.sakit ?? 0) > 0);
      } else if (statusFilter === 'alpha') {
        base = data.filter(item => (item.alpha ?? 0) > 0);
      }

      return [...base].sort((a: any, b: any) => {
        // 1. Kunci Utama: Tetap pada kelompok kelas & mapel masing-masing agar tidak tercampur
        if (a.section_key !== b.section_key) {
          return String(a.section_key || '').localeCompare(String(b.section_key || ''));
        }

        // 2. Kunci Kedua: Urutkan data santri DI DALAM KELOMPOK TERSEBUT
        let res = 0;
        if (guruSortField === 'nama') {
          res = String(a.nama || '').localeCompare(String(b.nama || ''));
        } else if (guruSortField === 'hadir') {
          res = Number(a.hadir || 0) - Number(b.hadir || 0);
        } else if (guruSortField === 'izin') {
          res = Number(a.izin || 0) - Number(b.izin || 0);
        } else if (guruSortField === 'sakit') {
          res = Number(a.sakit || 0) - Number(b.sakit || 0);
        } else if (guruSortField === 'alpha') {
          res = Number(a.alpha || 0) - Number(b.alpha || 0);
        } else if (guruSortField === 'total') {
          res = Number(a.total || 0) - Number(b.total || 0);
        } else if (guruSortField === 'persentase') {
          res = Number(a.persentase || 0) - Number(b.persentase || 0);
        } else {
          // 'no' / nomor urut asli
          res = (a.no_urut || 0) - (b.no_urut || 0);
        }

        return guruSortOrder === 'desc' ? -res : res;
      });
    }

    const base = statusFilter === 'semua'
      ? data
      : data.filter(item => (item.status || '').toLowerCase() === statusFilter.toLowerCase());

    return [...base].sort((a: any, b: any) => {
      let valA = '';
      let valB = '';
      if (sortField === 'tanggal') {
        valA = `${a.tanggal || ''} ${a.jam_mulai || ''}`;
        valB = `${b.tanggal || ''} ${b.jam_mulai || ''}`;
      } else if (sortField === 'waktu') {
        valA = a.jam_mulai || '';
        valB = b.jam_mulai || '';
      } else if (sortField === 'mata_pelajaran') {
        valA = (a.mata_pelajaran || '').toLowerCase();
        valB = (b.mata_pelajaran || '').toLowerCase();
      } else if (sortField === 'status') {
        valA = (a.status || '').toLowerCase();
        valB = (b.status || '').toLowerCase();
      } else if (sortField === 'penginput') {
        valA = (a.penginput || '').toLowerCase();
        valB = (b.penginput || '').toLowerCase();
      }
      return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
    });
  }, [data, statusFilter, sortField, sortOrder, meta, guruSortField, guruSortOrder]);

  // Hitung jumlah santri unik (tanpa hitungan ganda antar mapel berbeda)
  const uniqueSantriCount = useMemo(() => {
    if (!meta?.is_guru_mapel) return filteredData.length;
    const set = new Set(filteredData.map(d => d.murid_id || d.nis || d.nama));
    return set.size;
  }, [filteredData, meta]);

  // Periode Label
  const periodeLabel = useMemo(() => {
    if (!meta) return '-';
    if (meta.isRentang && meta.tanggal_dari && meta.tanggal_sampai) {
      return `${meta.tanggal_dari} s/d ${meta.tanggal_sampai}`;
    }
    if (meta.bulan && meta.tahun) {
      const bIdx = parseInt(meta.bulan) - 1;
      return `${MONTH_NAMES[bIdx] || meta.bulan} ${meta.tahun}`;
    }
    return '-';
  }, [meta]);

  // Kategori Label
  const tipeLabel = useMemo(() => {
    if (!meta) return 'Presensi';
    if (meta.tipe === 'guru_mapel' || meta.is_guru_mapel) {
      if (meta.kategori_label) return meta.kategori_label;
      if (meta.kategori === 'madin') return 'Madrasah Diniyah (Madin)';
      if (meta.kategori === 'quran') return "Al-Qur'an (Tahfidz/Tartil)";
      if (meta.kategori === 'kegiatan') return 'Kegiatan Asrama / Pesantren';
      return 'Rekapitulasi Santri per Mapel Guru';
    }
    if (meta.tipe === 'madin') return 'Madrasah Diniyah (Madin)';
    if (meta.tipe === 'quran') return "Al-Qur'an (Tahfidz/Tartil)";
    if (meta.tipe === 'kegiatan') return 'Kegiatan Asrama / Pesantren';
    if (meta.tipe === 'guru') return 'Absensi Pengajar / Guru';
    if (meta.tipe === 'dewan_guru') return 'Presensi Dewan Guru YPMA';
    return meta.tipe;
  }, [meta]);

  // Label Badge Topbar (Ringkas agar topbar tidak tinggi/tebal)
  const tipeShortBadge = useMemo(() => {
    if (!meta?.tipe) return '';
    const t = meta.tipe.toLowerCase();
    if (t === 'guru_mapel') {
      if (meta.kategori === 'madin') return '(Guru Madin)';
      if (meta.kategori === 'quran') return "(Guru Qur'an)";
      if (meta.kategori === 'kegiatan') return '(Guru Asrama)';
      return '(Guru Mapel)';
    }
    if (t === 'madin') return '(Madin)';
    if (t === 'quran') return "(Qur'an)";
    if (t === 'kegiatan') return '(Kegiatan)';
    if (t === 'guru') return '(Guru)';
    if (t === 'dewan_guru') return '(Dewan Guru)';
    return `(${meta.tipe})`;
  }, [meta]);

  // Daftar Mapel & Kelas Terkait untuk Guru Mapel
  const mapelKelasSummary = useMemo(() => {
    if (!meta?.is_guru_mapel) {
      if (meta?.tipe === 'dewan_guru' && meta?.sub_filter) {
        if (meta.sub_filter === 'rutin') return '(Rutin Mingguan)';
        if (meta.sub_filter === 'insidental') return '(Insidental / Rapat)';
      }
      return meta?.sub_filter ? `(${meta.sub_filter})` : '';
    }
    if (meta?.daftar_mapel_teks) return meta.daftar_mapel_teks;
    if (meta?.daftar_mapel_list && meta.daftar_mapel_list.length > 0) return meta.daftar_mapel_list.join(', ');

    // Fallback: ekstrak dari data sections
    const secSet = new Set<string>();
    data.forEach(item => {
      if (item.kelas_nama && item.mata_pelajaran) {
        secSet.add(`${item.kelas_nama} (${item.mata_pelajaran})`);
      }
    });
    return Array.from(secSet).join(', ');
  }, [meta, data]);

  // Data Tren Kehadiran per Tanggal Sesi Presensi
  const trendData = useMemo(() => {
    if (backendTrend && backendTrend.length > 0) return backendTrend;
    if (!data || data.length === 0) return [];

    const mapByDate = new Map<string, { hadir: number; izin: number; sakit: number; alpha: number; total: number }>();

    data.forEach(item => {
      const tgl = item.tanggal;
      if (!tgl) return;
      if (!mapByDate.has(tgl)) {
        mapByDate.set(tgl, { hadir: 0, izin: 0, sakit: 0, alpha: 0, total: 0 });
      }
      const rec = mapByDate.get(tgl)!;
      const s = (item.status || '').toLowerCase();
      if (s === 'hadir') rec.hadir++;
      else if (s === 'izin') rec.izin++;
      else if (s === 'sakit') rec.sakit++;
      else if (s === 'alpha' || s === 'alpa' || s === '') rec.alpha++;
      rec.total++;
    });

    const sortedDates = Array.from(mapByDate.keys()).sort((a, b) => a.localeCompare(b));

    return sortedDates.map(tanggal => {
      const rec = mapByDate.get(tanggal)!;
      const tot = rec.total || 1;
      return {
        tanggal,
        hadir: rec.hadir,
        izin: rec.izin,
        sakit: rec.sakit,
        alpha: rec.alpha,
        total: rec.total,
        pctHadir: Math.round((rec.hadir / tot) * 1000) / 10,
        pctIzin: Math.round((rec.izin / tot) * 1000) / 10,
        pctSakit: Math.round((rec.sakit / tot) * 1000) / 10,
        pctAlpha: Math.round((rec.alpha / tot) * 1000) / 10,
      };
    });
  }, [data]);

  const buildMainExportPayload = () => {
    const isGuruMapel = meta?.is_guru_mapel || meta?.tipe === 'guru_mapel';
    const isGuru =
      isGuruMapel ||
      meta?.tipe === 'guru' ||
      meta?.tipe === 'dewan_guru' ||
      murid?.jenis_kelamin === 'Guru' ||
      murid?.jenis_kelamin === 'Dewan Guru';

    let title = 'RINCIAN REKAPITULASI PRESENSI SANTRI';
    let subtitle = '';
    let columns: string[] = [];
    let rows: any[] = [];

    if (isGuruMapel) {
      title = 'REKAPITULASI PRESENSI SANTRI PER MATA PELAJARAN';
      subtitle = `Guru Pengampu: ${murid.nama || '-'}\nNIP: ${murid.nis || '-'}\nTugas: ${murid.kelas_madin || '-'}\nTotal Santri Terbina: ${murid.kelas_quran || '-'}\nPeriode: ${periodeLabel}`;
      columns = ['No', 'Kelas & Mapel', 'NIS', 'Nama Santri', 'H', 'I', 'S', 'A', 'Total', 'Kehadiran (%)'];
      rows = filteredData.map((r, idx) => [
        idx + 1,
        `${r.kelas_nama || '-'} (${r.mata_pelajaran || '-'})`,
        r.nis || '-',
        r.nama || '-',
        r.hadir ?? 0,
        r.izin ?? 0,
        r.sakit ?? 0,
        r.alpha ?? 0,
        r.total ?? 0,
        `${r.persentase ?? 0}%`,
      ]);
    } else if (isGuru) {
      title = 'RINCIAN REKAPITULASI PRESENSI PENGAJAR & DEWAN GURU';
      subtitle = `Nama: ${murid.nama || '-'}\nNIP: ${murid.nis || '-'}\nUnit / Alamat: ${murid.kelas_madin || '-'}\nKategori: ${tipeLabel}${meta?.sub_filter ? ` (${meta.sub_filter})` : ''}`;
      columns = ['No', 'Hari, Tanggal', 'Waktu', 'Jadwal / Mapel / Kegiatan', 'Status', 'Keterangan', 'Diinput Oleh'];
      rows = filteredData.map((r, idx) => [
        idx + 1,
        `${r.hari || ''}, ${r.tanggal || ''}`,
        r.jam_mulai ? `${r.jam_mulai}${r.jam_selesai ? ` - ${r.jam_selesai}` : ''}` : '-',
        r.mata_pelajaran || '-',
        r.status || '-',
        r.keterangan || '-',
        r.penginput || '-',
      ]);
    } else {
      title = 'RINCIAN REKAPITULASI PRESENSI SANTRI';
      subtitle = `Nama: ${murid.nama || '-'}\nNIS: ${murid.nis || '-'}\nKelas / Kamar: ${murid.kelas_madin || murid.kelas_quran || murid.nama_kamar || '-'}\nKategori: ${tipeLabel}${meta?.sub_filter ? ` (${meta.sub_filter})` : ''}`;
      columns = ['No', 'Hari, Tanggal', 'Waktu', 'Jadwal / Mapel / Kegiatan', 'Status', 'Keterangan', 'Diinput Oleh'];
      rows = filteredData.map((r, idx) => [
        idx + 1,
        `${r.hari || ''}, ${r.tanggal || ''}`,
        r.jam_mulai ? `${r.jam_mulai}${r.jam_selesai ? ` - ${r.jam_selesai}` : ''}` : '-',
        r.mata_pelajaran || '-',
        r.status || '-',
        r.keterangan || '-',
        r.penginput || '-',
      ]);
    }

    const period = periodeLabel;
    const safeNama = (murid.nama || (isGuru ? 'Guru' : 'Santri')).replace(/[^a-zA-Z0-9]/g, '_');
    const safePeriod = periodeLabel.replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `Rekap_Presensi_${safeNama}_${safePeriod}`;

    return { title, subtitle, period, columns, rows, filename };
  };

  // Handler Unduh / Preview PDF
  const handleDownloadPdf = async (previewOnly = false) => {
    if (!murid || data.length === 0) return;

    setIsDownloadingPdf(true);
    try {
      let chartImg: string | undefined;
      if (trendData.length > 0) {
        try {
          const dataUrl = await svgToDataUrl('preview-trend-svg');
          if (dataUrl) chartImg = dataUrl;
        } catch (e) {
          console.warn('Gagal merender grafik SVG untuk PDF:', e);
        }
      }

      const payloadExport = buildMainExportPayload();
      const result = exportToPDF({
        ...payloadExport,
        previewOnly,
        chartImg,
        stats: {
          hadir: stats.hadir,
          izin: stats.izin,
          sakit: stats.sakit,
          alpha: stats.alpha,
          total: stats.total,
          persentase: stats.persentase,
        }
      });

      if (previewOnly && result) {
        setPdfPreviewModal({
          url: result,
          title: 'Preview PDF Rekapitulasi',
          onDownload: () => handleDownloadPdf(false),
        });
      }
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // Handler Unduh Excel
  const handleDownloadExcel = () => {
    if (!murid || data.length === 0) {
      alert('Tidak ada data untuk diexport ke Excel.');
      return;
    }
    exportToExcel(buildMainExportPayload());
  };

  const openStudentDetail = async (row: any, initialStatus: string = 'semua') => {
    if (!token || !row?.murid_id) return;
    setDetailSortField('tanggal');
    setDetailSortOrder('desc');
    setStudentDetailModal({
      item: row,
      data: [],
      loading: true,
      error: '',
      activeStatus: initialStatus,
    });

    try {
      const params = new URLSearchParams({
        token,
        detail_murid_id: String(row.murid_id),
      });
      if (row.kategori) params.set('detail_kategori', String(row.kategori));
      if (row.kelas_id !== undefined && row.kelas_id !== null && row.kelas_id !== '') {
        params.set('detail_kelas_id', String(row.kelas_id));
      }
      if (row.mata_pelajaran) params.set('detail_mapel', String(row.mata_pelajaran));

      const res = await fetch(`/api/rekapitulasi/detail?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setStudentDetailModal(prev => (prev ? { ...prev, data: json.data || [], loading: false } : null));
      } else {
        setStudentDetailModal(prev => (prev ? { ...prev, error: json.error || 'Gagal memuat rincian absensi', loading: false } : null));
      }
    } catch {
      setStudentDetailModal(prev => (prev ? { ...prev, error: 'Terjadi kesalahan jaringan saat memuat rincian.', loading: false } : null));
    }
  };

  const handleDetailSort = (field: 'tanggal' | 'waktu' | 'mata_pelajaran' | 'status' | 'keterangan' | 'penginput') => {
    if (detailSortField === field) {
      setDetailSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setDetailSortField(field);
      setDetailSortOrder(field === 'tanggal' ? 'desc' : 'asc');
    }
  };

  const handleExportStudentDetail = (format: 'pdf' | 'excel' = 'pdf', previewOnly = false) => {
    if (!studentDetailModal || studentDetailModal.data.length === 0) {
      alert('Tidak ada data absensi untuk diexport.');
      return;
    }

    const rawList = studentDetailModal.activeStatus === 'semua'
      ? studentDetailModal.data
      : studentDetailModal.data.filter((d: any) => d.status === studentDetailModal.activeStatus);

    if (rawList.length === 0) {
      alert(`Tidak ada data untuk status ${studentDetailModal.activeStatus}.`);
      return;
    }

    const list = [...rawList].sort((a: any, b: any) => {
      let valA = '';
      let valB = '';
      if (detailSortField === 'tanggal') {
        valA = `${a.tanggal || ''} ${a.jam_mulai || ''}`;
        valB = `${b.tanggal || ''} ${b.jam_mulai || ''}`;
      } else if (detailSortField === 'waktu') {
        valA = a.jam_mulai || '';
        valB = b.jam_mulai || '';
      } else if (detailSortField === 'mata_pelajaran') {
        valA = (a.mata_pelajaran || '').toLowerCase();
        valB = (b.mata_pelajaran || '').toLowerCase();
      } else if (detailSortField === 'status') {
        valA = (a.status || '').toLowerCase();
        valB = (b.status || '').toLowerCase();
      } else if (detailSortField === 'keterangan') {
        valA = (a.keterangan || '').toLowerCase();
        valB = (b.keterangan || '').toLowerCase();
      } else if (detailSortField === 'penginput') {
        valA = (a.penginput || '').toLowerCase();
        valB = (b.penginput || '').toLowerCase();
      }
      return detailSortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
    });

    const item = studentDetailModal.item;
    const katLabel = item.kategori === 'quran' ? "Qur'an" : item.kategori === 'kegiatan' ? 'Kegiatan Asrama' : 'Madin';
    const schedLabel = item.mata_pelajaran ? ` (${item.mata_pelajaran})` : '';
    const title = 'RINCIAN KEHADIRAN INDIVIDUAL';
    const subtitle = `Nama: ${item.nama}\nNIS: ${item.nis || '-'}\nKategori: ${katLabel}${schedLabel}${studentDetailModal.activeStatus !== 'semua' ? `\nFilter Status: ${studentDetailModal.activeStatus}` : ''}`;
    const safeNama = (item.nama || 'Santri').replace(/[^a-zA-Z0-9]/g, '_');
    const safePeriod = periodeLabel.replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `Rincian_Absensi_${safeNama}_${safePeriod}`;

    const columns = ['No', 'Hari, Tanggal', 'Waktu', 'Jadwal / Mapel / Kegiatan', 'Kelas / Kamar', 'Status', 'Keterangan', 'Diinput Oleh'];
    const rows = list.map((r: any, idx: number) => [
      idx + 1,
      `${r.hari}, ${r.tanggal}`,
      r.jam_mulai ? `${r.jam_mulai}${r.jam_selesai ? ` - ${r.jam_selesai}` : ''}` : '-',
      r.mata_pelajaran || '-',
      r.kelas_nama || '-',
      r.status || '-',
      r.keterangan || '-',
      r.penginput || '-',
    ]);

    if (format === 'excel') {
      exportToExcel({ title, subtitle, period: periodeLabel, columns, rows, filename });
    } else {
      const result = exportToPDF({ title, subtitle, period: periodeLabel, columns, rows, filename, previewOnly });
      if (previewOnly && result) {
        setPdfPreviewModal({
          url: result,
          title: 'Preview PDF Rincian',
          onDownload: () => handleExportStudentDetail('pdf', false),
        });
      }
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 flex flex-col items-center max-w-sm text-center">
          <RefreshCw size={36} className="text-purple-600 animate-spin mb-4" />
          <h3 className="text-base font-bold text-gray-800">Menyiapkan Rekapitulasi Presensi...</h3>
          <p className="text-xs text-gray-500 mt-1">Mengambil data resmi dari Sistem Presensi PPMA</p>
        </div>
      </div>
    );
  }

  if (error || !murid) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 shadow-sm border border-red-100 flex flex-col items-center max-w-md text-center">
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-500 flex items-center justify-center mb-4">
            <AlertCircle size={32} />
          </div>
          <h3 className="text-lg font-bold text-gray-800">Informasi Tidak Dapat Ditampilkan</h3>
          <p className="text-xs text-gray-600 mt-2 leading-relaxed">{error || 'Data santri tidak ditemukan.'}</p>
          <div className="mt-6 pt-4 border-t border-gray-100 w-full text-center">
            <p className="text-[11px] text-gray-400">Pondok Pesantren Matholi&apos;ul Anwar (PPMA)</p>
          </div>
        </div>
      </div>
    );
  }

  const avatarBg = getAvatarColor(murid.nama || '');
  const initials = getInitials(murid.nama || '');
  const fotoSrc = getFotoUrl(murid.foto, murid.nis);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 transition-colors duration-200 pb-16">
      {/* Top Floating App Bar (Print hidden) */}
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-1 shadow-xs rounded-b-2xl print:hidden transition-colors min-h-[58px] h-[58px] flex items-center">
        <div className="w-full max-w-4xl mx-auto flex items-center justify-between gap-2">
          {/* Pojok Kiri: Logo Pesantren */}
          <div className="flex items-center justify-start shrink-0">
            <div className="relative w-[46px] h-[52px] flex items-center justify-center filter drop-shadow-xs shrink-0">
              <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full overflow-visible pointer-events-none">
                <polygon
                  points="50,1 86,15 99,50 86,85 50,99 14,85 1,50 14,15"
                  strokeLinejoin="round"
                  strokeWidth="3.5"
                  className="fill-white stroke-slate-200 dark:stroke-slate-700/80"
                />
              </svg>
              <div
                className="relative z-10 w-full h-full flex items-center justify-center p-1.5 pt-1.5"
                style={{ clipPath: 'polygon(50% 1%, 86% 15%, 99% 50%, 86% 85%, 50% 99%, 14% 85%, 1% 50%, 14% 15%)' }}
              >
                {/* Skeleton shimmer — tampil saat logo belum selesai dimuat */}
              {!logoLoaded && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="h-[75%] w-[75%] rounded-full bg-white/40 animate-pulse" />
                </div>
              )}
              <img
                src="/logo.png"
                alt="Logo Lembaga"
                fetchPriority="high"
                decoding="async"
                onLoad={() => setLogoLoaded(true)}
                className={`h-[82%] w-auto object-contain translate-y-[1px] transition-opacity duration-500 ${logoLoaded ? 'opacity-100' : 'opacity-0'}`}
              />
              </div>
            </div>
          </div>

          {/* Teks Rata Tengah */}
          <div className="min-w-0 flex-1 flex flex-col items-center justify-center text-center">
            <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
              <h1 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                Rekapitulasi Presensi
              </h1>
              {tipeShortBadge && (
                <span className="px-1.5 py-0.5 text-[9px] font-bold bg-purple-100 text-purple-800 border border-purple-300 dark:bg-purple-950 dark:text-purple-300 dark:border-purple-800/60 rounded-md shrink-0">
                  {tipeShortBadge}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 text-center font-medium">
              {murid?.nama || "Pondok Pesantren Matholi'ul Anwar"}
            </p>
          </div>

          {/* Pojok Kanan: Fitur Mode Gelap / Terang */}
          <div className="flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              className="relative w-[44px] h-[50px] flex items-center justify-center transition-transform active:scale-95 hover:scale-105 focus:outline-none cursor-pointer group shrink-0"
              aria-label="Toggle Mode Gelap/Terang"
              title={isDark ? "Ganti ke Mode Terang" : "Ganti ke Mode Gelap"}
            >
              <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full overflow-visible pointer-events-none transition-all duration-300">
                <polygon
                  points="50,1 86,15 99,50 86,85 50,99 14,85 1,50 14,15"
                  strokeLinejoin="round"
                  strokeWidth="3.5"
                  className="fill-slate-100 group-hover:fill-slate-200 dark:fill-slate-800 dark:group-hover:fill-slate-700 stroke-slate-200 dark:stroke-slate-700/80"
                />
              </svg>
              <span className="relative z-10">
                {isDark ? <Sun size={20} className="text-amber-400" /> : <Moon size={20} className="text-indigo-600 dark:text-indigo-400" />}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        
        {/* Surat / Lembar Identitas Dokumen */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-5 sm:p-7 relative overflow-hidden transition-colors">
          {/* Aksen Latar Belakang */}
          <div className="absolute top-0 right-0 w-48 h-48 bg-purple-50 dark:bg-purple-950/30 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none" />

          {/* Header Identitas Lembaga */}
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 pb-6 border-b border-slate-100 dark:border-slate-800 text-center sm:text-left">
            <div
              onClick={() => {
                if (fotoSrc && !imgError) {
                  setZoomPhoto({ url: fotoSrc, nama: murid?.nama || 'Foto' });
                }
              }}
              style={{ backgroundColor: !fotoSrc || imgError ? avatarBg : undefined }}
              className={`w-20 h-20 rounded-2xl flex items-center justify-center shrink-0 overflow-hidden shadow-xs border-2 border-purple-100 dark:border-purple-800/60 select-none ${
                fotoSrc && !imgError
                  ? 'cursor-pointer hover:opacity-90 hover:scale-[1.02] active:scale-95 transition-all'
                  : 'bg-purple-50 dark:bg-purple-950/50'
              }`}
              title={fotoSrc && !imgError ? 'Klik untuk melihat foto layar penuh' : murid.nama}
            >
              {fotoSrc && !imgError ? (
                <img
                  src={fotoSrc}
                  alt={murid.nama}
                  className="w-full h-full object-cover"
                  onError={() => setImgError(true)}
                />
              ) : (
                <span className="text-2xl font-black text-white tracking-wider drop-shadow-xs">
                  {initials}
                </span>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-[10px] font-bold uppercase tracking-wider mb-1.5">
                <ShieldCheck size={12} /> Dokumen Resmi Presensi
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight leading-tight">
                {murid.nama}
              </h2>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 mt-2 text-xs text-slate-600 dark:text-slate-400">
                {meta?.is_guru_mapel ? (
                  <>
                    <span className="font-mono">NIP: <strong className="text-slate-800 dark:text-slate-200">{murid.nis || '-'}</strong></span>
                    <span>•</span>
                    <span>Tugas: <strong className="text-slate-800 dark:text-slate-200">{murid.kelas_madin || '-'}</strong></span>
                    <span>•</span>
                    <span>Santri: <strong className="text-slate-800 dark:text-slate-200">{murid.kelas_quran || '-'}</strong></span>
                    {murid.no_hp_wali && (
                      <>
                        <span>•</span>
                        <span className="font-mono">No. WA: <strong className="text-slate-800 dark:text-slate-200">{murid.no_hp_wali}</strong></span>
                      </>
                    )}
                  </>
                ) : meta?.tipe === 'guru' || meta?.tipe === 'dewan_guru' || murid.jenis_kelamin === 'Guru' || murid.jenis_kelamin === 'Dewan Guru' ? (
                  <>
                    <span className="font-mono">NIP: <strong className="text-slate-800 dark:text-slate-200">{murid.nis || '-'}</strong></span>
                    <span>•</span>
                    <span>Unit / Alamat: <strong className="text-slate-800 dark:text-slate-200">{murid.kelas_madin || '-'}</strong></span>
                    {murid.no_hp_wali && (
                      <>
                        <span>•</span>
                        <span className="font-mono">No. HP: <strong className="text-slate-800 dark:text-slate-200">{murid.no_hp_wali}</strong></span>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <span className="font-mono">NIS: <strong className="text-slate-800 dark:text-slate-200">{murid.nis || '-'}</strong></span>
                    <span>•</span>
                    <span>Kelas: <strong className="text-slate-800 dark:text-slate-200">{murid.kelas_madin || murid.kelas_quran || murid.nama_kamar || '-'}</strong></span>
                    {murid.nama_wali && (
                      <>
                        <span>•</span>
                        <span>Wali: <strong className="text-slate-800 dark:text-slate-200">{murid.nama_wali}</strong></span>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Action Buttons for Desktop */}
            <div className="hidden sm:flex items-center gap-2 shrink-0 pt-1 print:hidden">
              <button
                type="button"
                onClick={() => handleDownloadPdf(true)}
                disabled={isDownloadingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-purple-50 dark:bg-slate-800 dark:hover:bg-purple-900/30 text-purple-700 dark:text-purple-300 text-xs font-bold rounded-xl border border-purple-200 dark:border-purple-700 transition-all shadow-xs cursor-pointer disabled:opacity-60"
                title="Preview PDF Rekapitulasi"
              >
                {isDownloadingPdf ? <RefreshCw size={14} className="animate-spin" /> : <FileText size={14} />}
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadPdf(false)}
                disabled={isDownloadingPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-xs font-bold rounded-xl shadow-sm hover:shadow transition-all cursor-pointer"
                title="Unduh Dokumen PDF"
              >
                <Download size={14} />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm hover:shadow transition-all cursor-pointer"
                title="Unduh Dokumen Excel"
              >
                <Download size={14} />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition-all cursor-pointer border border-slate-200/80 dark:border-slate-700"
                title="Cetak Dokumen"
                aria-label="Cetak Dokumen"
              >
                <Printer size={15} />
              </button>
            </div>

            {/* Quick Action Buttons for Mobile (Preview | PDF | Excel sejajar 3 kolom) */}
            <div className="sm:hidden w-full grid grid-cols-3 gap-2 pt-3 print:hidden">
              <button
                type="button"
                onClick={() => handleDownloadPdf(true)}
                disabled={isDownloadingPdf}
                className="bg-white hover:bg-purple-50 dark:bg-slate-800 dark:hover:bg-purple-900/30 disabled:opacity-60 text-purple-700 dark:text-purple-300 font-bold py-2.5 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 border border-purple-200 dark:border-purple-700 cursor-pointer shadow-xs active:scale-[0.98]"
                title="Preview Dokumen PDF"
              >
                {isDownloadingPdf ? <RefreshCw size={14} className="animate-spin" /> : <FileText size={14} />}
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadPdf(false)}
                disabled={isDownloadingPdf}
                className="bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-bold py-2.5 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm shadow-purple-600/20 active:scale-[0.98]"
                title="Unduh Dokumen PDF"
              >
                <Download size={14} />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm shadow-emerald-600/20 active:scale-[0.98]"
                title="Unduh Dokumen Excel"
              >
                <Download size={14} />
                <span>Excel</span>
              </button>
            </div>
          </div>

          {/* Metadata Kegiatan, Periode & Keabsahan (3 Kartu Terpadu Sesuai Permintaan Foto 3) */}
          <div className="space-y-3 pt-5 text-xs">
            {/* 1. Baris Atas: Kategori & Jadwal (1 Baris Melebar Memenuhi Ruang Kanan-Kiri Rata Tengah) */}
            <div className="bg-slate-50/80 dark:bg-slate-800/60 rounded-2xl p-3.5 border border-slate-100 dark:border-slate-800 text-center flex flex-col items-center justify-center">
              <span className="text-[11px] text-slate-400 block mb-1 font-medium text-center">
                Kategori & Jadwal
              </span>
              <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center justify-center flex-wrap gap-2 text-center">
                <BookOpen size={15} className="text-purple-600 shrink-0" />
                <span className="text-slate-900 dark:text-white font-extrabold">{tipeLabel}</span>
                {mapelKelasSummary && (
                  <span className="text-purple-700 dark:text-purple-300 font-semibold bg-purple-50 dark:bg-purple-950/60 px-2.5 py-0.5 rounded-lg border border-purple-200/60 dark:border-purple-800/50 text-[11px] sm:text-xs">
                    {mapelKelasSummary}
                  </span>
                )}
              </div>
            </div>

            {/* 2. Baris Bawah: Periode Rekapitulasi Berdampingan Sama Rata dengan Dokumen Resmi Terautentikasi Pesantren */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Kolom Kiri: Periode Rekapitulasi */}
              <div className="bg-slate-50/80 dark:bg-slate-800/60 rounded-2xl p-3.5 border border-slate-100 dark:border-slate-800 text-center flex flex-col items-center justify-center">
                <span className="text-[11px] text-slate-400 block mb-1 font-medium text-center">
                  Periode Rekapitulasi
                </span>
                <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1.5 text-center">
                  <Calendar size={14} className="text-purple-600 shrink-0" />
                  <span>{periodeLabel}</span>
                </span>
              </div>

              {/* Kolom Kanan: Dokumen Resmi Terautentikasi Pesantren */}
              <div className="bg-slate-50/80 dark:bg-slate-800/60 rounded-2xl p-3.5 border border-slate-100 dark:border-slate-800 text-center flex flex-col items-center justify-center">
                <span className="text-[11px] text-slate-400 block mb-1 font-medium text-center flex items-center justify-center gap-1 text-purple-700 dark:text-purple-300 font-bold">
                  <ShieldCheck size={13} className="text-purple-600 shrink-0" />
                  <span>Dokumen Resmi Terautentikasi Pesantren</span>
                </span>
                <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 text-center text-[11px] sm:text-xs">
                  <Clock size={12} className="text-purple-500 shrink-0" />
                  <span>
                    {meta?.expires_at ? (
                      <>Tautan berlaku s/d: <strong className="text-purple-700 dark:text-purple-300 font-bold">{new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date(meta.expires_at))}</strong></>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">Terverifikasi Sah Sistem Presensi PPMA</span>
                    )}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Ringkasan Statistik Presensi */}
        <div className="space-y-3">
          {/* Kartu Hadir - 1 Baris Tersendiri Memenuhi Ruang Kanan & Kiri */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs flex items-center justify-between transition-colors">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 size={22} />
              </div>
              <div>
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 block">Hadir</span>
                <span className="text-[11px] text-slate-400 font-medium">
                  {meta?.is_guru_mapel ? 'Total Kehadiran Seluruh Santri' : 'Kehadiran Sesi Presensi'}
                </span>
              </div>
            </div>
            <div className="text-right">
              <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-none">{stats.hadir}</span>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {meta?.is_guru_mapel ? 'Presensi Santri' : 'Pertemuan'}
              </span>
            </div>
          </div>

          {/* Kartu Izin, Sakit, Alpha - 1 Baris Berdampingan (3 Kolom) */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-xs transition-colors">
              <div className="flex items-center justify-between text-blue-600 dark:text-blue-400 mb-1">
                <span className="text-xs font-bold">Izin</span>
                <FileText size={16} />
              </div>
              <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">{stats.izin}</div>
              <span className="text-[10px] text-slate-400">{meta?.is_guru_mapel ? 'Santri' : 'Pertemuan'}</span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-xs transition-colors">
              <div className="flex items-center justify-between text-amber-600 dark:text-amber-400 mb-1">
                <span className="text-xs font-bold">Sakit</span>
                <AlertCircle size={16} />
              </div>
              <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">{stats.sakit}</div>
              <span className="text-[10px] text-slate-400">{meta?.is_guru_mapel ? 'Santri' : 'Pertemuan'}</span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-xs transition-colors">
              <div className="flex items-center justify-between text-rose-600 dark:text-rose-400 mb-1">
                <span className="text-xs font-bold">Alpha</span>
                <XCircle size={16} />
              </div>
              <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">{stats.alpha}</div>
              <span className="text-[10px] text-slate-400">{meta?.is_guru_mapel ? 'Santri' : 'Pertemuan'}</span>
            </div>
          </div>
        </div>

        {/* Persentase Kehadiran Bar */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="w-full sm:w-auto">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Tingkat Kehadiran:</span>
              <span className="text-base font-black text-purple-600">{stats.persentase}%</span>
              <span className="text-xs text-slate-400 font-medium">({stats.hadir} dari {stats.total} total presensi{meta?.is_guru_mapel ? ' santri' : ' sesi'})</span>
            </div>
            <div className="w-full sm:w-64 bg-slate-100 dark:bg-slate-800 rounded-full h-2 mt-2 overflow-hidden flex">
              <div className="bg-purple-600 h-full rounded-full transition-all" style={{ width: `${stats.persentase}%` }} />
            </div>
          </div>

          {/* Filter Status Selector */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1 text-[11px] font-bold w-full sm:w-auto overflow-x-auto">
            {['semua', 'hadir', 'izin', 'sakit', 'alpha'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded-lg capitalize transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-700 text-purple-700 dark:text-purple-300 shadow-xs font-black'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Visualisasi Grafik Tren Kehadiran (%) */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-xs border border-slate-200/80 dark:border-slate-800 transition-colors">
          {/* Header Card Tren */}
          <div className="flex flex-col gap-2.5 mb-3">
            {/* Baris 1: Ikon + Judul + Subjudul di kiri, Tombol PDF di kanan */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 shrink-0">
                  <TrendingUp size={18} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-bold text-xs sm:text-sm text-slate-800 dark:text-white truncate">
                    Tren Kehadiran Sesi Presensi (%)
                  </h4>
                  <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                    Fluktuasi tingkat kehadiran per tanggal sesi
                  </p>
                </div>
              </div>

              {/* Tombol PDF Sebaris di Kanan */}
              <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                <button
                  type="button"
                  disabled={isDownloadingPdf}
                  onClick={() => handleDownloadPdf(false)}
                  className="flex items-center gap-1 text-[11px] font-bold text-white bg-purple-600 hover:bg-purple-700 disabled:opacity-60 px-2.5 py-1.5 rounded-xl transition-all shadow-xs cursor-pointer"
                  title="Unduh Dokumen PDF beserta Grafik"
                >
                  {isDownloadingPdf ? (
                    <RefreshCw size={12} className="animate-spin" />
                  ) : (
                    <Download size={12} />
                  )}
                  <span>{isDownloadingPdf ? 'Memproses...' : 'PDF'}</span>
                </button>
              </div>
            </div>

            {/* Baris 2: Toggle Pills Status + Badge Target 85% */}
            <div className="flex flex-wrap justify-center items-center gap-1.5 w-full">
              <button
                type="button"
                onClick={() => toggleTrendLine('hadir')}
                className={`flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                  visibleTrendLines.hadir
                    ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 shadow-xs'
                    : 'text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 opacity-60 line-through'
                }`}
                title="Klik untuk tampilkan/sembunyikan tren Hadir"
              >
                <span className={`w-2 h-2 rounded-full ${visibleTrendLines.hadir ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                Hadir
              </button>

              <button
                type="button"
                onClick={() => toggleTrendLine('izin')}
                className={`flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                  visibleTrendLines.izin
                    ? 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 shadow-xs'
                    : 'text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 opacity-60 line-through'
                }`}
                title="Klik untuk tampilkan/sembunyikan tren Izin"
              >
                <span className={`w-2 h-2 rounded-full ${visibleTrendLines.izin ? 'bg-blue-500' : 'bg-slate-400'}`} />
                Izin
              </button>

              <button
                type="button"
                onClick={() => toggleTrendLine('sakit')}
                className={`flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                  visibleTrendLines.sakit
                    ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 shadow-xs'
                    : 'text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 opacity-60 line-through'
                }`}
                title="Klik untuk tampilkan/sembunyikan tren Sakit"
              >
                <span className={`w-2 h-2 rounded-full ${visibleTrendLines.sakit ? 'bg-amber-500' : 'bg-slate-400'}`} />
                Sakit
              </button>

              <button
                type="button"
                onClick={() => toggleTrendLine('alpha')}
                className={`flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                  visibleTrendLines.alpha
                    ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 shadow-xs'
                    : 'text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 opacity-60 line-through'
                }`}
                title="Klik untuk tampilkan/sembunyikan tren Alpha"
              >
                <span className={`w-2 h-2 rounded-full ${visibleTrendLines.alpha ? 'bg-rose-500' : 'bg-slate-400'}`} />
                Alpha
              </button>

              <span className="flex items-center gap-1.5 text-[11px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 rounded-lg border border-amber-200/50 dark:border-amber-800/40">
                <span className="w-3 h-0.5 bg-amber-500 rounded-full" />
                Target 85%
              </span>
            </div>
          </div>

          {/* Interactive Hover Info Bar */}
          <div className="min-h-[44px] mb-2 flex items-center justify-center text-xs px-3 py-1.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60 transition-all">
            {hoveredTrend ? (
              <div className="flex flex-col items-center justify-center w-full gap-1 animate-in fade-in duration-200 text-center">
                {/* Baris 1: Tanggal & Prosentase Hadir */}
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <span className="font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 shrink-0 text-xs">
                    <Calendar size={13} className="text-purple-600 dark:text-purple-400" />
                    {(() => {
                      const parts = (hoveredTrend.tanggal || '').split('-');
                      if (parts.length !== 3) return hoveredTrend.tanggal;
                      const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
                      return dt.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
                    })()}
                  </span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/40 px-2 py-0.5 rounded-md text-[11px]">
                    {(hoveredTrend.pctHadir ?? 0).toFixed(1)}% Hadir ({hoveredTrend.hadir} sesi)
                  </span>
                </div>

                {/* Baris 2: Prosentase yang lain (Izin, Sakit, Alpha) */}
                <div className="flex items-center justify-center gap-1.5 flex-wrap text-[10px] sm:text-[11px]">
                  <span className="font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border border-blue-200/60 dark:border-blue-800/40 px-1.5 py-0.5 rounded-md">
                    {(hoveredTrend.pctIzin ?? 0).toFixed(1)}% Izin ({hoveredTrend.izin})
                  </span>
                  <span className="font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/40 px-1.5 py-0.5 rounded-md">
                    {(hoveredTrend.pctSakit ?? 0).toFixed(1)}% Sakit ({hoveredTrend.sakit})
                  </span>
                  <span className="font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/60 dark:border-rose-800/40 px-1.5 py-0.5 rounded-md">
                    {(hoveredTrend.pctAlpha ?? 0).toFixed(1)}% Alpha ({hoveredTrend.alpha})
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center text-center w-full text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 font-medium py-0.5">
                <span>
                  Arahkan kursor atau sentuh titik grafik untuk rincian status{' '}
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    ({trendData.length} Sesi Terdata)
                  </span>
                </span>
              </div>
            )}
          </div>

          {/* SVG Chart Area */}
          {trendData.length === 0 ? (
            <div className="py-10 text-center bg-slate-50/60 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
              <CalendarDays size={28} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Belum ada catatan aktivitas presensi pada rentang waktu ini.
              </p>
            </div>
          ) : (
            (() => {
              const svgW = 800;
              const svgH = 210;
              const padL = 40;
              const padR = 20;
              const padT = 20;
              const padB = 40;
              const plotW = svgW - padL - padR;
              const plotH = svgH - padT - padB;

              const getY = (pct: number) => padT + plotH * (1 - Math.max(0, Math.min(100, pct)) / 100);
              const getX = (idx: number) => {
                if (trendData.length === 1) return padL + plotW / 2;
                return padL + (idx / (trendData.length - 1)) * plotW;
              };

              const targetY = getY(85);

              const buildSmoothPath = (pts: { x: number; y: number }[]) => {
                if (pts.length === 0) return '';
                if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
                return pts.reduce((acc, p, i, arr) => {
                  if (i === 0) return `M ${p.x} ${p.y}`;
                  const prev = arr[i - 1];
                  const cp1x = prev.x + (p.x - prev.x) / 2;
                  const cp1y = prev.y;
                  const cp2x = prev.x + (p.x - prev.x) / 2;
                  const cp2y = p.y;
                  return `${acc} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p.x} ${p.y}`;
                }, '');
              };

              const pointsHadir = trendData.map((d, i) => ({
                x: getX(i),
                y: getY(d.pctHadir ?? 0),
                val: d.pctHadir ?? 0,
                data: d,
              }));

              const pointsIzin = trendData.map((d, i) => ({
                x: getX(i),
                y: getY(d.pctIzin ?? 0),
                val: d.pctIzin ?? 0,
                data: d,
              }));

              const pointsSakit = trendData.map((d, i) => ({
                x: getX(i),
                y: getY(d.pctSakit ?? 0),
                val: d.pctSakit ?? 0,
                data: d,
              }));

              const pointsAlpha = trendData.map((d, i) => ({
                x: getX(i),
                y: getY(d.pctAlpha ?? 0),
                val: d.pctAlpha ?? 0,
                data: d,
              }));

              const pathHadir = pointsHadir.length > 1 ? buildSmoothPath(pointsHadir) : '';
              const pathIzin = pointsIzin.length > 1 ? buildSmoothPath(pointsIzin) : '';
              const pathSakit = pointsSakit.length > 1 ? buildSmoothPath(pointsSakit) : '';
              const pathAlpha = pointsAlpha.length > 1 ? buildSmoothPath(pointsAlpha) : '';

              const areaPathHadir = pointsHadir.length > 1 && pathHadir
                ? `${pathHadir} L ${pointsHadir[pointsHadir.length - 1].x} ${padT + plotH} L ${pointsHadir[0].x} ${padT + plotH} Z`
                : '';

              const totalPoints = pointsHadir.length;
              const labelInterval = totalPoints > 28 ? 3 : totalPoints > 14 ? 2 : 1;

              return (
                <div className="relative w-full overflow-hidden select-none">
                  <svg
                    id="preview-trend-svg"
                    className="w-full h-auto"
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    onMouseLeave={() => setHoveredTrend(null)}
                  >
                    <defs>
                      <linearGradient id="previewTrendAreaGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                        <stop offset="90%" stopColor="#10b981" stopOpacity="0.02" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* Grid Horizontal Y-Axis (0%, 25%, 50%, 75%, 100%) */}
                    {[100, 75, 50, 25, 0].map(pct => {
                      const y = getY(pct);
                      return (
                        <g key={pct}>
                          <line
                            x1={padL}
                            y1={y}
                            x2={padL + plotW}
                            y2={y}
                            stroke="currentColor"
                            strokeWidth="1"
                            strokeDasharray={pct === 0 ? 'none' : '3 3'}
                            className="text-slate-100 dark:text-slate-800"
                          />
                          <text
                            x={padL - 6}
                            y={y + 3}
                            textAnchor="end"
                            className="text-[9px] font-bold fill-slate-400 dark:fill-slate-500"
                          >
                            {pct}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Garis Ambang Batas Target 85% */}
                    <line
                      x1={padL}
                      y1={targetY}
                      x2={padL + plotW}
                      y2={targetY}
                      stroke="#f59e0b"
                      strokeWidth="1.2"
                      strokeDasharray="4 4"
                      className="opacity-75"
                    />

                    {/* Area Gradient di bawah Garis Tren Hadir (jika aktif) */}
                    {visibleTrendLines.hadir && areaPathHadir && (
                      <path d={areaPathHadir} fill="url(#previewTrendAreaGradient)" />
                    )}

                    {/* Garis Tren Izin (Biru) */}
                    {visibleTrendLines.izin && pathIzin && (
                      <path
                        d={pathIzin}
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Garis Tren Sakit (Orange) */}
                    {visibleTrendLines.sakit && pathSakit && (
                      <path
                        d={pathSakit}
                        fill="none"
                        stroke="#f97316"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Garis Tren Alpha (Merah) */}
                    {visibleTrendLines.alpha && pathAlpha && (
                      <path
                        d={pathAlpha}
                        fill="none"
                        stroke="#ef4444"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Garis Tren Hadir (Hijau Emerald) */}
                    {visibleTrendLines.hadir && pathHadir && (
                      <path
                        d={pathHadir}
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="2.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Titik Dots & Tooltip Hitbox */}
                    {pointsHadir.map((p, idx) => {
                      const isHovered = hoveredTrend?.tanggal === p.data.tanggal;
                      const showLabel = idx === 0 || idx === pointsHadir.length - 1 || idx % labelInterval === 0;
                      const tglParts = (p.data.tanggal || '').split('-');
                      const displayLabel = tglParts.length === 3 ? `${tglParts[2]}/${tglParts[1]}` : p.data.tanggal;

                      return (
                        <g
                          key={idx}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredTrend(p.data)}
                          onTouchStart={() => setHoveredTrend(p.data)}
                        >
                          {/* Hitbox tinggi penuh */}
                          <rect
                            x={p.x - 14}
                            y={padT}
                            width="28"
                            height={plotH}
                            fill="transparent"
                          />

                          {/* Garis bantu vertikal saat di-hover */}
                          {isHovered && (
                            <line
                              x1={p.x}
                              y1={padT}
                              x2={p.x}
                              y2={padT + plotH}
                              stroke="#64748b"
                              strokeWidth="1"
                              strokeDasharray="2 2"
                              className="opacity-50"
                            />
                          )}

                          {/* Dots untuk Izin */}
                          {visibleTrendLines.izin && (
                            <circle
                              cx={p.x}
                              cy={pointsIzin[idx].y}
                              r={isHovered ? 5 : 2.5}
                              fill={isHovered ? '#3b82f6' : '#ffffff'}
                              stroke="#3b82f6"
                              strokeWidth={isHovered ? 2 : 1.5}
                              className="transition-all duration-150"
                            />
                          )}

                          {/* Dots untuk Sakit */}
                          {visibleTrendLines.sakit && (
                            <circle
                              cx={p.x}
                              cy={pointsSakit[idx].y}
                              r={isHovered ? 5 : 2.5}
                              fill={isHovered ? '#f97316' : '#ffffff'}
                              stroke="#f97316"
                              strokeWidth={isHovered ? 2 : 1.5}
                              className="transition-all duration-150"
                            />
                          )}

                          {/* Dots untuk Alpha */}
                          {visibleTrendLines.alpha && (
                            <circle
                              cx={p.x}
                              cy={pointsAlpha[idx].y}
                              r={isHovered ? 5 : 2.5}
                              fill={isHovered ? '#ef4444' : '#ffffff'}
                              stroke="#ef4444"
                              strokeWidth={isHovered ? 2 : 1.5}
                              className="transition-all duration-150"
                            />
                          )}

                          {/* Dots untuk Hadir (Paling Depan) */}
                          {visibleTrendLines.hadir && (
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r={isHovered ? 6 : 3}
                              fill={isHovered ? '#10b981' : '#ffffff'}
                              stroke="#10b981"
                              strokeWidth={isHovered ? 2.5 : 2}
                              className="transition-all duration-150"
                            />
                          )}

                          {/* Label Sumbu X (Tanggal) */}
                          {showLabel && (
                            <text
                              x={p.x}
                              y={padT + plotH + 18}
                              textAnchor="middle"
                              className={`text-[9px] font-semibold transition-colors ${
                                isHovered
                                  ? 'fill-emerald-600 dark:fill-emerald-400 font-bold'
                                  : 'fill-slate-400 dark:fill-slate-500'
                              }`}
                            >
                              {displayLabel}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()
          )}
        </div>

        {/* Tabel Detail Riwayat Kehadiran (Foto 2) */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <BookOpen size={16} className="text-purple-600" />
              {meta?.is_guru_mapel ? 'Catatan Rincian Presensi Santri per Mapel & Kelas' : 'Catatan Rincian Presensi Sesi'}
            </h3>
            <div className="flex items-center gap-2">
              {meta?.is_guru_mapel && (
                <button
                  type="button"
                  onClick={() => {
                    const allKeys = Array.from(new Set(filteredData.map(d => d.section_key || 'default')));
                    const areAllCollapsed = allKeys.every(k => collapsedSections[k]);
                    const next: Record<string, boolean> = {};
                    allKeys.forEach(k => {
                      next[k] = !areAllCollapsed;
                    });
                    setCollapsedSections(next);
                  }}
                  className="px-2.5 py-1 text-[11px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer"
                  title="Buka atau tutup semua kelompok mapel/kelas sekaligus"
                >
                  {Object.values(collapsedSections).some(Boolean) ? 'Buka Semua' : 'Tutup Semua'}
                </button>
              )}
              <span className="text-xs text-slate-400 font-medium">
                {meta?.is_guru_mapel ? (
                  <>
                    {uniqueSantriCount} Santri Terbina
                    <span className="hidden sm:inline text-slate-400/80"> • 💡 Klik nama santri untuk rincian</span>
                  </>
                ) : `${filteredData.length} Catatan`}
              </span>
            </div>
          </div>

          {filteredData.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              {meta?.is_guru_mapel ? 'Tidak ada data santri untuk kriteria yang dipilih.' : 'Tidak ada catatan presensi untuk kriteria yang dipilih.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              {meta?.is_guru_mapel ? (
                /* TABEL KHUSUS GURU MAPEL (DAFTAR SANTRI DENGAN PEMISAH KELAS & MAPEL) */
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-100 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                      <th
                        onClick={() => handleGuruSort('no')}
                        className="py-3 px-3 w-12 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan nomor urut di setiap kelas"
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span>No</span>
                          {guruSortField === 'no' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={11} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={11} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={10} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th
                        onClick={() => handleGuruSort('nama')}
                        className="py-3 px-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan nama santri di setiap kelas"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Nama Santri</span>
                          {guruSortField === 'nama' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={12} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={12} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={11} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th
                        onClick={() => handleGuruSort('hadir')}
                        className="py-3 px-2 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap text-emerald-600 dark:text-emerald-400"
                        title="Klik untuk mengurutkan berdasarkan hadir di setiap kelas"
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span>H</span>
                          {guruSortField === 'hadir' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={11} className="shrink-0" /> : <ArrowDown size={11} className="shrink-0" />
                          ) : (
                            <ArrowUpDown size={10} className="text-emerald-300 dark:text-emerald-700 group-hover:text-emerald-500 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th
                        onClick={() => handleGuruSort('izin')}
                        className="py-3 px-2 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap text-blue-600 dark:text-blue-400"
                        title="Klik untuk mengurutkan berdasarkan izin di setiap kelas"
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span>I</span>
                          {guruSortField === 'izin' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={11} className="shrink-0" /> : <ArrowDown size={11} className="shrink-0" />
                          ) : (
                            <ArrowUpDown size={10} className="text-blue-300 dark:text-blue-700 group-hover:text-blue-500 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th
                        onClick={() => handleGuruSort('sakit')}
                        className="py-3 px-2 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap text-amber-600 dark:text-amber-400"
                        title="Klik untuk mengurutkan berdasarkan sakit di setiap kelas"
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span>S</span>
                          {guruSortField === 'sakit' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={11} className="shrink-0" /> : <ArrowDown size={11} className="shrink-0" />
                          ) : (
                            <ArrowUpDown size={10} className="text-amber-300 dark:text-amber-700 group-hover:text-amber-500 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th
                        onClick={() => handleGuruSort('alpha')}
                        className="py-3 px-2 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap text-rose-600 dark:text-rose-400"
                        title="Klik untuk mengurutkan berdasarkan alpha di setiap kelas"
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span>A</span>
                          {guruSortField === 'alpha' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={11} className="shrink-0" /> : <ArrowDown size={11} className="shrink-0" />
                          ) : (
                            <ArrowUpDown size={10} className="text-rose-300 dark:text-rose-700 group-hover:text-rose-500 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th
                        onClick={() => handleGuruSort('total')}
                        className="py-3 px-3 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan total presensi di setiap kelas"
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span>Total</span>
                          {guruSortField === 'total' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={11} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={11} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={10} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th
                        onClick={() => handleGuruSort('persentase')}
                        className="py-3 px-4 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan persentase kehadiran di setiap kelas"
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          <span>Kehadiran</span>
                          {guruSortField === 'persentase' ? (
                            guruSortOrder === 'asc' ? <ArrowUp size={11} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={11} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={10} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-300">
                    {(() => {
                      const sections: { key: string; items: any[] }[] = [];
                      const mapSec = new Map<string, any[]>();
                      filteredData.forEach(item => {
                        const k = item.section_key || 'default';
                        if (!mapSec.has(k)) {
                          const arr: any[] = [];
                          mapSec.set(k, arr);
                          sections.push({ key: k, items: arr });
                        }
                        mapSec.get(k)!.push(item);
                      });

                      return sections.map(({ key, items }) => {
                        const first = items[0];
                        const kategoriLabel = first?.kategori_label || 'Madin';
                        const isCollapsed = !!collapsedSections[key];

                        return (
                          <React.Fragment key={key}>
                            {/* Pemisah Kelas / Mapel Gabungan (Bisa Diklik Buka-Tutup) */}
                            <tr
                              onClick={() => toggleSectionCollapse(key)}
                              className="bg-emerald-50/90 dark:bg-emerald-950/50 border-y border-emerald-200 dark:border-emerald-800/60 cursor-pointer hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60 transition-colors select-none"
                              title={isCollapsed ? "Klik untuk membuka rincian santri" : "Klik untuk menutup rincian santri"}
                            >
                              <td colSpan={8} className="py-2.5 px-4 font-bold text-xs text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                                <div className="flex flex-col items-start gap-1 w-full">
                                  {/* Baris 1: Ikon Expand + Teks Label Mapel/Kelas + Indikator Buka/Tutup */}
                                  <div className="flex items-center justify-between w-full gap-2">
                                    <div className="flex items-center gap-2">
                                      <div className="p-1 rounded-md bg-emerald-200/60 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-200 shrink-0">
                                        {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                                      </div>
                                      <BookOpen size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      <span className="font-extrabold text-slate-900 dark:text-slate-100 text-[11px] sm:text-xs">
                                        --- KELAS {String(first?.kelas_nama || '').toUpperCase()} • MAPEL: {String(first?.mata_pelajaran || '').toUpperCase()} ({items.length} Santri) ---
                                      </span>
                                    </div>
                                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 opacity-75 shrink-0 hidden sm:inline">
                                      {isCollapsed ? 'Klik Buka ▾' : 'Klik Tutup ▴'}
                                    </span>
                                  </div>

                                  {/* Baris 2: Badge Kategori Rata Kiri */}
                                  <div className="pl-7">
                                    <span className="inline-block text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-white/90 dark:bg-emerald-900/80 px-2.5 py-0.5 rounded-full border border-emerald-300/80 dark:border-emerald-700/80 shadow-2xs">
                                      {kategoriLabel}
                                    </span>
                                  </div>
                                </div>
                              </td>
                            </tr>

                            {/* Daftar Santri (Hanya Ditampilkan Saat Terbuka / Tidak Tertutup) */}
                            {!isCollapsed && items.map((row, idx) => {
                              const persentase = row.persentase ?? 0;
                              const badgeClass =
                                persentase >= 85
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                  : persentase >= 70
                                  ? 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
                                  : persentase >= 50
                                  ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                  : 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';

                              const sFoto = getFotoUrl(row.foto, row.nis);

                              return (
                                <tr key={`${row.murid_id}_${idx}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                                  <td className="py-3 px-3 text-center text-slate-400 font-mono text-[11px]">{idx + 1}</td>
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-2.5">
                                      <AvatarWithFallback
                                        src={sFoto}
                                        nama={row.nama}
                                        className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-[10px] font-extrabold shrink-0 overflow-hidden select-none"
                                        initialsClassName="text-white text-[10px] font-extrabold select-none"
                                        onZoom={setZoomPhoto}
                                        title="Klik untuk memperbesar foto"
                                      />
                                      <div className="min-w-0">
                                        <button
                                          type="button"
                                          onClick={() => openStudentDetail(row, 'semua')}
                                          className="font-bold text-slate-900 dark:text-white hover:text-purple-600 dark:hover:text-purple-400 cursor-pointer transition-colors truncate block max-w-full text-left"
                                          title="Klik untuk melihat seluruh riwayat absensi santri ini"
                                        >
                                          {row.nama}
                                        </button>
                                        <div className="text-[10px] text-slate-400 font-mono">NIS: {row.nis || '-'}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3 px-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() => openStudentDetail(row, 'Hadir')}
                                      className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 dark:text-emerald-400 px-2.5 py-0.5 rounded-lg font-mono font-bold text-xs transition-all hover:scale-105 active:scale-95 cursor-pointer"
                                      title="Klik untuk melihat tanggal & detail Hadir"
                                    >
                                      {row.hadir ?? 0}
                                    </button>
                                  </td>
                                  <td className="py-3 px-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() => openStudentDetail(row, 'Izin')}
                                      className="bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-400 px-2.5 py-0.5 rounded-lg font-mono font-bold text-xs transition-all hover:scale-105 active:scale-95 cursor-pointer"
                                      title="Klik untuk melihat tanggal & detail Izin"
                                    >
                                      {row.izin ?? 0}
                                    </button>
                                  </td>
                                  <td className="py-3 px-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() => openStudentDetail(row, 'Sakit')}
                                      className="bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 dark:text-amber-400 px-2.5 py-0.5 rounded-lg font-mono font-bold text-xs transition-all hover:scale-105 active:scale-95 cursor-pointer"
                                      title="Klik untuk melihat tanggal & detail Sakit"
                                    >
                                      {row.sakit ?? 0}
                                    </button>
                                  </td>
                                  <td className="py-3 px-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() => openStudentDetail(row, 'Alpha')}
                                      className="bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-400 px-2.5 py-0.5 rounded-lg font-mono font-bold text-xs transition-all hover:scale-105 active:scale-95 cursor-pointer"
                                      title="Klik untuk melihat tanggal & detail Alpha"
                                    >
                                      {row.alpha ?? 0}
                                    </button>
                                  </td>
                                  <td className="py-3 px-3 text-center">
                                    <button
                                      type="button"
                                      onClick={() => openStudentDetail(row, 'semua')}
                                      className="text-slate-600 dark:text-slate-300 hover:text-purple-600 dark:hover:text-purple-400 font-mono font-bold text-xs cursor-pointer transition-colors"
                                      title="Klik untuk melihat semua sesi santri ini"
                                    >
                                      {row.total ?? 0}
                                    </button>
                                  </td>
                                  <td className="py-3 px-4 text-center whitespace-nowrap">
                                    <span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${badgeClass}`}>
                                      {persentase}%
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              ) : (
                /* TABEL UMUM RIWAYAT SESI PRESENSI */
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-100 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                      <th className="py-3 px-4 w-12 text-center select-none">No</th>
                      <th 
                        onClick={() => handleSort('tanggal')}
                        className="py-3 px-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan tanggal"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Hari, Tanggal</span>
                          {sortField === 'tanggal' ? (
                            sortOrder === 'asc' ? <ArrowUp size={12} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={12} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={11} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => handleSort('waktu')}
                        className="py-3 px-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan waktu"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Waktu</span>
                          {sortField === 'waktu' ? (
                            sortOrder === 'asc' ? <ArrowUp size={12} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={12} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={11} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => handleSort('mata_pelajaran')}
                        className="py-3 px-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan jadwal/mapel/kegiatan"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Jadwal / Mapel / Kegiatan</span>
                          {sortField === 'mata_pelajaran' ? (
                            sortOrder === 'asc' ? <ArrowUp size={12} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={12} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={11} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => handleSort('status')}
                        className="py-3 px-4 text-center cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan status"
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          <span>Status</span>
                          {sortField === 'status' ? (
                            sortOrder === 'asc' ? <ArrowUp size={12} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={12} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={11} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                      <th 
                        onClick={() => handleSort('penginput')}
                        className="py-3 px-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group whitespace-nowrap"
                        title="Klik untuk mengurutkan berdasarkan penginput"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Diinput Oleh</span>
                          {sortField === 'penginput' ? (
                            sortOrder === 'asc' ? <ArrowUp size={12} className="text-purple-600 dark:text-purple-400 shrink-0" /> : <ArrowDown size={12} className="text-purple-600 dark:text-purple-400 shrink-0" />
                          ) : (
                            <ArrowUpDown size={11} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400 shrink-0" />
                          )}
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-300">
                    {filteredData.map((row, idx) => {
                      const st = (row.status || '').toLowerCase();
                      const badgeClass =
                        st === 'hadir'
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                          : st === 'izin'
                          ? 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
                          : st === 'sakit'
                          ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                          : 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';

                      return (
                        <tr key={idx} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="py-3 px-4 text-center text-slate-400 font-mono text-[11px]">{idx + 1}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-bold text-slate-900 dark:text-white">{row.hari || '-'}</div>
                            <div className="text-[11px] text-slate-400 font-mono">{row.tanggal || '-'}</div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            {row.jam_mulai ? `${row.jam_mulai}${row.jam_selesai ? ` - ${row.jam_selesai}` : ''}` : '-'}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-800 dark:text-slate-200">{row.mata_pelajaran || '-'}</div>
                            {row.keterangan && (
                              <div className="text-[11px] text-slate-400 italic mt-0.5">Ket: {row.keterangan}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            <span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeClass}`}>
                              {row.status || 'Alpha'}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-400 text-[11px]">
                            {row.penginput || 'Pengajar'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Footer Dokumen */}
          <div className="p-5 bg-slate-50/60 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 gap-3 text-center sm:text-left print:hidden">
            <span>Dokumen ini diterbitkan sah oleh Sistem Presensi Terpadu Pondok Pesantren Matholi&apos;ul Anwar.</span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => handleDownloadPdf(true)}
                disabled={isDownloadingPdf}
                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-bold hover:text-purple-600 dark:hover:text-purple-400 cursor-pointer disabled:opacity-60"
              >
                <FileText size={13} />
                <span>Preview</span>
              </button>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <button
                type="button"
                onClick={() => handleDownloadPdf(false)}
                disabled={isDownloadingPdf}
                className="inline-flex items-center gap-1 text-purple-600 dark:text-purple-400 font-bold hover:underline cursor-pointer disabled:opacity-60"
              >
                {isDownloadingPdf ? <RefreshCw size={13} className="animate-spin" /> : <Download size={13} />}
                <span>{isDownloadingPdf ? 'Menyiapkan...' : 'PDF'}</span>
              </button>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
              >
                <Download size={13} />
                <span>Excel</span>
              </button>
            </div>
          </div>
        </div>

      </main>

      {/* Modal Detail Absensi Santri (saat klik nama di tampilan Guru Mapel) */}
      {studentDetailModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out] print:hidden"
          onClick={() => setStudentDetailModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-800 w-[96vw] sm:w-full max-w-4xl max-h-[90vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700 mx-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-700 bg-gradient-to-r from-purple-50 via-white to-purple-50/30 dark:from-slate-900 dark:via-slate-800 dark:to-slate-900/50">
              <div className="flex items-start gap-3">
                <AvatarWithFallback
                  src={getFotoUrl(studentDetailModal.item.foto, studentDetailModal.item.nis)}
                  nama={studentDetailModal.item.nama}
                  className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl overflow-hidden shadow-md shrink-0 border border-purple-200 dark:border-purple-800/50 mt-0.5 flex items-center justify-center"
                  initialsClassName="text-white font-extrabold text-sm select-none"
                  onZoom={setZoomPhoto}
                  title="Klik untuk memperbesar foto"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2 flex-wrap">
                    <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white leading-tight">
                      {studentDetailModal.item.nama}
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 shrink-0 mt-0.5">
                      {studentDetailModal.item.kategori === 'quran' ? "Qur'an" : studentDetailModal.item.kategori === 'kegiatan' ? 'Kegiatan' : 'Madin'}
                      {studentDetailModal.item.mata_pelajaran ? ` • ${studentDetailModal.item.mata_pelajaran}` : ''}
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1">
                    NIS: <strong className="font-mono text-slate-700 dark:text-slate-300">{studentDetailModal.item.nis || '-'}</strong>
                    {studentDetailModal.item.kelas_nama && (
                      <span className="ml-2">• Kelas: <strong className="text-slate-700 dark:text-slate-300">{studentDetailModal.item.kelas_nama}</strong></span>
                    )}
                  </p>
                </div>

                <button
                  onClick={() => setStudentDetailModal(null)}
                  className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shrink-0"
                  title="Tutup (Esc)"
                >
                  <X size={16} />
                </button>
              </div>

              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-2">
                Periode: <strong className="text-purple-600 dark:text-purple-400">{periodeLabel}</strong>
              </p>

              <div className="grid grid-cols-3 gap-2 mt-2.5">
                <button
                  type="button"
                  onClick={() => handleExportStudentDetail('pdf', true)}
                  className="bg-white hover:bg-purple-50 dark:bg-slate-700 dark:hover:bg-purple-900/30 text-purple-700 dark:text-purple-300 font-bold py-2 rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 border border-purple-200 dark:border-purple-700 cursor-pointer shadow-sm"
                  title="Preview PDF Rincian Kehadiran"
                >
                  <FileText size={13} />
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => handleExportStudentDetail('pdf', false)}
                  className="bg-purple-600 hover:bg-purple-700 text-white font-bold py-2 rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-sm shadow-purple-500/20"
                  title="Unduh PDF Rincian Kehadiran"
                >
                  <Download size={13} />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleExportStudentDetail('excel', false)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-sm shadow-emerald-500/20"
                  title="Unduh Excel Rincian Kehadiran"
                >
                  <Download size={13} />
                  Excel
                </button>
              </div>
            </div>

            {/* Filter Tabs Status */}
            <div className="px-4 sm:px-6 py-2.5 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-center gap-x-2 gap-y-2 w-full text-center">
              {[
                { id: 'semua', label: 'Semua Status', count: studentDetailModal.data.length },
                { id: 'Hadir', label: 'Hadir', count: studentDetailModal.data.filter((d: any) => d.status === 'Hadir').length },
                { id: 'Izin', label: 'Izin', count: studentDetailModal.data.filter((d: any) => d.status === 'Izin').length },
                { id: 'Sakit', label: 'Sakit', count: studentDetailModal.data.filter((d: any) => d.status === 'Sakit').length },
                { id: 'Alpha', label: 'Alpha', count: studentDetailModal.data.filter((d: any) => d.status === 'Alpha').length },
              ].map(tab => {
                const isActive = studentDetailModal.activeStatus === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStudentDetailModal(prev => (prev ? { ...prev, activeStatus: tab.id } : null))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-purple-300'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 space-y-3 min-h-[300px] w-full">
              {studentDetailModal.loading ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400 gap-3 w-full">
                  <Loader2 className="animate-spin text-purple-600 dark:text-purple-400" size={32} />
                  <p className="text-sm font-semibold text-slate-500">Memuat rincian absensi...</p>
                </div>
              ) : studentDetailModal.error ? (
                <div className="p-6 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl text-center w-full">
                  <AlertCircle size={28} className="mx-auto text-red-500 mb-2" />
                  <p className="text-sm font-bold text-red-700 dark:text-red-300">{studentDetailModal.error}</p>
                </div>
              ) : (() => {
                const rawList = studentDetailModal.activeStatus === 'semua'
                  ? studentDetailModal.data
                  : studentDetailModal.data.filter((d: any) => d.status === studentDetailModal.activeStatus);

                if (rawList.length === 0) {
                  return (
                    <div className="flex flex-col items-center justify-center py-20 text-slate-400 text-center w-full">
                      <CalendarDays size={38} className="mx-auto mb-2.5 text-slate-300 dark:text-slate-600" />
                      <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Tidak ada catatan absensi</p>
                      <p className="text-xs text-slate-400 mt-1 max-w-sm">
                        {studentDetailModal.activeStatus !== 'semua'
                          ? `Tidak ada jadwal kehadiran dengan status ${studentDetailModal.activeStatus}.`
                          : 'Belum ada data kehadiran pada periode ini.'}
                      </p>
                    </div>
                  );
                }

                const list = [...rawList].sort((a: any, b: any) => {
                  let valA = '';
                  let valB = '';
                  if (detailSortField === 'tanggal') {
                    valA = `${a.tanggal || ''} ${a.jam_mulai || ''}`;
                    valB = `${b.tanggal || ''} ${b.jam_mulai || ''}`;
                  } else if (detailSortField === 'waktu') {
                    valA = a.jam_mulai || '';
                    valB = b.jam_mulai || '';
                  } else if (detailSortField === 'mata_pelajaran') {
                    valA = (a.mata_pelajaran || '').toLowerCase();
                    valB = (b.mata_pelajaran || '').toLowerCase();
                  } else if (detailSortField === 'status') {
                    valA = (a.status || '').toLowerCase();
                    valB = (b.status || '').toLowerCase();
                  } else if (detailSortField === 'keterangan') {
                    valA = (a.keterangan || '').toLowerCase();
                    valB = (b.keterangan || '').toLowerCase();
                  } else if (detailSortField === 'penginput') {
                    valA = (a.penginput || '').toLowerCase();
                    valB = (b.penginput || '').toLowerCase();
                  }
                  return detailSortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
                });

                return (
                  <div className="overflow-x-auto w-full border border-slate-100 dark:border-slate-700 rounded-2xl shadow-sm bg-white dark:bg-slate-800">
                    <table className="w-full min-w-[820px] text-left text-xs sm:text-sm">
                      <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 font-bold uppercase text-[11px] border-b border-slate-100 dark:border-slate-700">
                        <tr>
                          <th className="py-3 px-4 text-center w-12 min-w-[48px]">No</th>
                          <th
                            onClick={() => handleDetailSort('tanggal')}
                            className="py-3 px-4 w-[160px] min-w-[160px] cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group"
                          >
                            <div className="flex items-center gap-1.5">
                              <span>Hari, Tanggal</span>
                              {detailSortField === 'tanggal' ? (
                                detailSortOrder === 'asc' ? <ArrowUp size={13} className="text-purple-600 dark:text-purple-400" /> : <ArrowDown size={13} className="text-purple-600 dark:text-purple-400" />
                              ) : (
                                <ArrowUpDown size={12} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400" />
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleDetailSort('waktu')}
                            className="py-3 px-4 w-[130px] min-w-[130px] cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group"
                          >
                            <div className="flex items-center gap-1.5">
                              <span>Waktu</span>
                              {detailSortField === 'waktu' ? (
                                detailSortOrder === 'asc' ? <ArrowUp size={13} className="text-purple-600 dark:text-purple-400" /> : <ArrowDown size={13} className="text-purple-600 dark:text-purple-400" />
                              ) : (
                                <ArrowUpDown size={12} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400" />
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleDetailSort('mata_pelajaran')}
                            className="py-3 px-4 w-[240px] min-w-[240px] cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group"
                          >
                            <div className="flex items-center gap-1.5">
                              <span>Jadwal / Mapel / Kegiatan</span>
                              {detailSortField === 'mata_pelajaran' ? (
                                detailSortOrder === 'asc' ? <ArrowUp size={13} className="text-purple-600 dark:text-purple-400" /> : <ArrowDown size={13} className="text-purple-600 dark:text-purple-400" />
                              ) : (
                                <ArrowUpDown size={12} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400" />
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleDetailSort('status')}
                            className="py-3 px-4 text-center w-[100px] min-w-[100px] cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group"
                          >
                            <div className="flex items-center justify-center gap-1.5">
                              <span>Status</span>
                              {detailSortField === 'status' ? (
                                detailSortOrder === 'asc' ? <ArrowUp size={13} className="text-purple-600 dark:text-purple-400" /> : <ArrowDown size={13} className="text-purple-600 dark:text-purple-400" />
                              ) : (
                                <ArrowUpDown size={12} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400" />
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleDetailSort('keterangan')}
                            className="py-3 px-4 w-[140px] min-w-[140px] cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group"
                          >
                            <div className="flex items-center gap-1.5">
                              <span>Keterangan</span>
                              {detailSortField === 'keterangan' ? (
                                detailSortOrder === 'asc' ? <ArrowUp size={13} className="text-purple-600 dark:text-purple-400" /> : <ArrowDown size={13} className="text-purple-600 dark:text-purple-400" />
                              ) : (
                                <ArrowUpDown size={12} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400" />
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleDetailSort('penginput')}
                            className="py-3 px-4 w-[150px] min-w-[150px] cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors select-none group"
                          >
                            <div className="flex items-center gap-1.5">
                              <span>Diinput Oleh</span>
                              {detailSortField === 'penginput' ? (
                                detailSortOrder === 'asc' ? <ArrowUp size={13} className="text-purple-600 dark:text-purple-400" /> : <ArrowDown size={13} className="text-purple-600 dark:text-purple-400" />
                              ) : (
                                <ArrowUpDown size={12} className="text-slate-300 dark:text-slate-600 group-hover:text-slate-400" />
                              )}
                            </div>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {list.map((row: any, i: number) => {
                          const statusColor =
                            row.status === 'Hadir' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800' :
                            row.status === 'Izin' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200 dark:border-blue-800' :
                            row.status === 'Sakit' ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400 border-orange-200 dark:border-orange-800' :
                            'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800';

                          return (
                            <tr key={i} className="hover:bg-purple-50/30 dark:hover:bg-slate-700/30 transition-colors">
                              <td className="py-3 px-4 text-center text-slate-400 font-medium">{i + 1}</td>
                              <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <Calendar size={13} className="text-purple-500 shrink-0" />
                                  <span>{row.hari}, {row.tanggal}</span>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-mono text-xs whitespace-nowrap">
                                <div className="flex items-center gap-1">
                                  <Clock size={12} className="text-slate-400 shrink-0" />
                                  <span>{row.jam_mulai ? `${row.jam_mulai}${row.jam_selesai ? ` - ${row.jam_selesai}` : ''}` : '-'}</span>
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-900 dark:text-white leading-snug">{row.mata_pelajaran}</div>
                                {row.kelas_nama && row.kelas_nama !== '-' && (
                                  <div className="text-[11px] text-slate-400 mt-0.5">{row.kelas_nama}</div>
                                )}
                              </td>
                              <td className="py-3 px-4 text-center whitespace-nowrap">
                                <span className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-block border ${statusColor}`}>
                                  {row.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-300 text-xs">
                                {row.keterangan ? (
                                  <span className="italic font-medium">{row.keterangan}</span>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-xs whitespace-nowrap">
                                {row.penginput === 'Sistem Otomatis' ? (
                                  <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded-md font-medium text-[11px] border border-slate-200 dark:border-slate-700">
                                    🤖 {row.penginput}
                                  </span>
                                ) : (
                                  <span className="bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 px-2 py-0.5 rounded-md font-medium text-[11px] border border-purple-200 dark:border-purple-800">
                                    👤 {row.penginput || 'Pengajar'}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            {/* Footer Modal */}
            <div className="p-3.5 sm:p-5 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Total data: <strong>{studentDetailModal.data.length}</strong> sesi kehadiran
              </div>
              <button
                type="button"
                onClick={() => setStudentDetailModal(null)}
                className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm shadow-md shadow-purple-500/20 transition-all cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Preview PDF (untuk Rincian maupun Halaman Utama) */}
      {pdfPreviewModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out] print:hidden"
          onClick={() => setPdfPreviewModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-800 w-full max-w-4xl h-[92vh] sm:h-[85vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row justify-between items-start sm:items-center bg-slate-50 dark:bg-slate-900/50 gap-3">
              <div className="flex items-center justify-between w-full sm:w-auto">
                <h3 className="font-bold text-base sm:text-lg text-slate-800 dark:text-white flex items-center gap-2">
                  <FileText size={20} className="text-purple-600" />
                  {pdfPreviewModal.title}
                </h3>
                <button
                  onClick={() => setPdfPreviewModal(null)}
                  className="sm:hidden bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-200 p-2 rounded-xl transition-colors"
                  aria-label="Tutup Preview"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={pdfPreviewModal.onDownload}
                  className="w-full sm:w-auto justify-center bg-purple-600 hover:bg-purple-700 text-white font-bold py-2 px-4 rounded-xl text-sm transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
                >
                  <Download size={16} /> Download
                </button>
                <button
                  onClick={() => setPdfPreviewModal(null)}
                  className="hidden sm:flex bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 p-2 rounded-xl transition-colors cursor-pointer"
                  aria-label="Tutup Preview"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="hidden md:block flex-1 bg-slate-200 dark:bg-black/50 p-4 h-full">
              <iframe
                src={pdfPreviewModal.url}
                className="w-full h-full rounded-xl shadow-inner bg-white"
                title={pdfPreviewModal.title}
                style={{ minHeight: '60vh' }}
              />
            </div>
            <div className="flex md:hidden flex-1 flex-col items-center justify-center gap-5 p-8 bg-slate-50 dark:bg-slate-900/50">
              <div className="w-20 h-20 bg-purple-100 dark:bg-purple-900/40 rounded-full flex items-center justify-center">
                <FileText size={40} className="text-purple-500" />
              </div>
              <div className="text-center">
                <p className="font-bold text-slate-700 dark:text-slate-200 mb-1">Preview PDF tidak tersedia di HP</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Browser HP tidak mendukung tampilan PDF dalam aplikasi. Gunakan tombol di bawah untuk membuka atau mengunduh file PDF.</p>
              </div>
              <div className="flex flex-col gap-3 w-full max-w-xs">
                <a
                  href={pdfPreviewModal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 w-full py-3 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-2xl shadow-md transition-colors"
                >
                  <FileText size={18} /> Buka di Tab Baru
                </a>
                <a
                  href={pdfPreviewModal.url}
                  download
                  className="flex items-center justify-center gap-2 w-full py-3 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-bold rounded-2xl transition-colors"
                >
                  <Download size={18} /> Unduh PDF
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Foto Layar Penuh (Zoom Photo) */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-[fadeIn_0.2s_ease-out] print:hidden cursor-pointer"
          onClick={() => setZoomPhoto(null)}
        >
          <div className="relative max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => setZoomPhoto(null)}
              className="absolute -top-3 -right-3 z-10 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-full p-2 shadow-xl hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
              title="Tutup"
            >
              <X size={18} />
            </button>
            <img
              src={zoomPhoto.url}
              alt={zoomPhoto.nama || 'Foto'}
              className="w-full rounded-2xl shadow-2xl object-cover max-h-[85vh] bg-black"
            />
            {zoomPhoto.nama && (
              <p className="text-center text-xs text-white/90 font-bold mt-2.5">
                {zoomPhoto.nama}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function RekapPreviewPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <RefreshCw size={32} className="text-purple-600 animate-spin" />
      </div>
    }>
      <RekapPreviewContent />
    </Suspense>
  );
}
