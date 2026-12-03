'use client';

import type { ReactNode } from 'react';
import { ClipboardCheck, ShieldCheck } from 'lucide-react';

export interface RaportKedisiplinanCard {
  label: string;
  value: ReactNode;
  valueClassName?: string;
}

export interface RaportKedisiplinanSplitColumn {
  label: string;
  value: ReactNode;
  valueClassName?: string;
}

export interface RaportKedisiplinanRow {
  label: string;
  value?: ReactNode;
  valueClassName?: string;
  highlightRow?: boolean;
  splitColumns?: [RaportKedisiplinanSplitColumn, RaportKedisiplinanSplitColumn];
}

interface RaportFooterSectionsProps {
  absensi: {
    hadir?: number | null;
    izin?: number | null;
    sakit?: number | null;
    alpha?: number | null;
    alpa?: number | null;
    persentase?: number | null;
  } | null;
  kedisiplinanCards?: RaportKedisiplinanCard[] | null;
  kedisiplinanRows: RaportKedisiplinanRow[] | null;
  catatanTitle?: string;
  catatanContent?: ReactNode;
  namaWali?: string | null;
  kepalaMadin?: string | null;
  showIcons?: boolean;
}

/** Format tanggal resmi raport berbahasa Indonesia dengan lokasi Lamongan. */
export function formatTanggalRaport(date: Date = new Date()): string {
  return `Lamongan, ${date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })}`;
}

/** Kolom tanda tangan Kepala Madrasah Diniyah dengan garis dan jarak TTD lega. */
export function KepalaMadinSignatureColumn({
  kepalaMadin,
  dateLabel,
  lineMarginClass = 'mx-8',
}: {
  kepalaMadin?: string | null;
  dateLabel?: string;
  lineMarginClass?: string;
}) {
  return (
    <div className="flex flex-col justify-between text-center">
      <div>
        {dateLabel && <p className="text-right text-gray-500 mb-2">{dateLabel}</p>}
        <p className="font-bold text-gray-700 whitespace-nowrap">
          Kepala Madrasah Diniyah
        </p>
      </div>
      <div className="mt-20">
        <p className={`font-bold border-t border-gray-400 ${lineMarginClass} pt-1 whitespace-nowrap`}>
          {kepalaMadin || 'Agus Naqoub Ashrofun Nasr'}
        </p>
      </div>
    </div>
  );
}

/**
 * Bagian bawah raport Halaman 1 A4: Tabel B (Presensi), Tabel C (Kedisiplinan),
 * dan kotak D (Catatan Wali Kelas) yang mengisi sisa tinggi halaman di atas tanda tangan resmi.
 */
export default function RaportFooterSections({
  absensi,
  kedisiplinanCards,
  kedisiplinanRows,
  catatanTitle = 'D. Catatan Wali Kelas:',
  catatanContent,
  namaWali,
  kepalaMadin,
  showIcons = true,
}: RaportFooterSectionsProps) {
  const tanggalRaport = formatTanggalRaport();
  const presensiDetail = absensi
    ? [
        { label: 'Izin', value: `${absensi.izin ?? 0} kali`, valueClassName: 'font-bold text-amber-700' },
        { label: 'Sakit', value: `${absensi.sakit ?? 0} kali`, valueClassName: 'font-bold text-blue-700' },
        { label: 'Alpha / Tanpa Ket.', value: `${absensi.alpha ?? absensi.alpa ?? 0} kali`, valueClassName: 'font-bold text-rose-700' },
      ]
    : [];

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* TABEL B & C BERTUMPUK PENUH LEBAR */}
      {absensi && (
        <div className="mb-3 print:mb-2.5 print:break-inside-avoid">
          <h5 className="font-bold text-xs print:text-[11px] uppercase tracking-wider text-gray-700 mb-1.5 flex items-center gap-1.5 whitespace-nowrap">
            {showIcons && <ClipboardCheck size={14} className="text-blue-600 shrink-0" />}
            <span>B. Rekapitulasi Presensi</span>
          </h5>
          <div className="border border-gray-300 rounded-xl overflow-hidden text-[11px]">
            {/* Ringkas 3 baris: Hadir (tengah) · Izin | Sakit | Alpha (sama rata) · Persentase (tengah) */}
            <table className="w-full table-fixed border-collapse">
              <colgroup>
                <col style={{ width: '33.333%' }} />
                <col style={{ width: '33.333%' }} />
                <col style={{ width: '33.334%' }} />
              </colgroup>
              <tbody className="divide-y divide-gray-200">
                <tr className="bg-gray-50">
                  <td colSpan={3} className="py-1.5 px-2.5 text-center whitespace-nowrap">
                    <span className="font-semibold text-gray-700">Hadir</span>
                    <span className="ml-2.5 font-bold text-emerald-700">{absensi.hadir ?? 0} kali</span>
                  </td>
                </tr>
                <tr>
                  {presensiDetail.map((item, idx) => (
                    <td
                      key={item.label}
                      className={`py-1.5 px-2 text-center whitespace-nowrap ${idx < presensiDetail.length - 1 ? 'border-r border-gray-200' : ''}`}
                    >
                      <span className="font-semibold text-gray-700">{item.label}</span>
                      <span className={`ml-2 ${item.valueClassName}`}>{item.value}</span>
                    </td>
                  ))}
                </tr>
                <tr className="bg-gray-100">
                  <td colSpan={3} className="py-1.5 px-2.5 text-center whitespace-nowrap">
                    <span className="font-bold text-gray-700">Persentase Hadir</span>
                    <span className="ml-2.5 font-black text-gray-900">{absensi.persentase ?? 100} persen</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {((kedisiplinanCards && kedisiplinanCards.length > 0) || (kedisiplinanRows && kedisiplinanRows.length > 0)) && (
        <div className="mb-3 print:mb-2.5 print:break-inside-avoid">
          <h5 className="font-bold text-xs print:text-[11px] uppercase tracking-wider text-gray-700 mb-1.5 flex items-center gap-1.5 whitespace-nowrap">
            {showIcons && <ShieldCheck size={14} className="text-emerald-600 shrink-0" />}
            <span>C. Kedisiplinan &amp; Ketertiban</span>
          </h5>
          {kedisiplinanCards && kedisiplinanCards.length > 0 && (
            <div className="grid grid-cols-3 gap-2 print:gap-2 mb-2 print:mb-1.5">
              {kedisiplinanCards.map((card) => (
                <div
                  key={card.label}
                  className="rounded-xl border border-gray-300 bg-gray-50 print:bg-white px-3 py-2 flex flex-col justify-between"
                >
                  <div className="text-[10px] print:text-[9px] uppercase text-gray-500 font-bold">
                    {card.label}
                  </div>
                  <div className={`text-[13px] print:text-[11px] leading-snug break-words mt-0.5 ${card.valueClassName || 'font-black text-gray-900'}`}>
                    {card.value}
                  </div>
                </div>
              ))}
            </div>
          )}
          {kedisiplinanRows && kedisiplinanRows.length > 0 && (
            <div className="border border-gray-300 rounded-xl overflow-hidden text-[11px] divide-y divide-gray-200">
              {kedisiplinanRows.map((row) =>
                row.splitColumns ? (
                  <div
                    key={row.label}
                    className={`grid grid-cols-2 divide-x divide-gray-200 ${row.highlightRow ? 'bg-gray-100 font-bold' : ''}`}
                  >
                    {row.splitColumns.map((col) => (
                      <div
                        key={col.label}
                        className="py-1.5 px-2 text-center flex items-center justify-center flex-wrap gap-x-2"
                      >
                        <span className="font-semibold text-gray-700">{col.label}</span>
                        <span className={col.valueClassName || 'text-gray-800 font-bold'}>
                          {col.value}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    key={row.label}
                    className={`flex items-stretch ${row.highlightRow ? 'bg-gray-100 font-bold' : ''}`}
                  >
                    <div className="py-1.5 px-2.5 w-48 shrink-0 font-semibold bg-gray-50 border-r border-gray-200 whitespace-nowrap">
                      {row.label}
                    </div>
                    <div className={`py-1.5 px-2.5 flex-1 min-w-0 break-words ${row.valueClassName || 'text-gray-800 font-bold'}`}>
                      {row.value}
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>
      )}

      {/* D. CATATAN WALI KELAS — mengisi ruang kosong di bawah C. Kedisiplinan & Ketertiban */}
      {catatanContent && (
        <div className="border border-gray-300 rounded-xl p-3 mb-2 bg-gray-50 print:bg-transparent print:break-inside-avoid flex-1 min-h-[84px] flex flex-col">
          <h6 className="shrink-0 font-bold text-[11px] uppercase tracking-wider text-gray-700 mb-1">
            {catatanTitle}
          </h6>
          <div className="flex flex-1 flex-col text-xs text-gray-800">
            {catatanContent}
          </div>
        </div>
      )}

      {/* KOLOM TANDA TANGAN RESMI — rata bawah halaman */}
      <div className="text-xs print:text-[11px] mt-auto pt-2 print:break-inside-avoid">
        <p className="text-right text-gray-500">{tanggalRaport}</p>
        <p className="text-center text-gray-500 mt-2 mb-2">Mengetahui,</p>
        <div className="grid grid-cols-2 gap-6 text-center">
          <div className="flex flex-col justify-between">
            <p className="font-bold text-gray-700">Orang Tua / Wali Santri</p>
            <div className="mt-20">
              <p className="font-bold border-t border-gray-400 mx-8 pt-1 whitespace-nowrap">
                {namaWali && String(namaWali).trim() && namaWali !== '-'
                  ? namaWali
                  : '( ......................... )'}
              </p>
            </div>
          </div>

          <KepalaMadinSignatureColumn kepalaMadin={kepalaMadin} />
        </div>
      </div>
    </div>
  );
}
