import {
  DeadlineItem,
  EquipmentItem,
  FinanceEntry,
  MaterialItem,
  MaterialRequestItem,
  NavRoute,
  NotificationItem,
  ProcurementOrder,
  ProjectTask,
} from '../types';
import { formatNumberID, formatRupiah } from './format';
import { formatShortDateID, getTodayIsoWib } from './workforce';

export const MATERIAL_REQUESTS_UPDATED_EVENT = 'kas:material-requests-updated';
const REQ_STORAGE_PREFIX = 'kas_material_requests_v1';
const READ_NOTIF_PREFIX = 'kas_read_notifications_v1';
const EVENT_NOTIF_PREFIX = 'kas_event_notifications_v1';
const MAX_EVENT_NOTIFICATIONS = 25;

export interface StoredEventNotification {
  id: string;
  judul: string;
  pesan: string;
  createdAt: string; // ISO string
  targetRoute: NavRoute;
  level: NonNullable<NotificationItem['level']>;
}

export function loadReadNotificationIds(userKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(`${READ_NOTIF_PREFIX}:${userKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveReadNotificationIds(userKey: string, ids: string[]): void {
  try {
    // Keep only the latest 300 IDs to avoid unbounded localStorage growth
    const trimmed = ids.slice(-300);
    window.localStorage.setItem(`${READ_NOTIF_PREFIX}:${userKey}`, JSON.stringify(trimmed));
  } catch {
    // Abaikan kegagalan localStorage
  }
}

export function loadEventNotifications(projectId: string | null): StoredEventNotification[] {
  try {
    const raw = window.localStorage.getItem(`${EVENT_NOTIF_PREFIX}:${projectId ?? 'default'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredEventNotification[]) : [];
  } catch {
    return [];
  }
}

export function saveEventNotifications(
  projectId: string | null,
  items: StoredEventNotification[],
): void {
  try {
    window.localStorage.setItem(
      `${EVENT_NOTIF_PREFIX}:${projectId ?? 'default'}`,
      JSON.stringify(items.slice(0, MAX_EVENT_NOTIFICATIONS)),
    );
  } catch {
    // Abaikan kegagalan localStorage
  }
}

export function loadProjectMaterialRequestsFromStorage(
  projectId: string | null,
): MaterialRequestItem[] {
  try {
    const raw = window.localStorage.getItem(`${REQ_STORAGE_PREFIX}:${projectId ?? 'default'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MaterialRequestItem[]) : [];
  } catch {
    return [];
  }
}

export function formatRelativeTimeID(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Baru saja';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return formatShortDateID(iso.slice(0, 10));
}

function diffDaysFromToday(dateStr: string, todayIso: string): number | null {
  if (!dateStr || dateStr.length < 10) return null;
  const target = Date.parse(`${dateStr.slice(0, 10)}T00:00:00Z`);
  const today = Date.parse(`${todayIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(target) || !Number.isFinite(today)) return null;
  return Math.round((target - today) / 86_400_000);
}

export interface BuildNotificationsInput {
  projectId: string | null;
  materials: MaterialItem[];
  materialRequests: MaterialRequestItem[];
  procurement: ProcurementOrder[];
  tasks: ProjectTask[];
  deadlines: DeadlineItem[];
  equipment: EquipmentItem[];
  finance: FinanceEntry[];
  eventNotifications: StoredEventNotification[];
  readIds: Set<string>;
}

export function buildActiveNotifications({
  projectId,
  materials,
  materialRequests,
  procurement,
  tasks,
  deadlines,
  equipment,
  finance,
  eventNotifications,
  readIds,
}: BuildNotificationsInput): NotificationItem[] {
  const pKey = projectId ?? 'default';
  const todayIso = getTodayIsoWib();
  const items: (NotificationItem & { priorityRank: number })[] = [];

  // 1. Stok material habis / menipis
  for (const m of materials) {
    if (m.stok <= 0) {
      const id = `auto-mat-out-${pKey}-${m.id}-${m.stok}`;
      items.push({
        id,
        judul: `Stok Habis: ${m.nama}`,
        pesan: `${m.kode} tersisa 0 ${m.satuan} (batas min. ${formatNumberID(m.minStok, 0)} ${m.satuan}). Segera ajukan request atau PO.`,
        waktu: 'Perlu tindakan',
        dibaca: readIds.has(id),
        targetRoute: 'materials',
        level: 'critical',
        priorityRank: 1,
      });
    } else if (m.stok <= m.minStok) {
      const id = `auto-mat-low-${pKey}-${m.id}-${m.stok}`;
      items.push({
        id,
        judul: `Stok Menipis: ${m.nama}`,
        pesan: `${m.kode} tersisa ${formatNumberID(m.stok, 0)} ${m.satuan} (min. ${formatNumberID(m.minStok, 0)} ${m.satuan}).`,
        waktu: 'Peringatan',
        dibaca: readIds.has(id),
        targetRoute: 'materials',
        level: 'warning',
        priorityRank: 2,
      });
    }
  }

  // 2. Request material menunggu persetujuan
  for (const r of materialRequests) {
    if (r.status === 'Menunggu') {
      const id = `auto-mr-wait-${pKey}-${r.id}-${r.status}`;
      const isUrgent = r.prioritas === 'Kritis';
      items.push({
        id,
        judul: `Request Material: ${r.namaMaterial}`,
        pesan: `${r.nomorRequest} · ${formatNumberID(r.jumlah, 2)} ${r.satuan} oleh ${r.pemohon || 'Tim Lapangan'} (${r.prioritas}).`,
        waktu: r.createdAt ? formatRelativeTimeID(r.createdAt) : 'Menunggu',
        dibaca: readIds.has(id),
        targetRoute: 'materials',
        level: isUrgent ? 'critical' : 'warning',
        priorityRank: isUrgent ? 1 : 2,
      });
    }
  }

  // 3. PO menunggu persetujuan / draft
  for (const po of procurement) {
    if (po.status === 'Menunggu Persetujuan' || po.status === 'Draft') {
      const id = `auto-po-${pKey}-${po.id}-${po.status}`;
      items.push({
        id,
        judul: po.status === 'Draft' ? `Draft PO Belum Diajukan` : `PO Menunggu Persetujuan`,
        pesan: `${po.nomorPo} · ${po.item} (${formatRupiah(po.nilai)}).`,
        waktu: po.tanggalOrder ? formatShortDateID(po.tanggalOrder) : 'Procurement',
        dibaca: readIds.has(id),
        targetRoute: 'procurement',
        level: po.status === 'Menunggu Persetujuan' ? 'warning' : 'info',
        priorityRank: po.status === 'Menunggu Persetujuan' ? 2 : 3,
      });
    }
  }

  // 4. Tugas melewati / mendekati deadline (<= 3 hari)
  for (const t of tasks) {
    if (t.status === 'Selesai') continue;
    const diff = diffDaysFromToday(t.deadline, todayIso);
    if (diff === null) continue;
    if (diff < 0) {
      const id = `auto-task-over-${pKey}-${t.id}-${t.deadline}`;
      items.push({
        id,
        judul: `Tugas Terlambat: ${t.judul}`,
        pesan: `Melewati tenggat ${Math.abs(diff)} hari (${formatShortDateID(t.deadline)}) · PIC: ${t.pic || '-'}.`,
        waktu: `Lewat ${Math.abs(diff)} hari`,
        dibaca: readIds.has(id),
        targetRoute: 'tasks',
        level: 'critical',
        priorityRank: 1,
      });
    } else if (diff <= 3) {
      const id = `auto-task-soon-${pKey}-${t.id}-${t.deadline}`;
      items.push({
        id,
        judul: `Tenggat Dekat: ${t.judul}`,
        pesan: `${diff === 0 ? 'Jatuh tempo hari ini' : `${diff} hari lagi`} (${formatShortDateID(t.deadline)}) · PIC: ${t.pic || '-'}.`,
        waktu: diff === 0 ? 'Hari ini' : `${diff} hari lagi`,
        dibaca: readIds.has(id),
        targetRoute: 'tasks',
        level: 'warning',
        priorityRank: 2,
      });
    }
  }

  // 5. Deadline kritis / warning dari dashboard
  for (const d of deadlines) {
    if (d.status === 'Critical' || d.status === 'Warning') {
      const id = `auto-dl-${pKey}-${d.id}-${d.status}`;
      items.push({
        id,
        judul: `Deadline: ${d.judul}`,
        pesan: `${d.sisaHari} (${formatShortDateID(d.tanggal)}).`,
        waktu: d.sisaHari,
        dibaca: readIds.has(id),
        targetRoute: d.route,
        level: d.status === 'Critical' ? 'critical' : 'warning',
        priorityRank: d.status === 'Critical' ? 1 : 2,
      });
    }
  }

  // 6. Peralatan dalam perawatan
  for (const eq of equipment) {
    if (eq.status === 'Perawatan') {
      const id = `auto-eq-${pKey}-${eq.id}`;
      items.push({
        id,
        judul: `Alat Dalam Perawatan: ${eq.nama}`,
        pesan: `${eq.kode} di lokasi ${eq.lokasi || '-'} sedang dalam perawatan.`,
        waktu: 'Perawatan',
        dibaca: readIds.has(id),
        targetRoute: 'equipment',
        level: 'info',
        priorityRank: 3,
      });
    }
  }

  // 7. Keuangan menunggu verifikasi
  const pendingFinance = finance.filter((f) => f.status === 'Menunggu');
  if (pendingFinance.length > 0) {
    const id = `auto-fin-wait-${pKey}-${pendingFinance.length}-${pendingFinance[0]?.id ?? ''}`;
    const totalPending = pendingFinance.reduce((s, f) => s + (Number(f.nominal) || 0), 0);
    items.push({
      id,
      judul: `${pendingFinance.length} Transaksi Menunggu Verifikasi`,
      pesan: `Total nominal tertunda ${formatRupiah(totalPending)}. Periksa di modul Finance.`,
      waktu: 'Verifikasi',
      dibaca: readIds.has(id),
      targetRoute: 'finance',
      level: 'warning',
      priorityRank: 2,
    });
  }

  // 8. Event notifications terbaru (dokumen diunggah, laporan progress, dll.)
  for (const ev of eventNotifications) {
    items.push({
      id: ev.id,
      judul: ev.judul,
      pesan: ev.pesan,
      waktu: formatRelativeTimeID(ev.createdAt),
      dibaca: readIds.has(ev.id),
      targetRoute: ev.targetRoute,
      level: ev.level,
      priorityRank: 4,
    });
  }

  // Sort: unread first, then priority rank ascending
  items.sort((a, b) => {
    if (a.dibaca !== b.dibaca) return a.dibaca ? 1 : -1;
    return a.priorityRank - b.priorityRank;
  });

  return items.slice(0, 30).map(({ priorityRank: _rank, ...rest }) => rest);
}
