'use client';

import { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Camera, CheckCircle, XCircle, X, QrCode, Shield, Wifi, RefreshCw,
  ChevronDown, FlipHorizontal, SwitchCamera, Layers, Sparkles, Brain, ScanFace,
  Loader2, Users, Zap, Info, Link2, Search, UserPlus, CheckCircle2,
  AlertTriangle, Settings, Upload, Image, HelpCircle, MapPin, ClipboardCheck, Utensils,
  Clock, User, Keyboard, Check, Volume2, VolumeX
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';

// =====================================================
// TYPES
// =====================================================
type ScanMode = 'qr' | 'face';
type FaceAiStatus = 'idle' | 'loading-models' | 'loading-db' | 'ready' | 'scanning' | 'detected' | 'error';

interface FaceDescriptor {
  murid_id: number;
  nama: string;
  nis: string;
  jenis_kelamin: string;
  descriptor: number[];
}

interface MuridSearchResult {
  murid_id: number;
  nama: string;
  nis: string;
  kelas: string;
  foto: string | null;
}

interface RiwayatScanItem {
  id: number;
  tanggal: string;
  waktu_scan: string;
  tipe_subjek: 'santri' | 'guru' | 'tidak_dikenal';
  murid_id?: number | null;
  guru_id?: number | null;
  kode_scan?: string | null;
  nama: string;
  nis?: string | null;
  kamar?: string | null;
  asrama?: string | null;
  foto?: string | null;
  metode: 'qr' | 'scanner' | 'face';
  target_kategori?: string | null;
  jadwal_ringkasan?: string | null;
  status: 'BERHASIL' | 'SUDAH_ABSEN' | 'IZIN_SAKIT' | 'TIDAK_ADA_JADWAL' | 'MODE_LIBUR' | 'TIDAK_DITEMUKAN' | 'ERROR';
  pesan?: string | null;
  operator?: string | null;
}

interface RiwayatSummary {
  totalScans: number;
  totalBerhasil: number;
  totalSudahAbsen: number;
  totalDitolak: number;
  totalQr: number;
  totalFace: number;
}

// =====================================================
// EUCLIDEAN DISTANCE
// =====================================================
function euclideanDistance(a: number[], b: number[]): number {
  if (a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; sum += d * d; }
  return Math.sqrt(sum);
}

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const rad = Math.PI / 180;
  const phi1 = lat1 * rad;
  const phi2 = lat2 * rad;
  const deltaPhi = (lat2 - lat1) * rad;
  const deltaLambda = (lon2 - lon1) * rad;
  const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
            Math.cos(phi1) * Math.cos(phi2) *
            Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// =====================================================
// FACE-API LOADER
// =====================================================
let faceApiInstance: any = null;
let modelsLoaded = false;

async function loadFaceApi() {
  if (faceApiInstance && modelsLoaded) return faceApiInstance;
  const faceapi = await import('@vladmandic/face-api');
  faceApiInstance = faceapi;
  const MODEL_URL = '/models';
  await Promise.all([
    faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
    faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
    faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
  ]);
  modelsLoaded = true;
  return faceapi;
}

// =====================================================
// QUICK PAIRING PANEL COMPONENT
// =====================================================
function QuickPairingPanel({
  mode,
  unknownCode,
  unknownDescriptor,
  onSuccess,
  onCancel,
}: {
  mode: 'barcode' | 'face';
  unknownCode?: string;
  unknownDescriptor?: number[];
  onSuccess: (nama: string) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MuridSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<MuridSearchResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const searchTimeout = useRef<NodeJS.Timeout | undefined>(undefined);

  // Debounced search
  useEffect(() => {
    if (query.length < 2) { setResults([]); return; }
    clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/murid?q=${encodeURIComponent(query)}&limit=8`);
        const data = await res.json();
        if (data.data) {
          setResults(data.data.map((m: any) => ({
            murid_id: m.murid_id,
            nama: m.nama,
            nis: m.nis,
            kelas: m.kelas_madin || m.kelas_quran || '—',
            foto: m.foto || null,
          })));
        }
      } catch { /* ignore */ }
      setSearching(false);
    }, 350);
    return () => clearTimeout(searchTimeout.current);
  }, [query]);

  const handleSave = async () => {
    if (!selected || saving) return;
    setSaving(true);
    setSaveMsg('');

    try {
      if (mode === 'barcode' && unknownCode) {
        // Pairing barcode → murid
        const res = await fetch('/api/pairing/barcode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ murid_id: selected.murid_id, barcode_id: unknownCode }),
        });
        const data = await res.json();
        if (data.success) {
          setSaveMsg(`✅ Kartu berhasil dipasangkan ke ${selected.nama}!`);
          setTimeout(() => onSuccess(selected.nama), 1200);
        } else {
          setSaveMsg(`❌ Gagal: ${data.message || data.error}`);
        }
      } else if (mode === 'face' && unknownDescriptor) {
        // Pairing descriptor wajah → murid
        const res = await fetch('/api/murid/face-descriptor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ murid_id: selected.murid_id, descriptor: unknownDescriptor }),
        });
        const data = await res.json();
        if (data.success) {
          setSaveMsg(`✅ Wajah berhasil didaftarkan ke ${selected.nama}!`);
          setTimeout(() => onSuccess(selected.nama), 1200);
        } else {
          setSaveMsg(`❌ Gagal: ${data.error || '?'}`);
        }
      }
    } catch (e: any) {
      setSaveMsg(`❌ Error: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
      <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-[slideUp_0.3s_ease-out]">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-xl ${mode === 'barcode' ? 'bg-green-100 dark:bg-green-900/50 text-green-600' : 'bg-violet-100 dark:bg-violet-900/50 text-violet-600'}`}>
            {mode === 'barcode' ? <Link2 size={20} /> : <ScanFace size={20} />}
          </div>
          <div>
            <h3 className="font-extrabold text-gray-900 dark:text-white text-base">
              {mode === 'barcode' ? '🔗 Daftarkan Kartu Ini' : '🔗 Daftarkan Wajah Ini'}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {mode === 'barcode'
                ? `Kode: ${unknownCode || '—'}`
                : 'Pasangkan wajah yang baru terdeteksi ke santri'}
            </p>
          </div>
          <button onClick={onCancel} className="ml-auto p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400">
            <XCircle size={20} />
          </button>
        </div>

        {/* Search */}
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            autoFocus
            type="text"
            placeholder="Ketik nama atau NIS santri..."
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelected(null); }}
            className="w-full pl-10 pr-4 py-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl text-sm focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 dark:text-white"
          />
          {searching && <Loader2 size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-indigo-400 animate-spin" />}
        </div>

        {/* Results */}
        {results.length > 0 && !selected && (
          <div className="max-h-52 overflow-y-auto space-y-1.5 rounded-2xl border border-gray-200 dark:border-gray-700 p-2">
            {results.map(m => (
              <button
                key={m.murid_id}
                onClick={() => setSelected(m)}
                className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition text-left"
              >
                <div className="w-9 h-9 rounded-full overflow-hidden flex-shrink-0 bg-gray-100 dark:bg-gray-700">
                  {m.foto
                    ? <img src={m.foto} alt={m.nama} className="w-full h-full object-cover" />
                    : <div className="w-full h-full flex items-center justify-center text-gray-400"><Users size={16} /></div>
                  }
                </div>
                <div>
                  <p className="font-bold text-sm text-gray-800 dark:text-white">{m.nama}</p>
                  <p className="text-xs text-gray-500">{m.nis} · {m.kelas}</p>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Selected confirmation */}
        {selected && (
          <div className="bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-700 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full overflow-hidden bg-gray-100 dark:bg-gray-700 flex-shrink-0 ring-2 ring-indigo-400">
                {selected.foto
                  ? <img src={selected.foto} alt={selected.nama} className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-gray-400"><Users size={20} /></div>
                }
              </div>
              <div>
                <p className="font-extrabold text-gray-900 dark:text-white">{selected.nama}</p>
                <p className="text-xs text-gray-500">{selected.nis} · {selected.kelas}</p>
              </div>
              <button onClick={() => setSelected(null)} className="ml-auto text-xs text-gray-400 hover:text-gray-600 underline">Ganti</button>
            </div>

            {saveMsg ? (
              <p className={`text-sm font-bold text-center ${saveMsg.startsWith('✅') ? 'text-emerald-600' : 'text-red-600'}`}>
                {saveMsg}
              </p>
            ) : (
              <button
                onClick={handleSave}
                disabled={saving}
                className="w-full flex items-center justify-center gap-2 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-2xl transition disabled:opacity-50"
              >
                {saving
                  ? <><Loader2 size={16} className="animate-spin" /> Menyimpan...</>
                  : <><UserPlus size={16} /> {mode === 'barcode' ? 'Pasangkan Kartu Ini' : 'Daftarkan Wajah Ini'}</>
                }
              </button>
            )}
          </div>
        )}

        {query.length >= 2 && results.length === 0 && !searching && !selected && (
          <p className="text-center text-sm text-gray-400 py-2">Santri tidak ditemukan. Coba kata kunci lain.</p>
        )}
      </div>
    </div>
  );
}

// =====================================================
// MAIN PAGE COMPONENT (inner — needs Suspense wrapper)
// =====================================================
function ScanAbsenInner() {
  const searchParams = useSearchParams();

  // Mode dari URL param (?mode=qr atau ?mode=face)
  const urlMode = searchParams.get('mode') as ScanMode | null;

  const [scanMode, setScanMode] = useState<ScanMode>(urlMode === 'face' ? 'face' : 'qr');
  const [selectedSchedule, setSelectedSchedule] = useState<string>('');
  const [isScanning, setIsScanning] = useState(false);
  const [isHttpWarning, setIsHttpWarning] = useState(false);
  const [popup, setPopup] = useState<{
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    text: string;
    foto?: string | null;
    unknownCode?: string;
    unknownDescriptor?: number[];
  } | null>(null);
  const [lastScan, setLastScan] = useState<{ nama: string; waktu: string; foto?: string | null } | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(urlMode === 'face' ? 'user' : 'environment');
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);

  // Quick pairing state
  const [showPairing, setShowPairing] = useState(false);
  const [pairingMode, setPairingMode] = useState<'barcode' | 'face'>('barcode');
  const [pairingCode, setPairingCode] = useState('');
  const [pairingDescriptor, setPairingDescriptor] = useState<number[] | undefined>();

  // Face AI state
  const [faceStatus, setFaceStatus] = useState<FaceAiStatus>('idle');
  const [faceStatusMsg, setFaceStatusMsg] = useState('');
  const [faceDb, setFaceDb] = useState<FaceDescriptor[]>([]);
  const [faceDbCount, setFaceDbCount] = useState(0);
  const [enrollStats, setEnrollStats] = useState<{ total: number; enrolled: number; percent: number } | null>(null);
  const [detectResult, setDetectResult] = useState<{ nama: string; score: number; murid_id: number } | null>(null);
  const [confirmPending, setConfirmPending] = useState(false);
  const [lastUnknownDescriptor, setLastUnknownDescriptor] = useState<number[] | undefined>();
  const [userRole, setUserRole] = useState<string>('');
  const [isPengasuhOrPengurus, setIsPengasuhOrPengurus] = useState<boolean>(false);
  const [availableTargets, setAvailableTargets] = useState<string[]>(['kegiatan', 'madin', 'quran']);

  // Smart GPS state
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'checking' | 'verified' | 'out_of_radius' | 'denied' | 'disabled'>('idle');
  const [gpsDistance, setGpsDistance] = useState<number | null>(null);
  const [gpsMaxRadius, setGpsMaxRadius] = useState<number>(50);
  const [isGpsRequired, setIsGpsRequired] = useState<boolean>(false);
  const [pesantrenCoords, setPesantrenCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Scanner USB/Bluetooth & Riwayat Scan Live (sinkron lintas perangkat)
  const [scannerInput, setScannerInput] = useState('');
  const [scannerLoading, setScannerLoading] = useState(false);
  const [scannerFocused, setScannerFocused] = useState(false);
  const [allowVirtualKeyboard, setAllowVirtualKeyboard] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [scannerFeedback, setScannerFeedback] = useState<{
    status: RiwayatScanItem['status'];
    title: string;
    message: string;
    nama?: string;
    nis?: string;
    foto?: string | null;
    unknownCode?: string;
  } | null>(null);
  const [riwayatList, setRiwayatList] = useState<RiwayatScanItem[]>([]);
  const [riwayatSummary, setRiwayatSummary] = useState<RiwayatSummary>({
    totalScans: 0,
    totalBerhasil: 0,
    totalSudahAbsen: 0,
    totalDitolak: 0,
    totalQr: 0,
    totalFace: 0,
  });
  const [riwayatFilter, setRiwayatFilter] = useState<'all' | 'qr' | 'face'>('all');
  const [riwayatLoading, setRiwayatLoading] = useState(false);

  const scannerInputRef = useRef<HTMLInputElement | null>(null);
  const scannerBusyRef = useRef<boolean>(false);
  const startScanBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isScanning) {
      const timer = setTimeout(() => {
        startScanBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [scanMode, isScanning]);

  const checkGpsLocation = useCallback((targetLat?: number, targetLng?: number, maxRadius?: number) => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setGpsStatus('denied');
      return;
    }
    setGpsStatus('checking');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const uLat = pos.coords.latitude;
        const uLng = pos.coords.longitude;
        setGpsCoords({ lat: uLat, lng: uLng });

        const pLat = targetLat ?? pesantrenCoords?.lat;
        const pLng = targetLng ?? pesantrenCoords?.lng;
        const radius = maxRadius ?? gpsMaxRadius;

        if (pLat !== undefined && pLng !== undefined && !isNaN(pLat) && !isNaN(pLng)) {
          const dist = calculateDistanceMeters(uLat, uLng, pLat, pLng);
          setGpsDistance(dist);
          if (radius > 0 && dist > radius) {
            setGpsStatus('out_of_radius');
          } else {
            setGpsStatus('verified');
          }
        } else {
          setGpsStatus('verified');
        }
      },
      (err) => {
        console.warn('GPS location error:', err);
        setGpsStatus('denied');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }, [pesantrenCoords, gpsMaxRadius]);

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const faceStreamRef = useRef<MediaStream | null>(null);
  const faceDetectIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const cameraContainerRef = useRef<HTMLDivElement | null>(null);
  const targetDropdownRef = useRef<HTMLDivElement | null>(null);
  const faceApiRef = useRef<any>(null);
  const faceDbRef = useRef<FaceDescriptor[]>([]);
  const useRustFaceMatchRef = useRef<boolean>(false);
  const faceDetectBusyRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const isHttps = window.location.protocol === 'https:';
      if (!isLocalhost && !isHttps) setIsHttpWarning(true);
    }
  }, []);

  const playScanBeep = useCallback((type: 'success' | 'warning' | 'error') => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      if (type === 'success') {
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
        gain.gain.setValueAtTime(0.14, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.28);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.28);
      } else if (type === 'warning') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(329.63, ctx.currentTime);
        gain.gain.setValueAtTime(0.18, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.35);
      } else {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, ctx.currentTime);
        gain.gain.setValueAtTime(0.14, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.32);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.32);
      }
    } catch {}
  }, [soundEnabled]);

  const fetchRiwayatScan = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRiwayatLoading(true);
    try {
      const res = await fetch(`/api/scan-absen/riwayat?metode=${riwayatFilter}&limit=50`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (json.success) {
        setRiwayatList(json.data || []);
        if (json.summary) setRiwayatSummary(json.summary);
        const latestSuccess = (json.data || []).find((item: RiwayatScanItem) => item.status === 'BERHASIL');
        if (latestSuccess) {
          setLastScan((prev) => prev || {
            nama: latestSuccess.nama,
            waktu: String(latestSuccess.waktu_scan || '').slice(0, 8),
            foto: latestSuccess.foto || null,
          });
        }
      }
    } catch (err) {
      console.warn('Gagal memuat riwayat scan absen:', err);
    } finally {
      if (showSpinner) setRiwayatLoading(false);
    }
  }, [riwayatFilter]);

  useEffect(() => {
    fetchRiwayatScan(false);
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchRiwayatScan(false);
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [fetchRiwayatScan]);

  // Fetch role dan jadwal akun yang sedang login untuk membatasi opsi target absensi
  useEffect(() => {
    const initRoleAndTargets = async () => {
      try {
        const resMe = await fetch('/api/auth/me');
        const dataMe = await resMe.json();
        if (dataMe.success && dataMe.user) {
          const r = (dataMe.user.role || '').toLowerCase();
          setUserRole(r);
          setIsPengasuhOrPengurus(!!(
            dataMe.user.is_pengasuh ||
            dataMe.user.isPengasuh ||
            dataMe.user.is_pengurus_asrama ||
            dataMe.user.isPengurusAsrama ||
            r.includes('pengasuh') ||
            r.includes('pengurus')
          ));

          if (['admin', 'staff'].includes(r)) {
            setAvailableTargets(['kegiatan', 'madin', 'quran']);
          } else {
            // Cek jadwal aktual yang dapat diakses pengguna (guru/pengurus dll)
            const resJadwal = await fetch('/api/jadwal');
            const dataJadwal = await resJadwal.json();
            if (dataJadwal.success && Array.isArray(dataJadwal.data)) {
              const types = new Set<string>();
              dataJadwal.data.forEach((j: any) => {
                if (j.tipe) types.add(j.tipe);
              });
              const list = (['kegiatan', 'madin', 'quran'] as const).filter(t => types.has(t));
              if (list.length === 0 && r === 'guru') {
                setAvailableTargets(['madin']);
              } else if (list.length > 0) {
                setAvailableTargets(list);
              }
            } else if (r === 'guru') {
              setAvailableTargets(['madin']);
            }
          }
        }
      } catch (err) {
        console.warn('Gagal memuat target absensi:', err);
      }
    };
    initRoleAndTargets();
  }, []);

  // Memuat pengaturan titik koordinat pesantren dan memvalidasi Smart GPS
  useEffect(() => {
    const fetchSettingsAndGps = async () => {
      try {
        const res = await fetch('/api/settings?public=1');
        const json = await res.json();
        if (json.success && json.data) {
          const targetLat = parseFloat((json.data.lat_pesantren || '').replace(',', '.'));
          const targetLng = parseFloat((json.data.lng_pesantren || '').replace(',', '.'));
          const radius = parseFloat((json.data.radius_absen || '50').replace(',', '.'));
          const required = json.data.gps_scan_absen_wajib === '1' ||
            (json.data.gps_scan_absen_wajib !== '0' && !isNaN(targetLat) && !isNaN(targetLng));

          setGpsMaxRadius(radius || 50);
          if (!isNaN(targetLat) && !isNaN(targetLng)) {
            setPesantrenCoords({ lat: targetLat, lng: targetLng });
          }
          setIsGpsRequired(required);

          if (required) {
            checkGpsLocation(targetLat, targetLng, radius || 50);
          } else {
            setGpsStatus('disabled');
          }
        }
      } catch (err) {
        console.warn('Gagal memuat setting GPS:', err);
      }
    };
    fetchSettingsAndGps();
  }, [checkGpsLocation]);

  // Auto-switch mode dari URL param saat mount
  useEffect(() => {
    if (urlMode === 'face') {
      setScanMode('face');
      setFacingMode('user');
    } else if (urlMode === 'qr') {
      setScanMode('qr');
      setFacingMode('environment');
    }
  }, [urlMode]);

  // Fetch enrollment stats for status badge
  useEffect(() => {
    if (scanMode === 'face') {
      fetch('/api/murid/face-enrollment-status')
        .then(res => res.json())
        .then(data => {
          if (data.success) {
            const percent = data.total > 0 ? Math.round((data.enrolled / data.total) * 100) : 0;
            setEnrollStats({ total: data.total, enrolled: data.enrolled, percent });
            setFaceDbCount(data.enrolled);
          }
        })
        .catch(err => console.warn('Fetch enrollment status error:', err));
    }
  }, [scanMode]);

  // Auto-scroll ke posisi kamera agar pas di tengah layar HP,
  // tombol Alih Kamera & Tutup (X) tetap tampak jelas di bawah header,
  // serta ujung bawah layar kamera tidak terpotong navbar bawah.
  const scrollToCamera = useCallback(() => {
    const doScroll = () => {
      const cameraEl = cameraContainerRef.current;
      if (!cameraEl) return;

      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const rect = cameraEl.getBoundingClientRect();
      const cameraTopAbsolute = window.scrollY + rect.top;

      // Ambil elemen kotak layar kamera (video Face AI atau container reader QR)
      const cameraBox = videoRef.current?.parentElement || document.getElementById('reader')?.parentElement || cameraEl;
      const boxRect = cameraBox.getBoundingClientRect();
      const cameraBoxBottomAbsolute = window.scrollY + boxRect.bottom;

      // Deteksi tinggi sticky header di atas agar tombol tidak terpotong
      const headerEl = document.querySelector('header');
      const headerHeight = headerEl ? headerEl.getBoundingClientRect().height : 70;

      // Deteksi posisi batas atas navbar bawah jika ada
      const bottomNav = document.querySelector('nav.fixed.bottom-0');
      const bottomNavTop = bottomNav ? bottomNav.getBoundingClientRect().top : (window.innerHeight - 70);

      // Hitung tinggi konten kamera (dari header kartu kamera sampai ujung bawah kotak kamera)
      const cameraContentHeight = Math.max(300, cameraBoxBottomAbsolute - cameraTopAbsolute);
      // Ruang vertikal yang tersedia antara header atas dan navbar bawah
      const availableHeight = bottomNavTop - (headerHeight + 10);
      const extraSpace = availableHeight - cameraContentHeight;

      // Bagi ruang sisa agar posisi kamera pas ke tengah layar (center vertical),
      // dengan batas padding tengah maksimal ~30px agar tetap dekat dan rapi di bawah header
      const centerPadding = extraSpace > 0 ? Math.min(Math.floor(extraSpace / 2), 30) : 0;

      // Pastikan offset atas selalu berada di bawah header (headerHeight + gap 10px) ditambah center padding
      // Ini menjamin tombol Alih Kamera dan Tutup (X) selalu tampak penuh dan mudah ditekan
      const topOffset = headerHeight + 10 + (isMobile ? centerPadding : 20);
      let targetScrollY = cameraTopAbsolute - topOffset;

      // Jika di layar HP yang sangat pendek ujung bawah kamera masih menabrak navbar bawah,
      // sesuaikan target scroll sedikit ke bawah dengan tetap menjaga tombol header tidak terpotong
      if (isMobile && extraSpace < 0) {
        const safeBottomOffset = 16;
        const scrollNeededForBottom = cameraBoxBottomAbsolute - (bottomNavTop - safeBottomOffset);
        // Batasi agar tombol tutup & alih kamera di header kartu tetap memiliki jarak minimal 8px di bawah header atas
        const maxScroll = cameraTopAbsolute - (headerHeight + 8);
        targetScrollY = Math.min(scrollNeededForBottom, maxScroll);
      }

      window.scrollTo({
        top: Math.max(0, targetScrollY),
        behavior: 'smooth',
      });
    };

    // Jalankan bertahap untuk mengantisipasi transisi dan saat video stream ter-render penuh oleh browser
    setTimeout(doScroll, 100);
    setTimeout(doScroll, 400);
    setTimeout(doScroll, 800);
    setTimeout(doScroll, 1200);
  }, []);

  // ── QR SCANNER ────────────────────────────────────────────────────
  const stopQrScanner = async () => {
    if (html5QrCodeRef.current) {
      try {
        const state = html5QrCodeRef.current.getState();
        // State 2 = SCANNING, 3 = PAUSED
        if (state === 2 || state === 3) {
          await html5QrCodeRef.current.stop();
        }
        await html5QrCodeRef.current.clear();
      } catch (e) {
        console.warn('QR stop warning:', e);
      } finally {
        html5QrCodeRef.current = null;
      }
    }

    // Pastikan seluruh elemen di dalam #reader benar-benar bersih dan tidak meninggalkan sisa video
    if (typeof document !== 'undefined') {
      const readerEl = document.getElementById('reader');
      if (readerEl) {
        const videos = readerEl.querySelectorAll('video');
        videos.forEach(v => {
          try {
            if (v.srcObject instanceof MediaStream) {
              v.srcObject.getTracks().forEach(t => t.stop());
            }
            v.srcObject = null;
          } catch {}
        });
        readerEl.innerHTML = '';
      }
    }
  };

  const startQrScanner = async (facing: 'environment' | 'user') => {
    try {
      const readerEl = document.getElementById('reader');
      if (!readerEl) return;

      // Bersihkan scanner sebelumnya jika masih aktif agar tidak terjadi video ganda
      if (html5QrCodeRef.current) {
        await stopQrScanner();
        await new Promise(r => setTimeout(r, 250));
      }

      readerEl.innerHTML = '';

      const scanner = new Html5Qrcode('reader');
      html5QrCodeRef.current = scanner;

      await scanner.start(
        { facingMode: facing },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText) => {
          stopQrScanner();
          setIsScanning(false);
          handleQrScan(decodedText);
        },
        () => {}
      );
      scrollToCamera();
    } catch (err) {
      console.error('QR camera failed:', err);
      await stopQrScanner();
      setIsScanning(false);
      setPopup({
        type: 'error',
        title: 'Akses Kamera Gagal',
        text: 'Kamera tidak ditemukan atau izin belum diberikan. Silakan coba kembali.'
      });
    }
  };

  useEffect(() => {
    if (scanMode === 'qr' && isScanning && !isSwitchingCamera) {
      const timer = setTimeout(() => {
        if (!html5QrCodeRef.current) {
          startQrScanner(facingMode);
          scrollToCamera();
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [isScanning, scanMode, scrollToCamera, isSwitchingCamera]);

  const handleQrScan = async (barcodeData: string) => {
    try {
      const res = await fetch('/api/scan-absen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barcodeData,
          selectedSchedule,
          userLat: gpsCoords?.lat,
          userLng: gpsCoords?.lng
        })
      });
      const data = await res.json();
      const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      if (data.success) {
        const nama = data.nama || 'Santri/Guru';
        playScanBeep('success');
        setLastScan({ nama, waktu: now, foto: data.foto || null });
        setPopup({ type: 'success', title: 'Absen Berhasil! ✅', text: data.message, foto: data.foto || null });
      } else if (data.status === 'SUDAH_ABSEN') {
        playScanBeep('warning');
        setPopup({ type: 'info', title: 'Sudah Tercatat Hadir ℹ️', text: data.message, foto: data.foto || null });
      } else if (data.status === 'IZIN_SAKIT') {
        playScanBeep('warning');
        setPopup({ type: 'warning', title: 'Status Tercatat Izin / Sakit', text: data.message, foto: data.foto || null });
      } else if (data.status === 'MODE_LIBUR') {
        playScanBeep('warning');
        setPopup({ type: 'warning', title: 'Mode Libur Sedang Aktif', text: data.message });
      } else if (data.status === 'TIDAK_ADA_JADWAL') {
        playScanBeep('warning');
        setPopup({ type: 'warning', title: 'Tidak Ada Jadwal Aktif', text: data.message, foto: data.foto || null });
      } else if (res.status === 404 || data.message?.includes('tidak terdaftar')) {
        playScanBeep('error');
        // Kartu tidak dikenal → siapkan quick pairing
        setPopup({
          type: 'warning',
          title: 'Kartu Tidak Dikenal',
          text: data.message,
          unknownCode: barcodeData
        });
      } else if (data.message?.includes('radius pesantren') || data.message?.includes('GPS')) {
        playScanBeep('warning');
        setPopup({
          type: 'warning',
          title: 'Lokasi Di Luar Radius 📍',
          text: data.message
        });
      } else {
        playScanBeep('error');
        // Kesalahan server atau status lainnya
        setPopup({
          type: 'error',
          title: 'Gagal Memproses Absensi',
          text: data.message || 'Terjadi kesalahan saat memproses absensi.'
        });
      }
      fetchRiwayatScan(false);
    } catch {
      playScanBeep('error');
      setPopup({ type: 'error', title: 'Koneksi Gagal', text: 'Koneksi ke server terputus.' });
    }
  };

  const handleScannerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = scannerInput.trim();
    if (!cleanCode || scannerBusyRef.current) return;

    scannerBusyRef.current = true;
    setScannerLoading(true);
    try {
      const res = await fetch('/api/scan-absen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barcodeData: cleanCode,
          selectedSchedule,
          userLat: gpsCoords?.lat,
          userLng: gpsCoords?.lng,
          metode: 'scanner',
        })
      });
      const data = await res.json();
      const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      if (data.success) {
        const nama = data.nama || 'Santri/Guru';
        playScanBeep('success');
        setLastScan({ nama, waktu: now, foto: data.foto || null });
        setScannerFeedback({
          status: 'BERHASIL',
          title: 'Absen Berhasil! ✅',
          message: data.message,
          nama,
          nis: data.nis,
          foto: data.foto || null,
        });
      } else if (data.status === 'SUDAH_ABSEN') {
        playScanBeep('warning');
        setScannerFeedback({
          status: 'SUDAH_ABSEN',
          title: 'Sudah Tercatat Hadir ℹ️',
          message: data.message,
          nama: data.nama,
          nis: data.nis,
          foto: data.foto || null,
        });
      } else if (data.status === 'IZIN_SAKIT') {
        playScanBeep('warning');
        setScannerFeedback({
          status: 'IZIN_SAKIT',
          title: 'Status Tercatat Izin / Sakit',
          message: data.message,
          nama: data.nama,
          nis: data.nis,
          foto: data.foto || null,
        });
      } else if (data.status === 'MODE_LIBUR') {
        playScanBeep('warning');
        setScannerFeedback({
          status: 'MODE_LIBUR',
          title: 'Mode Libur Sedang Aktif',
          message: data.message,
        });
      } else if (data.status === 'TIDAK_ADA_JADWAL') {
        playScanBeep('warning');
        setScannerFeedback({
          status: 'TIDAK_ADA_JADWAL',
          title: 'Tidak Ada Jadwal Aktif',
          message: data.message,
          nama: data.nama,
          nis: data.nis,
          foto: data.foto || null,
        });
      } else if (res.status === 404 || data.status === 'TIDAK_DITEMUKAN' || data.message?.includes('tidak terdaftar')) {
        playScanBeep('error');
        setScannerFeedback({
          status: 'TIDAK_DITEMUKAN',
          title: 'Kartu Tidak Dikenal',
          message: data.message || `Kode [${cleanCode}] belum terdaftar.`,
          unknownCode: cleanCode,
        });
      } else {
        playScanBeep('error');
        setScannerFeedback({
          status: 'ERROR',
          title: data.message?.includes('radius pesantren') || data.message?.includes('GPS') ? 'Lokasi Di Luar Radius 📍' : 'Gagal Memproses Absensi',
          message: data.message || 'Terjadi kesalahan saat memproses absensi.',
        });
      }
      fetchRiwayatScan(false);
    } catch {
      playScanBeep('error');
      setScannerFeedback({
        status: 'ERROR',
        title: 'Koneksi Gagal',
        message: 'Koneksi ke server terputus.',
      });
    } finally {
      setScannerInput('');
      setScannerLoading(false);
      scannerBusyRef.current = false;
      setTimeout(() => {
        if (!isScanning) {
          scannerInputRef.current?.focus({ preventScroll: true });
        }
      }, 60);
    }
  };

  // ── FACE AI SCANNER ───────────────────────────────────────────────
  const stopFaceScanner = useCallback((resetScanning = true) => {
    if (faceDetectIntervalRef.current) { clearInterval(faceDetectIntervalRef.current); faceDetectIntervalRef.current = null; }
    if (faceStreamRef.current) {
      faceStreamRef.current.getTracks().forEach(t => {
        try { t.stop(); } catch {}
      });
      faceStreamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setFaceStatus('idle');
    setDetectResult(null);
    if (resetScanning) setIsScanning(false);
  }, []);

  const loadFaceDb = useCallback(async (): Promise<{ count: number; db: FaceDescriptor[] }> => {
    // 1. Prioritas: Rust In-Memory Face Engine (~150 byte status, tanpa unduh 1,8 MB vektor ke HP)
    try {
      const statusRes = await fetch('/api/face/status');
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        if (statusData.success && statusData.ready) {
          useRustFaceMatchRef.current = true;
          faceDbRef.current = [];
          setFaceDb([]);
          setFaceDbCount(Number(statusData.count || 0));
          return { count: Number(statusData.count || 0), db: [] };
        }
      }
    } catch {
      // Fallback ke mode lokal Next.js jika sidecar Rust belum aktif
    }

    // 2. Fallback lokal (mis. dev lokal tanpa sidecar Rust)
    useRustFaceMatchRef.current = false;
    const res = await fetch('/api/murid/face-descriptor');
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Gagal memuat database wajah');
    faceDbRef.current = data.data;
    setFaceDb(data.data);
    setFaceDbCount(data.count);
    return { count: data.count, db: data.data as FaceDescriptor[] };
  }, []);

  const runDetectionLoop = useCallback((faceapi: any, db: FaceDescriptor[]) => {
    faceDetectBusyRef.current = false;
    faceDetectIntervalRef.current = setInterval(async () => {
      if (!videoRef.current || !faceapi || faceDetectBusyRef.current) return;
      faceDetectBusyRef.current = true;
      try {
        const detection = await faceapi
          .detectSingleFace(videoRef.current, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }))
          .withFaceLandmarks()
          .withFaceDescriptor();

        if (!detection) return;
        const descriptor = Array.from(detection.descriptor) as number[];

        if (useRustFaceMatchRef.current) {
          const matchRes = await fetch('/api/face/match', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ descriptor, threshold: 0.45 }),
          });
          if (matchRes.ok) {
            const matchData = await matchRes.json();
            if (matchData.success && matchData.matched && matchData.match) {
              setDetectResult({
                nama: matchData.match.nama,
                score: matchData.match.score,
                murid_id: matchData.match.murid_id,
              });
              setFaceStatus('detected');
              if (faceDetectIntervalRef.current) {
                clearInterval(faceDetectIntervalRef.current);
                faceDetectIntervalRef.current = null;
              }
            } else {
              // Wajah terdeteksi tapi tidak cocok → simpan descriptor untuk quick pairing
              setLastUnknownDescriptor(descriptor);
            }
          }
          return;
        }

        let bestMatch: FaceDescriptor | null = null;
        let bestDist = Infinity;
        for (const entry of db) {
          if (!entry.descriptor || !Array.isArray(entry.descriptor)) continue;
          const dist = euclideanDistance(descriptor, entry.descriptor);
          if (dist < bestDist) { bestDist = dist; bestMatch = entry; }
        }

        const THRESHOLD = 0.45;
        if (bestMatch && bestDist < THRESHOLD) {
          const similarity = Math.round((1 - bestDist / 0.6) * 100);
          setDetectResult({ nama: bestMatch.nama, score: similarity, murid_id: bestMatch.murid_id });
          setFaceStatus('detected');
          if (faceDetectIntervalRef.current) {
            clearInterval(faceDetectIntervalRef.current);
            faceDetectIntervalRef.current = null;
          }
        } else {
          // Wajah terdeteksi tapi tidak cocok → simpan descriptor untuk quick pairing
          setLastUnknownDescriptor(descriptor);
        }
      } catch (e) {
        console.warn('Detection frame error:', e);
      } finally {
        faceDetectBusyRef.current = false;
      }
    }, 800);
  }, []);

  const startFaceScanner = useCallback(async (overrideFacingMode?: 'environment' | 'user') => {
    if (typeof window === 'undefined') return;
    const targetFacing = overrideFacingMode || facingMode;
    setFaceStatus('loading-models');
    setFaceStatusMsg('Memuat model AI Face Recognition...');
    setIsScanning(true);
    setDetectResult(null);
    setLastUnknownDescriptor(undefined);

    try {
      const faceapi = await loadFaceApi();
      faceApiRef.current = faceapi;

      setFaceStatus('loading-db');
      setFaceStatusMsg('Menyiapkan engine wajah santri...');
      const { count, db } = await loadFaceDb();

      if (count === 0) {
        setFaceStatus('error');
        setFaceStatusMsg('Belum ada santri ter-enroll. Jalankan Batch Enrollment di menu Face AI Enrollment.');
        setIsScanning(false);
        return;
      }

      setFaceStatusMsg('Membuka kamera...');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: targetFacing, width: { ideal: 640 }, height: { ideal: 480 } }
      });
      faceStreamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }

      setFaceStatus('scanning');
      setFaceStatusMsg(`${count} santri ter-enroll. Arahkan wajah ke kamera...`);
      runDetectionLoop(faceapi, db);
      scrollToCamera();
    } catch (err: any) {
      console.error('Face scanner error:', err);
      setFaceStatus('error');
      setFaceStatusMsg('Gagal membuka kamera: ' + err.message);
      setIsScanning(false);
    }
  }, [facingMode, loadFaceDb, runDetectionLoop, scrollToCamera]);

  const confirmFaceAbsen = async () => {
    if (!detectResult || confirmPending) return;
    setConfirmPending(true);
    try {
      const res = await fetch('/api/scan-absen/face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          murid_id: detectResult.murid_id,
          selectedSchedule,
          userLat: gpsCoords?.lat,
          userLng: gpsCoords?.lng
        })
      });
      const data = await res.json();
      const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      stopFaceScanner();
      if (data.success) {
        playScanBeep('success');
        setLastScan({ nama: detectResult.nama, waktu: now, foto: data.foto || null });
        setPopup({ type: 'success', title: 'Absen Wajah Berhasil! ✅', text: data.message, foto: data.foto || null });
      } else if (data.status === 'SUDAH_ABSEN') {
        playScanBeep('warning');
        setPopup({ type: 'info', title: 'Sudah Tercatat Hadir ℹ️', text: data.message, foto: data.foto || null });
      } else if (data.status === 'IZIN_SAKIT') {
        playScanBeep('warning');
        setPopup({ type: 'warning', title: 'Status Tercatat Izin / Sakit', text: data.message, foto: data.foto || null });
      } else if (data.status === 'MODE_LIBUR') {
        playScanBeep('warning');
        setPopup({ type: 'warning', title: 'Mode Libur Sedang Aktif', text: data.message });
      } else if (data.status === 'TIDAK_ADA_JADWAL') {
        playScanBeep('warning');
        setPopup({ type: 'warning', title: 'Tidak Ada Jadwal Aktif', text: data.message, foto: data.foto || null });
      } else if (data.message?.includes('radius pesantren') || data.message?.includes('GPS')) {
        playScanBeep('warning');
        setPopup({ type: 'warning', title: 'Lokasi Di Luar Radius 📍', text: data.message });
      } else {
        playScanBeep('error');
        setPopup({ type: 'warning', title: 'Gagal Absen', text: data.message || 'Terjadi kesalahan.' });
      }
      fetchRiwayatScan(false);
    } catch {
      playScanBeep('error');
      setPopup({ type: 'error', title: 'Koneksi Gagal', text: 'Gagal menghubungi server.' });
    } finally {
      setConfirmPending(false);
    }
  };

  const rejectAndRescan = () => {
    setDetectResult(null);
    setFaceStatus('scanning');
    setFaceStatusMsg('Arahkan wajah ke kamera...');
    if (faceApiRef.current && (useRustFaceMatchRef.current || faceDbRef.current.length > 0)) {
      runDetectionLoop(faceApiRef.current, faceDbRef.current);
    }
  };

  // Wajah tidak cocok → trigger quick pairing
  const handleFaceNotFound = () => {
    if (lastUnknownDescriptor) {
      setPairingMode('face');
      setPairingDescriptor(lastUnknownDescriptor);
      setShowPairing(true);
    } else {
      setPopup({ type: 'warning', title: 'Wajah Tidak Dikenal', text: 'Wajah belum terdaftar di sistem. Coba lagi atau minta admin untuk enrollment.' });
    }
  };

  // Toggle camera (Depan / Belakang) secara aman tanpa tabrakan stream
  const switchCamera = async () => {
    if (isSwitchingCamera) return;
    setIsSwitchingCamera(true);
    const newFacing = facingMode === 'environment' ? 'user' : 'environment';

    try {
      if (scanMode === 'qr' && isScanning) {
        // Hentikan scanner aktif dan bersihkan container DOM dari video sebelumnya
        await stopQrScanner();
        // Berikan waktu jeda agar driver/hardware kamera me-release resource sepenuhnya
        await new Promise(r => setTimeout(r, 350));
        setFacingMode(newFacing);
        await startQrScanner(newFacing);
      } else if (scanMode === 'face' && isScanning) {
        // Hentikan stream kamera aktif tanpa menutup UI scanning
        stopFaceScanner(false);
        // Jeda untuk transisi hardware kamera
        await new Promise(r => setTimeout(r, 350));
        setFacingMode(newFacing);
        await startFaceScanner(newFacing);
      } else {
        setFacingMode(newFacing);
      }
    } catch (err) {
      console.error('Switch camera error:', err);
    } finally {
      setIsSwitchingCamera(false);
      scrollToCamera();
    }
  };

  const stopAll = () => {
    stopQrScanner();
    stopFaceScanner(true);
    setIsScanning(false);
  };

  const handleModeSwitch = (mode: ScanMode) => {
    if (isScanning) stopAll();
    setScanMode(mode);
    setDetectResult(null);
    setFaceStatus('idle');
    if (mode === 'face') setFacingMode('user');
    else setFacingMode('environment');
  };

  const startScanner = () => {
    if (scanMode === 'qr') {
      setIsScanning(true);
      scrollToCamera();
    } else {
      startFaceScanner();
      scrollToCamera();
    }
  };

  // Pastikan auto-scroll berjalan tepat saat Face AI status menjadi scanning
  useEffect(() => {
    if (faceStatus === 'scanning') {
      scrollToCamera();
    }
  }, [faceStatus, scrollToCamera]);

  useEffect(() => { return () => { stopQrScanner(); stopFaceScanner(); }; }, []);

  const dismissAndRescan = () => {
    setPopup(null);
    setDetectResult(null);
    setFaceStatus('idle');
    setTimeout(() => startScanner(), 300);
  };

  // Open quick pairing from popup (QR unknown card)
  const handleOpenPairing = () => {
    if (!popup?.unknownCode) return;
    setPairingMode('barcode');
    setPairingCode(popup.unknownCode);
    setPopup(null);
    setShowPairing(true);
  };

  // ── Styling helpers ───────────────────────────────────────────────
  const faceStatusColor: Record<FaceAiStatus, string> = {
    idle: 'text-slate-400', 'loading-models': 'text-amber-400', 'loading-db': 'text-blue-400',
    ready: 'text-emerald-400', scanning: 'text-emerald-400', detected: 'text-green-300', error: 'text-red-400'
  };

  // ── RENDER ────────────────────────────────────────────────────────
  const isMurniGuru = userRole === 'guru' && !isPengasuhOrPengurus;
  const canAccessKuponMakan = (['admin', 'staff', 'pengurus_asrama', 'pengasuh', 'pengurus'].includes(userRole) || isPengasuhOrPengurus) && !isMurniGuru;

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-24 animate-[fadeIn_0.5s_ease-out]">

      {/* Switcher Tab Terpadu: Mode Manual vs Mode Scan vs Kupon Makan */}
      {/* Kupon Makan disembunyikan untuk murni role guru saja, Mode Manual disembunyikan untuk role tamu */}
      <div className={`grid ${userRole === 'tamu' ? 'grid-cols-1' : !canAccessKuponMakan ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5 p-1.5 bg-gray-100 dark:bg-gray-800/90 rounded-2xl border border-gray-200/60 dark:border-gray-700/60 shadow-inner`}>
        {userRole !== 'tamu' && (
          <Link
            href="/dashboard/absen"
            className="flex flex-col items-center justify-center text-center py-2.5 px-1 rounded-xl font-bold text-xs sm:text-sm transition-all text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-white/50 dark:hover:bg-gray-700/50"
          >
            <ClipboardCheck size={20} className="mb-1 flex-shrink-0" />
            <span className="leading-tight">
              Mode Manual
              <span className="block text-[10px] font-normal opacity-80">(Pilih Jadwal)</span>
            </span>
          </Link>
        )}
        <Link
          href="/dashboard/scan-absen"
          className="flex flex-col items-center justify-center text-center py-2.5 px-1 rounded-xl font-black text-xs sm:text-sm transition-all bg-white dark:bg-gray-700 text-emerald-700 dark:text-emerald-300 shadow-sm border border-gray-200/60 dark:border-gray-600"
        >
          <QrCode size={20} className="mb-1 flex-shrink-0" />
          <span className="leading-tight">
            Mode Scan
            <span className="block text-[10px] font-normal opacity-80">(QR &amp; Wajah)</span>
          </span>
        </Link>
        {canAccessKuponMakan && userRole !== 'tamu' && (
          <Link
            href="/dashboard/kupon-makan"
            className="flex flex-col items-center justify-center text-center py-2.5 px-1 rounded-xl font-bold text-xs sm:text-sm transition-all text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-white/50 dark:hover:bg-gray-700/50"
          >
            <Utensils size={20} className="mb-1 flex-shrink-0" />
            <span className="leading-tight">
              Kupon Makan
              <span className="block text-[10px] font-normal opacity-80">(QR Santri)</span>
            </span>
          </Link>
        )}
      </div>

      {/* ====== QUICK PAIRING PANEL ====== */}
      {showPairing && (
        <QuickPairingPanel
          mode={pairingMode}
          unknownCode={pairingCode}
          unknownDescriptor={pairingDescriptor}
          onSuccess={(nama) => {
            setShowPairing(false);
            setPopup({ type: 'success', title: 'Pendaftaran Berhasil! ✅', text: `${pairingMode === 'barcode' ? 'Kartu' : 'Wajah'} berhasil didaftarkan ke ${nama}. Coba scan lagi.` });
          }}
          onCancel={() => setShowPairing(false)}
        />
      )}

      {/* ====== POPUP MODAL ====== */}
      {popup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
          <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-2xl w-full max-w-sm p-6 text-center">
            {popup.foto && (popup.type === 'success' || popup.type === 'info' || popup.type === 'warning') ? (
              <div className={`mx-auto w-24 h-24 rounded-full overflow-hidden mb-4 ring-4 ring-offset-2 dark:ring-offset-gray-800 shadow-lg ${
                popup.type === 'success' ? 'ring-green-400'
                : popup.type === 'info' ? 'ring-blue-400'
                : 'ring-yellow-400'
              }`}>
                <img src={popup.foto} alt="Foto" className="w-full h-full object-cover"
                  onError={(e) => { e.currentTarget.parentElement!.innerHTML = '<div class="w-full h-full bg-green-100 flex items-center justify-center text-green-600"><svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></div>'; }}
                />
              </div>
            ) : (
              <div className={`mx-auto w-20 h-20 rounded-full flex items-center justify-center mb-4 ${
                popup.type === 'success' ? 'bg-green-100 text-green-600'
                : popup.type === 'info' ? 'bg-blue-100 text-blue-600'
                : popup.type === 'warning' ? 'bg-yellow-100 text-yellow-600'
                : 'bg-red-100 text-red-600'
              }`}>
                {popup.type === 'success' ? <CheckCircle size={40} /> : popup.type === 'info' ? <Info size={40} /> : popup.type === 'warning' ? <AlertTriangle size={40} /> : <XCircle size={40} />}
              </div>
            )}

            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{popup.title}</h3>
            <p className="text-gray-600 dark:text-gray-300 text-sm mb-4 leading-relaxed whitespace-pre-line">{popup.text}</p>

            {/* Panduan Izin Kamera — hanya muncul saat error kamera */}
            {popup.type === 'error' && popup.title === 'Akses Kamera Gagal' && (
              <div className="mb-4 text-left space-y-3">
                <div className="p-3 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 rounded-2xl">
                  <p className="text-xs font-bold text-amber-700 dark:text-amber-300 mb-2 flex items-center gap-1.5">
                    <HelpCircle size={14} /> Cara Mengizinkan Kamera:
                  </p>
                  <ol className="text-xs text-amber-700 dark:text-amber-300 space-y-1 pl-1 list-decimal list-inside leading-relaxed">
                    <li>Ketuk ikon <strong>🔒 kunci / info</strong> di bilah alamat browser</li>
                    <li>Pilih <strong>Izin situs</strong> atau <strong>Pengaturan</strong></li>
                    <li>Ubah <strong>Kamera</strong> dari &ldquo;Blokir&rdquo; menjadi <strong>Izinkan</strong></li>
                    <li>Muat ulang halaman ini</li>
                  </ol>
                </div>
                <button
                  onClick={() => window.location.reload()}
                  className="w-full py-2.5 rounded-2xl font-bold text-white bg-amber-500 hover:bg-amber-600 transition active:scale-95 flex items-center justify-center gap-2 text-sm"
                >
                  <RefreshCw size={16} /> Muat Ulang Halaman
                </button>
              </div>
            )}

            {/* Quick Pairing Button — muncul saat kartu tidak dikenal */}
            {popup.type === 'warning' && popup.unknownCode && (
              <button
                onClick={handleOpenPairing}
                className="w-full mb-3 py-3 rounded-2xl font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition flex items-center justify-center gap-2"
              >
                <UserPlus size={18} /> Daftarkan Kartu Ini ke Santri
              </button>
            )}

            <button
              onClick={dismissAndRescan}
              className={`w-full py-3 rounded-2xl font-bold text-white transition active:scale-95 flex items-center justify-center gap-2 ${
                popup.type === 'success' ? 'bg-green-600 hover:bg-green-700'
                : popup.type === 'info' ? 'bg-blue-600 hover:bg-blue-700'
                : popup.type === 'warning' ? 'bg-yellow-600 hover:bg-yellow-700'
                : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              <RefreshCw size={18} /> Scan Berikutnya
            </button>
          </div>
        </div>
      )}

      {/* ====== MAIN 2-COLUMN LAYOUT (SERAGAM DENGAN KUPON MAKAN) ====== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-7 space-y-5 min-w-0">

      {/* ====== HEADER ====== */}
      <div className="bg-gradient-to-br from-green-700 via-emerald-700 to-teal-800 rounded-3xl p-6 text-white shadow-lg relative overflow-hidden">
        <div className="absolute -top-8 -right-8 opacity-10">
          {scanMode === 'qr' ? <QrCode size={160} /> : <ScanFace size={160} />}
        </div>
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-2">
            <div className="bg-white/20 p-2.5 rounded-xl">
              {scanMode === 'qr' ? <QrCode size={24} /> : <Brain size={24} />}
            </div>
            <h1 className="text-xl font-extrabold">
              {scanMode === 'qr' ? 'Scan Kartu Absen (QR)' : 'Scan Wajah AI (Face AI)'}
            </h1>
          </div>
          <p className="text-green-200 text-sm">
            {scanMode === 'qr' ? 'Scan kartu QR/Barcode santri atau guru untuk absensi otomatis.' : 'Absensi via deteksi wajah real-time menggunakan AI.'}
          </p>
          {lastScan && (
            <div className="mt-4 bg-white/15 backdrop-blur-sm rounded-2xl p-3 flex items-center gap-3">
              {lastScan.foto
                ? <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 ring-2 ring-white/40"><img src={lastScan.foto} alt={lastScan.nama} className="w-full h-full object-cover" /></div>
                : <CheckCircle size={20} className="text-green-300 flex-shrink-0" />
              }
              <div>
                <p className="text-xs text-green-200">Terakhir di-scan:</p>
                <p className="font-bold text-sm">{lastScan.nama} — <span className="font-normal text-green-200">{lastScan.waktu}</span></p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ====== MODE TOGGLE ====== */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-1.5 shadow-sm border border-gray-100 dark:border-gray-700 flex gap-1.5">
        <button onClick={() => handleModeSwitch('qr')} className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-sm transition-all ${scanMode === 'qr' ? 'bg-green-600 text-white shadow-md' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700'}`}>
          <QrCode size={16} /> Scan QR
        </button>
        <button onClick={() => handleModeSwitch('face')} className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-sm transition-all ${scanMode === 'face' ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700'}`}>
          <Brain size={16} /> Scan Wajah AI
        </button>
      </div>

      {/* ====== SMART GPS BADGE ====== */}
      {isGpsRequired && (
        <div className="flex items-center justify-between px-4 py-2.5 rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-sm text-xs transition-all">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
              gpsStatus === 'verified' ? 'bg-emerald-500 animate-pulse' :
              gpsStatus === 'checking' ? 'bg-amber-400 animate-ping' :
              gpsStatus === 'out_of_radius' ? 'bg-rose-500' : 'bg-amber-500'
            }`} />
            <div className="truncate">
              <span className="font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
                <MapPin size={13} className={gpsStatus === 'verified' ? 'text-emerald-500' : gpsStatus === 'out_of_radius' ? 'text-rose-500' : 'text-amber-500'} />
                {gpsStatus === 'verified' && `Area Pesantren (${gpsDistance !== null ? (gpsDistance >= 1000 ? `${(gpsDistance/1000).toFixed(1)} km` : `${Math.round(gpsDistance)}m`) : 'OK'})`}
                {gpsStatus === 'checking' && 'Menghubungkan GPS satelit...'}
                {gpsStatus === 'out_of_radius' && `Di Luar Radius Pesantren (${gpsDistance !== null ? (gpsDistance >= 1000 ? `${(gpsDistance/1000).toFixed(1)} km` : `${Math.round(gpsDistance)}m`) : ''} / maks ${gpsMaxRadius}m)`}
                {gpsStatus === 'denied' && 'Izin Lokasi (GPS) Belum Aktif'}
                {gpsStatus === 'idle' && 'Smart GPS Siap'}
              </span>
            </div>
          </div>
          {(gpsStatus === 'denied' || gpsStatus === 'out_of_radius') && (
            <button
              onClick={() => checkGpsLocation()}
              className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 active:scale-95 flex-shrink-0 ml-2 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-1 rounded-lg"
            >
              <RefreshCw size={11} /> Cek Ulang
            </button>
          )}
          {gpsStatus === 'verified' && (
            <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex-shrink-0 ml-2">
              Valid
            </span>
          )}
        </div>
      )}

      {/* ====== HTTP WARNING ====== */}
      {isHttpWarning && (
        <div className="bg-amber-50 dark:bg-amber-900/30 border-2 border-amber-200 rounded-2xl p-4 flex gap-3">
          <Shield size={20} className="text-amber-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-amber-800 dark:text-amber-300 text-sm">Akses Kamera Dibatasi</p>
            <p className="text-amber-700 dark:text-amber-400 text-xs mt-1">Kamera hanya bisa dibuka via <strong>https://</strong> atau localhost.</p>
          </div>
        </div>
      )}


      {/* ====== SCAN CARD ====== */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-3.5 sm:p-5 shadow-sm border border-gray-100 dark:border-gray-700 space-y-4">
        {/* Target dropdown */}
        <div ref={targetDropdownRef}>
          <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-2">
            <Layers size={16} className="text-green-600" /> Pilih Target Absensi
          </label>
          <div className="relative">
            <select value={selectedSchedule} onChange={(e) => setSelectedSchedule(e.target.value)} disabled={isScanning}
              className="w-full appearance-none p-4 bg-gray-50 dark:bg-gray-900 border-2 border-gray-200 dark:border-gray-700 rounded-2xl font-semibold focus:ring-4 focus:ring-green-500/20 focus:border-green-500 dark:text-white transition-all pr-10">
              <option value="">⚡ Absensi Otomatis (Sesuai Jadwal Aktif)</option>
              {availableTargets.includes('kegiatan') && (
                <option value="kegiatan">🕌 Kegiatan Asrama &amp; Pesantren</option>
              )}
              {availableTargets.includes('madin') && (
                <option value="madin">📖 Madrasah Diniyah (Madin)</option>
              )}
              {availableTargets.includes('quran') && (
                <option value="quran">📘 Madrasah Al-Qur&apos;an (MQ)</option>
              )}
            </select>
            <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>
        </div>

        {/* ── QR SCANNER ── */}
        {scanMode === 'qr' && (
          <>
            {/* Kotak Input Scanner USB / Bluetooth + Ketik NIS */}
            <div className="bg-gray-50 dark:bg-gray-900/80 p-3.5 sm:p-4 rounded-2xl border border-gray-200 dark:border-gray-700/80 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
                  <QrCode size={14} className="text-emerald-600 dark:text-emerald-400" />
                  Scanner USB / Bluetooth &amp; Input NIS
                </span>
                <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  scannerFocused
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-gray-200/80 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${scannerFocused ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
                  {scannerFocused ? 'Siap Scan' : 'Klik Kotak'}
                </span>
              </div>

              <form onSubmit={handleScannerSubmit} className="space-y-2.5">
                <div className="relative w-full">
                  <input
                    ref={scannerInputRef}
                    type="text"
                    inputMode={allowVirtualKeyboard ? 'text' : 'none'}
                    value={scannerInput}
                    onChange={(e) => setScannerInput(e.target.value)}
                    onFocus={() => setScannerFocused(true)}
                    onBlur={() => setScannerFocused(false)}
                    placeholder="Tempel kartu ke scanner atau ketik NIS lalu Enter..."
                    disabled={scannerLoading}
                    className="w-full pl-10 pr-11 py-3 bg-white dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700 rounded-xl font-mono text-xs sm:text-sm focus:border-emerald-500 dark:focus:border-emerald-400 focus:outline-none dark:text-white transition-all"
                  />
                  <Search className="absolute left-3.5 top-3.5 text-gray-400" size={17} />
                  <button
                    type="button"
                    onClick={() => {
                      setAllowVirtualKeyboard((prev) => !prev);
                      setTimeout(() => scannerInputRef.current?.focus({ preventScroll: true }), 40);
                    }}
                    title={allowVirtualKeyboard ? 'Sembunyikan keyboard HP (mode scanner saja)' : 'Munculkan keyboard HP untuk ketik NIS manual'}
                    aria-label="Toggle Keyboard Manual"
                    className={`absolute right-2 top-2 p-1.5 rounded-lg transition cursor-pointer ${
                      allowVirtualKeyboard
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                        : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    <Keyboard size={16} />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-gray-500 dark:text-gray-400 leading-tight">
                    {allowVirtualKeyboard
                      ? 'Mode ketik manual aktif (keyboard layar HP muncul).'
                      : 'Keyboard layar disembunyikan agar scanner USB/Bluetooth nyaman.'}
                  </span>
                  <button
                    type="submit"
                    disabled={scannerLoading || !scannerInput.trim()}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all disabled:opacity-45 text-xs shrink-0 cursor-pointer"
                  >
                    {scannerLoading ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                    <span>Proses</span>
                  </button>
                </div>
              </form>

              {scannerFeedback && (
                <div className={`p-3 rounded-xl border text-xs flex items-start gap-3 animate-[fadeIn_0.2s_ease-out] ${
                  scannerFeedback.status === 'BERHASIL'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : scannerFeedback.status === 'SUDAH_ABSEN'
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
                    : scannerFeedback.status === 'ERROR'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                }`}>
                  {scannerFeedback.foto && (
                    <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-white/60 shadow-sm">
                      <img src={scannerFeedback.foto} alt={scannerFeedback.nama || 'Santri'} className="w-full h-full object-cover" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-extrabold text-xs sm:text-sm truncate">{scannerFeedback.title}</p>
                      <button
                        type="button"
                        onClick={() => setScannerFeedback(null)}
                        className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                        aria-label="Tutup info"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <p className="whitespace-pre-line leading-relaxed opacity-95 break-words">{scannerFeedback.message}</p>
                    {scannerFeedback.unknownCode && (
                      <button
                        type="button"
                        onClick={() => {
                          setPairingMode('barcode');
                          setPairingCode(scannerFeedback.unknownCode!);
                          setShowPairing(true);
                        }}
                        className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] transition"
                      >
                        <UserPlus size={13} /> Daftarkan Kartu Ini ke Santri
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {!isScanning ? (
              <button
                ref={startScanBtnRef}
                onClick={startScanner}
                className="w-full bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-bold text-lg py-4 rounded-2xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-3">
                <Camera size={26} /> Mulai Scan QR
              </button>
            ) : (
              <div ref={cameraContainerRef} className="space-y-2 animate-[zoomIn_0.3s_ease-out]">
                {/* Header Bar QR — Seragam & Ramping seperti Pintasan */}
                <div className="flex justify-between items-center bg-slate-900 border border-emerald-500/30 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-2xl text-white shadow-sm">
                  <span className="font-bold text-xs sm:text-sm flex items-center gap-1.5 min-w-0">
                    <Camera size={15} className="text-emerald-400 animate-pulse shrink-0" />
                    <span className="truncate">Arahkan ke Kartu Santri</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={switchCamera} disabled={isSwitchingCamera}
                      type="button"
                      title={facingMode === 'environment' ? 'Ganti ke Kamera Depan' : 'Ganti ke Kamera Belakang'}
                      aria-label="Ganti Kamera"
                      className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center justify-center transition cursor-pointer disabled:opacity-50 active:scale-95">
                      <SwitchCamera size={16} className={isSwitchingCamera ? 'animate-spin' : ''} />
                    </button>
                    <button onClick={stopAll}
                      type="button"
                      title="Hentikan Kamera"
                      aria-label="Tutup Kamera"
                      className="p-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition cursor-pointer active:scale-95">
                      <X size={16} />
                    </button>
                  </div>
                </div>

                {/* Layar Kamera QR — Seragam & Pas di Layar HP (h-[280px] sm:h-[300px]) */}
                <div className="relative overflow-hidden rounded-2xl border-2 border-emerald-500 shadow-md bg-black h-[280px] sm:h-[300px] w-full flex items-center justify-center">
                  {/* Kamera Label Mengambang — 1 Baris Ramping & Utuh */}
                  <div className="absolute top-2.5 z-20 px-3 py-1 bg-slate-900/85 backdrop-blur-md rounded-full border border-emerald-500/40 flex items-center gap-1.5 shadow-md pointer-events-none whitespace-nowrap">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${facingMode === 'user' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
                    <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">{facingMode === 'user' ? '🤳 Kamera Depan' : '📷 Kamera Belakang'}</span>
                  </div>

                  {isSwitchingCamera && (
                    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80 gap-3">
                      <div className="w-10 h-10 border-4 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                      <span className="text-white text-xs font-semibold">Mengganti kamera...</span>
                    </div>
                  )}

                  <div id="reader" className="w-full h-full border-none !max-w-full overflow-hidden flex items-center justify-center [&_video]:!w-full [&_video]:!h-full [&_video]:!object-cover [&_video]:!max-w-full [&>div]:!w-full [&>div]:!h-full [&>div]:!max-w-full [&_canvas]:!hidden" />
                </div>

                <div className="flex items-center gap-2 justify-center">
                  <Wifi size={14} className="text-gray-400" />
                  <p className="text-xs text-gray-500 italic">Pastikan pencahayaan cukup &amp; QR Code tidak silau</p>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── FACE AI SCANNER ── */}
        {scanMode === 'face' && (
          <>
            {!isScanning ? (
              <button
                ref={startScanBtnRef}
                onClick={startScanner}
                className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold text-lg py-4 rounded-2xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-3">
                <Brain size={26} /> Mulai Scan Wajah AI
              </button>
            ) : (
              <div ref={cameraContainerRef} className="space-y-2 animate-[zoomIn_0.3s_ease-out]">
                {/* Header Bar Face AI — Seragam & Ramping seperti Pintasan */}
                <div className="flex justify-between items-center bg-slate-900 border border-violet-500/30 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-2xl text-white shadow-sm">
                  <div className="flex flex-col min-w-0 mr-2">
                    <span className="font-bold text-xs sm:text-sm flex items-center gap-1.5 min-w-0">
                      <Brain size={15} className="text-violet-400 animate-pulse shrink-0" />
                      <span className="truncate">Arahkan ke Wajah Santri</span>
                    </span>
                    <span className={`text-[10px] sm:text-[11px] font-semibold pl-5 mt-0.5 truncate ${faceStatusColor[faceStatus]}`}>
                      {faceStatus === 'loading-models' && '⏳ Loading AI...'}
                      {faceStatus === 'loading-db' && '📥 Loading DB...'}
                      {faceStatus === 'scanning' && '🟢 Aktif'}
                      {faceStatus === 'detected' && '✅ Terdeteksi!'}
                      {faceStatus === 'error' && '❌ Error'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={switchCamera} disabled={isSwitchingCamera}
                      type="button"
                      title={facingMode === 'environment' ? 'Ganti ke Kamera Depan' : 'Ganti ke Kamera Belakang'}
                      aria-label="Ganti Kamera"
                      className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg flex items-center justify-center transition cursor-pointer disabled:opacity-50 active:scale-95">
                      <SwitchCamera size={16} className={isSwitchingCamera ? 'animate-spin' : ''} />
                    </button>
                    <button onClick={stopAll}
                      type="button"
                      title="Hentikan Kamera"
                      aria-label="Tutup Kamera"
                      className="p-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition cursor-pointer active:scale-95">
                      <X size={16} />
                    </button>
                  </div>
                </div>

                {/* Layar Kamera Face AI — Seragam & Pas di Layar HP (h-[280px] sm:h-[300px]) */}
                <div className="relative overflow-hidden rounded-2xl border-2 border-violet-500 shadow-md bg-black h-[280px] sm:h-[300px] w-full flex items-center justify-center">
                  {/* Kamera Label Mengambang — 1 Baris Ramping & Utuh */}
                  <div className="absolute top-2.5 z-20 px-3 py-1 bg-slate-900/85 backdrop-blur-md rounded-full border border-violet-500/40 flex items-center gap-1.5 shadow-md pointer-events-none whitespace-nowrap">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${facingMode === 'user' ? 'bg-blue-400' : 'bg-violet-400'}`} />
                    <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">{facingMode === 'user' ? '🤳 Kamera Depan' : '📷 Kamera Belakang'}</span>
                  </div>

                  {/* Status loading AI / Error (di dalam layar kamera) */}
                  {(faceStatus === 'loading-models' || faceStatus === 'loading-db') && (
                    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/85 backdrop-blur-sm gap-3">
                      <Loader2 size={24} className="text-violet-400 animate-spin" />
                      <span className="text-xs text-gray-300">{faceStatusMsg}</span>
                    </div>
                  )}
                  {faceStatus === 'error' && (
                    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-red-950/90 backdrop-blur-sm gap-3">
                      <XCircle size={24} className="text-red-400" />
                      <span className="text-xs text-red-300">{faceStatusMsg}</span>
                    </div>
                  )}

                  {faceStatus === 'scanning' && (
                    <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
                      <div className="w-40 h-52 sm:w-44 sm:h-56 rounded-2xl border-2 border-violet-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                    </div>
                  )}
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover"
                    onLoadedMetadata={() => scrollToCamera()}
                    style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }} />
                  <canvas ref={canvasRef} className="hidden" />
                </div>

                {faceStatus === 'scanning' && (
                  <div className="space-y-2 pt-1.5 text-center">
                    {/* Teks panduan santri & arahkan wajah (dipindah ke bawah kamera, rata tengah) */}
                    <div className="flex items-center justify-center gap-2 text-xs text-gray-300">
                      <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse flex-shrink-0" />
                      <span>{faceStatusMsg}</span>
                    </div>

                    {/* Info pencocokan database santri (rata tengah) */}
                    {faceDbCount > 0 && (
                      <div className="flex items-center justify-center gap-2 text-xs text-gray-400">
                        <Users size={13} className="flex-shrink-0 text-violet-400" />
                        <span>Mencocokkan dengan <strong className="text-violet-400">{faceDbCount} santri</strong></span>
                      </div>
                    )}

                    {/* Tombol Daftarkan Wajah Baru (rata tengah) */}
                    {faceDbCount > 0 && (
                      <div className="flex items-center justify-center pt-0.5">
                        <button onClick={handleFaceNotFound}
                          type="button"
                          className="text-xs text-indigo-400 hover:text-indigo-300 underline flex items-center justify-center gap-1.5 font-medium transition active:scale-95">
                          <UserPlus size={13} /> Daftarkan Wajah Baru
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* DETECTED RESULT — popup overlay */}
                {faceStatus === 'detected' && detectResult && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out] px-4">
                    <div className="w-full max-w-sm bg-gradient-to-b from-emerald-950 to-teal-950 border border-emerald-500 rounded-3xl shadow-2xl p-6 space-y-5 animate-[slideUp_0.3s_ease-out]">
                      <div className="text-center space-y-2">
                        <div className="flex justify-center">
                          <div className="w-20 h-20 rounded-full bg-emerald-700 flex items-center justify-center ring-4 ring-emerald-400 ring-offset-4 ring-offset-emerald-950 shadow-lg shadow-emerald-900/50">
                            <ScanFace size={38} className="text-white" />
                          </div>
                        </div>
                        <p className="text-emerald-300 text-xs font-semibold uppercase tracking-wider mt-2">Wajah Teridentifikasi</p>
                        <h3 className="text-white text-2xl font-extrabold leading-tight">{detectResult.nama}</h3>
                        <div className="flex items-center justify-center gap-1.5 text-emerald-300 text-sm">
                          <Sparkles size={14} className="text-amber-400" />
                          <span>Kemiripan: <strong className="text-amber-300">{detectResult.score}%</strong></span>
                        </div>
                        <p className="text-emerald-400 text-sm pt-1">Apakah ini kamu?</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <button onClick={rejectAndRescan}
                          type="button"
                          className="flex items-center justify-center gap-2 py-4 rounded-2xl bg-red-900/60 text-red-300 border border-red-700/50 hover:bg-red-900 text-base font-bold transition active:scale-95">
                          <XCircle size={18} /> Bukan
                        </button>
                        <button onClick={confirmFaceAbsen} disabled={confirmPending}
                          type="button"
                          className="flex items-center justify-center gap-2 py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-base font-bold transition disabled:opacity-50 active:scale-95 shadow-lg shadow-emerald-900/50">
                          {confirmPending ? <><Loader2 size={18} className="animate-spin" /> Menyimpan...</> : <><CheckCircle size={18} /> Benar</>}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ====== INFO FOOTER ====== */}
      <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800/50 rounded-2xl p-4 text-xs text-blue-700 dark:text-blue-300 space-y-1">
        {scanMode === 'qr' ? (
          <><p className="font-bold text-sm mb-2">ℹ️ Cara Penggunaan (Mode QR):</p>
            <p>1. Pilih kategori absensi lalu klik &quot;Mulai Scan QR&quot;</p>
            <p>2. Arahkan ke QR/Barcode kartu santri atau guru</p>
            <p>3. Jika kartu belum terdaftar, klik <strong>&quot;Daftarkan Kartu Ini ke Santri&quot;</strong></p>
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-violet-700 dark:text-violet-300 font-bold text-sm">
              <Zap size={16} className="text-violet-500" /> Face AI — Cara Kerja
            </div>
            <ul className="text-xs text-violet-600 dark:text-violet-400 space-y-1 pl-1">
              <li>🧠 Model AI dimuat sekali, cached di browser</li>
              <li>⚡ Deteksi wajah real-time menggunakan WebGL GPU acceleration</li>
              <li>🔒 Tanpa kirim foto ke server — hanya vektor 128 angka dicocokkan instan di server Rust</li>
              <li>📋 Otomatis mencatat ke jadwal aktif — sinkron dengan Rekapitulasi ✅</li>
            </ul>
            {enrollStats && enrollStats.enrolled > 0 ? (
              <div className="flex items-center justify-between text-xs mt-3 bg-emerald-50 dark:bg-emerald-950/40 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800">
                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold">
                  <CheckCircle2 size={16} className="text-emerald-500 flex-shrink-0" />
                  <span>{enrollStats.enrolled} / {enrollStats.total} santri ter-enroll ({enrollStats.percent}%) — Face AI Siap!</span>
                </div>
                <Link href="/dashboard/face-enrollment" className="text-emerald-700 dark:text-emerald-300 hover:underline font-bold text-xs flex items-center gap-1 flex-shrink-0 ml-2">
                  Kelola →
                </Link>
              </div>
            ) : (
              <Link href="/dashboard/face-enrollment" className="flex items-center gap-2 text-amber-600 hover:text-amber-700 hover:underline text-xs mt-2 font-bold bg-amber-50 dark:bg-amber-950/40 p-2.5 rounded-xl border border-amber-200 dark:border-amber-800 transition">
                <Info size={16} className="flex-shrink-0" />
                <span>Belum ada santri ter-enroll. <u>Klik di sini untuk buka Batch Enrollment</u> di menu Face AI Enrollment →</span>
              </Link>
            )}
          </div>
        )}
      </div>
      </div>

      {/* ====== KOLOM KANAN: RINGKASAN & RIWAYAT SCAN TERAKHIR ====== */}
      <div className="lg:col-span-5 space-y-4 min-w-0 lg:sticky lg:top-20">
        {/* Ringkasan Cepat Hari Ini */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="bg-white dark:bg-gray-800 p-3 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm text-center">
            <span className="text-[11px] text-gray-400 font-medium block">Berhasil</span>
            <span className="text-xl font-extrabold text-emerald-500 block mt-0.5 font-mono">{riwayatSummary.totalBerhasil}</span>
          </div>
          <div className="bg-white dark:bg-gray-800 p-3 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm text-center">
            <span className="text-[11px] text-gray-400 font-medium block">Sudah Hadir</span>
            <span className="text-xl font-extrabold text-blue-500 block mt-0.5 font-mono">{riwayatSummary.totalSudahAbsen}</span>
          </div>
          <div className="bg-white dark:bg-gray-800 p-3 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm text-center">
            <span className="text-[11px] text-gray-400 font-medium block truncate">Luar / Ditolak</span>
            <span className="text-xl font-extrabold text-amber-500 block mt-0.5 font-mono">{riwayatSummary.totalDitolak}</span>
          </div>
        </div>

        {/* Kartu Riwayat Scan Hari Ini — Terakhir discan */}
        <div className="bg-white dark:bg-gray-800 rounded-3xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden flex flex-col h-[460px] lg:h-[560px]">
          <div className="p-4 border-b border-gray-100 dark:border-gray-700/80 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Clock size={16} className="text-emerald-500 flex-shrink-0" />
                <h3 className="font-bold text-sm text-gray-900 dark:text-white truncate">
                  Riwayat Scan Hari Ini ({riwayatSummary.totalScans})
                </h3>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className="hidden sm:inline text-[11px] text-gray-400 mr-1">Terakhir discan</span>
                <button
                  type="button"
                  onClick={() => setSoundEnabled((prev) => !prev)}
                  title={soundEnabled ? 'Suara scan aktif' : 'Suara scan dimatikan'}
                  className={`p-1.5 rounded-lg border transition cursor-pointer ${
                    soundEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400'
                      : 'bg-gray-100 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-400'
                  }`}
                >
                  {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>
                <button
                  type="button"
                  onClick={() => fetchRiwayatScan(true)}
                  disabled={riwayatLoading}
                  title="Muat ulang riwayat scan"
                  className="p-1.5 rounded-lg bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-200 border border-gray-200 dark:border-gray-600 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={15} className={riwayatLoading ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>

            {/* Filter Metode */}
            <div className="flex items-center gap-1.5">
              {[
                { key: 'all', label: `Semua (${riwayatSummary.totalScans})` },
                { key: 'qr', label: `QR / Scanner (${riwayatSummary.totalQr})` },
                { key: 'face', label: `Wajah AI (${riwayatSummary.totalFace})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRiwayatFilter(tab.key as 'all' | 'qr' | 'face')}
                  className={`flex-1 py-1.5 px-2 rounded-xl text-[11px] font-bold transition cursor-pointer truncate ${
                    riwayatFilter === tab.key
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-900/70 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700/60 p-2">
            {riwayatList.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center text-xs text-gray-400 space-y-2">
                <Clock size={28} className="opacity-35" />
                <p>Belum ada riwayat scan absensi hari ini.</p>
                <p className="text-[11px] opacity-80">Scan QR kamera, Scanner USB/Bluetooth, maupun Wajah AI akan muncul otomatis di sini.</p>
              </div>
            ) : (
              riwayatList.map((r) => {
                const badgeCls =
                  r.status === 'BERHASIL'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                    : r.status === 'SUDAH_ABSEN'
                    ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                    : r.status === 'TIDAK_DITEMUKAN'
                    ? 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    : r.status === 'ERROR'
                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400';

                const statusText =
                  r.status === 'BERHASIL' ? 'BERHASIL'
                  : r.status === 'SUDAH_ABSEN' ? 'SUDAH HADIR'
                  : r.status === 'IZIN_SAKIT' ? 'IZIN/SAKIT'
                  : r.status === 'TIDAK_ADA_JADWAL' ? 'LUAR JADWAL'
                  : r.status === 'MODE_LIBUR' ? 'MODE LIBUR'
                  : r.status === 'TIDAK_DITEMUKAN' ? 'TAK DIKENAL'
                  : 'ERROR';

                const methodLabel =
                  r.metode === 'face' ? 'Wajah AI'
                  : r.metode === 'scanner' ? 'Scanner'
                  : 'QR Kamera';

                const methodCls =
                  r.metode === 'face'
                    ? 'text-violet-600 dark:text-violet-400'
                    : r.metode === 'scanner'
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-emerald-600 dark:text-emerald-400';

                return (
                  <div key={r.id} className="p-2.5 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-900/50 flex items-center justify-between gap-2.5 text-xs transition-colors">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg overflow-hidden bg-gray-200 dark:bg-gray-700 flex-shrink-0">
                        {r.foto ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img src={r.foto} alt={r.nama} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-400">
                            <User size={16} />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 dark:text-gray-100 truncate">
                          {r.nama}
                        </p>
                        <div className="text-[11px] text-gray-400 truncate flex items-center gap-1.5">
                          <span className={`font-bold ${methodCls}`}>{methodLabel}</span>
                          <span>•</span>
                          <span className="truncate">{r.kamar || (r.tipe_subjek === 'guru' ? 'Guru/Pengurus' : r.nis || '-')}</span>
                        </div>
                        {r.jadwal_ringkasan && (
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                            {r.jadwal_ringkasan}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 flex-shrink-0 text-right">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase whitespace-nowrap ${badgeCls}`}>
                        {statusText}
                      </span>
                      <span className="font-mono text-[10px] text-gray-400">
                        {String(r.waktu_scan || '').slice(0, 8)} WIB
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-gray-100 dark:border-gray-700/80 bg-gray-50/70 dark:bg-gray-900/40 text-[10px] text-gray-400 flex items-center justify-between">
            <span>Sinkron otomatis lintas perangkat (15 detik)</span>
            <span className="font-mono">WIB</span>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

// Suspense wrapper — wajib karena pakai useSearchParams
export default function ScanAbsenPage() {
  return (
    <Suspense fallback={
      <div className="flex justify-center items-center min-h-[300px]">
        <div className="w-8 h-8 border-4 border-violet-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <ScanAbsenInner />
    </Suspense>
  );
}

