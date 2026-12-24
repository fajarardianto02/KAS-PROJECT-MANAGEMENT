import { Worker } from '../types';
import { getWorkerDailyEquivalent, getWorkerMonthlyWage, getWorkerWageType } from './workforce';

export type PaymentMethod = 'Transfer Bank' | 'Tunai' | 'Giro / Cek' | 'QRIS' | 'Virtual Account';

export interface FinanceEntryMeta {
  pihak?: string;
  metodePembayaran?: PaymentMethod;
  rekening?: string;
  catatan?: string;
}

const META_STORAGE_PREFIX = 'kas_finance_meta_v1';

export const PAYMENT_METHODS: PaymentMethod[] = [
  'Transfer Bank',
  'Tunai',
  'Giro / Cek',
  'QRIS',
  'Virtual Account',
];

export const REKENING_PRESETS = [
  'Bank Mandiri - Operasional',
  'Bank BCA - Proyek',
  'Bank BRI - Utama',
  'Kas Kecil Proyek',
  'Kas Kantor Pusat',
];

export const FINANCE_STANDARD_CATEGORIES = [
  'Termin',
  'Operasional',
  'Material',
  'Tenaga Kerja',
  'Sewa Alat',
  'Subkontraktor',
  'Pajak & Admin',
] as const;

export function loadFinanceMetaMap(projectId?: string | null): Record<string, FinanceEntryMeta> {
  try {
    const key = `${META_STORAGE_PREFIX}:${projectId ?? 'default'}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, FinanceEntryMeta>) : {};
  } catch {
    return {};
  }
}

export function saveFinanceMetaMap(
  projectId: string | null | undefined,
  map: Record<string, FinanceEntryMeta>,
): void {
  try {
    const key = `${META_STORAGE_PREFIX}:${projectId ?? 'default'}`;
    window.localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // Abaikan kegagalan localStorage
  }
}

export function getMonthLabelID(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return monthKey;
  const date = new Date(y, m - 1, 1);
  return new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric' }).format(date);
}

const SATUAN = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function terbilangCore(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num < 12) return SATUAN[num];
  if (num < 20) return `${terbilangCore(num - 10)} Belas`;
  if (num < 100) {
    const rest = num % 10;
    return `${terbilangCore(Math.floor(num / 10))} Puluh${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (num < 200) {
    const rest = num - 100;
    return `Seratus${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (num < 1000) {
    const rest = num % 100;
    return `${terbilangCore(Math.floor(num / 100))} Ratus${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (num < 2000) {
    const rest = num - 1000;
    return `Seribu${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (num < 1_000_000) {
    const rest = num % 1000;
    return `${terbilangCore(Math.floor(num / 1000))} Ribu${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (num < 1_000_000_000) {
    const rest = num % 1_000_000;
    return `${terbilangCore(Math.floor(num / 1_000_000))} Juta${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  if (num < 1_000_000_000_000) {
    const rest = num % 1_000_000_000;
    return `${terbilangCore(Math.floor(num / 1_000_000_000))} Miliar${rest ? ` ${terbilangCore(rest)}` : ''}`;
  }
  const rest = num % 1_000_000_000_000;
  return `${terbilangCore(Math.floor(num / 1_000_000_000_000))} Triliun${rest ? ` ${terbilangCore(rest)}` : ''}`;
}

export function terbilangRupiah(amount: number): string {
  const rounded = Math.round(amount);
  if (!Number.isFinite(rounded) || rounded === 0) return 'Nol Rupiah';
  const prefix = rounded < 0 ? 'Minus ' : '';
  return `${prefix}${terbilangCore(rounded)} Rupiah`;
}

export function estimateMonthlyPayrollTotal(workers: Worker[]): {
  harianTotal: number;
  bulananTotal: number;
  total: number;
  harianCount: number;
  bulananCount: number;
} {
  let harianTotal = 0;
  let bulananTotal = 0;
  let harianCount = 0;
  let bulananCount = 0;

  for (const w of workers) {
    if (getWorkerWageType(w) === 'Bulanan') {
      bulananCount += 1;
      bulananTotal += getWorkerMonthlyWage(w);
    } else {
      harianCount += 1;
      const days = w.hariKerjaBulanIni > 0 ? w.hariKerjaBulanIni : 25;
      const base = getWorkerDailyEquivalent(w) * days;
      const overtime = Math.round((getWorkerDailyEquivalent(w) / 8) * 1.5 * Math.max(0, w.lemburJam || 0));
      harianTotal += base + overtime;
    }
  }

  return {
    harianTotal,
    bulananTotal,
    total: harianTotal + bulananTotal,
    harianCount,
    bulananCount,
  };
}
