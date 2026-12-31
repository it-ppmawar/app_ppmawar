'use client';
import React, { useState, useEffect } from 'react';
import { User, Camera, Save, Fingerprint, Send } from 'lucide-react';
import { startRegistration } from '@simplewebauthn/browser';

export default function ProfilPage() {
  const [user, setUser] = useState<any>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({ newUsername: '', currentPassword: '', newPassword: '' });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const initUser = async () => {
      try {
        const res = await fetch('/api/auth/me');
        const data = await res.json();
        if (data.success) {
          setUser(data.user);
          setFormData(prev => ({ ...prev, newUsername: data.user.username }));
        } else {
          // Tidak ada sesi / 401 → coba auto-login tamu
          try {
            const guestRes = await fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ guest: true }),
            });
            const guestData = await guestRes.json();
            if (guestRes.ok && guestData.success) {
              setUser(guestData.user);
            } else {
              setUser({ role: 'tamu', username: 'Tamu', real_name: 'Tamu' });
            }
          } catch {
            setUser({ role: 'tamu', username: 'Tamu', real_name: 'Tamu' });
          }
        }
      } catch {
        setUser({ role: 'tamu', username: 'Tamu', real_name: 'Tamu' });
      }
    };
    initUser();
      
    const savedAvatar = localStorage.getItem('user_avatar');
    if (savedAvatar) setAvatar(savedAvatar);
  }, []);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result as string;
        setAvatar(base64);
        localStorage.setItem('user_avatar', base64);
        // Beritahu sidebar agar langsung memperbarui foto
        window.dispatchEvent(new Event('avatar-updated'));
        alert('Foto profil berhasil diperbarui secara lokal!');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleClearCache = async () => {
    if (!confirm('Apakah Anda yakin ingin membersihkan cache dan memuat ulang aplikasi? Ini akan memastikan Anda mendapatkan versi terbaru.')) return;
    
    try {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (let registration of registrations) {
          await registration.unregister();
        }
      }
      
      if ('caches' in window) {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map(name => caches.delete(name)));
      }
      
      alert('Cache berhasil dibersihkan! Aplikasi akan dimuat ulang.');
      window.location.reload();
    } catch (e) {
      alert('Terjadi kesalahan saat membersihkan cache.');
    }
  };

  const handleRegisterFingerprint = async () => {
    try {
      const resp = await fetch('/api/auth/webauthn/register/generate');
      const options = await resp.json();
      if (!resp.ok) throw new Error(options.error || 'Gagal menyiapkan data pendaftaran biometrik');

      let regResp;
      try {
        regResp = await startRegistration(options);
      } catch (err: any) {
        throw new Error('Pendaftaran biometrik dibatalkan atau tidak didukung pada perangkat ini.');
      }

      const verifyResp = await fetch('/api/auth/webauthn/register/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(regResp),
      });

      const verification = await verifyResp.json();
      if (verifyResp.ok && verification.verified) {
        alert('Perangkat berhasil didaftarkan! Sekarang Anda dapat login menggunakan sidik jari/passkey.');
        // Trigger event for sidebar to remove notification
        window.dispatchEvent(new Event('fingerprint-registered'));
      } else {
        throw new Error(verification.error || 'Verifikasi pendaftaran gagal.');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.currentPassword) return alert('Silakan masukkan password saat ini untuk menyimpan perubahan.');
    
    setLoading(true);
    try {
      const res = await fetch('/api/auth/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert('Profil berhasil diperbarui!');
        setIsEditing(false);
        setUser({ ...user, username: formData.newUsername || user.username });
        setFormData(prev => ({ ...prev, currentPassword: '', newPassword: '' }));
      } else {
        alert(data.error || 'Gagal memperbarui profil');
      }
    } catch (err) {
      alert('Terjadi kesalahan koneksi.');
    } finally {
      setLoading(false);
    }
  };

  const isPengasuh = !!(user?.is_pengasuh || user?.isPengasuh || user?.role === 'pengasuh');
  const isPengurusAsrama = !!(user?.is_pengurus_asrama || user?.isPengurusAsrama || user?.role === 'pengurus_asrama');
  const formattedRole = user?.role ? String(user.role).replace(/_/g, ' ') : '';

  return (
    <div className="max-w-lg mx-auto animate-[fadeIn_0.5s_ease-out]">
      <div className="bg-gradient-to-br from-[#064e3b] to-[#022c22] rounded-3xl shadow-lg border border-green-800/50 overflow-hidden relative transition-colors duration-300">
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-green-400 via-emerald-500 to-green-600"></div>

        {/* Hero Identitas */}
        <div className="px-6 pt-8 pb-6 sm:px-8 text-center relative z-10">
          <div className="relative inline-block">
            <div className="w-24 h-24 bg-green-800 rounded-full mx-auto flex items-center justify-center border-4 border-[#064e3b] ring-2 ring-emerald-500/30 shadow-lg overflow-hidden relative group transition-transform hover:scale-105">
              {avatar ? (
                <img src={avatar} alt="Profil" className="w-full h-full object-cover" />
              ) : (
                <User size={44} className="text-green-300" />
              )}
              <label className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity">
                <Camera size={20} className="text-white mb-1" />
                <span className="text-[9px] text-white font-bold uppercase tracking-wide">Ubah Foto</span>
                <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
              </label>
            </div>
            {/* Tombol Kamera Ekstra untuk HP */}
            <label
              className="absolute bottom-0 right-0 w-8 h-8 bg-emerald-600 hover:bg-emerald-500 rounded-full flex items-center justify-center border-2 border-[#064e3b] shadow-lg cursor-pointer z-10 sm:hidden transition-colors"
              aria-label="Ubah Foto Profil"
            >
              <Camera size={14} className="text-white" />
              <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
            </label>
          </div>
          <h2
            dir="auto"
            className="text-green-300 font-extrabold mt-4 text-2xl drop-shadow-sm capitalize"
            style={{ fontFamily: '"Amiri", "Cairo", "Noto Naskh Arabic", system-ui, sans-serif', wordBreak: 'break-word' }}
          >
            {user?.real_name || user?.username || 'Memuat...'}
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-1.5 mt-2">
            {formattedRole && (
              <span className="bg-[#022c22]/80 text-green-300 text-[10px] px-3 py-1 rounded-full font-bold border border-green-800/50 uppercase tracking-wide">
                {formattedRole}
              </span>
            )}
            {isPengasuh && user?.role !== 'pengasuh' && (
              <span className="bg-emerald-900/80 text-emerald-300 text-[10px] px-3 py-1 rounded-full font-bold border border-emerald-700/50 uppercase tracking-wide">
                + PENGASUH {user?.asrama ? `(${user.asrama})` : ''}
              </span>
            )}
            {isPengurusAsrama && user?.role !== 'pengurus_asrama' && (
              <span className="bg-teal-900/80 text-teal-300 text-[10px] px-3 py-1 rounded-full font-bold border border-teal-700/50 uppercase tracking-wide">
                + PENGURUS {user?.asrama ? `(${user.asrama})` : ''}
              </span>
            )}
          </div>
        </div>

        <div className="mx-6 sm:mx-8 h-px bg-gradient-to-r from-transparent via-green-500/30 to-transparent" />

        {/* Detail & Pengaturan Akun */}
        <div className="p-6 sm:p-8 relative z-10">
          {!isEditing ? (
            <div className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-200/75 mb-1.5">Username</label>
                <div className="w-full bg-[#0f172a]/75 backdrop-blur-sm border border-green-800/50 rounded-2xl px-4 py-3 text-emerald-50 font-medium flex justify-between items-center gap-3">
                  <span className="truncate">{user?.username || '-'}</span>
                  {(user?.role === 'admin' || user?.role === 'staff') && (
                    <button
                      onClick={() => setIsEditing(true)}
                      className="text-green-300 hover:text-white bg-green-900/60 hover:bg-emerald-700/70 border border-green-700/50 text-[11px] font-bold px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      UBAH
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-200/75 mb-1.5">Role / Peran</label>
                <div className="w-full bg-[#0f172a]/75 backdrop-blur-sm border border-green-800/50 rounded-2xl px-4 py-3 text-emerald-50 font-medium capitalize">
                  {formattedRole || '-'}
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-200/75 mb-1.5">Keamanan</label>
                <div className="w-full bg-[#0f172a]/75 backdrop-blur-sm border border-green-800/50 rounded-2xl px-4 py-3 flex justify-between items-center gap-3">
                  <span className="text-emerald-200/70 font-medium tracking-[0.2em]">••••••••</span>
                  {user?.role !== 'tamu' && (
                    <button
                      onClick={() => setIsEditing(true)}
                      className="text-green-300 hover:text-white bg-green-900/60 hover:bg-emerald-700/70 border border-green-700/50 text-[11px] font-bold px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      UBAH PASSWORD
                    </button>
                  )}
                </div>
              </div>
              
              {/* Keamanan Tambahan: WebAuthn */}
              {(user?.role === 'guru' || user?.role === 'wali_murid') && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-200/75 mb-1.5">Biometrik (Sidik Jari / Passkey)</label>
                  <div className="w-full bg-[#0f172a]/75 backdrop-blur-sm border border-green-800/50 rounded-2xl px-4 py-3 flex justify-between items-center gap-3">
                    <span className="text-emerald-50 font-medium text-sm flex items-center gap-2">
                      <Fingerprint className="h-4 w-4 text-green-300 shrink-0" /> Login Cepat & Aman
                    </span>
                    <button
                      onClick={handleRegisterFingerprint}
                      className={`text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                        user?.has_fingerprint
                          ? 'text-blue-300 hover:text-white bg-blue-500/15 hover:bg-blue-500/25 border-blue-400/30'
                          : 'text-green-300 hover:text-white bg-green-900/60 hover:bg-emerald-700/70 border-green-700/50'
                      }`}
                    >
                      {user?.has_fingerprint ? 'PERBARUI' : 'DAFTARKAN'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleUpdateProfile} className="space-y-4 animate-[fadeIn_0.3s_ease-out]">
              {(user?.role === 'admin' || user?.role === 'staff') ? (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-200/75 mb-1.5">Username Baru</label>
                  <input 
                    type="text" 
                    value={formData.newUsername}
                    onChange={e => setFormData({...formData, newUsername: e.target.value})}
                    className="w-full bg-[#0f172a]/80 border border-green-700/60 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/30 rounded-2xl px-4 py-3 text-white placeholder-emerald-200/35 outline-none transition"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-200/55 mb-1.5">Username</label>
                  <input 
                    type="text" 
                    disabled
                    value={user?.username}
                    className="w-full bg-[#0f172a]/45 border border-green-900/50 rounded-2xl px-4 py-3 text-emerald-200/50 outline-none cursor-not-allowed"
                  />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-200/75 mb-1.5">
                  Password Baru <span className="text-emerald-200/50 font-normal normal-case tracking-normal">(Kosongkan jika tidak ingin mengubah)</span>
                </label>
                <input 
                  type="password" 
                  placeholder="Minimal 6 karakter"
                  value={formData.newPassword}
                  onChange={e => setFormData({...formData, newPassword: e.target.value})}
                  className="w-full bg-[#0f172a]/80 border border-green-700/60 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/30 rounded-2xl px-4 py-3 text-white placeholder-emerald-200/35 outline-none transition"
                />
              </div>
              <div className="bg-amber-950/35 p-4 rounded-2xl border border-amber-500/30">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1.5">Password Saat Ini (Wajib)</label>
                <input 
                  type="password" 
                  required
                  placeholder="Masukkan password lama untuk konfirmasi"
                  value={formData.currentPassword}
                  onChange={e => setFormData({...formData, currentPassword: e.target.value})}
                  className="w-full bg-[#0f172a]/80 border border-amber-500/40 focus:border-amber-400 focus:ring-2 focus:ring-amber-500/30 rounded-2xl px-4 py-3 text-white placeholder-amber-200/35 outline-none transition"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button 
                  type="submit" 
                  disabled={loading}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold py-3 rounded-2xl transition shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? 'Menyimpan...' : <><Save size={18}/> Simpan Perubahan</>}
                </button>
                <button 
                  type="button" 
                  onClick={() => { setIsEditing(false); setFormData(prev => ({ ...prev, currentPassword: '', newPassword: '' })); }}
                  className="bg-[#0f172a]/70 hover:bg-[#0f172a] border border-green-800/50 text-emerald-100 font-bold py-3 px-5 rounded-2xl transition cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          )}
          <div className="mt-8 pt-6 border-t border-green-800/40 text-center space-y-3">
            <button 
              onClick={handleClearCache}
              className="text-xs font-bold text-red-300 hover:text-red-200 border border-red-500/30 bg-red-950/40 hover:bg-red-900/50 px-5 py-2.5 rounded-full transition-colors cursor-pointer"
            >
              Bersihkan Cache & Perbarui Aplikasi
            </button>
            <div className="text-xs text-emerald-200/55">
              Versi Aplikasi: 1.0.1 (PWA)
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
