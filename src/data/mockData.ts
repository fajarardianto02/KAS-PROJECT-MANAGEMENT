import {
  AhspItem,
  BackupVolumeItem,
  BoqItem,
  DeadlineItem,
  DocumentItem,
  EquipmentItem,
  FieldActivityItem,
  FinanceEntry,
  MaterialItem,
  NotificationItem,
  PriceDatabaseItem,
  ProcurementOrder,
  ProgressReport,
  Project,
  ProjectTask,
  RabItem,
  ScheduleMilestone,
  UserProfile,
  Vendor,
  WorkCategory,
  Worker,
} from '../types';

export const CURRENT_USER: UserProfile = {
  nama: 'Pengguna',
  jabatan: 'Super Admin',
  inisial: 'PG',
  email: '',
  departemen: 'Direksi & Manajemen Proyek',
};

export const INITIAL_PROJECTS: Project[] = [];

export const PROGRESS_CHART_DATA: { bulan: string; planned: number; actual: number }[] = [];

export const COST_CONTROL_DATA: {
  kategori: WorkCategory;
  rab: number;
  realisasi: number;
  rabFull: number;
  realisasiFull: number;
}[] = [];

export const INITIAL_RAB_ITEMS: RabItem[] = [];

export const INITIAL_BOQ_ITEMS: BoqItem[] = [];

export const INITIAL_AHSP_ITEMS: AhspItem[] = [];

export const INITIAL_BACKUP_VOLUMES: BackupVolumeItem[] = [];

export const INITIAL_MILESTONES: ScheduleMilestone[] = [];

export const INITIAL_TASKS: ProjectTask[] = [];

export const INITIAL_PROGRESS_REPORTS: ProgressReport[] = [];

export const INITIAL_WORKERS: Worker[] = [];

export const INITIAL_MATERIALS: MaterialItem[] = [];

export const INITIAL_EQUIPMENT: EquipmentItem[] = [];

export const INITIAL_PROCUREMENT: ProcurementOrder[] = [];

export const INITIAL_VENDORS: Vendor[] = [];

export const INITIAL_FINANCE: FinanceEntry[] = [];

export const INITIAL_DOCUMENTS: DocumentItem[] = [];

export const INITIAL_NOTIFICATIONS: NotificationItem[] = [];

export const UPCOMING_DEADLINES: DeadlineItem[] = [];

export const FIELD_ACTIVITIES: FieldActivityItem[] = [];

export const INITIAL_PRICE_DATABASE: PriceDatabaseItem[] = [];
