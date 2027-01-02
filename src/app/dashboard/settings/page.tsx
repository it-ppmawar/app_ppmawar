'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  formatTanggalIndoShort,
  getStandardSemesterDates,
  getTahunAjaranOptions,
  PeriodeFilterMode,
} from '@/lib/penilaian/semesterPeriode';
import {
  checkJamTerlarang,
  createDefaultJamTerlarangPresets,
  DEFAULT_JAM_TERLARANG_CONFIG,
  HARI_INDONESIA,
  JamTerlarangConfig,
  JamTerlarangSlot,
  sanitizeJamTerlarangConfig,
  validateJamTerlarangConfig,
} from '@/lib/panggilan/jamTerlarang';
import {
  checkTextFilter,
  DEFAULT_BAD_WORDS_BY_LANG,
  DEFAULT_FILTER_UCAPAN_CONFIG,
  FILTER_LANG_LABELS,
  FilterUcapanConfig,
  FilterUcapanLangKey,
  formatFilterWordList,
  parseFilterWordList,
  sanitizeFilterUcapanConfig,
} from '@/lib/panggilan/textFilter';
import {
  DEFAULT_TTS_ENGINE_CONFIG,
  ELEVENLABS_MODEL_OPTIONS,
  GEMINI_TTS_VOICES,
  sanitizeTtsEngineConfig,
  TtsEngineConfig,
  TtsPriority,
} from '@/lib/panggilan/ttsConfig';
import { connectTtsVoiceNode } from '@/lib/panggilan/bellChimes';
import { Settings, Power, Clock, Save, AlertTriangle, CheckCircle, Bell, RefreshCw, Calendar, Building2, Database, ChevronDown, ChevronUp, MessageSquare, Sheet, ExternalLink, Loader2, Megaphone, BookOpen, Users, MapPin, ShieldAlert, Send, GraduationCap, Plus, Trash2, RotateCcw, Eye, EyeOff, Volume2, Play } from 'lucide-react';
import HijriCalendarSettingsCard from '@/components/settings/HijriCalendarSettingsCard';

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [myRole, setMyRole] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSavedSuccess, setIsSavedSuccess] = useState(false);

  // State Periode Akademik Aktif & Ketentuan Tanggal Semester
  const [semesterAktif, setSemesterAktif] = useState('1');
  const [tahunAjaranAktif, setTahunAjaranAktif] = useState('2025/2026');
  const [periodeFilterMode, setPeriodeFilterMode] = useState<PeriodeFilterMode>('semua');
  const [sem1Mulai, setSem1Mulai] = useState('');
  const [sem1Selesai, setSem1Selesai] = useState('');
  const [sem2Mulai, setSem2Mulai] = useState('');
  const [sem2Selesai, setSem2Selesai] = useState('');
  const [savingPeriode, setSavingPeriode] = useState(false);
  const [periodeMsg, setPeriodeMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSavePeriode = async () => {
    if (periodeFilterMode === 'kustom') {
      if (sem1Mulai && sem1Selesai && sem1Mulai > sem1Selesai) {
        setPeriodeMsg({ type: 'error', text: 'Tanggal mulai Semester 1 (Ganjil) tidak boleh melebihi tanggal selesai.' });
        return;
      }
      if (sem2Mulai && sem2Selesai && sem2Mulai > sem2Selesai) {
        setPeriodeMsg({ type: 'error', text: 'Tanggal mulai Semester 2 (Genap) tidak boleh melebihi tanggal selesai.' });
        return;
      }
    }
    setSavingPeriode(true);
    setPeriodeMsg(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          semester_aktif: semesterAktif,
          tahun_ajaran_aktif: tahunAjaranAktif,
          periode_filter_mode: periodeFilterMode,
          periode_sem1_mulai: sem1Mulai,
          periode_sem1_selesai: sem1Selesai,
          periode_sem2_mulai: sem2Mulai,
          periode_sem2_selesai: sem2Selesai,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setPeriodeMsg({ type: 'success', text: 'Periode akademik & ketentuan semester berhasil disimpan!' });
      } else {
        setPeriodeMsg({ type: 'error', text: json.error || 'Gagal menyimpan periode.' });
      }
    } catch {
      setPeriodeMsg({ type: 'error', text: 'Kesalahan jaringan saat menyimpan periode.' });
    } finally {
      setSavingPeriode(false);
      setTimeout(() => setPeriodeMsg(null), 3500);
    }
  };

  const [settings, setSettings] = useState({
    absensi_otomatis: false,
    absensi_otomatis_madin: true,
    absensi_otomatis_quran: false,
    absensi_otomatis_kegiatan: false,
    absensi_otomatis_santri: false,
    absensi_otomatis_santri_madin: false,
    absensi_otomatis_santri_quran: false,
    absensi_otomatis_santri_kegiatan: false,
    mode_libur: false,
    waktu_tenggang: 2,
    waktu_mulai: 30,
    lat_pesantren: '',
    lng_pesantren: '',
    radius_absen: 50,
    gps_scan_absen_wajib: true,
    scan_absen_kamar_otomatis: false,
    hijri_auto_maghrib: true,
    hijri_ihtiyath_maghrib_menit: 2,
    hijri_maghrib_fallback: '18:00',
    hijri_offset_hari: 0,
    rutinitas_sinkronisasi: 'manual',
    terakhir_sinkronisasi: '',
    nomor_cs: '+628133129223',
    wa_scheduler_api_key: 'wa-key-923332d62d67d2511393e0c6d8ff5e59',
    wa_scheduler_lead_time: 15,
    wa_scheduler_is_loop: true,
    wa_scheduler_endpoint: 'https://wa.quizb.my.id/api/send.php',
    jeda_panggilan_wali: 5,
    jeda_panggilan_pengurus: 2,
    radius_panggilan_wali: true,
    jam_terlarang_panggilan: DEFAULT_JAM_TERLARANG_CONFIG as JamTerlarangConfig,
    filter_ucapan_tts: DEFAULT_FILTER_UCAPAN_CONFIG as FilterUcapanConfig,
    tts_engine_config: DEFAULT_TTS_ENGINE_CONFIG as TtsEngineConfig,
    // Telegram Bot settings
    telegram_bot_token: '',
    telegram_bot_username: 'ppma_notif_bot',
    telegram_notification_mode: 'both',
    telegram_kepala_madin_putra_chat_id: '',
    telegram_kepala_madin_putri_chat_id: '',
    telegram_kepala_madin_chat_id: '',
    telegram_auto_reminder_guru: true,
    telegram_auto_rekap_kepala_madin: true,
    telegram_auto_notif_wali: true,
  });

  const [testingWa, setTestingWa] = useState(false);
  const [testWaPhone, setTestWaPhone] = useState('');
  const [testWaResult, setTestWaResult] = useState<{ success?: boolean; message?: string } | null>(null);
  const [jamClockOffsetMs, setJamClockOffsetMs] = useState(0);
  const [jamPreviewNowMs, setJamPreviewNowMs] = useState<number | null>(null);
  const [filterTestText, setFilterTestText] = useState('');
  const [filterCustomDraft, setFilterCustomDraft] = useState('');
  const [filterWhitelistDraft, setFilterWhitelistDraft] = useState('');
  const [showGoogleTtsKey, setShowGoogleTtsKey] = useState(false);
  const [showAzureTtsKey, setShowAzureTtsKey] = useState(false);
  const [showGeminiTtsKey, setShowGeminiTtsKey] = useState(false);
  const [showElevenLabsKey, setShowElevenLabsKey] = useState(false);
  const [testingTtsKey, setTestingTtsKey] = useState<string | null>(null);
  const [ttsForceProvider, setTtsForceProvider] = useState<'' | 'gemini' | 'elevenlabs' | 'google-cloud' | 'azure' | 'fallback-translate'>('');
  const [ttsRefreshCache, setTtsRefreshCache] = useState(false);
  const [ttsTestResult, setTtsTestResult] = useState<{
    ok: boolean;
    label: string;
    provider?: string;
    nativeVoice?: boolean;
    cache?: string;
    detail?: string;
  } | null>(null);
  const [ttsStatus, setTtsStatus] = useState<{
    prioritas: string;
    configured: { gemini: boolean; elevenlabs?: boolean; google_cloud: boolean; azure: boolean };
    gemini_model_requested: string;
    gemini_model_active: string;
    gemini_model_pool?: Array<{
      model: string;
      cooling_down: boolean;
      cooldown_reason: string | null;
      cooldown_remaining_sec: number;
      last_status: number | null;
    }>;
    gemini_voice_pria: string;
    gemini_voice_wanita: string;
    elevenlabs_model?: string;
    elevenlabs_quota?: {
      available: boolean;
      character_count: number;
      character_limit: number;
      remaining: number;
      next_reset_iso: string | null;
      tier: string | null;
      error?: string | null;
    } | null;
    usage: {
      date_pt: string;
      gemini_requests_today: number;
      gemini_success_today: number;
      gemini_cache_hits_today: number;
      gemini_429_today: number;
      gemini_rpm_last_60s: number;
      last_error_status: number | null;
      last_error_message: string | null;
      last_error_at: string | null;
      last_success_at: string | null;
      last_provider_used: string | null;
      active_model: string | null;
    };
    health: {
      gemini: {
        cooling_down: boolean;
        cooldown_reason: string | null;
        cooldown_remaining_sec: number;
        last_status: number | null;
        last_error: string | null;
      };
    };
    mem_cache_entries: number;
    disk_cache_files?: number;
    cache_dir_persistent?: boolean;
  } | null>(null);
  const [loadingTtsStatus, setLoadingTtsStatus] = useState(false);
  const [elevenVoices, setElevenVoices] = useState<Array<{
    voice_id: string;
    name: string;
    gender: 'pria' | 'wanita' | 'lainnya';
    accent: string;
    category: string;
    language: string;
    is_indonesian: boolean;
  }>>([]);
  const [loadingElevenVoices, setLoadingElevenVoices] = useState(false);
  const [elevenVoicesError, setElevenVoicesError] = useState('');
  const settingsCardRef = useRef<HTMLDivElement>(null);
  const settingsSubmitRowRef = useRef<HTMLDivElement>(null);
  const [isSettingsCardVisible, setIsSettingsCardVisible] = useState(false);
  const [isSubmitRowVisible, setIsSubmitRowVisible] = useState(false);

  const waktuMulaiError =
    settings.waktu_mulai > 120
      ? 'Nilai harus lebih kecil atau sama dengan 120 menit.'
      : settings.waktu_mulai < 0
        ? 'Nilai tidak boleh kurang dari 0 menit.'
        : '';

  const waktuTenggangError =
    settings.waktu_tenggang > 24
      ? 'Nilai harus lebih kecil atau sama dengan 24 jam.'
      : settings.waktu_tenggang < 0
        ? 'Nilai tidak boleh kurang dari 0 jam.'
        : '';

  const hasSettingsValidationError = Boolean(waktuMulaiError || waktuTenggangError);
  const showFloatingSave = isSettingsCardVisible && !isSubmitRowVisible;

  // State untuk Telegram Bot Testing & Webhook
  const [testingTg, setTestingTg] = useState(false);
  const [testTgChatId, setTestTgChatId] = useState('');
  const [testTgResult, setTestTgResult] = useState<{ success?: boolean; message?: string } | null>(null);

  const [settingWebhook, setSettingWebhook] = useState(false);
  const [webhookStatus, setWebhookStatus] = useState<{ is_active?: boolean; webhook_url?: string; last_error?: string } | null>(null);
  const [webhookMsg, setWebhookMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [botInfo, setBotInfo] = useState<{ username?: string; first_name?: string; id?: number } | null>(null);

  // State untuk Pembersihan Alpa Otomatis Santri
  const [cleaningSantriAlpha, setCleaningSantriAlpha] = useState(false);
  const [cleanSantriAlphaMsg, setCleanSantriAlphaMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleCleanSantriAlpha = async () => {
    if (!window.confirm('Bersihkan seluruh catatan Alpha otomatis santri (kemarin & hari ini)?\n\nTindakan ini aman dan hanya menghapus absensi santri yang berstatus "Alpha" dengan keterangan "Otomatis - Tidak Hadir". Data kehadiran nyata santri tidak akan disentuh.')) {
      return;
    }
    setCleaningSantriAlpha(true);
    setCleanSantriAlphaMsg(null);
    try {
      const res = await fetch('/api/absen/auto-alpha?target=all', {
        method: 'DELETE',
      });
      const json = await res.json();
      if (json.success) {
        setCleanSantriAlphaMsg({ type: 'success', text: json.message || 'Data Alpha otomatis santri berhasil dibersihkan!' });
      } else {
        setCleanSantriAlphaMsg({ type: 'error', text: json.error || 'Gagal membersihkan data.' });
      }
    } catch {
      setCleanSantriAlphaMsg({ type: 'error', text: 'Kesalahan jaringan saat membersihkan data.' });
    } finally {
      setCleaningSantriAlpha(false);
    }
  };

  // State untuk Kontrol Darurat WA Scheduler
  const [cancelingWa, setCancelingWa] = useState(false);
  const [reschedulingWa, setReschedulingWa] = useState(false);
  const [waActionMsg, setWaActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleCancelAllWa = async () => {
    if (!window.confirm('Batalkan & hapus semua pengiriman pesan otomatis di WA Scheduler?\n\nTindakan ini akan menghentikan seluruh antrean pesan di gateway wa.quizb.my.id seketika.')) {
      return;
    }
    setCancelingWa(true);
    setWaActionMsg(null);
    try {
      const res = await fetch('/api/wa-scheduler/clear-pending', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (json.success) {
        setWaActionMsg({ type: 'success', text: json.message || 'Semua pengiriman otomatis berhasil dibatalkan dan antrean dibersihkan!' });
      } else {
        setWaActionMsg({ type: 'error', text: json.error || 'Gagal membatalkan pengiriman.' });
      }
    } catch {
      setWaActionMsg({ type: 'error', text: 'Kesalahan jaringan saat membatalkan pengiriman.' });
    } finally {
      setCancelingWa(false);
    }
  };

  const handleRescheduleAllWa = async () => {
    if (!window.confirm('Aktifkan & jadwalkan ulang seluruh pengingat mengajar otomatis ke dewan guru?')) {
      return;
    }
    setReschedulingWa(true);
    setWaActionMsg(null);
    try {
      const res = await fetch('/api/wa-scheduler/bulk-reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'all_schedules',
          categories: ['madin'],
          leadTimeMinutes: settings.wa_scheduler_lead_time,
          isLoop: settings.wa_scheduler_is_loop ? 1 : 0,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setWaActionMsg({ type: 'success', text: json.message || 'Pengiriman otomatis berhasil diaktifkan & dijadwalkan ulang!' });
      } else {
        setWaActionMsg({ type: 'error', text: json.error || 'Gagal menjadwalkan ulang pengiriman.' });
      }
    } catch {
      setWaActionMsg({ type: 'error', text: 'Kesalahan jaringan saat menjadwalkan ulang.' });
    } finally {
      setReschedulingWa(false);
    }
  };

  useEffect(() => {
    fetch('/api/auth/me')
      .then(res => res.json())
      .then(data => {
        if (data.success) setMyRole(data.user.role);
      })
      .catch(() => {});
    fetchSettings();
    fetchGSheetStatus();
    fetchTtsStatus();
  }, []);

  const fetchTtsStatus = async () => {
    setLoadingTtsStatus(true);
    try {
      const res = await fetch(`/api/tts/status?t=${Date.now()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json?.data) {
        setTtsStatus(json.data);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingTtsStatus(false);
    }
  };

  const fetchElevenLabsVoices = async () => {
    setLoadingElevenVoices(true);
    setElevenVoicesError('');
    try {
      const res = await fetch(`/api/tts/elevenlabs-voices?t=${Date.now()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.voices)) {
        setElevenVoices(json.voices);
        if (json.voices.length === 0) {
          setElevenVoicesError('Tidak ada suara ditemukan pada akun ElevenLabs ini.');
        }
      } else {
        setElevenVoicesError(json?.error || `HTTP ${res.status}`);
      }
    } catch (err: any) {
      setElevenVoicesError(err?.message || 'Gagal memuat daftar suara ElevenLabs.');
    } finally {
      setLoadingElevenVoices(false);
    }
  };

  const fetchSettings = async () => {
    try {
      const res = await fetch('/api/settings');
      const json = await res.json();
      if (json.success) {
        if (json.server_time) {
          const srvMs = new Date(json.server_time).getTime();
          if (!isNaN(srvMs)) setJamClockOffsetMs(srvMs - Date.now());
        }
        setSettings({
          absensi_otomatis: json.data.absensi_otomatis_guru === '1' || json.data.absensi_otomatis === '1',
          absensi_otomatis_madin: json.data.absensi_otomatis_madin !== '0',
          absensi_otomatis_quran: json.data.absensi_otomatis_quran === '1',
          absensi_otomatis_kegiatan: json.data.absensi_otomatis_kegiatan === '1',
          absensi_otomatis_santri: json.data.absensi_otomatis_santri === '1',
          absensi_otomatis_santri_madin: json.data.absensi_otomatis_santri_madin === '1',
          absensi_otomatis_santri_quran: json.data.absensi_otomatis_santri_quran === '1',
          absensi_otomatis_santri_kegiatan: json.data.absensi_otomatis_santri_kegiatan === '1',
          mode_libur: json.data.mode_libur === '1',
          waktu_tenggang: isNaN(parseInt(json.data.waktu_tenggang_absensi)) ? 2 : parseInt(json.data.waktu_tenggang_absensi),
          waktu_mulai: isNaN(parseInt(json.data.waktu_mulai_absensi)) ? 30 : parseInt(json.data.waktu_mulai_absensi),
          lat_pesantren: json.data.lat_pesantren || '',
          lng_pesantren: json.data.lng_pesantren || '',
          radius_absen: parseInt(json.data.radius_absen) || 50,
          gps_scan_absen_wajib: json.data.gps_scan_absen_wajib !== '0',
          scan_absen_kamar_otomatis: json.data.scan_absen_kamar_otomatis === '1',
          hijri_auto_maghrib: json.data.hijri_auto_maghrib !== '0',
          hijri_ihtiyath_maghrib_menit: isNaN(parseInt(json.data.hijri_ihtiyath_maghrib_menit)) ? 2 : parseInt(json.data.hijri_ihtiyath_maghrib_menit),
          hijri_maghrib_fallback: json.data.hijri_maghrib_fallback || '18:00',
          hijri_offset_hari: isNaN(parseInt(json.data.hijri_offset_hari)) ? 0 : parseInt(json.data.hijri_offset_hari),
          rutinitas_sinkronisasi: json.data.rutinitas_sinkronisasi || 'manual',
          terakhir_sinkronisasi: json.data.terakhir_sinkronisasi || '',
          nomor_cs: json.data.nomor_cs || '+628133129223',
          wa_scheduler_api_key: json.data.wa_scheduler_api_key || 'wa-key-923332d62d67d2511393e0c6d8ff5e59',
          wa_scheduler_lead_time: isNaN(parseInt(json.data.wa_scheduler_lead_time)) ? 15 : parseInt(json.data.wa_scheduler_lead_time),
          wa_scheduler_is_loop: json.data.wa_scheduler_is_loop !== '0',
          wa_scheduler_endpoint: json.data.wa_scheduler_endpoint || 'https://wa.quizb.my.id/api/send.php',
          jeda_panggilan_wali: isNaN(parseInt(json.data.jeda_panggilan_wali)) ? 5 : parseInt(json.data.jeda_panggilan_wali),
          jeda_panggilan_pengurus: isNaN(parseInt(json.data.jeda_panggilan_pengurus)) ? 2 : parseInt(json.data.jeda_panggilan_pengurus),
          radius_panggilan_wali: json.data.radius_panggilan_wali !== '0',
          jam_terlarang_panggilan: sanitizeJamTerlarangConfig(json.data.jam_terlarang_panggilan),
          filter_ucapan_tts: sanitizeFilterUcapanConfig(json.data.filter_ucapan_tts),
          tts_engine_config: sanitizeTtsEngineConfig(json.data.tts_engine_config),
          // Telegram Bot settings
          telegram_bot_token: json.data.telegram_bot_token || '',
          telegram_bot_username: json.data.telegram_bot_username || 'ppma_notif_bot',
          telegram_notification_mode: json.data.telegram_notification_mode || 'both',
          telegram_kepala_madin_putra_chat_id: json.data.telegram_kepala_madin_putra_chat_id || '',
          telegram_kepala_madin_putri_chat_id: json.data.telegram_kepala_madin_putri_chat_id || '',
          telegram_kepala_madin_chat_id: json.data.telegram_kepala_madin_chat_id || '',
          telegram_auto_reminder_guru: json.data.telegram_auto_reminder_guru !== '0',
          telegram_auto_rekap_kepala_madin: json.data.telegram_auto_rekap_kepala_madin !== '0',
          telegram_auto_notif_wali: json.data.telegram_auto_notif_wali !== '0',
        });
        // Periode Akademik Aktif & Ketentuan Tanggal Semester
        const loadedFilter = sanitizeFilterUcapanConfig(json.data.filter_ucapan_tts);
        setFilterCustomDraft(formatFilterWordList(loadedFilter.kata_terlarang_tambahan));
        setFilterWhitelistDraft(formatFilterWordList(loadedFilter.kata_pengecualian));
        if (json.data.semester_aktif) setSemesterAktif(json.data.semester_aktif);
        if (json.data.tahun_ajaran_aktif) setTahunAjaranAktif(json.data.tahun_ajaran_aktif);
        if (
          json.data.periode_filter_mode === 'semua' ||
          json.data.periode_filter_mode === 'otomatis' ||
          json.data.periode_filter_mode === 'kustom'
        ) {
          setPeriodeFilterMode(json.data.periode_filter_mode);
        }
        if (json.data.periode_sem1_mulai !== undefined) setSem1Mulai(json.data.periode_sem1_mulai || '');
        if (json.data.periode_sem1_selesai !== undefined) setSem1Selesai(json.data.periode_sem1_selesai || '');
        if (json.data.periode_sem2_mulai !== undefined) setSem2Mulai(json.data.periode_sem2_mulai || '');
        if (json.data.periode_sem2_selesai !== undefined) setSem2Selesai(json.data.periode_sem2_selesai || '');
      } else {
        setError(json.error || 'Gagal memuat pengaturan');
      }
    } catch (e) {
      setError('Kesalahan jaringan');
    } finally {
      setLoading(false);
    }
  };

  // Fetch info bot Telegram & status webhook
  const fetchTelegramInfo = async () => {
    try {
      const res = await fetch('/api/telegram/test');
      const data = await res.json();
      if (data.success && data.bot_info) {
        setBotInfo(data.bot_info);
      }
    } catch (_) {}

    try {
      const resWb = await fetch('/api/telegram/set-webhook');
      const dataWb = await resWb.json();
      if (dataWb.success) {
        setWebhookStatus({
          is_active: dataWb.is_active,
          webhook_url: dataWb.webhook_url,
          last_error: dataWb.last_error
        });
      }
    } catch (_) {}
  };

  useEffect(() => {
    fetchTelegramInfo();
  }, []);

  const handleTestTelegram = async () => {
    if (!testTgChatId.trim()) {
      alert('Masukkan Chat ID Telegram tujuan uji coba (contoh: 123456789 atau username/chat ID Anda)');
      return;
    }
    setTestingTg(true);
    setTestTgResult(null);
    try {
      const res = await fetch('/api/telegram/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: testTgChatId.trim(),
          bot_token: settings.telegram_bot_token
        })
      });
      const json = await res.json();
      if (json.success) {
        setTestTgResult({ success: true, message: json.message });
      } else {
        setTestTgResult({ success: false, message: json.error || 'Gagal mengirim pesan uji coba Telegram' });
      }
    } catch (err: any) {
      setTestTgResult({ success: false, message: 'Kesalahan jaringan: ' + err.message });
    } finally {
      setTestingTg(false);
    }
  };

  const handleSetWebhook = async () => {
    setSettingWebhook(true);
    setWebhookMsg(null);
    try {
      const res = await fetch('/api/telegram/set-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bot_token: settings.telegram_bot_token
        })
      });
      const json = await res.json();
      if (json.success) {
        setWebhookMsg({ type: 'success', text: json.message });
        setWebhookStatus({ is_active: true, webhook_url: 'https://app.ppmawar.or.id/api/telegram/webhook' });
      } else {
        setWebhookMsg({ type: 'error', text: json.error || 'Gagal memasang webhook' });
      }
    } catch (err: any) {
      setWebhookMsg({ type: 'error', text: 'Kesalahan jaringan: ' + err.message });
    } finally {
      setSettingWebhook(false);
    }
  };

  const handleTestWa = async () => {
    if (!testWaPhone) {
      alert('Masukkan nomor WhatsApp tujuan uji coba (contoh: 081234567890)');
      return;
    }
    setTestingWa(true);
    setTestWaResult(null);
    try {
      const res = await fetch('/api/wa-scheduler/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number: testWaPhone,
          apiKey: settings.wa_scheduler_api_key
        })
      });
      const json = await res.json();
      if (json.success) {
        setTestWaResult({ success: true, message: json.message + ` (Dijadwalkan: ${json.scheduled_time})` });
      } else {
        setTestWaResult({ success: false, message: json.error || 'Gagal mengirim pesan uji coba' });
      }
    } catch (err: any) {
      setTestWaResult({ success: false, message: 'Kesalahan jaringan: ' + err.message });
    } finally {
      setTestingWa(false);
    }
  };

  const updateJamTerlarang = (updater: (prev: JamTerlarangConfig) => JamTerlarangConfig) => {
    setSettings(prev => ({
      ...prev,
      jam_terlarang_panggilan: updater(prev.jam_terlarang_panggilan),
    }));
  };

  const handleAddJamTerlarangSlot = () => {
    const newSlot: JamTerlarangSlot = {
      id: `slot-${Date.now()}`,
      label: '',
      mulai: '12:00',
      selesai: '12:30',
      hari: [],
      aktif: true,
    };
    updateJamTerlarang(prev => ({
      ...prev,
      slots: [...prev.slots, newSlot],
    }));
  };

  const handleToggleJamTerlarangDay = (slotId: string, day: string) => {
    updateJamTerlarang(prev => ({
      ...prev,
      slots: prev.slots.map(s => {
        if (s.id !== slotId) return s;
        const exists = s.hari.includes(day);
        return {
          ...s,
          hari: exists ? s.hari.filter(d => d !== day) : [...s.hari, day],
        };
      }),
    }));
  };

  const handleLoadJamPresets = () => {
    if (
      settings.jam_terlarang_panggilan.slots.length > 0 &&
      !confirm('Muat ulang daftar preset bawaan (Subuh, Dzuhur, Jumat, Ashar, Maghrib-Isya, Malam)? Daftar jam saat ini akan diganti dengan preset standar.')
    ) {
      return;
    }
    updateJamTerlarang(prev => ({
      ...prev,
      slots: createDefaultJamTerlarangPresets(),
    }));
  };

  const handleUpdateJamSlot = (slotId: string, patch: Partial<JamTerlarangSlot>) => {
    updateJamTerlarang(prev => ({
      ...prev,
      slots: prev.slots.map(s => (s.id === slotId ? { ...s, ...patch } : s)),
    }));
  };

  const handleRemoveJamSlot = (slotId: string) => {
    updateJamTerlarang(prev => ({
      ...prev,
      slots: prev.slots.filter(s => s.id !== slotId),
    }));
  };

  const handleClearJamSlotDays = (slotId: string) => {
    handleUpdateJamSlot(slotId, { hari: [] });
  };

  const updateFilterUcapan = (updater: (prev: FilterUcapanConfig) => FilterUcapanConfig) => {
    setSettings(prev => ({
      ...prev,
      filter_ucapan_tts: updater(prev.filter_ucapan_tts),
    }));
  };

  useEffect(() => {
    const syncTick = () => setJamPreviewNowMs(Date.now() + jamClockOffsetMs);
    syncTick();
    const timer = setInterval(syncTick, 15000);
    return () => clearInterval(timer);
  }, [jamClockOffsetMs]);

  useEffect(() => {
    if (loading || (myRole && myRole !== 'admin')) {
      setIsSettingsCardVisible(false);
      setIsSubmitRowVisible(false);
      return;
    }

    const cardEl = settingsCardRef.current;
    const submitEl = settingsSubmitRowRef.current;
    if (!cardEl || typeof IntersectionObserver === 'undefined') return;

    const cardObserver = new IntersectionObserver(
      (entries) => {
        setIsSettingsCardVisible(Boolean(entries[0]?.isIntersecting));
      },
      { threshold: 0, rootMargin: '-80px 0px -80px 0px' }
    );
    cardObserver.observe(cardEl);

    let submitObserver: IntersectionObserver | null = null;
    if (submitEl) {
      submitObserver = new IntersectionObserver(
        (entries) => {
          setIsSubmitRowVisible(Boolean(entries[0]?.isIntersecting));
        },
        { threshold: 0.1 }
      );
      submitObserver.observe(submitEl);
    }

    return () => {
      cardObserver.disconnect();
      submitObserver?.disconnect();
    };
  }, [loading, myRole]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (waktuMulaiError) {
      setError(`Waktu Mulai (Menit): ${waktuMulaiError}`);
      document.getElementById('field-waktu-mulai')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (waktuTenggangError) {
      setError(`Waktu Tenggang (Jam): ${waktuTenggangError}`);
      document.getElementById('field-waktu-tenggang')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const jamErr = validateJamTerlarangConfig(settings.jam_terlarang_panggilan);
    if (jamErr) {
      setError(jamErr);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!confirm('Anda yakin ingin menyimpan perubahan pengaturan sistem?')) {
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      const json = await res.json();
      if (json.success) {
        setSuccess('Pengaturan berhasil disimpan!');
        setIsSavedSuccess(true);
        setTimeout(() => {
          setSuccess('');
          setIsSavedSuccess(false);
        }, 3500);
      } else {
        setError(json.error || 'Gagal menyimpan pengaturan');
      }
    } catch (e) {
      setError('Kesalahan jaringan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [syncSuccess, setSyncSuccess] = useState('');
  const [syncInfo, setSyncInfo] = useState<any>(null);

  // Google Sheets Sync
  const [gsheetSyncing, setGsheetSyncing] = useState(false);
  const [gsheetError, setGsheetError] = useState('');
  const [gsheetSuccess, setGsheetSuccess] = useState('');
  const [gsheetResults, setGsheetResults] = useState<any>(null);
  const [lastGSheetSync, setLastGSheetSync] = useState<string | null>(null);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string>('');

  // Setup Asrama
  const [showSetupAsrama, setShowSetupAsrama] = useState(false);
  const [asramaData, setAsramaData] = useState<any>(null);
  const [loadingAsrama, setLoadingAsrama] = useState(false);
  const [fixingAsrama, setFixingAsrama] = useState(false);
  const [fixAsramaResult, setFixAsramaResult] = useState<any>(null);
  const [fixAsramaError, setFixAsramaError] = useState('');

  // Sort state untuk tabel Akun Pengurus Asrama
  const [asramaSortKey, setAsramaSortKey] = useState<string>('nama_kamar');
  const [asramaSortDir, setAsramaSortDir] = useState<'asc' | 'desc'>('asc');

  const handleAsramaSort = (key: string) => {
    if (asramaSortKey === key) {
      setAsramaSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setAsramaSortKey(key);
      setAsramaSortDir('asc');
    }
  };

  const getSortedAsramaUsers = (users: any[]) => {
    if (!users) return [];
    return [...users].sort((a, b) => {
      let valA = a[asramaSortKey] ?? '';
      let valB = b[asramaSortKey] ?? '';
      // Numeric sort untuk kamar_id
      if (asramaSortKey === 'kamar_id') {
        valA = Number(valA) || 0;
        valB = Number(valB) || 0;
        return asramaSortDir === 'asc' ? valA - valB : valB - valA;
      }
      // Sort status: OK dulu atau Kosong dulu
      if (asramaSortKey === 'status') {
        valA = a.nama_asrama ? 1 : 0;
        valB = b.nama_asrama ? 1 : 0;
        return asramaSortDir === 'asc' ? valB - valA : valA - valB;
      }
      return asramaSortDir === 'asc'
        ? String(valA).localeCompare(String(valB), 'id', { numeric: true })
        : String(valB).localeCompare(String(valA), 'id', { numeric: true });
    });
  };

  const AsramaSortIcon = ({ col }: { col: string }) => {
    if (asramaSortKey !== col) return <span className="ml-1 text-gray-300 dark:text-gray-600">⇅</span>;
    return asramaSortDir === 'asc'
      ? <span className="ml-1 text-amber-500">↑</span>
      : <span className="ml-1 text-amber-500">↓</span>;
  };

  // Sort state untuk tabel semua kamar
  const [kamarSortKey, setKamarSortKey] = useState<string>('nama_kamar');
  const [kamarSortDir, setKamarSortDir] = useState<'asc' | 'desc'>('asc');

  const handleKamarSort = (key: string) => {
    if (kamarSortKey === key) {
      setKamarSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setKamarSortKey(key);
      setKamarSortDir('asc');
    }
  };

  const getSortedKamar = (kamar: any[]) => {
    if (!kamar) return [];
    return [...kamar].sort((a, b) => {
      let valA = a[kamarSortKey] ?? '';
      let valB = b[kamarSortKey] ?? '';
      if (kamarSortKey === 'kamar_id') {
        valA = Number(valA) || 0;
        valB = Number(valB) || 0;
        return kamarSortDir === 'asc' ? valA - valB : valB - valA;
      }
      return kamarSortDir === 'asc'
        ? String(valA).localeCompare(String(valB), 'id', { numeric: true })
        : String(valB).localeCompare(String(valA), 'id', { numeric: true });
    });
  };

  const KamarSortIcon = ({ col }: { col: string }) => {
    if (kamarSortKey !== col) return <span className="ml-1 text-gray-300 dark:text-gray-600">⇅</span>;
    return kamarSortDir === 'asc'
      ? <span className="ml-1 text-amber-500">↑</span>
      : <span className="ml-1 text-amber-500">↓</span>;
  };

  const fetchGSheetStatus = async () => {
    try {
      const res = await fetch('/api/sync/status');
      const json = await res.json();
      if (json.success) {
        setLastGSheetSync(json.last_sync);
        setSpreadsheetUrl(json.spreadsheet_url || '');
      }
    } catch { /* abaikan */ }
  };

  const handleSyncGSheet = async () => {
    setGsheetSyncing(true);
    setGsheetError('');
    setGsheetSuccess('');
    setGsheetResults(null);
    try {
      const res = await fetch('/api/sync/googlesheet', { method: 'POST' });
      const json = await res.json();
      if (json.success || json.results) {
        setGsheetSuccess(json.message || 'Sinkronisasi ke Google Sheets berhasil!');
        setGsheetResults(json.results);
        setLastGSheetSync(json.synced_at);
        if (json.spreadsheet_url) setSpreadsheetUrl(json.spreadsheet_url);
      } else {
        setGsheetError(json.error || 'Gagal sinkronisasi ke Google Sheets');
      }
    } catch (e) {
      setGsheetError('Kesalahan jaringan saat sinkronisasi Google Sheets');
    } finally {
      setGsheetSyncing(false);
    }
  };

  const fetchAsramaData = async () => {
    setLoadingAsrama(true);
    setFixAsramaError('');
    try {
      const res = await fetch('/api/debug/setup-asrama');
      const json = await res.json();
      if (json.error) {
        setFixAsramaError(json.error);
      } else {
        setAsramaData(json);
      }
    } catch (e) {
      setFixAsramaError('Gagal memuat data asrama');
    } finally {
      setLoadingAsrama(false);
    }
  };

  const handleAutoFixAsrama = async () => {
    if (!confirm('Auto-fix akan mengisi kolom nama_asrama berdasarkan pola nama kamar (misal A1→Asrama A). Lanjutkan?')) return;
    setFixingAsrama(true);
    setFixAsramaError('');
    setFixAsramaResult(null);
    try {
      const res = await fetch('/api/debug/setup-asrama', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'auto' })
      });
      const json = await res.json();
      if (json.error) {
        setFixAsramaError(json.error);
      } else {
        setFixAsramaResult(json);
        // Refresh data
        await fetchAsramaData();
      }
    } catch (e) {
      setFixAsramaError('Gagal melakukan auto-fix');
    } finally {
      setFixingAsrama(false);
    }
  };

  const handleSyncManual = async () => {
    setSyncing(true);
    setSyncError('');
    setSyncSuccess('');
    setSyncInfo(null);

    try {
      const res = await fetch('/api/sync/murid');
      const json = await res.json();
      if (json.success) {
        setSyncSuccess('Sinkronisasi data santri berhasil dilakukan!');
        setSyncInfo({
          total: json.total_data_mitra || 0,
          new_students: json.new_students || 0,
          updated_students: json.updated_students || 0
        });
        
        // Perbarui tanggal terakhir sinkronisasi di state local
        setSettings(prev => ({
          ...prev,
          terakhir_sinkronisasi: new Date().toISOString()
        }));
      } else {
        setSyncError(json.error || json.message || 'Gagal sinkronisasi data santri');
      }
    } catch (e) {
      setSyncError('Kesalahan jaringan saat melakukan sinkronisasi');
    } finally {
      setSyncing(false);
    }
  };

  if (loading) return <div className="p-10 text-center animate-pulse text-gray-400 font-bold">Memuat Pengaturan...</div>;

  if (myRole && myRole !== 'admin') {
    return (
      <div className="p-8 max-w-xl mx-auto text-center space-y-4 mt-12">
        <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 text-red-600 rounded-full flex items-center justify-center mx-auto">
          <ShieldAlert size={32} />
        </div>
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100">Akses Dibatasi</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Hanya Admin Utama yang memiliki hak akses untuk mengubah konfigurasi dan pengaturan sistem.
        </p>
        <Link href="/dashboard" className="inline-block px-5 py-2.5 bg-slate-800 text-white font-bold rounded-xl text-sm hover:bg-slate-700 transition-colors">
          Kembali ke Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto pb-20 space-y-6">
      <div className="bg-gradient-to-r from-slate-800 to-slate-700 dark:from-slate-900 dark:to-slate-800 rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute -right-4 -top-10 opacity-20 text-white">
          <Settings size={150} className="animate-[spin_20s_linear_infinite]" />
        </div>
        <div className="relative z-10">
          <h1 className="text-3xl font-extrabold text-white block sm:flex sm:items-center sm:gap-3">
            <Settings size={32} className="inline-block align-[-0.18em] mr-2.5 sm:mr-0 shrink-0" />
            Pengaturan Sistem
          </h1>
          <p className="text-slate-300 mt-2 text-sm">
            Kontrol absensi otomatis dan preferensi sistem lainnya. 
            Sangat berguna untuk mengantisipasi libur panjang atau masa ujian.
          </p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 text-red-600 p-4 rounded-xl border border-red-200 font-bold flex items-center gap-2">
          <AlertTriangle size={20} /> {error}
        </div>
      )}

      {success && (
        <>
          {/* Floating Toast Pop-up */}
          <div className="fixed top-5 right-5 z-[999] max-w-sm bg-emerald-600 text-white px-5 py-3.5 rounded-2xl shadow-2xl border border-emerald-400/40 flex items-center gap-3 animate-pulse">
            <CheckCircle className="w-6 h-6 text-white shrink-0" />
            <div>
              <h4 className="font-bold text-sm">Berhasil Disimpan!</h4>
              <p className="text-xs text-emerald-100">{success}</p>
            </div>
          </div>

          <div className="bg-green-50 text-green-600 p-4 rounded-xl border border-green-200 font-bold flex items-center gap-2">
            <CheckCircle size={20} /> {success}
          </div>
        </>
      )}

      <div ref={settingsCardRef} className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-6 flex items-center gap-2 pb-4 border-b border-gray-100 dark:border-gray-700">
          <Power size={22} className="text-purple-500" />
          Otomatisasi Kehadiran
        </h2>

        <form onSubmit={handleSave} noValidate className="space-y-8" id="settings-form">
          <div className="p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 space-y-4">
            <div>
              <h3 className="font-bold text-gray-800 dark:text-gray-200 block sm:flex sm:items-center sm:gap-2">
                <MessageSquare size={18} className="text-green-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Nomor WhatsApp Layanan Pengguna (CS)
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Nomor WhatsApp ini akan ditampilkan sebagai tombol bantuan di seluruh halaman untuk semua pengguna. Gunakan format kode negara (contoh: +6281234...).
              </p>
            </div>
            <div className="flex items-center gap-4">
              <input 
                type="text" 
                value={settings.nomor_cs}
                onChange={(e) => setSettings({ ...settings, nomor_cs: e.target.value })}
                className="w-full max-w-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-4 py-2 rounded-xl font-bold text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-green-500 transition-all"
              />
            </div>
          </div>

          {/* 1. Status Auto-Alpha Guru & Pembina */}
          <div className="p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-gray-800 dark:text-gray-200 text-lg block sm:flex sm:items-center sm:gap-2">
                  <Users size={20} className="text-blue-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                  Status Auto-Alpha Guru & Pembina (Pengajar)
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  Jika diaktifkan, sistem akan otomatis mencatat status &quot;Alpha&quot; untuk Guru/Pembina yang memiliki jadwal pada hari sebelumnya namun belum melakukan presensi setelah melewati waktu toleransi. Berlaku per-kategori sesuai pilihan di bawah.
                </p>
              </div>
              
              <div className="flex flex-col items-end gap-2 shrink-0">
                <label className="relative inline-flex items-center cursor-pointer scale-125 origin-right">
                  <input 
                    type="checkbox" 
                    className="sr-only peer"
                    checked={settings.absensi_otomatis}
                    onChange={(e) => setSettings({ ...settings, absensi_otomatis: e.target.checked })}
                  />
                  <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-green-300 dark:peer-focus:ring-green-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-green-500"></div>
                </label>
                <span className={`font-black text-sm ${settings.absensi_otomatis ? 'text-green-600' : 'text-gray-400'}`}>
                  {settings.absensi_otomatis ? 'AKTIF' : 'NONAKTIF'}
                </span>
              </div>
            </div>

            {/* Perincian Target Kategori Jadwal Guru */}
            {settings.absensi_otomatis && (
              <div className="pt-4 border-t border-gray-200 dark:border-gray-800 space-y-3">
                <div className="space-y-0.5">
                  <h4 className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Target Kategori Jadwal Otomatis Guru:
                  </h4>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Pilih kategori guru yang ingin diberlakukan pencatatan Alpa otomatis
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* 1. Madin */}
                  <div className={`p-3.5 rounded-xl border transition shadow-sm grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:gap-y-0.5 ${settings.absensi_otomatis_madin ? 'bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/60' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <p className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 font-bold text-sm text-gray-800 dark:text-gray-200 block sm:flex sm:items-center sm:gap-1.5">
                      <BookOpen size={14} className="text-indigo-600 dark:text-indigo-400 inline-block align-[-0.15em] mr-1.5 sm:mr-0 shrink-0" /> Guru Madin
                    </p>
                    <p className="col-start-1 row-start-2 text-[11px] text-gray-500 dark:text-gray-400">Jadwal Madrasah Diniyah</p>
                    <label className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2 relative inline-flex items-center cursor-pointer shrink-0">
                      <input 
                        type="checkbox" 
                        className="sr-only peer"
                        checked={settings.absensi_otomatis_madin}
                        onChange={(e) => setSettings({ ...settings, absensi_otomatis_madin: e.target.checked })}
                      />
                      <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-indigo-600"></div>
                    </label>
                  </div>

                  {/* 2. Qur'an */}
                  <div className={`p-3.5 rounded-xl border transition shadow-sm grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:gap-y-0.5 ${settings.absensi_otomatis_quran ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <p className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 font-bold text-sm text-gray-800 dark:text-gray-200 block sm:flex sm:items-center sm:gap-1.5">
                      <BookOpen size={14} className="text-emerald-600 dark:text-emerald-400 inline-block align-[-0.15em] mr-1.5 sm:mr-0 shrink-0" /> Guru Qur'an
                    </p>
                    <p className="col-start-1 row-start-2 text-[11px] text-gray-500 dark:text-gray-400">Jadwal Kelas Al-Qur'an</p>
                    <label className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2 relative inline-flex items-center cursor-pointer shrink-0">
                      <input 
                        type="checkbox" 
                        className="sr-only peer"
                        checked={settings.absensi_otomatis_quran}
                        onChange={(e) => setSettings({ ...settings, absensi_otomatis_quran: e.target.checked })}
                      />
                      <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-600"></div>
                    </label>
                  </div>

                  {/* 3. Kegiatan Asrama */}
                  <div className={`p-3.5 rounded-xl border transition shadow-sm grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:gap-y-0.5 ${settings.absensi_otomatis_kegiatan ? 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                    <p className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 font-bold text-sm text-gray-800 dark:text-gray-200 block sm:flex sm:items-center sm:gap-1.5">
                      <Users size={14} className="text-amber-600 dark:text-amber-400 inline-block align-[-0.15em] mr-1.5 sm:mr-0 shrink-0" /> Pembina Kegiatan
                    </p>
                    <p className="col-start-1 row-start-2 text-[11px] text-gray-500 dark:text-gray-400">Jadwal Kegiatan Asrama</p>
                    <label className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2 relative inline-flex items-center cursor-pointer shrink-0">
                      <input 
                        type="checkbox" 
                        className="sr-only peer"
                        checked={settings.absensi_otomatis_kegiatan}
                        onChange={(e) => setSettings({ ...settings, absensi_otomatis_kegiatan: e.target.checked })}
                      />
                      <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-amber-600"></div>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Status Auto-Alpha Santri & Murid */}
          <div className="p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="flex-1 min-w-0">
                <h3 className="font-bold text-gray-800 dark:text-gray-200 text-lg block sm:flex sm:items-center sm:gap-2">
                  <GraduationCap size={20} className="text-emerald-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                  Status Auto-Alpha Santri & Murid (Kehadiran Siswa)
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  Jika diaktifkan, sistem akan otomatis mencatat status &quot;Alpha&quot; bagi seluruh Santri/Murid pada jadwal yang belum memiliki absensi sama sekali setelah batas waktu toleransi. Jika dinonaktifkan, santri <strong>tidak akan otomatis dialpakan</strong> meskipun guru/pembina belum mengisi absen.
                </p>
              </div>
              
              <div className="flex flex-col items-end gap-2 shrink-0">
                <label className="relative inline-flex items-center cursor-pointer scale-125 origin-right">
                  <input 
                    type="checkbox" 
                    className="sr-only peer"
                    checked={settings.absensi_otomatis_santri}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSettings(prev => ({
                        ...prev,
                        absensi_otomatis_santri: checked,
                        ...(checked && !prev.absensi_otomatis_santri_madin && !prev.absensi_otomatis_santri_quran && !prev.absensi_otomatis_santri_kegiatan
                          ? { absensi_otomatis_santri_madin: true }
                          : {})
                      }));
                    }}
                  />
                  <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-emerald-300 dark:peer-focus:ring-emerald-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-500"></div>
                </label>
                <span className={`font-black text-sm ${settings.absensi_otomatis_santri ? 'text-emerald-600' : 'text-gray-400'}`}>
                  {settings.absensi_otomatis_santri ? 'AKTIF' : 'NONAKTIF'}
                </span>
              </div>
            </div>

            {/* Perincian Target Kategori Jadwal Santri (Selalu Tampil & Dapat Dikonfigurasi Langsung) */}
            <div className="pt-4 border-t border-gray-200 dark:border-gray-800 space-y-3">
              <div className="space-y-0.5">
                <h4 className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                  Target Kategori Jadwal Otomatis Santri:
                </h4>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Pilih kategori jadwal santri yang ingin diberlakukan pencatatan Alpa otomatis & sinkronisasi laporan rekap
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* 1. Santri Madin */}
                <div className={`p-3.5 rounded-xl border transition shadow-sm grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:gap-y-0.5 ${settings.absensi_otomatis_santri_madin ? 'bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/60' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                  <p className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 font-bold text-sm text-gray-800 dark:text-gray-200 block sm:flex sm:items-center sm:gap-1.5">
                    <BookOpen size={14} className="text-indigo-600 dark:text-indigo-400 inline-block align-[-0.15em] mr-1.5 sm:mr-0 shrink-0" /> Santri Madin
                  </p>
                  <p className="col-start-1 row-start-2 text-[11px] text-gray-500 dark:text-gray-400">Jadwal Madrasah Diniyah</p>
                  <label className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2 relative inline-flex items-center cursor-pointer shrink-0">
                    <input 
                      type="checkbox" 
                      className="sr-only peer"
                      checked={settings.absensi_otomatis_santri_madin}
                      onChange={(e) => {
                        const val = e.target.checked;
                        setSettings(prev => ({
                          ...prev,
                          absensi_otomatis_santri_madin: val,
                          absensi_otomatis_santri: val ? true : prev.absensi_otomatis_santri
                        }));
                      }}
                    />
                    <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-indigo-600"></div>
                  </label>
                </div>

                {/* 2. Santri Qur'an */}
                <div className={`p-3.5 rounded-xl border transition shadow-sm grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:gap-y-0.5 ${settings.absensi_otomatis_santri_quran ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                  <p className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 font-bold text-sm text-gray-800 dark:text-gray-200 block sm:flex sm:items-center sm:gap-1.5">
                    <BookOpen size={14} className="text-emerald-600 dark:text-emerald-400 inline-block align-[-0.15em] mr-1.5 sm:mr-0 shrink-0" /> Santri Qur'an
                  </p>
                  <p className="col-start-1 row-start-2 text-[11px] text-gray-500 dark:text-gray-400">Jadwal Kelas Al-Qur'an</p>
                  <label className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2 relative inline-flex items-center cursor-pointer shrink-0">
                    <input 
                      type="checkbox" 
                      className="sr-only peer"
                      checked={settings.absensi_otomatis_santri_quran}
                      onChange={(e) => {
                        const val = e.target.checked;
                        setSettings(prev => ({
                          ...prev,
                          absensi_otomatis_santri_quran: val,
                          absensi_otomatis_santri: val ? true : prev.absensi_otomatis_santri
                        }));
                      }}
                    />
                    <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-600"></div>
                  </label>
                </div>

                {/* 3. Santri Kegiatan Asrama */}
                <div className={`p-3.5 rounded-xl border transition shadow-sm grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:gap-y-0.5 ${settings.absensi_otomatis_santri_kegiatan ? 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}>
                  <p className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 font-bold text-sm text-gray-800 dark:text-gray-200 block sm:flex sm:items-center sm:gap-1.5">
                    <Users size={14} className="text-amber-600 dark:text-amber-400 inline-block align-[-0.15em] mr-1.5 sm:mr-0 shrink-0" /> Santri Kegiatan Asrama
                  </p>
                  <p className="col-start-1 row-start-2 text-[11px] text-gray-500 dark:text-gray-400">Jadwal Kegiatan Asrama / Kamar</p>
                  <label className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2 relative inline-flex items-center cursor-pointer shrink-0">
                    <input 
                      type="checkbox" 
                      className="sr-only peer"
                      checked={settings.absensi_otomatis_santri_kegiatan}
                      onChange={(e) => {
                        const val = e.target.checked;
                        setSettings(prev => ({
                          ...prev,
                          absensi_otomatis_santri_kegiatan: val,
                          absensi_otomatis_santri: val ? true : prev.absensi_otomatis_santri
                        }));
                      }}
                    />
                    <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-amber-600"></div>
                  </label>
                </div>
              </div>
            </div>

            {/* Opsi Pembersihan Data Alpa Otomatis Santri */}
            <div className="pt-3 border-t border-gray-200 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 min-w-0 text-xs text-gray-500 dark:text-gray-400">
                Terdapat data santri yang terlanjur terisi Alpha otomatis kemarin? Anda dapat mereset / membersihkannya dengan satu klik.
              </div>
              <button
                type="button"
                onClick={handleCleanSantriAlpha}
                disabled={cleaningSantriAlpha}
                className="w-full sm:w-auto block text-center sm:inline-flex sm:items-center sm:justify-center sm:gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 dark:bg-red-950/40 dark:text-red-400 dark:border-red-900/50 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {cleaningSantriAlpha ? (
                  <Loader2 size={13} className="inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0 animate-spin" />
                ) : (
                  <RefreshCw size={13} className="inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                )}
                Bersihkan Alpha Otomatis Santri
              </button>
            </div>
            {cleanSantriAlphaMsg && (
              <p className={`text-xs font-medium ${cleanSantriAlphaMsg.type === 'success' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                {cleanSantriAlphaMsg.text}
              </p>
            )}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700">
            <div className="flex-1 min-w-0">
              <h3 className="font-bold text-gray-800 dark:text-gray-200 text-lg flex items-center gap-2">
                🏖️ Mode Libur Pesantren (Day Off / Libur Mendadak)
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Jika diaktifkan, seluruh proses pencatatan alpa otomatis (Auto-Alpa) dan pengiriman notifikasi pengingat WA dijeda sementara selama masa liburan.
              </p>
            </div>
            
            <div className="flex flex-col items-end gap-2 shrink-0">
              <label className="relative inline-flex items-center cursor-pointer scale-125 origin-right">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={settings.mode_libur}
                  onChange={async (e) => {
                    const isChecked = e.target.checked;
                    if (isChecked) {
                      const confirmClear = window.confirm(
                        'Aktifkan Mode Libur Pesantren?\n\n' +
                        'Sistem juga akan otomatis membatalkan/menghapus seluruh antrean pengingat di WhatsApp Scheduler agar tidak ada guru yang menerima notifikasi saat libur.'
                      );
                      if (confirmClear) {
                        setSettings(prev => ({ ...prev, mode_libur: true }));
                        // Panggil auto-clear pending di background
                        fetch('/api/wa-scheduler/clear-pending', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }).catch(() => {});
                      }
                    } else {
                      setSettings(prev => ({ ...prev, mode_libur: false }));
                    }
                  }}
                />
                <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-green-300 dark:peer-focus:ring-green-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-green-500"></div>
              </label>
              <span className={`font-black text-sm ${settings.mode_libur ? 'text-green-600' : 'text-gray-400'}`}>
                {settings.mode_libur ? 'LIBUR AKTIF' : 'NORMAL / MASUK'}
              </span>
            </div>
          </div>

          {/* Tips Mengelola Libur */}
          <div className="bg-blue-50/80 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800/60 rounded-2xl p-4 space-y-1.5">
            <div className="flex items-center gap-2">
              <Bell className="text-blue-600 dark:text-blue-400 shrink-0" size={18} />
              <h4 className="font-bold text-sm text-blue-900 dark:text-blue-300">Tips Mengelola Libur</h4>
            </div>
            <p className="text-xs leading-relaxed text-blue-800 dark:text-blue-400">
              Ketika Pesantren memasuki masa libur (Ramadhan, haul, atau libur mendadak), aktifkan <strong>Mode Libur Pesantren</strong> ini. Sistem akan otomatis membatalkan pengingat WA dan mencegah sistem mencatat &quot;Alpha&quot; secara terus-menerus ke seluruh dewan guru. Saat kegiatan aktif kembali, matikan mode libur dan tekan tombol <strong>Aktifkan &amp; Jadwalkan Kembali</strong>.
            </p>
          </div>

          <div id="field-waktu-mulai" className={`p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border space-y-4 transition-colors ${waktuMulaiError ? 'border-red-300 dark:border-red-700' : 'border-gray-200 dark:border-gray-700'}`}>
            <div>
              <h3 className="font-bold text-gray-800 dark:text-gray-200 flex items-center gap-2">
                <Clock size={18} className="text-blue-500" />
                Waktu Mulai (Menit)
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Berapa menit batas waktu yang diberikan kepada pengajar untuk dapat mengakses absen sebelum kelas/kegiatan dimulai.
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="120"
                  inputMode="numeric"
                  value={settings.waktu_mulai}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setSettings({ ...settings, waktu_mulai: isNaN(val) ? 0 : val });
                  }}
                  aria-invalid={Boolean(waktuMulaiError)}
                  title="Batas nilai: 0 sampai 120 menit"
                  className={`w-[68px] bg-white dark:bg-gray-800 border px-2 py-2 rounded-xl text-center font-bold tabular-nums text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                    waktuMulaiError
                      ? 'border-red-500 dark:border-red-500 ring-2 ring-red-400/30 focus:ring-red-500'
                      : 'border-gray-300 dark:border-gray-600 focus:ring-purple-500'
                  }`}
                />
                <span className="text-sm font-bold text-gray-400">Menit sebelum jadwal</span>
              </div>
              {waktuMulaiError ? (
                <div role="alert" className="inline-flex items-start gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-3 py-1.5 rounded-xl">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>{waktuMulaiError}</span>
                </div>
              ) : (
                <p className="text-[11px] text-gray-400 dark:text-gray-500">Batas pengisian: 0–120 menit</p>
              )}
            </div>
          </div>

          <div id="field-waktu-tenggang" className={`p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border space-y-4 transition-colors ${waktuTenggangError ? 'border-red-300 dark:border-red-700' : 'border-gray-200 dark:border-gray-700'}`}>
            <div>
              <h3 className="font-bold text-gray-800 dark:text-gray-200 flex items-center gap-2">
                <AlertTriangle size={18} className="text-orange-500" />
                Waktu Tenggang (Jam)
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Berapa jam batas waktu yang diberikan kepada pengajar untuk absen setelah kelas/kegiatan dimulai sebelum sistem menyatakan "Alpha".
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="0"
                  max="24"
                  inputMode="numeric"
                  value={settings.waktu_tenggang}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setSettings({ ...settings, waktu_tenggang: isNaN(val) ? 0 : val });
                  }}
                  aria-invalid={Boolean(waktuTenggangError)}
                  title="Batas nilai: 0 sampai 24 jam"
                  className={`w-[56px] bg-white dark:bg-gray-800 border px-2 py-2 rounded-xl text-center font-bold tabular-nums text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                    waktuTenggangError
                      ? 'border-red-500 dark:border-red-500 ring-2 ring-red-400/30 focus:ring-red-500'
                      : 'border-gray-300 dark:border-gray-600 focus:ring-purple-500'
                  }`}
                />
                <span className="text-sm font-bold text-gray-400">Jam setelah kelas dimulai</span>
              </div>
              {waktuTenggangError ? (
                <div role="alert" className="inline-flex items-start gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-3 py-1.5 rounded-xl">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>{waktuTenggangError}</span>
                </div>
              ) : (
                <p className="text-[11px] text-gray-400 dark:text-gray-500">Batas pengisian: 0–24 jam</p>
              )}
            </div>
          </div>
        {/* Form continues below in the location section */}

          <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-600">
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-6 block sm:flex sm:items-center sm:gap-2">
          <AlertTriangle size={22} className="text-red-500 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
          Pengaturan Lokasi Pesantren (Radius Absen)
        </h2>
        
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700">
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Latitude Pesantren</label>
              <input 
                type="text" 
                value={settings.lat_pesantren}
                onChange={(e) => setSettings({ ...settings, lat_pesantren: e.target.value })}
                placeholder="-7.1234567"
                className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-4 py-2 rounded-xl text-sm font-bold focus:ring-2 focus:ring-red-500"
              />
            </div>
            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700">
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Longitude Pesantren</label>
              <input 
                type="text" 
                value={settings.lng_pesantren}
                onChange={(e) => setSettings({ ...settings, lng_pesantren: e.target.value })}
                placeholder="112.1234567"
                className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-4 py-2 rounded-xl text-sm font-bold focus:ring-2 focus:ring-red-500"
              />
            </div>
          </div>
          
          <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col md:flex-row md:items-center justify-between gap-4 md:gap-6">
            <div className="flex-1 min-w-0">
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300">Batas Jarak Radius (Meter)</label>
              <p className="text-xs text-gray-500 mt-1">Jarak maksimal Guru dari titik pesantren agar diizinkan menekan tombol Absen.</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input 
                type="number" 
                min="10" 
                max="5000" 
                value={settings.radius_absen}
                onChange={(e) => setSettings({ ...settings, radius_absen: parseInt(e.target.value) || 50 })}
                className="w-24 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-4 py-2 rounded-xl text-center font-bold focus:ring-2 focus:ring-red-500"
              />
              <span className="text-sm font-bold text-gray-500">Meter</span>
            </div>
          </div>

          <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col md:flex-row md:items-center justify-between gap-4 md:gap-6">
            <div className="flex-1 min-w-0">
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300">Kunci Lokasi GPS pada Scan Kamera (QR &amp; Face AI)</label>
              <p className="text-xs text-gray-500 mt-1">
                Wajibkan perangkat yang digunakan untuk scan kamera terverifikasi berada di dalam radius pesantren saat memindai kartu atau wajah santri.
              </p>
            </div>
            <div className="shrink-0">
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={settings.gps_scan_absen_wajib} 
                  onChange={(e) => setSettings({ ...settings, gps_scan_absen_wajib: e.target.checked })} 
                  className="sr-only peer" 
                />
                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-600"></div>
              </label>
            </div>
          </div>

          <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col md:flex-row md:items-center justify-between gap-4 md:gap-6">
            <div className="flex-1 min-w-0">
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-300">Catat Absensi Kamar Otomatis Saat Scan (QR &amp; Face AI)</label>
              <p className="text-xs text-gray-500 mt-1">
                Jika nonaktif (disarankan), scan hanya mencatat pada jadwal yang sedang aktif saja dan menolak scan di luar jadwal. Aktifkan bila ingin setiap scan santri otomatis ikut tercatat di absensi kamar harian.
              </p>
            </div>
            <div className="shrink-0">
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.scan_absen_kamar_otomatis}
                  onChange={(e) => setSettings({ ...settings, scan_absen_kamar_otomatis: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-600"></div>
              </label>
            </div>
          </div>
        </div>
      </div>

      <HijriCalendarSettingsCard
        latPesantren={settings.lat_pesantren}
        lngPesantren={settings.lng_pesantren}
        hijriAutoMaghrib={settings.hijri_auto_maghrib}
        hijriIhtiyathMenit={settings.hijri_ihtiyath_maghrib_menit}
        hijriMaghribFallback={settings.hijri_maghrib_fallback}
        hijriOffsetHari={settings.hijri_offset_hari}
        onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
      />

          {/* ═══════════════════════════════════════════════════════════════════ */}
          {/* Pengaturan Integrasi Telegram Bot Resmi (@ppma_notif_bot) */}
          {/* ═══════════════════════════════════════════════════════════════════ */}
          <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-600 space-y-6">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="hidden sm:flex p-2 bg-sky-500 text-white rounded-xl shadow-sm shrink-0">
                  <Send size={18} />
                </div>
                <div className="min-w-0 leading-snug sm:leading-tight">
                  <h2 className="inline sm:block text-base sm:text-xl font-bold text-gray-800 dark:text-gray-100 mr-1.5 sm:mr-0">
                    <span className="inline-flex sm:hidden items-center justify-center w-5 h-5 rounded-md bg-sky-500 text-white align-[-0.2em] mr-1.5">
                      <Send size={12} />
                    </span>
                    Integrasi Telegram Bot Resmi
                  </h2>
                  <span className="inline-block align-middle whitespace-nowrap shrink-0 sm:mt-1 text-[10px] sm:text-xs font-extrabold bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300 px-2.5 py-0.5 rounded-full">
                    100% Anti-Banned &amp; Gratis
                  </span>
                </div>
              </div>

              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                Kirim pengingat jadwal guru, rekap Kepala Madin, dan notifikasi santri secara otomatis tanpa risiko nomor diblokir.
              </p>

              <div className="flex justify-center pt-1">
                <a
                  href={`https://t.me/${settings.telegram_bot_username || 'ppma_notif_bot'}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full sm:w-auto text-center justify-center bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 border border-sky-300 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-bold px-4 py-2.5 rounded-xl inline-flex items-center gap-1.5 transition-all shadow-sm"
                >
                  <ExternalLink size={13} />
                  Buka @{settings.telegram_bot_username || 'ppma_notif_bot'}
                </a>
              </div>
            </div>

            {/* Status Bot & Webhook Banner */}
            <div className="p-4 bg-gradient-to-r from-sky-50 via-blue-50 to-indigo-50 dark:from-sky-950/30 dark:via-blue-950/20 dark:to-indigo-950/30 rounded-2xl border border-sky-200/80 dark:border-sky-800/40 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="text-center sm:text-left leading-relaxed sm:leading-snug sm:flex sm:items-center sm:justify-between sm:gap-2">
                  <span className="inline text-[11px] sm:text-xs font-bold text-sky-950 dark:text-sky-200 mr-1.5 sm:mr-0 break-words">
                    🤖 <strong>{botInfo?.first_name || 'PPMA Notifikasi Bot'}</strong> (@{botInfo?.username || settings.telegram_bot_username})
                  </span>
                  <span className="inline-flex align-middle whitespace-nowrap shrink-0 text-[10px] sm:text-[11px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-extrabold px-2 py-0.5 rounded-full items-center gap-1">
                    <CheckCircle size={10} className="shrink-0" /> Token Terverifikasi
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap text-xs text-sky-800/80 dark:text-sky-400">
                  <span>Webhook URL:</span>
                  <code 
                    className="font-mono bg-white/70 dark:bg-black/30 px-1.5 py-0.5 rounded text-[11px] max-w-[210px] sm:max-w-xs truncate inline-block align-middle"
                    title="https://app.ppmawar.or.id/api/telegram/webhook"
                  >
                    .../api/telegram/webhook
                  </code>
                  {webhookStatus?.is_active && (
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 text-[11px]">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                      Webhook Aktif
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSetWebhook}
                disabled={settingWebhook}
                className="bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
              >
                {settingWebhook ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                {settingWebhook ? 'Mendaftarkan...' : 'Pasang / Perbarui Webhook'}
              </button>
            </div>

            {webhookMsg && (
              <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                webhookMsg.type === 'success'
                  ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200 border border-emerald-300'
                  : 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200 border border-red-300'
              }`}>
                {webhookMsg.type === 'success' ? <CheckCircle size={15} className="text-emerald-600 shrink-0" /> : <AlertTriangle size={15} className="text-red-600 shrink-0" />}
                <span>{webhookMsg.text}</span>
              </div>
            )}

            {/* Grid Konfigurasi Bot */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Bot Token */}
              <div className="p-4 bg-sky-50/50 dark:bg-sky-950/20 rounded-xl border border-sky-200/60 dark:border-sky-800/40">
                <label className="block text-xs font-bold text-sky-900 dark:text-sky-300 uppercase tracking-wider mb-2">
                  HTTP API Bot Token
                </label>
                <input 
                  type="text" 
                  value={settings.telegram_bot_token}
                  onChange={(e) => setSettings({ ...settings, telegram_bot_token: e.target.value })}
                  placeholder="123456789:ABCdefGHI..."
                  className="w-full bg-white dark:bg-gray-800 border border-sky-300 dark:border-sky-700 px-4 py-2.5 rounded-xl text-sm font-mono font-bold text-sky-950 dark:text-sky-200 focus:ring-2 focus:ring-sky-500 transition-all"
                />
                <p className="text-[11px] text-sky-700 dark:text-sky-400 mt-1.5">
                  Token resmi dari @BotFather untuk bot @{settings.telegram_bot_username}
                </p>
              </div>

              {/* Mode Penyiaran Notifikasi */}
              <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700">
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                  Pilihan Jalur Pengiriman Otomatis
                </label>
                <select
                  value={settings.telegram_notification_mode}
                  onChange={(e) => setSettings({ ...settings, telegram_notification_mode: e.target.value as any })}
                  className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-4 py-2.5 rounded-xl text-sm font-bold text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-sky-500"
                >
                  <option value="both">🔄 Dual-Channel: Telegram & WhatsApp Sekaligus</option>
                  <option value="telegram_only">⚡ Hanya Telegram (Rekomendasi - Instan & Bebas Blokir)</option>
                  <option value="wa_only">💬 Hanya WhatsApp (Gateway wa.quizb.my.id)</option>
                </select>
                <p className="text-[11px] text-gray-400 mt-1.5">
                  Fitur manual WhatsApp di halaman notifikasi tetap dapat digunakan kapan saja.
                </p>
              </div>
            </div>

            {/* Konfigurasi Chat ID Kepala Madin */}
            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 space-y-4">
              <div>
                <h4 className="font-bold text-sm text-gray-800 dark:text-gray-200">
                  Pairing Telegram Kepala Madrasah Diniyah (Madin)
                </h4>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Kepala Madin cukup klik link di bawah dari HP beliau untuk menghubungkan akun Telegram secara otomatis.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Kepala Madin Putra */}
                <div className="p-3 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 space-y-2">
                  <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                      Kepala Madin Putra
                    </label>
                    <a
                      href={`https://t.me/${settings.telegram_bot_username || 'ppma_notif_bot'}?start=kepala_madin_putra`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ExternalLink size={11} className="shrink-0" /> Link Pairing Putra
                    </a>
                  </div>
                  <input 
                    type="text"
                    value={settings.telegram_kepala_madin_putra_chat_id}
                    onChange={(e) => setSettings({ ...settings, telegram_kepala_madin_putra_chat_id: e.target.value })}
                    placeholder="Chat ID Telegram (contoh: 123456789)"
                    className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-xs font-mono font-bold text-gray-800 dark:text-gray-200 focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Kepala Madin Putri */}
                <div className="p-3 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 space-y-2">
                  <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <label className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                      Kepala Madin Putri
                    </label>
                    <a
                      href={`https://t.me/${settings.telegram_bot_username || 'ppma_notif_bot'}?start=kepala_madin_putri`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ExternalLink size={11} className="shrink-0" /> Link Pairing Putri
                    </a>
                  </div>
                  <input 
                    type="text"
                    value={settings.telegram_kepala_madin_putri_chat_id}
                    onChange={(e) => setSettings({ ...settings, telegram_kepala_madin_putri_chat_id: e.target.value })}
                    placeholder="Chat ID Telegram (contoh: 123456789)"
                    className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 px-3 py-2 rounded-lg text-xs font-mono font-bold text-gray-800 dark:text-gray-200 focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>
            </div>

            {/* Kotak Uji Coba Kirim Pesan Telegram */}
            <div className="p-4 bg-sky-50/60 dark:bg-sky-950/20 rounded-xl border border-sky-200/80 dark:border-sky-800/40">
              <h4 className="font-bold text-xs uppercase tracking-wider text-sky-900 dark:text-sky-300 mb-1 block sm:flex sm:items-center sm:gap-1.5 leading-snug">
                <Send size={14} className={`inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0 ${testingTg ? 'animate-spin' : ''}`} />
                Uji Coba Kirim Pesan ke Telegram
              </h4>
              <p className="text-xs text-sky-700 dark:text-sky-400 mb-3">
                Kirim pesan pengujian untuk memverifikasi apakah bot dapat mengirimkan pesan ke Chat ID tujuan secara instan.
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input 
                  type="text" 
                  value={testTgChatId}
                  onChange={(e) => setTestTgChatId(e.target.value)}
                  placeholder="Chat ID Telegram Tujuan (contoh: 123456789)"
                  className="bg-white dark:bg-gray-800 border border-sky-300 dark:border-sky-700 px-3 py-2 rounded-xl text-sm font-medium text-gray-800 dark:text-gray-200 focus:ring-2 focus:ring-sky-500 flex-1"
                />
                <button
                  type="button"
                  onClick={handleTestTelegram}
                  disabled={testingTg}
                  className="bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                >
                  {testingTg ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {testingTg ? 'Mengirim...' : 'Kirim Pesan Tes Telegram'}
                </button>
              </div>
              {testTgResult && (
                <div className={`mt-2.5 p-2.5 rounded-lg text-xs font-bold flex items-center gap-2 ${
                  testTgResult.success 
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-300' 
                    : 'bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300 border border-red-300'
                }`}>
                  {testTgResult.success ? <CheckCircle size={14} /> : <AlertTriangle size={14} />}
                  <span>{testTgResult.message}</span>
                </div>
              )}
            </div>
          </div>

          {/* Pengaturan Integrasi WhatsApp Scheduler */}
          <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-600 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2">
                  <Bell size={22} className="text-emerald-500 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
                  Integrasi Otomatisasi WhatsApp (wa.quizb.my.id)
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Kirim pengingat absensi guru otomatis tanpa perlu mengklik tautan secara manual. Pesan diproses via HP Android Admin.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-xl border border-emerald-200/60 dark:border-emerald-800/40">
                <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-300 uppercase tracking-wider mb-2">
                  API Key WA Scheduler
                </label>
                <input 
                  type="text" 
                  value={settings.wa_scheduler_api_key}
                  onChange={(e) => setSettings({ ...settings, wa_scheduler_api_key: e.target.value })}
                  placeholder="wa-key-..."
                  className="w-full bg-white dark:bg-gray-800 border border-emerald-300 dark:border-emerald-700 px-4 py-2.5 rounded-xl text-sm font-mono font-bold text-emerald-950 dark:text-emerald-200 focus:ring-2 focus:ring-emerald-500 transition-all"
                />
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1.5">
                  Diperoleh dari dashboard akun Anda di <a href="https://wa.quizb.my.id/user_dashboard.php" target="_blank" rel="noreferrer" className="underline font-bold">wa.quizb.my.id</a>
                </p>
              </div>

              <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700">
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                  Waktu Pengingat Sebelum Masuk (Menit)
                </label>
                <div className="flex items-center gap-3">
                  <input 
                    type="number" 
                    min="0" 
                    max="180" 
                    value={settings.wa_scheduler_lead_time}
                    onChange={(e) => setSettings({ ...settings, wa_scheduler_lead_time: parseInt(e.target.value) || 0 })}
                    className="w-24 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-4 py-2 rounded-xl text-center font-bold text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Menit sebelum jam mulai kelas/kegiatan
                  </span>
                </div>
                <p className="text-[11px] text-gray-400 mt-1.5">
                  Misal diisi 15, jadwal jam 14:00 akan dikirimkan otomatis pada pukul 13:45.
                </p>
              </div>
            </div>

            {/* Opsi Weekly Looping Sesuai Hari Mengajar */}
            <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h4 className="font-bold text-sm text-gray-800 dark:text-gray-200">Ulangi Pengiriman Mingguan (Weekly Looping Sesuai Hari Mengajar)</h4>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Aktifkan agar jadwal pengingat berulang otomatis setiap pekan tepat pada hari dan jam mengajar guru (misal jadwal Ahad berulang tiap Ahad, bukan tiap hari).
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input 
                  type="checkbox" 
                  className="sr-only peer"
                  checked={settings.wa_scheduler_is_loop}
                  onChange={(e) => setSettings({ ...settings, wa_scheduler_is_loop: e.target.checked })}
                />
                <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-500"></div>
                <span className={`ml-3 text-xs font-bold ${settings.wa_scheduler_is_loop ? 'text-emerald-600' : 'text-gray-400'}`}>
                  {settings.wa_scheduler_is_loop ? 'Looping Mingguan Aktif' : 'Sekali Saja'}
                </span>
              </label>
            </div>

            {/* Kotak Uji Coba Koneksi Langsung */}
            <div className="p-4 bg-blue-50/60 dark:bg-blue-950/20 rounded-xl border border-blue-200/80 dark:border-blue-800/40">
              <h4 className="font-bold text-xs uppercase tracking-wider text-blue-900 dark:text-blue-300 mb-1 block sm:flex sm:items-center sm:gap-1.5 leading-snug">
                <RefreshCw size={14} className={`inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0 ${testingWa ? 'animate-spin' : ''}`} />
                Uji Coba Kirim Pesan Tes ke WhatsApp
              </h4>
              <p className="text-xs text-blue-700 dark:text-blue-400 mb-3">
                Kirim pesan pengujian untuk memverifikasi apakah server WA Scheduler dan APK Android di HP Anda aktif.
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input 
                  type="text" 
                  value={testWaPhone}
                  onChange={(e) => setTestWaPhone(e.target.value)}
                  placeholder="Nomor WA Tujuan (Contoh: 081234567890)"
                  className="bg-white dark:bg-gray-800 border border-blue-300 dark:border-blue-700 px-3 py-2 rounded-xl text-sm font-medium text-gray-800 dark:text-gray-200 focus:ring-2 focus:ring-blue-500 flex-1"
                />
                <button
                  type="button"
                  onClick={handleTestWa}
                  disabled={testingWa}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-all shadow-sm block text-center sm:flex sm:items-center sm:justify-center sm:gap-1.5 disabled:opacity-50 shrink-0"
                >
                  {testingWa ? (
                    <Loader2 size={14} className="inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0 animate-spin" />
                  ) : (
                    <Save size={14} className="inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                  )}
                  {testingWa ? 'Mengirim...' : 'Kirim Pesan Tes'}
                </button>
              </div>
              {testWaResult && (
                <div className={`mt-2.5 p-2.5 rounded-lg text-xs font-bold flex items-center gap-2 ${
                  testWaResult.success 
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-300' 
                    : 'bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300 border border-red-300'
                }`}>
                  {testWaResult.success ? <CheckCircle size={14} /> : <AlertTriangle size={14} />}
                  <span>{testWaResult.message}</span>
                </div>
              )}
            </div>

            {/* Kontrol Darurat Libur Mendadak & Jadwalkan Ulang */}
            <div className="p-5 bg-gradient-to-r from-red-50/80 via-amber-50/40 to-emerald-50/80 dark:from-red-950/25 dark:via-amber-950/20 dark:to-emerald-950/25 rounded-2xl border border-red-200/80 dark:border-red-900/40 space-y-3.5 shadow-sm">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="hidden sm:flex p-2 bg-red-600 text-white rounded-xl shadow-sm shrink-0">
                    <Power size={18} />
                  </div>
                  <h4 className="font-extrabold text-sm text-gray-900 dark:text-gray-100 leading-snug sm:leading-tight">
                    <span className="inline-flex sm:hidden items-center justify-center w-5 h-5 rounded-md bg-red-600 text-white align-[-0.2em] mr-1.5">
                      <Power size={12} />
                    </span>
                    Kontrol Darurat: Batalkan / Aktifkan Pengiriman Otomatis
                  </h4>
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                  Gunakan tombol di bawah jika pondok <strong>libur mendadak</strong> untuk membatalkan seluruh antrean pesan seketika, atau <strong>aktifkan kembali</strong> saat kegiatan belajar-mengajar normal.
                </p>
              </div>

              {/* Status Alert Aksi WA */}
              {waActionMsg && (
                <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                  waActionMsg.type === 'success'
                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800'
                    : 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200 border border-red-300 dark:border-red-800'
                }`}>
                  {waActionMsg.type === 'success' ? <CheckCircle size={15} className="text-emerald-600 shrink-0" /> : <AlertTriangle size={15} className="text-red-600 shrink-0" />}
                  <span>{waActionMsg.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={cancelingWa || reschedulingWa}
                  onClick={handleCancelAllWa}
                  className="py-3 px-4 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 disabled:opacity-50 active:scale-95"
                >
                  {cancelingWa ? (
                    <Loader2 size={14} className="inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0 animate-spin" />
                  ) : (
                    <Power size={14} className="inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                  )}
                  {cancelingWa ? 'Membatalkan Antrean...' : 'Batalkan Semua Antrean (Libur)'}
                </button>

                <button
                  type="button"
                  disabled={reschedulingWa || cancelingWa}
                  onClick={handleRescheduleAllWa}
                  className="py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 disabled:opacity-50 active:scale-95"
                >
                  {reschedulingWa ? (
                    <Loader2 size={14} className="inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0 animate-spin" />
                  ) : (
                    <RefreshCw size={14} className="inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                  )}
                  {reschedulingWa ? 'Mengaktifkan Jadwal...' : 'Aktifkan & Jadwalkan Ulang (Normal)'}
                </button>
              </div>
            </div>
          </div>

          {/* Pengaturan Jeda Panggilan Santri (Anti-Crowded / Giliran Merata) */}
          <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-600 space-y-6">
            <div>
              <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2">
                <Megaphone size={22} className="text-orange-500 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
                Jeda Antrian Panggilan Santri (Anti-Crowded)
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Atur jeda waktu tunggu (cooldown) setelah mengirim panggilan sebelum akun Wali Murid atau Pengurus Asrama dapat mengirim panggilan kembali, agar antrian tertib dan giliran santri merata.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Jeda Wali Murid */}
              <div className="p-4 bg-orange-50/50 dark:bg-orange-950/20 rounded-xl border border-orange-200/60 dark:border-orange-800/40 space-y-2">
                <div className="leading-snug sm:flex sm:items-center sm:justify-between sm:gap-2">
                  <label className="inline text-xs font-bold text-orange-900 dark:text-orange-300 uppercase tracking-wider mr-1.5 sm:mr-0">
                    Jeda untuk Wali Murid / Alumni
                  </label>
                  <span className="inline-block align-middle whitespace-nowrap shrink-0 text-xs font-black text-orange-600 dark:text-orange-400 bg-orange-100 dark:bg-orange-900/50 px-2.5 py-0.5 rounded-md">
                    {settings.jeda_panggilan_wali === 0 ? 'Tanpa Jeda (0 Menit)' : `${settings.jeda_panggilan_wali} Menit`}
                  </span>
                </div>
                <p className="text-[11px] text-orange-700 dark:text-orange-400">
                  Waktu tunggu antar panggilan yang dikirim oleh Wali Murid / Alumni. (0 = nonaktif / bebas kirim).
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <input 
                    type="range"
                    min="0"
                    max="30"
                    step="1"
                    value={settings.jeda_panggilan_wali}
                    onChange={(e) => setSettings({ ...settings, jeda_panggilan_wali: parseInt(e.target.value) || 0 })}
                    className="w-full accent-orange-500 cursor-pointer"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <input 
                      type="number"
                      min="0"
                      max="120"
                      value={settings.jeda_panggilan_wali}
                      onChange={(e) => {
                        const v = parseInt(e.target.value);
                        setSettings({ ...settings, jeda_panggilan_wali: isNaN(v) ? 0 : Math.max(0, v) });
                      }}
                      className="w-16 bg-white dark:bg-gray-800 border border-orange-300 dark:border-orange-700 px-2 py-1 rounded-lg text-center font-bold text-xs text-orange-950 dark:text-orange-200"
                    />
                    <span className="text-xs font-bold text-orange-800 dark:text-orange-300">Menit</span>
                  </div>
                </div>
              </div>

              {/* Jeda Pengurus Asrama */}
              <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-xl border border-amber-200/60 dark:border-amber-800/40 space-y-2">
                <div className="leading-snug sm:flex sm:items-center sm:justify-between sm:gap-2">
                  <label className="inline text-xs font-bold text-amber-900 dark:text-amber-300 uppercase tracking-wider mr-1.5 sm:mr-0">
                    Jeda untuk Pengurus Asrama
                  </label>
                  <span className="inline-block align-middle whitespace-nowrap shrink-0 text-xs font-black text-amber-600 dark:text-amber-400 bg-amber-100 dark:bg-amber-900/50 px-2.5 py-0.5 rounded-md">
                    {settings.jeda_panggilan_pengurus === 0 ? 'Tanpa Jeda (0 Menit)' : `${settings.jeda_panggilan_pengurus} Menit`}
                  </span>
                </div>
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  Waktu tunggu antar panggilan yang dikirim oleh akun Pengurus Asrama. (0 = nonaktif / bebas kirim).
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <input 
                    type="range"
                    min="0"
                    max="15"
                    step="1"
                    value={settings.jeda_panggilan_pengurus}
                    onChange={(e) => setSettings({ ...settings, jeda_panggilan_pengurus: parseInt(e.target.value) || 0 })}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <input 
                      type="number"
                      min="0"
                      max="60"
                      value={settings.jeda_panggilan_pengurus}
                      onChange={(e) => {
                        const v = parseInt(e.target.value);
                        setSettings({ ...settings, jeda_panggilan_pengurus: isNaN(v) ? 0 : Math.max(0, v) });
                      }}
                      className="w-16 bg-white dark:bg-gray-800 border border-amber-300 dark:border-amber-700 px-2 py-1 rounded-lg text-center font-bold text-xs text-amber-950 dark:text-amber-200"
                    />
                    <span className="text-xs font-bold text-amber-800 dark:text-amber-300">Menit</span>
                  </div>
                </div>
              </div>

              {/* Batasan Radius Lokasi Pesantren untuk Wali Murid / Alumni */}
              <div className="md:col-span-2 p-4 bg-purple-50/50 dark:bg-purple-950/20 rounded-xl border border-purple-200/60 dark:border-purple-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
                <div className="flex-1 min-w-0 space-y-1">
                  <h4 className="text-xs font-bold text-purple-900 dark:text-purple-200 uppercase tracking-wider block sm:flex sm:items-center sm:gap-2 leading-snug">
                    <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-purple-600 dark:text-purple-400 inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                    Wajibkan Lokasi Radius Pesantren untuk Wali Murid &amp; Alumni
                  </h4>
                  <p className="text-xs text-purple-700 dark:text-purple-300">
                    Jika diaktifkan, panggilan santri hanya dapat dikirim jika perangkat Wali Murid / Alumni terdeteksi berada di dalam radius pesantren (<span className="font-bold">{settings.radius_absen >= 1000 ? `${(settings.radius_absen / 1000).toFixed(1)} km` : `${settings.radius_absen} meter`}</span>). Mencegah panggilan prematur saat wali masih di rumah / perjalanan.
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <span className={`text-xs font-black ${settings.radius_panggilan_wali ? 'text-purple-600 dark:text-purple-400' : 'text-gray-400'}`}>
                    {settings.radius_panggilan_wali ? 'AKTIF' : 'NONAKTIF'}
                  </span>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input 
                      type="checkbox" 
                      className="sr-only peer"
                      checked={settings.radius_panggilan_wali}
                      onChange={(e) => setSettings({ ...settings, radius_panggilan_wali: e.target.checked })}
                    />
                    <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 dark:peer-focus:ring-purple-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-purple-600"></div>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════════════════════════════════════════════════════════════ */}
          {/* Pengaturan Jam Terlarang / Jam Tenang Panggilan (Sholat & Kegiatan) */}
          {/* ═══════════════════════════════════════════════════════════════════ */}
          {(() => {
            const jamCfg = settings.jam_terlarang_panggilan;
            const activeSlotsCount = jamCfg.slots.filter(s => s.aktif).length;
            const liveCheck = jamPreviewNowMs !== null
              ? checkJamTerlarang(jamCfg, new Date(jamPreviewNowMs))
              : null;

            return (
              <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-600 space-y-5">
                {/* Header & Toggle Utama */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
                  <div className="flex-1 min-w-0">
                    <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2">
                      <ShieldAlert size={22} className="text-rose-500 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
                      Jam Terlarang / Jam Tenang Panggilan
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Tahan pengiriman panggilan TOA sementara saat waktu sholat berjamaah atau kegiatan aktif berlangsung agar suasana ibadah tetap khusyuk.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                    <span className={`text-xs font-black ${jamCfg.aktif ? 'text-rose-600 dark:text-rose-400' : 'text-gray-400'}`}>
                      {jamCfg.aktif ? 'AKTIF' : 'NONAKTIF'}
                    </span>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        className="sr-only peer"
                        checked={jamCfg.aktif}
                        onChange={(e) => updateJamTerlarang(prev => ({ ...prev, aktif: e.target.checked }))}
                      />
                      <div className="w-11 h-6 bg-gray-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-rose-300 dark:peer-focus:ring-rose-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-rose-600"></div>
                    </label>
                  </div>
                </div>

                {/* Target Role yang Dibatasi */}
                <div className="p-4 bg-rose-50/40 dark:bg-rose-950/20 rounded-2xl border border-rose-200/70 dark:border-rose-800/40 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span className="text-xs font-bold text-rose-900 dark:text-rose-200 uppercase tracking-wider block sm:flex sm:items-center sm:gap-1.5 leading-snug">
                      <Users size={14} className="text-rose-500 inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                      Pembatasan Berlaku Untuk Peran
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Admin &amp; Pengasuh selalu bisa kirim darurat
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {[
                      {
                        key: 'wali' as const,
                        label: 'Wali Murid / Alumni',
                        desc: 'Blokir panggilan wali & alumni di jam terlarang',
                      },
                      {
                        key: 'pengurus' as const,
                        label: 'Pengurus Asrama',
                        desc: 'Ikutkan akun pengurus asrama dalam jam tenang',
                      },
                      {
                        key: 'staff' as const,
                        label: 'Staff',
                        desc: 'Ikutkan akun staff kantor / bagian dalam jam tenang',
                      },
                      {
                        key: 'petugas' as const,
                        label: 'Petugas / Lainnya',
                        desc: 'Berlakukan pula untuk petugas operasional pondok',
                      },
                    ].map(target => {
                      const checked = jamCfg.berlaku_untuk[target.key];
                      return (
                        <label
                          key={target.key}
                          className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                            checked
                              ? 'bg-white dark:bg-gray-800 border-rose-300 dark:border-rose-700 shadow-xs'
                              : 'bg-white/60 dark:bg-gray-900/40 border-gray-200 dark:border-gray-700 opacity-80'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              updateJamTerlarang(prev => ({
                                ...prev,
                                berlaku_untuk: {
                                  ...prev.berlaku_untuk,
                                  [target.key]: e.target.checked,
                                },
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded border-gray-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-gray-800 dark:text-gray-100 leading-tight">
                              {target.label}
                            </p>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">
                              {target.desc}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Toolbar Daftar Slot */}
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div className="flex flex-col items-center text-center gap-1.5 md:flex-row md:items-center md:text-left md:gap-2">
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                      Daftar Jadwal Jam Tenang
                    </span>
                    <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 whitespace-nowrap shrink-0">
                      {activeSlotsCount} aktif / {jamCfg.slots.length} total
                    </span>
                  </div>
                  <div className="w-full md:w-auto flex flex-wrap items-center justify-center md:justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleLoadJamPresets}
                      className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700 transition-colors cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      Muat Preset Sholat &amp; Malam
                    </button>
                    <button
                      type="button"
                      onClick={handleAddJamTerlarangSlot}
                      className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors cursor-pointer"
                    >
                      <Plus size={14} />
                      Tambah Jadwal
                    </button>
                  </div>
                </div>

                {/* Daftar Slot */}
                {jamCfg.slots.length === 0 ? (
                  <div className="p-6 text-center rounded-2xl border border-dashed border-gray-300 dark:border-gray-600 bg-gray-50/70 dark:bg-gray-900/40 space-y-2">
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                      Belum ada jadwal jam terlarang. Klik <strong>Muat Preset Sholat &amp; Malam</strong> atau <strong>Tambah Jadwal</strong> untuk memulai.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {jamCfg.slots.map((slot, idx) => {
                      const isOvernight = Boolean(slot.mulai && slot.selesai && slot.mulai > slot.selesai);
                      const isInvalidInline =
                        slot.aktif &&
                        (!slot.label.trim() || !slot.mulai || !slot.selesai || slot.mulai === slot.selesai);

                      return (
                        <div
                          key={slot.id}
                          className={`p-3.5 sm:p-4 rounded-2xl border transition-all space-y-3 ${
                            slot.aktif
                              ? isInvalidInline
                                ? 'bg-red-50/50 dark:bg-red-950/20 border-red-300 dark:border-red-700'
                                : 'bg-gray-50/80 dark:bg-gray-900/70 border-gray-200 dark:border-gray-700'
                              : 'bg-gray-100/60 dark:bg-gray-900/30 border-gray-200/70 dark:border-gray-700/60 opacity-65'
                          }`}
                        >
                          {/* Baris 1: Toggle aktif slot & label kegiatan */}
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={slot.aktif}
                              onChange={(e) => handleUpdateJamSlot(slot.id, { aktif: e.target.checked })}
                              title={slot.aktif ? 'Nonaktifkan jadwal ini sementara' : 'Aktifkan jadwal ini'}
                              className="h-4 w-4 rounded border-gray-300 text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
                            />
                            <input
                              type="text"
                              value={slot.label}
                              onChange={(e) => handleUpdateJamSlot(slot.id, { label: e.target.value })}
                              placeholder={`Keterangan jadwal #${idx + 1} (misal: Sholat Maghrib Berjamaah)`}
                              className="flex-1 min-w-0 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-rose-400 focus:outline-none"
                            />
                            {isOvernight && (
                              <span className="hidden lg:inline-flex shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                                Lintas Malam
                              </span>
                            )}
                          </div>

                          {/* Baris 2: Jam Mulai - Selesai + Hari Berlaku + Tombol Hapus sebaris di sudut kanan bawah */}
                          <div className="flex flex-col lg:flex-row lg:items-end gap-3 pt-1">
                            <div className="w-full lg:w-auto lg:shrink-0">
                              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1.5 sm:gap-2 w-full lg:w-auto lg:flex lg:items-center">
                                <div className="min-w-0 overflow-hidden">
                                  <label className="block text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-0.5 truncate">
                                    Mulai (WIB)
                                  </label>
                                  <input
                                    type="time"
                                    value={slot.mulai}
                                    onChange={(e) => handleUpdateJamSlot(slot.id, { mulai: e.target.value })}
                                    className="w-full min-w-0 max-w-full overflow-hidden box-border lg:w-auto bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs font-bold text-gray-800 dark:text-gray-100 tabular-nums"
                                  />
                                </div>
                                <span className="text-gray-400 font-bold pb-1.5 lg:pb-0 lg:mt-4 shrink-0">—</span>
                                <div className="min-w-0 overflow-hidden">
                                  <label className="block text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-0.5 truncate">
                                    Selesai (WIB)
                                  </label>
                                  <input
                                    type="time"
                                    value={slot.selesai}
                                    onChange={(e) => handleUpdateJamSlot(slot.id, { selesai: e.target.value })}
                                    className="w-full min-w-0 max-w-full overflow-hidden box-border lg:w-auto bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-1.5 sm:px-2.5 py-1.5 rounded-lg text-xs font-bold text-gray-800 dark:text-gray-100 tabular-nums"
                                  />
                                </div>
                              </div>
                              {isOvernight && (
                                <div className="flex justify-center mt-1.5 lg:hidden">
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300">
                                    Lintas Malam
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="relative flex-1 min-w-0 lg:flex lg:items-end lg:gap-2">
                              <div className="flex-1 min-w-0">
                                <span className="block text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase mb-1.5 text-center">
                                  Hari Berlaku
                                </span>
                                <div className="flex flex-wrap items-center justify-center gap-1.5 px-9 lg:px-0">
                                  <button
                                    type="button"
                                    onClick={() => handleClearJamSlotDays(slot.id)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                      slot.hari.length === 0
                                        ? 'bg-rose-600 text-white border-rose-600'
                                        : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:border-rose-400'
                                    }`}
                                  >
                                    Setiap Hari
                                  </button>
                                  {HARI_INDONESIA.map(day => {
                                    const selected = slot.hari.includes(day);
                                    return (
                                      <button
                                        key={day}
                                        type="button"
                                        onClick={() => handleToggleJamTerlarangDay(slot.id, day)}
                                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                          selected
                                            ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-200 border-rose-400 dark:border-rose-600'
                                            : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:border-rose-300'
                                        }`}
                                      >
                                        {day}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveJamSlot(slot.id)}
                                title="Hapus jadwal ini"
                                aria-label={`Hapus jadwal ${slot.label || `#${idx + 1}`}`}
                                className="absolute right-0 bottom-0 lg:static p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>

                          {isInvalidInline && (
                            <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 flex items-center gap-1 pt-0.5">
                              <AlertTriangle size={12} className="shrink-0" />
                              <span>Lengkapi keterangan dan pastikan jam mulai tidak sama dengan jam selesai.</span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Pratinjau Status Waktu Server (WIB) */}
                {liveCheck && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      !jamCfg.aktif
                        ? 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                        : liveCheck.blocked
                          ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                          : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    }`}
                  >
                    <div className="block sm:flex sm:items-center sm:gap-2">
                      <Clock size={15} className="inline-block align-[-0.18em] mr-1.5 sm:mr-0 shrink-0" />
                      <span>
                        <strong>Pratinjau WIB ({liveCheck.hariWib}, {liveCheck.waktuWib} WIB):</strong>{' '}
                        {!jamCfg.aktif
                          ? 'Pembatasan jam terlarang sedang NONAKTIF (panggilan dibuka 24 jam).'
                          : liveCheck.blocked
                            ? `Sedang DITAHAN karena "${liveCheck.slot?.label}" (${liveCheck.slot?.mulai}–${liveCheck.slot?.selesai} WIB).`
                            : 'Di luar jam terlarang, panggilan saat ini DIBUKA.'}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold opacity-75 shrink-0">
                      Klik &quot;Simpan Semua Pengaturan&quot; untuk menerapkan
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Pengaturan Filter Ucapan & Kata Tidak Pantas (TOA / TTS) */}
          {(() => {
            const filterCfg = settings.filter_ucapan_tts;
            const activeLangCount = FILTER_LANG_LABELS.filter(l => filterCfg.saring_bahasa[l.id]).length;
            const filterTestResult = filterTestText.trim()
              ? checkTextFilter(filterTestText, filterCfg)
              : null;

            return (
              <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 sm:p-6 shadow-sm space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="hidden sm:flex w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 items-center justify-center shrink-0">
                      <ShieldAlert size={20} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-extrabold text-gray-900 dark:text-white leading-snug sm:flex sm:flex-wrap sm:items-center sm:gap-2">
                        <span className="inline-flex sm:hidden items-center justify-center w-5 h-5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 align-[-0.2em] mr-1.5">
                          <ShieldAlert size={13} />
                        </span>
                        Filter Ucapan & Kata Tidak Pantas (TOA / TTS)
                        <span className="block w-fit mt-1.5 sm:mt-0 sm:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 whitespace-nowrap">
                          Mode: Tolak Penuh (Block)
                        </span>
                      </h3>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        Menyaring cacian dan kata tidak pantas di seluruh jalur Panggilan Santri, Format Panggilan, Jadwal Bell, dan audio TTS agar tidak disiarkan lewat TOA maupun tercatat di riwayat.
                      </p>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0 self-start">
                    <input
                      type="checkbox"
                      checked={filterCfg.aktif}
                      onChange={e => updateFilterUcapan(prev => ({ ...prev, aktif: e.target.checked }))}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500" />
                    <span className="ml-2 text-xs font-bold text-gray-700 dark:text-gray-200 whitespace-nowrap">
                      {filterCfg.aktif ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </label>
                </div>

                {/* Ringkasan & Sumber Daftar Kata Bawaan */}
                <div className="space-y-3 pt-2 border-t border-gray-100 dark:border-gray-700">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={filterCfg.gunakan_daftar_bawaan}
                        onChange={e =>
                          updateFilterUcapan(prev => ({ ...prev, gunakan_daftar_bawaan: e.target.checked }))
                        }
                        className="rounded text-amber-500"
                      />
                      <span>Gunakan Daftar Kata Bawaan Sistem</span>
                    </label>
                    <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5 text-[11px] font-bold">
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 whitespace-nowrap">
                        {filterCfg.gunakan_daftar_bawaan ? `${activeLangCount}/4 bahasa aktif` : 'Daftar bawaan mati'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 whitespace-nowrap">
                        +{filterCfg.kata_terlarang_tambahan.length} tambahan
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                        {filterCfg.kata_pengecualian.length} pengecualian
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {FILTER_LANG_LABELS.map(lang => {
                      const checked = filterCfg.saring_bahasa[lang.id];
                      return (
                        <button
                          key={lang.id}
                          type="button"
                          disabled={!filterCfg.gunakan_daftar_bawaan}
                          onClick={() =>
                            updateFilterUcapan(prev => ({
                              ...prev,
                              saring_bahasa: {
                                ...prev.saring_bahasa,
                                [lang.id]: !prev.saring_bahasa[lang.id as FilterUcapanLangKey],
                              },
                            }))
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-45 ${
                            checked && filterCfg.gunakan_daftar_bawaan
                              ? 'bg-amber-500 text-white border-amber-500'
                              : 'bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600'
                          }`}
                        >
                          {lang.label} ({DEFAULT_BAD_WORDS_BY_LANG[lang.id].length})
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Daftar Tambahan & Pengecualian Admin */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-1.5">
                    <label className="font-bold text-gray-700 dark:text-gray-200 block">
                      Kata / Frasa Terlarang Tambahan
                    </label>
                    <textarea
                      dir="auto"
                      rows={4}
                      value={filterCustomDraft}
                      onChange={e => {
                        const raw = e.target.value;
                        setFilterCustomDraft(raw);
                        updateFilterUcapan(prev => ({
                          ...prev,
                          kata_terlarang_tambahan: parseFilterWordList(raw),
                        }));
                      }}
                      placeholder={'Satu kata/frasa per baris atau pisahkan dengan koma\nContoh:\nkata kasar lain\nfrasa tidak pantas'}
                      className="w-full px-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/60 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                    <p className="text-[11px] text-gray-400">
                      Mendukung bahasa Indonesia, Jawa, Arab, dan Inggris. Variasi huruf angka/spasi palsu ikut tersaring otomatis.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="font-bold text-gray-700 dark:text-gray-200 block">
                      Kata / Frasa Pengecualian (Whitelist)
                    </label>
                    <textarea
                      dir="auto"
                      rows={4}
                      value={filterWhitelistDraft}
                      onChange={e => {
                        const raw = e.target.value;
                        setFilterWhitelistDraft(raw);
                        updateFilterUcapan(prev => ({
                          ...prev,
                          kata_pengecualian: parseFilterWordList(raw),
                        }));
                      }}
                      placeholder={'Satu kata/frasa per baris atau pisahkan dengan koma\nContoh:\nnama desa tertentu\nnama santri'}
                      className="w-full px-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/60 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    />
                    <p className="text-[11px] text-gray-400">
                      Gunakan bila ada istilah, nama tempat, atau nama santri normal yang tidak sengaja ikut terblokir.
                    </p>
                  </div>
                </div>

                {/* Uji Saringan Langsung */}
                <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-2 text-xs">
                  <label className="font-bold text-gray-700 dark:text-gray-200 block">
                    Uji Saringan Langsung (tidak memutar suara / tidak masuk riwayat)
                  </label>
                  <input
                    dir="auto"
                    type="text"
                    value={filterTestText}
                    onChange={e => setFilterTestText(e.target.value)}
                    placeholder="Ketik kalimat untuk menguji apakah lolos atau ditolak..."
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  {filterTestResult && (
                    <div
                      className={`px-3 py-2 rounded-lg border font-semibold flex items-start gap-2 ${
                        filterTestResult.blocked
                          ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                          : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      }`}
                    >
                      {filterTestResult.blocked ? (
                        <>
                          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                          <span>
                            Ditolak ({filterTestResult.maskedWords.join(', ')}) — sumber: {filterTestResult.matchedSources.join(', ')}.
                          </span>
                        </>
                      ) : (
                        <>
                          <CheckCircle size={14} className="shrink-0 mt-0.5" />
                          <span>Lolos saringan — aman disiarkan melalui TOA / TTS.</span>
                        </>
                      )}
                    </div>
                  )}
                  <p className="text-[11px] text-gray-400">
                    Klik &quot;Simpan Semua Pengaturan&quot; agar perubahan daftar kata langsung berlaku di seluruh aplikasi.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Kualitas Suara TTS (Google Cloud & Azure Speech) */}
          {(() => {
            const ttsCfg = sanitizeTtsEngineConfig(settings.tts_engine_config);
            const updateTtsCfg = (patch: Partial<TtsEngineConfig>) => {
              setSettings(prev => ({
                ...prev,
                tts_engine_config: {
                  ...sanitizeTtsEngineConfig(prev.tts_engine_config),
                  ...patch,
                },
              }));
            };

            const handleTestTtsEngine = async (params: {
              key: string;
              label: string;
              lang: 'id' | 'ar' | 'jv' | 'en';
              voice: 'pria' | 'wanita';
              text: string;
            }) => {
              setTestingTtsKey(params.key);
              setTtsTestResult(null);
              try {
                const qs = new URLSearchParams({
                  text: params.text,
                  lang: params.lang,
                  voice: params.voice,
                  _t: String(Date.now()),
                });
                if (ttsForceProvider) {
                  qs.set('force_provider', ttsForceProvider);
                }
                if (ttsRefreshCache) {
                  qs.set('refresh', '1');
                }
                const res = await fetch(`/api/tts?${qs.toString()}`, { cache: 'no-store' });
                const provider = res.headers.get('X-TTS-Provider') || 'tidak diketahui';
                const nativeVoice = res.headers.get('X-TTS-Voice-Native') === '1';
                const cache = res.headers.get('X-TTS-Cache') || '-';

                if (!res.ok) {
                  const errJson = await res.json().catch(() => null);
                  setTtsTestResult({
                    ok: false,
                    label: params.label,
                    provider,
                    nativeVoice,
                    cache,
                    detail: errJson?.error || `HTTP ${res.status}`,
                  });
                  return;
                }

                const arrayBuffer = await res.arrayBuffer();
                if (ttsRefreshCache) {
                  setTtsRefreshCache(false);
                }
                setTtsTestResult({
                  ok: true,
                  label: params.label,
                  provider,
                  nativeVoice,
                  cache,
                });

                const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
                if (AudioCtx) {
                  try {
                    const ctx = new AudioCtx();
                    if (ctx.state === 'suspended') await ctx.resume();
                    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
                    const source = ctx.createBufferSource();
                    source.buffer = audioBuffer;
                    source.playbackRate.value = nativeVoice ? 0.95 : 0.9;
                    source.onended = () => {
                      ctx.close().catch(() => {});
                    };
                    connectTtsVoiceNode(ctx, source, ctx.destination, 1.0, params.voice, nativeVoice);
                    source.start(0);
                    return;
                  } catch {
                    // Fallback ke HTMLAudioElement
                  }
                }
                const blobUrl = URL.createObjectURL(new Blob([arrayBuffer], { type: new TextDecoder().decode(new Uint8Array(arrayBuffer, 0, Math.min(4, arrayBuffer.byteLength))) === 'RIFF' ? 'audio/wav' : 'audio/mpeg' }));
                const audio = new Audio(blobUrl);
                audio.onended = () => URL.revokeObjectURL(blobUrl);
                audio.onerror = () => URL.revokeObjectURL(blobUrl);
                await audio.play().catch(() => {});
              } catch (err: any) {
                setTtsTestResult({
                  ok: false,
                  label: params.label,
                  detail: err?.message || 'Koneksi gagal',
                });
              } finally {
                setTestingTtsKey(null);
                fetchTtsStatus();
              }
            };

            const providerBadgeLabel = (p?: string) => {
              if (p === 'gemini') return 'Gemini TTS (AI Studio)';
              if (p === 'elevenlabs') return 'ElevenLabs TTS';
              if (p === 'google-cloud') return 'Google Cloud TTS';
              if (p === 'azure') return 'Azure Speech Neural';
              if (p === 'fallback-translate') return 'Fallback Hangat (Translate)';
              return p || 'Tidak diketahui';
            };

            return (
              <div className="bg-white dark:bg-gray-800 p-5 sm:p-6 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/50 shadow-sm space-y-5">
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-3">
                    <div className="hidden sm:flex p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 shrink-0">
                      <Volume2 size={20} />
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white leading-snug sm:leading-tight">
                      <span className="inline-flex sm:hidden items-center justify-center w-5 h-5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 align-[-0.2em] mr-1.5">
                        <Volume2 size={13} />
                      </span>
                      Kualitas Suara TTS (Gemini, Google Cloud &amp; Azure Speech)
                    </h3>
                  </div>

                  <p className="text-xs text-gray-500 dark:text-gray-400 sm:order-3">
                    Mesin suara bertingkat untuk TOA, Panggilan Santri, dan Jadwal Bell. Khusus Admin — tidak dibuka ke pengguna publik.
                  </p>

                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:order-2">
                    <span
                      className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold border whitespace-nowrap ${
                        ttsCfg.google_api_key
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : 'bg-gray-100 dark:bg-gray-700/60 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      Google: {ttsCfg.google_api_key ? 'Terisi' : 'Kosong'}
                    </span>
                    <span
                      className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold border whitespace-nowrap ${
                        ttsCfg.gemini_api_key
                          ? 'bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-800 text-violet-700 dark:text-violet-300'
                          : 'bg-gray-100 dark:bg-gray-700/60 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      Gemini: {ttsCfg.gemini_api_key ? 'Terisi' : 'Kosong'}
                    </span>
                    <span
                      className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold border whitespace-nowrap ${
                        ttsCfg.elevenlabs_api_key
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : 'bg-gray-100 dark:bg-gray-700/60 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      ElevenLabs: {ttsCfg.elevenlabs_api_key ? 'Terisi' : 'Kosong'}
                    </span>
                    <span
                      className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold border whitespace-nowrap ${
                        ttsCfg.azure_speech_key
                          ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                          : 'bg-gray-100 dark:bg-gray-700/60 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      Azure: {ttsCfg.azure_speech_key ? 'Terisi' : 'Kosong'}
                    </span>
                  </div>
                </div>

                {/* Urutan Prioritas */}
                <div className="space-y-1.5 text-xs">
                  <label className="font-bold text-gray-700 dark:text-gray-200 block">
                    Prioritas Mesin Utama
                  </label>
                  <select
                    value={ttsCfg.prioritas}
                    onChange={e => updateTtsCfg({ prioritas: (e.target.value === 'elevenlabs_first' ? 'elevenlabs_first' : e.target.value === 'azure_first' ? 'azure_first' : e.target.value === 'google_first' ? 'google_first' : 'gemini_first') as TtsPriority })}
                    className="w-full sm:max-w-md px-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/60 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-400 font-semibold"
                  >
                    <option value="gemini_first">Gemini TTS (gratis, pool 4 model) → ElevenLabs → Google Cloud → Azure</option>
                    <option value="elevenlabs_first">ElevenLabs (gratis, tanpa kartu) dulu → Gemini → Google Cloud → Azure</option>
                    <option value="google_first">Google Cloud TTS dulu → Gemini → ElevenLabs → Azure Speech</option>
                    <option value="azure_first">Azure Speech Neural dulu → Gemini → ElevenLabs → Google Cloud TTS</option>
                  </select>
                  <p className="text-[11px] text-gray-400">
                    Jika kuota habis atau kunci error (401/403/429), server otomatis beralih ke cadangan (termasuk pool 4 model gratis Gemini sebelum turun ke ElevenLabs/fallback). Variabel ENV VPS (<code className="font-mono">GEMINI_TTS_API_KEY</code>, <code className="font-mono">ELEVENLABS_API_KEY</code>, <code className="font-mono">GOOGLE_TTS_API_KEY</code>, <code className="font-mono">AZURE_SPEECH_KEY</code>, <code className="font-mono">AZURE_SPEECH_REGION</code>) didahulukan bila terisi.
                  </p>
                </div>

                {/* Tier Gratis — Gemini TTS via Google AI Studio (tanpa kartu pembayaran) */}
                <div className="p-4 rounded-xl bg-violet-50/60 dark:bg-violet-950/20 border border-violet-200 dark:border-violet-800/60 space-y-3 text-xs">
                  <div className="leading-snug sm:flex sm:items-center sm:justify-between sm:gap-2">
                    <span className="font-extrabold text-gray-800 dark:text-gray-100 mr-1.5 sm:mr-0">
                      Gemini TTS — API Key Google AI Studio
                    </span>
                    <span className="inline-block align-middle whitespace-nowrap shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300">
                      Gratis · tanpa kartu
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type={showGeminiTtsKey ? 'text' : 'password'}
                      value={ttsCfg.gemini_api_key}
                      onChange={e => updateTtsCfg({ gemini_api_key: e.target.value })}
                      placeholder="AIzaSy... (dari aistudio.google.com/apikey)"
                      autoComplete="off"
                      className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-violet-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGeminiTtsKey(v => !v)}
                      title={showGeminiTtsKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1"
                    >
                      {showGeminiTtsKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 block">Suara Pria</label>
                      <select
                        value={ttsCfg.gemini_voice_pria}
                        onChange={e => updateTtsCfg({ gemini_voice_pria: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-violet-400"
                      >
                        {GEMINI_TTS_VOICES.pria.map(v => (
                          <option key={v.name} value={v.name}>{v.name} — {v.desc}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 block">Suara Wanita</label>
                      <select
                        value={ttsCfg.gemini_voice_wanita}
                        onChange={e => updateTtsCfg({ gemini_voice_wanita: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-violet-400"
                      >
                        {GEMINI_TTS_VOICES.wanita.map(v => (
                          <option key={v.name} value={v.name}>{v.name} — {v.desc}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 block">Model Gemini TTS</label>
                    <input
                      type="text"
                      value={ttsCfg.gemini_model}
                      onChange={e => updateTtsCfg({ gemini_model: e.target.value })}
                      placeholder="gemini-2.5-flash-preview-tts"
                      autoComplete="off"
                      className="w-full sm:max-w-md px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-violet-400"
                    />
                    <p className="text-[11px] text-gray-400">Bila model ini sudah diganti Google, server otomatis mencari model TTS terbaru yang tersedia.</p>
                  </div>
                  <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                    Cara dapat key: buka <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="font-bold text-violet-700 dark:text-violet-300 underline">aistudio.google.com/apikey</a> → login akun Google → <strong>Create API key</strong> → salin ke kolom di atas → Simpan. Tidak perlu Google Cloud Console dan tidak perlu kartu. Bila model utama kena limit 10/hari, server otomatis berpindah ke pool model gratis lain (<code className="font-mono">gemini-3.8-flash-tts</code>, <code className="font-mono">gemini-3.8-flash-lite-tts</code>, <code className="font-mono">gemini-3.1-flash-tts</code>) — total hingga <strong>±40 rekaman baru/hari</strong> gratis, dan semua tersimpan permanen di cache disk VPS!
                  </p>
                </div>

                {/* Cadangan Gratis — ElevenLabs Free Tier (tanpa kartu pembayaran) */}
                <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60 space-y-3 text-xs">
                  <div className="leading-snug sm:flex sm:items-center sm:justify-between sm:gap-2">
                    <span className="font-extrabold text-gray-800 dark:text-gray-100 mr-1.5 sm:mr-0">
                      Cadangan Gratis — ElevenLabs API Key
                    </span>
                    <span className="inline-block align-middle whitespace-nowrap shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                      10 rb kredit/bln · tanpa kartu
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type={showElevenLabsKey ? 'text' : 'password'}
                      value={ttsCfg.elevenlabs_api_key}
                      onChange={e => updateTtsCfg({ elevenlabs_api_key: e.target.value })}
                      placeholder="sk_... (dari elevenlabs.io/app/settings/api-keys)"
                      autoComplete="off"
                      className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowElevenLabsKey(v => !v)}
                      title={showElevenLabsKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1"
                    >
                      {showElevenLabsKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 block">Model ElevenLabs</label>
                      <select
                        value={ttsCfg.elevenlabs_model}
                        onChange={e => updateTtsCfg({ elevenlabs_model: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      >
                        {ELEVENLABS_MODEL_OPTIONS.map(m => (
                          <option key={m.id} value={m.id}>{m.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 block">Suara Pria (Voice ID)</label>
                      {elevenVoices.length > 0 && (
                        <select
                          value={elevenVoices.some(v => v.voice_id === ttsCfg.elevenlabs_voice_pria) ? ttsCfg.elevenlabs_voice_pria : ''}
                          onChange={e => updateTtsCfg({ elevenlabs_voice_pria: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400"
                        >
                          <option value="">Otomatis (sistem)</option>
                          {elevenVoices
                            .filter(v => v.gender !== 'wanita')
                            .map(v => (
                              <option key={v.voice_id} value={v.voice_id}>
                                {v.is_indonesian ? '🇮🇩 ' : ''}{v.name}{v.accent ? ` (${v.accent})` : ''}{v.category && v.category !== 'premade' ? ` · ${v.category}` : ''}
                              </option>
                            ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={ttsCfg.elevenlabs_voice_pria}
                        onChange={e => updateTtsCfg({ elevenlabs_voice_pria: e.target.value })}
                        placeholder="Kosong = otomatis"
                        autoComplete="off"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 block">Suara Wanita (Voice ID)</label>
                      {elevenVoices.length > 0 && (
                        <select
                          value={elevenVoices.some(v => v.voice_id === ttsCfg.elevenlabs_voice_wanita) ? ttsCfg.elevenlabs_voice_wanita : ''}
                          onChange={e => updateTtsCfg({ elevenlabs_voice_wanita: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400"
                        >
                          <option value="">Otomatis (sistem)</option>
                          {elevenVoices
                            .filter(v => v.gender !== 'pria')
                            .map(v => (
                              <option key={v.voice_id} value={v.voice_id}>
                                {v.is_indonesian ? '🇮🇩 ' : ''}{v.name}{v.accent ? ` (${v.accent})` : ''}{v.category && v.category !== 'premade' ? ` · ${v.category}` : ''}
                              </option>
                            ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={ttsCfg.elevenlabs_voice_wanita}
                        onChange={e => updateTtsCfg({ elevenlabs_voice_wanita: e.target.value })}
                        placeholder="Kosong = otomatis"
                        autoComplete="off"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={fetchElevenLabsVoices}
                      disabled={loadingElevenVoices}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-gray-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw size={12} className={loadingElevenVoices ? 'animate-spin' : ''} />
                      {loadingElevenVoices ? 'Memuat suara...' : elevenVoices.length > 0 ? `Muat Ulang Daftar Suara (${elevenVoices.length})` : 'Muat Daftar Suara dari Akun'}
                    </button>
                    {elevenVoicesError && (
                      <span className="text-[11px] text-rose-600 dark:text-rose-300 font-semibold">{elevenVoicesError}</span>
                    )}
                    {!elevenVoicesError && elevenVoices.length > 0 && (
                      <span className="text-[10.5px] text-emerald-700 dark:text-emerald-300">
                        {elevenVoices.filter(v => v.is_indonesian).length > 0
                          ? `${elevenVoices.filter(v => v.is_indonesian).length} suara bertanda Indonesia/Jawa tampil paling atas.`
                          : 'Belum ada suara khusus Indonesia di My Voices — pilih suara bawaan sistem atau buat di Voice Design ElevenLabs.'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                    <strong>Pelafalan Indonesia/Jawa:</strong> model <strong>Flash v2.5</strong> kini otomatis mengirim <code className="font-mono">language_code: &quot;id&quot;</code> (dan <code className="font-mono">&quot;ar&quot;</code> untuk Arab) agar tidak condong ke aksen Inggris. <em>Catatan paket gratis:</em> ElevenLabs memblokir <em>Voice Library</em> komunitas lewat API (HTTP 402), sehingga tombol <strong>Muat Daftar Suara</strong> menampilkan suara bawaan sistem &amp; suara buatan sendiri (<strong>Voice Design → simpan ke My Voices</strong>) yang 100% bisa dipakai gratis.
                  </p>
                </div>

                {/* Kredensial Google Cloud & Azure Speech */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-2.5">
                    <div className="leading-snug sm:flex sm:items-center sm:justify-between sm:gap-2">
                      <span className="font-extrabold text-gray-800 dark:text-gray-100 mr-1.5 sm:mr-0">
                        Tier 1 — Google Cloud TTS API Key
                      </span>
                      <span className="inline-block align-middle whitespace-nowrap shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                        ±1 jt kar/bln
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type={showGoogleTtsKey ? 'text' : 'password'}
                        value={ttsCfg.google_api_key}
                        onChange={e => updateTtsCfg({ google_api_key: e.target.value })}
                        placeholder="AIzaSy..."
                        autoComplete="off"
                        className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-indigo-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGoogleTtsKey(v => !v)}
                        title={showGoogleTtsKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1"
                      >
                        {showGoogleTtsKey ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                      Suara: ID (<code className="font-mono">id-ID-Wavenet-B/A</code>), AR (<code className="font-mono">ar-XA-Wavenet-B/A</code>), EN (<code className="font-mono">en-US-Neural2-D/F</code>).
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-2.5">
                    <div className="leading-snug sm:flex sm:items-center sm:justify-between sm:gap-2">
                      <span className="font-extrabold text-gray-800 dark:text-gray-100 mr-1.5 sm:mr-0">
                        Tier 2 — Azure Speech Neural
                      </span>
                      <span className="inline-block align-middle whitespace-nowrap shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300">
                        ±500 rb kar/bln
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type={showAzureTtsKey ? 'text' : 'password'}
                        value={ttsCfg.azure_speech_key}
                        onChange={e => updateTtsCfg({ azure_speech_key: e.target.value })}
                        placeholder="Azure Speech Subscription Key..."
                        autoComplete="off"
                        className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAzureTtsKey(v => !v)}
                        title={showAzureTtsKey ? 'Sembunyikan Key' : 'Tampilkan Key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1"
                      >
                        {showAzureTtsKey ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 block">
                        Azure Region
                      </label>
                      <input
                        type="text"
                        value={ttsCfg.azure_region}
                        onChange={e => updateTtsCfg({ azure_region: e.target.value })}
                        placeholder="southeastasia"
                        autoComplete="off"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                      Suara: ID (<code className="font-mono">Ardi/GadisNeural</code>), AR (<code className="font-mono">Hamed/ZariyahNeural</code>), JV (<code className="font-mono">Dimas/SitiNeural</code>), EN (<code className="font-mono">Andrew/JennyNeural</code>).
                    </p>
                  </div>
                </div>

                {/* Catatan Bahasa Jawa */}
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  <strong>Catatan Bahasa Jawa (jv-ID):</strong> Google Cloud TTS belum memiliki suara WaveNet Jawa mandiri, sehingga panggilan berbahasa Jawa otomatis diarahkan ke <strong>Azure Speech Neural (<code className="font-mono">jv-ID-DimasNeural</code> / <code className="font-mono">jv-ID-SitiNeural</code>)</strong> jika kunci Azure terisi. Tanpa kunci Azure, bahasa Jawa tetap memakai fallback hangat otomatis.
                </div>

                {/* Panel Uji Suara Langsung */}
                <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-3 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <span className="font-bold text-gray-800 dark:text-gray-100 block">
                        Uji Suara Langsung (memakai kunci tersimpan di server / .env)
                      </span>
                      <span className="text-[11px] text-gray-400">
                        Klik &quot;Simpan Semua Pengaturan&quot; terlebih dahulu setelah mengubah kunci API di atas.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label
                        title="Lewati cache server & buat ulang rekaman baru (misal bila satu hasil suara terdengar kurang pas)"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-[11px] font-semibold cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={ttsRefreshCache}
                          onChange={e => setTtsRefreshCache(e.target.checked)}
                          className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-400"
                        />
                        Buat ulang (lewati cache)
                      </label>
                      <select
                        value={ttsForceProvider}
                        onChange={e => setTtsForceProvider(e.target.value as '' | 'gemini' | 'elevenlabs' | 'google-cloud' | 'azure' | 'fallback-translate')}
                        className="px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-400"
                      >
                        <option value="">Mode: Otomatis (Prioritas)</option>
                        <option value="gemini">Paksa Gemini TTS</option>
                        <option value="elevenlabs">Paksa ElevenLabs</option>
                        <option value="google-cloud">Paksa Google Cloud</option>
                        <option value="azure">Paksa Azure Speech</option>
                        <option value="fallback-translate">Paksa Fallback Hangat</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      {
                        key: 'id-pria',
                        label: 'Tes Pria (ID)',
                        lang: 'id' as const,
                        voice: 'pria' as const,
                        text: 'Assalamualaikum. Panggilan untuk Ahmad Fauzi, harap segera menuju kantor pengurus.',
                      },
                      {
                        key: 'id-wanita',
                        label: 'Tes Wanita (ID)',
                        lang: 'id' as const,
                        voice: 'wanita' as const,
                        text: 'Perhatian. Waktu pelajaran Madrasah Diniyah telah dimulai.',
                      },
                      {
                        key: 'ar-pria',
                        label: 'Tes Pria (AR)',
                        lang: 'ar' as const,
                        voice: 'pria' as const,
                        text: 'انتباه. حان الآن وقت الحصة الدراسية. يرجى من جميع الطلاب التوجه إلى فصولهم.',
                      },
                      {
                        key: 'jv-pria',
                        label: 'Tes Pria (JV)',
                        lang: 'jv' as const,
                        voice: 'pria' as const,
                        text: 'Nyuwun kawigatosan. Wekdal wulangan sampun kawiwitan. Sedaya santri kasuwun tumuju kelas.',
                      },
                    ].map(item => (
                      <button
                        key={item.key}
                        type="button"
                        disabled={testingTtsKey !== null}
                        onClick={() => handleTestTtsEngine(item)}
                        className="block text-center sm:flex sm:items-center sm:justify-center sm:gap-1.5 px-2 sm:px-3 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-gray-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold leading-snug transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {testingTtsKey === item.key ? (
                          <Loader2 size={14} className="inline-block align-[-0.18em] mr-1 sm:mr-0 shrink-0 animate-spin" />
                        ) : (
                          <Play size={13} className="inline-block align-[-0.15em] mr-1 sm:mr-0 shrink-0" />
                        )}
                        {item.label}
                      </button>
                    ))}
                  </div>

                  {ttsTestResult && (
                    <div
                      className={`px-3.5 py-2.5 rounded-xl border text-xs flex flex-wrap items-center gap-2 ${
                        ttsTestResult.ok
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {ttsTestResult.ok ? <CheckCircle size={14} className="shrink-0" /> : <AlertTriangle size={14} className="shrink-0" />}
                      <span className="font-bold">{ttsTestResult.label}:</span>
                      {ttsTestResult.ok ? (
                        <>
                          <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-gray-900/60 border border-current/20 font-bold">
                            {providerBadgeLabel(ttsTestResult.provider)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-gray-900/60 border border-current/20 font-semibold">
                            {ttsTestResult.nativeVoice ? 'Suara Asli Natural (tanpa detune)' : 'Fallback Hangat (bass EQ)'}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-gray-900/60 border border-current/20 font-mono text-[10px]">
                            Cache: {ttsTestResult.cache}
                          </span>
                        </>
                      ) : (
                        <span>{ttsTestResult.detail || 'Gagal memutar uji suara.'}</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Pantauan Kuota & Status Gemini TTS (Gratis) */}
                <div className="p-4 rounded-xl bg-violet-50/50 dark:bg-violet-950/15 border border-violet-200/80 dark:border-violet-800/50 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-gray-800 dark:text-gray-100 block">
                        Pantauan Kuota &amp; Status Gemini TTS (Gratis)
                      </span>
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">
                        {ttsStatus?.usage?.date_pt
                          ? `Hitungan hari ini (${ttsStatus.usage.date_pt} PT · reset tengah malam waktu Pasifik / ~14:00–15:00 WIB)`
                          : 'Memantau pemakaian asli, status cooldown, dan pesan batas dari Google.'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {(() => {
                        const gh = ttsStatus?.health?.gemini;
                        if (!ttsStatus) return null;
                        if (gh?.cooling_down) {
                          const rem = gh.cooldown_remaining_sec || 0;
                          const remLabel = rem >= 60 ? `${Math.ceil(rem / 60)} mnt` : `${rem} dtk`;
                          const text =
                            gh.cooldown_reason === 'daily_quota'
                              ? `Batas Harian (jeda ~${remLabel})`
                              : gh.cooldown_reason === 'minute_quota'
                              ? `Limit Per Menit (jeda ~${remLabel})`
                              : gh.cooldown_reason === 'auth'
                              ? `Error Key/Akses (jeda ~${remLabel})`
                              : `Cooldown (~${remLabel})`;
                          return (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                              {text}
                            </span>
                          );
                        }
                        if (ttsStatus.configured?.gemini) {
                          return (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                              Normal / Siap
                            </span>
                          );
                        }
                        return (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-gray-100 dark:bg-gray-800 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400">
                            Key Kosong
                          </span>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={fetchTtsStatus}
                        disabled={loadingTtsStatus}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-violet-200 dark:border-violet-700 bg-white dark:bg-gray-800 text-violet-700 dark:text-violet-300 text-[11px] font-bold hover:bg-violet-50 dark:hover:bg-violet-950/40 disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw size={12} className={loadingTtsStatus ? 'animate-spin' : ''} />
                        Muat ulang
                      </button>
                    </div>
                  </div>

                  {ttsStatus && (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="p-2.5 rounded-lg bg-white dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700 text-center">
                          <p className="text-[10px] font-semibold text-gray-500 dark:text-gray-400">Request Hari Ini</p>
                          <p className="text-base font-black text-violet-700 dark:text-violet-300 tabular-nums mt-0.5">
                            {ttsStatus.usage.gemini_requests_today}
                          </p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700 text-center">
                          <p className="text-[10px] font-semibold text-gray-500 dark:text-gray-400">60 Detik Terakhir</p>
                          <p className="text-base font-black text-indigo-700 dark:text-indigo-300 tabular-nums mt-0.5">
                            {ttsStatus.usage.gemini_rpm_last_60s}
                          </p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700 text-center">
                          <p className="text-[10px] font-semibold text-gray-500 dark:text-gray-400">Hemat via Cache</p>
                          <p className="text-base font-black text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                            {ttsStatus.usage.gemini_cache_hits_today}
                          </p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700 text-center">
                          <p className="text-[10px] font-semibold text-gray-500 dark:text-gray-400">Kena Limit (429)</p>
                          <p className={`text-base font-black tabular-nums mt-0.5 ${ttsStatus.usage.gemini_429_today > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-gray-700 dark:text-gray-200'}`}>
                            {ttsStatus.usage.gemini_429_today}
                          </p>
                        </div>
                      </div>

                      <div className="text-[11px] text-gray-600 dark:text-gray-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          Model aktif: <code className="font-mono font-semibold">{ttsStatus.gemini_model_active}</code>
                        </span>
                        <span>
                          Cache permanen: <strong className="tabular-nums">{ttsStatus.disk_cache_files ?? 0}</strong> file · RAM: <strong className="tabular-nums">{ttsStatus.mem_cache_entries}</strong>
                        </span>
                        <a
                          href="https://aistudio.google.com/rate-limit"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-violet-700 dark:text-violet-300 underline"
                        >
                          Cek Sisa Kuota Resmi di AI Studio
                          <ExternalLink size={11} />
                        </a>
                      </div>

                      {ttsStatus.gemini_model_pool && ttsStatus.gemini_model_pool.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400 block">
                            Pool Model Gratis Gemini TTS (Otomatis Berpindah bila 10/hari Habis)
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {ttsStatus.gemini_model_pool.map((m) => (
                              <span
                                key={m.model}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${
                                  m.cooling_down
                                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {m.model}: {m.cooling_down ? `limit (${m.cooldown_remaining_sec >= 60 ? `${Math.ceil(m.cooldown_remaining_sec / 60)}m` : `${m.cooldown_remaining_sec}d`})` : 'siap'}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {ttsStatus.elevenlabs_quota && (
                        <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold text-emerald-900 dark:text-emerald-200">
                              Sisa Kuota ElevenLabs ({ttsStatus.elevenlabs_quota.tier || 'free'})
                            </span>
                            {ttsStatus.elevenlabs_quota.available ? (
                              <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                                Sisa {ttsStatus.elevenlabs_quota.remaining.toLocaleString('id-ID')} / {ttsStatus.elevenlabs_quota.character_limit.toLocaleString('id-ID')} kredit
                              </span>
                            ) : (
                              <span className="text-rose-600 dark:text-rose-300 text-[10.5px]">
                                {ttsStatus.elevenlabs_quota.error || 'Tidak dapat membaca sisa kuota (aktifkan izin User Read pada key).'}
                              </span>
                            )}
                          </div>
                          {ttsStatus.elevenlabs_quota.available && ttsStatus.elevenlabs_quota.character_limit > 0 && (
                            <>
                              <div className="w-full h-2 rounded-full bg-emerald-200/60 dark:bg-emerald-900/60 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400 transition-all"
                                  style={{
                                    width: `${Math.min(100, Math.round((ttsStatus.elevenlabs_quota.character_count / ttsStatus.elevenlabs_quota.character_limit) * 100))}%`,
                                  }}
                                />
                              </div>
                              {ttsStatus.elevenlabs_quota.next_reset_iso && (
                                <p className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">
                                  Reset bulanan: {new Date(ttsStatus.elevenlabs_quota.next_reset_iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {ttsStatus.usage.last_error_message && (
                        <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-[11px] text-rose-800 dark:text-rose-200 break-words">
                          <strong>Error Gemini terakhir{ttsStatus.usage.last_error_status ? ` (HTTP ${ttsStatus.usage.last_error_status})` : ''}:</strong>{' '}
                          {ttsStatus.usage.last_error_message}
                        </div>
                      )}
                    </>
                  )}

                  <p className="text-[10.5px] text-gray-500 dark:text-gray-400 leading-relaxed">
                    Google Gemini API tidak mengirim angka &quot;sisa kuota&quot; lewat header respons, sehingga panel ini menghitung pemakaian &amp; kejadian limit (429) langsung dari server. Audio yang sudah tersimpan di cache tetap bisa diputar alami meski kuota sedang cooldown. Untuk melihat sisa kuota &amp; batas resmi per model, buka tautan <strong>AI Studio</strong> di atas.
                  </p>
                </div>
              </div>
            );
          })()}

          <div ref={settingsSubmitRowRef} className="flex justify-end pt-6 mt-6 border-t border-gray-200 dark:border-gray-700">
            <button 
              type="submit" 
              disabled={saving || isSavedSuccess}
              className={`w-full sm:w-auto font-bold py-3 px-8 rounded-xl shadow-lg transition-all duration-300 block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 disabled:opacity-90 ${
                isSavedSuccess 
                  ? 'bg-emerald-600 text-white scale-105 ring-4 ring-emerald-400/40 shadow-emerald-500/30' 
                  : 'bg-slate-800 hover:bg-slate-900 dark:bg-white dark:hover:bg-gray-200 dark:text-slate-900 text-white'
              }`}
            >
              {saving ? (
                <Clock className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0 animate-spin" size={20} />
              ) : isSavedSuccess ? (
                <CheckCircle size={20} className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0 animate-bounce" />
              ) : (
                <Save size={20} className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
              )}
              {saving ? 'Menyimpan...' : isSavedSuccess ? 'Berhasil Menyimpan!' : 'Simpan Semua Pengaturan'}
            </button>
          </div>
        </form>

        {/* Tombol Pop-Up Ikon Simpan Melayang (Hanya mengikuti kartu Otomatisasi Kehadiran) */}
        <div
          className={`fixed right-4 sm:right-6 bottom-[78px] z-40 transition-all duration-300 ${
            showFloatingSave
              ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
              : 'opacity-0 translate-y-3 scale-90 pointer-events-none'
          }`}
        >
          <button
            type="submit"
            form="settings-form"
            disabled={saving || isSavedSuccess}
            title={
              hasSettingsValidationError
                ? 'Periksa nilai yang melewati batas sebelum menyimpan'
                : 'Simpan Semua Pengaturan (Otomatisasi Kehadiran)'
            }
            aria-label="Simpan Semua Pengaturan"
            className={`relative w-12 h-12 rounded-2xl shadow-2xl border flex items-center justify-center transition-all duration-300 active:scale-95 disabled:opacity-90 cursor-pointer ${
              isSavedSuccess
                ? 'bg-emerald-600 border-emerald-400/60 text-white ring-4 ring-emerald-400/30'
                : hasSettingsValidationError
                  ? 'bg-red-600 hover:bg-red-700 border-red-400/60 text-white ring-4 ring-red-400/20'
                  : 'bg-slate-900/95 hover:bg-slate-800 dark:bg-white/95 dark:hover:bg-gray-100 border-white/20 dark:border-slate-300 text-white dark:text-slate-900 backdrop-blur-md'
            }`}
          >
            {saving ? (
              <Clock className="animate-spin" size={20} />
            ) : isSavedSuccess ? (
              <CheckCircle size={20} className="animate-bounce" />
            ) : (
              <Save size={20} />
            )}
            {hasSettingsValidationError && !saving && !isSavedSuccess && (
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-white dark:border-gray-900 flex items-center justify-center" />
            )}
          </button>
        </div>
      </div>

      {/* Card Periode Akademik & Ketentuan Semester */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700 space-y-6">
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2 pb-4 border-b border-gray-100 dark:border-gray-700">
          <Calendar size={22} className="text-blue-500 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
          Periode Akademik &amp; Ketentuan Semester
        </h2>

        <p className="text-sm text-gray-500 dark:text-gray-400">
          Atur semester dan tahun ajaran aktif yang menjadi <strong>default</strong> di seluruh halaman Penilaian, Raport, &amp; Siaran WA Guru, sekaligus tentukan rentang tanggal periode semester untuk perhitungan <strong>Rekapitulasi Presensi &amp; Kedisiplinan</strong> pada Raport.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* Semester Aktif */}
          <div className="p-5 bg-blue-50 dark:bg-blue-950/30 rounded-2xl border border-blue-200 dark:border-blue-800/60 space-y-3">
            <label className="text-sm font-bold text-blue-800 dark:text-blue-300 block sm:flex sm:items-center sm:gap-1.5">
              <Calendar size={15} className="inline-block align-[-0.16em] mr-1.5 sm:mr-0 shrink-0" />
              Semester Aktif (Default)
            </label>
            <select
              value={semesterAktif}
              onChange={(e) => setSemesterAktif(e.target.value)}
              className="w-full bg-white dark:bg-gray-800 border border-blue-300 dark:border-blue-700 px-4 py-2.5 rounded-xl font-bold text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 transition-all"
            >
              <option value="1">Semester 1 (Ganjil)</option>
              <option value="2">Semester 2 (Genap)</option>
            </select>
          </div>

          {/* Tahun Ajaran Aktif */}
          <div className="p-5 bg-blue-50 dark:bg-blue-950/30 rounded-2xl border border-blue-200 dark:border-blue-800/60 space-y-3">
            <label className="text-sm font-bold text-blue-800 dark:text-blue-300 block sm:flex sm:items-center sm:gap-1.5">
              <Calendar size={15} className="inline-block align-[-0.16em] mr-1.5 sm:mr-0 shrink-0" />
              Tahun Ajaran Aktif (Default)
            </label>
            <select
              value={tahunAjaranAktif}
              onChange={(e) => setTahunAjaranAktif(e.target.value)}
              className="w-full bg-white dark:bg-gray-800 border border-blue-300 dark:border-blue-700 px-4 py-2.5 rounded-xl font-bold text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 transition-all"
            >
              {getTahunAjaranOptions(tahunAjaranAktif).map(thn => (
                <option key={thn} value={thn}>{thn}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Ketentuan Rentang Tanggal Semester (Presensi & Kedisiplinan Raport) */}
        <div className="p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 space-y-4">
          <div>
            <h3 className="font-bold text-gray-800 dark:text-gray-200 text-base block sm:flex sm:items-center sm:gap-2">
              <Clock size={17} className="text-blue-500 inline-block align-[-0.16em] mr-2 sm:mr-0 shrink-0" />
              Ketentuan Rentang Tanggal Semester (Presensi &amp; Kedisiplinan Raport)
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Menentukan data absensi dan catatan pelanggaran pada tanggal mana saja yang dihitung ke dalam <strong>Rekapitulasi Presensi</strong>, <strong>Kedisiplinan</strong>, dan <strong>% Kehadiran</strong> tiap semester.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {([
              {
                id: 'semua',
                title: 'Semua Data (Tanpa Batas)',
                desc: 'Menghitung seluruh riwayat presensi & pelanggaran tanpa dibatasi tanggal.',
              },
              {
                id: 'otomatis',
                title: 'Otomatis Kalender Umum',
                desc: 'Sem 1: 1 Jul – 31 Des, Sem 2: 1 Jan – 30 Jun otomatis sesuai Tahun Ajaran.',
              },
              {
                id: 'kustom',
                title: 'Manual Kalender Pesantren',
                desc: 'Atur sendiri tanggal mulai & selesai Semester 1 dan 2 untuk TA aktif.',
              },
            ] as const).map(opt => {
              const active = periodeFilterMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriodeFilterMode(opt.id)}
                  className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-600 ring-2 ring-blue-500/20'
                      : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-blue-300'
                  }`}
                >
                  <p className={`font-bold text-xs ${active ? 'text-blue-700 dark:text-blue-300' : 'text-gray-800 dark:text-gray-200'}`}>
                    {opt.title}
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {periodeFilterMode === 'otomatis' && (() => {
            const r1 = getStandardSemesterDates('1', tahunAjaranAktif);
            const r2 = getStandardSemesterDates('2', tahunAjaranAktif);
            return (
              <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/50 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                <p className="font-bold">Pratinjau Rentang Otomatis ({tahunAjaranAktif}):</p>
                <p>• Semester 1 (Ganjil): <strong>{r1 ? `${formatTanggalIndoShort(r1.startDate)} – ${formatTanggalIndoShort(r1.endDate)}` : '-'}</strong></p>
                <p>• Semester 2 (Genap): <strong>{r2 ? `${formatTanggalIndoShort(r2.startDate)} – ${formatTanggalIndoShort(r2.endDate)}` : '-'}</strong></p>
              </div>
            );
          })()}

          {periodeFilterMode === 'kustom' && (
            <div className="space-y-4 pt-1">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 space-y-2.5">
                  <p className="font-bold text-xs text-gray-800 dark:text-gray-200">Semester 1 (Ganjil) — TA {tahunAjaranAktif}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1">Tanggal Mulai</label>
                      <input
                        type="date"
                        value={sem1Mulai}
                        onChange={(e) => setSem1Mulai(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-xs font-semibold text-gray-800 dark:text-gray-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1">Tanggal Selesai</label>
                      <input
                        type="date"
                        value={sem1Selesai}
                        onChange={(e) => setSem1Selesai(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-xs font-semibold text-gray-800 dark:text-gray-100"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 space-y-2.5">
                  <p className="font-bold text-xs text-gray-800 dark:text-gray-200">Semester 2 (Genap) — TA {tahunAjaranAktif}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1">Tanggal Mulai</label>
                      <input
                        type="date"
                        value={sem2Mulai}
                        onChange={(e) => setSem2Mulai(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-xs font-semibold text-gray-800 dark:text-gray-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1">Tanggal Selesai</label>
                      <input
                        type="date"
                        value={sem2Selesai}
                        onChange={(e) => setSem2Selesai(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-xs font-semibold text-gray-800 dark:text-gray-100"
                      />
                    </div>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                💡 Jika membuka raport untuk Tahun Ajaran selain {tahunAjaranAktif}, sistem otomatis menggunakan rentang standar kalender pendidikan (Jul–Des / Jan–Jun).
              </p>
            </div>
          )}
        </div>

        {periodeMsg && (
          <div className={`p-3 rounded-xl flex items-center gap-2 text-sm font-semibold ${periodeMsg.type === 'success' ? 'bg-green-50 text-green-700 border border-green-200 dark:bg-green-950/30 dark:text-green-400 dark:border-green-800/60' : 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/30 dark:text-red-400 dark:border-red-800/60'}`}>
            {periodeMsg.type === 'success' ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
            {periodeMsg.text}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSavePeriode}
            disabled={savingPeriode}
            className="w-full sm:w-auto block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold rounded-xl shadow transition-all text-sm cursor-pointer"
          >
            {savingPeriode ? (
              <Clock size={16} className="inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0 animate-spin" />
            ) : (
              <Save size={16} className="inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
            )}
            {savingPeriode ? 'Menyimpan...' : 'Simpan Pengaturan Periode'}
          </button>
        </div>
      </div>

      {/* Card Sinkronisasi Data Santri */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700 space-y-6">
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-4 block sm:flex sm:items-center sm:gap-2 pb-4 border-b border-gray-100 dark:border-gray-700">
          <RefreshCw size={22} className="text-emerald-500 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
          Sinkronisasi Data Santri (Mitra Pembayaran)
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Bagian Sinkronisasi Manual */}
          <div className="p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 flex flex-col justify-between space-y-4">
            <div>
              <h3 className="font-bold text-gray-800 dark:text-gray-200 text-lg block sm:flex sm:items-center sm:gap-2">
                <RefreshCw size={18} className="text-emerald-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Sinkronisasi Manual
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Tarik data santri terbaru langsung dari server mitra pembayaran (smartpesantren.id). Proses ini akan menambahkan murid baru dan memperbarui data profil tanpa menghapus barcode_id yang sudah ada.
              </p>
              
              {settings.terakhir_sinkronisasi && (
                <div className="mt-3 text-xs font-semibold text-gray-400 dark:text-gray-500 block sm:flex sm:items-center sm:gap-1.5">
                  <Clock size={12} className="inline-block align-[-0.12em] mr-1.5 sm:mr-0 shrink-0" />
                  Terakhir Sinkron: {new Date(settings.terakhir_sinkronisasi).toLocaleString('id-ID', {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                  })}
                </div>
              )}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleSyncManual}
                disabled={syncing}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-6 rounded-xl shadow-md transition-all block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 disabled:opacity-50"
              >
                <RefreshCw size={18} className={`inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
              </button>
            </div>
          </div>

          {/* Bagian Jadwal Rutinitas */}
          <div className="p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 flex flex-col justify-between space-y-4">
            <div>
              <h3 className="font-bold text-gray-800 dark:text-gray-200 text-lg flex items-center gap-2">
                <Calendar size={18} className="text-blue-500" />
                Rutinitas Otomatis
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Atur jadwal otomatisasi untuk sinkronisasi murid dari API Mitra. Sistem (background worker) akan mencocokkan waktu terakhir sinkron dan menjalankannya secara berkala.
              </p>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-bold text-gray-400 dark:text-gray-500 uppercase">Jadwal Rutinitas</label>
              <select
                value={settings.rutinitas_sinkronisasi}
                onChange={(e) => setSettings({ ...settings, rutinitas_sinkronisasi: e.target.value })}
                className="w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-4 py-2.5 rounded-xl text-sm font-bold text-gray-700 dark:text-gray-200 focus:ring-2 focus:ring-emerald-500"
              >
                <option value="manual">Manual (Tidak Aktif)</option>
                <option value="harian">Setiap Hari (Harian)</option>
                <option value="mingguan">Setiap Minggu (Mingguan)</option>
                <option value="bulanan">Setiap Bulan (Bulanan)</option>
              </select>
              {settings.rutinitas_sinkronisasi !== 'manual' && (
                <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-xl p-3 text-xs text-blue-700 dark:text-blue-300">
                  <p className="font-bold flex items-center gap-1.5 mb-1">
                    <Bell size={14} /> Integrasi Cron Job:
                  </p>
                  Panggil endpoint <code className="bg-blue-100 dark:bg-blue-900 px-1 py-0.5 rounded font-mono text-[11px]">GET /api/sync/murid</code> <span className="whitespace-nowrap">dengan header</span> <code className="bg-blue-100 dark:bg-blue-900 px-1 py-0.5 rounded font-mono text-[11px]">Authorization: Bearer ppma_sync_secret_2024_secure</code> via cPanel Cron Jobs atau cron-job.org. Sistem akan mengeksekusi sinkronisasi secara cerdas sesuai interval {settings.rutinitas_sinkronisasi} yang dipilih.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Notifikasi Status Sinkronisasi Manual */}
        {syncError && (
          <div className="bg-red-50 text-red-600 p-4 rounded-xl border border-red-200 text-sm font-semibold flex items-start gap-2">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Gagal Sinkronisasi</p>
              <p className="text-xs opacity-90 mt-0.5">{syncError}</p>
            </div>
          </div>
        )}

        {syncSuccess && (
          <div className="bg-green-50 text-green-700 p-4 rounded-xl border border-green-200 text-sm font-semibold space-y-2">
            <div className="flex items-start gap-2">
              <CheckCircle size={18} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">{syncSuccess}</p>
                {syncInfo && (
                  <p className="text-xs opacity-90 mt-1">
                    Detail hasil: Total data mitra {syncInfo.total}, {syncInfo.new_students} santri baru, {syncInfo.updated_students} santri diperbarui.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Card Google Sheets Sync */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700 space-y-6">
        <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2 pb-4 border-b border-gray-100 dark:border-gray-700">
          <Sheet size={22} className="text-green-600 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
          Sinkronisasi ke Google Sheets
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Kolom Kiri: Info & Tombol */}
          <div className="p-5 bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 rounded-2xl border border-green-200 dark:border-green-800 flex flex-col justify-between space-y-4">
            <div>
              <h3 className="font-bold text-gray-800 dark:text-gray-200 text-lg block sm:flex sm:items-center sm:gap-2">
                <Sheet size={18} className="text-green-600 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Sinkronisasi Manual
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
                Kirim seluruh data utama (Santri, Guru, Jadwal) dan data log (Rekap Absensi, Ketertiban) ke Google Sheets sekarang juga. Data master akan di-<strong>overwrite</strong>, data log akan di-<strong>append</strong> (tanpa duplikat).
              </p>
              {lastGSheetSync && (
                <div className="mt-3 text-xs font-semibold text-gray-400 dark:text-gray-500 block sm:flex sm:items-center sm:gap-1.5">
                  <Clock size={12} className="inline-block align-[-0.12em] mr-1.5 sm:mr-0 shrink-0" />
                  Terakhir Sync: {new Date(lastGSheetSync).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
                </div>
              )}
              {!lastGSheetSync && (
                <div className="mt-3 text-xs font-semibold text-amber-500 block sm:flex sm:items-center sm:gap-1.5">
                  <AlertTriangle size={12} className="inline-block align-[-0.12em] mr-1.5 sm:mr-0 shrink-0" />
                  Belum pernah disinkronisasi
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleSyncGSheet}
              disabled={gsheetSyncing}
              className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 px-6 rounded-xl shadow-md transition-all block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 disabled:opacity-60"
            >
              {gsheetSyncing ? (
                <>
                  <Loader2 size={18} className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0 animate-spin" />
                  Menyinkronkan...
                </>
              ) : (
                <>
                  <Sheet size={18} className="inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
                  Sinkronkan ke Google Sheets
                </>
              )}
            </button>
          </div>

          {/* Kolom Kanan: Info Sheet & Cron */}
          <div className="p-5 bg-gray-50 dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 flex flex-col justify-between space-y-4">
            <div>
              <h3 className="font-bold text-gray-800 dark:text-gray-200 text-lg block sm:flex sm:items-center sm:gap-2">
                <Calendar size={18} className="text-blue-500 inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Struktur Tab di Spreadsheet
              </h3>
              <div className="mt-3 overflow-x-auto pb-1 scrollbar-thin">
                <div className="min-w-[280px] sm:min-w-full space-y-1.5 text-sm">
                  {[
                    { tab: 'Data_Santri', mode: 'Overwrite (Timpa Baru)', color: 'blue' },
                    { tab: 'Data_Guru', mode: 'Overwrite (Timpa Baru)', color: 'blue' },
                    { tab: 'Jadwal', mode: 'Overwrite (Timpa Baru)', color: 'blue' },
                    { tab: 'Rekap_Absensi', mode: 'Append (Tambah ke Bawah)', color: 'amber' },
                    { tab: 'Ketertiban', mode: 'Append (Tambah ke Bawah)', color: 'amber' },
                  ].map(item => (
                    <div key={item.tab} className="flex items-center justify-between gap-3 py-1.5 px-2 rounded-lg hover:bg-gray-100/60 dark:hover:bg-gray-800/60 transition-colors border-b border-gray-100/60 dark:border-gray-800/40 last:border-0">
                      <span className="font-mono text-xs font-semibold text-gray-700 dark:text-gray-300 whitespace-nowrap">{item.tab}</span>
                      <span className={`text-[10px] sm:text-xs font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 text-right ml-auto ${
                        item.color === 'blue'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                      }`}>{item.mode}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {spreadsheetUrl && (
              <a
                href={spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full block text-center sm:flex sm:items-center sm:justify-center sm:gap-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 hover:border-green-500 hover:text-green-600 text-gray-700 dark:text-gray-200 font-bold py-2.5 px-4 rounded-xl text-sm transition-all"
              >
                <ExternalLink size={16} className="inline-block align-[-0.18em] mr-2 sm:mr-0 shrink-0" />
                Buka Google Spreadsheet
              </a>
            )}
          </div>
        </div>

        {/* Hasil Sinkronisasi */}
        {gsheetError && (
          <div className="bg-red-50 text-red-600 p-4 rounded-xl border border-red-200 text-sm font-semibold flex items-start gap-2">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Gagal Sinkronisasi Google Sheets</p>
              <p className="text-xs opacity-90 mt-0.5">{gsheetError}</p>
            </div>
          </div>
        )}

        {gsheetSuccess && (
          <div className="bg-green-50 text-green-700 p-4 rounded-xl border border-green-200 text-sm font-semibold space-y-3">
            <div className="flex items-center gap-2">
              <CheckCircle size={18} className="shrink-0" />
              <p className="font-bold">{gsheetSuccess}</p>
            </div>
            {gsheetResults && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                {Object.entries(gsheetResults).map(([key, val]: [string, any]) => (
                  <div key={key} className={`p-2 rounded-lg text-center text-xs ${
                    val.status === 'ok' ? 'bg-green-100 dark:bg-green-900/30' : 'bg-red-100 dark:bg-red-900/30'
                  }`}>
                    <div className="font-black text-sm">
                      {val.status === 'ok' ? '✓' : '✗'}
                    </div>
                    <div className="font-bold capitalize mt-0.5">{key}</div>
                    <div className="text-gray-500 mt-0.5">
                      {val.rows !== undefined ? `${val.rows} baris` : ''}
                      {val.appended !== undefined ? `+${val.appended}` : ''}
                      {val.status === 'error' ? val.message?.substring(0, 30) : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-xl p-4 text-sm text-blue-700 dark:text-blue-300 space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-blue-900 dark:text-blue-200">
            <Bell size={18} className="shrink-0 text-blue-600 dark:text-blue-400" />
            <span>Sinkronisasi Otomatis:</span>
          </div>
          <p className="leading-relaxed text-xs sm:text-sm text-blue-800/90 dark:text-blue-300/90">
            Untuk mengaktifkan cron job harian otomatis, panggil endpoint{' '}
            <code className="bg-blue-100 dark:bg-blue-900/60 px-1.5 py-0.5 rounded text-xs font-mono break-all inline-block my-0.5">POST /api/sync/googlesheet</code>{' '}
            <span className="whitespace-nowrap">dengan header</span>{' '}
            <code className="bg-blue-100 dark:bg-blue-900/60 px-1.5 py-0.5 rounded text-xs font-mono break-all inline-block my-0.5">Authorization: Bearer ppma_sync_secret_2024_secure</code>{' '}
            menggunakan layanan cron job eksternal (seperti cron-job.org atau Vercel Cron).
          </p>
        </div>
      </div>

      {/* Card Setup Asrama - Hanya Admin */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700 space-y-4">
        <button
          onClick={() => { setShowSetupAsrama(!showSetupAsrama); if (!asramaData) fetchAsramaData(); }}
          className="w-full flex items-center justify-between text-left"
        >
          <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 block sm:flex sm:items-center sm:gap-2">
            <Building2 size={22} className="text-amber-500 inline-block align-[-0.2em] mr-2 sm:mr-0 shrink-0" />
            Setup Asrama & Diagnosa Akun Pengurus
          </h2>
          {showSetupAsrama ? <ChevronUp size={20} className="text-gray-400" /> : <ChevronDown size={20} className="text-gray-400" />}
        </button>

        {showSetupAsrama && (
          <div className="space-y-4 pt-4 border-t border-gray-100 dark:border-gray-700">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Panel ini membantu admin memastikan kolom <code className="bg-gray-100 dark:bg-gray-700 px-1 rounded">nama_asrama</code> di tabel kamar sudah terisi dengan benar, sehingga akun Pengurus Asrama dapat mengakses data santri asrama mereka.
            </p>

            {fixAsramaError && (
              <div className="bg-red-50 text-red-600 p-3 rounded-xl border border-red-200 text-sm font-semibold flex items-center gap-2">
                <AlertTriangle size={16} /> {fixAsramaError}
              </div>
            )}

            {fixAsramaResult && (
              <div className="bg-green-50 text-green-700 p-3 rounded-xl border border-green-200 text-sm font-semibold">
                <CheckCircle size={16} className="inline mr-1" />
                Auto-fix selesai: {fixAsramaResult.updated_kamar} kamar diperbarui, {fixAsramaResult.fixed_users} user diperbaiki.
              </div>
            )}

            <div className="flex flex-wrap gap-3 justify-center">
              <button
                onClick={fetchAsramaData}
                disabled={loadingAsrama}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-5 rounded-xl text-sm transition-all disabled:opacity-50 shadow-sm"
              >
                <Database size={16} className={loadingAsrama ? 'animate-pulse' : ''} />
                {loadingAsrama ? 'Memuat...' : 'Cek Data Asrama'}
              </button>
              <button
                onClick={handleAutoFixAsrama}
                disabled={fixingAsrama}
                className="flex items-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-bold py-2 px-5 rounded-xl text-sm transition-all disabled:opacity-50 shadow-sm"
              >
                <RefreshCw size={16} className={fixingAsrama ? 'animate-spin' : ''} />
                {fixingAsrama ? 'Memproses...' : 'Auto-Fix nama_asrama'}
              </button>
            </div>

            {asramaData && (
              <div className="space-y-4">
                {/* Ringkasan */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="bg-gray-50 dark:bg-gray-900 p-3 rounded-xl text-center">
                    <div className="text-2xl font-black text-gray-800 dark:text-gray-100">{asramaData.total_kamar}</div>
                    <div className="text-xs text-gray-500 mt-1">Total Kamar</div>
                  </div>
                  <div className={`p-3 rounded-xl text-center ${asramaData.kamar_tanpa_asrama > 0 ? 'bg-red-50 dark:bg-red-900/20' : 'bg-green-50 dark:bg-green-900/20'}`}>
                    <div className={`text-2xl font-black ${asramaData.kamar_tanpa_asrama > 0 ? 'text-red-600' : 'text-green-600'}`}>{asramaData.kamar_tanpa_asrama}</div>
                    <div className="text-xs text-gray-500 mt-1">Kamar Tanpa Asrama</div>
                  </div>
                  <div className="bg-gray-50 dark:bg-gray-900 p-3 rounded-xl text-center">
                    <div className="text-2xl font-black text-gray-800 dark:text-gray-100">{asramaData.asrama_terdaftar?.filter((a: any) => a.nama_asrama).length || 0}</div>
                    <div className="text-xs text-gray-500 mt-1">Asrama Terdaftar</div>
                  </div>
                  <div className="bg-gray-50 dark:bg-gray-900 p-3 rounded-xl text-center">
                    <div className="text-2xl font-black text-gray-800 dark:text-gray-100">{asramaData.users_asrama?.length || 0}</div>
                    <div className="text-xs text-gray-500 mt-1">Akun Pengurus</div>
                  </div>
                </div>

                {/* Tabel User Pengurus */}
                {asramaData.users_asrama?.length > 0 && (
                  <div>
                    <h4 className="font-bold text-sm text-gray-700 dark:text-gray-300 mb-2">Akun Pengurus Asrama</h4>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse whitespace-nowrap" style={{ minWidth: '600px' }}>
                        <thead>
                          <tr className="bg-gray-100 dark:bg-gray-700">
                            {[
                              { key: 'username', label: 'Username' },
                              { key: 'kamar_id', label: 'kamar_id' },
                              { key: 'nama_kamar', label: 'Nama Kamar' },
                              { key: 'nama_asrama', label: 'nama_asrama' },
                              { key: 'status', label: 'Status' },
                            ].map(col => (
                              <th
                                key={col.key}
                                className="px-3 py-2 text-left font-bold text-gray-600 dark:text-gray-300 cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-600 select-none transition-colors"
                                onClick={() => handleAsramaSort(col.key)}
                              >
                                {col.label}<AsramaSortIcon col={col.key} />
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {getSortedAsramaUsers(asramaData.users_asrama).map((u: any) => (
                            <tr key={u.id} className="border-t border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                              <td className="px-3 py-2 font-mono">{u.username}</td>
                              <td className="px-3 py-2">{u.kamar_id ?? <span className="text-red-500 font-bold">NULL</span>}</td>
                              <td className="px-3 py-2">{u.nama_kamar ?? <span className="text-gray-400">-</span>}</td>
                              <td className="px-3 py-2">{u.nama_asrama ?? <span className="text-red-500 font-bold">NULL</span>}</td>
                              <td className="px-3 py-2">
                                {u.nama_asrama ? 
                                  <span className="bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold">✓ OK</span> :
                                  <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-bold">✗ Kosong</span>
                                }
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Santri per Asrama */}
                {asramaData.santri_per_asrama?.length > 0 && (
                  <div>
                    <h4 className="font-bold text-sm text-gray-700 dark:text-gray-300 mb-2">Santri per Asrama</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                      {(() => {
                        const mergedMap = new Map<string, number>();
                        asramaData.santri_per_asrama.forEach((a: any) => {
                          let name = (a.nama_asrama || '').trim();
                          if (/^[A-Fa-f]$/.test(name)) name = `Asrama ${name.toUpperCase()}`;
                          const prev = mergedMap.get(name) || 0;
                          mergedMap.set(name, prev + Number(a.jumlah_santri || 0));
                        });
                        return Array.from(mergedMap.entries()).map(([nama, jumlah]) => (
                          <div key={nama} className="bg-indigo-50/70 dark:bg-indigo-900/20 border border-indigo-200/80 dark:border-indigo-800/60 p-2.5 rounded-xl text-center flex flex-col justify-center items-center shadow-xs">
                            <span className="font-bold text-xs sm:text-sm text-indigo-900 dark:text-indigo-200 leading-tight">{nama}</span>
                            <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">{jumlah} santri</span>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}

                {/* Sample Kamar */}
                <details className="text-xs">
                  <summary className="cursor-pointer text-gray-400 hover:text-gray-600 font-semibold">Lihat semua data kamar ({asramaData.total_kamar} kamar)</summary>
                  <div className="overflow-x-auto mt-2">
                    <table className="w-full border-collapse whitespace-nowrap" style={{ minWidth: '400px' }}>
                      <thead>
                        <tr className="bg-gray-100 dark:bg-gray-700">
                          {[
                            { key: 'kamar_id', label: 'ID' },
                            { key: 'nama_kamar', label: 'Nama Kamar' },
                            { key: 'nama_asrama', label: 'Nama Asrama' },
                          ].map(col => (
                            <th
                              key={col.key}
                              className="px-3 py-1.5 text-left font-bold text-gray-600 dark:text-gray-300 cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-600 select-none transition-colors"
                              onClick={() => handleKamarSort(col.key)}
                            >
                              {col.label}<KamarSortIcon col={col.key} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {getSortedKamar(asramaData.kamar || []).map((k: any) => (
                          <tr key={k.kamar_id} className="border-t border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                            <td className="px-3 py-1">{k.kamar_id}</td>
                            <td className="px-3 py-1 font-mono">{k.nama_kamar}</td>
                            <td className="px-3 py-1">
                              {k.nama_asrama ? (
                                /^[A-Fa-f]$/.test(k.nama_asrama.trim()) ? `Asrama ${k.nama_asrama.trim().toUpperCase()}` : k.nama_asrama
                              ) : <span className="text-red-500">NULL</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
