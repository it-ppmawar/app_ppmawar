'use client';

import { useEffect, useState, useRef, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Loader2, CheckCircle2, AlertCircle, ArrowLeft, LogIn, Send, Sparkles, QrCode, Brain, ScanFace, X, User, MapPin, Camera, Image as ImageIcon, FlipHorizontal, SwitchCamera, BookOpen, HeartPulse, Check, AlertTriangle, FileText, RefreshCw, HelpCircle, Navigation, ShieldCheck, Copy, Search, Key, Link as LinkIcon, Sun, Moon, MessageCircle, Phone } from 'lucide-react';
import Link from 'next/link';
import { formatHariTanggalPesantren } from '@/lib/formatHariPesantren';
import { Html5Qrcode } from 'html5-qrcode';

// Avatar & Photo helper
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
  for (let i = 0; i < nama.length; i++) {
    hash = nama.charCodeAt(i) + ((hash << 5) - hash);
  }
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

function QuickAbsenContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get('token') || searchParams.get('t');
  const actionParam = searchParams.get('action');

  const [loading, setLoading] = useState(true);
  const [logoLoaded, setLogoLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);
  const [kehadiran, setKehadiran] = useState<{ [muridId: number]: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);

  // Kirim WA Wali Murid Modal States
  const [showWaliModal, setShowWaliModal] = useState(false);
  const [waliFilterStatus, setWaliFilterStatus] = useState<'all' | 'unusual' | 'sakit' | 'izin' | 'alpha' | 'hadir'>('unusual');
  const [waliSearch, setWaliSearch] = useState('');
  const [sentWaliIds, setSentWaliIds] = useState<{ [id: number]: boolean }>({});

  const defaultWaliTemplate = `Assalamu'alaikum Warohmatullah, Bapak/Ibu Wali dari Ananda *{nama_santri}*.\n\nKami dari pengurus PPMA menginformasikan perkembangan kehadiran ananda hari ini:\n\n* Kegiatan: {kegiatan}\n* Tempat/Kelas: {kelas}\n* Status Absensi: *{status}*\n\nUntuk informasi kehadiran lebih lengkap, dapat dilihat melalui tautan berikut:\n{link_laporan}\n\nDemikian informasi yang dapat kami sampaikan. Atas perhatiannya kami ucapkan terima kasih.\n\nWassalamu'alaikum Warohmatullah.`;

  const [waliTemplate, setWaliTemplate] = useState<string>(defaultWaliTemplate);

  // Sinkronkan templat pesan wali dari database setting / local storage
  useEffect(() => {
    if (data?.wa_template_wali) {
      setWaliTemplate(data.wa_template_wali);
      if (typeof window !== 'undefined') {
        localStorage.setItem('wa_template_wali', data.wa_template_wali);
      }
    } else if (typeof window !== 'undefined') {
      const localTpl = localStorage.getItem('wa_template_wali');
      if (localTpl) setWaliTemplate(localTpl);
    }
  }, [data?.wa_template_wali]);

  useEffect(() => {
    fetch('/api/settings/templates?public=1')
      .then(res => res.json())
      .then(res => {
        if (res.success && res.templates?.wa_template_wali) {
          setWaliTemplate(res.templates.wa_template_wali);
          if (typeof window !== 'undefined') {
            localStorage.setItem('wa_template_wali', res.templates.wa_template_wali);
          }
        }
      })
      .catch(() => {});
  }, []);

  // State & Handler Scanner QR Langsung di Halaman Pintasan
  const [showQuickScanModal, setShowQuickScanModal] = useState(false);
  const [isQuickScanning, setIsQuickScanning] = useState(false);
  const [quickFacingMode, setQuickFacingMode] = useState<'environment' | 'user'>('environment');
  const [quickScanFeedback, setQuickScanFeedback] = useState<{ type: 'success' | 'warning'; message: string; name?: string } | null>(null);
  const [quickRecentScans, setQuickRecentScans] = useState<Array<{ id: number; nama: string; time: string }>>([]);
  const quickQrCodeRef = useRef<Html5Qrcode | null>(null);
  const quickScanBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastScannedCodeRef = useRef<string>('');
  const lastScannedTimeRef = useRef<number>(0);

  // Audio Beep helper untuk feedback suara
  const playScanBeep = (isSuccess: boolean) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      if (isSuccess) {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        osc.start();
        osc.stop(ctx.currentTime + 0.15);
      } else {
        osc.frequency.setValueAtTime(320, ctx.currentTime);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      }
    } catch (e) {}
  };

  // Autoscroll ke tengah tombol "Mulai Scan" tepat saat modal scan dibuka
  useEffect(() => {
    if (showQuickScanModal && !isQuickScanning) {
      const timer = setTimeout(() => {
        quickScanBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [showQuickScanModal, isQuickScanning]);

  const stopQuickScanner = async () => {
    if (quickQrCodeRef.current) {
      try {
        if (quickQrCodeRef.current.isScanning) {
          await quickQrCodeRef.current.stop();
        }
        quickQrCodeRef.current.clear();
      } catch (e) {}
      quickQrCodeRef.current = null;
    }
    setIsQuickScanning(false);
  };

  const startQuickScanner = async (facing: 'environment' | 'user' = quickFacingMode) => {
    try {
      setIsQuickScanning(true);
      setQuickScanFeedback(null);
      setTimeout(async () => {
        try {
          const scanner = new Html5Qrcode('quick-qr-reader');
          quickQrCodeRef.current = scanner;
          await scanner.start(
            { facingMode: facing },
            {
              fps: 10,
              qrbox: { width: 210, height: 210 },
            },
            (decodedText) => handleQuickScanSuccess(decodedText),
            () => {}
          );
        } catch (err: any) {
          console.error('Start quick scan error:', err);
          setIsQuickScanning(false);
          alert('Gagal membuka kamera: ' + (err.message || 'Izin kamera ditolak atau tidak ditemukan'));
        }
      }, 150);
    } catch (e) {
      setIsQuickScanning(false);
    }
  };

  const handleQuickScanSuccess = (decodedText: string) => {
    const now = Date.now();
    const code = decodedText.trim();
    if (code === lastScannedCodeRef.current && now - lastScannedTimeRef.current < 2000) {
      return;
    }
    lastScannedCodeRef.current = code;
    lastScannedTimeRef.current = now;

    const listMurid: any[] = data?.murid || [];
    const matched = listMurid.find((m: any) => 
      (m.barcode_id && String(m.barcode_id).trim() === code) ||
      (m.nis && String(m.nis).trim() === code)
    );

    if (matched) {
      playScanBeep(true);
      setKehadiran(prev => ({ ...prev, [matched.murid_id]: 'hadir' }));
      const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setQuickRecentScans(prev => [
        { id: matched.murid_id, nama: matched.nama, time: timeStr },
        ...prev.filter(x => x.id !== matched.murid_id)
      ].slice(0, 10));
      setQuickScanFeedback({
        type: 'success',
        name: matched.nama,
        message: 'Berhasil dicatat Hadir!',
      });
    } else {
      playScanBeep(false);
      setQuickScanFeedback({
        type: 'warning',
        message: `Kartu [${code}] terdeteksi, namun santri tidak terdaftar di kelas ini.`,
      });
    }
  };

  const switchQuickFacing = async () => {
    const nextFacing = quickFacingMode === 'environment' ? 'user' : 'environment';
    setQuickFacingMode(nextFacing);
    await stopQuickScanner();
    setTimeout(() => {
      startQuickScanner(nextFacing);
    }, 200);
  };

  // Bersihkan scanner saat modal ditutup atau unmount
  useEffect(() => {
    return () => {
      if (quickQrCodeRef.current) {
        try {
          if (quickQrCodeRef.current.isScanning) {
            quickQrCodeRef.current.stop();
          }
          quickQrCodeRef.current.clear();
        } catch (e) {}
      }
    };
  }, []);

  // ── State & Logic Face AI Modal Langsung di Halaman Pintasan ───────
  type QuickFaceStatus = 'idle' | 'loading-models' | 'loading-db' | 'scanning' | 'detected' | 'error';
  interface QuickFaceDescriptor { murid_id: number; nama: string; descriptor: number[]; }

  const [showQuickFaceModal, setShowQuickFaceModal] = useState(false);
  const [quickFaceStatus, setQuickFaceStatus] = useState<QuickFaceStatus>('idle');
  const [quickFaceStatusMsg, setQuickFaceStatusMsg] = useState('');
  const [quickFaceDetectResult, setQuickFaceDetectResult] = useState<{ nama: string; score: number; murid_id: number } | null>(null);
  const [quickFaceConfirmPending, setQuickFaceConfirmPending] = useState(false);
  const [quickFaceCamMode, setQuickFaceCamMode] = useState<'user' | 'environment'>('user');
  const [quickFaceIsSwitching, setQuickFaceIsSwitching] = useState(false);
  const [quickFaceRecentScans, setQuickFaceRecentScans] = useState<Array<{ id: number; nama: string; time: string }>>([]);
  const [quickFaceFeedback, setQuickFaceFeedback] = useState<{ type: 'success' | 'warning'; message: string; name?: string } | null>(null);

  const quickFaceVideoRef = useRef<HTMLVideoElement | null>(null);
  const quickFaceStreamRef = useRef<MediaStream | null>(null);
  const quickFaceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const quickFaceApiRef = useRef<any>(null);
  const quickFaceDbRef = useRef<QuickFaceDescriptor[]>([]);
  const quickFaceUseRustRef = useRef<boolean>(false);
  const quickFaceBusyRef = useRef<boolean>(false);
  const quickFaceScanBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (showQuickFaceModal && quickFaceStatus === 'idle') {
      const timer = setTimeout(() => {
        quickFaceScanBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [showQuickFaceModal, quickFaceStatus]);

  const euclideanDistQuick = (a: number[], b: number[]) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
    return Math.sqrt(sum);
  };

  const loadFaceApiQuick = async () => {
    if (quickFaceApiRef.current) return quickFaceApiRef.current;
    const faceapi = await import('@vladmandic/face-api');
    const MODEL_URL = '/models';
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
    quickFaceApiRef.current = faceapi;
    return faceapi;
  };

  const stopQuickFaceScanner = (resetStatus = true) => {
    if (quickFaceIntervalRef.current) { clearInterval(quickFaceIntervalRef.current); quickFaceIntervalRef.current = null; }
    if (quickFaceStreamRef.current) { quickFaceStreamRef.current.getTracks().forEach(t => { try { t.stop(); } catch {} }); quickFaceStreamRef.current = null; }
    if (quickFaceVideoRef.current) quickFaceVideoRef.current.srcObject = null;
    if (resetStatus) { setQuickFaceStatus('idle'); setQuickFaceDetectResult(null); }
  };

  const runQuickFaceDetection = (faceapi: any, db: QuickFaceDescriptor[]) => {
    quickFaceBusyRef.current = false;
    quickFaceIntervalRef.current = setInterval(async () => {
      if (!quickFaceVideoRef.current || !faceapi || quickFaceBusyRef.current) return;
      quickFaceBusyRef.current = true;
      try {
        const det = await faceapi
          .detectSingleFace(quickFaceVideoRef.current, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }))
          .withFaceLandmarks().withFaceDescriptor();
        if (!det) return;
        const desc = Array.from(det.descriptor) as number[];

        if (quickFaceUseRustRef.current) {
          const res = await fetch('/api/face/match', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { 'x-quick-token': token } : {}),
            },
            body: JSON.stringify({ descriptor: desc, threshold: 0.45 }),
          });
          if (res.ok) {
            const matchData = await res.json();
            if (matchData.success && matchData.matched && matchData.match) {
              setQuickFaceDetectResult({
                nama: matchData.match.nama,
                score: matchData.match.score,
                murid_id: matchData.match.murid_id,
              });
              setQuickFaceStatus('detected');
              if (quickFaceIntervalRef.current) {
                clearInterval(quickFaceIntervalRef.current);
                quickFaceIntervalRef.current = null;
              }
            }
          }
          return;
        }

        let bestMatch: QuickFaceDescriptor | null = null;
        let bestDist = Infinity;
        for (const entry of db) {
          if (!entry.descriptor || !Array.isArray(entry.descriptor)) continue;
          const d = euclideanDistQuick(desc, entry.descriptor);
          if (d < bestDist) { bestDist = d; bestMatch = entry; }
        }
        if (bestMatch && bestDist < 0.45) {
          const similarity = Math.round((1 - bestDist / 0.6) * 100);
          setQuickFaceDetectResult({ nama: bestMatch.nama, score: similarity, murid_id: bestMatch.murid_id });
          setQuickFaceStatus('detected');
          if (quickFaceIntervalRef.current) {
            clearInterval(quickFaceIntervalRef.current);
            quickFaceIntervalRef.current = null;
          }
        }
      } catch (e) {} finally {
        quickFaceBusyRef.current = false;
      }
    }, 800);
  };

  const startQuickFaceScanner = async (facing: 'user' | 'environment' = quickFaceCamMode) => {
    setQuickFaceStatus('loading-models');
    setQuickFaceStatusMsg('Memuat model AI Face Recognition...');
    setQuickFaceDetectResult(null);
    setQuickFaceFeedback(null);
    try {
      const faceapi = await loadFaceApiQuick();
      setQuickFaceStatus('loading-db');
      setQuickFaceStatusMsg('Menyiapkan engine wajah kelas...');
      let db = quickFaceDbRef.current;
      let enrolledCount = db.length;

      // Prioritas: Rust In-Memory Face Engine (tanpa unduh vektor wajah ke HP)
      let rustReady = false;
      try {
        const statusRes = await fetch('/api/face/status', {
          headers: token ? { 'x-quick-token': token } : undefined,
        });
        if (statusRes.ok) {
          const statusData = await statusRes.json();
          if (statusData.success && statusData.ready) {
            rustReady = true;
            quickFaceUseRustRef.current = true;
            enrolledCount = Number(statusData.count || 0);
          }
        }
      } catch {}

      if (!rustReady) {
        quickFaceUseRustRef.current = false;
        if (!db.length) {
          const res = await fetch('/api/murid/face-descriptor', {
            headers: token ? { 'x-quick-token': token } : undefined,
          });
          const dbData = await res.json();
          if (!dbData.success || !dbData.data?.length) {
            setQuickFaceStatus('error');
            setQuickFaceStatusMsg('Belum ada santri ter-enroll. Minta admin untuk enrollment.');
            return;
          }
          quickFaceDbRef.current = dbData.data;
          db = dbData.data;
          enrolledCount = db.length;
        }
      }

      if (enrolledCount === 0) {
        setQuickFaceStatus('error');
        setQuickFaceStatusMsg('Belum ada santri kelas ini yang ter-enroll. Minta admin untuk enrollment.');
        return;
      }

      setQuickFaceStatusMsg('Membuka kamera...');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } }
      });
      quickFaceStreamRef.current = stream;
      if (quickFaceVideoRef.current) { quickFaceVideoRef.current.srcObject = stream; await quickFaceVideoRef.current.play(); }
      setQuickFaceStatus('scanning');
      setQuickFaceStatusMsg(`${enrolledCount} santri ter-enroll. Arahkan wajah ke kamera...`);
      runQuickFaceDetection(faceapi, db);
    } catch (err: any) {
      setQuickFaceStatus('error');
      setQuickFaceStatusMsg('Gagal membuka kamera: ' + (err.message || 'Izin ditolak'));
    }
  };

  const switchQuickFaceCamera = async () => {
    if (quickFaceIsSwitching) return;
    setQuickFaceIsSwitching(true);
    const next: 'user' | 'environment' = quickFaceCamMode === 'user' ? 'environment' : 'user';
    setQuickFaceCamMode(next);
    stopQuickFaceScanner(false);
    await new Promise(r => setTimeout(r, 350));
    await startQuickFaceScanner(next);
    setQuickFaceIsSwitching(false);
  };

  const confirmQuickFaceAbsen = () => {
    if (!quickFaceDetectResult) return;
    setQuickFaceConfirmPending(true);
    const scannedId = quickFaceDetectResult.murid_id;
    const scannedNama = quickFaceDetectResult.nama;

    const listMurid: any[] = data?.murid || [];
    const matched = listMurid.find((m: any) => Number(m.murid_id) === Number(scannedId));

    if (matched) {
      playScanBeep(true);
      setKehadiran(prev => ({ ...prev, [scannedId]: 'hadir' }));
      const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setQuickFaceRecentScans(prev => [
        { id: scannedId, nama: matched.nama || scannedNama, time: timeStr },
        ...prev.filter(x => x.id !== scannedId)
      ].slice(0, 10));
      setQuickFaceFeedback({
        type: 'success',
        name: matched.nama || scannedNama,
        message: 'Berhasil dicatat Hadir!',
      });
    } else {
      playScanBeep(false);
      setQuickFaceFeedback({
        type: 'warning',
        message: `Wajah [${scannedNama}] terdeteksi, namun santri tidak terdaftar di kelas ini.`,
      });
    }

    setQuickFaceDetectResult(null);
    setQuickFaceConfirmPending(false);
    setQuickFaceStatus('scanning');
    setQuickFaceStatusMsg('Arahkan wajah berikutnya ke kamera...');
    if (quickFaceApiRef.current && (quickFaceUseRustRef.current || quickFaceDbRef.current.length > 0)) {
      runQuickFaceDetection(quickFaceApiRef.current, quickFaceDbRef.current);
    }
  };

  const rejectQuickFaceAndRescan = () => {
    setQuickFaceDetectResult(null);
    setQuickFaceStatus('scanning');
    setQuickFaceStatusMsg('Arahkan wajah ke kamera...');
    if (quickFaceApiRef.current && (quickFaceUseRustRef.current || quickFaceDbRef.current.length > 0)) {
      runQuickFaceDetection(quickFaceApiRef.current, quickFaceDbRef.current);
    }
  };

  // Cleanup face scanner on unmount
  useEffect(() => {
    return () => { stopQuickFaceScanner(); };
  }, []);



  const handleSendSingleWaliWa = (murid: any) => {
    let phone = (murid.no_wali || murid.no_hp || '').replace(/[^0-9]/g, '');
    if (!phone) {
      alert(`Nomor WhatsApp wali untuk ${murid.nama} belum terdaftar di sistem.`);
      return;
    }
    if (phone.startsWith('0')) phone = '62' + phone.substring(1);

    const st = kehadiran[murid.murid_id] || 'hadir';
    const statusLabel = st === 'sakit' ? 'Sakit' : st === 'izin' ? 'Izin' : st === 'alpha' ? 'Alpha / Tanpa Keterangan' : 'Hadir';
    const dateStr = formatHariTanggalPesantren(data?.date, data?.jadwal?.jam_mulai);
    const namaKelas = data?.jadwal?.nama_kelas || data?.jadwal?.kelas_nama || 'Kelas';
    const mapel = data?.jadwal?.mata_pelajaran || data?.jadwal?.mapel || '';
    const tipeLabel = data?.tipe === 'madin' ? 'Kegiatan Madin' : data?.tipe === 'quran' ? "Kegiatan Al-Qur'an" : 'Kegiatan Asrama';
    const kegiatan = mapel ? `${tipeLabel} (${mapel})` : tipeLabel;
    const namaSantri = murid.nama_panggilan ? `${murid.nama} [${murid.nama_panggilan}]` : murid.nama;
    const statusText = murid.keterangan ? `${statusLabel} (${murid.keterangan})` : statusLabel;
    const linkLaporan = 'https://app.ppmawar.or.id/dashboard/rekapitulasi';
    const guruPengajar = data?.jadwal?.guru_nama || 'Pengajar PP. Matholi\'ul Anwar';

    // Ambil templat aktif yang tersinkronisasi dengan halaman Notifikasi
    const activeTemplate = (data?.wa_template_wali || waliTemplate || (typeof window !== 'undefined' ? localStorage.getItem('wa_template_wali') : null) || defaultWaliTemplate).trim();

    let text = activeTemplate
      .replace(/{nama_santri}/g, namaSantri)
      .replace(/{kegiatan}/g, kegiatan)
      .replace(/{kelas}/g, namaKelas)
      .replace(/{status}/g, statusText)
      .replace(/{link_laporan}/g, linkLaporan)
      .replace(/{hari_tanggal}/g, dateStr)
      .replace(/{jam}/g, `${data?.jadwal?.jam_mulai || ''} - ${data?.jadwal?.jam_selesai || ''}`)
      .replace(/{guru}/g, guruPengajar)
      .replace(/{nama_guru}/g, guruPengajar);

    setSentWaliIds(prev => ({ ...prev, [murid.murid_id]: true }));

    const encoded = encodeURIComponent(text);
    const isMobile = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (isMobile) {
      window.location.href = `whatsapp://send?phone=${phone}&text=${encoded}`;
      setTimeout(() => {
        window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encoded}`, '_blank');
      }, 1500);
    } else {
      window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encoded}`, '_blank');
    }
  };

  // Ref & autoscroll untuk menampilkan tombol aksi hingga tombol bawah 'Lanjut Kirim Pesan WA' terlihat sempurna
  const successBottomRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (showSuccessModal) {
      const timer = setTimeout(() => {
        successBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [showSuccessModal]);

  // Dark/Light Theme State
  const [isDark, setIsDark] = useState(true);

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

  // Izin / Sakit States
  const [activeTab, setActiveTab] = useState<'absen' | 'izin'>(actionParam === 'izin' ? 'izin' : 'absen');
  const [izinStatus, setIzinStatus] = useState<'Izin' | 'Sakit'>('Izin');
  const [izinKeterangan, setIzinKeterangan] = useState('');
  const [izinFoto, setIzinFoto] = useState<string>('');
  const [submittingIzin, setSubmittingIzin] = useState(false);
  const [izinSuccess, setIzinSuccess] = useState<string | null>(null);

  // Guru Badal States
  const [useBadal, setUseBadal] = useState(false);
  const [listGuru, setListGuru] = useState<any[]>([]);
  const [selectedBadalId, setSelectedBadalId] = useState<string>('');
  const [selectedBadalNama, setSelectedBadalNama] = useState<string>('');
  const [isManualBadal, setIsManualBadal] = useState(false);
  const [badalSearch, setBadalSearch] = useState('');
  const [showBadalDropdown, setShowBadalDropdown] = useState(false);
  const [izinResultData, setIzinResultData] = useState<any>(null);
  const [copiedBadalWa, setCopiedBadalWa] = useState(false);
  const [copiedBadalLink, setCopiedBadalLink] = useState(false);
  const [copiedBadalToken, setCopiedBadalToken] = useState(false);

  // Camera & Photo Upload States
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [showCamera, setShowCamera] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [cameraOrientation, setCameraOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const stopCameraStream = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async (facing: 'environment' | 'user') => {
    stopCameraStream();
    setIsSwitchingCamera(true);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: cameraOrientation === 'portrait' ? 720 : 1280 },
            height: { ideal: cameraOrientation === 'portrait' ? 1280 : 720 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing },
          audio: false,
        });
      }
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(e => console.warn('video play warning:', e));
      }
    } catch (err) {
      console.warn('Gagal membuka kamera:', err);
      alert('Tidak dapat mengakses kamera. Pastikan izin kamera telah diaktifkan di browser.');
      setShowCamera(false);
    } finally {
      setIsSwitchingCamera(false);
    }
  }, [stopCameraStream, cameraOrientation]);

  const openCamera = () => {
    setShowCamera(true);
    setTimeout(() => {
      startCamera(facingMode);
      const el = document.getElementById('quick-camera-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }, 150);
  };

  const closeCamera = () => {
    stopCameraStream();
    setShowCamera(false);
  };

  const switchCamera = async () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    await startCamera(nextMode);
  };

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setPhotoUrl(dataUrl);
    closeCamera();
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setPhotoUrl(event.target.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => { return () => stopCameraStream(); }, [stopCameraStream]);

  useEffect(() => {
    fetch('/api/kelas?type=guru')
      .then(res => res.json())
      .then(res => {
        if (res.success && Array.isArray(res.data)) {
          setListGuru(res.data);
        }
      })
      .catch(err => console.warn('Gagal memuat daftar guru:', err));
  }, []);


  const generateWaGroupMessage = () => {
    if (!data) return '';
    const dateStr = formatHariTanggalPesantren(data.date, data.jadwal?.jam_mulai);
    const listMurid: any[] = data.murid || [];
    const total = listMurid.length;

    const hadir = listMurid.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'hadir').length;
    const sakit = listMurid.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'sakit');
    const izin = listMurid.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'izin');
    const alpha = listMurid.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'alpha');

    const namaKelas = data.jadwal?.nama_kelas || 'Kelas';
    const mapel = data.jadwal?.mata_pelajaran || data.jadwal?.mapel || '';

    const labelCategory = (() => {
      const t = (data.tipe || '').toLowerCase();
      if (t.includes('quran') || t.includes('qur_an')) return 'Majlis';
      if (t.includes('madin')) return 'Mapel';
      if (t.includes('asrama') || t.includes('kegiatan')) return 'Kegiatan';
      return 'Kegiatan/Mapel';
    })();

    let msg = `*LAPORAN KEHADIRAN ${namaKelas.toUpperCase()}*\n`;
    if (mapel) {
      msg += `📖 *${labelCategory}:* ${mapel}\n`;
    }

    // Nama pengajar: tampilkan semua guru kelompok, atau pengganti (badal) jika ada
    const namaGuruUtama = data.jadwal?.semua_guru || data.jadwal?.guru_nama || '';
    const namaBadal = data.badal_nama || izinResultData?.badal_info?.nama || '';
    if (namaGuruUtama && namaBadal) {
      msg += `👨‍🏫 *Pengajar:* ${namaGuruUtama}\n`;
      msg += `🔄 *Badal / Pengganti:* ${namaBadal}\n`;
    } else if (namaBadal) {
      msg += `👨‍🏫 *Pengajar (Badal):* ${namaBadal}\n`;
    } else if (namaGuruUtama) {
      msg += `👨‍🏫 *Pengajar:* ${namaGuruUtama}\n`;
    }

    msg += `📅 *Hari/Tanggal:* ${dateStr}\n`;
    msg += `👥 *Total Santri:* ${total}\n`;
    msg += `✅ *Hadir:* ${hadir} anak\n\n`;

    if (sakit.length > 0) {
      msg += `🤒 *Sakit (${sakit.length}):*\n`;
      sakit.forEach((m, idx) => {
        const name = m.nama_panggilan ? `${m.nama} [${m.nama_panggilan}]` : m.nama;
        const ket = (m.keterangan || '').trim();
        msg += `  ${idx + 1}. ${name}${ket ? ` (${ket})` : ''}\n`;
      });
      msg += `\n`;
    }

    if (izin.length > 0) {
      msg += `✉️ *Izin (${izin.length}):*\n`;
      izin.forEach((m, idx) => {
        const name = m.nama_panggilan ? `${m.nama} [${m.nama_panggilan}]` : m.nama;
        const ket = (m.keterangan || '').trim();
        msg += `  ${idx + 1}. ${name}${ket ? ` (${ket})` : ''}\n`;
      });
      msg += `\n`;
    }

    if (alpha.length > 0) {
      msg += `❌ *Alpha/Tanpa Keterangan (${alpha.length}):*\n`;
      alpha.forEach((m, idx) => {
        const name = m.nama_panggilan ? `${m.nama} [${m.nama_panggilan}]` : m.nama;
        const ket = (m.keterangan || '').trim();
        msg += `  ${idx + 1}. ${name}${ket ? ` (${ket})` : ''}\n`;
      });
      msg += `\n`;
    }

    const allAttended = sakit.length === 0 && izin.length === 0 && alpha.length === 0 && total > 0;
    let doaMsg = '';
    if (allAttended) {
      doaMsg = `_الحمد لله الذي بنعمته تتم الصالحات, ما شاء الله_\n_seluruh santri hadir 100%! Semoga senantiasa istiqomah & dianugerahi ilmu yang bermanfaat serta barokah oleh ALLAH Subhaanahu Wata'aala,_\n_اللهم آمين_`;
    } else {
      const parts: string[] = [];
      if (sakit.length > 0) parts.push('yang sakit lekas diberikan kesembuhan & keafiatan');
      if (izin.length > 0) parts.push('yang berhalangan izin dimudahkan segala urusannya');
      if (alpha.length > 0) parts.push('yang belum hadir diberikan semangat & kemudahan untuk kembali belajar');
      if (hadir > 0) {
        if (parts.length > 0) {
          parts.push('serta yang hadir senantiasa istiqomah & dianugerahi kefahaman ilmu yang bermanfaat');
        } else {
          parts.push('yang hadir senantiasa istiqomah & dianugerahi kefahaman ilmu yang bermanfaat');
        }
      }
      doaMsg = `_Semoga santri ${parts.join(', ')} oleh ALLAH Subhaanahu Wata'aala. اللهم آمين._`;
    }
    msg += `🤲 *Doa & Harapan:*\n${doaMsg}\n\n`;

    msg += `_Diinput via Pintasan Salam Mawar_\nhttps://app.ppmawar.or.id`;
    return msg;
  };

  const copyReportText = async () => {
    const text = generateWaGroupMessage();
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 4000);
      return true;
    } catch (e) {
      console.warn('Gagal menyalin:', e);
      return false;
    }
  };

  const handleShareToWA = async () => {
    let fileToShare: File | null = null;

    if (photoUrl) {
      try {
        if (photoUrl.startsWith('data:') || photoUrl.startsWith('blob:')) {
          const res = await fetch(photoUrl);
          const blob = await res.blob();
          fileToShare = new File([blob], `foto_kehadiran_${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
        }
      } catch (err) {
        console.warn('Error preparing photo file:', err);
      }
    }

    const textReport = generateWaGroupMessage();

    // Selalu salin teks laporan lengkap ke clipboard terlebih dahulu (penyelamat utama jika di iPhone WhatsApp hanya menerima link/gambar saja)
    await copyReportText();

    // 1. Coba Native Web Share API (Di HP jika ada foto)
    if (fileToShare && typeof navigator !== 'undefined' && (navigator as any).canShare && (navigator as any).canShare({ files: [fileToShare] })) {
      try {
        await navigator.share({
          title: `LAPORAN KEHADIRAN ${(data?.jadwal?.nama_kelas || '').toUpperCase()}`,
          text: textReport,
          files: [fileToShare],
        });
        return;
      } catch (shareErr: any) {
        if (shareErr?.name === 'AbortError') return; // User membatalkan dialog share
        console.warn('Web Share API gagal, lanjut ke direct WA URL:', shareErr);
      }
    }

    // 2. Direct WhatsApp di Mobile (iOS/Android) atau Web WhatsApp di Desktop
    const isMobile = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const encodedText = encodeURIComponent(textReport);

    if (isMobile) {
      // whatsapp://send langsung meluncurkan aplikasi WhatsApp tanpa melalui website perantara yang sering memotong pesan di iPhone
      window.location.href = `whatsapp://send?text=${encodedText}`;
      setTimeout(() => {
        window.open(`https://api.whatsapp.com/send?text=${encodedText}`, '_blank');
      }, 1500);
    } else {
      const waUrl = `https://api.whatsapp.com/send?text=${encodedText}`;
      window.open(waUrl, '_blank');
    }
  };

  const generateBadalWaMessage = () => {
    const badalNama = izinResultData?.badal_info?.nama || 'Ustadz';
    const badalUrl = izinResultData?.badal_url || '';
    const dateStr = formatHariTanggalPesantren(data?.date, data?.jadwal?.jam_mulai);
    const mapel = data?.jadwal?.mata_pelajaran ? ` mata pelajaran *${data.jadwal.mata_pelajaran}*` : '';
    const namaKelas = data?.jadwal?.nama_kelas || 'Kelas';
    const namaGuruAsli = data?.guru_nama || 'saya';

    return `Assalamu'alaikum Wr. Wb. *${badalNama}*,\n\nMohon ridho dan bantuannya untuk berkenan membadali (menggantikan) mengajar kelas *${namaKelas}*${mapel} pada hari *${dateStr}* dikarenakan ${namaGuruAsli} berhalangan (*${izinStatus}*: ${izinKeterangan}).\n\nTautan absensi santri dapat langsung diakses di bawah ini:\n🔗 ${badalUrl}\n\nMatur suwun sanget atas bantuannya, jazakumullah khairan katsiran. 🙏`;
  };

  const handleSendBadalWa = async () => {
    if (!izinResultData?.badal_info) return;
    const msg = generateBadalWaMessage();
    let phone = (izinResultData.badal_info.no_hp || '').replace(/[^0-9]/g, '');
    if (phone.startsWith('08')) {
      phone = '628' + phone.substring(2);
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(msg);
      }
      setCopiedBadalWa(true);
      setTimeout(() => setCopiedBadalWa(false), 4000);
    } catch (_) {}

    const encodedText = encodeURIComponent(msg);
    const isMobile = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    
    if (phone) {
      if (isMobile) {
        window.location.href = `whatsapp://send?phone=${phone}&text=${encodedText}`;
        setTimeout(() => {
          window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encodedText}`, '_blank');
        }, 1500);
      } else {
        window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encodedText}`, '_blank');
      }
    } else {
      if (isMobile) {
        window.location.href = `whatsapp://send?text=${encodedText}`;
        setTimeout(() => {
          window.open(`https://api.whatsapp.com/send?text=${encodedText}`, '_blank');
        }, 1500);
      } else {
        window.open(`https://api.whatsapp.com/send?text=${encodedText}`, '_blank');
      }
    }
  };

  const handleCopyBadalLink = async () => {
    const url = izinResultData?.badal_url;
    if (!url) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedBadalLink(true);
      setTimeout(() => setCopiedBadalLink(false), 3000);
    } catch (_) {}
  };

  const handleCopyBadalToken = async () => {
    const tokenStr = izinResultData?.badal_token || (izinResultData?.badal_url ? (new URL(izinResultData.badal_url).searchParams.get('token') || new URL(izinResultData.badal_url).searchParams.get('t')) : null);
    if (!tokenStr) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(tokenStr);
      } else {
        const ta = document.createElement('textarea');
        ta.value = tokenStr;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedBadalToken(true);
      setTimeout(() => setCopiedBadalToken(false), 3000);
    } catch (_) {}
  };

  useEffect(() => {
    if (!token) {
      setError('Token absensi tidak ditemukan. Silakan klik link dari pesan WhatsApp kembali.');
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000); // Timeout 15 detik

    fetch('/api/absen/quick-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: controller.signal
    })
      .then(res => res.json())
      .then(res => {
        if (!res.success) {
          setError(res.error || 'Token tidak valid atau sudah kadaluarsa.');
          try {
            fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
          } catch (_) {}
        } else {
          const initialMap: { [id: number]: string } = {};
          const existing = res.data.existingAbsensi || {};
          const existingKet = res.data.existingKeterangan || {};
          const updatedMurid = (res.data.murid || []).map((m: any) => {
            initialMap[m.murid_id] = existing[m.murid_id] || 'hadir';
            return {
              ...m,
              keterangan: m.keterangan || existingKet[m.murid_id] || ''
            };
          });
          setData({ ...res.data, murid: updatedMurid });
          setKehadiran(initialMap);
          if (res.data.lokasiTarget) setLokasiTarget(res.data.lokasiTarget);
        }
      })
      .catch(err => {
        if (err.name === 'AbortError') {
          setError('Koneksi terlalu lambat atau server tidak merespons. Coba muat ulang halaman.');
        } else {
          setError('Gagal menghubungkan ke server: ' + err.message);
        }
      })
      .finally(() => {
        clearTimeout(timeoutId);
        setLoading(false);
      });

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [token]);

  const setAllStatus = (status: string) => {
    if (!data?.murid) return;
    const newMap = { ...kehadiran };
    data.murid.forEach((m: any) => {
      newMap[m.murid_id] = status;
    });
    setKehadiran(newMap);
  };

  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [detectingGps, setDetectingGps] = useState(false);
  const [showGpsModal, setShowGpsModal] = useState(false);
  const [lokasiTarget, setLokasiTarget] = useState<{ lat: number; lng: number; radius: number } | null>(null);
  const [gpsDistance, setGpsDistance] = useState<number | null>(null);
  const watchIdRef = useRef<number | null>(null);

  // Haversine distance helper
  const calcHaversineMeters = useCallback((lat1: number, lng1: number, lat2: number, lng2: number): number => {
    const R = 6371e3;
    const rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad;
    const dLng = (lng2 - lng1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }, []);

  // Muat lokasiTarget pesantren dari settings sedini mungkin
  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then(json => {
        if (json.success && json.data) {
          const lat = parseFloat((json.data.lat_pesantren || '').toString().replace(',', '.').trim());
          const lng = parseFloat((json.data.lng_pesantren || '').toString().replace(',', '.').trim());
          const radius = parseFloat((json.data.radius_absen || '').toString().replace(',', '.').trim());
          if (!isNaN(lat) && !isNaN(lng)) {
            setLokasiTarget({ lat, lng, radius: !isNaN(radius) ? radius : 50 });
          }
        }
      })
      .catch(e => console.warn('Gagal memuat setting lokasi:', e));
  }, []);

  // Hitung jarak realtime segera saat userLocation dan lokasiTarget tersedia
  useEffect(() => {
    if (userLocation && lokasiTarget) {
      const dist = calcHaversineMeters(userLocation.lat, userLocation.lng, lokasiTarget.lat, lokasiTarget.lng);
      setGpsDistance(dist);
    }
  }, [userLocation, lokasiTarget, calcHaversineMeters]);

  // watchPosition: perbarui jarak GPS secara realtime setelah lokasiTarget tersedia
  useEffect(() => {
    if (!lokasiTarget || typeof window === 'undefined' || !('geolocation' in navigator)) return;
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;
        const dist = calcHaversineMeters(userLat, userLng, lokasiTarget.lat, lokasiTarget.lng);
        setGpsDistance(dist);
        setUserLocation({ lat: userLat, lng: userLng });
      },
      (err) => console.warn('watchPosition error:', err),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [lokasiTarget, calcHaversineMeters]);



  const requestGpsPermission = useCallback(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setError('Browser atau perangkat Anda tidak mendukung fitur deteksi lokasi (GPS).');
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;
        setUserLocation({ lat: userLat, lng: userLng });
        if (lokasiTarget) {
          setGpsDistance(calcHaversineMeters(userLat, userLng, lokasiTarget.lat, lokasiTarget.lng));
        }
        setDetectingGps(false);
        setError((prev) => (prev && (prev.includes('GPS') || prev.includes('Lokasi') || prev.includes('lokasi')) ? null : prev));
      },
      (err) => {
        console.log('GPS error:', err);
        setDetectingGps(false);
        if (err.code === 1) {
          setError('Akses GPS ditolak oleh browser. Buka izin lokasi di browser atau ikuti panduan di bawah.');
        } else if (err.code === 2) {
          setError('Lokasi GPS tidak terdeteksi. Pastikan fitur Lokasi / GPS di HP Anda sudah dinyalakan.');
        } else if (err.code === 3) {
          setError('Waktu deteksi GPS habis. Silakan ketuk tombol "Cek Ulang GPS".');
        } else {
          setError('Gagal mendeteksi lokasi GPS: ' + err.message);
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [lokasiTarget, calcHaversineMeters]);

  useEffect(() => {
    requestGpsPermission();
  }, [requestGpsPermission]);

  const handleSubmit = async () => {
    if (!data || submitting) return;
    setSubmitting(true);
    setError(null);

    // Dapatkan lokasi GPS terbaru jika belum terdeteksi
    let currentLoc = userLocation;
    if (!currentLoc && 'geolocation' in navigator) {
      setDetectingGps(true);
      try {
        const pos: any = await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 7000 });
        });
        if (pos && pos.coords) {
          currentLoc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setUserLocation(currentLoc);
        }
      } catch (_) {}
      setDetectingGps(false);
    }

    const listAbsensi = (murid || []).map((m: any) => ({
      murid_id: m.murid_id,
      status: kehadiran[m.murid_id] || 'hadir',
      nama_panggilan: m.nama_panggilan || '',
      keterangan: m.keterangan || ''
    }));

    const payload = {
      jadwal_id: data.jadwal.jadwal_id,
      jadwal_ids: data.jadwal.jadwal_ids || [data.jadwal.jadwal_id],
      tipe: data.tipe,
      tanggal: data.date,
      absensi: listAbsensi,
      lokasi_lat: currentLoc?.lat,
      lokasi_lng: currentLoc?.lng,
      quick_token: token
    };

    try {
      const res = await fetch('/api/absen/input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await res.json();

      if (result.success || res.ok) {
        // Dismiss notifikasi jadwal dari laci notifikasi (agar tidak terus nongkrong setelah absen selesai)
        try {
          if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
            const todayDate = new Date().toLocaleDateString('sv-SE');
            const jadwalId = data?.jadwal?.jadwal_id || data?.jadwal_id;
            if (jadwalId) {
              const jadwalTag = `jadwal_aktif_${jadwalId}_${todayDate}`;
              if (navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ type: 'DISMISS_NOTIFICATION', tag: jadwalTag });
              }
            }
          }
        } catch (_) {}
        setShowSuccessModal(true);
      } else {
        setError(result.error || 'Gagal menyimpan absensi.');
        setShowErrorModal(true);
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    } catch (e: any) {
      const msg = e?.message || '';
      if (msg.toLowerCase().includes('failed to fetch') || msg.toLowerCase().includes('network')) {
        setError('Koneksi internet terputus atau tidak stabil saat menyimpan absensi. Data centang Anda aman dan tidak hilang. Pastikan sinyal internet atau WiFi aktif lalu silakan ketuk "Coba Simpan Lagi".');
      } else {
        setError('Terjadi kesalahan: ' + msg);
      }
      setShowErrorModal(true);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleIzinSubmit = async () => {
    if (!token || submittingIzin) return;

    if (!izinKeterangan.trim()) {
      alert('Harap isi alasan atau keterangan izin/sakit.');
      return;
    }

    if (useBadal) {
      const resolvedNama = (selectedBadalNama || badalSearch || '').trim();
      if (!selectedBadalId && !resolvedNama) {
        alert('Harap pilih Ustadz/Ustadzah pengganti (badal), atau ketik nama pengganti jika di luar dewan guru, atau hilangkan centang badal.');
        return;
      }
    }

    const finalBadalNama = useBadal ? (isManualBadal ? selectedBadalNama.trim() : (selectedBadalNama || badalSearch.trim() || null)) : null;
    const finalBadalId = useBadal && !isManualBadal && selectedBadalId ? selectedBadalId : null;

    setSubmittingIzin(true);
    setError(null);

    try {
      const res = await fetch('/api/absen/quick-izin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          status: izinStatus,
          keterangan: izinKeterangan,
          foto_bukti: izinFoto || null,
          guru_badal_id: finalBadalId,
          guru_badal_nama: finalBadalNama
        })
      });
      const result = await res.json();
      if (result.success) {
        setIzinResultData(result);
        setIzinSuccess(result.message || `Permohonan ${izinStatus} berhasil dicatat.`);
      } else {
        setError(result.error || 'Gagal mengirim permohonan.');
        setShowErrorModal(true);
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.toLowerCase().includes('failed to fetch') || msg.toLowerCase().includes('network')) {
        setError('Koneksi internet terputus atau tidak stabil saat mengirim permohonan. Pastikan sinyal internet aktif lalu coba lagi.');
      } else {
        setError('Terjadi kesalahan: ' + msg);
      }
      setShowErrorModal(true);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setSubmittingIzin(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-white flex flex-col items-center justify-center p-4">
        <Loader2 className="w-12 h-12 text-emerald-500 dark:text-emerald-400 animate-spin mb-4" />
        <p className="text-emerald-800 dark:text-emerald-200 font-medium">Memverifikasi Token Quick Absen...</p>
        <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">PP. Miftahul Anwar (PPMA)</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 text-center shadow-2xl">
          <div className="w-16 h-16 bg-rose-500/10 border border-rose-500/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-9 h-9 text-rose-500 dark:text-rose-400 animate-pulse" />
          </div>
          <h1 className="text-xl font-bold text-rose-700 dark:text-rose-300 mb-2">Tautan Tidak Valid / Expired</h1>
          <p className="text-slate-600 dark:text-slate-300 text-sm mb-6 leading-relaxed">{error}</p>
          
          <button
            onClick={async () => {
              try {
                await fetch('/api/auth/logout', { method: 'POST' });
              } catch (_) {}
              router.push('/');
            }}
            className="w-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold py-3 rounded-2xl transition flex items-center justify-center gap-2 text-sm shadow-lg shadow-emerald-950/40"
          >
            <LogIn className="w-4 h-4" /> Masuk / Login ke Akun
          </button>

          <p className="text-slate-500 dark:text-slate-400 text-xs mt-4 leading-relaxed">
            Untuk keamanan privasi akun, silakan masuk menggunakan nama pengguna dan kata sandi Anda sendiri.
          </p>
        </div>
      </div>
    );
  }

  const { guru_nama, tipe, date, jadwal, murid } = data;

  const groupedMurid = (murid || []).reduce((acc: any, m: any) => {
    const kNama = m.nama_kelas || data?.jadwal?.nama_kelas || 'Kelas';
    if (!acc[kNama]) acc[kNama] = [];
    acc[kNama].push(m);
    return acc;
  }, {});

  const classNames = Object.keys(groupedMurid);
  const isMultiClass = classNames.length > 1;
  let globalIndexCounter = 0;

  const isAlreadyFilled = Object.keys(data?.existingAbsensi || {}).length > 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 transition-colors duration-200 pb-28">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-1 shadow-xs rounded-b-2xl transition-colors min-h-[58px] h-[58px] flex items-center">
        <div className="w-full max-w-2xl mx-auto flex items-center justify-between gap-2">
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
          <div className="min-w-0 flex-1 flex flex-col items-center justify-center text-center">
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <h1 className="text-sm font-bold text-slate-900 dark:text-white leading-tight whitespace-nowrap">
                Pintasan Salam Mawar
              </h1>
              <span className="px-2 py-0.5 text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800/60 rounded-full shrink-0">
                {String(tipe || '').toLowerCase() === 'madin'
                  ? 'Madin'
                  : String(tipe || '').toLowerCase() === 'quran'
                    ? "Qur'an"
                    : ['kegiatan', 'asrama'].includes(String(tipe || '').toLowerCase())
                      ? 'Asrama'
                      : tipe}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 text-center font-medium">
              {guru_nama}
            </p>
          </div>
          <div className="flex items-center justify-end shrink-0">
            {/* Tombol Mode Gelap / Terang di Pojok Kanan Atas */}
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

      <main className="max-w-2xl mx-auto p-4 space-y-4">
        {/* Banner Mode Guru Badal */}
        {data?.badal_nama && (
          <div className="bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-500/50 rounded-2xl p-3.5 text-xs flex items-center gap-3 shadow-xs">
            <span className="text-2xl">🎖️</span>
            <div>
              <p className="font-extrabold text-emerald-800 dark:text-emerald-300 text-sm">Mode Guru Pengganti (Badal)</p>
              <p className="text-emerald-700 dark:text-emerald-200/90 text-[11px] leading-relaxed">
                Anda masuk sebagai Ustadz <strong>{data.badal_nama}</strong> untuk membadali Ustadz <strong>{guru_nama}</strong>. Absensi Anda akan otomatis tercatat sebagai <strong>Hadir</strong> dalam sistem.
              </p>
            </div>
          </div>
        )}

        {/* Tab Switcher: Masuk (Absen Santri) vs Izin / Sakit */}
        <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-inner">
          <button
            type="button"
            onClick={() => { setActiveTab('absen'); setIzinSuccess(null); }}
            className={`py-2.5 px-3 rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 ${
              activeTab === 'absen'
                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <BookOpen size={15} /> Absensi Santri (Masuk)
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('izin'); }}
            className={`py-2.5 px-3 rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 ${
              activeTab === 'izin'
                ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-md'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <HeartPulse size={15} /> Ajukan Izin / Sakit
          </button>
        </div>

        {/* Error Alert Interaktif (Dengan Bantuan GPS) */}
        {error && (
          <div className="bg-rose-50 dark:bg-rose-950/90 border border-rose-200 dark:border-rose-500/60 text-rose-800 dark:text-rose-200 p-4 rounded-2xl space-y-2.5 shadow-md animate-in fade-in duration-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0" />
              <p className="font-bold text-xs text-rose-900 dark:text-rose-100">
                {error.toLowerCase().includes('gps') || error.toLowerCase().includes('lokasi') ? 'Perhatian: Izin Lokasi (GPS) Diperlukan' : 'Terjadi Kesalahan'}
              </p>
            </div>
            <p className="text-xs text-rose-700 dark:text-rose-200/90 leading-relaxed">
              {error}
            </p>

            {(error.toLowerCase().includes('gps') || error.toLowerCase().includes('lokasi')) && (
              <div className="flex flex-col gap-2 pt-2 border-t border-rose-200 dark:border-rose-900/60">
                {/* Baris 1: Panduan Buka Izin GPS — full width */}
                <button
                  type="button"
                  onClick={() => setShowGpsModal(true)}
                  className="w-full px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-sm"
                >
                  <HelpCircle className="w-3.5 h-3.5" /> Panduan Buka Izin GPS
                </button>
                {/* Baris 2: Cek Ulang GPS + Muat Ulang — berdampingan sama lebar */}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={requestGpsPermission}
                    disabled={detectingGps}
                    className="flex-1 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-sm disabled:opacity-50"
                  >
                    {detectingGps ? (
                      <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Mendeteksi...</>
                    ) : (
                      <><MapPin className="w-3.5 h-3.5" /> Cek Ulang GPS</>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="flex-1 px-3 py-2 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-transparent rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition shadow-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Muat Ulang
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* GPS Status Bar (1 Baris Ramping & Efisien) */}
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 shadow-xs gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin size={15} className={userLocation ? "text-emerald-600 dark:text-emerald-400 shrink-0" : detectingGps ? "text-cyan-600 dark:text-cyan-400 shrink-0" : "text-amber-600 dark:text-amber-400 shrink-0"} />
            <span className="text-slate-700 dark:text-slate-300 font-medium text-xs whitespace-nowrap">
              {userLocation ? 'Jarak GPS HP:' : 'Status GPS HP:'}
            </span>
            {gpsDistance !== null && (
              <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border whitespace-nowrap transition-colors ${
                lokasiTarget && gpsDistance > lokasiTarget.radius
                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60'
                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
              }`}>
                ~{gpsDistance >= 1000 ? `${(gpsDistance / 1000).toFixed(1)} km` : `${Math.round(gpsDistance)} m`}
              </span>
            )}
            {!userLocation && detectingGps && (
              <span className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 flex items-center gap-1 whitespace-nowrap">
                <Loader2 size={11} className="animate-spin" /> Mendeteksi...
              </span>
            )}
          </div>

          {userLocation ? (
            <span className={`text-xs font-bold shrink-0 ml-auto whitespace-nowrap ${
              lokasiTarget && gpsDistance !== null && gpsDistance > lokasiTarget.radius
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}>
              {lokasiTarget && gpsDistance !== null && gpsDistance > lokasiTarget.radius
                ? 'Di Luar Radius'
                : 'Terdeteksi & Siap'
              }
            </span>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={requestGpsPermission}
                disabled={detectingGps}
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-lg text-[11px] font-bold transition flex items-center gap-1 shadow-sm disabled:opacity-50"
              >
                {detectingGps ? <Loader2 size={11} className="animate-spin" /> : <MapPin size={11} />}
                <span>Deteksi GPS</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGpsModal(true)}
                className="p-1 text-slate-400 hover:text-amber-500 transition"
                title="Panduan Mengaktifkan GPS"
              >
                <HelpCircle size={15} />
              </button>
            </div>
          )}
        </div>

        {/* TAMPILAN 1: FORMULIR IZIN / SAKIT GURU */}
        {activeTab === 'izin' ? (
          <div className="space-y-4">
            {izinSuccess ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-emerald-500/50 rounded-2xl p-6 text-center space-y-4 shadow-sm animate-in fade-in zoom-in duration-200">
                <div className="w-16 h-16 bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto border border-emerald-300 dark:border-emerald-500/40">
                  <CheckCircle2 size={36} />
                </div>
                <div>
                  {/* Doa Teks Arab */}
                  <div className="text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-300 font-serif mb-1 tracking-wide select-none py-1" dir="rtl">
                    {izinStatus === 'Sakit' ? 'شَفَاكُمُ اللهُ وَعَافَاكُمْ' : 'أَعَانَكُمُ اللهُ بِالتَّيْسِيْرِ'}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 italic mb-3 select-none">
                    {izinStatus === 'Sakit' ? 'Semoga Allah memberikan kesembuhan dan keafiatan kepada Anda.' : 'Semoga Allah senantiasa menolong Anda dengan segala kemudahan.'}
                  </p>
                  <h2 className="text-lg font-bold text-emerald-800 dark:text-emerald-300">Permohonan Berhasil Dicatat</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed max-w-md mx-auto">
                    {izinSuccess}
                  </p>
                </div>
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-[11px] text-emerald-800 dark:text-emerald-200 text-left space-y-1">
                  <p className="font-bold flex items-center gap-1.5"><Sparkles size={13} /> Info Otomatisasi Kehadiran:</p>
                  <p>Status Anda telah tercatat sebagai <strong>{izinStatus}</strong> pada sistem. Anda <strong>tidak akan divonis Alpha otomatis</strong> saat waktu tenggang berakhir.</p>
                </div>

                {/* Informasi & Kirim Tautan ke Guru Badal */}
                {izinResultData?.badal_info && (
                  <div className="bg-emerald-50/70 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 rounded-xl p-4 text-left space-y-3 shadow-xs">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-base shrink-0 leading-none">🎖️</span>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold uppercase tracking-wider">
                          Guru Pengganti (Badal) Ditunjuk {izinResultData.badal_info.id ? '' : '(Luar Dewan Guru)'}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm font-extrabold text-emerald-950 dark:text-emerald-200">
                          {izinResultData.badal_info.nama}
                        </p>
                        {izinResultData.badal_info.no_hp ? (
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium mt-0.5">
                            📱 WhatsApp: {izinResultData.badal_info.no_hp}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 italic mt-0.5">
                            ℹ️ Nomor WA tidak tersimpan di sistem. Anda dapat menyalin tautan di bawah.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Tombol Aksi WhatsApp & Salin Pesan */}
                    <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800/60 flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={handleSendBadalWa}
                        className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition"
                      >
                        <Send size={15} />
                        <span>{izinResultData.badal_info.no_hp ? 'Kirim Tautan via WA' : 'Buka WhatsApp (Pilih Kontak)'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const msg = generateBadalWaMessage();
                          try {
                            if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                              await navigator.clipboard.writeText(msg);
                            } else {
                              const ta = document.createElement('textarea');
                              ta.value = msg;
                              document.body.appendChild(ta);
                              ta.select();
                              document.execCommand('copy');
                              document.body.removeChild(ta);
                            }
                            setCopiedBadalWa(true);
                            setTimeout(() => setCopiedBadalWa(false), 3000);
                          } catch (_) {}
                        }}
                        className="py-2.5 px-4 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 dark:bg-emerald-900/60 dark:hover:bg-emerald-800 dark:text-emerald-200 dark:border-transparent font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                      >
                        {copiedBadalWa ? <Check size={15} /> : <Copy size={15} />}
                        <span>{copiedBadalWa ? 'Pesan Tersalin!' : 'Salin Pesan WA'}</span>
                      </button>
                    </div>

                    {/* Tombol Salin Tautan */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={handleCopyBadalLink}
                        className="w-full py-2.5 px-3 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 hover:bg-emerald-50 dark:hover:bg-slate-800 text-emerald-800 dark:text-emerald-300 font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition active:scale-95 shadow-xs"
                      >
                        {copiedBadalLink ? <Check size={15} className="text-emerald-600 dark:text-emerald-400" /> : <LinkIcon size={15} />}
                        <span>{copiedBadalLink ? 'Tautan Absensi Tersalin!' : 'Salin Tautan Absensi'}</span>
                      </button>
                    </div>

                    {copiedBadalWa && (
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400 text-center font-medium">
                        ✅ Draft pesan dan tautan badal berhasil disalin ke clipboard!
                      </p>
                    )}
                  </div>
                )}

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setIzinSuccess(null)}
                    className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition border border-slate-200 dark:border-transparent"
                  >
                    ✏️ Ubah Data Izin
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('absen')}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition shadow-xs"
                  >
                    📋 Buka Absensi Santri
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5 shadow-xs">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <HeartPulse className="text-amber-500" size={18} />
                    Formulir Izin / Sakit Mengajar
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Gunakan formulir ini jika Anda berhalangan hadir agar kehadiran tercatat resmi dan terhindar dari alpa otomatis.
                  </p>
                </div>

                {/* Info Guru & Jadwal */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950/80 rounded-xl border border-slate-200 dark:border-slate-800/80 text-xs space-y-1.5">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center py-1 border-b border-slate-200/80 dark:border-slate-800/50 gap-0.5 sm:gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Guru / Pembina:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{jadwal?.semua_guru || guru_nama}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center py-1 border-b border-slate-200/80 dark:border-slate-800/50 gap-0.5 sm:gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Kelas / Kamar:</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400 text-right">{jadwal?.nama_kelas || '-'}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center py-1 border-b border-slate-200/80 dark:border-slate-800/50 gap-0.5 sm:gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Mata Pelajaran:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{jadwal?.mata_pelajaran || '-'}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center py-1 gap-0.5 sm:gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Jadwal:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{jadwal?.jam_mulai} - {jadwal?.jam_selesai} WIB</span>
                  </div>
                </div>

                {/* Status Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                    Pilih Status Berhalangan:
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setIzinStatus('Izin')}
                      className={`p-3.5 rounded-xl border text-center transition flex flex-col items-center gap-1.5 ${
                        izinStatus === 'Izin'
                          ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-500 text-blue-800 dark:text-blue-300 shadow-xs ring-2 ring-blue-500/30'
                          : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-blue-400'
                      }`}
                    >
                      <span className="text-xl">🔵</span>
                      <span className="font-bold text-sm">Izin Mengajar</span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">Ada Keperluan / Udzur</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIzinStatus('Sakit')}
                      className={`p-3.5 rounded-xl border text-center transition flex flex-col items-center gap-1.5 ${
                        izinStatus === 'Sakit'
                          ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-500 text-amber-800 dark:text-amber-300 shadow-xs ring-2 ring-amber-500/30'
                          : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-amber-400'
                      }`}
                    >
                      <span className="text-xl">🟡</span>
                      <span className="font-bold text-sm">Sakit</span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">Kondisi Badan Tidak Fit</span>
                    </button>
                  </div>
                </div>

                {/* Alasan / Keterangan */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Alasan / Keterangan:
                  </label>
                  <textarea
                    rows={3}
                    value={izinKeterangan}
                    onChange={(e) => setIzinKeterangan(e.target.value)}
                    placeholder={izinStatus === 'Sakit' ? 'Contoh: Sakit demam tinggi sejak semalam...' : 'Contoh: Ada keperluan mendesak keluarga di luar kota...'}
                    className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none transition ${
                      izinStatus === 'Izin' ? 'focus:border-blue-500' : 'focus:border-amber-500'
                    }`}
                  />
                  {/* Quick Reason Chips (Rata Tengah) */}
                  <div className="flex flex-wrap justify-center gap-1.5 mt-2 text-center">
                    {(izinStatus === 'Sakit' 
                      ? ['Demam / Flu', 'Sakit Kepala', 'Rawat Inap / Medis', 'Kurang Sehat'] 
                      : ['Urusan Keluarga Mendesak', 'Acara Pondok / Dinas', 'Perjalanan Luar Kota', 'Tugas Mendadak']
                    ).map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setIzinKeterangan(prev => prev ? `${prev}, ${chip}` : chip)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-[11px] text-slate-700 dark:text-slate-300 rounded-lg transition active:scale-95 text-center border border-slate-200/60 dark:border-transparent"
                      >
                        + {chip}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Opsi Tunjuk Guru Pengganti (Badal) */}
                <div className="bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl p-4 space-y-3">
                  <label className="block cursor-pointer">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xl shrink-0">🎖️</span>
                        <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">Tunjuk Guru Pengganti (Badal)</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={useBadal}
                        onChange={(e) => {
                          setUseBadal(e.target.checked);
                          if (!e.target.checked) {
                            setSelectedBadalId('');
                            setSelectedBadalNama('');
                            setIsManualBadal(false);
                            setBadalSearch('');
                            setShowBadalDropdown(false);
                          }
                        }}
                        className="w-5 h-5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer shrink-0"
                      />
                    </div>
                    <p className="text-[10.5px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-snug">
                      Pilih dewan guru atau ketik nama pengganti (luar dewan guru)
                    </p>
                  </label>

                  {useBadal && (
                    <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800/50 space-y-2 animate-in fade-in duration-200">
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        Pilih atau Ketik Ustadz / Ustadzah Pengganti:
                      </label>

                      {/* Jika sudah ada yang dipilih */}
                      {selectedBadalNama ? (
                        <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 shadow-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-xs border border-emerald-300 dark:border-emerald-700/50 shrink-0">
                              {selectedBadalNama.substring(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                {selectedBadalNama}
                              </p>
                              <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                                {isManualBadal ? '✏️ Badal Manual (Luar Data Dewan Guru)' : '🎖️ Dewan Guru Terdaftar'}
                              </p>
                            </div>
                          </div>
                          <div className="flex justify-center sm:justify-end pt-1 sm:pt-0 border-t border-slate-100 dark:border-slate-800 sm:border-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBadalId('');
                                setSelectedBadalNama('');
                                setIsManualBadal(false);
                                setBadalSearch('');
                                setShowBadalDropdown(true);
                              }}
                              className="w-full sm:w-auto text-center text-xs text-rose-600 dark:text-rose-400 hover:underline font-semibold px-3 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-transparent rounded-lg transition active:scale-95 cursor-pointer"
                            >
                              Ganti / Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* Searchable Input + Dropdown */
                        <div className="space-y-1.5 relative">
                          <div className="relative">
                            <Search size={15} className="absolute left-3 top-3 text-slate-400 dark:text-slate-500" />
                            <input
                              type="text"
                              value={badalSearch}
                              onChange={(e) => {
                                setBadalSearch(e.target.value);
                                setShowBadalDropdown(true);
                              }}
                              onFocus={() => setShowBadalDropdown(true)}
                              placeholder="Ketik nama untuk mencari guru atau ketik nama baru..."
                              className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 rounded-xl text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium shadow-xs"
                            />
                          </div>

                          {/* Dropdown Hasil Pencarian & Opsi Manual */}
                          {showBadalDropdown && (
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 z-20">
                              {/* Opsi Gunakan Nama Manual */}
                              {badalSearch.trim().length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedBadalId('');
                                    setSelectedBadalNama(badalSearch.trim());
                                    setIsManualBadal(true);
                                    setShowBadalDropdown(false);
                                  }}
                                  className="w-full text-left p-2.5 hover:bg-amber-100/70 dark:hover:bg-amber-950/40 transition flex items-center gap-2 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20"
                                >
                                  <span className="text-base shrink-0">✏️</span>
                                  <div>
                                    <p className="text-xs font-bold">
                                      Gunakan &quot;{badalSearch.trim()}&quot;
                                    </p>
                                    <p className="text-[10px] text-amber-700 dark:text-amber-400/90">
                                      (Badal manual selain dewan guru: Santri Senior / Alumni / Ustadz Tamu)
                                    </p>
                                  </div>
                                </button>
                              )}

                              {/* List Dewan Guru */}
                              {listGuru
                                .filter((g) => {
                                  if (guru_nama && g.nama === guru_nama) return false;
                                  if (!badalSearch.trim()) return true;
                                  const q = badalSearch.toLowerCase();
                                  return (g.nama && g.nama.toLowerCase().includes(q)) || (g.no_hp && g.no_hp.includes(q));
                                })
                                .map((g) => (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => {
                                      setSelectedBadalId(String(g.id));
                                      setSelectedBadalNama(g.nama);
                                      setIsManualBadal(false);
                                      setShowBadalDropdown(false);
                                      setBadalSearch('');
                                    }}
                                    className="w-full text-left p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition flex items-center justify-between"
                                  >
                                    <div className="flex items-center gap-2">
                                      <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 flex items-center justify-center font-bold text-[10px]">
                                        {g.nama ? g.nama.substring(0, 2).toUpperCase() : 'U'}
                                      </div>
                                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                        {g.nama}
                                      </span>
                                    </div>
                                    {g.no_hp && (
                                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                                        {g.no_hp}
                                      </span>
                                    )}
                                  </button>
                                ))}

                              {listGuru.filter((g) => {
                                if (guru_nama && g.nama === guru_nama) return false;
                                if (!badalSearch.trim()) return true;
                                const q = badalSearch.toLowerCase();
                                return (g.nama && g.nama.toLowerCase().includes(q)) || (g.no_hp && g.no_hp.includes(q));
                              }).length === 0 && !badalSearch.trim() && (
                                <div className="p-3 text-center text-xs text-slate-500 dark:text-slate-400">
                                  Tidak ada data guru lain
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <p className="text-[10px] text-emerald-700 dark:text-emerald-300">
                        💡 Cari nama guru terdaftar, atau ketik nama santri senior/alumni jika dibadali pihak luar. Tautan absensi otomatis siap diteruskan ke badal.
                      </p>
                    </div>
                  )}
                </div>

                {/* Lampiran Foto Bukti (Opsional) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Foto Surat Dokter / Bukti (Opsional):
                  </label>
                  {izinFoto ? (
                    <div className="relative rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 max-w-xs mx-auto shadow-xs">
                      <img src={izinFoto} alt="Bukti Izin" className="w-full h-40 object-cover" />
                      <button
                        type="button"
                        onClick={() => setIzinFoto('')}
                        className="absolute top-2 right-2 p-1.5 bg-rose-600/90 text-white rounded-full text-xs shadow-md hover:scale-105 transition-transform"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-slate-300 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-700 rounded-xl cursor-pointer bg-slate-50 dark:bg-slate-950/40 transition">
                      <Camera className="w-6 h-6 text-slate-400 mb-1" />
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Pilih atau Ambil Foto Bukti</span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">JPG, PNG (Opsional)</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => {
                              if (ev.target?.result) setIzinFoto(ev.target.result as string);
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                    </label>
                  )}
                </div>

                {/* Submit Button */}
                <button
                  type="button"
                  onClick={handleIzinSubmit}
                  disabled={submittingIzin}
                  className={`w-full py-3 ${
                    izinStatus === 'Izin'
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500'
                      : 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500'
                  } disabled:opacity-50 text-white font-bold text-sm rounded-xl transition shadow-lg flex items-center justify-center gap-2 active:scale-95`}
                >
                  {submittingIzin ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Mengirim Permohonan...</span>
                    </>
                  ) : (
                    <>
                      <Send size={15} />
                      <span>Kirim Status {izinStatus}</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        ) : (
          /* TAMPILAN 2: ABSENSI SANTRI (MASUK) */
          <>
            {/* Banner Notifikasi Mode Edit Absensi */}
            {isAlreadyFilled && (
              <div className="bg-blue-50 dark:bg-blue-950/80 border border-blue-200 dark:border-blue-500/50 text-blue-900 dark:text-blue-200 p-3.5 rounded-xl text-xs shadow-xs space-y-1.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <p className="font-bold text-blue-800 dark:text-blue-300">Mode Edit / Perbarui Absensi</p>
                </div>
                <p className="text-[11px] text-blue-700 dark:text-blue-200/90 leading-relaxed">
                  Absensi kelas ini sudah pernah diisi sebelumnya. Status yang tersimpan telah dimuat otomatis dan dapat Anda sesuaikan kembali, lalu klik <strong>"Perbarui Absensi Kelas"</strong>.
                </p>
              </div>
            )}

            {/* Info Card */}
            <div className="bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-900/40 dark:to-teal-900/40 border border-emerald-200 dark:border-emerald-700/50 rounded-2xl p-4 shadow-xs text-center">
              <h2 className="text-lg font-extrabold text-emerald-900 dark:text-emerald-300 text-center">
                {jadwal.nama_kelas}
              </h2>
              <p className="text-sm text-slate-700 dark:text-slate-300 font-medium text-center mt-0.5">
                {jadwal.mata_pelajaran || 'Pengajaran Madin/Al-Qur\'an'}
              </p>
              <div className="flex flex-col items-center justify-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 mt-3 pt-2.5 border-t border-emerald-200 dark:border-emerald-800/40 font-medium text-center">
                <span className="flex items-center justify-center gap-1.5">
                  🕒 {jadwal.jam_mulai} - {jadwal.jam_selesai} WIB
                </span>
                <span className="flex items-center justify-center gap-1.5">
                  📅 {formatHariTanggalPesantren(date, jadwal.jam_mulai)}
                </span>
              </div>
            </div>

            {/* Tombol Pintasan Absen (Scan QR Kartu Langsung) */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowQuickScanModal(true);
                  setQuickScanFeedback(null);
                }}
                className="flex items-center justify-center gap-2 p-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl shadow-sm text-xs font-bold transition active:scale-95 cursor-pointer"
              >
                <QrCode size={16} /> Scan QR Kartu
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowQuickFaceModal(true);
                  setQuickFaceFeedback(null);
                  setQuickFaceStatus('idle');
                  setQuickFaceDetectResult(null);
                }}
                className="flex items-center justify-center gap-2 p-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl shadow-sm text-xs font-bold transition active:scale-95 cursor-pointer"
              >
                <Brain size={16} /> Scan Wajah AI
              </button>
            </div>

        {/* Quick Batch Select (Set Massal Sesuai Desain HP) */}
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              ⚡ Set Massal ({murid?.length || 0} Santri)
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 w-full">
            <button
              onClick={() => setAllStatus('hadir')}
              className="py-2 text-xs rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300 dark:bg-emerald-900/70 dark:hover:bg-emerald-800 dark:text-emerald-300 dark:border-emerald-700/60 font-bold transition text-center active:scale-95"
            >
              Hadir All
            </button>
            <button
              onClick={() => setAllStatus('izin')}
              className="py-2 text-xs rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 dark:bg-amber-900/70 dark:hover:bg-amber-800 dark:text-amber-300 dark:border-amber-700/60 font-bold transition text-center active:scale-95"
            >
              Izin All
            </button>
            <button
              onClick={() => setAllStatus('sakit')}
              className="py-2 text-xs rounded-xl bg-blue-100 hover:bg-blue-200 text-blue-800 border border-blue-300 dark:bg-blue-900/70 dark:hover:bg-blue-800 dark:text-blue-300 dark:border-blue-700/60 font-bold transition text-center active:scale-95"
            >
              Sakit All
            </button>
            <button
              onClick={() => setAllStatus('alpha')}
              className="py-2 text-xs rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300 dark:bg-rose-900/70 dark:hover:bg-rose-800 dark:text-rose-300 dark:border-rose-700/60 font-bold transition text-center active:scale-95"
            >
              Alpha All
            </button>
          </div>
        </div>

        {/* Student List (Grouped by Class if Multi-Class Schedule) */}
        <div className="space-y-6">
          {classNames.map((kelasNama) => {
            const listSantri = groupedMurid[kelasNama] || [];
            return (
              <div key={kelasNama} className="space-y-3">
                {isMultiClass && (
                  <div className="bg-white/90 dark:bg-slate-800/90 border border-emerald-300 dark:border-emerald-500/30 rounded-xl px-4 py-2.5 flex items-center justify-between shadow-xs sticky top-14 z-20 backdrop-blur-md">
                    <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide flex items-center gap-2">
                      <BookOpen size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      --- KELAS {kelasNama.toUpperCase()} ({listSantri.length} Santri) ---
                    </span>
                  </div>
                )}
                {listSantri.map((m: any) => {
                  globalIndexCounter++;
                  const idx = globalIndexCounter;
                  const st = kehadiran[m.murid_id] || 'hadir';
                  const fotoUrl = getFotoUrl(m.foto, m.nis);

                  return (
                    <div key={m.murid_id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-col gap-2.5 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition">
                      {/* Header Row: Foto + Nama Lengkap */}
                      <div className="flex items-start gap-3">
                        {/* Avatar / Foto Santri (Klik untuk Zoom) */}
                        <div
                          onClick={() => fotoUrl && setZoomPhoto(fotoUrl)}
                          className={`w-12 h-12 rounded-xl shrink-0 overflow-hidden border border-slate-200 dark:border-slate-700 relative mt-0.5 select-none ${fotoUrl ? 'cursor-pointer hover:opacity-90 hover:scale-105 transition-all' : ''}`}
                          title={fotoUrl ? 'Klik untuk memperbesar foto' : ''}
                        >
                          {/* Lapisan Dasar: Inisial Abjad nama santri */}
                          <div
                            className="absolute inset-0 flex items-center justify-center"
                            style={{ backgroundColor: getAvatarColor(m.nama) }}
                          >
                            <span className="text-white font-extrabold text-xs tracking-wider">{getInitials(m.nama)}</span>
                          </div>
                          {/* Lapisan Foto: Menutupi inisial jika foto valid; jika error/404, sembunyikan gambar */}
                          {fotoUrl && (
                            <img
                              src={fotoUrl}
                              alt={m.nama}
                              className="absolute inset-0 w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.opacity = '0';
                                e.currentTarget.style.display = 'none';
                                e.currentTarget.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                              }}
                            />
                          )}
                        </div>

                        {/* Nama Santri (Maksimal 2 Baris) */}
                        <div className="flex-1 min-w-0">
                          <h3 className="font-extrabold text-sm text-slate-800 dark:text-slate-100 leading-snug line-clamp-2">
                            <span className="text-slate-500 dark:text-slate-400 font-semibold text-xs mr-1">{idx}.</span>
                            {m.nama}
                          </h3>
                        </div>
                      </div>

                      {/* Input Nama Panggilan — Baris tersendiri, rata kiri sejajar NIS & Alamat */}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 font-medium">Panggilan:</span>
                        <input
                          type="text"
                          placeholder="Panggilan..."
                          value={m.nama_panggilan || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setData((prev: any) => ({
                              ...prev,
                              murid: (prev.murid || []).map((item: any) =>
                                item.murid_id === m.murid_id ? { ...item, nama_panggilan: val } : item
                              )
                            }));
                          }}
                          className="flex-1 px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 font-bold text-emerald-700 dark:text-emerald-300 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition"
                        />
                      </div>

                      {/* Info Detail: NIS, Wali & Alamat */}
                      <div className="space-y-1 pt-0.5 text-xs">
                        {/* NIS & Wali dalam Satu Baris */}
                        <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-mono text-slate-500 dark:text-slate-400">NIS: <strong className="text-slate-800 dark:text-slate-200">{m.nis || '-'}</strong></span>
                          <span className="text-slate-300 dark:text-slate-600">•</span>
                          <div className="flex items-center gap-1 text-slate-500 dark:text-slate-400 truncate">
                            <User size={11} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>Wali: <strong className="text-slate-800 dark:text-slate-200">{m.nama_wali || '-'}</strong></span>
                          </div>
                        </div>

                        {/* Alamat Maksimal 2 Baris */}
                        <div className="flex items-start gap-1 text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                          <MapPin size={12} className="shrink-0 text-teal-600 dark:text-teal-400 mt-0.5" />
                          <span className="line-clamp-2" title={m.alamat}>
                            Alamat: <span className="text-slate-700 dark:text-slate-300">{m.alamat || '-'}</span>
                          </span>
                        </div>
                      </div>

                      {/* Status Options Buttons */}
                      <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                        {[
                          { id: 'hadir', label: 'Hadir', bgActive: 'bg-emerald-600 text-white font-bold shadow-md shadow-emerald-600/30', bgInactive: 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:text-slate-200' },
                          { id: 'izin', label: 'Izin', bgActive: 'bg-amber-600 text-white font-bold shadow-md shadow-amber-600/30', bgInactive: 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:text-slate-200' },
                          { id: 'sakit', label: 'Sakit', bgActive: 'bg-blue-600 text-white font-bold shadow-md shadow-blue-600/30', bgInactive: 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:text-slate-200' },
                          { id: 'alpha', label: 'Alpha', bgActive: 'bg-rose-600 text-white font-bold shadow-md shadow-rose-600/30', bgInactive: 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:text-slate-200' }
                        ].map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setKehadiran(prev => ({ ...prev, [m.murid_id]: opt.id }))}
                            className={`py-2 text-xs rounded-xl transition text-center font-medium ${st === opt.id ? opt.bgActive : opt.bgInactive}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {/* Catatan / Keterangan (hanya jika bukan Hadir) */}
                      {st !== 'hadir' && (
                        <input
                          type="text"
                          placeholder="Catatan (alasan izin/sakit/keterangan)..."
                          value={m.keterangan || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setData((prev: any) => ({
                              ...prev,
                              murid: (prev.murid || []).map((item: any) =>
                                item.murid_id === m.murid_id ? { ...item, keterangan: val } : item
                              )
                            }));
                          }}
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition"
                        />
                      )}
                    </div>

                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Floating Submit Button (Khusus Mode Masuk/Absen Santri) */}
        <div className="fixed bottom-0 left-0 right-0 p-4 bg-white/95 dark:bg-slate-950/90 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 z-30 rounded-t-3xl shadow-[0_-5px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_-5px_20px_rgba(0,0,0,0.5)] transition-colors">
          <div className="max-w-2xl mx-auto">
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-bold py-3.5 rounded-xl shadow-lg transition flex items-center justify-center gap-2 text-base active:scale-[0.99]"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" /> Menyimpan Absensi...
                </>
              ) : (
                <>
                  <Send className="w-5 h-5" /> {isAlreadyFilled ? 'Perbarui Absensi Kelas' : 'Simpan Absensi Kelas'}
                </>
              )}
            </button>
          </div>
        </div>
        </>
        )}
      </main>

      {/* Modal Zoom Foto Santri */}
      {zoomPhoto && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm cursor-zoom-out" onClick={() => setZoomPhoto(null)}>
          <div className="relative max-w-2xl max-h-[90vh] flex items-center justify-center animate-in zoom-in duration-200">
            <img src={zoomPhoto} alt="Zoomed Santri" className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl border border-slate-700" />
            <button className="absolute -top-3 -right-3 bg-white text-black rounded-full w-8 h-8 flex items-center justify-center font-bold hover:scale-110 transition-transform">
              <X size={18} />
            </button>
          </div>
        </div>
      )}

      {/* Modal Pop-up Gagal Absensi / Peringatan Jarak & GPS */}
      {showErrorModal && error && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-500/70 rounded-3xl p-6 max-w-md w-full text-center shadow-2xl space-y-4 my-auto animate-in zoom-in-95 duration-200">
            {/* Alert Icon */}
            <div className="w-16 h-16 bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 rounded-full flex items-center justify-center mx-auto border border-rose-300 dark:border-rose-500/40">
              <AlertCircle size={36} />
            </div>

            <div>
              <h3 className="text-lg font-extrabold text-rose-700 dark:text-rose-300 mb-1.5">
                {error.toLowerCase().includes('jarak') || error.toLowerCase().includes('radius')
                  ? 'Absensi Ditolak (Di Luar Radius)'
                  : error.toLowerCase().includes('gps') || error.toLowerCase().includes('lokasi')
                  ? 'Izin Lokasi (GPS) Diperlukan'
                  : error.toLowerCase().includes('koneksi') || error.toLowerCase().includes('internet') || error.toLowerCase().includes('fetch')
                  ? 'Koneksi Internet Terputus'
                  : 'Gagal Menyimpan Absensi'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-sm mx-auto">
                {error}
              </p>
            </div>

            <div className="space-y-2 pt-2">
              {(error.toLowerCase().includes('koneksi') || error.toLowerCase().includes('internet') || error.toLowerCase().includes('fetch')) && (
                <button
                  type="button"
                  onClick={() => {
                    setShowErrorModal(false);
                    handleSubmit();
                  }}
                  disabled={submitting}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={14} className={submitting ? 'animate-spin' : ''} />
                  <span>Coba Simpan Lagi</span>
                </button>
              )}
              {(error.toLowerCase().includes('gps') || error.toLowerCase().includes('lokasi') || error.toLowerCase().includes('jarak')) && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowErrorModal(false);
                      requestGpsPermission();
                    }}
                    disabled={detectingGps}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 shadow-md disabled:opacity-50"
                  >
                    {detectingGps ? (
                      <><Loader2 size={14} className="animate-spin" /> Mendeteksi GPS...</>
                    ) : (
                      <><MapPin size={14} /> Cek Ulang GPS</>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowErrorModal(false);
                      setShowGpsModal(true);
                    }}
                    className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 active:scale-95 text-amber-700 dark:text-amber-300 font-bold text-xs rounded-xl border border-amber-300 dark:border-amber-500/40 transition flex items-center justify-center gap-1.5"
                  >
                    <HelpCircle size={14} /> Panduan Buka Izin GPS
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setShowErrorModal(false)}
                className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 active:scale-95 text-slate-700 dark:text-slate-300 font-semibold text-xs rounded-xl transition border border-slate-200 dark:border-transparent"
              >
                Tutup Pemberitahuan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pemberitahuan Sukses & Form Notifikasi WA */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl p-5 max-w-md w-full text-center shadow-2xl space-y-4 my-auto">
            {/* Animated Draw & Erase Success Checkmark & Circle */}
            <div className="w-20 h-20 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-4 border border-emerald-300 dark:border-emerald-500/40 relative">
              <svg className="w-11 h-11" viewBox="0 0 50 50">
                <style>{`
                  @keyframes drawAndEraseCircle {
                    0% { stroke-dashoffset: 140; opacity: 0; }
                    8% { opacity: 1; }
                    42%, 68% { stroke-dashoffset: 0; opacity: 1; }
                    92% { opacity: 1; }
                    100% { stroke-dashoffset: -140; opacity: 0; }
                  }
                  @keyframes drawAndEraseCheck {
                    0% { stroke-dashoffset: 42; opacity: 0; }
                    8% { opacity: 1; }
                    42%, 68% { stroke-dashoffset: 0; opacity: 1; }
                    92% { opacity: 1; }
                    100% { stroke-dashoffset: -42; opacity: 0; }
                  }
                `}</style>
                <circle cx="25" cy="25" r="22" stroke="currentColor" strokeWidth="2.5" fill="none" opacity="0.15" />
                <circle
                  cx="25"
                  cy="25"
                  r="22"
                  stroke="currentColor"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  fill="none"
                  className="animate-draw-erase-circle"
                  style={{
                    strokeDasharray: 140,
                    strokeDashoffset: 140,
                    transformOrigin: 'center',
                    transform: 'rotate(-90deg)',
                    animation: 'drawAndEraseCircle 2.4s cubic-bezier(0.65, 0, 0.35, 1) infinite',
                  }}
                />
                <path
                  d="M14 26 L22 34 L36 18"
                  stroke="currentColor"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  className="animate-draw-erase-check"
                  style={{
                    strokeDasharray: 42,
                    strokeDashoffset: 42,
                    animation: 'drawAndEraseCheck 2.4s cubic-bezier(0.65, 0, 0.35, 1) infinite',
                  }}
                />
              </svg>
            </div>

            {/* Arabic & Main Title */}
            <div>
              <p className="text-2xl font-serif text-emerald-700 dark:text-emerald-400 font-bold mb-1 tracking-wide">
                الحمد لله
              </p>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">Absensi Berhasil Disimpan!</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                Data presensi kelas <strong>{jadwal?.nama_kelas || 'Madin/Al-Qur\'an'}</strong> telah tersimpan di sistem.
              </p>
            </div>
            <div id="quick-camera-section" className="bg-slate-50 dark:bg-slate-950/80 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-3 text-left">
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                  <Camera size={16} className="text-emerald-600 dark:text-emerald-400 animate-pulse" />
                  Foto Kehadiran Kelas/Kamar (Opsional)
                </label>
                <p className="text-[10.5px] text-emerald-700 dark:text-emerald-400/80 font-medium mt-1 flex items-center gap-1">
                  ⚡ Diproses langsung di HP (Tanpa Beban Server)
                </p>
              </div>

              {/* Camera live view */}
              {showCamera && (
                <div className="rounded-2xl overflow-hidden border-2 border-emerald-500 bg-black relative mb-3">
                  {/* Camera toolbar */}
                  <div className="flex justify-between items-center bg-slate-900 px-3 py-2 flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${facingMode === 'environment' ? 'bg-emerald-400' : 'bg-blue-400'}`} />
                      <span className="text-xs font-semibold text-slate-300">
                        {facingMode === 'environment' ? '📷 Kamera Belakang' : '🤳 Kamera Depan'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCameraOrientation(prev => prev === 'portrait' ? 'landscape' : 'portrait')}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-xl transition"
                      >
                        <span>{cameraOrientation === 'portrait' ? '📱 Potret' : '🌅 Lanskap'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={switchCamera}
                        disabled={isSwitchingCamera}
                        className="bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-xl transition"
                      >
                        <SwitchCamera size={15} className={isSwitchingCamera ? 'animate-spin' : ''} />
                        <span className="hidden sm:inline">Ganti</span>
                      </button>
                      <button
                        type="button"
                        onClick={closeCamera}
                        className="bg-rose-600 p-1 rounded-lg text-white"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Video preview */}
                  <div className="relative min-h-[220px] bg-black">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`w-full object-cover ${cameraOrientation === 'portrait' ? 'aspect-[3/4] max-h-[380px]' : 'aspect-[4/3] max-h-[300px]'}`}
                    />
                  </div>

                  <div className="flex justify-center bg-slate-900 py-2.5 px-4">
                    <button
                      type="button"
                      onClick={capturePhoto}
                      className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-6 py-2 rounded-full shadow-lg transition flex items-center gap-2 text-xs"
                    >
                      <Camera size={16} /> Ambil Foto
                    </button>
                  </div>
                </div>
              )}

              <canvas ref={canvasRef} className="hidden" />

              {/* Buttons bertumpuk di HP agar lega, berdampingan di sm ke atas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                {!showCamera ? (
                  <button
                    type="button"
                    onClick={openCamera}
                    className="w-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/80 dark:text-emerald-300 font-bold py-3 rounded-xl border border-emerald-300 dark:border-emerald-700/50 text-xs transition flex items-center justify-center gap-2 shadow-xs"
                  >
                    <Camera size={16} />
                    {photoUrl ? 'Ambil Ulang' : 'Buka Kamera'}
                  </button>
                ) : (
                  <div className="w-full" />
                )}

                <div className="w-full">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                    id="quick-presence-photo-input"
                  />
                  <label
                    htmlFor="quick-presence-photo-input"
                    className="w-full cursor-pointer bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs transition flex items-center justify-center gap-2 text-center block shadow-xs"
                  >
                    <ImageIcon size={16} /> Upload File
                  </label>
                </div>
              </div>

              {photoUrl && (
                <div className="mt-2.5 relative w-full h-44 rounded-xl overflow-hidden border-2 border-emerald-500/80 shadow-md">
                  <img src={photoUrl} alt="Preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="absolute top-2 right-2 bg-rose-600 hover:bg-rose-700 text-white rounded-full p-1 shadow-md w-7 h-7 flex items-center justify-center"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium text-center">
                {photoUrl
                  ? 'Foto siap dilampirkan langsung ke WhatsApp saat Anda menekan tombol kirim.'
                  : 'Ambil foto dari kamera atau pilih gambar dari galeri untuk dilampirkan ke pesan WhatsApp.'}
              </p>
            </div>

            {/* Action Buttons */}
            {copiedWa && (
              <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-500/50 rounded-xl text-[11px] text-emerald-800 dark:text-emerald-200 flex items-center gap-2 animate-in fade-in">
                <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span><strong>Teks laporan otomatis tersalin!</strong> Jika di WhatsApp kolom chat belum terisi (misal di iPhone), silakan langsung <strong>Tempel / Paste</strong>.</span>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                onClick={handleShareToWA}
                type="button"
                className="w-full bg-[#128C7E] hover:bg-[#075E54] text-white px-4 py-3 rounded-xl font-bold text-xs sm:text-sm transition shadow-md text-center active:scale-95"
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <Send size={15} className="shrink-0" />
                  <span>{photoUrl ? 'Kirim Laporan & Foto ke Grup WA' : 'Kirim Ringkasan Laporan ke Grup WA'}</span>
                </span>
              </button>

              <button
                onClick={copyReportText}
                type="button"
                className={`w-full py-2.5 px-3 rounded-xl font-bold text-xs transition-all text-center border ${
                  copiedWa
                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-900/60 dark:text-emerald-200 dark:border-emerald-500/60'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-750 dark:text-slate-300 dark:border-slate-700'
                }`}
              >
                <span className="inline-flex items-center justify-center gap-1.5">
                  {copiedWa ? <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> : <Copy size={14} className="shrink-0" />}
                  <span>{copiedWa ? '✅ Teks Berhasil Disalin! (Tinggal Paste di WA)' : 'Salin Teks Laporan (Untuk iPhone / Cadangan)'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const listMurid: any[] = data?.murid || [];
                  const hasUnusual = listMurid.some(m => ['sakit', 'izin', 'alpha'].includes(kehadiran[m.murid_id]));
                  setWaliFilterStatus(hasUnusual ? 'unusual' : 'all');
                  setShowWaliModal(true);
                }}
                className="w-full bg-[#25D366] hover:bg-[#1DA851] text-white px-4 py-3 rounded-xl font-bold text-xs transition shadow-md flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
              >
                <MessageCircle size={15} /> Lanjut Kirim Pesan WA Wali Murid
              </button>

              <div ref={successBottomRef} className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => setShowSuccessModal(false)}
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs border border-slate-200 dark:border-slate-700 transition"
                >
                  ✏️ Edit Absensi
                </button>
                <button
                  onClick={() => {
                    setShowSuccessModal(false);
                    if (typeof window !== 'undefined' && window.opener) {
                      window.close();
                    } else {
                      router.push('/dashboard/absen');
                    }
                  }}
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-emerald-700 dark:text-emerald-400 font-bold rounded-xl text-xs border border-slate-200 dark:border-slate-700 transition"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Kirim Pesan WA Wali Murid Terpadu */}
      {showWaliModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 w-full max-w-xl rounded-3xl p-5 sm:p-6 shadow-2xl flex flex-col max-h-[90vh]">
            {/* Header Modal */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <MessageCircle size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base leading-tight text-slate-800 dark:text-slate-100">
                    Kirim Pesan WA ke Wali Murid
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {data?.jadwal?.nama_kelas || 'Kelas'} {data?.jadwal?.mata_pelajaran ? `• ${data.jadwal.mata_pelajaran}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWaliModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Filter Tabs */}
            {(() => {
              const allList: any[] = data?.murid || [];
              const countSakit = allList.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'sakit').length;
              const countIzin = allList.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'izin').length;
              const countAlpha = allList.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'alpha').length;
              const countUnusual = countSakit + countIzin + countAlpha;
              const countHadir = allList.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'hadir').length;

              return (
                <div className="space-y-3 shrink-0">
                  {/* Filter Pills */}
                  <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
                    <button
                      type="button"
                      onClick={() => setWaliFilterStatus('unusual')}
                      className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap shrink-0 flex items-center gap-1 ${
                        waliFilterStatus === 'unusual'
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      <AlertTriangle size={13} />
                      <span>Perlu Dihubungi ({countUnusual})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaliFilterStatus('all')}
                      className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap shrink-0 ${
                        waliFilterStatus === 'all'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      Semua ({allList.length})
                    </button>
                    {countAlpha > 0 && (
                      <button
                        type="button"
                        onClick={() => setWaliFilterStatus('alpha')}
                        className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap shrink-0 ${
                          waliFilterStatus === 'alpha'
                            ? 'bg-red-600 text-white shadow-xs'
                            : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                        }`}
                      >
                        Alpha ({countAlpha})
                      </button>
                    )}
                    {countSakit > 0 && (
                      <button
                        type="button"
                        onClick={() => setWaliFilterStatus('sakit')}
                        className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap shrink-0 ${
                          waliFilterStatus === 'sakit'
                            ? 'bg-amber-600 text-white shadow-xs'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                        }`}
                      >
                        Sakit ({countSakit})
                      </button>
                    )}
                    {countIzin > 0 && (
                      <button
                        type="button"
                        onClick={() => setWaliFilterStatus('izin')}
                        className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap shrink-0 ${
                          waliFilterStatus === 'izin'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400'
                        }`}
                      >
                        Izin ({countIzin})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setWaliFilterStatus('hadir')}
                      className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap shrink-0 ${
                        waliFilterStatus === 'hadir'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Hadir ({countHadir})
                    </button>
                  </div>

                  {/* Search input */}
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Cari santri atau wali murid..."
                      value={waliSearch}
                      onChange={(e) => setWaliSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              );
            })()}

            {/* List Santri */}
            {(() => {
              const allList: any[] = data?.murid || [];
              const filteredList = allList.filter(m => {
                const st = kehadiran[m.murid_id] || 'hadir';
                if (waliFilterStatus === 'unusual' && !['sakit', 'izin', 'alpha'].includes(st)) return false;
                if (waliFilterStatus === 'sakit' && st !== 'sakit') return false;
                if (waliFilterStatus === 'izin' && st !== 'izin') return false;
                if (waliFilterStatus === 'alpha' && st !== 'alpha') return false;
                if (waliFilterStatus === 'hadir' && st !== 'hadir') return false;

                if (waliSearch.trim()) {
                  const q = waliSearch.toLowerCase();
                  const matchName = (m.nama || '').toLowerCase().includes(q);
                  const matchNick = (m.nama_panggilan || '').toLowerCase().includes(q);
                  const matchWali = (m.nama_wali || '').toLowerCase().includes(q);
                  return matchName || matchNick || matchWali;
                }
                return true;
              });

              if (filteredList.length === 0) {
                return (
                  <div className="py-10 text-center flex-1 flex flex-col items-center justify-center">
                    <CheckCircle2 size={36} className="text-emerald-500/50 mb-2" />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {waliFilterStatus === 'unusual' ? 'Alhamdulillah, tidak ada santri yang berhalangan (Sakit/Izin/Alpha).' : 'Tidak ada santri yang sesuai filter.'}
                    </p>
                  </div>
                );
              }

              return (
                <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 mt-2 min-h-[220px]">
                  {filteredList.map((m) => {
                    const st = kehadiran[m.murid_id] || 'hadir';
                    const hasPhone = !!(m.no_wali || m.no_hp);
                    const isSent = !!sentWaliIds[m.murid_id];

                    return (
                      <div
                        key={m.murid_id}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col gap-2.5 hover:border-emerald-300 dark:hover:border-emerald-700 transition"
                      >
                        {/* Info Santri & Wali (Lebar Penuh, Tidak Terpotong) */}
                        <div className="flex items-start gap-2.5 min-w-0 w-full">
                          {/* Avatar / Foto */}
                          <div
                            className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0 overflow-hidden mt-0.5"
                            style={{ backgroundColor: getAvatarColor(m.nama) }}
                          >
                            {m.foto && m.foto !== '-' ? (
                              <img
                                src={getFotoUrl(m.foto, m.nis)}
                                alt={m.nama}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                            ) : (
                              getInitials(m.nama)
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs text-slate-800 dark:text-slate-100 break-words">
                                {m.nama_panggilan ? `${m.nama} [${m.nama_panggilan}]` : m.nama}
                              </span>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider shrink-0 ${
                                  st === 'sakit'
                                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'
                                    : st === 'izin'
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
                                    : st === 'alpha'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300'
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
                                }`}
                              >
                                {st}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 break-words">
                              Wali: <span className="font-semibold text-slate-700 dark:text-slate-200">{m.nama_wali || '-'}</span>
                              {hasPhone && <span className="text-[10px] text-slate-400 ml-1.5 font-normal">({m.no_wali || m.no_hp})</span>}
                            </p>
                            {m.keterangan && (
                              <p className="text-[10px] text-amber-600 dark:text-amber-400 italic break-words mt-0.5">
                                Catatan: {m.keterangan}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Tombol Kirim WA - Baris Tersendiri di Bawah Nama Wali */}
                        <div className="w-full pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60">
                          {hasPhone ? (
                            <button
                              type="button"
                              onClick={() => handleSendSingleWaliWa(m)}
                              className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 active:scale-[0.98] shadow-xs cursor-pointer ${
                                isSent
                                  ? 'bg-emerald-100 text-emerald-700 border border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-300 dark:border-emerald-700'
                                  : 'bg-[#25D366] hover:bg-[#1DA851] text-white shadow-emerald-500/20'
                              }`}
                            >
                              <MessageCircle size={14} />
                              <span>{isSent ? 'Terkirim ✓' : 'Kirim WA'}</span>
                            </button>
                          ) : (
                            <div className="w-full py-1.5 text-center text-[10px] text-slate-400 dark:text-slate-500 italic bg-slate-100 dark:bg-slate-800 rounded-lg">
                              No. WA Kosong
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* Footer Modal */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-slate-400">
                Pesan terisi otomatis sesuai status absensi
              </span>
              <button
                type="button"
                onClick={() => setShowWaliModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Scan QR Kartu Santri Langsung (Khusus Halaman Pintasan) */}
      {showQuickScanModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 w-full max-w-md rounded-3xl p-4 sm:p-5 shadow-2xl flex flex-col max-h-[90vh] overflow-y-auto overflow-x-hidden min-w-0">
            {/* Header Modal */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-2 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <QrCode size={20} />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white leading-tight">
                    Scan QR Kartu Santri
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {data?.jadwal?.nama_kelas || data?.jadwal?.kelas_nama || 'Kelas'} • Langsung Hadir Otomatis
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopQuickScanner();
                  setShowQuickScanModal(false);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                aria-label="Tutup Scan"
              >
                <X size={20} />
              </button>
            </div>

            {/* Statistik Kehadiran Terkini */}
            {(() => {
              const listMurid: any[] = data?.murid || [];
              const hadirCount = listMurid.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'hadir').length;
              const totalCount = listMurid.length;
              return (
                <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 px-3 py-2 sm:p-2.5 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 text-xs mb-1.5 shrink-0">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Progres Kehadiran:
                  </span>
                  <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                    {hadirCount} / {totalCount} Santri Hadir
                  </span>
                </div>
              );
            })()}

            {/* Area Scanner / Tombol Mulai Scan */}
            <div className="space-y-2 mt-0.5 mb-2">
              {!isQuickScanning ? (
                <div className="text-center py-6 px-4 bg-emerald-50/50 dark:bg-emerald-950/20 border-2 border-dashed border-emerald-200 dark:border-emerald-800/50 rounded-2xl space-y-4">
                  <div className="w-16 h-16 mx-auto bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center shadow-inner">
                    <Camera size={32} />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                      Kamera Scanner Belum Aktif
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto">
                      Arahkan kamera ke QR / Barcode kartu santri untuk mencatat kehadiran secara langsung dan cepat.
                    </p>
                  </div>
                  <button
                    ref={quickScanBtnRef}
                    type="button"
                    onClick={() => startQuickScanner()}
                    className="w-full sm:w-auto px-8 py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-sm rounded-xl shadow-md transition-all active:scale-95 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Camera size={18} /> Mulai Scan QR Sekarang
                  </button>
                </div>
              ) : (
                <div className="animate-in zoom-in-95 duration-150 space-y-2">
                  {/* Baris Header / Kontrol Kamera (Kedua Ujung Atas & Bawah Dibuat Rounded Seragam) */}
                  <div className="flex items-center justify-between bg-slate-900 border border-emerald-500/30 text-white px-3.5 py-2 sm:py-2.5 rounded-2xl shadow-sm">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <Camera size={15} className="text-red-400 animate-pulse" />
                      Arahkan ke Kartu Santri
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={switchQuickFacing}
                        title={quickFacingMode === 'environment' ? 'Ganti ke Kamera Depan' : 'Ganti ke Kamera Belakang'}
                        aria-label="Ganti Kamera"
                        className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center justify-center transition cursor-pointer"
                      >
                        <SwitchCamera size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={stopQuickScanner}
                        className="p-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition cursor-pointer"
                        title="Hentikan Kamera"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Area Layar Kamera Seragam & Elegan: Keempat Sudut Melengkung (rounded-2xl) */}
                  <div className="relative overflow-hidden rounded-2xl border-2 border-emerald-500 shadow-md bg-black h-[280px] sm:h-[300px] w-full flex items-center justify-center">
                    {/* Keterangan Kamera Depan / Belakang Mengambang Elegan di Atas Layar Kamera */}
                    <div className="absolute top-2.5 z-20 px-3 py-1 bg-slate-900/85 backdrop-blur-md rounded-full border border-emerald-500/40 flex items-center gap-1.5 shadow-md pointer-events-none">
                      <span className={`w-2 h-2 rounded-full ${quickFacingMode === 'user' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
                      <span className="text-[11px] font-semibold text-slate-200">
                        {quickFacingMode === 'user' ? '🤳 Kamera Depan' : '📷 Kamera Belakang'}
                      </span>
                    </div>

                    <div id="quick-qr-reader" className="w-full h-full border-none !max-w-full overflow-hidden flex items-center justify-center [&_video]:!w-full [&_video]:!h-full [&_video]:!object-cover [&_video]:!max-w-full [&>div]:!w-full [&>div]:!h-full [&>div]:!max-w-full [&_canvas]:!hidden" />
                  </div>
                </div>
              )}

              {/* Banner Feedback Scan */}
              {quickScanFeedback && (
                <div className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2.5 animate-in slide-in-from-top-2 duration-150 ${
                  quickScanFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                }`}>
                  {quickScanFeedback.type === 'success' ? (
                    <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  )}
                  <div className="leading-tight">
                    {quickScanFeedback.name && (
                      <span className="font-extrabold block text-sm">{quickScanFeedback.name}</span>
                    )}
                    <span>{quickScanFeedback.message}</span>
                  </div>
                </div>
              )}

              {/* Daftar Santri Ter-scan Terakhir */}
              {quickRecentScans.length > 0 && (
                <div className="space-y-2 pt-1">
                  <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Sparkles size={13} className="text-emerald-500" />
                    Santri Berhasil Diabsen ({quickRecentScans.length}):
                  </h5>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {quickRecentScans.map((item, idx) => (
                      <div
                        key={item.id + '-' + idx}
                        className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 text-xs"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <Check size={14} className="text-emerald-500 shrink-0" />
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {item.nama}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                          {item.time}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Modal */}
            <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  stopQuickScanner();
                  setShowQuickScanModal(false);
                }}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
              >
                Selesai &amp; Kembali ke Daftar Santri
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Scan Wajah AI (Face AI) Langsung (Khusus Halaman Pintasan) */}
      {showQuickFaceModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 w-full max-w-md rounded-3xl p-4 sm:p-5 shadow-2xl flex flex-col max-h-[90vh] overflow-y-auto overflow-x-hidden min-w-0">
            {/* Header Modal */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-2 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                  <Brain size={20} />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white leading-tight">
                    Scan Wajah AI (Face AI)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {data?.jadwal?.nama_kelas || data?.jadwal?.kelas_nama || 'Kelas'} • Langsung Hadir Otomatis
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopQuickFaceScanner();
                  setShowQuickFaceModal(false);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                aria-label="Tutup Scan Wajah"
              >
                <X size={20} />
              </button>
            </div>

            {/* Statistik Kehadiran Terkini */}
            {(() => {
              const listMurid: any[] = data?.murid || [];
              const hadirCount = listMurid.filter(m => (kehadiran[m.murid_id] || 'hadir') === 'hadir').length;
              const totalCount = listMurid.length;
              return (
                <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 px-3 py-2 sm:p-2.5 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 text-xs mb-1.5 shrink-0">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    Progres Kehadiran:
                  </span>
                  <span className="font-extrabold text-purple-600 dark:text-purple-400">
                    {hadirCount} / {totalCount} Santri Hadir
                  </span>
                </div>
              );
            })()}

            {/* Area Scanner / Tombol Mulai Scan */}
            <div className="space-y-2 mt-0.5 mb-2">
              {quickFaceStatus === 'idle' ? (
                <div className="text-center py-6 px-4 bg-purple-50/50 dark:bg-purple-950/20 border-2 border-dashed border-purple-200 dark:border-purple-800/50 rounded-2xl space-y-4">
                  <div className="w-16 h-16 mx-auto bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 rounded-2xl flex items-center justify-center shadow-inner">
                    <Brain size={32} />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                      Kamera Face AI Belum Aktif
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs mx-auto">
                      Arahkan kamera ke wajah santri untuk mendeteksi identitas dan mencatat kehadiran otomatis dengan AI.
                    </p>
                  </div>
                  <button
                    ref={quickFaceScanBtnRef}
                    type="button"
                    onClick={() => startQuickFaceScanner()}
                    className="w-full sm:w-auto px-8 py-3.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-bold text-sm rounded-xl shadow-md transition-all active:scale-95 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Brain size={18} /> Mulai Scan Wajah Sekarang
                  </button>
                </div>
              ) : (
                <div className="space-y-2 animate-in zoom-in-95 duration-150">
                  {/* Baris Header / Kontrol Kamera (Kedua Ujung Atas & Bawah Dibuat Rounded Seragam) */}
                  <div className="flex items-center justify-between bg-slate-900 border border-purple-500/30 text-white px-3.5 py-2 sm:py-2.5 rounded-2xl shadow-sm">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <Brain size={15} className="text-purple-400 animate-pulse" />
                      Arahkan ke Wajah Santri
                    </span>
                    <div className="flex items-center gap-1.5">
                      {/* Tombol Ganti Kamera — Ikon saja tanpa teks di HP */}
                      <button
                        type="button"
                        onClick={switchQuickFaceCamera}
                        disabled={quickFaceIsSwitching}
                        title={quickFaceCamMode === 'user' ? 'Ganti ke Kamera Belakang' : 'Ganti ke Kamera Depan'}
                        aria-label="Ganti Kamera"
                        className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center justify-center transition cursor-pointer disabled:opacity-50"
                      >
                        <SwitchCamera size={16} className={quickFaceIsSwitching ? 'animate-spin' : ''} />
                      </button>
                      <button
                        type="button"
                        onClick={() => stopQuickFaceScanner(true)}
                        className="p-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition cursor-pointer"
                        title="Hentikan Kamera"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Area Layar Kamera Seragam & Elegan: Keempat Sudut Melengkung (rounded-2xl) */}
                  <div className="relative overflow-hidden rounded-2xl border-2 border-purple-500 shadow-md bg-black h-[280px] sm:h-[300px] w-full flex items-center justify-center">
                    {/* Keterangan Kamera Depan / Belakang Mengambang Elegan */}
                    <div className="absolute top-2.5 z-20 px-3 py-1 bg-slate-900/85 backdrop-blur-md rounded-full border border-purple-500/40 flex items-center gap-1.5 shadow-md pointer-events-none">
                      <span className={`w-2 h-2 rounded-full ${quickFaceCamMode === 'user' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
                      <span className="text-[11px] font-semibold text-slate-200">
                        {quickFaceCamMode === 'user' ? '🤳 Kamera Depan' : '📷 Kamera Belakang'}
                      </span>
                    </div>

                    {/* Status loading AI / Error */}
                    {(quickFaceStatus === 'loading-models' || quickFaceStatus === 'loading-db') && (
                      <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/85 backdrop-blur-sm gap-2.5 p-4 text-center">
                        <Loader2 size={24} className="text-purple-400 animate-spin" />
                        <span className="text-xs text-slate-200 font-medium">{quickFaceStatusMsg}</span>
                      </div>
                    )}
                    {quickFaceStatus === 'error' && (
                      <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-rose-950/90 backdrop-blur-sm gap-2 p-4 text-center">
                        <AlertCircle size={24} className="text-rose-400" />
                        <span className="text-xs text-rose-200 font-medium">{quickFaceStatusMsg}</span>
                      </div>
                    )}

                    {quickFaceStatus === 'scanning' && (
                      <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
                        <div className="w-40 h-52 sm:w-44 sm:h-56 rounded-2xl border-2 border-purple-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                      </div>
                    )}
                    <video
                      ref={quickFaceVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                      style={{ transform: quickFaceCamMode === 'user' ? 'scaleX(-1)' : 'none' }}
                    />
                  </div>

                  {quickFaceStatus === 'scanning' && (
                    <div className="text-center pt-1">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {quickFaceStatusMsg}
                      </p>
                    </div>
                  )}

                  {/* Dialog Konfirmasi Deteksi Wajah */}
                  {quickFaceStatus === 'detected' && quickFaceDetectResult && (
                    <div className="p-4 bg-gradient-to-b from-slate-900 to-slate-950 border-2 border-purple-500 rounded-2xl text-center space-y-3 animate-in zoom-in-95 duration-150">
                      <div className="w-12 h-12 mx-auto rounded-full bg-purple-600/30 text-purple-400 flex items-center justify-center border border-purple-400/40">
                        <ScanFace size={26} />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                          Wajah Teridentifikasi
                        </span>
                        <h4 className="font-extrabold text-base text-white mt-0.5">
                          {quickFaceDetectResult.nama}
                        </h4>
                        <p className="text-xs text-purple-200 mt-1">
                          Tingkat Kemiripan: <strong className="text-amber-300">{quickFaceDetectResult.score}%</strong>
                        </p>
                      </div>
                      <p className="text-xs text-slate-300">
                        Apakah ini santri yang bersangkutan?
                      </p>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={rejectQuickFaceAndRescan}
                          className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer"
                        >
                          Bukan
                        </button>
                        <button
                          type="button"
                          onClick={confirmQuickFaceAbsen}
                          disabled={quickFaceConfirmPending}
                          className="py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition shadow-md cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          {quickFaceConfirmPending ? (
                            <>
                              <Loader2 size={14} className="animate-spin" /> Menyimpan...
                            </>
                          ) : (
                            <>
                              <Check size={14} /> Benar (Hadir)
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Banner Feedback Scan */}
              {quickFaceFeedback && (
                <div className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2.5 animate-in slide-in-from-top-2 duration-150 ${
                  quickFaceFeedback.type === 'success'
                    ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-300 dark:border-purple-800 text-purple-800 dark:text-purple-200'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                }`}>
                  {quickFaceFeedback.type === 'success' ? (
                    <CheckCircle2 size={18} className="text-purple-600 dark:text-purple-400 shrink-0" />
                  ) : (
                    <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  )}
                  <div className="leading-tight">
                    {quickFaceFeedback.name && (
                      <span className="font-extrabold block text-sm">{quickFaceFeedback.name}</span>
                    )}
                    <span>{quickFaceFeedback.message}</span>
                  </div>
                </div>
              )}

              {/* Daftar Santri Ter-scan Terakhir */}
              {quickFaceRecentScans.length > 0 && (
                <div className="space-y-2 pt-1">
                  <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Sparkles size={13} className="text-purple-500" />
                    Santri Berhasil Diabsen ({quickFaceRecentScans.length}):
                  </h5>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {quickFaceRecentScans.map((item, idx) => (
                      <div
                        key={item.id + '-' + idx}
                        className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 text-xs"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <Check size={14} className="text-purple-500 shrink-0" />
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {item.nama}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                          {item.time}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Modal */}
            <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  stopQuickFaceScanner();
                  setShowQuickFaceModal(false);
                }}
                className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
              >
                Selesai &amp; Kembali ke Daftar Santri
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Panduan Mengaktifkan GPS */}
      {showGpsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 w-full max-w-lg rounded-3xl p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-base">
                <MapPin className="w-5 h-5" />
                <span>Panduan Mengaktifkan GPS &amp; Izin Lokasi</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGpsModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white rounded-full bg-slate-100 dark:bg-slate-800 transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {/* Langkah 1 */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-300">
                  <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 flex items-center justify-center text-[11px] border border-amber-300 dark:border-amber-500/40">1</span>
                  Nyalakan GPS di HP Anda
                </div>
                <p className="text-slate-600 dark:text-slate-300 pl-7 text-[11px]">
                  Tarik layar HP dari atas ke bawah (menu bar notifikasi). Pastikan ikon <strong>&quot;Lokasi&quot; / &quot;GPS&quot;</strong> dalam keadaan <strong>Menyala / Aktif (berwarna biru/hijau)</strong>.
                </p>
              </div>

              {/* Langkah 2: Chrome Android */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
                  <span className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 flex items-center justify-center text-[11px] border border-emerald-300 dark:border-emerald-500/40">2</span>
                  Pengguna Google Chrome (HP Android)
                </div>
                <ul className="list-disc pl-11 space-y-1 text-slate-600 dark:text-slate-300 text-[11px]">
                  <li>Lihat bilah alamat web paling atas tempat halaman ini dibuka (<code>app.ppmawar.or.id</code>).</li>
                  <li>Ketuk ikon <strong>Gembok 🔒 atau Setelan ⚙️ / Tombol Info</strong> di sebelah kiri alamat web.</li>
                  <li>Pilih menu <strong>Izin / Permissions</strong> ➔ aktifkan <strong>Lokasi (Location)</strong> ke <strong>Izinkan / Allow</strong>.</li>
                </ul>
              </div>

              {/* Langkah 3: iPhone / Safari */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-cyan-700 dark:text-cyan-300">
                  <span className="w-5 h-5 rounded-full bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 flex items-center justify-center text-[11px] border border-cyan-300 dark:border-cyan-500/40">3</span>
                  Pengguna iPhone (Safari)
                </div>
                <ul className="list-disc pl-11 space-y-1 text-slate-600 dark:text-slate-300 text-[11px]">
                  <li>Buka <strong>Pengaturan HP (Settings)</strong> ➔ <strong>Privasi &amp; Keamanan</strong> ➔ <strong>Layanan Lokasi</strong> (pastikan Aktif).</li>
                  <li>Di Safari, ketuk tombol <strong>&apos;aA&apos;</strong> di bilah alamat ➔ <strong>Pengaturan Situs Web</strong> ➔ <strong>Lokasi</strong> ➔ Pilih <strong>Izinkan</strong>.</li>
                </ul>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  requestGpsPermission();
                  setShowGpsModal(false);
                }}
                className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition shadow-md active:scale-95"
              >
                <MapPin size={15} /> Cek &amp; Izinkan Sekarang
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 transition active:scale-95 border border-slate-200 dark:border-transparent"
              >
                <RefreshCw size={14} /> Muat Ulang Halaman
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function QuickAbsenFallback() {
  const [showReload, setShowReload] = useState(false);

  useEffect(() => {
    // Jika loading lebih dari 8 detik, tampilkan tombol reload
    const timer = setTimeout(() => setShowReload(true), 8000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-white flex flex-col items-center justify-center p-6 gap-4">
      <Loader2 className="w-12 h-12 text-emerald-500 dark:text-emerald-400 animate-spin" />
      <div className="text-center">
        <p className="text-emerald-800 dark:text-emerald-200 font-semibold text-base">Memuat Halaman Absensi...</p>
        <p className="text-slate-500 text-xs mt-1">PP. Matholi&apos;ul Anwar</p>
      </div>
      {showReload && (
        <div className="text-center mt-2">
          <p className="text-slate-500 dark:text-slate-400 text-xs mb-3">Memuat terlalu lama? Coba muat ulang halaman.</p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold rounded-xl transition active:scale-95 shadow-xs"
          >
            🔄 Muat Ulang
          </button>
        </div>
      )}
    </div>
  );
}

export default function QuickAbsenPage() {
  return (
    <Suspense fallback={<QuickAbsenFallback />}>
      <QuickAbsenContent />
    </Suspense>
  );
}
