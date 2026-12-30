import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  Fuel,
  Gauge,
  LayoutGrid,
  List,
  MapPin,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  Wallet,
  Wrench,
  XCircle,
} from 'lucide-react';
import { createRecordId } from '../../lib/supabaseSync';
import { EquipmentItem, Project, Vendor, Worker } from '../../types';
import {
  DEFAULT_CHECKLIST,
  EquipmentCondition,
  EquipmentLogEntry,
  EquipmentLogType,
  EquipmentMeta,
  EquipmentMetaMap,
  FuelType,
  InspectionChecklist,
  buildEquipmentCardHtml,
  buildFleetReportHtml,
  computeServiceHealth,
  computeUnitMetrics,
  downloadEquipmentCardPdf,
  downloadFleetReportPdf,
  exportEquipmentCsv,
  exportEquipmentExcel,
  getEquipmentLogStorageKey,
  loadEquipmentLogs,
  loadEquipmentMetaMap,
  saveEquipmentLogs,
  saveEquipmentMetaMap,
} from '../../utils/equipment';
import { formatNumberID, formatRupiah } from '../../utils/format';
import { formatShortDateID, getTodayIsoWib } from '../../utils/workforce';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { PrintPreviewModal, PrintPreviewPayload } from '../PrintPreviewModal';
import { EquipmentAnalyticsPanel, EquipmentMaintenancePanel } from './EquipmentAnalytics';
import { EquipmentDetailModal } from './EquipmentDetailModal';

export type { EquipmentLogEntry, EquipmentLogType } from '../../utils/equipment';

export interface EquipmentViewProps {
  items: EquipmentItem[];
  project?: Project;
  workers?: Worker[];
  vendors?: Vendor[];
  readOnly?: boolean;
  onAddItem: (item: EquipmentItem) => void;
  onUpdateItem: (id: string, patch: Partial<EquipmentItem>) => void;
  onDeleteItem: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

type EquipmentTab = 'fleet' | 'logs' | 'maintenance' | 'analytics';
type ViewMode = 'cards' | 'table';

const JENIS_OPTIONS: EquipmentItem['jenis'][] = ['Alat Berat', 'Alat Ringan', 'Survey', 'K3'];
const KEPEMILIKAN_OPTIONS: EquipmentItem['kepemilikan'][] = ['Milik Sendiri', 'Sewa'];
const STATUS_OPTIONS: EquipmentItem['status'][] = ['Tersedia', 'Digunakan', 'Perawatan'];
const KONDISI_OPTIONS: EquipmentCondition[] = ['Baik', 'Perlu Cek', 'Rusak'];
const FUEL_OPTIONS: FuelType[] = ['Solar', 'Bensin', 'Listrik', 'Manual'];
const LOG_TYPE_OPTIONS: EquipmentLogType[] = ['Pemakaian', 'BBM', 'Servis', 'Mobilisasi', 'Inspeksi'];

const CHECKLIST_LABELS: { key: keyof InspectionChecklist; label: string }[] = [
  { key: 'oliMesin', label: 'Oli Mesin & Pendingin' },
  { key: 'remKemudi', label: 'Rem & Sistem Kemudi' },
  { key: 'hidrolikKabel', label: 'Hidrolik / Kabel / Sling' },
  { key: 'banTrack', label: 'Ban / Track / Rangka' },
  { key: 'aparK3', label: 'APAR & Kelengkapan K3' },
];

const STATUS_STYLE: Record<EquipmentItem['status'], string> = {
  Tersedia: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  Digunakan: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  Perawatan: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
};

const KONDISI_STYLE: Record<EquipmentCondition, string> = {
  Baik: 'text-emerald-400',
  'Perlu Cek': 'text-amber-400',
  Rusak: 'text-rose-400',
};

const LOG_BADGE_STYLE: Record<EquipmentLogType, string> = {
  Pemakaian: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  BBM: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Servis: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Mobilisasi: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  Inspeksi: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
};

function parseDecimalInput(raw: string): number {
  const cleaned = raw.trim().replace(/[^0-9.,-]/g, '').replace(',', '.');
  const val = Number(cleaned);
  return Number.isFinite(val) && val >= 0 ? val : 0;
}

function parseCurrencyInput(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  const val = Number(digits);
  return Number.isFinite(val) && val >= 0 ? val : 0;
}

export function EquipmentView({
  items,
  project,
  workers = [],
  vendors = [],
  readOnly = false,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onNotify,
}: EquipmentViewProps) {
  const logStorageKey = getEquipmentLogStorageKey(project?.id);

  const [tab, setTab] = useState<EquipmentTab>('fleet');
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const [search, setSearch] = useState('');
  const [jenisFilter, setJenisFilter] = useState<string>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [kondisiFilter, setKondisiFilter] = useState<string>('ALL');

  const [logSearch, setLogSearch] = useState('');
  const [logTypeFilter, setLogTypeFilter] = useState<string>('ALL');
  const [logUnitFilter, setLogUnitFilter] = useState<string>('ALL');

  const [logs, setLogs] = useState<EquipmentLogEntry[]>(() => loadEquipmentLogs(logStorageKey));
  const [metaMap, setMetaMap] = useState<EquipmentMetaMap>(() => loadEquipmentMetaMap(project?.id));

  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<EquipmentItem | null>(null);
  const [deleteUnitTarget, setDeleteUnitTarget] = useState<EquipmentItem | null>(null);
  const [deleteLogTarget, setDeleteLogTarget] = useState<EquipmentLogEntry | null>(null);
  const [detailUnitId, setDetailUnitId] = useState<string | null>(null);
  const [printPreview, setPrintPreview] = useState<PrintPreviewPayload | null>(null);

  const [logModalOpen, setLogModalOpen] = useState(false);

  // Sync localStorage state if project changes without remount
  useEffect(() => {
    setLogs(loadEquipmentLogs(logStorageKey));
    setMetaMap(loadEquipmentMetaMap(project?.id));
  }, [logStorageKey, project?.id]);

  const persistLogs = (next: EquipmentLogEntry[]) => {
    setLogs(next);
    saveEquipmentLogs(logStorageKey, next);
  };

  const persistMetaMap = (next: EquipmentMetaMap) => {
    setMetaMap(next);
    saveEquipmentMetaMap(project?.id, next);
  };

  const updateUnitMeta = (unitId: string, patch: Partial<EquipmentMeta>) => {
    const next: EquipmentMetaMap = {
      ...metaMap,
      [unitId]: {
        ...(metaMap[unitId] ?? {}),
        ...patch,
      },
    };
    persistMetaMap(next);
  };

  const [unitForm, setUnitForm] = useState({
    kode: '',
    nama: '',
    jenis: 'Alat Berat' as EquipmentItem['jenis'],
    kepemilikan: 'Milik Sendiri' as EquipmentItem['kepemilikan'],
    status: 'Tersedia' as EquipmentItem['status'],
    lokasi: '',
    operator: '',
    biayaHarian: '',
    merkModel: '',
    tahunBuat: '',
    noSeri: '',
    bahanBakar: 'Solar' as FuelType,
    hmSaatIni: '0',
    intervalServisJam: '250',
    hmServisTerakhir: '0',
    kondisi: 'Baik' as EquipmentCondition,
    vendorSewa: '',
    kontrakMulai: '',
    kontrakSelesai: '',
    catatanTeknis: '',
  });

  const [logForm, setLogForm] = useState({
    equipmentId: '',
    tipe: 'Pemakaian' as EquipmentLogType,
    tanggal: getTodayIsoWib(),
    hmAwal: '',
    hmAkhir: '',
    jamOperasi: '',
    bbmLiter: '',
    biaya: '',
    operator: '',
    lokasi: '',
    catatan: '',
    servisSelesai: true,
    checklist: { ...DEFAULT_CHECKLIST } as InspectionChecklist,
  });

  const allMetrics = useMemo(
    () => computeUnitMetrics(items, logs, metaMap),
    [items, logs, metaMap],
  );

  const metricsById = useMemo(() => {
    const map = new Map<string, (typeof allMetrics)[number]>();
    for (const m of allMetrics) {
      map.set(m.equipment.id, m);
    }
    return map;
  }, [allMetrics]);

  const kpis = useMemo(() => {
    const ownedCount = items.filter((e) => e.kepemilikan === 'Milik Sendiri').length;
    const rentedCount = items.filter((e) => e.kepemilikan === 'Sewa').length;
    const activeCount = items.filter((e) => e.status === 'Digunakan').length;
    const readyCount = items.filter((e) => e.status === 'Tersedia').length;
    const maintCount = items.filter((e) => e.status === 'Perawatan').length;
    const dailyRental = items
      .filter((e) => e.kepemilikan === 'Sewa' && e.status !== 'Perawatan')
      .reduce((s, e) => s + (Number(e.biayaHarian) || 0), 0);

    const overdueService = allMetrics.filter((m) => m.serviceHealth.state === 'overdue').length;
    const soonService = allMetrics.filter((m) => m.serviceHealth.state === 'soon').length;
    const contractAlerts = allMetrics.filter(
      (m) => m.contractStatus.state === 'expiring' || m.contractStatus.state === 'expired',
    ).length;
    const condAlerts = allMetrics.filter(
      (m) => m.meta.kondisi === 'Perlu Cek' || m.meta.kondisi === 'Rusak',
    ).length;

    const attentionCount = allMetrics.filter(
      (m) =>
        m.serviceHealth.state === 'overdue' ||
        m.serviceHealth.state === 'soon' ||
        m.contractStatus.state === 'expiring' ||
        m.contractStatus.state === 'expired' ||
        m.meta.kondisi === 'Perlu Cek' ||
        m.meta.kondisi === 'Rusak',
    ).length;

    return {
      totalUnits: items.length,
      ownedCount,
      rentedCount,
      activeCount,
      readyCount,
      maintCount,
      dailyRental,
      overdueService,
      soonService,
      contractAlerts,
      condAlerts,
      attentionCount,
    };
  }, [items, allMetrics]);

  const filteredMetrics = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMetrics.filter((m) => {
      const eq = m.equipment;
      const cond = m.meta.kondisi ?? 'Baik';
      if (jenisFilter !== 'ALL' && eq.jenis !== jenisFilter) return false;
      if (ownerFilter !== 'ALL' && eq.kepemilikan !== ownerFilter) return false;
      if (statusFilter !== 'ALL' && eq.status !== statusFilter) return false;
      if (kondisiFilter !== 'ALL' && cond !== kondisiFilter) return false;
      if (q) {
        const hay = `${eq.kode} ${eq.nama} ${m.meta.merkModel ?? ''} ${m.meta.noSeri ?? ''} ${eq.operator} ${eq.lokasi} ${m.meta.vendorSewa ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allMetrics, search, jenisFilter, ownerFilter, statusFilter, kondisiFilter]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (logTypeFilter !== 'ALL' && l.tipe !== logTypeFilter) return false;
      if (logUnitFilter !== 'ALL' && l.equipmentId !== logUnitFilter) return false;
      if (q) {
        const hay = `${l.equipmentKode} ${l.equipmentNama} ${l.operator} ${l.lokasi} ${l.catatan} ${l.tipe}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, logTypeFilter, logUnitFilter, logSearch]);

  const logSummary = useMemo(() => {
    const totalHours = filteredLogs.reduce((s, l) => s + (Number(l.jamOperasi) || 0), 0);
    const totalFuelLiter = filteredLogs.reduce((s, l) => s + (Number(l.bbmLiter) || 0), 0);
    const fuelCost = filteredLogs
      .filter((l) => l.tipe === 'BBM')
      .reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    const serviceCost = filteredLogs
      .filter((l) => l.tipe === 'Servis')
      .reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    const totalCost = filteredLogs.reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    return { totalHours, totalFuelLiter, fuelCost, serviceCost, totalCost };
  }, [filteredLogs]);

  const hasFleetFilter =
    Boolean(search.trim()) ||
    jenisFilter !== 'ALL' ||
    ownerFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    kondisiFilter !== 'ALL';

  const resetFleetFilters = () => {
    setSearch('');
    setJenisFilter('ALL');
    setOwnerFilter('ALL');
    setStatusFilter('ALL');
    setKondisiFilter('ALL');
  };

  const openAddUnit = () => {
    if (readOnly) return;
    setEditingUnit(null);
    const nextNum = String(items.length + 1).padStart(2, '0');
    setUnitForm({
      kode: `EQP-${nextNum}`,
      nama: '',
      jenis: 'Alat Berat',
      kepemilikan: 'Milik Sendiri',
      status: 'Tersedia',
      lokasi: project?.lokasi || 'Area Proyek',
      operator: '',
      biayaHarian: '',
      merkModel: '',
      tahunBuat: '',
      noSeri: '',
      bahanBakar: 'Solar',
      hmSaatIni: '0',
      intervalServisJam: '250',
      hmServisTerakhir: '0',
      kondisi: 'Baik',
      vendorSewa: '',
      kontrakMulai: '',
      kontrakSelesai: '',
      catatanTeknis: '',
    });
    setUnitModalOpen(true);
  };

  const openEditUnit = (eq: EquipmentItem) => {
    if (readOnly) return;
    const meta = metaMap[eq.id] ?? {};
    setEditingUnit(eq);
    setUnitForm({
      kode: eq.kode,
      nama: eq.nama,
      jenis: eq.jenis,
      kepemilikan: eq.kepemilikan,
      status: eq.status,
      lokasi: eq.lokasi,
      operator: eq.operator,
      biayaHarian: eq.biayaHarian ? String(eq.biayaHarian) : '',
      merkModel: meta.merkModel ?? '',
      tahunBuat: meta.tahunBuat ?? '',
      noSeri: meta.noSeri ?? '',
      bahanBakar: meta.bahanBakar ?? 'Solar',
      hmSaatIni: String(meta.hmSaatIni ?? 0),
      intervalServisJam: String(meta.intervalServisJam ?? 250),
      hmServisTerakhir: String(meta.hmServisTerakhir ?? 0),
      kondisi: meta.kondisi ?? 'Baik',
      vendorSewa: meta.vendorSewa ?? '',
      kontrakMulai: meta.kontrakMulai ?? '',
      kontrakSelesai: meta.kontrakSelesai ?? '',
      catatanTeknis: meta.catatanTeknis ?? '',
    });
    setUnitModalOpen(true);
  };

  const handleSaveUnit = (e: FormEvent) => {
    e.preventDefault();
    if (!unitForm.nama.trim()) return;

    const corePayload: Omit<EquipmentItem, 'id' | 'projectId'> = {
      kode: unitForm.kode.trim() || `EQP-${String(items.length + 1).padStart(2, '0')}`,
      nama: unitForm.nama.trim(),
      jenis: unitForm.jenis,
      kepemilikan: unitForm.kepemilikan,
      status: unitForm.status,
      lokasi: unitForm.lokasi.trim() || '-',
      operator: unitForm.operator.trim() || '-',
      biayaHarian: parseCurrencyInput(unitForm.biayaHarian),
    };

    const metaPayload: EquipmentMeta = {
      merkModel: unitForm.merkModel.trim() || undefined,
      tahunBuat: unitForm.tahunBuat.trim() || undefined,
      noSeri: unitForm.noSeri.trim() || undefined,
      bahanBakar: unitForm.bahanBakar,
      hmSaatIni: parseDecimalInput(unitForm.hmSaatIni),
      intervalServisJam: parseDecimalInput(unitForm.intervalServisJam),
      hmServisTerakhir: parseDecimalInput(unitForm.hmServisTerakhir),
      kondisi: unitForm.kondisi,
      vendorSewa: unitForm.kepemilikan === 'Sewa' ? unitForm.vendorSewa.trim() || undefined : undefined,
      kontrakMulai: unitForm.kepemilikan === 'Sewa' ? unitForm.kontrakMulai || undefined : undefined,
      kontrakSelesai: unitForm.kepemilikan === 'Sewa' ? unitForm.kontrakSelesai || undefined : undefined,
      catatanTeknis: unitForm.catatanTeknis.trim() || undefined,
      lastInspeksiTanggal: editingUnit ? metaMap[editingUnit.id]?.lastInspeksiTanggal : undefined,
    };

    if (editingUnit) {
      onUpdateItem(editingUnit.id, corePayload);
      updateUnitMeta(editingUnit.id, metaPayload);
      onNotify(`Data unit "${corePayload.nama}" berhasil diperbarui.`);
    } else {
      // Gunakan UUID valid agar sinkronisasi Supabase dan metadata lokal tetap tertaut pada ID yang sama
      const newId = createRecordId('EQP');
      onAddItem({ id: newId, projectId: project?.id ?? null, ...corePayload });
      updateUnitMeta(newId, metaPayload);
      onNotify(`Unit "${corePayload.nama}" berhasil ditambahkan ke armada.`);
    }

    setUnitModalOpen(false);
  };

  const openLogModal = (eq?: EquipmentItem, defaultType: EquipmentLogType = 'Pemakaian') => {
    if (readOnly) return;
    const target = eq ?? items[0];
    if (!target) {
      onNotify('Tambahkan minimal satu unit peralatan terlebih dahulu.', 'warning');
      return;
    }
    const meta = metaMap[target.id] ?? {};
    const hmNow = Number(meta.hmSaatIni) || 0;
    setLogForm({
      equipmentId: target.id,
      tipe: defaultType,
      tanggal: getTodayIsoWib(),
      hmAwal: hmNow > 0 ? String(hmNow) : '',
      hmAkhir: '',
      jamOperasi: '',
      bbmLiter: '',
      biaya: '',
      operator: target.operator !== '-' ? target.operator : '',
      lokasi: target.lokasi !== '-' ? target.lokasi : '',
      catatan: '',
      servisSelesai: true,
      checklist: { ...DEFAULT_CHECKLIST },
    });
    setLogModalOpen(true);
  };

  const handleLogUnitSelect = (nextId: string) => {
    const eq = items.find((i) => i.id === nextId);
    const meta = metaMap[nextId] ?? {};
    const hmNow = Number(meta.hmSaatIni) || 0;
    setLogForm((prev) => ({
      ...prev,
      equipmentId: nextId,
      hmAwal: hmNow > 0 ? String(hmNow) : '',
      hmAkhir: '',
      operator: eq && eq.operator !== '-' ? eq.operator : prev.operator,
      lokasi: eq && eq.lokasi !== '-' ? eq.lokasi : prev.lokasi,
    }));
  };

  const computedHoursFromHm = useMemo(() => {
    if (logForm.tipe !== 'Pemakaian') return 0;
    const start = parseDecimalInput(logForm.hmAwal);
    const end = parseDecimalInput(logForm.hmAkhir);
    if (logForm.hmAkhir.trim() && end > start) {
      return Number((end - start).toFixed(1));
    }
    return 0;
  }, [logForm.tipe, logForm.hmAwal, logForm.hmAkhir]);

  const bbmLiterVal = parseDecimalInput(logForm.bbmLiter);
  const logCostVal = parseCurrencyInput(logForm.biaya);
  const bbmPricePerLiter = bbmLiterVal > 0 && logCostVal > 0 ? Math.round(logCostVal / bbmLiterVal) : 0;

  const handleSaveLog = (e: FormEvent) => {
    e.preventDefault();
    const eq = items.find((i) => i.id === logForm.equipmentId);
    if (!eq) return;

    const currentMeta = metaMap[eq.id] ?? {};
    const hmAwalVal = parseDecimalInput(logForm.hmAwal);
    const hmAkhirVal = parseDecimalInput(logForm.hmAkhir);
    const manualHours = parseDecimalInput(logForm.jamOperasi);
    const jamOperasi =
      logForm.tipe === 'Pemakaian'
        ? computedHoursFromHm > 0
          ? computedHoursFromHm
          : manualHours
        : logForm.tipe === 'Servis'
          ? manualHours
          : 0;

    let catatan = logForm.catatan.trim();
    const nextMetaPatch: Partial<EquipmentMeta> = {};
    const nextCorePatch: Partial<EquipmentItem> = {};

    if (logForm.tipe === 'Pemakaian') {
      if (logForm.hmAkhir.trim() && hmAkhirVal > (Number(currentMeta.hmSaatIni) || 0)) {
        nextMetaPatch.hmSaatIni = hmAkhirVal;
      } else if (!logForm.hmAkhir.trim() && jamOperasi > 0) {
        nextMetaPatch.hmSaatIni = Number(((Number(currentMeta.hmSaatIni) || 0) + jamOperasi).toFixed(1));
      }
      if (eq.status === 'Tersedia') {
        nextCorePatch.status = 'Digunakan';
      }
      if (logForm.lokasi.trim() && logForm.lokasi.trim() !== eq.lokasi) {
        nextCorePatch.lokasi = logForm.lokasi.trim();
      }
      if (logForm.operator.trim() && logForm.operator.trim() !== eq.operator) {
        nextCorePatch.operator = logForm.operator.trim();
      }
    } else if (logForm.tipe === 'Servis') {
      if (logForm.servisSelesai) {
        nextMetaPatch.hmServisTerakhir = Number(currentMeta.hmSaatIni) || 0;
        if (eq.status === 'Perawatan') {
          nextCorePatch.status = 'Tersedia';
        }
        catatan = catatan || 'Servis berkala selesai';
      } else {
        nextCorePatch.status = 'Perawatan';
        catatan = catatan || 'Unit masuk perawatan / perbaikan';
      }
    } else if (logForm.tipe === 'Mobilisasi') {
      if (logForm.lokasi.trim()) {
        nextCorePatch.lokasi = logForm.lokasi.trim();
      }
      if (logForm.operator.trim()) {
        nextCorePatch.operator = logForm.operator.trim();
      }
      catatan = catatan || `Mobilisasi ke ${logForm.lokasi.trim() || 'lokasi baru'}`;
    } else if (logForm.tipe === 'Inspeksi') {
      const failedItems = CHECKLIST_LABELS.filter((c) => !logForm.checklist[c.key]).map((c) => c.label);
      const nextCondition: EquipmentCondition =
        failedItems.length === 0 ? 'Baik' : failedItems.length <= 2 ? 'Perlu Cek' : 'Rusak';
      nextMetaPatch.kondisi = nextCondition;
      nextMetaPatch.lastInspeksiTanggal = logForm.tanggal;
      const summaryText =
        failedItems.length === 0
          ? 'P2H Lengkap: 5/5 Lolos (Kondisi Baik)'
          : `P2H Catatan: ${5 - failedItems.length}/5 Lolos · Perlu cek: ${failedItems.join(', ')}`;
      catatan = catatan ? `${summaryText} — ${catatan}` : summaryText;
    }

    const entry: EquipmentLogEntry = {
      id: `EQLOG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      equipmentId: eq.id,
      equipmentKode: eq.kode,
      equipmentNama: eq.nama,
      tipe: logForm.tipe,
      tanggal: logForm.tanggal,
      jamOperasi,
      hmAwal: logForm.tipe === 'Pemakaian' && logForm.hmAwal.trim() ? hmAwalVal : undefined,
      hmAkhir: logForm.tipe === 'Pemakaian' && logForm.hmAkhir.trim() ? hmAkhirVal : undefined,
      bbmLiter: logForm.tipe === 'BBM' ? bbmLiterVal : undefined,
      biaya: logForm.tipe === 'Inspeksi' ? 0 : logCostVal,
      operator: logForm.operator.trim() || eq.operator || '-',
      lokasi: logForm.lokasi.trim() || eq.lokasi || '-',
      catatan,
      checklist: logForm.tipe === 'Inspeksi' ? { ...logForm.checklist } : undefined,
      servisSelesai: logForm.tipe === 'Servis' ? logForm.servisSelesai : undefined,
      createdAt: new Date().toISOString(),
    };

    persistLogs([entry, ...logs]);
    if (Object.keys(nextMetaPatch).length > 0) {
      updateUnitMeta(eq.id, nextMetaPatch);
    }
    if (Object.keys(nextCorePatch).length > 0) {
      onUpdateItem(eq.id, nextCorePatch);
    }

    onNotify(`Log ${entry.tipe} untuk ${eq.kode} berhasil dicatat.`);
    setLogModalOpen(false);
  };

  const handleConfirmDeleteUnit = () => {
    if (!deleteUnitTarget) return;
    const id = deleteUnitTarget.id;
    onDeleteItem(id);

    const nextMeta = { ...metaMap };
    delete nextMeta[id];
    persistMetaMap(nextMeta);
    persistLogs(logs.filter((l) => l.equipmentId !== id));

    if (detailUnitId === id) setDetailUnitId(null);
    onNotify(`Unit "${deleteUnitTarget.nama}" dihapus dari armada.`, 'warning');
    setDeleteUnitTarget(null);
  };

  const handleConfirmDeleteLog = () => {
    if (!deleteLogTarget) return;
    persistLogs(logs.filter((l) => l.id !== deleteLogTarget.id));
    onNotify(`Log ${deleteLogTarget.tipe} (${deleteLogTarget.equipmentKode}) dihapus.`, 'warning');
    setDeleteLogTarget(null);
  };

  const handleOpenFleetPrint = () => {
    setPrintPreview({
      title: 'Laporan Armada & Operasional Equipment',
      subtitle: `${project?.nama ?? 'Proyek'} · ${filteredMetrics.length} Unit · A4 Lanskap`,
      orientation: 'landscape',
      bodyHtml: buildFleetReportHtml(filteredMetrics, project),
      onDownloadPdf: () => downloadFleetReportPdf(filteredMetrics, project),
    });
  };

  const handleOpenCardPrint = (metric: (typeof allMetrics)[number]) => {
    const unitLogs = logs.filter((l) => l.equipmentId === metric.equipment.id);
    setPrintPreview({
      title: `Kartu Alat — ${metric.equipment.kode}`,
      subtitle: `${metric.equipment.nama} · Riwayat Operasional & Servis · A4 Potret`,
      orientation: 'portrait',
      bodyHtml: buildEquipmentCardHtml(metric, unitLogs, project),
      onDownloadPdf: () => downloadEquipmentCardPdf(metric, unitLogs, project),
    });
  };

  const detailMetric = detailUnitId ? metricsById.get(detailUnitId) ?? null : null;
  const detailLogs = useMemo(
    () => (detailUnitId ? logs.filter((l) => l.equipmentId === detailUnitId) : []),
    [detailUnitId, logs],
  );

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display font-bold text-xl sm:text-2xl text-white">
            Equipment &amp; Armada Alat
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Kelola armada alat berat &amp; ringan, Hour Meter (HM), jadwal servis, BBM, inspeksi P2H, serta kontrak sewa.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenFleetPrint}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-amber-400/60 hover:text-amber-300 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Cetak
          </button>
          <button
            type="button"
            onClick={() => {
              exportEquipmentExcel(allMetrics, logs, project);
              onNotify('Laporan Excel armada peralatan berhasil diunduh.');
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-emerald-400/60 hover:text-emerald-300 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            type="button"
            onClick={() => {
              exportEquipmentCsv(tab === 'logs' ? 'logs' : 'fleet', filteredMetrics, filteredLogs, project);
              onNotify('Berkas CSV equipment berhasil diunduh.');
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 hover:text-sky-300 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => openLogModal(undefined, 'Pemakaian')}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-sky-500/45 bg-sky-500/10 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 cursor-pointer"
              >
                <ClipboardList className="w-3.5 h-3.5" /> Catat Log
              </button>
              <button
                type="button"
                onClick={openAddUnit}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Alat
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs text-slate-400">Total Unit</span>
            <Wrench className="w-4 h-4 text-sky-400 shrink-0" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1.5">
            {kpis.totalUnits}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {kpis.ownedCount} milik sendiri · {kpis.rentedCount} sewa
          </div>
        </div>

        <div className="kas-card rounded-xl p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs text-slate-400">Status Operasional</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
          <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums mt-1.5">
            {kpis.activeCount} <span className="text-sm font-semibold text-emerald-300">Aktif</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {kpis.readyCount} tersedia · {kpis.maintCount} perawatan
          </div>
        </div>

        <div className="kas-card rounded-xl p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs text-slate-400">Biaya Sewa / Hari</span>
            <Wallet className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <div className="font-mono text-lg sm:text-xl font-bold text-amber-400 tabular-nums mt-1.5 truncate">
            {formatRupiah(kpis.dailyRental)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 truncate">
            Est. 25 hr: {formatRupiah(kpis.dailyRental * 25)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTab('maintenance')}
          className={`kas-card rounded-xl p-4 text-left transition-colors cursor-pointer ${
            kpis.attentionCount > 0 ? 'hover:border-rose-500/60' : 'hover:border-emerald-500/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs text-slate-400">Perlu Perhatian</span>
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                kpis.overdueService > 0 || kpis.condAlerts > 0
                  ? 'text-rose-400'
                  : kpis.attentionCount > 0
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            />
          </div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums mt-1.5 ${
              kpis.overdueService > 0
                ? 'text-rose-400'
                : kpis.attentionCount > 0
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }`}
          >
            {kpis.attentionCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {kpis.overdueService + kpis.soonService} servis · {kpis.contractAlerts} kontrak
          </div>
        </button>
      </div>

      {/* Tab Switcher */}
      <div className="max-w-full overflow-x-auto pb-1">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#081322] border border-[#1B2F4A] min-w-max">
          {(
            [
              { id: 'fleet', label: 'Armada Alat', icon: Wrench },
              { id: 'logs', label: `Log & Servis (${logs.length})`, icon: ClipboardList },
              {
                id: 'maintenance',
                label: 'Jadwal Servis & Kontrak',
                icon: CalendarClock,
                badge: kpis.attentionCount > 0 ? kpis.attentionCount : 0,
              },
              { id: 'analytics', label: 'Analitik Armada', icon: BarChart3 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#E8831A] text-[#110C04]'
                    : 'text-slate-300 hover:text-white hover:bg-[#102038]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
                {'badge' in t && t.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                      active ? 'bg-[#110C04]/20 text-[#110C04]' : 'bg-rose-500 text-white'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: ARMADA ALAT */}
      {tab === 'fleet' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="kas-card rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kode, nama alat, merk, no. seri, operator, lokasi, atau vendor..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={jenisFilter}
                onChange={(e) => setJenisFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL">Semua Jenis</option>
                {JENIS_OPTIONS.map((j) => (
                  <option key={j} value={j}>{j}</option>
                ))}
              </select>
              <select
                value={ownerFilter}
                onChange={(e) => setOwnerFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL">Milik / Sewa</option>
                {KEPEMILIKAN_OPTIONS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL">Semua Status</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                value={kondisiFilter}
                onChange={(e) => setKondisiFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL">Semua Kondisi</option>
                {KONDISI_OPTIONS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
              {hasFleetFilter && (
                <button
                  type="button"
                  onClick={resetFleetFilters}
                  className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-[#243E61] bg-[#081322] text-xs text-slate-300 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
              )}
              <div className="inline-flex rounded-lg border border-[#1E3552] bg-[#081322] p-0.5 ml-auto">
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'cards' ? 'bg-[#17304F] text-amber-300' : 'text-slate-400 hover:text-white'}`}
                  aria-label="Tampilan Kartu"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'table' ? 'bg-[#17304F] text-amber-300' : 'text-slate-400 hover:text-white'}`}
                  aria-label="Tampilan Tabel"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {filteredMetrics.length === 0 ? (
            <div className="kas-card rounded-xl p-10 text-center space-y-3">
              <Wrench className="w-10 h-10 text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-white">
                {items.length === 0 ? 'Belum ada unit peralatan terdaftar' : 'Tidak ada unit yang cocok dengan filter'}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {items.length === 0
                  ? 'Tambahkan excavator, molen, genset, total station, atau perlengkapan K3 untuk mulai memantau jam kerja, BBM, dan jadwal servis.'
                  : 'Coba ubah kata kunci pencarian atau reset filter untuk menampilkan seluruh armada.'}
              </p>
              {!readOnly && items.length === 0 && (
                <button
                  type="button"
                  onClick={openAddUnit}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Tambah Alat Pertama
                </button>
              )}
            </div>
          ) : viewMode === 'cards' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredMetrics.map((m) => {
                const { equipment: eq, meta, serviceHealth: sh, contractStatus: cs } = m;
                const kondisi = meta.kondisi ?? 'Baik';
                const barCls =
                  sh.state === 'overdue'
                    ? 'bg-rose-500'
                    : sh.state === 'soon'
                      ? 'bg-amber-400'
                      : sh.state === 'ok'
                        ? 'bg-emerald-400'
                        : 'bg-slate-600';

                return (
                  <div key={eq.id} className="kas-card rounded-xl p-4 flex flex-col gap-3.5 hover:border-[#2B4B75] transition-colors">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setDetailUnitId(eq.id)}
                        className="text-left min-w-0 group cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-mono font-semibold text-amber-400">{eq.kode}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400">{eq.jenis}</span>
                          <span className="text-slate-600">·</span>
                          <span className={eq.kepemilikan === 'Sewa' ? 'text-amber-300' : 'text-sky-300'}>
                            {eq.kepemilikan}
                          </span>
                        </div>
                        <h3 className="font-display font-semibold text-[15px] text-white group-hover:text-amber-300 transition-colors mt-0.5 truncate">
                          {eq.nama}
                        </h3>
                        {meta.merkModel && (
                          <div className="text-[11px] text-slate-400 truncate">
                            {meta.merkModel}
                            {meta.noSeri ? ` · SN: ${meta.noSeri}` : ''}
                          </div>
                        )}
                      </button>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${STATUS_STYLE[eq.status]}`}
                      >
                        {eq.status}
                      </span>
                    </div>

                    {/* HM & Service Health Bar */}
                    <div className="rounded-lg bg-[#081322] border border-[#152842] p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <Gauge className="w-3.5 h-3.5 text-amber-400" />
                          HM <strong className="font-mono text-white">{formatNumberID(meta.hmSaatIni ?? 0, 1)}</strong> j
                        </span>
                        <span
                          className={`font-semibold ${
                            sh.state === 'overdue'
                              ? 'text-rose-400'
                              : sh.state === 'soon'
                                ? 'text-amber-400'
                                : sh.state === 'ok'
                                  ? 'text-emerald-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {sh.state === 'untracked' ? 'Servis belum diatur' : sh.label}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#0E2038] overflow-hidden">
                        <div className={`h-full rounded-full ${barCls}`} style={{ width: `${sh.state === 'untracked' ? 0 : sh.pct}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] text-slate-400 tabular-nums">
                        <span>Kondisi: <strong className={KONDISI_STYLE[kondisi]}>{kondisi}</strong></span>
                        <span>Log: {formatNumberID(m.totalHours, 1)} j · BBM: {formatNumberID(m.totalFuelLiter, 0)} L</span>
                      </div>
                    </div>

                    {/* Metadata */}
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-slate-300">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <User className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">{eq.operator || '-'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">{eq.lokasi || '-'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Wallet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="font-mono text-[11px] truncate">
                          {eq.biayaHarian > 0 ? `${formatRupiah(eq.biayaHarian)}/hr` : 'Milik / -'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {eq.kepemilikan === 'Sewa' && cs.state !== 'none' ? (
                          <>
                            <CalendarClock
                              className={`w-3.5 h-3.5 shrink-0 ${
                                cs.state === 'expired'
                                  ? 'text-rose-400'
                                  : cs.state === 'expiring'
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                              }`}
                            />
                            <span
                              className={`text-[11px] truncate font-medium ${
                                cs.state === 'expired'
                                  ? 'text-rose-400'
                                  : cs.state === 'expiring'
                                    ? 'text-amber-400'
                                    : 'text-slate-300'
                              }`}
                            >
                              {cs.label}
                            </span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            <span className="text-[11px] text-slate-400 truncate">
                              {meta.lastInspeksiTanggal
                                ? `P2H: ${formatShortDateID(meta.lastInspeksiTanggal)}`
                                : 'Belum P2H'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Footer Controls */}
                    <div className="pt-2.5 border-t border-[#152842] flex flex-wrap items-center justify-between gap-2 mt-auto">
                      {!readOnly ? (
                        <select
                          value={eq.status}
                          onChange={(e) => {
                            const next = e.target.value as EquipmentItem['status'];
                            onUpdateItem(eq.id, { status: next });
                            onNotify(`Status ${eq.kode} diubah menjadi ${next}.`);
                          }}
                          className="h-7 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-[11px] text-white focus:outline-none focus:border-[#E8831A]"
                          aria-label={`Ubah status ${eq.nama}`}
                        >
                          {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-[11px] text-slate-400">Mode Lihat</span>
                      )}

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailUnitId(eq.id)}
                          className="h-7 px-2 rounded-md border border-[#243E61] bg-[#081322] text-[11px] text-slate-200 hover:border-sky-400/60 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer"
                          title="Detail 360°"
                        >
                          <Eye className="w-3 h-3" /> Detail
                        </button>
                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              onClick={() => openLogModal(eq, 'Pemakaian')}
                              className="h-7 w-7 rounded-md border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 flex items-center justify-center cursor-pointer"
                              title="Catat Pemakaian"
                              aria-label={`Catat pemakaian ${eq.nama}`}
                            >
                              <ClipboardList className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openLogModal(eq, 'BBM')}
                              className="h-7 w-7 rounded-md border border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 flex items-center justify-center cursor-pointer"
                              title="Catat BBM"
                              aria-label={`Catat BBM ${eq.nama}`}
                            >
                              <Fuel className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditUnit(eq)}
                              className="h-7 w-7 rounded-md border border-[#243E61] bg-[#081322] text-slate-300 hover:text-amber-300 hover:border-amber-400/50 flex items-center justify-center cursor-pointer"
                              title="Edit Unit"
                              aria-label={`Edit ${eq.nama}`}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteUnitTarget(eq)}
                              className="h-7 w-7 rounded-md border border-[#243E61] bg-[#081322] text-slate-400 hover:text-rose-400 hover:border-rose-500/50 flex items-center justify-center cursor-pointer"
                              title="Hapus Unit"
                              aria-label={`Hapus ${eq.nama}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="kas-card rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[960px] text-[12.5px]">
                  <thead className="bg-[#081424]">
                    <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                      <th className="py-3 px-4">Kode &amp; Unit</th>
                      <th className="py-3 px-3">Jenis / Milik</th>
                      <th className="py-3 px-3">Status &amp; Kondisi</th>
                      <th className="py-3 px-3">Operator &amp; Lokasi</th>
                      <th className="py-3 px-3 text-right">HM Kini</th>
                      <th className="py-3 px-3">Servis Berikutnya</th>
                      <th className="py-3 px-3 text-right">Biaya/Hari</th>
                      <th className="py-3 px-4 text-right w-40">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152842]">
                    {filteredMetrics.map((m) => {
                      const { equipment: eq, meta, serviceHealth: sh } = m;
                      const kondisi = meta.kondisi ?? 'Baik';
                      return (
                        <tr key={eq.id} className="hover:bg-[#102038] transition-colors">
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => setDetailUnitId(eq.id)}
                              className="text-left group cursor-pointer"
                            >
                              <div className="font-mono text-xs text-amber-400">{eq.kode}</div>
                              <div className="font-medium text-white group-hover:text-amber-300 transition-colors">
                                {eq.nama}
                              </div>
                              {meta.merkModel && (
                                <div className="text-[11px] text-slate-400">{meta.merkModel}</div>
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <div className="text-slate-200">{eq.jenis}</div>
                            <div className="text-[11px] text-slate-400">{eq.kepemilikan}</div>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            {!readOnly ? (
                              <select
                                value={eq.status}
                                onChange={(e) => {
                                  const next = e.target.value as EquipmentItem['status'];
                                  onUpdateItem(eq.id, { status: next });
                                  onNotify(`Status ${eq.kode} diperbarui ke ${next}.`);
                                }}
                                className="h-7 px-2 rounded-md bg-[#081322] border border-[#1E3552] text-[11px] text-white"
                              >
                                {STATUS_OPTIONS.map((s) => (
                                  <option key={s} value={s}>{s}</option>
                                ))}
                              </select>
                            ) : (
                              <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${STATUS_STYLE[eq.status]}`}>
                                {eq.status}
                              </span>
                            )}
                            <div className={`text-[10.5px] font-medium mt-1 ${KONDISI_STYLE[kondisi]}`}>
                              {kondisi}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <div className="text-slate-200">{eq.operator || '-'}</div>
                            <div className="text-[11px] text-slate-400">{eq.lokasi || '-'}</div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-white">
                            {formatNumberID(meta.hmSaatIni ?? 0, 1)} j
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <span
                              className={
                                sh.state === 'overdue'
                                  ? 'text-rose-400 font-semibold'
                                  : sh.state === 'soon'
                                    ? 'text-amber-400 font-semibold'
                                    : sh.state === 'ok'
                                      ? 'text-emerald-400'
                                      : 'text-slate-500'
                              }
                            >
                              {sh.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-300">
                            {eq.biayaHarian > 0 ? formatRupiah(eq.biayaHarian) : '-'}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setDetailUnitId(eq.id)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-sky-400 hover:bg-[#162C4A] cursor-pointer"
                                title="Detail"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {!readOnly && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openLogModal(eq, 'Pemakaian')}
                                    className="p-1.5 rounded-md text-slate-400 hover:text-emerald-400 hover:bg-[#162C4A] cursor-pointer"
                                    title="Catat Log"
                                  >
                                    <ClipboardList className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditUnit(eq)}
                                    className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                                    title="Edit"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteUnitTarget(eq)}
                                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                    title="Hapus"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LOG & SERVIS */}
      {tab === 'logs' && (
        <div className="space-y-4">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="kas-card rounded-xl p-3">
              <div className="text-[10.5px] text-slate-400">Total Jam</div>
              <div className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                {formatNumberID(logSummary.totalHours, 1)} j
              </div>
            </div>
            <div className="kas-card rounded-xl p-3">
              <div className="text-[10.5px] text-slate-400">Total BBM</div>
              <div className="font-mono text-base font-bold text-amber-400 tabular-nums mt-0.5">
                {formatNumberID(logSummary.totalFuelLiter, 1)} L
              </div>
            </div>
            <div className="kas-card rounded-xl p-3">
              <div className="text-[10.5px] text-slate-400">Biaya BBM</div>
              <div className="font-mono text-sm sm:text-base font-bold text-amber-300 tabular-nums mt-0.5 truncate">
                {formatRupiah(logSummary.fuelCost)}
              </div>
            </div>
            <div className="kas-card rounded-xl p-3">
              <div className="text-[10.5px] text-slate-400">Biaya Servis</div>
              <div className="font-mono text-sm sm:text-base font-bold text-rose-400 tabular-nums mt-0.5 truncate">
                {formatRupiah(logSummary.serviceCost)}
              </div>
            </div>
            <div className="kas-card rounded-xl p-3 col-span-2 sm:col-span-1">
              <div className="text-[10.5px] text-slate-400">Total Biaya Log</div>
              <div className="font-mono text-sm sm:text-base font-bold text-emerald-400 tabular-nums mt-0.5 truncate">
                {formatRupiah(logSummary.totalCost)}
              </div>
            </div>
          </div>

          {/* Log Filters */}
          <div className="kas-card rounded-xl p-3.5 flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Cari catatan, operator, lokasi, atau nama alat..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logUnitFilter}
                onChange={(e) => setLogUnitFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              >
                <option value="ALL">Semua Alat</option>
                {items.map((eq) => (
                  <option key={eq.id} value={eq.id}>{eq.kode} — {eq.nama}</option>
                ))}
              </select>
              <select
                value={logTypeFilter}
                onChange={(e) => setLogTypeFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              >
                <option value="ALL">Semua Aktivitas</option>
                {LOG_TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => openLogModal(undefined, 'Pemakaian')}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Catat Log
                </button>
              )}
            </div>
          </div>

          <div className="kas-card rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[920px] text-[12.5px]">
                <thead className="bg-[#081424]">
                  <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-3">Aktivitas</th>
                    <th className="py-3 px-3">Unit Alat</th>
                    <th className="py-3 px-3 text-right">Jam / HM</th>
                    <th className="py-3 px-3 text-right">BBM (L)</th>
                    <th className="py-3 px-3 text-right">Biaya</th>
                    <th className="py-3 px-3">Operator &amp; Lokasi</th>
                    <th className="py-3 px-3">Catatan</th>
                    {!readOnly && <th className="py-3 px-4 text-right w-14">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152842]">
                  {filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#102038] transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-slate-300 whitespace-nowrap">
                        {formatShortDateID(l.tanggal)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${LOG_BADGE_STYLE[l.tipe]}`}>
                          {l.tipe}
                          {l.servisSelesai ? ' ✓' : ''}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono text-[11px] text-amber-400">{l.equipmentKode}</div>
                        <div className="text-white text-xs font-medium">{l.equipmentNama}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        {l.jamOperasi > 0 ? (
                          <div className="text-sky-300">{formatNumberID(l.jamOperasi, 1)} j</div>
                        ) : (
                          <div className="text-slate-500">-</div>
                        )}
                        {l.hmAkhir !== undefined && l.hmAkhir > 0 && (
                          <div className="text-[10.5px] text-slate-400">
                            {formatNumberID(l.hmAwal ?? 0, 1)} → {formatNumberID(l.hmAkhir, 1)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-amber-300 whitespace-nowrap">
                        {l.bbmLiter && l.bbmLiter > 0 ? `${formatNumberID(l.bbmLiter, 1)} L` : '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-emerald-300 whitespace-nowrap">
                        {l.biaya > 0 ? formatRupiah(l.biaya) : '-'}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <div className="text-slate-200">{l.operator || '-'}</div>
                        <div className="text-[11px] text-slate-400">{l.lokasi || '-'}</div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-300 max-w-[260px]">
                        <div className="line-clamp-2">{l.catatan || '-'}</div>
                      </td>
                      {!readOnly && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setDeleteLogTarget(l)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            aria-label="Hapus log"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {filteredLogs.length === 0 && (
                    <tr>
                      <td colSpan={readOnly ? 8 : 9} className="py-10 text-center text-xs text-slate-400">
                        Belum ada catatan log operasional, BBM, servis, atau inspeksi P2H.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: JADWAL SERVIS & KONTRAK */}
      {tab === 'maintenance' && (
        <EquipmentMaintenancePanel
          metrics={allMetrics}
          readOnly={readOnly}
          onLogAction={(eq, type) => openLogModal(eq, type)}
          onEditUnit={openEditUnit}
          onOpenDetail={(eq) => setDetailUnitId(eq.id)}
        />
      )}

      {/* TAB 4: ANALITIK ARMADA */}
      {tab === 'analytics' && (
        <EquipmentAnalyticsPanel
          metrics={allMetrics}
          logs={logs}
          onOpenDetail={(eq) => setDetailUnitId(eq.id)}
        />
      )}

      {/* MODAL TAMBAH / EDIT UNIT */}
      <Modal
        open={unitModalOpen}
        onClose={() => setUnitModalOpen(false)}
        title={editingUnit ? `Edit Unit — ${editingUnit.kode}` : 'Tambah Unit Peralatan Baru'}
        subtitle="Lengkapi identitas unit, spesifikasi teknis, interval servis HM, dan kontrak sewa bila relevan."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveUnit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kode Unit</label>
              <input
                type="text"
                value={unitForm.kode}
                onChange={(e) => setUnitForm({ ...unitForm, kode: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Nama Alat *</label>
              <input
                required
                type="text"
                value={unitForm.nama}
                onChange={(e) => setUnitForm({ ...unitForm, nama: e.target.value })}
                placeholder="Contoh: Excavator PC200 / Molen Beton 500L"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Jenis</label>
              <select
                value={unitForm.jenis}
                onChange={(e) => setUnitForm({ ...unitForm, jenis: e.target.value as EquipmentItem['jenis'] })}
                className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              >
                {JENIS_OPTIONS.map((j) => <option key={j} value={j}>{j}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kepemilikan</label>
              <select
                value={unitForm.kepemilikan}
                onChange={(e) => setUnitForm({ ...unitForm, kepemilikan: e.target.value as EquipmentItem['kepemilikan'] })}
                className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              >
                {KEPEMILIKAN_OPTIONS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Status</label>
              <select
                value={unitForm.status}
                onChange={(e) => setUnitForm({ ...unitForm, status: e.target.value as EquipmentItem['status'] })}
                className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              >
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kondisi Fisik</label>
              <select
                value={unitForm.kondisi}
                onChange={(e) => setUnitForm({ ...unitForm, kondisi: e.target.value as EquipmentCondition })}
                className="w-full h-9 px-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              >
                {KONDISI_OPTIONS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Operator / PIC</label>
              <input
                type="text"
                list="kas-equipment-workers"
                value={unitForm.operator}
                onChange={(e) => setUnitForm({ ...unitForm, operator: e.target.value })}
                placeholder="Nama operator"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white"
              />
              <datalist id="kas-equipment-workers">
                {workers.map((w) => <option key={w.id} value={w.nama} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Lokasi Penempatan</label>
              <input
                type="text"
                value={unitForm.lokasi}
                onChange={(e) => setUnitForm({ ...unitForm, lokasi: e.target.value })}
                placeholder="Zona A / Gudang"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Biaya Sewa / Hari (Rp)</label>
              <input
                type="text"
                inputMode="numeric"
                value={unitForm.biayaHarian}
                onChange={(e) => setUnitForm({ ...unitForm, biayaHarian: e.target.value })}
                placeholder="0"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono text-white"
              />
            </div>
          </div>

          {/* Spesifikasi Teknis & Jadwal Servis */}
          <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3.5 space-y-3">
            <div className="text-xs font-semibold text-amber-300">Spesifikasi Teknis &amp; Hour Meter (HM)</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">Merk / Model</label>
                <input
                  type="text"
                  value={unitForm.merkModel}
                  onChange={(e) => setUnitForm({ ...unitForm, merkModel: e.target.value })}
                  placeholder="Komatsu PC200-8"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Tahun Buat</label>
                <input
                  type="text"
                  value={unitForm.tahunBuat}
                  onChange={(e) => setUnitForm({ ...unitForm, tahunBuat: e.target.value })}
                  placeholder="2023"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Bahan Bakar</label>
                <select
                  value={unitForm.bahanBakar}
                  onChange={(e) => setUnitForm({ ...unitForm, bahanBakar: e.target.value as FuelType })}
                  className="w-full h-8 px-2 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs text-white"
                >
                  {FUEL_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">No. Seri / Plat</label>
                <input
                  type="text"
                  value={unitForm.noSeri}
                  onChange={(e) => setUnitForm({ ...unitForm, noSeri: e.target.value })}
                  placeholder="SN-00123"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">HM Saat Ini (Jam)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={unitForm.hmSaatIni}
                  onChange={(e) => setUnitForm({ ...unitForm, hmSaatIni: e.target.value })}
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Interval Servis (Jam)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={unitForm.intervalServisJam}
                  onChange={(e) => setUnitForm({ ...unitForm, intervalServisJam: e.target.value })}
                  placeholder="250"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">HM Servis Terakhir</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={unitForm.hmServisTerakhir}
                  onChange={(e) => setUnitForm({ ...unitForm, hmServisTerakhir: e.target.value })}
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                />
              </div>
            </div>
            {parseDecimalInput(unitForm.intervalServisJam) > 0 && (
              <div className="text-[11px] text-slate-400">
                Pratinjau status servis:{' '}
                <strong className="text-sky-300">
                  {computeServiceHealth({
                    hmSaatIni: parseDecimalInput(unitForm.hmSaatIni),
                    intervalServisJam: parseDecimalInput(unitForm.intervalServisJam),
                    hmServisTerakhir: parseDecimalInput(unitForm.hmServisTerakhir),
                  }).label}
                </strong>
              </div>
            )}
          </div>

          {/* Kontrak Sewa */}
          {unitForm.kepemilikan === 'Sewa' && (
            <div className="rounded-lg bg-[#081322] border border-amber-500/30 p-3.5 space-y-3">
              <div className="text-xs font-semibold text-amber-400">Informasi Vendor &amp; Kontrak Sewa</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Vendor Penyewa</label>
                  <input
                    type="text"
                    list="kas-equipment-vendors"
                    value={unitForm.vendorSewa}
                    onChange={(e) => setUnitForm({ ...unitForm, vendorSewa: e.target.value })}
                    placeholder="Nama perusahaan rental"
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs text-white"
                  />
                  <datalist id="kas-equipment-vendors">
                    {vendors.map((v) => <option key={v.id} value={v.nama} />)}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Kontrak Mulai</label>
                  <input
                    type="date"
                    value={unitForm.kontrakMulai}
                    onChange={(e) => setUnitForm({ ...unitForm, kontrakMulai: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Kontrak Selesai</label>
                  <input
                    type="date"
                    value={unitForm.kontrakSelesai}
                    onChange={(e) => setUnitForm({ ...unitForm, kontrakSelesai: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs text-white"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-300 mb-1">Catatan Teknis (Opsional)</label>
            <textarea
              rows={2}
              value={unitForm.catatanTeknis}
              onChange={(e) => setUnitForm({ ...unitForm, catatanTeknis: e.target.value })}
              placeholder="Spesifikasi tambahan, kapasitas bucket, atau catatan perawatan..."
              className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setUnitModalOpen(false)}
              className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
            >
              {editingUnit ? 'Simpan Perubahan' : 'Tambahkan Unit'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL CATAT LOG OPERASIONAL / BBM / SERVIS / MOBILISASI / P2H */}
      <Modal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        title={`Catat Log ${logForm.tipe}`}
        subtitle="Catatan akan otomatis memperbarui Hour Meter, status unit, jadwal servis, atau kondisi P2H."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveLog} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Unit Alat *</label>
              <select
                required
                value={logForm.equipmentId}
                onChange={(e) => handleLogUnitSelect(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              >
                {items.map((eq) => (
                  <option key={eq.id} value={eq.id}>{eq.kode} — {eq.nama}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Tanggal</label>
              <input
                required
                type="date"
                value={logForm.tanggal}
                onChange={(e) => setLogForm({ ...logForm, tanggal: e.target.value })}
                className="w-full h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              />
            </div>
          </div>

          {/* Activity Type Chips */}
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Jenis Aktivitas</label>
            <div className="flex flex-wrap gap-1.5">
              {LOG_TYPE_OPTIONS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setLogForm({ ...logForm, tipe: t })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    logForm.tipe === t
                      ? 'bg-[#E8831A] border-[#E8831A] text-[#110C04]'
                      : 'bg-[#081322] border-[#1E3552] text-slate-300 hover:border-amber-400/60'
                  }`}
                >
                  {t === 'Inspeksi' ? 'Inspeksi P2H' : t}
                </button>
              ))}
            </div>
          </div>

          {/* Pemakaian Fields */}
          {logForm.tipe === 'Pemakaian' && (
            <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">HM Awal</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={logForm.hmAwal}
                  onChange={(e) => setLogForm({ ...logForm, hmAwal: e.target.value })}
                  placeholder="0"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">HM Akhir</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={logForm.hmAkhir}
                  onChange={(e) => setLogForm({ ...logForm, hmAkhir: e.target.value })}
                  placeholder="0"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Jam Operasi {computedHoursFromHm > 0 ? '(Otomatis)' : ''}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={computedHoursFromHm > 0 ? String(computedHoursFromHm) : logForm.jamOperasi}
                  onChange={(e) => setLogForm({ ...logForm, jamOperasi: e.target.value })}
                  disabled={computedHoursFromHm > 0}
                  placeholder="8.0"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white disabled:text-sky-300"
                />
              </div>
            </div>
          )}

          {/* BBM Fields */}
          {logForm.tipe === 'BBM' && (
            <div className="rounded-lg bg-[#081322] border border-amber-500/30 p-3 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Jumlah BBM (Liter) *</label>
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={logForm.bbmLiter}
                    onChange={(e) => setLogForm({ ...logForm, bbmLiter: e.target.value })}
                    placeholder="Contoh: 50"
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Total Biaya BBM (Rp)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={logForm.biaya}
                    onChange={(e) => setLogForm({ ...logForm, biaya: e.target.value })}
                    placeholder="Contoh: 750000"
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                  />
                </div>
              </div>
              {bbmPricePerLiter > 0 && (
                <div className="text-[11px] text-amber-300">
                  Harga satuan efektif: <strong className="font-mono">{formatRupiah(bbmPricePerLiter)} / liter</strong>
                </div>
              )}
            </div>
          )}

          {/* Servis Fields */}
          {logForm.tipe === 'Servis' && (
            <div className="rounded-lg bg-[#081322] border border-rose-500/30 p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Biaya Servis / Sparepart (Rp)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={logForm.biaya}
                    onChange={(e) => setLogForm({ ...logForm, biaya: e.target.value })}
                    placeholder="0"
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Durasi Perbaikan (Jam)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={logForm.jamOperasi}
                    onChange={(e) => setLogForm({ ...logForm, jamOperasi: e.target.value })}
                    placeholder="0"
                    className="w-full h-8 px-2.5 rounded-lg bg-[#0B1728] border border-[#1E3552] text-xs font-mono text-white"
                  />
                </div>
              </div>
              <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={logForm.servisSelesai}
                  onChange={(e) => setLogForm({ ...logForm, servisSelesai: e.target.checked })}
                  className="mt-0.5 accent-emerald-500"
                />
                <span>
                  <strong className="text-emerald-300">Tandai Servis Selesai</strong>
                  <span className="block text-[11px] text-slate-400">
                    Mereset hitungan jadwal servis ke HM saat ini &amp; mengubah status unit kembali ke Tersedia. Jika tidak dicentang, unit berstatus Perawatan.
                  </span>
                </span>
              </label>
            </div>
          )}

          {/* Mobilisasi / Pemakaian Optional Cost */}
          {(logForm.tipe === 'Mobilisasi' || logForm.tipe === 'Pemakaian') && (
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Biaya {logForm.tipe === 'Mobilisasi' ? 'Mobilisasi / Angkut' : 'Tambahan'} (Rp, Opsional)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={logForm.biaya}
                onChange={(e) => setLogForm({ ...logForm, biaya: e.target.value })}
                placeholder="0"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white"
              />
            </div>
          )}

          {/* Inspeksi P2H Checklist */}
          {logForm.tipe === 'Inspeksi' && (
            <div className="rounded-lg bg-[#081322] border border-sky-500/30 p-3 space-y-2.5">
              <div className="text-xs font-semibold text-sky-300">Checklist Inspeksi Harian (P2H)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CHECKLIST_LABELS.map((item) => {
                  const ok = logForm.checklist[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        setLogForm((prev) => ({
                          ...prev,
                          checklist: {
                            ...prev.checklist,
                            [item.key]: !prev.checklist[item.key],
                          },
                        }))
                      }
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                        ok
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                          : 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                      }`}
                    >
                      <span>{item.label}</span>
                      {ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="text-[11px] text-slate-400">
                Hasil otomatis:{' '}
                {(() => {
                  const failed = CHECKLIST_LABELS.filter((c) => !logForm.checklist[c.key]).length;
                  if (failed === 0) return <strong className="text-emerald-400">Baik (5/5 Lolos)</strong>;
                  if (failed <= 2) return <strong className="text-amber-400">Perlu Cek ({5 - failed}/5 Lolos)</strong>;
                  return <strong className="text-rose-400">Rusak ({5 - failed}/5 Lolos)</strong>;
                })()}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Operator / Mekanik / PIC</label>
              <input
                type="text"
                list="kas-equipment-workers"
                value={logForm.operator}
                onChange={(e) => setLogForm({ ...logForm, operator: e.target.value })}
                placeholder="Nama petugas"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                {logForm.tipe === 'Mobilisasi' ? 'Lokasi Tujuan Baru *' : 'Lokasi Kerja'}
              </label>
              <input
                required={logForm.tipe === 'Mobilisasi'}
                type="text"
                value={logForm.lokasi}
                onChange={(e) => setLogForm({ ...logForm, lokasi: e.target.value })}
                placeholder="Area / Zona Proyek"
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Catatan / Keterangan</label>
            <textarea
              rows={2}
              value={logForm.catatan}
              onChange={(e) => setLogForm({ ...logForm, catatan: e.target.value })}
              placeholder="Detail pekerjaan, jenis sparepart, no. nota BBM, atau temuan P2H..."
              className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setLogModalOpen(false)}
              className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
            >
              Simpan Log
            </button>
          </div>
        </form>
      </Modal>

      {/* DETAIL 360° MODAL */}
      <EquipmentDetailModal
        metric={detailMetric}
        unitLogs={detailLogs}
        readOnly={readOnly}
        onClose={() => setDetailUnitId(null)}
        onLogAction={(eq, type) => {
          setDetailUnitId(null);
          openLogModal(eq, type);
        }}
        onPrintCard={handleOpenCardPrint}
      />

      {/* PRINT PREVIEW MODAL */}
      <PrintPreviewModal
        payload={printPreview}
        onClose={() => setPrintPreview(null)}
        onNotify={onNotify}
      />

      {/* CONFIRM DELETE UNIT */}
      <ConfirmDialog
        open={Boolean(deleteUnitTarget)}
        title="Hapus Unit Peralatan"
        itemName={deleteUnitTarget ? `${deleteUnitTarget.kode} — ${deleteUnitTarget.nama}` : ''}
        description="Unit beserta seluruh catatan log operasional dan riwayat servis lokalnya akan dihapus."
        onCancel={() => setDeleteUnitTarget(null)}
        onConfirm={handleConfirmDeleteUnit}
      />

      {/* CONFIRM DELETE LOG */}
      <ConfirmDialog
        open={Boolean(deleteLogTarget)}
        title="Hapus Catatan Log"
        itemName={deleteLogTarget ? `${deleteLogTarget.tipe} ${deleteLogTarget.equipmentKode}` : ''}
        description="Catatan log yang dipilih akan dihapus dari riwayat proyek ini."
        onCancel={() => setDeleteLogTarget(null)}
        onConfirm={handleConfirmDeleteLog}
      />
    </div>
  );
}
