import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  title?: string;
  itemName: string;
  description?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  title = 'Konfirmasi Hapus',
  itemName,
  description,
  confirmLabel = 'Hapus Data',
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="text-[13.5px] text-slate-300 leading-relaxed">
            Apakah Anda yakin ingin menghapus{' '}
            <span className="font-semibold text-white">&ldquo;{itemName}&rdquo;</span>?
            <p className="text-xs text-slate-400 mt-1">
              {description ?? 'Tindakan ini akan menghapus data dari daftar aktif.'}
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
