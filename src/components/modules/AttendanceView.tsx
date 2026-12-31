import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  Grid3X3,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Wallet,
} from 'lucide-react';
import { AttendanceLog, AttendanceState, Project, Worker } from '../../types';
import { formatNumberID, formatPercentID, formatRupiah } from '../../utils/format';
import {
  computeOvertimeRate,
  formatLongDateID,
  formatMonthLabelID,
  getDaysInMonth,
  getDivisiOptions,
  getMonthKey,
  getTodayIsoWib,
  getWorkerDailyEquivalent,
  getWorkerWageType,
  shiftIsoDate,
  shiftMonthKey,
} from '../../utils/workforce';
import { ConfirmDialog } from '../ConfirmDialog';
import { useWorkerCrud, WorkerCrudProps } from './ManpowerView';

interface AttendanceViewProps extends WorkerCrudProps {
  attendanceLogs: AttendanceLog[];
  projects?: Project[];
  project?: Project;
  onUpsertLog: (
    workerId: string,
    tanggal: string,
    status: AttendanceState,
    lemburJam?: number,
    catatan?: string,
    projectId?: string | null,
  ) => void;
  onBulkUpsertLogs: (
    entries: {
      workerId: string;
      tanggal: string;
      status: Exclude<AttendanceState, 'Belum Absen'>;
      lemburJam: number;
      catatan?: string;
      projectId?: string | null;
    }[],
  ) => void;
  onClearDateLogs: (tanggal: string) => void;
}

export function AttendanceView({
  workers,
  attendanceLogs,
  categories,
  onAddCategory,
  projects = [],
  project,
  onAddWorker,
  onUpdateWorker,
  onDeleteWorker,
  onUpsertLog,
  onBulkUpsertLogs,
  onClearDateLogs,
  onNotify,
}: AttendanceViewProps) {
  const todayIso = useMemo(() => getTodayIsoWib(), []);
  const [mode, setMode] = useState<'daily' | 'matrix'>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getMonthKey(todayIso));
  const [search, setSearch] = useState('');
  const [divisiFilter, setDivisiFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AttendanceState>('ALL');
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [defaultAssignProjectId, setDefaultAssignProjectId] = useState<string>(project?.id ?? '');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);

  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const getProjectLabel = (pid?: string | null) => {
    if (!pid) return 'Umum / Belum Ditentukan';
    const found = projectById.get(pid);
    return found ? `${found.kode} — ${found.nama}` : 'Proyek Tidak Ditemukan';
  };

  const crud = useWorkerCrud({
    workers,
    categories,
    onAddCategory,
    onAddWorker,
    onUpdateWorker,
    onDeleteWorker,
    onNotify,
  });

  const divisiOptions = useMemo(() => {
    const base = getDivisiOptions(categories);
    const seen = new Set(base.map((d) => d.toLowerCase()));
    const list = [...base];
    for (const w of workers) {
      if (w.divisi && !seen.has(w.divisi.toLowerCase())) {
        seen.add(w.divisi.toLowerCase());
        list.push(w.divisi);
      }
    }
    return list;
  }, [categories, workers]);

  // Index logs by `${manpowerId}|${tanggal}` for O(1) lookup
  const logIndex = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    for (const log of attendanceLogs) {
      map.set(`${log.manpowerId}|${log.tanggal}`, log);
    }
    return map;
  }, [attendanceLogs]);

  const getWorkerDayLog = (worker: Worker, date: string): {
    status: AttendanceState;
    lemburJam: number;
    catatan: string;
    projectId: string | null;
    hasExplicitLog: boolean;
  } => {
    const found = logIndex.get(`${worker.id}|${date}`);
    if (found) {
      return {
        status: found.status,
        lemburJam: Number(found.lemburJam) || 0,
        catatan: found.catatan ?? '',
        projectId: found.projectId ?? null,
        hasExplicitLog: true,
      };
    }
    // Jika tanggal hari ini & belum ada log, tampilkan fallback statusKehadiran dari tabel manpower
    if (date === todayIso && worker.statusKehadiran !== 'Belum Absen') {
      return {
        status: worker.statusKehadiran,
        lemburJam: 0,
        catatan: '',
        projectId: null,
        hasExplicitLog: false,
      };
    }
    return {
      status: 'Belum Absen',
      lemburJam: 0,
      catatan: '',
      projectId: null,
      hasExplicitLog: false,
    };
  };

  const logMatchesProjectFilter = (pid?: string | null) => {
    if (projectFilter === 'ALL') return true;
    if (projectFilter === 'UNASSIGNED') return !pid;
    return pid === projectFilter;
  };

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workers.filter((w) => {
      const matchDiv = divisiFilter === 'ALL' || w.divisi === divisiFilter;
      const dayLog = getWorkerDayLog(w, selectedDate);
      const matchStatus = mode === 'matrix' || statusFilter === 'ALL' || dayLog.status === statusFilter;
      const matchProject =
        mode === 'matrix'
          ? projectFilter === 'ALL' ||
            getDaysInMonth(selectedMonth).some((d) => {
              const lg = logIndex.get(`${w.id}|${d.iso}`);
              return lg && logMatchesProjectFilter(lg.projectId ?? null);
            })
          : logMatchesProjectFilter(dayLog.projectId);
      const matchQ =
        !q ||
        w.nama.toLowerCase().includes(q) ||
        w.jabatan.toLowerCase().includes(q) ||
        w.nip.toLowerCase().includes(q);
      return matchDiv && matchStatus && matchProject && matchQ;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workers, divisiFilter, statusFilter, projectFilter, search, selectedDate, selectedMonth, mode, logIndex, todayIso]);

  const dailySummary = useMemo(() => {
    let hadir = 0;
    let izin = 0;
    let alpha = 0;
    let belum = 0;
    let totalLembur = 0;
    let estimasiUpah = 0;
    for (const w of workers) {
      const day = getWorkerDayLog(w, selectedDate);
      if (projectFilter !== 'ALL' && !logMatchesProjectFilter(day.projectId)) continue;
      if (day.status === 'Hadir') {
        hadir += 1;
        totalLembur += day.lemburJam;
        const dailyEq = getWorkerDailyEquivalent(w);
        const otRate = computeOvertimeRate(dailyEq, 'auto', 1.5, 0);
        estimasiUpah += dailyEq + day.lemburJam * otRate;
      } else if (day.status === 'Izin') izin += 1;
      else if (day.status === 'Alpha') alpha += 1;
      else belum += 1;
    }
    return { hadir, izin, alpha, belum, totalLembur, estimasiUpah };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workers, selectedDate, projectFilter, logIndex, todayIso]);

  const monthDays = useMemo(() => getDaysInMonth(selectedMonth), [selectedMonth]);

  const handleMarkAllHadir = () => {
    if (workers.length === 0) return;
    const entries = workers.map((w) => {
      const existing = logIndex.get(`${w.id}|${selectedDate}`);
      return {
        workerId: w.id,
        tanggal: selectedDate,
        status: 'Hadir' as const,
        lemburJam: existing ? Number(existing.lemburJam) || 0 : 0,
        catatan: existing?.catatan ?? '',
        projectId: existing?.projectId ?? (defaultAssignProjectId || null),
      };
    });
    onBulkUpsertLogs(entries);
    const assignNote = defaultAssignProjectId
      ? ` (default: ${projectById.get(defaultAssignProjectId)?.kode ?? 'Proyek'})`
      : '';
    onNotify(`Seluruh ${workers.length} personel ditandai Hadir pada ${formatLongDateID(selectedDate)}${assignNote}.`);
  };

  const handleCopyFromYesterday = () => {
    const yesterday = shiftIsoDate(selectedDate, -1);
    const entries: {
      workerId: string;
      tanggal: string;
      status: Exclude<AttendanceState, 'Belum Absen'>;
      lemburJam: number;
      catatan?: string;
      projectId?: string | null;
    }[] = [];
    for (const w of workers) {
      const prev = logIndex.get(`${w.id}|${yesterday}`);
      if (prev) {
        entries.push({
          workerId: w.id,
          tanggal: selectedDate,
          status: prev.status,
          lemburJam: 0,
          catatan: '',
          projectId: prev.projectId ?? null,
        });
      }
    }
    if (entries.length === 0) {
      onNotify(`Belum ada data absensi pada ${formatLongDateID(yesterday)} untuk disalin.`, 'warning');
      return;
    }
    onBulkUpsertLogs(entries);
    onNotify(`${entries.length} status & penempatan proyek disalin dari ${formatLongDateID(yesterday)}.`);
  };

  const handleCopyWaSummary = () => {
    const scopeLabel =
      projectFilter === 'ALL'
        ? 'SEMUA PROYEK'
        : projectFilter === 'UNASSIGNED'
          ? 'UMUM / BELUM DITENTUKAN'
          : (projectById.get(projectFilter)?.nama ?? 'PROYEK').toUpperCase();
    const lines = [
      `*ABSENSI HARIAN — ${scopeLabel}*`,
      `Tanggal: ${formatLongDateID(selectedDate)}`,
      `Total Personel: ${workers.length}`,
      `• Hadir: ${dailySummary.hadir} org`,
      `• Izin: ${dailySummary.izin} org`,
      `• Alpha: ${dailySummary.alpha} org`,
      `• Belum Absen: ${dailySummary.belum} org`,
      `Total Lembur: ${formatNumberID(dailySummary.totalLembur, 1)} jam`,
      `Est. Upah Hari Ini: ${formatRupiah(dailySummary.estimasiUpah)}`,
    ];

    // Distribusi Hadir per proyek
    const byProj = new Map<string, number>();
    for (const w of workers) {
      const day = getWorkerDayLog(w, selectedDate);
      if (day.status !== 'Hadir' || !logMatchesProjectFilter(day.projectId)) continue;
      const key = day.projectId ?? '__UNASSIGNED__';
      byProj.set(key, (byProj.get(key) ?? 0) + 1);
    }
    if (byProj.size > 0) {
      lines.push('', '*Sebaran Hadir per Proyek:*');
      for (const [k, cnt] of byProj.entries()) {
        const label =
          k === '__UNASSIGNED__'
            ? 'Umum / Belum Ditentukan'
            : (projectById.get(k)?.nama ?? 'Proyek');
        lines.push(`• ${label}: ${cnt} org`);
      }
    }

    const izinNames = workers
      .filter((w) => {
        const d = getWorkerDayLog(w, selectedDate);
        return d.status === 'Izin' && logMatchesProjectFilter(d.projectId);
      })
      .map((w) => w.nama);
    const alphaNames = workers
      .filter((w) => {
        const d = getWorkerDayLog(w, selectedDate);
        return d.status === 'Alpha' && logMatchesProjectFilter(d.projectId);
      })
      .map((w) => w.nama);
    if (izinNames.length > 0) lines.push('', `Izin: ${izinNames.join(', ')}`);
    if (alphaNames.length > 0) lines.push(`Alpha: ${alphaNames.join(', ')}`);
    lines.push('— CV Kurnia Agung Sentosa');
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => undefined);
    setCopiedWa(true);
    onNotify('Ringkasan absensi WhatsApp disalin.', 'info');
    window.setTimeout(() => setCopiedWa(false), 2000);
  };

  const handleCycleMatrixCell = (worker: Worker, isoDate: string) => {
    const existing = logIndex.get(`${worker.id}|${isoDate}`);
    const cur = existing?.status;
    let next: AttendanceState = 'Hadir';
    if (!cur) next = 'Hadir';
    else if (cur === 'Hadir') next = 'Izin';
    else if (cur === 'Izin') next = 'Alpha';
    else next = 'Belum Absen';
    const existingOt = existing?.lemburJam ?? 0;
    const existingNote = existing?.catatan ?? '';
    const nextProjectId =
      existing?.projectId ??
      (projectFilter !== 'ALL' && projectFilter !== 'UNASSIGNED'
        ? projectFilter
        : defaultAssignProjectId || null);
    onUpsertLog(
      worker.id,
      isoDate,
      next,
      next === 'Hadir' ? existingOt : 0,
      existingNote,
      nextProjectId,
    );
  };

  const handleExportMatrixExcel = () => {
    const headers = [
      'NIP',
      'Nama Personel',
      'Jabatan',
      'Divisi',
      ...monthDays.map((d) => String(d.day)),
      'Hadir (H)',
      'Izin (I)',
      'Alpha (A)',
      'Lembur (Jam)',
      '% Hadir',
    ];
    const rows = filteredWorkers.map((w) => {
      let h = 0;
      let i = 0;
      let a = 0;
      let ot = 0;
      const dayCells = monthDays.map((d) => {
        const lg = logIndex.get(`${w.id}|${d.iso}`);
        if (!lg || !logMatchesProjectFilter(lg.projectId ?? null)) return '';
        ot += Number(lg.lemburJam) || 0;
        const pCode = lg.projectId ? projectById.get(lg.projectId)?.kode : '';
        const suffix = pCode ? `(${pCode})` : '';
        if (lg.status === 'Hadir') {
          h += 1;
          return projectFilter === 'ALL' && suffix ? `H${suffix}` : 'H';
        }
        if (lg.status === 'Izin') {
          i += 1;
          return 'I';
        }
        if (lg.status === 'Alpha') {
          a += 1;
          return 'A';
        }
        return '';
      });
      const recorded = h + i + a;
      const pct = recorded > 0 ? Math.round((h / recorded) * 1000) / 10 : 0;
      return [w.nip, w.nama, w.jabatan, w.divisi, ...dayCells, h, i, a, ot, `${pct}%`];
    });
    const wb = XLSX.utils.book_new();
    const filterTitle =
      projectFilter === 'ALL'
        ? 'SEMUA PROYEK'
        : projectFilter === 'UNASSIGNED'
          ? 'UMUM / BELUM DITENTUKAN'
          : (projectById.get(projectFilter)?.nama ?? 'PROYEK').toUpperCase();
    const ws = XLSX.utils.aoa_to_sheet([
      [`REKAP ABSENSI BULANAN — ${filterTitle}`],
      [`Bulan: ${formatMonthLabelID(selectedMonth)}`],
      [],
      headers,
      ...rows,
    ]);
    ws['!cols'] = [
      { wch: 12 },
      { wch: 24 },
      { wch: 18 },
      { wch: 14 },
      ...monthDays.map(() => ({ wch: 7 })),
      { wch: 9 },
      { wch: 8 },
      { wch: 8 },
      { wch: 12 },
      { wch: 9 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, `Absensi ${selectedMonth}`);
    const label =
      projectFilter === 'ALL'
        ? 'Semua-Proyek'
        : projectFilter === 'UNASSIGNED'
          ? 'Umum'
          : (projectById.get(projectFilter)?.kode || 'Proyek').replace(/\s+/g, '-');
    XLSX.writeFile(wb, `Rekap-Absensi-${label}-${selectedMonth}.xlsx`);
    onNotify(`Rekap absensi Excel (${formatMonthLabelID(selectedMonth)}) diunduh.`);
  };

  const scopePrintLabel =
    projectFilter === 'ALL'
      ? 'Semua Proyek'
      : projectFilter === 'UNASSIGNED'
        ? 'Umum / Belum Ditentukan'
        : getProjectLabel(projectFilter);

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Print-only formal header */}
      <div className="hidden print:block text-black border-b-2 border-black pb-3 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-base font-bold uppercase">CV Kurnia Agung Sentosa</div>
            <div className="text-sm font-semibold mt-0.5">
              {mode === 'matrix'
                ? `REKAP ABSENSI BULANAN — ${formatMonthLabelID(selectedMonth).toUpperCase()}`
                : `DAFTAR ABSENSI HARIAN — ${formatLongDateID(selectedDate).toUpperCase()}`}
            </div>
            <div className="text-xs mt-0.5">
              Cakupan Proyek: {scopePrintLabel}
            </div>
          </div>
          <div className="text-right text-xs">
            <div>Total Personel: {filteredWorkers.length} orang</div>
            <div>Lintas Proyek</div>
          </div>
        </div>
      </div>

      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Absensi Tenaga Kerja (Attendance)</h1>
          <p className="text-sm text-slate-400 mt-1">
            Absensi lintas proyek — pilih proyek penempatan setiap personel langsung saat mengisi kehadiran harian.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setMode('daily')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                mode === 'daily' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" /> Absensi Harian
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedMonth(getMonthKey(selectedDate));
                setMode('matrix');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                mode === 'matrix' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" /> Rekap Bulanan
            </button>
          </div>
          <button
            type="button"
            onClick={crud.openAdd}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Personel
          </button>
        </div>
      </div>

      {/* Date / Month Toolbar */}
      {mode === 'daily' ? (
        <>
          <div className="kas-card rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftIsoDate(d, -1))}
                className="h-9 w-9 rounded-lg border border-[#1E3552] bg-[#081322] text-slate-300 hover:text-white hover:border-amber-400/60 flex items-center justify-center cursor-pointer"
                aria-label="Hari sebelumnya"
                title="Kemarin"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftIsoDate(d, 1))}
                className="h-9 w-9 rounded-lg border border-[#1E3552] bg-[#081322] text-slate-300 hover:text-white hover:border-amber-400/60 flex items-center justify-center cursor-pointer"
                aria-label="Hari berikutnya"
                title="Besok"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {selectedDate !== todayIso && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayIso)}
                  className="h-9 px-3 rounded-lg border border-[#1E3552] bg-[#081322] text-xs font-medium text-amber-300 hover:border-amber-400/60 cursor-pointer whitespace-nowrap"
                >
                  Hari Ini
                </button>
              )}
              <span className="text-xs text-slate-300 font-medium pl-1 hidden sm:inline">
                {formatLongDateID(selectedDate)}
                {selectedDate === todayIso && (
                  <span className="ml-2 text-emerald-400 text-[11px]">· Hari Ini (WIB)</span>
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyFromYesterday}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer whitespace-nowrap shrink-0"
                title="Salin status hadir/izin/alpha & penempatan proyek dari hari sebelumnya"
              >
                <Copy className="w-3.5 h-3.5" /> Salin Kemarin
              </button>
              <button
                type="button"
                onClick={handleCopyWaSummary}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-emerald-400/60 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedWa ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                Ringkasan WA
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-rose-400/60 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
              <select
                value={defaultAssignProjectId}
                onChange={(e) => setDefaultAssignProjectId(e.target.value)}
                title="Proyek default saat menandai Hadir / Semua Hadir"
                aria-label="Proyek default absensi"
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-amber-300 max-w-[190px] focus:outline-none focus:border-[#E8831A]"
              >
                <option value="" className="bg-[#081526] text-slate-300">Default: Umum / Bebas</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#081526] text-white">
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleMarkAllHadir}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
              >
                <CheckCheck className="w-4 h-4" /> Semua Hadir
              </button>
            </div>
          </div>

          {/* KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 print:hidden">
            <div className="kas-card rounded-xl p-4">
              <div className="text-xs text-slate-400">Hadir</div>
              <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums mt-1">{dailySummary.hadir}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {formatPercentID(workers.length ? (dailySummary.hadir / workers.length) * 100 : 0, 1)}
              </div>
            </div>
            <div className="kas-card rounded-xl p-4">
              <div className="text-xs text-slate-400">Izin</div>
              <div className="font-mono text-2xl font-bold text-amber-400 tabular-nums mt-1">{dailySummary.izin}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {formatPercentID(workers.length ? (dailySummary.izin / workers.length) * 100 : 0, 1)}
              </div>
            </div>
            <div className="kas-card rounded-xl p-4">
              <div className="text-xs text-slate-400">Alpha</div>
              <div className="font-mono text-2xl font-bold text-rose-400 tabular-nums mt-1">{dailySummary.alpha}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {formatPercentID(workers.length ? (dailySummary.alpha / workers.length) * 100 : 0, 1)}
              </div>
            </div>
            <div className="kas-card rounded-xl p-4">
              <div className="text-xs text-slate-400">Belum Absen</div>
              <div className="font-mono text-2xl font-bold text-slate-200 tabular-nums mt-1">{dailySummary.belum}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">Total {workers.length} personel</div>
            </div>
            <div className="kas-card rounded-xl p-4 col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Est. Upah Tanggal Ini</span>
                <Wallet className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="font-mono text-lg font-bold text-amber-400 tabular-nums mt-1.5">
                {formatRupiah(dailySummary.estimasiUpah)}
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                Termasuk {formatNumberID(dailySummary.totalLembur, 1)} jam OT
              </div>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, NIP, jabatan..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] max-w-[220px]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Proyek</option>
                <option value="UNASSIGNED" className="bg-[#081526]">Umum / Belum Ditentukan</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#081526]">
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
              <select
                value={divisiFilter}
                onChange={(e) => setDivisiFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Divisi</option>
                {divisiOptions.map((d) => (
                  <option key={d} value={d} className="bg-[#081526]">{d}</option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AttendanceState)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Status</option>
                <option value="Hadir" className="bg-[#081526]">Hadir</option>
                <option value="Izin" className="bg-[#081526]">Izin</option>
                <option value="Alpha" className="bg-[#081526]">Alpha</option>
                <option value="Belum Absen" className="bg-[#081526]">Belum Absen</option>
              </select>
            </div>
          </div>

          {/* Daily Table */}
          <div className="kas-card rounded-xl overflow-hidden print:border print:border-black print:bg-white">
            <div className="overflow-x-auto max-h-[540px] print:max-h-none">
              <table className="w-full text-left border-collapse min-w-[1060px] text-[12.5px] print:text-black">
                <thead className="sticky top-0 bg-[#081424] z-10 print:bg-slate-200">
                  <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400 print:border-black print:text-black">
                    <th className="py-3 px-4 w-28">NIP</th>
                    <th className="py-3 px-4">Personel</th>
                    <th className="py-3 px-4">Divisi</th>
                    <th className="py-3 px-4 min-w-[190px]">Proyek Penempatan</th>
                    <th className="py-3 px-4 text-center w-56">Status Kehadiran</th>
                    <th className="py-3 px-4 text-right w-24">Lembur</th>
                    <th className="py-3 px-4 min-w-[170px]">Catatan Lapangan</th>
                    <th className="py-3 px-4 text-right w-32">Est. Upah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152842] print:divide-slate-300">
                  {filteredWorkers.map((w) => {
                    const day = getWorkerDayLog(w, selectedDate);
                    const wageType = getWorkerWageType(w);
                    const dailyEq = getWorkerDailyEquivalent(w);
                    const otRate = computeOvertimeRate(dailyEq, 'auto', 1.5, 0);
                    const dailyPay = day.status === 'Hadir' ? dailyEq + day.lemburJam * otRate : 0;
                    const assignedProject = day.projectId ? projectById.get(day.projectId) : null;
                    return (
                      <tr key={w.id} className="hover:bg-[#102038] transition-colors">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-400 print:text-black">{w.nip}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-white print:text-black">{w.nama}</div>
                          <div className="text-[11px] text-slate-400 print:text-slate-700">
                            {w.jabatan} ·{' '}
                            <span className={wageType === 'Bulanan' ? 'text-sky-400' : 'text-emerald-400'}>
                              {wageType}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-300 print:text-black">{w.divisi}</td>
                        <td className="py-2.5 px-4">
                          <select
                            value={day.projectId ?? ''}
                            onChange={(e) => {
                              const nextPid = e.target.value || null;
                              onUpsertLog(
                                w.id,
                                selectedDate,
                                day.status === 'Belum Absen' ? 'Hadir' : day.status,
                                day.lemburJam,
                                day.catatan,
                                nextPid,
                              );
                            }}
                            aria-label={`Proyek penempatan ${w.nama}`}
                            className="w-full h-8 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-xs text-amber-200 focus:outline-none focus:border-[#E8831A] print:hidden"
                          >
                            <option value="" className="bg-[#081526] text-slate-300">— Belum Ditentukan —</option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.id} className="bg-[#081526] text-white">
                                {p.kode} — {p.nama}
                              </option>
                            ))}
                          </select>
                          <span className="hidden print:inline text-xs">
                            {assignedProject ? `${assignedProject.kode} — ${assignedProject.nama}` : '-'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#081322] border border-[#1B2F4A] print:hidden">
                            {(['Hadir', 'Izin', 'Alpha'] as const).map((st) => {
                              const active = day.status === st;
                              const activeClass =
                                st === 'Hadir'
                                  ? 'bg-emerald-500 text-[#04140D] font-semibold'
                                  : st === 'Izin'
                                    ? 'bg-amber-500 text-[#140E02] font-semibold'
                                    : 'bg-rose-500 text-white font-semibold';
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    onUpsertLog(
                                      w.id,
                                      selectedDate,
                                      active ? 'Belum Absen' : st,
                                      st === 'Hadir' ? day.lemburJam : 0,
                                      day.catatan,
                                      day.projectId ?? (defaultAssignProjectId || null),
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded-md text-[11.5px] cursor-pointer transition-colors ${
                                    active ? activeClass : 'text-slate-400 hover:text-white'
                                  }`}
                                >
                                  {st}
                                </button>
                              );
                            })}
                          </div>
                          <span className="hidden print:inline font-semibold">{day.status}</span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <input
                            type="number"
                            min={0}
                            max={16}
                            step={0.5}
                            disabled={day.status !== 'Hadir'}
                            value={day.status === 'Hadir' ? day.lemburJam : 0}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(16, Number(e.target.value) || 0));
                              onUpsertLog(
                                w.id,
                                selectedDate,
                                'Hadir',
                                val,
                                day.catatan,
                                day.projectId ?? (defaultAssignProjectId || null),
                              );
                            }}
                            className="w-20 h-8 px-2 text-right rounded-md bg-[#081322] border border-[#1E3552] font-mono text-xs text-white tabular-nums disabled:opacity-35 focus:outline-none focus:border-[#E8831A] print:border-0 print:bg-transparent print:text-black"
                            aria-label={`Jam lembur ${w.nama}`}
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text"
                            key={`${w.id}-${selectedDate}-${day.catatan}`}
                            defaultValue={day.catatan}
                            placeholder="Catatan izin / pekerjaan..."
                            onBlur={(e) => {
                              const nextNote = e.target.value.trim();
                              if (nextNote === day.catatan) return;
                              if (day.status === 'Belum Absen' && !nextNote) return;
                              onUpsertLog(
                                w.id,
                                selectedDate,
                                day.status === 'Belum Absen' ? 'Hadir' : day.status,
                                day.lemburJam,
                                nextNote,
                                day.projectId ?? (defaultAssignProjectId || null),
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            className="w-full h-8 px-2.5 rounded-md bg-[#081322] border border-[#1E3552] text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-[#E8831A] print:border-0 print:bg-transparent print:text-black"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-emerald-400 whitespace-nowrap print:text-black">
                          {day.status === 'Hadir' ? formatRupiah(dailyPay) : '-'}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredWorkers.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400 text-xs">
                        Tidak ada personel yang sesuai filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* ================= MONTHLY MATRIX MODE ================= */
        <>
          <div className="kas-card rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                className="h-9 w-9 rounded-lg border border-[#1E3552] bg-[#081322] text-slate-300 hover:text-white hover:border-amber-400/60 flex items-center justify-center cursor-pointer"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                className="h-9 w-9 rounded-lg border border-[#1E3552] bg-[#081322] text-slate-300 hover:text-white hover:border-amber-400/60 flex items-center justify-center cursor-pointer"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-white pl-1">
                {formatMonthLabelID(selectedMonth)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="hidden xl:flex items-center gap-2.5 text-[11px] text-slate-400 pr-2">
                <span><strong className="text-emerald-400">H</strong> = Hadir</span>
                <span><strong className="text-amber-400">I</strong> = Izin</span>
                <span><strong className="text-rose-400">A</strong> = Alpha</span>
                <span className="text-slate-500">Klik kotak untuk mengubah</span>
              </div>
              <button
                type="button"
                onClick={handleExportMatrixExcel}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-amber-400/60 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak Rekap
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari personel..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] max-w-[220px]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Proyek</option>
                <option value="UNASSIGNED" className="bg-[#081526]">Umum / Belum Ditentukan</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#081526]">
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
              <select
                value={divisiFilter}
                onChange={(e) => setDivisiFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Divisi</option>
                {divisiOptions.map((d) => (
                  <option key={d} value={d} className="bg-[#081526]">{d}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="kas-card rounded-xl overflow-hidden print:border print:border-black print:bg-white">
            <div className="overflow-x-auto max-h-[600px] print:max-h-none">
              <table className="w-full text-left border-collapse text-[11px] print:text-[9px] print:text-black">
                <thead className="sticky top-0 bg-[#081424] z-20 print:bg-slate-200">
                  <tr className="border-b border-[#1B2F4A] text-slate-400 print:border-black print:text-black">
                    <th className="py-2.5 px-3 sticky left-0 bg-[#081424] z-30 min-w-[180px] border-r border-[#1B2F4A] print:bg-slate-200 print:border-black">
                      Personel
                    </th>
                    {monthDays.map((d) => (
                      <th
                        key={d.iso}
                        className={`py-2 px-1 text-center min-w-[28px] border-r border-[#152842] font-mono tabular-nums print:border-slate-400 print:min-w-[18px] ${
                          d.isWeekend ? 'bg-rose-500/10 text-rose-300 print:bg-slate-300 print:text-black' : ''
                        } ${d.iso === todayIso ? 'text-amber-400 font-bold' : ''}`}
                      >
                        <div>{d.day}</div>
                        <div className="text-[9px] font-sans font-normal opacity-75">{d.shortDay[0]}</div>
                      </th>
                    ))}
                    <th className="py-2 px-2 text-center bg-[#0B1B30] text-emerald-400 font-semibold border-l border-[#1B2F4A] print:bg-slate-200 print:text-black">H</th>
                    <th className="py-2 px-2 text-center bg-[#0B1B30] text-amber-400 font-semibold print:bg-slate-200 print:text-black">I</th>
                    <th className="py-2 px-2 text-center bg-[#0B1B30] text-rose-400 font-semibold print:bg-slate-200 print:text-black">A</th>
                    <th className="py-2 px-2 text-center bg-[#0B1B30] text-sky-300 font-semibold print:bg-slate-200 print:text-black">OT</th>
                    <th className="py-2 px-2 text-center bg-[#0B1B30] text-slate-200 font-semibold print:bg-slate-200 print:text-black">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152842] print:divide-slate-400">
                  {filteredWorkers.map((w) => {
                    let h = 0;
                    let i = 0;
                    let a = 0;
                    let ot = 0;
                    for (const d of monthDays) {
                      const lg = logIndex.get(`${w.id}|${d.iso}`);
                      if (!lg || !logMatchesProjectFilter(lg.projectId ?? null)) continue;
                      ot += Number(lg.lemburJam) || 0;
                      if (lg.status === 'Hadir') h += 1;
                      else if (lg.status === 'Izin') i += 1;
                      else if (lg.status === 'Alpha') a += 1;
                    }
                    const recorded = h + i + a;
                    const pct = recorded > 0 ? (h / recorded) * 100 : 0;

                    return (
                      <tr key={w.id} className="hover:bg-[#102038]/80">
                        <td className="py-2 px-3 sticky left-0 bg-[#0D1A2D] z-10 border-r border-[#1B2F4A] print:bg-white print:border-black">
                          <div className="font-medium text-white truncate max-w-[170px] print:text-black">{w.nama}</div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[170px] print:text-slate-700">
                            {w.nip} · {w.jabatan}
                          </div>
                        </td>
                        {monthDays.map((d) => {
                          const rawLg = logIndex.get(`${w.id}|${d.iso}`);
                          const lg = rawLg && logMatchesProjectFilter(rawLg.projectId ?? null) ? rawLg : undefined;
                          const code = lg?.status === 'Hadir' ? 'H' : lg?.status === 'Izin' ? 'I' : lg?.status === 'Alpha' ? 'A' : '';
                          const projLabel = lg?.projectId ? projectById.get(lg.projectId)?.kode : '';
                          const cellClass =
                            code === 'H'
                              ? 'bg-emerald-500/20 text-emerald-300 font-bold print:text-black print:bg-emerald-100'
                              : code === 'I'
                                ? 'bg-amber-500/20 text-amber-300 font-bold print:text-black print:bg-amber-100'
                                : code === 'A'
                                  ? 'bg-rose-500/20 text-rose-300 font-bold print:text-black print:bg-rose-100'
                                  : d.isWeekend
                                    ? 'bg-rose-500/5 text-slate-600'
                                    : 'text-slate-600 hover:bg-[#172D4A]';
                          return (
                            <td
                              key={d.iso}
                              className="p-0 border-r border-[#152842] text-center print:border-slate-400"
                            >
                              <button
                                type="button"
                                onClick={() => handleCycleMatrixCell(w, d.iso)}
                                title={`${w.nama} — ${formatLongDateID(d.iso)}${projLabel ? ` · Proyek: ${projLabel}` : ''}${lg?.lemburJam ? ` (OT: ${lg.lemburJam} jam)` : ''}. Klik untuk ubah.`}
                                className={`w-full h-9 flex items-center justify-center cursor-pointer transition-colors relative ${cellClass}`}
                              >
                                {code || '·'}
                                {lg && lg.lemburJam > 0 && (
                                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-sky-400 print:hidden" />
                                )}
                              </button>
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-center font-mono font-bold text-emerald-400 bg-[#0A1728] border-l border-[#1B2F4A] tabular-nums print:bg-white print:text-black">
                          {h}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-semibold text-amber-400 bg-[#0A1728] tabular-nums print:bg-white print:text-black">
                          {i}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-semibold text-rose-400 bg-[#0A1728] tabular-nums print:bg-white print:text-black">
                          {a}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-sky-300 bg-[#0A1728] tabular-nums print:bg-white print:text-black">
                          {formatNumberID(ot, 0)}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-slate-200 bg-[#0A1728] tabular-nums whitespace-nowrap print:bg-white print:text-black">
                          {recorded > 0 ? `${Math.round(pct)}%` : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="hidden print:grid grid-cols-2 gap-8 mt-8 text-xs text-black">
            <div>
              <div>Dibuat Oleh,</div>
              <div className="h-14" />
              <div className="font-semibold border-t border-black inline-block pt-1 pr-8">Admin / Mandor Lapangan</div>
            </div>
            <div className="text-right">
              <div>Mengetahui,</div>
              <div className="h-14" />
              <div className="font-semibold border-t border-black inline-block pt-1 pl-8">Manajer Proyek</div>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset Absensi Harian"
        itemName={formatLongDateID(selectedDate)}
        description="Seluruh catatan hadir, izin, alpha, lembur, dan keterangan pada tanggal ini akan dikosongkan."
        confirmLabel="Reset Tanggal Ini"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          onClearDateLogs(selectedDate);
          onNotify(`Absensi ${formatLongDateID(selectedDate)} direset.`, 'warning');
          setConfirmResetOpen(false);
        }}
      />

      {crud.modals}
    </div>
  );
}
