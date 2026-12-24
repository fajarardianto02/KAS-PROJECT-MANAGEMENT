import { AttendanceLog, WageType, WorkCategory, Worker } from '../types';

export const DEFAULT_MONTHLY_DAYS = 25;
const WAGE_CFG_STORAGE_KEY = 'kas_worker_wage_cfg_v1';

export interface WorkerWageConfig {
  tipeUpah: WageType;
  upahBulanan: number;
}

export function loadWorkerWageConfigs(): Record<string, WorkerWageConfig> {
  try {
    const raw = window.localStorage.getItem(WAGE_CFG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, WorkerWageConfig>) : {};
  } catch {
    return {};
  }
}

export function saveWorkerWageConfig(workerId: string, config: WorkerWageConfig): void {
  const all = loadWorkerWageConfigs();
  all[workerId] = config;
  try {
    window.localStorage.setItem(WAGE_CFG_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Abaikan kegagalan localStorage
  }
}

export function removeWorkerWageConfig(workerId: string): void {
  const all = loadWorkerWageConfigs();
  if (!(workerId in all)) return;
  delete all[workerId];
  try {
    window.localStorage.setItem(WAGE_CFG_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Abaikan kegagalan localStorage
  }
}

export function mergeWorkerWageConfig(worker: Worker): Worker {
  const cfg = loadWorkerWageConfigs()[worker.id];
  if (cfg) {
    return {
      ...worker,
      tipeUpah: cfg.tipeUpah,
      upahBulanan:
        cfg.tipeUpah === 'Bulanan'
          ? Math.max(0, Math.round(cfg.upahBulanan))
          : worker.upahBulanan ?? 0,
    };
  }
  return {
    ...worker,
    tipeUpah: worker.tipeUpah ?? 'Harian',
    upahBulanan: worker.upahBulanan ?? 0,
  };
}

export function getWorkerWageType(worker: Worker): WageType {
  return worker.tipeUpah === 'Bulanan' ? 'Bulanan' : 'Harian';
}

export function getWorkerMonthlyWage(worker: Worker): number {
  if (getWorkerWageType(worker) === 'Bulanan') {
    if (worker.upahBulanan && worker.upahBulanan > 0) return Math.round(worker.upahBulanan);
    return Math.round((worker.upahHarian || 0) * DEFAULT_MONTHLY_DAYS);
  }
  return 0;
}

export function getWorkerDailyEquivalent(worker: Worker): number {
  if (getWorkerWageType(worker) === 'Bulanan') {
    return Math.round(getWorkerMonthlyWage(worker) / DEFAULT_MONTHLY_DAYS);
  }
  return Math.max(0, Math.round(worker.upahHarian || 0));
}

export const JABATAN_PRESETS: {
  label: string;
  defaultUpah: number;
  defaultTipeUpah: WageType;
  defaultDivisi: WorkCategory | 'Manajemen';
}[] = [
  { label: 'Mandor', defaultUpah: 220000, defaultTipeUpah: 'Harian', defaultDivisi: 'Manajemen' },
  { label: 'Kepala Tukang', defaultUpah: 200000, defaultTipeUpah: 'Harian', defaultDivisi: 'Struktur' },
  { label: 'Tukang Batu', defaultUpah: 175000, defaultTipeUpah: 'Harian', defaultDivisi: 'Struktur' },
  { label: 'Tukang Kayu', defaultUpah: 175000, defaultTipeUpah: 'Harian', defaultDivisi: 'Struktur' },
  { label: 'Tukang Besi', defaultUpah: 180000, defaultTipeUpah: 'Harian', defaultDivisi: 'Struktur' },
  { label: 'Tukang Cat', defaultUpah: 165000, defaultTipeUpah: 'Harian', defaultDivisi: 'Arsitektur' },
  { label: 'Tukang Keramik', defaultUpah: 180000, defaultTipeUpah: 'Harian', defaultDivisi: 'Arsitektur' },
  { label: 'Tukang Listrik', defaultUpah: 185000, defaultTipeUpah: 'Harian', defaultDivisi: 'MEP' },
  { label: 'Tukang Pipa / Plumber', defaultUpah: 180000, defaultTipeUpah: 'Harian', defaultDivisi: 'MEP' },
  { label: 'Operator Alat', defaultUpah: 225000, defaultTipeUpah: 'Harian', defaultDivisi: 'Pekerjaan Lain' },
  { label: 'Helper / Pekerja', defaultUpah: 140000, defaultTipeUpah: 'Harian', defaultDivisi: 'Pekerjaan Lain' },
  { label: 'Site Engineer', defaultUpah: 7000000, defaultTipeUpah: 'Bulanan', defaultDivisi: 'Manajemen' },
  { label: 'Safety Officer (K3)', defaultUpah: 6250000, defaultTipeUpah: 'Bulanan', defaultDivisi: 'Manajemen' },
  { label: 'Logistik & Gudang', defaultUpah: 4250000, defaultTipeUpah: 'Bulanan', defaultDivisi: 'Manajemen' },
];

export function getDivisiOptions(categories: WorkCategory[]): (WorkCategory | 'Manajemen')[] {
  const seen = new Set<string>();
  const list: (WorkCategory | 'Manajemen')[] = [];
  const push = (val: string) => {
    const cleaned = val.trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(cleaned);
  };
  push('Manajemen');
  for (const c of categories) push(c);
  return list;
}

export function getTodayIsoWib(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return getTodayIsoWib();
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function formatLongDateID(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatShortDateID(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function getMonthKey(iso: string): string {
  return iso.slice(0, 7); // YYYY-MM
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return getMonthKey(getTodayIsoWib());
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabelID(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function getDaysInMonth(monthKey: string): { day: number; iso: string; weekday: number; isWeekend: boolean; shortDay: string }[] {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return [];
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const shortDays = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  return Array.from({ length: total }, (_, idx) => {
    const day = idx + 1;
    const dt = new Date(Date.UTC(y, m - 1, day));
    const weekday = dt.getUTCDay();
    return {
      day,
      iso: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      weekday,
      isWeekend: weekday === 0,
      shortDay: shortDays[weekday],
    };
  });
}

export function getMonthDateRange(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return {
    start: `${y}-${mm}-01`,
    end: `${y}-${mm}-${String(total).padStart(2, '0')}`,
  };
}

export function normalizeWaPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8) return null;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

export function formatPhoneDisplay(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned || cleaned === '-') return '-';
  return cleaned;
}

export type OvertimeMode = 'auto' | 'flat';

export interface PayrollWorkerSummary {
  worker: Worker;
  tipeUpah: WageType;
  upahBulanan: number;
  dailyEquivalent: number;
  source: 'logs' | 'manual';
  hadir: number;
  izin: number;
  alpha: number;
  lemburJam: number;
  tarifLemburPerJam: number;
  gajiPokok: number;
  upahLembur: number;
  bonus: number;
  kasbon: number;
  totalBersih: number;
  paid: boolean;
  catatanPembayaran: string;
}

export interface PayrollAdjustment {
  bonus: number;
  kasbon: number;
  paid: boolean;
  catatan?: string;
}

export function computeWorkerPeriodStats(
  worker: Worker,
  logs: AttendanceLog[],
  startDate: string,
  endDate: string,
  allowManualFallback: boolean,
): { hadir: number; izin: number; alpha: number; lemburJam: number; source: 'logs' | 'manual' } {
  const matching = logs.filter(
    (l) => l.manpowerId === worker.id && l.tanggal >= startDate && l.tanggal <= endDate,
  );
  if (matching.length > 0) {
    let hadir = 0;
    let izin = 0;
    let alpha = 0;
    let lemburJam = 0;
    for (const l of matching) {
      if (l.status === 'Hadir') hadir += 1;
      else if (l.status === 'Izin') izin += 1;
      else if (l.status === 'Alpha') alpha += 1;
      lemburJam += Number(l.lemburJam) || 0;
    }
    return { hadir, izin, alpha, lemburJam, source: 'logs' };
  }
  if (allowManualFallback) {
    return {
      hadir: Math.max(0, Number(worker.hariKerjaBulanIni) || 0),
      izin: 0,
      alpha: 0,
      lemburJam: Math.max(0, Number(worker.lemburJam) || 0),
      source: 'manual',
    };
  }
  return { hadir: 0, izin: 0, alpha: 0, lemburJam: 0, source: 'logs' };
}

export function computeOvertimeRate(
  upahHarian: number,
  mode: OvertimeMode,
  multiplier: number,
  flatRate: number,
): number {
  if (mode === 'flat') return Math.max(0, Math.round(flatRate));
  return Math.max(0, Math.round((upahHarian / 7) * (multiplier > 0 ? multiplier : 1.5)));
}

export function getInitials(nama: string): string {
  const parts = nama.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function getAttendanceBadgeClass(status: string): string {
  if (status === 'Hadir') return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35';
  if (status === 'Izin') return 'bg-amber-500/15 text-amber-300 border border-amber-500/35';
  if (status === 'Alpha') return 'bg-rose-500/15 text-rose-300 border border-rose-500/35';
  return 'bg-slate-500/15 text-slate-300 border border-slate-500/30';
}

export function getAttendanceTextClass(status: string): string {
  if (status === 'Hadir') return 'text-emerald-400';
  if (status === 'Izin') return 'text-amber-400';
  if (status === 'Alpha') return 'text-rose-400';
  return 'text-slate-400';
}
