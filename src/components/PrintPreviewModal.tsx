import { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import { buildPrintableHtmlDocument } from '../utils/print';

export interface PrintPreviewPayload {
  title: string;
  subtitle?: string;
  orientation: 'portrait' | 'landscape';
  marginMm?: number;
  bodyHtml: string;
  onDownloadPdf: () => Promise<string> | string;
}

interface PrintPreviewModalProps {
  payload: PrintPreviewPayload | null;
  onClose: () => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function PrintPreviewModal({ payload, onClose, onNotify }: PrintPreviewModalProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!payload) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [payload, onClose]);

  if (!payload) return null;

  const fullHtml = buildPrintableHtmlDocument({
    title: payload.title,
    orientation: payload.orientation,
    marginMm: payload.marginMm ?? 8,
    bodyHtml: payload.bodyHtml,
  });

  const handleBrowserPrint = () => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        // Call synchronously inside click handler to preserve user activation gesture
        win.focus();
        win.print();
        onNotify(
          'Jika dialog cetak diblokir oleh pratinjau browser, gunakan tombol "Unduh PDF".',
          'info',
        );
        return;
      }
    } catch {
      // Fallback below
    }
    try {
      window.print();
      onNotify(
        'Jika dialog cetak tidak muncul, gunakan tombol "Unduh PDF".',
        'info',
      );
    } catch {
      onNotify('Browser memblokir dialog cetak. Silakan klik "Unduh PDF".', 'warning');
    }
  };

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const fileName = await payload.onDownloadPdf();
      onNotify(`Berkas PDF berhasil diunduh (${fileName}).`);
    } catch {
      onNotify('Gagal membuat PDF. Coba gunakan tombol Cetak Browser.', 'warning');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-[#040A14]/90 backdrop-blur-[2px] p-3 sm:p-5 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau Cetak: ${payload.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col w-full max-w-[1220px] h-full mx-auto rounded-xl bg-[#0B1728] border border-[#233A59] shadow-2xl overflow-hidden">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1B2F4A] bg-[#081322] shrink-0">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-sm sm:text-base text-white truncate">
              {payload.title}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {payload.subtitle ||
                `Pratinjau A4 ${payload.orientation === 'landscape' ? 'Lanskap' : 'Potret'} · Siap cetak atau unduh PDF`}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleBrowserPrint}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#2A466B] bg-[#0D1E35] text-xs font-medium text-slate-200 hover:border-sky-400/70 hover:text-white cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Browser
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {downloading ? 'Membuat PDF...' : 'Unduh PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#13253E] cursor-pointer"
              aria-label="Tutup pratinjau cetak"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live A4 Preview Frame */}
        <div className="flex-1 min-h-0 bg-[#CBD5E1]">
          <iframe
            ref={iframeRef}
            title={payload.title}
            srcDoc={fullHtml}
            className="w-full h-full border-0 bg-[#E2E8F0]"
          />
        </div>

        {/* Subtle Helper Footer */}
        <div className="px-4 py-2 border-t border-[#1B2F4A] bg-[#081322] text-[11px] text-slate-400 shrink-0">
          Jika dialog cetak browser tidak muncul di dalam pratinjau aplikasi, klik <strong className="text-amber-300">Unduh PDF</strong> untuk langsung menyimpan file A4 siap cetak.
        </div>
      </div>
    </div>
  );
}
