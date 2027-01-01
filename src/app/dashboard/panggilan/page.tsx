'use client';
// Trigger deploy workflow

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  checkJamTerlarang,
  DEFAULT_JAM_TERLARANG_CONFIG,
  JamTerlarangCheckResult,
  JamTerlarangConfig,
  sanitizeJamTerlarangConfig,
  shouldRestrictRoleForJamTerlarang,
} from '@/lib/panggilan/jamTerlarang';
import {
  getSamplePreviewValues,
  renderPanggilanTemplate,
} from '@/lib/panggilan/formatTemplate';
import {
  BahasaBell,
  buildCombinedTtsText,
  cancelBellTtsSequencePreviewWeb,
  connectTtsVoiceNode,
  getBellBahasaLabel,
  getBellRoutineDefaultText,
  parseTtsSegments,
  playBellTtsSequencePreviewWeb,
  sanitizeBahasa,
  TtsSegment,
} from '@/lib/panggilan/bellChimes';
import MultiBahasaPicker from '@/components/panggilan/MultiBahasaPicker';
import {
  checkTextFilter,
  DEFAULT_FILTER_UCAPAN_CONFIG,
  FilterUcapanConfig,
  sanitizeFilterUcapanConfig,
} from '@/lib/panggilan/textFilter';
import { Megaphone, Search, Send, Clock, CheckCircle2, Mic2, X, ChevronDown, RefreshCw, ExternalLink, BookOpen, User, Home, AlertCircle, Loader2, History, Trash2, Volume2, Filter, Wifi, Radio, Server, Wrench, MapPin, Navigation, ShieldAlert, BellRing } from 'lucide-react';

interface Santri {
  murid_id: number;
  nama: string;
  nama_panggilan?: string;
  nama_kamar?: string;
  nama_asrama?: string;
  kelas_madin?: string;
  kelas_quran?: string;
}

interface Format {
  id: number;
  nama: string;
  bahasa: string;
  jenis_suara: 'pria' | 'wanita' | 'auto';
  template: string;
}

interface Panggilan {
  id: number;
  santri_nama: string;
  santri_nama_panggilan: string;
  nama_kamar: string;
  nama_asrama: string;
  teks_panggilan: string;
  tujuan: string;
  status: 'pending' | 'dibacakan' | 'selesai';
  jam_panggilan: string;
  created_at_iso?: string | null;
  dibacakan_at_iso?: string | null;
  nama_pemanggil: string;
  peran_pemanggil: string;
  tipe_panggilan?: string;
  nada_bel?: string;
  mode_suara?: string;
  bahasa?: string;
  segmen_tts?: string | TtsSegment[] | null;
}

function formatLocalTimeHHMM(iso?: string | null, fallback?: string): string {
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      const hh = String(parsed.getHours()).padStart(2, '0');
      const mm = String(parsed.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  }
  return fallback || '--:--';
}

interface Device {
  device_id: string;
  nama_asrama: string | null;
  status: 'online' | 'idle' | 'offline';
  last_seen: string;
}

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function getEffectiveJenisSuara(jenis?: string, nama?: string): 'pria' | 'wanita' {
  if (jenis === 'wanita') return 'wanita';
  if (jenis === 'pria') return 'pria';
  const n = (nama || '').toLowerCase();
  if (n.includes('wanita') || n.includes('female') || n.includes('perempuan') || n.includes('putri')) {
    return 'wanita';
  }
  return 'pria';
}

export default function PanggilanSantriPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Data
  const [santriList, setSantriList] = useState<Santri[]>([]);
  const [formatList, setFormatList] = useState<Format[]>([]);
  const [history, setHistory] = useState<Panggilan[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);

  // Form State
  const [searchQ, setSearchQ] = useState('');
  const [selectedSantri, setSelectedSantri] = useState<Santri | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<Format | null>(null);
  const [tujuan, setTujuan] = useState('');
  const [pemanggil, setPemanggil] = useState('');
  const [teksPanggilan, setTeksPanggilan] = useState('');
  const [selectedBahasaList, setSelectedBahasaList] = useState<BahasaBell[]>(['id']);
  const [segmentTexts, setSegmentTexts] = useState<Partial<Record<BahasaBell, string>>>({});
  const [targetAsrama, setTargetAsrama] = useState('');
  const [pengulangan, setPengulangan] = useState(1);
  const [volume, setVolume]           = useState(1.0);
  const [rate, setRate]               = useState(0.88);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showFormatDropdown, setShowFormatDropdown] = useState(false);

  // UI State
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [historyFilter, setHistoryFilter] = useState('');

  // Cooldown state (jeda pengiriman untuk wali & pengurus)
  const [cooldownSisa, setCooldownSisa] = useState(0); // detik tersisa
  const [jedaMenit, setJedaMenit] = useState(0);       // setting jeda dari admin
  const cooldownRef = useRef<NodeJS.Timeout | null>(null);

  // Jam terlarang / jam tenang panggilan
  const [jamTerlarangConfig, setJamTerlarangConfig] = useState<JamTerlarangConfig>(DEFAULT_JAM_TERLARANG_CONFIG);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [jamTerlarangStatus, setJamTerlarangStatus] = useState<JamTerlarangCheckResult | null>(null);
  const [filterConfig, setFilterConfig] = useState<FilterUcapanConfig>(DEFAULT_FILTER_UCAPAN_CONFIG);

  // GPS / Geofence state
  const [pesantrenLoc, setPesantrenLoc] = useState<{ lat: number; lng: number; radius: number; wajib: boolean } | null>(null);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [jarakMeters, setJarakMeters] = useState<number | null>(null);
  const [lokasiStatus, setLokasiStatus] = useState<'idle' | 'loading' | 'success' | 'denied' | 'unsupported' | 'outside'>('idle');
  const [lokasiError, setLokasiError] = useState('');

  const searchRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fetch devices status
  const fetchDevices = useCallback(async () => {
    try {
      const r = await fetch('/api/panggilan/devices');
      const d = await r.json();
      if (d.success) setDevices(d.data);
    } catch (_) {}
  }, []);

  useEffect(() => {
    fetchDevices();
    const t = setInterval(fetchDevices, 15000);
    return () => clearInterval(t);
  }, [fetchDevices]);

  // requestLocation: ambil koordinat user (dipanggil manual atau otomatis)
  const requestLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLokasiStatus('unsupported');
      setLokasiError('Browser tidak mendukung GPS');
      return;
    }
    setLokasiStatus('loading');
    setLokasiError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserCoords(coords);
        setPesantrenLoc(prev => {
          if (prev) {
            const jarak = calculateDistanceMeters(coords.lat, coords.lng, prev.lat, prev.lng);
            setJarakMeters(jarak);
            setLokasiStatus(jarak <= prev.radius ? 'success' : 'outside');
          }
          return prev;
        });
      },
      (err) => {
        setLokasiStatus(err.code === 1 ? 'denied' : 'unsupported');
        setLokasiError(err.code === 1 ? 'Izin GPS ditolak. Aktifkan lokasi di browser.' : 'Gagal mendapatkan lokasi: ' + err.message);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, []);

  // Fetch setting jeda panggilan untuk role wali/pengurus + koordinat pesantren
  useEffect(() => {
    fetch('/api/settings?public=1').then(r => r.json()).then(d => {
      if (d.success) {
        const role = (user?.role || '').toLowerCase();
        const isWali = role === 'wali_murid' || role === 'wali_alumni' || role === 'alumni';
        const isPengurus = role.includes('pengurus_asrama');
        if (isWali) setJedaMenit(parseInt(d.data.jeda_panggilan_wali || '0') || 0);
        else if (isPengurus) setJedaMenit(parseInt(d.data.jeda_panggilan_pengurus || '0') || 0);

        // Parse koordinat pesantren untuk geofence
        const lat = parseFloat(d.data.lat_pesantren || '0');
        const lng = parseFloat(d.data.lng_pesantren || '0');
        const radius = parseFloat(d.data.radius_absen || '0');
        const wajib = d.data.radius_panggilan_wali === '1';
        if (lat !== 0 && lng !== 0 && radius > 0) {
          const loc = { lat, lng, radius, wajib };
          setPesantrenLoc(loc);
          // Trigger GPS otomatis hanya untuk wali/alumni jika fitur aktif
          if (isWali && wajib) {
            requestLocation();
          }
        }

        // Parse pembatasan jam panggilan (jam sholat & kegiatan aktif) + sinkronisasi waktu server
        if (d.server_time) {
          const serverMs = new Date(d.server_time).getTime();
          if (!isNaN(serverMs)) {
            setServerClockOffsetMs(serverMs - Date.now());
          }
        }
        if (d.data.jam_terlarang_panggilan) {
          setJamTerlarangConfig(sanitizeJamTerlarangConfig(d.data.jam_terlarang_panggilan));
        }
        if (d.data.filter_ucapan_tts) {
          setFilterConfig(sanitizeFilterUcapanConfig(d.data.filter_ucapan_tts));
        }
      }
    }).catch(() => {});
  }, [user, requestLocation]);

  // Pantau status jam terlarang secara berkala agar akurat saat melewati batas jam selesai
  useEffect(() => {
    const updateStatus = () => {
      const nowWibAdjusted = new Date(Date.now() + serverClockOffsetMs);
      setJamTerlarangStatus(checkJamTerlarang(jamTerlarangConfig, nowWibAdjusted));
    };
    updateStatus();
    const timer = setInterval(updateStatus, 15000);
    return () => clearInterval(timer);
  }, [jamTerlarangConfig, serverClockOffsetMs]);

  // Hitung jarak ulang saat pesantrenLoc atau userCoords berubah
  useEffect(() => {
    if (pesantrenLoc && userCoords) {
      const jarak = calculateDistanceMeters(userCoords.lat, userCoords.lng, pesantrenLoc.lat, pesantrenLoc.lng);
      setJarakMeters(jarak);
      setLokasiStatus(jarak <= pesantrenLoc.radius ? 'success' : 'outside');
    }
  }, [pesantrenLoc, userCoords]);

  // Countdown timer for cooldown
  useEffect(() => {
    if (cooldownSisa <= 0) return;
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    cooldownRef.current = setInterval(() => {
      setCooldownSisa(prev => {
        if (prev <= 1) {
          if (cooldownRef.current) clearInterval(cooldownRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => { if (cooldownRef.current) clearInterval(cooldownRef.current); };
  }, [cooldownSisa]);


  // Auth guard: SEMUA petugas_panggilan (per-asrama & umum) → redirect ke TOA
  useEffect(() => {
    fetch('/api/auth/me').then(r => r.json()).then(d => {
      if (d.success) {
        setUser(d.user);
        const role: string   = d.user?.role || '';
        const asrm: string   = d.user?.asrama || '';
        // Semua variant petugas_panggilan → langsung ke halaman TOA
        if (role.includes('petugas_panggilan')) {
          const toaUrl = asrm
            ? `/dashboard/panggilan/toa?asrama=${encodeURIComponent(asrm)}`
            : '/dashboard/panggilan/toa';
          router.replace(toaUrl);
        } else {
          setAuthChecked(true);
        }
      } else {
        setAuthChecked(true);
      }
    }).catch(() => setAuthChecked(true));
  }, [router]);

  // Fetch format panggilan
  useEffect(() => {
    fetch('/api/panggilan/format').then(r => r.json()).then(d => {
      if (d.success) {
        setFormatList(d.data);
        if (d.data.length > 0) {
          setSelectedFormat(d.data[0]);
          setSelectedBahasaList([sanitizeBahasa(d.data[0].bahasa)]);
        }
      }
    }).catch(() => {});
    return () => cancelBellTtsSequencePreviewWeb();
  }, []);

  // Fetch history
  const fetchHistory = useCallback(async () => {
    try {
      const r = await fetch('/api/panggilan');
      const d = await r.json();
      if (d.success) setHistory(d.data);
    } catch (_) {}
  }, []);

  useEffect(() => { fetchHistory(); }, [fetchHistory]);

  // Auto-refresh history
  useEffect(() => {
    const t = setInterval(fetchHistory, 15000);
    return () => clearInterval(t);
  }, [fetchHistory]);

  // Search santri
  useEffect(() => {
    if (searchQ.length < 2) {
      setSantriList([]);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/murid?q=${encodeURIComponent(searchQ)}&limit=20`);
        const d = await r.json();
        if (d.success) setSantriList(d.data);
      } catch (_) {}
      setLoading(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQ]);

  const pickFormatForBahasa = useCallback(
    (lang: BahasaBell): Format | null => {
      const preferredVoice = selectedFormat?.jenis_suara || 'auto';
      const inLang = formatList.filter((f) => f.bahasa === lang);
      if (inLang.length === 0) return null;
      return (
        inLang.find((f) => f.jenis_suara === preferredVoice) ||
        inLang.find((f) => f.template.trim() !== '{teks}') ||
        inLang[0]
      );
    },
    [formatList, selectedFormat]
  );

  // Generate teks panggilan dari template (otomatis untuk 1 bahasa maupun kombinasi multi-bahasa)
  useEffect(() => {
    if (!selectedSantri || !selectedFormat) return;
    const namaPanggilan = selectedSantri.nama_panggilan || selectedSantri.nama;
    if (selectedBahasaList.length <= 1) {
      const teksGenerated = renderPanggilanTemplate({
        template: selectedFormat.template,
        bahasa: selectedFormat.bahasa,
        jenisSuara: selectedFormat.jenis_suara,
        nama: namaPanggilan,
        kamar: selectedSantri.nama_kamar || 'kamar Anda',
        asrama: selectedSantri.nama_asrama || 'asrama',
        tujuan,
        pemanggil,
        teks: '',
      });
      setTeksPanggilan(teksGenerated);
    } else {
      const nextMap: Partial<Record<BahasaBell, string>> = {};
      for (const lang of selectedBahasaList) {
        const fmt = pickFormatForBahasa(lang);
        if (fmt) {
          nextMap[lang] = renderPanggilanTemplate({
            template: fmt.template,
            bahasa: fmt.bahasa,
            jenisSuara: fmt.jenis_suara,
            nama: namaPanggilan,
            kamar: selectedSantri.nama_kamar || 'kamar Anda',
            asrama: selectedSantri.nama_asrama || 'asrama',
            tujuan,
            pemanggil,
            teks: '',
          });
        } else {
          nextMap[lang] = getBellRoutineDefaultText(lang, 'masuk');
        }
      }
      setSegmentTexts(nextMap);
      setTeksPanggilan(
        buildCombinedTtsText(
          selectedBahasaList.map((lang) => ({ bahasa: lang, teks: nextMap[lang] || '' }))
        )
      );
    }
  }, [selectedSantri, selectedFormat, tujuan, pemanggil, selectedBahasaList, pickFormatForBahasa]);

  const roleLower = (user?.role || '').toLowerCase();
  const isWaliUser = roleLower === 'wali_murid' || roleLower === 'wali_alumni' || roleLower === 'alumni';
  const isPengurusAsramaUser = roleLower.includes('pengurus_asrama') && !['admin', 'staff'].includes(roleLower);
  const canSendWithoutSantri = Boolean(user) && !isWaliUser;
  const availableTargetAsrama = Array.from(
    new Set([
      ...devices.map(d => d.nama_asrama).filter((a): a is string => Boolean(a && a.trim())),
      'Asrama A', 'Asrama B', 'Asrama C', 'Asrama D', 'Asrama E', 'Asrama F',
    ])
  ).sort();

  const isPengasuhUser = Boolean(user?.is_pengasuh || user?.isPengasuh);
  const isJamTerlarangRestricted = shouldRestrictRoleForJamTerlarang(user?.role, isPengasuhUser, jamTerlarangConfig);
  const isBlockedByJamTerlarang = Boolean(isJamTerlarangRestricted && jamTerlarangStatus?.blocked);

  const handleSelectSantri = (s: Santri) => {
    setSelectedSantri(s);
    setSearchQ(s.nama);
    setSantriList([]);
    setShowDropdown(false);
  };

  const handleLoadTemplateText = () => {
    if (!selectedFormat) return;
    if (selectedBahasaList.length > 1) {
      const nextMap: Partial<Record<BahasaBell, string>> = {};
      for (const lang of selectedBahasaList) {
        const fmt = pickFormatForBahasa(lang);
        if (fmt && fmt.template.trim() !== '{teks}') {
          nextMap[lang] = renderPanggilanTemplate({
            template: fmt.template,
            bahasa: fmt.bahasa,
            jenisSuara: fmt.jenis_suara,
            nama: '{nama}',
            kamar: '{kamar}',
            asrama: '{asrama}',
            tujuan,
            pemanggil,
            teks: '',
          });
        } else {
          nextMap[lang] = getBellRoutineDefaultText(lang, 'masuk');
        }
      }
      setSegmentTexts(nextMap);
      setTeksPanggilan(
        buildCombinedTtsText(
          selectedBahasaList.map((lang) => ({ bahasa: lang, teks: nextMap[lang] || '' }))
        )
      );
      return;
    }
    const teksTemplate = renderPanggilanTemplate({
      template: selectedFormat.template,
      bahasa: selectedFormat.bahasa,
      jenisSuara: selectedFormat.jenis_suara,
      nama: '{nama}',
      kamar: '{kamar}',
      asrama: '{asrama}',
      tujuan,
      pemanggil,
      teks: '',
    });
    setTeksPanggilan(teksTemplate);
  };

  const getActiveSegments = (): TtsSegment[] => {
    if (selectedBahasaList.length <= 1) {
      const txt = teksPanggilan.trim();
      const lang = selectedBahasaList[0] || sanitizeBahasa(selectedFormat?.bahasa);
      return txt ? [{ bahasa: lang, teks: txt }] : [];
    }
    return selectedBahasaList
      .map((lang) => ({
        bahasa: lang,
        teks: String(segmentTexts[lang] || '').trim(),
      }))
      .filter((s) => s.teks.length > 0);
  };

  const handleBahasaListChange = (next: BahasaBell[]) => {
    const prevLen = selectedBahasaList.length;
    setSelectedBahasaList(next);
    if (next.length > 1 && prevLen === 1) {
      setPengulangan(1);
      // Salin teks saat ini ke slot bahasa pertamanya bila user sedang mengetik teks bebas
      if (!selectedSantri) {
        const firstLang = selectedBahasaList[0] || sanitizeBahasa(selectedFormat?.bahasa);
        setSegmentTexts((prev) => ({
          ...prev,
          [firstLang]: prev[firstLang] ?? teksPanggilan,
        }));
      }
    } else if (next.length === 1 && prevLen > 1) {
      const onlyLang = next[0];
      const existing = segmentTexts[onlyLang];
      if (existing !== undefined) {
        setTeksPanggilan(existing);
      }
    }
  };

  const handleSend = async () => {
    const activeSegments = getActiveSegments();
    const combinedText = buildCombinedTtsText(activeSegments, teksPanggilan.trim());
    if (!selectedSantri && !canSendWithoutSantri) { setErrorMsg('Pilih santri terlebih dahulu'); return; }
    if (!combinedText) { setErrorMsg('Teks panggilan tidak boleh kosong'); return; }
    if (cooldownSisa > 0) return; // blokir jika masih cooldown

    // Cek jam terlarang / jam tenang panggilan (client-side)
    if (isBlockedByJamTerlarang && jamTerlarangStatus) {
      setErrorMsg(jamTerlarangStatus.pesan);
      return;
    }

    // Cek filter ucapan tidak pantas (client-side, server tetap memvalidasi ulang)
    const liveCheck = checkTextFilter(
      [combinedText, tujuan, pemanggil, ...activeSegments.map((s) => s.teks)],
      filterConfig
    );
    if (liveCheck.blocked) {
      setErrorMsg(liveCheck.pesan);
      return;
    }

    // Validasi geofence untuk wali/alumni
    if (isWaliUser && pesantrenLoc?.wajib) {
      if (lokasiStatus === 'loading') {
        setErrorMsg('Menunggu deteksi lokasi GPS, coba beberapa saat lagi...');
        return;
      }
      if (lokasiStatus === 'denied' || lokasiStatus === 'unsupported') {
        setErrorMsg('Aktifkan izin GPS di browser untuk mengirim panggilan.');
        return;
      }
      if (lokasiStatus === 'outside' || lokasiStatus === 'idle') {
        const jarakKm = jarakMeters ? (jarakMeters / 1000).toFixed(1) : '?';
        const radiusKm = pesantrenLoc ? (pesantrenLoc.radius / 1000).toFixed(1) : '?';
        setErrorMsg(`Anda berada di luar radius pesantren (${jarakKm} km dari titik pusat, maks ${radiusKm} km).`);
        return;
      }
    }

    setSending(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const r = await fetch('/api/panggilan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          santri_id: selectedSantri?.murid_id || null,
          target_asrama: !selectedSantri ? (isPengurusAsramaUser ? (user?.asrama || null) : (targetAsrama || null)) : null,
          format_id: selectedFormat?.id || null,
          tujuan,
          pemanggil,
          teks_panggilan: combinedText,
          segmen_tts: activeSegments.length > 1 ? activeSegments : undefined,
          pengulangan,
          bahasa: activeSegments[0]?.bahasa || selectedFormat?.bahasa || 'id',
          jenis_suara: getEffectiveJenisSuara(selectedFormat?.jenis_suara, selectedFormat?.nama),
          volume,
          rate,
          lat: userCoords?.lat ?? null,
          lng: userCoords?.lng ?? null,
        }),
      });
      const d = await r.json();
      if (r.status === 429 && d.cooldown) {
        // Kena cooldown dari server
        setCooldownSisa(d.sisa_detik || jedaMenit * 60);
        setErrorMsg('');
      } else if (r.status === 403 && d.jam_terlarang) {
        setErrorMsg(d.error || 'Pengiriman panggilan dinonaktifkan sementara selama waktu sholat atau kegiatan aktif.');
        setJamTerlarangStatus(prev => ({
          blocked: true,
          slot: d.jam_terlarang_slot || prev?.slot || null,
          waktuWib: d.waktu_wib || prev?.waktuWib || '',
          hariWib: prev?.hariWib || '',
          pesan: d.error || prev?.pesan || '',
        }));
      } else if (r.status === 400 && d.need_gps) {
        setErrorMsg('Data GPS tidak ditemukan. Aktifkan lokasi dan coba lagi.');
      } else if (r.status === 403 && d.di_luar_radius) {
        const jarakKm = d.jarak_meter ? (d.jarak_meter / 1000).toFixed(1) : '?';
        const radiusKm = d.radius_meter ? (d.radius_meter / 1000).toFixed(1) : '?';
        setErrorMsg(`Ditolak: Anda di luar radius pesantren (${jarakKm} km dari titik pusat, maks ${radiusKm} km).`);
      } else if (d.success) {
        setSuccessMsg(d.message || 'Panggilan berhasil dikirim!');
        // Mulai cooldown lokal setelah berhasil kirim
        if (jedaMenit > 0) setCooldownSisa(jedaMenit * 60);
        // Reset form
        setSelectedSantri(null);
        setSearchQ('');
        setTujuan('');
        setPemanggil('');
        setTeksPanggilan('');
        setTargetAsrama('');
        fetchHistory();
        setTimeout(() => setSuccessMsg(''), 5000);
      } else {
        setErrorMsg(d.error || 'Gagal mengirim panggilan');
      }
    } catch (e) {
      setErrorMsg('Koneksi bermasalah, coba lagi');
    }
    setSending(false);
  };


  const handlePreviewTTS = async () => {
    if (typeof window === 'undefined') return;

    const jenis = getEffectiveJenisSuara(selectedFormat?.jenis_suara, selectedFormat?.nama);
    if (selectedBahasaList.length > 1) {
      const activeSegments = getActiveSegments();
      if (activeSegments.length === 0) return;
      const previewFilter = checkTextFilter(activeSegments.map((s) => s.teks), filterConfig);
      if (previewFilter.blocked) {
        setErrorMsg(previewFilter.pesan);
        return;
      }
      setIsPlayingPreview(true);
      try {
        await playBellTtsSequencePreviewWeb({
          segments: activeSegments,
          jenisSuara: jenis,
          nadaBel: 'chime_default',
          modeSuara: 'bell_and_tts',
          volume,
          rate,
        });
      } catch (err: any) {
        if (err?.isFiltered) setErrorMsg(err.message || 'Teks mengandung kata yang tidak pantas.');
      } finally {
        setIsPlayingPreview(false);
      }
      return;
    }

    // Gunakan teks panggilan aktif jika ada, atau fallback ke template format terpilih
    let textToPlay = teksPanggilan.trim();
    if (!textToPlay && selectedFormat) {
      const sample = getSamplePreviewValues(selectedFormat.bahasa);
      const namaPanggilan = selectedSantri ? (selectedSantri.nama_panggilan || selectedSantri.nama) : sample.nama;
      textToPlay = renderPanggilanTemplate({
        template: selectedFormat.template,
        bahasa: selectedFormat.bahasa,
        jenisSuara: selectedFormat.jenis_suara,
        nama: namaPanggilan,
        kamar: selectedSantri?.nama_kamar || sample.kamar,
        asrama: selectedSantri?.nama_asrama || sample.asrama,
        tujuan: tujuan.trim() || sample.tujuan,
        pemanggil: pemanggil.trim() || sample.pemanggil,
        teks: sample.teks,
      });
    }
    if (!textToPlay) return;

    const lang  = selectedBahasaList[0] || selectedFormat?.bahasa || 'id';
    const isArabicScript = /[\u0600-\u06FF]/.test(textToPlay);
    const targetLang = isArabicScript ? 'ar' : (lang === 'ar' || lang === 'en' || lang === 'jv') ? lang : 'id';

    const previewFilter = checkTextFilter(textToPlay, filterConfig);
    if (previewFilter.blocked) {
      setErrorMsg(previewFilter.pesan);
      return;
    }

    setIsPlayingPreview(true);

    try {
      const voiceParam = jenis === 'wanita' ? 'wanita' : 'pria';
      const ttsUrl = `/api/tts?text=${encodeURIComponent(textToPlay)}&lang=${encodeURIComponent(targetLang)}&voice=${encodeURIComponent(voiceParam)}&_t=${Date.now()}`;
      const res = await fetch(ttsUrl, { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 400) {
          const errJson = await res.json().catch(() => null);
          if (errJson?.filtered) {
            setErrorMsg(errJson.error || 'Teks mengandung kata yang tidak pantas.');
            setIsPlayingPreview(false);
            return;
          }
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const isNativeVoice = res.headers.get('X-TTS-Voice-Native') === '1';
      const arrayBuffer = await res.arrayBuffer();

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) throw new Error('No AudioContext');
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') await ctx.resume();

      const audioBuffer = await ctx.decodeAudioData(arrayBuffer).catch((decodeErr) => {
        ctx.close().catch(() => {});
        throw decodeErr;
      });
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = isNativeVoice ? 0.95 : 0.9;

      source.onended = () => {
        ctx.close().catch(() => {});
        setIsPlayingPreview(false);
      };
      connectTtsVoiceNode(ctx, source, ctx.destination, 1.0, voiceParam, isNativeVoice);
      source.start(0);
    } catch (err) {
      console.warn('[handlePreviewTTS] Proxy gagal, fallback ke WebSpeech:', err);
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
        const utter = new SpeechSynthesisUtterance(textToPlay);
        utter.rate = 0.88;
        utter.lang = targetLang === 'ar' ? 'ar-SA' : targetLang === 'en' ? 'en-US' : targetLang === 'jv' ? 'jv-ID' : 'id-ID';
        utter.pitch = (jenis === 'wanita') ? 1.15 : 0.85;

        const voices = window.speechSynthesis.getVoices();
        const maleKw = ['andika', 'male', 'man', 'laki', 'idm', 'wavenet-b', 'wavenet-d', 'standard-b', 'standard-d'];
        const femaleKw = ['female', 'woman', 'perempuan', 'wanita', 'wavenet-a', 'wavenet-c', 'wavenet-e', 'wavenet-f', 'standard-a', 'standard-c', 'standard-e', 'standard-f', 'zira', 'yuna', 'kyoko'];
        const candidates = voices.filter(v => v.lang.toLowerCase().startsWith(targetLang));
        if (candidates.length > 0) {
          if (jenis === 'wanita') {
            const femaleVoice = candidates.find(v => femaleKw.some(kw => v.name.toLowerCase().includes(kw)));
            if (femaleVoice) utter.voice = femaleVoice;
          } else {
            const maleVoice = candidates.find(v => maleKw.some(kw => v.name.toLowerCase().includes(kw)));
            if (maleVoice) utter.voice = maleVoice;
          }
        }

        utter.onend = () => setIsPlayingPreview(false);
        utter.onerror = () => setIsPlayingPreview(false);
        window.speechSynthesis.speak(utter);
      } else {
        setIsPlayingPreview(false);
      }
    }
  };

  const statusBadge = (status: string) => {
    if (status === 'dibacakan') return <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"><Volume2 size={10}/> Dibacakan</span>;
    if (status === 'selesai') return <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300"><CheckCircle2 size={10}/> Selesai</span>;
    return <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 animate-pulse"><Clock size={10}/> Menunggu</span>;
  };

  const filteredHistory = history.filter(h =>
    !historyFilter || h.santri_nama?.toLowerCase().includes(historyFilter.toLowerCase()) ||
    h.nama_asrama?.toLowerCase().includes(historyFilter.toLowerCase())
  );

  const isExcludedRole = ['wali_murid', 'alumni', 'wali_alumni', 'pengurus_asrama', 'pengurus'].some(r => roleLower.includes(r));
  const canManageTOA = !isExcludedRole && (
    ['admin', 'staff', 'pengasuh'].some(r => roleLower.includes(r)) ||
    Boolean(user?.is_pengasuh || user?.isPengasuh)
  );

  return (
    <div className="max-w-2xl mx-auto space-y-5">

      {/* Header */}
      <div className="bg-gradient-to-br from-red-600 via-orange-600 to-amber-500 rounded-2xl p-5 text-white shadow-xl shadow-orange-500/20 relative overflow-hidden">
        <div className="absolute -top-6 -right-6 w-32 h-32 bg-white/10 rounded-full pointer-events-none" />
        <div className="absolute -bottom-8 -left-4 w-24 h-24 bg-white/10 rounded-full pointer-events-none" />
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-1">
            <div className="bg-white/20 p-2.5 rounded-xl">
              <Megaphone size={22} />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight">Panggilan Santri</h1>
              <p className="text-orange-100 text-xs">Pengumuman via TOA / Mixer Asrama</p>
            </div>
          </div>
          {/* Action Links — hanya untuk Admin, Staff, Pengasuh */}
          {canManageTOA && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a
                href="/dashboard/panggilan/rutin"
                className="col-span-2 flex items-center justify-center gap-2 bg-white/20 hover:bg-white/30 active:bg-white/40 text-white font-bold px-3 py-2.5 rounded-xl transition-colors text-center"
              >
                <BellRing size={17} />
                <span className="text-xs leading-tight">Jadwal Bell Otomatis</span>
              </a>
              <a
                href="/dashboard/panggilan/toa"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center gap-1.5 bg-white/20 hover:bg-white/30 active:bg-white/40 text-white font-bold px-2 py-3 rounded-xl transition-colors text-center"
              >
                <ExternalLink size={18} />
                <span className="text-[11px] leading-tight">Buka Halaman TOA</span>
              </a>
              <a
                href="/dashboard/panggilan/format"
                className="flex flex-col items-center justify-center gap-1.5 bg-white/20 hover:bg-white/30 active:bg-white/40 text-white font-bold px-2 py-3 rounded-xl transition-colors text-center"
              >
                <BookOpen size={18} />
                <span className="text-[11px] leading-tight">Kelola Format Panggilan</span>
              </a>
            </div>
          )}
        </div>
      </div>

      {/* TOA Device Monitoring Status Bar — deduplicated per asrama */}
      {(() => {
        // Kelompokkan per asrama: ambil status terbaik per asrama
        const asramaMap = new Map<string, Device>();
        devices.forEach(dev => {
          const key = dev.nama_asrama || '__umum__';
          const existing = asramaMap.get(key);
          // Priority: online > idle > offline
          const priority = (s: string) => s === 'online' ? 3 : s === 'idle' ? 2 : 1;
          if (!existing || priority(dev.status) > priority(existing.status)) {
            asramaMap.set(key, dev);
          }
        });
        const uniqueDevices = Array.from(asramaMap.values())
          .sort((a, b) => {
            const p = (s: string) => s === 'online' ? 3 : s === 'idle' ? 2 : 1;
            return p(b.status) - p(a.status);
          });
        if (uniqueDevices.length === 0) return null;
        const onlineCount = uniqueDevices.filter(d => d.status === 'online').length;
        return (
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-4 border border-gray-100 dark:border-gray-700 shadow-sm">
            <div className="flex items-center justify-between mb-3 relative">
              <div className="flex flex-col sm:flex-row sm:items-center items-start sm:gap-2 gap-1 flex-1">
                <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Radio size={13} className="text-orange-500" />
                  Perangkat TOA Asrama
                </h3>
                {/* Di HP: di bawah teks dan rata tengah */}
                <div className="w-full sm:w-auto flex justify-center sm:justify-start mt-0.5 sm:mt-0">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${onlineCount > 0 ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300' : 'bg-gray-100 dark:bg-gray-700 text-gray-500'}`}>
                    {onlineCount} Online
                  </span>
                </div>
              </div>
              <button onClick={fetchDevices} className="absolute right-0 top-0 sm:static text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
                <RefreshCw size={12} />
              </button>
            </div>
            <div className={`gap-2 ${uniqueDevices.length === 1 ? 'flex justify-center' : 'grid grid-cols-2'}`}>
              {uniqueDevices.map((dev, idx) => (
                <div
                  key={dev.device_id}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border ${
                    uniqueDevices.length === 1 
                      ? 'w-full max-w-sm' 
                      : (uniqueDevices.length % 2 === 1 && idx === uniqueDevices.length - 1)
                      ? 'col-span-2 max-w-sm mx-auto w-full'
                      : ''
                  } ${
                    dev.status === 'online'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800'
                      : dev.status === 'idle'
                      ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800'
                      : 'bg-gray-50 text-gray-500 border-gray-200 dark:bg-gray-700/50 dark:text-gray-400 dark:border-gray-600'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${
                      dev.status === 'online'
                        ? 'bg-emerald-500 animate-pulse'
                        : dev.status === 'idle'
                        ? 'bg-amber-500'
                        : 'bg-gray-400'
                    }`}
                  />
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate leading-tight">{dev.nama_asrama || 'Semua Asrama'}</span>
                    <span className="text-[10px] opacity-60 leading-tight">({dev.status})</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Button Panduan Setup Hardware — hanya untuk Admin, Staff, Pengasuh */}
      {canManageTOA && (
        <a
          href="/dashboard/panggilan/setup"
          className="flex items-center justify-center gap-2.5 w-full py-3.5 px-4 text-sm font-extrabold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 rounded-2xl hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-all shadow-sm active:scale-95"
        >
          <Wrench size={18} />
          Panduan Setup Hardware
        </a>
      )}

      {/* Success/Error/Cooldown */}
      {successMsg && (
        <div className="flex items-center gap-3 px-4 py-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-2xl text-green-700 dark:text-green-300 animate-[slideDown_0.3s_ease]">
          <CheckCircle2 size={18} className="shrink-0" />
          <span className="text-sm font-semibold">{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-3 px-4 py-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl text-red-700 dark:text-red-300">
          <AlertCircle size={18} className="shrink-0" />
          <span className="text-sm font-semibold">{errorMsg}</span>
          <button onClick={() => setErrorMsg('')} className="ml-auto"><X size={16}/></button>
        </div>
      )}
      {cooldownSisa > 0 && (
        <div className="flex items-center gap-3 px-4 py-3.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-2xl text-amber-800 dark:text-amber-300">
          <Clock size={18} className="shrink-0 text-amber-500 animate-pulse" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold leading-tight">Sedang dalam jeda pengiriman</p>
            <p className="text-xs mt-0.5 opacity-75">
              Panggilan berikutnya dapat dikirim dalam{' '}
              <span className="font-bold tabular-nums">
                {cooldownSisa >= 60
                  ? `${Math.floor(cooldownSisa / 60)} mnt ${cooldownSisa % 60} dtk`
                  : `${cooldownSisa} dtk`}
              </span>
            </p>
          </div>
          {/* Animated progress bar */}
          <div className="w-12 h-12 relative shrink-0">
            <svg viewBox="0 0 36 36" className="w-12 h-12 -rotate-90">
              <circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="3"/>
              <circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" strokeOpacity="0.8" strokeWidth="3"
                strokeDasharray={`${100 - (cooldownSisa / (jedaMenit * 60)) * 100} 100`}
                strokeLinecap="round" className="text-amber-500"/>
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[9px] font-black tabular-nums">
              {cooldownSisa >= 60 ? `${Math.floor(cooldownSisa / 60)}m` : `${cooldownSisa}s`}
            </span>
          </div>
        </div>
      )}

      {/* ── GPS / Geofence Banner ── hanya tampil untuk wali & alumni saat fitur aktif */}
      {pesantrenLoc?.wajib && (() => {
        const role = (user?.role || '').toLowerCase();
        const isWali = role === 'wali_murid' || role === 'wali_alumni' || role === 'alumni';
        if (!isWali) return null;
        return (
          <div>
            {lokasiStatus === 'loading' && (
              <div className="flex items-center gap-3 px-4 py-3 bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-700 rounded-2xl text-sky-700 dark:text-sky-300">
                <Loader2 size={18} className="shrink-0 animate-spin" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">Mendeteksi Lokasi GPS...</p>
                  <p className="text-xs mt-0.5 opacity-75">Pastikan GPS aktif di perangkat Anda</p>
                </div>
              </div>
            )}
            {lokasiStatus === 'success' && jarakMeters !== null && (
              <div className="flex items-center gap-3 px-4 py-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-700 rounded-2xl text-green-700 dark:text-green-300">
                <MapPin size={18} className="shrink-0 text-green-500" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">✅ Lokasi Terverifikasi</p>
                  <p className="text-xs mt-0.5 opacity-75">
                    Di dalam radius pesantren &mdash; berjarak <span className="font-bold">{jarakMeters < 1000 ? `${Math.round(jarakMeters)} m` : `${(jarakMeters / 1000).toFixed(1)} km`}</span> dari titik pusat
                  </p>
                </div>
                <button
                  onClick={requestLocation}
                  title="Perbarui lokasi"
                  className="shrink-0 p-1.5 rounded-lg bg-green-100 dark:bg-green-800/40 hover:bg-green-200 dark:hover:bg-green-700/50 transition-colors"
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            )}
            {lokasiStatus === 'outside' && jarakMeters !== null && (
              <div className="flex items-center gap-3 px-4 py-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-2xl text-red-700 dark:text-red-300">
                <MapPin size={18} className="shrink-0 text-red-500" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">🔴 Di Luar Radius Pesantren</p>
                  <p className="text-xs mt-0.5 opacity-75">
                    Berjarak <span className="font-bold">{(jarakMeters / 1000).toFixed(1)} km</span> dari titik pusat &mdash; maks <span className="font-bold">{(pesantrenLoc.radius / 1000).toFixed(1)} km</span>. Harap datang ke area pesantren.
                  </p>
                </div>
                <button
                  onClick={requestLocation}
                  title="Perbarui lokasi"
                  className="shrink-0 p-1.5 rounded-lg bg-red-100 dark:bg-red-800/40 hover:bg-red-200 dark:hover:bg-red-700/50 transition-colors"
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            )}
            {(lokasiStatus === 'denied' || lokasiStatus === 'unsupported') && (
              <div className="flex items-center gap-3 px-4 py-3 bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-700 rounded-2xl text-orange-700 dark:text-orange-300">
                <AlertCircle size={18} className="shrink-0 text-orange-500" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">⚠️ GPS Tidak Dapat Diakses</p>
                  <p className="text-xs mt-0.5 opacity-75">{lokasiError || 'Aktifkan izin lokasi di browser Anda lalu tekan Coba Lagi.'}</p>
                </div>
                <button
                  onClick={requestLocation}
                  className="shrink-0 px-3 py-1.5 text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition-colors"
                >
                  Coba Lagi
                </button>
              </div>
            )}
            {lokasiStatus === 'idle' && (
              <div className="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-600 rounded-2xl text-gray-600 dark:text-gray-400">
                <Navigation size={18} className="shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">Verifikasi Lokasi Diperlukan</p>
                  <p className="text-xs mt-0.5 opacity-75">Panggilan hanya bisa dikirim dari area pesantren. Tekan tombol untuk mulai deteksi lokasi.</p>
                </div>
                <button
                  onClick={requestLocation}
                  className="shrink-0 px-3 py-1.5 text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition-colors"
                >
                  Deteksi Lokasi
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Banner Jam Terlarang / Jam Tenang Panggilan ── */}
      {jamTerlarangConfig.aktif && jamTerlarangStatus?.blocked && (
        isBlockedByJamTerlarang ? (
          <div className="flex items-start gap-3 px-4 py-3.5 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-2xl text-red-800 dark:text-red-200 shadow-sm">
            <ShieldAlert size={20} className="shrink-0 text-red-500 mt-0.5 animate-pulse" />
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-black leading-tight">
                  Jam Tenang Aktif — {jamTerlarangStatus.slot?.label || 'Waktu Sholat / Kegiatan'}
                </p>
                {jamTerlarangStatus.slot && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-800/60 text-red-700 dark:text-red-200 tabular-nums">
                    {jamTerlarangStatus.slot.mulai} – {jamTerlarangStatus.slot.selesai} WIB
                  </span>
                )}
              </div>
              <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">
                {jamTerlarangStatus.pesan}
              </p>
              {jamTerlarangStatus.waktuWib && (
                <p className="text-[11px] text-red-500 dark:text-red-400 font-semibold">
                  Waktu sekarang: {jamTerlarangStatus.hariWib}, {jamTerlarangStatus.waktuWib} WIB
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3 px-4 py-3 bg-amber-50/90 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/60 rounded-2xl text-amber-800 dark:text-amber-200">
            <Clock size={18} className="shrink-0 text-amber-500 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold leading-snug">
                Info Jam Tenang: {jamTerlarangStatus.slot?.label || 'Kegiatan Aktif'} ({jamTerlarangStatus.slot?.mulai} – {jamTerlarangStatus.slot?.selesai} WIB)
              </p>
              <p className="text-[11px] mt-0.5 opacity-85">
                Panggilan untuk peran yang dibatasi sedang ditahan otomatis. Akun Admin &amp; Pengasuh tetap dapat mengirim panggilan darurat.
              </p>
            </div>
          </div>
        )
      )}

      {/* Form Card */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700">
          <h2 className="font-bold text-gray-800 dark:text-gray-100 flex items-center gap-2">
            <Mic2 size={18} className="text-orange-500" />
            Buat Panggilan Baru
          </h2>
        </div>

        <div className="p-5 space-y-4">
          {/* Cari Santri */}
          <div>
            <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Pilih Santri{' '}
              {canSendWithoutSantri ? (
                <span className="text-[10px] font-medium normal-case text-gray-400">(Opsional — kosongkan untuk teks bebas)</span>
              ) : (
                <span className="text-red-500">*</span>
              )}
            </label>
            <div className="relative" ref={dropdownRef}>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={searchQ}
                  onChange={e => { setSearchQ(e.target.value); setShowDropdown(true); setSelectedSantri(null); }}
                  onFocus={() => setShowDropdown(true)}
                  placeholder="Ketik nama santri..."
                  className="w-full pl-9 pr-4 py-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent transition-all"
                />
                {loading && <Loader2 size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-orange-400 animate-spin" />}
                {selectedSantri && <CheckCircle2 size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-green-500" />}
              </div>

              {/* Dropdown */}
              {showDropdown && santriList.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-xl shadow-xl z-50 overflow-hidden max-h-60 overflow-y-auto">
                  {santriList.map(s => (
                    <button
                      key={s.murid_id}
                      onClick={() => handleSelectSantri(s)}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-orange-50 dark:hover:bg-orange-900/20 text-left transition-colors border-b border-gray-50 dark:border-gray-700 last:border-0"
                    >
                      <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-900/40 flex items-center justify-center flex-shrink-0">
                        <User size={14} className="text-orange-600 dark:text-orange-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 truncate">{s.nama}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
                          <Home size={10} /> {s.nama_kamar || 'Belum ada kamar'} 
                          {s.nama_asrama ? ` · ${s.nama_asrama}` : ''}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Info santri terpilih */}
            {selectedSantri && (
              <div className="mt-2 flex items-center gap-2 px-3 py-2 bg-orange-50 dark:bg-orange-900/20 rounded-xl">
                <User size={14} className="text-orange-500 shrink-0" />
                <span className="text-xs text-orange-700 dark:text-orange-300 font-medium">
                  {selectedSantri.nama}
                  {selectedSantri.nama_kamar ? ` · ${selectedSantri.nama_kamar}` : ''}
                  {selectedSantri.nama_asrama ? ` · ${selectedSantri.nama_asrama}` : ''}
                </span>
                <button onClick={() => { setSelectedSantri(null); setSearchQ(''); setTeksPanggilan(''); }} className="ml-auto">
                  <X size={14} className="text-orange-400 hover:text-orange-600" />
                </button>
              </div>
            )}
          </div>

          {/* Pilih Format */}
          <div>
            <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Format Panggilan
            </label>
            <div className="relative">
              <button
                onClick={() => setShowFormatDropdown(!showFormatDropdown)}
                className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm text-gray-800 dark:text-gray-200 hover:border-orange-400 transition-all"
              >
                <span className="flex items-center gap-2">
                  <BookOpen size={14} className="text-gray-400" />
                  {selectedFormat?.nama || 'Pilih format...'}
                </span>
                <ChevronDown size={16} className={`text-gray-400 transition-transform ${showFormatDropdown ? 'rotate-180' : ''}`} />
              </button>
              {showFormatDropdown && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-xl shadow-xl z-50 max-h-72 overflow-y-auto">
                  {formatList.map(f => {
                    const bahasaFlag: Record<string, string> = { id: '🇮🇩', ar: '🇸🇦', jv: '☕', en: '🇬🇧' };
                    const suaraIcon: Record<string, string> = { pria: '👳', wanita: '🧕', auto: '🔊' };
                    return (
                      <button
                        key={f.id}
                        onClick={() => {
                          setSelectedFormat(f);
                          if (selectedBahasaList.length <= 1) {
                            setSelectedBahasaList([sanitizeBahasa(f.bahasa)]);
                          }
                          setShowFormatDropdown(false);
                        }}
                        className={`w-full flex items-start gap-3 px-4 py-3 hover:bg-orange-50 dark:hover:bg-orange-900/20 text-left transition-colors border-b border-gray-50 dark:border-gray-700 last:border-0 ${selectedFormat?.id === f.id ? 'bg-orange-50 dark:bg-orange-900/20' : ''}`}
                      >
                        <div className="flex flex-col items-center gap-0.5 shrink-0 mt-0.5">
                          <span className="text-base">{bahasaFlag[f.bahasa] || '🌐'}</span>
                          <span className="text-[10px]">{suaraIcon[f.jenis_suara] || '🔊'}</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-sm font-semibold text-gray-800 dark:text-gray-100 block">{f.nama}</span>
                          <span className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-1">{f.template.substring(0, 65)}...</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Tujuan */}
          <div>
            <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Tujuan Panggilan
            </label>
            <input
              type="text"
              value={tujuan}
              onChange={e => setTujuan(e.target.value)}
              placeholder="Contoh: kantor pengurus, ruang piket, gerbang..."
              className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent transition-all"
            />
          </div>

          {/* Pemanggil / Yang Menunggu */}
          <div>
            <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Pemanggil / Yang Menunggu{' '}
              <span className="text-[10px] font-medium normal-case text-gray-400">(Opsional)</span>
            </label>
            <input
              type="text"
              value={pemanggil}
              onChange={e => setPemanggil(e.target.value)}
              placeholder={
                isWaliUser
                  ? 'Contoh: orang tua, ayah, ibu, wali santri...'
                  : 'Contoh: orang tua, wali santri, Ust. Ahmad, pengurus...'
              }
              className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent transition-all"
            />
          </div>

          {/* Kombinasi Bahasa Pembacaan TTS */}
          <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-900/40 border border-gray-200/80 dark:border-gray-700">
            <MultiBahasaPicker
              label="KOMBINASI BAHASA PEMBACAAN (OPSIONAL — URUTAN SESUAI KLIK)"
              value={selectedBahasaList}
              onChange={handleBahasaListChange}
              compact
            />
          </div>

          {/* Teks Panggilan */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
              <label className="text-xs font-bold text-gray-600 dark:text-gray-400 uppercase tracking-wide">
                Teks Panggilan <span className="text-red-500">*</span>
              </label>
              <div className="flex items-center gap-1.5">
                {!selectedSantri && canSendWithoutSantri && selectedFormat && selectedFormat.template.trim() !== '{teks}' && (
                  <button
                    type="button"
                    onClick={handleLoadTemplateText}
                    className="flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-all active:scale-95"
                    title="Muat teks default dari format terpilih untuk diedit langsung"
                  >
                    <BookOpen size={12} />
                    Isi Template
                  </button>
                )}
                {(teksPanggilan || selectedFormat || selectedBahasaList.length > 1) && (
                  <button
                    type="button"
                    onClick={handlePreviewTTS}
                    disabled={isPlayingPreview}
                    className={`flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg transition-all shadow-sm active:scale-95 ${
                      isPlayingPreview
                        ? 'bg-orange-500 text-white animate-pulse'
                        : 'bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50'
                    }`}
                    title="Dengarkan preview suara sesuai urutan bahasa terpilih"
                  >
                    <Volume2 size={13} className={isPlayingPreview ? 'animate-bounce' : ''} />
                    {isPlayingPreview ? 'Memutar Suara...' : selectedBahasaList.length > 1 ? `Preview (${selectedBahasaList.length} Bahasa)` : 'Preview Suara'}
                  </button>
                )}
              </div>
            </div>
            {selectedBahasaList.length > 1 ? (
              <div className="space-y-2.5">
                {selectedBahasaList.map((lang, idx) => (
                  <div key={lang} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400">
                        {idx + 1}. {getBellBahasaLabel(lang)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const fmt = pickFormatForBahasa(lang);
                          const fill = fmt && selectedSantri
                            ? renderPanggilanTemplate({
                                template: fmt.template,
                                bahasa: fmt.bahasa,
                                jenisSuara: fmt.jenis_suara,
                                nama: selectedSantri.nama_panggilan || selectedSantri.nama,
                                kamar: selectedSantri.nama_kamar || 'kamar Anda',
                                asrama: selectedSantri.nama_asrama || 'asrama',
                                tujuan,
                                pemanggil,
                                teks: '',
                              })
                            : getBellRoutineDefaultText(lang, 'masuk');
                          setSegmentTexts((prev) => ({ ...prev, [lang]: fill }));
                        }}
                        className="text-[10px] font-bold text-gray-500 hover:text-orange-600 transition-colors"
                      >
                        Isi default {getBellBahasaLabel(lang)}
                      </button>
                    </div>
                    <textarea
                      dir="auto"
                      rows={3}
                      value={segmentTexts[lang] || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSegmentTexts((prev) => {
                          const next = { ...prev, [lang]: val };
                          setTeksPanggilan(
                            buildCombinedTtsText(
                              selectedBahasaList.map((l) => ({ bahasa: l, teks: next[l] || '' }))
                            )
                          );
                          return next;
                        });
                      }}
                      placeholder={`Ketik teks bahasa ${getBellBahasaLabel(lang)} untuk urutan #${idx + 1}...`}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent transition-all resize-none leading-relaxed"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <textarea
                value={teksPanggilan}
                onChange={e => setTeksPanggilan(e.target.value)}
                rows={4}
                placeholder={
                  canSendWithoutSantri
                    ? 'Ketik teks panggilan langsung di sini, atau pilih santri di atas untuk isi otomatis dari format...'
                    : 'Teks akan otomatis diisi berdasarkan format yang dipilih...'
                }
                dir={(selectedBahasaList[0] || selectedFormat?.bahasa) === 'ar' ? 'rtl' : 'ltr'}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent transition-all resize-none leading-relaxed"
              />
            )}
            <p className="text-[10px] text-gray-400 mt-1">
              {selectedBahasaList.length > 1
                ? 'Lonceng hanya berbunyi 1× di awal, lalu tiap bahasa dibacakan berurutan sesuai nomor urut di atas.'
                : canSendWithoutSantri
                ? 'Anda dapat langsung mengetik teks bebas atau mengedit teks dari format sebelum mengirim ke TOA.'
                : 'Anda dapat mengedit teks secara langsung sebelum mengirim.'}
            </p>
            {(() => {
              const allTexts = selectedBahasaList.length > 1
                ? selectedBahasaList.map((l) => segmentTexts[l] || '')
                : [teksPanggilan];
              const liveWarn = checkTextFilter([...allTexts, tujuan, pemanggil], filterConfig);
              if (!liveWarn.blocked) return null;
              return (
                <div className="mt-2 flex items-start gap-2 px-3 py-2 rounded-xl bg-red-50 dark:bg-red-900/25 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-semibold">
                  <ShieldAlert size={15} className="shrink-0 mt-0.5" />
                  <span>{liveWarn.pesan}</span>
                </div>
              );
            })()}
          </div>

          {/* Pengulangan */}
          <div>
            <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Diulang Berapa Kali
            </label>
            <div className="flex gap-2">
              {[1, 2, 3].map(n => (
                <button
                  key={n}
                  onClick={() => setPengulangan(n)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all ${pengulangan === n ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/30' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-orange-50 dark:hover:bg-orange-900/20'}`}
                >
                  {n}×
                </button>
              ))}
            </div>
          </div>

          {/* Volume & Kecepatan */}
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
                Volume: <span className="text-orange-500">{Math.round(volume * 100)}%</span>
              </label>
              <input type="range" min={0} max={1} step={0.05} value={volume}
                onChange={e => setVolume(parseFloat(e.target.value))}
                className="w-full accent-orange-500" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
                Kecepatan: <span className="text-orange-500">{rate}×</span>
              </label>
              <input type="range" min={0.6} max={1.3} step={0.05} value={rate}
                onChange={e => setRate(parseFloat(e.target.value))}
                className="w-full accent-orange-500" />
            </div>
          </div>
          {!selectedSantri && canSendWithoutSantri && teksPanggilan.trim().length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-orange-50/80 dark:bg-orange-900/20 border border-orange-200/80 dark:border-orange-800/60">
              <div className="flex items-center gap-2 text-xs text-orange-700 dark:text-orange-300 font-semibold">
                <Megaphone size={14} className="shrink-0 text-orange-500" />
                <span>Mode pengumuman bebas (tanpa pilih santri)</span>
              </div>
              {isPengurusAsramaUser && user?.asrama ? (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300 self-start sm:self-auto">
                  Target: {user.asrama}
                </span>
              ) : (
                <select
                  value={targetAsrama}
                  onChange={e => setTargetAsrama(e.target.value)}
                  aria-label="Target Asrama TOA"
                  className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-orange-200 dark:border-orange-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  <option value="">Target: Semua Asrama</option>
                  {availableTargetAsrama.map(a => (
                    <option key={a} value={a}>Target: {a}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          <button
            onClick={handleSend}
            disabled={
              sending ||
              (!selectedSantri && !canSendWithoutSantri) ||
              getActiveSegments().length === 0 ||
              cooldownSisa > 0 ||
              isBlockedByJamTerlarang ||
              checkTextFilter(
                [...(selectedBahasaList.length > 1 ? selectedBahasaList.map((l) => segmentTexts[l] || '') : [teksPanggilan]), tujuan, pemanggil],
                filterConfig
              ).blocked ||
              (pesantrenLoc?.wajib && isWaliUser &&
                lokasiStatus !== 'success')
            }
            className={`w-full flex items-center justify-center gap-2.5 py-4 font-black text-sm rounded-2xl transition-all shadow-lg active:scale-95 ${
              isBlockedByJamTerlarang
                ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 cursor-not-allowed shadow-none border border-red-200 dark:border-red-700'
                : cooldownSisa > 0
                  ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 cursor-not-allowed shadow-none border border-amber-200 dark:border-amber-700'
                  : lokasiStatus === 'outside' || lokasiStatus === 'denied' || (pesantrenLoc?.wajib && lokasiStatus === 'idle' && ['wali_murid','wali_alumni','alumni'].includes((user?.role||'').toLowerCase()))
                    ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 cursor-not-allowed shadow-none border border-red-200 dark:border-red-700'
                    : 'bg-gradient-to-r from-red-500 via-orange-500 to-amber-500 hover:from-red-600 hover:via-orange-600 hover:to-amber-600 disabled:from-gray-300 disabled:via-gray-300 disabled:to-gray-400 dark:disabled:from-gray-700 dark:disabled:via-gray-700 dark:disabled:to-gray-600 disabled:text-gray-500 dark:disabled:text-gray-400 disabled:cursor-not-allowed text-white shadow-orange-500/30 disabled:shadow-none'
            }`}
          >
            {sending ? (
              <><Loader2 size={18} className="animate-spin" /> Mengirim...</>
            ) : isBlockedByJamTerlarang ? (
              <><Clock size={18} className="animate-pulse" /> Jam Tenang{jamTerlarangStatus?.slot?.selesai ? ` — Buka ${jamTerlarangStatus.slot.selesai} WIB` : ''}</>
            ) : cooldownSisa > 0 ? (
              <><Clock size={18} className="animate-pulse" /> Tunggu {cooldownSisa >= 60 ? `${Math.floor(cooldownSisa/60)}m ${cooldownSisa%60}s` : `${cooldownSisa}s`}</>
            ) : lokasiStatus === 'loading' ? (
              <><Loader2 size={18} className="animate-spin" /> Mendeteksi Lokasi...</>
            ) : lokasiStatus === 'outside' ? (
              <><MapPin size={18} /> Di Luar Radius Pesantren</>
            ) : (lokasiStatus === 'denied' || lokasiStatus === 'unsupported') ? (
              <><AlertCircle size={18} /> GPS Tidak Aktif</>
            ) : (
              <><Send size={18} /> Kirim Panggilan ke TOA</>
            )}
          </button>
        </div>
      </div>

      {/* History */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
          <h2 className="font-bold text-gray-800 dark:text-gray-100 flex items-center gap-2">
            <History size={17} className="text-gray-400" />
            Riwayat Panggilan Hari Ini
          </h2>
          <div className="flex items-center gap-2">
            <button onClick={fetchHistory} className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors">
              <RefreshCw size={14} className="text-gray-400" />
            </button>
            <span className="text-xs font-bold text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">{history.length}</span>
          </div>
        </div>

        {history.length > 5 && (
          <div className="px-4 py-2 border-b border-gray-100 dark:border-gray-700">
            <div className="relative">
              <Filter size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={historyFilter}
                onChange={e => setHistoryFilter(e.target.value)}
                placeholder="Filter nama / asrama..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-orange-400"
              />
            </div>
          </div>
        )}

        <div className="divide-y divide-gray-50 dark:divide-gray-700">
          {filteredHistory.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <Megaphone size={32} className="mx-auto text-gray-200 dark:text-gray-600 mb-2" />
              <p className="text-sm text-gray-400 dark:text-gray-500">Belum ada panggilan hari ini</p>
            </div>
          ) : (
            filteredHistory.map(p => (
              <div key={p.id} className="px-5 py-3.5 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <span className="text-sm font-bold text-gray-800 dark:text-gray-100 truncate">{p.santri_nama}</span>
                      {(p.peran_pemanggil === 'sistem_bell' || p.tipe_panggilan === 'bell_rutin' || p.tipe_panggilan === 'bell_auto') && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">
                          <BellRing size={10} /> Bell
                        </span>
                      )}
                      {(() => {
                        const segs = parseTtsSegments(p.segmen_tts);
                        if (segs.length <= 1) return null;
                        return (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                            {segs.map((s) => s.bahasa.toUpperCase()).join(' → ')}
                          </span>
                        );
                      })()}
                      {statusBadge(p.status)}
                    </div>
                    {(p.nama_kamar || p.nama_asrama) && (
                      <p className="text-[11px] text-gray-400 flex items-center gap-1 mb-1">
                        <Home size={10} /> {[p.nama_kamar, p.nama_asrama].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 italic">
                      {p.mode_suara === 'bell_only' || !p.teks_panggilan ? '(Bel saja tanpa teks pengumuman)' : `"${p.teks_panggilan}"`}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-[10px] text-gray-400 flex items-center gap-1 tabular-nums">
                      <Clock size={10}/>{formatLocalTimeHHMM(p.created_at_iso, p.jam_panggilan)}
                    </span>
                    <span className="text-[10px] text-gray-400 truncate max-w-[80px]">{p.nama_pemanggil}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
