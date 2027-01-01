'use client';

import { useCallback, useEffect, useState } from 'react';
import { Moon, Plus, Trash2, RefreshCw, CheckCircle, AlertTriangle, Calendar, Clock } from 'lucide-react';
import {
  calculateMaghribTime,
  NAMA_BULAN_HIJRIYAH_LATIN,
  resolveHijriDate,
  type HijriAnchor,
  type ResolvedHijriDate,
} from '@/lib/hijriCore';

interface HijriCalendarSettingsCardProps {
  latPesantren: string;
  lngPesantren: string;
  hijriAutoMaghrib: boolean;
  hijriIhtiyathMenit: number;
  hijriMaghribFallback: string;
  hijriOffsetHari: number;
  onChange: (patch: {
    hijri_auto_maghrib?: boolean;
    hijri_ihtiyath_maghrib_menit?: number;
    hijri_maghrib_fallback?: string;
    hijri_offset_hari?: number;
  }) => void;
}

const SUMBER_LABELS: Record<string, string> = {
  isbat_kemenag: 'Isbat Kemenag RI',
  rukyat_pbnu: 'Rukyatul Hilal / PBNU',
  hisab_pesantren: 'Hisab Pesantren',
  manual: 'Penetapan Manual',
};

export default function HijriCalendarSettingsCard({
  latPesantren,
  lngPesantren,
  hijriAutoMaghrib,
  hijriIhtiyathMenit,
  hijriMaghribFallback,
  hijriOffsetHari,
  onChange,
}: HijriCalendarSettingsCardProps) {
  const [anchors, setAnchors] = useState<HijriAnchor[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingAnchor, setSavingAnchor] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formTahun, setFormTahun] = useState(1448);
  const [formBulan, setFormBulan] = useState(9); // Default Ramadhan
  const [formTanggal, setFormTanggal] = useState('');
  const [formSumber, setFormSumber] = useState<'isbat_kemenag' | 'rukyat_pbnu' | 'hisab_pesantren' | 'manual'>('isbat_kemenag');
  const [formCatatan, setFormCatatan] = useState('');

  const [testDate, setTestDate] = useState(() =>
    new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })
  );
  const [testTime, setTestTime] = useState('18:10');

  const fetchAnchors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/hijri/config', { cache: 'no-store' });
      const json = await res.json();
      if (json?.success) {
        setAnchors(json.config?.anchors || []);
        if (json.nowHijri?.tahunH) {
          setFormTahun((prev) => prev || json.nowHijri.tahunH);
        }
      }
    } catch {
      // Abaikan
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnchors();
  }, [fetchAnchors]);

  const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  const maghribLive = calculateMaghribTime({
    dateStr: todayStr,
    lat: latPesantren,
    lng: lngPesantren,
    autoMaghrib: hijriAutoMaghrib,
    ihtiyathMinutes: hijriIhtiyathMenit,
    fallbackTime: hijriMaghribFallback,
  });

  const liveNow: ResolvedHijriDate = resolveHijriDate({
    lat: latPesantren,
    lng: lngPesantren,
    autoMaghrib: hijriAutoMaghrib,
    ihtiyathMinutes: hijriIhtiyathMenit,
    fallbackMaghrib: hijriMaghribFallback,
    offsetHari: hijriOffsetHari,
    anchors,
  });

  const testResolved: ResolvedHijriDate = resolveHijriDate({
    dateStr: testDate,
    timeStr: testTime,
    lat: latPesantren,
    lng: lngPesantren,
    autoMaghrib: hijriAutoMaghrib,
    ihtiyathMinutes: hijriIhtiyathMenit,
    fallbackMaghrib: hijriMaghribFallback,
    offsetHari: hijriOffsetHari,
    anchors,
  });

  const handleSaveAnchor = async () => {
    if (!formTanggal || !/^\d{4}-\d{2}-\d{2}$/.test(formTanggal)) {
      setMsg({ type: 'error', text: 'Pilih tanggal Masehi untuk siang hari ke-1 bulan tersebut.' });
      return;
    }
    setSavingAnchor(true);
    setMsg(null);
    try {
      const res = await fetch('/api/hijri/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tahun_hijriyah: formTahun,
          bulan_hijriyah: formBulan,
          tanggal_masehi_mulai: formTanggal,
          sumber: formSumber,
          catatan: formCatatan,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setMsg({ type: 'success', text: json.message });
        setFormCatatan('');
        await fetchAnchors();
      } else {
        setMsg({ type: 'error', text: json.error || 'Gagal menyimpan anchor.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Kesalahan jaringan saat menyimpan anchor.' });
    } finally {
      setSavingAnchor(false);
    }
  };

  const handleDeleteAnchor = async (id?: number) => {
    if (!id || !window.confirm('Hapus penetapan awal bulan ini?')) return;
    setMsg(null);
    try {
      const res = await fetch(`/api/hijri/config?id=${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        setMsg({ type: 'success', text: json.message });
        await fetchAnchors();
      } else {
        setMsg({ type: 'error', text: json.error || 'Gagal menghapus anchor.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Kesalahan jaringan saat menghapus anchor.' });
    }
  };

  return (
    <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-600 space-y-5">
      <div className="text-center sm:text-left">
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1.5 sm:gap-2">
          <Moon size={22} className="text-emerald-600 shrink-0" />
          <span>Kalender Hijriyah &amp; Waktu Maghrib Otomatis</span>
        </h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
          Pergantian tanggal Hijriyah otomatis berlangsung tepat setelah waktu Maghrib sesuai koordinat{' '}
          <code className="font-mono text-emerald-700 dark:text-emerald-300">lat_pesantren</code> /{' '}
          <code className="font-mono text-emerald-700 dark:text-emerald-300">lng_pesantren</code>.
        </p>
      </div>

      {/* Dua kartu sejajar presisi: Maghrib Hari Ini & Status Tanggal Hijriyah Saat Ini */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800 flex flex-col items-center justify-center text-center gap-1">
          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            Maghrib Hari Ini ({todayStr})
          </div>
          <div className="text-xl font-black text-emerald-800 dark:text-emerald-200 flex items-center justify-center gap-1.5">
            <Clock size={18} />
            {maghribLive.timeStr} WIB
          </div>
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
            {maghribLive.source === 'astronomical'
              ? `Astronomis lokal (ihtiyath ${hijriIhtiyathMenit >= 0 ? '+' : ''}${hijriIhtiyathMenit} mnt)`
              : `Fallback manual${maghribLive.error ? ` — ${maghribLive.error}` : ''}`}
          </div>
        </div>

        {/* Ringkasan status saat ini — 3 baris rapi */}
        <div className="min-w-0 overflow-hidden p-4 rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/40 dark:to-teal-950/30 border border-emerald-200/80 dark:border-emerald-800/60 flex flex-col justify-between gap-2 text-center">
          {/* Baris 1: Judul & waktu saat ini */}
          <div className="text-[11px] sm:text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            Status Tanggal Hijriyah Saat Ini ({liveNow.jamWib} WIB | {liveNow.waktuLabel})
          </div>

          {/* Baris 2: Kiri Latin, Kanan Arab Hijriyah (lebih tebal) */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-1 sm:gap-x-3 sm:gap-y-0.5 min-w-0">
            <div className="text-xs sm:text-[13px] font-medium text-gray-700 dark:text-gray-200 sm:text-left">
              {liveNow.formattedMalamLatin}
            </div>
            <div
              className="text-base font-bold text-gray-900 dark:text-white leading-snug sm:text-right"
              dir="rtl"
              style={{ fontFamily: '"Amiri", "Cairo", "Noto Naskh Arabic", serif' }}
            >
              {liveNow.formattedFullArab}
            </div>
          </div>

          {/* Baris 3: Sumber rata tengah */}
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/80 dark:bg-gray-800 border border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 self-center whitespace-nowrap">
            Sumber: {liveNow.sumberKalender === 'anchor' ? SUMBER_LABELS[liveNow.anchorSumber || 'manual'] || 'Anchor Resmi' : 'Ummul Qura + Offset'}
          </span>
        </div>
      </div>

      {/* Parameter Maghrib & Offset */}
      <div className="space-y-4">
        {/* Baris 1 tersendiri: Hitung Maghrib Otomatis penuh kiri-kanan */}
        <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:gap-y-0.5">
          <label className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 block text-sm font-bold text-gray-700 dark:text-gray-200">
            Hitung Maghrib Otomatis
          </label>
          <p className="col-start-1 row-start-2 text-[11px] text-gray-500">
            Sinkron dengan koordinat pesantren di atas
          </p>
          <div className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2 flex items-center gap-2 sm:gap-2.5 shrink-0">
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={hijriAutoMaghrib}
                onChange={(e) => onChange({ hijri_auto_maghrib: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600" />
            </label>
            <span className={`text-xs font-bold ${hijriAutoMaghrib ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`}>
              {hijriAutoMaghrib ? 'Aktif' : 'Manual'}
            </span>
          </div>
        </div>

        {/* Baris 2 tersendiri: 3 kartu parameter berdampingan penuh kiri-kanan */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col justify-between">
            <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
              Koreksi Ihtiyath Maghrib (Menit)
            </label>
            <input
              type="number"
              min={-15}
              max={15}
              value={hijriIhtiyathMenit}
              onChange={(e) => onChange({ hijri_ihtiyath_maghrib_menit: parseInt(e.target.value, 10) || 0 })}
              className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-sm font-bold"
            />
            <p className="text-[10px] text-gray-500 mt-1">Default Kemenag: +2 menit</p>
          </div>

          <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col justify-between">
            <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
              Jam Maghrib Fallback (WIB)
            </label>
            <input
              type="text"
              value={hijriMaghribFallback}
              onChange={(e) => onChange({ hijri_maghrib_fallback: e.target.value })}
              placeholder="18:00"
              className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-sm font-bold"
            />
            <p className="text-[10px] text-gray-500 mt-1">Dipakai jika koordinat kosong/mode manual</p>
          </div>

          <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col justify-between">
            <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
              Offset Fallback Ummul Qura (Hari)
            </label>
            <select
              value={hijriOffsetHari}
              onChange={(e) => onChange({ hijri_offset_hari: parseInt(e.target.value, 10) || 0 })}
              className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-sm font-bold"
            >
              <option value={-2}>-2 hari</option>
              <option value={-1}>-1 hari</option>
              <option value={0}>0 hari (standar)</option>
              <option value={1}>+1 hari</option>
              <option value={2}>+2 hari</option>
            </select>
            <p className="text-[10px] text-gray-500 mt-1">Hanya aktif jika anchor bulan belum diisi</p>
          </div>
        </div>
      </div>

      {/* Penetapan Awal Bulan (Anchor Isbat / Rukyat) */}
      <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 space-y-4">
        <div className="space-y-1">
          <div className="flex items-start sm:items-center justify-between gap-2">
            <h3 className="font-bold text-sm text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2 min-w-0 leading-snug">
              <Calendar size={16} className="text-emerald-600 inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
              Penetapan Awal Bulan Resmi (Isbat / Rukyat)
            </h3>
            <button
              type="button"
              onClick={fetchAnchors}
              className="p-2 rounded-lg border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0"
              title="Muat ulang daftar anchor"
              aria-label="Muat ulang daftar anchor"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
            Masukkan tanggal Masehi untuk <strong>siang hari ke-1</strong> (malam ke-1 otomatis dimulai pada Maghrib hari sebelumnya).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <input
            type="number"
            value={formTahun}
            onChange={(e) => setFormTahun(parseInt(e.target.value, 10) || 1448)}
            placeholder="Tahun H"
            className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-sm font-semibold"
          />
          <select
            value={formBulan}
            onChange={(e) => setFormBulan(parseInt(e.target.value, 10))}
            className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-sm font-semibold"
          >
            {NAMA_BULAN_HIJRIYAH_LATIN.map((nama, idx) => (
              <option key={nama} value={idx + 1}>
                {idx + 1}. {nama}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={formTanggal}
            onChange={(e) => setFormTanggal(e.target.value)}
            className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-sm font-semibold"
          />
          <select
            value={formSumber}
            onChange={(e) => setFormSumber(e.target.value as any)}
            className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-sm font-semibold"
          >
            <option value="isbat_kemenag">Isbat Kemenag RI</option>
            <option value="rukyat_pbnu">Rukyatul Hilal / PBNU</option>
            <option value="hisab_pesantren">Hisab Pesantren</option>
            <option value="manual">Manual</option>
          </select>
          <button
            type="button"
            onClick={handleSaveAnchor}
            disabled={savingAnchor}
            className="flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-sm px-4 py-2 rounded-lg transition-colors"
          >
            <Plus size={15} />
            {savingAnchor ? 'Menyimpan...' : 'Simpan Anchor'}
          </button>
        </div>
        <input
          type="text"
          value={formCatatan}
          onChange={(e) => setFormCatatan(e.target.value)}
          placeholder="Catatan opsional (contoh: Sesuai keputusan sidang isbat Ramadhan 1448 H)"
          className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-xs"
        />

        {msg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              msg.type === 'success'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200'
            }`}
          >
            {msg.type === 'success' ? <CheckCircle size={15} /> : <AlertTriangle size={15} />}
            {msg.text}
          </div>
        )}

        {anchors.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-gray-200/70 dark:bg-gray-800 text-gray-700 dark:text-gray-300">
                  <th className="px-3 py-2 text-left rounded-l-lg">Bulan Hijriyah</th>
                  <th className="px-3 py-2 text-left">1 Bulan H (Siang Masehi)</th>
                  <th className="px-3 py-2 text-left">Sumber</th>
                  <th className="px-3 py-2 text-left">Catatan</th>
                  <th className="px-3 py-2 text-right rounded-r-lg">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {anchors.map((a) => (
                  <tr key={a.id} className="border-t border-gray-200 dark:border-gray-700">
                    <td className="px-3 py-2 font-bold text-gray-900 dark:text-gray-100">
                      1 {NAMA_BULAN_HIJRIYAH_LATIN[(a.bulan_hijriyah || 1) - 1]} {a.tahun_hijriyah} H
                    </td>
                    <td className="px-3 py-2 font-mono">{a.tanggal_masehi_mulai}</td>
                    <td className="px-3 py-2">{SUMBER_LABELS[a.sumber || 'manual'] || a.sumber}</td>
                    <td className="px-3 py-2 text-gray-500">{a.catatan || '—'}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteAnchor(a.id)}
                        className="text-red-600 hover:text-red-700 p-1 rounded hover:bg-red-50 dark:hover:bg-red-900/30"
                        title="Hapus anchor"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-gray-500 italic">
            {loading
              ? 'Memuat daftar anchor...'
              : 'Belum ada anchor khusus. Sistem saat ini memakai kalender Ummul Qura + offset hari.'}
          </p>
        )}
      </div>

      {/* Simulator Uji Tanggal & Jam */}
      <div className="p-4 bg-blue-50/70 dark:bg-blue-950/20 rounded-xl border border-blue-200/80 dark:border-blue-800/60 space-y-2.5">
        <div className="text-xs font-bold text-blue-900 dark:text-blue-200">
          Simulator Uji Pergantian Tanggal Maghrib
        </div>
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
          <input
            type="date"
            value={testDate}
            onChange={(e) => setTestDate(e.target.value)}
            className="bg-white dark:bg-gray-800 border border-blue-200 dark:border-blue-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-center sm:text-left"
          />
          <input
            type="time"
            value={testTime}
            onChange={(e) => setTestTime(e.target.value)}
            className="bg-white dark:bg-gray-800 border border-blue-200 dark:border-blue-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-center sm:text-left"
          />
          <div className="w-full sm:w-auto text-xs text-blue-900 dark:text-blue-100 font-semibold">
            → {testResolved.formattedMalamLatin} ({testResolved.hariLabelPesantren}, Maghrib{' '}
            {testResolved.maghribTime} WIB, {testResolved.waktuLabel})
          </div>
        </div>
      </div>

      <p className="text-[11px] text-amber-700 dark:text-amber-300">
        * Jangan lupa tekan tombol pop up <strong>Simpan Pengaturan</strong> yang melayang atau di bagian bawah halaman setelah mengubah toggle otomatis, ihtiyath, fallback, atau offset.
      </p>
    </div>
  );
}
