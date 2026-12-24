import { ChangeEvent, DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  MapPin,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DocPhotoStage,
  ProgressDocPhoto,
  ProgressReport,
  Project,
  RabItem,
} from '../../types';
import { formatDateID } from '../../utils/format';
import { downloadProgressDocsPdf } from '../../utils/opnamePdf';
import { escapeHtml } from '../../utils/print';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { PrintPreviewModal, PrintPreviewPayload } from '../PrintPreviewModal';

const STAGE_OPTIONS: { value: DocPhotoStage; label: string; colorClass: string }[] = [
  { value: 'Sebelum', label: 'Sebelum (0%)', colorClass: 'text-slate-300' },
  { value: 'Proses', label: 'Proses', colorClass: 'text-amber-400' },
  { value: 'Selesai', label: 'Selesai (100%)', colorClass: 'text-emerald-400' },
  { value: 'Kendala', label: 'Kendala', colorClass: 'text-rose-400' },
];

function getStageMeta(stage: DocPhotoStage) {
  return STAGE_OPTIONS.find((s) => s.value === stage) ?? STAGE_OPTIONS[1];
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function compressImageFile(file: File, maxWidth = 1024, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Data gambar kosong.'));
        return;
      }
      const img = new window.Image();
      img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#0B1728';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

interface FlattenedPhoto {
  photo: ProgressDocPhoto;
  report: ProgressReport;
}

interface PendingUploadItem {
  id: string;
  dataUrl: string;
  judul: string;
  keterangan: string;
}

interface ProgressDocumentationViewProps {
  reports: ProgressReport[];
  rabItems?: RabItem[];
  project?: Project;
  defaultReporter?: string;
  initialWeekId?: string | 'ALL';
  onAddReport: (report: ProgressReport) => void;
  onUpdateReport: (id: string, patch: Partial<ProgressReport>) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function ProgressDocumentationView({
  reports,
  rabItems = [],
  project,
  defaultReporter = '',
  initialWeekId = 'ALL',
  onAddReport,
  onUpdateReport,
  onNotify,
}: ProgressDocumentationViewProps) {
  const reportsAsc = useMemo(
    () => [...reports].sort((a, b) => a.mingguKe - b.mingguKe),
    [reports],
  );

  const [weekFilter, setWeekFilter] = useState<string>(initialWeekId);
  const [stageFilter, setStageFilter] = useState<'ALL' | DocPhotoStage>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadWeekId, setUploadWeekId] = useState<string>('');
  const [uploadStage, setUploadStage] = useState<DocPhotoStage>('Proses');
  const [uploadCategory, setUploadCategory] = useState<string>('');
  const [uploadRabId, setUploadRabId] = useState<string>('');
  const [uploadDate, setUploadDate] = useState<string>(todayIso());
  const [uploadLocation, setUploadLocation] = useState<string>(project?.lokasi ?? '');
  const [uploadPhotographer, setUploadPhotographer] = useState<string>(defaultReporter);
  const [pendingPhotos, setPendingPhotos] = useState<PendingUploadItem[]>([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit single photo modal
  const [editTarget, setEditTarget] = useState<FlattenedPhoto | null>(null);
  const [editForm, setEditForm] = useState({
    judul: '',
    keterangan: '',
    tahap: 'Proses' as DocPhotoStage,
    kategori: '',
    rabItemId: '',
    tanggal: todayIso(),
    lokasi: '',
    pengambil: '',
  });

  // Lightbox
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [printPreview, setPrintPreview] = useState<PrintPreviewPayload | null>(null);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<FlattenedPhoto | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of rabItems) if (r.kategori?.trim()) set.add(r.kategori.trim());
    for (const rep of reportsAsc) {
      for (const p of rep.dokumentasi ?? []) {
        if (p.kategori?.trim()) set.add(p.kategori.trim());
      }
    }
    return Array.from(set);
  }, [rabItems, reportsAsc]);

  const allPhotos = useMemo<FlattenedPhoto[]>(() => {
    const out: FlattenedPhoto[] = [];
    for (const rep of [...reportsAsc].reverse()) {
      for (const photo of rep.dokumentasi ?? []) {
        out.push({ photo, report: rep });
      }
    }
    return out;
  }, [reportsAsc]);

  const filteredPhotos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPhotos.filter(({ photo, report }) => {
      if (weekFilter !== 'ALL' && report.id !== weekFilter) return false;
      if (stageFilter !== 'ALL' && photo.tahap !== stageFilter) return false;
      if (categoryFilter !== 'ALL' && (photo.kategori ?? '') !== categoryFilter) return false;
      if (!q) return true;
      return (
        photo.judul.toLowerCase().includes(q) ||
        (photo.keterangan ?? '').toLowerCase().includes(q) ||
        (photo.lokasi ?? '').toLowerCase().includes(q) ||
        (photo.pengambil ?? '').toLowerCase().includes(q) ||
        (photo.kategori ?? '').toLowerCase().includes(q) ||
        `minggu ${report.mingguKe}`.includes(q) ||
        `w${report.mingguKe}`.includes(q)
      );
    });
  }, [allPhotos, weekFilter, stageFilter, categoryFilter, search]);

  const stageCounts = useMemo(() => {
    const counts = { Sebelum: 0, Proses: 0, Selesai: 0, Kendala: 0 };
    for (const { photo } of allPhotos) {
      if (photo.tahap in counts) counts[photo.tahap] += 1;
    }
    return counts;
  }, [allPhotos]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev + 1) % Math.max(1, filteredPhotos.length),
        );
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null
            ? null
            : (prev - 1 + filteredPhotos.length) % Math.max(1, filteredPhotos.length),
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIndex, filteredPhotos.length]);

  const rabItemNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of rabItems) map.set(item.id, item.uraian);
    return map;
  }, [rabItems]);

  const openUploadModal = (initialFiles?: File[]) => {
    const latest = reportsAsc[reportsAsc.length - 1];
    setUploadWeekId(weekFilter !== 'ALL' ? weekFilter : latest?.id ?? '');
    setUploadStage('Proses');
    setUploadCategory(categories[0] ?? '');
    setUploadRabId('');
    setUploadDate(todayIso());
    setUploadLocation(project?.lokasi ?? '');
    setUploadPhotographer(defaultReporter);
    setPendingPhotos([]);
    setUploadOpen(true);
    if (initialFiles && initialFiles.length > 0) {
      void ingestFiles(initialFiles);
    }
  };

  const ingestFiles = async (files: File[]) => {
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      onNotify('Hanya berkas gambar (JPG, PNG, WebP) yang didukung.', 'warning');
      return;
    }
    if (imageFiles.length < files.length) {
      onNotify('Beberapa berkas non-gambar dilewati.', 'info');
    }
    setProcessingFiles(true);
    try {
      const processed: PendingUploadItem[] = [];
      for (const file of imageFiles.slice(0, 12)) {
        const dataUrl = await compressImageFile(file);
        const cleanTitle = file.name
          .replace(/\.[^/.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim();
        processed.push({
          id: `DOCP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          dataUrl,
          judul: cleanTitle || 'Dokumentasi Lapangan',
          keterangan: '',
        });
      }
      setPendingPhotos((prev) => [...prev, ...processed]);
      if (imageFiles.length > 12) {
        onNotify('Maksimal 12 foto per sekali unggah.', 'info');
      }
    } catch {
      onNotify('Sebagian foto gagal diproses. Coba gunakan format JPG/PNG.', 'warning');
    } finally {
      setProcessingFiles(false);
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (list.length > 0) void ingestFiles(list);
  };

  const handleDropZone = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const list = Array.from(e.dataTransfer.files ?? []);
    if (list.length > 0) openUploadModal(list);
  };

  const handleSaveUpload = (e: FormEvent) => {
    e.preventDefault();
    if (pendingPhotos.length === 0) {
      onNotify('Pilih minimal 1 foto dokumentasi terlebih dahulu.', 'warning');
      return;
    }

    const newPhotos: ProgressDocPhoto[] = pendingPhotos.map((item) => ({
      id: item.id,
      dataUrl: item.dataUrl,
      judul: item.judul.trim() || 'Dokumentasi Progress',
      keterangan: item.keterangan.trim() || undefined,
      kategori: uploadCategory.trim() || undefined,
      tahap: uploadStage,
      tanggal: uploadDate || todayIso(),
      lokasi: uploadLocation.trim() || undefined,
      pengambil: uploadPhotographer.trim() || undefined,
      rabItemId: uploadRabId || undefined,
    }));

    const targetRep = reportsAsc.find((r) => r.id === uploadWeekId);
    if (targetRep) {
      const merged = [...newPhotos, ...(targetRep.dokumentasi ?? [])];
      onUpdateReport(targetRep.id, { dokumentasi: merged });
      onNotify(`${newPhotos.length} foto ditambahkan ke Minggu ke-${targetRep.mingguKe}.`);
    } else {
      // Auto-create Week 1 report if none exists yet
      const newId = `PRG-${Date.now()}`;
      const newReport: ProgressReport = {
        id: newId,
        mingguKe: 1,
        periode: formatDateID(uploadDate || todayIso()),
        plannedPct: 0,
        actualPct: 0,
        cuaca: 'Cerah',
        tenagaKerja: 0,
        ringkasan: 'Laporan dokumentasi lapangan Minggu ke-1.',
        pelapor: uploadPhotographer.trim() || defaultReporter || '-',
        dokumentasi: newPhotos,
      };
      onAddReport(newReport);
      onNotify(`Minggu ke-1 dibuat dan ${newPhotos.length} foto tersimpan.`);
    }

    setPendingPhotos([]);
    setUploadOpen(false);
  };

  const openEditPhoto = (entry: FlattenedPhoto) => {
    setEditTarget(entry);
    setEditForm({
      judul: entry.photo.judul,
      keterangan: entry.photo.keterangan ?? '',
      tahap: entry.photo.tahap,
      kategori: entry.photo.kategori ?? '',
      rabItemId: entry.photo.rabItemId ?? '',
      tanggal: entry.photo.tanggal || todayIso(),
      lokasi: entry.photo.lokasi ?? '',
      pengambil: entry.photo.pengambil ?? '',
    });
  };

  const handleSaveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const { photo, report } = editTarget;
    const updatedList = (report.dokumentasi ?? []).map((p) =>
      p.id === photo.id
        ? {
            ...p,
            judul: editForm.judul.trim() || 'Dokumentasi Progress',
            keterangan: editForm.keterangan.trim() || undefined,
            tahap: editForm.tahap,
            kategori: editForm.kategori.trim() || undefined,
            rabItemId: editForm.rabItemId || undefined,
            tanggal: editForm.tanggal || todayIso(),
            lokasi: editForm.lokasi.trim() || undefined,
            pengambil: editForm.pengambil.trim() || undefined,
          }
        : p,
    );
    onUpdateReport(report.id, { dokumentasi: updatedList });
    setEditTarget(null);
    onNotify('Detail foto dokumentasi diperbarui.');
  };

  const handleDeletePhoto = () => {
    if (!deleteTarget) return;
    const { photo, report } = deleteTarget;
    const nextList = (report.dokumentasi ?? []).filter((p) => p.id !== photo.id);
    onUpdateReport(report.id, { dokumentasi: nextList });
    setDeleteTarget(null);
    setLightboxIndex(null);
    onNotify('Foto dokumentasi dihapus.', 'info');
  };

  const handleDownloadPhoto = (photo: ProgressDocPhoto, mingguKe: number) => {
    const link = document.createElement('a');
    link.href = photo.dataUrl;
    const safeName = photo.judul.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'foto';
    link.download = `W${mingguKe}_${safeName}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintDocs = () => {
    if (filteredPhotos.length === 0) return;

    const printedAt = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const selectedWeekReport =
      weekFilter !== 'ALL' ? reportsAsc.find((r) => r.id === weekFilter) : undefined;
    const filterSummary = [
      selectedWeekReport ? `Minggu ke-${selectedWeekReport.mingguKe}` : 'Semua Minggu',
      stageFilter !== 'ALL' ? `Tahap: ${stageFilter}` : null,
      categoryFilter !== 'ALL' ? `Divisi: ${categoryFilter}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    const cardsHtml = filteredPhotos
      .map(({ photo, report }) => {
        const metaParts = [
          photo.kategori ? escapeHtml(photo.kategori) : null,
          photo.lokasi ? escapeHtml(photo.lokasi) : null,
          photo.pengambil || report.pelapor ? `Oleh: ${escapeHtml(photo.pengambil || report.pelapor)}` : null,
        ].filter(Boolean);

        return `
          <div class="photo-card">
            <div class="photo-frame">
              <img src="${escapeHtml(photo.dataUrl)}" alt="${escapeHtml(photo.judul)}" />
            </div>
            <div class="photo-meta">
              <div class="photo-kicker mono">Minggu ke-${report.mingguKe} · ${escapeHtml(formatDateID(photo.tanggal))} · ${escapeHtml(photo.tahap)}</div>
              <p class="photo-title">${escapeHtml(photo.judul)}</p>
              ${photo.keterangan ? `<p class="photo-desc">${escapeHtml(photo.keterangan)}</p>` : ''}
              ${metaParts.length > 0 ? `<div class="photo-foot">${metaParts.join(' · ')}</div>` : ''}
            </div>
          </div>`;
      })
      .join('');

    const bodyHtml = `
      <div class="doc-header">
        <div class="doc-brand">CV Kurnia Agung Sentosa</div>
        <h1 class="doc-title doc-title-plain">Lampiran Dokumentasi Foto Kemajuan Pekerjaan</h1>
        <div class="meta-grid">
          <div>
            <div class="meta-row">
              <span class="meta-label">PROYEK</span><span>:</span>
              <span class="meta-val">${escapeHtml(project?.nama || 'CV Kurnia Agung Sentosa')}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">LOKASI</span><span>:</span>
              <span class="meta-val">${escapeHtml(project?.lokasi || '-')}</span>
            </div>
          </div>
          <div>
            <div class="meta-row">
              <span class="meta-label">FILTER</span><span>:</span>
              <span class="meta-val">${escapeHtml(filterSummary)}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">JUMLAH FOTO</span><span>:</span>
              <span class="meta-val mono">${filteredPhotos.length} foto</span>
            </div>
          </div>
        </div>
      </div>

      <div class="photo-grid">${cardsHtml}</div>

      <div class="print-footer">
        <span>CV Kurnia Agung Sentosa — Lampiran Dokumentasi Foto Progress</span>
        <span>Dicetak pada ${escapeHtml(printedAt)}</span>
      </div>
    `;

    setPrintPreview({
      title: `Lampiran Foto Progress — ${project?.nama || 'CV Kurnia Agung Sentosa'}`,
      subtitle: `A4 Potret · ${filterSummary} · ${filteredPhotos.length} foto`,
      orientation: 'portrait',
      marginMm: 10,
      bodyHtml,
      onDownloadPdf: () =>
        downloadProgressDocsPdf({
          project,
          filterSummary,
          photos: filteredPhotos.map(({ photo, report }) => ({ photo, report })),
        }),
    });
  };

  const activeLightbox = lightboxIndex !== null ? filteredPhotos[lightboxIndex] ?? null : null;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari foto, lokasi, pelapor..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <select
            value={weekFilter}
            onChange={(e) => setWeekFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] cursor-pointer"
          >
            <option value="ALL">Semua Minggu ({allPhotos.length} foto)</option>
            {reportsAsc.map((rep) => (
              <option key={rep.id} value={rep.id}>
                Minggu ke-{rep.mingguKe} ({(rep.dokumentasi ?? []).length})
              </option>
            ))}
          </select>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as 'ALL' | DocPhotoStage)}
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] cursor-pointer"
          >
            <option value="ALL">Semua Tahap</option>
            {STAGE_OPTIONS.map((st) => (
              <option key={st.value} value={st.value}>
                {st.label} ({stageCounts[st.value]})
              </option>
            ))}
          </select>

          {categories.length > 0 && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] cursor-pointer"
            >
              <option value="ALL">Semua Divisi</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrintDocs}
            disabled={filteredPhotos.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer whitespace-nowrap disabled:opacity-40"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak Lampiran Foto
          </button>
          <button
            type="button"
            onClick={() => openUploadModal()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            Unggah Foto
          </button>
        </div>
      </div>

      {/* Formal Print Header (visible only when printing) */}
      <div className="hidden print:block border-b-2 border-black pb-3 mb-4 text-black">
        <h2 className="text-center font-bold text-base uppercase tracking-wide">
          LAMPIRAN DOKUMENTASI FOTO KEMAJUAN PEKERJAAN
        </h2>
        <div className="grid grid-cols-2 gap-4 text-[11px] mt-2">
          <div>
            <div>Proyek: <strong>{project?.nama || 'CV Kurnia Agung Sentosa'}</strong></div>
            <div>Lokasi: {project?.lokasi || '-'}</div>
          </div>
          <div className="text-right">
            <div>Jumlah Foto: <strong>{filteredPhotos.length}</strong></div>
            <div>Kontraktor: CV Kurnia Agung Sentosa</div>
          </div>
        </div>
      </div>

      {/* Drag & Drop Empty State or Gallery */}
      {allPhotos.length === 0 ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDropZone}
          className={`kas-card rounded-xl p-10 flex flex-col items-center justify-center text-center border-2 border-dashed transition-colors print:hidden ${
            isDragging ? 'border-amber-400 bg-amber-500/10' : 'border-[#243E61]'
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3.5">
            <Camera className="w-6 h-6 text-amber-400" />
          </div>
          <h2 className="font-display font-semibold text-lg text-white">
            Belum Ada Foto Dokumentasi Lapangan
          </h2>
          <p className="text-sm text-slate-400 mt-1.5 max-w-md">
            Seret &amp; lepas foto lapangan ke sini atau klik tombol di bawah. Foto otomatis dikompres agar ringan, dapat diberi label tahap (Sebelum / Proses / Selesai / Kendala), dan siap dicetak sebagai lampiran laporan resmi.
          </p>
          <button
            type="button"
            onClick={() => openUploadModal()}
            className="mt-5 inline-flex items-center gap-1.5 h-10 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Unggah Foto Pertama
          </button>
        </div>
      ) : filteredPhotos.length === 0 ? (
        <div className="kas-card rounded-xl py-12 text-center text-xs text-slate-400 print:hidden">
          Tidak ada foto dokumentasi yang cocok dengan filter saat ini.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2 print:gap-3">
          {filteredPhotos.map((entry, idx) => {
            const { photo, report } = entry;
            const stage = getStageMeta(photo.tahap);
            return (
              <div
                key={photo.id}
                className="kas-card rounded-xl overflow-hidden flex flex-col print:bg-white print:text-black print:border print:border-black print:rounded-none print:break-inside-avoid"
              >
                <button
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className="relative aspect-[4/3] bg-[#060E1A] overflow-hidden cursor-pointer group print:cursor-default"
                >
                  <img
                    src={photo.dataUrl}
                    alt={photo.judul}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#060E1A]/90 to-transparent print:hidden" />
                  <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-mono text-white print:hidden">
                    <span className="font-semibold text-amber-300">W{report.mingguKe}</span>
                    <span className={stage.colorClass}>{photo.tahap}</span>
                  </div>
                </button>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 print:p-2">
                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-1.5 print:text-slate-700">
                      <span className="font-mono font-semibold text-amber-400 print:text-black">
                        Minggu ke-{report.mingguKe}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateID(photo.tanggal)}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-medium ${stage.colorClass} print:text-black`}>
                        {photo.tahap}
                      </span>
                    </div>
                    <h3 className="text-[13px] font-semibold text-white leading-snug print:text-black">
                      {photo.judul}
                    </h3>
                    {photo.keterangan && (
                      <p className="text-[11.5px] text-slate-400 line-clamp-2 print:line-clamp-none print:text-slate-800">
                        {photo.keterangan}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 pt-0.5 print:text-slate-700">
                      {photo.kategori && <span>{photo.kategori}</span>}
                      {photo.lokasi && (
                        <span className="inline-flex items-center gap-0.5">
                          <MapPin className="w-3 h-3" /> {photo.lokasi}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#162942] print:hidden">
                    <span className="text-[11px] text-slate-400 truncate max-w-[140px]">
                      {photo.pengambil || report.pelapor || '-'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDownloadPhoto(photo, report.mingguKe)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-sky-400 hover:bg-[#162C4A] cursor-pointer"
                        title="Unduh foto"
                        aria-label={`Unduh ${photo.judul}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditPhoto(entry)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                        title="Edit keterangan"
                        aria-label={`Edit ${photo.judul}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(entry)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        title="Hapus foto"
                        aria-label={`Hapus ${photo.judul}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Unggah Dokumentasi Foto Progress"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveUpload} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">
                Simpan ke Minggu
              </label>
              <select
                value={uploadWeekId}
                onChange={(e) => setUploadWeekId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white focus:outline-none focus:border-[#E8831A]"
              >
                {reportsAsc.length === 0 ? (
                  <option value="">Otomatis buat Minggu ke-1 (W1)</option>
                ) : (
                  reportsAsc.map((rep) => (
                    <option key={rep.id} value={rep.id}>
                      Minggu ke-{rep.mingguKe} (W{rep.mingguKe}) {rep.periode ? `— ${rep.periode}` : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">
                Tahap Pekerjaan
              </label>
              <select
                value={uploadStage}
                onChange={(e) => setUploadStage(e.target.value as DocPhotoStage)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white focus:outline-none focus:border-[#E8831A]"
              >
                {STAGE_OPTIONS.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Tanggal Foto</label>
              <input
                type="date"
                value={uploadDate}
                onChange={(e) => setUploadDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Lokasi / Area</label>
              <input
                type="text"
                value={uploadLocation}
                onChange={(e) => setUploadLocation(e.target.value)}
                placeholder="Mis. Lantai 1, Area Utara"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Pengambil / Pelapor</label>
              <input
                type="text"
                value={uploadPhotographer}
                onChange={(e) => setUploadPhotographer(e.target.value)}
                placeholder="Nama pelapor"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Divisi Pekerjaan (Opsional)</label>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="">-- Tanpa Divisi Khusus --</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            {rabItems.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Tautkan Item RAB (Opsional)</label>
                <select
                  value={uploadRabId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setUploadRabId(id);
                    const matched = rabItems.find((it) => it.id === id);
                    if (matched && !uploadCategory) setUploadCategory(matched.kategori);
                  }}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white focus:outline-none focus:border-[#E8831A]"
                >
                  <option value="">-- Umum / Semua Item --</option>
                  {rabItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.kode} — {item.uraian.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* File picker area */}
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFileInput}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-5 px-4 rounded-xl border-2 border-dashed border-[#2A4970] bg-[#071324] hover:border-amber-400/70 transition-colors flex flex-col items-center justify-center gap-1.5 cursor-pointer"
            >
              <ImageIcon className="w-5 h-5 text-amber-400" />
              <span className="text-xs font-semibold text-white">
                {processingFiles ? 'Mengompres foto...' : 'Pilih Foto atau Ambil dari Kamera'}
              </span>
              <span className="text-[11px] text-slate-400">
                Mendukung JPG, PNG, WebP (otomatis dikompres agar hemat ruang &amp; cepat dimuat)
              </span>
            </button>
          </div>

          {/* Pending list with editable titles & captions */}
          {pendingPhotos.length > 0 && (
            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {pendingPhotos.map((item) => (
                <div
                  key={item.id}
                  className="flex gap-3 p-2.5 rounded-xl bg-[#071324] border border-[#1B314E]"
                >
                  <img
                    src={item.dataUrl}
                    alt={item.judul}
                    className="w-20 h-16 rounded-lg object-cover shrink-0 bg-[#050C17]"
                  />
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <input
                      type="text"
                      value={item.judul}
                      onChange={(e) =>
                        setPendingPhotos((prev) =>
                          prev.map((p) => (p.id === item.id ? { ...p, judul: e.target.value } : p)),
                        )
                      }
                      placeholder="Judul foto (mis. Cor sloof area utara)"
                      className="w-full h-8 px-2.5 rounded bg-[#0A1829] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                    />
                    <input
                      type="text"
                      value={item.keterangan}
                      onChange={(e) =>
                        setPendingPhotos((prev) =>
                          prev.map((p) => (p.id === item.id ? { ...p, keterangan: e.target.value } : p)),
                        )
                      }
                      placeholder="Keterangan singkat (opsional)"
                      className="w-full h-7 px-2.5 rounded bg-[#0A1829] border border-[#1E3552] text-[11px] text-slate-300 focus:outline-none focus:border-[#E8831A]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingPhotos((prev) => prev.filter((p) => p.id !== item.id))
                    }
                    className="p-1.5 h-8 rounded-md text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    aria-label="Hapus foto dari antrian"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="h-9 px-4 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pendingPhotos.length === 0 || processingFiles}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              Simpan {pendingPhotos.length > 0 ? `${pendingPhotos.length} Foto` : 'Foto'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Photo Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Detail Dokumentasi"
        maxWidth="max-w-lg"
      >
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="space-y-3.5">
            <img
              src={editTarget.photo.dataUrl}
              alt={editForm.judul}
              className="w-full h-44 object-cover rounded-xl bg-[#050C17]"
            />
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1">Judul Foto</label>
              <input
                type="text"
                required
                value={editForm.judul}
                onChange={(e) => setEditForm({ ...editForm, judul: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1">Tahap</label>
                <select
                  value={editForm.tahap}
                  onChange={(e) => setEditForm({ ...editForm, tahap: e.target.value as DocPhotoStage })}
                  className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                >
                  {STAGE_OPTIONS.map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1">Tanggal</label>
                <input
                  type="date"
                  value={editForm.tanggal}
                  onChange={(e) => setEditForm({ ...editForm, tanggal: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1">Lokasi</label>
                <input
                  type="text"
                  value={editForm.lokasi}
                  onChange={(e) => setEditForm({ ...editForm, lokasi: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1">Pengambil</label>
                <input
                  type="text"
                  value={editForm.pengambil}
                  onChange={(e) => setEditForm({ ...editForm, pengambil: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1">Keterangan</label>
              <textarea
                rows={3}
                value={editForm.keterangan}
                onChange={(e) => setEditForm({ ...editForm, keterangan: e.target.value })}
                className="w-full p-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="h-9 px-4 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Lightbox Modal */}
      {activeLightbox && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-50 bg-[#040912]/92 backdrop-blur-sm flex items-center justify-center p-4 print:hidden"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative w-full max-w-4xl bg-[#0A1626] border border-[#243E61] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#1B2F4A]">
              <div className="text-xs text-slate-300 flex items-center gap-2 min-w-0">
                <span className="font-mono font-semibold text-amber-400">
                  Minggu ke-{activeLightbox.report.mingguKe}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-white truncate">{activeLightbox.photo.judul}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadPhoto(activeLightbox.photo, activeLightbox.report.mingguKe)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-sky-400 hover:bg-[#162C4A] cursor-pointer"
                  title="Unduh foto"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = activeLightbox;
                    setLightboxIndex(null);
                    openEditPhoto(target);
                  }}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                  title="Edit detail"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeLightbox)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  title="Hapus foto"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxIndex(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#162C4A] cursor-pointer ml-1"
                  aria-label="Tutup pratinjau"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="relative bg-[#040912] flex items-center justify-center max-h-[65vh] overflow-hidden">
              <img
                src={activeLightbox.photo.dataUrl}
                alt={activeLightbox.photo.judul}
                className="max-h-[65vh] w-auto object-contain"
              />
              {filteredPhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex(
                        (lightboxIndex - 1 + filteredPhotos.length) % filteredPhotos.length,
                      )
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#0A1626]/80 border border-[#243E61] text-white hover:bg-[#152B48] flex items-center justify-center cursor-pointer"
                    aria-label="Foto sebelumnya"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((lightboxIndex + 1) % filteredPhotos.length)
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#0A1626]/80 border border-[#243E61] text-white hover:bg-[#152B48] flex items-center justify-center cursor-pointer"
                    aria-label="Foto berikutnya"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            <div className="p-4 border-t border-[#1B2F4A] text-xs space-y-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400">
                <span className={getStageMeta(activeLightbox.photo.tahap).colorClass}>
                  Tahap: {activeLightbox.photo.tahap}
                </span>
                <span>Tanggal: {formatDateID(activeLightbox.photo.tanggal)}</span>
                {activeLightbox.photo.kategori && <span>Divisi: {activeLightbox.photo.kategori}</span>}
                {activeLightbox.photo.lokasi && <span>Lokasi: {activeLightbox.photo.lokasi}</span>}
                {activeLightbox.photo.pengambil && <span>Pelapor: {activeLightbox.photo.pengambil}</span>}
                {activeLightbox.photo.rabItemId && rabItemNameMap.get(activeLightbox.photo.rabItemId) && (
                  <span>RAB: {rabItemNameMap.get(activeLightbox.photo.rabItemId)}</span>
                )}
              </div>
              {activeLightbox.photo.keterangan && (
                <p className="text-slate-200 pt-1 leading-relaxed">{activeLightbox.photo.keterangan}</p>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Foto Dokumentasi"
        itemName={deleteTarget?.photo.judul ?? 'foto'}
        description="Foto akan dihapus permanen dari laporan mingguan terkait."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeletePhoto}
      />

      <PrintPreviewModal
        payload={printPreview}
        onClose={() => setPrintPreview(null)}
        onNotify={onNotify}
      />
    </div>
  );
}
