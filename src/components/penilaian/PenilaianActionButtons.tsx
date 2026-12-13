'use client';

import { Download, FileText, RefreshCw, Save, Sparkles } from 'lucide-react';

interface PenilaianActionButtonsProps {
  disabledExport: boolean;
  onPreviewPdf: () => void;
  onDownloadPdf: () => void;
  onDownloadExcel: () => void;
  isLegerMode: boolean;
  onOpenQuizB: () => void;
  disabledQuizB?: boolean;
  onSaveScores?: () => void;
  savingScores?: boolean;
  disabledSave?: boolean;
}

/**
 * Grup tombol aksi halaman Input & Leger Nilai:
 * - Baris 1: Preview PDF, Unduh PDF, Unduh Excel (1 baris 3 kolom presisi sama rata di HP).
 * - Baris 2: Tarik Nilai Ujian CBT & Simpan Semua Nilai (1 baris 2 kolom rata tengah di HP).
 */
export default function PenilaianActionButtons({
  disabledExport,
  onPreviewPdf,
  onDownloadPdf,
  onDownloadExcel,
  isLegerMode,
  onOpenQuizB,
  disabledQuizB = false,
  onSaveScores,
  savingScores = false,
  disabledSave = false,
}: PenilaianActionButtonsProps) {
  return (
    <div className="flex flex-col gap-2 w-full lg:w-auto items-center lg:items-end shrink-0 print:hidden">
      {/* Baris 1: Preview PDF, Unduh PDF, Unduh Excel — 1 baris ukuran presisi */}
      <div className="grid grid-cols-3 sm:flex sm:flex-wrap sm:items-center sm:justify-center lg:justify-end gap-2 w-full sm:w-auto">
        <button
          type="button"
          onClick={onPreviewPdf}
          disabled={disabledExport}
          className="w-full sm:w-auto min-h-[38px] justify-center inline-flex items-center gap-1.5 px-2 sm:px-3.5 py-2 rounded-xl text-xs font-bold leading-4 bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-700/70 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shadow-xs text-center"
          title="Preview PDF Daftar Nilai"
        >
          <FileText size={14} className="shrink-0" />
          <span className="sm:hidden">Preview</span>
          <span className="hidden sm:inline">Preview PDF</span>
        </button>

        <button
          type="button"
          onClick={onDownloadPdf}
          disabled={disabledExport}
          className="w-full sm:w-auto min-h-[38px] justify-center inline-flex items-center gap-1.5 px-2 sm:px-3.5 py-2 rounded-xl text-xs font-bold leading-4 bg-purple-600 hover:bg-purple-700 text-white shadow-sm shadow-purple-600/20 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap text-center"
          title="Unduh PDF Daftar Nilai"
        >
          <Download size={14} className="shrink-0" />
          <span className="sm:hidden">PDF</span>
          <span className="hidden sm:inline">Unduh PDF</span>
        </button>

        <button
          type="button"
          onClick={onDownloadExcel}
          disabled={disabledExport}
          className="w-full sm:w-auto min-h-[38px] justify-center inline-flex items-center gap-1.5 px-2 sm:px-3.5 py-2 rounded-xl text-xs font-bold leading-4 bg-green-600 hover:bg-green-700 text-white shadow-sm shadow-green-600/20 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap text-center"
          title="Unduh Excel (.xlsx) Daftar Nilai"
        >
          <Download size={14} className="shrink-0" />
          <span className="sm:hidden">Excel</span>
          <span className="hidden sm:inline">Unduh Excel</span>
        </button>
      </div>

      {/* Baris 2: Tarik Nilai Ujian CBT & Simpan Semua Nilai — 1 baris rata tengah di HP */}
      {isLegerMode ? (
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-center justify-center lg:justify-end gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onOpenQuizB}
            disabled={disabledQuizB}
            className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold leading-4 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer whitespace-nowrap text-center"
            title="Tarik nilai hasil ujian CBT santri dari Portal Ujian ke buku nilai"
          >
            <span className="leading-none">📥</span>
            <span>Tarik Nilai Ujian CBT</span>
          </button>

          <div className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold leading-4 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-center">
            <Sparkles size={13} className="shrink-0" />
            <span>Pilih mapel spesifik untuk input nilai</span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center lg:justify-end gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onOpenQuizB}
            disabled={disabledQuizB}
            className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold leading-4 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer whitespace-nowrap text-center"
            title="Tarik nilai hasil ujian CBT santri dari Portal Ujian ke buku nilai"
          >
            <span className="leading-none">📥</span>
            <span className="sm:hidden">Tarik Nilai CBT</span>
            <span className="hidden sm:inline">Tarik Nilai Ujian CBT</span>
          </button>

          <button
            type="button"
            onClick={onSaveScores}
            disabled={disabledSave || savingScores}
            className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold leading-4 bg-amber-600 hover:bg-amber-500 text-white shadow-md shadow-amber-600/25 transition-all active:scale-95 disabled:opacity-50 cursor-pointer whitespace-nowrap text-center"
          >
            {savingScores ? <RefreshCw size={14} className="animate-spin shrink-0" /> : <Save size={14} className="shrink-0" />}
            <span className="sm:hidden">{savingScores ? 'Menyimpan...' : 'Simpan Nilai'}</span>
            <span className="hidden sm:inline">{savingScores ? 'Menyimpan...' : 'Simpan Semua Nilai'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
