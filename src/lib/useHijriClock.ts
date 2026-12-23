'use client';

import { useEffect, useState } from 'react';
import { resolveHijriDate, type HijriAnchor, type ResolvedHijriDate } from '@/lib/hijriCore';

interface ClientHijriConfig {
  lat: string;
  lng: string;
  autoMaghrib: boolean;
  ihtiyathMinutes: number;
  fallbackMaghrib: string;
  offsetHari: number;
  anchors: HijriAnchor[];
}

const DEFAULT_CLIENT_CONFIG: ClientHijriConfig = {
  lat: '',
  lng: '',
  autoMaghrib: true,
  ihtiyathMinutes: 2,
  fallbackMaghrib: '18:00',
  offsetHari: 0,
  anchors: [],
};

/**
 * Hook client-side untuk menampilkan tanggal Hijriyah yang otomatis berganti
 * setelah waktu Maghrib sesuai koordinat lat_pesantren / lng_pesantren dan anchor isbat.
 */
export function useHijriClock(refreshMs = 30000): {
  hijri: ResolvedHijriDate | null;
  config: ClientHijriConfig;
} {
  const [config, setConfig] = useState<ClientHijriConfig>(DEFAULT_CLIENT_CONFIG);
  const [hijri, setHijri] = useState<ResolvedHijriDate | null>(null);

  useEffect(() => {
    let active = true;
    const loadConfig = async () => {
      try {
        const res = await fetch('/api/hijri/config', { cache: 'no-store' });
        const json = await res.json();
        if (active && json?.success && json?.config) {
          setConfig(json.config);
        }
      } catch {
        // Fallback memakai konfigurasi default (Ummul Qura + cutoff 18:00 WIB)
      }
    };
    loadConfig();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const compute = () => {
      const next = resolveHijriDate({
        lat: config.lat,
        lng: config.lng,
        autoMaghrib: config.autoMaghrib,
        ihtiyathMinutes: config.ihtiyathMinutes,
        fallbackMaghrib: config.fallbackMaghrib,
        offsetHari: config.offsetHari,
        anchors: config.anchors,
      });
      setHijri(next);
    };

    compute();
    const timer = setInterval(compute, refreshMs);
    return () => clearInterval(timer);
  }, [config, refreshMs]);

  return { hijri, config };
}
