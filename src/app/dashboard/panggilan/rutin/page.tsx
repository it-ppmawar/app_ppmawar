'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Plus,
  Pencil,
  Trash2,
  Play,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  CalendarDays,
  Download,
  Save,
  Volume2,
  X,
  Loader2,
  Radio,
  Sparkles,
  History,
  Settings2,
} from 'lucide-react';
import {
  ALL_BELL_TARGET_ROLES,
  BahasaBell,
  BELL_BAHASA_OPTIONS,
  BELL_TARGET_ROLE_OPTIONS,
  BellAutoSyncConfig,
  BellDefaultKind,
  BellRoutineRecord,
  BellScheduleTipe,
  BellTargetRole,
  buildCombinedTtsText,
  cancelBellTtsSequencePreviewWeb,
  DEFAULT_BELL_AUTO_SYNC_CONFIG,
  getAutoSyncTextsForLang,
  getBellBahasaLabel,
  getBellDefaultTexts,
  getBellRoutineDefaultText,
  getNadaBelLabel,
  HARI_BELL,
  isAnyDefaultRoutineText,
  JenisSuaraBell,
  MODE_SUARA_OPTIONS,
  ModeSuaraId,
  NADA_BEL_OPTIONS,
  NadaBelId,
  parseTtsSegments,
  playBellChimeWeb,
  playBellTtsPreviewWeb,
  playBellTtsSequencePreviewWeb,
  renderBellTemplate,
  sanitizeBahasaList,
  stopBellTtsPreviewWeb,
  TtsPreviewMeta,
  TtsSegment,
} from '@/lib/panggilan/bellChimes';
import MultiBahasaPicker from '@/components/panggilan/MultiBahasaPicker';

interface ImportCandidate {
  key: string;
  tipe: 'madin' | 'quran' | 'kegiatan';
  label_tipe: string;
  event: 'mulai' | 'selesai';
  jam: string;
  hari: string[];
  kelas_list: string[];
  jumlah_kelas: number;
  suggested_label: string;
  suggested_text: string;
  suggested_nada: NadaBelId;
  already_exists?: boolean;
}

interface TodayEntry {
  rutin_key: string;
  sumber: 'custom' | 'auto';
  label: string;
  tanggal: string;
  jam: string;
  mode_suara: ModeSuaraId;
  nada_bel: NadaBelId;
  teks_panggilan: string;
  kirim_toa: boolean;
  kirim_push: boolean;
  target_asrama: string[];
  target_roles: BellTargetRole[];
}

interface BellLogItem {
  id: number;
  rutin_key: string;
  tanggal: string;
  jam: string;
  label: string;
  sumber: string;
  nada_bel: NadaBelId;
  mode_suara: ModeSuaraId;
  teks_panggilan: string;
  target_asrama_list: string[];
  target_roles: BellTargetRole[];
  toa_inserted: number;
  push_sent: number;
  push_targeted: number;
  executed_at_str: string;
  executed_at_iso?: string | null;
}

const DEFAULT_FORM: Omit<BellRoutineRecord, 'id'> = {
  label: '',
  jam: '07:00',
  hari: [],
  aktif: true,
  sumber: 'custom',
  ikuti_mode_libur: true,
  mode_suara: 'bell_and_tts',
  nada_bel: 'madrasah_klasik',
  teks_panggilan: getBellRoutineDefaultText('id', 'masuk'),
  bahasa: 'id',
  jenis_suara: 'pria',
  pengulangan: 1,
  volume: 1.0,
  rate: 0.88,
  target_asrama: [],
  kirim_toa: true,
  kirim_push: true,
  target_roles: [...ALL_BELL_TARGET_ROLES],
  urutan: 0,
};

const DEFAULT_KIND_OPTIONS: Array<{ id: BellDefaultKind; label: string }> = [
  { id: 'masuk', label: 'Masuk' },
  { id: 'selesai', label: 'Selesai' },
  { id: 'pengingat', label: 'Pengingat' },
];

export default function BellRutinPage() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [canManage, setCanManage] = useState(false);

  const [activeTab, setActiveTab] = useState<'rutin' | 'autosync' | 'today'>('rutin');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [previewingNada, setPreviewingNada] = useState<string | null>(null);
  const [previewingTts, setPreviewingTts] = useState<string | null>(null);
  const [lastTtsMeta, setLastTtsMeta] = useState<TtsPreviewMeta | null>(null);

  const [routines, setRoutines] = useState<BellRoutineRecord[]>([]);
  const [autoSync, setAutoSync] = useState<BellAutoSyncConfig>(DEFAULT_BELL_AUTO_SYNC_CONFIG);
  const [todaySchedule, setTodaySchedule] = useState<TodayEntry[]>([]);
  const [logs, setLogs] = useState<BellLogItem[]>([]);
  const [asramaList, setAsramaList] = useState<string[]>([]);
  const [nowWib, setNowWib] = useState<{ tanggal: string; jam: string; hari: string }>({
    tanggal: '',
    jam: '',
    hari: '',
  });
  const [modeLibur, setModeLibur] = useState(false);
  const [scheduleVersion, setScheduleVersion] = useState('1');

  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Form Modal
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<Omit<BellRoutineRecord, 'id'>>(DEFAULT_FORM);
  const [formDefaultKind, setFormDefaultKind] = useState<BellDefaultKind>('masuk');
  const [formBahasaList, setFormBahasaList] = useState<BahasaBell[]>(['id']);
  const [formSegmentTexts, setFormSegmentTexts] = useState<Partial<Record<BahasaBell, string>>>({});

  // Strip preview multi-language state
  const [stripBahasaList, setStripBahasaList] = useState<BahasaBell[]>(['id']);

  // Active language tab inside each Auto-Sync type card when multi-language is active
  const [autoCardLang, setAutoCardLang] = useState<Record<BellScheduleTipe, BahasaBell>>({
    madin: 'id',
    quran: 'id',
    kegiatan: 'id',
  });

  // Import Modal
  const [showImport, setShowImport] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [selectedImportKeys, setSelectedImportKeys] = useState<string[]>([]);
  const [importModeSuara, setImportModeSuara] = useState<ModeSuaraId>('bell_and_tts');
  const [importOverrideNada, setImportOverrideNada] = useState<string>('');
  const [importBahasaList, setImportBahasaList] = useState<BahasaBell[]>(['id']);
  const [importJenisSuara, setImportJenisSuara] = useState<JenisSuaraBell>('pria');
  const [importTargetRoles, setImportTargetRoles] = useState<BellTargetRole[]>([...ALL_BELL_TARGET_ROLES]);

  const showSuccess = (msg: string) => {
    setErrorMsg('');
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg((prev) => (prev === msg ? '' : prev)), 4500);
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/panggilan/rutin?t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Gagal memuat jadwal bell');
        return;
      }
      setRoutines(data.routines || []);
      setAutoSync(data.auto_sync || DEFAULT_BELL_AUTO_SYNC_CONFIG);
      setTodaySchedule(data.today_schedule || []);
      setLogs(data.logs || []);
      setAsramaList(data.asrama_list || []);
      setNowWib(data.now_wib || { tanggal: '', jam: '', hari: '' });
      setModeLibur(Boolean(data.mode_libur));
      setScheduleVersion(String(data.schedule_version || '1'));
      setCanManage(Boolean(data.can_manage));
    } catch {
      setErrorMsg('Koneksi bermasalah saat memuat data bell');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) {
          router.replace('/dashboard');
          return;
        }
        const role = String(d.user?.role || '').toLowerCase();
        const allowed =
          role === 'admin' ||
          role === 'staff' ||
          role.includes('pengasuh') ||
          role.includes('petugas_panggilan') ||
          Boolean(d.user?.is_pengasuh || d.user?.isPengasuh);
        if (!allowed) {
          router.replace('/dashboard/panggilan');
          return;
        }
        setAuthChecked(true);
        fetchAll();
      })
      .catch(() => router.replace('/dashboard'));
  }, [router, fetchAll]);

  useEffect(() => {
    return () => cancelBellTtsSequencePreviewWeb();
  }, []);

  const handlePreviewChime = async (nada: NadaBelId, key?: string) => {
    const k = key || nada;
    if (previewingNada) return;
    setPreviewingNada(k);
    try {
      await playBellChimeWeb(nada, 0.9);
    } finally {
      setPreviewingNada(null);
    }
  };

  const handlePreviewTts = async (
    params: {
      text: string;
      bahasa?: BahasaBell;
      jenisSuara?: JenisSuaraBell;
      nadaBel?: NadaBelId;
      modeSuara?: ModeSuaraId;
      volume?: number;
      rate?: number;
    },
    key: string
  ) => {
    if (previewingTts === key) {
      stopBellTtsPreviewWeb();
      setPreviewingTts(null);
      return;
    }
    setPreviewingTts(key);
    setLastTtsMeta(null);
    try {
      await playBellTtsPreviewWeb({
        ...params,
        onTtsMeta: (meta) => setLastTtsMeta(meta),
      });
    } catch (err: any) {
      if (err?.isFiltered) {
        setErrorMsg(err.message || 'Teks mengandung kata yang tidak pantas.');
      }
    } finally {
      setPreviewingTts((prev) => (prev === key ? null : prev));
    }
  };

  const handlePreviewSequence = async (
    params: {
      segments: TtsSegment[];
      jenisSuara?: JenisSuaraBell;
      nadaBel?: NadaBelId;
      modeSuara?: ModeSuaraId;
      volume?: number;
      rate?: number;
    },
    key: string
  ) => {
    if (previewingTts === key) {
      cancelBellTtsSequencePreviewWeb();
      setPreviewingTts(null);
      return;
    }
    setPreviewingTts(key);
    setLastTtsMeta(null);
    try {
      await playBellTtsSequencePreviewWeb({
        ...params,
        onTtsMeta: (meta) => setLastTtsMeta(meta),
      });
    } catch (err: any) {
      if (err?.isFiltered) {
        setErrorMsg(err.message || 'Teks mengandung kata yang tidak pantas.');
      }
    } finally {
      setPreviewingTts((prev) => (prev === key ? null : prev));
    }
  };

  const applyAutoSyncLanguageDefaults = (bahasa: BahasaBell, onlyType?: BellScheduleTipe) => {
    if (onlyType) {
      const defaults = getBellDefaultTexts(onlyType, bahasa);
      setAutoSync((p) => ({
        ...p,
        [onlyType]: {
          ...p[onlyType],
          ...(p.bahasa === bahasa ? defaults : {}),
          teks_per_bahasa: {
            ...(p[onlyType].teks_per_bahasa || {}),
            [bahasa]: defaults,
          },
        },
      }));
      showSuccess(`Format default ${getBellBahasaLabel(bahasa)} dimuat untuk ${onlyType === 'madin' ? 'Madin' : onlyType === 'quran' ? "Al-Qur'an" : 'Kegiatan'}.`);
      return;
    }
    setAutoSync((p) => {
      const prevOrder = sanitizeBahasaList(p.bahasa_list, p.bahasa);
      const nextOrder = prevOrder.includes(bahasa) ? prevOrder : [...prevOrder];
      const nextCard = (tipe: BellScheduleTipe) => {
        const defaults = getBellDefaultTexts(tipe, bahasa);
        return {
          ...p[tipe],
          ...(nextOrder.length === 1 || p.bahasa === bahasa ? defaults : {}),
          teks_per_bahasa: {
            ...(p[tipe].teks_per_bahasa || {}),
            [bahasa]: defaults,
          },
        };
      };
      return {
        ...p,
        bahasa: nextOrder.length === 1 ? bahasa : p.bahasa,
        bahasa_list: nextOrder.length === 1 ? [bahasa] : nextOrder,
        madin: nextCard('madin'),
        quran: nextCard('quran'),
        kegiatan: nextCard('kegiatan'),
      };
    });
    showSuccess(`Format default ${getBellBahasaLabel(bahasa)} diterapkan ke Madin, Al-Qur'an & Kegiatan.`);
  };

  const getFormSegments = (): TtsSegment[] => {
    if (formBahasaList.length <= 1) {
      const lang = formBahasaList[0] || form.bahasa;
      const txt = form.teks_panggilan.trim();
      return txt ? [{ bahasa: lang, teks: txt }] : [];
    }
    return formBahasaList
      .map((lang) => ({
        bahasa: lang,
        teks: String(formSegmentTexts[lang] || '').trim(),
      }))
      .filter((s) => s.teks.length > 0);
  };

  const buildFormPayload = (): Omit<BellRoutineRecord, 'id'> => {
    const segs = getFormSegments();
    return {
      ...form,
      bahasa: formBahasaList[0] || form.bahasa,
      teks_panggilan: buildCombinedTtsText(segs, form.teks_panggilan.trim()),
      segmen_tts: segs.length > 1 ? segs : [],
    };
  };

  const handleFormBahasaListChange = (next: BahasaBell[]) => {
    const prevLen = formBahasaList.length;
    const prevFirst = formBahasaList[0] || form.bahasa;
    setFormBahasaList(next);
    setFormSegmentTexts((prev) => {
      const copy = { ...prev };
      if (prevLen === 1 && next.length > 1) {
        copy[prevFirst] = form.teks_panggilan || getBellRoutineDefaultText(prevFirst, formDefaultKind);
      }
      for (const lang of next) {
        if (!copy[lang] || !String(copy[lang]).trim()) {
          copy[lang] = getBellRoutineDefaultText(lang, formDefaultKind);
        }
      }
      return copy;
    });
    if (next.length > 1 && prevLen === 1) {
      setForm((prev) => ({ ...prev, bahasa: next[0], pengulangan: 1 }));
    } else if (next.length === 1) {
      const only = next[0];
      const nextText = formSegmentTexts[only] || (isAnyDefaultRoutineText(form.teks_panggilan) ? getBellRoutineDefaultText(only, formDefaultKind) : form.teks_panggilan);
      setForm((prev) => ({ ...prev, bahasa: only, teks_panggilan: nextText }));
    } else {
      setForm((prev) => ({ ...prev, bahasa: next[0] }));
    }
  };

  const openCreateForm = () => {
    setEditingId(null);
    setFormDefaultKind('masuk');
    setFormBahasaList(['id']);
    setFormSegmentTexts({ id: getBellRoutineDefaultText('id', 'masuk') });
    setForm({ ...DEFAULT_FORM, hari: [], target_asrama: [], target_roles: [...ALL_BELL_TARGET_ROLES] });
    setShowForm(true);
  };

  const openEditForm = (rec: BellRoutineRecord) => {
    setEditingId(rec.id);
    const parsedSegs = parseTtsSegments(rec.segmen_tts);
    if (parsedSegs.length > 1) {
      const map: Partial<Record<BahasaBell, string>> = {};
      parsedSegs.forEach((s) => { map[s.bahasa] = s.teks; });
      setFormBahasaList(parsedSegs.map((s) => s.bahasa));
      setFormSegmentTexts(map);
    } else {
      setFormBahasaList([rec.bahasa]);
      setFormSegmentTexts({ [rec.bahasa]: rec.teks_panggilan });
    }
    setForm({
      label: rec.label,
      jam: rec.jam,
      hari: [...rec.hari],
      aktif: rec.aktif,
      sumber: rec.sumber,
      ikuti_mode_libur: rec.ikuti_mode_libur,
      mode_suara: rec.mode_suara,
      nada_bel: rec.nada_bel,
      teks_panggilan: rec.teks_panggilan,
      bahasa: rec.bahasa,
      segmen_tts: parsedSegs,
      jenis_suara: rec.jenis_suara,
      pengulangan: rec.pengulangan,
      volume: rec.volume,
      rate: rec.rate,
      target_asrama: [...rec.target_asrama],
      kirim_toa: rec.kirim_toa,
      kirim_push: rec.kirim_push,
      target_roles: [...rec.target_roles],
      urutan: rec.urutan,
    });
    setShowForm(true);
  };

  const handleSaveForm = async () => {
    setErrorMsg('');
    if (!form.label.trim()) {
      setErrorMsg('Nama jadwal bell wajib diisi.');
      return;
    }
    const payload = buildFormPayload();
    setSaving(true);
    try {
      const res = await fetch('/api/panggilan/rutin', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingId ? { id: editingId, ...payload } : payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || 'Gagal menyimpan jadwal bell');
        return;
      }
      setShowForm(false);
      setEditingId(null);
      showSuccess(json.message || 'Jadwal bell berhasil disimpan.');
      fetchAll();
    } catch {
      setErrorMsg('Gagal terhubung ke server');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAktif = async (rec: BellRoutineRecord) => {
    try {
      const res = await fetch('/api/panggilan/rutin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rec.id, toggle_only: true, aktif: !rec.aktif }),
      });
      const json = await res.json();
      if (json.success) {
        showSuccess(json.message);
        fetchAll();
      } else {
        setErrorMsg(json.error || 'Gagal mengubah status');
      }
    } catch {
      setErrorMsg('Koneksi bermasalah');
    }
  };

  const handleDelete = async (rec: BellRoutineRecord) => {
    if (!confirm(`Hapus jadwal bell "${rec.label}" (${rec.jam} WIB)?`)) return;
    try {
      const res = await fetch('/api/panggilan/rutin', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rec.id }),
      });
      const json = await res.json();
      if (json.success) {
        showSuccess(json.message || 'Jadwal dihapus');
        fetchAll();
      } else {
        setErrorMsg(json.error || 'Gagal menghapus');
      }
    } catch {
      setErrorMsg('Koneksi bermasalah');
    }
  };

  const handleTestRoutine = async (payload: { id?: number; custom?: Omit<BellRoutineRecord, 'id'> }, key: string) => {
    setTestingId(key);
    setErrorMsg('');
    try {
      const res = await fetch('/api/panggilan/rutin/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload.id ? { id: payload.id } : payload.custom),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || 'Gagal mengirim tes bell');
        return;
      }
      showSuccess(json.message || 'Tes bell dikirim!');
      fetchAll();
    } catch {
      setErrorMsg('Koneksi bermasalah');
    } finally {
      setTestingId(null);
    }
  };

  const handleOpenImport = async () => {
    setShowImport(true);
    setImportLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/panggilan/rutin/import-jadwal?bahasa=${encodeURIComponent(importBahasaList[0] || 'id')}&t=${Date.now()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || 'Gagal membaca jadwal');
        setShowImport(false);
        return;
      }
      const list: ImportCandidate[] = json.data || [];
      setCandidates(list);
      setSelectedImportKeys(list.filter((c) => !c.already_exists).map((c) => c.key));
    } catch {
      setErrorMsg('Gagal membaca tabel jadwal');
      setShowImport(false);
    } finally {
      setImportLoading(false);
    }
  };

  const handleConfirmImport = async () => {
    if (selectedImportKeys.length === 0) {
      setErrorMsg('Pilih minimal 1 jam jadwal untuk diimpor.');
      return;
    }
    setImportSubmitting(true);
    try {
      const res = await fetch('/api/panggilan/rutin/import-jadwal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keys: selectedImportKeys,
          mode_suara: importModeSuara,
          nada_bel: importOverrideNada || null,
          bahasa: importBahasaList[0] || 'id',
          bahasa_list: importBahasaList,
          jenis_suara: importJenisSuara,
          target_roles: importTargetRoles,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || 'Gagal mengimpor jadwal');
        return;
      }
      setShowImport(false);
      showSuccess(json.message || 'Impor selesai!');
      fetchAll();
    } catch {
      setErrorMsg('Koneksi bermasalah');
    } finally {
      setImportSubmitting(false);
    }
  };

  const handleSaveAutoSync = async () => {
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/panggilan/rutin/auto-sync', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(autoSync),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || 'Gagal menyimpan pengaturan sinkronisasi');
        return;
      }
      setAutoSync(json.data);
      showSuccess(json.message || 'Pengaturan sinkronisasi otomatis tersimpan.');
      fetchAll();
    } catch {
      setErrorMsg('Koneksi bermasalah');
    } finally {
      setSaving(false);
    }
  };

  const toggleDayInForm = (day: string) => {
    setForm((prev) => ({
      ...prev,
      hari: prev.hari.includes(day) ? prev.hari.filter((d) => d !== day) : [...prev.hari, day],
    }));
  };

  const toggleAsramaInArray = (list: string[], value: string): string[] => {
    return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  };

  const toggleRoleInArray = (list: BellTargetRole[], value: BellTargetRole): BellTargetRole[] => {
    return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  };

  if (!authChecked) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        <Loader2 className="animate-spin mr-2" size={18} /> Memeriksa akses...
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5 pb-10">
      {/* Header */}
      <div className="bg-gradient-to-br from-amber-500 via-orange-600 to-red-600 rounded-2xl p-5 text-white shadow-xl shadow-orange-500/20 relative overflow-hidden">
        <div className="absolute -top-8 -right-8 w-36 h-36 bg-white/10 rounded-full pointer-events-none" />
        <div className="relative z-10">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:flex sm:items-start sm:justify-between gap-3">
            <div className="col-start-1 row-start-1 sm:flex sm:items-start sm:gap-3 min-w-0">
              <Link
                href="/dashboard/panggilan"
                className="hidden sm:inline-flex bg-white/20 hover:bg-white/30 p-2 rounded-xl transition-colors shrink-0"
                title="Kembali ke Panggilan Santri"
              >
                <ArrowLeft size={18} />
              </Link>
              <div className="min-w-0">
                <h1 className="text-xl font-black tracking-tight block sm:flex sm:items-center sm:gap-2 leading-snug">
                  <BellRing size={20} className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
                  Jadwal Bell Madrasah
                </h1>
                <p className="text-orange-100 text-xs mt-1 sm:mt-0.5 leading-relaxed">
                  Lonceng otomatis tersinkron ke APK PpMawar TOA &amp; notifikasi aplikasi
                </p>
              </div>
            </div>
            <div className="col-start-2 row-start-1 flex flex-col gap-2 shrink-0">
              <button
                onClick={fetchAll}
                className="p-2 bg-white/20 hover:bg-white/30 rounded-xl transition-colors flex items-center justify-center"
                title="Muat ulang"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              </button>
              <Link
                href="/dashboard/panggilan"
                className="sm:hidden p-2 bg-white/20 hover:bg-white/30 rounded-xl transition-colors flex items-center justify-center"
                title="Kembali ke Panggilan Santri"
              >
                <ArrowLeft size={16} />
              </Link>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold">
            <span className="px-2.5 py-1 rounded-full bg-white/20 flex items-center gap-1">
              <Clock size={12} /> {nowWib.hari || '-'}, {nowWib.jam || '--:--'} WIB
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white/20">
              {todaySchedule.length} bell aktif hari ini
            </span>
            {modeLibur && (
              <span className="px-2.5 py-1 rounded-full bg-red-900/50 border border-white/30">
                Mode Libur Aktif
              </span>
            )}
            <span className="px-2.5 py-1 rounded-full bg-white/15 text-orange-100">
              Versi sinkron: #{scheduleVersion.slice(-6)}
            </span>
          </div>
        </div>
      </div>

      {/* Feedback alerts */}
      {successMsg && (
        <div className="flex items-center gap-2.5 px-4 py-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-emerald-700 dark:text-emerald-300 text-sm font-semibold">
          <CheckCircle2 size={18} className="shrink-0" />
          <span className="flex-1">{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2.5 px-4 py-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl text-red-700 dark:text-red-300 text-sm font-semibold">
          <AlertCircle size={18} className="shrink-0" />
          <span className="flex-1">{errorMsg}</span>
          <button onClick={() => setErrorMsg('')}><X size={16} /></button>
        </div>
      )}

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1.5 bg-gray-100 dark:bg-gray-800 p-1.5 rounded-2xl border border-gray-200 dark:border-gray-700">
        {[
          { id: 'rutin' as const, label: 'Jadwal Rutin', icon: Bell },
          { id: 'autosync' as const, label: 'Sinkron Otomatis', icon: Sparkles },
          { id: 'today' as const, label: 'Hari Ini & Log', icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-bold transition-all ${
                active
                  ? 'bg-white dark:bg-gray-700 text-orange-600 dark:text-orange-400 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              <Icon size={14} />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ─── TAB 1: JADWAL RUTIN (KUSTOM & IMPOR) ─── */}
      {activeTab === 'rutin' && (
        <div className="space-y-4">
          {canManage && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={openCreateForm}
                className="block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 py-3 px-3 sm:px-4 rounded-2xl bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-bold text-sm leading-snug shadow-lg shadow-orange-500/20 active:scale-95 transition-all"
              >
                <Plus size={18} className="inline-block align-[-0.2em] mr-1.5 sm:mr-0 shrink-0" />
                Tambah Jadwal Bell
              </button>
              <button
                onClick={handleOpenImport}
                className="block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 py-3 px-3 sm:px-4 rounded-2xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-bold text-sm leading-snug hover:bg-amber-100 dark:hover:bg-amber-900/50 active:scale-95 transition-all"
              >
                <Download size={16} className="inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                Impor Jam Unik
              </button>
            </div>
          )}

          {/* Quick Nada Bel & Language Default Preview Strip */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-4 border border-gray-100 dark:border-gray-700 shadow-sm space-y-3">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-gray-400 mb-2.5 block sm:flex sm:items-center sm:gap-1.5 leading-snug">
                <Volume2 size={13} className="text-orange-500 inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                Dengar Contoh Nada Lonceng
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {NADA_BEL_OPTIONS.filter((n) => n.id !== 'tanpa_bel').map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => handlePreviewChime(opt.id, `strip_${opt.id}`)}
                    disabled={previewingNada === `strip_${opt.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-gray-50 dark:bg-gray-700 hover:bg-orange-50 dark:hover:bg-orange-900/30 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-600 transition-colors"
                  >
                    {previewingNada === `strip_${opt.id}` ? (
                      <Loader2 size={12} className="animate-spin text-orange-500" />
                    ) : (
                      <Play size={12} className="text-orange-500" />
                    )}
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-2.5">
              <p className="text-[11px] font-black uppercase tracking-wider text-gray-400 block sm:flex sm:items-center sm:gap-1.5 leading-snug">
                <Volume2 size={13} className="text-orange-500 inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                Dengar Contoh Format Default Bahasa (Kombinasi)
              </p>
              <MultiBahasaPicker
                value={stripBahasaList}
                onChange={setStripBahasaList}
                showRepeatHint={false}
              />
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() =>
                    handlePreviewSequence(
                      {
                        segments: stripBahasaList.map((lang) => ({
                          bahasa: lang,
                          teks: getBellRoutineDefaultText(lang, 'masuk'),
                        })),
                        jenisSuara: 'pria',
                        nadaBel: 'chime_default',
                        modeSuara: 'bell_and_tts',
                        volume: 0.9,
                      },
                      'strip_lang_combo'
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                    previewingTts === 'strip_lang_combo'
                      ? 'bg-orange-500 text-white border-orange-500'
                      : 'bg-orange-50 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-700 hover:bg-orange-100 dark:hover:bg-orange-900/50'
                  }`}
                >
                  {previewingTts === 'strip_lang_combo' ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Play size={12} />
                  )}
                  {previewingTts === 'strip_lang_combo'
                    ? 'Stop'
                    : stripBahasaList.length > 1
                    ? `Putar Kombinasi (${stripBahasaList.length} Bahasa)`
                    : `Putar Default ${getBellBahasaLabel(stripBahasaList[0])}`}
                </button>
              </div>
              {lastTtsMeta && (
                <div
                  className={`mx-auto max-w-xl px-3 py-2 rounded-xl border text-[11px] flex flex-wrap items-center justify-center gap-1.5 ${
                    lastTtsMeta.nativeVoice
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  {lastTtsMeta.nativeVoice ? (
                    <CheckCircle2 size={13} className="shrink-0" />
                  ) : (
                    <AlertCircle size={13} className="shrink-0" />
                  )}
                  <span className="font-bold">
                    {lastTtsMeta.provider === 'gemini'
                      ? 'Gemini TTS (Natural)'
                      : lastTtsMeta.provider === 'elevenlabs'
                      ? 'ElevenLabs TTS (Natural)'
                      : lastTtsMeta.provider === 'google-cloud'
                      ? 'Google Cloud TTS'
                      : lastTtsMeta.provider === 'azure'
                      ? 'Azure Speech Neural'
                      : lastTtsMeta.provider === 'webspeech'
                      ? 'Suara Browser (Fallback)'
                      : 'Fallback Hangat (Kuota/Cooldown TTS)'}
                  </span>
                  {lastTtsMeta.cache !== '-' && (
                    <span className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-gray-900/50 border border-current/20 font-mono text-[10px]">
                      Cache: {lastTtsMeta.cache}
                    </span>
                  )}
                  {!lastTtsMeta.nativeVoice && (
                    <span className="w-full text-center text-[10.5px] opacity-90">
                      Batas gratis Gemini sedang tercapai atau cooldown; cek pantauan kuota di Pengaturan → Kualitas Suara TTS.
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* List */}
          {loading ? (
            <div className="bg-white dark:bg-gray-800 rounded-2xl p-10 text-center text-gray-400 border border-gray-100 dark:border-gray-700">
              <Loader2 size={24} className="animate-spin mx-auto mb-2" /> Memuat jadwal...
            </div>
          ) : routines.length === 0 ? (
            <div className="bg-white dark:bg-gray-800 rounded-2xl p-10 text-center border border-gray-100 dark:border-gray-700">
              <Bell size={36} className="mx-auto text-gray-300 dark:text-gray-600 mb-2" />
              <p className="font-bold text-gray-700 dark:text-gray-200 text-sm">Belum ada jadwal bell kustom</p>
              <p className="text-xs text-gray-400 mt-1">
                Tambahkan manual atau klik <strong>Impor Jam Unik</strong> dari jadwal Madin/Qur&apos;an/Kegiatan.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {routines.map((rec) => (
                <div
                  key={rec.id}
                  className={`bg-white dark:bg-gray-800 rounded-2xl p-4 border shadow-sm transition-all ${
                    rec.aktif
                      ? 'border-gray-100 dark:border-gray-700'
                      : 'border-dashed border-gray-200 dark:border-gray-700 opacity-65'
                  }`}
                >
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] sm:grid-rows-[auto_1fr] gap-x-3 gap-y-2 sm:gap-y-1 items-start">
                    <div className="col-start-1 row-start-1 sm:row-span-2 self-center sm:self-start px-3 py-2 rounded-xl bg-orange-50 dark:bg-orange-900/30 border border-orange-200 dark:border-orange-800 text-center shrink-0">
                      <p className="text-lg font-black text-orange-600 dark:text-orange-400 leading-none tabular-nums">
                        {rec.jam}
                      </p>
                      <p className="text-[9px] font-bold text-orange-500/80 uppercase mt-0.5">WIB</p>
                    </div>

                    <div className="contents sm:flex sm:col-start-2 sm:row-start-1 sm:items-center sm:gap-1.5 sm:flex-wrap sm:min-w-0">
                      <h3 className="col-start-2 row-start-1 self-center min-w-0 font-bold text-sm text-gray-900 dark:text-gray-100 leading-snug sm:truncate">
                        {rec.label}
                      </h3>
                      <div className="col-span-3 row-start-2 flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                        <span
                          className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full ${
                            rec.sumber === 'impor'
                              ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                              : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {rec.sumber === 'impor' ? 'Impor' : 'Kustom'}
                        </span>
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                          {rec.mode_suara === 'bell_only'
                            ? 'Bel Saja'
                            : rec.mode_suara === 'tts_only'
                            ? 'Suara Saja'
                            : 'Bel + TTS'}
                        </span>
                        {rec.segmen_tts && rec.segmen_tts.length > 1 && (
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                            {rec.segmen_tts.map((s) => s.bahasa.toUpperCase()).join(' → ')}
                          </span>
                        )}
                      </div>
                    </div>

                    {canManage && (
                      <div className="col-start-3 row-start-1 sm:row-span-2 flex flex-col items-end gap-1.5 shrink-0">
                        <button
                          onClick={() => handleToggleAktif(rec)}
                          className={`relative w-11 h-6 rounded-full transition-colors ${
                            rec.aktif ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'
                          }`}
                          title={rec.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                        >
                          <span
                            className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                              rec.aktif ? 'left-5' : 'left-0.5'
                            }`}
                          />
                        </button>
                        <div className="flex items-center gap-1 mt-1">
                          <button
                            onClick={() => handleTestRoutine({ id: rec.id }, `test_${rec.id}`)}
                            disabled={testingId === `test_${rec.id}`}
                            className="p-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400"
                            title="Tes bunyikan sekarang ke TOA & notifikasi"
                          >
                            {testingId === `test_${rec.id}` ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Send size={14} />
                            )}
                          </button>
                          <button
                            onClick={() => openEditForm(rec)}
                            className="p-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                            title="Edit"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            onClick={() => handleDelete(rec)}
                            className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400"
                            title="Hapus"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="col-span-3 row-start-3 sm:col-span-1 sm:col-start-2 sm:row-start-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
                        <span className="flex items-center gap-1">
                          <CalendarDays size={11} />
                          {rec.hari.length === 0 ? 'Setiap Hari' : rec.hari.join(', ')}
                        </span>
                        <span className="flex items-center gap-1">
                          <Volume2 size={11} />
                          {getNadaBelLabel(rec.nada_bel)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Radio size={11} />
                          {rec.target_asrama.length === 0
                            ? 'Semua TOA'
                            : rec.target_asrama.map((a) => (a === '__umum__' ? 'TOA Umum' : a)).join(', ')}
                        </span>
                      </div>

                      {rec.teks_panggilan && rec.mode_suara !== 'bell_only' && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 italic line-clamp-2 mt-1.5">
                          &ldquo;{rec.teks_panggilan}&rdquo;
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {rec.kirim_toa && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                            TOA
                          </span>
                        )}
                        {rec.kirim_push && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                            Notif ({rec.target_roles.length} peran)
                          </span>
                        )}
                        {rec.ikuti_mode_libur && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400">
                            Diam saat libur
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─── TAB 2: SINKRONISASI OTOMATIS DARI TABEL JADWAL ─── */}
      {activeTab === 'autosync' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 border border-gray-100 dark:border-gray-700 shadow-sm space-y-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 items-start">
              <h2 className="col-start-1 row-start-1 font-black text-base text-gray-900 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2 min-w-0 leading-snug">
                <Sparkles size={18} className="text-orange-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Sinkron Otomatis Jadwal Madin, Qur&apos;an &amp; Kegiatan
              </h2>
              <button
                disabled={!canManage}
                onClick={() => setAutoSync((p) => ({ ...p, aktif: !p.aktif }))}
                className={`col-start-2 row-start-1 relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                  autoSync.aktif ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'
                }`}
              >
                <span
                  className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    autoSync.aktif ? 'left-6' : 'left-1'
                  }`}
                />
              </button>
              <p className="col-span-2 row-start-2 text-xs text-gray-500 dark:text-gray-400">
                Setiap kali admin mengubah jadwal di menu Jadwal, bell madrasah & alarm lokal APK TOA otomatis ikut menyesuaikan (jam sama digabung jadi 1 bell, anti-spam).
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-2 border-t border-gray-100 dark:border-gray-700 text-xs">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-gray-700 dark:text-gray-200">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={autoSync.ikuti_mode_libur}
                  onChange={(e) => setAutoSync((p) => ({ ...p, ikuti_mode_libur: e.target.checked }))}
                  className="rounded border-gray-300 text-orange-500 focus:ring-orange-400"
                />
                Otomatis diam saat Mode Libur aktif
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-gray-700 dark:text-gray-200">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={autoSync.lewati_jika_ada_kustom}
                  onChange={(e) => setAutoSync((p) => ({ ...p, lewati_jika_ada_kustom: e.target.checked }))}
                  className="rounded border-gray-300 text-orange-500 focus:ring-orange-400"
                />
                Lewati jam yang sudah ada di Jadwal Rutin kustom
              </label>
            </div>
          </div>

          {/* 3 Type Cards */}
          {([
            { key: 'madin' as const, title: 'Jadwal Madrasah Diniyah (Madin)', badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
            { key: 'quran' as const, title: "Jadwal Al-Qur'an", badge: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300' },
            { key: 'kegiatan' as const, title: 'Jadwal Kegiatan Asrama', badge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300' },
          ]).map(({ key, title, badge }) => {
            const cfg = autoSync[key];
            const updateType = (patch: Partial<typeof cfg>) => {
              setAutoSync((p) => ({ ...p, [key]: { ...p[key], ...patch } }));
            };
            return (
              <div
                key={key}
                className="bg-white dark:bg-gray-800 rounded-2xl p-5 border border-gray-100 dark:border-gray-700 shadow-sm space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${badge}`}>
                      {key}
                    </span>
                    <h3 className="font-bold text-sm text-gray-900 dark:text-gray-100">{title}</h3>
                  </div>
                  <button
                    disabled={!canManage}
                    onClick={() => updateType({ aktif: !cfg.aktif })}
                    className={`relative w-11 h-6 rounded-full transition-colors ${
                      cfg.aktif ? 'bg-orange-500' : 'bg-gray-300 dark:bg-gray-600'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        cfg.aktif ? 'left-5' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-3 text-xs pt-2 border-t border-gray-100 dark:border-gray-700 items-start">
                  <div className="min-w-0 col-span-2 md:col-span-1">
                    <label className="text-[11px] font-bold text-gray-500 dark:text-gray-400 block mb-1 whitespace-nowrap">
                      Pengingat Sebelum (menit)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      disabled={!canManage}
                      value={cfg.sebelum_menit}
                      onChange={(e) => updateType({ sebelum_menit: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })}
                      className="w-full h-9 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-100"
                    />
                    <span className="block text-[10px] text-gray-400 mt-0.5">0 = nonaktif</span>
                  </div>
                  <div className="min-w-0">
                    <span className="hidden md:block text-[11px] font-bold text-transparent select-none mb-1" aria-hidden="true">
                      &nbsp;
                    </span>
                    <label className="flex items-center justify-center gap-1.5 h-9 px-2 md:px-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50/70 dark:bg-gray-700/60 text-[10.5px] sm:text-[11px] font-semibold text-gray-700 dark:text-gray-200 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={cfg.mulai}
                        onChange={(e) => updateType({ mulai: e.target.checked })}
                        className="rounded text-orange-500 shrink-0"
                      />
                      <span>Bell saat jam mulai</span>
                    </label>
                  </div>
                  <div className="min-w-0">
                    <span className="hidden md:block text-[11px] font-bold text-transparent select-none mb-1" aria-hidden="true">
                      &nbsp;
                    </span>
                    <label className="flex items-center justify-center gap-1.5 h-9 px-2 md:px-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50/70 dark:bg-gray-700/60 text-[10.5px] sm:text-[11px] font-semibold text-gray-700 dark:text-gray-200 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={cfg.selesai}
                        onChange={(e) => updateType({ selesai: e.target.checked })}
                        className="rounded text-orange-500 shrink-0"
                      />
                      <span>Bell saat jam selesai</span>
                    </label>
                  </div>
                  <div className="min-w-0 col-span-2 md:col-span-1">
                    <label className="text-[11px] font-bold text-gray-500 dark:text-gray-400 block mb-1 whitespace-nowrap">Mode Suara</label>
                    <select
                      disabled={!canManage}
                      value={cfg.mode_suara}
                      onChange={(e) => updateType({ mode_suara: e.target.value as ModeSuaraId })}
                      className="w-full min-w-0 h-9 px-2.5 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-100"
                    >
                      {MODE_SUARA_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="min-w-0">
                    <label className="font-bold text-gray-500 dark:text-gray-400 block mb-1">Nada Bell Masuk</label>
                    <div className="flex gap-1.5">
                      <select
                        disabled={!canManage}
                        value={cfg.nada_bel_mulai}
                        onChange={(e) => updateType({ nada_bel_mulai: e.target.value as NadaBelId })}
                        className="flex-1 min-w-0 h-9 px-2.5 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-100"
                      >
                        {NADA_BEL_OPTIONS.map((n) => (
                          <option key={n.id} value={n.id}>{n.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handlePreviewChime(cfg.nada_bel_mulai, `${key}_m`)}
                        className="px-2.5 h-9 rounded-xl bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-700 shrink-0"
                        title="Dengarkan nada bell masuk"
                      >
                        <Play size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label className="font-bold text-gray-500 dark:text-gray-400 block mb-1">Nada Bell Sebelum</label>
                    <div className="flex gap-1.5">
                      <select
                        disabled={!canManage}
                        value={cfg.nada_bel_sebelum}
                        onChange={(e) => updateType({ nada_bel_sebelum: e.target.value as NadaBelId })}
                        className="flex-1 min-w-0 h-9 px-2.5 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-100"
                      >
                        {NADA_BEL_OPTIONS.map((n) => (
                          <option key={n.id} value={n.id}>{n.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handlePreviewChime(cfg.nada_bel_sebelum, `${key}_b`)}
                        className="px-2.5 h-9 rounded-xl bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-700 shrink-0"
                        title="Dengarkan nada bell sebelum"
                      >
                        <Play size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label className="font-bold text-gray-500 dark:text-gray-400 block mb-1">Nada Bell Selesai</label>
                    <div className="flex gap-1.5">
                      <select
                        disabled={!canManage}
                        value={cfg.nada_bel_selesai}
                        onChange={(e) => updateType({ nada_bel_selesai: e.target.value as NadaBelId })}
                        className="flex-1 min-w-0 h-9 px-2.5 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-100"
                      >
                        {NADA_BEL_OPTIONS.map((n) => (
                          <option key={n.id} value={n.id}>{n.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handlePreviewChime(cfg.nada_bel_selesai, `${key}_s`)}
                        className="px-2.5 h-9 rounded-xl bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-700 shrink-0"
                        title="Dengarkan nada bell selesai"
                      >
                        <Play size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                {cfg.mode_suara !== 'bell_only' && (() => {
                  const autoOrder = sanitizeBahasaList(autoSync.bahasa_list, autoSync.bahasa);
                  const activeLang = autoOrder.includes(autoCardLang[key]) ? autoCardLang[key] : autoOrder[0];
                  const activeTexts = getAutoSyncTextsForLang(cfg, key, activeLang, autoSync.bahasa);
                  const updateLangField = (field: 'teks_sebelum' | 'teks_mulai' | 'teks_selesai', val: string) => {
                    const nextLangTexts = { ...activeTexts, [field]: val };
                    updateType({
                      ...(activeLang === autoSync.bahasa ? { [field]: val } : {}),
                      teks_per_bahasa: {
                        ...(cfg.teks_per_bahasa || {}),
                        [activeLang]: nextLangTexts,
                      },
                    });
                  };
                  return (
                    <div className="space-y-2 text-xs pt-2 border-t border-gray-100 dark:border-gray-700">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <p className="text-[10px] text-gray-400">
                          Placeholder: <code>{'{label_tipe}'}</code>, <code>{'{tipe}'}</code>, <code>{'{jam}'}</code>, <code>{'{menit}'}</code>, <code>{'{kelas_list}'}</code>, <code>{'{jumlah_kelas}'}</code>
                        </p>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => applyAutoSyncLanguageDefaults(activeLang, key)}
                            className="self-start sm:self-auto px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-700 text-[10px] font-bold whitespace-nowrap hover:bg-orange-100 dark:hover:bg-orange-900/50 transition-colors"
                          >
                            Muat Default ({getBellBahasaLabel(activeLang)})
                          </button>
                        )}
                      </div>

                      {autoOrder.length > 1 && (
                        <div className="flex flex-wrap items-center justify-center gap-1.5 pb-1">
                          {autoOrder.map((lang, idx) => (
                            <button
                              key={lang}
                              type="button"
                              onClick={() => setAutoCardLang((p) => ({ ...p, [key]: lang }))}
                              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-colors ${
                                activeLang === lang
                                  ? 'bg-orange-500 text-white border-orange-500'
                                  : 'bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600'
                              }`}
                            >
                              {idx + 1}. {getBellBahasaLabel(lang)}
                            </button>
                          ))}
                        </div>
                      )}

                      {([
                        { field: 'teks_sebelum' as const, label: 'Teks Pengingat Sebelum', nada: cfg.nada_bel_sebelum },
                        { field: 'teks_mulai' as const, label: 'Teks Bell Masuk', nada: cfg.nada_bel_mulai },
                        { field: 'teks_selesai' as const, label: 'Teks Bell Selesai', nada: cfg.nada_bel_selesai },
                      ]).map(({ field, label, nada }) => {
                        const previewKey = `auto_${key}_${field}`;
                        const isPlaying = previewingTts === previewKey;
                        const segments: TtsSegment[] = autoOrder.map((lang) => {
                          const langT = getAutoSyncTextsForLang(cfg, key, lang, autoSync.bahasa);
                          return {
                            bahasa: lang,
                            teks: renderBellTemplate(
                              langT[field],
                              {
                                tipe: key,
                                jam: '07:00',
                                menit: cfg.sebelum_menit || 5,
                                kelasList: ['Ula A', 'Wustho B'],
                                jumlahKelas: 2,
                              },
                              lang
                            ),
                          };
                        });
                        return (
                          <div key={field}>
                            <div className="flex items-center justify-between gap-2 mb-0.5">
                              <label className="font-semibold text-gray-500">
                                {label} {autoOrder.length > 1 ? `(${getBellBahasaLabel(activeLang)})` : ''}
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  handlePreviewSequence(
                                    {
                                      segments,
                                      jenisSuara: autoSync.jenis_suara,
                                      nadaBel: nada,
                                      modeSuara: cfg.mode_suara,
                                      volume: autoSync.volume,
                                      rate: autoSync.rate,
                                    },
                                    previewKey
                                  )
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors ${
                                  isPlaying
                                    ? 'bg-orange-500 text-white border-orange-500'
                                    : 'bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border-orange-200 dark:border-orange-700'
                                }`}
                                title={
                                  autoOrder.length > 1
                                    ? `Dengarkan urutan ${autoOrder.map(getBellBahasaLabel).join(' → ')}`
                                    : `Dengarkan contoh ${label.toLowerCase()} (${getBellBahasaLabel(activeLang)})`
                                }
                              >
                                {isPlaying ? <Loader2 size={10} className="animate-spin" /> : <Play size={10} />}
                                {isPlaying ? 'Stop' : autoOrder.length > 1 ? `Tes (${autoOrder.length})` : 'Tes'}
                              </button>
                            </div>
                            <textarea
                              dir="auto"
                              rows={2}
                              disabled={!canManage}
                              value={activeTexts[field]}
                              onChange={(e) => updateLangField(field, e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-100"
                            />
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            );
          })}

          {/* Global target & audio settings for auto-sync */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 border border-gray-100 dark:border-gray-700 shadow-sm space-y-4 text-xs">
            <h3 className="font-bold text-sm text-gray-900 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2 leading-snug">
              <Settings2 size={16} className="text-orange-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
              Target TOA &amp; Notifikasi (Sinkron Otomatis)
            </h3>

            <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/40 border border-gray-200/70 dark:border-gray-700">
              <MultiBahasaPicker
                label="Kombinasi Bahasa TTS (Urutan Sesuai Klik)"
                value={sanitizeBahasaList(autoSync.bahasa_list, autoSync.bahasa)}
                disabled={!canManage}
                onChange={(next) => {
                  setAutoSync((p) => {
                    const prevList = sanitizeBahasaList(p.bahasa_list, p.bahasa);
                    return {
                      ...p,
                      bahasa: next[0],
                      bahasa_list: next,
                      pengulangan: next.length > 1 && prevList.length === 1 ? 1 : p.pengulangan,
                    };
                  });
                  setAutoCardLang((prev) => ({
                    madin: next.includes(prev.madin) ? prev.madin : next[0],
                    quran: next.includes(prev.quran) ? prev.quran : next[0],
                    kegiatan: next.includes(prev.kegiatan) ? prev.kegiatan : next[0],
                  }));
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <div className="min-w-0">
                <label className="font-bold text-gray-500 block mb-1 whitespace-nowrap">Suara</label>
                <select
                  disabled={!canManage}
                  value={autoSync.jenis_suara}
                  onChange={(e) => setAutoSync((p) => ({ ...p, jenis_suara: e.target.value as JenisSuaraBell }))}
                  className="w-full px-2 sm:px-2.5 py-2 text-[11px] sm:text-xs rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                >
                  <option value="pria">Pria</option>
                  <option value="wanita">Wanita</option>
                  <option value="auto">Otomatis</option>
                </select>
              </div>
              <div className="min-w-0">
                <label className="font-bold text-gray-500 block mb-1 whitespace-nowrap">Ulang ({autoSync.pengulangan}x)</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  disabled={!canManage}
                  value={autoSync.pengulangan}
                  onChange={(e) => setAutoSync((p) => ({ ...p, pengulangan: Math.max(1, Math.min(5, Number(e.target.value) || 1)) }))}
                  className="w-full px-2 sm:px-2.5 py-2 text-[11px] sm:text-xs rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                />
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4">
              <div className="flex flex-wrap items-center gap-4 shrink-0">
                <label className="flex items-center gap-2 font-bold text-gray-700 dark:text-gray-200 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={autoSync.kirim_toa}
                    onChange={(e) => setAutoSync((p) => ({ ...p, kirim_toa: e.target.checked }))}
                    className="rounded text-orange-500 shrink-0"
                  />
                  Bunyikan di APK / Web TOA
                </label>
                <label className="flex items-center gap-2 font-bold text-gray-700 dark:text-gray-200 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={autoSync.kirim_push}
                    onChange={(e) => setAutoSync((p) => ({ ...p, kirim_push: e.target.checked }))}
                    className="rounded text-orange-500 shrink-0"
                  />
                  Kirim Notifikasi Web Push & Banner
                </label>
              </div>
              <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
                <label className="font-bold text-gray-500 whitespace-nowrap shrink-0">
                  Volume ({Math.round(autoSync.volume * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  disabled={!canManage}
                  value={autoSync.volume}
                  onChange={(e) => setAutoSync((p) => ({ ...p, volume: Number(e.target.value) }))}
                  className="flex-1 min-w-0 accent-orange-500"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-gray-100 dark:border-gray-700 space-y-2">
              <p className="font-bold text-gray-500">Format Default Bahasa (Tes Suara & Terapkan Semua Kartu):</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {BELL_BAHASA_OPTIONS.map((lang) => {
                  const previewKey = `auto_lang_default_${lang.id}`;
                  const isPlaying = previewingTts === previewKey;
                  const sampleText = renderBellTemplate(
                    getBellDefaultTexts('madin', lang.id).teks_mulai,
                    { tipe: 'madin', jam: '07:00', menit: 5, kelasList: ['Ula A'], jumlahKelas: 1 },
                    lang.id
                  );
                  return (
                    <div
                      key={lang.id}
                      className={`inline-flex items-center rounded-xl border overflow-hidden ${
                        autoSync.bahasa === lang.id
                          ? 'border-orange-400 bg-orange-50/70 dark:bg-orange-900/20'
                          : 'border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          handlePreviewTts(
                            {
                              text: sampleText,
                              bahasa: lang.id,
                              jenisSuara: autoSync.jenis_suara,
                              nadaBel: autoSync.madin.nada_bel_mulai,
                              modeSuara: 'bell_and_tts',
                              volume: autoSync.volume,
                              rate: autoSync.rate,
                            },
                            previewKey
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-gray-700 dark:text-gray-200 hover:bg-orange-100/70 dark:hover:bg-orange-900/40 transition-colors"
                        title={`Dengarkan format default ${lang.fullLabel}`}
                      >
                        {isPlaying ? <Loader2 size={11} className="animate-spin text-orange-500" /> : <Play size={11} className="text-orange-500" />}
                        {lang.label}
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => applyAutoSyncLanguageDefaults(lang.id)}
                          className="px-2 py-1.5 text-[10px] font-bold border-l border-gray-200 dark:border-gray-600 text-orange-600 dark:text-orange-300 hover:bg-orange-500 hover:text-white transition-colors"
                          title={`Terapkan format default ${lang.fullLabel} ke kartu Madin, Al-Qur'an & Kegiatan`}
                        >
                          Pakai
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="font-bold text-gray-500 mb-1.5">Penerima Notifikasi Aplikasi:</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {BELL_TARGET_ROLE_OPTIONS.map((r) => {
                  const checked = autoSync.target_roles.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setAutoSync((p) => ({ ...p, target_roles: toggleRoleInArray(p.target_roles, r.id) }))}
                      className={`px-3 py-1.5 rounded-xl font-bold border transition-colors ${
                        checked
                          ? 'bg-orange-500 text-white border-orange-500'
                          : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="font-bold text-gray-500 mb-1.5">
                Target Perangkat TOA (kosongkan semua = seluruh asrama):
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => setAutoSync((p) => ({ ...p, target_asrama: [] }))}
                  className={`px-3 py-1.5 rounded-xl font-bold border ${
                    autoSync.target_asrama.length === 0
                      ? 'bg-emerald-500 text-white border-emerald-500'
                      : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                  }`}
                >
                  Semua Asrama
                </button>
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => setAutoSync((p) => ({ ...p, target_asrama: toggleAsramaInArray(p.target_asrama, '__umum__') }))}
                  className={`px-3 py-1.5 rounded-xl font-bold border ${
                    autoSync.target_asrama.includes('__umum__')
                      ? 'bg-orange-500 text-white border-orange-500'
                      : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                  }`}
                >
                  TOA Umum
                </button>
                {asramaList.map((a) => (
                  <button
                    key={a}
                    type="button"
                    disabled={!canManage}
                    onClick={() => setAutoSync((p) => ({ ...p, target_asrama: toggleAsramaInArray(p.target_asrama, a) }))}
                    className={`px-3 py-1.5 rounded-xl font-bold border ${
                      autoSync.target_asrama.includes(a)
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>

            {canManage && (
              <button
                onClick={handleSaveAutoSync}
                disabled={saving}
                className="w-full block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 py-3.5 px-4 rounded-2xl bg-gradient-to-r from-orange-500 to-red-500 text-white font-black text-sm leading-snug shadow-lg shadow-orange-500/20 active:scale-95 transition-all disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 size={18} className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0 animate-spin" />
                ) : (
                  <Save size={18} className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
                )}
                Simpan Pengaturan Sinkronisasi Otomatis
              </button>
            )}
          </div>
        </div>
      )}

      {/* ─── TAB 3: JADWAL HARI INI & RIWAYAT LOG ─── */}
      {activeTab === 'today' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
              <h2 className="font-bold text-sm text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2 leading-snug">
                <Clock size={16} className="text-orange-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Antrean Bell Hari Ini ({nowWib.hari})
              </h2>
              <span className="text-xs font-bold text-gray-400">{todaySchedule.length} jadwal</span>
            </div>
            <div className="divide-y divide-gray-50 dark:divide-gray-700">
              {todaySchedule.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-400">
                  Tidak ada jadwal bell aktif untuk hari ini.
                </div>
              ) : (
                todaySchedule.map((entry) => {
                  const passed = Boolean(nowWib.jam && entry.jam < nowWib.jam);
                  return (
                    <div key={`${entry.rutin_key}_${entry.jam}`} className={`px-5 py-3 flex items-center gap-3 ${passed ? 'opacity-55' : ''}`}>
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-black tabular-nums ${passed ? 'bg-gray-100 dark:bg-gray-700 text-gray-500' : 'bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300'}`}>
                        {entry.jam}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-800 dark:text-gray-100 truncate flex items-center gap-1.5">
                          {entry.label}
                          <span className={`text-[9px] uppercase px-1.5 py-0.5 rounded-full ${entry.sumber === 'auto' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>
                            {entry.sumber === 'auto' ? 'Auto' : 'Rutin'}
                          </span>
                        </p>
                        <p className="text-[11px] text-gray-400 truncate">
                          {getNadaBelLabel(entry.nada_bel)} · {entry.mode_suara === 'bell_only' ? 'Bel saja tanpa TTS' : (entry.teks_panggilan || 'Tanpa teks')}
                        </p>
                      </div>
                      <span className={`text-[10px] font-bold shrink-0 ${passed ? 'text-gray-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {passed ? 'Lewat' : 'Menunggu'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
              <h2 className="font-bold text-sm text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2 leading-snug">
                <History size={16} className="text-gray-400 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Riwayat Eksekusi Terbaru
              </h2>
              <span className="text-xs font-bold text-gray-400">{logs.length}</span>
            </div>
            <div className="divide-y divide-gray-50 dark:divide-gray-700">
              {logs.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-400">Belum ada riwayat bell yang terpicu.</div>
              ) : (
                logs.map((l) => (
                  <div key={l.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-gray-800 dark:text-gray-100 truncate">
                        {l.label}{' '}
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-500">
                          {l.sumber}
                        </span>
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                        TOA: <strong>{l.toa_inserted}</strong> target · Push: <strong>{l.push_sent}/{l.push_targeted}</strong> perangkat · {getNadaBelLabel(l.nada_bel)}
                      </p>
                    </div>
                    <span className="text-[10px] text-gray-400 tabular-nums shrink-0 text-right">
                      {l.jam} WIB<br />{String(l.tanggal).slice(0, 10)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL TAMBAH / EDIT JADWAL BELL ─── */}
      {showForm && (
        <div className="fixed inset-0 z-[220] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl border border-gray-100 dark:border-gray-700 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-700 pb-3">
              <h2 className="font-black text-base text-gray-900 dark:text-gray-100">
                {editingId ? 'Edit Jadwal Bell' : 'Tambah Jadwal Bell Baru'}
              </h2>
              <button onClick={() => setShowForm(false)} className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="font-bold text-gray-500 block mb-1">Nama Jadwal Bell</label>
                <input
                  type="text"
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  placeholder="Mis. Bell Masuk Madin"
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                />
              </div>
              <div>
                <label className="font-bold text-gray-500 block mb-1">Jam (WIB)</label>
                <input
                  type="time"
                  value={form.jam}
                  onChange={(e) => setForm({ ...form, jam: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 font-bold"
                />
              </div>
            </div>

            {/* Days */}
            <div className="text-xs">
              <p className="font-bold text-gray-500 mb-1.5">
                Hari Aktif (kosongkan semua = Setiap Hari)
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {HARI_BELL.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDayInForm(d)}
                    className={`px-2.5 py-1.5 rounded-xl font-bold border ${
                      form.hari.includes(d)
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            {/* Mode Suara & Nada Bel */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold text-gray-500 block mb-1">Mode Bunyi</label>
                <select
                  value={form.mode_suara}
                  onChange={(e) => setForm({ ...form, mode_suara: e.target.value as ModeSuaraId })}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                >
                  {MODE_SUARA_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-gray-500 block mb-1">Pilihan Nada Lonceng</label>
                <div className="flex gap-1.5">
                  <select
                    value={form.nada_bel}
                    onChange={(e) => setForm({ ...form, nada_bel: e.target.value as NadaBelId })}
                    className="flex-1 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                  >
                    {NADA_BEL_OPTIONS.map((n) => (
                      <option key={n.id} value={n.id}>{n.label}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handlePreviewChime(form.nada_bel, 'form_preview')}
                    className="px-3 rounded-xl bg-orange-50 dark:bg-orange-900/30 text-orange-600 border border-orange-200 dark:border-orange-700"
                    title="Dengarkan nada lonceng"
                  >
                    <Play size={14} />
                  </button>
                </div>
              </div>
            </div>

            {form.mode_suara !== 'bell_only' && (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-gray-500">Teks Pengumuman Suara (TTS)</label>
                  <button
                    type="button"
                    onClick={() =>
                      handlePreviewSequence(
                        {
                          segments:
                            formBahasaList.length > 1
                              ? formBahasaList.map((lang) => ({
                                  bahasa: lang,
                                  teks: String(formSegmentTexts[lang] || '').trim() || getBellRoutineDefaultText(lang, formDefaultKind),
                                }))
                              : [
                                  {
                                    bahasa: formBahasaList[0] || form.bahasa,
                                    teks: form.teks_panggilan.trim() || getBellRoutineDefaultText(form.bahasa, formDefaultKind),
                                  },
                                ],
                          jenisSuara: form.jenis_suara,
                          nadaBel: form.nada_bel,
                          modeSuara: form.mode_suara,
                          volume: form.volume,
                          rate: form.rate,
                        },
                        'modal_tts_preview'
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                      previewingTts === 'modal_tts_preview'
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border-orange-200 dark:border-orange-700'
                    }`}
                  >
                    {previewingTts === 'modal_tts_preview' ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Play size={11} />
                    )}
                    {previewingTts === 'modal_tts_preview'
                      ? 'Stop'
                      : formBahasaList.length > 1
                      ? `Dengar (${formBahasaList.length} Bahasa)`
                      : 'Dengar Contoh'}
                  </button>
                </div>

                <div className="space-y-2 p-2.5 rounded-xl bg-gray-50 dark:bg-gray-900/40 border border-gray-200/70 dark:border-gray-700">
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {DEFAULT_KIND_OPTIONS.map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => {
                          setFormDefaultKind(k.id);
                          setForm((prev) => ({
                            ...prev,
                            teks_panggilan: getBellRoutineDefaultText(formBahasaList[0] || prev.bahasa, k.id),
                          }));
                          setFormSegmentTexts((prev) => {
                            const next = { ...prev };
                            formBahasaList.forEach((l) => {
                              next[l] = getBellRoutineDefaultText(l, k.id);
                            });
                            return next;
                          });
                        }}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors ${
                          formDefaultKind === k.id
                            ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-transparent'
                            : 'bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-300 border-gray-200 dark:border-gray-600'
                        }`}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                  <MultiBahasaPicker
                    compact
                    label="Kombinasi Bahasa (Urutan Sesuai Klik)"
                    value={formBahasaList}
                    onChange={handleFormBahasaListChange}
                  />
                </div>

                {formBahasaList.length > 1 ? (
                  <div className="space-y-2">
                    {formBahasaList.map((lang, idx) => (
                      <div key={lang} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-bold text-orange-600 dark:text-orange-400">
                            {idx + 1}. {getBellBahasaLabel(lang)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setFormSegmentTexts((prev) => ({
                                  ...prev,
                                  [lang]: getBellRoutineDefaultText(lang, formDefaultKind),
                                }))
                              }
                              className="text-[10px] font-bold text-gray-500 hover:text-orange-600"
                            >
                              Default {getBellBahasaLabel(lang)}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handlePreviewTts(
                                  {
                                    text: String(formSegmentTexts[lang] || '').trim() || getBellRoutineDefaultText(lang, formDefaultKind),
                                    bahasa: lang,
                                    jenisSuara: form.jenis_suara,
                                    nadaBel: 'tanpa_bel',
                                    modeSuara: 'tts_only',
                                    volume: form.volume,
                                    rate: form.rate,
                                  },
                                  `modal_seg_${lang}`
                                )
                              }
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-700 text-[9.5px] font-bold"
                            >
                              <Play size={9} /> Tes
                            </button>
                          </div>
                        </div>
                        <textarea
                          dir="auto"
                          rows={2}
                          value={formSegmentTexts[lang] || ''}
                          onChange={(e) =>
                            setFormSegmentTexts((prev) => ({ ...prev, [lang]: e.target.value }))
                          }
                          placeholder={`Teks bell bahasa ${getBellBahasaLabel(lang)}...`}
                          className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <textarea
                    dir="auto"
                    rows={3}
                    value={form.teks_panggilan}
                    onChange={(e) => setForm({ ...form, teks_panggilan: e.target.value })}
                    placeholder="Contoh: Perhatian. Pelajaran jam pertama dimulai..."
                    className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                  />
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-start">
                  <div className="min-w-0">
                    <label className="block text-[10px] font-bold text-gray-500 mb-1">Suara</label>
                    <select
                      value={form.jenis_suara}
                      onChange={(e) => setForm({ ...form, jenis_suara: e.target.value as JenisSuaraBell })}
                      className="w-full px-2 sm:px-2.5 py-2 text-[11px] sm:text-xs rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                    >
                      <option value="pria">Pria</option>
                      <option value="wanita">Wanita</option>
                      <option value="auto">Otomatis</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[10px] font-bold text-gray-500 mb-1 whitespace-nowrap">
                      Ulang TTS ({form.pengulangan}×)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={form.pengulangan}
                      onChange={(e) => setForm({ ...form, pengulangan: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })}
                      title="Jumlah pengulangan pembacaan TTS (1–5 kali)"
                      placeholder="1–5"
                      className="w-full px-2 sm:px-2.5 py-2 text-[11px] sm:text-xs rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                    />
                    <span className="block text-[9.5px] sm:text-[10px] text-gray-400 mt-0.5 leading-tight">Jumlah ulang (1–5×)</span>
                  </div>
                  <div className="col-span-2 sm:col-span-1 min-w-0">
                    <label className="block text-[10px] font-bold text-gray-500 mb-1">
                      Vol {Math.round(form.volume * 100)}%
                    </label>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={form.volume}
                      onChange={(e) => setForm({ ...form, volume: Number(e.target.value) })}
                      className="w-full mt-1 sm:mt-2 accent-orange-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Target Asrama */}
            <div className="text-xs space-y-1.5">
              <p className="font-bold text-gray-500">Target Perangkat TOA</p>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, target_asrama: [] })}
                  className={`px-2.5 py-1.5 rounded-xl font-bold border ${
                    form.target_asrama.length === 0
                      ? 'bg-emerald-500 text-white border-emerald-500'
                      : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                  }`}
                >
                  Semua Asrama
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, target_asrama: toggleAsramaInArray(form.target_asrama, '__umum__') })}
                  className={`px-2.5 py-1.5 rounded-xl font-bold border ${
                    form.target_asrama.includes('__umum__')
                      ? 'bg-orange-500 text-white border-orange-500'
                      : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                  }`}
                >
                  TOA Umum
                </button>
                {asramaList.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setForm({ ...form, target_asrama: toggleAsramaInArray(form.target_asrama, a) })}
                    className={`px-2.5 py-1.5 rounded-xl font-bold border ${
                      form.target_asrama.includes(a)
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>

            {/* Channel & Roles */}
            <div className="text-xs space-y-2">
              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-2 font-bold text-gray-700 dark:text-gray-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.kirim_toa}
                    onChange={(e) => setForm({ ...form, kirim_toa: e.target.checked })}
                    className="rounded text-orange-500"
                  />
                  Kirim ke TOA
                </label>
                <label className="flex items-center gap-2 font-bold text-gray-700 dark:text-gray-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.kirim_push}
                    onChange={(e) => setForm({ ...form, kirim_push: e.target.checked })}
                    className="rounded text-orange-500"
                  />
                  Web Push & Banner
                </label>
                <label className="flex items-center gap-2 font-bold text-gray-700 dark:text-gray-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.ikuti_mode_libur}
                    onChange={(e) => setForm({ ...form, ikuti_mode_libur: e.target.checked })}
                    className="rounded text-orange-500"
                  />
                  Diam saat Libur
                </label>
              </div>
              {form.kirim_push && (
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {BELL_TARGET_ROLE_OPTIONS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setForm({ ...form, target_roles: toggleRoleInArray(form.target_roles, r.id) })}
                      className={`px-2.5 py-1 rounded-lg font-bold border ${
                        form.target_roles.includes(r.id)
                          ? 'bg-indigo-500 text-white border-indigo-500'
                          : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
              <button
                type="button"
                onClick={() => handleTestRoutine({ custom: buildFormPayload() }, 'modal_test')}
                disabled={testingId === 'modal_test'}
                className="px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-bold text-xs flex items-center gap-1.5"
              >
                {testingId === 'modal_test' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Tes
              </button>
              <button
                type="button"
                onClick={handleSaveForm}
                disabled={saving}
                className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-orange-500 to-red-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20 disabled:opacity-60"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {editingId ? 'Simpan Perubahan' : 'Simpan Jadwal Bell'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL IMPOR JAM UNIK ─── */}
      {showImport && (
        <div className="fixed inset-0 z-[220] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl border border-gray-100 dark:border-gray-700 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-700 pb-3">
              <div>
                <h2 className="font-black text-base text-gray-900 dark:text-gray-100">Impor Jam Unik dari Jadwal</h2>
                <p className="text-[11px] text-gray-400">Otomatis menggabung kelas dengan jam yang sama agar tidak dobel bell</p>
              </div>
              <button onClick={() => setShowImport(false)} className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700">
                <X size={18} />
              </button>
            </div>

            {importLoading ? (
              <div className="p-8 text-center text-gray-400 text-xs">
                <Loader2 size={22} className="animate-spin mx-auto mb-2" /> Membaca jadwal Madin, Qur&apos;an & Kegiatan...
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 sm:gap-2.5 text-xs">
                  <select
                    value={importModeSuara}
                    onChange={(e) => setImportModeSuara(e.target.value as ModeSuaraId)}
                    className="w-full min-w-0 px-2 sm:px-3 py-2 text-[11px] sm:text-xs rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                  >
                    {MODE_SUARA_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                  <select
                    value={importOverrideNada}
                    onChange={(e) => setImportOverrideNada(e.target.value)}
                    className="w-full min-w-0 px-2 sm:px-3 py-2 text-[11px] sm:text-xs rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700"
                  >
                    <option value="">Nada: Sesuai Rekomendasi</option>
                    {NADA_BEL_OPTIONS.map((n) => (
                      <option key={n.id} value={n.id}>{n.label}</option>
                    ))}
                  </select>
                </div>

                <div className="p-2.5 rounded-xl bg-gray-50 dark:bg-gray-900/40 border border-gray-200/70 dark:border-gray-700 space-y-2 text-xs">
                  <MultiBahasaPicker
                    compact
                    label="Kombinasi Bahasa Format Default (Urutan Sesuai Klik)"
                    value={importBahasaList}
                    onChange={setImportBahasaList}
                  />
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <select
                      value={importJenisSuara}
                      onChange={(e) => setImportJenisSuara(e.target.value as JenisSuaraBell)}
                      className="w-full min-w-0 px-2 sm:px-3 py-2 text-[11px] sm:text-xs rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700"
                      title="Jenis suara TTS saat impor"
                    >
                      <option value="pria">Suara: Pria</option>
                      <option value="wanita">Suara: Wanita</option>
                      <option value="auto">Suara: Otomatis</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        handlePreviewSequence(
                          {
                            segments: importBahasaList.map((lang) => ({
                              bahasa: lang,
                              teks: getBellRoutineDefaultText(lang, 'masuk'),
                            })),
                            jenisSuara: importJenisSuara,
                            nadaBel: (importOverrideNada as NadaBelId) || 'chime_default',
                            modeSuara: importModeSuara,
                            volume: 0.9,
                          },
                          'import_tts_preview'
                        )
                      }
                      className={`px-3 py-2 rounded-xl border font-bold text-[11px] inline-flex items-center gap-1 shrink-0 transition-colors ${
                        previewingTts === 'import_tts_preview'
                          ? 'bg-orange-500 text-white border-orange-500'
                          : 'bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border-orange-200 dark:border-orange-700'
                      }`}
                    >
                      {previewingTts === 'import_tts_preview' ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Play size={12} />
                      )}
                      {previewingTts === 'import_tts_preview'
                        ? 'Stop'
                        : importBahasaList.length > 1
                        ? `Tes (${importBahasaList.length})`
                        : 'Tes'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                  {BELL_TARGET_ROLE_OPTIONS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setImportTargetRoles(toggleRoleInArray(importTargetRoles, r.id))}
                      className={`px-2 py-1 rounded-lg font-bold border ${
                        importTargetRoles.includes(r.id)
                          ? 'bg-indigo-500 text-white border-indigo-500'
                          : 'bg-gray-50 dark:bg-gray-700 text-gray-500 border-gray-200 dark:border-gray-600'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                  {candidates.length === 0 ? (
                    <p className="text-center text-xs text-gray-400 py-6">Tidak ada jam jadwal ditemukan.</p>
                  ) : (
                    candidates.map((c) => {
                      const checked = selectedImportKeys.includes(c.key);
                      return (
                        <label
                          key={c.key}
                          className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs ${
                            checked
                              ? 'border-orange-300 bg-orange-50/70 dark:bg-orange-900/20 dark:border-orange-700'
                              : 'border-gray-200 dark:border-gray-700'
                          } ${c.already_exists ? 'opacity-55' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedImportKeys((prev) =>
                                prev.includes(c.key) ? prev.filter((k) => k !== c.key) : [...prev, c.key]
                              )
                            }
                            className="mt-0.5 rounded text-orange-500"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-gray-800 dark:text-gray-100">
                              <span className="text-orange-600 tabular-nums">{c.jam}</span> — {c.suggested_label}
                              {c.already_exists && (
                                <span className="ml-1.5 text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                  Sudah ada
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] text-gray-500 mt-0.5">
                              {c.hari.join(', ')} · {c.jumlah_kelas} kelas/kamar · Nada: {getNadaBelLabel(c.suggested_nada)}
                            </p>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                  <span className="text-xs font-bold text-gray-500">{selectedImportKeys.length} dipilih</span>
                  <button
                    onClick={handleConfirmImport}
                    disabled={importSubmitting || selectedImportKeys.length === 0}
                    className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-orange-500 to-red-500 text-white font-black text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {importSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                    Impor Terpilih
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
