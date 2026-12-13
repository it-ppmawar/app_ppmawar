'use client';

import { useEffect } from 'react';
import { Download, FileText, X } from 'lucide-react';

interface PdfPreviewModalProps {
  isOpen: boolean;
  pdfUrl: string;
  title?: string;
  onClose: () => void;
  onDownload: () => void;
}

/**
 * Modal preview dokumen PDF (embedded iframe di desktop, tombol buka/unduh di HP).
 */
export default function PdfPreviewModal({
  isOpen,
  pdfUrl,
  title = 'Preview PDF Daftar Nilai',
  onClose,
  onDownload,
}: PdfPreviewModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || !pdfUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out] print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700 w-full max-w-5xl h-[92vh] sm:h-[86vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-4 border-b border-slate-200 dark:border-gray-800 bg-slate-50 dark:bg-gray-900/90 flex flex-col sm:flex-row justify-between items-center gap-3 relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 sm:hidden bg-slate-200 hover:bg-slate-300 dark:bg-gray-800 dark:hover:bg-gray-700 text-slate-700 dark:text-gray-200 p-2 rounded-xl transition-colors cursor-pointer"
            aria-label="Tutup Preview"
          >
            <X size={18} />
          </button>

          <div className="flex items-center gap-2 text-center sm:text-left px-8 sm:px-0">
            <FileText className="hidden sm:block text-purple-600 dark:text-purple-400 shrink-0" size={20} />
            <h3 className="font-bold text-sm sm:text-base text-slate-800 dark:text-white leading-snug">
              {title}
            </h3>
          </div>

          <div className="flex items-center justify-center sm:justify-end gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onDownload}
              className="w-full sm:w-auto justify-center bg-purple-600 hover:bg-purple-700 text-white font-bold py-2 px-4 rounded-xl text-xs sm:text-sm transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
            >
              <Download size={15} />
              <span>Unduh PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="hidden sm:flex bg-slate-200 hover:bg-slate-300 dark:bg-gray-800 dark:hover:bg-gray-700 text-slate-700 dark:text-gray-200 p-2 rounded-xl transition-colors cursor-pointer"
              aria-label="Tutup Preview"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Desktop: iframe preview */}
        <div className="hidden md:block flex-1 bg-slate-200 dark:bg-black/60 p-4 h-full">
          <iframe
            src={pdfUrl}
            className="w-full h-full rounded-xl shadow-inner bg-white"
            title={title}
            style={{ minHeight: '60vh' }}
          />
        </div>

        {/* Mobile: fallback card */}
        <div className="flex md:hidden flex-1 flex-col items-center justify-center gap-5 p-8 bg-slate-50 dark:bg-gray-900/60">
          <div className="w-20 h-20 bg-purple-100 dark:bg-purple-900/40 rounded-full flex items-center justify-center">
            <FileText size={40} className="text-purple-600 dark:text-purple-400" />
          </div>
          <div className="text-center">
            <p className="font-bold text-slate-800 dark:text-gray-100 mb-1">Preview PDF tidak tersedia di HP</p>
            <p className="text-xs text-slate-500 dark:text-gray-400">
              Browser HP tidak mendukung tampilan PDF tertanam secara langsung. Gunakan tombol di bawah untuk membuka atau mengunduh PDF.
            </p>
          </div>
          <div className="flex flex-col gap-3 w-full max-w-xs">
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-2xl shadow-md transition-colors text-sm"
            >
              <FileText size={17} /> Buka di Tab Baru
            </a>
            <button
              type="button"
              onClick={onDownload}
              className="flex items-center justify-center gap-2 w-full py-3 bg-slate-200 dark:bg-gray-800 hover:bg-slate-300 dark:hover:bg-gray-700 text-slate-800 dark:text-gray-100 font-bold rounded-2xl transition-colors text-sm cursor-pointer"
            >
              <Download size={17} /> Unduh PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
