import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { AttendanceLog, Project, WageType } from '../../types';
import { exportToCsv, formatNumberID, formatRupiah } from '../../utils/format';
import {
  computeOvertimeRate,
  computeWorkerPeriodStats,
  DEFAULT_MONTHLY_DAYS,
  formatLongDateID,
  formatMonthLabelID,
  formatShortDateID,
  getDivisiOptions,
  getMonthDateRange,
  getMonthKey,
  getTodayIsoWib,
  getWorkerDailyEquivalent,
  getWorkerMonthlyWage,
  getWorkerWageType,
  OvertimeMode,
  PayrollAdjustment,
  PayrollWorkerSummary,
  shiftIsoDate,
} from '../../utils/workforce';
import { Modal } from '../Modal';
import { useWorkerCrud, WorkerCrudProps } from './ManpowerView';

interface PayrollViewProps extends WorkerCrudProps {
  attendanceLogs: AttendanceLog[];
  project?: Project;
}

type PeriodMode = 'monthly' | 'weekly' | 'daily';

const ADJ_STORAGE_PREFIX = 'kas_payroll_adj_v1';

function loadAdjustments(storageKey: string): Record<string, PayrollAdjustment> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, PayrollAdjustment>) : {};
  } catch {
    return {};
  }
}

export function PayrollView({
  workers,
  attendanceLogs,
  categories,
  onAddCategory,
  project,
  onAddWorker,
  onUpdateWorker,
  onDeleteWorker,
  onNotify,
}: PayrollViewProps) {
  const todayIso = useMemo(() => getTodayIsoWib(), []);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getMonthKey(todayIso));
  const [weekStart, setWeekStart] = useState<string>(() => shiftIsoDate(todayIso, -6));
  const [weekEnd, setWeekEnd] = useState<string>(todayIso);
  const [selectedDay, setSelectedDay] = useState<string>(todayIso);

  const [otMode, setOtMode] = useState<OvertimeMode>('auto');
  const [otMultiplier, setOtMultiplier] = useState<number>(1.5);
  const [otFlatRate, setOtFlatRate] = useState<number>(25000);

  const [search, setSearch] = useState('');
  const [divisiFilter, setDivisiFilter] = useState<string>('ALL');
  const [wageFilter, setWageFilter] = useState<'ALL' | WageType>('ALL');
  const [payFilter, setPayFilter] = useState<'ALL' | 'paid' | 'unpaid'>('ALL');
  const [slipTarget, setSlipTarget] = useState<PayrollWorkerSummary | null>(null);
  const [copiedSlip, setCopiedSlip] = useState(false);

  const crud = useWorkerCrud({
    workers,
    categories,
    onAddCategory,
    onAddWorker,
    onUpdateWorker,
    onDeleteWorker,
    onNotify,
  });

  const periodRange = useMemo(() => {
    if (periodMode === 'monthly') {
      const { start, end } = getMonthDateRange(selectedMonth);
      return {
        start,
        end,
        key: `M-${selectedMonth}`,
        label: formatMonthLabelID(selectedMonth),
        allowFallback: true,
      };
    }
    if (periodMode === 'weekly') {
      const start = weekStart <= weekEnd ? weekStart : weekEnd;
      const end = weekStart <= weekEnd ? weekEnd : weekStart;
      return {
        start,
        end,
        key: `W-${start}_${end}`,
        label: `${formatShortDateID(start)} s/d ${formatShortDateID(end)}`,
        allowFallback: false,
      };
    }
    return {
      start: selectedDay,
      end: selectedDay,
      key: `D-${selectedDay}`,
      label: formatLongDateID(selectedDay),
      allowFallback: false,
    };
  }, [periodMode, selectedMonth, weekStart, weekEnd, selectedDay]);

  const storageKey = `${ADJ_STORAGE_PREFIX}:${project?.id ?? 'default'}:${periodRange.key}`;
  const [adjustments, setAdjustments] = useState<Record<string, PayrollAdjustment>>(() =>
    loadAdjustments(storageKey),
  );

  useEffect(() => {
    setAdjustments(loadAdjustments(storageKey));
  }, [storageKey]);

  const updateAdjustment = (workerId: string, patch: Partial<PayrollAdjustment>) => {
    setAdjustments((prev) => {
      const existing = prev[workerId] ?? { bonus: 0, kasbon: 0, paid: false, catatan: '' };
      const next = {
        ...prev,
        [workerId]: { ...existing, ...patch },
      };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Abaikan error penyimpanan lokal
      }
      return next;
    });
  };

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

  const summaries = useMemo<PayrollWorkerSummary[]>(() => {
    return workers.map((w) => {
      const tipeUpah = getWorkerWageType(w);
      const isBulanan = tipeUpah === 'Bulanan';
      const upahBulanan = isBulanan ? getWorkerMonthlyWage(w) : 0;
      const dailyEquivalent = getWorkerDailyEquivalent(w);
      const stats = computeWorkerPeriodStats(
        w,
        attendanceLogs,
        periodRange.start,
        periodRange.end,
        periodRange.allowFallback,
      );
      const adj = adjustments[w.id] ?? { bonus: 0, kasbon: 0, paid: false, catatan: '' };
      const tarifLemburPerJam = computeOvertimeRate(dailyEquivalent, otMode, otMultiplier, otFlatRate);
      // Bulanan: gaji pokok penuh pada periode Bulanan; prorata (÷25 hr) pada periode Mingguan/Harian
      const gajiPokok = isBulanan
        ? periodMode === 'monthly'
          ? upahBulanan
          : Math.round((upahBulanan / DEFAULT_MONTHLY_DAYS) * stats.hadir)
        : Math.round(stats.hadir * w.upahHarian);
      const upahLembur = Math.round(stats.lemburJam * tarifLemburPerJam);
      const bonus = Math.max(0, Math.round(Number(adj.bonus) || 0));
      const kasbon = Math.max(0, Math.round(Number(adj.kasbon) || 0));
      const totalBersih = gajiPokok + upahLembur + bonus - kasbon;
      return {
        worker: w,
        tipeUpah,
        upahBulanan,
        dailyEquivalent,
        source: stats.source,
        hadir: stats.hadir,
        izin: stats.izin,
        alpha: stats.alpha,
        lemburJam: stats.lemburJam,
        tarifLemburPerJam,
        gajiPokok,
        upahLembur,
        bonus,
        kasbon,
        totalBersih,
        paid: Boolean(adj.paid),
        catatanPembayaran: adj.catatan ?? '',
      };
    });
  }, [workers, attendanceLogs, periodRange, periodMode, adjustments, otMode, otMultiplier, otFlatRate]);

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summaries.filter((row) => {
      const matchDiv = divisiFilter === 'ALL' || row.worker.divisi === divisiFilter;
      const matchWage = wageFilter === 'ALL' || row.tipeUpah === wageFilter;
      const matchPay =
        payFilter === 'ALL' || (payFilter === 'paid' ? row.paid : !row.paid);
      const matchQ =
        !q ||
        row.worker.nama.toLowerCase().includes(q) ||
        row.worker.jabatan.toLowerCase().includes(q) ||
        row.worker.nip.toLowerCase().includes(q);
      return matchDiv && matchWage && matchPay && matchQ;
    });
  }, [summaries, divisiFilter, wageFilter, payFilter, search]);

  const totals = useMemo(() => {
    return summaries.reduce(
      (acc, r) => ({
        gajiPokok: acc.gajiPokok + r.gajiPokok,
        upahLembur: acc.upahLembur + r.upahLembur,
        bonus: acc.bonus + r.bonus,
        kasbon: acc.kasbon + r.kasbon,
        totalBersih: acc.totalBersih + r.totalBersih,
        paidCount: acc.paidCount + (r.paid ? 1 : 0),
        paidAmount: acc.paidAmount + (r.paid ? r.totalBersih : 0),
        manualCount: acc.manualCount + (r.tipeUpah === 'Harian' && r.source === 'manual' && r.hadir > 0 ? 1 : 0),
      }),
      {
        gajiPokok: 0,
        upahLembur: 0,
        bonus: 0,
        kasbon: 0,
        totalBersih: 0,
        paidCount: 0,
        paidAmount: 0,
        manualCount: 0,
      },
    );
  }, [summaries]);

  const handleMarkAllPaid = (paidValue: boolean) => {
    const next: Record<string, PayrollAdjustment> = { ...adjustments };
    for (const r of filteredSummaries) {
      const cur = next[r.worker.id] ?? { bonus: 0, kasbon: 0, paid: false, catatan: '' };
      next[r.worker.id] = { ...cur, paid: paidValue };
    }
    setAdjustments(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Abaikan
    }
    onNotify(
      paidValue
        ? `${filteredSummaries.length} personel ditandai Sudah Dibayar.`
        : `Status pembayaran direset menjadi Belum Dibayar.`,
      paidValue ? 'success' : 'info',
    );
  };

  const handleExportCsv = () => {
    const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');
    exportToCsv(
      `Payroll-${label}-${periodRange.key}.csv`,
      [
        'NIP',
        'Nama',
        'Jabatan',
        'Divisi',
        'Skema Upah',
        'Upah Harian',
        'Gaji Bulanan',
        'Hadir (Hr)',
        'Lembur (Jam)',
        'Gaji Pokok',
        'Upah Lembur',
        'Bonus/Tunjangan',
        'Kasbon/Potongan',
        'Total Bersih (THP)',
        'Status Bayar',
        'Sumber Data',
      ],
      filteredSummaries.map((r) => [
        r.worker.nip,
        r.worker.nama,
        r.worker.jabatan,
        r.worker.divisi,
        r.tipeUpah,
        r.tipeUpah === 'Harian' ? r.worker.upahHarian : 0,
        r.tipeUpah === 'Bulanan' ? r.upahBulanan : 0,
        r.hadir,
        r.lemburJam,
        r.gajiPokok,
        r.upahLembur,
        r.bonus,
        r.kasbon,
        r.totalBersih,
        r.paid ? 'Dibayar' : 'Belum Dibayar',
        r.source === 'logs' ? 'Log Absensi' : 'Data Manual',
      ]),
    );
    onNotify('Rekap payroll CSV berhasil diunduh.');
  };

  const handleExportExcel = () => {
    const headers = [
      'No',
      'NIP',
      'Nama Personel',
      'Jabatan',
      'Divisi',
      'Skema',
      'Tarif Dasar',
      'Hadir',
      'OT (Jam)',
      'Tarif OT / Jam',
      'Gaji Pokok',
      'Upah Lembur',
      'Bonus / Tunjangan',
      'Kasbon / Potongan',
      'Total Bersih (THP)',
      'Status Bayar',
    ];
    const rows = filteredSummaries.map((r, idx) => [
      idx + 1,
      r.worker.nip,
      r.worker.nama,
      r.worker.jabatan,
      r.worker.divisi,
      r.tipeUpah,
      r.tipeUpah === 'Bulanan' ? r.upahBulanan : r.worker.upahHarian,
      r.hadir,
      r.lemburJam,
      r.tarifLemburPerJam,
      r.gajiPokok,
      r.upahLembur,
      r.bonus,
      r.kasbon,
      r.totalBersih,
      r.paid ? 'Dibayar' : 'Belum Dibayar',
    ]);
    const totalRow = [
      '',
      '',
      'TOTAL',
      '',
      '',
      '',
      '',
      filteredSummaries.reduce((s, r) => s + r.hadir, 0),
      filteredSummaries.reduce((s, r) => s + r.lemburJam, 0),
      '',
      filteredSummaries.reduce((s, r) => s + r.gajiPokok, 0),
      filteredSummaries.reduce((s, r) => s + r.upahLembur, 0),
      filteredSummaries.reduce((s, r) => s + r.bonus, 0),
      filteredSummaries.reduce((s, r) => s + r.kasbon, 0),
      filteredSummaries.reduce((s, r) => s + r.totalBersih, 0),
      `${filteredSummaries.filter((r) => r.paid).length}/${filteredSummaries.length} Lunas`,
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [`REKAP PAYROLL & UPAH — CV KURNIA AGUNG SENTOSA`],
      [`Proyek: ${project?.nama ?? '-'}`],
      [`Periode: ${periodRange.label}`],
      [],
      headers,
      ...rows,
      totalRow,
    ]);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 12 },
      { wch: 24 },
      { wch: 18 },
      { wch: 14 },
      { wch: 10 },
      { wch: 14 },
      { wch: 8 },
      { wch: 10 },
      { wch: 14 },
      { wch: 15 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
      { wch: 18 },
      { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Payroll');
    const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');
    XLSX.writeFile(wb, `Payroll-${label}-${periodRange.key}.xlsx`);
    onNotify(`Rekap Payroll Excel (${periodRange.label}) berhasil diunduh.`);
  };

  const handleCopySlipWa = (row: PayrollWorkerSummary) => {
    const pokokLine =
      row.tipeUpah === 'Bulanan'
        ? periodMode === 'monthly'
          ? `Gaji Pokok (Bulanan): ${formatRupiah(row.gajiPokok)}`
          : `Gaji Pokok (Prorata ${row.hadir} hr × ${formatRupiah(row.dailyEquivalent)}): ${formatRupiah(row.gajiPokok)}`
        : `Gaji Pokok (${row.hadir} hr × ${formatRupiah(row.worker.upahHarian)}): ${formatRupiah(row.gajiPokok)}`;
    const lines = [
      `*SLIP UPAH / GAJI — CV KURNIA AGUNG SENTOSA*`,
      `Proyek: ${project?.nama ?? '-'}`,
      `Periode: ${periodRange.label}`,
      `────────────────────`,
      `Nama: ${row.worker.nama} (${row.worker.nip})`,
      `Jabatan: ${row.worker.jabatan} · ${row.worker.divisi} (${row.tipeUpah})`,
      `Kehadiran: ${row.hadir} hari · Lembur: ${formatNumberID(row.lemburJam, 1)} jam`,
      `────────────────────`,
      pokokLine,
      `Upah Lembur (${formatNumberID(row.lemburJam, 1)} × ${formatRupiah(row.tarifLemburPerJam)}): ${formatRupiah(row.upahLembur)}`,
      row.bonus > 0 ? `Bonus / Tunjangan: +${formatRupiah(row.bonus)}` : null,
      row.kasbon > 0 ? `Kasbon / Potongan: -${formatRupiah(row.kasbon)}` : null,
      `────────────────────`,
      `*TOTAL DITERIMA (THP): ${formatRupiah(row.totalBersih)}*`,
      `Status: ${row.paid ? 'LUNAS / DIBAYAR' : 'BELUM DIBAYAR'}`,
    ].filter(Boolean);
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => undefined);
    setCopiedSlip(true);
    onNotify(`Slip gaji ${row.worker.nama} disalin untuk WhatsApp.`, 'info');
    window.setTimeout(() => setCopiedSlip(false), 2000);
  };

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Formal Print Header (rekap mode when slip modal is closed) */}
      {!slipTarget && (
        <div className="hidden print:block text-black border-b-2 border-black pb-3 mb-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-base font-bold uppercase">CV Kurnia Agung Sentosa</div>
              <div className="text-sm font-semibold mt-0.5">DAFTAR PEMBAYARAN UPAH / PAYROLL TENAGA KERJA</div>
              <div className="text-xs mt-0.5">
                Proyek: {project?.nama ?? '-'} {project?.lokasi ? `(${project.lokasi})` : ''}
              </div>
            </div>
            <div className="text-right text-xs">
              <div>Periode: {periodRange.label}</div>
              <div>Total Personel: {filteredSummaries.length} orang</div>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Payroll &amp; Slip Gaji</h1>
          <p className="text-sm text-slate-400 mt-1">
            Perhitungan otomatis dari Absensi Harian, tarif lembur, bonus/tunjangan, kasbon, hingga slip gaji cetak.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-amber-400/60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" /> Cetak Rekap
          </button>
          <button
            type="button"
            onClick={crud.openAdd}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Personel
          </button>
        </div>
      </div>

      {/* Period & Overtime Formula Bar */}
      <div className="kas-card rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 print:hidden">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
            {([
              { id: 'monthly', label: 'Bulanan' },
              { id: 'weekly', label: 'Mingguan' },
              { id: 'daily', label: 'Harian' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodMode(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  periodMode === opt.id
                    ? 'bg-[#E8831A] text-[#110C04] font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {periodMode === 'monthly' && (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
            />
          )}
          {periodMode === 'weekly' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="date"
                value={weekStart}
                onChange={(e) => e.target.value && setWeekStart(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                value={weekEnd}
                onChange={(e) => e.target.value && setWeekEnd(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          )}
          {periodMode === 'daily' && (
            <input
              type="date"
              value={selectedDay}
              onChange={(e) => e.target.value && setSelectedDay(e.target.value)}
              className="h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
            />
          )}
        </div>

        {/* Overtime Rate Formula */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 text-slate-400">
            <Clock className="w-3.5 h-3.5 text-amber-400" /> Tarif Lembur:
          </span>
          <select
            value={otMode}
            onChange={(e) => setOtMode(e.target.value as OvertimeMode)}
            className="h-8 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
          >
            <option value="auto" className="bg-[#081526]">Otomatis (Upah / 7 × Pengali)</option>
            <option value="flat" className="bg-[#081526]">Tarif Tetap (Rp / Jam)</option>
          </select>
          {otMode === 'auto' ? (
            <div className="inline-flex items-center gap-1">
              <input
                type="number"
                min={0.5}
                max={4}
                step={0.1}
                value={otMultiplier}
                onChange={(e) => setOtMultiplier(Math.max(0.5, Number(e.target.value) || 1.5))}
                className="w-16 h-8 px-2 text-center rounded-lg bg-[#081322] border border-[#1E3552] font-mono text-xs text-amber-300 focus:outline-none focus:border-[#E8831A]"
              />
              <span className="text-slate-400">×</span>
            </div>
          ) : (
            <input
              type="text"
              inputMode="numeric"
              value={String(otFlatRate)}
              onChange={(e) => setOtFlatRate(Number(e.target.value.replace(/\D/g, '')) || 0)}
              className="w-24 h-8 px-2 text-right rounded-lg bg-[#081322] border border-[#1E3552] font-mono text-xs text-amber-300 focus:outline-none focus:border-[#E8831A]"
            />
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 print:hidden">
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Payroll Bersih</span>
            <Wallet className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums mt-1.5">
            {formatRupiah(totals.totalBersih)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 truncate">
            Periode: {periodRange.label}
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="text-xs text-slate-400">Gaji Pokok &amp; Lembur</div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1.5">
            {formatRupiah(totals.gajiPokok + totals.upahLembur)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Pokok {formatRupiah(totals.gajiPokok)} · OT {formatRupiah(totals.upahLembur)}
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="text-xs text-slate-400">Bonus / Kasbon</div>
          <div className="font-mono text-xl font-bold text-amber-400 tabular-nums mt-1.5">
            {formatRupiah(totals.bonus - totals.kasbon)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Bonus +{formatRupiah(totals.bonus)} · Kasbon -{formatRupiah(totals.kasbon)}
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="text-xs text-slate-400">Status Pembayaran</div>
          <div className="font-mono text-xl font-bold text-sky-400 tabular-nums mt-1.5">
            {totals.paidCount} / {summaries.length} Lunas
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Terbayar: {formatRupiah(totals.paidAmount)}
          </div>
        </div>
      </div>

      {totals.manualCount > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 print:hidden">
          {totals.manualCount} personel belum memiliki Log Absensi di bulan ini, sehingga perhitungan sementara memakai data manual Hari Kerja &amp; Jam Lembur pada profil Manpower.
        </div>
      )}

      {/* Search, Filters & Bulk Pay */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIP, jabatan..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>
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
            value={wageFilter}
            onChange={(e) => setWageFilter(e.target.value as 'ALL' | WageType)}
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
          >
            <option value="ALL" className="bg-[#081526]">Semua Skema Upah</option>
            <option value="Harian" className="bg-[#081526]">Harian</option>
            <option value="Bulanan" className="bg-[#081526]">Bulanan</option>
          </select>
          <select
            value={payFilter}
            onChange={(e) => setPayFilter(e.target.value as 'ALL' | 'paid' | 'unpaid')}
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
          >
            <option value="ALL" className="bg-[#081526]">Semua Status Bayar</option>
            <option value="unpaid" className="bg-[#081526]">Belum Dibayar</option>
            <option value="paid" className="bg-[#081526]">Sudah Dibayar</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleMarkAllPaid(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap shrink-0"
          >
            <CheckCheck className="w-3.5 h-3.5" /> Tandai Semua Dibayar
          </button>
          <button
            type="button"
            onClick={() => handleMarkAllPaid(false)}
            className="h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            Reset Bayar
          </button>
        </div>
      </div>

      {/* Payroll Table */}
      <div className={`kas-card rounded-xl overflow-hidden print:border print:border-black print:bg-white ${slipTarget ? 'print:hidden' : ''}`}>
        <div className="overflow-x-auto max-h-[560px] print:max-h-none">
          <table className="w-full text-left border-collapse min-w-[1080px] text-[12px] print:text-[10px] print:min-w-0 print:text-black">
            <thead className="sticky top-0 bg-[#081424] z-10 print:bg-slate-200">
              <tr className="border-b border-[#1B2F4A] text-[11px] font-medium text-slate-400 print:border-black print:text-black">
                <th className="py-3 px-3">Personel</th>
                <th className="py-3 px-2.5 text-right">Tarif Dasar</th>
                <th className="py-3 px-2.5 text-center">Hadir / OT</th>
                <th className="py-3 px-2.5 text-right">Gaji Pokok</th>
                <th className="py-3 px-2.5 text-right">Lembur</th>
                <th className="py-3 px-2.5 text-right w-28">Bonus (Rp)</th>
                <th className="py-3 px-2.5 text-right w-28">Kasbon (Rp)</th>
                <th className="py-3 px-3 text-right">Total Bersih</th>
                <th className="py-3 px-2.5 text-center print:hidden">Status</th>
                <th className="hidden print:table-cell py-3 px-3 text-center w-28">Tanda Tangan</th>
                <th className="py-3 px-3 text-right w-32 print:hidden">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152842] print:divide-slate-400">
              {filteredSummaries.map((row) => (
                <tr key={row.worker.id} className="hover:bg-[#102038] transition-colors">
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-white print:text-black">{row.worker.nama}</div>
                    <div className="text-[10.5px] text-slate-400 print:text-slate-700">
                      <span className="font-mono text-amber-400/90 print:text-black">{row.worker.nip}</span> · {row.worker.jabatan} ·{' '}
                      <span className={row.tipeUpah === 'Bulanan' ? 'text-sky-400 print:text-black' : 'text-emerald-400 print:text-black'}>
                        {row.tipeUpah}
                      </span>
                      {row.tipeUpah === 'Harian' && row.source === 'manual' && row.hadir > 0 && (
                        <span className="ml-1.5 text-amber-300/90 print:hidden">(Manual)</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap print:text-black">
                    {row.tipeUpah === 'Bulanan' ? (
                      <div>
                        <span className="text-sky-300 print:text-black">{formatRupiah(row.upahBulanan)}</span>
                        <div className="text-[10px] text-slate-400 print:text-slate-700">/ bulan</div>
                      </div>
                    ) : (
                      <div>
                        <span>{formatRupiah(row.worker.upahHarian)}</span>
                        <div className="text-[10px] text-slate-400 print:text-slate-700">/ hari</div>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-slate-200 whitespace-nowrap print:text-black">
                    {formatNumberID(row.hadir, 0)} hr
                    <div className="text-[10px] text-sky-300 print:text-slate-700">
                      {formatNumberID(row.lemburJam, 1)} j OT
                    </div>
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap print:text-black">
                    {formatRupiah(row.gajiPokok)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-sky-300 whitespace-nowrap print:text-black">
                    {formatRupiah(row.upahLembur)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={row.bonus === 0 ? '' : String(row.bonus)}
                      placeholder="0"
                      onChange={(e) => {
                        const val = Number(e.target.value.replace(/\D/g, '')) || 0;
                        updateAdjustment(row.worker.id, { bonus: val });
                      }}
                      className="w-24 h-8 px-2 text-right rounded-md bg-[#081322] border border-[#1E3552] font-mono text-xs text-emerald-300 tabular-nums placeholder:text-slate-600 focus:outline-none focus:border-emerald-400 print:border-0 print:bg-transparent print:text-black"
                      aria-label={`Bonus ${row.worker.nama}`}
                    />
                  </td>
                  <td className="py-2.5 px-2.5 text-right">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={row.kasbon === 0 ? '' : String(row.kasbon)}
                      placeholder="0"
                      onChange={(e) => {
                        const val = Number(e.target.value.replace(/\D/g, '')) || 0;
                        updateAdjustment(row.worker.id, { kasbon: val });
                      }}
                      className="w-24 h-8 px-2 text-right rounded-md bg-[#081322] border border-[#1E3552] font-mono text-xs text-rose-300 tabular-nums placeholder:text-slate-600 focus:outline-none focus:border-rose-400 print:border-0 print:bg-transparent print:text-black"
                      aria-label={`Kasbon ${row.worker.nama}`}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-emerald-400 whitespace-nowrap print:text-black">
                    {formatRupiah(row.totalBersih)}
                  </td>
                  <td className="py-2.5 px-2.5 text-center print:hidden">
                    <button
                      type="button"
                      onClick={() => updateAdjustment(row.worker.id, { paid: !row.paid })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                        row.paid
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-[#081322] text-slate-400 border border-[#1E3552] hover:border-amber-400/50 hover:text-amber-300'
                      }`}
                    >
                      {row.paid ? 'Dibayar' : 'Belum'}
                    </button>
                  </td>
                  <td className="hidden print:table-cell py-4 px-3 border-l border-slate-300 text-center text-[9px] text-slate-400">
                    ( . . . . . . . . )
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap print:hidden">
                    <button
                      type="button"
                      onClick={() => setSlipTarget(row)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-amber-300 hover:bg-amber-500/15 cursor-pointer"
                      title="Lihat & cetak Slip Gaji"
                    >
                      <FileText className="w-3.5 h-3.5" /> Slip
                    </button>
                    <button
                      type="button"
                      onClick={() => crud.openEdit(row.worker)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                      aria-label={`Edit ${row.worker.nama}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => crud.setDeleteTarget(row.worker)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      aria-label={`Hapus ${row.worker.nama}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredSummaries.length > 0 && (
                <tr className="bg-[#081424] font-semibold border-t border-[#1E3552] print:bg-slate-100 print:border-black">
                  <td className="py-3 px-3 text-white print:text-black" colSpan={3}>
                    TOTAL ({filteredSummaries.length} Personel)
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-white print:text-black">
                    {formatRupiah(filteredSummaries.reduce((s, r) => s + r.gajiPokok, 0))}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-sky-300 print:text-black">
                    {formatRupiah(filteredSummaries.reduce((s, r) => s + r.upahLembur, 0))}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-emerald-300 print:text-black">
                    {formatRupiah(filteredSummaries.reduce((s, r) => s + r.bonus, 0))}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-rose-300 print:text-black">
                    {formatRupiah(filteredSummaries.reduce((s, r) => s + r.kasbon, 0))}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-400 text-[13px] print:text-black">
                    {formatRupiah(filteredSummaries.reduce((s, r) => s + r.totalBersih, 0))}
                  </td>
                  <td className="py-3 px-2.5 text-center text-[11px] text-slate-400 print:hidden" colSpan={2}>
                    {filteredSummaries.filter((r) => r.paid).length} lunas
                  </td>
                  <td className="hidden print:table-cell" />
                </tr>
              )}
              {filteredSummaries.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-400 text-xs">
                    Tidak ada data penerima payroll yang sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {!slipTarget && (
        <div className="hidden print:grid grid-cols-3 gap-6 mt-8 text-xs text-black text-center">
          <div>
            <div>Disusun Oleh,</div>
            <div className="h-14" />
            <div className="font-semibold border-t border-black pt-1">Admin / Keuangan</div>
          </div>
          <div>
            <div>Diperiksa Oleh,</div>
            <div className="h-14" />
            <div className="font-semibold border-t border-black pt-1">Manajer Proyek</div>
          </div>
          <div>
            <div>Disetujui Oleh,</div>
            <div className="h-14" />
            <div className="font-semibold border-t border-black pt-1">Direktur CV KAS</div>
          </div>
        </div>
      )}

      {/* Printable Slip Gaji Modal */}
      <Modal
        open={Boolean(slipTarget)}
        onClose={() => setSlipTarget(null)}
        title="Slip Gaji / Upah Resmi"
        maxWidth="max-w-lg"
      >
        {slipTarget && (
          <div className="space-y-4">
            <div className="rounded-xl bg-white text-slate-900 p-5 space-y-4 print:rounded-none print:p-2">
              <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-2">
                <div>
                  <div className="font-display font-bold text-base uppercase tracking-wide">
                    CV Kurnia Agung Sentosa
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {project?.nama ?? 'Manajemen Tenaga Kerja Proyek'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase text-amber-700">Slip Upah</div>
                  <div className="text-[11px] text-slate-600">{periodRange.label}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 text-xs">
                <div>
                  <span className="text-slate-500">Nama:</span>{' '}
                  <strong className="text-slate-900">{slipTarget.worker.nama}</strong>
                </div>
                <div>
                  <span className="text-slate-500">NIP:</span>{' '}
                  <span className="font-mono font-semibold">{slipTarget.worker.nip}</span>
                </div>
                <div>
                  <span className="text-slate-500">Jabatan:</span>{' '}
                  <span>{slipTarget.worker.jabatan}</span>
                </div>
                <div>
                  <span className="text-slate-500">Divisi:</span>{' '}
                  <span>{slipTarget.worker.divisi}</span>
                </div>
                <div>
                  <span className="text-slate-500">Kehadiran:</span>{' '}
                  <span className="font-mono font-semibold">{slipTarget.hadir} hari</span>
                </div>
                <div>
                  <span className="text-slate-500">Lembur:</span>{' '}
                  <span className="font-mono font-semibold">{formatNumberID(slipTarget.lemburJam, 1)} jam</span>
                </div>
              </div>

              <div className="border-t border-b border-slate-300 py-3 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-700 uppercase text-[10.5px] mb-1">Pendapatan</div>
                <div className="flex justify-between gap-2">
                  <span>
                    {slipTarget.tipeUpah === 'Bulanan'
                      ? periodMode === 'monthly'
                        ? 'Gaji Pokok (Bulanan)'
                        : `Gaji Pokok (Prorata ${slipTarget.hadir} hr × ${formatRupiah(slipTarget.dailyEquivalent)})`
                      : `Gaji Pokok (${slipTarget.hadir} hr × ${formatRupiah(slipTarget.worker.upahHarian)})`}
                  </span>
                  <span className="font-mono tabular-nums">{formatRupiah(slipTarget.gajiPokok)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Upah Lembur ({formatNumberID(slipTarget.lemburJam, 1)} j × {formatRupiah(slipTarget.tarifLemburPerJam)})</span>
                  <span className="font-mono tabular-nums">{formatRupiah(slipTarget.upahLembur)}</span>
                </div>
                {slipTarget.bonus > 0 && (
                  <div className="flex justify-between gap-2 text-emerald-700">
                    <span>Bonus / Tunjangan</span>
                    <span className="font-mono tabular-nums">+{formatRupiah(slipTarget.bonus)}</span>
                  </div>
                )}

                <div className="font-semibold text-slate-700 uppercase text-[10.5px] pt-2 mb-1">Potongan</div>
                <div className="flex justify-between gap-2 text-rose-700">
                  <span>Kasbon / Potongan</span>
                  <span className="font-mono tabular-nums">-{formatRupiah(slipTarget.kasbon)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between bg-slate-100 rounded-lg px-3.5 py-2.5">
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-600">Total Diterima (THP)</div>
                  <div className="text-[10.5px] text-slate-500">
                    Status: {slipTarget.paid ? 'LUNAS / DIBAYAR' : 'BELUM DIBAYAR'}
                  </div>
                </div>
                <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatRupiah(slipTarget.totalBersih)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6 pt-3 text-center text-[11px] text-slate-600">
                <div>
                  <div>Penerima,</div>
                  <div className="h-12" />
                  <div className="font-semibold text-slate-900 border-t border-slate-400 pt-1">
                    {slipTarget.worker.nama}
                  </div>
                </div>
                <div>
                  <div>Disetujui Oleh,</div>
                  <div className="h-12" />
                  <div className="font-semibold text-slate-900 border-t border-slate-400 pt-1">
                    CV Kurnia Agung Sentosa
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => handleCopySlipWa(slipTarget)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
              >
                {copiedSlip ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Salin Slip WA
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak Slip
              </button>
            </div>
          </div>
        )}
      </Modal>

      {crud.modals}
    </div>
  );
}
