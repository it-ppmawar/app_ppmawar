'use client';

import {
  BahasaBell,
  BELL_BAHASA_OPTIONS,
  formatBahasaOrderText,
  toggleBahasaInOrder,
} from '@/lib/panggilan/bellChimes';

interface MultiBahasaPickerProps {
  value: BahasaBell[];
  onChange: (next: BahasaBell[]) => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
  showOrderHint?: boolean;
  showRepeatHint?: boolean;
  className?: string;
}

export default function MultiBahasaPicker({
  value,
  onChange,
  disabled = false,
  label,
  compact = false,
  showOrderHint = true,
  showRepeatHint = true,
  className = '',
}: MultiBahasaPickerProps) {
  const activeList: BahasaBell[] = value.length > 0 ? value : ['id'];

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <p className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-bold text-gray-500 dark:text-gray-400`}>
          {label}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {BELL_BAHASA_OPTIONS.map((lang) => {
          const orderIdx = activeList.indexOf(lang.id);
          const selected = orderIdx !== -1;
          return (
            <button
              key={lang.id}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onChange(toggleBahasaInOrder(activeList, lang.id))}
              title={
                selected
                  ? activeList.length === 1
                    ? 'Minimal 1 bahasa harus dipilih'
                    : `Urutan #${orderIdx + 1} — klik untuk membatalkan`
                  : `Klik untuk menambah ${lang.fullLabel} di urutan #${activeList.length + 1}`
              }
              className={`inline-flex items-center gap-1.5 rounded-xl font-bold border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                compact ? 'px-2 py-1 text-[10.5px]' : 'px-2.5 py-1.5 text-[11px]'
              } ${
                selected
                  ? 'bg-orange-500 text-white border-orange-500 shadow-sm shadow-orange-500/20'
                  : 'bg-gray-50 dark:bg-gray-700/70 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:border-orange-300'
              }`}
            >
              <span
                className={`inline-flex items-center justify-center rounded-md text-[9.5px] font-black leading-none shrink-0 ${
                  selected
                    ? 'w-4 h-4 bg-white text-orange-600'
                    : 'w-3.5 h-3.5 border border-gray-300 dark:border-gray-500 bg-white/70 dark:bg-gray-800'
                }`}
              >
                {selected ? orderIdx + 1 : ''}
              </span>
              <span>{lang.label}</span>
            </button>
          );
        })}
      </div>
      {showOrderHint && (
        <p className="text-center text-[10px] text-gray-400 dark:text-gray-500 leading-snug">
          Urutan baca: <strong className="text-gray-600 dark:text-gray-300">{formatBahasaOrderText(activeList)}</strong>
          {showRepeatHint && activeList.length > 1 && (
            <span className="block text-amber-600 dark:text-amber-400 mt-0.5">
              Kombinasi {activeList.length} bahasa aktif — disarankan Ulang 1× agar durasi TOA tetap ringkas.
            </span>
          )}
        </p>
      )}
    </div>
  );
}
