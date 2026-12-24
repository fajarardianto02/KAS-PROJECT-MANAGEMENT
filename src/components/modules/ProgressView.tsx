import { FormEvent, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  Cloud,
  CloudDrizzle,
  CloudRain,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  LayoutList,
  Pencil,
  Plus,
  Printer,
  Search,
  Sparkles,
  Sun,
  Table2,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ProgressReport,
  Project,
  ProjectTask,
  RabItem,
  ScheduleMilestone,
  Worker,
} from '../../types';
import { exportToCsv, formatPercentID } from '../../utils/format';
import { computeWeekOpname } from '../../utils/opnameExcel';
import { downloadFormalProgressPdf } from '../../utils/opnamePdf';
import { escapeHtml } from '../../utils/print';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { PrintPreviewModal, PrintPreviewPayload } from '../PrintPreviewModal';
import { ProgressDocumentationView } from './ProgressDocumentationView';
import { WeeklyOpnameSheet } from './WeeklyOpnameSheet';

export interface ProgressViewProps {
  reports: ProgressReport[];
  project?: Project;
  rabItems?: RabItem[];
  milestones?: ScheduleMilestone[];
  workers?: Worker[];
  tasks?: ProjectTask[];
  defaultReporter?: string;
  readOnly?: boolean;
  onAddReport: (report: ProgressReport) => void;
  onUpdateReport: (id: string, patch: Partial<ProgressReport>) => void;
  onDeleteReport: (id: string) => void;
  onNavigateRab?: () => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

type ViewMode = 'opname' | 'docs' | 'cards' | 'table';
type StatusFilter = 'ALL' | 'ahead' | 'ontrack' | 'behind';
type SortOrder = 'desc' | 'asc';

const WEATHER_OPTIONS = [
  { label: 'Cerah', icon: Sun },
  { label: 'Berawan', icon: Cloud },
  { label: 'Hujan Ringan', icon: CloudDrizzle },
  { label: 'Hujan Lebat', icon: CloudRain },
] as const;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function getSuggestedWeekRange(): string {
  const now = new Date();
  const day = now.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const sameYear = monday.getFullYear() === sunday.getFullYear();
  const fmt = (d: Date, withYear: boolean) =>
    `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ''}`;
  return `${fmt(monday, !sameYear)} – ${fmt(sunday, true)}`;
}

function getDeviationStatus(deviation: number): {
  key: Exclude<StatusFilter, 'ALL'>;
  label: string;
  colorClass: string;
} {
  if (deviation > 0.05) {
    return { key: 'ahead', label: 'Lebih cepat', colorClass: 'text-emerald-400' };
  }
  if (deviation < -0.05) {
    return { key: 'behind', label: 'Terlambat', colorClass: deviation < -5 ? 'text-rose-400' : 'text-amber-400' };
  }
  return { key: 'ontrack', label: 'Tepat waktu', colorClass: 'text-sky-400' };
}

function buildShareText(rep: ProgressReport, deltaActual: number, projectName?: string): string {
  const dev = Math.round((rep.actualPct - rep.plannedPct) * 10) / 10;
  const status = getDeviationStatus(dev);
  const lines = [
    `*LAPORAN PROGRES MINGGUAN — MINGGU KE-${rep.mingguKe}*`,
    projectName ? `Proyek: ${projectName}` : 'CV Kurnia Agung Sentosa',
    rep.periode ? `Periode: ${rep.periode}` : '',
    '',
    `• Target Rencana: ${formatPercentID(rep.plannedPct, 1)}`,
    `• Realisasi Aktual: ${formatPercentID(rep.actualPct, 1)}`,
    `• Kenaikan Minggu Ini: ${deltaActual >= 0 ? '+' : ''}${formatPercentID(deltaActual, 1)}`,
    `• Deviasi: ${dev > 0 ? '+' : ''}${formatPercentID(dev, 1)} (${status.label})`,
    `• Tenaga Kerja: ${rep.tenagaKerja} personel`,
    rep.cuaca ? `• Cuaca: ${rep.cuaca}` : '',
    rep.pelapor && rep.pelapor !== '-' ? `• Pelapor: ${rep.pelapor}` : '',
    '',
    'Ringkasan Pekerjaan:',
    rep.ringkasan,
  ].filter((l, i, arr) => !(l === '' && arr[i - 1] === ''));
  return lines.join('\n').trim();
}

export function ProgressView({
  reports,
  project,
  rabItems = [],
  milestones = [],
  workers = [],
  tasks = [],
  defaultReporter = '',
  readOnly = false,
  onAddReport,
  onUpdateReport,
  onDeleteReport,
  onNavigateRab,
  onNotify,
}: ProgressViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('opname');
  const [docsInitialWeekId, setDocsInitialWeekId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [printPreview, setPrintPreview] = useState<PrintPreviewPayload | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProgressReport | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    report: ProgressReport;
    deltaActual: number;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProgressReport | null>(null);

  const [form, setForm] = useState({
    mingguKe: '1',
    periode: '',
    plannedPct: '0',
    actualPct: '0',
    cuaca: 'Cerah',
    tenagaKerja: '0',
    ringkasan: '',
    pelapor: '',
  });

  // Sort chronologically to compute weekly delta (kenaikan per minggu)
  // Sync actualPct automatically when opname item entries exist
  const enrichedAsc = useMemo(() => {
    const sorted = [...reports].sort((a, b) => a.mingguKe - b.mingguKe);
    const normalized = sorted.map((rep) => {
      if (rabItems.length > 0 && rep.opnameItems && Object.keys(rep.opnameItems).length > 0) {
        const comp = computeWeekOpname(rabItems, sorted, rep);
        if (comp.hasAnyOpnameEntries) {
          return { ...rep, actualPct: Math.min(100, Math.round(comp.totalProgSdIni * 100) / 100) };
        }
      }
      return rep;
    });
    return normalized.map((rep, idx) => {
      const prev = idx > 0 ? normalized[idx - 1] : null;
      const deltaActual = prev
        ? Math.round((rep.actualPct - prev.actualPct) * 100) / 100
        : Math.round(rep.actualPct * 100) / 100;
      const deviation = Math.round((rep.actualPct - rep.plannedPct) * 100) / 100;
      return { rep, deltaActual, deviation, status: getDeviationStatus(deviation) };
    });
  }, [reports, rabItems]);

  const enrichedMap = useMemo(() => {
    const map = new Map<string, (typeof enrichedAsc)[number]>();
    for (const row of enrichedAsc) map.set(row.rep.id, row);
    return map;
  }, [enrichedAsc]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedAsc.filter((row) => {
      if (statusFilter !== 'ALL' && row.status.key !== statusFilter) return false;
      if (!q) return true;
      return (
        `minggu ${row.rep.mingguKe}`.includes(q) ||
        row.rep.periode.toLowerCase().includes(q) ||
        row.rep.ringkasan.toLowerCase().includes(q) ||
        row.rep.pelapor.toLowerCase().includes(q) ||
        row.rep.cuaca.toLowerCase().includes(q)
      );
    });
    return sortOrder === 'desc' ? [...list].reverse() : list;
  }, [enrichedAsc, search, statusFilter, sortOrder]);

  const summary = useMemo(() => {
    if (enrichedAsc.length === 0) {
      return {
        latest: null,
        avgWorkers: 0,
        avgWeeklyGain: 0,
        totalWeeks: 0,
        aheadCount: 0,
        behindCount: 0,
      };
    }
    const latest = enrichedAsc[enrichedAsc.length - 1];
    const avgWorkers = Math.round(
      enrichedAsc.reduce((s, r) => s + r.rep.tenagaKerja, 0) / enrichedAsc.length,
    );
    const avgWeeklyGain =
      Math.round(
        (enrichedAsc.reduce((s, r) => s + Math.max(0, r.deltaActual), 0) / enrichedAsc.length) * 10,
      ) / 10;
    const aheadCount = enrichedAsc.filter((r) => r.status.key === 'ahead').length;
    const behindCount = enrichedAsc.filter((r) => r.status.key === 'behind').length;
    return {
      latest,
      avgWorkers,
      avgWeeklyGain,
      totalWeeks: enrichedAsc.length,
      aheadCount,
      behindCount,
    };
  }, [enrichedAsc]);

  const chartData = useMemo(
    () =>
      enrichedAsc.map((r) => ({
        label: `M${r.rep.mingguKe}`,
        planned: r.rep.plannedPct,
        actual: r.rep.actualPct,
        kenaikan: Math.max(0, r.deltaActual),
        personel: r.rep.tenagaKerja,
      })),
    [enrichedAsc],
  );

  const totalDocsCount = useMemo(
    () => reports.reduce((sum, r) => sum + (r.dokumentasi?.length ?? 0), 0),
    [reports],
  );

  const nextWeekNumber = useMemo(() => {
    if (reports.length === 0) return 1;
    return Math.max(...reports.map((r) => r.mingguKe)) + 1;
  }, [reports]);

  const openAdd = () => {
    const prevLatest = enrichedAsc[enrichedAsc.length - 1]?.rep;
    setEditing(null);
    setForm({
      mingguKe: String(nextWeekNumber),
      periode: getSuggestedWeekRange(),
      plannedPct: prevLatest ? String(prevLatest.plannedPct) : '0',
      actualPct: prevLatest ? String(prevLatest.actualPct) : '0',
      cuaca: 'Cerah',
      tenagaKerja: prevLatest ? String(prevLatest.tenagaKerja) : String(workers.length),
      ringkasan: '',
      pelapor: defaultReporter,
    });
    setModalOpen(true);
  };

  const openEdit = (rep: ProgressReport) => {
    setEditing(rep);
    setForm({
      mingguKe: String(rep.mingguKe),
      periode: rep.periode,
      plannedPct: String(rep.plannedPct),
      actualPct: String(rep.actualPct),
      cuaca: rep.cuaca || 'Cerah',
      tenagaKerja: String(rep.tenagaKerja),
      ringkasan: rep.ringkasan,
      pelapor: rep.pelapor === '-' ? '' : rep.pelapor,
    });
    setModalOpen(true);
  };

  const handleAutoFillFromWorkspace = () => {
    const activeMilestones = milestones.length;
    const avgActualFromSchedule =
      activeMilestones > 0
        ? Math.round(
            (milestones.reduce((s, m) => s + (m.status === 'Selesai' ? 100 : m.actualPct), 0) /
              activeMilestones) *
              10,
          ) / 10
        : null;
    const presentWorkers = workers.filter((w) => w.statusKehadiran === 'Hadir').length;
    const suggestedWorkers = presentWorkers > 0 ? presentWorkers : workers.length;

    setForm((prev) => ({
      ...prev,
      actualPct: avgActualFromSchedule !== null ? String(avgActualFromSchedule) : prev.actualPct,
      tenagaKerja: suggestedWorkers > 0 ? String(suggestedWorkers) : prev.tenagaKerja,
      pelapor: prev.pelapor || defaultReporter,
    }));

    const parts: string[] = [];
    if (avgActualFromSchedule !== null) parts.push(`progres aktual ${avgActualFromSchedule}%`);
    if (suggestedWorkers > 0) parts.push(`${suggestedWorkers} personel`);
    if (parts.length === 0) {
      onNotify('Belum ada data Schedule atau Manpower untuk diambil otomatis.', 'info');
    } else {
      onNotify(`Data terisi otomatis: ${parts.join(', ')}.`, 'info');
    }
  };

  const handleInsertTasksSummary = () => {
    const relevant = tasks
      .filter((t) => t.status === 'Selesai' || t.status === 'Sedang Berjalan')
      .slice(0, 6);
    if (relevant.length === 0) {
      onNotify('Belum ada tugas berstatus Berjalan atau Selesai untuk disisipkan.', 'info');
      return;
    }
    const lines = relevant.map((t) => `- ${t.judul} (${t.status})`);
    setForm((prev) => ({
      ...prev,
      ringkasan: prev.ringkasan.trim()
        ? `${prev.ringkasan.trim()}\n${lines.join('\n')}`
        : `Pekerjaan utama minggu ini:\n${lines.join('\n')}`,
    }));
    onNotify(`${relevant.length} tugas disisipkan ke ringkasan.`, 'info');
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.ringkasan.trim()) return;
    const mingguKe = Math.max(1, Math.round(Number(form.mingguKe) || nextWeekNumber));
    const plannedPct = Math.min(100, Math.max(0, Math.round((Number(form.plannedPct) || 0) * 10) / 10));
    const actualPct = Math.min(100, Math.max(0, Math.round((Number(form.actualPct) || 0) * 10) / 10));

    const payload = {
      mingguKe,
      periode: form.periode.trim(),
      plannedPct,
      actualPct,
      cuaca: form.cuaca.trim() || 'Cerah',
      tenagaKerja: Math.max(0, Math.round(Number(form.tenagaKerja) || 0)),
      ringkasan: form.ringkasan.trim(),
      pelapor: form.pelapor.trim() || '-',
    };

    if (editing) {
      onUpdateReport(editing.id, payload);
      onNotify(`Laporan Minggu ke-${payload.mingguKe} diperbarui.`);
    } else {
      onAddReport({ id: `PRG-${Date.now()}`, ...payload });
      onNotify(`Laporan progres Minggu ke-${payload.mingguKe} tersimpan.`);
    }
    setModalOpen(false);
  };

  const handleCopySummary = async (rep: ProgressReport, deltaActual: number) => {
    const text = buildShareText(rep, deltaActual, project?.nama);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(rep.id);
      window.setTimeout(() => setCopiedId(null), 2000);
      onNotify(`Ringkasan Minggu ke-${rep.mingguKe} disalin (siap kirim ke WhatsApp / email).`);
    } catch {
      onNotify('Tidak dapat menyalin otomatis. Silakan buka Pratinjau untuk menyalin teks.', 'warning');
    }
  };

  const handlePrintFormalReport = (rep: ProgressReport, deltaActual: number) => {
    const dev = Math.round((rep.actualPct - rep.plannedPct) * 10) / 10;
    const status = enrichedMap.get(rep.id)?.status ?? getDeviationStatus(dev);
    const printedAt = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const photosHtml =
      rep.dokumentasi && rep.dokumentasi.length > 0
        ? `
        <div class="page-break">
          <h2 class="photo-section-title">Lampiran Dokumentasi Foto — Minggu ke-${rep.mingguKe} (${rep.dokumentasi.length} foto)</h2>
          <div class="photo-grid">
            ${rep.dokumentasi
              .map(
                (photo) => `
                <div class="photo-card">
                  <div class="photo-frame">
                    <img src="${escapeHtml(photo.dataUrl)}" alt="${escapeHtml(photo.judul)}" />
                  </div>
                  <div class="photo-meta">
                    <div class="photo-kicker mono">W${rep.mingguKe} · ${escapeHtml(photo.tahap)}${photo.lokasi ? ` · ${escapeHtml(photo.lokasi)}` : ''}</div>
                    <p class="photo-title">${escapeHtml(photo.judul)}</p>
                    ${photo.keterangan ? `<p class="photo-desc">${escapeHtml(photo.keterangan)}</p>` : ''}
                  </div>
                </div>`,
              )
              .join('')}
          </div>
        </div>`
        : '';

    const bodyHtml = `
      <div class="doc-header">
        <div class="doc-brand">CV Kurnia Agung Sentosa</div>
        <h1 class="doc-title doc-title-plain">Laporan Progres Mingguan — Minggu ke-${rep.mingguKe}</h1>
        <p class="doc-subtitle">${escapeHtml(project?.nama || 'CV Kurnia Agung Sentosa')}${project?.lokasi ? ` · ${escapeHtml(project.lokasi)}` : ''}</p>
        <div class="meta-grid">
          <div>
            <div class="meta-row">
              <span class="meta-label">PERIODE</span><span>:</span>
              <span class="meta-val">${escapeHtml(rep.periode || '-')}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">CUACA</span><span>:</span>
              <span class="meta-val">${escapeHtml(rep.cuaca || '-')}</span>
            </div>
          </div>
          <div>
            <div class="meta-row">
              <span class="meta-label">PELAPOR</span><span>:</span>
              <span class="meta-val">${escapeHtml(rep.pelapor || '-')}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">STATUS</span><span>:</span>
              <span class="meta-val">${escapeHtml(status.label)}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-box">
          <div class="kpi-label">Target Rencana</div>
          <div class="kpi-value mono">${escapeHtml(formatPercentID(rep.plannedPct, 1))}</div>
          <div class="kpi-sub">Kumulatif s/d M-${rep.mingguKe}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Realisasi Aktual</div>
          <div class="kpi-value mono">${escapeHtml(formatPercentID(rep.actualPct, 1))}</div>
          <div class="kpi-sub">Kenaikan: ${deltaActual >= 0 ? '+' : ''}${escapeHtml(formatPercentID(deltaActual, 1))}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Deviasi</div>
          <div class="kpi-value mono ${dev >= -0.05 ? 'dev-pos' : 'dev-neg'}">${dev > 0 ? '+' : ''}${escapeHtml(formatPercentID(dev, 1))}</div>
          <div class="kpi-sub">${escapeHtml(status.label)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Tenaga Kerja</div>
          <div class="kpi-value mono">${escapeHtml(rep.tenagaKerja)}</div>
          <div class="kpi-sub">Personel lapangan</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Cuaca Lapangan</div>
          <div class="kpi-value" style="font-size:12px;">${escapeHtml(rep.cuaca || '-')}</div>
          <div class="kpi-sub">Kondisi mingguan</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Kode Proyek</div>
          <div class="kpi-value mono" style="font-size:12px;">${escapeHtml(project?.kode || '-')}</div>
          <div class="kpi-sub">Referensi kontrak</div>
        </div>
      </div>

      <div class="report-box">
        <h2 class="report-box-title">Ringkasan Pekerjaan Mingguan</h2>
        <p class="report-box-body">${escapeHtml(rep.ringkasan || '-')}</p>
      </div>

      <div class="signatures">
        <div>
          <div class="sig-role">Dibuat Oleh :</div>
          <div class="sig-space"></div>
          <div class="sig-name">${escapeHtml(rep.opnameMeta?.dibuatOleh || rep.pelapor || '..............................')}</div>
        </div>
        <div>
          <div class="sig-role">Disetujui Oleh :</div>
          <div class="sig-space"></div>
          <div class="sig-name">${escapeHtml(rep.opnameMeta?.disetujuiOleh || '..............................')}</div>
        </div>
      </div>

      ${photosHtml}

      <div class="print-footer">
        <span>CV Kurnia Agung Sentosa — Laporan Progres Mingguan M-${rep.mingguKe}</span>
        <span>Dicetak pada ${escapeHtml(printedAt)}</span>
      </div>
    `;

    setPrintPreview({
      title: `Laporan Resmi Minggu ke-${rep.mingguKe} — ${project?.nama || 'CV Kurnia Agung Sentosa'}`,
      subtitle: `A4 Potret · ${rep.periode || 'Periode tidak ditentukan'} · Status: ${status.label}`,
      orientation: 'portrait',
      marginMm: 12,
      bodyHtml,
      onDownloadPdf: () =>
        downloadFormalProgressPdf({
          project,
          report: rep,
          deltaActual,
          deviation: dev,
          statusLabel: status.label,
        }),
    });
  };

  const handleExportCsv = () => {
    exportToCsv(
      'Laporan-Mingguan-CV-Kurnia-Agung-Sentosa.csv',
      ['Minggu', 'Periode', 'Rencana (%)', 'Aktual (%)', 'Kenaikan Mingguan (%)', 'Deviasi (%)', 'Status', 'Tenaga Kerja', 'Cuaca', 'Pelapor', 'Ringkasan'],
      enrichedAsc.map((r) => [
        `Minggu ke-${r.rep.mingguKe}`,
        r.rep.periode,
        r.rep.plannedPct,
        r.rep.actualPct,
        r.deltaActual,
        r.deviation,
        r.status.label,
        r.rep.tenagaKerja,
        r.rep.cuaca,
        r.rep.pelapor,
        r.rep.ringkasan.replace(/\n/g, ' | '),
      ]),
    );
    onNotify('Berkas CSV laporan mingguan berhasil diunduh.');
  };

  // Live preview metrics inside Add/Edit modal
  const formWeekNum = Math.max(1, Math.round(Number(form.mingguKe) || 1));
  const formPlanned = Math.min(100, Math.max(0, Number(form.plannedPct) || 0));
  const formActual = Math.min(100, Math.max(0, Number(form.actualPct) || 0));
  const formDev = Math.round((formActual - formPlanned) * 10) / 10;
  const formStatus = getDeviationStatus(formDev);
  const prevReportForForm = useMemo(() => {
    const older = enrichedAsc.filter(
      (r) => r.rep.mingguKe < formWeekNum && (!editing || r.rep.id !== editing.id),
    );
    return older.length > 0 ? older[older.length - 1].rep : null;
  }, [enrichedAsc, formWeekNum, editing]);
  const formDelta = prevReportForForm
    ? Math.round((formActual - prevReportForForm.actualPct) * 10) / 10
    : Math.round(formActual * 10) / 10;

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Laporan Progress Mingguan</h1>
          <p className="text-sm text-slate-400 mt-1">
            Catat bobot fisik mingguan, pantau kenaikan &amp; deviasi terhadap rencana, salin ringkasan untuk tim, dan cetak laporan resmi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={reports.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh CSV
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Catat Laporan
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 print:hidden">
        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Laporan Terbaru</div>
          <div className="font-display text-xl font-bold text-white mt-1.5 tabular-nums">
            {summary.latest ? `Minggu ke-${summary.latest.rep.mingguKe}` : 'Belum ada'}
          </div>
          <div className="text-[11.5px] text-slate-400 mt-1 truncate">
            {summary.latest
              ? summary.latest.rep.periode || `${summary.totalWeeks} laporan tercatat`
              : 'Mulai catat laporan pertama'}
          </div>
        </div>

        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Progres Kumulatif Aktual</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums mt-1">
            {summary.latest ? formatPercentID(summary.latest.rep.actualPct, 1) : '0,0%'}
          </div>
          <div className="text-[11.5px] text-slate-400 mt-1 tabular-nums">
            {summary.latest
              ? `Rencana ${formatPercentID(summary.latest.rep.plannedPct, 1)} · Δ ${summary.latest.deltaActual >= 0 ? '+' : ''}${formatPercentID(summary.latest.deltaActual, 1)}`
              : 'Menunggu data mingguan'}
          </div>
        </div>

        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Deviasi Terakhir</div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums mt-1 ${
              summary.latest ? summary.latest.status.colorClass : 'text-slate-400'
            }`}
          >
            {summary.latest
              ? `${summary.latest.deviation > 0 ? '+' : ''}${formatPercentID(summary.latest.deviation, 1)}`
              : '0,0%'}
          </div>
          <div className="text-[11.5px] text-slate-400 mt-1">
            {summary.latest ? summary.latest.status.label : 'Belum ada pembanding'}
          </div>
        </div>

        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Rata-rata Personel</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {summary.avgWorkers}
          </div>
          <div className="text-[11.5px] text-slate-400 mt-1 tabular-nums">
            {summary.totalWeeks > 0
              ? `Rata-rata naik +${formatPercentID(summary.avgWeeklyGain, 1)} / minggu`
              : 'Personel lapangan per minggu'}
          </div>
        </div>
      </div>

      {/* Analytics Row */}
      {reports.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch print:hidden">
          <div className="kas-card rounded-xl p-5 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display font-semibold text-[14.5px] text-white">
                  Tren Kumulatif Rencana vs Aktual
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Perbandingan capaian kumulatif per minggu
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-300 shrink-0">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#3B82F6] inline-block" /> Rencana
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#F59E0B] inline-block" /> Aktual
                </span>
              </div>
            </div>
            <div className="w-full h-[210px] mt-auto">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="kasRepActual" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="kasRepPlanned" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#162942" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} />
                  <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatPercentID(Number(value) || 0, 1),
                      name === 'planned' ? 'Rencana' : 'Aktual',
                    ]}
                    contentStyle={{ backgroundColor: '#0A1626', borderColor: '#243E61', borderRadius: '8px', fontSize: '12px' }}
                  />
                  <Area type="monotone" dataKey="planned" stroke="#3B82F6" fill="url(#kasRepPlanned)" strokeWidth={2} />
                  <Area type="monotone" dataKey="actual" stroke="#F59E0B" fill="url(#kasRepActual)" strokeWidth={2.2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="kas-card rounded-xl p-5 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display font-semibold text-[14.5px] text-white">
                  Kenaikan Progres per Minggu
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Persentase pertambahan fisik setiap minggu
                </p>
              </div>
              <span className="text-[11px] font-mono text-emerald-400 tabular-nums">
                {summary.aheadCount} cepat · {summary.behindCount} terlambat
              </span>
            </div>
            <div className="w-full h-[210px] mt-auto">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="#162942" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} />
                  <YAxis tickFormatter={(v) => `+${v}%`} stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      name === 'kenaikan'
                        ? `+${formatPercentID(Number(value) || 0, 1)}`
                        : `${value} personel`,
                      name === 'kenaikan' ? 'Kenaikan' : 'Personel',
                    ]}
                    contentStyle={{ backgroundColor: '#0A1626', borderColor: '#243E61', borderRadius: '8px', fontSize: '12px' }}
                  />
                  <Bar dataKey="kenaikan" fill="#10B981" radius={[5, 5, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Top View Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A] self-start">
          <button
            type="button"
            onClick={() => setViewMode('opname')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              viewMode === 'opname' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Opname (Format Excel)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              viewMode === 'cards' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            <LayoutList className="w-3.5 h-3.5" />
            Kartu Laporan
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              viewMode === 'table' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            Tabel Rekap
          </button>
          <button
            type="button"
            onClick={() => {
              setDocsInitialWeekId('ALL');
              setViewMode('docs');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              viewMode === 'docs' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Dokumentasi{totalDocsCount > 0 ? ` (${totalDocsCount})` : ''}
          </button>
        </div>

        {viewMode === 'opname' && (
          <p className="text-[11.5px] text-slate-400">
            Format <strong className="text-slate-200">Laporan Kemajuan Pekerjaan</strong> otomatis menghitung bobot (%) dari RAB dan meneruskan volume antar minggu.
          </p>
        )}
      </div>

      {/* Controls Bar (only for Kartu & Tabel views) */}
      {(viewMode === 'cards' || viewMode === 'table') && reports.length > 0 && (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari minggu, periode, pelapor..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[12.5px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
              {(
                [
                  { id: 'ALL', label: 'Semua' },
                  { id: 'ahead', label: 'Lebih Cepat' },
                  { id: 'ontrack', label: 'Tepat Waktu' },
                  { id: 'behind', label: 'Terlambat' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                    statusFilter === opt.id
                      ? 'bg-[#E8831A] text-[#110C04] font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              className="h-9 px-3 rounded-lg border border-[#1E3552] bg-[#0A1829] text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
            >
              Urut: {sortOrder === 'desc' ? 'Terbaru' : 'Terlama'}
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {viewMode === 'opname' ? (
        <div className={previewTarget ? 'print:hidden' : undefined}>
          <WeeklyOpnameSheet
            rabItems={rabItems}
            reports={reports}
            project={project}
            defaultReporter={defaultReporter}
            onAddReport={onAddReport}
            onUpdateReport={onUpdateReport}
            onDeleteReport={onDeleteReport}
            onNavigateRab={onNavigateRab}
            onOpenDocs={(weekId) => {
              setDocsInitialWeekId(weekId);
              setViewMode('docs');
            }}
            onNotify={onNotify}
          />
        </div>
      ) : viewMode === 'docs' ? (
        <div className={previewTarget ? 'print:hidden' : undefined}>
          <ProgressDocumentationView
            key={docsInitialWeekId}
            reports={reports}
            rabItems={rabItems}
            project={project}
            defaultReporter={defaultReporter}
            initialWeekId={docsInitialWeekId}
            onAddReport={onAddReport}
            onUpdateReport={onUpdateReport}
            onNotify={onNotify}
          />
        </div>
      ) : reports.length === 0 ? (
        <div className="kas-card rounded-xl p-10 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3.5">
            <FileText className="w-6 h-6 text-amber-400" />
          </div>
          <h2 className="font-display font-semibold text-lg text-white">Belum Ada Laporan Mingguan</h2>
          <p className="text-sm text-slate-400 mt-1.5 max-w-md">
            Catat progres minggu pertama untuk mulai memantau tren Rencana vs Aktual, menghitung kenaikan mingguan otomatis, serta membagikan ringkasan ke tim lapangan.
          </p>
          {!readOnly && (
            <button
              type="button"
              onClick={openAdd}
              className="mt-5 inline-flex items-center gap-1.5 h-10 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Catat Laporan Minggu Pertama
            </button>
          )}
        </div>
      ) : viewMode === 'cards' ? (
        <div className="space-y-3 print:hidden">
          {filteredRows.map(({ rep, deltaActual, deviation, status }) => (
            <div key={rep.id} className="kas-card rounded-xl p-5 space-y-3.5">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1.5 max-w-2xl min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                    <span className="font-mono font-semibold text-amber-400">
                      Minggu ke-{rep.mingguKe}
                    </span>
                    {rep.periode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-300">{rep.periode}</span>
                      </>
                    )}
                    {rep.cuaca && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{rep.cuaca}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Pelapor: {rep.pelapor}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-medium ${status.colorClass}`}>{status.label}</span>
                  </div>
                  <p className="text-[13.5px] text-slate-200 leading-relaxed whitespace-pre-line">
                    {rep.ringkasan}
                  </p>
                  {rep.dokumentasi && rep.dokumentasi.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      {rep.dokumentasi.slice(0, 4).map((photo) => (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={() => {
                            setDocsInitialWeekId(rep.id);
                            setViewMode('docs');
                          }}
                          className="w-16 h-12 rounded-md overflow-hidden border border-[#243E61] hover:border-amber-400 cursor-pointer bg-[#060E1A]"
                          title={photo.judul}
                        >
                          <img
                            src={photo.dataUrl}
                            alt={photo.judul}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                      {rep.dokumentasi.length > 4 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDocsInitialWeekId(rep.id);
                            setViewMode('docs');
                          }}
                          className="h-12 px-2.5 rounded-md border border-[#243E61] bg-[#081322] text-[11px] font-mono text-amber-300 hover:border-amber-400 cursor-pointer"
                        >
                          +{rep.dokumentasi.length - 4} foto
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 shrink-0 md:text-right">
                  <div>
                    <div className="text-[11px] text-slate-400">Rencana</div>
                    <div className="font-mono text-[15px] font-semibold text-sky-400 tabular-nums">
                      {formatPercentID(rep.plannedPct, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Aktual</div>
                    <div className="font-mono text-[15px] font-bold text-emerald-400 tabular-nums">
                      {formatPercentID(rep.actualPct, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Deviasi</div>
                    <div className={`font-mono text-[15px] font-semibold tabular-nums ${status.colorClass}`}>
                      {deviation > 0 ? '+' : ''}
                      {formatPercentID(deviation, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Personel</div>
                    <div className="font-mono text-[15px] font-semibold text-white tabular-nums">
                      {rep.tenagaKerja}
                    </div>
                  </div>
                </div>
              </div>

              {/* Dual mini progress bar */}
              <div className="space-y-1">
                <div className="relative h-2 w-full rounded-full bg-[#081322] overflow-hidden">
                  <div
                    className="absolute top-0 bottom-0 left-0 bg-sky-500/35"
                    style={{ width: `${Math.min(100, rep.plannedPct)}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-[#E8831A] to-[#F59E0B]"
                    style={{ width: `${Math.min(100, rep.actualPct)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
                  <span className="font-mono tabular-nums">
                    Kenaikan minggu ini:{' '}
                    <span className={deltaActual >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {deltaActual >= 0 ? '+' : ''}
                      {formatPercentID(deltaActual, 1)}
                    </span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopySummary(rep, deltaActual)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-slate-300 hover:text-white hover:bg-[#162C4A] transition-colors cursor-pointer"
                    >
                      {copiedId === rep.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Disalin
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Salin Ringkasan
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTarget({ report: rep, deltaActual })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-sky-400 hover:text-sky-300 hover:bg-[#162C4A] transition-colors cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Lihat / Cetak
                    </button>
                    {!readOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(rep)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                          aria-label={`Edit Minggu ${rep.mingguKe}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rep)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          aria-label={`Hapus Minggu ${rep.mingguKe}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}

          {filteredRows.length === 0 && (
            <div className="kas-card rounded-xl py-10 text-center text-xs text-slate-400">
              Tidak ada laporan mingguan yang cocok dengan filter pencarian.
            </div>
          )}
        </div>
      ) : (
        <div className="kas-card rounded-xl overflow-hidden print:hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px] text-[12.5px]">
              <thead>
                <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                  <th className="py-3 px-4 w-24">Minggu</th>
                  <th className="py-3 px-4">Periode &amp; Pelapor</th>
                  <th className="py-3 px-3 text-right">Rencana</th>
                  <th className="py-3 px-3 text-right">Aktual</th>
                  <th className="py-3 px-3 text-right">Kenaikan</th>
                  <th className="py-3 px-3 text-right">Deviasi</th>
                  <th className="py-3 px-3 text-right">Personel</th>
                  <th className="py-3 px-3">Cuaca</th>
                  <th className="py-3 px-4 text-right w-32">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152842]">
                {filteredRows.map(({ rep, deltaActual, deviation, status }) => (
                  <tr key={rep.id} className="hover:bg-[#102038] transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-amber-400 whitespace-nowrap">
                      M-{rep.mingguKe}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">{rep.periode || '-'}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-xs">
                        {rep.pelapor} · {rep.ringkasan.replace(/\n/g, ' ')}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-sky-400 tabular-nums">
                      {formatPercentID(rep.plannedPct, 1)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                      {formatPercentID(rep.actualPct, 1)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200">
                      {deltaActual >= 0 ? '+' : ''}
                      {formatPercentID(deltaActual, 1)}
                    </td>
                    <td className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${status.colorClass}`}>
                      {deviation > 0 ? '+' : ''}
                      {formatPercentID(deviation, 1)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-white tabular-nums">
                      {rep.tenagaKerja}
                    </td>
                    <td className="py-3 px-3 text-slate-300 whitespace-nowrap">{rep.cuaca}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleCopySummary(rep, deltaActual)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#162C4A] cursor-pointer"
                        title="Salin ringkasan"
                        aria-label={`Salin Minggu ${rep.mingguKe}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTarget({ report: rep, deltaActual })}
                        className="p-1.5 rounded-md text-slate-400 hover:text-sky-400 hover:bg-[#162C4A] cursor-pointer"
                        title="Lihat / Cetak"
                        aria-label={`Cetak Minggu ${rep.mingguKe}`}
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(rep)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                            aria-label={`Edit Minggu ${rep.mingguKe}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(rep)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            aria-label={`Hapus Minggu ${rep.mingguKe}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                      Tidak ada laporan mingguan yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Report Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Laporan Minggu ke-${editing.mingguKe}` : 'Catat Laporan Mingguan Baru'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Quick fill helpers */}
          {(milestones.length > 0 || workers.length > 0 || tasks.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#071324] border border-[#1B314E]">
              <span className="text-[11px] text-slate-400 mr-1">Isi cepat:</span>
              {(milestones.length > 0 || workers.length > 0) && (
                <button
                  type="button"
                  onClick={handleAutoFillFromWorkspace}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" /> Ambil dari Schedule &amp; Manpower
                </button>
              )}
              {tasks.length > 0 && (
                <button
                  type="button"
                  onClick={handleInsertTasksSummary}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  <Users className="w-3 h-3" /> Sisipkan Daftar Tugas
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Minggu ke-</label>
              <input
                type="number"
                min={1}
                required
                value={form.mingguKe}
                onChange={(e) => setForm({ ...form, mingguKe: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Periode Laporan</label>
              <input
                type="text"
                value={form.periode}
                onChange={(e) => setForm({ ...form, periode: e.target.value })}
                placeholder="Mis. 15 Des – 21 Des 2026"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          {/* Progress Sliders + Live Deviation Preview */}
          <div className="rounded-xl border border-[#1B314E] bg-[#071324] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label className="text-slate-300">Target Rencana (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={form.plannedPct}
                    onChange={(e) => setForm({ ...form, plannedPct: e.target.value })}
                    className="w-16 h-7 px-2 rounded bg-[#081322] border border-[#1E3552] text-right font-mono text-xs text-sky-400"
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  value={formPlanned}
                  onChange={(e) => setForm({ ...form, plannedPct: e.target.value })}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label className="text-slate-300">Realisasi Aktual (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={form.actualPct}
                    onChange={(e) => setForm({ ...form, actualPct: e.target.value })}
                    className="w-16 h-7 px-2 rounded bg-[#081322] border border-[#1E3552] text-right font-mono text-xs text-emerald-400"
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  value={formActual}
                  onChange={(e) => setForm({ ...form, actualPct: e.target.value })}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#152842] text-xs">
              <span className="text-slate-400">
                Kenaikan:{' '}
                <span className="font-mono font-semibold text-white tabular-nums">
                  {formDelta >= 0 ? '+' : ''}
                  {formatPercentID(formDelta, 1)}
                </span>
                {prevReportForForm && (
                  <span className="text-slate-500"> (dari M-{prevReportForForm.mingguKe})</span>
                )}
              </span>
              <span className={`font-mono font-semibold tabular-nums ${formStatus.colorClass}`}>
                Deviasi: {formDev > 0 ? '+' : ''}
                {formatPercentID(formDev, 1)} ({formStatus.label})
              </span>
            </div>
          </div>

          {/* Weather picker */}
          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Kondisi Cuaca</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
              {WEATHER_OPTIONS.map(({ label, icon: Icon }) => {
                const active = form.cuaca.toLowerCase() === label.toLowerCase();
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setForm({ ...form, cuaca: label })}
                    className={`inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                        : 'bg-[#081322] border-[#1E3552] text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={form.cuaca}
              onChange={(e) => setForm({ ...form, cuaca: e.target.value })}
              placeholder="Atau ketik keterangan cuaca khusus (mis. Cerah pagi, hujan sore)"
              className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Jumlah Personel</label>
              <input
                type="number"
                min={0}
                value={form.tenagaKerja}
                onChange={(e) => setForm({ ...form, tenagaKerja: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Pelapor</label>
              <input
                type="text"
                value={form.pelapor}
                onChange={(e) => setForm({ ...form, pelapor: e.target.value })}
                placeholder="Nama site manager / pelapor"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Ringkasan Pekerjaan Mingguan</label>
            <textarea
              required
              rows={4}
              value={form.ringkasan}
              onChange={(e) => setForm({ ...form, ringkasan: e.target.value })}
              placeholder="Tuliskan progres pekerjaan utama, kendala lapangan (bila ada), serta rencana minggu berikutnya..."
              className="w-full p-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
            >
              Simpan Laporan
            </button>
          </div>
        </form>
      </Modal>

      {/* Formal Report Preview & Print Modal */}
      <Modal
        open={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        title={previewTarget ? `Laporan Resmi — Minggu ke-${previewTarget.report.mingguKe}` : ''}
        maxWidth="max-w-2xl"
      >
        {previewTarget && (() => {
          const rep = previewTarget.report;
          const dev = Math.round((rep.actualPct - rep.plannedPct) * 10) / 10;
          const status = enrichedMap.get(rep.id)?.status ?? getDeviationStatus(dev);
          return (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#071324] border border-[#1B314E] p-5 space-y-4 print:bg-white print:text-slate-900 print:border-slate-300">
                <div className="border-b border-[#1B2F4A] pb-3.5 print:border-slate-300">
                  <div className="text-[11px] font-semibold text-amber-400 print:text-slate-600">
                    CV Kurnia Agung Sentosa
                  </div>
                  <h3 className="font-display text-lg font-bold text-white print:text-slate-900 mt-0.5">
                    Laporan Progres Mingguan — Minggu ke-{rep.mingguKe}
                  </h3>
                  <div className="text-xs text-slate-400 print:text-slate-600 mt-1">
                    {project ? `${project.nama} · ` : ''}
                    {rep.periode || 'Periode tidak ditentukan'}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-400 print:text-slate-500">Target Rencana</div>
                    <div className="font-mono text-base font-bold text-sky-400 print:text-slate-900 tabular-nums mt-0.5">
                      {formatPercentID(rep.plannedPct, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 print:text-slate-500">Realisasi Aktual</div>
                    <div className="font-mono text-base font-bold text-emerald-400 print:text-slate-900 tabular-nums mt-0.5">
                      {formatPercentID(rep.actualPct, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 print:text-slate-500">Deviasi</div>
                    <div className={`font-mono text-base font-bold tabular-nums mt-0.5 ${status.colorClass} print:text-slate-900`}>
                      {dev > 0 ? '+' : ''}
                      {formatPercentID(dev, 1)} ({status.label})
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 print:text-slate-500">Kenaikan Minggu Ini</div>
                    <div className="font-mono text-sm font-semibold text-white print:text-slate-900 tabular-nums mt-0.5">
                      {previewTarget.deltaActual >= 0 ? '+' : ''}
                      {formatPercentID(previewTarget.deltaActual, 1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 print:text-slate-500">Tenaga Kerja</div>
                    <div className="font-mono text-sm font-semibold text-white print:text-slate-900 tabular-nums mt-0.5">
                      {rep.tenagaKerja} personel
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 print:text-slate-500">Cuaca &amp; Pelapor</div>
                    <div className="text-sm font-medium text-white print:text-slate-900 mt-0.5">
                      {rep.cuaca || '-'} · {rep.pelapor}
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#1B2F4A] pt-3.5 print:border-slate-300">
                  <div className="text-xs font-semibold text-slate-300 print:text-slate-700 mb-1.5">
                    Ringkasan Pekerjaan Mingguan
                  </div>
                  <p className="text-[13.5px] text-slate-200 print:text-slate-800 leading-relaxed whitespace-pre-line">
                    {rep.ringkasan}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => handleCopySummary(rep, previewTarget.deltaActual)}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin untuk WhatsApp / Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void downloadFormalProgressPdf({
                      project,
                      report: rep,
                      deltaActual: previewTarget.deltaActual,
                      deviation: dev,
                      statusLabel: status.label,
                    })
                      .then((fileName) => onNotify(`Berkas PDF berhasil diunduh (${fileName}).`))
                      .catch(() => onNotify('Gagal membuat PDF laporan.', 'warning'));
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-amber-500/50 bg-amber-500/10 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh PDF
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintFormalReport(rep, previewTarget.deltaActual)}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Cetak / Simpan PDF
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget ? `Laporan Minggu ke-${deleteTarget.mingguKe}` : ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteReport(deleteTarget.id);
            onNotify(`Laporan Minggu ke-${deleteTarget.mingguKe} dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />

      <PrintPreviewModal
        payload={printPreview}
        onClose={() => setPrintPreview(null)}
        onNotify={onNotify}
      />
    </div>
  );
}
