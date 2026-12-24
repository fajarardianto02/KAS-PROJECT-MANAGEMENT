import { FormEvent, PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  GanttChartSquare,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ProgressReport,
  RabItem,
  ScheduleMilestone,
  WorkCategory,
  Worker,
} from '../../types';
import { exportToCsv, formatPercentID, formatRupiah } from '../../utils/format';
import { CategorySelect } from '../CategorySelect';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const QUARTERS = [
  { label: 'Triwulan 1', span: 3 },
  { label: 'Triwulan 2', span: 3 },
  { label: 'Triwulan 3', span: 3 },
  { label: 'Triwulan 4', span: 3 },
];

type ViewMode = 'gantt' | 'list' | 'board';
type StatusFilter = 'ALL' | ScheduleMilestone['status'];
type CurveSource = 'schedule' | 'reports';

interface DragState {
  id: string;
  mode: 'move' | 'resize';
  startX: number;
  originStart: number;
  originDuration: number;
  gridWidth: number;
  previewStart: number;
  previewDuration: number;
  moved: boolean;
}

export interface ScheduleViewProps {
  milestones: ScheduleMilestone[];
  progressReports?: ProgressReport[];
  rabItems?: RabItem[];
  workers?: Worker[];
  categories: WorkCategory[];
  readOnly?: boolean;
  onAddCategory: (name: string) => WorkCategory | null;
  onAddMilestone: (ms: ScheduleMilestone) => void;
  onUpdateMilestone: (id: string, patch: Partial<ScheduleMilestone>) => void;
  onDeleteMilestone: (id: string) => void;
  onOpenProgress?: () => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

function getMonthRangeLabel(startMonth: number, durationMonths: number): string {
  const safeStart = Math.min(12, Math.max(1, startMonth));
  const safeEnd = Math.min(12, safeStart + Math.max(1, durationMonths) - 1);
  if (safeStart === safeEnd) return MONTHS[safeStart - 1];
  return `${MONTHS[safeStart - 1]} – ${MONTHS[safeEnd - 1]}`;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

function statusColorClass(status: ScheduleMilestone['status']): string {
  if (status === 'Selesai') return 'text-emerald-400';
  if (status === 'Berjalan') return 'text-amber-400';
  return 'text-slate-400';
}

function statusBarTrackClass(status: ScheduleMilestone['status']): string {
  if (status === 'Selesai') return 'bg-emerald-500/25 border-emerald-500/50';
  if (status === 'Berjalan') return 'bg-amber-500/20 border-amber-500/50';
  return 'bg-[#173052] border-[#294D7A]';
}

function statusBarFillClass(status: ScheduleMilestone['status']): string {
  if (status === 'Selesai') return 'bg-emerald-500';
  if (status === 'Berjalan') return 'bg-gradient-to-r from-[#E8831A] to-[#F59E0B]';
  return 'bg-sky-500/60';
}

function buildScheduleSCurve(milestones: ScheduleMilestone[]) {
  if (milestones.length === 0) return [];
  const totalWeight = milestones.reduce((s, m) => s + Math.max(1, m.durationMonths), 0);

  return MONTHS.map((label, idx) => {
    const month = idx + 1;
    let plannedWeighted = 0;
    let actualWeighted = 0;

    for (const ms of milestones) {
      const weight = Math.max(1, ms.durationMonths);
      const endMonth = Math.min(12, ms.startMonth + ms.durationMonths - 1);
      const span = Math.max(1, endMonth - ms.startMonth + 1);

      let elapsedRatio = 0;
      if (month >= endMonth) {
        elapsedRatio = 1;
      } else if (month >= ms.startMonth) {
        elapsedRatio = (month - ms.startMonth + 1) / span;
      }

      // Apply smooth cosine S-curve easing inside each milestone window
      const easedRatio = 0.5 - 0.5 * Math.cos(Math.PI * elapsedRatio);
      const plannedTarget = ms.plannedPct > 0 ? ms.plannedPct : 100;
      const actualValue = ms.status === 'Selesai' ? 100 : ms.actualPct;

      plannedWeighted += easedRatio * plannedTarget * weight;
      actualWeighted += easedRatio * actualValue * weight;
    }

    return {
      bulan: label,
      planned: Math.round((plannedWeighted / totalWeight) * 10) / 10,
      actual: Math.round((actualWeighted / totalWeight) * 10) / 10,
    };
  });
}

export function ScheduleView({
  milestones,
  progressReports = [],
  rabItems = [],
  workers = [],
  categories,
  readOnly = false,
  onAddCategory,
  onAddMilestone,
  onUpdateMilestone,
  onDeleteMilestone,
  onOpenProgress,
  onNotify,
}: ScheduleViewProps) {
  const currentMonth = new Date().getMonth() + 1;

  const [viewMode, setViewMode] = useState<ViewMode>('gantt');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | WorkCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [curveSource, setCurveSource] = useState<CurveSource>(
    progressReports.length > 0 && milestones.length === 0 ? 'reports' : 'schedule',
  );

  // Quick-add row directly below Gantt
  const [quickTitle, setQuickTitle] = useState('');
  const [quickMonth, setQuickMonth] = useState<number>(currentMonth);

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduleMilestone | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduleMilestone | null>(null);
  const [rabImportOpen, setRabImportOpen] = useState(false);
  const [selectedRabCats, setSelectedRabCats] = useState<string[]>([]);

  const [form, setForm] = useState({
    kode: '',
    nama: '',
    kategori: categories[0] ?? 'Struktur',
    startMonth: String(currentMonth),
    durationMonths: '2',
    plannedPct: '100',
    actualPct: '0',
    pic: '',
    status: 'Menunggu' as ScheduleMilestone['status'],
  });

  // Drag-and-drop state for Gantt bars
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const gridTrackRef = useRef<HTMLDivElement | null>(null);

  const milestonesRef = useRef(milestones);
  milestonesRef.current = milestones;

  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dx = e.clientX - cur.startX;
      const colWidth = Math.max(24, cur.gridWidth / 12);
      const deltaMonths = Math.round(dx / colWidth);
      const moved = cur.moved || Math.abs(dx) > 5;

      if (cur.mode === 'move') {
        const maxStart = 12 - cur.originDuration + 1;
        const nextStart = Math.min(maxStart, Math.max(1, cur.originStart + deltaMonths));
        const next: DragState = { ...cur, previewStart: nextStart, moved };
        dragRef.current = next;
        setDrag(next);
      } else {
        const maxDur = 12 - cur.originStart + 1;
        const nextDur = Math.min(maxDur, Math.max(1, cur.originDuration + deltaMonths));
        const next: DragState = { ...cur, previewDuration: nextDur, moved };
        dragRef.current = next;
        setDrag(next);
      }
    };

    const handleUp = () => {
      const cur = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!cur) return;

      const target = milestonesRef.current.find((m) => m.id === cur.id);
      if (!target) return;

      if (!cur.moved) {
        // Treat simple click as "Edit Milestone"
        openEdit(target);
        return;
      }

      if (cur.previewStart !== cur.originStart || cur.previewDuration !== cur.originDuration) {
        onUpdateMilestone(cur.id, {
          startMonth: cur.previewStart,
          durationMonths: cur.previewDuration,
        });
        onNotify(
          `Jadwal "${target.kode}" diperbarui ke ${getMonthRangeLabel(cur.previewStart, cur.previewDuration)} (${cur.previewDuration} bln).`,
        );
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [Boolean(drag), onUpdateMilestone, onNotify]);

  const startBarDrag = (
    e: ReactPointerEvent<HTMLElement>,
    ms: ScheduleMilestone,
    mode: 'move' | 'resize',
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const width = gridTrackRef.current?.getBoundingClientRect().width ?? 600;
    const state: DragState = {
      id: ms.id,
      mode,
      startX: e.clientX,
      originStart: ms.startMonth,
      originDuration: Math.min(12 - ms.startMonth + 1, Math.max(1, ms.durationMonths)),
      gridWidth: width,
      previewStart: ms.startMonth,
      previewDuration: Math.min(12 - ms.startMonth + 1, Math.max(1, ms.durationMonths)),
      moved: false,
    };
    dragRef.current = state;
    setDrag(state);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...milestones]
      .filter((m) => {
        if (categoryFilter !== 'ALL' && m.kategori !== categoryFilter) return false;
        if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
        if (!q) return true;
        return (
          m.kode.toLowerCase().includes(q) ||
          m.nama.toLowerCase().includes(q) ||
          m.pic.toLowerCase().includes(q) ||
          m.kategori.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.startMonth - b.startMonth || a.kode.localeCompare(b.kode));
  }, [milestones, search, categoryFilter, statusFilter]);

  const summary = useMemo(() => {
    const total = milestones.length;
    const selesai = milestones.filter((m) => m.status === 'Selesai').length;
    const berjalan = milestones.filter((m) => m.status === 'Berjalan').length;
    const menunggu = milestones.filter((m) => m.status === 'Menunggu').length;

    const avgActual =
      total > 0
        ? milestones.reduce((s, m) => s + (m.status === 'Selesai' ? 100 : m.actualPct), 0) / total
        : 0;
    const avgPlanned =
      total > 0
        ? milestones.reduce((s, m) => s + (m.plannedPct > 0 ? m.plannedPct : 100), 0) / total
        : 0;

    let minMonth = 12;
    let maxMonth = 1;
    for (const m of milestones) {
      minMonth = Math.min(minMonth, m.startMonth);
      maxMonth = Math.max(maxMonth, Math.min(12, m.startMonth + Math.max(1, m.durationMonths) - 1));
    }
    const hasRange = total > 0;
    const spanMonths = hasRange ? Math.max(1, maxMonth - minMonth + 1) : 0;

    // Deviation against current month planned curve
    const curve = buildScheduleSCurve(milestones);
    const curPoint = curve[currentMonth - 1];
    const deviation = curPoint ? Math.round((curPoint.actual - curPoint.planned) * 10) / 10 : 0;

    return {
      total,
      selesai,
      berjalan,
      menunggu,
      avgActual: Math.round(avgActual * 10) / 10,
      avgPlanned: Math.round(avgPlanned * 10) / 10,
      deviation,
      rangeLabel: hasRange ? `${MONTHS[minMonth - 1]} – ${MONTHS[maxMonth - 1]}` : 'Belum diatur',
      spanMonths,
      curve,
    };
  }, [milestones, currentMonth]);

  // Group RAB items by category for one-click schedule generator
  const rabCategoryGroups = useMemo(() => {
    const map = new Map<string, { kategori: WorkCategory; totalValue: number; count: number }>();
    for (const item of rabItems) {
      const key = item.kategori || 'Pekerjaan Lain';
      const cur = map.get(key) ?? { kategori: key, totalValue: 0, count: 0 };
      cur.totalValue += item.volume * item.hargaSatuan;
      cur.count += 1;
      map.set(key, cur);
    }
    const list = Array.from(map.values()).sort((a, b) => b.totalValue - a.totalValue);
    const grand = list.reduce((s, g) => s + g.totalValue, 0);
    return list.map((g) => ({
      ...g,
      weightPct: grand > 0 ? Math.round((g.totalValue / grand) * 100) : Math.round(100 / Math.max(1, list.length)),
    }));
  }, [rabItems]);

  const sCurveData = useMemo(() => {
    if (curveSource === 'reports') {
      return [...progressReports]
        .sort((a, b) => a.mingguKe - b.mingguKe)
        .map((r) => ({ bulan: `M${r.mingguKe}`, planned: r.plannedPct, actual: r.actualPct }));
    }
    return summary.curve;
  }, [curveSource, progressReports, summary.curve]);

  const openAdd = (presetStartMonth?: number) => {
    setEditing(null);
    setForm({
      kode: `M-${String(milestones.length + 1).padStart(2, '0')}`,
      nama: '',
      kategori: categoryFilter !== 'ALL' ? categoryFilter : categories[0] ?? 'Struktur',
      startMonth: String(presetStartMonth ?? currentMonth),
      durationMonths: '2',
      plannedPct: '100',
      actualPct: '0',
      pic: '',
      status: 'Menunggu',
    });
    setModalOpen(true);
  };

  const openEdit = (ms: ScheduleMilestone) => {
    setEditing(ms);
    setForm({
      kode: ms.kode,
      nama: ms.nama,
      kategori: ms.kategori,
      startMonth: String(ms.startMonth),
      durationMonths: String(Math.max(1, ms.durationMonths)),
      plannedPct: String(ms.plannedPct > 0 ? ms.plannedPct : 100),
      actualPct: String(ms.actualPct),
      pic: ms.pic === '-' ? '' : ms.pic,
      status: ms.status,
    });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.nama.trim()) return;
    const startMonth = Math.min(12, Math.max(1, Number(form.startMonth) || 1));
    const maxDur = 12 - startMonth + 1;
    const durationMonths = Math.min(maxDur, Math.max(1, Number(form.durationMonths) || 1));
    const plannedPct = clampPct(Number(form.plannedPct));
    const rawActual = clampPct(Number(form.actualPct));
    const status = form.status;
    const actualPct = status === 'Selesai' ? 100 : status === 'Menunggu' && rawActual === 100 ? 0 : rawActual;

    const payload = {
      kode: form.kode.trim() || `M-${String(milestones.length + 1).padStart(2, '0')}`,
      nama: form.nama.trim(),
      kategori: form.kategori,
      startMonth,
      durationMonths,
      plannedPct: plannedPct > 0 ? plannedPct : 100,
      actualPct,
      pic: form.pic.trim() || '-',
      status,
    };

    if (editing) {
      onUpdateMilestone(editing.id, payload);
      onNotify(`Milestone "${payload.kode}" diperbarui.`);
    } else {
      onAddMilestone({ id: `MS-${Date.now()}`, ...payload });
      onNotify(`Milestone "${payload.kode}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  const handleQuickAdd = (e: FormEvent) => {
    e.preventDefault();
    const nama = quickTitle.trim();
    if (!nama) return;
    const nextIdx = milestones.length + 1;
    const startMonth = Math.min(12, Math.max(1, quickMonth));
    const durationMonths = Math.min(2, 12 - startMonth + 1);
    onAddMilestone({
      id: `MS-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kode: `M-${String(nextIdx).padStart(2, '0')}`,
      nama,
      kategori: categoryFilter !== 'ALL' ? categoryFilter : categories[0] ?? 'Struktur',
      startMonth,
      durationMonths,
      plannedPct: 100,
      actualPct: 0,
      pic: '-',
      status: 'Menunggu',
    });
    setQuickTitle('');
    onNotify(`Milestone "${nama}" ditambahkan (${getMonthRangeLabel(startMonth, durationMonths)}).`);
  };

  const handleQuickStatus = (ms: ScheduleMilestone, next: ScheduleMilestone['status']) => {
    const patch: Partial<ScheduleMilestone> = { status: next };
    if (next === 'Selesai') patch.actualPct = 100;
    else if (next === 'Menunggu' && ms.actualPct === 100) patch.actualPct = 0;
    else if (next === 'Berjalan' && ms.actualPct === 0) patch.actualPct = 10;
    onUpdateMilestone(ms.id, patch);
    onNotify(`Status "${ms.kode}" diubah ke ${next}.`);
  };

  const openRabImport = () => {
    if (rabCategoryGroups.length === 0) {
      onNotify('Belum ada item di modul RAB. Tambahkan atau impor RAB terlebih dahulu.', 'warning');
      return;
    }
    setSelectedRabCats(rabCategoryGroups.map((g) => g.kategori));
    setRabImportOpen(true);
  };

  const handleImportFromRab = () => {
    const picked = rabCategoryGroups.filter((g) => selectedRabCats.includes(g.kategori));
    if (picked.length === 0) return;

    const spanPerGroup = Math.max(1, Math.floor(12 / picked.length));
    let cursor = 1;

    picked.forEach((group, idx) => {
      const startMonth = Math.min(12, cursor);
      const isLast = idx === picked.length - 1;
      const durationMonths = isLast
        ? Math.max(1, 12 - startMonth + 1)
        : Math.max(1, Math.min(spanPerGroup + (idx === 0 ? 1 : 0), 12 - startMonth + 1));

      onAddMilestone({
        id: `MS-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        kode: `M-${String(milestones.length + idx + 1).padStart(2, '0')}`,
        nama: `Pekerjaan ${group.kategori} (${group.count} item RAB)`,
        kategori: group.kategori,
        startMonth,
        durationMonths,
        plannedPct: 100,
        actualPct: 0,
        pic: '-',
        status: 'Menunggu',
      });

      cursor = Math.min(12, startMonth + Math.max(1, spanPerGroup));
    });

    setRabImportOpen(false);
    onNotify(`${picked.length} milestone otomatis dibuat dari kategori RAB.`);
  };

  const handleExportCsv = () => {
    exportToCsv(
      'Schedule-CV-Kurnia-Agung-Sentosa.csv',
      ['Kode', 'Milestone', 'Kategori', 'PIC', 'Status', 'Bulan Mulai', 'Durasi (Bln)', 'Rentang', 'Target (%)', 'Aktual (%)'],
      filtered.map((m) => [
        m.kode,
        m.nama,
        m.kategori,
        m.pic,
        m.status,
        MONTHS[m.startMonth - 1],
        m.durationMonths,
        getMonthRangeLabel(m.startMonth, m.durationMonths),
        m.plannedPct > 0 ? m.plannedPct : 100,
        m.status === 'Selesai' ? 100 : m.actualPct,
      ]),
    );
    onNotify('Berkas CSV jadwal proyek berhasil diunduh.');
  };

  const previewStartNum = Math.min(12, Math.max(1, Number(form.startMonth) || 1));
  const previewMaxDur = 12 - previewStartNum + 1;
  const previewDurNum = Math.min(previewMaxDur, Math.max(1, Number(form.durationMonths) || 1));
  const activeDragItem = drag ? milestones.find((m) => m.id === drag.id) : null;

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Schedule &amp; Master Kurva S</h1>
          <p className="text-sm text-slate-400 mt-1">
            Geser bar jadwal langsung untuk mengubah bulan mulai, tarik tepi kanan untuk mengatur durasi, atau perbarui progres dengan cepat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenProgress && (
            <button
              type="button"
              onClick={onOpenProgress}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 hover:border-emerald-400/70 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Opname Mingguan
            </button>
          )}
          {!readOnly && rabItems.length > 0 && (
            <button
              type="button"
              onClick={openRabImport}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 hover:border-sky-400/70 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Tarik dari RAB
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh CSV
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => openAdd()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Tambah Milestone
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Total Milestone</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">{summary.total}</div>
          <div className="text-[11.5px] text-slate-400 mt-1">
            {summary.selesai} selesai · {summary.berjalan} berjalan · {summary.menunggu} menunggu
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Rata-rata Progres Aktual</div>
          <div className="font-mono text-2xl font-bold text-amber-400 tabular-nums mt-1">
            {formatPercentID(summary.avgActual, 1)}
          </div>
          <div className="text-[11.5px] text-slate-400 mt-1">
            Target rata-rata {formatPercentID(summary.avgPlanned, 0)}
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Deviasi s.d. {MONTHS[currentMonth - 1]}</div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums mt-1 ${
              summary.total === 0
                ? 'text-slate-400'
                : summary.deviation > 0
                  ? 'text-emerald-400'
                  : summary.deviation < -5
                    ? 'text-rose-400'
                    : summary.deviation < 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
            }`}
          >
            {summary.total === 0
              ? '0,0%'
              : `${summary.deviation > 0 ? '+' : ''}${formatPercentID(summary.deviation, 1)}`}
          </div>
          <div className="text-[11.5px] text-slate-400 mt-1">
            {summary.total === 0
              ? 'Menunggu data jadwal'
              : summary.deviation > 0
                ? 'Lebih cepat dari rencana'
                : summary.deviation < -5
                  ? 'Perlu percepatan lapangan'
                  : summary.deviation < 0
                    ? 'Sedikit tertinggal dari rencana'
                    : 'Sesuai rencana'}
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="text-[11.5px] text-slate-400">Rentang Jadwal</div>
          <div className="font-display text-xl font-bold text-white mt-1.5">{summary.rangeLabel}</div>
          <div className="text-[11.5px] text-slate-400 mt-1 tabular-nums">
            {summary.spanMonths > 0 ? `Durasi aktif ${summary.spanMonths} bulan` : 'Tambahkan milestone pertama'}
          </div>
        </div>
      </div>

      {/* Controls Bar: Search, Filter & View Switch */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode, pekerjaan, PIC..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[12.5px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter kategori"
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
          >
            <option value="ALL">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            aria-label="Filter status"
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
          >
            <option value="ALL">Semua Status</option>
            <option value="Menunggu">Menunggu</option>
            <option value="Berjalan">Berjalan</option>
            <option value="Selesai">Selesai</option>
          </select>
        </div>

        {/* View Mode Switch */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A] self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('gantt')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'gantt' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            <GanttChartSquare className="w-3.5 h-3.5" />
            Timeline
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'list' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Daftar Progres
          </button>
          <button
            type="button"
            onClick={() => setViewMode('board')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'board' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Papan Fase
          </button>
        </div>
      </div>

      {/* Empty State */}
      {milestones.length === 0 ? (
        <div className="kas-card rounded-xl p-10 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3.5">
            <Calendar className="w-6 h-6 text-amber-400" />
          </div>
          <h2 className="font-display font-semibold text-lg text-white">Jadwal Proyek Belum Diisi</h2>
          <p className="text-sm text-slate-400 mt-1.5 max-w-md">
            Tambahkan milestone pekerjaan pertama untuk mulai menyusun timeline 12 bulan, menggeser durasi secara visual, dan memantau Kurva S otomatis.
          </p>
          {!readOnly && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => openAdd(currentMonth)}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Tambah Milestone Pertama
              </button>
              {rabItems.length > 0 && (
                <button
                  type="button"
                  onClick={openRabImport}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg border border-sky-500/40 bg-sky-500/10 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Buat Otomatis dari RAB
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* VIEW 1: INTERACTIVE GANTT TIMELINE */}
          {viewMode === 'gantt' && (
            <div className="kas-card rounded-xl overflow-hidden">
              {/* Drag feedback header */}
              <div className="px-4 py-2.5 bg-[#081424] border-b border-[#1B2F4A] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-400">
                <span>
                  {drag && activeDragItem ? (
                    <span className="text-amber-400 font-medium">
                      Mengatur <span className="font-mono">{activeDragItem.kode}</span>: {getMonthRangeLabel(drag.previewStart, drag.previewDuration)} ({drag.previewDuration} bulan)
                    </span>
                  ) : (
                    <>
                      Tips: Geser bar untuk memindahkan bulan · Tarik sisi kanan bar untuk mengubah durasi · Klik bar untuk mengedit detail
                    </>
                  )}
                </span>
                <div className="flex items-center gap-3.5">
                  <span className="text-emerald-400">Selesai</span>
                  <span className="text-amber-400">Berjalan</span>
                  <span className="text-sky-400">Menunggu</span>
                  <span className="text-slate-300">Bulan ini: {MONTHS[currentMonth - 1]}</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <div className="min-w-[960px]">
                  {/* Quarter Row */}
                  <div className="flex border-b border-[#162942] bg-[#07111F] text-[10.5px] font-medium text-slate-500">
                    <div className="w-[300px] shrink-0 px-4 py-1.5 border-r border-[#162942]">
                      Tahapan / Milestone
                    </div>
                    <div className="flex-1 grid grid-cols-12">
                      {QUARTERS.map((q) => (
                        <div
                          key={q.label}
                          style={{ gridColumn: `span ${q.span}` }}
                          className="text-center py-1.5 border-r last:border-r-0 border-[#162942]"
                        >
                          {q.label}
                        </div>
                      ))}
                    </div>
                    <div className="w-24 shrink-0 px-3 py-1.5 text-right border-l border-[#162942]">
                      Progres
                    </div>
                    <div className="w-20 shrink-0 px-2 py-1.5 text-right">Aksi</div>
                  </div>

                  {/* Months Header Row */}
                  <div className="flex border-b border-[#1B2F4A] bg-[#081424] text-[11.5px] font-medium text-slate-400">
                    <div className="w-[300px] shrink-0 px-4 py-2.5 border-r border-[#162942]">
                      {filtered.length} milestone ditampilkan
                    </div>
                    <div ref={gridTrackRef} className="flex-1 grid grid-cols-12 relative">
                      {MONTHS.map((m, i) => {
                        const isNow = i + 1 === currentMonth;
                        return (
                          <div
                            key={m}
                            className={`text-center py-2.5 border-r last:border-r-0 border-[#162942] ${
                              isNow ? 'text-amber-400 font-semibold bg-amber-500/8' : ''
                            }`}
                          >
                            {m}
                          </div>
                        );
                      })}
                    </div>
                    <div className="w-24 shrink-0 px-3 py-2.5 text-right border-l border-[#162942]">
                      Aktual
                    </div>
                    <div className="w-20 shrink-0 px-2 py-2.5 text-right">Kelola</div>
                  </div>

                  {/* Milestone Rows */}
                  <div className="divide-y divide-[#152842]">
                    {filtered.map((ms) => {
                      const isDraggingThis = drag?.id === ms.id;
                      const displayStart = isDraggingThis ? drag.previewStart : ms.startMonth;
                      const displayDur = isDraggingThis
                        ? drag.previewDuration
                        : Math.min(12 - ms.startMonth + 1, Math.max(1, ms.durationMonths));
                      const actualPct = ms.status === 'Selesai' ? 100 : ms.actualPct;
                      const leftPct = ((displayStart - 1) / 12) * 100;
                      const widthPct = (displayDur / 12) * 100;

                      return (
                        <div
                          key={ms.id}
                          className={`flex items-center transition-colors ${
                            isDraggingThis ? 'bg-[#0F213B]' : 'hover:bg-[#0D1C31]'
                          }`}
                        >
                          {/* Left Info */}
                          <div className="w-[300px] shrink-0 px-4 py-3 border-r border-[#162942]">
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => !readOnly && openEdit(ms)}
                              className={`text-left w-full group ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
                            >
                              <div className="text-[12.5px] font-medium text-white group-hover:text-amber-300 transition-colors truncate">
                                <span className="font-mono text-amber-400 mr-2">{ms.kode}</span>
                                {ms.nama}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                                {ms.kategori} · {ms.pic} ·{' '}
                                <span className={statusColorClass(ms.status)}>{ms.status}</span>
                              </div>
                            </button>
                          </div>

                          {/* Gantt Bar Track */}
                          <div className="flex-1 grid grid-cols-12 relative h-14 items-center select-none">
                            {/* Grid lines + Current month highlight */}
                            {MONTHS.map((m, i) => {
                              const isNow = i + 1 === currentMonth;
                              return (
                                <div
                                  key={m}
                                  className={`h-full border-r last:border-r-0 border-[#12243B] ${
                                    isNow ? 'bg-amber-500/5' : ''
                                  }`}
                                />
                              );
                            })}

                            {/* Current month vertical indicator line */}
                            <div
                              className="absolute top-0 bottom-0 w-px bg-amber-400/50 pointer-events-none z-10"
                              style={{ left: `${((currentMonth - 0.5) / 12) * 100}%` }}
                              aria-hidden="true"
                            />

                            {/* Interactive Bar */}
                            <div
                              role={readOnly ? undefined : 'button'}
                              tabIndex={readOnly ? undefined : 0}
                              onPointerDown={(e) => {
                                if (readOnly) return;
                                startBarDrag(e, ms, 'move');
                              }}
                              onKeyDown={(e) => {
                                if (readOnly) return;
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openEdit(ms);
                                } else if (e.key === 'ArrowRight' && ms.startMonth + displayDur - 1 < 12) {
                                  onUpdateMilestone(ms.id, { startMonth: ms.startMonth + 1 });
                                } else if (e.key === 'ArrowLeft' && ms.startMonth > 1) {
                                  onUpdateMilestone(ms.id, { startMonth: ms.startMonth - 1 });
                                }
                              }}
                              style={{
                                left: `calc(${leftPct}% + 3px)`,
                                width: `calc(${widthPct}% - 6px)`,
                              }}
                              title={
                                readOnly
                                  ? `${ms.nama} · ${getMonthRangeLabel(displayStart, displayDur)} (${formatPercentID(actualPct, 0)})`
                                  : `${ms.nama} · ${getMonthRangeLabel(displayStart, displayDur)} (${formatPercentID(actualPct, 0)}) — Geser untuk memindahkan atau klik untuk edit`
                              }
                              className={`absolute h-7 rounded-md border overflow-hidden z-20 transition-shadow ${
                                readOnly
                                  ? 'cursor-default'
                                  : isDraggingThis
                                    ? 'shadow-lg ring-1 ring-amber-400 cursor-grabbing'
                                    : 'cursor-grab hover:brightness-110'
                              } ${statusBarTrackClass(ms.status)}`}
                            >
                              {/* Actual fill inside bar */}
                              <div
                                className={`h-full ${statusBarFillClass(ms.status)} opacity-90 pointer-events-none`}
                                style={{ width: `${Math.min(100, Math.max(actualPct, ms.status === 'Menunggu' ? 0 : 4))}%` }}
                              />

                              {/* Bar text label */}
                              <div className="absolute inset-0 flex items-center justify-between px-2 pr-3 pointer-events-none">
                                <span className="text-[11px] font-medium text-white truncate drop-shadow-[0_1px_1px_rgba(0,0,0,0.75)]">
                                  {getMonthRangeLabel(displayStart, displayDur)}
                                </span>
                                {displayDur >= 2 && (
                                  <span className="text-[10.5px] font-mono font-semibold text-white tabular-nums drop-shadow-[0_1px_1px_rgba(0,0,0,0.75)] ml-1 shrink-0">
                                    {Math.round(actualPct)}%
                                  </span>
                                )}
                              </div>

                              {/* Right Resize Handle */}
                              {!readOnly && (
                                <div
                                  role="presentation"
                                  onPointerDown={(e) => startBarDrag(e, ms, 'resize')}
                                  title="Tarik untuk mengubah durasi bulan"
                                  className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize hover:bg-white/25 transition-colors"
                                />
                              )}
                            </div>
                          </div>

                          {/* Right Progress */}
                          <div className="w-24 shrink-0 px-3 py-3 text-right border-l border-[#162942]">
                            <span
                              className={`font-mono text-[12.5px] font-semibold tabular-nums ${statusColorClass(ms.status)}`}
                            >
                              {formatPercentID(actualPct, 0)}
                            </span>
                            <div className="text-[10.5px] text-slate-500 font-mono tabular-nums">
                              {displayDur} bln
                            </div>
                          </div>

                          {/* Actions */}
                          {!readOnly && (
                            <div className="w-20 shrink-0 px-2 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openEdit(ms)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                                aria-label={`Edit ${ms.kode}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(ms)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                aria-label={`Hapus ${ms.kode}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {filtered.length === 0 && (
                      <div className="py-10 text-center text-xs text-slate-400">
                        Tidak ada milestone yang cocok dengan filter pencarian saat ini.
                      </div>
                    )}
                  </div>

                  {/* Fast inline quick-add row */}
                  {!readOnly && (
                    <form
                      onSubmit={handleQuickAdd}
                      className="flex items-center gap-3 px-4 py-2.5 bg-[#07111F] border-t border-[#1B2F4A]"
                    >
                      <Plus className="w-4 h-4 text-amber-400 shrink-0" />
                      <input
                        type="text"
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder="Tambah cepat milestone baru (mis. Pekerjaan Pondasi Bore Pile) lalu tekan Enter..."
                        className="flex-1 min-w-0 h-8 bg-transparent text-[12.5px] text-white placeholder:text-slate-500 focus:outline-none"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="text-[11px] text-slate-400">Mulai:</label>
                        <select
                          value={quickMonth}
                          onChange={(e) => setQuickMonth(Number(e.target.value))}
                          className="h-8 px-2 rounded-md bg-[#0A1829] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                        >
                          {MONTHS.map((m, i) => (
                            <option key={m} value={i + 1}>
                              {m}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          disabled={!quickTitle.trim()}
                          className="h-8 px-3 rounded-md kas-gold-btn text-[11.5px] font-semibold text-[#110C04] cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
                        >
                          Tambahkan
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: LIST & INLINE PROGRESS CONTROLS */}
          {viewMode === 'list' && (
            <div className="kas-card rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[880px] text-[12.5px]">
                  <thead>
                    <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                      <th className="py-3 px-4 w-20">Kode</th>
                      <th className="py-3 px-4">Milestone &amp; PIC</th>
                      <th className="py-3 px-4 w-32">Jadwal</th>
                      <th className="py-3 px-4 w-32">Status</th>
                      <th className="py-3 px-4 w-56">Progres Aktual</th>
                      <th className="py-3 px-4 text-right w-24">Geser Bulan</th>
                      <th className="py-3 px-4 text-right w-20">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152842]">
                    {filtered.map((ms) => {
                      const actual = ms.status === 'Selesai' ? 100 : ms.actualPct;
                      const maxStart = 12 - Math.max(1, ms.durationMonths) + 1;
                      return (
                        <tr key={ms.id} className="hover:bg-[#102038] transition-colors">
                          <td className="py-3 px-4 font-mono text-amber-400 whitespace-nowrap">
                            {ms.kode}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-white">{ms.nama}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {ms.kategori} · PIC: {ms.pic}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="text-slate-200 font-medium">
                              {getMonthRangeLabel(ms.startMonth, ms.durationMonths)}
                            </div>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {ms.durationMonths} bulan
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <select
                              value={ms.status}
                              onChange={(e) =>
                                handleQuickStatus(ms, e.target.value as ScheduleMilestone['status'])
                              }
                              className="h-8 rounded-md bg-[#081322] border border-[#1E3552] px-2 text-xs text-white focus:outline-none focus:border-[#E8831A]"
                            >
                              <option value="Menunggu">Menunggu</option>
                              <option value="Berjalan">Berjalan</option>
                              <option value="Selesai">Selesai</option>
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              {readOnly ? (
                                <div className="flex-1 h-1.5 rounded-full bg-[#081322] overflow-hidden">
                                  <div
                                    className={`h-full ${statusBarFillClass(ms.status)}`}
                                    style={{ width: `${actual}%` }}
                                  />
                                </div>
                              ) : (
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={5}
                                  value={actual}
                                  onChange={(e) => {
                                    const next = Number(e.target.value);
                                    const nextStatus: ScheduleMilestone['status'] =
                                      next === 100 ? 'Selesai' : next > 0 ? 'Berjalan' : 'Menunggu';
                                    onUpdateMilestone(ms.id, { actualPct: next, status: nextStatus });
                                  }}
                                  className="flex-1 accent-amber-500 cursor-pointer"
                                  aria-label={`Progres ${ms.kode}`}
                                />
                              )}
                              <span
                                className={`font-mono text-xs font-semibold tabular-nums w-10 text-right ${statusColorClass(
                                  ms.status,
                                )}`}
                              >
                                {Math.round(actual)}%
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {!readOnly && (
                              <>
                                <button
                                  type="button"
                                  disabled={ms.startMonth <= 1}
                                  onClick={() =>
                                    onUpdateMilestone(ms.id, { startMonth: Math.max(1, ms.startMonth - 1) })
                                  }
                                  className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#162C4A] disabled:opacity-30 cursor-pointer"
                                  title="Majukan 1 bulan"
                                  aria-label="Majukan 1 bulan"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={ms.startMonth >= maxStart}
                                  onClick={() =>
                                    onUpdateMilestone(ms.id, {
                                      startMonth: Math.min(maxStart, ms.startMonth + 1),
                                    })
                                  }
                                  className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#162C4A] disabled:opacity-30 cursor-pointer"
                                  title="Mundurkan 1 bulan"
                                  aria-label="Mundurkan 1 bulan"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {!readOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(ms)}
                                  className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                                  aria-label={`Edit ${ms.kode}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(ms)}
                                  className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                  aria-label={`Hapus ${ms.kode}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                          Tidak ada milestone yang cocok dengan filter saat ini.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* VIEW 3: PHASE BOARD (Menunggu / Berjalan / Selesai) */}
          {viewMode === 'board' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
              {(['Menunggu', 'Berjalan', 'Selesai'] as const).map((lane) => {
                const itemsInLane = filtered.filter((m) => m.status === lane);
                return (
                  <div key={lane} className="kas-card rounded-xl p-4 flex flex-col">
                    <div className="flex items-center justify-between pb-3 border-b border-[#1B2F4A]">
                      <div className="flex items-center gap-2">
                        {lane === 'Selesai' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : lane === 'Berjalan' ? (
                          <Clock className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Calendar className="w-4 h-4 text-slate-400" />
                        )}
                        <h3 className="text-sm font-semibold text-white">{lane}</h3>
                      </div>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {itemsInLane.length}
                      </span>
                    </div>

                    <div className="divide-y divide-[#152842] flex-1 mt-1">
                      {itemsInLane.map((ms) => {
                        const actual = ms.status === 'Selesai' ? 100 : ms.actualPct;
                        return (
                          <div key={ms.id} className="py-3.5 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => openEdit(ms)}
                                className="text-left min-w-0 cursor-pointer group"
                              >
                                <div className="text-[11px] font-mono text-amber-400">{ms.kode}</div>
                                <div className="text-[13px] font-medium text-white group-hover:text-amber-300 transition-colors">
                                  {ms.nama}
                                </div>
                              </button>
                              <span className="font-mono text-xs font-semibold text-slate-300 tabular-nums shrink-0">
                                {Math.round(actual)}%
                              </span>
                            </div>

                            <div className="text-[11px] text-slate-400">
                              {ms.kategori} · {getMonthRangeLabel(ms.startMonth, ms.durationMonths)} · PIC: {ms.pic}
                            </div>

                            <div className="h-1.5 w-full rounded-full bg-[#081322] overflow-hidden">
                              <div
                                className={`h-full ${statusBarFillClass(ms.status)}`}
                                style={{ width: `${actual}%` }}
                              />
                            </div>

                            {!readOnly && (
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <div className="flex items-center gap-1.5">
                                  {lane === 'Menunggu' && (
                                    <button
                                      type="button"
                                      onClick={() => handleQuickStatus(ms, 'Berjalan')}
                                      className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                                    >
                                      Mulai <ArrowRight className="w-3 h-3" />
                                    </button>
                                  )}
                                  {lane === 'Berjalan' && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleQuickStatus(ms, 'Menunggu')}
                                        className="text-[11px] text-slate-400 hover:text-white cursor-pointer mr-2"
                                      >
                                        Tunda
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleQuickStatus(ms, 'Selesai')}
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                                      >
                                        Tandai Selesai <ArrowRight className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                  {lane === 'Selesai' && (
                                    <button
                                      type="button"
                                      onClick={() => handleQuickStatus(ms, 'Berjalan')}
                                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                                    >
                                      Buka kembali
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEdit(ms)}
                                    className="p-1 text-slate-400 hover:text-amber-400 cursor-pointer"
                                    aria-label={`Edit ${ms.kode}`}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(ms)}
                                    className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                                    aria-label={`Hapus ${ms.kode}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {itemsInLane.length === 0 && (
                        <div className="py-8 text-center text-xs text-slate-500">
                          Belum ada milestone {lane.toLowerCase()}.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Integrated S-Curve Panel */}
      <div className="kas-card rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display font-semibold text-[15px] text-white">
              Kurva S Rencana vs Realisasi
            </h2>
            <p className="text-[11.5px] text-slate-400 mt-0.5">
              {curveSource === 'schedule'
                ? 'Dihitung otomatis dari durasi dan progres setiap milestone di atas.'
                : 'Menampilkan data akumulasi mingguan dari menu Laporan Progress.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#3B82F6] inline-block" /> Rencana
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#F59E0B] inline-block" /> Aktual
              </span>
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
              <button
                type="button"
                onClick={() => setCurveSource('schedule')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  curveSource === 'schedule'
                    ? 'bg-[#173257] text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Dari Jadwal
              </button>
              <button
                type="button"
                onClick={() => setCurveSource('reports')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  curveSource === 'reports'
                    ? 'bg-[#173257] text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Laporan Mingguan
              </button>
            </div>
          </div>
        </div>

        <div className="w-full h-[250px]">
          {sCurveData.length === 0 ? (
            <div className="w-full h-full rounded-lg border border-dashed border-[#1E3552] bg-[#081322]/60 flex flex-col items-center justify-center text-center px-4">
              <div className="text-xs font-medium text-slate-300">Belum ada data Kurva S</div>
              <p className="text-[11px] text-slate-500 mt-1">
                {curveSource === 'schedule'
                  ? 'Tambahkan milestone pada jadwal di atas untuk melihat Kurva S otomatis.'
                  : 'Tambahkan laporan pada menu Progress untuk menampilkan Kurva S mingguan.'}
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sCurveData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="kasActualFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="kasPlannedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#162942" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="bulan" stroke="#64748B" fontSize={11} tickLine={false} />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  stroke="#64748B"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `${formatPercentID(Number(value) || 0, 1)}`,
                    name === 'planned' ? 'Rencana' : 'Aktual',
                  ]}
                  contentStyle={{
                    backgroundColor: '#0A1626',
                    borderColor: '#243E61',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area type="monotone" dataKey="planned" stroke="#3B82F6" fill="url(#kasPlannedFill)" strokeWidth={2} />
                <Area type="monotone" dataKey="actual" stroke="#F59E0B" fill="url(#kasActualFill)" strokeWidth={2.2} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Add / Edit Milestone Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Milestone ${editing.kode}` : 'Tambah Milestone Baru'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Kode</label>
              <input
                type="text"
                value={form.kode}
                onChange={(e) => setForm({ ...form, kode: e.target.value })}
                placeholder="M-01"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Status</label>
              <select
                value={form.status}
                onChange={(e) => {
                  const nextStatus = e.target.value as ScheduleMilestone['status'];
                  setForm((prev) => ({
                    ...prev,
                    status: nextStatus,
                    actualPct:
                      nextStatus === 'Selesai'
                        ? '100'
                        : nextStatus === 'Menunggu' && Number(prev.actualPct) === 100
                          ? '0'
                          : prev.actualPct,
                  }));
                }}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="Menunggu">Menunggu</option>
                <option value="Berjalan">Berjalan</option>
                <option value="Selesai">Selesai</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Nama Milestone / Pekerjaan</label>
            <input
              required
              type="text"
              value={form.nama}
              onChange={(e) => setForm({ ...form, nama: e.target.value })}
              placeholder="Contoh: Pekerjaan Struktur Lantai 1–2"
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <CategorySelect
              label="Kategori"
              value={form.kategori}
              categories={categories}
              onChange={(next) => setForm({ ...form, kategori: next })}
              onAddCategory={onAddCategory}
            />
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Penanggung Jawab (PIC)</label>
              <input
                type="text"
                list="kas-schedule-pic-list"
                value={form.pic}
                onChange={(e) => setForm({ ...form, pic: e.target.value })}
                placeholder="Nama pelaksana / mandor"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
              {workers.length > 0 && (
                <datalist id="kas-schedule-pic-list">
                  {workers.map((w) => (
                    <option key={w.id} value={w.nama} />
                  ))}
                </datalist>
              )}
            </div>
          </div>

          {/* Interactive Month Range Picker + Preview */}
          <div className="rounded-xl border border-[#1B314E] bg-[#071324] p-3.5 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] text-slate-300 mb-1">Bulan Mulai</label>
                <select
                  value={previewStartNum}
                  onChange={(e) => {
                    const nextStart = Number(e.target.value);
                    const nextMax = 12 - nextStart + 1;
                    setForm((prev) => ({
                      ...prev,
                      startMonth: String(nextStart),
                      durationMonths: String(Math.min(nextMax, Number(prev.durationMonths) || 1)),
                    }));
                  }}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
                >
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {i + 1}. {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11.5px] text-slate-300 mb-1">
                  Durasi ({previewDurNum} bulan)
                </label>
                <input
                  type="range"
                  min={1}
                  max={previewMaxDur}
                  value={previewDurNum}
                  onChange={(e) => setForm({ ...form, durationMonths: e.target.value })}
                  className="w-full mt-2 accent-amber-500 cursor-pointer"
                />
              </div>
            </div>

            {/* Visual 12-month bar preview */}
            <div>
              <div className="grid grid-cols-12 gap-1 text-[10px] text-slate-400 text-center mb-1">
                {MONTHS.map((m) => (
                  <span key={m}>{m}</span>
                ))}
              </div>
              <div className="grid grid-cols-12 gap-1">
                {MONTHS.map((_, i) => {
                  const mNum = i + 1;
                  const active = mNum >= previewStartNum && mNum < previewStartNum + previewDurNum;
                  return (
                    <button
                      key={mNum}
                      type="button"
                      onClick={() => {
                        if (mNum < previewStartNum) {
                          setForm((prev) => ({
                            ...prev,
                            startMonth: String(mNum),
                            durationMonths: String(previewStartNum + previewDurNum - mNum),
                          }));
                        } else {
                          setForm((prev) => ({
                            ...prev,
                            durationMonths: String(Math.max(1, mNum - previewStartNum + 1)),
                          }));
                        }
                      }}
                      title={`Atur ke ${MONTHS[i]}`}
                      className={`h-5 rounded cursor-pointer transition-colors ${
                        active
                          ? form.status === 'Selesai'
                            ? 'bg-emerald-500'
                            : form.status === 'Berjalan'
                              ? 'bg-amber-500'
                              : 'bg-sky-500/70'
                          : 'bg-[#0C1A2F] hover:bg-[#162C4A]'
                      }`}
                    />
                  );
                })}
              </div>
              <div className="text-[11px] text-slate-400 mt-1.5">
                Rentang terpilih:{' '}
                <span className="text-white font-medium">
                  {getMonthRangeLabel(previewStartNum, previewDurNum)} ({previewDurNum} bulan)
                </span>
              </div>
            </div>
          </div>

          {/* Progress Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label className="text-slate-300">Target Rencana</label>
                <span className="font-mono text-sky-400 tabular-nums">{form.plannedPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Number(form.plannedPct) || 0}
                onChange={(e) => setForm({ ...form, plannedPct: e.target.value })}
                className="w-full accent-sky-500 cursor-pointer"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label className="text-slate-300">Progres Aktual</label>
                <span className="font-mono text-amber-400 tabular-nums">{form.actualPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Number(form.actualPct) || 0}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    actualPct: String(val),
                    status: val === 100 ? 'Selesai' : val > 0 ? 'Berjalan' : 'Menunggu',
                  }));
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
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
              Simpan Milestone
            </button>
          </div>
        </form>
      </Modal>

      {/* Auto-generate from RAB categories modal */}
      <Modal
        open={rabImportOpen}
        onClose={() => setRabImportOpen(false)}
        title="Buat Milestone Otomatis dari RAB"
        subtitle="Pilih kategori pekerjaan dari RAB Anda untuk dijadikan milestone jadwal secara berurutan."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="divide-y divide-[#152842] rounded-xl border border-[#1B2F4A] overflow-hidden">
            {rabCategoryGroups.map((g) => {
              const checked = selectedRabCats.includes(g.kategori);
              return (
                <label
                  key={g.kategori}
                  className="flex items-center justify-between gap-3 px-4 py-3 bg-[#081322] hover:bg-[#0D1E35] cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedRabCats((prev) =>
                          checked ? prev.filter((c) => c !== g.kategori) : [...prev, g.kategori],
                        )
                      }
                      className="w-4 h-4 accent-amber-500"
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-white truncate">{g.kategori}</div>
                      <div className="text-[11px] text-slate-400">
                        {g.count} item RAB · Bobot {g.weightPct}%
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-emerald-400 tabular-nums shrink-0">
                    {formatRupiah(g.totalValue)}
                  </span>
                </label>
              );
            })}
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setRabImportOpen(false)}
              className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={selectedRabCats.length === 0}
              onClick={handleImportFromRab}
              className="px-5 py-2 rounded-lg kas-gold-btn text-xs font-bold text-[#110C04] cursor-pointer disabled:opacity-40"
            >
              Buat {selectedRabCats.length} Milestone
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nama ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteMilestone(deleteTarget.id);
            onNotify(`Milestone "${deleteTarget.kode}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
