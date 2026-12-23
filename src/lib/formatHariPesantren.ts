/**
 * Helper format hari dan tanggal khas pesantren
 * Menambahkan keterangan malam untuk jadwal malam (jam >= 18:00 atau jam < 04:00)
 * Contoh:
 * - "Selasa malam Rabu, 22 September 2026"
 * - "Ahad malam Senin, 20 September 2026"
 * - Jika siang (jam 04:00 - 17:59): "Selasa, 22 September 2026"
 */

const HARI_ARR = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const NEXT_HARI_ARR = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad'];
const BULAN_ARR = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function parseDateObject(rawDate?: string | Date): Date {
  if (!rawDate) return new Date();
  if (rawDate instanceof Date) return isNaN(rawDate.getTime()) ? new Date() : rawDate;

  const str = String(rawDate).trim();
  if (!str) return new Date();

  if (str.includes('T')) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? new Date() : d;
  }

  // Format YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T12:00:00+07:00`);
    return isNaN(d.getTime()) ? new Date() : d;
  }

  const d = new Date(str);
  return isNaN(d.getTime()) ? new Date() : d;
}

function checkIsMalam(rawTime?: string, maghribTime?: string): boolean {
  const cutoffMins = (() => {
    if (maghribTime && /^\d{2}:\d{2}/.test(maghribTime)) {
      const [ch, cm] = maghribTime.split(':').map(Number);
      if (!isNaN(ch) && !isNaN(cm)) return ch * 60 + cm;
    }
    return 18 * 60;
  })();

  if (rawTime) {
    const parts = String(rawTime).split(':');
    const hour = parseInt(parts[0], 10);
    const minute = parseInt(parts[1] || '0', 10);
    if (!isNaN(hour)) {
      const mins = hour * 60 + (isNaN(minute) ? 0 : minute);
      return mins >= cutoffMins || mins < 4 * 60 + 30;
    }
  }
  const nowTime = new Date().toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false });
  const [nh, nm] = nowTime.split(':').map(Number);
  const nowMins = (nh || 0) * 60 + (nm || 0);
  return nowMins >= cutoffMins || nowMins < 4 * 60 + 30;
}

export function formatHariTanggalPesantren(rawDate?: string | Date, rawTime?: string, maghribTime?: string): string {
  try {
    const d = parseDateObject(rawDate);
    const dayIdx = d.getDay();
    const hariIni = HARI_ARR[dayIdx];
    const hariBesok = NEXT_HARI_ARR[dayIdx];
    const tglNum = d.getDate();
    const blnName = BULAN_ARR[d.getMonth()];
    const thnNum = d.getFullYear();

    const isMalam = checkIsMalam(rawTime, maghribTime);
    const hariLabel = isMalam ? `${hariIni} malam ${hariBesok}` : hariIni;

    return `${hariLabel}, ${tglNum} ${blnName} ${thnNum}`;
  } catch {
    return typeof rawDate === 'string' ? rawDate : new Date().toLocaleDateString('id-ID');
  }
}

export function formatHariPesantren(rawDate?: string | Date, rawTime?: string, maghribTime?: string): string {
  try {
    const d = parseDateObject(rawDate);
    const dayIdx = d.getDay();
    const hariIni = HARI_ARR[dayIdx];
    const hariBesok = NEXT_HARI_ARR[dayIdx];

    const isMalam = checkIsMalam(rawTime, maghribTime);
    return isMalam ? `${hariIni} malam ${hariBesok}` : hariIni;
  } catch {
    return 'Hari ini';
  }
}
