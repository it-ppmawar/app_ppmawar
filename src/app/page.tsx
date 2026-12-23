'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, User, CalendarDays, Clock, Fingerprint, Lightbulb, LightbulbOff } from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import { useHijriClock } from '@/lib/useHijriClock';
import { resolveHijriDate } from '@/lib/hijriCore';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const { config: hijriConfig } = useHijriClock(60000);
  const [webAuthnSupported, setWebAuthnSupported] = useState(false);
  const [logoLoaded, setLogoLoaded] = useState(false);

  useEffect(() => {
    setMounted(true);
    setCurrentTime(new Date());
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    // Check if WebAuthn is supported
    if (typeof window !== 'undefined') {
      if (window.PublicKeyCredential) {
        setWebAuthnSupported(true);
      }
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('expired') === '1') {
        setError('Sesi akun Anda telah berakhir. Silakan masuk kembali untuk melanjutkan.');
      }
    }
    return () => clearInterval(timer);
  }, []);

  const getHijriDate = (date: Date) => {
    try {
      const resolved = resolveHijriDate({
        now: date,
        lat: hijriConfig.lat,
        lng: hijriConfig.lng,
        autoMaghrib: hijriConfig.autoMaghrib,
        ihtiyathMinutes: hijriConfig.ihtiyathMinutes,
        fallbackMaghrib: hijriConfig.fallbackMaghrib,
        offsetHari: hijriConfig.offsetHari,
        anchors: hijriConfig.anchors,
      });
      return resolved.formattedFullArab;
    } catch {
      return '';
    }
  };

  const getMasehiDate = (date: Date) => {
    return new Intl.DateTimeFormat('id-ID', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}).format(date).replace('Minggu', 'Ahad') + ' M';
  };

  const getTime = (date: Date) => {
    return new Intl.DateTimeFormat('id-ID', {hour: '2-digit', minute: '2-digit', second: '2-digit'}).format(date).replace(/\./g, ':');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUsername = username.trim();
    const trimmedPassword = password.trim();

    if (!trimmedUsername || !trimmedPassword) {
      setError('Nama Pengguna dan Kata Sandi wajib diisi');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUsername, password: trimmedPassword })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Terjadi kesalahan saat login');
      }

      try { localStorage.setItem('was_logged_in', 'true'); } catch (_) {}
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGuestLogin = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal masuk sebagai tamu');
      try { localStorage.removeItem('was_logged_in'); } catch (_) {}
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleWebAuthnLogin = async () => {
    setLoading(true);
    setError('');
    
    try {
      // 1. Dapatkan authentication options dari server
      const query = username ? `?username=${encodeURIComponent(username)}` : '';
      const resp = await fetch(`/api/auth/webauthn/login/generate${query}`);
      const options = await resp.json();
      
      if (!resp.ok) throw new Error(options.error || 'Gagal memulai autentikasi biometrik');

      // 2. Tampilkan prompt WebAuthn ke user
      let authResp;
      try {
        authResp = await startAuthentication(options);
      } catch (err: any) {
        throw new Error('Autentikasi biometrik dibatalkan atau gagal.');
      }

      // 3. Verifikasi response ke server
      const verifyResp = await fetch('/api/auth/webauthn/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authResp)
      });
      
      const verification = await verifyResp.json();
      
      if (!verifyResp.ok) throw new Error(verification.error || 'Verifikasi biometrik gagal');
      
      // Sukses!
      try { localStorage.setItem('was_logged_in', 'true'); } catch (_) {}
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-800 to-green-900 flex flex-col items-center justify-start sm:justify-center p-3 sm:p-4 py-6 sm:py-8 overflow-y-auto">
      {mounted && (
        <div className="w-full max-w-md bg-white/10 backdrop-blur-md rounded-2xl p-3.5 sm:p-4 mb-3 sm:mb-4 shadow-xl border border-white/20 text-center animate-[slideDown_0.5s_ease-out]">
          <div className="flex justify-center items-center gap-2 text-white font-medium text-sm md:text-base">
            <CalendarDays className="h-4 w-4 sm:h-5 sm:w-5" />
            <span className="font-cairo text-base sm:text-lg md:text-xl mt-0.5 sm:mt-1 tracking-wide font-bold" dir="rtl">{getHijriDate(currentTime)}</span>
          </div>
          <div className="flex justify-center items-center gap-2 text-green-100 text-[11px] sm:text-xs md:text-sm mt-1 font-bold">
            <span style={{fontFamily: '"Courier New", Courier, monospace'}}>{getMasehiDate(currentTime)}</span>
            <span className="text-white/50">|</span>
            <span style={{fontFamily: '"Courier New", Courier, monospace'}}>{getTime(currentTime)}</span>
          </div>
        </div>
      )}

      <div className="w-full max-w-md bg-white/10 backdrop-blur-lg rounded-3xl p-5 sm:p-8 shadow-2xl border border-white/20 animate-[fadeIn_0.6s_ease-out]">
        <div className="flex flex-col items-center justify-center text-center mb-6 sm:mb-8 w-full px-1">
          {/* Wadah Oktagonal Logo Lembaga — Serasi dengan Topbar & Tombol Absen Bottombar */}
          <div className="relative w-28 h-32 sm:w-36 sm:h-40 md:w-40 md:h-44 flex items-center justify-center mx-auto mb-4 sm:mb-6 filter drop-shadow-[0_8px_24px_rgba(0,0,0,0.3)] animate-[slideDown_0.8s_ease-out] shrink-0">
            <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full overflow-visible pointer-events-none">
              <polygon
                points="50,1 86,15 99,50 86,85 50,99 14,85 1,50 14,15"
                strokeLinejoin="round"
                strokeWidth="2.5"
                className="fill-white stroke-green-600/30"
              />
            </svg>
            <div 
              className="relative z-10 w-full h-full flex items-center justify-center p-3 pt-3.5 sm:p-4 sm:pt-4.5"
              style={{ clipPath: 'polygon(50% 1%, 86% 15%, 99% 50%, 86% 85%, 50% 99%, 14% 85%, 1% 50%, 14% 15%)' }}
            >
              {/* Skeleton shimmer — tampil saat logo belum selesai dimuat */}
              {!logoLoaded && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="h-[82%] w-[82%] rounded-full bg-gradient-to-r from-white/20 via-white/50 to-white/20 animate-pulse" />
                </div>
              )}
              <img
                src="/logo.png"
                alt="Logo PPMA"
                fetchPriority="high"
                decoding="async"
                onLoad={() => setLogoLoaded(true)}
                className={`h-[82%] w-auto object-contain translate-y-[2px] drop-shadow-sm transition-opacity duration-500 ${logoLoaded ? 'opacity-100' : 'opacity-0'}`}
              />
            </div>
          </div>
          {/* Salam Mawar — baris terpendek (puncak piramid) */}
          <h1
            className="font-bold text-white animate-[fadeIn_1s_ease-out] mb-1.5 sm:mb-2 text-center"
            style={{ fontFamily: 'var(--font-cinzel), serif', fontSize: 'clamp(1.3rem, 4.2vw, 1.8rem)', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}
          >
            Salam Mawar
          </h1>
          {/* Sistem Aplikasi Layanan Akademik — medium (badan piramid) */}
          <h2
            className="text-white font-bold animate-[fadeIn_1.2s_ease-out] mb-1 sm:mb-1.5 text-center"
            style={{ fontFamily: '"Courier New", Courier, monospace', fontSize: 'clamp(0.65rem, 2.95vw, 0.88rem)', letterSpacing: '0.01em', whiteSpace: 'nowrap' }}
          >
            Sistem Aplikasi Layanan Akademik
          </h2>
          {/* Pondok Pesantren Matholi'ul Anwar — terpanjang (alas piramid bertingkat elegan) */}
          <p
            className="text-white font-bold animate-[fadeIn_1.4s_ease-out] text-center"
            style={{ fontFamily: '"Courier New", Courier, monospace', fontSize: 'clamp(0.65rem, 2.95vw, 0.88rem)', letterSpacing: '0.13em', whiteSpace: 'nowrap' }}
          >
            Pondok Pesantren Matholi&apos;ul Anwar
          </p>
        </div>

        {error && (
          <div className="bg-red-500/20 border border-red-500/50 text-white px-4 py-3 rounded-xl mb-6 text-sm backdrop-blur-sm animate-pulse text-center leading-relaxed">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-5 sm:space-y-6">
          <div className="space-y-1">
            <label className="text-[14px] sm:text-[15px] font-extrabold text-green-50 ml-1" style={{ fontFamily: 'var(--font-cinzel), serif', letterSpacing: '0.05em' }}>Nama Pengguna</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <User className="h-4 w-4 text-green-200" />
              </div>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full pl-10 pr-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white text-[14px] sm:text-[15px] font-bold placeholder-green-200/70 placeholder:text-xs sm:placeholder:text-sm focus:outline-none focus:ring-2 focus:ring-white/50 focus:border-transparent transition-all"
                style={{ fontFamily: '"Courier New", Courier, monospace' }}
                placeholder="Nama Pengguna / NIS"
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[14px] sm:text-[15px] font-extrabold text-green-50 ml-1" style={{ fontFamily: 'var(--font-cinzel), serif', letterSpacing: '0.05em' }}>Kata Sandi</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-4 w-4 text-green-200" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full pl-10 pr-10 py-3 bg-white/10 border border-white/20 rounded-xl text-white text-[14px] sm:text-[15px] font-bold placeholder-green-200/70 placeholder:text-xs sm:placeholder:text-sm focus:outline-none focus:ring-2 focus:ring-white/50 focus:border-transparent transition-all"
                  style={{ fontFamily: '"Courier New", Courier, monospace' }}
                  placeholder="Kata Sandi"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(p => !p)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-green-200 hover:text-white transition-colors cursor-pointer"
                  title={showPassword ? 'Sembunyikan Kata Sandi' : 'Terangi / Lihat Kata Sandi'}
                >
                  {showPassword ? (
                    <Lightbulb className="h-4 w-4 text-amber-300 drop-shadow-[0_0_6px_rgba(252,211,77,0.7)]" />
                  ) : (
                    <LightbulbOff className="h-4 w-4 text-green-200/80 hover:text-white" />
                  )}
                </button>
              </div>
              {webAuthnSupported && (
                <button
                  type="button"
                  onClick={handleWebAuthnLogin}
                  disabled={loading}
                  className="flex-shrink-0 w-[52px] flex flex-col items-center justify-center bg-white/10 border border-white/20 rounded-xl hover:bg-white/20 hover:scale-[1.02] active:scale-[0.98] transition-all focus:outline-none focus:ring-2 focus:ring-white/50 focus:border-transparent group"
                  title="Login dengan Sidik Jari / Biometrik"
                >
                  <Fingerprint className="h-6 w-6 text-white group-hover:text-green-200 transition-colors" />
                </button>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-white text-green-800 font-bold rounded-xl hover:bg-green-50 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-white/50 focus:ring-offset-2 focus:ring-offset-green-800 transition-all active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed flex justify-center items-center"
            style={{ fontFamily: 'var(--font-cinzel), serif' }}
          >
            {loading ? (
              <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-green-800" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            ) : 'Masuk'}
          </button>
        </form>

        <div className="mt-6 text-center" style={{ fontFamily: '"Courier New", Courier, monospace' }}>
          <div className="flex items-center gap-3 mb-4">
            <div className="flex-1 h-px bg-white/20" />
            <span className="text-white/50 text-xs select-none bg-green-800/80 px-2 rounded font-mono">atau</span>
            <div className="flex-1 h-px bg-white/20" />
          </div>
          <button
            type="button"
            onClick={handleGuestLogin}
            disabled={loading}
            className="w-full py-3 flex items-center justify-center gap-2 bg-white/5 hover:bg-white/15 border border-white/20 text-white/80 hover:text-white font-bold rounded-xl transition-all text-sm disabled:opacity-50"
            style={{ fontFamily: 'var(--font-cinzel), serif' }}
          >
            <User className="h-4 w-4" />
            Masuk sebagai Tamu
          </button>
          <p className="text-[10px] text-green-200/60 mt-2 font-mono">Tamu hanya dapat melihat struktur menu tanpa akses data</p>
        </div>

        <div className="mt-6 text-center">
          <p className="text-xs text-green-200 font-mono" style={{ fontFamily: '"Courier New", Courier, monospace' }}>
            &copy;{' '}
            <span suppressHydrationWarning>
              {mounted
                ? currentTime.getFullYear()
                : new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(currentTime)}
            </span>{' '}
            PP. Matholi'ul Anwar
          </p>
        </div>
      </div>
    </div>
  );
}
