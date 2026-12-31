'use client';
import React, { useState, useEffect, Suspense, useRef } from 'react';
import { 
  Bell, AlertTriangle, CheckCircle2, MessageCircle, Phone, Search, 
  RefreshCw, Users, Check, Smartphone, Info, ChevronDown, ChevronUp, 
  Zap, Settings2, Clock, Send, Sparkles, Loader2, Calendar, Trash2, Award, Power, QrCode,
  FileText, Download, ToggleLeft, ToggleRight, ExternalLink, X, AlertCircle,
  ArrowUpDown, ArrowUp, ArrowDown
} from 'lucide-react';
import { useSearchParams, useRouter } from 'next/navigation';
import { formatHariTanggalPesantren, formatHariPesantren } from '@/lib/formatHariPesantren';
import CardSiaranWaManual from './components/CardSiaranWaManual';
import TabRekapGuru, { DEFAULT_REKAP_GURU_TEMPLATE } from './components/TabRekapGuru';
import TabInputNilaiGuru, { DEFAULT_INPUT_NILAI_GURU_TEMPLATE, DEFAULT_INPUT_NILAI_STAFF_TEMPLATE } from './components/TabInputNilaiGuru';

function SortButton<T extends string>({
  field, label, current, dir, onSort, color = 'amber',
}: {
  field: T; label: string; current: T; dir: 'asc' | 'desc'; onSort: (f: T) => void; color?: 'amber' | 'emerald' | 'purple' | 'blue';
}) {
  const active = current === field;
  const colorMap = {
    amber: 'bg-amber-500 text-white border-amber-500 shadow-sm',
    emerald: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
    purple: 'bg-purple-600 text-white border-purple-600 shadow-sm',
    blue: 'bg-blue-600 text-white border-blue-600 shadow-sm',
  };
  const hoverMap = {
    amber: 'hover:border-amber-400 hover:text-amber-600',
    emerald: 'hover:border-emerald-400 hover:text-emerald-600',
    purple: 'hover:border-purple-400 hover:text-purple-600',
    blue: 'hover:border-blue-400 hover:text-blue-600',
  };
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
        active
          ? colorMap[color]
          : `bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 ${hoverMap[color]}`
      }`}
    >
      {active ? (dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />) : <ArrowUpDown size={11} />}
      {label}
    </button>
  );
}

function NotifikasiContent() {
  const router = useRouter();
  const [showSettingsGuide, setShowSettingsGuide] = useState(false);
  const [showChromeGuide, setShowChromeGuide] = useState(false);
  const [muridList, setMuridList] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const searchParams = useSearchParams();
  const rawKegiatan = searchParams.get('kegiatan');
  const initKegiatan = (rawKegiatan === 'kegiatan' ? 'kamar' : rawKegiatan) as 'madin' | 'quran' | 'kamar' || 'quran';
  const initKelas = searchParams.get('kelas') || '';

  // State untuk default pesan WA dinamis
  const [role, setRole] = useState('guru');
  const [isPengasuh, setIsPengasuh] = useState(false);
  const [isModeLibur, setIsModeLibur] = useState(false);
  const [tipePesan, setTipePesan] = useState<'madin' | 'quran' | 'kamar' | 'semua'>(initKegiatan);
  const [selectedKategoriId, setSelectedKategoriId] = useState(initKelas);
  const [selectedKategoriNama, setSelectedKategoriNama] = useState('');
  const [statusAbsen, setStatusAbsen] = useState('Hadir');
  const [listKategori, setListKategori] = useState<any[]>([]);
  const [loadingKategori, setLoadingKategori] = useState(false);
  // Tipe jadwal yang dimiliki user yang login (untuk filter kategori siaran WA)
  const [userScheduleTypes, setUserScheduleTypes] = useState<Set<string>>(new Set(['quran', 'madin', 'kamar']));
  const [availableRekapTipes, setAvailableRekapTipes] = useState<string[]>(['madin', 'quran', 'kegiatan']);

  // State untuk Siaran WA ke Guru (Admin/Staff)
  const [guruList, setGuruList] = useState<any[]>([]);
  const [tipeGuru, setTipeGuru] = useState<'madin' | 'quran' | 'kamar'>('quran');
  const [guruSearch, setGuruSearch] = useState('');
  const [selectedGuruId, setSelectedGuruId] = useState('');

  // Sort states untuk kartu Siaran WA Guru & Staff
  type ReminderSortField = 'nama' | 'kelas' | 'jam' | 'tipe';
  const [reminderSortField, setReminderSortField] = useState<ReminderSortField>('nama');
  const [reminderSortDir, setReminderSortDir] = useState<'asc' | 'desc'>('asc');
  const handleReminderSort = (field: ReminderSortField) => {
    if (reminderSortField === field) setReminderSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setReminderSortField(field); setReminderSortDir('asc'); }
  };

  type GuruInfoSortField = 'nama' | 'nip';
  const [guruInfoSortField, setGuruInfoSortField] = useState<GuruInfoSortField>('nama');
  const [guruInfoSortDir, setGuruInfoSortDir] = useState<'asc' | 'desc'>('asc');
  const handleGuruInfoSort = (field: GuruInfoSortField) => {
    if (guruInfoSortField === field) setGuruInfoSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setGuruInfoSortField(field); setGuruInfoSortDir('asc'); }
  };

  // Searchable combobox untuk Tab "Pilih Manual" (1 baris serasi)
  const [manualGuruSearch, setManualGuruSearch] = useState('');
  const [showManualGuruDropdown, setShowManualGuruDropdown] = useState(false);
  const manualGuruDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (manualGuruDropdownRef.current && !manualGuruDropdownRef.current.contains(event.target as Node)) {
        setShowManualGuruDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Tab aktif pada kartu terpadu Admin/Staff: 'auto' | 'manual' | 'rekap' | 'input_nilai' | 'info_akun'
  const rawGuruTab = searchParams.get('guru_tab');
  const initGuruTab = (['auto', 'manual', 'rekap', 'input_nilai', 'info_akun'] as const).includes(rawGuruTab as any)
    ? (rawGuruTab as 'auto' | 'manual' | 'rekap' | 'input_nilai' | 'info_akun')
    : 'auto';
  const [guruCardTab, setGuruCardTab] = useState<'auto' | 'manual' | 'rekap' | 'input_nilai' | 'info_akun'>(initGuruTab);
  const [manualMode, setManualMode] = useState<'absensi' | 'rekapitulasi' | 'info_akun' | 'pembayaran'>('absensi');

  // State untuk Tab Tagihan & Pembayaran
  const [billingList, setBillingList] = useState<any[]>([]);
  const [billingSearch, setBillingSearch] = useState('');
  const [loadingBilling, setLoadingBilling] = useState(false);
  const [sentBillingIds, setSentBillingIds] = useState<Record<string, boolean>>({});

  const isRemindParam = searchParams.get('remind') === 'true';
  const [isGuruCardOpen, setIsGuruCardOpen] = useState(false);
  const [activeReminders, setActiveReminders] = useState<any[]>([]);
  const [loadingReminders, setLoadingReminders] = useState(false);
  const [sentReminderIds, setSentReminderIds] = useState<Record<string, boolean>>({});
  const [subTabAuto, setSubTabAuto] = useState<'semua' | 'quran' | 'madin' | 'kamar'>('semua');
  const [autoScrollGuru, setAutoScrollGuru] = useState<boolean>(true);

  const handleScrollToNextReminder = (nextIdx: number) => {
    if (!autoScrollGuru) return;
    setTimeout(() => {
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const targetId = isMobile ? `reminder-card-${nextIdx}` : `reminder-row-${nextIdx}`;
      let el = document.getElementById(targetId);
      if (!el || el.offsetParent === null) {
        el = document.getElementById(isMobile ? `reminder-row-${nextIdx}` : `reminder-card-${nextIdx}`);
      }
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
  };

  const [showAllWaliData, setShowAllWaliData] = useState(false);
  const [showAllInfoGuru, setShowAllInfoGuru] = useState(false);

  const defaultWaliTemplate = `Assalamu'alaikum Warohmatullah, Bapak/Ibu Wali dari Ananda *{nama_santri}*.\n\nKami dari pengurus PPMA menginformasikan perkembangan kehadiran ananda hari ini:\n\n* Kegiatan: {kegiatan}\n* Tempat/Kelas: {kelas}\n* Status Absensi: *{status}*\n\nUntuk informasi kehadiran lebih lengkap, dapat dilihat melalui tautan berikut:\n{link_laporan}\n\nDemikian informasi yang dapat kami sampaikan. Atas perhatiannya kami ucapkan terima kasih.\n\nWassalamu'alaikum Warohmatullah.`;

  const defaultBillingTemplate = `Assalamu'alaikum Warohmatullah,\n\nYth. Bapak/Ibu Wali dari Ananda *{nama_santri}*,\n\nSemoga Bapak/Ibu sekeluarga senantiasa dalam keadaan sehat wal \'afiat dan mendapat lindungan serta keberkahan dari Allah SWT.\n\nMelalui pesan ini, kami dari pengurus *Pondok Pesantren Matholi'ul Anwar (PPMA)* hendak menyampaikan informasi rincian tagihan administrasi ananda yang masih tercatat belum terlunasi:\n\n📋 *Rincian Tagihan*\n• Jenis Tagihan: {nama_tagihan}\n• Periode: {periode}\n• Total Nominal: *{nominal}*\n• Status: *⚠️ Belum Lunas*\n\nBapak/Ibu dapat melakukan konfirmasi pembayaran atau melihat informasi lebih lanjut melalui aplikasi berikut:\n🔗 https://app.ppmawar.or.id/dashboard/billing\n\nApabila Bapak/Ibu telah melakukan pembayaran, mohon konfirmasi kepada pihak Tata Usaha (TU) Pesantren agar segera diproses. Jika ada pertanyaan atau kendala, kami siap membantu.\n\nDemikian informasi ini kami sampaikan. Atas perhatian dan kerjasamanya, kami ucapkan terima kasih yang sebesar-besarnya.\n\nWassalamu\'alaikum Warohmatullah.\n\n_Pengurus PP. Matholi'ul Anwar_`;

  const defaultWaliInfoTemplate = `Assalamu'alaikum Warohmatullah, Bapak/Ibu Wali dari Ananda *{nama_santri}*.\n\nBerikut kami sampaikan informasi login default untuk mengakses aplikasi absensi PPMA:\n\n* Username: *{username}*\n* Password: *{password}*\n\nSilakan akses aplikasi pada tautan berikut: https://app.ppmawar.or.id/\n\nDemi keamanan akun, kami sarankan Bapak/Ibu untuk langsung mengubah password setelah berhasil login di halaman Profil.\n\nAtas perhatiannya kami ucapkan terima kasih.\n\nWassalamu'alaikum Warohmatullah.`;

  const defaultGuruTemplate = `Assalamu'alaikum Warohmatullah, Ustadz/Ustadzah *{nama_guru}*.\n\nKami dari pengurus PPMA menginformasikan pengingat jadwal mengajar/tugas Anda:\n\n* Hari/Tanggal: {hari_tanggal}\n* Kategori: {kegiatan}\n* {label_mapel}: {mapel}\n* Tempat/Kelas: {kelas}\n* Jam: {jam}\n\nLink absensi serta izin / sakit (jika berhalangan):\n{link_absen}\n\nMohon untuk mengisi absensi tepat waktu. Atas perhatiannya kami ucapkan terima kasih.\n\nWassalamu'alaikum Warohmatullah,`;

  const defaultGuruInfoTemplate = `Assalamu'alaikum Warohmatullah, Ustadz/Ustadzah *{nama_guru}*.\n\nBerikut kami sampaikan informasi login default untuk mengakses aplikasi absensi PPMA:\n\n* Username: *{username}*\n* Password: *${"{password}"}*\n\nSilakan akses aplikasi pada tautan berikut: https://app.ppmawar.or.id/\n\nDemi keamanan akun, kami sarankan Anda untuk langsung mengubah password setelah berhasil login di halaman Profil.\n\nAtas perhatiannya kami ucapkan terima kasih.\n\nWassalamu'alaikum Warohmatullah.`;

  const defaultRekapGuruTemplate = DEFAULT_REKAP_GURU_TEMPLATE;
  const defaultInputNilaiGuruTemplate = DEFAULT_INPUT_NILAI_GURU_TEMPLATE;
  const defaultInputNilaiStaffTemplate = DEFAULT_INPUT_NILAI_STAFF_TEMPLATE;

  const [pesanWaliTemplate, setPesanWaliTemplate] = useState(defaultWaliTemplate);
  const [pesanWaliInfoTemplate, setPesanWaliInfoTemplate] = useState(defaultWaliInfoTemplate);
  const [pesanGuruTemplate, setPesanGuruTemplate] = useState(defaultGuruTemplate);
  const [pesanGuruInfoTemplate, setPesanGuruInfoTemplate] = useState(defaultGuruInfoTemplate);
  const [pesanBillingTemplate, setPesanBillingTemplate] = useState(defaultBillingTemplate);
  const [pesanRekapGuruTemplate, setPesanRekapGuruTemplate] = useState(defaultRekapGuruTemplate);
  const [pesanInputNilaiGuruTemplate, setPesanInputNilaiGuruTemplate] = useState(defaultInputNilaiGuruTemplate);
  const [pesanInputNilaiStaffTemplate, setPesanInputNilaiStaffTemplate] = useState(defaultInputNilaiStaffTemplate);

  const defaultKepalaMadinTemplate = `Assalamu'alaikum Warohmatullah,\n\nYth. *Kepala Madrasah Diniyah (Madin)*\n*{nama_kepala}*\nPondok Pesantren Matholi'ul Anwar\n\nBerikut kami sampaikan Laporan Rekapitulasi Kehadiran Dewan Guru Madin untuk periode {bulan_tahun}:\n\n📊 *Ringkasan Presensi Dewan Guru Madin:*\n• Total Dewan Guru: {total_guru} Guru\n• Rata-rata Kehadiran: {avg_kehadiran}%\n{ringkasan_kehadiran}\n\n🔗 *Link Preview Detail Evaluasi Dewan Guru:*\n{link_laporan}\n\nTautan di atas berisi daftar lengkap kehadiran masing-masing guru, rincian jadwal kelas yang diampu, serta fitur ekspor/cetak laporan resmi untuk evaluasi madrasah.\n\nWassalamu'alaikum Warohmatullah,\n_Pengurus PP. Matholi'ul Anwar_`;

  const [pesanKepalaMadinTemplate, setPesanKepalaMadinTemplate] = useState(defaultKepalaMadinTemplate);

  const defaultRekapWaliTemplate = `Assalamu'alaikum Warohmatullah, Bapak/Ibu Wali dari Ananda *{nama_santri}*.\n\nBerikut kami sampaikan Laporan Rekapitulasi Presensi Santri:\n* Kegiatan: {tipe}\n* Kelas/Kamar: {kelas}\n* Periode: {periode}\n\n📊 *Ringkasan Kehadiran:*\n• Hadir: {hadir} sesi\n• Izin: {izin} sesi\n• Sakit: {sakit} sesi\n• Alpha: {alpha} sesi\n• Total Pertemuan: {total} sesi\n• Persentase Kehadiran: *{persentase}%*\n\n📄 Rincian lengkap dan Dokumen Rekapitulasi Resmi (PDF Siap Unduh) dapat dilihat melalui tautan resmi berikut:\n{link_rekap}\n\n⚠️ _Catatan: Tautan preview ini bersifat aman dan berlaku selama {masa_berlaku} (sampai {batas_waktu})._\n\nDemikian informasi ini kami sampaikan. Atas perhatian dan kerjasamanya kami ucapkan terima kasih.\n\nWassalamu'alaikum Warohmatullah,\n_Pengurus Pondok Pesantren Matholi'ul Anwar_`;

  const [pesanRekapWaliTemplate, setPesanRekapWaliTemplate] = useState(defaultRekapWaliTemplate);

  // State untuk Tab Rekapitulasi Presensi (Siaran WA Manual ke Wali)
  const [rekapExpiryDays, setRekapExpiryDays] = useState<number>(7);
  const currentRekapMonth = new Date().getMonth() + 1;
  const currentRekapYear = new Date().getFullYear();
  const todayRekapStr = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const firstDayRekapStr = `${currentRekapYear}-${String(currentRekapMonth).padStart(2, '0')}-01`;

  const [rekapFilter, setRekapFilter] = useState({
    tipe: 'madin',
    target_id: '',
    bulan: String(currentRekapMonth),
    tahun: String(currentRekapYear),
    tanggal_dari: firstDayRekapStr,
    tanggal_sampai: todayRekapStr,
  });
  const [rekapModeRentang, setRekapModeRentang] = useState(false);
  const [rekapOptions, setRekapOptions] = useState<any[]>([]);
  const [loadingRekapOptions, setLoadingRekapOptions] = useState(false);
  const [rekapSubFilter, setRekapSubFilter] = useState('');
  const [rekapSubFilterOptions, setRekapSubFilterOptions] = useState<string[]>([]);
  const [loadingRekapSubFilter, setLoadingRekapSubFilter] = useState(false);
  const [rekapSearchNama, setRekapSearchNama] = useState('');
  const [rekapData, setRekapData] = useState<any[]>([]);
  const [loadingRekapData, setLoadingRekapData] = useState(false);
  const [rekapErrorMsg, setRekapErrorMsg] = useState('');
  const [sentRekapWaIds, setSentRekapWaIds] = useState<Record<string, boolean>>({});
  const [hasFetchedRekap, setHasFetchedRekap] = useState(false);

  // Hitung default bulan rekapitulasi: bulan sebelum bulan berjalan (karena rekap dikirim awal bulan untuk bulan kemarin)
  const defaultPrevMonthDate = (() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() - 1, 1);
  })();

  // State Siaran Rekap Bulanan Guru
  const [rekapBulan, setRekapBulan] = useState(defaultPrevMonthDate.getMonth() + 1);
  const [rekapTahun, setRekapTahun] = useState(defaultPrevMonthDate.getFullYear());
  const [rekapCategories, setRekapCategories] = useState<string[]>(['madin']); // Default Madin aktif
  const [isRekapSending, setIsRekapSending] = useState(false);
  const [isRekapScheduling, setIsRekapScheduling] = useState(false);
  const [rekapStatusMsg, setRekapStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string; details?: any[] } | null>(null);

  const [rekapMassalModeRentang, setRekapMassalModeRentang] = useState(false);
  const [rekapMassalTanggalDari, setRekapMassalTanggalDari] = useState(() => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(d);
  });
  const [rekapMassalTanggalSampai, setRekapMassalTanggalSampai] = useState(() => {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
  });
  const [rekapMassalExpiryDays, setRekapMassalExpiryDays] = useState<number>(30);

  // State Siaran Khusus Kepala Madin (Putra vs Putri vs Gabungan)
  const [kepalaMadinTarget, setKepalaMadinTarget] = useState<'putra' | 'putri' | 'all'>('putra');
  const [selectedKepalaMadinId, setSelectedKepalaMadinId] = useState('');
  const [kepalaMadinPhone, setKepalaMadinPhone] = useState('');
  const [kepalaMadinNama, setKepalaMadinNama] = useState('Kepala Madin Putra');
  const [isKepalaMadinSending, setIsKepalaMadinSending] = useState(false);
  const [isKepalaMadinScheduling, setIsKepalaMadinScheduling] = useState(false);
  const [kepalaMadinStatusMsg, setKepalaMadinStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Ref untuk autoscroll ke area Simpan Templat / Pencarian saat diarahkan dari halaman absensi
  const simpanTemplatRef = useRef<any>(null);

  // Autoscroll ke area pencarian / Simpan Templat saat URL mengandung ?scroll=top
  useEffect(() => {
    const shouldScroll = searchParams.get('scroll') === 'top';
    if (shouldScroll) {
      // Beri sedikit jeda agar konten dan DOM selesai dirender
      const timer = setTimeout(() => {
        if (simpanTemplatRef.current) {
          simpanTemplatRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          const el = document.getElementById('search-wali-container');
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [searchParams]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedGid = localStorage.getItem('kepala_madin_putra_id') || '';
      const savedPhone = localStorage.getItem('kepala_madin_putra_phone') || '';
      if (savedGid) setSelectedKepalaMadinId(savedGid);
      if (savedPhone) setKepalaMadinPhone(savedPhone);
    }
  }, []);

  const handleTargetKepalaMadinChange = (target: 'putra' | 'putri' | 'all') => {
    setKepalaMadinTarget(target);
    const targetLabel = target === 'putri' ? 'Kepala Madin Putri' : target === 'putra' ? 'Kepala Madin Putra' : 'Kepala Madrasah Diniyah';
    setKepalaMadinNama(targetLabel);
    if (typeof window !== 'undefined') {
      const savedGid = localStorage.getItem(`kepala_madin_${target}_id`) || '';
      const savedPhone = localStorage.getItem(`kepala_madin_${target}_phone`) || '';
      setSelectedKepalaMadinId(savedGid);
      setKepalaMadinPhone(savedPhone);
    }
  };

  const handleSelectKepalaMadin = (gid: string) => {
    setSelectedKepalaMadinId(gid);
    const selected = guruList.find(g => String(g.guru_id) === gid);
    const name = selected?.nama || (kepalaMadinTarget === 'putri' ? 'Kepala Madin Putri' : kepalaMadinTarget === 'putra' ? 'Kepala Madin Putra' : 'Kepala Madin');
    const phone = selected?.whatsapp || '';
    setKepalaMadinNama(name);
    setKepalaMadinPhone(phone);
    if (typeof window !== 'undefined') {
      localStorage.setItem(`kepala_madin_${kepalaMadinTarget}_id`, gid);
      localStorage.setItem(`kepala_madin_${kepalaMadinTarget}_phone`, phone);
    }
    // Simpan ke database agar permanen
    saveTemplate(`kepala_madin_${kepalaMadinTarget}_id`, gid);
    if (phone) {
      saveTemplate(`kepala_madin_${kepalaMadinTarget}_phone`, phone);
    }
  };

  const toggleRekapCategory = (cat: string) => {
    setRekapCategories(prev => {
      if (prev.includes(cat)) {
        if (prev.length === 1) return prev; // Minimal 1 kategori
        return prev.filter(c => c !== cat);
      } else {
        return [...prev, cat];
      }
    });
  };

  const handleSendRekapWA = async (mode: 'send_now' | 'schedule_monthly') => {
    if (mode === 'schedule_monthly') {
      setIsRekapScheduling(true);
    } else {
      setIsRekapSending(true);
    }
    setRekapStatusMsg(null);

    try {
      const res = await fetch('/api/wa-scheduler/bulk-rekap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(rekapMassalModeRentang
            ? { tanggal_dari: rekapMassalTanggalDari, tanggal_sampai: rekapMassalTanggalSampai }
            : { bulan: rekapBulan, tahun: rekapTahun }),
          categories: rekapCategories,
          template: pesanRekapGuruTemplate,
          mode,
          expiry_days: rekapMassalExpiryDays,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setRekapStatusMsg({
          type: 'success',
          text: data.message,
          details: data.results,
        });
      } else {
        setRekapStatusMsg({
          type: 'error',
          text: data.error || 'Gagal memproses pengiriman rekapitulasi.',
        });
      }
    } catch {
      setRekapStatusMsg({
        type: 'error',
        text: 'Kesalahan jaringan saat mengirim rekapitulasi.',
      });
    } finally {
      setIsRekapSending(false);
      setIsRekapScheduling(false);
    }
  };

  const handleSendKepalaMadin = async (mode: 'send_now' | 'schedule_monthly') => {
    if (!kepalaMadinPhone.trim()) {
      alert('Silakan pilih guru Kepala Madin atau masukkan nomor WhatsApp tujuan terlebih dahulu.');
      return;
    }
    if (mode === 'schedule_monthly') setIsKepalaMadinScheduling(true);
    else setIsKepalaMadinSending(true);
    setKepalaMadinStatusMsg(null);

    try {
      const selectedGuru = guruList.find(g => String(g.guru_id) === String(selectedKepalaMadinId));
      const targetLabel = kepalaMadinTarget === 'putri' ? 'Kepala Madin Putri' : kepalaMadinTarget === 'putra' ? 'Kepala Madin Putra' : 'Kepala Madrasah Diniyah';
      const effectiveNama = selectedGuru?.nama || kepalaMadinNama || targetLabel;

      const res = await fetch('/api/wa-scheduler/rekap-kepala-madin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(rekapMassalModeRentang
            ? { tanggal_dari: rekapMassalTanggalDari, tanggal_sampai: rekapMassalTanggalSampai }
            : { bulan: rekapBulan, tahun: rekapTahun }),
          target_wilayah: kepalaMadinTarget,
          kepala_nama: effectiveNama,
          phone_number: kepalaMadinPhone,
          template: pesanKepalaMadinTemplate,
          mode,
          expiry_days: rekapMassalExpiryDays,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setKepalaMadinStatusMsg({ type: 'success', text: data.message });
      } else {
        setKepalaMadinStatusMsg({ type: 'error', text: data.error || 'Gagal mengirim laporan ke Kepala Madin.' });
      }
    } catch {
      setKepalaMadinStatusMsg({ type: 'error', text: 'Kesalahan jaringan saat mengirim laporan.' });
    } finally {
      setIsKepalaMadinSending(false);
      setIsKepalaMadinScheduling(false);
    }
  };

  const [saveStatus, setSaveStatus] = useState<Record<string, string>>({});

  const saveTemplate = async (key: string, value: string) => {
    if (role === 'tamu' || role === 'wali_murid' || role === 'wali_alumni') {
      alert('Akses ditolak: Mode tamu tidak diizinkan mengubah templat');
      return;
    }
    setSaveStatus(prev => ({ ...prev, [key]: 'saving' }));
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(key, value);
      }
      const res = await fetch('/api/settings/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });
      const data = await res.json();
      if (data.success) {
        setSaveStatus(prev => ({ ...prev, [key]: 'saved' }));
        setTimeout(() => {
          setSaveStatus(prev => ({ ...prev, [key]: '' }));
        }, 4000);
      } else {
        setSaveStatus(prev => ({ ...prev, [key]: 'error' }));
      }
    } catch (err) {
      setSaveStatus(prev => ({ ...prev, [key]: 'error' }));
    }
  };

  const resetTemplate = async (key: string, defaultValue: string, setter: (val: string) => void) => {
    setter(defaultValue);
    if (typeof window !== 'undefined') {
      localStorage.removeItem(key);
    }
    setSaveStatus(prev => ({ ...prev, [key]: 'resetting' }));
    try {
      await fetch('/api/settings/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset', key }),
      });
      setSaveStatus(prev => ({ ...prev, [key]: 'reset' }));
      setTimeout(() => {
        setSaveStatus(prev => ({ ...prev, [key]: '' }));
      }, 4000);
    } catch (err) {}
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const storedWali = localStorage.getItem('wa_template_wali');
      if (storedWali) setPesanWaliTemplate(storedWali);

      const storedRekapWali = localStorage.getItem('wa_template_wali_rekap');
      if (storedRekapWali) setPesanRekapWaliTemplate(storedRekapWali);

      const storedWaliInfo = localStorage.getItem('wa_template_wali_info');
      if (storedWaliInfo) setPesanWaliInfoTemplate(storedWaliInfo);

      const storedGuru = localStorage.getItem('wa_template_guru');
      if (storedGuru) setPesanGuruTemplate(storedGuru);

      const storedGuruInfo = localStorage.getItem('wa_template_guru_info');
      if (storedGuruInfo) setPesanGuruInfoTemplate(storedGuruInfo);

      const storedBilling = localStorage.getItem('wa_template_billing');
      if (storedBilling) setPesanBillingTemplate(storedBilling);

      const storedGuruRekap = localStorage.getItem('wa_template_guru_rekap');
      if (storedGuruRekap) {
        if (storedGuruRekap.includes('*Daftar Kelas & Mapel yang Diampu:*') || storedGuruRekap.includes('{daftar_kelas}')) {
          setPesanRekapGuruTemplate(DEFAULT_REKAP_GURU_TEMPLATE);
          localStorage.setItem('wa_template_guru_rekap', DEFAULT_REKAP_GURU_TEMPLATE);
        } else {
          setPesanRekapGuruTemplate(storedGuruRekap);
        }
      }

      const storedInputNilai = localStorage.getItem('wa_template_input_nilai_guru');
      if (storedInputNilai) setPesanInputNilaiGuruTemplate(storedInputNilai);

      const storedInputNilaiStaff = localStorage.getItem('wa_template_input_nilai_staff');
      if (storedInputNilaiStaff) setPesanInputNilaiStaffTemplate(storedInputNilaiStaff);

      const storedKepalaMadin = localStorage.getItem('wa_template_kepala_madin');
      if (storedKepalaMadin) {
        if (!storedKepalaMadin.includes('{nama_kepala}')) {
          let updated = storedKepalaMadin;
          if (updated.includes('Yth. *Kepala Madrasah Diniyah (Madin)*')) {
            updated = updated.replace('Yth. *Kepala Madrasah Diniyah (Madin)*', 'Yth. *Kepala Madrasah Diniyah (Madin)*\n*{nama_kepala}*');
          } else if (updated.includes('Yth. *Kepala Madrasah Diniyah*')) {
            updated = updated.replace('Yth. *Kepala Madrasah Diniyah*', 'Yth. *Kepala Madrasah Diniyah*\n*{nama_kepala}*');
          } else if (updated.includes('Yth.')) {
            updated = updated.replace('Yth.', 'Yth. *{nama_kepala}*\n');
          }
          setPesanKepalaMadinTemplate(updated);
          localStorage.setItem('wa_template_kepala_madin', updated);
        } else {
          setPesanKepalaMadinTemplate(storedKepalaMadin);
        }
      }

      try {
        const storageKey = 'wa_reminded_teachers';
        const stored = localStorage.getItem(storageKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          const now = new Date().getTime();
          if (now - parsed.timestamp > 10800000) {
            localStorage.removeItem(storageKey);
            setSentReminderIds({});
          } else {
            setSentReminderIds(parsed.data || {});
          }
        }
      } catch (e) {
        setSentReminderIds({});
      }
    }

    // Ambil templat dari Database agar selalu sinkron dan permanen (bahkan jika cache browser dibersihkan)
    fetch('/api/settings/templates')
      .then(res => res.json())
      .then(data => {
        if (data.success && data.templates) {
          const t = data.templates;
          if (t.wa_template_wali) {
            setPesanWaliTemplate(t.wa_template_wali);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_wali', t.wa_template_wali);
          }
          if (t.wa_template_wali_rekap) {
            setPesanRekapWaliTemplate(t.wa_template_wali_rekap);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_wali_rekap', t.wa_template_wali_rekap);
          }
          if (t.wa_template_wali_info) {
            setPesanWaliInfoTemplate(t.wa_template_wali_info);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_wali_info', t.wa_template_wali_info);
          }
          if (t.wa_template_guru) {
            setPesanGuruTemplate(t.wa_template_guru);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_guru', t.wa_template_guru);
          }
          if (t.wa_template_guru_info) {
            setPesanGuruInfoTemplate(t.wa_template_guru_info);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_guru_info', t.wa_template_guru_info);
          }
          if (t.wa_template_guru_rekap) {
            if (
              t.wa_template_guru_rekap.includes('*Daftar Kelas & Mapel yang Diampu:*') ||
              t.wa_template_guru_rekap.includes('{daftar_kelas}') ||
              t.wa_template_guru_rekap.includes('Klarifikasi Rekap') ||
              t.wa_template_guru_rekap.includes('hadir mengajar atau bertugas secara mandiri')
            ) {
              setPesanRekapGuruTemplate(DEFAULT_REKAP_GURU_TEMPLATE);
              if (typeof window !== 'undefined') localStorage.setItem('wa_template_guru_rekap', DEFAULT_REKAP_GURU_TEMPLATE);
            } else {
              setPesanRekapGuruTemplate(t.wa_template_guru_rekap);
              if (typeof window !== 'undefined') localStorage.setItem('wa_template_guru_rekap', t.wa_template_guru_rekap);
            }
          }
          if (t.wa_template_input_nilai_guru) {
            setPesanInputNilaiGuruTemplate(t.wa_template_input_nilai_guru);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_input_nilai_guru', t.wa_template_input_nilai_guru);
          }
          if (t.wa_template_input_nilai_staff) {
            setPesanInputNilaiStaffTemplate(t.wa_template_input_nilai_staff);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_input_nilai_staff', t.wa_template_input_nilai_staff);
          }
          if (t.wa_template_kepala_madin) {
            let tmpl = t.wa_template_kepala_madin;
            if (!tmpl.includes('{nama_kepala}')) {
              if (tmpl.includes('Yth. *Kepala Madrasah Diniyah (Madin)*')) {
                tmpl = tmpl.replace('Yth. *Kepala Madrasah Diniyah (Madin)*', 'Yth. *Kepala Madrasah Diniyah (Madin)*\n*{nama_kepala}*');
              } else if (tmpl.includes('Yth. *Kepala Madrasah Diniyah*')) {
                tmpl = tmpl.replace('Yth. *Kepala Madrasah Diniyah*', 'Yth. *Kepala Madrasah Diniyah*\n*{nama_kepala}*');
              } else if (tmpl.includes('Yth.')) {
                tmpl = tmpl.replace('Yth.', 'Yth. *{nama_kepala}*\n');
              }
            }
            setPesanKepalaMadinTemplate(tmpl);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_kepala_madin', tmpl);
          }
          if (t.wa_template_billing) {
            setPesanBillingTemplate(t.wa_template_billing);
            if (typeof window !== 'undefined') localStorage.setItem('wa_template_billing', t.wa_template_billing);
          }

          // Sinkronkan akun & nomor Kepala Madin dari database
          if (t.kepala_madin_putra_id && typeof window !== 'undefined') localStorage.setItem('kepala_madin_putra_id', t.kepala_madin_putra_id);
          if (t.kepala_madin_putra_phone && typeof window !== 'undefined') localStorage.setItem('kepala_madin_putra_phone', t.kepala_madin_putra_phone);
          if (t.kepala_madin_putri_id && typeof window !== 'undefined') localStorage.setItem('kepala_madin_putri_id', t.kepala_madin_putri_id);
          if (t.kepala_madin_putri_phone && typeof window !== 'undefined') localStorage.setItem('kepala_madin_putri_phone', t.kepala_madin_putri_phone);
          if (t.kepala_madin_all_id && typeof window !== 'undefined') localStorage.setItem('kepala_madin_all_id', t.kepala_madin_all_id);
          if (t.kepala_madin_all_phone && typeof window !== 'undefined') localStorage.setItem('kepala_madin_all_phone', t.kepala_madin_all_phone);

          const curGid = t[`kepala_madin_${kepalaMadinTarget}_id`];
          const curPhone = t[`kepala_madin_${kepalaMadinTarget}_phone`];
          if (curGid) setSelectedKepalaMadinId(curGid);
          if (curPhone) setKepalaMadinPhone(curPhone);
        }
      })
      .catch(() => {});

    // Ambil status mode libur
    fetch(`/api/settings?public=1&t=${Date.now()}`, { cache: 'no-store' })
      .then(res => res.json())
      .then(data => {
        if (data.success && (data.data?.mode_libur === '1' || data.data?.mode_libur === 'true')) {
          setIsModeLibur(true);
        }
      })
      .catch(() => {});

    // Ambil detail profil untuk mendapatkan role
    fetch('/api/auth/me')
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          const userRole = data.user.role;
          setRole(userRole);
          if (userRole === 'tamu' || userRole === 'wali_murid' || userRole === 'wali_alumni') {
            router.replace('/dashboard/rekapitulasi');
            return;
          }
          setIsPengasuh(!!(data.user.is_pengasuh || data.user.isPengasuh || userRole === 'pengasuh'));
          // Untuk guru/pengurus_asrama: filter tipe jadwal berdasarkan jadwal aktual
          if (userRole !== 'admin' && userRole !== 'staff') {
            fetch('/api/absen/jadwal')
              .then(r => r.json())
              .then(jData => {
                if (jData.success && jData.data) {
                  const types = new Set<string>();
                  jData.data.forEach((s: any) => {
                    if (s.tipe === 'quran') types.add('quran');
                    else if (s.tipe === 'madin') types.add('madin');
                    else if (s.tipe === 'kegiatan') types.add('kamar');
                  });
                  if (types.size > 0) {
                    setUserScheduleTypes(types);
                    // Jika tipePesan saat ini tidak ada di jadwal user, ganti ke yang pertama
                    setTipePesan(prev => types.has(prev) ? prev : (Array.from(types)[0] as any));
                  }
                }
              })
              .catch(() => {});

            // Filter available rekap tipes berdasarkan jadwal guru (sama persis dengan halaman rekapitulasi)
            fetch('/api/jadwal')
              .then(r => r.json())
              .then(jadwalData => {
                if (jadwalData.success && Array.isArray(jadwalData.data)) {
                  const activeTipes = (['madin', 'quran', 'kegiatan'] as const).filter(t =>
                    jadwalData.data.some((j: any) => j.tipe === t)
                  );
                  if (activeTipes.length > 0) {
                    setAvailableRekapTipes(activeTipes);
                    setRekapFilter(prev => {
                      const nextTipe = activeTipes.includes(prev.tipe as any) ? prev.tipe : activeTipes[0];
                      if (nextTipe !== prev.tipe) {
                        loadRekapOptions(nextTipe);
                      }
                      return { ...prev, tipe: nextTipe };
                    });
                  }
                }
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {});

    // Ambil list santri untuk WA
    fetch('/api/whatsapp-list')
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setMuridList(data.data);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));

    // Ambil list guru untuk WA Guru (Admin/Staff)
    fetch('/api/guru')
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setGuruList(data.data);
        }
      })
      .catch(() => {});

    // Scroll to WA Wali Murid section if redirecting from input absen
    const hasRedirectParams = searchParams.get('kegiatan') && searchParams.get('kelas');
    if (hasRedirectParams) {
      setTimeout(() => {
        const el = document.getElementById('siaran-wa-manual');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 500);
    }
  }, [searchParams]);

  // Listener event pintasan pengingat guru dari sidebar / navbar
  useEffect(() => {
    const handleOpen = () => {
      setIsGuruCardOpen(true);
      setGuruCardTab('auto');
      setTimeout(() => {
        const el = document.getElementById('tab-pilihan-pengingat') || document.getElementById('daftar-pengingat-guru') || document.getElementById('pengingat-guru-aktif');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    };
    window.addEventListener('open-guru-reminders', handleOpen);
    return () => window.removeEventListener('open-guru-reminders', handleOpen);
  }, []);

  // Scroll to reminder section if param remind=true and role is loaded
  useEffect(() => {
    if (isRemindParam && (role === 'admin' || role === 'staff')) {
      setIsGuruCardOpen(true);
      setGuruCardTab('auto');
      const performScroll = () => {
        const el = document.getElementById('tab-pilihan-pengingat') || document.getElementById('daftar-pengingat-guru') || document.getElementById('pengingat-guru-aktif');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };

      const timer1 = setTimeout(performScroll, 300);
      const timer2 = setTimeout(performScroll, 700);
      return () => {
        clearTimeout(timer1);
        clearTimeout(timer2);
      };
    }
  }, [isRemindParam, role, searchParams, loadingReminders]);

  // Auto-buka kartu guru & tab yang sesuai jika ada URL param guru_tab
  useEffect(() => {
    const guruTabParam = searchParams.get('guru_tab');
    if (guruTabParam && ['auto', 'manual', 'rekap', 'input_nilai', 'info_akun'].includes(guruTabParam)) {
      if (role === 'admin' || role === 'staff') {
        setIsGuruCardOpen(true);
        setGuruCardTab(guruTabParam as any);
        const timer = setTimeout(() => {
          const el = document.getElementById('pengingat-guru-aktif');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 350);
        return () => clearTimeout(timer);
      }
    }
  }, [searchParams, role]);

  const fetchActiveReminders = () => {
    setLoadingReminders(true);
    fetch(`/api/jadwal/active?t=${Date.now()}`)
      .then(async res => {
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.error('[API ERROR] /api/jadwal/active status:', res.status, errData);
          throw new Error(errData.error || `HTTP error ${res.status}`);
        }
        return res.json();
      })
      .then(data => {
        if (data.success) {
          setActiveReminders(data.data || []);
        } else {
          console.error('[API ERROR] success is false:', data);
        }
        setLoadingReminders(false);
      })
      .catch((err) => {
        console.error('[FETCH ERROR] failed to fetch active reminders:', err);
        setLoadingReminders(false);
      });
  };

  useEffect(() => {
    if (role === 'admin' || role === 'staff') {
      fetchActiveReminders();
    }
  }, [role]);

  const markReminderAsSent = (reminderKey: string) => {
    setSentReminderIds(prev => {
      const newState = { ...prev, [reminderKey]: true };
      localStorage.setItem('wa_reminded_teachers', JSON.stringify({
        timestamp: new Date().getTime(),
        data: newState
      }));
      return newState;
    });
  };

  // State WA Scheduler Automation
  const [isSchedulerSending, setIsSchedulerSending] = useState(false);
  const [isClearingPending, setIsClearingPending] = useState(false);
  const [schedulerModalOpen, setSchedulerModalOpen] = useState(false);
  const [schedulerMode, setSchedulerMode] = useState<'active_today' | 'all_schedules'>('active_today');
  const [schedulerCategories, setSchedulerCategories] = useState<string[]>(['madin']); // Default Madin sesuai permintaan user
  const [schedulerLeadTime, setSchedulerLeadTime] = useState(15);
  const [schedulerIsLoop, setSchedulerIsLoop] = useState(true);
  const [schedulerStatusMsg, setSchedulerStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string; details?: any[] } | null>(null);
  const [sendingSingleKey, setSendingSingleKey] = useState<string | null>(null);

  // Sinkronisasi schedulerLeadTime & schedulerIsLoop dari pengaturan DB agar konsisten dengan halaman Pengaturan
  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then(json => {
        if (json.success && json.data) {
          const lt = parseInt(json.data.wa_scheduler_lead_time);
          if (!isNaN(lt)) setSchedulerLeadTime(lt);
          setSchedulerIsLoop(json.data.wa_scheduler_is_loop !== '0');
        }
      })
      .catch(() => {/* Gunakan default jika gagal */});
  }, []);

  const toggleSchedulerCategory = (cat: string) => {
    setSchedulerCategories(prev => {
      if (prev.includes(cat)) {
        if (prev.length === 1) return prev; // Minimal 1 kategori tetap aktif
        return prev.filter(c => c !== cat);
      } else {
        return [...prev, cat];
      }
    });
  };

  // Batalkan & Hapus semua antrean di wa.quizb.my.id saat libur mendadak
  const handleClearPending = async () => {
    if (!window.confirm('Batalkan & hapus SEMUA antrean pesan otomatis di WA Scheduler?\n\nTindakan ini akan menghentikan pengiriman pesan di gateway wa.quizb.my.id seketika agar tidak ada guru yang menerima notifikasi saat pondok libur.')) return;
    setIsClearingPending(true);
    setSchedulerStatusMsg(null);
    try {
      const res = await fetch('/api/wa-scheduler/clear-pending', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.success) {
        setSchedulerStatusMsg({ type: 'success', text: data.message || 'Semua antrean pengiriman otomatis berhasil dibatalkan dan dibersihkan!' });
      } else {
        setSchedulerStatusMsg({ type: 'error', text: data.error ?? 'Gagal membatalkan antrean.' });
      }
    } catch {
      setSchedulerStatusMsg({ type: 'error', text: 'Kesalahan jaringan saat menghapus antrean.' });
    } finally {
      setIsClearingPending(false);
    }
  };

  // Aktifkan kembali & jadwalkan ulang pengiriman otomatis (sinkron dengan Settings)
  const [isReschedulingNotif, setIsReschedulingNotif] = useState(false);
  const handleRescheduleNotif = async () => {
    if (!window.confirm('Aktifkan & jadwalkan ulang seluruh pengingat mengajar otomatis ke dewan guru?')) return;
    setIsReschedulingNotif(true);
    setSchedulerStatusMsg(null);
    try {
      const res = await fetch('/api/wa-scheduler/bulk-reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'all_schedules',
          categories: schedulerCategories,
          leadTimeMinutes: schedulerLeadTime,
          isLoop: schedulerIsLoop ? 1 : 0,
          customTemplate: pesanGuruTemplate,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSchedulerStatusMsg({ type: 'success', text: data.message || 'Pengiriman otomatis berhasil diaktifkan & dijadwalkan ulang!' });
      } else {
        setSchedulerStatusMsg({ type: 'error', text: data.error || 'Gagal menjadwalkan ulang pengiriman.' });
      }
    } catch {
      setSchedulerStatusMsg({ type: 'error', text: 'Kesalahan jaringan saat menjadwalkan ulang.' });
    } finally {
      setIsReschedulingNotif(false);
    }
  };

  const cleanPhoneStr = (p: string | null | undefined) => {
    if (!p) return '';
    let c = p.toString().trim().replace(/[^0-9+]/g, '');
    if (c.startsWith('+')) c = c.substring(1);
    if (c.startsWith('0')) c = '62' + c.substring(1);
    else if (c.startsWith('8')) c = '62' + c;
    return c;
  };

  const handleBulkScheduleWA = async (overrideMode?: 'active_today' | 'all_schedules') => {
    const targetMode = overrideMode || schedulerMode;
    setIsSchedulerSending(true);
    setSchedulerStatusMsg(null);
    try {
      const res = await fetch('/api/wa-scheduler/bulk-reminder', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: targetMode,
          categories: schedulerCategories,
          leadTimeMinutes: schedulerLeadTime,
          isLoop: targetMode === 'all_schedules' ? (schedulerIsLoop ? 1 : 0) : 0,
          customTemplate: pesanGuruTemplate
        })
      });

      // Deteksi jika server mengembalikan HTML (error page / redirect)
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const htmlText = await res.text();
        console.error('Non-JSON response from bulk-reminder:', res.status, htmlText.slice(0, 300));
        setSchedulerStatusMsg({
          type: 'error',
          text: res.status === 401
            ? 'Sesi login habis. Silakan refresh halaman dan login ulang.'
            : `Server error (HTTP ${res.status}). Coba refresh halaman lalu coba lagi.`
        });
        return;
      }

      const data = await res.json();
      if (data.success) {
        setSchedulerStatusMsg({
          type: 'success',
          text: data.message || `Berhasil menjadwalkan ${data.sent} pesan ke antrean WA Scheduler!`,
          details: data.results
        });
        // Update status terkirim
        if (data.results && Array.isArray(data.results)) {
          data.results.forEach((r: any) => {
            if (r.success) {
              const matched = activeReminders.find(ar => cleanPhoneStr(ar.guru_whatsapp) === r.phone);
              if (matched) {
                const key = `${matched.tipe}_${matched.jadwal_id}_${new Date().toLocaleDateString()}`;
                markReminderAsSent(key);
              }
            }
          });
        }
      } else {
        setSchedulerStatusMsg({
          type: 'error',
          text: data.error || 'Gagal mengirim antrean ke WA Scheduler'
        });
      }
    } catch (err: any) {
      setSchedulerStatusMsg({
        type: 'error',
        text: 'Kesalahan jaringan: ' + err.message
      });
    } finally {
      setIsSchedulerSending(false);
    }
  };

  const handleSingleScheduleWA = async (r: any) => {
    const reminderKey = `${r.tipe}_${r.jadwal_id}_${new Date().toLocaleDateString()}`;
    setSendingSingleKey(reminderKey);
    try {
      const res = await fetch('/api/wa-scheduler/bulk-reminder', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'custom_list',
          customItems: [r],
          leadTimeMinutes: schedulerLeadTime,
          isLoop: 0,
          customTemplate: pesanGuruTemplate
        })
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        alert(res.status === 401 ? 'Sesi login habis. Silakan login ulang.' : `Server error (HTTP ${res.status}). Silakan coba sesaat lagi.`);
        return;
      }

      const data = await res.json();
      if (data.success && data.sent > 0) {
        markReminderAsSent(reminderKey);
        alert(`Jadwal pengingat otomatis untuk ${r.guru_nama} berhasil didaftarkan ke antrean WA Scheduler!`);
      } else {
        const err = data.results?.[0]?.error || data.error || 'Gagal menjadwalkan ke WA Scheduler';
        alert(`Gagal: ${err}`);
      }
    } catch (err: any) {
      alert(`Kesalahan jaringan: ${err.message}`);
    } finally {
      setSendingSingleKey(null);
    }
  };

  // Fetch daftar kelas/kamar sesuai tipePesan (terbatasi dinamis oleh API kelas sesuai role yang login)
  useEffect(() => {
    // Jika "Semua Kegiatan" dipilih, tidak perlu fetch kelas
    if (tipePesan === 'semua') {
      setListKategori([]);
      setSelectedKategoriId('all');
      setSelectedKategoriNama('');
      setLoadingKategori(false);
      return;
    }
    setLoadingKategori(true);
    fetch(`/api/kelas?type=${tipePesan === 'kamar' ? 'kamar' : tipePesan}&aggregate=true`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setListKategori(data.data);
          if (data.data.length > 0) {
            // Jika ada initKelas, gunakan, jika tidak pakai 'all'
            if (initKelas && data.data.find((k:any) => k.id.toString() === initKelas)) {
                setSelectedKategoriId(initKelas);
                setSelectedKategoriNama(data.data.find((k:any) => k.id.toString() === initKelas).nama);
            } else {
                setSelectedKategoriId('all');
                setSelectedKategoriNama('');
            }
          } else {
            setSelectedKategoriId('');
            setSelectedKategoriNama('');
          }
        } else {
          setListKategori([]);
          setSelectedKategoriId('');
          setSelectedKategoriNama('');
        }
        setLoadingKategori(false);
      })
      .catch(() => {
        setListKategori([]);
        setSelectedKategoriId('');
        setSelectedKategoriNama('');
        setLoadingKategori(false);
      });
  }, [tipePesan]);

  const handleKategoriChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedKategoriId(val);
    if (val === 'all') {
      setSelectedKategoriNama('');
    } else {
      const found = listKategori.find(k => k.id.toString() === val);
      if (found) setSelectedKategoriNama(found.nama);
    }
  };

  const [sentWaIds, setSentWaIds] = useState<Record<number, boolean>>({});

  // Load state from localStorage on mount and clear if older than 3 hours
  useEffect(() => {
    try {
      const storageKey = `wa_sent_${tipePesan}_${selectedKategoriId}`;
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        const now = new Date().getTime();
        // Cek apakah data sudah lebih dari 3 jam (3 * 60 * 60 * 1000 = 10800000 ms)
        if (now - parsed.timestamp > 10800000) {
          localStorage.removeItem(storageKey);
          setSentWaIds({});
        } else {
          setSentWaIds(parsed.data || {});
        }
      } else {
        setSentWaIds({});
      }
    } catch (e) {
      setSentWaIds({});
    }
  }, [tipePesan, selectedKategoriId]);

  const markAsSent = (muridId: number) => {
    setSentWaIds(prev => {
      const newState = { ...prev, [muridId]: true };
      const storageKey = `wa_sent_${tipePesan}_${selectedKategoriId}`;
      localStorage.setItem(storageKey, JSON.stringify({
        timestamp: new Date().getTime(),
        data: newState
      }));
      return newState;
    });
  };

  const formatPhoneNumber = (phone: string) => {
    if (!phone) return '';
    let p = phone.replace(/\D/g, '');
    if (p.startsWith('0')) p = '62' + p.substring(1);
    return p;
  };

  const getWaLink = (murid: any) => {
    const phone = formatPhoneNumber(murid.no_wali);
    if (!phone) return '#';

    if (manualMode === 'info_akun') {
      const username = (murid.nis && murid.nis.trim() !== '') ? murid.nis.trim() : `2026${murid.murid_id}`;
      const password = (murid.nis && murid.nis.trim() !== '') ? murid.nis.trim() : `2026${murid.murid_id}`;
      const text = pesanWaliInfoTemplate
        .replace(/{nama_santri}/g, murid.nama)
        .replace(/{username}/g, username)
        .replace(/{password}/g, password);
      return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
    }

    let tipeLabel = tipePesan === 'madin' ? 'Kegiatan Madin' : tipePesan === 'quran' ? "Kegiatan Al-Qur'an" : tipePesan === 'semua' ? 'Kegiatan Pesantren' : 'Kegiatan Asrama';
    let tempatLabel = selectedKategoriNama ? `${selectedKategoriNama}` : '';

    const text = pesanWaliTemplate
      .replace(/{nama_santri}/g, murid.nama)
      .replace(/{kegiatan}/g, tipeLabel)
      .replace(/{kelas}/g, tempatLabel || '-')
      .replace(/{status}/g, statusAbsen)
      .replace(/{link_laporan}/g, 'https://app.ppmawar.or.id/dashboard/rekapitulasi');

    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  // Helpers Rekapitulasi Presensi (Siaran WhatsApp Manual ke Wali)
  const loadRekapOptions = async (tipe: string) => {
    if (tipe === 'all') {
      setRekapOptions([]);
      setRekapFilter(prev => ({ ...prev, target_id: 'all' }));
      setRekapSubFilter('');
      setLoadingRekapOptions(false);
      return;
    }
    setLoadingRekapOptions(true);
    try {
      const res = await fetch(`/api/kelas?type=${tipe}&aggregate=true`);
      const json = await res.json();
      if (json.success && json.data.length > 0) {
        let optData = json.data as any[];
        if (tipe === 'kegiatan') {
          const seen = new Map<string, boolean>();
          optData = optData.filter((item: any) => {
            const norm = (item.nama as string).replace(/[-\s]/g, '').toLowerCase();
            if (seen.has(norm)) return false;
            seen.set(norm, true);
            return true;
          });
        }
        setRekapOptions(optData);
        const firstId = optData[0]?.id?.toString() || '';
        setRekapFilter(prev => ({ ...prev, target_id: firstId }));
        loadRekapSubFilter(tipe, firstId);
      } else {
        setRekapOptions([]);
        setRekapFilter(prev => ({ ...prev, target_id: '' }));
      }
    } catch (_) {
      setRekapOptions([]);
    } finally {
      setLoadingRekapOptions(false);
    }
  };

  const loadRekapSubFilter = async (tipe: string, targetId: string) => {
    if (!targetId || ['all', 'putra', 'putri', 'SEMUA'].includes(targetId) || targetId.startsWith('asrama_')) {
      setRekapSubFilterOptions([]);
      setRekapSubFilter('');
      return;
    }
    setLoadingRekapSubFilter(true);
    try {
      const qs = new URLSearchParams({ tipe, target_id: targetId }).toString();
      const res = await fetch(`/api/rekapitulasi/sub-filter?${qs}`);
      const json = await res.json();
      if (json.success && json.data.length > 0) {
        setRekapSubFilterOptions(json.data.map((r: any) => r.nama));
      } else {
        setRekapSubFilterOptions([]);
      }
    } catch (_) {
      setRekapSubFilterOptions([]);
    } finally {
      setLoadingRekapSubFilter(false);
    }
  };

  const fetchRekapData = async () => {
    // Validasi: jika bukan "Semua Kategori" dan tidak ada target, minta pilih kelas
    if (rekapFilter.tipe !== 'all' && !rekapFilter.target_id) {
      setRekapErrorMsg('Silakan pilih kelas / kamar terlebih dahulu.');
      return;
    }
    setLoadingRekapData(true);
    setRekapErrorMsg('');
    try {
      const expiryParam = (rekapExpiryDays && rekapExpiryDays >= 1) ? rekapExpiryDays : 7;

      // Jika "Semua Kategori" dipilih, fetch semua tipe secara berurutan dan gabungkan
      if (rekapFilter.tipe === 'all') {
        const allTipes = availableRekapTipes; // ['madin', 'quran', 'kegiatan']
        const allResults: any[] = [];
        for (const tipe of allTipes) {
          const params = new URLSearchParams({
            tipe,
            target_id: 'all',
            expiry: String(expiryParam),
            ...(rekapModeRentang ? {
              tanggal_dari: rekapFilter.tanggal_dari,
              tanggal_sampai: rekapFilter.tanggal_sampai,
            } : {
              bulan: rekapFilter.bulan,
              tahun: rekapFilter.tahun,
            }),
          });
          try {
            const res = await fetch(`/api/rekapitulasi?${params.toString()}`);
            const json = await res.json();
            if (json.success && json.data) {
              // Tandai data dengan tipe-nya supaya bisa dibedakan
              allResults.push(...json.data.map((d: any) => ({ ...d, _tipe: tipe })));
            }
          } catch (_) { /* skip tipe yang gagal */ }
        }
        // Deduplikasi berdasarkan murid_id (atau id)
        const seen = new Set<string>();
        const deduped = allResults.filter(item => {
          const key = String(item.id || item.murid_id || item.nama);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        setRekapData(deduped);
        setHasFetchedRekap(true);
        return;
      }

      const params = new URLSearchParams({
        tipe: rekapFilter.tipe,
        target_id: rekapFilter.target_id || 'all',
        expiry: String(expiryParam),
        ...(rekapModeRentang ? {
          tanggal_dari: rekapFilter.tanggal_dari,
          tanggal_sampai: rekapFilter.tanggal_sampai,
        } : {
          bulan: rekapFilter.bulan,
          tahun: rekapFilter.tahun,
        }),
      });
      if (rekapSubFilter) params.set('sub_filter', rekapSubFilter);

      const res = await fetch(`/api/rekapitulasi?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setRekapData(json.data || []);
        setHasFetchedRekap(true);
      } else {
        setRekapErrorMsg(json.error || 'Gagal mengambil data rekap.');
      }
    } catch (err: any) {
      setRekapErrorMsg('Terjadi kesalahan jaringan: ' + err.message);
    } finally {
      setLoadingRekapData(false);
    }
  };

  const getWaWaliRekapLink = (item: any) => {
    const rawPhone = item.no_wali || item.no_hp_wali || item.no_hp || '';
    const phone = formatPhoneNumber(rawPhone);
    if (!phone) return '#';

    const hadir = Number(item.hadir || 0);
    const izin = Number(item.izin || 0);
    const sakit = Number(item.sakit || 0);
    const alpha = Number(item.alpha || 0);
    const total = Number(item.total || (hadir + izin + sakit + alpha));
    const persentase = total > 0 ? Math.round((hadir / total) * 100) : 0;

    const effectiveTipe = item._tipe || rekapFilter.tipe;
    let tipeLabel = effectiveTipe === 'madin' ? 'Madin' : effectiveTipe === 'quran' ? "Al-Qur'an" : effectiveTipe === 'all' ? 'Semua Kategori' : 'Kegiatan Asrama';
    let tempatLabel = (rekapFilter.target_id === 'all' || rekapFilter.tipe === 'all')
      ? (item.kelas_nama || item.nama_kelas || item.nama_kamar || 'Semua Kelas')
      : (rekapOptions.find(o => o.id.toString() === rekapFilter.target_id)?.nama || 'Kelas');
    
    let periodeLabel = '';
    if (rekapModeRentang) {
      periodeLabel = `${rekapFilter.tanggal_dari} s/d ${rekapFilter.tanggal_sampai}`;
    } else {
      const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      periodeLabel = `${months[parseInt(rekapFilter.bulan) - 1]} ${rekapFilter.tahun}`;
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://app.ppmawar.or.id';
    const previewUrl = item.preview_token
      ? `${origin}/rekapitulasi/preview?t=${item.preview_token}`
      : `${origin}/rekapitulasi/preview?murid_id=${item.id}&tipe=${effectiveTipe === 'all' ? 'madin' : effectiveTipe}&target_id=${rekapFilter.target_id || 'all'}&sub_filter=${encodeURIComponent(rekapSubFilter)}`;

    const text = pesanRekapWaliTemplate
      .replace(/{nama_santri}/g, item.nama || '-')
      .replace(/{nis}/g, item.identifier || item.nis || '-')
      .replace(/{tipe}/g, tipeLabel)
      .replace(/{kelas}/g, tempatLabel)
      .replace(/{sub_filter}/g, rekapSubFilter || 'Semua Mapel/Kegiatan')
      .replace(/{periode}/g, periodeLabel)
      .replace(/{hadir}/g, String(hadir))
      .replace(/{izin}/g, String(izin))
      .replace(/{sakit}/g, String(sakit))
      .replace(/{alpha}/g, String(alpha))
      .replace(/{total}/g, String(total))
      .replace(/{persentase}/g, String(persentase))
      .replace(/{link_rekap}/g, previewUrl)
      .replace(/{masa_berlaku}/g, item.token_duration_label || `${rekapExpiryDays || 7} Hari`)
      .replace(/{batas_waktu}/g, item.token_exp_date || '-');

    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  // Filter murid berdasarkan kelas/kamar yang dipilih
  const filteredByKelas = selectedKategoriId && selectedKategoriId !== 'all'
    ? muridList.filter(m => {
        if (tipePesan === 'quran') return m.kelas_quran_id?.toString() === selectedKategoriId;
        if (tipePesan === 'madin') return m.kelas_madin_id?.toString() === selectedKategoriId;
        if (tipePesan === 'kamar') return m.kamar_id?.toString() === selectedKategoriId;
        return false;
      })
    : muridList.filter(m => {
        if (tipePesan === 'semua') return true;
        if (tipePesan === 'quran') return m.kelas_quran_id;
        if (tipePesan === 'madin') return m.kelas_madin_id;
        if (tipePesan === 'kamar') return m.kamar_id;
        return true;
      });

  // Hanya tampilkan hasil jika ada pencarian (min 1 karakter) ATAU jika redirect dari absen (punya parameter)
  const isAutoFilter = initKegiatan && initKelas;
  const hasSearch = search.trim().length > 0 || isAutoFilter || showAllWaliData;
  const filteredMurid = hasSearch
    ? filteredByKelas.filter(m => {
        // Jika ada pencarian teks, cocokkan nama
        if (search.trim().length > 0) {
            return m.nama?.toLowerCase().includes(search.toLowerCase()) ||
                   m.nama_wali?.toLowerCase().includes(search.toLowerCase());
        }
        // Jika dari auto-filter redirect absen, tampilkan santri di kelas yang baru diabsen
        return true;
    })
    : [];


  const selectedGuruObj = guruList.find(g => g.guru_id.toString() === selectedGuruId);
  
  const [selectedJadwalGuru, setSelectedJadwalGuru] = useState('');
  const [guruQuickUrl, setGuruQuickUrl] = useState<string>('');
  const [fetchingQuickUrl, setFetchingQuickUrl] = useState(false);

  const getWaGuruLink = (guru: any) => {
    const phone = formatPhoneNumber(guru.whatsapp);
    if (!phone) return '#';

    let tipeLabel = tipeGuru === 'madin' ? 'Madin' : tipeGuru === 'quran' ? "Al-Qur'an" : 'Asrama';
    let tempatLabel = selectedJadwalGuru || 'Belum ditentukan';
    const linkAbsen = guruQuickUrl || 'https://app.ppmawar.or.id/dashboard/absen';

    const hariTanggal = formatHariTanggalPesantren(undefined, undefined);
    const hariPesantren = formatHariPesantren(undefined, undefined);

    let text = pesanGuruTemplate
      .replace(/{nama_guru}/g, guru.nama)
      .replace(/{hari}/g, hariPesantren)
      .replace(/{hari_tanggal}/g, hariTanggal)
      .replace(/{kegiatan}/g, tipeLabel)
      .replace(/{kelas}/g, tempatLabel)
      .replace(/{jam}/g, 'Sesuai Jadwal')
      .replace(/{link_absen}/g, linkAbsen);

    if (!text.includes(hariTanggal) && !pesanGuruTemplate.includes('{hari_tanggal}')) {
      text = text.replace(/\* Kategori:/i, `* Hari/Tanggal: ${hariTanggal}\n* Kategori:`);
    }

    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  const getWaGuruInfoLink = (guru: any) => {
    const phone = formatPhoneNumber(guru.whatsapp);
    if (!phone) return '#';

    const username = (guru.nip && guru.nip.trim() !== '') ? `2026${guru.nip.trim()}` : `2026${guru.guru_id}`;
    const password = (guru.nip && guru.nip.trim() !== '') ? `2026${guru.nip.trim()}` : `2026${guru.guru_id}`;

    const text = pesanGuruInfoTemplate
      .replace(/{nama_guru}/g, guru.nama)
      .replace(/{username}/g, username)
      .replace(/{password}/g, password);

    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  const getWaGuruReminderLink = (reminder: any) => {
    const phone = formatPhoneNumber(reminder.guru_whatsapp);
    if (!phone) return '#';

    const t = (reminder.tipe || '').toLowerCase();
    let labelMapel = 'Mapel';
    let tipeLabel = 'Madin';
    let valMapel = reminder.mata_pelajaran || '-';

    if (t.includes('quran') || t.includes('qur_an')) {
      labelMapel = 'Majlis';
      tipeLabel = "Al-Qur'an";
      valMapel = reminder.mata_pelajaran || reminder.kelas_nama || "Majlis Qur'an";
    } else if (t.includes('kamar') || t.includes('kegiatan') || t.includes('asrama')) {
      labelMapel = 'Kegiatan';
      tipeLabel = 'Asrama';
      valMapel = reminder.mata_pelajaran || 'Kegiatan Asrama';
    } else {
      labelMapel = 'Mapel';
      tipeLabel = 'Madin';
      valMapel = reminder.mata_pelajaran || 'Pelajaran Diniyah';
    }

    const linkAbsen = reminder.quick_url || 'https://app.ppmawar.or.id/dashboard/absen';

    const hariTanggal = formatHariTanggalPesantren(reminder.target_date, reminder.jam_mulai);
    const hariPesantren = formatHariPesantren(reminder.target_date, reminder.jam_mulai);

    let text = pesanGuruTemplate
      .replace(/{nama_guru}/g, reminder.guru_nama)
      .replace(/{hari}/g, hariPesantren)
      .replace(/{hari_tanggal}/g, hariTanggal)
      .replace(/{kegiatan}/g, tipeLabel)
      .replace(/{label_mapel}/g, labelMapel)
      .replace(/{mapel}/g, valMapel)
      .replace(/{kelas}/g, reminder.kelas_nama)
      .replace(/{jam}/g, `${reminder.jam_mulai.substring(0, 5)} - ${reminder.jam_selesai.substring(0, 5)}`)
      .replace(/{link_absen}/g, linkAbsen);

    if (!text.includes(hariTanggal) && !pesanGuruTemplate.includes('{hari_tanggal}')) {
      text = text.replace(/\* Kategori:/i, `* Hari/Tanggal: ${hariTanggal}\n* Kategori:`);
    }

    if (!text.includes(labelMapel) && !text.includes(valMapel) && valMapel !== '-') {
      text = text.replace(
        new RegExp(`(\\* Kategori:.*?\\n)`, 'i'),
        `$1* ${labelMapel}: ${valMapel}\n`
      );
    }

    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  // Get options for Jadwal based on selected Guru and Tipe
  let jadwalOptions: string[] = [];
  if (selectedGuruObj) {
    if (tipeGuru === 'madin') jadwalOptions = selectedGuruObj.kelas_madin || [];
    else if (tipeGuru === 'quran') jadwalOptions = selectedGuruObj.kelas_quran || [];
    else if (tipeGuru === 'kamar') jadwalOptions = selectedGuruObj.kamar || [];
  }

  // Update selectedJadwalGuru when options change
  useEffect(() => {
    if (jadwalOptions.length > 0 && !jadwalOptions.includes(selectedJadwalGuru)) {
      setSelectedJadwalGuru(jadwalOptions[0]);
    } else if (jadwalOptions.length === 0) {
      setSelectedJadwalGuru('');
    }
  }, [jadwalOptions, selectedJadwalGuru]);

  // Fetch quick token untuk guru yang dipilih (agar {link_absen} pakai link direct absen)
  useEffect(() => {
    if (!selectedGuruObj || !selectedGuruObj.guru_id) {
      setGuruQuickUrl('');
      return;
    }
    // Cari jadwal_id dari activeReminders yang cocok guru & tipe ini
    const matchedReminder = activeReminders.find(
      (r: any) => r.guru_id === selectedGuruObj.guru_id && r.tipe === tipeGuru
    );
    if (matchedReminder?.quick_url) {
      setGuruQuickUrl(matchedReminder.quick_url);
      return;
    }
    // Jika tidak ada di activeReminders, coba minta token lewat API
    const jadwalIdFromReminder = matchedReminder?.jadwal_id;
    if (!jadwalIdFromReminder) {
      setGuruQuickUrl('');
      return;
    }
    setFetchingQuickUrl(true);
    fetch('/api/absen/quick-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        guru_id: selectedGuruObj.guru_id,
        jadwal_id: jadwalIdFromReminder,
        tipe: tipeGuru,
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success && data.url) setGuruQuickUrl(data.url);
        else setGuruQuickUrl('');
      })
      .catch(() => setGuruQuickUrl(''))
      .finally(() => setFetchingQuickUrl(false));
  }, [selectedGuruId, tipeGuru, activeReminders]);

  if (role === 'tamu' || role === 'wali_murid' || role === 'wali_alumni') {
    return (
      <div className="max-w-md mx-auto my-12 p-6 bg-white dark:bg-gray-800 rounded-3xl shadow-lg border border-amber-200 dark:border-amber-900/40 text-center animate-in fade-in">
        <div className="w-16 h-16 mx-auto mb-4 bg-amber-100 dark:bg-amber-900/30 text-amber-600 rounded-full flex items-center justify-center">
          <AlertTriangle size={32} />
        </div>
        <h2 className="text-lg font-bold text-gray-800 dark:text-gray-100 mb-2">Akses Dibatasi</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
          Halaman siaran notifikasi dan templat pesan hanya diperuntukkan bagi pengurus dan dewan guru. Anda dialihkan ke halaman rekapitulasi.
        </p>
        <button
          onClick={() => router.replace('/dashboard/rekapitulasi')}
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all"
        >
          Menuju Rekapitulasi Presensi
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto animate-[fadeIn_0.5s_ease-out] pb-20">
      <div className="bg-gradient-to-r from-emerald-900 via-green-900 to-emerald-950 dark:from-emerald-950 dark:via-green-950 dark:to-teal-950 rounded-3xl p-6 shadow-xl relative overflow-hidden mb-6 border border-emerald-800/40 dark:border-emerald-900/50">
        <div className="absolute -right-2 -top-6 opacity-15 text-white pointer-events-none">
          <Bell size={140} className="animate-[bounce_3s_infinite]" />
        </div>
        <div className="relative z-10">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-3">
            <Bell size={32} className="shrink-0 text-emerald-300" />
            Pusat Notifikasi
          </h1>
          <p className="text-emerald-100/90 mt-2 text-sm max-w-xl">
            Daftar pemberitahuan dan informasi jadwal.
          </p>
        </div>
      </div>

      {/* ===== CARD NOTIFIKASI TELEGRAM RESMI ===== */}
      <div className="bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-700 rounded-2xl p-5 text-white shadow-md relative overflow-hidden mb-6">
        <div className="space-y-3 relative z-10">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/20 backdrop-blur-sm text-white rounded-2xl shrink-0 shadow-inner">
              <Send size={22} />
            </div>
            <h3 className="font-extrabold text-base sm:text-lg text-white">
              Notifikasi Telegram Bot Resmi
            </h3>
          </div>

          <p className="text-sky-100 text-xs leading-relaxed">
            Pengingat jadwal guru, tombol Absen Cepat & Izin, dan rekap bulanan kini otomatis terkirim via bot <strong>@ppma_notif_bot</strong> tanpa risiko nomor terblokir.
          </p>

          <div className="pt-1 flex justify-center">
            <a
              href="https://t.me/ppma_notif_bot?start=start"
              target="_blank"
              rel="noreferrer"
              className="w-full sm:w-auto px-6 py-2.5 bg-white text-sky-700 hover:bg-sky-50 font-bold text-xs rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 active:scale-95 text-center"
            >
              <Send size={13} />
              <span>Buka @ppma_notif_bot 📲</span>
            </a>
          </div>
        </div>
      </div>

      {/* ===== CARD OTOMATISASI WA SCHEDULER ===== */}
      {(role === 'admin' || role === 'staff') && (
        <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-blue-500/10 border border-emerald-200/80 dark:border-emerald-800/50 shadow-sm space-y-3">
          {/* Baris 1: Judul satu baris utuh dengan 1 ikon lampu indikator aktif */}
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 relative shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <h4 className="font-extrabold text-sm sm:text-base text-emerald-950 dark:text-emerald-300">
              Otomatisasi WA Scheduler (wa.quizb.my.id)
            </h4>
          </div>

          {/* Baris 2: Deskripsi satu baris utuh */}
          <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
            Kirim notifikasi pengingat ke WhatsApp guru secara otomatis tanpa perlu membuka tautan satu per satu.
          </p>

          {/* Baris 3: Tiga Tombol Aksi - presisi dan seragam */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap md:flex-nowrap items-stretch gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setSchedulerModalOpen(true)}
              className="px-3.5 py-2.5 min-h-[44px] text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-xl transition-all shadow-sm flex items-center justify-center gap-2 text-center active:scale-95"
            >
              <Settings2 size={14} className="shrink-0" />
              <span>Opsi &amp; Looping</span>
            </button>
            <button
              type="button"
              disabled={isSchedulerSending || activeReminders.length === 0}
              onClick={() => handleBulkScheduleWA('active_today')}
              className="px-3.5 py-2.5 min-h-[44px] text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 rounded-xl transition-all shadow-md hover:shadow-emerald-500/20 active:scale-95 flex items-center justify-center gap-2 text-center disabled:opacity-50 disabled:pointer-events-none"
            >
              {isSchedulerSending ? <Loader2 size={14} className="animate-spin shrink-0" /> : <Zap size={14} className="shrink-0" />}
              <span>{isSchedulerSending ? 'Menjadwalkan...' : 'Kirim Semua Otomatis'}</span>
            </button>
            {/* Tombol Batalkan / Hapus Semua Antrean (Libur Mendadak) */}
            <button
              type="button"
              disabled={isClearingPending}
              onClick={handleClearPending}
              title="Batalkan & Hapus semua antrean di WA Scheduler saat libur mendadak"
              className="col-span-2 sm:col-span-auto sm:w-auto px-4 py-2.5 min-h-[44px] text-xs font-bold text-red-700 dark:text-red-300 bg-red-100/90 hover:bg-red-200 dark:bg-red-950/60 dark:hover:bg-red-900/80 border border-red-300 dark:border-red-800 rounded-xl transition-all flex items-center justify-center gap-2 text-center disabled:opacity-50 shadow-sm active:scale-95 md:ml-auto"
            >
              {isClearingPending ? <Loader2 size={14} className="animate-spin shrink-0" /> : <Power size={14} className="shrink-0" />}
              <span>{isClearingPending ? 'Membatalkan...' : 'Batalkan Semua Antrean (Libur)'}</span>
            </button>
            {/* Tombol Aktifkan Kembali / Jadwalkan Ulang (Normal) — Sinkron dengan Halaman Settings */}
            <button
              type="button"
              disabled={isReschedulingNotif}
              onClick={handleRescheduleNotif}
              title="Aktifkan kembali & jadwalkan ulang seluruh pengingat mengajar otomatis saat pondok masuk kembali"
              className="col-span-2 sm:col-span-auto sm:w-auto px-4 py-2.5 min-h-[44px] text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100/90 hover:bg-emerald-200 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/80 border border-emerald-300 dark:border-emerald-800 rounded-xl transition-all flex items-center justify-center gap-2 text-center disabled:opacity-50 shadow-sm active:scale-95"
            >
              {isReschedulingNotif ? <Loader2 size={14} className="animate-spin shrink-0" /> : <RefreshCw size={14} className="shrink-0" />}
              <span>{isReschedulingNotif ? 'Menjadwalkan...' : 'Aktifkan & Jadwalkan Ulang (Normal)'}</span>
            </button>
          </div>

          {/* Status Alert Notifikasi Scheduler */}
          {schedulerStatusMsg && (
            <div className={`p-3 rounded-xl text-xs font-medium flex items-start justify-between gap-2 ${
              schedulerStatusMsg.type === 'success'
                ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800'
                : 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200 border border-red-300 dark:border-red-800'
            }`}>
              <div className="flex items-center gap-2">
                {schedulerStatusMsg.type === 'success' ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0" /> : <AlertTriangle size={16} className="text-red-600 shrink-0" />}
                <span>{schedulerStatusMsg.text}</span>
              </div>
              <button 
                type="button" 
                onClick={() => setSchedulerStatusMsg(null)}
                className="text-[11px] font-bold underline shrink-0"
              >
                Tutup
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===== CARD PENGIRIMAN QR DEWAN GURU ===== */}
      {(role === 'admin' || role === 'staff' || isPengasuh) && (
        <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-teal-500/10 via-emerald-500/10 to-indigo-500/10 border border-teal-200/80 dark:border-teal-800/50 shadow-xs">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex-1 space-y-2 w-full">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="p-2 sm:p-2.5 bg-teal-600 text-white rounded-xl shadow-sm shrink-0">
                  <QrCode size={20} />
                </div>
                <h4 className="font-extrabold text-sm sm:text-base text-teal-950 dark:text-teal-200 leading-snug">
                  Kirim &amp; Bagikan Kartu QR Dewan Guru YPMA{' '}
                  <span className="inline-flex items-center text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold whitespace-nowrap align-middle ml-1">
                    441 Guru
                  </span>
                </h4>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                Bagikan tautan presensi mandiri dan kartu QR ke 441 Dewan Guru via WhatsApp atau unduh secara massal (ZIP/PDF).
              </p>
            </div>
            <a
              href="/dashboard/qr-dewan-guru"
              className="w-full sm:w-auto px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              <span>Buka Pengelola QR Guru</span>
              <Send size={13} />
            </a>
          </div>
        </div>
      )}

      {/* ===== CARD PUSH NOTIFIKASI (PERANGKAT) ===== */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-5 sm:p-6 overflow-hidden mb-6">
        {/* Header Push Notifikasi: ikon lonceng di samping kiri judul + deskripsi */}
        <div className="flex items-center gap-3.5 mb-5">
          <div className="w-11 h-11 bg-gray-100 dark:bg-gray-700 rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
            <Bell className="text-gray-500 dark:text-gray-400" size={22} />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-gray-800 dark:text-gray-100">Push Notifikasi (Perangkat)</h3>
            <p className="text-gray-500 dark:text-gray-400 text-xs mt-0.5">Notifikasi jadwal absensi Anda akan muncul di perangkat ini.</p>
          </div>
        </div>
        
        <div className="flex justify-center pt-1">
          <button 
            onClick={async () => {
              if (typeof window === 'undefined' || !('Notification' in window)) {
                alert('Browser Anda tidak mendukung notifikasi.');
                return;
              }

              const fireTestNotification = async () => {
                const title = 'Tes Notifikasi PPMA';
                const options = {
                  body: 'Ini adalah tes notifikasi. Jika Anda melihat ini, berarti fitur Push Notification BEKERJA!',
                  icon: '/logo.png',
                  badge: '/logo.png',
                  vibrate: [200, 100, 200]
                };
                try {
                  if ('serviceWorker' in navigator) {
                    // Tambahkan timeout 2 detik agar tidak hang selamanya jika SW belum siap
                    const reg = await Promise.race([
                      navigator.serviceWorker.ready,
                      new Promise<null>((_, reject) => setTimeout(() => reject(new Error('Timeout')), 2000))
                    ]).catch(() => null);

                    if (reg) {
                      await reg.showNotification(title, options);
                      alert('Berhasil ditembakkan dari Service Worker! Cek bagian atas layar/laci notifikasi Anda.');
                      setShowSettingsGuide(true);
                      return;
                    }
                  }
                  
                  // Fallback jika Service Worker tidak siap atau tidak ada
                  new Notification(title, options);
                  alert('Berhasil ditembakkan (API Standar).');
                } catch (err: any) {
                  alert('Gagal memunculkan: ' + err.message);
                }
                setShowSettingsGuide(true);
              };

              if (Notification.permission === 'granted') {
                await fireTestNotification();
              } else if (Notification.permission !== 'denied') {
                const p = await Notification.requestPermission();
                if (p === 'granted') {
                  alert('Izin diberikan! Menembakkan notifikasi pertama...');
                  await fireTestNotification();
                } else {
                  alert('Izin notifikasi ditolak.');
                }
              } else {
                alert('Anda sebelumnya telah memblokir notifikasi. Silakan ubah di pengaturan browser.');
              }
            }}
            className="bg-green-600 hover:bg-green-700 text-white font-bold py-3 px-8 rounded-xl transition-colors text-xs sm:text-sm shadow-md w-full sm:w-auto active:scale-95 text-center"
          >
            Tes Izin Notifikasi Perangkat
          </button>
        </div>

        {showSettingsGuide && (
          <div className="mt-6 text-left bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-xl p-5 animate-[slideDown_0.3s_ease-out]">
            <h4 className="font-bold text-orange-800 dark:text-orange-400 mb-2 flex items-center gap-2">
              <AlertTriangle size={18} /> Notifikasi tidak muncul/berbunyi?
            </h4>
            <p className="text-sm text-gray-700 dark:text-gray-300 mb-4">
              Jika notifikasi tes tidak muncul di layar atau masuk ke mode <strong>Senyap</strong>, sistem HP Android Anda mungkin memblokirnya. Aplikasi web (PWA) tidak memiliki akses untuk membuka pengaturan HP secara otomatis. Anda harus mengubahnya secara manual:
            </p>
            <ol className="text-sm text-gray-600 dark:text-gray-400 space-y-3 list-decimal pl-4">
              <li className="pl-1">Buka aplikasi <strong>Pengaturan (Settings)</strong> bawaan HP Anda.</li>
              <li className="pl-1">Pilih menu <strong className="text-gray-800 dark:text-gray-200">Aplikasi (Apps)</strong> lalu cari dan pilih <strong>Chrome</strong>.</li>
              <li className="pl-1">Pilih menu <strong className="text-gray-800 dark:text-gray-200">Notifikasi</strong>.</li>
              <li className="pl-1">Pastikan pengaturan <strong>TIDAK</strong> disetel ke Senyap (Silent). Ubah menjadi <strong className="text-green-600 dark:text-green-400">&quot;Izinkan Suara dan Getaran&quot;</strong> atau &quot;Penting&quot;.</li>
            </ol>
            <div className="mt-4 p-3 bg-white dark:bg-gray-800 rounded-lg flex gap-3 border border-gray-100 dark:border-gray-700 shadow-sm">
              <CheckCircle2 className="text-green-500 shrink-0 mt-0.5" size={16} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Langkah ini hanya perlu dilakukan satu kali agar notifikasi jadwal mengajar Anda tidak terlewat.</p>
            </div>
          </div>
        )}

        {/* Panduan Notifikasi Chrome PWA */}
        <div className="mt-6 border border-blue-200 dark:border-blue-800/50 rounded-2xl overflow-hidden">
          <button
            onClick={() => setShowChromeGuide(!showChromeGuide)}
            className="w-full p-4 bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors text-left space-y-1.5"
          >
            {/* Baris 1: Ikon HP sejajar dengan teks Ada notifikasi Chrome yang mengganggu? + Panah dropdown */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="bg-blue-100 dark:bg-blue-800/50 p-1.5 rounded-lg shrink-0">
                  <Smartphone size={16} className="text-blue-600 dark:text-blue-400" />
                </div>
                <p className="font-bold text-xs sm:text-sm text-blue-900 dark:text-blue-200">
                  Ada notifikasi Chrome yang mengganggu?
                </p>
              </div>
              {showChromeGuide ? <ChevronUp size={16} className="text-blue-500 shrink-0" /> : <ChevronDown size={16} className="text-blue-500 shrink-0" />}
            </div>

            {/* Baris 2: Merapat ke kiri sejajar ujung kiri ikon HP */}
            <p className="text-[11px] sm:text-xs text-blue-600 dark:text-blue-400 leading-tight">
              &quot;Ketuk untuk menyalin URL aplikasi ini&quot; — cara mematikannya
            </p>
          </button>

          {showChromeGuide && (
            <div className="p-4 bg-white dark:bg-gray-800 border-t border-blue-100 dark:border-blue-800/30 animate-[slideDown_0.3s_ease-out]">
              <div className="flex gap-2 mb-4 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl">
                <Info size={15} className="text-blue-500 shrink-0 mt-0.5" />
                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                  Notifikasi <strong>&quot;Ketuk untuk menyalin URL aplikasi ini&quot;</strong> bukan dari aplikasi PPMA — ini adalah notifikasi otomatis dari browser <strong>Chrome</strong> yang muncul saat aplikasi dibuka sebagai PWA (shortcut di layar utama). Kita tidak dapat mematikannya dari dalam aplikasi, namun Anda dapat mematikannya secara manual melalui pengaturan HP.
                </p>
              </div>

              <h5 className="font-bold text-sm text-gray-700 dark:text-gray-200 mb-3">Langkah-langkah mematikan notifikasi tersebut:</h5>
              <ol className="space-y-3">
                <li className="flex gap-3 items-start">
                  <span className="bg-blue-600 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center shrink-0 mt-0.5">1</span>
                  <p className="text-sm text-gray-600 dark:text-gray-300">Buka <strong>Pengaturan</strong> (Settings) bawaan HP Android Anda.</p>
                </li>
                <li className="flex gap-3 items-start">
                  <span className="bg-blue-600 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center shrink-0 mt-0.5">2</span>
                  <p className="text-sm text-gray-600 dark:text-gray-300">Pilih <strong>Aplikasi</strong> → cari dan pilih <strong>Chrome</strong>.</p>
                </li>
                <li className="flex gap-3 items-start">
                  <span className="bg-blue-600 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center shrink-0 mt-0.5">3</span>
                  <p className="text-sm text-gray-600 dark:text-gray-300">Pilih <strong>Notifikasi</strong>.</p>
                </li>
                <li className="flex gap-3 items-start">
                  <span className="bg-blue-600 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center shrink-0 mt-0.5">4</span>
                  <p className="text-sm text-gray-600 dark:text-gray-300">Cari grup notifikasi bernama <strong>&quot;PPMA Absen&quot;</strong> atau <strong>&quot;Aplikasi Web (PWA)&quot;</strong>, lalu <strong>matikan (toggle off)</strong>.</p>
                </li>
              </ol>

              <div className="mt-4 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800/30 rounded-xl flex gap-2">
                <CheckCircle2 size={15} className="text-green-500 shrink-0 mt-0.5" />
                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                  Langkah ini <strong>tidak akan memengaruhi</strong> notifikasi jadwal mengajar dari PPMA. Notifikasi jadwal mengajar tetap berfungsi normal karena dikelola secara terpisah.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

            {/* ===== CARD SIARAN WHATSAPP (MANUAL) ===== */}
      <CardSiaranWaManual
        role={role}
        manualMode={manualMode}
        setManualMode={setManualMode}
        userScheduleTypes={userScheduleTypes}
        availableRekapTipes={availableRekapTipes}
        rekapSearchNama={rekapSearchNama}
        setRekapSearchNama={setRekapSearchNama}
        rekapFilter={rekapFilter}
        setRekapFilter={setRekapFilter}
        loadRekapOptions={loadRekapOptions}
        loadRekapSubFilter={loadRekapSubFilter}
        rekapOptions={rekapOptions}
        loadingRekapOptions={loadingRekapOptions}
        rekapSubFilter={rekapSubFilter}
        setRekapSubFilter={setRekapSubFilter}
        rekapSubFilterOptions={rekapSubFilterOptions}
        loadingRekapSubFilter={loadingRekapSubFilter}
        rekapModeRentang={rekapModeRentang}
        setRekapModeRentang={setRekapModeRentang}
        currentRekapYear={currentRekapYear}
        fetchRekapData={fetchRekapData}
        loadingRekapData={loadingRekapData}
        rekapExpiryDays={rekapExpiryDays}
        setRekapExpiryDays={setRekapExpiryDays}
        pesanRekapWaliTemplate={pesanRekapWaliTemplate}
        setPesanRekapWaliTemplate={setPesanRekapWaliTemplate}
        defaultRekapWaliTemplate={defaultRekapWaliTemplate}
        rekapErrorMsg={rekapErrorMsg}
        hasFetchedRekap={hasFetchedRekap}
        rekapData={rekapData}
        sentRekapWaIds={sentRekapWaIds}
        setSentRekapWaIds={setSentRekapWaIds}
        getWaWaliRekapLink={getWaWaliRekapLink}
        pesanBillingTemplate={pesanBillingTemplate}
        setPesanBillingTemplate={setPesanBillingTemplate}
        defaultBillingTemplate={defaultBillingTemplate}
        billingSearch={billingSearch}
        setBillingSearch={setBillingSearch}
        loadingBilling={loadingBilling}
        setLoadingBilling={setLoadingBilling}
        billingList={billingList}
        setBillingList={setBillingList}
        sentBillingIds={sentBillingIds}
        setSentBillingIds={setSentBillingIds}
        tipePesan={tipePesan}
        setTipePesan={setTipePesan}
        selectedKategoriId={selectedKategoriId}
        handleKategoriChange={handleKategoriChange}
        loadingKategori={loadingKategori}
        listKategori={listKategori}
        statusAbsen={statusAbsen}
        setStatusAbsen={setStatusAbsen}
        pesanWaliInfoTemplate={pesanWaliInfoTemplate}
        setPesanWaliInfoTemplate={setPesanWaliInfoTemplate}
        defaultWaliInfoTemplate={defaultWaliInfoTemplate}
        pesanWaliTemplate={pesanWaliTemplate}
        setPesanWaliTemplate={setPesanWaliTemplate}
        defaultWaliTemplate={defaultWaliTemplate}
        simpanTemplatRef={simpanTemplatRef}
        saveTemplate={saveTemplate}
        resetTemplate={resetTemplate}
        saveStatus={saveStatus}
        search={search}
        setSearch={setSearch}
        loading={loading}
        hasSearch={hasSearch}
        setShowAllWaliData={setShowAllWaliData}
        filteredMurid={filteredMurid}
        sentWaIds={sentWaIds}
        getWaLink={getWaLink}
        markAsSent={markAsSent}
      />

{/* ===== KARTU TERPADU: Siaran WA Guru & Staff (Admin/Staff Only) ===== */}
      {(role === 'admin' || role === 'staff') && (
        <div id="pengingat-guru-aktif" className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden mt-6 transition-all duration-300 animate-[fadeIn_0.3s_ease-out]">

          {/* Header Kartu — Dapat dibuka dan ditutup (default ditutup) */}
          <div
            onClick={() => setIsGuruCardOpen(!isGuruCardOpen)}
            className="flex items-center justify-between gap-4 p-4 sm:p-6 hover:bg-blue-50/30 dark:hover:bg-gray-700/40 transition-colors cursor-pointer group select-none"
          >
            <div className="flex-1 min-w-0">
              <div className="sm:flex sm:items-center sm:gap-2.5 mb-1">
                <h3 className="font-bold text-base sm:text-xl text-gray-800 dark:text-gray-200 flex items-center gap-2">
                  <Users className="text-blue-500 shrink-0" size={20} /> Siaran WA Guru & Staff
                </h3>
                {/* Baris Badge & Ikon Mobile: sebaris dan ringkas */}
                <div className="flex items-center justify-between sm:justify-start gap-2 mt-1 sm:mt-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider transition-colors ${
                      isGuruCardOpen 
                        ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800/50'
                        : 'bg-gray-100 dark:bg-gray-700/60 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-600'
                    }`}>
                      {isGuruCardOpen ? 'Terbuka' : 'Tertutup'}
                    </span>
                    {activeReminders.length > 0 && (
                      <span className="bg-amber-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full animate-pulse shadow-xs">
                        {activeReminders.length} Belum Absen
                      </span>
                    )}
                  </div>
                  {/* Tombol Aksi Mobile: Segarkan & Ikon Buka Kartu sebaris dengan badge Tertutup */}
                  <div className="sm:hidden flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        fetchActiveReminders();
                      }}
                      disabled={loadingReminders}
                      className="p-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300 rounded-lg transition-colors border border-gray-200 dark:border-gray-600 shadow-xs"
                      title="Segarkan data jadwal aktif"
                    >
                      <RefreshCw size={11} className={loadingReminders ? 'animate-spin' : ''} />
                    </button>
                    <div className={`p-1 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300 group-hover:bg-blue-100 dark:group-hover:bg-blue-900/40 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-all duration-200 ${isGuruCardOpen ? 'rotate-180 bg-blue-50 dark:bg-blue-900/30 text-blue-600' : ''}`}>
                      <ChevronDown size={14} />
                    </div>
                  </div>
                </div>
              </div>
              <p className={`text-gray-500 dark:text-gray-400 text-xs sm:text-sm mt-1 sm:mt-0 ${isGuruCardOpen ? '' : 'line-clamp-1 sm:line-clamp-none'}`}>
                Kirim pengingat ke guru/pembina yang belum absen, atau pilih guru secara manual.
              </p>
            </div>
            {/* Tombol Aksi Desktop */}
            <div className="hidden sm:flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fetchActiveReminders();
                }}
                disabled={loadingReminders}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 bg-gray-50 hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 text-xs font-bold rounded-xl transition-colors border border-gray-200 dark:border-gray-600 shadow-sm"
                title="Segarkan data jadwal aktif"
              >
                <RefreshCw size={12} className={loadingReminders ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">Segarkan Data</span>
              </button>
              <div className={`p-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300 group-hover:bg-blue-100 dark:group-hover:bg-blue-900/40 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-all duration-200 ${isGuruCardOpen ? 'rotate-180 bg-blue-50 dark:bg-blue-900/30 text-blue-600' : ''}`}>
                <ChevronDown size={18} />
              </div>
            </div>
          </div>

          {/* Konten Kartu — Muncul jika dibuka */}
          {isGuruCardOpen && (
            <div className="border-t border-gray-100 dark:border-gray-700/60 animate-[fadeIn_0.2s_ease-out]">
              {/* Tab Switcher: Dikelompokkan Rapi Berdasarkan Jenis Fitur */}
          <div className="p-3 sm:p-4 border-b border-gray-100 dark:border-gray-700/60">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Kelompok 1: Pengingat */}
              <div className="bg-amber-50/60 dark:bg-amber-950/25 p-3 rounded-2xl border border-amber-200/70 dark:border-amber-800/50 shadow-xs flex flex-col justify-between">
                <div className="flex items-center gap-1.5 mb-2 px-1">
                  <span className="w-1.5 h-3.5 bg-amber-500 rounded-full"></span>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Pengingat
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => setGuruCardTab('auto')}
                    className={`w-full min-h-[52px] sm:min-h-[56px] py-3 px-2 sm:px-3 font-bold rounded-xl transition-all text-center flex items-center justify-center gap-1.5 shadow-sm ${
                      guruCardTab === 'auto'
                        ? 'bg-amber-500 text-white shadow-md font-extrabold'
                        : 'bg-white dark:bg-gray-800/90 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/80 border border-gray-200/80 dark:border-gray-700/80'
                    }`}
                  >
                    <AlertTriangle size={16} className={`shrink-0 ${guruCardTab === 'auto' ? 'text-white' : 'text-amber-500'}`} />
                    <span className="leading-tight font-extrabold text-[11px] sm:text-xs">Pengingat Otomatis</span>
                    {loadingReminders ? (
                      <span className="shrink-0 w-4 h-4 flex items-center justify-center"><RefreshCw size={11} className="animate-spin text-amber-300" /></span>
                    ) : activeReminders.length > 0 ? (
                      <span className={`shrink-0 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full leading-none ${
                        guruCardTab === 'auto' ? 'bg-white text-amber-600' : 'bg-amber-500 text-white'
                      }`}>
                        {activeReminders.length}
                      </span>
                    ) : (
                      <span className={`shrink-0 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full leading-none ${
                        guruCardTab === 'auto' ? 'bg-white text-green-600' : 'bg-green-100 text-green-600 dark:bg-green-900/50 dark:text-green-400'
                      }`}>
                        ✓
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setGuruCardTab('manual')}
                    className={`w-full min-h-[52px] sm:min-h-[56px] py-3 px-2 sm:px-3 font-bold rounded-xl transition-all text-center flex items-center justify-center gap-1.5 shadow-sm ${
                      guruCardTab === 'manual'
                        ? 'bg-blue-600 text-white shadow-md font-extrabold'
                        : 'bg-white dark:bg-gray-800/90 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/80 border border-gray-200/80 dark:border-gray-700/80'
                    }`}
                  >
                    <Settings2 size={16} className={`shrink-0 ${guruCardTab === 'manual' ? 'text-white' : 'text-blue-500'}`} />
                    <span className="leading-tight font-extrabold text-[11px] sm:text-xs">Pilih Manual</span>
                  </button>
                </div>
              </div>

              {/* Kelompok 2: Laporan & Info Akun */}
              <div className="bg-purple-50/60 dark:bg-purple-950/25 p-3 rounded-2xl border border-purple-200/70 dark:border-purple-800/50 shadow-xs flex flex-col justify-between">
                <div className="flex items-center gap-1.5 mb-2 px-1">
                  <span className="w-1.5 h-3.5 bg-purple-500 rounded-full"></span>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-purple-700 dark:text-purple-400">
                    Laporan, Nilai &amp; Akun
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {/* Baris 1: Rekap Absensi + Input & Leger Nilai berdampingan */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setGuruCardTab('rekap')}
                      className={`min-h-[52px] sm:min-h-[56px] py-2.5 sm:py-3 px-2 sm:px-2.5 font-bold rounded-xl transition-all text-center flex items-center justify-center gap-1.5 shadow-sm ${
                        guruCardTab === 'rekap'
                          ? 'bg-purple-600 text-white shadow-md font-extrabold'
                          : 'bg-white dark:bg-gray-800/90 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/80 border border-gray-200/80 dark:border-gray-700/80'
                      }`}
                    >
                      <Calendar size={16} className={`shrink-0 ${guruCardTab === 'rekap' ? 'text-white' : 'text-purple-500'}`} />
                      <span className="leading-tight font-extrabold text-[11px] sm:text-xs">Rekap Absensi Guru</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setGuruCardTab('input_nilai')}
                      className={`min-h-[52px] sm:min-h-[56px] py-2.5 sm:py-3 px-2 sm:px-2.5 font-bold rounded-xl transition-all text-center flex items-center justify-center gap-1.5 shadow-sm ${
                        guruCardTab === 'input_nilai'
                          ? 'bg-amber-600 text-white shadow-md font-extrabold'
                          : 'bg-white dark:bg-gray-800/90 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/80 border border-gray-200/80 dark:border-gray-700/80'
                      }`}
                    >
                      <Award size={16} className={`shrink-0 ${guruCardTab === 'input_nilai' ? 'text-white' : 'text-amber-500'}`} />
                      <span className="leading-tight font-extrabold text-[11px] sm:text-xs">Input &amp; Leger Nilai</span>
                    </button>
                  </div>

                  {/* Baris 2: Info Akun Guru full-width */}
                  <button
                    type="button"
                    onClick={() => setGuruCardTab('info_akun')}
                    className={`w-full min-h-[52px] sm:min-h-[56px] py-2.5 sm:py-3 px-2 sm:px-2.5 font-bold rounded-xl transition-all text-center flex items-center justify-center gap-1.5 shadow-sm ${
                      guruCardTab === 'info_akun'
                        ? 'bg-emerald-600 text-white shadow-md font-extrabold'
                        : 'bg-white dark:bg-gray-800/90 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/80 border border-gray-200/80 dark:border-gray-700/80'
                    }`}
                  >
                    <Smartphone size={16} className={`shrink-0 ${guruCardTab === 'info_akun' ? 'text-white' : 'text-emerald-500'}`} />
                    <span className="leading-tight font-extrabold text-[11px] sm:text-xs">Info Akun Guru</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Kolom Edit Templat Pesan Guru */}
          {guruCardTab === 'info_akun' ? (
            <div className="mx-6 mt-5 mb-1 bg-emerald-50/20 dark:bg-emerald-950/10 border border-emerald-200/40 dark:border-emerald-900/20 rounded-xl p-4 animate-[fadeIn_0.3s_ease-out]">
              <label className="block text-xs font-bold text-emerald-800 dark:text-emerald-450 mb-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span>Edit Templat Pesan Info Akun Guru</span>
                <span className="text-[10px] font-normal text-gray-405 dark:text-gray-500">Placeholder: &#123;nama_guru&#125;, &#123;username&#125;, &#123;password&#125;</span>
              </label>
              <textarea
                value={pesanGuruInfoTemplate}
                onChange={(e) => {
                  setPesanGuruInfoTemplate(e.target.value);
                  localStorage.setItem('wa_template_guru_info', e.target.value);
                }}
                onBlur={() => saveTemplate('wa_template_guru_info', pesanGuruInfoTemplate)}
                rows={4}
                className="w-full px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 outline-none resize-none font-mono text-gray-750 dark:text-gray-300 leading-relaxed"
                placeholder="Tulis templat pesan info login guru..."
              />
              <div className="mt-3 flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2.5 border-t border-black/5 dark:border-white/5">
                <button
                  type="button"
                  onClick={() => resetTemplate('wa_template_guru_info', defaultGuruInfoTemplate, setPesanGuruInfoTemplate)}
                  className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                >⟳ Reset ke Templat Default</button>
                {saveStatus['wa_template_guru_info'] === 'saved' && (
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                    <CheckCircle2 size={13} /> Tersimpan di Database ✓
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => saveTemplate('wa_template_guru_info', pesanGuruInfoTemplate)}
                  className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-1 min-w-[140px]"
                >
                  Simpan Templat
                </button>
              </div>
            </div>
          ) : (guruCardTab === 'rekap' || guruCardTab === 'input_nilai') ? null : (
            <div className="mx-6 mt-5 mb-1 bg-amber-50/30 dark:bg-amber-900/10 border border-amber-200/50 dark:border-amber-800/30 rounded-xl p-4">
              <label className="block text-xs font-bold text-amber-800 dark:text-amber-400 mb-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span>Edit Templat Pesan Guru</span>
                <span className="text-[10px] font-normal text-gray-400 dark:text-gray-500">Placeholder: &#123;nama_guru&#125;, &#123;kegiatan&#125;, &#123;label_mapel&#125;, &#123;mapel&#125;, &#123;kelas&#125;, &#123;jam&#125;</span>
              </label>
              <textarea
                value={pesanGuruTemplate}
                onChange={(e) => {
                  setPesanGuruTemplate(e.target.value);
                  localStorage.setItem('wa_template_guru', e.target.value);
                }}
                onBlur={() => saveTemplate('wa_template_guru', pesanGuruTemplate)}
                rows={5}
                className="w-full px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-xs focus:ring-2 focus:ring-amber-500 outline-none resize-none font-mono text-gray-750 dark:text-gray-300 leading-relaxed"
                placeholder="Tulis templat pesan..."
              />
              <div className="mt-3 flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2.5 border-t border-black/5 dark:border-white/5">
                <button
                  type="button"
                  onClick={() => resetTemplate('wa_template_guru', defaultGuruTemplate, setPesanGuruTemplate)}
                  className="text-xs text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
                >⟳ Reset ke Templat Default</button>
                {saveStatus['wa_template_guru'] === 'saved' && (
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                    <CheckCircle2 size={13} /> Tersimpan di Database ✓
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => saveTemplate('wa_template_guru', pesanGuruTemplate)}
                  className="px-6 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-1 min-w-[140px]"
                >
                  Simpan Templat
                </button>
              </div>
            </div>
          )}

          {/* Anchor untuk auto-scroll langsung ke bawah templat pesan */}
          <div id="daftar-pengingat-guru" className="scroll-mt-20" />

          {/* ---- TAB: Pengingat Otomatis ---- */}
          {guruCardTab === 'auto' && (
            <div id="daftar-pengingat-guru-content" className="p-6 pt-4">
              {loadingReminders ? (
                <div className="flex flex-col items-center justify-center py-10">
                  <RefreshCw className="animate-spin text-amber-500 mb-3" size={28} />
                  <p className="text-sm text-gray-400">Memeriksa jadwal yang belum diabsen...</p>
                </div>
              ) : activeReminders.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center border border-dashed border-green-200 dark:border-green-800/50 rounded-2xl bg-green-50/30 dark:bg-green-900/10">
                  <CheckCircle2 size={40} className="text-green-500 mb-3" />
                  <p className="text-sm font-bold text-gray-800 dark:text-gray-200">Semua Absensi Sudah Diisi!</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Tidak ada jadwal aktif yang belum diabsen saat ini.</p>
                  <button
                    onClick={() => setGuruCardTab('manual')}
                    className="mt-4 inline-flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400 font-bold hover:underline"
                  >
                    <Settings2 size={13} /> Kirim pesan manual ke guru
                  </button>
                </div>
              ) : (
                <>

                  {/* Banner Peringatan Mode Libur */}
                  {isModeLibur && (
                    <div className="mb-4 p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 to-orange-500/10 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-sm">
                      <div className="flex items-center gap-2.5 font-bold">
                        <AlertTriangle size={18} className="text-amber-600 shrink-0" />
                        <span>🏖️ Mode Libur Pesantren Sedang Aktif — Pengingat WA otomatis dijeda sementara.</span>
                      </div>
                      <a href="/dashboard/settings" className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold shadow-sm self-start sm:self-auto shrink-0 transition-transform active:scale-95">
                        Ubah di Pengaturan
                      </a>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 mb-3">
                    <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1.5">
                      <AlertTriangle size={13} className="animate-pulse" />
                      {activeReminders.length} guru/pengurus belum mengisi absensi pada jadwal aktif saat ini.
                    </p>
                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => setAutoScrollGuru(prev => !prev)}
                        className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                          autoScrollGuru
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 shadow-2xs'
                            : 'bg-gray-50 dark:bg-gray-800/80 border-gray-200 dark:border-gray-700 text-gray-400'
                        }`}
                        title="Otomatis bergeser ke bawah pada data berikutnya saat tombol kirim diklik untuk memudahkan autoklik"
                      >
                        <span className={`w-2 h-2 rounded-full ${autoScrollGuru ? 'bg-amber-500 animate-pulse' : 'bg-gray-400'}`} />
                        <span>Auto-scroll {autoScrollGuru ? 'Aktif' : 'Mati'}</span>
                      </button>
                    </div>
                  </div>
                  {/* Sub-tab Switcher: Pilihan tab Semua, Kelas Qur'an, Kelas Madin, Kamar/Asrama */}
                  <div id="tab-pilihan-pengingat" className="flex flex-col gap-2 mb-4 scroll-mt-20">
                    {/* Semua — Baris tersendiri di atas, memanjang secara penuh */}
                    <div className="bg-gray-50 dark:bg-gray-900/50 p-1.5 rounded-xl border border-gray-100 dark:border-gray-700/50 w-full">
                      <button
                        type="button"
                        onClick={() => setSubTabAuto('semua')}
                        className={`w-full flex items-center justify-center gap-1.5 px-6 py-2 text-xs font-bold rounded-lg transition-all ${
                          subTabAuto === 'semua'
                            ? 'bg-amber-500 text-white shadow-sm'
                            : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-100/50 dark:hover:bg-gray-800/50'
                        }`}
                      >
                        Semua
                        <span className={`text-[10px] px-2 py-0.5 rounded-full leading-none font-extrabold ${
                          subTabAuto === 'semua' ? 'bg-white/20 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
                        }`}>{activeReminders.length}</span>
                      </button>
                    </div>

                    {/* Sub-tab lainnya berdampingan di bawah */}
                    <div className="flex bg-gray-50 dark:bg-gray-900/50 p-1.5 rounded-xl border border-gray-100 dark:border-gray-700/50 overflow-x-auto scrollbar-none gap-1.5 w-full">
                      {[
                        { id: 'quran', label: "Kelas Qur'an", count: activeReminders.filter(r => r.tipe === 'quran').length },
                        { id: 'madin', label: 'Kelas Madin', count: activeReminders.filter(r => r.tipe === 'madin').length },
                        { id: 'kamar', label: 'Kamar / Asrama', count: activeReminders.filter(r => r.tipe === 'kamar').length },
                      ].map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSubTabAuto(tab.id as any)}
                          className={`flex-1 min-w-[125px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                            subTabAuto === tab.id
                              ? 'bg-amber-500 text-white shadow-sm'
                              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-100/50 dark:hover:bg-gray-800/50'
                          }`}
                        >
                          {tab.label}
                          <span className={`text-[10px] px-2 py-0.5 rounded-full leading-none font-extrabold ${
                            subTabAuto === tab.id
                              ? 'bg-white/20 text-white'
                              : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
                          }`}>
                            {tab.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sort Controls — Pengingat Otomatis */}
                  {activeReminders.length > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5 mb-3">
                      <span className="text-[11px] font-bold text-gray-400 dark:text-gray-500 mr-0.5">Urutkan:</span>
                      <SortButton<ReminderSortField> field="nama"  label="Nama Guru"    current={reminderSortField} dir={reminderSortDir} onSort={handleReminderSort} color="amber" />
                      <SortButton<ReminderSortField> field="kelas" label="Kelas / Kamar" current={reminderSortField} dir={reminderSortDir} onSort={handleReminderSort} color="amber" />
                      <SortButton<ReminderSortField> field="jam"   label="Jam"          current={reminderSortField} dir={reminderSortDir} onSort={handleReminderSort} color="amber" />
                      <SortButton<ReminderSortField> field="tipe"  label="Mapel/Kategori" current={reminderSortField} dir={reminderSortDir} onSort={handleReminderSort} color="amber" />
                    </div>
                  )}

                  {(() => {
                    const filteredActiveReminders = activeReminders.filter(r => {
                      if (subTabAuto === 'semua') return true;
                      return r.tipe === subTabAuto;
                    });

                    if (filteredActiveReminders.length === 0) {
                      return (
                        <div className="flex flex-col items-center justify-center py-10 text-center border border-dashed border-gray-200 dark:border-gray-700 rounded-2xl bg-gray-50/20 dark:bg-gray-900/10">
                          <CheckCircle2 size={32} className="text-green-500 mb-2" />
                          <p className="text-sm font-bold text-gray-700 dark:text-gray-300">Selesai / Tidak Ada Jadwal</p>
                          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Semua absensi pada kategori ini telah selesai diisi.</p>
                        </div>
                      );
                    }

                    const sortedReminders = [...filteredActiveReminders].sort((a, b) => {
                      let cmp = 0;
                      if (reminderSortField === 'nama') {
                        cmp = (a.guru_nama || '').localeCompare(b.guru_nama || '', 'id');
                      } else if (reminderSortField === 'kelas') {
                        cmp = (a.kelas_nama || '').localeCompare(b.kelas_nama || '', 'id');
                      } else if (reminderSortField === 'jam') {
                        cmp = (a.jam_mulai || '').localeCompare(b.jam_mulai || '');
                      } else if (reminderSortField === 'tipe') {
                        cmp = (a.tipe || '').localeCompare(b.tipe || '');
                      }
                      return reminderSortDir === 'asc' ? cmp : -cmp;
                    });

                    const remindedCount = filteredActiveReminders.filter(r => {
                      const reminderKey = `${r.tipe}_${r.jadwal_id}_${new Date().toLocaleDateString()}`;
                      return sentReminderIds[reminderKey];
                    }).length;

                    return (
                      <>
                        {/* Tampilan Desktop (Tabel) */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="bg-gray-50 dark:bg-gray-900 text-gray-500 dark:text-gray-400">
                              <tr>
                                <th className="px-4 py-3 font-bold rounded-l-xl">Nama Guru / Pengurus</th>
                                <th className="px-4 py-3 font-bold">Kelas / Kamar</th>
                                <th className="px-4 py-3 font-bold">Jam</th>
                                <th className="px-4 py-3 font-bold text-center rounded-r-xl w-[256px] min-w-[256px]">Aksi Notifikasi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                              {sortedReminders.map((r, idx) => {
                                const reminderKey = `${r.tipe}_${r.jadwal_id}_${new Date().toLocaleDateString()}`;
                                const isSent = sentReminderIds[reminderKey];
                                const isSendingSingle = sendingSingleKey === reminderKey;
                                const tipeLabel = r.tipe === 'madin' ? 'Madin' : r.tipe === 'quran' ? "Al-Qur'an" : 'Asrama';
                                return (
                                  <tr
                                    key={reminderKey}
                                    id={`reminder-row-${idx}`}
                                    className={`transition-colors scroll-mt-24 ${
                                      isSent ? 'bg-green-50/60 dark:bg-green-900/10' : 'hover:bg-amber-50/40 dark:hover:bg-amber-900/10'
                                    }`}
                                  >
                                    <td className="px-4 py-3">
                                      <div className="font-semibold text-gray-800 dark:text-gray-200">{r.guru_nama}</div>
                                      <div className="text-[11px] text-gray-400 font-mono">{r.guru_whatsapp || 'No HP Kosong'}</div>
                                    </td>
                                    <td className="px-4 py-3">
                                      <span className={`inline-block text-[10px] px-2 py-0.5 rounded-full font-bold mr-1 ${
                                        r.tipe === 'madin' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-400' :
                                        r.tipe === 'quran' ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400' :
                                        'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-400'
                                      }`}>
                                        {tipeLabel}
                                      </span>
                                      <span className="text-gray-700 dark:text-gray-300 font-medium text-xs">{r.kelas_nama}</span>
                                      {r.mata_pelajaran && (
                                        <div className="text-[11px] text-gray-400 italic mt-0.5">{r.mata_pelajaran}</div>
                                      )}
                                    </td>
                                    <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-400 font-medium whitespace-nowrap">
                                      {r.jam_mulai.substring(0, 5)} – {r.jam_selesai.substring(0, 5)}
                                    </td>
                                    <td className="px-4 py-3 text-center whitespace-nowrap">
                                      {r.guru_whatsapp ? (
                                        <div className="grid grid-cols-2 gap-2 w-[228px] mx-auto">
                                          {/* Tombol Auto WA Scheduler */}
                                          <button
                                            type="button"
                                            onClick={() => {
                                              handleSingleScheduleWA(r);
                                              handleScrollToNextReminder(idx + 1);
                                            }}
                                            disabled={isSendingSingle}
                                            title="Jadwalkan otomatis via WA Scheduler"
                                            className={`w-full h-9 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold shadow-sm transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 whitespace-nowrap border ${
                                              isSent 
                                                ? 'bg-gray-50 text-gray-500 border-gray-200 dark:bg-gray-900/40 dark:text-gray-400 dark:border-gray-800' 
                                                : 'bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700'
                                            }`}
                                          >
                                            {isSendingSingle ? (
                                              <Loader2 size={13} className="animate-spin text-amber-500 shrink-0" />
                                            ) : (
                                              <Zap size={13} className={`shrink-0 ${isSent ? 'text-gray-400' : 'text-amber-500'}`} />
                                            )}
                                            <span>{isSent ? 'Terjadwal' : 'Auto WA'}</span>
                                          </button>

                                          {/* Tombol Manual WA.me (Di kanan: Akses Lebih Mudah & Cepat) */}
                                          <a
                                            href={getWaGuruReminderLink(r)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={() => {
                                              markReminderAsSent(reminderKey);
                                              handleScrollToNextReminder(idx + 1);
                                            }}
                                            title="Kirim manual via tautan wa.me"
                                            className={`w-full h-9 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold shadow-sm transition-all hover:scale-[1.02] active:scale-95 whitespace-nowrap border ${
                                              isSent 
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' 
                                                : 'bg-emerald-600 hover:bg-emerald-700 text-white border-transparent'
                                            }`}
                                          >
                                            {isSent ? (
                                              <Check size={13} className="text-emerald-600 shrink-0" />
                                            ) : (
                                              <MessageCircle size={13} className="text-white shrink-0" />
                                            )}
                                            <span>{isSent ? 'Terkirim' : 'Manual'}</span>
                                          </a>
                                        </div>
                                      ) : (
                                        <span className="text-[11px] text-gray-400 italic">No WA Kosong</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Tampilan Mobile (Kartu Bertumpuk) */}
                        <div className="block md:hidden space-y-4">
                          {sortedReminders.map((r, idx) => {
                            const reminderKey = `${r.tipe}_${r.jadwal_id}_${new Date().toLocaleDateString()}`;
                            const isSent = sentReminderIds[reminderKey];
                            const isSendingSingle = sendingSingleKey === reminderKey;
                            const tipeLabel = r.tipe === 'madin' ? 'Madin' : r.tipe === 'quran' ? "Al-Qur'an" : 'Asrama';
                            return (
                              <div
                                key={reminderKey}
                                id={`reminder-card-${idx}`}
                                className={`bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-sm border transition-colors scroll-mt-24 ${
                                  isSent ? 'border-green-200 dark:border-green-800 bg-green-50/10 dark:bg-green-900/10' : 'border-gray-100 dark:border-gray-700'
                                } space-y-3.5`}
                              >
                                <div className="flex justify-between items-start">
                                  <div>
                                    <div className="font-extrabold text-gray-900 dark:text-white text-base leading-tight">{r.guru_nama}</div>
                                    <div className="text-xs text-gray-400 font-mono mt-0.5">{r.guru_whatsapp || 'No HP Kosong'}</div>
                                  </div>
                                  <span className={`inline-block text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                                    r.tipe === 'madin' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-400' :
                                    r.tipe === 'quran' ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400' :
                                    'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-400'
                                  }`}>
                                    {tipeLabel}
                                  </span>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs">
                                  <div className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl">
                                    <span className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-bold block mb-0.5">Kelas / Kamar</span>
                                    <span className="font-bold text-gray-800 dark:text-gray-200">{r.kelas_nama}</span>
                                    {r.mata_pelajaran && (
                                      <span className="text-[10px] text-gray-400 block italic mt-0.5">{r.mata_pelajaran}</span>
                                    )}
                                  </div>
                                  <div className="bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl">
                                    <span className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-bold block mb-0.5">Jam Mengajar</span>
                                    <span className="font-bold text-gray-800 dark:text-gray-200 font-mono">{r.jam_mulai.substring(0, 5)} – {r.jam_selesai.substring(0, 5)}</span>
                                  </div>
                                </div>

                                {/* Tombol Aksi bertumpuk */}
                                <div className="grid grid-cols-2 gap-2">
                                  {r.guru_whatsapp ? (
                                    <>
                                      {/* Tombol Auto WA */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          handleSingleScheduleWA(r);
                                          handleScrollToNextReminder(idx + 1);
                                        }}
                                        disabled={isSendingSingle}
                                        className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-50 ${
                                          isSent
                                            ? 'bg-gray-50 text-gray-500 dark:bg-gray-900/40 dark:text-gray-400 border border-gray-200 dark:border-gray-800'
                                            : 'bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700'
                                        }`}
                                      >
                                        {isSendingSingle ? (
                                          <Loader2 size={13} className="animate-spin text-amber-500" />
                                        ) : (
                                          <Zap size={13} className={isSent ? 'text-gray-400' : 'text-amber-500'} />
                                        )}
                                        <span>{isSent ? 'Terjadwal' : 'Auto WA'}</span>
                                      </button>

                                      {/* Tombol Manual WA.me (Di kanan: Akses Mudah & Cepat) */}
                                      <a
                                        href={getWaGuruReminderLink(r)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => {
                                          markReminderAsSent(reminderKey);
                                          handleScrollToNextReminder(idx + 1);
                                        }}
                                        className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95 ${
                                          isSent
                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                        }`}
                                      >
                                        {isSent ? <Check size={13} className="text-emerald-600" /> : <MessageCircle size={13} className="text-white" />}
                                        <span>{isSent ? 'Terkirim' : 'Manual'}</span>
                                      </a>
                                    </>
                                  ) : (
                                    <div className="col-span-2 bg-gray-50 dark:bg-gray-900 text-center py-2.5 rounded-xl text-xs text-gray-400 italic">
                                      Nomor WhatsApp Kosong
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Ringkasan progres pengiriman */}
                        <div className="mt-4 flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-900/40 rounded-xl px-4 py-2.5">
                          <div className="flex-1">
                            <span className="font-bold text-gray-700 dark:text-gray-300">
                              {remindedCount}
                            </span> dari {filteredActiveReminders.length} pesan terkirim
                          </div>
                          {remindedCount === filteredActiveReminders.length && filteredActiveReminders.length > 0 && (
                            <span className="flex items-center gap-1 text-green-600 dark:text-green-400 font-bold">
                              <CheckCircle2 size={13} /> Semua terkirim!
                            </span>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </>
              )}
            </div>
          )}

          {/* ---- TAB: Pilih Manual ---- */}
          {guruCardTab === 'manual' && (
            <div className="p-6 pt-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5 bg-blue-50/50 dark:bg-blue-950/20 p-4 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <div ref={manualGuruDropdownRef} className="relative">
                  <label className="block text-xs font-bold text-blue-800 dark:text-blue-400 mb-1.5">1. Cari & Pilih Guru</label>
                  <div
                    className={`w-full flex items-center justify-between gap-1.5 px-3 py-2 bg-white dark:bg-gray-900 border ${
                      showManualGuruDropdown ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-gray-200 dark:border-gray-700'
                    } rounded-xl text-sm transition-all cursor-text h-[38px]`}
                    onClick={() => setShowManualGuruDropdown(true)}
                  >
                    <input
                      type="text"
                      placeholder="-- Pilih / Cari Guru/Pengurus --"
                      value={showManualGuruDropdown ? manualGuruSearch : (selectedGuruObj?.nama || '')}
                      onChange={(e) => {
                        setManualGuruSearch(e.target.value);
                        setShowManualGuruDropdown(true);
                      }}
                      onFocus={() => setShowManualGuruDropdown(true)}
                      className="w-full bg-transparent outline-none text-gray-800 dark:text-gray-100 text-sm font-medium placeholder:text-gray-400 cursor-text"
                    />
                    {selectedGuruId && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedGuruId('');
                          setManualGuruSearch('');
                        }}
                        className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5 shrink-0"
                        title="Hapus pilihan"
                      >
                        <X size={14} />
                      </button>
                    )}
                    <ChevronDown
                      size={16}
                      className={`text-gray-400 shrink-0 transition-transform ${showManualGuruDropdown ? 'rotate-180 text-blue-500' : ''}`}
                    />
                  </div>

                  {showManualGuruDropdown && (
                    <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl max-h-60 overflow-y-auto py-1">
                      <div
                        className="px-3 py-2 text-xs text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/60 cursor-pointer"
                        onClick={() => {
                          setSelectedGuruId('');
                          setManualGuruSearch('');
                          setShowManualGuruDropdown(false);
                        }}
                      >
                        -- Pilih Guru/Pengurus --
                      </div>
                      {guruList
                        .filter(g => (g.nama || '').toLowerCase().includes(manualGuruSearch.toLowerCase()))
                        .length === 0 ? (
                        <div className="px-3 py-3 text-xs text-gray-400 text-center italic">
                          Guru &quot;{manualGuruSearch}&quot; tidak ditemukan
                        </div>
                      ) : (
                        guruList
                          .filter(g => (g.nama || '').toLowerCase().includes(manualGuruSearch.toLowerCase()))
                          .map((g) => {
                            const isSelected = String(g.guru_id) === String(selectedGuruId);
                            return (
                              <div
                                key={g.guru_id}
                                onClick={() => {
                                  setSelectedGuruId(String(g.guru_id));
                                  setManualGuruSearch('');
                                  setShowManualGuruDropdown(false);
                                }}
                                className={`px-3 py-2 text-sm flex items-center justify-between cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-bold'
                                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                                }`}
                              >
                                <span>{g.nama}</span>
                                {isSelected && <Check size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />}
                              </div>
                            );
                          })
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-bold text-blue-800 dark:text-blue-400 mb-1.5">2. Kategori Pengajar</label>
                  <select
                    value={tipeGuru}
                    onChange={(e) => setTipeGuru(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="quran">Al-Qur'an</option>
                    <option value="madin">Madin</option>
                    <option value="kamar">Asrama</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-blue-800 dark:text-blue-400 mb-1.5">3. Jadwal / Kelas</label>
                  <select
                    value={selectedJadwalGuru}
                    onChange={(e) => setSelectedJadwalGuru(e.target.value)}
                    disabled={jadwalOptions.length === 0}
                    className="w-full px-3 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none disabled:opacity-60"
                  >
                    {jadwalOptions.length === 0 ? (
                      <option value="">Tidak ada jadwal aktif</option>
                    ) : (
                      jadwalOptions.map((j, i) => (
                        <option key={i} value={j}>{j}</option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {!selectedGuruId ? (
                <div className="flex flex-col items-center justify-center py-8 text-center border-t border-gray-100 dark:border-gray-700">
                  <div className="w-12 h-12 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center mb-3">
                    <Users size={24} className="text-blue-400" />
                  </div>
                  <p className="text-gray-500 dark:text-gray-400 text-sm font-medium">
                    {guruList.length === 0 ? 'Memuat data guru...' : `${guruList.length} data guru/staff tersedia`}
                  </p>
                  <p className="text-gray-400 dark:text-gray-500 text-xs mt-1">
                    Pilih guru/pengurus di atas untuk mulai mengirim pesan
                  </p>
                </div>
              ) : (
                <div className="border-t border-gray-100 dark:border-gray-700 pt-4">
                  {!selectedGuruObj ? (
                    <div className="text-center py-6 text-gray-500 dark:text-gray-400 text-sm">
                      Data guru tidak ditemukan
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-2xl p-4 shadow-sm">
                      {/* Nama Guru */}
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center flex-shrink-0">
                          <Users size={18} className="text-blue-600 dark:text-blue-400" />
                        </div>
                        <div>
                          <p className="font-bold text-gray-800 dark:text-gray-100 text-sm">{selectedGuruObj.nama}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {selectedJadwalGuru ? (
                              <span>📚 {selectedJadwalGuru}</span>
                            ) : (
                              <span className="italic">Tidak ada jadwal aktif</span>
                            )}
                          </p>
                        </div>
                      </div>
                      {/* Tombol Aksi */}
                      <div className="flex flex-col gap-2">
                        {selectedGuruObj.whatsapp ? (
                          <>
                            <a
                              href={getWaGuruLink(selectedGuruObj)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#1DA851] text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-transform hover:scale-105 active:scale-95 w-full"
                            >
                              <MessageCircle size={16} />
                              {fetchingQuickUrl ? 'Menyiapkan Link...' : 'Kirim WA ke Guru'}
                            </a>
                            {guruQuickUrl && (
                              <p className="text-[10px] text-center text-green-600 dark:text-green-400 font-semibold flex items-center justify-center gap-1">
                                <Zap size={10} /> Link absen cepat tersedia
                              </p>
                            )}
                          </>
                        ) : (
                          <div className="text-center py-2 text-xs text-gray-400 dark:text-gray-500 italic bg-gray-50 dark:bg-gray-900 rounded-xl">
                            Nomor WA belum diisi
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ---- TAB: Rekap Bulanan Guru ---- */}
          {guruCardTab === 'rekap' && (
            <div className="p-6 pt-4 animate-[fadeIn_0.3s_ease-out]">
              <TabRekapGuru
                guruList={guruList}
                pesanRekapGuruTemplate={pesanRekapGuruTemplate}
                setPesanRekapGuruTemplate={setPesanRekapGuruTemplate}
                saveTemplate={saveTemplate}
                resetTemplate={resetTemplate}
                saveStatus={saveStatus}
                rekapBulan={rekapBulan}
                setRekapBulan={setRekapBulan}
                rekapTahun={rekapTahun}
                setRekapTahun={setRekapTahun}
                rekapCategories={rekapCategories}
                toggleRekapCategory={toggleRekapCategory}
                isRekapSending={isRekapSending}
                isRekapScheduling={isRekapScheduling}
                rekapStatusMsg={rekapStatusMsg}
                handleSendRekapWA={handleSendRekapWA}
                rekapModeRentang={rekapMassalModeRentang}
                setRekapModeRentang={setRekapMassalModeRentang}
                rekapTanggalDari={rekapMassalTanggalDari}
                setRekapTanggalDari={setRekapMassalTanggalDari}
                rekapTanggalSampai={rekapMassalTanggalSampai}
                setRekapTanggalSampai={setRekapMassalTanggalSampai}
                kepalaMadinTarget={kepalaMadinTarget}
                handleTargetKepalaMadinChange={handleTargetKepalaMadinChange}
                selectedKepalaMadinId={selectedKepalaMadinId}
                handleSelectKepalaMadin={handleSelectKepalaMadin}
                kepalaMadinPhone={kepalaMadinPhone}
                setKepalaMadinPhone={setKepalaMadinPhone}
                pesanKepalaMadinTemplate={pesanKepalaMadinTemplate}
                setPesanKepalaMadinTemplate={setPesanKepalaMadinTemplate}
                isKepalaMadinSending={isKepalaMadinSending}
                isKepalaMadinScheduling={isKepalaMadinScheduling}
                kepalaMadinStatusMsg={kepalaMadinStatusMsg}
                handleSendKepalaMadinWA={handleSendKepalaMadin}
                rekapExpiryDays={rekapMassalExpiryDays}
                setRekapExpiryDays={setRekapMassalExpiryDays}
              />
            </div>
          )}

          {/* ---- TAB: Input & Leger Nilai Guru ---- */}
          {guruCardTab === 'input_nilai' && (
            <div className="p-6 pt-4 animate-[fadeIn_0.3s_ease-out]">
              <TabInputNilaiGuru
                guruList={guruList}
                pesanInputNilaiTemplate={pesanInputNilaiGuruTemplate}
                setPesanInputNilaiTemplate={setPesanInputNilaiGuruTemplate}
                pesanInputNilaiStaffTemplate={pesanInputNilaiStaffTemplate}
                setPesanInputNilaiStaffTemplate={setPesanInputNilaiStaffTemplate}
                saveTemplate={saveTemplate}
                resetTemplate={resetTemplate}
                saveStatus={saveStatus}
              />
            </div>
          )}

          {/* ---- TAB: Info Akun Guru & Staff ---- */}
          {guruCardTab === 'info_akun' && (
            <div className="p-6 pt-4 space-y-4 animate-[fadeIn_0.3s_ease-out]">
              {/* Search input for Guru */}
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input
                  type="text"
                  placeholder="Cari guru/staff berdasarkan nama atau NIP..."
                  value={guruSearch}
                  onChange={(e) => setGuruSearch(e.target.value)}
                  className="w-full pl-11 pr-4 py-2.5 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-sm transition-all"
                />
              </div>

              {/* Sort Controls — Info Akun Guru */}
              {(guruSearch.trim().length > 0 || showAllInfoGuru) && guruList.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <span className="text-[11px] font-bold text-gray-400 dark:text-gray-500 mr-0.5">Urutkan:</span>
                  <SortButton<GuruInfoSortField> field="nama" label="Nama Guru / Staff" current={guruInfoSortField} dir={guruInfoSortDir} onSort={handleGuruInfoSort} color="emerald" />
                  <SortButton<GuruInfoSortField> field="nip"  label="NIP"               current={guruInfoSortField} dir={guruInfoSortDir} onSort={handleGuruInfoSort} color="emerald" />
                </div>
              )}

              <div className="space-y-3">
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead className="bg-gray-50 dark:bg-gray-900 text-gray-500 dark:text-gray-400 font-bold border-b border-gray-100 dark:border-gray-700">
                      <tr>
                        <th className="px-4 py-3 rounded-l-xl">Nama Guru / Staff</th>
                        <th className="px-4 py-3">NIP</th>
                        <th className="px-4 py-3">Username / Sandi Default</th>
                        <th className="px-4 py-3 text-right rounded-r-xl">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {!(guruSearch.trim().length > 0 || showAllInfoGuru) ? (
                        <tr>
                          <td colSpan={4} className="text-center py-12">
                            <p className="text-gray-500 dark:text-gray-400 mb-4 text-sm font-medium">
                              Gunakan fitur pencarian di atas untuk menemukan data guru/staff,<br/>atau klik tombol di bawah ini untuk melihat seluruh data guru/staff.
                            </p>
                            <button
                              onClick={() => setShowAllInfoGuru(true)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold py-2.5 px-6 rounded-xl transition-colors shadow-sm inline-flex items-center gap-2"
                            >
                              <Users size={16} /> Tampilkan Semua Data
                            </button>
                          </td>
                        </tr>
                      ) : (
                        (() => {
                          const filteredGurus = guruList
                            .filter(g => 
                              g.nama?.toLowerCase().includes(guruSearch.toLowerCase()) || 
                              g.nip?.includes(guruSearch)
                            )
                            .sort((a, b) => {
                              let cmp = 0;
                              if (guruInfoSortField === 'nama') {
                                cmp = (a.nama || '').localeCompare(b.nama || '', 'id');
                              } else if (guruInfoSortField === 'nip') {
                                cmp = String(a.nip || '').localeCompare(String(b.nip || ''), 'id');
                              }
                              return guruInfoSortDir === 'asc' ? cmp : -cmp;
                            });
                          if (filteredGurus.length === 0) {
                            return (
                              <tr>
                                <td colSpan={4} className="text-center py-8 text-gray-500">
                                  Guru/Staff tidak ditemukan
                                </td>
                              </tr>
                            );
                          }
                          return filteredGurus.map((g: any) => {
                            const username = (g.nip && g.nip.trim() !== '') ? `2026${g.nip.trim()}` : `2026${g.guru_id}`;
                            const defaultPassword = (g.nip && g.nip.trim() !== '') ? `2026${g.nip.trim()}` : `2026${g.guru_id}`;
                            const waMessage = pesanGuruInfoTemplate
                              .replace(/{nama_guru}/g, g.nama)
                              .replace(/{username}/g, username)
                              .replace(/{password}/g, defaultPassword);

                            return (
                              <tr key={g.guru_id} className="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors">
                                <td className="px-4 py-3 font-semibold text-gray-800 dark:text-gray-200">{g.nama}</td>
                                <td className="px-4 py-3 text-gray-600 dark:text-gray-400 font-mono text-xs">{g.nip || '-'}</td>
                                <td className="px-4 py-3 text-xs">
                                  <div className="font-mono"><span className="text-gray-400">User:</span> {username}</div>
                                  <div className="font-mono"><span className="text-gray-400">Pass:</span> {defaultPassword}</div>
                                </td>
                                <td className="px-4 py-3 text-right space-x-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(waMessage);
                                      alert('Pesan info login berhasil disalin ke clipboard!');
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 font-bold rounded-lg text-xs transition-colors"
                                  >
                                    Salin Info
                                  </button>
                                  {g.whatsapp ? (
                                    <a
                                      href={getWaGuruInfoLink(g)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#25D366] hover:bg-[#1DA851] text-white font-bold rounded-lg text-xs transition-transform hover:scale-105 active:scale-95"
                                    >
                                      Kirim WA
                                    </a>
                                  ) : (
                                    <span className="text-xs text-gray-400 italic">No WA Kosong</span>
                                  )}
                                </td>
                              </tr>
                            );
                          });
                        })()
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Mobile View */}
                <div className="block md:hidden space-y-3">
                  {!(guruSearch.trim().length > 0 || showAllInfoGuru) ? (
                    <div className="text-center py-12 bg-gray-50 dark:bg-gray-900/50 rounded-2xl border border-gray-100 dark:border-gray-750">
                      <p className="text-gray-500 dark:text-gray-400 mb-4 text-sm font-medium font-medium">
                        Gunakan fitur pencarian di atas untuk menemukan data guru/staff,<br/>atau klik tombol di bawah ini untuk melihat seluruh data guru/staff.
                      </p>
                      <button
                        onClick={() => setShowAllInfoGuru(true)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold py-2.5 px-6 rounded-xl transition-colors shadow-sm inline-flex items-center gap-2"
                      >
                        <Users size={16} /> Tampilkan Semua Data
                      </button>
                    </div>
                  ) : (
                    (() => {
                      const filteredGurus = guruList
                        .filter(g => 
                          g.nama?.toLowerCase().includes(guruSearch.toLowerCase()) || 
                          g.nip?.includes(guruSearch)
                        )
                        .sort((a, b) => {
                          let cmp = 0;
                          if (guruInfoSortField === 'nama') {
                            cmp = (a.nama || '').localeCompare(b.nama || '', 'id');
                          } else if (guruInfoSortField === 'nip') {
                            cmp = String(a.nip || '').localeCompare(String(b.nip || ''), 'id');
                          }
                          return guruInfoSortDir === 'asc' ? cmp : -cmp;
                        });
                      if (filteredGurus.length === 0) {
                        return (
                          <div className="text-center py-8 text-gray-500">
                            Guru/Staff tidak ditemukan
                          </div>
                        );
                      }
                      return filteredGurus.map((g: any) => {
                        const username = (g.nip && g.nip.trim() !== '') ? `2026${g.nip.trim()}` : `2026${g.guru_id}`;
                        const defaultPassword = (g.nip && g.nip.trim() !== '') ? `2026${g.nip.trim()}` : `2026${g.guru_id}`;
                        const waMessage = pesanGuruInfoTemplate
                          .replace(/{nama_guru}/g, g.nama)
                          .replace(/{username}/g, username)
                          .replace(/{password}/g, defaultPassword);

                        return (
                          <div key={g.guru_id} className="bg-gray-50 dark:bg-gray-900/50 p-4 rounded-2xl border border-gray-100 dark:border-gray-750 space-y-3">
                            <div className="flex justify-between items-start">
                              <div>
                                <div className="font-extrabold text-gray-900 dark:text-white text-base leading-tight">{g.nama}</div>
                                <div className="text-xs text-gray-400 font-mono mt-0.5">NIP: {g.nip || '-'}</div>
                              </div>
                            </div>

                            <div className="bg-white dark:bg-gray-800 p-3 rounded-xl text-xs space-y-1.5 border border-gray-100 dark:border-gray-750">
                              <div className="flex justify-between">
                                <span className="text-gray-450 font-medium">Username:</span>
                                <span className="font-bold text-gray-800 dark:text-gray-200 font-mono">{username}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-gray-450 font-medium">Password Default:</span>
                                <span className="font-bold text-gray-800 dark:text-gray-205 font-mono">{defaultPassword}</span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(waMessage);
                                  alert('Pesan info login berhasil disalin ke clipboard!');
                                }}
                                className="w-full flex items-center justify-center py-2.5 bg-gray-150 hover:bg-gray-200 dark:bg-gray-750 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 font-bold rounded-xl text-xs transition-colors"
                              >
                                Salin Info
                              </button>
                              {g.whatsapp ? (
                                  <a
                                    href={getWaGuruInfoLink(g)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-full flex items-center justify-center gap-1.5 py-2.5 bg-[#25D366] hover:bg-[#1DA851] text-white font-bold rounded-xl text-xs transition-transform active:scale-95"
                                  >
                                    Kirim WA
                                  </a>
                              ) : (
                                <div className="w-full bg-gray-100 dark:bg-gray-800 text-center py-2.5 rounded-xl text-xs text-gray-400 italic">
                                  No WA Kosong
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      });
                    })()
                  )}
                </div>
              </div>
            </div>
          )}
            </div>
          )}
        </div>
      )}
      {/* Modal Dialog Konfigurasi WA Scheduler */}
      {schedulerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
          <div className="bg-white dark:bg-gray-800 w-full max-w-lg rounded-3xl p-5 sm:p-6 shadow-2xl border border-gray-100 dark:border-gray-700 flex flex-col max-h-[78vh] sm:max-h-[82vh]">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-700 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-100 dark:bg-emerald-950/60 rounded-xl text-emerald-600 dark:text-emerald-400">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-gray-800 dark:text-gray-100">
                    Otomatisasi WA Scheduler
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Kirim jadwal pengingat ke wa.quizb.my.id</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSchedulerModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-lg font-bold p-1 rounded-lg transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 py-3 pr-1 space-y-3.5 text-xs">
              {/* Pilihan Target Jadwal */}
              <div>
                <label className="block font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                  Target Pengiriman
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSchedulerMode('active_today')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      schedulerMode === 'active_today'
                        ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-200 font-bold ring-2 ring-emerald-400/20'
                        : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-extrabold text-xs">Jadwal Aktif Hari Ini</span>
                      {schedulerMode === 'active_today' && <Check size={14} className="text-emerald-600" />}
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 font-normal">
                      Hanya guru pada jadwal aktif saat ini ({activeReminders.length} jadwal).
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSchedulerMode('all_schedules')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      schedulerMode === 'all_schedules'
                        ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-200 font-bold ring-2 ring-emerald-400/20'
                        : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-extrabold text-xs">Semua Jadwal Rutin</span>
                      {schedulerMode === 'all_schedules' && <Check size={14} className="text-emerald-600" />}
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 font-normal">
                      Seluruh jadwal Madin, Qur&apos;an, &amp; Asrama — dikirim <span className="font-bold text-emerald-700 dark:text-emerald-400">mingguan (weekly)</span> sesuai hari mengajar masing-masing guru.
                    </p>
                  </button>
                </div>
              </div>

              {/* Waktu Pengingat Sebelum Masuk */}
              <div className="p-3 bg-gray-50 dark:bg-gray-900/50 rounded-xl border border-gray-200 dark:border-gray-700">
                <label className="block font-bold text-gray-700 dark:text-gray-300 mb-1">
                  Waktu Pengingat Sebelum Masuk
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={schedulerLeadTime}
                    onChange={(e) => setSchedulerLeadTime(parseInt(e.target.value) || 0)}
                    className="w-20 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-3 py-1.5 rounded-lg text-center font-bold text-gray-800 dark:text-gray-200"
                  />
                  <span className="text-gray-500">Menit sebelum jam mulai mengajar</span>
                </div>
              </div>

              {/* Toggle Looping Mingguan (jika mode all_schedules) */}
              {schedulerMode === 'all_schedules' && (
                <div className="flex items-center justify-between p-3 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-xl border border-emerald-200/60">
                  <div>
                    <span className="font-bold text-emerald-950 dark:text-emerald-200 block">Ulangi Pengiriman Setiap Pekan (Mingguan)</span>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400">Pesan hanya dikirim pada hari mengajar guru — bukan setiap hari</span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      className="sr-only peer"
                      checked={schedulerIsLoop}
                      onChange={(e) => setSchedulerIsLoop(e.target.checked)}
                    />
                    <div className="w-10 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-500"></div>
                  </label>
                </div>
              )}

              {/* Pilih Kategori Jadwal */}
              <div className="p-3 bg-amber-50/40 dark:bg-amber-900/10 rounded-xl border border-amber-200/60 dark:border-amber-800/30">
                <label className="block font-bold text-amber-800 dark:text-amber-300 mb-2.5 text-[11px] uppercase tracking-wider">
                  Pilih Kategori Jadwal yang Dikirim
                </label>
                <div className="space-y-2">
                  {[
                    { key: 'madin', label: '📚 Madrasah Diniyah', desc: 'Jadwal ngaji & pelajaran diniyah' },
                    { key: 'quran', label: "🕌 Kelas Qur'an", desc: 'Majlis Al-Qur\'an & halaqoh' },
                    { key: 'kamar', label: '🏠 Asrama / Kamar', desc: 'Kegiatan & piket asrama' },
                  ].map(({ key, label, desc }) => {
                    const checked = schedulerCategories.includes(key);
                    return (
                      <label
                        key={key}
                        className={`flex items-start gap-3 p-2.5 rounded-lg border cursor-pointer transition-all select-none ${
                          checked
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 opacity-60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSchedulerCategory(key)}
                          className="mt-0.5 accent-emerald-500 w-3.5 h-3.5 shrink-0"
                        />
                        <div>
                          <span className={`block text-xs font-bold ${checked ? 'text-emerald-900 dark:text-emerald-200' : 'text-gray-600 dark:text-gray-400'}`}>{label}</span>
                          <span className="text-[10px] text-gray-400 dark:text-gray-500">{desc}</span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Status Ringkasan Hasil */}
              {schedulerStatusMsg && (
                <div className={`p-3.5 rounded-xl border ${
                  schedulerStatusMsg.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
                }`}>
                  <div className="flex items-center gap-2 font-bold mb-1">
                    {schedulerStatusMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    <span>{schedulerStatusMsg.text}</span>
                  </div>
                  {schedulerStatusMsg.details && Array.isArray(schedulerStatusMsg.details) && (
                    <div className="mt-2 max-h-32 overflow-y-auto space-y-1 text-[11px] pr-1">
                      {schedulerStatusMsg.details.map((det: any, idx: number) => (
                        <div key={idx} className="flex justify-between items-center py-0.5 border-b border-black/5 dark:border-white/5">
                          <span className="font-medium">{det.guru_nama} ({det.phone})</span>
                          <span className={det.success ? 'text-emerald-600 font-bold' : 'text-red-500 font-bold'}>
                            {det.success ? `✓ ${det.scheduled_time?.slice(11) || 'OK'}` : `✗ ${det.error || 'Gagal'}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="shrink-0 grid grid-cols-2 gap-2.5 pt-3 border-t border-gray-100 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setSchedulerModalOpen(false)}
                className="py-2.5 text-xs font-bold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 rounded-xl transition-colors"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={isSchedulerSending}
                onClick={() => handleBulkScheduleWA()}
                className="py-2.5 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isSchedulerSending ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
                {isSchedulerSending ? 'Memproses...' : 'Mulai Jadwalkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function NotifikasiPage() {
  return (
    <Suspense fallback={<div className="text-center py-20 text-gray-500 font-bold animate-pulse">Memuat halaman...</div>}>
      <NotifikasiContent />
    </Suspense>
  );
}
