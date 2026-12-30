import { ReactNode, useEffect, useRef } from 'react';
import { X } from 'lucide-react';

// Track stacked open modals so Escape only closes the topmost modal
const openModalStack: symbol[] = [];

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidth?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}: ModalProps) {
  const modalIdRef = useRef<symbol>(Symbol('kas-modal'));
  const mouseDownOnBackdropRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const id = modalIdRef.current;
    openModalStack.push(id);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openModalStack[openModalStack.length - 1] === id) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      const idx = openModalStack.lastIndexOf(id);
      if (idx !== -1) openModalStack.splice(idx, 1);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/65 backdrop-blur-[2px] print:static print:inset-auto print:bg-white print:p-0 print:backdrop-blur-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kas-modal-title"
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (mouseDownOnBackdropRef.current && e.target === e.currentTarget) {
          onClose();
        }
        mouseDownOnBackdropRef.current = false;
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[calc(100dvh-20px)] sm:max-h-[calc(100dvh-32px)] flex flex-col kas-fade-in rounded-xl bg-[#0B1728] border border-[#233A59] shadow-2xl overflow-hidden print:max-w-none print:max-h-none print:rounded-none print:bg-white print:border-0 print:shadow-none`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 sm:gap-4 px-4 sm:px-5 py-3 sm:py-4 border-b border-[#1B2F4A] shrink-0 print:hidden">
          <div className="min-w-0">
            <h3 id="kas-modal-title" className="text-sm sm:text-base font-semibold text-white break-words">
              {title}
            </h3>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5 break-words">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#13253E] transition-colors cursor-pointer shrink-0"
            aria-label="Tutup dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 px-4 sm:px-5 py-3.5 sm:py-4 overflow-y-auto overscroll-contain print:p-0 print:max-h-none print:overflow-visible">{children}</div>
      </div>
    </div>
  );
}
