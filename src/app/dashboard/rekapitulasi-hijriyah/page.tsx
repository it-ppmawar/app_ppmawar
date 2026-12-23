'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Moon, Calendar, RefreshCw, ArrowLeft, Users } from 'lucide-react';
import { NAMA_BULAN_HIJRIYAH_LATIN, NAMA_BULAN_HIJRIYAH_ARAB } from '@/lib/hijriCore';

interface RekapRow {
  id: number;
  identifier: string;
  nama: string;
  hadir: number;
  izin: number;
  sakit: number;
  alpha: number;
}

interface TrendRow {
  tanggal: string;
  tanggal_hijriyah: string;
  hadir: number;
  izin: number;
  sakit: number;
  alpha: number;
  total: number;
}

export default function RekapitulasiHijriyahPage() {
  const [modeFilter, setModeFilter] = useState<'hijriyah' | 'masehi'>('hijriyah');
  const [tahunH, setTahunH] = useState(1448);
  const [bulanH, setBulanH] = useState(9);
  const [tglDari, setTglDari] = useState('');
  const [tglSampai, setTglSampai] = useState('');
  const [jadwalId, setJadwalId] = useState('all');
  const [jadwalOptions, setJadwalOptions] = useState<Array<{ id: number; nama_kegiatan: string }>>([]);

  const [rows, setRows] = useState<RekapRow[]>([]);
  const [trend, setTrend] = useState<TrendRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/jadwal/hijriyah?bulan=all', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setJadwalOptions(d.data || []);
          if (d.nowHijri?.tahunH) setTahunH(d.nowHijri.tahunH);
          if (d.nowHijri?.bulanH) setBulanH(d.nowHijri.bulanH);
        }
      })
      .catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ tipe: 'hijriyah', target_id: jadwalId });
      if (modeFilter === 'hijriyah') {
        qs.set('tahun_hijriyah', String(tahunH));
        qs.set('bulan_hijriyah', String(bulanH));
      } else {
        if (!tglDari || !tglSampai) {
          setError('Isi rentang tanggal Masehi terlebih dahulu.');
          setLoading(false);
          return;
        }
        qs.set('tanggal_dari', tglDari);
        qs.set('tanggal_sampai', tglSampai);
      }

      const res = await fetch(`/api/rekapitulasi?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success) {
        setRows(json.data || []);
        setTrend(json.trend || []);
      } else {
        setError(json.error || 'Gagal memuat rekapitulasi Hijriyah.');
      }
    } catch {
      setError('Kesalahan jaringan.');
    } finally {
      setLoading(false);
    }
  }, [modeFilter, tahunH, bulanH, tglDari, tglSampai, jadwalId]);

  useEffect(() => {
    if (modeFilter === 'hijriyah') loadData();
  }, [modeFilter, tahunH, bulanH, jadwalId, loadData]);

  const totalHadir = rows.reduce((s, r) => s + Number(r.hadir || 0), 0);
  const totalIzin = rows.reduce((s, r) => s + Number(r.izin || 0), 0);
  const totalSakit = rows.reduce((s, r) => s + Number(r.sakit || 0), 0);
  const totalAlpha = rows.reduce((s, r) => s + Number(r.alpha || 0), 0);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20">
      <div className="rounded-3xl bg-gradient-to-br from-emerald-700 to-teal-900 text-white p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            href="/dashboard/jadwal-hijriyah"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-100 hover:text-white mb-2"
          >
            <ArrowLeft size={14} /> Kembali ke Jadwal Hijriyah
          </Link>
          <h1 className="text-2xl font-black flex items-center gap-2">
            <Moon size={22} /> Rekapitulasi Absensi Hijriyah
          </h1>
          <p className="text-xs text-emerald-100 mt-1">
            Filter berdasarkan Bulan Hijriyah (mis. Ramadhan {tahunH} H) atau rentang tanggal Masehi.
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-sm border border-gray-100 dark:border-gray-700 flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 text-xs font-bold">
          <button
            onClick={() => setModeFilter('hijriyah')}
            className={`px-3 py-2 ${modeFilter === 'hijriyah' ? 'bg-emerald-600 text-white' : 'bg-gray-50 dark:bg-gray-900'}`}
          >
            Per Bulan Hijriyah
          </button>
          <button
            onClick={() => setModeFilter('masehi')}
            className={`px-3 py-2 ${modeFilter === 'masehi' ? 'bg-emerald-600 text-white' : 'bg-gray-50 dark:bg-gray-900'}`}
          >
            Rentang Masehi
          </button>
        </div>

        {modeFilter === 'hijriyah' ? (
          <>
            <input
              type="number"
              value={tahunH}
              onChange={(e) => setTahunH(parseInt(e.target.value, 10) || 1448)}
              className="w-24 border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2 text-sm font-bold"
            />
            <select
              value={bulanH}
              onChange={(e) => setBulanH(parseInt(e.target.value, 10))}
              className="border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2 text-sm font-bold"
            >
              {NAMA_BULAN_HIJRIYAH_LATIN.map((n, i) => (
                <option key={n} value={i + 1}>
                  {i + 1}. {n} ({NAMA_BULAN_HIJRIYAH_ARAB[i]})
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            <input
              type="date"
              value={tglDari}
              onChange={(e) => setTglDari(e.target.value)}
              className="border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2 text-sm"
            />
            <span className="text-xs text-gray-400">s/d</span>
            <input
              type="date"
              value={tglSampai}
              onChange={(e) => setTglSampai(e.target.value)}
              className="border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2 text-sm"
            />
          </>
        )}

        <select
          value={jadwalId}
          onChange={(e) => setJadwalId(e.target.value)}
          className="border dark:border-gray-600 dark:bg-gray-900 rounded-xl px-3 py-2 text-sm font-semibold"
        >
          <option value="all">Semua Kegiatan Hijriyah</option>
          {jadwalOptions.map((j) => (
            <option key={j.id} value={String(j.id)}>
              {j.nama_kegiatan}
            </option>
          ))}
        </select>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Tampilkan
        </button>
      </div>

      {/* Ringkasan Angka */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Hadir', value: totalHadir, color: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800' },
          { label: 'Izin', value: totalIzin, color: 'text-blue-700 bg-blue-50 border-blue-200 dark:bg-blue-950/30 dark:text-blue-300 dark:border-blue-800' },
          { label: 'Sakit', value: totalSakit, color: 'text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800' },
          { label: 'Alpha', value: totalAlpha, color: 'text-red-700 bg-red-50 border-red-200 dark:bg-red-950/30 dark:text-red-300 dark:border-red-800' },
        ].map((s) => (
          <div key={s.label} className={`rounded-2xl p-4 border ${s.color}`}>
            <div className="text-xs font-bold uppercase opacity-80">{s.label}</div>
            <div className="text-2xl font-black mt-1">{s.value}</div>
          </div>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
          {error}
        </div>
      )}

      {/* Tabel Santri */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
        <div className="p-4 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2 font-bold text-sm">
          <Users size={16} className="text-emerald-600" /> Rekap Kehadiran Santri ({rows.length} santri)
        </div>
        {rows.length === 0 ? (
          <div className="p-10 text-center text-gray-400 text-sm">
            {loading ? 'Memuat data...' : 'Belum ada catatan absensi Hijriyah pada periode ini.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 dark:bg-gray-900 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3 text-left">NIS</th>
                  <th className="px-4 py-3 text-left">Nama Santri</th>
                  <th className="px-4 py-3 text-center">Hadir</th>
                  <th className="px-4 py-3 text-center">Izin</th>
                  <th className="px-4 py-3 text-center">Sakit</th>
                  <th className="px-4 py-3 text-center">Alpha</th>
                  <th className="px-4 py-3 text-center">% Hadir</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const tot = Number(r.hadir) + Number(r.izin) + Number(r.sakit) + Number(r.alpha);
                  const pct = tot > 0 ? Math.round((Number(r.hadir) / tot) * 100) : 0;
                  return (
                    <tr key={r.id} className="border-t border-gray-100 dark:border-gray-700">
                      <td className="px-4 py-2.5 font-mono text-gray-500">{r.identifier}</td>
                      <td className="px-4 py-2.5 font-bold">{r.nama}</td>
                      <td className="px-4 py-2.5 text-center font-bold text-emerald-700">{r.hadir}</td>
                      <td className="px-4 py-2.5 text-center font-bold text-blue-700">{r.izin}</td>
                      <td className="px-4 py-2.5 text-center font-bold text-amber-700">{r.sakit}</td>
                      <td className="px-4 py-2.5 text-center font-bold text-red-700">{r.alpha}</td>
                      <td className="px-4 py-2.5 text-center font-black">{pct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Tren Harian */}
      {trend.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
          <div className="p-4 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2 font-bold text-sm">
            <Calendar size={16} className="text-emerald-600" /> Rekap Harian (Masehi &amp; Hijriyah)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 dark:bg-gray-900 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-2.5 text-left">Tanggal Masehi</th>
                  <th className="px-4 py-2.5 text-left">Tanggal Hijriyah</th>
                  <th className="px-4 py-2.5 text-center">H</th>
                  <th className="px-4 py-2.5 text-center">I</th>
                  <th className="px-4 py-2.5 text-center">S</th>
                  <th className="px-4 py-2.5 text-center">A</th>
                </tr>
              </thead>
              <tbody>
                {trend.map((t) => (
                  <tr key={t.tanggal} className="border-t border-gray-100 dark:border-gray-700">
                    <td className="px-4 py-2 font-mono">{t.tanggal}</td>
                    <td className="px-4 py-2 font-bold text-emerald-700 dark:text-emerald-300">
                      {t.tanggal_hijriyah}
                    </td>
                    <td className="px-4 py-2 text-center font-bold">{t.hadir}</td>
                    <td className="px-4 py-2 text-center font-bold">{t.izin}</td>
                    <td className="px-4 py-2 text-center font-bold">{t.sakit}</td>
                    <td className="px-4 py-2 text-center font-bold">{t.alpha}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
