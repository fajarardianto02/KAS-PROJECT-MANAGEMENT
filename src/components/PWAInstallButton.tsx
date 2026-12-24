import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11.5px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        title="Pasang aplikasi ke layar utama"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Pasang Aplikasi</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#243E61] bg-[#0B1728] text-[11.5px] font-medium text-slate-200 hover:border-amber-400/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Cara memasang di iPhone / iPad"
        >
          <Smartphone className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden sm:inline">Pasang di iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Panduan Pasang di iPhone atau iPad"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-xl bg-[#0B1728] border border-[#233A59] p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base text-white">
                    Pasang di iPhone / iPad
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Tambahkan KAS Proyek ke layar utama Anda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#13253E] cursor-pointer"
                  aria-label="Tutup panduan"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="space-y-2.5 text-xs text-slate-200 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-bold text-amber-400">1.</span>
                  <span>
                    Ketuk ikon <strong className="inline-flex items-center gap-1 text-white"><Share className="w-3.5 h-3.5 inline text-sky-400" /> Bagikan</strong> di bilah browser Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-bold text-amber-400">2.</span>
                  <span>
                    Gulir ke bawah lalu pilih <strong className="text-white">Tambahkan ke Layar Utama</strong> (<em>Add to Home Screen</em>).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-bold text-amber-400">3.</span>
                  <span>
                    Ketuk <strong className="text-white">Tambah</strong> di pojok kanan atas untuk selesai.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-9 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
