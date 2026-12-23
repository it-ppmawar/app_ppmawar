'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Moon,
  Calendar,
  Clock,
  Plus,
  Edit2,
  Trash2,
  CheckCircle,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  ArrowRight,
  Sliders,
  X,
} from 'lucide-react';
import { NAMA_BULAN_HIJRIYAH_LATIN, NAMA_BULAN_HIJRIYAH_ARAB } from '@/lib/hijriCore';

interface JadwalHijriItem {
  id: number;
  nama_kegiatan: string;
  kategori: string;
  bulan_hijriyah: number;
  pola_tanggal: 'semua' | 'spesifik' | 'rentang' | 'ganjil' | 'genap';
  daftar_tanggal: string | null;
  tgl_mulai: number | null;
  tgl_selesai: number | null;
  filter_hari: string | null;
  waktu_bagian: 'malam' | 'dini_hari' | 'siang' | 'bebas';
  jam_mulai: string;
  jam_selesai: string;
  lintas_maghrib: number;
  target_tipe: 'semua_santri' | 'asrama' | 'kamar' | 'kelas_madin' | 'kelas_quran' | 'guru_only';
  target_id: string | null;
  target_label?: string;
  guru_id: number | null;
  guru_nama?: string | null;
  tempat: string | null;
  wajib_absen_santri: number;
  wajib_absen_guru: number;
  kirim_pengingat: number;
  auto_alpha: number;
  aktif: number;
  keterangan: string | null;
}

interface PeriodeItem {
  id: number;
  nama_periode: string;
  aktif: number;
  mode_batas: 'hijriyah' | 'masehi' | 'manual';
  tahun_hijriyah: number | null;
  bulan_hijriyah: number | null;
  tgl_h_mulai: number | null;
  tgl_h_selesai: number | null;
  tgl_m_mulai: string | null;
  tgl_m_selesai: string | null;
  madin_mode: 'normal' | 'libur' | 'override';
  quran_mode: 'normal' | 'libur' | 'override';
  kegiatan_mode: 'normal' | 'libur' | 'override';
  hijriyah_aktif: number;
  catatan: string | null;
  jumlah_override?: number;
}

interface RegulerScheduleOption {
  jadwal_id: number;
  hari: string;
  jam_mulai: string;
  jam_selesai: string;
  mata_pelajaran: string;
  nama_kelas: string;
  guru_nama: string | null;
}

interface OverrideItem {
  id: number;
  periode_id: number;
  tipe: 'madin' | 'quran' | 'kegiatan';
  jadwal_id: number;
  is_libur: number;
  jam_mulai_override: string | null;
  jam_selesai_override: string | null;
  hari_override: string | null;
  keterangan: string | null;
}

const TARGET_TIPE_LABELS: Record<string, string> = {
  semua_santri: 'Semua Santri',
  asrama: 'Per Asrama',
  kamar: 'Per Kamar',
  kelas_madin: 'Per Kelas Madin',
  kelas_quran: "Per Kelas Al-Qur'an",
  guru_only: 'Khusus Dewan Guru',
};

const HARI_OPTIONS = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const EMPTY_FORM = {
  id: null as number | null,
  nama_kegiatan: '',
  kategori: 'ramadhan',
  bulan_hijriyah: 9,
  pola_tanggal: 'semua' as JadwalHijriItem['pola_tanggal'],
  daftar_tanggal: '',
  tgl_mulai: 1 as number | '',
  tgl_selesai: 30 as number | '',
  filter_hari: '',
  waktu_bagian: 'malam' as JadwalHijriItem['waktu_bagian'],
  jam_mulai: '19:30',
  jam_selesai: '21:00',
  lintas_maghrib: false,
  target_tipe: 'semua_santri' as JadwalHijriItem['target_tipe'],
  target_id: '',
  guru_id: '' as number | '',
  tempat: '',
  wajib_absen_santri: true,
  wajib_absen_guru: true,
  kirim_pengingat: true,
  auto_alpha: false,
  aktif: true,
  keterangan: '',
};

const QUICK_TEMPLATES = [
  {
    label: 'Tarawih & Witir',
    patch: {
      nama_kegiatan: 'Sholat Tarawih & Witir Berjamaah',
      kategori: 'ramadhan',
      bulan_hijriyah: 9,
      pola_tanggal: 'semua' as const,
      waktu_bagian: 'malam' as const,
      jam_mulai: '19:30',
      jam_selesai: '20:45',
      tempat: 'Masjid Utama',
    },
  },
  {
    label: 'Buka Puasa Bersama',
    patch: {
      nama_kegiatan: 'Buka Puasa Bersama (Lintas Maghrib)',
      kategori: 'ramadhan',
      bulan_hijriyah: 9,
      pola_tanggal: 'semua' as const,
      waktu_bagian: 'siang' as const,
      jam_mulai: '17:30',
      jam_selesai: '18:30',
      lintas_maghrib: true,
      tempat: 'Dapur / Ruang Makan',
    },
  },
  {
    label: "Nuzulul Qur'an (17 Ramadhan)",
    patch: {
      nama_kegiatan: "Peringatan Nuzulul Qur'an",
      kategori: 'ramadhan',
      bulan_hijriyah: 9,
      pola_tanggal: 'spesifik' as const,
      daftar_tanggal: '17',
      waktu_bagian: 'malam' as const,
      jam_mulai: '20:30',
      jam_selesai: '22:00',
      tempat: 'Masjid Utama',
    },
  },
  {
    label: 'Qiyamul Lail (Malam Ganjil)',
    patch: {
      nama_kegiatan: "Qiyamul Lail / I'tikaf 10 Malam Terakhir",
      kategori: 'ramadhan',
      bulan_hijriyah: 9,
      pola_tanggal: 'ganjil' as const,
      tgl_mulai: 21,
      tgl_selesai: 30,
      waktu_bagian: 'dini_hari' as const,
      jam_mulai: '02:00',
      jam_selesai: '03:30',
      tempat: 'Masjid Utama',
    },
  },
  {
    label: 'Maulid Nabi (12 Rabiul Awwal)',
    patch: {
      nama_kegiatan: 'Peringatan Maulid Nabi Muhammad SAW',
      kategori: 'maulid',
      bulan_hijriyah: 3,
      pola_tanggal: 'spesifik' as const,
      daftar_tanggal: '12',
      waktu_bagian: 'malam' as const,
      jam_mulai: '19:30',
      jam_selesai: '21:30',
      tempat: 'Masjid Utama',
    },
  },
  {
    label: 'Ayyamul Bidh (Tiap Bulan 13-15)',
    patch: {
      nama_kegiatan: 'Puasa Sunnah Ayyamul Bidh',
      kategori: 'hari_besar',
      bulan_hijriyah: 0,
      pola_tanggal: 'rentang' as const,
      tgl_mulai: 13,
      tgl_selesai: 15,
      waktu_bagian: 'dini_hari' as const,
      jam_mulai: '03:30',
      jam_selesai: '04:30',
      wajib_absen_santri: false,
      wajib_absen_guru: false,
    },
  },
];

export default function JadwalHijriyahPage() {
  const [role, setRole] = useState('guru');
  const [tab, setTab] = useState<'jadwal' | 'kalender' | 'periode'>('jadwal');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [nowHijri, setNowHijri] = useState<any>(null);
  const [bulanFilter, setBulanFilter] = useState<string>('9');
  const [calTahun, setCalTahun] = useState<number>(1448);
  const [calBulan, setCalBulan] = useState<number>(9);
  const [calendarPreview, setCalendarPreview] = useState<any[]>([]);

  const [jadwalList, setJadwalList] = useState<JadwalHijriItem[]>([]);
  const [options, setOptions] = useState<{
    guru: Array<{ guru_id: number; nama: string }>;
    asrama: string[];
    kamar: Array<{ id: string; nama: string }>;
    kelas_madin: Array<{ id: string; nama: string }>;
    kelas_quran: Array<{ id: string; nama: string }>;
  }>({ guru: [], asrama: [], kamar: [], kelas_madin: [], kelas_quran: [] });

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);

  // State Periode & Override
  const [periodes, setPeriodes] = useState<PeriodeItem[]>([]);
  const [selectedPeriodeId, setSelectedPeriodeId] = useState<number | null>(null);
  const [overrides, setOverrides] = useState<OverrideItem[]>([]);
  const [regSchedules, setRegSchedules] = useState<{
    quran: RegulerScheduleOption[];
    madin: RegulerScheduleOption[];
    kegiatan: RegulerScheduleOption[];
  }>({ quran: [], madin: [], kegiatan: [] });
  const [overrideTipe, setOverrideTipe] = useState<'quran' | 'kegiatan' | 'madin'>('quran');
  const [bulkShiftMode, setBulkShiftMode] = useState<'offset_minutes' | 'set_fixed'>('offset_minutes');
  const [bulkDelta, setBulkDelta] = useState(-30);
  const [bulkFilterFrom, setBulkFilterFrom] = useState('');
  const [bulkFilterTo, setBulkFilterTo] = useState('');
  const [bulkFixedStart, setBulkFixedStart] = useState('16:00');
  const [bulkFixedEnd, setBulkFixedEnd] = useState('17:00');
  const [editingOv, setEditingOv] = useState<{ jadwal_id: number; start: string; end: string; is_libur: boolean } | null>(null);

  const canEdit = role === 'admin' || role === 'staff';

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && d?.user?.role) setRole(d.user.role);
      })
      .catch(() => {});
  }, []);

  const loadJadwal = useCallback(async (withPreview = false, tahun = calTahun, bulan = calBulan) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (withPreview) {
        qs.set('preview', '1');
        qs.set('tahun', String(tahun));
        qs.set('bulan', String(bulan));
      } else {
        qs.set('bulan', bulanFilter);
      }
      const res = await fetch(`/api/jadwal/hijriyah?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success) {
        setNowHijri(json.nowHijri);
        if (json.data) setJadwalList(json.data);
        if (json.options) setOptions(json.options);
        if (json.calendarPreview) setCalendarPreview(json.calendarPreview);
      }
    } catch {
      setMsg({ type: 'error', text: 'Gagal memuat jadwal Hijriyah.' });
    } finally {
      setLoading(false);
    }
  }, [bulanFilter, calTahun, calBulan]);

  const loadPeriodes = useCallback(async (pid?: number | null) => {
    try {
      const qs = pid ? `?periode_id=${pid}` : '';
      const res = await fetch(`/api/jadwal/periode${qs}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success) {
        setPeriodes(json.periodes || []);
        if (json.overrides) setOverrides(json.overrides);
        if (json.schedules) setRegSchedules(json.schedules);
        if (!pid && json.periodes?.length > 0 && !selectedPeriodeId) {
          const firstId = json.periodes[0].id;
          setSelectedPeriodeId(firstId);
        }
      }
    } catch {
      setMsg({ type: 'error', text: 'Gagal memuat periode khusus.' });
    }
  }, [selectedPeriodeId]);

  useEffect(() => {
    if (tab === 'kalender') loadJadwal(true, calTahun, calBulan);
    else if (tab === 'jadwal') loadJadwal(false);
    else loadPeriodes(selectedPeriodeId);
  }, [tab, bulanFilter, calTahun, calBulan, selectedPeriodeId, loadJadwal, loadPeriodes]);

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const isEdit = Boolean(form.id);
      const res = await fetch('/api/jadwal/hijriyah', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (json.success) {
        setMsg({ type: 'success', text: json.message });
        setShowModal(false);
        setForm({ ...EMPTY_FORM });
        await loadJadwal(tab === 'kalender');
      } else {
        setMsg({ type: 'error', text: json.error || 'Gagal menyimpan.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Kesalahan jaringan.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteJadwal = async (id: number) => {
    if (!window.confirm('Hapus jadwal Hijriyah ini?')) return;
    const res = await fetch(`/api/jadwal/hijriyah?id=${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message });
      await loadJadwal(tab === 'kalender');
    } else {
      setMsg({ type: 'error', text: json.error || 'Gagal menghapus.' });
    }
  };

  const handleToggleAktifJadwal = async (item: JadwalHijriItem) => {
    const res = await fetch('/api/jadwal/hijriyah', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id, toggle_aktif_only: true, aktif: item.aktif ? 0 : 1 }),
    });
    const json = await res.json();
    if (json.success) {
      await loadJadwal(tab === 'kalender');
    }
  };

  const handleCreateRamadhanPreset = async () => {
    setMsg(null);
    const thn = nowHijri?.tahunH || 1448;
    const res = await fetch('/api/jadwal/periode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama_periode: `Ramadhan ${thn} H`,
        aktif: false,
        mode_batas: 'hijriyah',
        tahun_hijriyah: thn,
        bulan_hijriyah: 9,
        tgl_h_mulai: 1,
        tgl_h_selesai: 30,
        madin_mode: 'libur',
        quran_mode: 'override',
        kegiatan_mode: 'normal',
        hijriyah_aktif: true,
        catatan: 'Madin libur total, Al-Qur\'an tetap jalan dengan jam override, Kegiatan asrama normal.',
      }),
    });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message + ' — Silakan atur pergeseran jam lalu aktifkan bila sudah siap.' });
      setSelectedPeriodeId(json.id);
      await loadPeriodes(json.id);
    } else {
      setMsg({ type: 'error', text: json.error || 'Gagal membuat periode.' });
    }
  };

  const handleTogglePeriode = async (p: PeriodeItem) => {
    const res = await fetch('/api/jadwal/periode', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_periode', id: p.id, toggle_aktif_only: true, aktif: p.aktif ? 0 : 1 }),
    });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message });
      await loadPeriodes(selectedPeriodeId);
    }
  };

  const handleUpdatePeriodeModes = async (p: PeriodeItem, patch: Partial<PeriodeItem>) => {
    const res = await fetch('/api/jadwal/periode', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_periode', ...p, ...patch }),
    });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message });
      await loadPeriodes(p.id);
    }
  };

  const handleDeletePeriode = async (id: number) => {
    if (!window.confirm('Hapus periode ini beserta seluruh pergeseran jamnya? Jadwal reguler asli tetap aman.')) return;
    const res = await fetch(`/api/jadwal/periode?id=${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message });
      setSelectedPeriodeId(null);
      await loadPeriodes(null);
    }
  };

  const handleBulkShift = async () => {
    if (!selectedPeriodeId) return;
    setMsg(null);
    const res = await fetch('/api/jadwal/periode', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'bulk_shift',
        periode_id: selectedPeriodeId,
        tipe: overrideTipe,
        shift_mode: bulkShiftMode,
        delta_minutes: bulkDelta,
        filter_start_from: bulkFilterFrom || null,
        filter_start_to: bulkFilterTo || null,
        jam_mulai_override: bulkFixedStart,
        jam_selesai_override: bulkFixedEnd,
      }),
    });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message });
      await loadPeriodes(selectedPeriodeId);
    } else {
      setMsg({ type: 'error', text: json.error || 'Gagal menggeser jam massal.' });
    }
  };

  const handleSaveSingleOverride = async (row: RegulerScheduleOption) => {
    if (!selectedPeriodeId || !editingOv) return;
    const res = await fetch('/api/jadwal/periode', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_override',
        periode_id: selectedPeriodeId,
        tipe: overrideTipe,
        jadwal_id: row.jadwal_id,
        is_libur: editingOv.is_libur,
        jam_mulai_override: editingOv.is_libur ? null : editingOv.start,
        jam_selesai_override: editingOv.is_libur ? null : editingOv.end,
        keterangan: editingOv.is_libur ? 'Libur khusus' : 'Jam diubah sementara',
      }),
    });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message });
      setEditingOv(null);
      await loadPeriodes(selectedPeriodeId);
    }
  };

  const handleDeleteOverride = async (ovId: number) => {
    const res = await fetch('/api/jadwal/periode', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete_override', id: ovId }),
    });
    const json = await res.json();
    if (json.success) {
      setMsg({ type: 'success', text: json.message });
      await loadPeriodes(selectedPeriodeId);
    }
  };

  const selectedPeriode = periodes.find((p) => p.id === selectedPeriodeId) || null;
  const overrideMap = new Map<number, OverrideItem>();
  overrides.filter((o) => o.tipe === overrideTipe).forEach((o) => overrideMap.set(o.jadwal_id, o));

  const formatPola = (item: JadwalHijriItem) => {
    if (item.pola_tanggal === 'semua') return 'Setiap tanggal (1–30)';
    if (item.pola_tanggal === 'spesifik') return `Tanggal: ${item.daftar_tanggal || '-'}`;
    if (item.pola_tanggal === 'rentang') return `Tanggal ${item.tgl_mulai || 1}–${item.tgl_selesai || 30}`;
    if (item.pola_tanggal === 'ganjil') return `Malam/tgl ganjil (${item.tgl_mulai || 1}–${item.tgl_selesai || 30})`;
    if (item.pola_tanggal === 'genap') return `Malam/tgl genap (${item.tgl_mulai || 1}–${item.tgl_selesai || 30})`;
    return item.pola_tanggal;
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="rounded-3xl bg-gradient-to-br from-emerald-700 via-emerald-800 to-teal-900 text-white p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-bold bg-white/15 px-3 py-1 rounded-full mb-2">
              <Moon size={14} /> Kalender Hijriyah Setahun Penuh · Pergantian Setelah Maghrib
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Jadwal Hijriyah &amp; Mode Ramadhan
            </h1>
            <p className="text-emerald-100 text-xs sm:text-sm mt-1">
              Kelola agenda Ramadhan, Muharram, Maulid, Rajab, Dzulhijjah serta pergeseran jam sementara tanpa menimpa jadwal reguler.
            </p>
          </div>
          {nowHijri && (
            <div className="bg-white/10 backdrop-blur rounded-2xl p-4 border border-white/20 text-right shrink-0">
              <div className="text-[11px] text-emerald-100 font-semibold">
                {nowHijri.tanggalMasehiLabel} · Maghrib {nowHijri.maghribTime} WIB
              </div>
              <div className="text-lg font-black mt-0.5">{nowHijri.formattedMalamLatin}</div>
              <div className="text-sm text-emerald-100 mt-0.5" dir="rtl">
                {nowHijri.formattedFullArab}
              </div>
            </div>
          )}
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 mt-5">
          {[
            { id: 'jadwal', label: 'Jadwal Hijriyah', icon: Moon },
            { id: 'kalender', label: 'Kalender 30 Hari', icon: Calendar },
            { id: 'periode', label: 'Periode & Pergeseran Jam', icon: Sliders },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as any)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
                  tab === t.id
                    ? 'bg-white text-emerald-800 shadow-md'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Icon size={16} />
                {t.label}
              </button>
            );
          })}
          <Link
            href="/dashboard/rekapitulasi-hijriyah"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-amber-400/90 text-emerald-950 hover:bg-amber-300 shadow-sm ml-auto"
          >
            Rekapitulasi Hijriyah →
          </Link>
        </div>
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-2xl text-sm font-semibold flex items-center justify-between gap-2 ${
            msg.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {msg.type === 'success' ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
            {msg.text}
          </span>
          <button onClick={() => setMsg(null)} className="opacity-70 hover:opacity-100">
            <X size={16} />
          </button>
        </div>
      )}

      {/* TAB 1: JADWAL HIJRIYAH */}
      {tab === 'jadwal' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-gray-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-gray-500">Filter Bulan:</label>
              <select
                value={bulanFilter}
                onChange={(e) => setBulanFilter(e.target.value)}
                className="bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 px-3 py-2 rounded-xl text-sm font-bold"
              >
                <option value="all">Semua Bulan (1 Tahun Penuh)</option>
                <option value="0">Khusus Setiap Bulan</option>
                {NAMA_BULAN_HIJRIYAH_LATIN.map((n, i) => (
                  <option key={n} value={String(i + 1)}>
                    {i + 1}. {n} ({NAMA_BULAN_HIJRIYAH_ARAB[i]})
                  </option>
                ))}
              </select>
            </div>
            {canEdit && (
              <button
                onClick={() => {
                  setForm({ ...EMPTY_FORM, bulan_hijriyah: bulanFilter !== 'all' ? parseInt(bulanFilter, 10) || 9 : 9 });
                  setShowModal(true);
                }}
                className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-4 py-2 rounded-xl shadow-sm"
              >
                <Plus size={16} /> Tambah Jadwal Hijriyah
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-12 text-center text-gray-400 font-semibold">Memuat jadwal Hijriyah...</div>
          ) : jadwalList.length === 0 ? (
            <div className="bg-white dark:bg-gray-800 rounded-2xl p-10 text-center border border-dashed border-gray-300 dark:border-gray-700 space-y-3">
              <Moon size={36} className="mx-auto text-emerald-500 opacity-70" />
              <div className="font-bold text-gray-700 dark:text-gray-200">
                Belum ada jadwal Hijriyah pada filter ini.
              </div>
              {canEdit && (
                <button
                  onClick={() => {
                    setForm({ ...EMPTY_FORM });
                    setShowModal(true);
                  }}
                  className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-4 py-2 rounded-xl"
                >
                  <Sparkles size={15} /> Buat dari Template Cepat
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {jadwalList.map((item) => (
                <div
                  key={item.id}
                  className={`bg-white dark:bg-gray-800 rounded-2xl p-5 border shadow-sm transition-all ${
                    item.aktif
                      ? 'border-gray-100 dark:border-gray-700'
                      : 'border-dashed border-gray-300 dark:border-gray-700 opacity-65'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                          {item.bulan_hijriyah === 0
                            ? 'Tiap Bulan'
                            : NAMA_BULAN_HIJRIYAH_LATIN[item.bulan_hijriyah - 1]}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                          {item.waktu_bagian === 'malam'
                            ? 'Malam (ba\'da Maghrib)'
                            : item.waktu_bagian === 'dini_hari'
                            ? 'Dini hari'
                            : item.waktu_bagian === 'siang'
                            ? 'Siang'
                            : 'Bebas'}
                        </span>
                        {item.lintas_maghrib ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            Lintas Maghrib
                          </span>
                        ) : null}
                      </div>
                      <h3 className="font-black text-base text-gray-900 dark:text-white">
                        {item.nama_kegiatan}
                      </h3>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleToggleAktifJadwal(item)}
                          className={`text-[10px] font-bold px-2 py-1 rounded-lg ${
                            item.aktif ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'
                          }`}
                        >
                          {item.aktif ? 'Aktif' : 'Nonaktif'}
                        </button>
                        <button
                          onClick={() => {
                            setForm({
                              id: item.id,
                              nama_kegiatan: item.nama_kegiatan,
                              kategori: item.kategori,
                              bulan_hijriyah: item.bulan_hijriyah,
                              pola_tanggal: item.pola_tanggal,
                              daftar_tanggal: item.daftar_tanggal || '',
                              tgl_mulai: item.tgl_mulai ?? '',
                              tgl_selesai: item.tgl_selesai ?? '',
                              filter_hari: item.filter_hari || '',
                              waktu_bagian: item.waktu_bagian,
                              jam_mulai: item.jam_mulai,
                              jam_selesai: item.jam_selesai,
                              lintas_maghrib: Boolean(item.lintas_maghrib),
                              target_tipe: item.target_tipe,
                              target_id: item.target_id || '',
                              guru_id: item.guru_id ?? '',
                              tempat: item.tempat || '',
                              wajib_absen_santri: Boolean(item.wajib_absen_santri),
                              wajib_absen_guru: Boolean(item.wajib_absen_guru),
                              kirim_pengingat: Boolean(item.kirim_pengingat),
                              auto_alpha: Boolean(item.auto_alpha),
                              aktif: Boolean(item.aktif),
                              keterangan: item.keterangan || '',
                            });
                            setShowModal(true);
                          }}
                          className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-blue-600"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          onClick={() => handleDeleteJadwal(item.id)}
                          className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 text-red-600"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-gray-600 dark:text-gray-300">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Clock size={13} className="text-emerald-600" />
                      {item.jam_mulai} – {item.jam_selesai} WIB
                    </div>
                    <div className="font-semibold text-right">{formatPola(item)}</div>
                    <div>
                      <span className="text-gray-400">Sasaran:</span> {item.target_label || TARGET_TIPE_LABELS[item.target_tipe]}
                    </div>
                    <div className="text-right">
                      <span className="text-gray-400">Pengampu:</span> {item.guru_nama || '—'}
                    </div>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-gray-100 dark:border-gray-700 flex flex-wrap gap-1.5 text-[10px] font-bold">
                    {item.wajib_absen_santri ? <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700">Absen Santri</span> : null}
                    {item.wajib_absen_guru ? <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700">Absen Guru</span> : null}
                    {item.kirim_pengingat ? <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700">Pengingat WA/TG/Push</span> : null}
                    {item.auto_alpha ? <span className="px-2 py-0.5 rounded bg-red-50 text-red-700">Auto-Alpha Aktif</span> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: KALENDER 30 HARI */}
      {tab === 'kalender' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-gray-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700">
            <input
              type="number"
              value={calTahun}
              onChange={(e) => setCalTahun(parseInt(e.target.value, 10) || 1448)}
              className="w-28 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 px-3 py-2 rounded-xl text-sm font-bold"
            />
            <select
              value={calBulan}
              onChange={(e) => setCalBulan(parseInt(e.target.value, 10))}
              className="bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 px-3 py-2 rounded-xl text-sm font-bold"
            >
              {NAMA_BULAN_HIJRIYAH_LATIN.map((n, i) => (
                <option key={n} value={i + 1}>
                  {i + 1}. {n} ({NAMA_BULAN_HIJRIYAH_ARAB[i]})
                </option>
              ))}
            </select>
            <button
              onClick={() => loadJadwal(true, calTahun, calBulan)}
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat Ulang
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {calendarPreview.map((day) => (
              <div
                key={day.tanggalH}
                className="bg-white dark:bg-gray-800 rounded-2xl p-4 border border-gray-100 dark:border-gray-700 shadow-sm space-y-2"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-base font-black text-emerald-700 dark:text-emerald-300">
                      {day.tanggalH} {NAMA_BULAN_HIJRIYAH_LATIN[calBulan - 1]} {calTahun} H
                    </div>
                    <div className="text-[11px] text-gray-500">
                      Malam mulai: <strong>{day.tanggalMasehiMalamMulai}</strong> ({day.maghribMalamMulai} WIB)
                    </div>
                    <div className="text-[11px] text-gray-500">
                      Siang: <strong>{day.hariIndoSiang}, {day.tanggalMasehiSiang}</strong>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                    {day.sumberKalender === 'anchor' ? 'Isbat' : 'Hisab'}
                  </span>
                </div>
                {day.items?.length > 0 ? (
                  <div className="pt-2 border-t border-gray-100 dark:border-gray-700 space-y-1.5">
                    {day.items.map((ev: any, idx: number) => (
                      <div key={`${ev.id}-${idx}`} className="text-xs bg-emerald-50/70 dark:bg-emerald-950/30 p-2 rounded-lg">
                        <div className="font-bold text-gray-900 dark:text-white">{ev.nama_kegiatan}</div>
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                          {ev.bagian} · {ev.jam_mulai}–{ev.jam_selesai} WIB · {ev.hari_label}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-gray-400 italic pt-1">Tidak ada jadwal khusus</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: PERIODE & PERGESERAN JAM */}
      {tab === 'periode' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm">
            <div>
              <h2 className="font-black text-base text-gray-900 dark:text-white">
                Periode Khusus (Mode Ramadhan / Override Jadwal Reguler)
              </h2>
              <p className="text-xs text-gray-500">
                Jadwal reguler asli <strong>tidak pernah ditimpa</strong>. Saat periode Ramadhan selesai, cukup nonaktifkan toggle aktif.
              </p>
            </div>
            {canEdit && (
              <button
                onClick={handleCreateRamadhanPreset}
                className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-4 py-2 rounded-xl"
              >
                <Sparkles size={15} /> Buat Preset Mode Ramadhan
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {periodes.map((p) => (
              <div
                key={p.id}
                onClick={() => setSelectedPeriodeId(p.id)}
                className={`cursor-pointer bg-white dark:bg-gray-800 rounded-2xl p-5 border shadow-sm space-y-3 transition-all ${
                  selectedPeriodeId === p.id
                    ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'border-gray-100 dark:border-gray-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-black text-base text-gray-900 dark:text-white">{p.nama_periode}</h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {p.mode_batas === 'hijriyah'
                        ? `${p.tgl_h_mulai || 1}–${p.tgl_h_selesai || 30} ${NAMA_BULAN_HIJRIYAH_LATIN[(p.bulan_hijriyah || 9) - 1]} ${p.tahun_hijriyah || ''}`
                        : p.mode_batas === 'masehi'
                        ? `${p.tgl_m_mulai || '?'} s/d ${p.tgl_m_selesai || '?'}`
                        : 'Aktif manual (tanpa batas tanggal)'}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => handleTogglePeriode(p)}
                        className={`text-xs font-black px-3 py-1 rounded-full ${
                          p.aktif ? 'bg-emerald-600 text-white' : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {p.aktif ? 'AKTIF' : 'NONAKTIF'}
                      </button>
                      <button
                        onClick={() => handleDeletePeriode(p.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
                  {(['madin', 'quran', 'kegiatan'] as const).map((k) => {
                    const col = `${k}_mode` as 'madin_mode' | 'quran_mode' | 'kegiatan_mode';
                    return (
                      <div key={k} className="bg-gray-50 dark:bg-gray-900 p-2 rounded-xl">
                        <div className="text-[10px] font-bold uppercase text-gray-400 mb-1">{k}</div>
                        <select
                          disabled={!canEdit}
                          value={p[col]}
                          onChange={(e) => handleUpdatePeriodeModes(p, { [col]: e.target.value as any })}
                          className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 px-1.5 py-1 rounded text-[11px] font-bold"
                        >
                          <option value="normal">Normal</option>
                          <option value="libur">Libur Total</option>
                          <option value="override">Override Jam</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
                <div className="text-[11px] text-gray-500">
                  Jumlah override jam tersimpan: <strong>{p.jumlah_override || 0}</strong> jadwal
                </div>
              </div>
            ))}
          </div>

          {selectedPeriode && (
            <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 border border-gray-100 dark:border-gray-700 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-black text-base text-gray-900 dark:text-white">
                    Pergeseran Jam Sementara — {selectedPeriode.nama_periode}
                  </h3>
                  <p className="text-xs text-gray-500">
                    Geser jam massal atau ubah per baris untuk <strong>Al-Qur&apos;an</strong>, <strong>Kegiatan Asrama</strong>, atau <strong>Madin</strong>.
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {(['quran', 'kegiatan', 'madin'] as const).map((tp) => (
                    <button
                      key={tp}
                      onClick={() => setOverrideTipe(tp)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize ${
                        overrideTipe === tp
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      {tp}
                    </button>
                  ))}
                </div>
              </div>

              {canEdit && (
                <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-3">
                  <div className="text-xs font-black text-emerald-800 dark:text-emerald-200">
                    Alat Geser Jam Massal ({overrideTipe.toUpperCase()})
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={bulkShiftMode}
                      onChange={(e) => setBulkShiftMode(e.target.value as any)}
                      className="bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-700 px-3 py-2 rounded-lg font-bold"
                    >
                      <option value="offset_minutes">Geser Relatif (±Menit)</option>
                      <option value="set_fixed">Set Jam Tetap Baru</option>
                    </select>
                    <input
                      type="time"
                      value={bulkFilterFrom}
                      onChange={(e) => setBulkFilterFrom(e.target.value)}
                      className="bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-700 px-2.5 py-2 rounded-lg"
                      title="Filter jam mulai asli dari (opsional)"
                    />
                    <span className="text-gray-400">s/d</span>
                    <input
                      type="time"
                      value={bulkFilterTo}
                      onChange={(e) => setBulkFilterTo(e.target.value)}
                      className="bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-700 px-2.5 py-2 rounded-lg"
                      title="Filter jam mulai asli sampai (opsional)"
                    />
                    {bulkShiftMode === 'offset_minutes' ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={bulkDelta}
                          onChange={(e) => setBulkDelta(parseInt(e.target.value, 10) || 0)}
                          className="w-20 bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-700 px-2.5 py-2 rounded-lg font-bold"
                        />
                        <span className="font-semibold">menit</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          type="time"
                          value={bulkFixedStart}
                          onChange={(e) => setBulkFixedStart(e.target.value)}
                          className="bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-700 px-2.5 py-2 rounded-lg font-bold"
                        />
                        <ArrowRight size={14} />
                        <input
                          type="time"
                          value={bulkFixedEnd}
                          onChange={(e) => setBulkFixedEnd(e.target.value)}
                          className="bg-white dark:bg-gray-800 border border-emerald-200 dark:border-emerald-700 px-2.5 py-2 rounded-lg font-bold"
                        />
                      </div>
                    )}
                    <button
                      onClick={handleBulkShift}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 rounded-lg"
                    >
                      Terapkan Geser Massal
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                    <tr>
                      <th className="px-3 py-2 text-left">Hari</th>
                      <th className="px-3 py-2 text-left">Kelas / Kamar</th>
                      <th className="px-3 py-2 text-left">Kegiatan / Mapel</th>
                      <th className="px-3 py-2 text-left">Jam Asli</th>
                      <th className="px-3 py-2 text-left">Jam Selama Periode</th>
                      {canEdit && <th className="px-3 py-2 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(regSchedules[overrideTipe] || []).map((row) => {
                      const ov = overrideMap.get(row.jadwal_id);
                      const isEditing = editingOv?.jadwal_id === row.jadwal_id;
                      return (
                        <tr key={row.jadwal_id} className="border-t border-gray-100 dark:border-gray-700">
                          <td className="px-3 py-2 font-semibold">{row.hari}</td>
                          <td className="px-3 py-2">{row.nama_kelas}</td>
                          <td className="px-3 py-2">{row.mata_pelajaran}</td>
                          <td className="px-3 py-2 font-mono text-gray-500">
                            {row.jam_mulai}–{row.jam_selesai}
                          </td>
                          <td className="px-3 py-2 font-mono font-bold">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5">
                                <label className="flex items-center gap-1 text-[10px]">
                                  <input
                                    type="checkbox"
                                    checked={editingOv.is_libur}
                                    onChange={(e) => setEditingOv({ ...editingOv, is_libur: e.target.checked })}
                                  />
                                  Libur
                                </label>
                                {!editingOv.is_libur && (
                                  <>
                                    <input
                                      type="time"
                                      value={editingOv.start}
                                      onChange={(e) => setEditingOv({ ...editingOv, start: e.target.value })}
                                      className="border rounded px-1 py-0.5 text-[11px]"
                                    />
                                    <input
                                      type="time"
                                      value={editingOv.end}
                                      onChange={(e) => setEditingOv({ ...editingOv, end: e.target.value })}
                                      className="border rounded px-1 py-0.5 text-[11px]"
                                    />
                                  </>
                                )}
                              </div>
                            ) : ov ? (
                              ov.is_libur ? (
                                <span className="text-red-600">LIBUR</span>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-300">
                                  {ov.jam_mulai_override || row.jam_mulai}–{ov.jam_selesai_override || row.jam_selesai}
                                </span>
                              )
                            ) : (
                              <span className="text-gray-400">Tetap</span>
                            )}
                          </td>
                          {canEdit && (
                            <td className="px-3 py-2 text-right space-x-1">
                              {isEditing ? (
                                <>
                                  <button
                                    onClick={() => handleSaveSingleOverride(row)}
                                    className="px-2 py-1 bg-emerald-600 text-white rounded font-bold"
                                  >
                                    Simpan
                                  </button>
                                  <button
                                    onClick={() => setEditingOv(null)}
                                    className="px-2 py-1 bg-gray-200 dark:bg-gray-700 rounded"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={() =>
                                      setEditingOv({
                                        jadwal_id: row.jadwal_id,
                                        start: ov?.jam_mulai_override || row.jam_mulai,
                                        end: ov?.jam_selesai_override || row.jam_selesai,
                                        is_libur: Boolean(ov?.is_libur),
                                      })
                                    }
                                    className="px-2 py-1 bg-blue-50 text-blue-700 rounded font-bold"
                                  >
                                    Ubah
                                  </button>
                                  {ov && (
                                    <button
                                      onClick={() => handleDeleteOverride(ov.id)}
                                      className="px-2 py-1 bg-red-50 text-red-700 rounded font-bold"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL TAMBAH/EDIT JADWAL HIJRIYAH */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveForm}
            className="bg-white dark:bg-gray-800 rounded-3xl shadow-2xl max-w-2xl w-full p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-gray-900 dark:text-white">
                {form.id ? 'Edit Jadwal Hijriyah' : 'Tambah Jadwal Hijriyah'}
              </h2>
              <button type="button" onClick={() => setShowModal(false)} className="p-1.5 rounded-lg hover:bg-gray-100">
                <X size={18} />
              </button>
            </div>

            {!form.id && (
              <div className="flex flex-wrap gap-1.5">
                {QUICK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...EMPTY_FORM, ...tpl.patch }))}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">Nama Kegiatan</label>
                <input
                  required
                  value={form.nama_kegiatan}
                  onChange={(e) => setForm({ ...form, nama_kegiatan: e.target.value })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Bulan Hijriyah</label>
                <select
                  value={form.bulan_hijriyah}
                  onChange={(e) => setForm({ ...form, bulan_hijriyah: parseInt(e.target.value, 10) })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                >
                  <option value={0}>0. Setiap Bulan Hijriyah</option>
                  {NAMA_BULAN_HIJRIYAH_LATIN.map((n, i) => (
                    <option key={n} value={i + 1}>
                      {i + 1}. {n}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Bagian Waktu (Patokan Maghrib)</label>
                <select
                  value={form.waktu_bagian}
                  onChange={(e) => setForm({ ...form, waktu_bagian: e.target.value as any })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                >
                  <option value="malam">Malam (setelah Maghrib s/d 23:59)</option>
                  <option value="dini_hari">Dini hari (00:00 s/d 04:29)</option>
                  <option value="siang">Siang (04:30 s/d sebelum Maghrib)</option>
                  <option value="bebas">Bebas</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Pola Tanggal Hijriyah</label>
                <select
                  value={form.pola_tanggal}
                  onChange={(e) => setForm({ ...form, pola_tanggal: e.target.value as any })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                >
                  <option value="semua">Setiap tanggal (1–30)</option>
                  <option value="spesifik">Tanggal spesifik (contoh: 17 atau 1,10,17)</option>
                  <option value="rentang">Rentang tanggal (contoh: 1–20)</option>
                  <option value="ganjil">Tanggal ganjil (contoh: 21–30)</option>
                  <option value="genap">Tanggal genap</option>
                </select>
              </div>

              {form.pola_tanggal === 'spesifik' ? (
                <div>
                  <label className="block text-xs font-bold mb-1">Daftar Tanggal (pisah koma)</label>
                  <input
                    value={form.daftar_tanggal}
                    onChange={(e) => setForm({ ...form, daftar_tanggal: e.target.value })}
                    placeholder="21,23,25,27,29"
                    className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold mb-1">Tgl Mulai</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={form.tgl_mulai}
                      onChange={(e) => setForm({ ...form, tgl_mulai: parseInt(e.target.value, 10) || '' })}
                      className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Tgl Selesai</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={form.tgl_selesai}
                      onChange={(e) => setForm({ ...form, tgl_selesai: parseInt(e.target.value, 10) || '' })}
                      className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">Jam Mulai (WIB)</label>
                <input
                  type="time"
                  required
                  value={form.jam_mulai}
                  onChange={(e) => setForm({ ...form, jam_mulai: e.target.value })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Jam Selesai (WIB)</label>
                <input
                  type="time"
                  required
                  value={form.jam_selesai}
                  onChange={(e) => setForm({ ...form, jam_selesai: e.target.value })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Target Peserta &amp; Absensi</label>
                <select
                  value={form.target_tipe}
                  onChange={(e) => setForm({ ...form, target_tipe: e.target.value as any, target_id: '' })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                >
                  {Object.entries(TARGET_TIPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {form.target_tipe !== 'semua_santri' && form.target_tipe !== 'guru_only' && (
                <div>
                  <label className="block text-xs font-bold mb-1">Pilih Target Spesifik</label>
                  <select
                    required
                    value={form.target_id}
                    onChange={(e) => setForm({ ...form, target_id: e.target.value })}
                    className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                  >
                    <option value="">-- Pilih --</option>
                    {form.target_tipe === 'asrama' &&
                      options.asrama.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    {form.target_tipe === 'kamar' &&
                      options.kamar.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                    {form.target_tipe === 'kelas_madin' &&
                      options.kelas_madin.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                    {form.target_tipe === 'kelas_quran' &&
                      options.kelas_quran.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">Pengampu / Imam / Pemateri</label>
                <select
                  value={form.guru_id}
                  onChange={(e) => setForm({ ...form, guru_id: e.target.value ? parseInt(e.target.value, 10) : '' })}
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                >
                  <option value="">-- Opsional --</option>
                  {options.guru.map((g) => (
                    <option key={g.guru_id} value={g.guru_id}>
                      {g.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Tempat</label>
                <input
                  value={form.tempat}
                  onChange={(e) => setForm({ ...form, tempat: e.target.value })}
                  placeholder="Masjid Utama"
                  className="w-full border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">
                  Filter Hari Islam Opsional (contoh: Jumat — untuk malam berarti Kamis malam Jumat)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {HARI_OPTIONS.map((h) => {
                    const selected = form.filter_hari.split(',').map((x) => x.trim()).filter(Boolean);
                    const on = selected.includes(h);
                    return (
                      <button
                        key={h}
                        type="button"
                        onClick={() => {
                          const next = on ? selected.filter((x) => x !== h) : [...selected, h];
                          setForm({ ...form, filter_hari: next.join(',') });
                        }}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                          on
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700'
                        }`}
                      >
                        {h}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-gray-100 dark:border-gray-700 text-xs font-semibold">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.wajib_absen_santri}
                  onChange={(e) => setForm({ ...form, wajib_absen_santri: e.target.checked })}
                />
                Absen Santri
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.wajib_absen_guru}
                  onChange={(e) => setForm({ ...form, wajib_absen_guru: e.target.checked })}
                />
                Absen Guru
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.kirim_pengingat}
                  onChange={(e) => setForm({ ...form, kirim_pengingat: e.target.checked })}
                />
                Pengingat
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.lintas_maghrib}
                  onChange={(e) => setForm({ ...form, lintas_maghrib: e.target.checked })}
                />
                Lintas Maghrib
              </label>
              <label className="flex items-center gap-1.5 text-red-600">
                <input
                  type="checkbox"
                  checked={form.auto_alpha}
                  onChange={(e) => setForm({ ...form, auto_alpha: e.target.checked })}
                />
                Auto-Alpha
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-gray-100 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl border text-sm font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
