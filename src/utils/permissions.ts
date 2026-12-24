import { AppUserRole, NavRoute } from '../types';

export interface RoutePermissionMeta {
  id: NavRoute;
  label: string;
  group: string;
  description: string;
}

export const ROLE_LABELS: Record<AppUserRole, string> = {
  super_admin: 'Super Admin',
  project_manager: 'Project Manager',
  estimator: 'Estimator',
  finance: 'Finance',
  site_engineer: 'Site Engineer',
  viewer: 'Viewer (Lihat Saja)',
};

export const ALL_ROUTE_PERMISSIONS: RoutePermissionMeta[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Ringkasan', description: 'Ringkasan KPI, grafik & jadwal terdekat' },
  { id: 'proyek', label: 'Proyek', group: 'Ringkasan', description: 'Daftar & pengaturan proyek aktif' },

  { id: 'rab', label: 'RAB', group: 'RAB / BOQ', description: 'Rencana Anggaran Biaya & impor Excel' },
  { id: 'boq', label: 'BOQ', group: 'RAB / BOQ', description: 'Bill of Quantities & realisasi volume' },
  { id: 'analisa-harga', label: 'Analisa Harga', group: 'RAB / BOQ', description: 'AHSP & database harga satuan' },
  { id: 'backup-volume', label: 'Backup Volume', group: 'RAB / BOQ', description: 'Perhitungan detail volume pekerjaan' },

  { id: 'schedule', label: 'Schedule', group: 'Operasional', description: 'Jadwal master, Gantt & Kurva S' },
  { id: 'tasks', label: 'Tasks', group: 'Operasional', description: 'Daftar tugas harian lapangan' },
  { id: 'progress', label: 'Progress', group: 'Operasional', description: 'Laporan mingguan & dokumentasi foto' },

  { id: 'manpower', label: 'Manpower', group: 'SDM & Upah', description: 'Data personel & upah harian/bulanan' },
  { id: 'attendance', label: 'Attendance', group: 'SDM & Upah', description: 'Absensi harian & rekap matriks' },
  { id: 'payroll', label: 'Payroll', group: 'SDM & Upah', description: 'Penggajian & cetak slip gaji' },

  { id: 'materials', label: 'Materials', group: 'Logistik & Pengadaan', description: 'Stok gudang & kartu mutasi material' },
  { id: 'equipment', label: 'Equipment', group: 'Logistik & Pengadaan', description: 'Armada alat & log servis/BBM' },
  { id: 'procurement', label: 'Procurement', group: 'Logistik & Pengadaan', description: 'Pengajuan & status Purchase Order' },
  { id: 'vendors', label: 'Vendors', group: 'Logistik & Pengadaan', description: 'Direktori pemasok & subkontraktor' },

  { id: 'finance', label: 'Finance', group: 'Keuangan & Dokumen', description: 'Buku kas, termin, arus kas & kwitansi' },
  { id: 'documents', label: 'Documents', group: 'Keuangan & Dokumen', description: 'Arsip kontrak, gambar kerja & laporan' },

  { id: 'users', label: 'Pengguna & Akses', group: 'Sistem', description: 'Kelola akun login, role & izin halaman' },
];

export const ALL_NAV_ROUTES: NavRoute[] = ALL_ROUTE_PERMISSIONS.map((r) => r.id);

export const ROUTE_GROUPS: string[] = [
  'Ringkasan',
  'RAB / BOQ',
  'Operasional',
  'SDM & Upah',
  'Logistik & Pengadaan',
  'Keuangan & Dokumen',
  'Sistem',
];

const VALID_ROUTE_SET = new Set<string>(ALL_NAV_ROUTES);

export const DEFAULT_ROLE_ROUTES: Record<AppUserRole, NavRoute[]> = {
  super_admin: [...ALL_NAV_ROUTES],
  project_manager: [...ALL_NAV_ROUTES],
  estimator: [
    'dashboard',
    'proyek',
    'rab',
    'boq',
    'analisa-harga',
    'backup-volume',
    'schedule',
    'progress',
    'materials',
    'documents',
  ],
  finance: [
    'dashboard',
    'proyek',
    'rab',
    'payroll',
    'procurement',
    'vendors',
    'finance',
    'documents',
  ],
  site_engineer: [
    'dashboard',
    'proyek',
    'boq',
    'schedule',
    'tasks',
    'progress',
    'manpower',
    'attendance',
    'materials',
    'equipment',
    'documents',
  ],
  viewer: ['dashboard', 'proyek', 'schedule', 'progress', 'documents'],
};

const STORAGE_KEY = 'kas_user_route_perms_v1';

export function sanitizeRouteList(raw: unknown): NavRoute[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<NavRoute>();
  for (const entry of raw) {
    if (typeof entry === 'string' && VALID_ROUTE_SET.has(entry)) {
      seen.add(entry as NavRoute);
    }
  }
  return Array.from(seen);
}

export function getEffectiveAllowedRoutes(
  role: AppUserRole | null | undefined,
  customRoutes: NavRoute[] | null | undefined,
): NavRoute[] {
  if (!role) return [...ALL_NAV_ROUTES];

  const base =
    Array.isArray(customRoutes) && customRoutes.length >= 0
      ? sanitizeRouteList(customRoutes) ?? []
      : [...DEFAULT_ROLE_ROUTES[role]];

  // Super Admin selalu mempertahankan akses ke Pengguna & Akses agar tidak terkunci
  if (role === 'super_admin' && !base.includes('users')) {
    return [...base, 'users'];
  }
  return base;
}

export function loadLocalRoutePermissionsMap(): Record<string, NavRoute[]> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, NavRoute[]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const cleaned = sanitizeRouteList(v);
      if (cleaned) result[k] = cleaned;
    }
    return result;
  } catch {
    return {};
  }
}

export function saveLocalRoutePermissions(userId: string, routes: NavRoute[] | null): void {
  const map = loadLocalRoutePermissionsMap();
  if (routes === null) {
    delete map[userId];
  } else {
    map[userId] = sanitizeRouteList(routes) ?? [];
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Abaikan kegagalan localStorage
  }
}
