import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  CloudSun,
  FileSpreadsheet,
  FolderKanban,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DeadlineItem,
  FieldActivityItem,
  FinanceEntry,
  NavRoute,
  ProgressReport,
  Project,
  ProjectStatus,
  RabItem,
  UserProfile,
  WorkCategory,
  Worker,
} from '../types';
import {
  formatDateID,
  formatPercentID,
  formatRupiah,
  getWibClock,
} from '../utils/format';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';

const COST_CATEGORIES: WorkCategory[] = ['Struktur', 'Arsitektur', 'MEP', 'Pekerjaan Lain'];

interface DashboardViewProps {
  user: UserProfile;
  projects: Project[];
  rabItems: RabItem[];
  financeEntries: FinanceEntry[];
  progressReports: ProgressReport[];
  workers: Worker[];
  deadlines: DeadlineItem[];
  activities: FieldActivityItem[];
  allowedRoutes?: NavRoute[];
  readOnly?: boolean;
  hideFinanceKpis?: boolean;
  canCreateProject?: boolean;
  canEditProject?: (projectId: string) => boolean;
  canDeleteProject?: boolean;
  onNavigate: (route: NavRoute) => void;
  onAddProject: (project: Project) => void;
  onUpdateProject: (id: string, patch: Partial<Project>) => void;
  onDeleteProject: (id: string) => void;
  onAddDeadline: (item: DeadlineItem) => void;
  onUpdateDeadline: (id: string, patch: Partial<DeadlineItem>) => void;
  onDeleteDeadline: (id: string) => void;
  onAddActivity: (item: FieldActivityItem) => void;
  onUpdateActivity: (id: string, patch: Partial<FieldActivityItem>) => void;
  onDeleteActivity: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function DashboardView({
  user,
  projects,
  rabItems,
  financeEntries,
  progressReports,
  workers,
  deadlines,
  activities,
  allowedRoutes,
  readOnly = false,
  hideFinanceKpis = false,
  canCreateProject = true,
  canEditProject = () => true,
  canDeleteProject = true,
  onNavigate,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onAddDeadline,
  onUpdateDeadline,
  onDeleteDeadline,
  onAddActivity,
  onUpdateActivity,
  onDeleteActivity,
  onNotify,
}: DashboardViewProps) {
  const canOpenRoute = (route: NavRoute) => !allowedRoutes || allowedRoutes.includes(route);
  const safeNavigate = (route: NavRoute) => {
    if (canOpenRoute(route)) onNavigate(route);
  };
  const [now, setNow] = useState<Date>(() => new Date());
  const [progressFilter, setProgressFilter] = useState<string>('ALL');
  const [costFilter, setCostFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | null>(null);

  // Project modal state
  const [projModalOpen, setProjModalOpen] = useState(false);
  const [editingProj, setEditingProj] = useState<Project | null>(null);
  const [projForm, setProjForm] = useState({
    kode: '',
    nama: '',
    klien: '',
    lokasi: '',
    nilaiKontrak: '',
    biayaAktual: '0',
    progressFisik: '0',
    status: 'On Track' as ProjectStatus,
    startDate: '2026-12-01',
    endDate: '2027-06-30',
  });

  // Deadline modal state
  const [dlModalOpen, setDlModalOpen] = useState(false);
  const [editingDl, setEditingDl] = useState<DeadlineItem | null>(null);
  const [dlForm, setDlForm] = useState({
    judul: '',
    tanggal: '25 Des 2026',
    sisaHari: '4 hari lagi',
    status: 'On Track' as ProjectStatus,
    route: 'tasks' as NavRoute,
  });

  // Activity modal state
  const [actModalOpen, setActModalOpen] = useState(false);
  const [editingAct, setEditingAct] = useState<FieldActivityItem | null>(null);
  const [actForm, setActForm] = useState({
    deskripsi: '',
    pelapor: user.nama,
    waktu: 'Hari ini',
    lokasi: '',
  });

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'project' | 'deadline' | 'activity';
    id: string;
    label: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const clock = useMemo(() => getWibClock(now), [now]);

  // Aggregated KPIs
  const totalProjects = projects.length;
  const totalContract = projects.reduce((sum, p) => sum + p.nilaiKontrak, 0);
  const totalActualCost = projects.reduce((sum, p) => sum + p.biayaAktual, 0);
  const remainingBudget = totalContract - totalActualCost;
  const avgProgress =
    totalProjects > 0
      ? projects.reduce((sum, p) => sum + p.progressFisik, 0) / totalProjects
      : 0;
  const profitLossText = totalActualCost > 0 ? formatRupiah(remainingBudget) : 'Belum tersedia';

  const onTrackCount = projects.filter((p) => p.status === 'On Track').length;
  const warningCount = projects.filter((p) => p.status === 'Warning').length;
  const criticalCount = projects.filter((p) => p.status === 'Critical').length;

  const onTrackPct = totalProjects > 0 ? (onTrackCount / totalProjects) * 100 : 0;
  const warningPct = totalProjects > 0 ? (warningCount / totalProjects) * 100 : 0;
  const criticalPct = totalProjects > 0 ? (criticalCount / totalProjects) * 100 : 0;

  const filteredProjects = statusFilter
    ? projects.filter((p) => p.status === statusFilter)
    : projects;

  const totalWorkers = workers.length;
  const hadirCount = workers.filter((w) => w.statusKehadiran === 'Hadir').length;
  const izinCount = workers.filter((w) => w.statusKehadiran === 'Izin').length;
  const alphaCount = workers.filter((w) => w.statusKehadiran === 'Alpha').length;
  const belumAbsenCount = Math.max(0, totalWorkers - hadirCount - izinCount - alphaCount);
  const izinPct = totalWorkers > 0 ? (izinCount / totalWorkers) * 100 : 0;
  const alphaPct = totalWorkers > 0 ? (alphaCount / totalWorkers) * 100 : 0;

  const attendanceChartData =
    hadirCount + izinCount + alphaCount === 0
      ? [{ name: 'Belum Absen', value: totalWorkers || 1, color: '#1B314E' }]
      : [
          { name: 'Hadir', value: hadirCount, color: '#10B981' },
          { name: 'Izin', value: izinCount, color: '#F59E0B' },
          { name: 'Alpha', value: alphaCount, color: '#EF4444' },
          { name: 'Belum Absen', value: belumAbsenCount, color: '#1B314E' },
        ].filter((d) => d.value > 0);

  const lineData = useMemo(() => {
    const sorted = [...progressReports].sort((a, b) => a.mingguKe - b.mingguKe);
    return sorted.map((r) => ({
      bulan: `M${r.mingguKe}`,
      planned: r.plannedPct,
      actual: r.actualPct,
    }));
  }, [progressReports]);

  const barData = useMemo(() => {
    const allCategories: WorkCategory[] = [...COST_CATEGORIES];
    const seen = new Set(allCategories.map((c) => c.toLowerCase()));
    const pushCat = (raw: string | undefined) => {
      const cleaned = raw?.trim();
      if (!cleaned || cleaned === 'Termin' || cleaned === 'Operasional') return;
      if (seen.has(cleaned.toLowerCase())) return;
      seen.add(cleaned.toLowerCase());
      allCategories.push(cleaned);
    };
    for (const item of rabItems) pushCat(item.kategori);
    for (const entry of financeEntries) {
      if (entry.tipe === 'Keluar') pushCat(entry.kategori);
    }

    return allCategories.map((kategori) => {
      const rabTotal = rabItems
        .filter((item) => item.kategori === kategori)
        .reduce((sum, item) => sum + item.volume * item.hargaSatuan, 0);
      const realisasiTotal = financeEntries
        .filter((entry) => entry.tipe === 'Keluar' && entry.kategori === kategori)
        .reduce((sum, entry) => sum + entry.nominal, 0);
      return { kategori, rab: rabTotal, realisasi: realisasiTotal };
    });
  }, [rabItems, financeEntries]);

  const hasCostData = barData.some((row) => row.rab > 0 || row.realisasi > 0);
  const totalRabValue = rabItems.reduce((sum, item) => sum + item.volume * item.hargaSatuan, 0);

  const allKpiCards = [
    {
      label: 'Proyek Aktif',
      value: String(totalProjects),
      meta: totalProjects > 0 ? `${onTrackCount} berjalan normal` : 'Belum ada proyek',
      positive: totalProjects > 0,
      icon: FolderKanban,
      iconBoxClass: 'bg-amber-500/15 text-amber-400 border border-amber-500/30',
      route: 'proyek' as NavRoute,
    },
    {
      label: 'Nilai Kontrak',
      value: formatRupiah(totalContract),
      meta: rabItems.length > 0 ? `RAB: ${formatRupiah(totalRabValue)}` : 'Belum ada item RAB',
      positive: totalContract > 0,
      icon: FileSpreadsheet,
      iconBoxClass: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30',
      route: 'rab' as NavRoute,
    },
    {
      label: 'Progress Fisik',
      value: formatPercentID(avgProgress, 1),
      meta: progressReports.length > 0 ? `${progressReports.length} laporan mingguan` : 'Belum ada laporan',
      positive: avgProgress > 0,
      icon: Activity,
      iconBoxClass: 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30',
      route: 'progress' as NavRoute,
    },
    {
      label: 'Biaya Aktual',
      value: formatRupiah(totalActualCost),
      meta: financeEntries.length > 0 ? `${financeEntries.length} transaksi tercatat` : 'Belum ada transaksi',
      positive: false,
      icon: Wallet,
      iconBoxClass: 'bg-rose-500/15 text-rose-400 border border-rose-500/30',
      route: 'finance' as NavRoute,
    },
    {
      label: 'Sisa Anggaran',
      value: formatRupiah(remainingBudget),
      meta: totalContract > 0 ? `${formatPercentID((remainingBudget / totalContract) * 100, 1)} tersisa` : 'Belum ada anggaran',
      positive: remainingBudget >= 0 && totalContract > 0,
      icon: Briefcase,
      iconBoxClass: 'bg-amber-500/15 text-amber-400 border border-amber-500/30',
      route: 'finance' as NavRoute,
    },
    {
      label: 'Profit / Loss',
      value: profitLossText,
      meta: totalActualCost > 0 ? 'Kontrak - biaya aktual' : 'Menunggu realisasi biaya',
      positive: remainingBudget >= 0 && totalActualCost > 0,
      icon: TrendingUp,
      iconBoxClass: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30',
      route: 'finance' as NavRoute,
    },
  ];

  // Handlers
  const openAddProject = () => {
    setEditingProj(null);
    setProjForm({
      kode: `KAS-2026-${String(projects.length + 1).padStart(3, '0')}`,
      nama: '',
      klien: '',
      lokasi: '',
      nilaiKontrak: '',
      biayaAktual: '0',
      progressFisik: '0',
      status: 'On Track',
      startDate: '2026-12-01',
      endDate: '2027-06-30',
    });
    setProjModalOpen(true);
  };

  const openEditProject = (p: Project) => {
    setEditingProj(p);
    setProjForm({
      kode: p.kode,
      nama: p.nama,
      klien: p.klien,
      lokasi: p.lokasi,
      nilaiKontrak: String(p.nilaiKontrak),
      biayaAktual: String(p.biayaAktual),
      progressFisik: String(p.progressFisik),
      status: p.status,
      startDate: p.startDate,
      endDate: p.endDate,
    });
    setProjModalOpen(true);
  };

  const handleSaveProject = (e: FormEvent) => {
    e.preventDefault();
    if (!projForm.nama.trim()) return;
    const nilai = Number(projForm.nilaiKontrak.replace(/\D/g, '')) || 0;
    const aktual = Number(projForm.biayaAktual.replace(/\D/g, '')) || 0;
    const prog = Math.min(100, Math.max(0, Number(projForm.progressFisik) || 0));

    if (editingProj) {
      onUpdateProject(editingProj.id, {
        kode: projForm.kode.trim() || editingProj.kode,
        nama: projForm.nama.trim(),
        klien: projForm.klien.trim() || editingProj.klien,
        lokasi: projForm.lokasi.trim() || editingProj.lokasi,
        nilaiKontrak: nilai,
        biayaAktual: aktual,
        progressFisik: prog,
        status: projForm.status,
        startDate: projForm.startDate,
        endDate: projForm.endDate,
      });
      onNotify(`Proyek "${projForm.nama.trim()}" diperbarui.`);
    } else {
      onAddProject({
        id: `PRJ-${Date.now()}`,
        kode: projForm.kode.trim() || `KAS-2026-${String(projects.length + 1).padStart(3, '0')}`,
        nama: projForm.nama.trim(),
        klien: projForm.klien.trim() || '-',
        lokasi: projForm.lokasi.trim() || '-',
        nilaiKontrak: nilai,
        biayaAktual: aktual,
        progressFisik: prog,
        progressRencana: 0,
        status: projForm.status,
        startDate: projForm.startDate,
        endDate: projForm.endDate,
        manajer: user.nama,
        deskripsi: 'Proyek ditambahkan melalui Dashboard.',
      });
      onNotify(`Proyek "${projForm.nama.trim()}" ditambahkan.`);
    }
    setProjModalOpen(false);
  };

  const openAddDeadline = () => {
    setEditingDl(null);
    setDlForm({
      judul: '',
      tanggal: '28 Des 2026',
      sisaHari: '7 hari lagi',
      status: 'On Track',
      route: 'tasks',
    });
    setDlModalOpen(true);
  };

  const openEditDeadline = (dl: DeadlineItem) => {
    setEditingDl(dl);
    setDlForm({
      judul: dl.judul,
      tanggal: dl.tanggal,
      sisaHari: dl.sisaHari,
      status: dl.status,
      route: dl.route,
    });
    setDlModalOpen(true);
  };

  const handleSaveDeadline = (e: FormEvent) => {
    e.preventDefault();
    if (!dlForm.judul.trim()) return;
    if (editingDl) {
      onUpdateDeadline(editingDl.id, { ...dlForm, judul: dlForm.judul.trim() });
      onNotify(`Deadline "${dlForm.judul.trim()}" diperbarui.`);
    } else {
      onAddDeadline({
        id: `DL-${Date.now()}`,
        ...dlForm,
        judul: dlForm.judul.trim(),
      });
      onNotify(`Deadline "${dlForm.judul.trim()}" ditambahkan.`);
    }
    setDlModalOpen(false);
  };

  const openAddActivity = () => {
    setEditingAct(null);
    setActForm({
      deskripsi: '',
      pelapor: user.nama,
      waktu: 'Hari ini · Baru saja',
      lokasi: '',
    });
    setActModalOpen(true);
  };

  const openEditActivity = (act: FieldActivityItem) => {
    setEditingAct(act);
    setActForm({
      deskripsi: act.deskripsi,
      pelapor: act.pelapor,
      waktu: act.waktu,
      lokasi: act.lokasi,
    });
    setActModalOpen(true);
  };

  const handleSaveActivity = (e: FormEvent) => {
    e.preventDefault();
    if (!actForm.deskripsi.trim()) return;
    if (editingAct) {
      onUpdateActivity(editingAct.id, { ...actForm, deskripsi: actForm.deskripsi.trim() });
      onNotify('Aktivitas lapangan diperbarui.');
    } else {
      onAddActivity({
        id: `ACT-${Date.now()}`,
        ...actForm,
        deskripsi: actForm.deskripsi.trim(),
      });
      onNotify('Aktivitas lapangan baru ditambahkan.');
    }
    setActModalOpen(false);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'project') {
      onDeleteProject(deleteTarget.id);
      onNotify(`Proyek "${deleteTarget.label}" dihapus.`, 'warning');
    } else if (deleteTarget.kind === 'deadline') {
      onDeleteDeadline(deleteTarget.id);
      onNotify(`Deadline "${deleteTarget.label}" dihapus.`, 'warning');
    } else {
      onDeleteActivity(deleteTarget.id);
      onNotify('Aktivitas lapangan dihapus.', 'warning');
    }
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-4 kas-fade-in">
      {/* Welcome Banner */}
      <section className="kas-card rounded-xl px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display font-bold text-xl sm:text-[23px] tracking-tight text-white">
            Selamat Datang, {user.nama}
          </h1>
          <p className="text-[13px] text-slate-400 mt-1">
            Kelola proyek konstruksi dengan lebih mudah, cepat dan terintegrasi.
          </p>
        </div>

        <div className="inline-flex items-center gap-4 rounded-xl bg-[#071220] border border-[#1E3552] px-4 py-2.5 self-start md:self-auto shrink-0">
          <div className="text-right leading-tight">
            <div className="text-[12.5px] font-medium text-slate-200 whitespace-nowrap">
              {clock.dateText}
            </div>
            <div className="font-mono text-[12px] font-semibold text-[#F59E0B] tabular-nums mt-0.5 whitespace-nowrap">
              {clock.timeText}
            </div>
          </div>
          <div className="w-px h-9 bg-[#1E3552]" aria-hidden="true" />
          <div className="flex items-center gap-2.5">
            <CloudSun className="w-7 h-7 text-[#F59E0B] shrink-0" />
            <div className="leading-tight">
              <div className="font-mono text-[14px] font-bold text-white tabular-nums">
                28°C
              </div>
              <div className="text-[11px] text-slate-400">Berawan</div>
            </div>
          </div>
        </div>
      </section>

      {/* KPI Cards */}
      {(() => {
        const visibleKpiCards = hideFinanceKpis
          ? allKpiCards.filter((card) => card.route !== 'finance')
          : allKpiCards;
        const kpiGridClass =
          visibleKpiCards.length === 3
            ? 'grid grid-cols-1 sm:grid-cols-3 gap-3.5'
            : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5';

        return (
          <section className={kpiGridClass} aria-label="Indikator Kinerja Utama">
            {visibleKpiCards.map((card) => {
          const Icon = card.icon;
          const isLongText = card.value.length > 12;
          const allowed = canOpenRoute(card.route);
          return (
            <button
              key={card.label}
              type="button"
              disabled={!allowed}
              onClick={() => safeNavigate(card.route)}
              className={`kas-card rounded-xl p-4 text-left flex flex-col justify-between min-h-[116px] ${
                allowed ? 'kas-card-hover cursor-pointer' : 'cursor-default'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${card.iconBoxClass}`}>
                  <Icon className="w-[18px] h-[18px]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-medium text-slate-400 truncate">
                    {card.label}
                  </div>
                  <div
                    className={`font-mono font-bold text-white tabular-nums tracking-tight mt-1 leading-tight ${
                      isLongText
                        ? 'text-[14px] xl:text-[13.5px] 2xl:text-[15.5px]'
                        : 'text-[20px] leading-none mt-1.5'
                    }`}
                  >
                    {card.value}
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-1 flex items-center gap-1 text-[11px] text-slate-400">
                <span className="truncate">{card.meta}</span>
              </div>
            </button>
          );
        })}
          </section>
        );
      })()}

      {/* Charts & Status Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 kas-card rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-display font-semibold text-[15px] text-white">Progress Proyek</h2>
              <div className="flex items-center gap-4 mt-1.5 text-[11.5px] text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" /> Planned
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" /> Actual
                </span>
              </div>
            </div>
            <select
              value={progressFilter}
              onChange={(e) => setProgressFilter(e.target.value)}
              aria-label="Filter proyek untuk grafik progress"
              className="h-8 rounded-lg bg-[#081322] border border-[#1F3654] px-3 text-[12px] text-slate-200 focus:outline-none focus:border-[#E8831A] max-w-[180px]"
            >
              <option value="ALL">Semua Proyek</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.kode}</option>
              ))}
            </select>
          </div>
          <div className="w-full h-[235px] mt-1">
            {lineData.length === 0 ? (
              <div className="w-full h-full rounded-lg border border-dashed border-[#1E3552] bg-[#081322]/60 flex flex-col items-center justify-center text-center px-4">
                <Activity className="w-6 h-6 text-slate-500 mb-2" />
                <div className="text-xs font-medium text-slate-300">Belum ada data progress</div>
                <p className="text-[11px] text-slate-500 mt-1">Catat laporan mingguan di menu Progress untuk menampilkan grafik.</p>
                {!readOnly && canOpenRoute('progress') && (
                  <button
                    type="button"
                    onClick={() => safeNavigate('progress')}
                    className="mt-3 px-3 py-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    Catat Progress
                  </button>
                )}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={lineData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#162942" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="bulan" stroke="#64748B" fontSize={11} tickLine={false} axisLine={{ stroke: '#1E3552' }} />
                  <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0A1626', borderColor: '#243E61', borderRadius: '8px', fontSize: '12px', color: '#F1F5F9' }}
                    formatter={(val: unknown, name: unknown) => [`${val}%`, name === 'planned' ? 'Planned' : 'Actual']}
                  />
                  <Line type="monotone" dataKey="planned" stroke="#3B82F6" strokeWidth={2.2} dot={{ r: 3.2, fill: '#3B82F6', stroke: '#0D1A2D', strokeWidth: 1.5 }} activeDot={{ r: 5 }} />
                  <Line type="monotone" dataKey="actual" stroke="#F59E0B" strokeWidth={2.4} dot={{ r: 3.5, fill: '#F59E0B', stroke: '#0D1A2D', strokeWidth: 1.5 }} activeDot={{ r: 5.5 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 kas-card rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-display font-semibold text-[15px] text-white">Kontrol Biaya</h2>
              <div className="flex items-center gap-4 mt-1.5 text-[11.5px] text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" /> RAB
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" /> Realisasi
                </span>
              </div>
            </div>
            <select
              value={costFilter}
              onChange={(e) => setCostFilter(e.target.value)}
              aria-label="Filter proyek untuk grafik kontrol biaya"
              className="h-8 rounded-lg bg-[#081322] border border-[#1F3654] px-3 text-[12px] text-slate-200 focus:outline-none focus:border-[#E8831A] max-w-[165px]"
            >
              <option value="ALL">Semua Proyek</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.kode}</option>
              ))}
            </select>
          </div>
          <div className="w-full h-[235px] mt-1">
            {!hasCostData ? (
              <div className="w-full h-full rounded-lg border border-dashed border-[#1E3552] bg-[#081322]/60 flex flex-col items-center justify-center text-center px-4">
                <Wallet className="w-6 h-6 text-slate-500 mb-2" />
                <div className="text-xs font-medium text-slate-300">Belum ada data biaya</div>
                <p className="text-[11px] text-slate-500 mt-1">Tambahkan item RAB atau transaksi keuangan untuk membandingkan biaya.</p>
                {canOpenRoute('rab') && (
                  <button
                    type="button"
                    onClick={() => safeNavigate('rab')}
                    className="mt-3 px-3 py-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                  >
                    Buka RAB
                  </button>
                )}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }} barGap={4}>
                  <CartesianGrid stroke="#162942" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="kategori" stroke="#64748B" fontSize={10.5} tickLine={false} axisLine={{ stroke: '#1E3552' }} />
                  <YAxis
                    tickFormatter={(v) => {
                      const n = Number(v);
                      if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)} M`;
                      if (n >= 1_000_000) return `${Math.round(n / 1_000_000)} jt`;
                      return String(n);
                    }}
                    stroke="#64748B"
                    fontSize={10.5}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                    contentStyle={{ backgroundColor: '#0A1626', borderColor: '#243E61', borderRadius: '8px', fontSize: '12px', color: '#F1F5F9' }}
                    formatter={(val: unknown, name: unknown) => [formatRupiah(Number(val) || 0), name === 'rab' ? 'RAB' : 'Realisasi']}
                  />
                  <Bar dataKey="rab" fill="#3B82F6" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  <Bar dataKey="realisasi" fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-3 kas-card rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-semibold text-[15px] text-white">Status Proyek</h2>
            <button type="button" onClick={() => onNavigate('proyek')} className="text-[12px] font-medium text-sky-400 hover:text-sky-300 cursor-pointer">
              Lihat Semua
            </button>
          </div>
          <div className="flex-1 flex flex-col justify-center gap-3">
            <button
              type="button"
              onClick={() => setStatusFilter((prev) => (prev === 'On Track' ? null : 'On Track'))}
              className={`w-full rounded-xl px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer border ${
                statusFilter === 'On Track' ? 'bg-emerald-500/12 border-emerald-400/70' : 'bg-[#091627] border-[#1B2F4A] hover:border-emerald-500/40'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-[18px] h-[18px]" />
                </div>
                <div className="text-left leading-tight">
                  <div className="text-[13px] font-semibold text-emerald-400">On Track</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{onTrackCount} Proyek</div>
                </div>
              </div>
              <span className="font-mono text-[14.5px] font-bold text-white tabular-nums">{formatPercentID(onTrackPct, 1)}</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter((prev) => (prev === 'Warning' ? null : 'Warning'))}
              className={`w-full rounded-xl px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer border ${
                statusFilter === 'Warning' ? 'bg-amber-500/15 border-amber-400' : 'bg-[#17160F]/70 border-[#A67818]/75 hover:border-amber-400'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                  <AlertTriangle className="w-[18px] h-[18px]" />
                </div>
                <div className="text-left leading-tight">
                  <div className="text-[13px] font-semibold text-amber-400">Warning</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{warningCount} Proyek</div>
                </div>
              </div>
              <span className="font-mono text-[14.5px] font-bold text-white tabular-nums">{formatPercentID(warningPct, 1)}</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter((prev) => (prev === 'Critical' ? null : 'Critical'))}
              className={`w-full rounded-xl px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer border ${
                statusFilter === 'Critical' ? 'bg-rose-500/12 border-rose-400/70' : 'bg-[#091627] border-[#1B2F4A] hover:border-rose-500/40'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400 shrink-0">
                  <AlertCircle className="w-[18px] h-[18px]" />
                </div>
                <div className="text-left leading-tight">
                  <div className="text-[13px] font-semibold text-rose-400">Critical</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{criticalCount} Proyek</div>
                </div>
              </div>
              <span className="font-mono text-[14.5px] font-bold text-white tabular-nums">{formatPercentID(criticalPct, 1)}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Bottom Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Tabel Proyek Terbaru */}
        <div className="lg:col-span-5 kas-card rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-display font-semibold text-[15px] text-white">Proyek Terbaru</h2>
              {statusFilter && (
                <button
                  type="button"
                  onClick={() => setStatusFilter(null)}
                  className="text-[11.5px] font-medium text-amber-400 underline underline-offset-2 hover:text-amber-300 cursor-pointer"
                >
                  Reset Filter ({statusFilter})
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {canCreateProject && (
                <button
                  type="button"
                  onClick={openAddProject}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Tambah
                </button>
              )}
              {canOpenRoute('proyek') && (
                <button
                  type="button"
                  onClick={() => safeNavigate('proyek')}
                  className="text-[12px] font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  Lihat Semua
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                  <th className="py-2.5 pr-2 w-8">No.</th>
                  <th className="py-2.5 px-2">Nama Proyek</th>
                  <th className="py-2.5 px-2">Lokasi</th>
                  <th className="py-2.5 px-2 text-right">Nilai Kontrak</th>
                  <th className="py-2.5 px-2 text-right">Progress</th>
                  <th className="py-2.5 px-2">Start - End</th>
                  {(canDeleteProject || !readOnly) && <th className="py-2.5 pl-2 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="text-[12px] divide-y divide-[#152842]">
                {filteredProjects.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      <div>Tidak ada proyek {statusFilter ? `dengan status ${statusFilter}` : ''}.</div>
                      {statusFilter && (
                        <button
                          type="button"
                          onClick={() => setStatusFilter(null)}
                          className="mt-2 text-xs text-amber-400 hover:underline cursor-pointer"
                        >
                          Tampilkan semua proyek
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredProjects.map((project, idx) => (
                    <tr key={project.id} className="hover:bg-[#102038] transition-colors">
                      <td className="py-3 pr-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                      <td className="py-3 px-2">
                        <button type="button" onClick={() => onNavigate('proyek')} className="text-left cursor-pointer">
                          <div className="font-semibold text-white leading-snug line-clamp-2 hover:text-amber-300">
                            {project.nama}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {project.kode} ·{' '}
                            <span
                              className={
                                project.status === 'On Track'
                                  ? 'text-emerald-400'
                                  : project.status === 'Warning'
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                              }
                            >
                              {project.status}
                            </span>
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-2 text-slate-300 whitespace-nowrap">{project.lokasi}</td>
                      <td className="py-3 px-2 text-right font-mono font-medium text-white tabular-nums whitespace-nowrap">
                        {formatRupiah(project.nilaiKontrak)}
                      </td>
                      <td className="py-3 px-2 text-right whitespace-nowrap">
                        <div className="font-mono font-semibold text-cyan-400 tabular-nums">
                          {formatPercentID(project.progressFisik, 1)}
                        </div>
                      </td>
                      <td className="py-3 px-2 text-slate-300 whitespace-nowrap tabular-nums text-[11px]">
                        {formatDateID(project.startDate)} – {formatDateID(project.endDate)}
                      </td>
                      {(canDeleteProject || !readOnly) && (
                        <td className="py-3 pl-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canEditProject(project.id) && (
                              <button
                                type="button"
                                onClick={() => openEditProject(project)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                                title="Edit proyek"
                                aria-label={`Edit ${project.nama}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteProject && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ kind: 'project', id: project.id, label: project.nama })}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                title="Hapus proyek"
                                aria-label={`Hapus ${project.nama}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Deadline Mendatang */}
        <div className="lg:col-span-2 kas-card rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-semibold text-[14px] text-white">Deadline Mendatang</h2>
            {!readOnly && (
              <button
                type="button"
                onClick={openAddDeadline}
                className="p-1 rounded-md text-amber-400 hover:bg-amber-500/15 cursor-pointer"
                title="Tambah deadline"
                aria-label="Tambah deadline"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="space-y-2 flex-1">
            {deadlines.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">Belum ada deadline.</div>
            ) : (
              deadlines.map((dl) => (
                <div key={dl.id} className="group py-2 border-b border-[#152842] last:border-b-0">
                  <div className="flex items-start justify-between gap-1">
                    <button
                      type="button"
                      disabled={!canOpenRoute(dl.route)}
                      onClick={() => safeNavigate(dl.route)}
                      className={`text-left text-[12.5px] font-medium text-slate-100 leading-snug ${
                        canOpenRoute(dl.route) ? 'hover:text-amber-300 cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      {dl.judul}
                    </button>
                    {!readOnly && (
                      <div className="flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0">
                        <button type="button" onClick={() => openEditDeadline(dl)} className="p-1 text-slate-400 hover:text-amber-400 cursor-pointer" aria-label="Edit deadline">
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button type="button" onClick={() => setDeleteTarget({ kind: 'deadline', id: dl.id, label: dl.judul })} className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer" aria-label="Hapus deadline">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-400">
                    <span className="tabular-nums">{dl.tanggal}</span>
                    <span className={dl.status === 'Warning' ? 'text-amber-400 font-medium' : dl.status === 'Critical' ? 'text-rose-400 font-medium' : 'text-emerald-400 font-medium'}>
                      {dl.sisaHari}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Aktivitas Terbaru di Lapangan */}
        <div className="lg:col-span-2 kas-card rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-semibold text-[14px] text-white">Aktivitas Terbaru</h2>
            {!readOnly && (
              <button
                type="button"
                onClick={openAddActivity}
                className="p-1 rounded-md text-amber-400 hover:bg-amber-500/15 cursor-pointer"
                title="Tambah aktivitas"
                aria-label="Tambah aktivitas"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="space-y-2 flex-1">
            {activities.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">Belum ada aktivitas.</div>
            ) : (
              activities.map((act) => (
                <div key={act.id} className="group py-2 border-b border-[#152842] last:border-b-0">
                  <div className="flex items-start justify-between gap-1">
                    <p className="text-[12px] text-slate-200 leading-snug flex-1">{act.deskripsi}</p>
                    {!readOnly && (
                      <div className="flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0">
                        <button type="button" onClick={() => openEditActivity(act)} className="p-1 text-slate-400 hover:text-amber-400 cursor-pointer" aria-label="Edit aktivitas">
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button type="button" onClick={() => setDeleteTarget({ kind: 'activity', id: act.id, label: act.deskripsi })} className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer" aria-label="Hapus aktivitas">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="text-[10.5px] text-slate-400 mt-1">
                    {act.pelapor} · {act.waktu}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Snapshot Manpower & Attendance */}
        <div className="lg:col-span-3 kas-card rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="font-display font-semibold text-[14.5px] text-white">
              Snapshot Manpower &amp; Attendance
            </h2>
          </div>

          <div className="flex-1 flex items-center justify-between gap-3 mt-1">
            <div className="relative w-[116px] h-[116px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={attendanceChartData} dataKey="value" innerRadius={38} outerRadius={52} stroke="none" startAngle={90} endAngle={-270}>
                    {attendanceChartData.map((entry, idx) => (
                      <Cell key={`att-${idx}`} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[10.5px] text-slate-400 leading-none">Personel</span>
                <span className="font-mono text-[20px] font-bold text-white tabular-nums mt-0.5 leading-none">{totalWorkers}</span>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 min-w-0">
              <button type="button" onClick={() => onNavigate('attendance')} className="w-full flex items-center justify-between text-[12.5px] hover:bg-[#102038] rounded-md px-2 py-1 cursor-pointer">
                <span className="inline-flex items-center gap-2 text-slate-300"><span className="w-2 h-2 rounded-full bg-emerald-400" /> Hadir</span>
                <span className="font-mono font-semibold text-white tabular-nums">{hadirCount}</span>
              </button>
              <button type="button" onClick={() => onNavigate('attendance')} className="w-full flex items-center justify-between text-[12.5px] hover:bg-[#102038] rounded-md px-2 py-1 cursor-pointer">
                <span className="inline-flex items-center gap-2 text-slate-300"><span className="w-2 h-2 rounded-full bg-amber-400" /> Izin</span>
                <span className="font-mono font-semibold text-white tabular-nums">{formatPercentID(izinPct, 1)}</span>
              </button>
              <button type="button" onClick={() => onNavigate('attendance')} className="w-full flex items-center justify-between text-[12.5px] hover:bg-[#102038] rounded-md px-2 py-1 cursor-pointer">
                <span className="inline-flex items-center gap-2 text-slate-300"><span className="w-2 h-2 rounded-full bg-rose-500" /> Alpha</span>
                <span className="font-mono font-semibold text-white tabular-nums">{formatPercentID(alphaPct, 1)}</span>
              </button>
            </div>
          </div>

          {canOpenRoute('attendance') && (
            <button type="button" onClick={() => safeNavigate('attendance')} className="mt-3 pt-2.5 border-t border-[#152842] text-[11.5px] font-medium text-sky-400 hover:text-sky-300 text-left cursor-pointer">
              Kelola absensi harian →
            </button>
          )}
        </div>
      </section>

      {/* Modal Tambah/Edit Proyek */}
      <Modal
        open={projModalOpen}
        onClose={() => setProjModalOpen(false)}
        title={editingProj ? 'Edit Proyek' : 'Tambah Proyek Baru'}
      >
        <form onSubmit={handleSaveProject} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kode Proyek</label>
              <input type="text" value={projForm.kode} onChange={(e) => setProjForm({ ...projForm, kode: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Status</label>
              <select value={projForm.status} onChange={(e) => setProjForm({ ...projForm, status: e.target.value as ProjectStatus })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white">
                <option value="On Track">On Track</option>
                <option value="Warning">Warning</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Nama Proyek</label>
            <input required type="text" value={projForm.nama} onChange={(e) => setProjForm({ ...projForm, nama: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Klien</label>
              <input type="text" value={projForm.klien} onChange={(e) => setProjForm({ ...projForm, klien: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Lokasi</label>
              <input required type="text" value={projForm.lokasi} onChange={(e) => setProjForm({ ...projForm, lokasi: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Nilai Kontrak</label>
              <input required type="text" value={projForm.nilaiKontrak} onChange={(e) => setProjForm({ ...projForm, nilaiKontrak: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Biaya Aktual</label>
              <input type="text" value={projForm.biayaAktual} onChange={(e) => setProjForm({ ...projForm, biayaAktual: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Progress (%)</label>
              <input type="number" step="0.1" min={0} max={100} value={projForm.progressFisik} onChange={(e) => setProjForm({ ...projForm, progressFisik: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Mulai</label>
              <input type="date" value={projForm.startDate} onChange={(e) => setProjForm({ ...projForm, startDate: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Selesai</label>
              <input type="date" value={projForm.endDate} onChange={(e) => setProjForm({ ...projForm, endDate: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setProjModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan</button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah/Edit Deadline */}
      <Modal
        open={dlModalOpen}
        onClose={() => setDlModalOpen(false)}
        title={editingDl ? 'Edit Deadline' : 'Tambah Deadline Baru'}
      >
        <form onSubmit={handleSaveDeadline} className="space-y-3.5">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Judul Deadline</label>
            <input required type="text" value={dlForm.judul} onChange={(e) => setDlForm({ ...dlForm, judul: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Tanggal</label>
              <input type="text" value={dlForm.tanggal} onChange={(e) => setDlForm({ ...dlForm, tanggal: e.target.value })} placeholder="25 Des 2026" className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Sisa Waktu</label>
              <input type="text" value={dlForm.sisaHari} onChange={(e) => setDlForm({ ...dlForm, sisaHari: e.target.value })} placeholder="4 hari lagi" className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Status</label>
              <select value={dlForm.status} onChange={(e) => setDlForm({ ...dlForm, status: e.target.value as ProjectStatus })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white">
                <option value="On Track">On Track</option>
                <option value="Warning">Warning</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Tautan Modul</label>
              <select value={dlForm.route} onChange={(e) => setDlForm({ ...dlForm, route: e.target.value as NavRoute })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white">
                <option value="tasks">Tasks</option>
                <option value="schedule">Schedule</option>
                <option value="documents">Documents</option>
                <option value="equipment">Equipment</option>
                <option value="procurement">Procurement</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDlModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan</button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah/Edit Aktivitas */}
      <Modal
        open={actModalOpen}
        onClose={() => setActModalOpen(false)}
        title={editingAct ? 'Edit Aktivitas Lapangan' : 'Tambah Aktivitas Lapangan'}
      >
        <form onSubmit={handleSaveActivity} className="space-y-3.5">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Deskripsi Aktivitas</label>
            <textarea required rows={3} value={actForm.deskripsi} onChange={(e) => setActForm({ ...actForm, deskripsi: e.target.value })} className="w-full p-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Pelapor</label>
              <input type="text" value={actForm.pelapor} onChange={(e) => setActForm({ ...actForm, pelapor: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Waktu</label>
              <input type="text" value={actForm.waktu} onChange={(e) => setActForm({ ...actForm, waktu: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Lokasi</label>
            <input type="text" value={actForm.lokasi} onChange={(e) => setActForm({ ...actForm, lokasi: e.target.value })} className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setActModalOpen(false)} className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer">Simpan</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.label ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
