import { FormEvent, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCheck,
  CheckCircle2,
  Clock3,
  Download,
  FileSpreadsheet,
  HandCoins,
  Layers,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  EquipmentItem,
  FinanceEntry,
  ProcurementOrder,
  Project,
  RabItem,
  Vendor,
  WorkCategory,
  Worker,
} from '../../types';
import { exportToCsv, formatPercentID, formatRupiah } from '../../utils/format';
import {
  FINANCE_STANDARD_CATEGORIES,
  FinanceEntryMeta,
  PAYMENT_METHODS,
  PaymentMethod,
  REKENING_PRESETS,
  estimateMonthlyPayrollTotal,
  getMonthLabelID,
  loadFinanceMetaMap,
  saveFinanceMetaMap,
  terbilangRupiah,
} from '../../utils/finance';
import { formatLongDateID, formatShortDateID, getTodayIsoWib } from '../../utils/workforce';
import { CategorySelect } from '../CategorySelect';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

export interface FinanceViewProps {
  entries: FinanceEntry[];
  contractValue: number;
  project?: Project;
  categories?: WorkCategory[];
  onAddCategory?: (name: string) => WorkCategory | null;
  rabItems?: RabItem[];
  procurementOrders?: ProcurementOrder[];
  vendors?: Vendor[];
  workers?: Worker[];
  equipment?: EquipmentItem[];
  onAddEntry: (entry: FinanceEntry) => string | void;
  onUpdateEntry: (id: string, patch: Partial<FinanceEntry>) => void;
  onDeleteEntry: (id: string) => void;
  onToggleVerify: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

type FinanceTab = 'ledger' | 'cashflow' | 'termin' | 'sync';

interface LedgerRow extends FinanceEntry {
  runningBalance: number;
  verifiedRunningBalance: number;
  meta: FinanceEntryMeta;
}

function formatCompactRupiah(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(0)}jt`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}rb`;
  return `${sign}${abs}`;
}

export function FinanceView({
  entries,
  contractValue,
  project,
  categories = [],
  onAddCategory,
  rabItems = [],
  procurementOrders = [],
  vendors = [],
  workers = [],
  equipment = [],
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onToggleVerify,
  onNotify,
}: FinanceViewProps) {
  const todayIso = useMemo(() => getTodayIsoWib(), []);
  const projectId = project?.id ?? null;

  const [tab, setTab] = useState<FinanceTab>('ledger');
  const [search, setSearch] = useState('');
  const [tipeFilter, setTipeFilter] = useState<'ALL' | 'Masuk' | 'Keluar'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FinanceEntry['status']>('ALL');
  const [kategoriFilter, setKategoriFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [rentalDaysInput, setRentalDaysInput] = useState('25');

  const [metaMap, setMetaMap] = useState<Record<string, FinanceEntryMeta>>(() =>
    loadFinanceMetaMap(projectId),
  );

  useEffect(() => {
    setMetaMap(loadFinanceMetaMap(projectId));
  }, [projectId]);

  const updateMetaForId = (id: string, meta: FinanceEntryMeta) => {
    setMetaMap((prev) => {
      const next = { ...prev, [id]: meta };
      saveFinanceMetaMap(projectId, next);
      return next;
    });
  };

  const removeMetaForId = (id: string) => {
    setMetaMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      saveFinanceMetaMap(projectId, next);
      return next;
    });
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FinanceEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinanceEntry | null>(null);
  const [voucherTarget, setVoucherTarget] = useState<LedgerRow | null>(null);
  const [verifyBulkConfirm, setVerifyBulkConfirm] = useState(false);

  const [form, setForm] = useState({
    tanggal: todayIso,
    referensi: '',
    deskripsi: '',
    kategori: 'Operasional' as FinanceEntry['kategori'],
    tipe: 'Keluar' as 'Masuk' | 'Keluar',
    nominal: '',
    status: 'Menunggu' as FinanceEntry['status'],
    pihak: '',
    metodePembayaran: 'Transfer Bank' as PaymentMethod,
    rekening: REKENING_PRESETS[0],
    catatan: '',
  });

  // Gabungkan kategori keuangan standar + kategori RAB/pekerjaan proyek
  const allCategoryOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (val: string) => {
      const clean = val.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const c of FINANCE_STANDARD_CATEGORIES) push(c);
    for (const c of categories) push(c);
    for (const e of entries) push(e.kategori);
    return list;
  }, [categories, entries]);

  // Daftar bulan unik dari transaksi untuk filter cepat
  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (e.tanggal && e.tanggal.length >= 7) {
        set.add(e.tanggal.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [entries]);

  // Hitung saldo berjalan kronologis (dari transaksi paling lama ke terbaru)
  const ledgerRows = useMemo<LedgerRow[]>(() => {
    const asc = [...entries].sort((a, b) => {
      const dateCmp = (a.tanggal || '').localeCompare(b.tanggal || '');
      if (dateCmp !== 0) return dateCmp;
      return a.referensi.localeCompare(b.referensi);
    });

    let running = 0;
    let verifiedRunning = 0;
    const withBalance: LedgerRow[] = asc.map((e) => {
      const signed = e.tipe === 'Masuk' ? e.nominal : -e.nominal;
      running += signed;
      if (e.status === 'Terverifikasi') {
        verifiedRunning += signed;
      }
      return {
        ...e,
        runningBalance: running,
        verifiedRunningBalance: verifiedRunning,
        meta: metaMap[e.id] ?? {},
      };
    });

    return withBalance.reverse();
  }, [entries, metaMap]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledgerRows.filter((row) => {
      const matchTipe = tipeFilter === 'ALL' || row.tipe === tipeFilter;
      const matchStatus = statusFilter === 'ALL' || row.status === statusFilter;
      const matchKat = kategoriFilter === 'ALL' || row.kategori === kategoriFilter;
      const matchMonth = monthFilter === 'ALL' || (row.tanggal || '').startsWith(monthFilter);
      const matchSearch =
        !q ||
        row.referensi.toLowerCase().includes(q) ||
        row.deskripsi.toLowerCase().includes(q) ||
        row.kategori.toLowerCase().includes(q) ||
        (row.meta.pihak ?? '').toLowerCase().includes(q) ||
        (row.meta.catatan ?? '').toLowerCase().includes(q);
      return matchTipe && matchStatus && matchKat && matchMonth && matchSearch;
    });
  }, [ledgerRows, search, tipeFilter, statusFilter, kategoriFilter, monthFilter]);

  const pendingFiltered = useMemo(
    () => filteredRows.filter((r) => r.status === 'Menunggu'),
    [filteredRows],
  );

  const rabTotal = useMemo(
    () => rabItems.reduce((sum, item) => sum + (item.volume || 0) * (item.hargaSatuan || 0), 0),
    [rabItems],
  );

  const summary = useMemo(() => {
    let masukTotal = 0;
    let masukVerified = 0;
    let keluarTotal = 0;
    let keluarVerified = 0;
    let terminTotal = 0;
    let terminVerified = 0;

    for (const e of entries) {
      if (e.tipe === 'Masuk') {
        masukTotal += e.nominal;
        if (e.status === 'Terverifikasi') masukVerified += e.nominal;
        if (e.kategori === 'Termin' || e.referensi.toUpperCase().startsWith('INV')) {
          terminTotal += e.nominal;
          if (e.status === 'Terverifikasi') terminVerified += e.nominal;
        }
      } else {
        keluarTotal += e.nominal;
        if (e.status === 'Terverifikasi') keluarVerified += e.nominal;
      }
    }

    const saldoVerified = masukVerified - keluarVerified;
    const saldoProyeksi = masukTotal - keluarTotal;
    const masukMenunggu = masukTotal - masukVerified;
    const keluarMenunggu = keluarTotal - keluarVerified;
    const basisBudget = rabTotal > 0 ? rabTotal : contractValue;
    const serapanPct = basisBudget > 0 ? (keluarTotal / basisBudget) * 100 : 0;
    const billedPct = contractValue > 0 ? (masukTotal / contractValue) * 100 : 0;
    const billedVerifiedPct = contractValue > 0 ? (masukVerified / contractValue) * 100 : 0;
    const sisaKontrakBelumDitagih = Math.max(0, contractValue - masukTotal);

    return {
      masukTotal,
      masukVerified,
      masukMenunggu,
      keluarTotal,
      keluarVerified,
      keluarMenunggu,
      terminTotal,
      terminVerified,
      saldoVerified,
      saldoProyeksi,
      basisBudget,
      serapanPct,
      billedPct,
      billedVerifiedPct,
      sisaKontrakBelumDitagih,
    };
  }, [entries, contractValue, rabTotal]);

  // Arus kas bulanan untuk grafik Recharts
  const monthlyCashflow = useMemo(() => {
    const bucket = new Map<string, { masuk: number; keluar: number }>();
    for (const e of entries) {
      const key = e.tanggal && e.tanggal.length >= 7 ? e.tanggal.slice(0, 7) : todayIso.slice(0, 7);
      const cur = bucket.get(key) ?? { masuk: 0, keluar: 0 };
      if (e.tipe === 'Masuk') cur.masuk += e.nominal;
      else cur.keluar += e.nominal;
      bucket.set(key, cur);
    }
    const keys = Array.from(bucket.keys()).sort((a, b) => a.localeCompare(b));
    let kumulatif = 0;
    return keys.map((key) => {
      const cur = bucket.get(key)!;
      const net = cur.masuk - cur.keluar;
      kumulatif += net;
      return {
        monthKey: key,
        bulan: getMonthLabelID(key),
        masuk: cur.masuk,
        keluar: cur.keluar,
        net,
        kumulatif,
      };
    });
  }, [entries, todayIso]);

  // Perbandingan realisasi pengeluaran vs pagu RAB per kategori
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { kategori: string; paguRab: number; realisasi: number; terverifikasi: number }>();
    const ensure = (kat: string) => {
      const clean = kat.trim() || 'Lainnya';
      const existing = map.get(clean);
      if (existing) return existing;
      const next = { kategori: clean, paguRab: 0, realisasi: 0, terverifikasi: 0 };
      map.set(clean, next);
      return next;
    };

    for (const item of rabItems) {
      const row = ensure(item.kategori);
      row.paguRab += (item.volume || 0) * (item.hargaSatuan || 0);
    }

    for (const e of entries) {
      if (e.tipe !== 'Keluar') continue;
      const row = ensure(e.kategori);
      row.realisasi += e.nominal;
      if (e.status === 'Terverifikasi') row.terverifikasi += e.nominal;
    }

    return Array.from(map.values())
      .filter((r) => r.paguRab > 0 || r.realisasi > 0)
      .sort((a, b) => Math.max(b.realisasi, b.paguRab) - Math.max(a.realisasi, a.paguRab));
  }, [entries, rabItems]);

  // Sinkronisasi lintas modul: PO belum dibayar, Estimasi Payroll, Sewa Alat
  const recordedRefs = useMemo(
    () => new Set(entries.map((e) => e.referensi.trim().toUpperCase())),
    [entries],
  );

  const unpaidOrders = useMemo(
    () =>
      procurementOrders.filter(
        (po) =>
          po.status !== 'Draft' &&
          !recordedRefs.has(po.nomorPo.trim().toUpperCase()),
      ),
    [procurementOrders, recordedRefs],
  );

  const unpaidPoTotal = useMemo(
    () => unpaidOrders.reduce((s, po) => s + (po.nilai || 0), 0),
    [unpaidOrders],
  );

  const payrollEst = useMemo(() => estimateMonthlyPayrollTotal(workers), [workers]);

  const rentedEquipment = useMemo(
    () => equipment.filter((eq) => eq.kepemilikan === 'Sewa' && eq.biayaHarian > 0),
    [equipment],
  );

  const dailyRentalTotal = useMemo(
    () => rentedEquipment.reduce((s, eq) => s + (eq.biayaHarian || 0), 0),
    [rentedEquipment],
  );

  const rentalDays = Math.max(1, Number(rentalDaysInput.replace(/\D/g, '')) || 25);
  const estRentalTotal = dailyRentalTotal * rentalDays;

  const terminRows = useMemo(
    () => ledgerRows.filter((r) => r.tipe === 'Masuk'),
    [ledgerRows],
  );

  const suggestRef = (tipe: 'Masuk' | 'Keluar') => {
    const prefix = tipe === 'Masuk' ? 'INV' : 'BKK';
    const year = todayIso.slice(0, 4);
    const sameType = entries.filter((e) => e.tipe === tipe);
    const nums = sameType
      .map((e) => {
        const m = e.referensi.match(/(\d+)$/);
        return m ? Number(m[1]) : 0;
      })
      .filter(Number.isFinite);
    const nextNum = (nums.length > 0 ? Math.max(...nums) : 0) + 1;
    return `${prefix}/${year}/${String(nextNum).padStart(3, '0')}`;
  };

  const openAddModal = (preset?: Partial<typeof form>) => {
    const nextTipe = preset?.tipe ?? 'Keluar';
    setEditing(null);
    setForm({
      tanggal: preset?.tanggal ?? todayIso,
      referensi: preset?.referensi ?? suggestRef(nextTipe),
      deskripsi: preset?.deskripsi ?? '',
      kategori: preset?.kategori ?? (nextTipe === 'Masuk' ? 'Termin' : 'Operasional'),
      tipe: nextTipe,
      nominal: preset?.nominal ?? '',
      status: preset?.status ?? 'Menunggu',
      pihak: preset?.pihak ?? (nextTipe === 'Masuk' ? project?.klien ?? '' : ''),
      metodePembayaran: preset?.metodePembayaran ?? 'Transfer Bank',
      rekening: preset?.rekening ?? REKENING_PRESETS[0],
      catatan: preset?.catatan ?? '',
    });
    setModalOpen(true);
  };

  const openEditModal = (row: LedgerRow) => {
    setEditing(row);
    setForm({
      tanggal: row.tanggal,
      referensi: row.referensi,
      deskripsi: row.deskripsi,
      kategori: row.kategori,
      tipe: row.tipe,
      nominal: String(row.nominal),
      status: row.status,
      pihak: row.meta.pihak ?? '',
      metodePembayaran: row.meta.metodePembayaran ?? 'Transfer Bank',
      rekening: row.meta.rekening ?? REKENING_PRESETS[0],
      catatan: row.meta.catatan ?? '',
    });
    setModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.deskripsi.trim()) return;
    const nominalVal = Number(form.nominal.replace(/\D/g, '')) || 0;
    if (nominalVal <= 0) {
      onNotify('Nominal transaksi harus lebih dari Rp 0.', 'warning');
      return;
    }

    const payload = {
      tanggal: form.tanggal || todayIso,
      referensi: form.referensi.trim() || suggestRef(form.tipe),
      deskripsi: form.deskripsi.trim(),
      kategori: form.kategori.trim() || (form.tipe === 'Masuk' ? 'Termin' : 'Operasional'),
      tipe: form.tipe,
      nominal: nominalVal,
      status: form.status,
    };

    const metaPayload: FinanceEntryMeta = {
      pihak: form.pihak.trim(),
      metodePembayaran: form.metodePembayaran,
      rekening: form.rekening.trim(),
      catatan: form.catatan.trim(),
    };

    if (editing) {
      onUpdateEntry(editing.id, payload);
      updateMetaForId(editing.id, metaPayload);
      onNotify(`Transaksi ${payload.referensi} berhasil diperbarui.`);
    } else {
      const tempId = `FIN-${Date.now()}`;
      const savedId = onAddEntry({ id: tempId, ...payload }) || tempId;
      updateMetaForId(savedId, metaPayload);
      onNotify(`Transaksi ${payload.referensi} berhasil dicatat.`);
    }
    setModalOpen(false);
  };

  const handleBulkVerify = () => {
    for (const row of pendingFiltered) {
      onUpdateEntry(row.id, { status: 'Terverifikasi' });
    }
    onNotify(`${pendingFiltered.length} transaksi berhasil diverifikasi.`);
    setVerifyBulkConfirm(false);
  };

  const handleRecordPo = (po: ProcurementOrder) => {
    openAddModal({
      tipe: 'Keluar',
      referensi: po.nomorPo,
      deskripsi: `Pembayaran ${po.nomorPo} — ${po.item} (${po.jumlah})`,
      kategori: 'Material',
      nominal: String(po.nilai),
      pihak: po.vendor,
      status: 'Menunggu',
      catatan: `Sinkron otomatis dari Procurement (${po.kategori}).`,
    });
  };

  const handleRecordPayroll = () => {
    const monthLabel = getMonthLabelID(todayIso.slice(0, 7));
    openAddModal({
      tipe: 'Keluar',
      referensi: `PAY/${todayIso.slice(0, 7).replace('-', '')}`,
      deskripsi: `Beban Gaji & Upah Tenaga Kerja Periode ${monthLabel}`,
      kategori: 'Tenaga Kerja',
      nominal: String(payrollEst.total),
      pihak: `${payrollEst.harianCount} Harian · ${payrollEst.bulananCount} Bulanan`,
      status: 'Menunggu',
      catatan: `Estimasi dari Manpower: Harian ${formatRupiah(payrollEst.harianTotal)}, Bulanan ${formatRupiah(payrollEst.bulananTotal)}.`,
    });
  };

  const handleRecordEquipmentRental = () => {
    openAddModal({
      tipe: 'Keluar',
      referensi: `SEWA/${todayIso.slice(0, 7).replace('-', '')}`,
      deskripsi: `Biaya Sewa ${rentedEquipment.length} Unit Alat (${rentalDays} hari kerja)`,
      kategori: 'Sewa Alat',
      nominal: String(estRentalTotal),
      pihak: rentedEquipment.map((eq) => eq.kode).join(', '),
      status: 'Menunggu',
      catatan: `Tarif harian gabungan ${formatRupiah(dailyRentalTotal)} × ${rentalDays} hari.`,
    });
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const ledgerSheet = XLSX.utils.json_to_sheet(
      ledgerRows.map((r, i) => ({
        No: i + 1,
        Tanggal: r.tanggal,
        Referensi: r.referensi,
        Tipe: r.tipe,
        Kategori: r.kategori,
        Deskripsi: r.deskripsi,
        Pihak: r.meta.pihak ?? '-',
        Metode: r.meta.metodePembayaran ?? '-',
        Rekening: r.meta.rekening ?? '-',
        'Kas Masuk (Rp)': r.tipe === 'Masuk' ? r.nominal : 0,
        'Kas Keluar (Rp)': r.tipe === 'Keluar' ? r.nominal : 0,
        'Saldo Berjalan (Rp)': r.runningBalance,
        Status: r.status,
        Catatan: r.meta.catatan ?? '',
      })),
    );
    XLSX.utils.book_append_sheet(wb, ledgerSheet, 'Buku Kas');

    const cashflowSheet = XLSX.utils.json_to_sheet(
      monthlyCashflow.map((m) => ({
        Bulan: m.bulan,
        'Kas Masuk (Rp)': m.masuk,
        'Kas Keluar (Rp)': m.keluar,
        'Arus Kas Bersih (Rp)': m.net,
        'Saldo Kumulatif (Rp)': m.kumulatif,
      })),
    );
    XLSX.utils.book_append_sheet(wb, cashflowSheet, 'Arus Kas Bulanan');

    const budgetSheet = XLSX.utils.json_to_sheet(
      categoryBreakdown.map((c) => ({
        Kategori: c.kategori,
        'Pagu RAB (Rp)': c.paguRab,
        'Realisasi Keluar (Rp)': c.realisasi,
        'Terverifikasi (Rp)': c.terverifikasi,
        'Sisa Pagu (Rp)': c.paguRab > 0 ? c.paguRab - c.realisasi : 0,
        'Serapan (%)': c.paguRab > 0 ? Number(((c.realisasi / c.paguRab) * 100).toFixed(2)) : 0,
      })),
    );
    XLSX.utils.book_append_sheet(wb, budgetSheet, 'Anggaran vs Realisasi');

    const terminSheet = XLSX.utils.json_to_sheet(
      terminRows.map((t, i) => ({
        No: i + 1,
        Tanggal: t.tanggal,
        'No. Invoice': t.referensi,
        Uraian: t.deskripsi,
        Klien: t.meta.pihak ?? project?.klien ?? '-',
        'Nominal (Rp)': t.nominal,
        'Porsi Kontrak (%)': contractValue > 0 ? Number(((t.nominal / contractValue) * 100).toFixed(2)) : 0,
        Status: t.status,
      })),
    );
    XLSX.utils.book_append_sheet(wb, terminSheet, 'Termin Penagihan');

    const slug = (project?.kode ?? 'PROYEK').replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `Laporan_Keuangan_${slug}_${todayIso}.xlsx`);
    onNotify('Laporan keuangan Excel (4 sheet) berhasil diunduh.');
  };

  const handleExportCsv = () => {
    const slug = (project?.kode ?? 'PROYEK').replace(/[^a-zA-Z0-9_-]/g, '_');
    exportToCsv(
      `Buku_Kas_${slug}_${todayIso}.csv`,
      ['Tanggal', 'Referensi', 'Tipe', 'Kategori', 'Deskripsi', 'Pihak', 'Metode', 'Nominal', 'Saldo Berjalan', 'Status'],
      filteredRows.map((r) => [
        r.tanggal,
        r.referensi,
        r.tipe,
        r.kategori,
        r.deskripsi,
        r.meta.pihak ?? '-',
        r.meta.metodePembayaran ?? '-',
        r.tipe === 'Masuk' ? r.nominal : -r.nominal,
        r.runningBalance,
        r.status,
      ]),
    );
    onNotify('Data buku kas CSV berhasil diunduh.');
  };

  const handleCategoryAdd = (name: string): WorkCategory | null => {
    if (onAddCategory) return onAddCategory(name);
    return name.trim() || null;
  };

  const formNominalNum = Number(form.nominal.replace(/\D/g, '')) || 0;
  const physicalPct = project?.progressFisik ?? 0;
  const billingGap = summary.billedPct - physicalPct;

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Konten layar interaktif (disembunyikan saat cetak voucher / laporan) */}
      <div className="space-y-5 print:hidden">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-2xl text-white">Keuangan Proyek (Finance)</h1>
            <p className="text-sm text-slate-400 mt-1">
              {project ? `${project.kode} · ${project.nama}` : 'Semua proyek'} — Kelola buku kas, arus kas bulanan, termin kontrak, dan sinkronisasi komitmen biaya.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#1E3552] bg-[#0A1829] text-xs font-medium text-slate-200 hover:border-amber-400/60 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Ekspor Excel
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#1E3552] bg-[#0A1829] text-xs font-medium text-slate-200 hover:border-amber-400/60 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak Laporan
            </button>
            <button
              type="button"
              onClick={() => openAddModal()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" /> Catat Transaksi
            </button>
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Plafon Nilai Kontrak</span>
              <Layers className="w-4 h-4 text-sky-400" />
            </div>
            <div className="font-mono text-xl font-bold text-white tabular-nums">
              {formatRupiah(contractValue)}
            </div>
            <div className="text-[11.5px] text-slate-400 tabular-nums">
              {rabTotal > 0 ? (
                <>RAB: <span className="text-slate-200 font-mono">{formatRupiah(rabTotal)}</span></>
              ) : (
                <>Belum ada rincian RAB proyek</>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setTab('ledger');
              setTipeFilter('Masuk');
            }}
            className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2 text-left hover:border-emerald-500/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Total Kas Masuk</span>
              <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
              {formatRupiah(summary.masukVerified)}
            </div>
            <div className="text-[11.5px] text-slate-400 tabular-nums">
              Tertagih {formatPercentID(summary.billedPct, 1)} kontrak
              {summary.masukMenunggu > 0 && (
                <span className="text-amber-400"> · +{formatCompactRupiah(summary.masukMenunggu)} pending</span>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('ledger');
              setTipeFilter('Keluar');
            }}
            className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2 text-left hover:border-rose-500/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Total Kas Keluar</span>
              <ArrowUpRight className="w-4 h-4 text-rose-400" />
            </div>
            <div className="font-mono text-xl font-bold text-rose-400 tabular-nums">
              {formatRupiah(summary.keluarVerified)}
            </div>
            <div className="text-[11.5px] text-slate-400 tabular-nums">
              Serapan {formatPercentID(summary.serapanPct, 1)} pagu
              {summary.keluarMenunggu > 0 && (
                <span className="text-amber-400"> · +{formatCompactRupiah(summary.keluarMenunggu)} pending</span>
              )}
            </div>
          </button>

          <div className="kas-card rounded-xl p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Saldo Kas Bersih</span>
              <Wallet className={`w-4 h-4 ${summary.saldoVerified >= 0 ? 'text-amber-400' : 'text-rose-400'}`} />
            </div>
            <div
              className={`font-mono text-xl font-bold tabular-nums ${
                summary.saldoVerified >= 0 ? 'text-amber-400' : 'text-rose-400'
              }`}
            >
              {formatRupiah(summary.saldoVerified)}
            </div>
            <div className="text-[11.5px] text-slate-400 tabular-nums">
              Proyeksi total: <span className="text-slate-200 font-mono">{formatRupiah(summary.saldoProyeksi)}</span>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
            {[
              { id: 'ledger', label: `Buku Kas (${entries.length})`, icon: BookOpen },
              { id: 'cashflow', label: 'Arus Kas & Anggaran', icon: BarChart3 },
              { id: 'termin', label: `Termin & Tagihan (${terminRows.length})`, icon: HandCoins },
              {
                id: 'sync',
                label: `Komitmen Biaya${unpaidOrders.length > 0 ? ` (${unpaidOrders.length})` : ''}`,
                icon: CheckCheck,
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as FinanceTab)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {tab === 'ledger' && pendingFiltered.length > 0 && (
            <button
              type="button"
              onClick={() => setVerifyBulkConfirm(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Verifikasi Semua ({pendingFiltered.length})
            </button>
          )}
        </div>

        {/* TAB 1: BUKU KAS */}
        {tab === 'ledger' && (
          <div className="space-y-4">
            {/* Filter Bar */}
            <div className="kas-card rounded-xl p-3 flex flex-col lg:flex-row lg:items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari referensi, deskripsi, pihak, atau catatan..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={tipeFilter}
                  onChange={(e) => setTipeFilter(e.target.value as 'ALL' | 'Masuk' | 'Keluar')}
                  className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                >
                  <option value="ALL">Semua Tipe</option>
                  <option value="Masuk">Kas Masuk</option>
                  <option value="Keluar">Kas Keluar</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | FinanceEntry['status'])}
                  className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Terverifikasi">Terverifikasi</option>
                  <option value="Menunggu">Menunggu</option>
                </select>
                <select
                  value={kategoriFilter}
                  onChange={(e) => setKategoriFilter(e.target.value)}
                  className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A] max-w-[160px]"
                >
                  <option value="ALL">Semua Kategori</option>
                  {allCategoryOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                {monthOptions.length > 0 && (
                  <select
                    value={monthFilter}
                    onChange={(e) => setMonthFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                  >
                    <option value="ALL">Semua Bulan</option>
                    {monthOptions.map((m) => (
                      <option key={m} value={m}>
                        {getMonthLabelID(m)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Table */}
            <div className="kas-card rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[980px] text-[12.5px]">
                  <thead>
                    <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">Referensi</th>
                      <th className="py-3 px-4">Uraian &amp; Pihak</th>
                      <th className="py-3 px-4">Tipe</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                      <th className="py-3 px-4 text-right">Saldo Berjalan</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-4 text-right w-28">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152842]">
                    {filteredRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 px-4 text-center text-slate-400">
                          <div className="flex flex-col items-center gap-2">
                            <BookOpen className="w-8 h-8 text-slate-600" />
                            <p className="text-sm font-medium text-slate-300">
                              {entries.length === 0
                                ? 'Belum ada transaksi keuangan pada proyek ini.'
                                : 'Tidak ada transaksi yang cocok dengan filter.'}
                            </p>
                            {entries.length === 0 && (
                              <button
                                type="button"
                                onClick={() => openAddModal()}
                                className="mt-1 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" /> Catat Transaksi Pertama
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row) => (
                        <tr key={row.id} className="hover:bg-[#102038] transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                            {formatShortDateID(row.tanggal)}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-amber-400 whitespace-nowrap">
                            {row.referensi}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-white leading-snug">{row.deskripsi}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>{row.kategori}</span>
                              {row.meta.pihak && <span>· {row.meta.pihak}</span>}
                              {row.meta.metodePembayaran && <span>· {row.meta.metodePembayaran}</span>}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold text-xs ${
                                row.tipe === 'Masuk' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {row.tipe === 'Masuk' ? (
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              )}
                              {row.tipe}
                            </span>
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              row.tipe === 'Masuk' ? 'text-emerald-400' : 'text-rose-300'
                            }`}
                          >
                            {row.tipe === 'Masuk' ? '+' : '−'} {formatRupiah(row.nominal)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                              row.runningBalance >= 0 ? 'text-slate-200' : 'text-rose-400'
                            }`}
                          >
                            {formatRupiah(row.runningBalance)}
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                onToggleVerify(row.id);
                                onNotify(`Status ${row.referensi} diperbarui.`);
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium border cursor-pointer transition-colors ${
                                row.status === 'Terverifikasi'
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25'
                                  : 'bg-[#081322] border-[#243E61] text-amber-400 hover:border-amber-400'
                              }`}
                            >
                              {row.status === 'Terverifikasi' ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Clock3 className="w-3 h-3" />
                              )}
                              {row.status}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setVoucherTarget(row)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-sky-400 hover:bg-sky-500/10 cursor-pointer"
                              title="Cetak Bukti Kas / Kwitansi"
                              aria-label={`Kwitansi ${row.referensi}`}
                            >
                              <Receipt className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                              aria-label={`Edit ${row.referensi}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(row)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                              aria-label={`Hapus ${row.referensi}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ARUS KAS & ANGGARAN */}
        {tab === 'cashflow' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
              <div className="kas-card rounded-xl p-5 xl:col-span-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="font-display font-semibold text-base text-white">
                      Grafik Arus Kas Bulanan
                    </h2>
                    <p className="text-xs text-slate-400">
                      Perbandingan Kas Masuk, Kas Keluar, dan Saldo Kumulatif proyek.
                    </p>
                  </div>
                  <div className="text-xs font-mono text-amber-400 tabular-nums">
                    {monthlyCashflow.length} periode tercatat
                  </div>
                </div>
                {monthlyCashflow.length === 0 ? (
                  <div className="h-[280px] flex items-center justify-center text-sm text-slate-400">
                    Belum ada transaksi untuk membentuk grafik arus kas.
                  </div>
                ) : (
                  <div className="h-[280px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={monthlyCashflow} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#182B45" />
                        <XAxis dataKey="bulan" tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={{ stroke: '#1E3552' }} />
                        <YAxis
                          tickFormatter={(v) => formatCompactRupiah(Number(v) || 0)}
                          tick={{ fill: '#94A3B8', fontSize: 11 }}
                          axisLine={{ stroke: '#1E3552' }}
                          width={58}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#091526',
                            borderColor: '#233A59',
                            borderRadius: 10,
                            fontSize: 12,
                            color: '#F8FAFC',
                          }}
                          formatter={(value, name) => [
                            formatRupiah(Number(value) || 0),
                            String(name ?? ''),
                          ]}
                        />
                        <Legend wrapperStyle={{ fontSize: 12, color: '#CBD5E1' }} />
                        <Bar dataKey="masuk" name="Kas Masuk" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={36} />
                        <Bar dataKey="keluar" name="Kas Keluar" fill="#F43F5E" radius={[4, 4, 0, 0]} maxBarSize={36} />
                        <Line
                          type="monotone"
                          dataKey="kumulatif"
                          name="Saldo Kumulatif"
                          stroke="#F59E0B"
                          strokeWidth={2.5}
                          dot={{ r: 3.5, fill: '#F59E0B' }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Ringkasan Likuiditas & Komitmen */}
              <div className="kas-card rounded-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    Proyeksi Likuiditas Proyek
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Posisi kas bersih dibandingkan beban komitmen lintas modul.
                  </p>
                  <div className="mt-4 space-y-3 text-[12.5px]">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#152842]">
                      <span className="text-slate-300">Saldo Kas Terverifikasi</span>
                      <span className={`font-mono font-bold tabular-nums ${summary.saldoVerified >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {formatRupiah(summary.saldoVerified)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#152842]">
                      <span className="text-slate-400">PO Belum Dibayar ({unpaidOrders.length})</span>
                      <span className="font-mono text-rose-300 tabular-nums">− {formatRupiah(unpaidPoTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#152842]">
                      <span className="text-slate-400">Est. Payroll Bulanan ({workers.length})</span>
                      <span className="font-mono text-rose-300 tabular-nums">− {formatRupiah(payrollEst.total)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#152842]">
                      <span className="text-slate-400">Est. Sewa Alat (25 hari)</span>
                      <span className="font-mono text-rose-300 tabular-nums">− {formatRupiah(dailyRentalTotal * 25)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-semibold text-white">Sisa Kas Setelah Komitmen</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          summary.saldoVerified - unpaidPoTotal - payrollEst.total - dailyRentalTotal * 25 >= 0
                            ? 'text-amber-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {formatRupiah(
                          summary.saldoVerified - unpaidPoTotal - payrollEst.total - dailyRentalTotal * 25,
                        )}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('sync')}
                  className="w-full h-9 rounded-lg border border-[#243E61] bg-[#081322] text-xs font-medium text-amber-400 hover:border-amber-400 cursor-pointer transition-colors"
                >
                  Buka Sinkronisasi Komitmen Biaya
                </button>
              </div>
            </div>

            {/* Realisasi Biaya vs Pagu RAB */}
            <div className="kas-card rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1B2F4A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    Realisasi Biaya vs Pagu RAB per Kategori
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Pantau serapan anggaran per divisi pekerjaan secara langsung.
                  </p>
                </div>
                <div className="text-xs text-slate-400 font-mono tabular-nums">
                  Total Serapan: <span className="text-white font-semibold">{formatPercentID(summary.serapanPct, 1)}</span>
                </div>
              </div>
              <div className="p-5 space-y-4">
                {categoryBreakdown.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-6">
                    Belum ada data RAB maupun realisasi pengeluaran.
                  </p>
                ) : (
                  categoryBreakdown.map((c) => {
                    const pct = c.paguRab > 0 ? (c.realisasi / c.paguRab) * 100 : 100;
                    const over = c.paguRab > 0 && c.realisasi > c.paguRab;
                    const warn = c.paguRab > 0 && pct >= 85 && !over;
                    return (
                      <div key={c.kategori} className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                          <span className="font-medium text-white">{c.kategori}</span>
                          <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                            <span className={over ? 'text-rose-400 font-semibold' : 'text-slate-200'}>
                              {formatRupiah(c.realisasi)}
                            </span>
                            <span className="text-slate-500">
                              / {c.paguRab > 0 ? formatRupiah(c.paguRab) : 'Non-RAB'}
                            </span>
                            {c.paguRab > 0 && (
                              <span
                                className={`font-semibold w-14 text-right ${
                                  over ? 'text-rose-400' : warn ? 'text-amber-400' : 'text-emerald-400'
                                }`}
                              >
                                {formatPercentID(pct, 1)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="h-2 rounded-full bg-[#081322] border border-[#1B2F4A] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              over ? 'bg-rose-500' : warn ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: TERMIN & PENAGIHAN */}
        {tab === 'termin' && (
          <div className="space-y-4">
            <div className="kas-card rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    Kontrol Termin &amp; Penagihan Kontrak
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Bandingkan realisasi penagihan klien terhadap progres fisik lapangan ({formatPercentID(physicalPct, 1)}).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openAddModal({
                      tipe: 'Masuk',
                      kategori: 'Termin',
                      deskripsi: `Pembayaran Termin ${terminRows.length + 1}`,
                      pihak: project?.klien ?? '',
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  <Plus className="w-4 h-4" /> Buat Termin Baru
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[#152842]">
                <div>
                  <div className="text-xs text-slate-400">Sudah Tertagih (Total)</div>
                  <div className="font-mono text-lg font-bold text-emerald-400 tabular-nums mt-1">
                    {formatRupiah(summary.masukTotal)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                    {formatPercentID(summary.billedPct, 1)} dari nilai kontrak
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Sisa Plafon Belum Ditagih</div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums mt-1">
                    {formatRupiah(summary.sisaKontrakBelumDitagih)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                    {formatPercentID(Math.max(0, 100 - summary.billedPct), 1)} tersisa
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Status Penagihan vs Fisik</div>
                  <div
                    className={`font-display text-lg font-bold mt-1 ${
                      billingGap >= -5 ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {billingGap > 5
                      ? 'Over-billed'
                      : billingGap < -5
                      ? 'Potensi Tagih Termin'
                      : 'Seimbang'}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                    Selisih: {billingGap >= 0 ? '+' : ''}
                    {formatPercentID(billingGap, 1)}
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Progres Penagihan Kontrak</span>
                  <span className="font-mono tabular-nums text-emerald-400">{formatPercentID(summary.billedPct, 1)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-[#081322] border border-[#1B2F4A] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, summary.billedPct))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                  <span>Progres Fisik Lapangan</span>
                  <span className="font-mono tabular-nums text-amber-400">{formatPercentID(physicalPct, 1)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-[#081322] border border-[#1B2F4A] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, physicalPct))}%` }}
                  />
                </div>
              </div>

              {/* Preset Termin Cepat */}
              {contractValue > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#152842]">
                  <span className="text-xs text-slate-400 mr-1">Template Cepat:</span>
                  {[
                    { label: 'DP 20%', pct: 20, desc: 'Pembayaran Uang Muka (DP 20%)' },
                    { label: 'Termin 25%', pct: 25, desc: `Pembayaran Termin ${terminRows.length + 1} (25%)` },
                    { label: 'Termin 30%', pct: 30, desc: `Pembayaran Termin ${terminRows.length + 1} (30%)` },
                    { label: 'Retensi 5%', pct: 5, desc: 'Pembayaran Retensi Pemeliharaan (5%)' },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        openAddModal({
                          tipe: 'Masuk',
                          kategori: 'Termin',
                          deskripsi: preset.desc,
                          nominal: String(Math.round((contractValue * preset.pct) / 100)),
                          pihak: project?.klien ?? '',
                        })
                      }
                      className="px-2.5 py-1.5 rounded-md border border-[#243E61] bg-[#081322] text-xs font-medium text-slate-200 hover:border-amber-400 hover:text-amber-300 cursor-pointer whitespace-nowrap"
                    >
                      {preset.label} ({formatCompactRupiah((contractValue * preset.pct) / 100)})
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="kas-card rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[760px] text-[12.5px]">
                  <thead>
                    <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">No. Invoice</th>
                      <th className="py-3 px-4">Uraian Termin</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                      <th className="py-3 px-4 text-right">Porsi</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-4 text-right w-24">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152842]">
                    {terminRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-400">
                          Belum ada tagihan atau penerimaan termin tercatat.
                        </td>
                      </tr>
                    ) : (
                      terminRows.map((row) => (
                        <tr key={row.id} className="hover:bg-[#102038] transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                            {formatShortDateID(row.tanggal)}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-amber-400 whitespace-nowrap">
                            {row.referensi}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-white">{row.deskripsi}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {row.meta.pihak || project?.klien || 'Pemberi Kerja'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                            {formatRupiah(row.nominal)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                            {contractValue > 0 ? formatPercentID((row.nominal / contractValue) * 100, 1) : '-'}
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                onToggleVerify(row.id);
                                onNotify(`Status ${row.referensi} diperbarui.`);
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium border cursor-pointer ${
                                row.status === 'Terverifikasi'
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                  : 'bg-[#081322] border-[#243E61] text-amber-400'
                              }`}
                            >
                              {row.status}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setVoucherTarget(row)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-sky-400 cursor-pointer"
                              title="Cetak Kwitansi"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: SINKRONISASI KOMITMEN BIAYA */}
        {tab === 'sync' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Kartu Payroll */}
              <div className="kas-card rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-amber-400">
                      <Users className="w-4 h-4" />
                      <span className="text-xs font-semibold uppercase tracking-wide">Tenaga Kerja &amp; Payroll</span>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">{workers.length} personel</span>
                  </div>
                  <div className="font-mono text-2xl font-bold text-white tabular-nums">
                    {formatRupiah(payrollEst.total)}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#152842] text-xs">
                    <div>
                      <div className="text-slate-400">Harian ({payrollEst.harianCount})</div>
                      <div className="font-mono text-slate-200 tabular-nums mt-0.5">
                        {formatRupiah(payrollEst.harianTotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Bulanan ({payrollEst.bulananCount})</div>
                      <div className="font-mono text-slate-200 tabular-nums mt-0.5">
                        {formatRupiah(payrollEst.bulananTotal)}
                      </div>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={payrollEst.total <= 0}
                  onClick={handleRecordPayroll}
                  className="w-full h-9 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] disabled:opacity-40 cursor-pointer"
                >
                  Catat Beban Gaji ke Buku Kas
                </button>
              </div>

              {/* Kartu Sewa Alat */}
              <div className="kas-card rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sky-400">
                      <Truck className="w-4 h-4" />
                      <span className="text-xs font-semibold uppercase tracking-wide">Sewa Equipment</span>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">{rentedEquipment.length} unit sewa</span>
                  </div>
                  <div className="font-mono text-2xl font-bold text-white tabular-nums">
                    {formatRupiah(estRentalTotal)}
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#152842] text-xs">
                    <span className="text-slate-400">
                      Tarif gabungan: <span className="font-mono text-slate-200">{formatRupiah(dailyRentalTotal)}/hari</span>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={rentalDaysInput}
                        onChange={(e) => setRentalDaysInput(e.target.value)}
                        className="w-14 h-7 px-2 rounded bg-[#081322] border border-[#1E3552] text-xs font-mono text-white text-center"
                      />
                      <span className="text-slate-400">hari</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={estRentalTotal <= 0}
                  onClick={handleRecordEquipmentRental}
                  className="w-full h-9 rounded-lg border border-sky-500/40 bg-sky-500/15 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 cursor-pointer"
                >
                  Catat Biaya Sewa Alat ke Buku Kas
                </button>
              </div>
            </div>

            {/* Tabel PO Belum Dibayar */}
            <div className="kas-card rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1B2F4A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    Tagihan Purchase Order (PO) Belum Tercatat
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    PO non-draft yang nomor referensinya belum masuk ke Buku Kas proyek.
                  </p>
                </div>
                <div className="font-mono text-sm font-bold text-amber-400 tabular-nums">
                  {formatRupiah(unpaidPoTotal)}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[740px] text-[12.5px]">
                  <thead>
                    <tr className="bg-[#081424] border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                      <th className="py-3 px-4">No. PO</th>
                      <th className="py-3 px-4">Item &amp; Vendor</th>
                      <th className="py-3 px-4">Status PO</th>
                      <th className="py-3 px-4 text-right">Nilai PO</th>
                      <th className="py-3 px-4 text-right w-40">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152842]">
                    {unpaidOrders.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-400">
                          Semua PO aktif sudah tercatat di Buku Kas.
                        </td>
                      </tr>
                    ) : (
                      unpaidOrders.map((po) => (
                        <tr key={po.id} className="hover:bg-[#102038] transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-amber-400 whitespace-nowrap">
                            {po.nomorPo}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-white">{po.item}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {po.vendor} · {po.jumlah}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                            {po.status}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-white tabular-nums whitespace-nowrap">
                            {formatRupiah(po.nilai)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleRecordPo(po)}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-amber-500/40 bg-amber-500/10 text-xs font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                            >
                              Catat Pengeluaran
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* FORMAL PRINT REPORT (hanya tampil saat window.print() tanpa voucher modal) */}
      {!voucherTarget && (
        <div className="hidden print:block text-slate-900 bg-white space-y-5 text-[11px]">
          <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold tracking-tight">CV KURNIA AGUNG SENTOSA</h1>
              <p className="text-xs text-slate-600">Laporan Buku Kas &amp; Keuangan Proyek</p>
              <p className="text-xs font-medium mt-1">
                {project ? `${project.kode} — ${project.nama}` : 'Semua Proyek'}
              </p>
              {project?.klien && <p className="text-[11px] text-slate-600">Klien: {project.klien}</p>}
            </div>
            <div className="text-right text-[11px] text-slate-600">
              <div>Tanggal Cetak: {formatLongDateID(todayIso)}</div>
              <div>Total Transaksi: {filteredRows.length}</div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3 border border-slate-300 p-3 rounded">
            <div>
              <div className="text-[10px] text-slate-500">Nilai Kontrak</div>
              <div className="font-mono font-bold text-xs">{formatRupiah(contractValue)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Kas Masuk (Verif.)</div>
              <div className="font-mono font-bold text-xs">{formatRupiah(summary.masukVerified)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Kas Keluar (Verif.)</div>
              <div className="font-mono font-bold text-xs">{formatRupiah(summary.keluarVerified)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Saldo Kas Bersih</div>
              <div className="font-mono font-bold text-xs">{formatRupiah(summary.saldoVerified)}</div>
            </div>
          </div>

          <table className="w-full border-collapse text-[10.5px]">
            <thead>
              <tr className="border-y border-slate-800 bg-slate-100">
                <th className="py-1.5 px-2 text-left">Tanggal</th>
                <th className="py-1.5 px-2 text-left">Referensi</th>
                <th className="py-1.5 px-2 text-left">Uraian / Kategori</th>
                <th className="py-1.5 px-2 text-right">Masuk</th>
                <th className="py-1.5 px-2 text-right">Keluar</th>
                <th className="py-1.5 px-2 text-right">Saldo</th>
                <th className="py-1.5 px-2 text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => (
                <tr key={r.id} className="border-b border-slate-300">
                  <td className="py-1.5 px-2 font-mono whitespace-nowrap">{formatShortDateID(r.tanggal)}</td>
                  <td className="py-1.5 px-2 font-mono whitespace-nowrap">{r.referensi}</td>
                  <td className="py-1.5 px-2">
                    <div className="font-medium">{r.deskripsi}</div>
                    <div className="text-[9.5px] text-slate-600">
                      {r.kategori}
                      {r.meta.pihak ? ` · ${r.meta.pihak}` : ''}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono whitespace-nowrap">
                    {r.tipe === 'Masuk' ? formatRupiah(r.nominal) : '-'}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono whitespace-nowrap">
                    {r.tipe === 'Keluar' ? formatRupiah(r.nominal) : '-'}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono whitespace-nowrap">
                    {formatRupiah(r.runningBalance)}
                  </td>
                  <td className="py-1.5 px-2 text-center whitespace-nowrap">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="grid grid-cols-3 gap-6 pt-10 text-center text-[11px]">
            <div>
              <div>Dibuat Oleh,</div>
              <div className="h-16" />
              <div className="border-t border-slate-700 pt-1 font-semibold">Admin Keuangan</div>
            </div>
            <div>
              <div>Diperiksa Oleh,</div>
              <div className="h-16" />
              <div className="border-t border-slate-700 pt-1 font-semibold">Project Manager</div>
            </div>
            <div>
              <div>Disetujui Oleh,</div>
              <div className="h-16" />
              <div className="border-t border-slate-700 pt-1 font-semibold">Direktur</div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH / EDIT TRANSAKSI */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Transaksi Keuangan' : 'Catat Transaksi Keuangan'}
        subtitle={project ? `Proyek: ${project.nama}` : undefined}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Segmented Tipe Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#081322] border border-[#1E3552]">
            {(['Keluar', 'Masuk'] as const).map((t) => {
              const active = form.tipe === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      tipe: t,
                      referensi: editing ? prev.referensi : suggestRef(t),
                      kategori:
                        t === 'Masuk' && prev.kategori === 'Operasional'
                          ? 'Termin'
                          : t === 'Keluar' && prev.kategori === 'Termin'
                          ? 'Operasional'
                          : prev.kategori,
                    }))
                  }
                  className={`h-9 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? t === 'Masuk'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t === 'Masuk' ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                  {t === 'Masuk' ? 'Kas Masuk (Termin)' : 'Kas Keluar (Biaya)'}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Tanggal</label>
              <input
                type="date"
                required
                value={form.tanggal}
                onChange={(e) => setForm({ ...form, tanggal: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">No. Referensi / Bukti</label>
              <input
                type="text"
                value={form.referensi}
                onChange={(e) => setForm({ ...form, referensi: e.target.value })}
                placeholder="BKK/2026/001"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Uraian Transaksi</label>
            <input
              required
              type="text"
              value={form.deskripsi}
              onChange={(e) => setForm({ ...form, deskripsi: e.target.value })}
              placeholder="Contoh: Pembayaran semen 100 zak / Penerimaan Termin 1"
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CategorySelect
              label="Kategori"
              value={form.kategori}
              categories={allCategoryOptions}
              onChange={(next) => setForm({ ...form, kategori: next })}
              onAddCategory={handleCategoryAdd}
              allowAdd={Boolean(onAddCategory)}
            />
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Status Verifikasi</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as FinanceEntry['status'] })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="Menunggu">Menunggu</option>
                <option value="Terverifikasi">Terverifikasi</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Nominal (Rp)</label>
            <input
              required
              type="text"
              inputMode="numeric"
              value={form.nominal}
              onChange={(e) => setForm({ ...form, nominal: e.target.value.replace(/[^\d]/g, '') })}
              placeholder="0"
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono font-semibold text-white focus:outline-none focus:border-[#E8831A]"
            />
            <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-amber-400">
                {formatRupiah(formNominalNum)}
              </span>
              <span className="italic truncate max-w-[320px]">
                {formNominalNum > 0 ? terbilangRupiah(formNominalNum) : ''}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#152842]">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">
                {form.tipe === 'Masuk' ? 'Diterima Dari (Klien)' : 'Dibayar Ke (Vendor / Penerima)'}
              </label>
              <input
                type="text"
                list="kas-finance-parties"
                value={form.pihak}
                onChange={(e) => setForm({ ...form, pihak: e.target.value })}
                placeholder="Nama vendor / klien / PIC"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
              <datalist id="kas-finance-parties">
                {project?.klien && <option value={project.klien} />}
                {vendors.map((v) => (
                  <option key={v.id} value={v.nama} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Metode Pembayaran</label>
              <select
                value={form.metodePembayaran}
                onChange={(e) => setForm({ ...form, metodePembayaran: e.target.value as PaymentMethod })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Rekening / Sumber Kas</label>
              <input
                type="text"
                list="kas-finance-accounts"
                value={form.rekening}
                onChange={(e) => setForm({ ...form, rekening: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
              <datalist id="kas-finance-accounts">
                {REKENING_PRESETS.map((rk) => (
                  <option key={rk} value={rk} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Catatan (Opsional)</label>
              <input
                type="text"
                value={form.catatan}
                onChange={(e) => setForm({ ...form, catatan: e.target.value })}
                placeholder="No. faktur pajak / keterangan"
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#152842]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
            >
              Simpan Transaksi
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL BUKTI KAS / KWITANSI (PRINTABLE) */}
      <Modal
        open={Boolean(voucherTarget)}
        onClose={() => setVoucherTarget(null)}
        title={voucherTarget?.tipe === 'Masuk' ? 'Bukti Kas Masuk / Kwitansi' : 'Bukti Kas Keluar (Voucher)'}
        subtitle={voucherTarget?.referensi}
        maxWidth="max-w-2xl"
      >
        {voucherTarget && (
          <div className="space-y-4">
            <div className="rounded-xl bg-white text-slate-900 p-6 border border-slate-300 print:border-slate-800 print:rounded-none space-y-5">
              <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
                <div>
                  <div className="text-lg font-bold tracking-tight">CV KURNIA AGUNG SENTOSA</div>
                  <div className="text-xs text-slate-600">
                    {project ? `${project.kode} — ${project.nama}` : 'Manajemen Keuangan Proyek'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    {voucherTarget.tipe === 'Masuk' ? 'BUKTI KAS MASUK' : 'BUKTI KAS KELUAR'}
                  </div>
                  <div className="font-mono text-xs text-slate-700 mt-0.5">{voucherTarget.referensi}</div>
                  <div className="text-[11px] text-slate-500">{formatLongDateID(voucherTarget.tanggal)}</div>
                </div>
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="grid grid-cols-3 gap-2 border-b border-slate-200 pb-2">
                  <span className="text-slate-500 text-xs">
                    {voucherTarget.tipe === 'Masuk' ? 'Sudah Terima Dari' : 'Dibayarkan Kepada'}
                  </span>
                  <span className="col-span-2 font-semibold text-slate-900">
                    {voucherTarget.meta.pihak || (voucherTarget.tipe === 'Masuk' ? project?.klien || '-' : '-')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 border-b border-slate-200 pb-2">
                  <span className="text-slate-500 text-xs">Banyaknya Uang</span>
                  <span className="col-span-2 italic font-medium text-slate-800 bg-slate-100 px-2.5 py-1 rounded">
                    # {terbilangRupiah(voucherTarget.nominal)} #
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 border-b border-slate-200 pb-2">
                  <span className="text-slate-500 text-xs">Untuk Pembayaran</span>
                  <span className="col-span-2 text-slate-900">
                    {voucherTarget.deskripsi}
                    <div className="text-xs text-slate-500 mt-0.5">
                      Kategori: {voucherTarget.kategori}
                      {voucherTarget.meta.catatan ? ` · ${voucherTarget.meta.catatan}` : ''}
                    </div>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500 text-xs">Metode / Rekening</span>
                  <span className="col-span-2 text-xs text-slate-700">
                    {voucherTarget.meta.metodePembayaran ?? 'Transfer Bank'}
                    {voucherTarget.meta.rekening ? ` — ${voucherTarget.meta.rekening}` : ''}
                    {' · '}Status: <strong>{voucherTarget.status}</strong>
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-300">
                <div className="text-xs text-slate-500">Jumlah Nominal:</div>
                <div className="font-mono text-xl font-bold text-slate-900 bg-slate-100 border border-slate-300 px-4 py-1.5 rounded">
                  {formatRupiah(voucherTarget.nominal)}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-8 text-center text-xs">
                <div>
                  <div>{voucherTarget.tipe === 'Masuk' ? 'Penyetor,' : 'Penerima,'}</div>
                  <div className="h-14" />
                  <div className="border-t border-slate-700 pt-1 text-slate-700">
                    {voucherTarget.meta.pihak || '( ........................ )'}
                  </div>
                </div>
                <div>
                  <div>Kasir / Keuangan,</div>
                  <div className="h-14" />
                  <div className="border-t border-slate-700 pt-1 font-semibold">Admin Keuangan</div>
                </div>
                <div>
                  <div>Mengetahui,</div>
                  <div className="h-14" />
                  <div className="border-t border-slate-700 pt-1 font-semibold">Direktur</div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setVoucherTarget(null)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-[#13253E] cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak {voucherTarget.tipe === 'Masuk' ? 'Kwitansi' : 'Voucher'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.referensi ? `${deleteTarget.referensi} — ${deleteTarget.deskripsi}` : ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteEntry(deleteTarget.id);
            removeMetaForId(deleteTarget.id);
            onNotify(`Transaksi "${deleteTarget.referensi}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />

      <Modal
        open={verifyBulkConfirm}
        onClose={() => setVerifyBulkConfirm(false)}
        title="Verifikasi Massal Transaksi"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="text-[13.5px] text-slate-300 leading-relaxed">
              Verifikasi{' '}
              <span className="font-semibold text-white">{pendingFiltered.length} transaksi</span>{' '}
              yang saat ini berstatus <span className="text-amber-400 font-medium">Menunggu</span>?
              <p className="text-xs text-slate-400 mt-1">
                Nominal akan langsung dihitung ke Saldo Kas Terverifikasi proyek.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setVerifyBulkConfirm(false)}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleBulkVerify}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              Verifikasi Sekarang
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
