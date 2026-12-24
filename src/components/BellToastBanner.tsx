'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { BellRing, Volume2, X, ExternalLink } from 'lucide-react';
import { getNadaBelLabel, NadaBelId, playBellChimeWeb } from '@/lib/panggilan/bellChimes';

interface BellToastItem {
  id: number;
  rutin_key: string;
  tanggal: string;
  jam: string;
  label: string;
  sumber: string;
  nada_bel: NadaBelId;
  mode_suara: string;
  teks_panggilan: string;
  executed_at_iso?: string | null;
}

const LS_LAST_BELL_KEY = 'ppmawar_last_bell_toast_id';
const ALLOWED_ROLE_TOKENS = ['admin', 'staff', 'guru', 'pengurus_asrama', 'pengurus', 'petugas_panggilan'];

export default function BellToastBanner({ userRole, isPengurusAsrama }: { userRole?: string; isPengurusAsrama?: boolean }) {
  const [toast, setToast] = useState<BellToastItem | null>(null);
  const [playing, setPlaying] = useState(false);
  const dismissTimerRef = useRef<NodeJS.Timeout | null>(null);

  const roleLower = String(userRole || '').toLowerCase();
  const eligible = Boolean(
    isPengurusAsrama ||
    ALLOWED_ROLE_TOKENS.some((t) => roleLower.includes(t))
  );

  useEffect(() => {
    if (!eligible) return;

    let cancelled = false;

    const checkLatestBell = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(`/api/panggilan/rutin/latest?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && json?.success && json?.item?.id) {
          const item: BellToastItem = json.item;
          let lastSeen = 0;
          try {
            lastSeen = Number(localStorage.getItem(LS_LAST_BELL_KEY) || '0');
          } catch {
            lastSeen = 0;
          }
          if (item.id > lastSeen) {
            try {
              localStorage.setItem(LS_LAST_BELL_KEY, String(item.id));
            } catch { /* ignore */ }
            setToast(item);

            // Auto-tutup banner setelah 20 detik
            if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
            dismissTimerRef.current = setTimeout(() => {
              setToast((prev) => (prev?.id === item.id ? null : prev));
            }, 20_000);
          }
        }
      } catch {
        // Non-fatal
      }
    };

    checkLatestBell();
    const timer = setInterval(checkLatestBell, 25_000);

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };
  }, [eligible]);

  if (!toast) return null;

  const canManageBell = roleLower === 'admin' || roleLower === 'staff';

  const handlePlayPreview = async () => {
    if (playing) return;
    setPlaying(true);
    try {
      await playBellChimeWeb(toast.nada_bel, 0.9);
    } finally {
      setPlaying(false);
    }
  };

  return (
    <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[180] w-[calc(100%-1.5rem)] max-w-md pointer-events-auto animate-[slideDown_0.25s_ease-out]">
      <div className="rounded-2xl bg-gradient-to-r from-amber-600 via-orange-600 to-red-600 text-white shadow-2xl shadow-orange-900/30 border border-white/20 p-3.5 flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
          <BellRing size={20} className="animate-bounce" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/20">
              Bell Madrasah
            </span>
            <span className="text-[11px] font-bold text-amber-100 tabular-nums">{toast.jam} WIB</span>
          </div>
          <p className="text-sm font-black leading-snug mt-0.5 truncate">{toast.label}</p>
          <p className="text-[11px] text-orange-100 line-clamp-2 mt-0.5">
            {toast.teks_panggilan
              ? toast.teks_panggilan
              : `Nada: ${getNadaBelLabel(toast.nada_bel)}`}
          </p>
          <div className="flex items-center gap-2 mt-2">
            {toast.nada_bel !== 'tanpa_bel' && (
              <button
                type="button"
                onClick={handlePlayPreview}
                disabled={playing}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-[11px] font-bold transition-colors disabled:opacity-60"
              >
                <Volume2 size={12} />
                {playing ? 'Memutar...' : 'Bunyikan'}
              </button>
            )}
            {canManageBell && (
              <Link
                href="/dashboard/panggilan/rutin"
                onClick={() => setToast(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold transition-colors"
              >
                <ExternalLink size={11} />
                Kelola Bell
              </Link>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setToast(null)}
          aria-label="Tutup notifikasi bell"
          className="p-1 rounded-lg hover:bg-white/20 transition-colors shrink-0"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
