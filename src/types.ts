export type NavRoute =
  | 'dashboard'
  | 'proyek'
  | 'rab'
  | 'boq'
  | 'analisa-harga'
  | 'backup-volume'
  | 'schedule'
  | 'tasks'
  | 'progress'
  | 'manpower'
  | 'attendance'
  | 'payroll'
  | 'materials'
  | 'equipment'
  | 'procurement'
  | 'vendors'
  | 'finance'
  | 'documents'
  | 'users';

export type ProjectStatus = 'On Track' | 'Warning' | 'Critical';

export const DEFAULT_WORK_CATEGORIES = [
  'Struktur',
  'Arsitektur',
  'MEP',
  'Pekerjaan Lain',
] as const;

export type WorkCategory = string;

export interface Project {
  id: string;
  kode: string;
  nama: string;
  klien: string;
  lokasi: string;
  nilaiKontrak: number;
  biayaAktual: number;
  progressFisik: number;
  progressRencana: number;
  status: ProjectStatus;
  startDate: string;
  endDate: string;
  manajer: string;
  deskripsi: string;
}

export interface RabItem {
  id: string;
  projectId?: string | null;
  kode: string;
  uraian: string;
  kategori: WorkCategory;
  satuan: string;
  volume: number;
  hargaSatuan: number;
  bobotOverride?: number;
  catatan?: string;
  databaseRefKode?: string;
  ahspRefId?: string;
}

export interface PriceDatabaseItem {
  id: string;
  nomor: number;
  kode: string;
  uraian: string;
  satuan: string;
  hargaSatuan: number;
  kategori?: WorkCategory;
  sumber?: string;
}

export interface BoqItem {
  id: string;
  projectId?: string | null;
  kode: string;
  uraian: string;
  kategori: WorkCategory;
  satuan: string;
  volumeKontrak: number;
  volumeTerpasang: number;
  hargaSatuan: number;
  spesifikasi: string;
}

export interface AhspComponent {
  id: string;
  jenis: 'Tenaga' | 'Bahan' | 'Peralatan';
  uraian: string;
  satuan: string;
  koefisien: number;
  hargaSatuan: number;
}

export interface AhspItem {
  id: string;
  kode: string;
  namaPekerjaan: string;
  kategori: WorkCategory;
  satuan: string;
  overheadPct: number;
  komponen: AhspComponent[];
}

export interface BackupVolumeItem {
  id: string;
  projectId?: string | null;
  kode: string;
  uraian: string;
  kategori: WorkCategory;
  satuan: string;
  panjang: number;
  lebar: number;
  tinggi: number;
  jumlahUnit: number;
  pengurang: number;
  gambarRef: string;
}

export interface ScheduleMilestone {
  id: string;
  projectId?: string | null;
  kode: string;
  nama: string;
  kategori: WorkCategory;
  startMonth: number; // 1-12
  durationMonths: number;
  plannedPct: number;
  actualPct: number;
  pic: string;
  status: 'Selesai' | 'Berjalan' | 'Menunggu';
}

export type TaskStatus = 'Belum Mulai' | 'Sedang Berjalan' | 'Review' | 'Selesai';
export type TaskPriority = 'Tinggi' | 'Sedang' | 'Rendah';

export interface ProjectTask {
  id: string;
  projectId?: string | null;
  judul: string;
  kategori: WorkCategory;
  pic: string;
  deadline: string;
  prioritas: TaskPriority;
  status: TaskStatus;
  catatan: string;
}

export interface OpnameItemEntry {
  volMingguIni: number;
  keterangan?: string;
}

export interface ProgressOpnameMeta {
  tanggalMulai?: string;
  tanggalSelesai?: string;
  durasiHari?: number;
  noOk?: string;
  tanggalOk?: string;
  dibuatOleh?: string;
  disetujuiOleh?: string;
}

export type DocPhotoStage = 'Sebelum' | 'Proses' | 'Selesai' | 'Kendala';

export interface ProgressDocPhoto {
  id: string;
  dataUrl: string;
  judul: string;
  keterangan?: string;
  kategori?: string;
  tahap: DocPhotoStage;
  tanggal: string;
  lokasi?: string;
  pengambil?: string;
  rabItemId?: string;
}

export interface ProgressReport {
  id: string;
  projectId?: string | null;
  mingguKe: number;
  periode: string;
  plannedPct: number;
  actualPct: number;
  cuaca: string;
  tenagaKerja: number;
  ringkasan: string;
  pelapor: string;
  opnameItems?: Record<string, OpnameItemEntry>;
  opnameMeta?: ProgressOpnameMeta;
  dokumentasi?: ProgressDocPhoto[];
}

export type AttendanceState = 'Belum Absen' | 'Hadir' | 'Izin' | 'Alpha';
export type WageType = 'Harian' | 'Bulanan';

export interface Worker {
  id: string;
  projectId?: string | null;
  nip: string;
  nama: string;
  jabatan: string;
  divisi: WorkCategory | 'Manajemen';
  upahHarian: number;
  tipeUpah?: WageType;
  upahBulanan?: number;
  statusKehadiran: AttendanceState;
  hariKerjaBulanIni: number;
  lemburJam: number;
  telepon: string;
}

export interface AttendanceLog {
  id: string;
  projectId?: string | null;
  manpowerId: string;
  tanggal: string; // YYYY-MM-DD
  status: Exclude<AttendanceState, 'Belum Absen'>;
  lemburJam: number;
  catatan?: string;
}

export interface MaterialItem {
  id: string;
  projectId?: string | null;
  kode: string;
  nama: string;
  kategori: WorkCategory;
  satuan: string;
  stok: number;
  minStok: number;
  hargaSatuan: number;
  lokasiSimpan: string;
  terakhirUpdate: string;
}

export type MaterialRequestStatus =
  | 'Menunggu'
  | 'Disetujui'
  | 'Diproses PO'
  | 'Diterima'
  | 'Ditolak';

export type MaterialRequestPriority = 'Normal' | 'Mendesak' | 'Kritis';

export interface MaterialRequestItem {
  id: string;
  projectId?: string | null;
  nomorRequest: string;
  tanggalRequest: string; // YYYY-MM-DD
  tanggalDibutuhkan: string; // YYYY-MM-DD
  materialId?: string | null;
  materialKode?: string;
  namaMaterial: string;
  kategori: WorkCategory;
  satuan: string;
  jumlah: number;
  estimasiHarga: number;
  prioritas: MaterialRequestPriority;
  pemohon: string;
  areaPekerjaan: string;
  catatan: string;
  alasanPenolakan?: string;
  status: MaterialRequestStatus;
  nomorPo?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EquipmentItem {
  id: string;
  projectId?: string | null;
  kode: string;
  nama: string;
  jenis: 'Alat Berat' | 'Alat Ringan' | 'Survey' | 'K3';
  kepemilikan: 'Milik Sendiri' | 'Sewa';
  status: 'Tersedia' | 'Digunakan' | 'Perawatan';
  lokasi: string;
  operator: string;
  biayaHarian: number;
}

export interface ProcurementOrder {
  id: string;
  projectId?: string | null;
  nomorPo: string;
  vendor: string;
  item: string;
  kategori: WorkCategory;
  jumlah: string;
  nilai: number;
  tanggalOrder: string;
  estimasiTiba: string;
  status: 'Draft' | 'Menunggu Persetujuan' | 'Disetujui' | 'Diterima';
}

export interface Vendor {
  id: string;
  nama: string;
  bidang: string;
  kontak: string;
  telepon: string;
  email: string;
  kota: string;
  status: 'Aktif' | 'Evaluasi';
}

export interface FinanceEntry {
  id: string;
  projectId?: string | null;
  tanggal: string;
  referensi: string;
  deskripsi: string;
  kategori: WorkCategory | 'Termin' | 'Operasional';
  tipe: 'Masuk' | 'Keluar';
  nominal: number;
  status: 'Terverifikasi' | 'Menunggu';
}

export interface DocumentItem {
  id: string;
  projectId?: string | null;
  kode: string;
  nama: string;
  kategori: 'Kontrak' | 'Gambar Kerja' | 'RAB & Teknis' | 'Laporan Harian' | 'K3 & Legal';
  versi: string;
  ukuran: string;
  tanggal: string;
  pengunggah: string;
  filePath?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
}

export interface NotificationItem {
  id: string;
  judul: string;
  pesan: string;
  waktu: string;
  dibaca: boolean;
  targetRoute: NavRoute;
  level?: 'critical' | 'warning' | 'info' | 'success';
}

export interface DeadlineItem {
  id: string;
  projectId?: string | null;
  judul: string;
  tanggal: string;
  sisaHari: string;
  status: 'On Track' | 'Warning' | 'Critical';
  route: NavRoute;
}

export interface FieldActivityItem {
  id: string;
  projectId?: string | null;
  waktu: string;
  pelapor: string;
  deskripsi: string;
  lokasi: string;
}

export interface ToastMessage {
  id: string;
  title: string;
  type?: 'success' | 'info' | 'warning';
}

export interface UserProfile {
  nama: string;
  jabatan: string;
  inisial: string;
  email: string;
  departemen: string;
}

export type AppUserRole =
  | 'super_admin'
  | 'project_manager'
  | 'estimator'
  | 'finance'
  | 'site_engineer'
  | 'viewer';

export type ProjectMemberRole = 'manager' | 'editor' | 'viewer';

export interface ProfileRecord {
  id: string;
  email: string;
  fullName: string;
  role: AppUserRole;
  jabatan: string;
  phone: string;
  allowedRoutes?: NavRoute[] | null;
  createdAt: string;
}

export interface ProjectMemberRecord {
  id: string;
  projectId: string;
  userId: string;
  memberRole: ProjectMemberRole;
  createdAt: string;
}

