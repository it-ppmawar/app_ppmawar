'use strict';

/**
 * Core Engine Kalender Hijriyah & Perhitungan Waktu Maghrib Astronomis Lokal.
 * Pure CommonJS zero-dependency agar bisa dipakai langsung oleh Next.js (TS/ESM)
 * maupun cron server.js (Node CommonJS) tanpa ketergantungan API eksternal.
 */

const NAMA_BULAN_HIJRIYAH_LATIN = [
  'Muharram',
  'Safar',
  "Rabi'ul Awwal",
  "Rabi'ul Akhir",
  'Jumadil Ula',
  'Jumadil Akhirah',
  'Rajab',
  "Sya'ban",
  'Ramadhan',
  'Syawal',
  "Dzulqa'dah",
  'Dzulhijjah',
];

const NAMA_BULAN_HIJRIYAH_ARAB = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

const HARI_INDO = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const HARI_ARAB = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const BULAN_MASEHI = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function dsin(deg) {
  return Math.sin(deg * DEG2RAD);
}
function dcos(deg) {
  return Math.cos(deg * DEG2RAD);
}
function darcsin(val) {
  const clamped = Math.max(-1, Math.min(1, val));
  return Math.asin(clamped) * RAD2DEG;
}
function darccos(val) {
  const clamped = Math.max(-1, Math.min(1, val));
  return Math.acos(clamped) * RAD2DEG;
}
function darctan2(y, x) {
  return Math.atan2(y, x) * RAD2DEG;
}
function fixMod(a, b) {
  const r = a - b * Math.floor(a / b);
  return r < 0 ? r + b : r;
}
function fixAngle(deg) {
  return fixMod(deg, 360);
}
function fixHour(h) {
  return fixMod(h, 24);
}

function pad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

function toArabicDigits(input) {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(input).replace(/[0-9]/g, (d) => digits[Number(d)]);
}

function parseDateParts(dateStr) {
  const match = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function formatIsoDateUTC(date) {
  const y = date.getUTCFullYear();
  const m = pad2(date.getUTCMonth() + 1);
  const d = pad2(date.getUTCDate());
  return `${y}-${m}-${d}`;
}

function addDaysToIsoDate(dateStr, days) {
  const p = parseDateParts(dateStr);
  if (!p) return dateStr;
  const dt = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return formatIsoDateUTC(dt);
}

function diffIsoDays(dateA, dateB) {
  const a = parseDateParts(dateA);
  const b = parseDateParts(dateB);
  if (!a || !b) return 0;
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msA - msB) / 86400000);
}

function getWeekdayIndexFromIso(dateStr) {
  const p = parseDateParts(dateStr);
  if (!p) return 0;
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}

function parseTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const parts = String(timeStr).trim().split(':');
  if (parts.length < 2) return null;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const s = parts[2] ? parseInt(parts[2], 10) : 0;
  if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m + (isNaN(s) ? 0 : s / 60);
}

function formatMinutesToHHMM(totalMinutes) {
  const wrapped = fixMod(Math.round(totalMinutes), 1440);
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function getWibDateTime(nowInput) {
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput || Date.now());
  const dateStr = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  const timeStr = now.toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false });
  const mins = parseTimeToMinutes(timeStr);
  const safeMins = mins === null ? 0 : mins;
  const seconds = parseInt(timeStr.split(':')[2] || '0', 10) || 0;
  const weekdayIndex = getWeekdayIndexFromIso(dateStr);
  return {
    dateStr,
    timeStr,
    timeHHMM: timeStr.slice(0, 5),
    minutes: safeMins,
    seconds,
    weekdayIndex,
    weekdayName: HARI_INDO[weekdayIndex],
  };
}

function toJulianDay(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + B - 1524.5;
}

function computeSunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * dsin(g) + 0.020 * dsin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = fixHour(darctan2(dcos(e) * dsin(L), dcos(L)) / 15);
  const declination = darcsin(dsin(e) * dsin(L));
  let eqtHours = q / 15 - RA;
  if (eqtHours > 12) eqtHours -= 24;
  if (eqtHours < -12) eqtHours += 24;
  return { declination, eqtHours };
}

/**
 * Menghitung waktu Maghrib (terbenam matahari + ihtiyath) dalam zona waktu lokal.
 * Menggunakan rumus posisi matahari Jean Meeus (akurasi ±1 menit terhadap jadwal Kemenag).
 */
function calculateMaghribTime(options) {
  const opts = options || {};
  const fallbackRaw = opts.fallbackTime || '18:00';
  const fallbackMins = parseTimeToMinutes(fallbackRaw);
  const safeFallbackMins = fallbackMins === null ? 18 * 60 : Math.round(fallbackMins);
  const fallbackResult = {
    timeStr: formatMinutesToHHMM(safeFallbackMins),
    minutes: safeFallbackMins,
    source: 'fallback',
    error: null,
  };

  if (opts.autoMaghrib === false) {
    return fallbackResult;
  }

  const p = parseDateParts(opts.dateStr);
  const lat = Number(String(opts.lat ?? '').replace(',', '.').trim());
  const lng = Number(String(opts.lng ?? '').replace(',', '.').trim());
  const tz = Number.isFinite(Number(opts.tzOffsetHours)) ? Number(opts.tzOffsetHours) : 7;
  const ihtiyath = Number.isFinite(Number(opts.ihtiyathMinutes)) ? Number(opts.ihtiyathMinutes) : 2;
  const elevationM = Math.max(0, Number.isFinite(Number(opts.elevationM)) ? Number(opts.elevationM) : 0);

  if (!p || !Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 && lng === 0 || Math.abs(lat) > 65 || Math.abs(lng) > 180) {
    return {
      ...fallbackResult,
      error: !p ? 'Format tanggal tidak valid' : 'Koordinat lat_pesantren / lng_pesantren belum valid',
    };
  }

  const jd0 = toJulianDay(p.year, p.month, p.day);
  // Kriteria sudut terbenam standar (refraksi + semidiameter = -0.833 deg + koreksi elevasi)
  const sunAltDeg = -0.833 - 0.0347 * Math.sqrt(elevationM);

  // Iterasi 1: perkiraan awal sekitar pukul 17:45 waktu lokal
  let maghribLocalHours = 17.75;
  for (let i = 0; i < 2; i++) {
    const jdSample = jd0 + (maghribLocalHours - tz) / 24;
    const { declination, eqtHours } = computeSunPosition(jdSample);
    const cosH =
      (dsin(sunAltDeg) - dsin(lat) * dsin(declination)) /
      (dcos(lat) * dcos(declination));
    if (!Number.isFinite(cosH) || cosH <= -1 || cosH >= 1) {
      return { ...fallbackResult, error: 'Gagal menghitung sudut terbenam pada koordinat tersebut' };
    }
    const hourAngleDeg = darccos(cosH);
    const solarNoonLocal = 12 + tz - lng / 15 - eqtHours;
    maghribLocalHours = solarNoonLocal + hourAngleDeg / 15;
  }

  // Standar pembulatan ke atas (ceil) menit + ihtiyath menit agar aman masuk waktu Maghrib
  const rawMinutes = maghribLocalHours * 60;
  const totalMinutes = Math.ceil(rawMinutes) + ihtiyath;

  return {
    timeStr: formatMinutesToHHMM(totalMinutes),
    minutes: fixMod(totalMinutes, 1440),
    source: 'astronomical',
    rawTimeStr: formatMinutesToHHMM(Math.round(rawMinutes)),
    ihtiyathMinutes: ihtiyath,
    error: null,
  };
}

/**
 * Fallback konversi kalender Hijriyah tabular (Kuwaiti) jika Intl icu tidak tersedia.
 */
function fallbackTabularHijri(dateStr) {
  const p = parseDateParts(dateStr);
  if (!p) return { year: 1448, month: 1, day: 1 };
  const jd = Math.floor(toJulianDay(p.year, p.month, p.day) + 0.5);
  let l = jd - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  l = l - 10631 * n + 354;
  const j =
    Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) +
    Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
  l =
    l -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;
  const month = Math.floor((24 * l) / 709);
  const day = l - Math.floor((709 * month) / 24);
  const year = 30 * n + j - 30;
  return { year, month, day };
}

/**
 * Konversi tanggal Masehi (YYYY-MM-DD) ke Hijriyah Ummul Qura (dengan fallback tabular).
 */
function getUmmulQuraHijri(dateStr) {
  const p = parseDateParts(dateStr);
  if (!p) return { year: 1448, month: 1, day: 1 };
  try {
    const dt = new Date(Date.UTC(p.year, p.month - 1, p.day, 12, 0, 0));
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const parts = fmt.formatToParts(dt);
    const dayVal = parseInt((parts.find((x) => x.type === 'day') || {}).value || '', 10);
    const monthVal = parseInt((parts.find((x) => x.type === 'month') || {}).value || '', 10);
    const yearVal = parseInt((parts.find((x) => x.type === 'year') || {}).value || '', 10);
    if (yearVal > 1300 && monthVal >= 1 && monthVal <= 12 && dayVal >= 1 && dayVal <= 30) {
      return { year: yearVal, month: monthVal, day: dayVal };
    }
  } catch (_) {}
  return fallbackTabularHijri(dateStr);
}

/**
 * Konversi tanggal solar efektif (YYYY-MM-DD) ke Hijriyah dengan memprioritaskan
 * anchor awal bulan resmi (kalender_hijriyah_awal_bulan) bila ada dalam rentang 30 hari.
 */
function solarDateToHijri(effectiveDateStr, anchors, offsetHari) {
  const safeOffset = Number.isFinite(Number(offsetHari)) ? Math.round(Number(offsetHari)) : 0;
  const list = Array.isArray(anchors) ? anchors : [];

  // Pilih anchor valid terbaru yang tanggal_masehi_mulai <= effectiveDateStr
  let bestAnchor = null;
  let bestDiff = Infinity;
  for (const a of list) {
    const startDate = String(a && a.tanggal_masehi_mulai ? a.tanggal_masehi_mulai : '').slice(0, 10);
    if (!parseDateParts(startDate)) continue;
    const diff = diffIsoDays(effectiveDateStr, startDate);
    if (diff >= 0 && diff < bestDiff) {
      bestDiff = diff;
      bestAnchor = { ...a, tanggal_masehi_mulai: startDate };
    }
  }

  // Gunakan anchor jika selisih 0..29 hari (1 bulan Hijriyah maksimal 30 hari).
  // Cek juga apakah ada anchor bulan berikutnya yang jaraknya sudah terlewati (ditangani oleh bestDiff >= 0 di atas).
  if (bestAnchor && bestDiff >= 0 && bestDiff <= 29) {
    return {
      tahunH: Number(bestAnchor.tahun_hijriyah),
      bulanH: Number(bestAnchor.bulan_hijriyah),
      tanggalH: bestDiff + 1,
      sumberKalender: 'anchor',
      anchorSumber: bestAnchor.sumber || 'manual',
    };
  }

  // Fallback: Ummul Qura + offsetHari manual (-2..+2)
  const shiftedDate = safeOffset !== 0 ? addDaysToIsoDate(effectiveDateStr, safeOffset) : effectiveDateStr;
  const uq = getUmmulQuraHijri(shiftedDate);
  return {
    tahunH: uq.year,
    bulanH: uq.month,
    tanggalH: uq.day,
    sumberKalender: 'umalqura',
    anchorSumber: null,
  };
}

/**
 * Mencari tanggal Masehi siang (hari ke-1..30) dari suatu tanggal Hijriyah tertentu.
 * Memprioritaskan anchor awal bulan resmi bila tersedia; fallback pencarian Ummul Qura.
 */
function hijriToSolarDate(tahunH, bulanH, tanggalH, anchors, offsetHari) {
  const list = Array.isArray(anchors) ? anchors : [];
  const exact = list.find(
    (a) => Number(a.tahun_hijriyah) === Number(tahunH) && Number(a.bulan_hijriyah) === Number(bulanH)
  );
  if (exact && parseDateParts(String(exact.tanggal_masehi_mulai || '').slice(0, 10))) {
    const startStr = String(exact.tanggal_masehi_mulai).slice(0, 10);
    return addDaysToIsoDate(startStr, Number(tanggalH) - 1);
  }

  // Estimasi awal untuk pencarian: 1 Muharram 1448 ~ 2026-06-16 (tiap tahun H ≈ 354.367 hari)
  const approxDaysFrom1448 = Math.round((Number(tahunH) - 1448) * 354.367 + (Number(bulanH) - 1) * 29.53 + (Number(tanggalH) - 1));
  const guess = addDaysToIsoDate('2026-06-16', approxDaysFrom1448);

  for (let delta = -45; delta <= 45; delta++) {
    const candidate = addDaysToIsoDate(guess, delta);
    const h = solarDateToHijri(candidate, list, offsetHari);
    if (h.tahunH === Number(tahunH) && h.bulanH === Number(bulanH) && h.tanggalH === Number(tanggalH)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Resolver utama: mengubah (tanggalMasehi, jamWIB) menjadi informasi tanggal Hijriyah lengkap
 * dengan pergantian hari otomatis tepat setelah waktu Maghrib sesuai koordinat pesantren.
 */
function resolveHijriDate(options) {
  const opts = options || {};
  const wibNow = getWibDateTime(opts.now);
  const dateStr = parseDateParts(opts.dateStr) ? opts.dateStr : wibNow.dateStr;
  const rawTime = opts.timeStr ? String(opts.timeStr).trim() : wibNow.timeStr;
  const timeMinutes = parseTimeToMinutes(rawTime);
  const safeMins = timeMinutes === null ? wibNow.minutes : timeMinutes;
  const jamWib = formatMinutesToHHMM(Math.floor(safeMins));

  const maghribInfo = calculateMaghribTime({
    dateStr,
    lat: opts.lat,
    lng: opts.lng,
    tzOffsetHours: opts.tzOffsetHours ?? 7,
    ihtiyathMinutes: opts.ihtiyathMinutes ?? 2,
    elevationM: opts.elevationM ?? 0,
    autoMaghrib: opts.autoMaghrib !== false,
    fallbackTime: opts.fallbackMaghrib || '18:00',
  });

  const isSetelahMaghrib = safeMins >= maghribInfo.minutes;
  const isDiniHari = !isSetelahMaghrib && safeMins < 4 * 60 + 30;
  const isMalam = isSetelahMaghrib || isDiniHari;
  const waktuLabel = isSetelahMaghrib ? 'Malam' : isDiniHari ? 'Dini hari' : 'Siang';

  // Setelah Maghrib, tanggal solar efektif maju +1 hari (malam mendahului siang)
  const tanggalEfektifMasehi = isSetelahMaghrib ? addDaysToIsoDate(dateStr, 1) : dateStr;
  const h = solarDateToHijri(tanggalEfektifMasehi, opts.anchors, opts.offsetHari);

  const bulanIdx = Math.max(0, Math.min(11, h.bulanH - 1));
  const namaBulanH = NAMA_BULAN_HIJRIYAH_LATIN[bulanIdx];
  const namaBulanArab = NAMA_BULAN_HIJRIYAH_ARAB[bulanIdx];

  const wdIdx = getWeekdayIndexFromIso(dateStr);
  const nextWdIdx = (wdIdx + 1) % 7;
  const hariIndo = HARI_INDO[wdIdx];
  const hariIslamicIndo = isSetelahMaghrib ? HARI_INDO[nextWdIdx] : HARI_INDO[wdIdx];
  const hariLabelPesantren = isSetelahMaghrib
    ? `${HARI_INDO[wdIdx]} malam ${HARI_INDO[nextWdIdx]}`
    : HARI_INDO[wdIdx];

  const hariArab = isSetelahMaghrib ? `ليلة ${HARI_ARAB[nextWdIdx]}` : HARI_ARAB[wdIdx];

  const masehiParts = parseDateParts(dateStr);
  const masehiShort = masehiParts
    ? `${masehiParts.day} ${BULAN_MASEHI[masehiParts.month - 1]} ${masehiParts.year}`
    : dateStr;

  const formattedLatin = `${h.tanggalH} ${namaBulanH} ${h.tahunH} H`;
  const formattedMalamLatin = isSetelahMaghrib
    ? `Malam ${h.tanggalH} ${namaBulanH} ${h.tahunH} H`
    : formattedLatin;
  const formattedArab = `${toArabicDigits(h.tanggalH)} ${namaBulanArab} ${toArabicDigits(h.tahunH)}`;
  const formattedFullArab = `${hariArab}، ${formattedArab} هـ`;

  return {
    ...h,
    namaBulanH,
    namaBulanArab,
    tanggalMasehi: dateStr,
    tanggalMasehiLabel: `${hariLabelPesantren}, ${masehiShort}`,
    jamWib,
    tanggalEfektifMasehi,
    maghribTime: maghribInfo.timeStr,
    maghribMinutes: maghribInfo.minutes,
    maghribSource: maghribInfo.source,
    maghribError: maghribInfo.error,
    isSetelahMaghrib,
    isDiniHari,
    isMalam,
    waktuLabel,
    hariIndo,
    hariIslamicIndo,
    hariLabelPesantren,
    hariArab,
    formattedLatin,
    formattedMalamLatin,
    formattedArab,
    formattedFullArab,
  };
}

function parseNumberList(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[,;\s]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 30);
}

function normalizeHariName(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'minggu' || s === 'ahad') return 'ahad';
  if (s === "jum'at" || s === 'jumat') return 'jumat';
  return s;
}

/**
 * Mengevaluasi apakah satu baris jadwal_hijriyah cocok dengan hasil resolveHijriDate.
 * Pastikan pemanggil melewatkan `jam_mulai` jadwal agar sesi lintas Maghrib tetap akurat.
 */
function isJadwalHijriyahMatch(jadwal, hijriDate) {
  if (!jadwal || !hijriDate) return false;
  if (jadwal.aktif === 0 || jadwal.aktif === false) return false;

  const targetBulan = Number(jadwal.bulan_hijriyah);
  if (targetBulan !== 0 && targetBulan !== Number(hijriDate.bulanH)) {
    return false;
  }

  // Cek bagian waktu (malam = setelah Maghrib, dini_hari = 00:00..04:29, siang = 04:30..sebelum Maghrib)
  const wb = String(jadwal.waktu_bagian || 'bebas').toLowerCase();
  if (wb === 'malam' && !hijriDate.isSetelahMaghrib) return false;
  if (wb === 'dini_hari' && !hijriDate.isDiniHari) return false;
  if (wb === 'siang' && hijriDate.isMalam) return false;

  // Cek pola tanggal Hijriyah
  const tgl = Number(hijriDate.tanggalH);
  const pola = String(jadwal.pola_tanggal || 'semua').toLowerCase();
  const minTgl = jadwal.tgl_mulai ? Number(jadwal.tgl_mulai) : 1;
  const maxTgl = jadwal.tgl_selesai ? Number(jadwal.tgl_selesai) : 30;

  if (pola === 'spesifik') {
    const allowed = parseNumberList(jadwal.daftar_tanggal);
    if (allowed.length === 0 || !allowed.includes(tgl)) return false;
  } else if (pola === 'rentang') {
    if (tgl < minTgl || tgl > maxTgl) return false;
  } else if (pola === 'ganjil') {
    if (tgl % 2 !== 1) return false;
    if (tgl < minTgl || tgl > maxTgl) return false;
  } else if (pola === 'genap') {
    if (tgl % 2 !== 0) return false;
    if (tgl < minTgl || tgl > maxTgl) return false;
  } else {
    // 'semua' tetap hormati rentang jika admin mengisi keduanya
    if (jadwal.tgl_mulai && tgl < minTgl) return false;
    if (jadwal.tgl_selesai && tgl > maxTgl) return false;
  }

  // Opsional filter hari (berbasis hari Islam: malam Jumat = Kamis setelah Maghrib)
  if (jadwal.filter_hari && String(jadwal.filter_hari).trim() !== '') {
    const allowedDays = String(jadwal.filter_hari)
      .split(',')
      .map(normalizeHariName)
      .filter(Boolean);
    if (allowedDays.length > 0) {
      const targetDay = normalizeHariName(hijriDate.hariIslamicIndo);
      if (!allowedDays.includes(targetDay)) return false;
    }
  }

  return true;
}

module.exports = {
  NAMA_BULAN_HIJRIYAH_LATIN,
  NAMA_BULAN_HIJRIYAH_ARAB,
  HARI_INDO,
  HARI_ARAB,
  BULAN_MASEHI,
  toArabicDigits,
  parseDateParts,
  addDaysToIsoDate,
  diffIsoDays,
  getWeekdayIndexFromIso,
  parseTimeToMinutes,
  formatMinutesToHHMM,
  getWibDateTime,
  calculateMaghribTime,
  getUmmulQuraHijri,
  solarDateToHijri,
  hijriToSolarDate,
  resolveHijriDate,
  isJadwalHijriyahMatch,
  normalizeHariName,
};
