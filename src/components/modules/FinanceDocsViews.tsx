import { ChangeEvent, DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Paperclip,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DocumentItem } from '../../types';
import { createRecordId, dbSync } from '../../lib/supabaseSync';
import { formatDateID } from '../../utils/format';
import {
  ACCEPT_DOC_ATTR,
  DocFileKind,
  MAX_STORAGE_BYTES,
  formatFileSizeID,
  getDocFileKind,
  parseStoredFilePath,
  stripFileExtension,
  triggerBlobDownload,
  validateDocumentFile,
} from '../../utils/documents';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

export { FinanceView } from './FinanceView';
export type { FinanceViewProps } from './FinanceView';

interface DocumentsViewProps {
  documents: DocumentItem[];
  projectId?: string | null;
  userId?: string | null;
  defaultUploader?: string;
  readOnly?: boolean;
  onAddDocument: (doc: DocumentItem) => void;
  onUpdateDocument: (id: string, patch: Partial<DocumentItem>) => void;
  onDeleteDocument: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

const CATEGORIES: readonly ('ALL' | DocumentItem['kategori'])[] = [
  'ALL',
  'Kontrak',
  'Gambar Kerja',
  'RAB & Teknis',
  'Laporan Harian',
  'K3 & Legal',
];

function getFileVisualMeta(kind: DocFileKind): {
  icon: typeof FileText;
  label: string;
  boxClass: string;
} {
  switch (kind) {
    case 'pdf':
      return {
        icon: FileText,
        label: 'PDF',
        boxClass: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
      };
    case 'image':
      return {
        icon: FileImage,
        label: 'Gambar',
        boxClass: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
      };
    case 'sheet':
      return {
        icon: FileSpreadsheet,
        label: 'Excel / CSV',
        boxClass: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
      };
    case 'word':
      return {
        icon: FileText,
        label: 'Word',
        boxClass: 'bg-blue-500/15 border-blue-500/30 text-blue-400',
      };
    case 'text':
      return {
        icon: FileText,
        label: 'Teks',
        boxClass: 'bg-slate-500/15 border-slate-500/30 text-slate-300',
      };
    case 'archive':
      return {
        icon: FileArchive,
        label: 'Arsip ZIP',
        boxClass: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
      };
    case 'cad':
      return {
        icon: FileCode2,
        label: 'CAD',
        boxClass: 'bg-violet-500/15 border-violet-500/30 text-violet-400',
      };
    default:
      return {
        icon: FileText,
        label: 'Berkas',
        boxClass: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
      };
  }
}

interface PreviewState {
  doc: DocumentItem;
  loading: boolean;
  error: string | null;
  objectUrl: string | null;
  externalUrl: string | null;
  textContent: string | null;
  blob: Blob | null;
  fileName: string;
  mimeType: string;
}

export function DocumentsView({
  documents,
  projectId = null,
  userId = null,
  defaultUploader = '',
  readOnly = false,
  onAddDocument,
  onUpdateDocument,
  onDeleteDocument,
  onNotify,
}: DocumentsViewProps) {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<'ALL' | DocumentItem['kategori']>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DocumentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);

  const [form, setForm] = useState({
    kode: '',
    nama: '',
    kategori: 'Laporan Harian' as DocumentItem['kategori'],
    versi: 'v1.0',
    ukuran: '',
    pengunggah: '',
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [preview, setPreview] = useState<PreviewState | null>(null);

  // Clean up object URL when preview closes or changes
  useEffect(() => {
    const urlToRevoke = preview?.objectUrl;
    return () => {
      if (urlToRevoke) {
        URL.revokeObjectURL(urlToRevoke);
      }
    };
  }, [preview?.objectUrl]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      const matchCat = cat === 'ALL' || d.kategori === cat;
      const matchQuery =
        !q ||
        d.nama.toLowerCase().includes(q) ||
        d.kode.toLowerCase().includes(q) ||
        (d.fileName || '').toLowerCase().includes(q) ||
        d.pengunggah.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [documents, cat, search]);

  const nextAutoCode = () => `ARS-${String(documents.length + 1).padStart(3, '0')}`;

  const resetFileState = () => {
    setSelectedFile(null);
    setRemoveExistingFile(false);
    setUploadError(null);
    setIsDragging(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openAdd = () => {
    setEditing(null);
    resetFileState();
    setForm({
      kode: nextAutoCode(),
      nama: '',
      kategori: 'Laporan Harian',
      versi: 'v1.0',
      ukuran: '',
      pengunggah: defaultUploader,
    });
    setModalOpen(true);
  };

  const openEdit = (doc: DocumentItem) => {
    setEditing(doc);
    resetFileState();
    setForm({
      kode: doc.kode,
      nama: doc.nama,
      kategori: doc.kategori,
      versi: doc.versi,
      ukuran: doc.ukuran,
      pengunggah: doc.pengunggah,
    });
    setModalOpen(true);
  };

  const handlePickFile = (file: File | null | undefined) => {
    setUploadError(null);
    if (!file) return;
    const validation = validateDocumentFile(file);
    if (!validation.ok) {
      setUploadError(validation.reason);
      return;
    }
    setSelectedFile(file);
    setRemoveExistingFile(false);
    setForm((prev) => ({
      ...prev,
      nama: prev.nama.trim() ? prev.nama : stripFileExtension(file.name),
      ukuran: formatFileSizeID(file.size),
    }));
  };

  const handleInputFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    handlePickFile(e.target.files?.[0]);
  };

  const handleDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handlePickFile(e.dataTransfer.files?.[0]);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!form.nama.trim()) {
      setUploadError('Nama dokumen wajib diisi.');
      return;
    }

    const docId = editing ? editing.id : createRecordId('DOC');
    setUploading(true);

    try {
      let nextFilePath: string | null = editing?.filePath ?? null;
      let nextFileName: string | null = editing?.fileName ?? null;
      let nextMimeType: string | null = editing?.mimeType ?? null;
      let nextFileSize: number | null = editing?.fileSize ?? null;
      let nextUkuran = form.ukuran.trim();
      let storageMode: 'storage' | 'inline' | null = null;

      if (selectedFile) {
        const uploaded = await dbSync.uploadDocumentFile(
          selectedFile,
          docId,
          projectId,
          userId,
        );
        // Remove previous cloud object if replacing file
        if (editing?.filePath && editing.filePath !== uploaded.filePath) {
          void dbSync.deleteDocumentFile(editing.filePath);
        }
        nextFilePath = uploaded.filePath;
        nextFileName = uploaded.fileName;
        nextMimeType = uploaded.mimeType;
        nextFileSize = uploaded.fileSize;
        nextUkuran = uploaded.ukuran;
        storageMode = uploaded.mode;
      } else if (removeExistingFile && editing) {
        void dbSync.deleteDocumentFile(editing.filePath);
        nextFilePath = null;
        nextFileName = null;
        nextMimeType = null;
        nextFileSize = null;
      }

      const payload: Omit<DocumentItem, 'id'> = {
        kode: form.kode.trim() || nextAutoCode(),
        nama: form.nama.trim(),
        kategori: form.kategori,
        versi: form.versi.trim() || 'v1.0',
        ukuran: nextUkuran || (nextFilePath ? '-' : 'Metadata saja'),
        pengunggah: form.pengunggah.trim() || defaultUploader || '-',
        tanggal: editing?.tanggal || new Date().toISOString().slice(0, 10),
        filePath: nextFilePath,
        fileName: nextFileName,
        mimeType: nextMimeType,
        fileSize: nextFileSize,
      };

      if (editing) {
        onUpdateDocument(editing.id, payload);
        onNotify(
          selectedFile
            ? `Dokumen "${payload.nama}" & berkas baru berhasil diperbarui.`
            : `Dokumen "${payload.nama}" berhasil diperbarui.`,
        );
      } else {
        onAddDocument({ id: docId, ...payload });
        onNotify(
          storageMode === 'inline'
            ? `Dokumen "${payload.nama}" tersimpan (mode lokal/inline).`
            : `Dokumen "${payload.nama}" berhasil diunggah ke arsip.`,
        );
      }

      setModalOpen(false);
      resetFileState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah berkas dokumen.';
      setUploadError(msg);
      onNotify(msg, 'warning');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenPreview = async (doc: DocumentItem) => {
    const parsed = parseStoredFilePath(doc.filePath);
    if (parsed.kind === 'none') {
      onNotify(`Dokumen "${doc.nama}" belum memiliki lampiran berkas.`, 'info');
      return;
    }

    setPreview({
      doc,
      loading: true,
      error: null,
      objectUrl: null,
      externalUrl: null,
      textContent: null,
      blob: null,
      fileName: doc.fileName || parsed.fileName || doc.nama,
      mimeType: doc.mimeType || parsed.mimeType || 'application/octet-stream',
    });

    try {
      const asset = await dbSync.fetchDocumentAsset(doc);
      if (asset.kind === 'none') {
        setPreview((prev) =>
          prev ? { ...prev, loading: false, error: 'Lampiran berkas tidak tersedia.' } : null,
        );
        return;
      }

      if (asset.kind === 'url') {
        setPreview((prev) =>
          prev
            ? { ...prev, loading: false, externalUrl: asset.url, fileName: asset.fileName }
            : null,
        );
        return;
      }

      const kind = getDocFileKind(asset.fileName, asset.mimeType);
      const objectUrl = URL.createObjectURL(asset.blob);
      let textContent: string | null = null;
      if (kind === 'text' || asset.mimeType === 'text/csv') {
        try {
          textContent = (await asset.blob.text()).slice(0, 200_000);
        } catch {
          textContent = null;
        }
      }

      setPreview((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              objectUrl,
              blob: asset.blob,
              textContent,
              fileName: asset.fileName,
              mimeType: asset.mimeType,
            }
          : null,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat pratinjau berkas.';
      setPreview((prev) => (prev ? { ...prev, loading: false, error: msg } : null));
    }
  };

  const handleDirectDownload = async (doc: DocumentItem) => {
    const parsed = parseStoredFilePath(doc.filePath);
    if (parsed.kind === 'none') {
      onNotify(`Dokumen "${doc.nama}" belum memiliki lampiran berkas.`, 'info');
      return;
    }

    setBusyDocId(doc.id);
    try {
      const asset = await dbSync.fetchDocumentAsset(doc);
      if (asset.kind === 'blob') {
        triggerBlobDownload(asset.blob, asset.fileName);
        onNotify(`Mengunduh "${asset.fileName}".`);
      } else if (asset.kind === 'url') {
        const link = document.createElement('a');
        link.href = asset.url;
        link.download = asset.fileName;
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        onNotify('Lampiran berkas tidak ditemukan.', 'warning');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh berkas.';
      onNotify(msg, 'warning');
    } finally {
      setBusyDocId(null);
    }
  };

  const editingParsed = editing ? parseStoredFilePath(editing.filePath) : { kind: 'none' as const };
  const hasExistingFile = Boolean(editing && editingParsed.kind !== 'none' && !removeExistingFile);

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Arsip Dokumen Proyek</h1>
          <p className="text-sm text-slate-400 mt-1">
            {readOnly
              ? 'Lihat dan unduh arsip kontrak kerja, gambar DED, RAB, laporan harian, dan K3 (mode lihat saja).'
              : 'Unggah, pratinjau, unduh, atau kelola berkas kontrak kerja, gambar DED, RAB, laporan harian, dan K3.'}
          </p>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <Upload className="w-4 h-4" /> Unggah Dokumen
          </button>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode, nama, atau berkas..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
          />
        </div>
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                cat === c ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {c === 'ALL' ? 'Semua' : c}
            </button>
          ))}
        </div>
      </div>

      {/* Document Grid or Empty State */}
      {documents.length === 0 ? (
        <div className="kas-card rounded-xl p-10 flex flex-col items-center justify-center text-center border border-dashed border-[#243E61]">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3.5">
            <FolderOpen className="w-6 h-6 text-amber-400" />
          </div>
          <h2 className="font-display font-semibold text-lg text-white">
            Belum Ada Dokumen di Arsip Proyek
          </h2>
          <p className="text-sm text-slate-400 mt-1.5 max-w-md">
            Unggah kontrak, gambar kerja (PDF/DWG/JPG), RAB Excel, atau dokumen K3 agar seluruh tim dapat melihat dan mengunduhnya kapan saja.
          </p>
          {!readOnly && (
            <button
              type="button"
              onClick={openAdd}
              className="mt-5 inline-flex items-center gap-1.5 h-10 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Unggah Dokumen Pertama
            </button>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="kas-card rounded-xl py-12 text-center text-xs text-slate-400">
          Tidak ada dokumen yang cocok dengan pencarian atau kategori yang dipilih.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((doc) => {
            const parsed = parseStoredFilePath(doc.filePath);
            const hasFile = parsed.kind !== 'none';
            const kind = getDocFileKind(doc.fileName || parsed.fileName, doc.mimeType || parsed.mimeType);
            const meta = getFileVisualMeta(kind);
            const Icon = meta.icon;
            const isBusy = busyDocId === doc.id;

            return (
              <div key={doc.id} className="kas-card rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${meta.boxClass}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-mono text-amber-400 truncate">
                        {doc.kode} · {doc.versi}
                      </div>
                      {!readOnly && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEdit(doc)}
                            className="p-1 rounded text-slate-400 hover:text-amber-400 cursor-pointer"
                            aria-label={`Edit ${doc.nama}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(doc)}
                            className="p-1 rounded text-slate-400 hover:text-rose-400 cursor-pointer"
                            aria-label={`Hapus ${doc.nama}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <h3 className="font-semibold text-[14px] text-white leading-snug mt-0.5 break-words">
                      {doc.nama}
                    </h3>
                    <div className="text-[11.5px] text-slate-400 mt-1 flex flex-wrap items-center gap-x-1.5">
                      <span>{doc.kategori}</span>
                      <span>·</span>
                      <span className="tabular-nums">{doc.ukuran || '-'}</span>
                      {hasFile && (
                        <>
                          <span>·</span>
                          <span className="text-emerald-400 font-medium">{meta.label}</span>
                        </>
                      )}
                    </div>
                    {hasFile && (doc.fileName || parsed.fileName) && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500 truncate">
                        <Paperclip className="w-3 h-3 shrink-0" />
                        <span className="truncate">{doc.fileName || parsed.fileName}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#152842] flex items-center justify-between gap-2 text-[11.5px]">
                  <div className="text-slate-400 truncate min-w-0">
                    <span className="text-slate-300">{doc.pengunggah}</span>
                    {doc.tanggal && (
                      <span className="text-slate-500"> · {formatDateID(doc.tanggal)}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {hasFile ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDirectDownload(doc)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer disabled:opacity-50"
                          title="Unduh berkas"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          Unduh
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOpenPreview(doc)}
                          className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Lihat
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-500 italic">Tanpa berkas</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!uploading) setModalOpen(false);
        }}
        title={editing ? 'Edit Dokumen & Lampiran' : 'Unggah Dokumen Baru'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {/* Drag & Drop File Upload Zone */}
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">
              Pilih Berkas Dokumen
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT_DOC_ATTR}
              onChange={handleInputFileChange}
              className="hidden"
            />
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDropFile}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-amber-400 bg-amber-500/10'
                  : selectedFile
                    ? 'border-emerald-500/50 bg-emerald-500/5'
                    : 'border-[#243E61] bg-[#071324] hover:border-amber-400/60'
              }`}
            >
              {selectedFile ? (
                <div className="flex items-center justify-between gap-3 text-left">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                      <Paperclip className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {selectedFile.name}
                      </div>
                      <div className="text-[11px] text-emerald-400 mt-0.5 tabular-nums">
                        Siap diunggah · {formatFileSizeID(selectedFile.size)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      resetFileState();
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                    aria-label="Hapus pilihan berkas"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : hasExistingFile ? (
                <div className="flex items-center justify-between gap-3 text-left">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center shrink-0">
                      <Paperclip className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {editing?.fileName || editingParsed.fileName || 'Berkas terlampir'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Klik atau seret berkas baru untuk mengganti lampiran
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRemoveExistingFile(true);
                    }}
                    className="px-2.5 py-1 rounded-md text-[11px] text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                  >
                    Lepas
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-1.5">
                  <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div className="text-xs font-semibold text-white">
                    Seret &amp; lepas berkas ke sini, atau klik untuk memilih
                  </div>
                  <div className="text-[11px] text-slate-400">
                    PDF, JPG, PNG, Excel/CSV, Word, PPT, TXT, ZIP, DWG/DXF · Maks.{' '}
                    {formatFileSizeID(MAX_STORAGE_BYTES)}
                  </div>
                </div>
              )}
            </div>

            {uploadError && (
              <p className="mt-2 text-xs text-rose-400 leading-snug">{uploadError}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kode</label>
              <input
                type="text"
                value={form.kode}
                onChange={(e) => setForm({ ...form, kode: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Versi</label>
              <input
                type="text"
                value={form.versi}
                onChange={(e) => setForm({ ...form, versi: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Nama Dokumen</label>
            <input
              required
              type="text"
              value={form.nama}
              onChange={(e) => setForm({ ...form, nama: e.target.value })}
              placeholder="Otomatis terisi saat memilih berkas"
              className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kategori</label>
              <select
                value={form.kategori}
                onChange={(e) =>
                  setForm({ ...form, kategori: e.target.value as DocumentItem['kategori'] })
                }
                className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="Kontrak">Kontrak</option>
                <option value="Gambar Kerja">Gambar Kerja</option>
                <option value="RAB & Teknis">RAB &amp; Teknis</option>
                <option value="Laporan Harian">Laporan Harian</option>
                <option value="K3 & Legal">K3 &amp; Legal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Ukuran Berkas</label>
              <input
                type="text"
                value={form.ukuran}
                onChange={(e) => setForm({ ...form, ukuran: e.target.value })}
                placeholder="Otomatis dari berkas"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Pengunggah</label>
            <input
              type="text"
              value={form.pengunggah}
              onChange={(e) => setForm({ ...form, pengunggah: e.target.value })}
              placeholder="Nama pengunggah / penanggung jawab"
              className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer disabled:opacity-60"
            >
              {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {uploading ? 'Mengunggah...' : editing ? 'Simpan Perubahan' : 'Unggah & Simpan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Real Document Preview Modal */}
      <Modal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview?.doc.nama ?? 'Pratinjau Dokumen'}
        subtitle={
          preview
            ? `${preview.doc.kode} · ${preview.doc.versi} · ${preview.doc.kategori} · ${preview.fileName}`
            : undefined
        }
        maxWidth="max-w-4xl"
      >
        {preview && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#071324] border border-[#1B314E] overflow-hidden min-h-[260px] flex items-center justify-center">
              {preview.loading ? (
                <div className="flex flex-col items-center gap-2 py-16 text-slate-400 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                  Memuat pratinjau berkas...
                </div>
              ) : preview.error ? (
                <div className="py-14 px-6 text-center text-xs text-rose-400">
                  {preview.error}
                </div>
              ) : preview.externalUrl ? (
                <div className="py-12 px-6 text-center space-y-3">
                  <ExternalLink className="w-8 h-8 text-sky-400 mx-auto" />
                  <p className="text-sm text-slate-200">
                    Dokumen ini tertaut ke alamat eksternal.
                  </p>
                  <a
                    href={preview.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Buka Tautan
                  </a>
                </div>
              ) : (() => {
                const kind = getDocFileKind(preview.fileName, preview.mimeType);
                if (kind === 'image' && preview.objectUrl) {
                  return (
                    <img
                      src={preview.objectUrl}
                      alt={preview.doc.nama}
                      className="max-h-[65vh] w-auto object-contain mx-auto"
                    />
                  );
                }
                if (kind === 'pdf' && preview.objectUrl) {
                  return (
                    <div className="w-full">
                      <iframe
                        src={preview.objectUrl}
                        title={preview.doc.nama}
                        className="w-full h-[65vh] bg-white border-0"
                      />
                    </div>
                  );
                }
                if (preview.textContent !== null) {
                  return (
                    <pre className="w-full max-h-[60vh] overflow-auto p-4 text-xs font-mono text-slate-200 whitespace-pre-wrap break-words">
                      {preview.textContent}
                    </pre>
                  );
                }
                const meta = getFileVisualMeta(kind);
                const Icon = meta.icon;
                return (
                  <div className="py-14 px-6 text-center space-y-3">
                    <div
                      className={`w-14 h-14 rounded-xl border flex items-center justify-center mx-auto ${meta.boxClass}`}
                    >
                      <Icon className="w-7 h-7" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">{preview.fileName}</div>
                      <div className="text-xs text-slate-400 mt-1">
                        {meta.label} · {preview.doc.ukuran || '-'} · Pratinjau langsung tidak tersedia untuk format ini.
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">
                Pengunggah: <strong className="text-slate-200">{preview.doc.pengunggah}</strong>
                {preview.doc.tanggal ? ` · ${formatDateID(preview.doc.tanggal)}` : ''}
              </span>
              <div className="flex items-center gap-2">
                {preview.blob && (
                  <button
                    type="button"
                    onClick={() => {
                      if (preview.blob) {
                        triggerBlobDownload(preview.blob, preview.fileName);
                        onNotify(`Mengunduh "${preview.fileName}".`);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh Berkas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="h-9 px-4 rounded-lg border border-[#243E61] text-xs font-medium text-slate-200 hover:bg-[#13253E] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nama ?? ''}
        description="Metadata dan lampiran berkas dokumen akan dihapus dari arsip."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteDocument(deleteTarget.id);
            onNotify(`Dokumen "${deleteTarget.kode}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
