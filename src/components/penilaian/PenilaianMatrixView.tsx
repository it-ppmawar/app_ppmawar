'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Search, X, Save, RefreshCw, Download, FileText, Upload, Lock,
  Sparkles, CheckCircle, AlertCircle, Edit3, Trash2, User,
  FileSpreadsheet, Filter, AlertTriangle, Grid3X3
} from 'lucide-react';
import PdfPreviewModal from '@/components/penilaian/PdfPreviewModal';
import {
  calcNilaiAkhir,
  calcPredikat,
  calcPredikatFromInput,
  isEmptyScoreVal,
} from '@/lib/penilaian/calcNilai';
import {
  MatrixCellData,
  MatrixImportPreview,
  MatrixMapelCol,
  MatrixMuridRow,
  MatrixScoreMode,
  computeMuridMatrixSummary,
  downloadMatrixTemplateExcel,
  exportMatrixPenilaianExcel,
  exportMatrixPenilaianPDF,
  parseMatrixImportExcel,
} from '@/lib/penilaian/matrixExcelPdf';

interface MatrixKelasItem {
  kelas_id: string;
  nama_kelas: string;
  gender: 'PUTRA' | 'PUTRI' | 'UMUM';
  jenjang: 'ULA' | 'WUSTHO' | 'MAK' | 'LAINNYA';
  total_santri: number;
  total_mapel: number;
  filled_cells: number;
  total_target_cells: number;
  persentase: number;
  is_wali_kelas: boolean;
  can_edit_all: boolean;
}

interface PenilaianMatrixViewProps {
  semester: string;
  tahunAjaran: string;
  initialKelasId?: string;
  quickToken?: string;
  onAfterSave?: () => void;
  getFotoUrl?: (fotoName: string | null, nis?: string) => string;
}

const EMPTY_CELL: MatrixCellData = { harian: '', lisan: '', uas: '', akhir: '', predikat: '', catatan: '' };

const AVATAR_COLORS = [
  '#2563eb', '#16a34a', '#9333ea', '#dc2626', '#ea580c',
  '#0891b2', '#65a30d', '#7c3aed', '#db2777', '#059669',
];

function getInitials(nama: string): string {
  if (!nama) return '?';
  const parts = nama.trim().split(/\s+/);
  return parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : nama.substring(0, 2).toUpperCase();
}

function getAvatarColor(nama: string): string {
  if (!nama) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < nama.length; i++) hash = nama.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function cellKey(muridId: number, mapelKey: string): string {
  return `${muridId}::${mapelKey}`;
}

export default function PenilaianMatrixView({
  semester,
  tahunAjaran,
  initialKelasId,
  quickToken,
  onAfterSave,
  getFotoUrl,
}: PenilaianMatrixViewProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Data dari API matrix
  const [kelasList, setKelasList] = useState<MatrixKelasItem[]>([]);
  const [selectedKelasId, setSelectedKelasId] = useState<string>(initialKelasId && initialKelasId !== 'SEMUA' ? initialKelasId : '');
  const [selectedKelasInfo, setSelectedKelasInfo] = useState<MatrixKelasItem | null>(null);
  const [mapels, setMapels] = useState<MatrixMapelCol[]>([]);
  const [murids, setMurids] = useState<MatrixMuridRow[]>([]);
  const [cells, setCells] = useState<Record<number, Record<string, MatrixCellData>>>({});
  const [dirtyMap, setDirtyMap] = useState<Record<string, { murid_id: number; mapel_key: string; mata_pelajaran: string; kitab?: string }>>({});
  const [kkm, setKkm] = useState<number>(70);
  const [permissions, setPermissions] = useState<{
    role: string;
    wilayah: string | null;
    can_edit_any: boolean;
    can_edit_all: boolean;
    is_wali_kelas: boolean;
  }>({ role: 'guru', wilayah: null, can_edit_any: false, can_edit_all: false, is_wali_kelas: false });

  // Klasifikasi ala Tabel Jadwal
  const [genderTab, setGenderTab] = useState<'PUTRA' | 'PUTRI' | 'UMUM'>('PUTRA');
  const [jenjangTab, setJenjangTab] = useState<'ALL' | 'ULA' | 'WUSTHO' | 'MAK' | 'LAINNYA'>('ALL');

  // Mode input & filter grid
  const [scoreMode, setScoreMode] = useState<MatrixScoreMode>('akhir');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [selectedMapelKeys, setSelectedMapelKeys] = useState<string[]>([]);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; nama: string } | null>(null);
  const matrixCardRef = useRef<HTMLDivElement>(null);

  // Modal Detail Sel (edit lengkap Harian, UAS, Akhir, Predikat, Catatan + Hapus)
  const [detailTarget, setDetailTarget] = useState<{
    murid: MatrixMuridRow;
    mapel: MatrixMapelCol;
    draft: MatrixCellData;
  } | null>(null);

  // Modal Preview PDF
  const [pdfPreview, setPdfPreview] = useState<{ url: string; title: string } | null>(null);

  // Modal Impor Excel
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<MatrixImportPreview | null>(null);
  const [importParsing, setImportParsing] = useState(false);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const dirtyCount = Object.keys(dirtyMap).length;

  // Fetch data matriks
  const fetchMatrix = useCallback(async (targetKelasId?: string) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({
        semester,
        tahun_ajaran: tahunAjaran,
      });
      const kId = targetKelasId ?? selectedKelasId;
      if (kId && kId !== 'SEMUA' && kId !== 'all') {
        qs.set('kelas_id', kId);
      }
      if (quickToken) qs.set('token', quickToken);

      const headers: Record<string, string> = {};
      if (quickToken) headers['x-token'] = quickToken;

      const res = await fetch(`/api/penilaian/matrix?${qs.toString()}`, { headers });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error || 'Gagal memuat data matriks kelas.');
        return;
      }

      const list: MatrixKelasItem[] = json.kelas_list || [];
      setKelasList(list);
      const sel: MatrixKelasItem | null = json.selected_kelas || null;
      setSelectedKelasInfo(sel);
      if (sel) {
        setSelectedKelasId(sel.kelas_id);
        setGenderTab(sel.gender);
        setJenjangTab(prev => (prev === 'ALL' ? 'ALL' : sel.jenjang));
      }
      setMapels(json.mapels || []);
      setSelectedMapelKeys(prev => {
        const nextSet = new Set<string>((json.mapels || []).map((mp: MatrixMapelCol) => mp.key));
        return prev.filter(k => nextSet.has(k));
      });
      setMurids(json.murids || []);
      setCells(json.cells || {});
      setDirtyMap({});
      setKkm(Number(json.pengaturan_nilai?.batas_nilai_tuntas ?? 70));
      if (json.permissions) setPermissions(json.permissions);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kendala koneksi saat memuat matriks.');
    } finally {
      setLoading(false);
    }
  }, [semester, tahunAjaran, selectedKelasId, quickToken]);

  useEffect(() => {
    fetchMatrix(initialKelasId && initialKelasId !== 'SEMUA' ? initialKelasId : selectedKelasId || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semester, tahunAjaran, quickToken]);

  // Peringatan keluar halaman jika ada perubahan belum disimpan
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyCount > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirtyCount]);

  // Opsi tab gender & jenjang dinamis mengikuti kelas yang tersedia dalam RBAC
  const availableGenders = useMemo(() => {
    const set = new Set<MatrixKelasItem['gender']>();
    kelasList.forEach(k => set.add(k.gender));
    return (['PUTRA', 'PUTRI', 'UMUM'] as const).filter(g => set.has(g));
  }, [kelasList]);

  const genderFilteredKelas = useMemo(() => {
    if (availableGenders.length <= 1) return kelasList;
    return kelasList.filter(k => k.gender === genderTab);
  }, [kelasList, availableGenders, genderTab]);

  const availableJenjang = useMemo(() => {
    const set = new Set<MatrixKelasItem['jenjang']>();
    genderFilteredKelas.forEach(k => set.add(k.jenjang));
    return (['ULA', 'WUSTHO', 'MAK', 'LAINNYA'] as const).filter(j => set.has(j));
  }, [genderFilteredKelas]);

  const displayedKelas = useMemo(() => {
    const list = jenjangTab === 'ALL'
      ? genderFilteredKelas
      : genderFilteredKelas.filter(k => k.jenjang === jenjangTab);
    return [...list].sort((a, b) =>
      a.nama_kelas.localeCompare(b.nama_kelas, 'id', { numeric: true, sensitivity: 'base' })
    );
  }, [genderFilteredKelas, jenjangTab]);

  const handleSelectKelas = (nextId: string) => {
    if (nextId === selectedKelasId) return;
    if (dirtyCount > 0) {
      const ok = window.confirm(`Ada ${dirtyCount} sel nilai yang belum disimpan. Pindah kelas dan batalkan perubahan?`);
      if (!ok) return;
    }
    setSelectedKelasId(nextId);
    fetchMatrix(nextId);
  };

  const handleSelectGender = (g: 'PUTRA' | 'PUTRI' | 'UMUM') => {
    setGenderTab(g);
    setJenjangTab('ALL');
    const first = kelasList.find(k => k.gender === g);
    if (first && first.kelas_id !== selectedKelasId) {
      handleSelectKelas(first.kelas_id);
    }
  };

  // Update satu sel dari input langsung di grid
  const handleCellInput = (
    murid: MatrixMuridRow,
    mapel: MatrixMapelCol,
    mode: MatrixScoreMode,
    rawVal: string
  ) => {
    if (!mapel.can_edit) return;
    const cleaned = rawVal.trim();
    setCells(prev => {
      const rowPrev = prev[murid.murid_id] || {};
      const existing = rowPrev[mapel.key] || EMPTY_CELL;
      const updated: MatrixCellData = { ...existing, [mode]: cleaned };

      if (mode === 'harian' || mode === 'lisan' || mode === 'uas') {
        const auto = calcNilaiAkhir({ harian: updated.harian, lisan: updated.lisan, uas: updated.uas });
        if (auto !== null) {
          updated.akhir = String(auto);
          updated.predikat = auto === 0 ? 'E' : calcPredikat(auto);
        } else {
          updated.akhir = '';
          updated.predikat = '';
        }
      } else if (mode === 'akhir') {
        if (cleaned !== '') {
          const n = parseFloat(cleaned);
          updated.predikat = Number.isFinite(n) ? (n === 0 ? 'E' : calcPredikat(n)) : '';
        } else {
          updated.predikat = '';
        }
      }

      return {
        ...prev,
        [murid.murid_id]: {
          ...rowPrev,
          [mapel.key]: updated,
        },
      };
    });

    const key = cellKey(murid.murid_id, mapel.key);
    setDirtyMap(prev => ({
      ...prev,
      [key]: {
        murid_id: murid.murid_id,
        mapel_key: mapel.key,
        mata_pelajaran: mapel.mata_pelajaran,
        kitab: mapel.kitab,
      },
    }));
  };

  // Navigasi keyboard ala spreadsheet (Enter / Panah)
  const handleGridKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    let targetRow = rowIdx;
    let targetCol = colIdx;
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      targetRow = rowIdx + 1;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      targetRow = rowIdx - 1;
    } else if (e.key === 'ArrowRight' && (e.currentTarget.selectionStart === e.currentTarget.value.length)) {
      targetCol = colIdx + 1;
    } else if (e.key === 'ArrowLeft' && e.currentTarget.selectionStart === 0) {
      targetCol = colIdx - 1;
    } else {
      return;
    }
    const nextEl = document.querySelector<HTMLInputElement>(
      `input[data-matrix-pos="${targetRow}-${targetCol}"]`
    );
    if (nextEl) {
      nextEl.focus();
      nextEl.select();
    }
  };

  // Simpan semua perubahan batch
  const handleSaveBatch = async () => {
    if (!selectedKelasInfo || dirtyCount === 0) return;
    setSaving(true);
    setErrorMsg('');
    setToastMsg('');
    try {
      const updates = Object.values(dirtyMap).map(entry => {
        const c = cells[entry.murid_id]?.[entry.mapel_key] || EMPTY_CELL;
        return {
          murid_id: entry.murid_id,
          mata_pelajaran: entry.mata_pelajaran,
          kitab: entry.kitab || null,
          harian: c.harian !== '' ? c.harian : null,
          lisan: c.lisan !== '' ? c.lisan : null,
          uas: c.uas !== '' ? c.uas : null,
          akhir: c.akhir !== '' ? c.akhir : null,
          predikat: c.predikat || null,
          catatan: c.catatan || '',
        };
      });

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (quickToken) headers['x-token'] = quickToken;

      const res = await fetch('/api/penilaian/matrix', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          kelas_id: selectedKelasInfo.kelas_id,
          semester,
          tahun_ajaran: tahunAjaran,
          updates,
          ...(quickToken ? { token: quickToken } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error || 'Gagal menyimpan perubahan matriks.');
        return;
      }

      setToastMsg(json.message || 'Perubahan nilai berhasil disimpan.');
      setTimeout(() => setToastMsg(''), 4500);
      await fetchMatrix(selectedKelasInfo.kelas_id);
      onAfterSave?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal terhubung ke server saat menyimpan.');
    } finally {
      setSaving(false);
    }
  };

  // Terapkan perubahan dari Modal Detail Sel lalu langsung simpan ke DB
  const handleSaveDetailCell = async (resetToEmpty = false) => {
    if (!detailTarget || !selectedKelasInfo) return;
    const { murid, mapel, draft } = detailTarget;
    if (!mapel.can_edit) return;

    const payloadCell: MatrixCellData = resetToEmpty
      ? EMPTY_CELL
      : {
          ...draft,
          akhir: draft.akhir !== ''
            ? draft.akhir
            : (() => {
                const auto = calcNilaiAkhir({ harian: draft.harian, lisan: draft.lisan, uas: draft.uas });
                return auto !== null ? String(auto) : '';
              })(),
          predikat: draft.predikat || calcPredikatFromInput(draft.akhir, ''),
        };

    setSaving(true);
    setErrorMsg('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (quickToken) headers['x-token'] = quickToken;

      const res = await fetch('/api/penilaian/matrix', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          kelas_id: selectedKelasInfo.kelas_id,
          semester,
          tahun_ajaran: tahunAjaran,
          updates: [
            {
              murid_id: murid.murid_id,
              mata_pelajaran: mapel.mata_pelajaran,
              kitab: mapel.kitab || null,
              harian: payloadCell.harian !== '' ? payloadCell.harian : null,
              lisan: payloadCell.lisan !== '' ? payloadCell.lisan : null,
              uas: payloadCell.uas !== '' ? payloadCell.uas : null,
              akhir: payloadCell.akhir !== '' ? payloadCell.akhir : null,
              predikat: payloadCell.predikat || null,
              catatan: payloadCell.catatan || '',
            },
          ],
          ...(quickToken ? { token: quickToken } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error || 'Gagal menyimpan detail nilai.');
        return;
      }

      setCells(prev => ({
        ...prev,
        [murid.murid_id]: {
          ...(prev[murid.murid_id] || {}),
          [mapel.key]: payloadCell,
        },
      }));
      setDirtyMap(prev => {
        const next = { ...prev };
        delete next[cellKey(murid.murid_id, mapel.key)];
        return next;
      });
      setDetailTarget(null);
      setToastMsg(resetToEmpty
        ? `Nilai ${mapel.mata_pelajaran} untuk ${murid.nama} berhasil dihapus.`
        : `Nilai ${mapel.mata_pelajaran} untuk ${murid.nama} berhasil disimpan.`
      );
      setTimeout(() => setToastMsg(''), 4000);
      await fetchMatrix(selectedKelasInfo.kelas_id);
      onAfterSave?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menyimpan detail sel.');
    } finally {
      setSaving(false);
    }
  };

  // Filter & sorotan pencarian
  const qLower = searchQuery.trim().toLowerCase();
  const visibleMurids = useMemo(() => {
    return murids.filter(m => {
      if (onlyIncomplete) {
        const sum = computeMuridMatrixSummary(m.murid_id, mapels, cells);
        if (sum.totalMapel > 0 && sum.filledCount >= sum.totalMapel) return false;
      }
      if (!qLower) return true;
      const matchesMurid =
        m.nama.toLowerCase().includes(qLower) ||
        (m.nis || '').toLowerCase().includes(qLower);
      const matchesMapelOrGuru = mapels.some(
        mp =>
          mp.mata_pelajaran.toLowerCase().includes(qLower) ||
          (mp.guru_nama || '').toLowerCase().includes(qLower) ||
          (mp.guru_code || '').toLowerCase().includes(qLower)
      );
      return matchesMurid || matchesMapelOrGuru;
    });
  }, [murids, mapels, cells, qLower, onlyIncomplete]);

  const highlightedMapelKeys = useMemo(() => {
    const set = new Set<string>();
    if (!qLower) return set;
    mapels.forEach(mp => {
      if (
        mp.mata_pelajaran.toLowerCase().includes(qLower) ||
        (mp.guru_nama || '').toLowerCase().includes(qLower) ||
        (mp.guru_code || '').toLowerCase() === qLower
      ) {
        set.add(mp.key);
      }
    });
    return set;
  }, [mapels, qLower]);

  // Handler Export / Templat / Impor
  const handleExportPdf = (previewOnly: boolean) => {
    if (!selectedKelasInfo) return;
    const res = exportMatrixPenilaianPDF({
      kelasNama: selectedKelasInfo.nama_kelas,
      semester,
      tahunAjaran,
      mapels,
      murids: visibleMurids,
      cells,
      mode: scoreMode,
      previewOnly,
    });
    if (res) setPdfPreview(res);
  };

  const handleExportExcel = () => {
    if (!selectedKelasInfo) return;
    exportMatrixPenilaianExcel({
      kelasNama: selectedKelasInfo.nama_kelas,
      semester,
      tahunAjaran,
      mapels,
      murids: visibleMurids,
      cells,
    });
  };

  const handleDownloadTemplate = () => {
    if (!selectedKelasInfo) return;
    downloadMatrixTemplateExcel({
      kelasNama: selectedKelasInfo.nama_kelas,
      semester,
      tahunAjaran,
      mapels,
      murids,
      cells,
    });
  };

  const handlePickImportFile = async (file: File | null) => {
    setImportFile(file);
    setImportPreview(null);
    setImportError('');
    if (!file) return;
    setImportParsing(true);
    try {
      const preview = await parseMatrixImportExcel({
        file,
        mapels,
        murids,
        existingCells: cells,
      });
      setImportPreview(preview);
    } catch (err: any) {
      setImportError(err?.message || 'Gagal membaca berkas Excel. Pastikan format .xlsx valid.');
    } finally {
      setImportParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!selectedKelasInfo || !importPreview || importPreview.changes.length === 0) return;
    setSaving(true);
    setImportError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (quickToken) headers['x-token'] = quickToken;

      const res = await fetch('/api/penilaian/matrix', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          kelas_id: selectedKelasInfo.kelas_id,
          semester,
          tahun_ajaran: tahunAjaran,
          updates: importPreview.changes.map(c => ({
            murid_id: c.murid_id,
            mata_pelajaran: c.mata_pelajaran,
            harian: c.harian !== '' ? c.harian : null,
            lisan: c.lisan !== '' ? c.lisan : null,
            uas: c.uas !== '' ? c.uas : null,
            akhir: c.akhir !== '' ? c.akhir : null,
            predikat: c.predikat || null,
            catatan: c.catatan || '',
          })),
          ...(quickToken ? { token: quickToken } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setImportError(json.error || 'Gagal mengimpor data nilai.');
        return;
      }

      setImportOpen(false);
      setImportFile(null);
      setImportPreview(null);
      setToastMsg(`Impor selesai! ${json.message || `${importPreview.changes.length} sel diperbarui.`}`);
      setTimeout(() => setToastMsg(''), 5000);
      await fetchMatrix(selectedKelasInfo.kelas_id);
      onAfterSave?.();
    } catch (err: any) {
      setImportError(err?.message || 'Gagal terhubung ke server saat mengimpor.');
    } finally {
      setSaving(false);
    }
  };

  // Rata-rata kolom footer
  const columnStats = useMemo(() => {
    const out: Record<string, { filled: number; avg: string }> = {};
    mapels.forEach(col => {
      let sum = 0;
      let count = 0;
      let filled = 0;
      visibleMurids.forEach(m => {
        const c = cells[m.murid_id]?.[col.key];
        if (!c) return;
        const raw = scoreMode === 'harian' ? c.harian : scoreMode === 'lisan' ? c.lisan : scoreMode === 'uas' ? c.uas : c.akhir;
        if (!isEmptyScoreVal(c.harian) || !isEmptyScoreVal(c.lisan) || !isEmptyScoreVal(c.uas) || !isEmptyScoreVal(c.akhir)) {
          filled++;
        }
        if (!isEmptyScoreVal(raw)) {
          const n = Number(raw);
          if (Number.isFinite(n)) {
            sum += n;
            count++;
          }
        }
      });
      out[col.key] = {
        filled,
        avg: count > 0 ? (Math.round((sum / count) * 10) / 10).toString() : '-',
      };
    });
    return out;
  }, [mapels, visibleMurids, cells, scoreMode]);

  const classAverageFinal = useMemo(() => {
    let sum = 0;
    let count = 0;
    visibleMurids.forEach(m => {
      const s = computeMuridMatrixSummary(m.murid_id, mapels, cells);
      if (s.average !== null) {
        sum += s.average;
        count++;
      }
    });
    return count > 0 ? (Math.round((sum / count) * 10) / 10).toString() : '-';
  }, [visibleMurids, mapels, cells]);

  const toggleMapelFilter = (key: string) => {
    setSelectedMapelKeys(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
    if (matrixCardRef.current) {
      matrixCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const displayedMapels = useMemo(() => {
    if (selectedMapelKeys.length === 0) return mapels;
    const set = new Set(selectedMapelKeys);
    return mapels.filter(mp => set.has(mp.key));
  }, [mapels, selectedMapelKeys]);

  const modeLabelText =
    scoreMode === 'harian'
      ? 'Harian'
      : scoreMode === 'lisan'
        ? 'Lisan'
        : scoreMode === 'uas'
          ? 'UAS'
          : 'Nilai Akhir';

  return (
    <div className="space-y-4">
      {/* 1. Navigasi Kelas Bertingkat (ala Tabel Jadwal foto 2) */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-4 sm:p-5 border border-gray-100 dark:border-gray-700 shadow-sm space-y-3">
        <div className="flex flex-col items-center text-center sm:flex-row sm:text-left sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs font-extrabold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            <Grid3X3 size={15} className="text-amber-600 dark:text-amber-400" />
            <span>Klasifikasi Kelas Madin</span>
            {permissions.role === 'staff' && permissions.wilayah && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800/60 capitalize">
                Wilayah {permissions.wilayah}
              </span>
            )}
            {permissions.role === 'guru' && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-300/70 dark:border-blue-800/60">
                {permissions.is_wali_kelas ? 'Wali Kelas (Edit Penuh)' : 'Mapel Lain Read-Only'}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => fetchMatrix(selectedKelasId)}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-xs font-bold text-gray-700 dark:text-gray-200 transition-all cursor-pointer self-center sm:self-auto"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Muat Ulang</span>
          </button>
        </div>

        {/* Baris 1: PUTRA / PUTRI */}
        {availableGenders.length > 1 && (
          <div className="flex w-full bg-gray-100 dark:bg-gray-900 p-1 rounded-xl border border-gray-200/60 dark:border-gray-700">
            {availableGenders.map(g => (
              <button
                key={g}
                type="button"
                onClick={() => handleSelectGender(g)}
                className={`flex-1 py-2 text-xs font-extrabold rounded-lg transition-all cursor-pointer ${
                  genderTab === g
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        )}

        {/* Baris 2: Jenjang (Semua Jenjang 1 baris tersendiri di atas ULA / WUSTHO / MAK / LAINNYA) */}
        {availableJenjang.length > 1 && (
          <div className="bg-gray-50 dark:bg-gray-900/50 p-1.5 rounded-xl border border-gray-200/50 dark:border-gray-700 space-y-1.5">
            <button
              type="button"
              onClick={() => setJenjangTab('ALL')}
              className={`w-full py-2 px-3 text-xs font-extrabold rounded-lg transition-all cursor-pointer text-center ${
                jenjangTab === 'ALL'
                  ? 'bg-white dark:bg-gray-800 text-amber-700 dark:text-amber-400 shadow-xs border border-amber-200/70 dark:border-amber-700/60'
                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 bg-gray-100/60 dark:bg-gray-800/40'
              }`}
            >
              Semua Jenjang
            </button>
            <div className="grid grid-cols-2 sm:flex gap-1.5">
              {availableJenjang.map(j => (
                <button
                  key={j}
                  type="button"
                  onClick={() => setJenjangTab(j)}
                  className={`flex-1 py-1.5 px-2.5 text-[11px] font-bold rounded-lg transition-all cursor-pointer text-center ${
                    jenjangTab === j
                      ? 'bg-white dark:bg-gray-800 text-amber-700 dark:text-amber-400 shadow-xs border border-amber-200/70 dark:border-amber-700/60'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  {j}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Baris 3: Pil pilih Kelas Spesifik beserta badge progres (rata tengah di HP) */}
        {displayedKelas.length > 0 && (
          <div className="flex flex-wrap justify-center sm:justify-start gap-2">
            {displayedKelas.map(k => {
              const active = k.kelas_id === selectedKelasId;
              const pctColor =
                k.persentase >= 100
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                  : k.persentase > 0
                    ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                    : 'bg-gray-200/70 text-gray-600 dark:bg-gray-700 dark:text-gray-300';
              return (
                <button
                  key={k.kelas_id}
                  type="button"
                  onClick={() => handleSelectKelas(k.kelas_id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    active
                      ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                      : 'bg-gray-50 dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-amber-400'
                  }`}
                >
                  <span>{k.nama_kelas}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                      active ? 'bg-white/25 text-white' : pctColor
                    }`}
                    title={`${k.filled_cells} dari ${k.total_target_cells} sel terisi (${k.total_santri} santri × ${k.total_mapel} mapel)`}
                  >
                    {k.persentase}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Notifikasi Sukses / Error */}
      {toastMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 px-4 py-3 rounded-2xl border border-emerald-200 dark:border-emerald-800 flex items-center gap-2 text-xs sm:text-sm font-bold shadow-xs">
          <CheckCircle size={17} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 px-4 py-3 rounded-2xl border border-rose-200 dark:border-rose-800 flex items-center justify-between gap-2 text-xs sm:text-sm font-bold shadow-xs">
          <div className="flex items-center gap-2">
            <AlertCircle size={17} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg('')} className="p-1 opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {/* 2. Panel Grid Matriks Kelas */}
      <div ref={matrixCardRef} className="bg-white dark:bg-gray-800 rounded-3xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden scroll-mt-20">
        {/* Header & Tombol Aksi */}
        <div className="p-4 sm:p-5 border-b border-gray-100 dark:border-gray-700 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1 text-center xl:text-left">
            <h3 className="font-extrabold text-gray-800 dark:text-gray-100 text-base sm:text-lg flex flex-col sm:flex-row items-center justify-center xl:justify-start flex-wrap gap-1.5 sm:gap-2">
              <span>Matriks Nilai | {selectedKelasInfo?.nama_kelas || 'Pilih Kelas'}</span>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-800/60">
                Harian · Lisan · UAS
              </span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {murids.length} santri · {selectedMapelKeys.length > 0 ? `${displayedMapels.length} dari ${mapels.length}` : mapels.length} mata pelajaran · KKM: {kkm}. Ketik langsung seperti Excel (Enter/panah untuk pindah sel), atau klik dua kali / ikon pensil pada sel untuk detail &amp; catatan.
            </p>
            {selectedMapelKeys.length > 0 && (
              <div className="pt-1 flex items-center justify-center xl:justify-start gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-green-100 dark:bg-green-950/60 text-green-800 dark:text-green-300 border border-green-300 dark:border-green-800 text-[10.5px] font-bold">
                  Filter Mapel: {displayedMapels.map(mp => mp.mata_pelajaran).join(', ')}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMapelKeys([])}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 text-[10.5px] font-bold cursor-pointer"
                >
                  <X size={11} /> Tampilkan Semua
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 shrink-0">
            <div className="grid grid-cols-3 sm:flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleExportPdf(true)}
                disabled={loading || visibleMurids.length === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-700/70 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <FileText size={14} /> <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportPdf(false)}
                disabled={loading || visibleMurids.length === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-xs"
              >
                <Download size={14} /> <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={loading || visibleMurids.length === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-green-600 hover:bg-green-700 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-xs"
              >
                <FileSpreadsheet size={14} /> <span>Excel</span>
              </button>
            </div>

            {permissions.can_edit_any && (
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  disabled={loading || murids.length === 0 || mapels.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/40 dark:hover:bg-teal-900/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-700/70 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  title="Unduh Templat Excel untuk kelas ini"
                >
                  <Download size={14} /> <span>Templat</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportOpen(true);
                    setImportError('');
                    setImportFile(null);
                    setImportPreview(null);
                  }}
                  disabled={loading || murids.length === 0 || mapels.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-xs"
                  title="Impor nilai dari berkas Excel (.xlsx)"
                >
                  <Upload size={14} /> <span>Impor</span>
                </button>
              </div>
            )}

            {permissions.can_edit_any && (
              <button
                type="button"
                onClick={handleSaveBatch}
                disabled={saving || dirtyCount === 0}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap shadow-md ${
                  dirtyCount > 0
                    ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/30 animate-pulse'
                    : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400 cursor-not-allowed shadow-none'
                }`}
              >
                {saving ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
                <span>{saving ? 'Menyimpan...' : dirtyCount > 0 ? `Simpan (${dirtyCount} sel)` : 'Tersimpan'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Switcher Komponen & Toolbar Sorot/Filter */}
        <div className="p-3 sm:p-4 bg-gray-50/70 dark:bg-gray-900/40 border-b border-gray-100 dark:border-gray-700 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Mode Komponen */}
          <div className="flex items-center gap-1 bg-white dark:bg-gray-800 p-1 rounded-xl border border-gray-200 dark:border-gray-700 w-full lg:w-auto">
            {([
              { id: 'akhir', label: 'Nilai Akhir' },
              { id: 'harian', label: 'Harian' },
              { id: 'lisan', label: 'Lisan' },
              { id: 'uas', label: 'UAS' },
            ] as const).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScoreMode(tab.id)}
                className={`flex-1 lg:flex-none px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                  scoreMode === tab.id
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search highlight & filter belum lengkap */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 lg:max-w-xl">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Cari santri, NIS, mapel, atau kode/nama guru..."
                className="w-full pl-8 pr-8 py-1.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-xs font-medium text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-rose-500"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOnlyIncomplete(v => !v)}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer whitespace-nowrap ${
                onlyIncomplete
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-amber-400'
              }`}
            >
              <Filter size={13} />
              <span>Belum Lengkap</span>
            </button>
          </div>
        </div>

        {/* Legenda Warna Mini */}
        <div className="px-4 py-2 bg-gray-50/40 dark:bg-gray-900/20 border-b border-gray-100 dark:border-gray-700/70 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-gray-500 dark:text-gray-400">
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-400/70 inline-block" /> Tuntas (≥ {kkm})</span>
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-400/80 inline-block" /> Di bawah KKM (&lt; {kkm})</span>
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-blue-400 inline-block" /> Diubah (belum disimpan)</span>
          <span className="inline-flex items-center gap-1"><Lock size={11} /> Read-only (mapel guru lain)</span>
          <span className="inline-flex items-center gap-1"><Sparkles size={11} className="text-amber-500" /> Menampilkan: <strong className="text-gray-700 dark:text-gray-200">{modeLabelText}</strong></span>
        </div>

        {/* Body Grid */}
        {loading ? (
          <div className="p-12 text-center space-y-2">
            <RefreshCw size={24} className="animate-spin mx-auto text-amber-600" />
            <p className="text-xs font-bold text-gray-500 dark:text-gray-400">Menyusun matriks kelas...</p>
          </div>
        ) : kelasList.length === 0 ? (
          <div className="p-12 text-center text-gray-500 dark:text-gray-400">
            <AlertCircle size={28} className="mx-auto mb-2 text-gray-400" />
            <p className="text-sm font-bold">Belum ada kelas Madin dalam wewenang Anda.</p>
          </div>
        ) : visibleMurids.length === 0 ? (
          <div className="p-12 text-center text-gray-500 dark:text-gray-400">
            <AlertCircle size={28} className="mx-auto mb-2 text-amber-500" />
            <p className="text-sm font-bold">
              {onlyIncomplete ? 'Semua santri sudah lengkap pada seluruh mapel kelas ini!' : 'Tidak ada santri yang sesuai filter.'}
            </p>
            {(onlyIncomplete || searchQuery) && (
              <button
                type="button"
                onClick={() => { setOnlyIncomplete(false); setSearchQuery(''); }}
                className="mt-2 text-xs font-bold text-amber-600 hover:underline cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : mapels.length === 0 ? (
          <div className="p-12 text-center text-gray-500 dark:text-gray-400">
            <AlertCircle size={28} className="mx-auto mb-2 text-amber-500" />
            <p className="text-sm font-bold">Belum ada mata pelajaran pada jadwal kelas ini.</p>
          </div>
        ) : (
          <>
          {/* Tampilan HP (< md): 2 scroll horizontal independen (Nama Santri terpisah dari Mapel/Nilai) */}
          <div className="md:hidden max-h-[70vh] overflow-y-auto overscroll-x-contain">
            <div className="flex items-stretch w-full">
              {/* Panel Kiri: No + Foto + Nama Santri + NIS (scroll horizontal sendiri) */}
              <div className="w-[168px] shrink-0 overflow-x-auto border-r-2 border-amber-200 dark:border-amber-800/70 bg-white dark:bg-gray-800">
                <table className="w-max min-w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-20 bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-b-2 border-gray-200 dark:border-gray-700">
                    <tr className="h-[68px]">
                      <th className="py-2 px-2.5 text-left font-extrabold whitespace-nowrap">
                        NO · NAMA SANTRI
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {visibleMurids.map((m, rIdx) => {
                      const fotoSrc = getFotoUrl ? getFotoUrl(m.foto || null, m.nis) : '';
                      const isRowMatch = qLower && (m.nama.toLowerCase().includes(qLower) || (m.nis || '').toLowerCase().includes(qLower));
                      return (
                        <tr
                          key={m.murid_id}
                          className={`h-[60px] ${isRowMatch ? 'bg-amber-50/70 dark:bg-amber-950/30' : 'bg-white dark:bg-gray-800'}`}
                        >
                          <td className="py-1.5 px-2.5 align-middle">
                            <div className="flex items-center gap-2 whitespace-nowrap">
                              <span className="text-[11px] font-bold text-gray-400 w-5 text-right shrink-0">{rIdx + 1}.</span>
                              <button
                                type="button"
                                onClick={() => fotoSrc && setZoomPhoto({ url: fotoSrc, nama: m.nama })}
                                className={`w-7 h-7 rounded-full overflow-hidden shrink-0 border border-gray-200 dark:border-gray-700 relative flex items-center justify-center text-white text-[10px] font-bold ${
                                  fotoSrc ? 'cursor-pointer active:scale-95' : ''
                                }`}
                                style={{ backgroundColor: getAvatarColor(m.nama) }}
                                title={fotoSrc ? 'Ketuk untuk memperbesar foto' : m.nama}
                              >
                                <span>{getInitials(m.nama)}</span>
                                {fotoSrc && (
                                  <img
                                    src={fotoSrc}
                                    alt={m.nama}
                                    className="absolute inset-0 w-full h-full object-cover"
                                    onError={e => { e.currentTarget.style.display = 'none'; }}
                                  />
                                )}
                              </button>
                              <div className="leading-tight pr-2">
                                <div className="font-bold text-gray-800 dark:text-gray-100 text-[11.5px] whitespace-nowrap">
                                  {m.nama}
                                </div>
                                <div className="text-[9.5px] font-mono text-gray-400 whitespace-nowrap">
                                  {m.nis || '-'} · Hadir {m.kehadiran_persen ?? 100}%
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-amber-100/90 dark:bg-amber-950/70 border-t-2 border-amber-300/70 dark:border-amber-800/70 font-extrabold text-amber-950 dark:text-amber-200">
                    <tr className="h-[44px]">
                      <td className="px-2.5 text-left whitespace-nowrap">
                        Rata-rata ({modeLabelText})
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Panel Kanan: Seluruh Mapel + Ringkasan (scroll horizontal sendiri, independen dari panel kiri) */}
              <div className="flex-1 min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-20 bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-b-2 border-gray-200 dark:border-gray-700">
                    <tr className="h-[68px]">
                      {displayedMapels.map(col => {
                        const isColHighlighted = highlightedMapelKeys.has(col.key);
                        const stat = columnStats[col.key] || { filled: 0, avg: '-' };
                        return (
                          <th
                            key={col.key}
                            className={`py-1.5 px-1.5 text-center border-r border-gray-200 dark:border-gray-700 min-w-[92px] max-w-[115px] align-middle ${
                              isColHighlighted
                                ? 'bg-amber-200/80 dark:bg-amber-900/60'
                                : !col.can_edit
                                  ? 'bg-gray-200/60 dark:bg-gray-800/80'
                                  : ''
                            }`}
                          >
                            <div className="flex flex-col items-center gap-0.5 leading-tight">
                              <div className="font-extrabold text-[10.5px] line-clamp-2 break-words flex items-center justify-center gap-0.5">
                                {!col.can_edit && <Lock size={9} className="shrink-0 text-gray-400" />}
                                <span>{col.mata_pelajaran}</span>
                              </div>
                              <div className="flex items-center justify-center gap-1 flex-wrap">
                                {col.guru_code && (
                                  <span className="px-1 py-0.5 rounded bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300 text-[9px] font-black border border-green-200 dark:border-green-800/50">
                                    {col.guru_code}
                                  </span>
                                )}
                                <span
                                  className={`px-1 py-0.5 rounded text-[9px] font-bold ${
                                    stat.filled >= visibleMurids.length && visibleMurids.length > 0
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : stat.filled > 0
                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                                  }`}
                                >
                                  {stat.filled}/{visibleMurids.length}
                                </span>
                              </div>
                            </div>
                          </th>
                        );
                      })}
                      <th className="py-1.5 px-2 text-center font-extrabold border-r border-gray-200 dark:border-gray-700 min-w-[66px] bg-amber-50/90 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 whitespace-nowrap">
                        Lengkap
                      </th>
                      <th className="py-1.5 px-2 text-center font-extrabold border-r border-gray-200 dark:border-gray-700 min-w-[62px] bg-amber-100/90 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200 whitespace-nowrap">
                        Rerata
                      </th>
                      <th className="py-1.5 px-2 text-center font-extrabold min-w-[52px] bg-amber-100/90 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200 whitespace-nowrap">
                        Pred.
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {visibleMurids.map((m, rIdx) => {
                      const summary = computeMuridMatrixSummary(m.murid_id, mapels, cells);
                      const isRowMatch = qLower && (m.nama.toLowerCase().includes(qLower) || (m.nis || '').toLowerCase().includes(qLower));
                      return (
                        <tr key={m.murid_id} className={`h-[60px] ${isRowMatch ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''}`}>
                          {displayedMapels.map((col, cIdx) => {
                            const cell = cells[m.murid_id]?.[col.key] || EMPTY_CELL;
                            const val = scoreMode === 'harian' ? cell.harian : scoreMode === 'lisan' ? cell.lisan : scoreMode === 'uas' ? cell.uas : cell.akhir;
                            const isDirty = Boolean(dirtyMap[cellKey(m.murid_id, col.key)]);
                            const numVal = !isEmptyScoreVal(val) ? Number(val) : NaN;
                            const isBelowKkm = Number.isFinite(numVal) && numVal < kkm;
                            const isTuntas = Number.isFinite(numVal) && numVal >= kkm;
                            const isHighlighted = highlightedMapelKeys.has(col.key);

                            let cellBg = 'bg-white dark:bg-gray-800';
                            if (!col.can_edit) cellBg = 'bg-gray-50/90 dark:bg-gray-900/50';
                            else if (isDirty) cellBg = 'bg-blue-50 dark:bg-blue-950/40';
                            else if (isHighlighted) cellBg = 'bg-amber-50 dark:bg-amber-950/30';
                            else if (isBelowKkm) cellBg = 'bg-rose-50/60 dark:bg-rose-950/25';
                            else if (isTuntas) cellBg = 'bg-emerald-50/40 dark:bg-emerald-950/15';

                            return (
                              <td
                                key={col.key}
                                onDoubleClick={() => {
                                  if (col.can_edit) setDetailTarget({ murid: m, mapel: col, draft: { ...cell } });
                                }}
                                className={`p-1 border-r border-gray-100 dark:border-gray-700/80 text-center align-middle ${cellBg}`}
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max="100"
                                    step="any"
                                    data-matrix-pos={`m-${rIdx}-${cIdx}`}
                                    value={val}
                                    disabled={!col.can_edit}
                                    onChange={e => handleCellInput(m, col, scoreMode, e.target.value)}
                                    placeholder="-"
                                    className={`w-12 text-center py-1 px-0.5 rounded-lg text-xs font-extrabold border focus:outline-none ${
                                      !col.can_edit
                                        ? 'bg-transparent border-transparent text-gray-500 dark:text-gray-400'
                                        : isDirty
                                          ? 'bg-white dark:bg-gray-900 border-blue-400 text-blue-700 dark:text-blue-300'
                                          : isBelowKkm
                                            ? 'bg-white/80 dark:bg-gray-900/70 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300'
                                            : isTuntas
                                              ? 'bg-white/80 dark:bg-gray-900/70 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                                              : 'bg-gray-50/70 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-100'
                                    }`}
                                  />
                                  {col.can_edit && (
                                    <button
                                      type="button"
                                      onClick={() => setDetailTarget({ murid: m, mapel: col, draft: { ...cell } })}
                                      className="p-0.5 text-amber-600/80 hover:text-amber-600 rounded cursor-pointer"
                                      title="Detail nilai"
                                    >
                                      <Edit3 size={10} />
                                    </button>
                                  )}
                                </div>
                                {scoreMode === 'akhir' && cell.predikat && cell.predikat !== '-' && (
                                  <div className="text-[9px] font-black leading-none mt-0.5 text-gray-500 dark:text-gray-400">
                                    {cell.predikat}{cell.catatan ? ' •' : ''}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-1.5 px-1.5 text-center border-r border-gray-200 dark:border-gray-700 bg-amber-50/30 dark:bg-amber-950/15 font-bold">
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                                summary.totalMapel > 0 && summary.filledCount >= summary.totalMapel
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : summary.filledCount > 0
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                              }`}
                            >
                              {summary.filledCount}/{summary.totalMapel}
                            </span>
                          </td>
                          <td className="py-1.5 px-1.5 text-center border-r border-gray-200 dark:border-gray-700 bg-amber-50/60 dark:bg-amber-950/25 font-black text-amber-900 dark:text-amber-200">
                            {summary.average !== null ? summary.average : '-'}
                          </td>
                          <td className="py-1.5 px-1.5 text-center bg-amber-50/60 dark:bg-amber-950/25 font-black text-amber-800 dark:text-amber-300">
                            {summary.predikat}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-amber-100/80 dark:bg-amber-950/60 border-t-2 border-amber-300/70 dark:border-amber-800/70 font-extrabold text-amber-950 dark:text-amber-200">
                    <tr className="h-[44px]">
                      {displayedMapels.map(col => (
                        <td key={col.key} className="px-1 text-center border-r border-amber-200/70 dark:border-amber-800/50">
                          {columnStats[col.key]?.avg || '-'}
                        </td>
                      ))}
                      <td className="px-1 text-center border-r border-amber-200/70 dark:border-amber-800/50">—</td>
                      <td className="px-1 text-center border-r border-amber-200/70 dark:border-amber-800/50">
                        {classAverageFinal}
                      </td>
                      <td className="px-1 text-center">
                        {classAverageFinal !== '-' ? calcPredikatFromInput(classAverageFinal, '-') : '-'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>

          {/* Tampilan Desktop (>= md): 1 tabel klasik lega dengan kolom Nama sticky */}
          <div className="hidden md:block overflow-x-auto overscroll-x-contain max-h-[70vh] overflow-y-auto">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-20 bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-b-2 border-gray-200 dark:border-gray-700">
                <tr>
                  <th className="sticky left-0 z-30 bg-gray-100 dark:bg-gray-900 py-2.5 px-3 text-left font-extrabold border-r border-gray-200 dark:border-gray-700 min-w-[230px] max-w-[260px]">
                    NO · NAMA SANTRI
                  </th>
                  {displayedMapels.map(col => {
                    const isColHighlighted = highlightedMapelKeys.has(col.key);
                    const stat = columnStats[col.key] || { filled: 0, avg: '-' };
                    return (
                      <th
                        key={col.key}
                        className={`py-2 px-1.5 text-center border-r border-gray-200 dark:border-gray-700 min-w-[92px] max-w-[120px] align-top ${
                          isColHighlighted
                            ? 'bg-amber-200/80 dark:bg-amber-900/60'
                            : !col.can_edit
                              ? 'bg-gray-200/60 dark:bg-gray-800/80'
                              : ''
                        }`}
                        title={`${col.mata_pelajaran}${col.kitab ? ` (${col.kitab})` : ''}${col.guru_nama ? ` — Pengampu: ${col.guru_nama}` : ''}${!col.can_edit ? ' [Read-Only]' : ''}`}
                      >
                        <div className="flex flex-col items-center gap-1 leading-tight">
                          <div className="font-extrabold text-[11px] line-clamp-2 break-words flex items-center justify-center gap-0.5">
                            {!col.can_edit && <Lock size={10} className="shrink-0 text-gray-400" />}
                            <span>{col.mata_pelajaran}</span>
                          </div>
                          <div className="flex items-center justify-center gap-1 flex-wrap">
                            {col.guru_code && (
                              <span className="px-1.5 py-0.5 rounded bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300 text-[9px] font-black border border-green-200 dark:border-green-800/50">
                                {col.guru_code}
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                stat.filled >= visibleMurids.length && visibleMurids.length > 0
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : stat.filled > 0
                                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                              }`}
                            >
                              {stat.filled}/{visibleMurids.length}
                            </span>
                          </div>
                        </div>
                      </th>
                    );
                  })}
                  <th className="py-2.5 px-2 text-center font-extrabold border-r border-gray-200 dark:border-gray-700 min-w-[68px] bg-amber-50/90 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200">
                    Lengkap
                  </th>
                  <th className="py-2.5 px-2 text-center font-extrabold border-r border-gray-200 dark:border-gray-700 min-w-[68px] bg-amber-100/90 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200">
                    Rerata
                  </th>
                  <th className="py-2.5 px-2 text-center font-extrabold min-w-[54px] bg-amber-100/90 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200">
                    Pred.
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {visibleMurids.map((m, rIdx) => {
                  const summary = computeMuridMatrixSummary(m.murid_id, mapels, cells);
                  const fotoSrc = getFotoUrl ? getFotoUrl(m.foto || null, m.nis) : '';
                  const isRowMatch = qLower && (m.nama.toLowerCase().includes(qLower) || (m.nis || '').toLowerCase().includes(qLower));

                  return (
                    <tr
                      key={m.murid_id}
                      className={`hover:bg-amber-50/40 dark:hover:bg-gray-700/40 transition-colors ${
                        isRowMatch ? 'bg-amber-50/70 dark:bg-amber-950/30' : ''
                      }`}
                    >
                      {/* Sticky Nama Santri */}
                      <td className="sticky left-0 z-10 bg-white dark:bg-gray-800 py-2 px-3 border-r border-gray-200 dark:border-gray-700">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-bold text-gray-400 w-5 text-right shrink-0">{rIdx + 1}.</span>
                          <button
                            type="button"
                            onClick={() => fotoSrc && setZoomPhoto({ url: fotoSrc, nama: m.nama })}
                            className={`w-7 h-7 rounded-full overflow-hidden shrink-0 border border-gray-200 dark:border-gray-700 relative flex items-center justify-center text-white text-[10px] font-bold ${
                              fotoSrc ? 'cursor-pointer hover:opacity-85 hover:scale-105 transition-all' : ''
                            }`}
                            style={{ backgroundColor: getAvatarColor(m.nama) }}
                            title={fotoSrc ? 'Klik untuk memperbesar foto' : m.nama}
                          >
                            <span>{getInitials(m.nama)}</span>
                            {fotoSrc && (
                              <img
                                src={fotoSrc}
                                alt={m.nama}
                                className="absolute inset-0 w-full h-full object-cover"
                                onError={e => { e.currentTarget.style.display = 'none'; }}
                              />
                            )}
                          </button>
                          <div className="min-w-0 flex-1 leading-tight">
                            <div className="font-bold text-gray-800 dark:text-gray-100 truncate text-[11.5px]" title={m.nama}>
                              {m.nama}
                            </div>
                            <div className="text-[9.5px] font-mono text-gray-400">
                              {m.nis || '-'} · Hadir {m.kehadiran_persen ?? 100}%
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Sel Mapel */}
                      {displayedMapels.map((col, cIdx) => {
                        const cell = cells[m.murid_id]?.[col.key] || EMPTY_CELL;
                        const val = scoreMode === 'harian' ? cell.harian : scoreMode === 'lisan' ? cell.lisan : scoreMode === 'uas' ? cell.uas : cell.akhir;
                        const isDirty = Boolean(dirtyMap[cellKey(m.murid_id, col.key)]);
                        const numVal = !isEmptyScoreVal(val) ? Number(val) : NaN;
                        const isBelowKkm = Number.isFinite(numVal) && numVal < kkm;
                        const isTuntas = Number.isFinite(numVal) && numVal >= kkm;
                        const isHighlighted = highlightedMapelKeys.has(col.key);

                        let cellBg = 'bg-white dark:bg-gray-800';
                        if (!col.can_edit) cellBg = 'bg-gray-50/90 dark:bg-gray-900/50';
                        else if (isDirty) cellBg = 'bg-blue-50 dark:bg-blue-950/40';
                        else if (isHighlighted) cellBg = 'bg-amber-50 dark:bg-amber-950/30';
                        else if (isBelowKkm) cellBg = 'bg-rose-50/60 dark:bg-rose-950/25';
                        else if (isTuntas) cellBg = 'bg-emerald-50/40 dark:bg-emerald-950/15';

                        return (
                          <td
                            key={col.key}
                            onDoubleClick={() => {
                              if (col.can_edit) {
                                setDetailTarget({ murid: m, mapel: col, draft: { ...cell } });
                              }
                            }}
                            className={`p-1 border-r border-gray-100 dark:border-gray-700/80 text-center align-middle group ${cellBg}`}
                          >
                            <div className="flex items-center justify-center gap-0.5 relative">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                data-matrix-pos={`${rIdx}-${cIdx}`}
                                value={val}
                                disabled={!col.can_edit}
                                onChange={e => handleCellInput(m, col, scoreMode, e.target.value)}
                                onKeyDown={e => handleGridKeyDown(e, rIdx, cIdx)}
                                placeholder="-"
                                className={`w-14 text-center py-1 px-1 rounded-lg text-xs font-extrabold border focus:outline-none transition-all ${
                                  !col.can_edit
                                    ? 'bg-transparent border-transparent text-gray-500 dark:text-gray-400 cursor-not-allowed'
                                    : isDirty
                                      ? 'bg-white dark:bg-gray-900 border-blue-400 text-blue-700 dark:text-blue-300 ring-1 ring-blue-300'
                                      : isBelowKkm
                                        ? 'bg-white/80 dark:bg-gray-900/70 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 focus:ring-2 focus:ring-amber-500'
                                        : isTuntas
                                          ? 'bg-white/80 dark:bg-gray-900/70 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 focus:ring-2 focus:ring-amber-500'
                                          : 'bg-gray-50/70 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-amber-500'
                                }`}
                                title={
                                  !col.can_edit
                                    ? `Read-only (${col.guru_nama || 'Guru lain'})`
                                    : `${m.nama} — ${col.mata_pelajaran} | Harian: ${cell.harian || '-'} · Lisan: ${cell.lisan || '-'} · UAS: ${cell.uas || '-'} · Akhir: ${cell.akhir || '-'}${cell.catatan ? ` · Catatan: ${cell.catatan}` : ''}`
                                }
                              />
                              {col.can_edit && (
                                <button
                                  type="button"
                                  onClick={() => setDetailTarget({ murid: m, mapel: col, draft: { ...cell } })}
                                  className="opacity-40 group-hover:opacity-100 focus:opacity-100 p-0.5 text-amber-600 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded transition-opacity cursor-pointer"
                                  title="Edit detail Harian, UAS, Akhir, Predikat & Catatan"
                                >
                                  <Edit3 size={10} />
                                </button>
                              )}
                            </div>
                            {scoreMode === 'akhir' && cell.predikat && cell.predikat !== '-' && (
                              <div className="text-[9px] font-black leading-none mt-0.5 text-gray-500 dark:text-gray-400">
                                {cell.predikat}
                                {cell.catatan ? ' •' : ''}
                              </div>
                            )}
                          </td>
                        );
                      })}

                      {/* Kolom Ringkasan Kanan */}
                      <td className="py-2 px-1.5 text-center border-r border-gray-200 dark:border-gray-700 bg-amber-50/30 dark:bg-amber-950/15 font-bold">
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                            summary.totalMapel > 0 && summary.filledCount >= summary.totalMapel
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : summary.filledCount > 0
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                          }`}
                        >
                          {summary.filledCount}/{summary.totalMapel}
                        </span>
                      </td>
                      <td className="py-2 px-1.5 text-center border-r border-gray-200 dark:border-gray-700 bg-amber-50/60 dark:bg-amber-950/25 font-black text-amber-900 dark:text-amber-200">
                        {summary.average !== null ? summary.average : '-'}
                      </td>
                      <td className="py-2 px-1.5 text-center bg-amber-50/60 dark:bg-amber-950/25 font-black text-amber-800 dark:text-amber-300">
                        {summary.predikat}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              {/* Footer Rata-rata Kelas */}
              <tfoot className="bg-amber-100/80 dark:bg-amber-950/60 border-t-2 border-amber-300/70 dark:border-amber-800/70 font-extrabold text-amber-950 dark:text-amber-200">
                <tr>
                  <td className="sticky left-0 z-10 bg-amber-100 dark:bg-amber-950 py-2.5 px-3 border-r border-amber-200 dark:border-amber-800 text-left">
                    Rata-rata Kelas ({modeLabelText})
                  </td>
                  {displayedMapels.map(col => (
                    <td key={col.key} className="py-2 px-1 text-center border-r border-amber-200/70 dark:border-amber-800/50">
                      {columnStats[col.key]?.avg || '-'}
                    </td>
                  ))}
                  <td className="py-2 px-1 text-center border-r border-amber-200/70 dark:border-amber-800/50">—</td>
                  <td className="py-2 px-1 text-center border-r border-amber-200/70 dark:border-amber-800/50">
                    {classAverageFinal}
                  </td>
                  <td className="py-2 px-1 text-center">
                    {classAverageFinal !== '-' ? calcPredikatFromInput(classAverageFinal, '-') : '-'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          </>
        )}
      </div>

      {/* 3. Panel Kode Guru & Pengampu Mapel (klik untuk menyaring kolom mapel) */}
      {mapels.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-3xl p-4 sm:p-5 border border-gray-100 dark:border-gray-700 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 dark:border-gray-700 pb-2.5">
            <h4 className="text-xs sm:text-sm font-extrabold text-gray-800 dark:text-gray-100 flex items-center justify-center sm:justify-start gap-2">
              <User size={16} className="text-green-600 dark:text-green-400" />
              <span>KODE PENGAMPU &amp; PROGRES PER MAPEL</span>
            </h4>
            <div className="flex items-center justify-center sm:justify-end gap-2">
              {selectedMapelKeys.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedMapelKeys([])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 text-[11px] font-bold cursor-pointer"
                >
                  <X size={12} /> Tampilkan Semua ({mapels.length} Mapel)
                </button>
              ) : (
                <span className="text-[10.5px] text-gray-400 font-medium">
                  Ketuk kartu mapel untuk menampilkan kolom terkait saja
                </span>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 text-xs">
            {mapels.map(mp => {
              const filled = columnStats[mp.key]?.filled ?? mp.filled_count ?? 0;
              const total = visibleMurids.length || mp.total_santri || 0;
              const pct = total > 0 ? Math.round((filled / total) * 100) : 0;
              const isSelected = selectedMapelKeys.includes(mp.key);
              return (
                <button
                  key={mp.key}
                  type="button"
                  onClick={() => toggleMapelFilter(mp.key)}
                  className={`text-left flex items-center gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer active:scale-[0.98] ${
                    isSelected
                      ? 'bg-green-50 dark:bg-green-950/50 border-green-500 ring-2 ring-green-400/50 shadow-xs'
                      : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200/60 dark:border-gray-700 hover:border-green-400'
                  }`}
                >
                  <span
                    className={`flex items-center justify-center shrink-0 font-extrabold rounded-lg text-[10px] shadow-2xs px-2 h-7 min-w-[28px] ${
                      isSelected ? 'bg-green-700 text-white' : 'bg-green-600 text-white'
                    }`}
                  >
                    {mp.guru_code || '*'}
                  </span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="font-bold text-gray-800 dark:text-gray-100 truncate flex items-center gap-1">
                      {!mp.can_edit && <Lock size={10} className="text-gray-400 shrink-0" />}
                      <span className="truncate">{mp.mata_pelajaran}</span>
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                      {mp.guru_nama || 'Belum diatur'} · <strong>{filled}/{total}</strong> ({pct}%)
                    </div>
                  </div>
                  {isSelected && (
                    <CheckCircle size={15} className="text-green-600 dark:text-green-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Detail Sel (Edit Lengkap 1 Santri × 1 Mapel) */}
      {detailTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-md shadow-2xl border border-gray-100 dark:border-gray-700 overflow-hidden">
            <div className="p-4 sm:p-5 bg-gradient-to-r from-amber-600 to-amber-700 text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-extrabold text-sm sm:text-base truncate">{detailTarget.murid.nama}</h4>
                <p className="text-xs text-amber-100 truncate">
                  {detailTarget.mapel.mata_pelajaran} · {selectedKelasInfo?.nama_kelas}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="p-1.5 rounded-full hover:bg-white/20 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Harian</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={detailTarget.draft.harian}
                    onChange={e => {
                      const val = e.target.value;
                      setDetailTarget(prev => {
                        if (!prev) return prev;
                        const next = { ...prev.draft, harian: val };
                        const auto = calcNilaiAkhir({ harian: next.harian, lisan: next.lisan, uas: next.uas });
                        next.akhir = auto !== null ? String(auto) : '';
                        next.predikat = auto !== null ? (auto === 0 ? 'E' : calcPredikat(auto)) : '';
                        return { ...prev, draft: next };
                      });
                    }}
                    placeholder="-"
                    className="w-full px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-sm text-center focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-600 dark:text-amber-400 mb-1">Ujian Lisan</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={detailTarget.draft.lisan}
                    onChange={e => {
                      const val = e.target.value;
                      setDetailTarget(prev => {
                        if (!prev) return prev;
                        const next = { ...prev.draft, lisan: val };
                        const auto = calcNilaiAkhir({ harian: next.harian, lisan: next.lisan, uas: next.uas });
                        next.akhir = auto !== null ? String(auto) : '';
                        next.predikat = auto !== null ? (auto === 0 ? 'E' : calcPredikat(auto)) : '';
                        return { ...prev, draft: next };
                      });
                    }}
                    placeholder="-"
                    className="w-full px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-sm text-center focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">UAS</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={detailTarget.draft.uas}
                    onChange={e => {
                      const val = e.target.value;
                      setDetailTarget(prev => {
                        if (!prev) return prev;
                        const next = { ...prev.draft, uas: val };
                        const auto = calcNilaiAkhir({ harian: next.harian, lisan: next.lisan, uas: next.uas });
                        next.akhir = auto !== null ? String(auto) : '';
                        next.predikat = auto !== null ? (auto === 0 ? 'E' : calcPredikat(auto)) : '';
                        return { ...prev, draft: next };
                      });
                    }}
                    placeholder="-"
                    className="w-full px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-sm text-center focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-amber-700 dark:text-amber-400 mb-1">Nilai Akhir (Otomatis/Manual)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={detailTarget.draft.akhir}
                    onChange={e => {
                      const val = e.target.value;
                      setDetailTarget(prev => prev ? {
                        ...prev,
                        draft: {
                          ...prev.draft,
                          akhir: val,
                          predikat: calcPredikatFromInput(val, ''),
                        },
                      } : prev);
                    }}
                    placeholder="-"
                    className="w-full px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-400 font-black text-sm text-center text-amber-900 dark:text-amber-200 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Predikat</label>
                  <select
                    value={detailTarget.draft.predikat}
                    onChange={e => setDetailTarget(prev => prev ? { ...prev, draft: { ...prev.draft, predikat: e.target.value } } : prev)}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-black text-sm text-center focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="">-</option>
                    <option value="A">A</option>
                    <option value="B">B</option>
                    <option value="C">C</option>
                    <option value="D">D</option>
                    <option value="E">E</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Catatan Kemajuan Santri</label>
                <textarea
                  rows={2}
                  value={detailTarget.draft.catatan}
                  onChange={e => setDetailTarget(prev => prev ? { ...prev, draft: { ...prev.draft, catatan: e.target.value } } : prev)}
                  placeholder="Opsional: catatan singkat untuk mapel ini..."
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    if (window.confirm(`Hapus nilai ${detailTarget.mapel.mata_pelajaran} untuk ${detailTarget.murid.nama}?`)) {
                      handleSaveDetailCell(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold cursor-pointer"
                >
                  <Trash2 size={13} /> <span>Hapus</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailTarget(null)}
                    className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveDetailCell(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-extrabold cursor-pointer shadow-sm"
                  >
                    {saving ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
                    <span>Simpan Sel</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Impor Excel Matriks Kelas */}
      {importOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl border border-gray-100 dark:border-gray-700 overflow-hidden">
            <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-600 to-indigo-700 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Upload size={18} />
                <div>
                  <h4 className="font-extrabold text-sm sm:text-base">Impor Excel Matriks Nilai</h4>
                  <p className="text-[11px] text-blue-100">{selectedKelasInfo?.nama_kelas} · Semester {semester} · TA {tahunAjaran}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1.5 rounded-full hover:bg-white/20 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 text-blue-900 dark:text-blue-200 space-y-1">
                <p className="font-bold">Gunakan templat resmi kelas ini agar pencocokan akurat.</p>
                <p className="text-[11px] opacity-85">Mendukung berkas multi-sheet (<strong>Harian</strong>, <strong>Lisan</strong>, <strong>UAS</strong>, <strong>Nilai Akhir</strong>) maupun berkas 1 sheet. Sel kosong tidak menghapus data lama.</p>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] cursor-pointer"
                >
                  <Download size={12} /> Unduh Templat Kelas Ini
                </button>
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-gray-300 dark:border-gray-600 hover:border-blue-500 rounded-2xl p-6 text-center cursor-pointer transition-colors"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={e => handlePickImportFile(e.target.files?.[0] || null)}
                />
                <FileSpreadsheet size={28} className="mx-auto text-blue-600 mb-2" />
                <p className="font-bold text-gray-800 dark:text-gray-100">
                  {importFile ? importFile.name : 'Klik untuk memilih file Excel (.xlsx)'}
                </p>
                <p className="text-[11px] text-gray-400 mt-0.5">Maksimal disarankan 1 kelas per berkas</p>
              </div>

              {importParsing && (
                <div className="flex items-center justify-center gap-2 py-3 text-blue-600 font-bold">
                  <RefreshCw size={14} className="animate-spin" /> Membaca &amp; memvalidasi berkas...
                </div>
              )}

              {importError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold">
                  {importError}
                </div>
              )}

              {importPreview && (
                <div className="space-y-3 p-3.5 rounded-2xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/70 dark:border-gray-700">
                      <div className="text-lg font-black text-emerald-600">{importPreview.matchedStudents}</div>
                      <div className="text-[10px] font-bold text-gray-500">Santri Cocok</div>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/70 dark:border-gray-700">
                      <div className="text-lg font-black text-blue-600">{importPreview.matchedMapels.length}</div>
                      <div className="text-[10px] font-bold text-gray-500">Mapel Cocok</div>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/70 dark:border-gray-700">
                      <div className="text-lg font-black text-amber-600">{importPreview.changes.length}</div>
                      <div className="text-[10px] font-bold text-gray-500">Sel Berubah</div>
                    </div>
                  </div>

                  {importPreview.sheetsParsed.length > 0 && (
                    <div className="text-[11px] text-gray-600 dark:text-gray-300">
                      <strong>Sheet terbaca:</strong> {importPreview.sheetsParsed.join(', ')}
                    </div>
                  )}

                  {importPreview.ignoredReadOnlyCount > 0 && (
                    <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] flex items-start gap-1.5">
                      <Lock size={13} className="shrink-0 mt-0.5" />
                      <span>{importPreview.ignoredReadOnlyCount} sel dilewati otomatis karena termasuk mapel read-only.</span>
                    </div>
                  )}

                  {importPreview.invalidValueWarnings.length > 0 && (
                    <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] space-y-0.5">
                      <div className="font-bold flex items-center gap-1"><AlertTriangle size={12} /> Nilai tidak valid (dilewati):</div>
                      {importPreview.invalidValueWarnings.slice(0, 5).map((w, i) => <div key={i}>• {w}</div>)}
                    </div>
                  )}

                  {importPreview.unmatchedStudents.length > 0 && (
                    <div className="text-[11px] text-gray-500">
                      <strong>Santri tidak dikenali ({importPreview.unmatchedStudents.length}):</strong> {importPreview.unmatchedStudents.slice(0, 6).join(', ')}
                    </div>
                  )}

                  {importPreview.unmatchedColumns.length > 0 && (
                    <div className="text-[11px] text-gray-500">
                      <strong>Kolom diabaikan:</strong> {importPreview.unmatchedColumns.join(', ')}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-gray-100 dark:border-gray-700 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={saving || !importPreview || importPreview.changes.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer shadow-sm"
              >
                {saving ? <RefreshCw size={13} className="animate-spin" /> : <CheckCircle size={13} />}
                <span>Terapkan Impor ({importPreview?.changes.length || 0} sel)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Preview PDF Matriks */}
      <PdfPreviewModal
        isOpen={Boolean(pdfPreview)}
        pdfUrl={pdfPreview?.url || ''}
        title={pdfPreview?.title}
        onClose={() => setPdfPreview(null)}
        onDownload={() => handleExportPdf(false)}
      />

      {/* Modal Zoom Foto Santri Layar Penuh */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm cursor-zoom-out"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            className="relative max-w-3xl max-h-[90vh] flex flex-col items-center gap-2"
            onClick={e => e.stopPropagation()}
          >
            <img
              src={zoomPhoto.url}
              alt={zoomPhoto.nama}
              className="max-w-full max-h-[82vh] object-contain rounded-2xl shadow-2xl border border-white/15"
            />
            <span className="text-white text-xs sm:text-sm font-bold bg-black/60 px-3 py-1 rounded-full">
              {zoomPhoto.nama}
            </span>
            <button
              type="button"
              onClick={() => setZoomPhoto(null)}
              className="absolute -top-3 -right-3 bg-white text-black rounded-full w-8 h-8 flex items-center justify-center font-bold hover:scale-110 transition-transform shadow-lg cursor-pointer"
              aria-label="Tutup foto"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
