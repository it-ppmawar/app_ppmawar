'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { Clock, BookOpen, Activity, FileText, CheckCircle, XCircle, AlertTriangle, Users, User, Camera, CalendarDays, ClipboardCheck, QrCode, CreditCard, Archive, PenTool, Trash2, Pencil, X, Check, ChevronDown, ChevronUp, Shield, GraduationCap, Bell, BellRing } from 'lucide-react';
import Link from 'next/link';
import {
  checkPushNotificationStatus,
  enablePushNotificationWithPrompt,
  syncPushSubscriptionToServer,
} from '@/lib/push/syncPushSubscription';
import { useHijriClock } from '@/lib/useHijriClock';

export default function DashboardPage() {
  const [greeting, setGreeting] = useState('');
  const [username, setUsername] = useState('Memuat...');
  const [role, setRole] = useState('guru');
  const [isPengasuh, setIsPengasuh] = useState(false);
  const [isPengurusAsrama, setIsPengurusAsrama] = useState(false);
  const [asramaName, setAsramaName] = useState<string | null>(null);
  const [profilePic, setProfilePic] = useState<string | null>(null);
  const [showFullPic, setShowFullPic] = useState(false);
  
  const [schedules, setSchedules] = useState<any[]>([]);
  const [allSchedules, setAllSchedules] = useState<any[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(true);
  const [isModeLibur, setIsModeLibur] = useState(false);
  const [loadingLibur, setLoadingLibur] = useState(true);
  const [expandedSchedules, setExpandedSchedules] = useState<{ [key: string]: boolean }>({});

  const toggleExpandSchedule = (tipe: string) => {
    setExpandedSchedules(prev => ({
      ...prev,
      [tipe]: !prev[tipe]
    }));
  };
  
  const [dateStr, setDateStr] = useState('');
  const [hijriDateStr, setHijriDateStr] = useState('');
  const { hijri: liveHijri } = useHijriClock(60000);
  const [autoHideMasehiSuffix, setAutoHideMasehiSuffix] = useState(false);
  const [autoHideHijriSuffix, setAutoHideHijriSuffix] = useState(false);
  const [manualHideDateSuffix, setManualHideDateSuffix] = useState<boolean | null>(null);
  const [dateFontScale, setDateFontScale] = useState(1);
  const dateContainerRef = useRef<HTMLDivElement>(null);
  const measureFullDateRef = useRef<HTMLDivElement>(null);
  const measureCoreDateRef = useRef<HTMLDivElement>(null);
  const measureFullLeftRef = useRef<HTMLSpanElement>(null);
  const measureFullDividerRef = useRef<HTMLSpanElement>(null);
  const measureFullRightRef = useRef<HTMLSpanElement>(null);
  const measureCoreLeftRef = useRef<HTMLSpanElement>(null);
  const measureCoreDividerRef = useRef<HTMLSpanElement>(null);
  const measureCoreRightRef = useRef<HTMLSpanElement>(null);

  const [petugasPushReady, setPetugasPushReady] = useState(false);
  const [petugasPushLoading, setPetugasPushLoading] = useState(false);
  const [petugasPushMsg, setPetugasPushMsg] = useState('');

  const [showEditNama, setShowEditNama] = useState(false);
  const [editNamaValue, setEditNamaValue] = useState('');
  const [savingNama, setSavingNama] = useState(false);
  const [dashboardStats, setDashboardStats] = useState<any>(null);
  const isTamu = (role || '').toLowerCase() === 'tamu';

  useEffect(() => {
    // Menentukan ucapan berdasarkan waktu
    const hour = new Date().getHours();
    if (hour < 11) setGreeting('Selamat Pagi');
    else if (hour < 15) setGreeting('Selamat Siang');
    else if (hour < 18) setGreeting('Selamat Sore');
    else setGreeting('Selamat Malam');

    const fetchUser = async () => {
      try {
        const res = await fetch('/api/auth/me');
        const data = await res.json();
        if (data.success && data.user) {
          const realName = data.user.real_name || data.user.username;
          setUsername(realName);
          setEditNamaValue(realName);
          setRole(data.user.role);
          setIsPengasuh(!!(data.user.is_pengasuh || data.user.isPengasuh || data.user.role === 'pengasuh'));
          setIsPengurusAsrama(!!(data.user.is_pengurus_asrama || data.user.isPengurusAsrama || data.user.role === 'pengurus_asrama'));
          setAsramaName(data.user.asrama || null);
        } else {
          setUsername('Tamu');
          setRole('');
        }
      } catch (e) {
        console.error('Failed to fetch user', e);
      }
    };

    // Load Profile Pic from local storage
    const storedPic = localStorage.getItem('user_avatar');
    if (storedPic) {
      setProfilePic(storedPic);
    }
    
    const fetchSchedules = async () => {
      try {
        const res = await fetch(`/api/absen/jadwal?t=${Date.now()}`, { cache: 'no-store' });
        const json = await res.json();
        if (res.ok && json.success) {
          setSchedules(json.data);
          if (typeof json.mode_libur === 'boolean') {
            setIsModeLibur(json.mode_libur);
          }
        }
      } catch (err) {
        console.error('Failed to fetch schedules', err);
      } finally {
        setLoadingSchedules(false);
      }
    };

    const fetchModeLibur = async () => {
      try {
        const res = await fetch(`/api/settings?public=1&t=${Date.now()}`, { cache: 'no-store' });
        const json = await res.json();
        if (res.ok && json.success && json.data) {
          setIsModeLibur(json.data.mode_libur === '1' || json.data.mode_libur === 'true');
        }
      } catch (err) {
        console.error('Failed to fetch mode libur', err);
      } finally {
        setLoadingLibur(false);
      }
    };

    const fetchAllSchedules = async () => {
      try {
        const res = await fetch('/api/jadwal');
        const json = await res.json();
        if (res.ok && json.success) {
          setAllSchedules(json.data);
        }
      } catch (err) {
        console.error('Failed to fetch all schedules', err);
      }
    };

    const fetchDashboardStats = async () => {
      try {
        const res = await fetch(`/api/dashboard/stats?t=${Date.now()}`, { cache: 'no-store' });
        const json = await res.json();
        if (json.success) {
          setDashboardStats(json);
          if (typeof json.mode_libur === 'boolean') {
            setIsModeLibur(json.mode_libur);
          }
        }
      } catch (err) {
        console.error('Failed to fetch dashboard stats', err);
      }
    };

    fetchUser();
    fetchModeLibur();
    fetchSchedules();
    fetchAllSchedules();
    fetchDashboardStats();

    // Populate dates on mount to avoid hydration mismatch
    const today = new Date();
    const localDate = today.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace('Minggu', 'Ahad');
    setDateStr(localDate);
  }, []);

  // Sinkronkan tampilan tanggal Hijriyah otomatis dengan waktu Maghrib & anchor pesantren
  useEffect(() => {
    if (liveHijri) {
      setHijriDateStr(`${liveHijri.hariArab}، ${liveHijri.formattedArab}`);
    }
  }, [liveHijri]);

  const evaluateDatePillFit = useCallback(() => {
    const container = dateContainerRef.current;
    const fullEl = measureFullDateRef.current;
    const coreEl = measureCoreDateRef.current;
    const fullLeftEl = measureFullLeftRef.current;
    const fullDivEl = measureFullDividerRef.current;
    const fullRightEl = measureFullRightRef.current;
    const coreLeftEl = measureCoreLeftRef.current;
    const coreDivEl = measureCoreDividerRef.current;
    const coreRightEl = measureCoreRightRef.current;
    if (
      !container || !fullEl || !coreEl ||
      !fullLeftEl || !fullDivEl || !fullRightEl ||
      !coreLeftEl || !coreDivEl || !coreRightEl
    ) return;

    const containerStyle = window.getComputedStyle(container);
    const padLeft = parseFloat(containerStyle.paddingLeft || '0') || 0;
    const padRight = parseFloat(containerStyle.paddingRight || '0') || 0;
    const available = container.clientWidth - padLeft - padRight - 4;
    if (available <= 0) return;

    // Pembatas `|` selalu tepat di tengah (grid 1fr | auto | 1fr),
    // namun penyembunyian akhiran "M" & "هـ" dievaluasi secara independen per sisi
    // agar sisi yang masih menyisakan ruang tetap mempertahankan karakternya.
    const getSideMetrics = (
      gridEl: HTMLElement,
      leftEl: HTMLElement,
      divEl: HTMLElement,
      rightEl: HTMLElement
    ) => {
      const style = window.getComputedStyle(gridEl);
      const padX = (parseFloat(style.paddingLeft || '0') || 0) + (parseFloat(style.paddingRight || '0') || 0);
      const colGap = parseFloat(style.columnGap || style.gap || '0') || 0;
      const borderX = (parseFloat(style.borderLeftWidth || '0') || 0) + (parseFloat(style.borderRightWidth || '0') || 0);
      const divW = divEl.getBoundingClientRect().width;
      const chrome = padX + colGap * 2 + divW + borderX;
      return {
        chrome,
        leftWidth: leftEl.getBoundingClientRect().width,
        rightWidth: rightEl.getBoundingClientRect().width,
      };
    };

    const fullMetrics = getSideMetrics(fullEl, fullLeftEl, fullDivEl, fullRightEl);
    const coreMetrics = getSideMetrics(coreEl, coreLeftEl, coreDivEl, coreRightEl);

    const halfAvailable = Math.max(0, (available - 2 - fullMetrics.chrome) / 2);
    const minLeftWidth = fullMetrics.leftWidth > halfAvailable ? coreMetrics.leftWidth : fullMetrics.leftWidth;
    const minRightWidth = fullMetrics.rightWidth > halfAvailable ? coreMetrics.rightWidth : fullMetrics.rightWidth;
    const requiredMaxSide = Math.max(minLeftWidth, minRightWidth);

    const halfCoreAvailable = Math.max(0, (available - 2 - coreMetrics.chrome) / 2);
    const nextScale =
      requiredMaxSide > halfCoreAvailable && requiredMaxSide > 0
        ? Math.max(0.68, Math.min(1, halfCoreAvailable / requiredMaxSide))
        : 1;

    setDateFontScale(nextScale);
    setAutoHideMasehiSuffix(fullMetrics.leftWidth * nextScale > halfAvailable);
    setAutoHideHijriSuffix(fullMetrics.rightWidth * nextScale > halfAvailable);
  }, []);

  useEffect(() => {
    evaluateDatePillFit();
    const container = dateContainerRef.current;
    if (!container) return;

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => evaluateDatePillFit()) : null;
    ro?.observe(container);
    window.addEventListener('resize', evaluateDatePillFit);
    window.visualViewport?.addEventListener('resize', evaluateDatePillFit);
    (document as any).fonts?.ready?.then(() => evaluateDatePillFit()).catch(() => {});

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', evaluateDatePillFit);
      window.visualViewport?.removeEventListener('resize', evaluateDatePillFit);
    };
  }, [dateStr, hijriDateStr, evaluateDatePillFit]);

  useEffect(() => {
    if (!(role || '').toLowerCase().includes('petugas_panggilan')) return;
    checkPushNotificationStatus().then(async (st) => {
      if (st.permission === 'granted') {
        const res = await syncPushSubscriptionToServer();
        const latest = await checkPushNotificationStatus();
        setPetugasPushReady(latest.subscribed || res.ok);
      } else {
        setPetugasPushReady(false);
      }
    }).catch(() => {});
  }, [role]);

  const handleEnablePetugasAlarm = async () => {
    setPetugasPushLoading(true);
    setPetugasPushMsg('');
    const res = await enablePushNotificationWithPrompt();
    const st = await checkPushNotificationStatus();
    const active = res.ok || (st.permission === 'granted' && st.subscribed);
    setPetugasPushReady(active);
    setPetugasPushLoading(false);
    setPetugasPushMsg(
      active
        ? 'Alarm notifikasi aktif! Panggilan masuk tetap diterima meski HP terkunci atau layar mati.'
        : res.reason || 'Izin notifikasi belum aktif.'
    );
  };

  const isAllSuffixAutoHidden = autoHideMasehiSuffix && autoHideHijriSuffix;
  const shouldHideMasehiSuffix = autoHideMasehiSuffix || manualHideDateSuffix === true;
  const shouldHideHijriSuffix = autoHideHijriSuffix || manualHideDateSuffix === true;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header Greeting */}
      <div className="text-center py-8 bg-gradient-to-br from-[#064e3b] to-[#022c22] rounded-3xl shadow-lg border border-green-800/50 overflow-hidden relative transition-colors duration-300">
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-green-400 via-emerald-500 to-green-600"></div>
        <h2
          className="text-[clamp(1.85rem,8.8vw,4.8rem)] font-diwani text-green-300 mb-1 mt-1 drop-shadow-sm transition-all duration-300 px-2 w-full leading-relaxed tracking-[0.03em] whitespace-nowrap"
          dir="rtl"
        >
          « السَّلاَمُ عَلَيْكُمْ وَرَحْمَةُ اللهِ »
        </h2>
        <h1
          className="font-bold text-white transition-all duration-300 font-cinzel uppercase mt-1.5 sm:mt-2 text-center"
          style={{
            fontSize: 'clamp(0.95rem, 3.8vw, 1.75rem)',
            letterSpacing: '0.06em',
            textShadow: '0 2px 8px rgba(0,0,0,0.4)'
          }}
        >
          {greeting} <span className="text-green-400 inline-block">!</span>
        </h1>

        {/* Foto Profil & Nama User */}
        <div className="flex flex-col items-center mt-6 relative z-10 transition-all duration-300">
          <button
            onClick={() => profilePic ? setShowFullPic(true) : alert('Silakan pergi ke menu Profil (ikon orang di bawah) untuk mengatur foto Anda.')}
            className="relative group w-20 h-20 rounded-full border-4 border-[#064e3b] shadow-md overflow-hidden bg-green-800 flex items-center justify-center transition-transform hover:scale-105"
            aria-label="Lihat Foto Profil"
          >
            {profilePic ? (
              <img src={profilePic} alt="Profile" className="w-full h-full object-cover" />
            ) : (
              <User size={40} className="text-green-300" />
            )}
            {/* Overlay Hover */}
            <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Camera size={20} className="text-white mb-1" />
              <span className="text-[8px] text-white font-bold">LIHAT</span>
            </div>
          </button>

          <p className="text-green-300 font-extrabold mt-3 text-xl drop-shadow-sm flex items-center gap-2" dir="auto" style={{ fontFamily: '"Amiri", "Cairo", "Noto Naskh Arabic", system-ui, sans-serif', wordBreak: 'break-word' }}>
            <span>{username}</span>
            <button
              onClick={() => { setEditNamaValue(username); setShowEditNama(true); }}
              className="p-1 rounded-full bg-green-800/50 hover:bg-green-700/70 text-green-300 transition-colors"
              title="Edit Nama"
            >
              <Pencil size={13} />
            </button>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-1.5 mt-2">
            <span className="bg-[#022c22]/80 text-green-300 text-[10px] px-3 py-1 rounded-full font-bold border border-green-800/50 uppercase tracking-wide">
              {role}
            </span>
            {isPengasuh && role !== 'pengasuh' && (
              <span className="bg-emerald-900/80 text-emerald-300 text-[10px] px-3 py-1 rounded-full font-bold border border-emerald-700/50 uppercase tracking-wide">
                + PENGASUH {asramaName ? `(${asramaName})` : ''}
              </span>
            )}
            {isPengurusAsrama && role !== 'pengurus_asrama' && (
              <span className="bg-teal-900/80 text-teal-300 text-[10px] px-3 py-1 rounded-full font-bold border border-teal-700/50 uppercase tracking-wide">
                + PENGURUS {asramaName ? `(${asramaName})` : ''}
              </span>
            )}
          </div>
        {/* Tanggal — 1 Baris Presisi: Kiri Masehi (Rata Kiri), Tengah Pembatas Tetap di Tengah (1fr | auto | 1fr), Kanan Hijriyah (Rata Kanan) */}
        <div ref={dateContainerRef} className="mt-5 flex justify-center w-full px-2 sm:px-4 relative">
          {/* Elemen pengukur simetris: lebar penuh (dengan "M" & "هـ") dan lebar inti (tanpa "M" & "هـ") */}
          {[
            {
              key: 'full',
              containerRef: measureFullDateRef,
              leftRef: measureFullLeftRef,
              divRef: measureFullDividerRef,
              rightRef: measureFullRightRef,
              masehiText: dateStr ? `${dateStr.toUpperCase()} M` : 'MEMUAT...',
              hijriText: hijriDateStr ? `${hijriDateStr} هـ` : '',
            },
            {
              key: 'core',
              containerRef: measureCoreDateRef,
              leftRef: measureCoreLeftRef,
              divRef: measureCoreDividerRef,
              rightRef: measureCoreRightRef,
              masehiText: dateStr ? dateStr.toUpperCase() : 'MEMUAT...',
              hijriText: hijriDateStr || '',
            },
          ].map((m) => (
            <div
              key={m.key}
              ref={m.containerRef}
              aria-hidden="true"
              className="inline-grid grid-cols-[1fr_auto_1fr] items-center px-3.5 sm:px-6 py-2 sm:py-2.5 gap-1.5 sm:gap-2.5 w-max whitespace-nowrap invisible pointer-events-none select-none absolute top-0 left-0 border border-transparent"
            >
              <span className="flex items-center justify-start">
                <span
                  ref={m.leftRef}
                  className="font-medium whitespace-nowrap"
                  style={{ fontFamily: '"Cormorant Garamond", serif', fontSize: 'clamp(8.8px, 2.65vw, 11px)', letterSpacing: '0.04em' }}
                >
                  {m.masehiText}
                </span>
              </span>
              <span
                ref={m.divRef}
                className="flex items-center justify-center font-light"
                style={{ fontSize: 'clamp(11px, 2.8vw, 14px)' }}
              >
                |
              </span>
              <span className="flex items-center justify-end">
                <span
                  ref={m.rightRef}
                  dir="rtl"
                  className="font-bold leading-none whitespace-nowrap"
                  style={{ fontFamily: '"Amiri", "Cairo", "Noto Naskh Arabic", serif', fontSize: 'clamp(10.5px, 3vw, 12.5px)' }}
                >
                  {m.hijriText}
                </span>
              </span>
            </div>
          ))}

          {/* Pill Tanggal Aktif */}
          <button
            type="button"
            onClick={() => {
              if (!isAllSuffixAutoHidden) {
                setManualHideDateSuffix((prev) => !(prev === true));
              }
            }}
            title={
              isAllSuffixAutoHidden
                ? 'Karakter M & هـ disembunyikan otomatis agar pas dengan ukuran layar'
                : autoHideMasehiSuffix
                  ? 'Karakter M disembunyikan otomatis agar pas; ketuk untuk menyembunyikan atau menampilkan karakter هـ'
                  : autoHideHijriSuffix
                    ? 'Karakter هـ disembunyikan otomatis agar pas; ketuk untuk menyembunyikan atau menampilkan karakter M'
                    : 'Ketuk untuk menyembunyikan atau menampilkan karakter M & هـ'
            }
            className={`block bg-[#0f172a]/90 backdrop-blur-md rounded-full shadow-lg border border-gray-800/90 w-fit max-w-full overflow-hidden transition-all ${!isAllSuffixAutoHidden ? 'cursor-pointer hover:border-emerald-700/60' : 'cursor-default'}`}
          >
            <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-3.5 sm:px-6 py-2 sm:py-2.5 gap-1.5 sm:gap-2.5 w-full">
              {/* Kiri: Tanggal Masehi (Rata Kiri) */}
              <span className="flex items-center justify-start min-w-0">
                <span
                  className="text-slate-300/90 font-medium whitespace-nowrap"
                  style={{
                    fontFamily: '"Cormorant Garamond", serif',
                    fontSize: `calc(clamp(8.8px, 2.65vw, 11px) * ${dateFontScale})`,
                    letterSpacing: '0.04em'
                  }}
                >
                  {dateStr ? (!shouldHideMasehiSuffix ? `${dateStr.toUpperCase()} M` : dateStr.toUpperCase()) : 'MEMUAT...'}
                </span>
              </span>

              {/* Tengah: Pembatas Presisi */}
              <span
                className="flex items-center justify-center text-emerald-500/50 font-light select-none shrink-0"
                style={{ fontSize: `calc(clamp(11px, 2.8vw, 14px) * ${dateFontScale})` }}
              >
                |
              </span>

              {/* Kanan: Tanggal Hijriyah (Rata Kanan) */}
              <span className="flex items-center justify-end min-w-0">
                <span
                  dir="rtl"
                  className="text-emerald-400 font-bold leading-none whitespace-nowrap"
                  style={{
                    fontFamily: '"Amiri", "Cairo", "Noto Naskh Arabic", serif',
                    fontSize: `calc(clamp(10.5px, 3vw, 12.5px) * ${dateFontScale})`
                  }}
                >
                  {hijriDateStr ? (!shouldHideHijriSuffix ? `${hijriDateStr} هـ` : hijriDateStr) : ''}
                </span>
              </span>
            </span>
          </button>
        </div>

      </div>
    </div>

      {(() => {
        const lowerRole = (role || '').toLowerCase();
        return (
          <>
      {/* Menu Cepat — 3 Baris Presisi dengan Jarak Identik (gap-3) */}
      {!lowerRole.includes('petugas') && (
      <section>
        <h3 className="text-sm font-bold text-gray-700 dark:text-gray-200 mb-3 flex items-center gap-2">
          <Activity size={18} className="text-green-600 dark:text-green-400" /> Menu Cepat
        </h3>
        {/* Baris 1 & 2 */}
        <div className={`grid gap-3 ${
          lowerRole === 'tamu'
            ? 'grid-cols-2'
            : (['admin', 'guru', 'pengurus_asrama', 'pengasuh', 'staff'].includes(lowerRole) || isPengasuh || isPengurusAsrama || lowerRole.includes('pengurus'))
            ? 'grid-cols-4'
            : lowerRole !== 'wali_murid'
            ? 'grid-cols-4'
            : 'grid-cols-3'
        }`}>
          {/* Baris 1: Full-width Scan Absen */}
          {(['admin', 'guru', 'pengurus_asrama', 'pengasuh', 'staff'].includes(lowerRole) || isPengasuh || isPengurusAsrama || lowerRole.includes('pengurus')) && (
            <Link 
              href="/dashboard/scan-absen" 
              className="col-span-full flex flex-row items-center justify-center gap-2 p-3 bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded-2xl border border-green-100 dark:border-green-800/50 shadow-sm hover:bg-green-100 dark:hover:bg-green-900/50 transition"
            >
              <QrCode size={24} />
              <span className="text-[10px] font-semibold text-center">Scan Absen</span>
            </Link>
          )}

          {/* Baris 2: Tombol Pintasan Utama */}
          {lowerRole !== 'wali_murid' && lowerRole !== 'tamu' && (
            <Link href="/dashboard/absen" className="flex flex-col items-center justify-center p-3 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-2xl border border-blue-100 dark:border-blue-800/50 shadow-sm hover:bg-blue-100 dark:hover:bg-blue-900/50 transition">
              <ClipboardCheck size={24} className="mb-2" />
              <span className="text-[10px] font-semibold text-center">Input Absen</span>
            </Link>
          )}

          <Link href="/dashboard/ujian" className="flex flex-col items-center justify-center p-3 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 rounded-2xl border border-teal-100 dark:border-teal-800/50 shadow-sm hover:bg-teal-100 dark:hover:bg-teal-900/50 transition">
            <GraduationCap size={24} className="mb-2" />
            <span className="text-[10px] font-semibold text-center">Ujian CBT</span>
          </Link>
          {lowerRole !== 'tamu' && (
            <Link href="/dashboard/murid" className="flex flex-col items-center justify-center p-3 bg-orange-50 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 rounded-2xl border border-orange-100 dark:border-orange-800/50 shadow-sm hover:bg-orange-100 dark:hover:bg-orange-900/50 transition">
              <Users size={24} className="mb-2" />
              <span className="text-[10px] font-semibold text-center">Data Murid</span>
            </Link>
          )}
          <Link href="/dashboard/rekapitulasi" className="flex flex-col items-center justify-center p-3 bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 rounded-2xl border border-purple-100 dark:border-purple-800/50 shadow-sm hover:bg-purple-100 dark:hover:bg-purple-900/50 transition">
            <FileText size={24} className="mb-2" />
            <span className="text-[10px] font-semibold text-center">Rekapitulasi Absen</span>
          </Link>
        </div>

        {/* Baris 3: Kebersihan, Inventaris, Tagihan — Jarak mt-3 (12px) identik presisi dengan gap-3 antara Baris 1 & 2 */}
        {(() => {
          const isPengasuhAny = lowerRole.includes('pengasuh') || isPengasuh;
          const isPengurusAny = lowerRole.includes('pengurus') || isPengurusAsrama;
          const isPetugasKeb = lowerRole.includes('kebersihan') || lowerRole === 'petugas_umum' || lowerRole === 'petugas';
          const isPetugasInv = lowerRole.includes('inventaris') || lowerRole.includes('sarpras') || lowerRole === 'petugas_umum' || lowerRole === 'petugas';

          const isGuruRole = lowerRole === 'guru' && !isPengasuhAny && !isPengurusAny;
          const showKebersihan = !isGuruRole && (['admin', 'staff', 'pengurus_asrama', 'pengasuh'].includes(lowerRole) || isPengasuhAny || isPengurusAny || isPetugasKeb);
          const showInventaris = !isGuruRole && (['admin', 'staff', 'pengurus_asrama', 'pengasuh'].includes(lowerRole) || isPengasuhAny || isPengurusAny || isPetugasInv);
          const showTagihan = ['admin', 'wali_murid', 'pengasuh'].includes(lowerRole) || isPengasuhAny;
          const visibleCount = [showKebersihan, showInventaris, showTagihan].filter(Boolean).length;
          if (visibleCount === 0) return null;
          return (
            <div
              className="grid gap-3 mt-3"
              style={{ gridTemplateColumns: `repeat(${visibleCount}, minmax(0, 1fr))` }}
            >
              {showKebersihan && (
                <Link
                  href="/dashboard/kebersihan"
                  className="flex flex-col items-center justify-center p-3 bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-900/30 dark:to-teal-900/30 text-emerald-700 dark:text-emerald-300 rounded-2xl border border-emerald-200 dark:border-emerald-800/50 shadow-sm hover:from-emerald-100 hover:to-teal-100 dark:hover:from-emerald-900/50 dark:hover:to-teal-900/50 transition-all text-center"
                >
                  <Trash2 size={24} className="mb-2" />
                  <span className="text-[10px] font-semibold text-center">Kebersihan &amp; Sampah</span>
                </Link>
              )}
              {showInventaris && (
                <Link
                  href="/dashboard/inventaris"
                  className="flex flex-col items-center justify-center p-3 bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-900/30 dark:to-purple-900/30 text-indigo-700 dark:text-indigo-300 rounded-2xl border border-indigo-200 dark:border-indigo-800/50 shadow-sm hover:from-indigo-100 hover:to-purple-100 dark:hover:from-indigo-900/50 dark:hover:to-purple-900/50 transition-all text-center"
                >
                  <Archive size={24} className="mb-2" />
                  <span className="text-[10px] font-semibold text-center">Inventaris Asrama</span>
                </Link>
              )}
              {showTagihan && (
                <Link
                  href="/dashboard/billing"
                  className="flex flex-col items-center justify-center p-3 bg-gradient-to-br from-orange-50 to-amber-50 dark:from-orange-900/30 dark:to-amber-900/30 text-orange-700 dark:text-orange-300 rounded-2xl border border-orange-200 dark:border-orange-800/50 shadow-sm hover:from-orange-100 hover:to-amber-100 dark:hover:from-orange-900/50 dark:hover:to-amber-900/50 transition-all text-center"
                >
                  <CreditCard size={24} className="mb-2" />
                  <span className="text-[10px] font-semibold text-center">Info Tagihan &amp; Pembayaran</span>
                </Link>
              )}
            </div>
          );
        })()}
      </section>
      )}

      {/* Daftar Jadwal Hari Ini */}
      {!lowerRole.includes('petugas') && (
      <>
      <section className="space-y-4">
        {['madin', 'quran', 'kegiatan']
          .filter(tipe => lowerRole === 'admin' || lowerRole === 'staff' || allSchedules.some(s => s.tipe === tipe))
          .sort((a, b) => {
            if (isModeLibur) return 0;
            const aActive = schedules.filter(s => s.tipe === a && s.status === 'aktif').length;
            const bActive = schedules.filter(s => s.tipe === b && s.status === 'aktif').length;
            if (aActive > 0 && bActive === 0) return -1;
            if (bActive > 0 && aActive === 0) return 1;
            return 0;
          })
          .map(tipe => {
          const tipeName = tipe === 'kegiatan' ? 'Kegiatan' : tipe === 'quran' ? "Qur'an" : 'Madin';
          const Icon = tipe === 'kegiatan' ? Clock : BookOpen;
          const tipeSchedules = isModeLibur ? [] : schedules.filter(s => s.tipe === tipe);
          const activeSchedules = isModeLibur ? [] : tipeSchedules.filter(s => s.status === 'aktif');
          const isExpanded = !!expandedSchedules[tipe];
          const hasMoreThan5 = activeSchedules.length > 5;
          
          return (
            <div key={tipe} className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors duration-300">
              <div className="bg-gradient-to-r from-emerald-700 to-green-600 dark:from-emerald-800 dark:to-green-700 px-4 py-3 flex justify-between items-center text-white">
                <h3 className="text-sm font-semibold flex items-center gap-2"><Icon size={16} /> Jadwal {tipeName} Hari Ini</h3>
                {isModeLibur ? (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-400/25 border border-amber-200/40 text-amber-50 backdrop-blur-sm shadow-sm">
                    🏖️ Libur
                  </span>
                ) : activeSchedules.length > 0 && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/20 text-white backdrop-blur-sm shadow-sm">
                    {activeSchedules.length} Aktif
                  </span>
                )}
              </div>
              
              {loadingSchedules || loadingLibur ? (
                <div className="p-4 text-center text-sm text-gray-500">Memuat...</div>
              ) : isModeLibur ? (
                <div className="p-4 sm:p-5 text-center">
                  <div className="inline-flex flex-col items-center gap-1 px-4 py-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-amber-900 dark:text-amber-200 max-w-md mx-auto">
                    <p className="text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5">
                      <span>🏖️</span>
                      <span>Mode Libur Pesantren Sedang Aktif</span>
                    </p>
                    <p className="text-[11px] sm:text-xs text-amber-800/90 dark:text-amber-300/80 leading-relaxed">
                      Kegiatan &amp; jadwal {tipeName.toLowerCase()} diliburkan sementara. Tidak ada jadwal aktif hari ini.
                    </p>
                  </div>
                </div>
              ) : activeSchedules.length > 0 ? (
                <>
                  <div
                    className={`divide-y divide-gray-100 dark:divide-gray-700 transition-all duration-300 ${
                      hasMoreThan5 && !isExpanded
                        ? 'max-h-[350px] overflow-y-auto overscroll-contain pr-0.5'
                        : ''
                    }`}
                  >
                    {activeSchedules.map((sched, idx) => (
                      <div key={idx} className="p-4 flex items-center justify-between hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors">
                        <div>
                          <h4 className="font-bold text-gray-800 dark:text-gray-200">{sched.mata_pelajaran || 'Mata Pelajaran'}</h4>
                          <div className="flex items-center gap-3 mt-1 text-xs text-gray-500 dark:text-gray-400">
                            <span className="flex items-center gap-1"><Clock size={12}/> {sched.jam_mulai.substring(0,5)} - {sched.jam_selesai.substring(0,5)}</span>
                            <span className="flex items-center gap-1"><BookOpen size={12}/> {sched.nama_kelas}</span>
                          </div>
                        </div>
                        {role === 'tamu' ? (
                          <span className="px-3 py-1.5 bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500 text-xs font-bold rounded-lg border border-gray-200 dark:border-gray-700 cursor-not-allowed select-none text-center inline-flex items-center justify-center leading-tight min-w-[76px] shrink-0">
                            Hanya Lihat
                          </span>
                        ) : (
                          <Link 
                            href={`/dashboard/absen/input?tipe=${sched.tipe}&kelas_id=${sched.kelas_id}&jadwal_id=${sched.jadwal_id}`} 
                            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors border text-center inline-flex items-center justify-center leading-tight min-w-[76px] shrink-0 ${
                              sched.sudah_absen
                                ? 'bg-green-50 text-green-600 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800 hover:bg-green-100'
                                : 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200 dark:border-blue-800 hover:bg-blue-100'
                            }`}
                          >
                            <span className="text-center block w-full">{sched.sudah_absen ? 'Perbarui' : 'Isi Absen'}</span>
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>

                  {hasMoreThan5 && (
                    <div className="p-2.5 bg-gray-50/90 dark:bg-gray-800/90 border-t border-gray-100 dark:border-gray-700 flex justify-center">
                      <button
                        type="button"
                        onClick={() => toggleExpandSchedule(tipe)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 hover:border-emerald-300 dark:hover:border-emerald-700 shadow-sm transition-all"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp size={14} />
                            <span>Tampilkan Ringkas (Maks. 5) / Perkecil</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown size={14} />
                            <span>Lihat Semua ({activeSchedules.length} Jadwal) / Perlebar</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 text-center text-sm text-gray-500 dark:text-gray-400">
                  {tipeSchedules.length > 0 
                    ? `Ada ${tipeSchedules.length} jadwal hari ini, tapi tidak ada yang sedang aktif saat ini.` 
                    : `Tidak ada jadwal ${tipeName.toLowerCase()} mengajar hari ini.`}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Statistik */}
      <section className="space-y-4">
        {/* Khusus Admin & Staff - Statistik Guru (Diperinci per Kategori) */}
        {(role === 'admin' || role === 'staff') && (
          <div className="space-y-3 max-w-5xl mx-auto w-full">
            <div className="px-1">
              <div className="flex items-start gap-2">
                <Activity size={16} className="text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
                <h3 className="text-sm font-bold text-gray-800 dark:text-gray-200 leading-snug">
                  <span>Statistik Absensi Dewan Guru &amp; Pembina Terbaru</span>{' '}
                  <span className="inline-flex items-center text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-bold whitespace-nowrap align-middle">
                    Kemarin
                  </span>
                </h3>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* 1. Guru Qur'an */}
              {(() => {
                const gStat = dashboardStats?.guru?.quran || { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0 };
                const belumAbsen = Math.max(0, (gStat.total || 0) - ((gStat.hadir || 0) + (gStat.sakit || 0) + (gStat.izin || 0) + (gStat.alpha || 0)));

                return (
                  <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors duration-300 flex flex-col justify-between">
                    <div>
                      <div className="bg-gradient-to-r from-emerald-700 to-emerald-800 dark:from-emerald-900 dark:to-emerald-950 px-4 py-2.5 text-white flex justify-between items-center">
                        <h4 className="text-xs font-bold flex items-center gap-1.5"><BookOpen size={14} /> Guru Qur'an</h4>
                        <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-bold">
                          {gStat.total} Terjadwal
                        </span>
                      </div>
                      {/* Hadir, Sakit, Izin, Alpha berdampingan dalam 1 baris */}
                      <div className="grid grid-cols-4 divide-x dark:divide-gray-700 border-b dark:border-gray-700">
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Hadir</p>
                          <p className="text-base font-bold text-green-600 dark:text-green-400">{gStat.hadir || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Sakit</p>
                          <p className="text-base font-bold text-blue-500 dark:text-blue-400">{gStat.sakit || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Izin</p>
                          <p className="text-base font-bold text-orange-500 dark:text-orange-400">{gStat.izin || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Alpha</p>
                          <p className="text-base font-bold text-red-600 dark:text-red-400">{gStat.alpha || 0}</p>
                        </div>
                      </div>
                    </div>
                    {gStat.total > 0 && (
                      <div className="px-3.5 py-1.5 bg-gray-50/80 dark:bg-gray-900/60 text-[10px] text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-gray-800">
                        <span>Menunggu Jadwal:</span>
                        <span className="font-bold text-gray-700 dark:text-gray-300">{belumAbsen} Guru</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 2. Guru Madin */}
              {(() => {
                const gStat = dashboardStats?.guru?.madin || { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0 };
                const belumAbsen = Math.max(0, (gStat.total || 0) - ((gStat.hadir || 0) + (gStat.sakit || 0) + (gStat.izin || 0) + (gStat.alpha || 0)));

                return (
                  <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors duration-300 flex flex-col justify-between">
                    <div>
                      <div className="bg-gradient-to-r from-indigo-700 to-indigo-800 dark:from-indigo-900 dark:to-indigo-950 px-4 py-2.5 text-white flex justify-between items-center">
                        <h4 className="text-xs font-bold flex items-center gap-1.5"><BookOpen size={14} /> Guru Madin</h4>
                        <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-bold">
                          {gStat.total} Terjadwal
                        </span>
                      </div>
                      {/* Hadir, Sakit, Izin, Alpha berdampingan dalam 1 baris */}
                      <div className="grid grid-cols-4 divide-x dark:divide-gray-700 border-b dark:border-gray-700">
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Hadir</p>
                          <p className="text-base font-bold text-green-600 dark:text-green-400">{gStat.hadir || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Sakit</p>
                          <p className="text-base font-bold text-blue-500 dark:text-blue-400">{gStat.sakit || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Izin</p>
                          <p className="text-base font-bold text-orange-500 dark:text-orange-400">{gStat.izin || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Alpha</p>
                          <p className="text-base font-bold text-red-600 dark:text-red-400">{gStat.alpha || 0}</p>
                        </div>
                      </div>
                    </div>
                    {gStat.total > 0 && (
                      <div className="px-3.5 py-1.5 bg-gray-50/80 dark:bg-gray-900/60 text-[10px] text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-gray-800">
                        <span>Menunggu Jadwal:</span>
                        <span className="font-bold text-gray-700 dark:text-gray-300">{belumAbsen} Guru</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 3. Pembina Asrama */}
              {(() => {
                const gStat = dashboardStats?.guru?.kegiatan || { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0 };
                const belumAbsen = Math.max(0, (gStat.total || 0) - ((gStat.hadir || 0) + (gStat.sakit || 0) + (gStat.izin || 0) + (gStat.alpha || 0)));

                return (
                  <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors duration-300 flex flex-col justify-between">
                    <div>
                      <div className="bg-gradient-to-r from-amber-700 to-amber-800 dark:from-amber-900 dark:to-amber-950 px-4 py-2.5 text-white flex justify-between items-center">
                        <h4 className="text-xs font-bold flex items-center gap-1.5"><Users size={14} /> Pembina Asrama</h4>
                        <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-bold">
                          {gStat.total} Terjadwal
                        </span>
                      </div>
                      {/* Hadir, Sakit, Izin, Alpha berdampingan dalam 1 baris */}
                      <div className="grid grid-cols-4 divide-x dark:divide-gray-700 border-b dark:border-gray-700">
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Hadir</p>
                          <p className="text-base font-bold text-green-600 dark:text-green-400">{gStat.hadir || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Sakit</p>
                          <p className="text-base font-bold text-blue-500 dark:text-blue-400">{gStat.sakit || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Izin</p>
                          <p className="text-base font-bold text-orange-500 dark:text-orange-400">{gStat.izin || 0}</p>
                        </div>
                        <div className="p-2.5 text-center">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-0.5 font-medium">Alpha</p>
                          <p className="text-base font-bold text-red-600 dark:text-red-400">{gStat.alpha || 0}</p>
                        </div>
                      </div>
                    </div>
                    {gStat.total > 0 && (
                      <div className="px-3.5 py-1.5 bg-gray-50/80 dark:bg-gray-900/60 text-[10px] text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-gray-800">
                        <span>Menunggu Jadwal:</span>
                        <span className="font-bold text-gray-700 dark:text-gray-300">{belumAbsen} Pembina</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {(() => {
          const statTypes = ['quran', 'madin', 'kegiatan'].filter(
            (tipe) => role === 'admin' || role === 'staff' || allSchedules.some((s) => s.tipe === tipe)
          );

          if (statTypes.length === 0) return null;

          return (
            <div className="space-y-3 max-w-5xl mx-auto w-full">
              {/* Section heading santri stats */}
              <div className="px-1">
                <div className="flex items-start gap-2">
                  <Activity size={16} className="text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
                  <h3 className="text-sm font-bold text-green-700 dark:text-green-400 leading-snug">
                    <span>Statistik Absensi Santri Terbaru</span>{' '}
                    <span className="inline-flex items-center text-[10px] px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/60 text-green-800 dark:text-green-300 font-bold whitespace-nowrap align-middle">
                      Kemarin
                    </span>
                  </h3>
                </div>
              </div>
              <div
                className={`grid gap-4 ${
                  statTypes.length === 1
                    ? 'grid-cols-1 max-w-md mx-auto w-full'
                    : statTypes.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2 max-w-3xl mx-auto w-full'
                    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 max-w-5xl mx-auto w-full'
                }`}
              >
              {statTypes.map((tipe) => {
                const tipeName = tipe === 'quran' ? "Qur'an" : tipe === 'madin' ? 'Madin' : 'Kegiatan Asrama';
                const stat = dashboardStats?.santri?.[tipe as 'madin' | 'quran' | 'kegiatan'] || {
                  hadir: 0, izin: 0, sakit: 0, alpha: 0, total: 0,
                  hadirPct: 0, izinPct: 0, sakitPct: 0, alphaPct: 0
                };

                return (
                  <div
                    key={tipe}
                    className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 p-4 transition-colors duration-300 w-full"
                  >
                    <h4 className="text-xs font-bold text-green-700 dark:text-green-400 mb-3 border-b dark:border-gray-700 pb-2 flex justify-between items-center gap-2">
                      <span>Statistik Absensi {tipeName} Terbaru</span>
                      {stat.total > 0 && (
                        <span className="text-[10px] bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-300 px-2.5 py-0.5 rounded-full font-bold text-center shrink-0 leading-tight inline-flex flex-col items-center justify-center">
                          {stat.total} Santri
                        </span>
                      )}
                    </h4>
                    <div className="space-y-2">
                      <div className="flex justify-between items-center text-xs dark:text-gray-300">
                        <span className="flex items-center gap-1 text-green-600 dark:text-green-400">
                          <CheckCircle size={14} /> Hadir
                        </span>
                        <span className="font-bold">{stat.hadirPct}% ({stat.hadir})</span>
                      </div>
                      <div className="w-full bg-gray-100 dark:bg-gray-700 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-green-500 dark:bg-green-400 h-1.5 rounded-full transition-all duration-500" style={{ width: `${stat.hadirPct}%` }}></div>
                      </div>

                      <div className="flex justify-between items-center text-xs mt-3 dark:text-gray-300">
                        <span className="flex items-center gap-1 text-blue-500 dark:text-blue-400">
                          <Activity size={14} /> Sakit
                        </span>
                        <span className="font-bold">{stat.sakitPct}% ({stat.sakit})</span>
                      </div>
                      <div className="w-full bg-gray-100 dark:bg-gray-700 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-blue-400 h-1.5 rounded-full transition-all duration-500" style={{ width: `${stat.sakitPct}%` }}></div>
                      </div>

                      <div className="flex justify-between items-center text-xs mt-3 dark:text-gray-300">
                        <span className="flex items-center gap-1 text-orange-500 dark:text-orange-400">
                          <AlertTriangle size={14} /> Izin
                        </span>
                        <span className="font-bold">{stat.izinPct}% ({stat.izin})</span>
                      </div>
                      <div className="w-full bg-gray-100 dark:bg-gray-700 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-orange-400 h-1.5 rounded-full transition-all duration-500" style={{ width: `${stat.izinPct}%` }}></div>
                      </div>

                      <div className="flex justify-between items-center text-xs mt-3 dark:text-gray-300">
                        <span className="flex items-center gap-1 text-red-600 dark:text-red-400">
                          <XCircle size={14} /> Alpha
                        </span>
                        <span className="font-bold">{stat.alphaPct}% ({stat.alpha})</span>
                      </div>
                      <div className="w-full bg-gray-100 dark:bg-gray-700 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-red-500 dark:bg-red-400 h-1.5 rounded-full transition-all duration-500" style={{ width: `${stat.alphaPct}%` }}></div>
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
          );
        })()}
      </section>
      </>
      )}

      {/* Info Tambahan */}
      {!(role || '').toLowerCase().includes('petugas') && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-8 max-w-4xl mx-auto w-full">
        {/* Perizinan Terbaru */}
        <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors duration-300">
          <div className="bg-green-800 dark:bg-green-900 px-4 py-2.5 text-white text-xs font-semibold flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold">🟡 Perizinan Terbaru</span>
            {!isTamu && dashboardStats?.perizinanTerbaru?.length > 0 && (
              <span className="bg-white/20 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                {dashboardStats.perizinanTerbaru.length}
              </span>
            )}
          </div>
          {isTamu ? (
            <div className="p-6 text-center text-xs text-gray-500 dark:text-gray-400 space-y-1">
              <Shield size={22} className="mx-auto text-gray-400 dark:text-gray-500 mb-1 opacity-70" />
              <p className="font-bold text-gray-700 dark:text-gray-300">Data Disembunyikan</p>
              <p className="text-[11px] text-gray-400 dark:text-gray-500">Rincian perizinan santri tidak ditampilkan dalam Mode Tamu</p>
            </div>
          ) : (!dashboardStats?.perizinanTerbaru || dashboardStats.perizinanTerbaru.length === 0) ? (
            <div className="p-5 text-center text-xs text-gray-500 dark:text-gray-400">Tidak ada perizinan terbaru</div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-700 max-h-56 overflow-y-auto">
              {dashboardStats.perizinanTerbaru.map((item: any, idx: number) => {
                const todayStr = dashboardStats?.tanggal || '';
                let yesterdayStr = '';
                if (todayStr) {
                  const d = new Date(todayStr + 'T12:00:00+07:00');
                  d.setDate(d.getDate() - 1);
                  yesterdayStr = d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
                }
                const itemDate = item.tanggal ? item.tanggal.slice(0, 10) : '';
                const isToday = Boolean(todayStr && itemDate === todayStr);
                const isYesterday = Boolean(yesterdayStr && itemDate === yesterdayStr);
                const formattedDate = itemDate ? new Date(itemDate + 'T00:00:00+07:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '';
                const dateLabel = isToday ? 'Hari ini' : isYesterday ? 'Kemarin' : formattedDate;
                return (
                  <li key={idx} className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-gray-50/50 dark:hover:bg-gray-750 transition">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        item.status === 'Sakit'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
                          : 'bg-amber-100 text-amber-700 dark:text-amber-900/50 dark:text-amber-300'
                      }`}>
                        {item.status}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-800 dark:text-gray-100 truncate">{item.nama}</p>
                        <p className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
                          {item.kelas || '-'}{item.keterangan ? ` · ${item.keterangan}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-medium text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-700/60 px-1.5 py-0.5 rounded-md">
                      {dateLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Pelanggaran Terbaru */}
        <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors duration-300">
          <div className="bg-green-800 dark:bg-green-900 px-4 py-2.5 text-white text-xs font-semibold flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold">🔴 Pelanggaran Terbaru</span>
            {!isTamu && dashboardStats?.pelanggaranTerbaru?.length > 0 && (
              <span className="bg-white/20 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                {dashboardStats.pelanggaranTerbaru.length}
              </span>
            )}
          </div>
          {isTamu ? (
            <div className="p-6 text-center text-xs text-gray-500 dark:text-gray-400 space-y-1">
              <Shield size={22} className="mx-auto text-gray-400 dark:text-gray-500 mb-1 opacity-70" />
              <p className="font-bold text-gray-700 dark:text-gray-300">Data Disembunyikan</p>
              <p className="text-[11px] text-gray-400 dark:text-gray-500">Rincian pelanggaran santri tidak ditampilkan dalam Mode Tamu</p>
            </div>
          ) : (!dashboardStats?.pelanggaranTerbaru || dashboardStats.pelanggaranTerbaru.length === 0) ? (
            <div className="p-5 text-center text-xs text-gray-500 dark:text-gray-400">Tidak ada santri alpa / pelanggaran terbaru</div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-700 max-h-56 overflow-y-auto">
              {dashboardStats.pelanggaranTerbaru.map((item: any, idx: number) => {
                const todayStr = dashboardStats?.tanggal || '';
                let yesterdayStr = '';
                if (todayStr) {
                  const d = new Date(todayStr + 'T12:00:00+07:00');
                  d.setDate(d.getDate() - 1);
                  yesterdayStr = d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
                }
                const itemDate = item.tanggal ? item.tanggal.slice(0, 10) : '';
                const isToday = Boolean(todayStr && itemDate === todayStr);
                const isYesterday = Boolean(yesterdayStr && itemDate === yesterdayStr);
                const formattedDate = itemDate ? new Date(itemDate + 'T00:00:00+07:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '';
                const dateLabel = isToday ? 'Hari ini' : isYesterday ? 'Kemarin' : formattedDate;
                const isAlpha = (item.status || '').toLowerCase().includes('alph') || (item.status || '').toLowerCase().includes('alp');
                return (
                  <li key={idx} className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-gray-50/50 dark:hover:bg-gray-750 transition">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        isAlpha 
                          ? 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'
                      }`}>
                        {item.status || 'Alpha'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-800 dark:text-gray-100 truncate">{item.nama}</p>
                        <p className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
                          {item.kelas || '-'}{item.keterangan ? ` · ${item.keterangan}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-medium text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-700/60 px-1.5 py-0.5 rounded-md">
                      {dateLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      )}


      {/* Info Petugas */}
      {(role || '').toLowerCase().includes('petugas') && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-8 mt-4">
          {/* Petugas Panggilan: tampilkan tombol langsung ke TOA */}
          {(role || '').toLowerCase().includes('petugas_panggilan') ? (
            <>
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden flex flex-col items-center justify-center p-8 text-center min-h-[260px] md:col-span-2 space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center shrink-0">
                  <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 11 19-9-9 19-2-8-8-2z"/></svg>
                </div>
                <div>
                  <h4 className="font-extrabold text-base text-gray-800 dark:text-gray-100 mb-1">Sistem TOA Pemanggilan Santri</h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400 max-w-md leading-relaxed">Anda adalah petugas pemanggilan. Buka halaman TOA untuk menerima dan membunyikan panggilan santri secara langsung.</p>
                </div>
                <a
                  href={asramaName ? `/dashboard/panggilan/toa?asrama=${encodeURIComponent(asramaName)}` : '/dashboard/panggilan/toa'}
                  className="flex items-center gap-2.5 px-7 py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white text-sm font-extrabold rounded-2xl transition-all shadow-lg shadow-orange-500/25 active:scale-95"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                  Buka Halaman TOA
                </a>
                {petugasPushReady ? (
                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-700/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    <BellRing size={14} />
                    <span>Alarm Notifikasi Layar Mati Aktif</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleEnablePetugasAlarm}
                    disabled={petugasPushLoading}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-all active:scale-95 disabled:opacity-60"
                  >
                    <Bell size={14} />
                    <span>{petugasPushLoading ? 'Mengaktifkan...' : 'Aktifkan Alarm Panggilan (Saat HP Tertidur)'}</span>
                  </button>
                )}
                {petugasPushMsg && (
                  <p className={`text-[11px] max-w-md ${petugasPushReady ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {petugasPushMsg}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden flex flex-col items-center justify-center p-6 text-center h-48">
                <PenTool size={48} className="text-amber-500 mb-3" />
                <h4 className="font-bold text-gray-800 dark:text-gray-200">Tugas &amp; Monitoring Petugas</h4>
                <p className="text-xs text-gray-500 mt-2">Buka menu Kebersihan atau Inventaris untuk melihat detail tugas dan laporan yang perlu ditindaklanjuti.</p>
              </div>
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden flex flex-col items-center justify-center p-6 text-center h-48">
                <Archive size={48} className="text-indigo-500 mb-3" />
                <h4 className="font-bold text-gray-800 dark:text-gray-200">Aktivitas Harian</h4>
                <p className="text-xs text-gray-500 mt-2">Anda bertanggung jawab atas kebersihan dan kelengkapan inventaris di seluruh fasilitas asrama.</p>
              </div>
            </>
          )}
        </div>
      )}

      {/* Fullscreen Photo Modal */}
      {showFullPic && profilePic && (
        <div 
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 animate-[fadeIn_0.3s_ease-out]"
          onClick={() => setShowFullPic(false)}
        >
          <div className="relative w-full max-w-md animate-[slideUp_0.3s_ease-out]">
            <button 
              onClick={() => setShowFullPic(false)}
              className="absolute -top-12 right-0 bg-white/20 hover:bg-white/40 text-white rounded-full p-2 transition-colors"
            >
              <XCircle size={28} />
            </button>
            <img 
              src={profilePic} 
              alt="Profile Fullscreen" 
              className="w-full h-auto max-h-[80vh] object-contain rounded-2xl shadow-2xl" 
            />
          </div>
        </div>
      )}

      {/* Modal Edit Nama */}
      {showEditNama && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
          onClick={() => setShowEditNama(false)}
        >
          <div
            className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 p-6 w-full max-w-sm"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-extrabold text-gray-900 dark:text-white text-sm">Edit Nama Tampilan</h3>
              <button onClick={() => setShowEditNama(false)} className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
              Masukkan nama Anda (mendukung huruf Arab, Latin, dll):
            </p>
            <input
              type="text"
              dir="auto"
              value={editNamaValue}
              onChange={e => setEditNamaValue(e.target.value)}
              placeholder="Nama Anda..."
              className="w-full border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 mb-4"
              style={{ fontFamily: '"Amiri", "Cairo", "Noto Naskh Arabic", system-ui, sans-serif' }}
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={() => setShowEditNama(false)}
                className="flex-1 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                Batal
              </button>
              <button
                disabled={savingNama || editNamaValue.trim().length < 2}
                onClick={async () => {
                  setSavingNama(true);
                  try {
                    const res = await fetch('/api/user/update-nama', {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ nama: editNamaValue.trim() }),
                    });
                    const json = await res.json();
                    if (json.success) {
                      setUsername(json.nama);
                      setShowEditNama(false);
                    } else {
                      alert('Gagal menyimpan: ' + (json.error || 'Error'));
                    }
                  } catch {
                    alert('Koneksi gagal');
                  } finally {
                    setSavingNama(false);
                  }
                }}
                className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                <Check size={14} />
                {savingNama ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}
          </>
        );
      })()}

    </div>
  );
}


