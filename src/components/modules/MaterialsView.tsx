import { FormEvent, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  ClipboardList,
  ClipboardPlus,
  Download,
  FileSpreadsheet,
  History,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
  Wallet,
} from 'lucide-react';
import { isSupabaseConfigured } from '../../lib/supabase';
import { createRecordId, dbSync } from '../../lib/supabaseSync';
import {
  MaterialItem,
  MaterialRequestItem,
  MaterialRequestPriority,
  MaterialRequestStatus,
  ProcurementOrder,
  Project,
  Vendor,
  WorkCategory,
} from '../../types';
import { exportToCsv, formatNumberID, formatRupiah } from '../../utils/format';
import { MATERIAL_REQUESTS_UPDATED_EVENT } from '../../utils/notifications';
import { formatLongDateID, formatShortDateID, getTodayIsoWib } from '../../utils/workforce';
import { CategorySelect } from '../CategorySelect';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';
import { PrintPreviewModal, PrintPreviewPayload } from '../PrintPreviewModal';
import {
  buildMaterialRequestRecapHtml,
  buildMaterialRequestSlipHtml,
  downloadMaterialRequestRecapPdf,
  downloadMaterialRequestSlipPdf,
  MaterialRequestFormModal,
  MaterialRequestsTable,
} from './MaterialRequestsSection';

export type MaterialTxType = 'Masuk' | 'Keluar' | 'Opname';

export interface MaterialLogEntry {
  id: string;
  materialId: string;
  materialKode: string;
  materialNama: string;
  satuan: string;
  tipe: MaterialTxType;
  tanggal: string; // YYYY-MM-DD
  qty: number; // positive delta magnitude for Masuk/Keluar; new absolute stock or delta for Opname
  stokSebelum: number;
  stokSesudah: number;
  referensi: string; // No. Surat Jalan / PO / Area kerja
  pihak: string; // Vendor / Mandor / Penerima
  catatan: string;
  createdAt: string;
}

const SATUAN_PRESETS = ['zak', 'm³', 'm²', 'm', 'kg', 'ton', 'btg', 'lbr', 'bh', 'set', 'liter', 'dus', 'roll', 'unit', 'ls'];
const LOKASI_PRESETS = ['Gudang Utama', 'Gudang Tertutup A', 'Gudang Besi', 'Area Terbuka / Yard', 'Gudang MEP', 'Pos K3'];
const LOG_STORAGE_PREFIX = 'kas_material_logs_v1';
const REQ_STORAGE_PREFIX = 'kas_material_requests_v1';

function loadMaterialLogs(storageKey: string): MaterialLogEntry[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MaterialLogEntry[]) : [];
  } catch {
    return [];
  }
}

function loadMaterialRequests(storageKey: string): MaterialRequestItem[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MaterialRequestItem[]) : [];
  } catch {
    return [];
  }
}

export interface MaterialsViewProps {
  items: MaterialItem[];
  categories: WorkCategory[];
  onAddCategory: (name: string) => WorkCategory | null;
  project?: Project;
  vendors?: Vendor[];
  defaultRequester?: string;
  userId?: string | null;
  readOnly?: boolean;
  onAddItem: (item: MaterialItem) => void;
  onUpdateItem: (id: string, patch: Partial<MaterialItem>) => void;
  onDeleteItem: (id: string) => void;
  onAdjustStock: (id: string, delta: number) => void;
  onCreateDraftPo?: (po: ProcurementOrder) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function MaterialsView({
  items,
  categories,
  onAddCategory,
  project,
  vendors = [],
  defaultRequester = '',
  userId = null,
  readOnly = false,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onCreateDraftPo,
  onNotify,
}: MaterialsViewProps) {
  const todayIso = useMemo(() => getTodayIsoWib(), []);
  const logStorageKey = `${LOG_STORAGE_PREFIX}:${project?.id ?? 'default'}`;
  const reqStorageKey = `${REQ_STORAGE_PREFIX}:${project?.id ?? 'default'}`;

  const [tab, setTab] = useState<'inventory' | 'request' | 'history'>('inventory');
  const [search, setSearch] = useState('');
  const [kategoriFilter, setKategoriFilter] = useState<string>('ALL');
  const [kondisiFilter, setKondisiFilter] = useState<'ALL' | 'aman' | 'menipis' | 'habis'>('ALL');
  const [logs, setLogs] = useState<MaterialLogEntry[]>(() => loadMaterialLogs(logStorageKey));
  const [logTypeFilter, setLogTypeFilter] = useState<'ALL' | MaterialTxType>('ALL');
  const [logMaterialFilter, setLogMaterialFilter] = useState<string>('ALL');

  // Material Requests state
  const [requests, setRequests] = useState<MaterialRequestItem[]>(() => loadMaterialRequests(reqStorageKey));
  const [reqStatusFilter, setReqStatusFilter] = useState<'ALL' | MaterialRequestStatus>('ALL');
  const [reqPriorityFilter, setReqPriorityFilter] = useState<'ALL' | MaterialRequestPriority>('ALL');
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [editingReq, setEditingReq] = useState<MaterialRequestItem | null>(null);
  const [presetReqMaterial, setPresetReqMaterial] = useState<MaterialItem | null>(null);
  const [printPreview, setPrintPreview] = useState<PrintPreviewPayload | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MaterialItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaterialItem | null>(null);
  const [deleteLogTarget, setDeleteLogTarget] = useState<MaterialLogEntry | null>(null);

  // Stock Movement Modal
  const [txTarget, setTxTarget] = useState<MaterialItem | null>(null);
  const [txType, setTxType] = useState<MaterialTxType>('Masuk');
  const [txForm, setTxForm] = useState({
    tanggal: todayIso,
    qty: '10',
    referensi: '',
    pihak: '',
    catatan: '',
  });

  const [form, setForm] = useState({
    kode: '',
    nama: '',
    kategori: (categories[0] ?? 'Struktur') as WorkCategory,
    satuan: 'zak',
    stok: '0',
    minStok: '10',
    hargaSatuan: '',
    lokasiSimpan: 'Gudang Utama',
  });

  useEffect(() => {
    setLogs(loadMaterialLogs(logStorageKey));
  }, [logStorageKey]);

  useEffect(() => {
    const local = loadMaterialRequests(reqStorageKey);
    setRequests(local);

    let cancelled = false;
    if (isSupabaseConfigured) {
      void dbSync.fetchMaterialRequests(project?.id ?? null).then((remote) => {
        if (cancelled || !remote) return;
        setRequests(remote);
        try {
          window.localStorage.setItem(reqStorageKey, JSON.stringify(remote));
          window.dispatchEvent(new CustomEvent(MATERIAL_REQUESTS_UPDATED_EVENT));
        } catch {
          // Abaikan kegagalan localStorage
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [reqStorageKey, project?.id]);

  const persistLogs = (next: MaterialLogEntry[]) => {
    setLogs(next);
    try {
      window.localStorage.setItem(logStorageKey, JSON.stringify(next));
    } catch {
      // Abaikan kegagalan localStorage
    }
  };

  const persistRequests = (next: MaterialRequestItem[]) => {
    setRequests(next);
    try {
      window.localStorage.setItem(reqStorageKey, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(MATERIAL_REQUESTS_UPDATED_EVENT));
    } catch {
      // Abaikan kegagalan localStorage
    }
  };

  const categoryOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of categories) {
      const k = c.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        list.push(c);
      }
    }
    for (const m of items) {
      const k = m.kategori.toLowerCase();
      if (m.kategori && !seen.has(k)) {
        seen.add(k);
        list.push(m.kategori);
      }
    }
    return list;
  }, [categories, items]);

  const getKondisi = (m: MaterialItem): 'habis' | 'menipis' | 'aman' => {
    if (m.stok <= 0) return 'habis';
    if (m.stok <= m.minStok) return 'menipis';
    return 'aman';
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((m) => {
      const matchCat = kategoriFilter === 'ALL' || m.kategori === kategoriFilter;
      const kondisi = getKondisi(m);
      const matchKondisi =
        kondisiFilter === 'ALL' ||
        (kondisiFilter === 'menipis' ? kondisi === 'menipis' || kondisi === 'habis' : kondisi === kondisiFilter);
      const matchQ =
        !q ||
        m.nama.toLowerCase().includes(q) ||
        m.kode.toLowerCase().includes(q) ||
        m.lokasiSimpan.toLowerCase().includes(q);
      return matchCat && matchKondisi && matchQ;
    });
  }, [items, kategoriFilter, kondisiFilter, search]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      const matchType = logTypeFilter === 'ALL' || l.tipe === logTypeFilter;
      const matchMat = logMaterialFilter === 'ALL' || l.materialId === logMaterialFilter;
      const matchQ =
        !q ||
        l.materialNama.toLowerCase().includes(q) ||
        l.materialKode.toLowerCase().includes(q) ||
        l.referensi.toLowerCase().includes(q) ||
        l.pihak.toLowerCase().includes(q) ||
        l.catatan.toLowerCase().includes(q);
      return matchType && matchMat && matchQ;
    });
  }, [logs, logTypeFilter, logMaterialFilter, search]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      const matchStatus = reqStatusFilter === 'ALL' || r.status === reqStatusFilter;
      const matchPriority = reqPriorityFilter === 'ALL' || r.prioritas === reqPriorityFilter;
      const matchQ =
        !q ||
        r.nomorRequest.toLowerCase().includes(q) ||
        r.namaMaterial.toLowerCase().includes(q) ||
        (r.materialKode ?? '').toLowerCase().includes(q) ||
        r.pemohon.toLowerCase().includes(q) ||
        r.areaPekerjaan.toLowerCase().includes(q) ||
        (r.nomorPo ?? '').toLowerCase().includes(q);
      return matchStatus && matchPriority && matchQ;
    });
  }, [requests, reqStatusFilter, reqPriorityFilter, search]);

  const kpi = useMemo(() => {
    const totalNilai = items.reduce((s, m) => s + (Number(m.stok) || 0) * (Number(m.hargaSatuan) || 0), 0);
    const habisCount = items.filter((m) => m.stok <= 0).length;
    const menipisCount = items.filter((m) => m.stok > 0 && m.stok <= m.minStok).length;
    const amanCount = items.length - habisCount - menipisCount;
    const pendingReqCount = requests.filter((r) => r.status === 'Menunggu').length;
    const approvedReqCount = requests.filter((r) => r.status === 'Disetujui' || r.status === 'Diproses PO').length;
    return {
      totalNilai,
      habisCount,
      menipisCount,
      amanCount,
      lowTotal: habisCount + menipisCount,
      pendingReqCount,
      approvedReqCount,
    };
  }, [items, requests]);

  const suggestCode = () => {
    const nums = items
      .map((m) => {
        const match = m.kode.match(/(\d+)$/);
        return match ? Number(match[1]) : 0;
      })
      .filter(Number.isFinite);
    const max = nums.length > 0 ? Math.max(...nums) : 0;
    return `M-${String(max + 1).padStart(2, '0')}`;
  };

  const openAdd = () => {
    setEditing(null);
    setForm({
      kode: suggestCode(),
      nama: '',
      kategori: categories[0] ?? 'Struktur',
      satuan: 'zak',
      stok: '10',
      minStok: '10',
      hargaSatuan: '',
      lokasiSimpan: 'Gudang Utama',
    });
    setModalOpen(true);
  };

  const openEdit = (m: MaterialItem) => {
    setEditing(m);
    setForm({
      kode: m.kode,
      nama: m.nama,
      kategori: m.kategori,
      satuan: m.satuan,
      stok: String(m.stok),
      minStok: String(m.minStok),
      hargaSatuan: String(m.hargaSatuan),
      lokasiSimpan: m.lokasiSimpan,
    });
    setModalOpen(true);
  };

  const openTxModal = (m: MaterialItem, type: MaterialTxType) => {
    setTxTarget(m);
    setTxType(type);
    setTxForm({
      tanggal: todayIso,
      qty: type === 'Opname' ? String(m.stok) : '10',
      referensi: '',
      pihak: type === 'Masuk' ? vendors[0]?.nama ?? '' : '',
      catatan: '',
    });
  };

  const handleSaveMaterial = (e: FormEvent) => {
    e.preventDefault();
    if (!form.nama.trim()) return;
    const stokVal = Math.max(0, Number(form.stok.replace(',', '.')) || 0);
    const minStokVal = Math.max(0, Number(form.minStok.replace(',', '.')) || 0);
    const hargaVal = Number(form.hargaSatuan.replace(/\D/g, '')) || 0;
    const payload = {
      kode: form.kode.trim() || suggestCode(),
      nama: form.nama.trim(),
      kategori: form.kategori,
      satuan: form.satuan.trim() || 'unit',
      stok: stokVal,
      minStok: minStokVal,
      hargaSatuan: hargaVal,
      lokasiSimpan: form.lokasiSimpan.trim() || 'Gudang Utama',
      terakhirUpdate: todayIso,
    };

    if (editing) {
      const diff = stokVal - editing.stok;
      onUpdateItem(editing.id, payload);
      if (diff !== 0) {
        const entry: MaterialLogEntry = {
          id: `MLOG-${Date.now()}`,
          materialId: editing.id,
          materialKode: payload.kode,
          materialNama: payload.nama,
          satuan: payload.satuan,
          tipe: 'Opname',
          tanggal: todayIso,
          qty: Math.abs(diff),
          stokSebelum: editing.stok,
          stokSesudah: stokVal,
          referensi: 'Edit Data',
          pihak: 'Admin Gudang',
          catatan: 'Penyesuaian langsung melalui form edit material.',
          createdAt: new Date().toISOString(),
        };
        persistLogs([entry, ...logs]);
      }
      onNotify(`Material "${payload.nama}" diperbarui.`);
    } else {
      const newId = `MAT-${Date.now()}`;
      onAddItem({ id: newId, ...payload });
      if (stokVal > 0) {
        const entry: MaterialLogEntry = {
          id: `MLOG-${Date.now() + 1}`,
          materialId: newId,
          materialKode: payload.kode,
          materialNama: payload.nama,
          satuan: payload.satuan,
          tipe: 'Masuk',
          tanggal: todayIso,
          qty: stokVal,
          stokSebelum: 0,
          stokSesudah: stokVal,
          referensi: 'Stok Awal',
          pihak: 'Inventaris Awal',
          catatan: 'Saldo awal material baru.',
          createdAt: new Date().toISOString(),
        };
        persistLogs([entry, ...logs]);
      }
      onNotify(`Material "${payload.nama}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  const handleSaveTx = (e: FormEvent) => {
    e.preventDefault();
    if (!txTarget) return;
    const rawQty = Math.max(0, Number(txForm.qty.replace(',', '.')) || 0);
    if (txType !== 'Opname' && rawQty <= 0) {
      onNotify('Jumlah mutasi harus lebih besar dari 0.', 'warning');
      return;
    }

    const before = txTarget.stok;
    const after =
      txType === 'Masuk'
        ? before + rawQty
        : txType === 'Keluar'
          ? Math.max(0, before - rawQty)
          : rawQty;
    const actualDelta = Math.abs(after - before);

    onUpdateItem(txTarget.id, { stok: after, terakhirUpdate: txForm.tanggal || todayIso });

    const entry: MaterialLogEntry = {
      id: `MLOG-${Date.now()}`,
      materialId: txTarget.id,
      materialKode: txTarget.kode,
      materialNama: txTarget.nama,
      satuan: txTarget.satuan,
      tipe: txType,
      tanggal: txForm.tanggal || todayIso,
      qty: txType === 'Opname' ? actualDelta : rawQty,
      stokSebelum: before,
      stokSesudah: after,
      referensi: txForm.referensi.trim() || '-',
      pihak: txForm.pihak.trim() || '-',
      catatan: txForm.catatan.trim(),
      createdAt: new Date().toISOString(),
    };
    persistLogs([entry, ...logs]);

    const label =
      txType === 'Masuk'
        ? `Barang Masuk: +${formatNumberID(rawQty, 0)} ${txTarget.satuan} "${txTarget.nama}"`
        : txType === 'Keluar'
          ? `Barang Keluar: -${formatNumberID(rawQty, 0)} ${txTarget.satuan} "${txTarget.nama}"`
          : `Opname "${txTarget.nama}" diset ke ${formatNumberID(after, 0)} ${txTarget.satuan}`;
    onNotify(label, txType === 'Keluar' && after <= txTarget.minStok ? 'warning' : 'success');
    setTxTarget(null);
  };

  const handleQuickCreatePo = (m: MaterialItem) => {
    if (!onCreateDraftPo) return;
    const needQty = Math.max(m.minStok * 2 - m.stok, m.minStok, 10);
    const po: ProcurementOrder = {
      id: `PO-${Date.now()}`,
      projectId: project?.id ?? null,
      nomorPo: `PO/KAS/${new Date().getFullYear()}/${String(Math.floor(100 + Math.random() * 899))}`,
      vendor: vendors[0]?.nama ?? 'Vendor Material',
      item: `${m.nama} (${m.kode})`,
      kategori: m.kategori,
      jumlah: `${formatNumberID(needQty, 0)} ${m.satuan}`,
      nilai: Math.round(needQty * m.hargaSatuan),
      tanggalOrder: todayIso,
      estimasiTiba: todayIso,
      status: 'Draft',
    };
    onCreateDraftPo(po);
    onNotify(`Draft PO otomatis dibuat untuk ${m.nama} (${po.jumlah}).`);
  };

  const openNewRequest = (preset?: MaterialItem) => {
    setEditingReq(null);
    setPresetReqMaterial(preset ?? null);
    setReqModalOpen(true);
  };

  const handleSaveRequest = (
    payload: Omit<MaterialRequestItem, 'id' | 'createdAt'>,
    editingId?: string,
  ) => {
    if (editingId) {
      const existing = requests.find((r) => r.id === editingId);
      if (!existing) return;
      const updated: MaterialRequestItem = {
        ...existing,
        ...payload,
        updatedAt: new Date().toISOString(),
      };
      persistRequests(requests.map((r) => (r.id === editingId ? updated : r)));
      void dbSync.upsertMaterialRequest(updated, project?.id ?? null, userId);
      onNotify(`Request ${updated.nomorRequest} diperbarui.`);
      return;
    }

    const newItem: MaterialRequestItem = {
      id: isSupabaseConfigured ? createRecordId('MR') : `MR-${Date.now()}`,
      projectId: project?.id ?? null,
      ...payload,
      createdAt: new Date().toISOString(),
    };
    persistRequests([newItem, ...requests]);
    void dbSync.upsertMaterialRequest(newItem, project?.id ?? null, userId);
    setTab('request');
    onNotify(`Request material ${newItem.nomorRequest} berhasil diajukan.`);
  };

  const handleApproveRequest = (req: MaterialRequestItem) => {
    const updated: MaterialRequestItem = {
      ...req,
      status: 'Disetujui',
      updatedAt: new Date().toISOString(),
    };
    persistRequests(requests.map((r) => (r.id === req.id ? updated : r)));
    void dbSync.upsertMaterialRequest(updated, project?.id ?? null, userId);
    onNotify(`Request ${req.nomorRequest} disetujui.`);
  };

  const handleRejectRequest = (req: MaterialRequestItem) => {
    const updated: MaterialRequestItem = {
      ...req,
      status: 'Ditolak',
      updatedAt: new Date().toISOString(),
    };
    persistRequests(requests.map((r) => (r.id === req.id ? updated : r)));
    void dbSync.upsertMaterialRequest(updated, project?.id ?? null, userId);
    onNotify(`Request ${req.nomorRequest} ditolak.`, 'warning');
  };

  const handleCreatePoFromRequest = (req: MaterialRequestItem) => {
    if (!onCreateDraftPo) return;
    const poNumber = `PO/KAS/${new Date().getFullYear()}/${String(Math.floor(100 + Math.random() * 899))}`;
    const po: ProcurementOrder = {
      id: `PO-${Date.now()}`,
      projectId: project?.id ?? null,
      nomorPo: poNumber,
      vendor: vendors[0]?.nama ?? 'Vendor Material',
      item: req.materialKode ? `${req.namaMaterial} (${req.materialKode})` : req.namaMaterial,
      kategori: req.kategori,
      jumlah: `${formatNumberID(req.jumlah, 2)} ${req.satuan}`,
      nilai: Math.round((req.jumlah || 0) * (req.estimasiHarga || 0)),
      tanggalOrder: todayIso,
      estimasiTiba: req.tanggalDibutuhkan || todayIso,
      status: 'Draft',
    };
    onCreateDraftPo(po);

    const updated: MaterialRequestItem = {
      ...req,
      status: 'Diproses PO',
      nomorPo: poNumber,
      updatedAt: new Date().toISOString(),
    };
    persistRequests(requests.map((r) => (r.id === req.id ? updated : r)));
    void dbSync.upsertMaterialRequest(updated, project?.id ?? null, userId);
    onNotify(`Draft PO ${poNumber} dibuat dari ${req.nomorRequest}.`);
  };

  const handleReceiveRequestToStock = (req: MaterialRequestItem) => {
    const linked = req.materialId ? items.find((m) => m.id === req.materialId) : undefined;
    if (linked) {
      const before = linked.stok;
      const after = before + req.jumlah;
      onUpdateItem(linked.id, { stok: after, terakhirUpdate: todayIso });
      const entry: MaterialLogEntry = {
        id: `MLOG-${Date.now()}`,
        materialId: linked.id,
        materialKode: linked.kode,
        materialNama: linked.nama,
        satuan: linked.satuan,
        tipe: 'Masuk',
        tanggal: todayIso,
        qty: req.jumlah,
        stokSebelum: before,
        stokSesudah: after,
        referensi: req.nomorPo ? `${req.nomorRequest} / ${req.nomorPo}` : req.nomorRequest,
        pihak: req.pemohon || 'Logistik',
        catatan: `Penerimaan dari Request Material${req.areaPekerjaan ? ` (${req.areaPekerjaan})` : ''}.`,
        createdAt: new Date().toISOString(),
      };
      persistLogs([entry, ...logs]);
    } else {
      const newMatId = isSupabaseConfigured ? createRecordId('MAT') : `MAT-${Date.now()}`;
      const newMatKode = req.materialKode || suggestCode();
      const newMat: MaterialItem = {
        id: newMatId,
        projectId: project?.id ?? null,
        kode: newMatKode,
        nama: req.namaMaterial,
        kategori: req.kategori,
        satuan: req.satuan,
        stok: req.jumlah,
        minStok: Math.max(5, Math.round(req.jumlah * 0.25)),
        hargaSatuan: req.estimasiHarga,
        lokasiSimpan: 'Gudang Utama',
        terakhirUpdate: todayIso,
      };
      onAddItem(newMat);
      const entry: MaterialLogEntry = {
        id: `MLOG-${Date.now() + 1}`,
        materialId: newMatId,
        materialKode: newMatKode,
        materialNama: newMat.nama,
        satuan: newMat.satuan,
        tipe: 'Masuk',
        tanggal: todayIso,
        qty: req.jumlah,
        stokSebelum: 0,
        stokSesudah: req.jumlah,
        referensi: req.nomorPo ? `${req.nomorRequest} / ${req.nomorPo}` : req.nomorRequest,
        pihak: req.pemohon || 'Logistik',
        catatan: 'Material baru diterima dari Request Material.',
        createdAt: new Date().toISOString(),
      };
      persistLogs([entry, ...logs]);
    }

    const updated: MaterialRequestItem = {
      ...req,
      status: 'Diterima',
      updatedAt: new Date().toISOString(),
    };
    persistRequests(requests.map((r) => (r.id === req.id ? updated : r)));
    void dbSync.upsertMaterialRequest(updated, project?.id ?? null, userId);
    onNotify(
      `Barang dari ${req.nomorRequest} diterima (+${formatNumberID(req.jumlah, 2)} ${req.satuan} ${req.namaMaterial}).`,
    );
  };

  const handleDeleteRequest = (req: MaterialRequestItem) => {
    persistRequests(requests.filter((r) => r.id !== req.id));
    void dbSync.deleteMaterialRequest(req.id, userId);
    onNotify(`Request ${req.nomorRequest} dihapus.`, 'warning');
  };

  const handlePrintRequestSlip = (req: MaterialRequestItem) => {
    setPrintPreview({
      title: `Bon Permintaan Material — ${req.nomorRequest}`,
      subtitle: `${req.namaMaterial} · ${formatNumberID(req.jumlah, 2)} ${req.satuan}`,
      orientation: 'portrait',
      marginMm: 10,
      bodyHtml: buildMaterialRequestSlipHtml(req, project),
      onDownloadPdf: () => downloadMaterialRequestSlipPdf(req, project),
    });
  };

  const handlePrintRequestRecap = () => {
    setPrintPreview({
      title: `Rekap Permintaan Material — ${project?.nama ?? 'Proyek'}`,
      subtitle: `${filteredRequests.length} permintaan material`,
      orientation: 'landscape',
      marginMm: 9,
      bodyHtml: buildMaterialRequestRecapHtml(filteredRequests, project),
      onDownloadPdf: () => downloadMaterialRequestRecapPdf(filteredRequests, project),
    });
  };

  const handleExportCsv = () => {
    const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');
    if (tab === 'inventory') {
      exportToCsv(
        `Stok-Material-${label}.csv`,
        ['Kode', 'Nama Material', 'Kategori', 'Lokasi Simpan', 'Stok', 'Min Stok', 'Satuan', 'Harga Satuan', 'Total Nilai', 'Kondisi', 'Update Terakhir'],
        filtered.map((m) => {
          const k = getKondisi(m);
          return [
            m.kode,
            m.nama,
            m.kategori,
            m.lokasiSimpan,
            m.stok,
            m.minStok,
            m.satuan,
            m.hargaSatuan,
            m.stok * m.hargaSatuan,
            k === 'habis' ? 'Habis' : k === 'menipis' ? 'Menipis' : 'Aman',
            m.terakhirUpdate,
          ];
        }),
      );
      onNotify('Daftar stok material CSV berhasil diunduh.');
    } else if (tab === 'request') {
      exportToCsv(
        `Request-Material-${label}.csv`,
        ['No. Request', 'Tgl Request', 'Tgl Dibutuhkan', 'Kode', 'Nama Material', 'Kategori', 'Jumlah', 'Satuan', 'Est. Harga Satuan', 'Est. Total', 'Prioritas', 'Pemohon', 'Area Pekerjaan', 'Status', 'No. PO', 'Catatan'],
        filteredRequests.map((r) => [
          r.nomorRequest,
          r.tanggalRequest,
          r.tanggalDibutuhkan,
          r.materialKode ?? '',
          r.namaMaterial,
          r.kategori,
          r.jumlah,
          r.satuan,
          r.estimasiHarga,
          Math.round((r.jumlah || 0) * (r.estimasiHarga || 0)),
          r.prioritas,
          r.pemohon,
          r.areaPekerjaan,
          r.status,
          r.nomorPo ?? '',
          r.catatan,
        ]),
      );
      onNotify('Daftar request material CSV berhasil diunduh.');
    } else {
      exportToCsv(
        `Kartu-Stok-Material-${label}.csv`,
        ['Tanggal', 'Tipe', 'Kode', 'Material', 'Jumlah', 'Satuan', 'Stok Sebelum', 'Stok Sesudah', 'Referensi', 'Vendor / Penerima', 'Catatan'],
        filteredLogs.map((l) => [
          l.tanggal,
          l.tipe,
          l.materialKode,
          l.materialNama,
          l.qty,
          l.satuan,
          l.stokSebelum,
          l.stokSesudah,
          l.referensi,
          l.pihak,
          l.catatan,
        ]),
      );
      onNotify('Riwayat mutasi material CSV berhasil diunduh.');
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');

    const invHeaders = ['No', 'Kode', 'Nama Material', 'Kategori', 'Lokasi Simpan', 'Stok', 'Min. Stok', 'Satuan', 'Harga Satuan', 'Total Nilai', 'Kondisi', 'Update'];
    const invRows = items.map((m, idx) => {
      const k = getKondisi(m);
      return [
        idx + 1,
        m.kode,
        m.nama,
        m.kategori,
        m.lokasiSimpan,
        m.stok,
        m.minStok,
        m.satuan,
        m.hargaSatuan,
        m.stok * m.hargaSatuan,
        k === 'habis' ? 'Habis' : k === 'menipis' ? 'Menipis' : 'Aman',
        m.terakhirUpdate,
      ];
    });
    const wsInv = XLSX.utils.aoa_to_sheet([
      [`LAPORAN STOK MATERIAL — CV KURNIA AGUNG SENTOSA`],
      [`Proyek: ${project?.nama ?? '-'}`],
      [`Tanggal Cetak: ${formatLongDateID(todayIso)}`],
      [],
      invHeaders,
      ...invRows,
      ['', '', 'TOTAL NILAI INVENTARIS', '', '', '', '', '', '', kpi.totalNilai, '', ''],
    ]);
    wsInv['!cols'] = [
      { wch: 5 },
      { wch: 10 },
      { wch: 28 },
      { wch: 16 },
      { wch: 18 },
      { wch: 10 },
      { wch: 10 },
      { wch: 9 },
      { wch: 14 },
      { wch: 16 },
      { wch: 11 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, wsInv, 'Stok Material');

    const logHeaders = ['Tanggal', 'Tipe', 'Kode', 'Material', 'Qty', 'Satuan', 'Stok Awal', 'Stok Akhir', 'No. SJ / Ref', 'Vendor / Penerima', 'Catatan'];
    const logRows = logs.map((l) => [
      l.tanggal,
      l.tipe,
      l.materialKode,
      l.materialNama,
      l.qty,
      l.satuan,
      l.stokSebelum,
      l.stokSesudah,
      l.referensi,
      l.pihak,
      l.catatan,
    ]);
    const wsLog = XLSX.utils.aoa_to_sheet([
      [`KARTU STOK / RIWAYAT MUTASI MATERIAL — ${project?.nama ?? '-'}`],
      [],
      logHeaders,
      ...logRows,
    ]);
    wsLog['!cols'] = [
      { wch: 12 },
      { wch: 10 },
      { wch: 10 },
      { wch: 24 },
      { wch: 8 },
      { wch: 8 },
      { wch: 10 },
      { wch: 10 },
      { wch: 16 },
      { wch: 18 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsLog, 'Mutasi Material');

    const reqHeaders = ['No. Request', 'Tgl Request', 'Dibutuhkan', 'Kode', 'Material', 'Kategori', 'Jumlah', 'Satuan', 'Est. Harga', 'Est. Total', 'Prioritas', 'Pemohon', 'Area', 'Status', 'No. PO', 'Catatan'];
    const reqRows = requests.map((r) => [
      r.nomorRequest,
      r.tanggalRequest,
      r.tanggalDibutuhkan,
      r.materialKode ?? '',
      r.namaMaterial,
      r.kategori,
      r.jumlah,
      r.satuan,
      r.estimasiHarga,
      Math.round((r.jumlah || 0) * (r.estimasiHarga || 0)),
      r.prioritas,
      r.pemohon,
      r.areaPekerjaan,
      r.status,
      r.nomorPo ?? '',
      r.catatan,
    ]);
    const wsReq = XLSX.utils.aoa_to_sheet([
      [`REKAP PERMINTAAN MATERIAL (REQUEST) — ${project?.nama ?? '-'}`],
      [],
      reqHeaders,
      ...reqRows,
    ]);
    wsReq['!cols'] = [
      { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 24 }, { wch: 14 },
      { wch: 9 }, { wch: 8 }, { wch: 13 }, { wch: 14 }, { wch: 11 }, { wch: 16 },
      { wch: 18 }, { wch: 13 }, { wch: 18 }, { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsReq, 'Request Material');

    XLSX.writeFile(wb, `Material-Gudang-${label}-${todayIso}.xlsx`);
    onNotify('Laporan Excel Stok, Request & Mutasi Material diunduh.');
  };

  const previewAfterTx = (() => {
    if (!txTarget) return 0;
    const raw = Math.max(0, Number(txForm.qty.replace(',', '.')) || 0);
    if (txType === 'Masuk') return txTarget.stok + raw;
    if (txType === 'Keluar') return Math.max(0, txTarget.stok - raw);
    return raw;
  })();

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Print-only formal header */}
      <div className="hidden print:block text-black border-b-2 border-black pb-3 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-base font-bold uppercase">CV Kurnia Agung Sentosa</div>
            <div className="text-sm font-semibold mt-0.5">
              {tab === 'inventory' ? 'LAPORAN STOK & OPNAME MATERIAL GUDANG' : 'KARTU STOK / RIWAYAT MUTASI MATERIAL'}
            </div>
            <div className="text-xs mt-0.5">
              Proyek: {project?.nama ?? '-'} {project?.lokasi ? `(${project.lokasi})` : ''}
            </div>
          </div>
          <div className="text-right text-xs">
            <div>Tanggal: {formatLongDateID(todayIso)}</div>
            <div>Total Item: {items.length} jenis</div>
          </div>
        </div>
      </div>

      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Logistik &amp; Stok Material</h1>
          <p className="text-sm text-slate-400 mt-1">
            Kelola inventaris gudang{project ? ` untuk ${project.nama}` : ''}, catat barang masuk/keluar, pantau stok menipis, dan buat draft PO otomatis.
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
            onClick={() => (tab === 'request' ? handlePrintRequestRecap() : window.print())}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-amber-400/60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" /> Cetak
          </button>
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => openNewRequest()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-amber-500/50 bg-amber-500/10 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ClipboardPlus className="w-3.5 h-3.5" /> Request Material
              </button>
              <button
                type="button"
                onClick={openAdd}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" /> Tambah Material
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 print:hidden">
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Jenis Material</span>
            <Boxes className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1.5">{items.length}</div>
          <div className="text-[11px] text-emerald-400 mt-1 tabular-nums">{kpi.amanCount} item stok aman</div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Nilai Inventaris Gudang</span>
            <Wallet className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums mt-1.5">
            {formatRupiah(kpi.totalNilai)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Stok × harga satuan</div>
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('inventory');
            setKondisiFilter((prev) => (prev === 'menipis' ? 'ALL' : 'menipis'));
          }}
          className={`kas-card rounded-xl p-4 text-left cursor-pointer transition-colors ${
            kpi.lowTotal > 0 ? 'hover:border-amber-400/60' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Stok Menipis / Habis</span>
            <AlertTriangle className={`w-4 h-4 ${kpi.lowTotal > 0 ? 'text-amber-400' : 'text-slate-500'}`} />
          </div>
          <div className={`font-mono text-2xl font-bold tabular-nums mt-1.5 ${kpi.lowTotal > 0 ? 'text-amber-400' : 'text-slate-200'}`}>
            {kpi.lowTotal}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpi.habisCount} habis · {kpi.menipisCount} menipis (klik filter)
          </div>
        </button>
        <button
          type="button"
          onClick={() => setTab('request')}
          className={`kas-card rounded-xl p-4 text-left cursor-pointer transition-colors ${
            kpi.pendingReqCount > 0 ? 'hover:border-amber-400/60' : 'hover:border-[#2A4970]'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Request Material</span>
            <ClipboardList className={`w-4 h-4 ${kpi.pendingReqCount > 0 ? 'text-amber-400' : 'text-sky-400'}`} />
          </div>
          <div className={`font-mono text-2xl font-bold tabular-nums mt-1.5 ${kpi.pendingReqCount > 0 ? 'text-amber-400' : 'text-white'}`}>
            {requests.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpi.pendingReqCount} menunggu · {kpi.approvedReqCount} diproses
          </div>
        </button>
      </div>

      {/* Mode Switch & Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#081322] border border-[#1B2F4A] max-w-full overflow-x-auto">
            <button
              type="button"
              onClick={() => setTab('inventory')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'inventory' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <PackageCheck className="w-3.5 h-3.5" /> Inventaris Stok ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('request')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'request' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Request ({requests.length})</span>
              {kpi.pendingReqCount > 0 && (
                <span
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold ${
                    tab === 'request'
                      ? 'bg-[#110C04]/20 text-[#110C04]'
                      : 'bg-amber-400 text-[#110C04]'
                  }`}
                >
                  {kpi.pendingReqCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'history' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Kartu Stok ({logs.length})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                tab === 'inventory'
                  ? 'Cari kode, nama, lokasi...'
                  : tab === 'request'
                    ? 'Cari no. MR, material, pemohon...'
                    : 'Cari material, SJ, penerima...'
              }
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'inventory' ? (
            <>
              <select
                value={kategoriFilter}
                onChange={(e) => setKategoriFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Kategori</option>
                {categoryOptions.map((c) => (
                  <option key={c} value={c} className="bg-[#081526]">{c}</option>
                ))}
              </select>
              <select
                value={kondisiFilter}
                onChange={(e) => setKondisiFilter(e.target.value as 'ALL' | 'aman' | 'menipis' | 'habis')}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Kondisi</option>
                <option value="aman" className="bg-[#081526]">Stok Aman</option>
                <option value="menipis" className="bg-[#081526]">Menipis / Habis</option>
                <option value="habis" className="bg-[#081526]">Habis (0)</option>
              </select>
            </>
          ) : tab === 'request' ? (
            <>
              <select
                value={reqStatusFilter}
                onChange={(e) => setReqStatusFilter(e.target.value as 'ALL' | MaterialRequestStatus)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Status</option>
                <option value="Menunggu" className="bg-[#081526]">Menunggu</option>
                <option value="Disetujui" className="bg-[#081526]">Disetujui</option>
                <option value="Diproses PO" className="bg-[#081526]">Diproses PO</option>
                <option value="Diterima" className="bg-[#081526]">Diterima</option>
                <option value="Ditolak" className="bg-[#081526]">Ditolak</option>
              </select>
              <select
                value={reqPriorityFilter}
                onChange={(e) => setReqPriorityFilter(e.target.value as 'ALL' | MaterialRequestPriority)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Prioritas</option>
                <option value="Kritis" className="bg-[#081526]">Kritis</option>
                <option value="Mendesak" className="bg-[#081526]">Mendesak</option>
                <option value="Normal" className="bg-[#081526]">Normal</option>
              </select>
            </>
          ) : (
            <>
              <select
                value={logMaterialFilter}
                onChange={(e) => setLogMaterialFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] max-w-[200px]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Material</option>
                {items.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#081526]">{m.kode} · {m.nama}</option>
                ))}
              </select>
              <select
                value={logTypeFilter}
                onChange={(e) => setLogTypeFilter(e.target.value as 'ALL' | MaterialTxType)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Mutasi</option>
                <option value="Masuk" className="bg-[#081526]">Barang Masuk</option>
                <option value="Keluar" className="bg-[#081526]">Barang Keluar</option>
                <option value="Opname" className="bg-[#081526]">Opname</option>
              </select>
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      {tab === 'inventory' ? (
        <div className="kas-card rounded-xl overflow-hidden print:border print:border-black print:bg-white">
          <div className="overflow-x-auto max-h-[580px] print:max-h-none">
            <table className="w-full text-left border-collapse min-w-[980px] text-[12.5px] print:text-[10px] print:min-w-0 print:text-black">
              <thead className="sticky top-0 bg-[#081424] z-10 print:bg-slate-200">
                <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400 print:border-black print:text-black">
                  <th className="py-3 px-4 w-24">Kode</th>
                  <th className="py-3 px-4">Material &amp; Kategori</th>
                  <th className="py-3 px-4">Lokasi</th>
                  <th className="py-3 px-4 text-right w-40">Stok / Min</th>
                  <th className="py-3 px-4 text-right">Nilai Stok</th>
                  <th className="py-3 px-4">Kondisi</th>
                  <th className="py-3 px-4 text-right print:hidden">Mutasi Cepat</th>
                  <th className="py-3 px-4 text-right w-28 print:hidden">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152842] print:divide-slate-300">
                {filtered.map((m) => {
                  const kondisi = getKondisi(m);
                  const targetSafe = Math.max(m.minStok * 2, m.stok, 1);
                  const pct = Math.min(100, Math.round((m.stok / targetSafe) * 100));
                  const barColor =
                    kondisi === 'habis'
                      ? 'bg-rose-500'
                      : kondisi === 'menipis'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400';

                  return (
                    <tr key={m.id} className="hover:bg-[#102038] transition-colors">
                      <td className="py-2.5 px-4 font-mono text-amber-400 text-xs whitespace-nowrap print:text-black">
                        {m.kode}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-white print:text-black">{m.nama}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5 print:text-slate-700">
                          {m.kategori} · {formatRupiah(m.hargaSatuan)} / {m.satuan}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-300 print:text-black">
                        <div>{m.lokasiSimpan}</div>
                        <div className="text-[10.5px] text-slate-500 print:text-slate-600">
                          Update: {formatShortDateID(m.terakhirUpdate)}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="font-mono font-bold tabular-nums text-white print:text-black">
                          {formatNumberID(m.stok, 0)} <span className="font-normal text-slate-400">{m.satuan}</span>
                        </div>
                        <div className="text-[10.5px] text-slate-400 tabular-nums print:text-slate-700">
                          Min: {formatNumberID(m.minStok, 0)} {m.satuan}
                        </div>
                        <div className="w-24 h-1.5 rounded-full bg-[#081322] ml-auto mt-1 overflow-hidden print:hidden">
                          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap print:text-black">
                        {formatRupiah(m.stok * m.hargaSatuan)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            kondisi === 'habis'
                              ? 'text-rose-400 print:text-black'
                              : kondisi === 'menipis'
                                ? 'text-amber-400 print:text-black'
                                : 'text-emerald-400 print:text-black'
                          }`}
                        >
                          {kondisi === 'habis' ? 'Habis' : kondisi === 'menipis' ? 'Menipis' : 'Aman'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap print:hidden">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openTxModal(m, 'Masuk')}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                            title="Catat barang masuk"
                          >
                            <ArrowDownLeft className="w-3 h-3" /> Masuk
                          </button>
                          <button
                            type="button"
                            onClick={() => openTxModal(m, 'Keluar')}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-rose-500/40 bg-rose-500/10 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                            title="Catat barang keluar / terpakai"
                          >
                            <ArrowUpRight className="w-3 h-3" /> Keluar
                          </button>
                          <button
                            type="button"
                            onClick={() => openTxModal(m, 'Opname')}
                            className="h-7 w-7 rounded-md border border-[#243E61] bg-[#081322] text-slate-300 hover:text-amber-300 hover:border-amber-400/50 flex items-center justify-center cursor-pointer"
                            title="Stock Opname / Sesuaikan stok fisik"
                            aria-label={`Opname ${m.nama}`}
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap print:hidden">
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => openNewRequest(m)}
                            className="p-1.5 rounded-md text-amber-400 hover:bg-amber-500/15 cursor-pointer"
                            title="Ajukan Request Material ini"
                            aria-label={`Request ${m.nama}`}
                          >
                            <ClipboardPlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!readOnly && kondisi !== 'aman' && onCreateDraftPo && (
                          <button
                            type="button"
                            onClick={() => handleQuickCreatePo(m)}
                            className="p-1.5 rounded-md text-sky-400 hover:bg-sky-500/15 cursor-pointer"
                            title="Buat Draft PO otomatis"
                            aria-label={`Buat PO ${m.nama}`}
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(m)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                              aria-label={`Edit ${m.nama}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(m)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                              aria-label={`Hapus ${m.nama}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400 text-xs">
                      Belum ada material yang sesuai filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'request' ? (
        <MaterialRequestsTable
          requests={filteredRequests}
          readOnly={readOnly}
          canCreatePo={Boolean(onCreateDraftPo)}
          onApprove={handleApproveRequest}
          onReject={handleRejectRequest}
          onCreatePo={handleCreatePoFromRequest}
          onReceiveToStock={handleReceiveRequestToStock}
          onPrintSlip={handlePrintRequestSlip}
          onEdit={(r) => {
            setEditingReq(r);
            setPresetReqMaterial(null);
            setReqModalOpen(true);
          }}
          onDelete={handleDeleteRequest}
        />
      ) : (
        <div className="kas-card rounded-xl overflow-hidden print:border print:border-black print:bg-white">
          <div className="overflow-x-auto max-h-[580px] print:max-h-none">
            <table className="w-full text-left border-collapse min-w-[900px] text-[12px] print:text-[10px] print:min-w-0 print:text-black">
              <thead className="sticky top-0 bg-[#081424] z-10 print:bg-slate-200">
                <tr className="border-b border-[#1B2F4A] text-[11px] font-medium text-slate-400 print:border-black print:text-black">
                  <th className="py-3 px-4 w-28">Tanggal</th>
                  <th className="py-3 px-3 w-24">Tipe</th>
                  <th className="py-3 px-4">Material</th>
                  <th className="py-3 px-3 text-right">Perubahan</th>
                  <th className="py-3 px-3 text-right">Stok Awal → Akhir</th>
                  <th className="py-3 px-4">No. SJ / Ref &amp; Pihak</th>
                  <th className="py-3 px-4">Catatan</th>
                  {!readOnly && <th className="py-3 px-4 text-right w-14 print:hidden">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152842] print:divide-slate-300">
                {filteredLogs.map((l) => {
                  const isIn = l.tipe === 'Masuk';
                  const isOut = l.tipe === 'Keluar';
                  return (
                    <tr key={l.id} className="hover:bg-[#102038] transition-colors">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-300 whitespace-nowrap print:text-black">
                        {formatShortDateID(l.tanggal)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            isIn ? 'text-emerald-400' : isOut ? 'text-rose-400' : 'text-amber-400'
                          } print:text-black`}
                        >
                          {l.tipe}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-white print:text-black">{l.materialNama}</div>
                        <div className="text-[10.5px] font-mono text-amber-400/90 print:text-slate-700">{l.materialKode}</div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          isIn ? 'text-emerald-400' : isOut ? 'text-rose-400' : 'text-amber-300'
                        } print:text-black`}
                      >
                        {isIn ? '+' : isOut ? '−' : '±'}
                        {formatNumberID(l.qty, 0)} {l.satuan}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap print:text-black">
                        {formatNumberID(l.stokSebelum, 0)} → <strong className="text-white print:text-black">{formatNumberID(l.stokSesudah, 0)}</strong> {l.satuan}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300 print:text-black">
                        <div className="font-mono text-xs">{l.referensi}</div>
                        <div className="text-[11px] text-slate-400 print:text-slate-700">{l.pihak}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-400 max-w-[220px] truncate print:text-black" title={l.catatan}>
                        {l.catatan || '-'}
                      </td>
                      {!readOnly && (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap print:hidden">
                          <button
                            type="button"
                            onClick={() => setDeleteLogTarget(l)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            title="Hapus riwayat mutasi"
                            aria-label={`Hapus riwayat ${l.materialNama}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={readOnly ? 7 : 8} className="py-10 text-center text-slate-400 text-xs">
                      Belum ada riwayat mutasi stok. Gunakan tombol Masuk / Keluar / Opname pada tab Inventaris Stok.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Print Signature */}
      <div className="hidden print:grid grid-cols-2 gap-8 mt-8 text-xs text-black">
        <div>
          <div>Disusun Oleh,</div>
          <div className="h-14" />
          <div className="font-semibold border-t border-black inline-block pt-1 pr-8">Logistik / Admin Gudang</div>
        </div>
        <div className="text-right">
          <div>Diperiksa Oleh,</div>
          <div className="h-14" />
          <div className="font-semibold border-t border-black inline-block pt-1 pl-8">Manajer Proyek</div>
        </div>
      </div>

      {/* Add / Edit Material Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Data Material' : 'Tambah Material Baru'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveMaterial} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Kode Material</label>
              <input
                type="text"
                value={form.kode}
                onChange={(e) => setForm({ ...form, kode: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-amber-300 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <CategorySelect
                label="Kategori Pekerjaan"
                value={form.kategori}
                categories={categoryOptions}
                onChange={(val) => setForm({ ...form, kategori: val })}
                onAddCategory={onAddCategory}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Nama Material</label>
            <input
              required
              type="text"
              placeholder="Contoh: Semen Portland 50 kg"
              value={form.nama}
              onChange={(e) => setForm({ ...form, nama: e.target.value })}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Stok Fisik</label>
              <input
                type="number"
                min={0}
                step="any"
                value={form.stok}
                onChange={(e) => setForm({ ...form, stok: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Min. Stok (Batas)</label>
              <input
                type="number"
                min={0}
                step="any"
                value={form.minStok}
                onChange={(e) => setForm({ ...form, minStok: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Satuan</label>
              <input
                type="text"
                list="kas-satuan-material"
                value={form.satuan}
                onChange={(e) => setForm({ ...form, satuan: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
              <datalist id="kas-satuan-material">
                {SATUAN_PRESETS.map((s) => <option key={s} value={s} />)}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Harga Satuan (Rp)</label>
              <input
                required
                type="text"
                inputMode="numeric"
                value={form.hargaSatuan}
                onChange={(e) => setForm({ ...form, hargaSatuan: e.target.value.replace(/[^\d]/g, '') })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                Total nilai stok: {formatRupiah((Number(form.stok) || 0) * (Number(form.hargaSatuan) || 0))}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Lokasi Simpan</label>
              <input
                type="text"
                list="kas-lokasi-material"
                value={form.lokasiSimpan}
                onChange={(e) => setForm({ ...form, lokasiSimpan: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
              <datalist id="kas-lokasi-material">
                {LOKASI_PRESETS.map((l) => <option key={l} value={l} />)}
              </datalist>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
            >
              Simpan Material
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Movement Modal */}
      <Modal
        open={Boolean(txTarget)}
        onClose={() => setTxTarget(null)}
        title={txTarget ? `Mutasi Stok — ${txTarget.nama}` : 'Mutasi Stok'}
        subtitle={txTarget ? `${txTarget.kode} · Stok saat ini: ${formatNumberID(txTarget.stok, 0)} ${txTarget.satuan}` : undefined}
        maxWidth="max-w-lg"
      >
        {txTarget && (
          <form onSubmit={handleSaveTx} className="space-y-4">
            <div className="grid grid-cols-3 p-1 rounded-lg bg-[#081322] border border-[#1E3552]">
              {(['Masuk', 'Keluar', 'Opname'] as const).map((tp) => {
                const active = txType === tp;
                const cls =
                  tp === 'Masuk'
                    ? 'bg-emerald-500 text-[#04140D] font-semibold'
                    : tp === 'Keluar'
                      ? 'bg-rose-500 text-white font-semibold'
                      : 'bg-amber-500 text-[#140E02] font-semibold';
                return (
                  <button
                    key={tp}
                    type="button"
                    onClick={() => {
                      setTxType(tp);
                      if (tp === 'Opname') setTxForm((f) => ({ ...f, qty: String(txTarget.stok) }));
                      else setTxForm((f) => ({ ...f, qty: '10' }));
                    }}
                    className={`py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                      active ? cls : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tp === 'Masuk' ? 'Barang Masuk' : tp === 'Keluar' ? 'Barang Keluar' : 'Stock Opname'}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Tanggal</label>
                <input
                  type="date"
                  required
                  value={txForm.tanggal}
                  onChange={(e) => setTxForm({ ...txForm, tanggal: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  {txType === 'Opname' ? `Stok Fisik Aktual (${txTarget.satuan})` : `Jumlah (${txTarget.satuan})`}
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={txForm.qty}
                  onChange={(e) => setTxForm({ ...txForm, qty: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>

            <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] px-3.5 py-2.5 flex items-center justify-between text-xs">
              <span className="text-slate-400">Simulasi Perubahan Stok</span>
              <span className="font-mono font-semibold tabular-nums text-white">
                {formatNumberID(txTarget.stok, 0)} →{' '}
                <span className={previewAfterTx <= txTarget.minStok ? 'text-amber-400' : 'text-emerald-400'}>
                  {formatNumberID(previewAfterTx, 0)} {txTarget.satuan}
                </span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  {txType === 'Masuk' ? 'No. Surat Jalan / PO' : 'Referensi / Area Pekerjaan'}
                </label>
                <input
                  type="text"
                  placeholder={txType === 'Masuk' ? 'SJ-001 / PO-...' : 'Cor Kolom Lt. 2'}
                  value={txForm.referensi}
                  onChange={(e) => setTxForm({ ...txForm, referensi: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  {txType === 'Masuk' ? 'Vendor / Pengirim' : 'Mandor / Penerima'}
                </label>
                <input
                  type="text"
                  placeholder={txType === 'Masuk' ? 'Nama supplier...' : 'Nama penerima...'}
                  value={txForm.pihak}
                  onChange={(e) => setTxForm({ ...txForm, pihak: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Catatan Tambahan</label>
              <input
                type="text"
                placeholder="Kondisi barang, lokasi bongkar, dll..."
                value={txForm.catatan}
                onChange={(e) => setTxForm({ ...txForm, catatan: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
              <button
                type="button"
                onClick={() => setTxTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
              >
                Simpan Mutasi
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nama ?? ''}
        description="Data material akan dihapus dari inventaris gudang proyek ini."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteItem(deleteTarget.id);
            onNotify(`Material "${deleteTarget.nama}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteLogTarget)}
        title="Hapus Riwayat Kartu Stok"
        itemName={
          deleteLogTarget
            ? `${deleteLogTarget.tipe} ${deleteLogTarget.materialNama} (${formatNumberID(deleteLogTarget.qty, 0)} ${deleteLogTarget.satuan})`
            : ''
        }
        description="Hanya catatan riwayat mutasi pada Kartu Stok yang dihapus; jumlah stok fisik saat ini tidak berubah otomatis."
        onCancel={() => setDeleteLogTarget(null)}
        onConfirm={() => {
          if (deleteLogTarget) {
            persistLogs(logs.filter((l) => l.id !== deleteLogTarget.id));
            onNotify(`Riwayat mutasi "${deleteLogTarget.materialNama}" dihapus.`, 'warning');
          }
          setDeleteLogTarget(null);
        }}
      />

      <MaterialRequestFormModal
        open={reqModalOpen}
        onClose={() => setReqModalOpen(false)}
        editing={editingReq}
        presetMaterial={presetReqMaterial}
        materials={items}
        existingRequests={requests}
        categories={categoryOptions}
        onAddCategory={onAddCategory}
        defaultRequester={defaultRequester}
        onSave={handleSaveRequest}
      />

      <PrintPreviewModal
        payload={printPreview}
        onClose={() => setPrintPreview(null)}
        onNotify={onNotify}
      />
    </div>
  );
}
