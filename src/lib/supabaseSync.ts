import {
  AhspItem,
  AppUserRole,
  AttendanceLog,
  AttendanceState,
  BackupVolumeItem,
  BoqItem,
  DeadlineItem,
  DocumentItem,
  EquipmentItem,
  FieldActivityItem,
  FinanceEntry,
  MaterialItem,
  MaterialRequestItem,
  NavRoute,
  PriceDatabaseItem,
  ProcurementOrder,
  ProfileRecord,
  ProgressReport,
  Project,
  ProjectMemberRecord,
  ProjectMemberRole,
  ProjectTask,
  RabItem,
  ScheduleMilestone,
  Vendor,
  WorkCategory,
  Worker,
} from '../types';
import { isSupabaseConfigured, supabase } from './supabase';
import {
  loadLocalRoutePermissionsMap,
  sanitizeRouteList,
  saveLocalRoutePermissions,
} from '../utils/permissions';
import {
  DOCUMENT_STORAGE_BUCKET,
  MAX_INLINE_BYTES,
  compressImageFileForArchive,
  dataUrlToBlob,
  encodeInlineFilePath,
  encodeStorageFilePath,
  fileToDataUrl,
  formatFileSizeID,
  guessMimeFromName,
  parseStoredFilePath,
  sanitizeStorageFileName,
} from '../utils/documents';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function createRecordId(fallbackPrefix: string): string {
  if (isSupabaseConfigured && typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function safeDateOrNull(val: string | undefined): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return null;
}

function safeDateOrToday(val: string | undefined): string {
  return safeDateOrNull(val) ?? new Date().toISOString().slice(0, 10);
}

function normalizeProjectId(projectId: string | null | undefined): string | null {
  if (!projectId) return null;
  return isUuid(projectId) ? projectId : null;
}

const OPNAME_CACHE_KEY = 'kas_progress_opname_v1';

interface StoredOpnameData {
  items?: ProgressReport['opnameItems'];
  meta?: ProgressReport['opnameMeta'];
  dokumentasi?: ProgressReport['dokumentasi'];
}

function readOpnameCache(): Record<string, StoredOpnameData> {
  try {
    const raw = window.localStorage.getItem(OPNAME_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredOpnameData>) : {};
  } catch {
    return {};
  }
}

function writeOpnameCache(id: string, data: StoredOpnameData): void {
  try {
    const cur = readOpnameCache();
    cur[id] = data;
    window.localStorage.setItem(OPNAME_CACHE_KEY, JSON.stringify(cur));
  } catch {
    // Abaikan kegagalan localStorage
  }
}

function deleteOpnameCache(id: string): void {
  try {
    const cur = readOpnameCache();
    if (id in cur) {
      delete cur[id];
      window.localStorage.setItem(OPNAME_CACHE_KEY, JSON.stringify(cur));
    }
  } catch {
    // Abaikan kegagalan localStorage
  }
}

function parseOpnamePayload(raw: unknown): StoredOpnameData {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const items =
    obj.items && typeof obj.items === 'object' && !Array.isArray(obj.items)
      ? (obj.items as ProgressReport['opnameItems'])
      : undefined;
  const meta =
    obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta)
      ? (obj.meta as ProgressReport['opnameMeta'])
      : undefined;
  const dokumentasi = Array.isArray(obj.dokumentasi)
    ? (obj.dokumentasi as ProgressReport['dokumentasi'])
    : undefined;
  return { items, meta, dokumentasi };
}

export interface SyncedWorkspaceData {
  projects: Project[];
  rabItems: RabItem[];
  priceDatabase: PriceDatabaseItem[];
  priceDbSource: string | null;
  boqItems: BoqItem[];
  ahspItems: AhspItem[];
  backupVolumes: BackupVolumeItem[];
  milestones: ScheduleMilestone[];
  tasks: ProjectTask[];
  progressReports: ProgressReport[];
  deadlines: DeadlineItem[];
  activities: FieldActivityItem[];
  workers: Worker[];
  attendanceLogs: AttendanceLog[];
  materials: MaterialItem[];
  equipment: EquipmentItem[];
  procurement: ProcurementOrder[];
  vendors: Vendor[];
  finance: FinanceEntry[];
  documents: DocumentItem[];
  failedTables: string[];
}

export async function fetchAllWorkspaceData(): Promise<SyncedWorkspaceData> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }

  const client = supabase;
  const failedTables: string[] = [];

  async function safeSelect<T>(
    table: string,
    orderCol = 'created_at',
    ascending = false,
  ): Promise<T[]> {
    const { data, error } = await client
      .from(table)
      .select('*')
      .order(orderCol, { ascending });
    if (error) {
      failedTables.push(table);
      return [];
    }
    return (data ?? []) as T[];
  }

  const [
    rawProjects,
    rawRab,
    rawPriceDb,
    rawBoq,
    rawAhsp,
    rawBackup,
    rawMilestones,
    rawTasks,
    rawProgress,
    rawDeadlines,
    rawActivities,
    rawManpower,
    rawAttendanceLogs,
    rawMaterials,
    rawEquipment,
    rawProcurement,
    rawVendors,
    rawFinance,
    rawDocuments,
  ] = await Promise.all([
    safeSelect<Record<string, unknown>>('projects', 'created_at', true),
    safeSelect<Record<string, unknown>>('rab_items', 'created_at', true),
    safeSelect<Record<string, unknown>>('price_database_items', 'nomor', true),
    safeSelect<Record<string, unknown>>('boq_items', 'created_at', true),
    safeSelect<Record<string, unknown>>('ahsp_items', 'created_at', true),
    safeSelect<Record<string, unknown>>('backup_volumes', 'created_at', true),
    safeSelect<Record<string, unknown>>('schedule_milestones', 'created_at', true),
    safeSelect<Record<string, unknown>>('project_tasks', 'created_at', false),
    safeSelect<Record<string, unknown>>('progress_logs', 'minggu_ke', false),
    safeSelect<Record<string, unknown>>('deadlines', 'created_at', false),
    safeSelect<Record<string, unknown>>('field_activities', 'created_at', false),
    safeSelect<Record<string, unknown>>('manpower', 'created_at', false),
    safeSelect<Record<string, unknown>>('attendance_logs', 'tanggal', false),
    safeSelect<Record<string, unknown>>('materials', 'created_at', true),
    safeSelect<Record<string, unknown>>('equipment', 'created_at', true),
    safeSelect<Record<string, unknown>>('procurement_orders', 'created_at', false),
    safeSelect<Record<string, unknown>>('vendors', 'created_at', true),
    safeSelect<Record<string, unknown>>('finance_entries', 'tanggal', false),
    safeSelect<Record<string, unknown>>('documents', 'created_at', false),
  ]);

  const priceDatabase: PriceDatabaseItem[] = rawPriceDb.map((r) => ({
    id: String(r.id),
    nomor: Number(r.nomor) || 1,
    kode: String(r.kode ?? ''),
    uraian: String(r.uraian ?? ''),
    satuan: String(r.satuan ?? 'ls'),
    hargaSatuan: Number(r.harga_satuan) || 0,
    kategori: (r.kategori as WorkCategory | null) ?? undefined,
    sumber: r.sumber_file ? String(r.sumber_file) : undefined,
  }));

  const priceDbSource =
    priceDatabase.find((item) => item.sumber)?.sumber ?? null;

  return {
    projects: rawProjects.map((r) => ({
      id: String(r.id),
      kode: String(r.kode ?? ''),
      nama: String(r.nama ?? ''),
      klien: String(r.klien ?? ''),
      lokasi: String(r.lokasi ?? ''),
      nilaiKontrak: Number(r.nilai_kontrak) || 0,
      biayaAktual: Number(r.biaya_aktual) || 0,
      progressFisik: Number(r.progress_fisik) || 0,
      progressRencana: Number(r.progress_rencana) || 0,
      status: (r.status as Project['status']) ?? 'On Track',
      startDate: String(r.start_date ?? ''),
      endDate: String(r.end_date ?? ''),
      manajer: String(r.manajer ?? ''),
      deskripsi: String(r.deskripsi ?? ''),
    })),
    rabItems: rawRab.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      kode: String(r.kode ?? ''),
      uraian: String(r.uraian ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      satuan: String(r.satuan ?? 'ls'),
      volume: Number(r.volume) || 0,
      hargaSatuan: Number(r.harga_satuan) || 0,
      bobotOverride: r.bobot_override != null ? Number(r.bobot_override) : undefined,
      catatan: r.catatan ? String(r.catatan) : undefined,
      databaseRefKode: r.database_ref_kode ? String(r.database_ref_kode) : undefined,
      ahspRefId: r.ahsp_ref_id ? String(r.ahsp_ref_id) : undefined,
    })),
    priceDatabase,
    priceDbSource,
    boqItems: rawBoq.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      kode: String(r.kode ?? ''),
      uraian: String(r.uraian ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      satuan: String(r.satuan ?? 'ls'),
      volumeKontrak: Number(r.volume_kontrak) || 0,
      volumeTerpasang: Number(r.volume_terpasang) || 0,
      hargaSatuan: Number(r.harga_satuan) || 0,
      spesifikasi: String(r.spesifikasi ?? ''),
    })),
    ahspItems: rawAhsp.map((r) => ({
      id: String(r.id),
      kode: String(r.kode ?? ''),
      namaPekerjaan: String(r.nama_pekerjaan ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      satuan: String(r.satuan ?? 'm³'),
      overheadPct: Number(r.overhead_pct) || 0,
      komponen: Array.isArray(r.komponen) ? (r.komponen as AhspItem['komponen']) : [],
    })),
    backupVolumes: rawBackup.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      kode: String(r.kode ?? ''),
      uraian: String(r.uraian ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      satuan: String(r.satuan ?? 'm³'),
      panjang: Number(r.panjang) || 0,
      lebar: Number(r.lebar) || 0,
      tinggi: Number(r.tinggi) || 0,
      jumlahUnit: Number(r.jumlah_unit) || 1,
      pengurang: Number(r.pengurang) || 0,
      gambarRef: String(r.gambar_ref ?? ''),
    })),
    milestones: rawMilestones.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      kode: String(r.kode ?? ''),
      nama: String(r.nama ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      startMonth: Number(r.start_month) || 1,
      durationMonths: Number(r.duration_months) || 1,
      plannedPct: Number(r.planned_pct) || 0,
      actualPct: Number(r.actual_pct) || 0,
      pic: String(r.pic ?? '-'),
      status: (r.status as ScheduleMilestone['status']) ?? 'Menunggu',
    })),
    tasks: rawTasks.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      judul: String(r.judul ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      pic: String(r.pic ?? '-'),
      deadline: r.deadline ? String(r.deadline) : '',
      prioritas: (r.prioritas as ProjectTask['prioritas']) ?? 'Sedang',
      status: (r.status as ProjectTask['status']) ?? 'Belum Mulai',
      catatan: String(r.catatan ?? ''),
    })),
    progressReports: (() => {
      const opnameCache = readOpnameCache();
      return rawProgress.map((r) => {
        const id = String(r.id);
        const remoteOpname = parseOpnamePayload(r.opname_data);
        const cached = opnameCache[id];
        const opnameItems =
          remoteOpname.items && Object.keys(remoteOpname.items).length > 0
            ? remoteOpname.items
            : cached?.items;
        const opnameMeta =
          remoteOpname.meta && Object.keys(remoteOpname.meta).length > 0
            ? remoteOpname.meta
            : cached?.meta;
        const dokumentasi =
          remoteOpname.dokumentasi && remoteOpname.dokumentasi.length > 0
            ? remoteOpname.dokumentasi
            : cached?.dokumentasi;
        return {
          id,
          projectId: r.project_id ? String(r.project_id) : null,
          mingguKe: Number(r.minggu_ke) || 1,
          periode: String(r.periode ?? ''),
          plannedPct: Number(r.planned_pct) || 0,
          actualPct: Number(r.actual_pct) || 0,
          cuaca: String(r.cuaca ?? ''),
          tenagaKerja: Number(r.tenaga_kerja) || 0,
          ringkasan: String(r.ringkasan ?? ''),
          pelapor: String(r.pelapor ?? '-'),
          opnameItems,
          opnameMeta,
          dokumentasi,
        };
      });
    })(),
    deadlines: rawDeadlines.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      judul: String(r.judul ?? ''),
      tanggal: String(r.tanggal ?? ''),
      sisaHari: String(r.sisa_hari ?? ''),
      status: (r.status as DeadlineItem['status']) ?? 'On Track',
      route: (r.route as NavRoute) ?? 'tasks',
    })),
    activities: rawActivities.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      waktu: String(r.waktu ?? ''),
      pelapor: String(r.pelapor ?? '-'),
      deskripsi: String(r.deskripsi ?? ''),
      lokasi: String(r.lokasi ?? ''),
    })),
    workers: rawManpower.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      nip: String(r.nip ?? ''),
      nama: String(r.nama ?? ''),
      jabatan: String(r.jabatan ?? ''),
      divisi: (r.divisi as Worker['divisi']) ?? 'Pekerjaan Lain',
      upahHarian: Number(r.upah_harian) || 0,
      statusKehadiran: (r.status_kehadiran as AttendanceState) ?? 'Belum Absen',
      hariKerjaBulanIni: Number(r.hari_kerja_bulan_ini) || 0,
      lemburJam: Number(r.lembur_jam) || 0,
      telepon: String(r.telepon ?? ''),
    })),
    attendanceLogs: rawAttendanceLogs.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      manpowerId: String(r.manpower_id ?? ''),
      tanggal: String(r.tanggal ?? '').slice(0, 10),
      status: (r.status as AttendanceLog['status']) ?? 'Hadir',
      lemburJam: Number(r.lembur_jam) || 0,
      catatan: r.catatan ? String(r.catatan) : undefined,
    })),
    materials: rawMaterials.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      kode: String(r.kode ?? ''),
      nama: String(r.nama ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      satuan: String(r.satuan ?? 'unit'),
      stok: Number(r.stok) || 0,
      minStok: Number(r.min_stok) || 0,
      hargaSatuan: Number(r.harga_satuan) || 0,
      lokasiSimpan: String(r.lokasi_simpan ?? ''),
      terakhirUpdate: String(r.terakhir_update ?? ''),
    })),
    equipment: rawEquipment.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      kode: String(r.kode ?? ''),
      nama: String(r.nama ?? ''),
      jenis: (r.jenis as EquipmentItem['jenis']) ?? 'Alat Ringan',
      kepemilikan: (r.kepemilikan as EquipmentItem['kepemilikan']) ?? 'Milik Sendiri',
      status: (r.status as EquipmentItem['status']) ?? 'Tersedia',
      lokasi: String(r.lokasi ?? ''),
      operator: String(r.operator ?? ''),
      biayaHarian: Number(r.biaya_harian) || 0,
    })),
    procurement: rawProcurement.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      nomorPo: String(r.nomor_po ?? ''),
      vendor: String(r.vendor ?? ''),
      item: String(r.item ?? ''),
      kategori: (r.kategori as WorkCategory) ?? 'Struktur',
      jumlah: String(r.jumlah ?? ''),
      nilai: Number(r.nilai) || 0,
      tanggalOrder: String(r.tanggal_order ?? ''),
      estimasiTiba: r.estimasi_tiba ? String(r.estimasi_tiba) : '',
      status: (r.status as ProcurementOrder['status']) ?? 'Draft',
    })),
    vendors: rawVendors.map((r) => ({
      id: String(r.id),
      nama: String(r.nama ?? ''),
      bidang: String(r.bidang ?? ''),
      kontak: String(r.kontak ?? ''),
      telepon: String(r.telepon ?? ''),
      email: String(r.email ?? ''),
      kota: String(r.kota ?? ''),
      status: (r.status as Vendor['status']) ?? 'Aktif',
    })),
    finance: rawFinance.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      tanggal: String(r.tanggal ?? ''),
      referensi: String(r.referensi ?? ''),
      deskripsi: String(r.deskripsi ?? ''),
      kategori: (r.kategori as FinanceEntry['kategori']) ?? 'Operasional',
      tipe: (r.tipe as FinanceEntry['tipe']) ?? 'Keluar',
      nominal: Number(r.nominal) || 0,
      status: (r.status as FinanceEntry['status']) ?? 'Menunggu',
    })),
    documents: rawDocuments.map((r) => {
      const rawPath = typeof r.file_path === 'string' && r.file_path.trim() ? r.file_path : null;
      const parsed = parseStoredFilePath(rawPath);
      return {
        id: String(r.id),
        projectId: r.project_id ? String(r.project_id) : null,
        kode: String(r.kode || r.nomor || ''),
        nama: String(r.nama || r.judul || ''),
        kategori: (r.kategori as DocumentItem['kategori']) ?? 'Laporan Harian',
        versi: String(r.versi ?? 'v1.0'),
        ukuran: String(r.ukuran ?? ''),
        tanggal: String(r.tanggal ?? ''),
        pengunggah: String(r.pengunggah || r.diunggah_oleh || '-'),
        filePath: rawPath,
        fileName: parsed.fileName ?? null,
        mimeType: parsed.mimeType ?? null,
        fileSize: null,
      };
    }),
    failedTables,
  };
}

function assertReady(userId: string | null) {
  if (!isSupabaseConfigured || !supabase || !userId) return null;
  return supabase;
}

export const dbSync = {
  async upsertProject(item: Project, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('projects').upsert({
      id: item.id,
      kode: item.kode,
      nama: item.nama,
      klien: item.klien,
      lokasi: item.lokasi,
      nilai_kontrak: item.nilaiKontrak,
      biaya_aktual: item.biayaAktual,
      progress_fisik: item.progressFisik,
      progress_rencana: item.progressRencana,
      status: item.status,
      start_date: safeDateOrToday(item.startDate),
      end_date: safeDateOrToday(item.endDate),
      manajer: item.manajer,
      deskripsi: item.deskripsi,
      created_by: userId,
    });
    if (error) throw error;
  },

  async deleteById(table: string, id: string, userId: string | null) {
    if (table === 'progress_logs') deleteOpnameCache(id);
    const client = assertReady(userId);
    if (!client || !isUuid(id)) return;
    const { error } = await client.from(table).delete().eq('id', id);
    if (error) throw error;
  },

  async upsertRabItem(item: RabItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('rab_items').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      kode: item.kode,
      uraian: item.uraian,
      kategori: item.kategori,
      satuan: item.satuan,
      volume: item.volume,
      harga_satuan: item.hargaSatuan,
      bobot_override: item.bobotOverride ?? null,
      catatan: item.catatan ?? null,
      database_ref_kode: item.databaseRefKode ?? null,
      ahsp_ref_id: item.ahspRefId && isUuid(item.ahspRefId) ? item.ahspRefId : null,
      created_by: userId,
    });
    if (error) throw error;
  },

  async bulkInsertRabItems(
    items: RabItem[],
    mode: 'replace' | 'append',
    projectId: string | null,
    userId: string | null,
  ) {
    const client = assertReady(userId);
    if (!client) return;

    const normalizedProjectId = normalizeProjectId(projectId);

    if (mode === 'replace') {
      const delQuery = client.from('rab_items').delete();
      const { error: delErr } = normalizedProjectId
        ? await delQuery.eq('project_id', normalizedProjectId)
        : await delQuery.eq('created_by', userId);
      if (delErr) throw delErr;
    }

    const CHUNK = 200;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK).map((item) => ({
        id: isUuid(item.id) ? item.id : createRecordId('RAB'),
        project_id: normalizedProjectId,
        kode: item.kode,
        uraian: item.uraian,
        kategori: item.kategori,
        satuan: item.satuan,
        volume: item.volume,
        harga_satuan: item.hargaSatuan,
        bobot_override: item.bobotOverride ?? null,
        catatan: item.catatan ?? null,
        database_ref_kode: item.databaseRefKode ?? null,
        ahsp_ref_id: item.ahspRefId && isUuid(item.ahspRefId) ? item.ahspRefId : null,
        created_by: userId,
      }));
      const { error } = await client.from('rab_items').insert(slice);
      if (error) throw error;
    }
  },

  async upsertBoqItem(item: BoqItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('boq_items').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      kode: item.kode,
      uraian: item.uraian,
      kategori: item.kategori,
      satuan: item.satuan,
      volume_kontrak: item.volumeKontrak,
      volume_terpasang: item.volumeTerpasang,
      harga_satuan: item.hargaSatuan,
      spesifikasi: item.spesifikasi,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertAhspItem(item: AhspItem, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('ahsp_items').upsert({
      id: item.id,
      kode: item.kode,
      nama_pekerjaan: item.namaPekerjaan,
      kategori: item.kategori,
      satuan: item.satuan,
      overhead_pct: item.overheadPct,
      komponen: item.komponen,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertBackupVolume(item: BackupVolumeItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('backup_volumes').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      kode: item.kode,
      uraian: item.uraian,
      kategori: item.kategori,
      satuan: item.satuan,
      panjang: item.panjang,
      lebar: item.lebar,
      tinggi: item.tinggi,
      jumlah_unit: item.jumlahUnit,
      pengurang: item.pengurang,
      gambar_ref: item.gambarRef,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertMilestone(item: ScheduleMilestone, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('schedule_milestones').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      kode: item.kode,
      nama: item.nama,
      kategori: item.kategori,
      start_month: item.startMonth,
      duration_months: item.durationMonths,
      planned_pct: item.plannedPct,
      actual_pct: item.actualPct,
      pic: item.pic,
      status: item.status,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertTask(item: ProjectTask, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('project_tasks').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      judul: item.judul,
      kategori: item.kategori,
      pic: item.pic,
      deadline: safeDateOrNull(item.deadline),
      prioritas: item.prioritas,
      status: item.status,
      catatan: item.catatan,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertProgressReport(item: ProgressReport, projectId: string | null, userId: string | null) {
    const opnamePayload: StoredOpnameData = {
      items: item.opnameItems ?? {},
      meta: item.opnameMeta ?? {},
      dokumentasi: item.dokumentasi ?? [],
    };
    writeOpnameCache(item.id, opnamePayload);

    const client = assertReady(userId);
    if (!client) return;

    const baseRow = {
      id: item.id,
      project_id: normalizeProjectId(projectId),
      minggu_ke: item.mingguKe,
      periode: item.periode,
      planned_pct: item.plannedPct,
      actual_pct: item.actualPct,
      cuaca: item.cuaca,
      tenaga_kerja: item.tenagaKerja,
      ringkasan: item.ringkasan,
      pelapor: item.pelapor,
      created_by: userId,
    };

    const { error } = await client
      .from('progress_logs')
      .upsert({ ...baseRow, opname_data: opnamePayload });

    if (error) {
      const msg = error.message ?? '';
      const isMissingCol =
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        msg.toLowerCase().includes('opname_data');
      if (isMissingCol) {
        const { error: fallbackErr } = await client.from('progress_logs').upsert(baseRow);
        if (fallbackErr) throw fallbackErr;
        return;
      }
      throw error;
    }
  },

  async upsertDeadline(item: DeadlineItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('deadlines').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      judul: item.judul,
      tanggal: item.tanggal,
      sisa_hari: item.sisaHari,
      status: item.status,
      route: item.route,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertFieldActivity(item: FieldActivityItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('field_activities').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      waktu: item.waktu,
      pelapor: item.pelapor,
      deskripsi: item.deskripsi,
      lokasi: item.lokasi,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertWorker(item: Worker, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('manpower').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      nip: item.nip,
      nama: item.nama,
      jabatan: item.jabatan,
      divisi: item.divisi,
      upah_harian: item.upahHarian,
      status_kehadiran: item.statusKehadiran,
      hari_kerja_bulan_ini: item.hariKerjaBulanIni,
      lembur_jam: item.lemburJam,
      telepon: item.telepon,
      created_by: userId,
    });
    if (error) throw error;
  },

  async bulkUpdateWorkerAttendance(ids: string[], status: AttendanceState, userId: string | null) {
    const client = assertReady(userId);
    const validIds = ids.filter(isUuid);
    if (!client || validIds.length === 0) return;
    const { error } = await client
      .from('manpower')
      .update({ status_kehadiran: status })
      .in('id', validIds);
    if (error) throw error;
  },

  async upsertAttendanceLog(item: AttendanceLog, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client || !isUuid(item.manpowerId)) return;
    const { error } = await client
      .from('attendance_logs')
      .upsert(
        {
          id: isUuid(item.id) ? item.id : createRecordId('ATLOG'),
          project_id: normalizeProjectId(projectId),
          manpower_id: item.manpowerId,
          tanggal: safeDateOrToday(item.tanggal),
          status: item.status,
          lembur_jam: Math.max(0, Number(item.lemburJam) || 0),
          catatan: item.catatan ?? null,
          created_by: userId,
        },
        { onConflict: 'manpower_id,tanggal' },
      );
    if (error) throw error;
  },

  async deleteAttendanceLogByWorkerDate(manpowerId: string, tanggal: string, userId: string | null) {
    const client = assertReady(userId);
    if (!client || !isUuid(manpowerId)) return;
    const { error } = await client
      .from('attendance_logs')
      .delete()
      .eq('manpower_id', manpowerId)
      .eq('tanggal', tanggal);
    if (error) throw error;
  },

  async bulkUpsertAttendanceLogs(items: AttendanceLog[], projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    const valid = items.filter((it) => isUuid(it.manpowerId));
    if (!client || valid.length === 0) return;
    const payload = valid.map((item) => ({
      id: isUuid(item.id) ? item.id : createRecordId('ATLOG'),
      project_id: normalizeProjectId(item.projectId ?? projectId),
      manpower_id: item.manpowerId,
      tanggal: safeDateOrToday(item.tanggal),
      status: item.status,
      lembur_jam: Math.max(0, Number(item.lemburJam) || 0),
      catatan: item.catatan ?? null,
      created_by: userId,
    }));
    const { error } = await client
      .from('attendance_logs')
      .upsert(payload, { onConflict: 'manpower_id,tanggal' });
    if (error) throw error;
  },

  async deleteAttendanceLogsByDate(manpowerIds: string[], tanggal: string, userId: string | null) {
    const client = assertReady(userId);
    const validIds = manpowerIds.filter(isUuid);
    if (!client || validIds.length === 0) return;
    const { error } = await client
      .from('attendance_logs')
      .delete()
      .eq('tanggal', tanggal)
      .in('manpower_id', validIds);
    if (error) throw error;
  },

  async upsertMaterial(item: MaterialItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('materials').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      kode: item.kode,
      nama: item.nama,
      kategori: item.kategori,
      satuan: item.satuan,
      stok: item.stok,
      min_stok: item.minStok,
      harga_satuan: item.hargaSatuan,
      lokasi_simpan: item.lokasiSimpan,
      terakhir_update: safeDateOrToday(item.terakhirUpdate),
      created_by: userId,
    });
    if (error) throw error;
  },

  async fetchMaterialRequests(projectId: string | null): Promise<MaterialRequestItem[] | null> {
    if (!isSupabaseConfigured || !supabase) return null;
    try {
      let query = supabase
        .from('material_requests')
        .select('*')
        .order('created_at', { ascending: false });
      const normalized = normalizeProjectId(projectId);
      if (normalized) {
        query = query.eq('project_id', normalized);
      }
      const { data, error } = await query;
      if (error) return null;
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: String(r.id),
        projectId: r.project_id ? String(r.project_id) : null,
        nomorRequest: String(r.nomor_request ?? ''),
        tanggalRequest: String(r.tanggal_request ?? '').slice(0, 10),
        tanggalDibutuhkan: r.tanggal_dibutuhkan ? String(r.tanggal_dibutuhkan).slice(0, 10) : '',
        materialId: r.material_id ? String(r.material_id) : null,
        materialKode: r.material_kode ? String(r.material_kode) : undefined,
        namaMaterial: String(r.nama_material ?? ''),
        kategori: (r.kategori as WorkCategory) ?? 'Struktur',
        satuan: String(r.satuan ?? 'unit'),
        jumlah: Number(r.jumlah) || 0,
        estimasiHarga: Number(r.estimasi_harga) || 0,
        prioritas: (r.prioritas as MaterialRequestItem['prioritas']) ?? 'Normal',
        pemohon: String(r.pemohon ?? ''),
        areaPekerjaan: String(r.area_pekerjaan ?? ''),
        catatan: String(r.catatan ?? ''),
        alasanPenolakan: r.alasan_penolakan ? String(r.alasan_penolakan) : undefined,
        status: (r.status as MaterialRequestItem['status']) ?? 'Menunggu',
        nomorPo: r.nomor_po ? String(r.nomor_po) : undefined,
        createdAt: String(r.created_at ?? new Date().toISOString()),
        updatedAt: r.updated_at ? String(r.updated_at) : undefined,
      }));
    } catch {
      return null;
    }
  },

  async upsertMaterialRequest(item: MaterialRequestItem, projectId: string | null, userId: string | null): Promise<boolean> {
    if (!isSupabaseConfigured || !supabase || !userId || !isUuid(item.id)) return false;
    try {
      const materialId = item.materialId && isUuid(item.materialId) ? item.materialId : null;
      const { error } = await supabase.from('material_requests').upsert({
        id: item.id,
        project_id: normalizeProjectId(projectId),
        nomor_request: item.nomorRequest,
        tanggal_request: safeDateOrToday(item.tanggalRequest),
        tanggal_dibutuhkan: safeDateOrNull(item.tanggalDibutuhkan),
        material_id: materialId,
        material_kode: item.materialKode ?? '',
        nama_material: item.namaMaterial,
        kategori: item.kategori,
        satuan: item.satuan,
        jumlah: item.jumlah,
        estimasi_harga: item.estimasiHarga,
        prioritas: item.prioritas,
        pemohon: item.pemohon,
        area_pekerjaan: item.areaPekerjaan,
        catatan: item.catatan,
        alasan_penolakan: item.alasanPenolakan ?? null,
        status: item.status,
        nomor_po: item.nomorPo ?? null,
        created_by: userId,
      });
      return !error;
    } catch {
      return false;
    }
  },

  async deleteMaterialRequest(id: string, userId: string | null): Promise<boolean> {
    if (!isSupabaseConfigured || !supabase || !userId || !isUuid(id)) return false;
    try {
      const { error } = await supabase.from('material_requests').delete().eq('id', id);
      return !error;
    } catch {
      return false;
    }
  },

  async upsertEquipment(item: EquipmentItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('equipment').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      kode: item.kode,
      nama: item.nama,
      jenis: item.jenis,
      kepemilikan: item.kepemilikan,
      status: item.status,
      lokasi: item.lokasi,
      operator: item.operator,
      biaya_harian: item.biayaHarian,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertProcurementOrder(item: ProcurementOrder, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('procurement_orders').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      nomor_po: item.nomorPo,
      vendor: item.vendor,
      item: item.item,
      kategori: item.kategori,
      jumlah: item.jumlah,
      nilai: item.nilai,
      tanggal_order: safeDateOrToday(item.tanggalOrder),
      estimasi_tiba: safeDateOrNull(item.estimasiTiba),
      status: item.status,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertVendor(item: Vendor, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('vendors').upsert({
      id: item.id,
      nama: item.nama,
      bidang: item.bidang,
      kontak: item.kontak,
      telepon: item.telepon,
      email: item.email,
      kota: item.kota,
      status: item.status,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertFinanceEntry(item: FinanceEntry, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('finance_entries').upsert({
      id: item.id,
      project_id: normalizeProjectId(projectId),
      tanggal: safeDateOrToday(item.tanggal),
      referensi: item.referensi,
      deskripsi: item.deskripsi,
      kategori: item.kategori,
      tipe: item.tipe,
      nominal: item.nominal,
      status: item.status,
      created_by: userId,
    });
    if (error) throw error;
  },

  async upsertDocument(item: DocumentItem, projectId: string | null, userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;

    const payload: Record<string, unknown> = {
      id: item.id,
      project_id: normalizeProjectId(projectId),
      kode: item.kode,
      nama: item.nama,
      kategori: item.kategori,
      versi: item.versi,
      ukuran: item.ukuran,
      tanggal: safeDateOrToday(item.tanggal),
      pengunggah: item.pengunggah,
      file_path: item.filePath ?? null,
      created_by: userId,
    };

    const legacyDefaults: Record<string, unknown> = {
      nomor: item.kode || `ARS-${Date.now().toString().slice(-4)}`,
      judul: item.nama,
      diunggah_oleh: item.pengunggah || '-',
      status: 'Aktif',
    };

    // Retry gracefully if the live table still has legacy NOT NULL columns (e.g. nomor, judul)
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { error } = await client.from('documents').upsert(payload);
      if (!error) return;
      lastError = error;

      const msg = error.message ?? '';
      const nullMatch = msg.match(/null value in column "([^"]+)"/i);
      if (nullMatch) {
        const missingCol = nullMatch[1];
        if (!(missingCol in payload)) {
          payload[missingCol] = missingCol in legacyDefaults ? legacyDefaults[missingCol] : '';
          continue;
        }
      }

      throw error;
    }
    if (lastError) throw lastError;
  },

  async uploadDocumentFile(
    rawFile: File,
    docId: string,
    projectId: string | null,
    userId: string | null,
  ): Promise<{
    filePath: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    ukuran: string;
    mode: 'storage' | 'inline';
  }> {
    const safeName = sanitizeStorageFileName(rawFile.name);
    const mimeType = rawFile.type || guessMimeFromName(rawFile.name);
    const client = assertReady(userId);

    // 1. Primary path: Supabase Storage bucket (supports up to 25 MB across devices)
    if (client) {
      const folder = normalizeProjectId(projectId) ?? 'umum';
      const storagePath = `${folder}/${docId}/${safeName}`;
      try {
        const { error } = await client.storage
          .from(DOCUMENT_STORAGE_BUCKET)
          .upload(storagePath, rawFile, {
            cacheControl: '3600',
            upsert: true,
            contentType: mimeType,
          });
        if (!error) {
          return {
            filePath: encodeStorageFilePath(storagePath),
            fileName: rawFile.name,
            mimeType,
            fileSize: rawFile.size,
            ukuran: formatFileSizeID(rawFile.size),
            mode: 'storage',
          };
        }
      } catch {
        // Fall through to inline fallback below
      }
    }

    // 2. Fallback: compress images & store small files (<= 2 MB) directly in file_path
    let fileForInline = rawFile;
    if (rawFile.size > MAX_INLINE_BYTES * 0.8 && ['image/jpeg', 'image/png', 'image/webp'].includes(rawFile.type)) {
      fileForInline = await compressImageFileForArchive(rawFile);
    }

    if (fileForInline.size > MAX_INLINE_BYTES) {
      throw new Error(
        `Penyimpanan cloud (bucket "${DOCUMENT_STORAGE_BUCKET}") belum aktif. Untuk sementara hanya file hingga ${formatFileSizeID(MAX_INLINE_BYTES)} yang dapat disimpan langsung.`,
      );
    }

    const dataUrl = await fileToDataUrl(fileForInline);
    return {
      filePath: encodeInlineFilePath(fileForInline.name, dataUrl),
      fileName: fileForInline.name,
      mimeType: fileForInline.type || guessMimeFromName(fileForInline.name),
      fileSize: fileForInline.size,
      ukuran: formatFileSizeID(fileForInline.size),
      mode: 'inline',
    };
  },

  async fetchDocumentAsset(
    doc: DocumentItem,
  ): Promise<
    | { kind: 'blob'; blob: Blob; fileName: string; mimeType: string }
    | { kind: 'url'; url: string; fileName: string }
    | { kind: 'none' }
  > {
    const parsed = parseStoredFilePath(doc.filePath);
    if (parsed.kind === 'none') return { kind: 'none' };

    if (parsed.kind === 'inline' && parsed.dataUrl) {
      const blob = dataUrlToBlob(parsed.dataUrl);
      return {
        kind: 'blob',
        blob,
        fileName: doc.fileName || parsed.fileName || `${doc.kode || 'dokumen'}`,
        mimeType: doc.mimeType || parsed.mimeType || blob.type || 'application/octet-stream',
      };
    }

    if (parsed.kind === 'url' && parsed.url) {
      return {
        kind: 'url',
        url: parsed.url,
        fileName: doc.fileName || parsed.fileName || 'dokumen',
      };
    }

    if (parsed.kind === 'storage' && parsed.storagePath) {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error('Koneksi Supabase tidak tersedia untuk mengunduh berkas ini.');
      }
      const { data, error } = await supabase.storage
        .from(DOCUMENT_STORAGE_BUCKET)
        .download(parsed.storagePath);
      if (error || !data) {
        throw new Error('Berkas tidak ditemukan di penyimpanan cloud.');
      }
      return {
        kind: 'blob',
        blob: data,
        fileName: doc.fileName || parsed.fileName || 'dokumen',
        mimeType: doc.mimeType || parsed.mimeType || data.type || 'application/octet-stream',
      };
    }

    return { kind: 'none' };
  },

  async deleteDocumentFile(filePath?: string | null) {
    const parsed = parseStoredFilePath(filePath);
    if (parsed.kind !== 'storage' || !parsed.storagePath) return;
    if (!isSupabaseConfigured || !supabase) return;
    try {
      await supabase.storage.from(DOCUMENT_STORAGE_BUCKET).remove([parsed.storagePath]);
    } catch {
      // Ignore cleanup error if file was already removed
    }
  },

  async upsertPriceDatabaseItem(item: PriceDatabaseItem, userId: string | null, fileName?: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('price_database_items').upsert({
      id: item.id,
      nomor: item.nomor,
      kode: item.kode,
      uraian: item.uraian,
      satuan: item.satuan,
      harga_satuan: item.hargaSatuan,
      kategori: item.kategori ?? null,
      sumber_file: item.sumber ?? fileName ?? null,
      created_by: userId,
    });
    if (error) throw error;
  },

  async bulkInsertPriceDatabase(
    items: PriceDatabaseItem[],
    mode: 'replace' | 'append',
    fileName: string,
    userId: string | null,
  ) {
    const client = assertReady(userId);
    if (!client) return;

    if (mode === 'replace') {
      const { error: delErr } = await client
        .from('price_database_items')
        .delete()
        .eq('created_by', userId);
      if (delErr) throw delErr;
    }

    const CHUNK = 200;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK).map((item) => ({
        id: isUuid(item.id) ? item.id : createRecordId('DB'),
        nomor: item.nomor,
        kode: item.kode,
        uraian: item.uraian,
        satuan: item.satuan,
        harga_satuan: item.hargaSatuan,
        kategori: item.kategori ?? null,
        sumber_file: item.sumber ?? fileName,
        created_by: userId,
      }));
      const { error } = await client.from('price_database_items').insert(slice);
      if (error) throw error;
    }
  },

  async clearPriceDatabase(userId: string | null) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client
      .from('price_database_items')
      .delete()
      .eq('created_by', userId);
    if (error) throw error;
  },

  async fetchUsersAndMembers(): Promise<{
    profiles: ProfileRecord[];
    members: ProjectMemberRecord[];
  }> {
    if (!isSupabaseConfigured || !supabase) {
      return { profiles: [], members: [] };
    }
    const [profRes, memRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: true }),
      supabase.from('project_members').select('*').order('created_at', { ascending: true }),
    ]);
    if (profRes.error) throw profRes.error;
    if (memRes.error) throw memRes.error;

    const localMap = loadLocalRoutePermissionsMap();
    const hasDbColumn = (profRes.data ?? []).some((r: Record<string, unknown>) => 'allowed_routes' in r);

    const profiles: ProfileRecord[] = (profRes.data ?? []).map((r: Record<string, unknown>) => {
      const id = String(r.id);
      const dbRoutes = 'allowed_routes' in r ? sanitizeRouteList(r.allowed_routes) : null;
      return {
        id,
        email: String(r.email ?? ''),
        fullName: String(r.full_name ?? ''),
        role: (r.role as AppUserRole) ?? 'viewer',
        jabatan: String(r.jabatan ?? 'Staf Proyek'),
        phone: String(r.phone ?? ''),
        allowedRoutes: hasDbColumn ? dbRoutes ?? localMap[id] ?? null : localMap[id] ?? null,
        createdAt: String(r.created_at ?? ''),
      };
    });

    const members: ProjectMemberRecord[] = (memRes.data ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      userId: String(r.user_id),
      memberRole: (r.member_role as ProjectMemberRole) ?? 'viewer',
      createdAt: String(r.created_at ?? ''),
    }));

    return { profiles, members };
  },

  async fetchCurrentUserAccess(userId: string | null): Promise<{
    role: AppUserRole | null;
    fullName: string | null;
    jabatan: string | null;
    allowedRoutes: NavRoute[] | null;
    projectMemberRoles: Record<string, ProjectMemberRole>;
  }> {
    if (!isSupabaseConfigured || !supabase || !userId) {
      return {
        role: null,
        fullName: null,
        jabatan: null,
        allowedRoutes: null,
        projectMemberRoles: {},
      };
    }
    const [profileRes, membersRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('project_members').select('project_id, member_role').eq('user_id', userId),
    ]);

    const projectMemberRoles: Record<string, ProjectMemberRole> = {};
    if (!membersRes.error && Array.isArray(membersRes.data)) {
      for (const m of membersRes.data as Record<string, unknown>[]) {
        const pid = m.project_id ? String(m.project_id) : '';
        const mRole = m.member_role as ProjectMemberRole | undefined;
        if (pid && (mRole === 'manager' || mRole === 'editor' || mRole === 'viewer')) {
          projectMemberRoles[pid] = mRole;
        }
      }
    }

    if (profileRes.error || !profileRes.data) {
      return {
        role: null,
        fullName: null,
        jabatan: null,
        allowedRoutes: loadLocalRoutePermissionsMap()[userId] ?? null,
        projectMemberRoles,
      };
    }
    const row = profileRes.data as Record<string, unknown>;
    const role = (row.role as AppUserRole) ?? 'viewer';
    const fullName = typeof row.full_name === 'string' && row.full_name.trim() ? row.full_name.trim() : null;
    const jabatan = typeof row.jabatan === 'string' && row.jabatan.trim() ? row.jabatan.trim() : null;
    const localFallback = loadLocalRoutePermissionsMap()[userId] ?? null;
    const dbRoutes = 'allowed_routes' in row ? sanitizeRouteList(row.allowed_routes) : null;
    return {
      role,
      fullName,
      jabatan,
      allowedRoutes: dbRoutes ?? localFallback,
      projectMemberRoles,
    };
  },

  async updateUserAllowedRoutes(
    profileId: string,
    routes: NavRoute[] | null,
    userId: string | null,
  ): Promise<{ syncedToDb: boolean }> {
    const normalized = routes === null ? null : sanitizeRouteList(routes) ?? [];
    saveLocalRoutePermissions(profileId, normalized);

    const client = assertReady(userId);
    if (!client) return { syncedToDb: false };

    const { error } = await client
      .from('profiles')
      .update({ allowed_routes: normalized })
      .eq('id', profileId);

    if (error) {
      const code = (error as { code?: string }).code ?? '';
      const msg = (error.message ?? '').toLowerCase();
      // Jika kolom allowed_routes belum ditambahkan di Supabase, tetap sukses via penyimpanan lokal
      if (code === '42703' || code === 'PGRST204' || msg.includes('allowed_routes')) {
        return { syncedToDb: false };
      }
      throw error;
    }

    return { syncedToDb: true };
  },

  async updateUserProfile(
    profileId: string,
    patch: Partial<{
      fullName: string;
      jabatan: string;
      phone: string;
      role: AppUserRole;
    }>,
    userId: string | null,
  ) {
    const client = assertReady(userId);
    if (!client) return;
    const payload: Record<string, unknown> = {};
    if (patch.fullName !== undefined) payload.full_name = patch.fullName.trim();
    if (patch.jabatan !== undefined) payload.jabatan = patch.jabatan.trim();
    if (patch.phone !== undefined) payload.phone = patch.phone.trim() || null;
    if (patch.role !== undefined) payload.role = patch.role;
    const { error } = await client.from('profiles').update(payload).eq('id', profileId);
    if (error) throw error;
  },

  async upsertProjectMember(
    projectId: string,
    targetUserId: string,
    memberRole: ProjectMemberRole,
    userId: string | null,
  ) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client.from('project_members').upsert(
      {
        project_id: projectId,
        user_id: targetUserId,
        member_role: memberRole,
      },
      { onConflict: 'project_id,user_id' },
    );
    if (error) throw error;
  },

  async deleteProjectMember(
    projectId: string,
    targetUserId: string,
    userId: string | null,
  ) {
    const client = assertReady(userId);
    if (!client) return;
    const { error } = await client
      .from('project_members')
      .delete()
      .eq('project_id', projectId)
      .eq('user_id', targetUserId);
    if (error) throw error;
  },
};

