import { FormEvent, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ClipboardList,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Truck,
  Wallet,
  Wrench,
} from 'lucide-react';
import { EquipmentItem, Project, Worker } from '../../types';
import { exportToCsv, formatNumberID, formatRupiah } from '../../utils/format';
import { formatLongDateID, formatShortDateID, getTodayIsoWib } from '../../utils/workforce';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

export type EquipmentLogType = 'Pemakaian' | 'Servis' | 'BBM' | 'Mobilisasi';

export interface EquipmentLogEntry {
  id: string;
  equipmentId: string;
  equipmentKode: string;
  equipmentNama: string;
  tipe: EquipmentLogType;
  tanggal: string; // YYYY-MM-DD
  jamOperasi: number;
  biaya: number;
  operator: string;
  lokasi: string;
  catatan: string;
  createdAt: string;
}

const LOG_STORAGE_PREFIX = 'kas_equipment_logs_v1';
const JENIS_OPTIONS: EquipmentItem['jenis'][] = ['Alat Berat', 'Alat Ringan', 'Survey', 'K3'];
const STATUS_OPTIONS: EquipmentItem['status'][] = ['Tersedia', 'Digunakan', 'Perawatan'];

function loadEquipmentLogs(storageKey: string): EquipmentLogEntry[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EquipmentLogEntry[]) : [];
  } catch {
    return [];
  }
}

export interface EquipmentViewProps {
  items: EquipmentItem[];
  project?: Project;
  workers?: Worker[];
  onAddItem: (item: EquipmentItem) => void;
  onUpdateItem: (id: string, patch: Partial<EquipmentItem>) => void;
  onDeleteItem: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function EquipmentView({
  items,
  project,
  workers = [],
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onNotify,
}: EquipmentViewProps) {
  const todayIso = useMemo(() => getTodayIsoWib(), []);
  const logStorageKey = `${LOG_STORAGE_PREFIX}:${project?.id ?? 'default'}`;

  const [tab, setTab] = useState<'fleet' | 'logs'>('fleet');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [search, setSearch] = useState('');
  const [jenisFilter, setJenisFilter] = useState<'ALL' | EquipmentItem['jenis']>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<'ALL' | EquipmentItem['kepemilikan']>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EquipmentItem['status']>('ALL');

  const [logs, setLogs] = useState<EquipmentLogEntry[]>(() => loadEquipmentLogs(logStorageKey));
  const [logTypeFilter, setLogTypeFilter] = useState<'ALL' | EquipmentLogType>('ALL');
  const [logUnitFilter, setLogUnitFilter] = useState<string>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EquipmentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EquipmentItem | null>(null);

  // Usage / Maintenance Log Modal
  const [logTarget, setLogTarget] = useState<EquipmentItem | null>(null);
  const [logForm, setLogForm] = useState({
    tipe: 'Pemakaian' as EquipmentLogType,
    tanggal: todayIso,
    jamOperasi: '8',
    biaya: '0',
    operator: '',
    lokasi: '',
    catatan: '',
  });

  const [form, setForm] = useState({
    kode: '',
    nama: '',
    jenis: 'Alat Ringan' as EquipmentItem['jenis'],
    kepemilikan: 'Milik Sendiri' as EquipmentItem['kepemilikan'],
    status: 'Tersedia' as EquipmentItem['status'],
    lokasi: 'Gudang Peralatan',
    operator: '',
    biayaHarian: '0',
  });

  useEffect(() => {
    setLogs(loadEquipmentLogs(logStorageKey));
  }, [logStorageKey]);

  const persistLogs = (next: EquipmentLogEntry[]) => {
    setLogs(next);
    try {
      window.localStorage.setItem(logStorageKey, JSON.stringify(next));
    } catch {
      // Abaikan kegagalan localStorage
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((eq) => {
      const matchJenis = jenisFilter === 'ALL' || eq.jenis === jenisFilter;
      const matchOwner = ownerFilter === 'ALL' || eq.kepemilikan === ownerFilter;
      const matchStatus = statusFilter === 'ALL' || eq.status === statusFilter;
      const matchQ =
        !q ||
        eq.nama.toLowerCase().includes(q) ||
        eq.kode.toLowerCase().includes(q) ||
        eq.operator.toLowerCase().includes(q) ||
        eq.lokasi.toLowerCase().includes(q);
      return matchJenis && matchOwner && matchStatus && matchQ;
    });
  }, [items, jenisFilter, ownerFilter, statusFilter, search]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      const matchType = logTypeFilter === 'ALL' || l.tipe === logTypeFilter;
      const matchUnit = logUnitFilter === 'ALL' || l.equipmentId === logUnitFilter;
      const matchQ =
        !q ||
        l.equipmentNama.toLowerCase().includes(q) ||
        l.equipmentKode.toLowerCase().includes(q) ||
        l.operator.toLowerCase().includes(q) ||
        l.catatan.toLowerCase().includes(q);
      return matchType && matchUnit && matchQ;
    });
  }, [logs, logTypeFilter, logUnitFilter, search]);

  const kpi = useMemo(() => {
    const milik = items.filter((e) => e.kepemilikan === 'Milik Sendiri').length;
    const sewa = items.filter((e) => e.kepemilikan === 'Sewa').length;
    const digunakan = items.filter((e) => e.status === 'Digunakan').length;
    const tersedia = items.filter((e) => e.status === 'Tersedia').length;
    const perawatan = items.filter((e) => e.status === 'Perawatan').length;
    const biayaSewaHarianAktif = items
      .filter((e) => e.kepemilikan === 'Sewa' && e.status !== 'Perawatan')
      .reduce((s, e) => s + (Number(e.biayaHarian) || 0), 0);
    const totalJamLog = logs.reduce((s, l) => s + (Number(l.jamOperasi) || 0), 0);
    const totalBiayaLog = logs.reduce((s, l) => s + (Number(l.biaya) || 0), 0);
    return { milik, sewa, digunakan, tersedia, perawatan, biayaSewaHarianAktif, totalJamLog, totalBiayaLog };
  }, [items, logs]);

  const suggestCode = () => {
    const nums = items
      .map((e) => {
        const match = e.kode.match(/(\d+)$/);
        return match ? Number(match[1]) : 0;
      })
      .filter(Number.isFinite);
    const max = nums.length > 0 ? Math.max(...nums) : 0;
    return `AL-${String(max + 1).padStart(2, '0')}`;
  };

  const openAdd = () => {
    setEditing(null);
    setForm({
      kode: suggestCode(),
      nama: '',
      jenis: 'Alat Ringan',
      kepemilikan: 'Milik Sendiri',
      status: 'Tersedia',
      lokasi: project?.lokasi || 'Gudang Peralatan',
      operator: '',
      biayaHarian: '0',
    });
    setModalOpen(true);
  };

  const openEdit = (eq: EquipmentItem) => {
    setEditing(eq);
    setForm({
      kode: eq.kode,
      nama: eq.nama,
      jenis: eq.jenis,
      kepemilikan: eq.kepemilikan,
      status: eq.status,
      lokasi: eq.lokasi,
      operator: eq.operator === '-' ? '' : eq.operator,
      biayaHarian: String(eq.biayaHarian),
    });
    setModalOpen(true);
  };

  const openLogModal = (eq: EquipmentItem, defaultType: EquipmentLogType = 'Pemakaian') => {
    setLogTarget(eq);
    setLogForm({
      tipe: defaultType,
      tanggal: todayIso,
      jamOperasi: defaultType === 'Pemakaian' ? '8' : '0',
      biaya: '0',
      operator: eq.operator === '-' ? '' : eq.operator,
      lokasi: eq.lokasi,
      catatan: '',
    });
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.nama.trim()) return;
    const payload = {
      kode: form.kode.trim() || suggestCode(),
      nama: form.nama.trim(),
      jenis: form.jenis,
      kepemilikan: form.kepemilikan,
      status: form.status,
      lokasi: form.lokasi.trim() || '-',
      operator: form.operator.trim() || '-',
      biayaHarian: Number(form.biayaHarian.replace(/\D/g, '')) || 0,
    };
    if (editing) {
      onUpdateItem(editing.id, payload);
      onNotify(`Data alat "${payload.nama}" diperbarui.`);
    } else {
      onAddItem({ id: `EQP-${Date.now()}`, ...payload });
      onNotify(`Alat "${payload.nama}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  const handleSaveLog = (e: FormEvent) => {
    e.preventDefault();
    if (!logTarget) return;
    const entry: EquipmentLogEntry = {
      id: `ELOG-${Date.now()}`,
      equipmentId: logTarget.id,
      equipmentKode: logTarget.kode,
      equipmentNama: logTarget.nama,
      tipe: logForm.tipe,
      tanggal: logForm.tanggal || todayIso,
      jamOperasi: Math.max(0, Number(logForm.jamOperasi.replace(',', '.')) || 0),
      biaya: Number(logForm.biaya.replace(/\D/g, '')) || 0,
      operator: logForm.operator.trim() || logTarget.operator || '-',
      lokasi: logForm.lokasi.trim() || logTarget.lokasi || '-',
      catatan: logForm.catatan.trim(),
      createdAt: new Date().toISOString(),
    };
    persistLogs([entry, ...logs]);

    // Sinkronkan status/lokasi/operator alat bila relevan
    const patch: Partial<EquipmentItem> = {};
    if (logForm.tipe === 'Servis' && logTarget.status !== 'Perawatan') patch.status = 'Perawatan';
    if (logForm.tipe === 'Pemakaian' && logTarget.status !== 'Digunakan') patch.status = 'Digunakan';
    if (logForm.lokasi.trim() && logForm.lokasi.trim() !== logTarget.lokasi) patch.lokasi = logForm.lokasi.trim();
    if (logForm.operator.trim() && logForm.operator.trim() !== logTarget.operator) patch.operator = logForm.operator.trim();
    if (Object.keys(patch).length > 0) {
      onUpdateItem(logTarget.id, patch);
    }

    onNotify(`Log ${entry.tipe} untuk "${logTarget.nama}" tersimpan.`);
    setLogTarget(null);
  };

  const handleDeleteLog = (id: string) => {
    persistLogs(logs.filter((l) => l.id !== id));
    onNotify('Log peralatan dihapus.', 'warning');
  };

  const getStatusTextClass = (status: EquipmentItem['status']) => {
    if (status === 'Tersedia') return 'text-emerald-400';
    if (status === 'Digunakan') return 'text-amber-400';
    return 'text-rose-400';
  };

  const handleExportCsv = () => {
    const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');
    if (tab === 'fleet') {
      exportToCsv(
        `Equipment-${label}.csv`,
        ['Kode', 'Nama Alat', 'Jenis', 'Kepemilikan', 'Status', 'Lokasi', 'Operator / PIC', 'Biaya Harian'],
        filtered.map((eq) => [
          eq.kode,
          eq.nama,
          eq.jenis,
          eq.kepemilikan,
          eq.status,
          eq.lokasi,
          eq.operator,
          eq.biayaHarian,
        ]),
      );
      onNotify('Daftar armada equipment CSV berhasil diunduh.');
    } else {
      exportToCsv(
        `Log-Equipment-${label}.csv`,
        ['Tanggal', 'Tipe', 'Kode', 'Alat', 'Jam Operasi', 'Biaya', 'Operator', 'Lokasi', 'Catatan'],
        filteredLogs.map((l) => [
          l.tanggal,
          l.tipe,
          l.equipmentKode,
          l.equipmentNama,
          l.jamOperasi,
          l.biaya,
          l.operator,
          l.lokasi,
          l.catatan,
        ]),
      );
      onNotify('Riwayat log equipment CSV berhasil diunduh.');
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');

    const fleetHeaders = ['No', 'Kode', 'Nama Alat', 'Jenis', 'Kepemilikan', 'Status', 'Lokasi', 'Operator / PIC', 'Biaya / Hari'];
    const fleetRows = items.map((eq, idx) => [
      idx + 1,
      eq.kode,
      eq.nama,
      eq.jenis,
      eq.kepemilikan,
      eq.status,
      eq.lokasi,
      eq.operator,
      eq.biayaHarian,
    ]);
    const wsFleet = XLSX.utils.aoa_to_sheet([
      ['DAFTAR ARMADA & PERALATAN — CV KURNIA AGUNG SENTOSA'],
      [`Proyek: ${project?.nama ?? '-'}`],
      [`Tanggal: ${formatLongDateID(todayIso)}`],
      [],
      fleetHeaders,
      ...fleetRows,
    ]);
    wsFleet['!cols'] = [
      { wch: 5 },
      { wch: 10 },
      { wch: 28 },
      { wch: 14 },
      { wch: 15 },
      { wch: 12 },
      { wch: 20 },
      { wch: 18 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsFleet, 'Armada Alat');

    const logHeaders = ['Tanggal', 'Tipe', 'Kode', 'Nama Alat', 'Jam Operasi', 'Biaya (Rp)', 'Operator', 'Lokasi', 'Catatan'];
    const logRows = logs.map((l) => [
      l.tanggal,
      l.tipe,
      l.equipmentKode,
      l.equipmentNama,
      l.jamOperasi,
      l.biaya,
      l.operator,
      l.lokasi,
      l.catatan,
    ]);
    const wsLog = XLSX.utils.aoa_to_sheet([
      [`RIWAYAT PEMAKAIAN, BBM & SERVIS — ${project?.nama ?? '-'}`],
      [],
      logHeaders,
      ...logRows,
    ]);
    wsLog['!cols'] = [
      { wch: 12 },
      { wch: 12 },
      { wch: 10 },
      { wch: 24 },
      { wch: 12 },
      { wch: 14 },
      { wch: 16 },
      { wch: 18 },
      { wch: 26 },
    ];
    XLSX.utils.book_append_sheet(wb, wsLog, 'Log Pemakaian & Servis');

    XLSX.writeFile(wb, `Equipment-Armada-${label}-${todayIso}.xlsx`);
    onNotify('Laporan Excel Equipment & Log Servis diunduh.');
  };

  return (
    <div className="space-y-5 kas-fade-in">
      {/* Print Header */}
      <div className="hidden print:block text-black border-b-2 border-black pb-3 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-base font-bold uppercase">CV Kurnia Agung Sentosa</div>
            <div className="text-sm font-semibold mt-0.5">
              {tab === 'fleet' ? 'DAFTAR INVENTARIS & STATUS PERALATAN PROYEK' : 'RIWAYAT PEMAKAIAN, BBM & SERVIS EQUIPMENT'}
            </div>
            <div className="text-xs mt-0.5">
              Proyek: {project?.nama ?? '-'} {project?.lokasi ? `(${project.lokasi})` : ''}
            </div>
          </div>
          <div className="text-right text-xs">
            <div>Tanggal: {formatLongDateID(todayIso)}</div>
            <div>Total Unit: {items.length} alat</div>
          </div>
        </div>
      </div>

      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">Equipment &amp; Armada Alat</h1>
          <p className="text-sm text-slate-400 mt-1">
            Pantau unit alat berat/ringan{project ? ` di ${project.nama}` : ''}, biaya sewa harian, operator, serta riwayat jam operasi dan perawatan.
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
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-amber-400/60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" /> Cetak
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Tambah Alat
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 print:hidden">
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Unit Alat</span>
            <Truck className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1.5">{items.length}</div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpi.milik} milik sendiri · {kpi.sewa} sewa
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Status Operasional</span>
            <ClipboardList className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums mt-1.5">
            {kpi.digunakan} <span className="text-sm font-normal text-slate-400">Aktif</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpi.tersedia} tersedia · {kpi.perawatan} perawatan
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Biaya Sewa / Hari</span>
            <Wallet className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-mono text-xl font-bold text-amber-400 tabular-nums mt-1.5">
            {formatRupiah(kpi.biayaSewaHarianAktif)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Est. 25 hr: {formatRupiah(kpi.biayaSewaHarianAktif * 25)}
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Log Operasi &amp; Servis</span>
            <Wrench className="w-4 h-4 text-rose-400" />
          </div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1.5">
            {formatNumberID(kpi.totalJamLog, 1)} <span className="text-sm font-normal text-slate-400">jam</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Biaya BBM/Servis: {formatRupiah(kpi.totalBiayaLog)}
          </div>
        </div>
      </div>

      {/* Mode Switch & Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setTab('fleet')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'fleet' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Truck className="w-3.5 h-3.5" /> Armada Alat ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('logs')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'logs' ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" /> Log &amp; Servis ({logs.length})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode, alat, operator..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'fleet' ? (
            <>
              <select
                value={jenisFilter}
                onChange={(e) => setJenisFilter(e.target.value as 'ALL' | EquipmentItem['jenis'])}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Jenis</option>
                {JENIS_OPTIONS.map((j) => (
                  <option key={j} value={j} className="bg-[#081526]">{j}</option>
                ))}
              </select>
              <select
                value={ownerFilter}
                onChange={(e) => setOwnerFilter(e.target.value as 'ALL' | EquipmentItem['kepemilikan'])}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Kepemilikan</option>
                <option value="Milik Sendiri" className="bg-[#081526]">Milik Sendiri</option>
                <option value="Sewa" className="bg-[#081526]">Sewa</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EquipmentItem['status'])}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Status</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s} className="bg-[#081526]">{s}</option>
                ))}
              </select>
              <div className="inline-flex items-center p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                    viewMode === 'cards' ? 'bg-[#162C4A] text-white font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Kartu
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                    viewMode === 'table' ? 'bg-[#162C4A] text-white font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <List className="w-3.5 h-3.5" /> Tabel
                </button>
              </div>
            </>
          ) : (
            <>
              <select
                value={logUnitFilter}
                onChange={(e) => setLogUnitFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A] max-w-[200px]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Alat</option>
                {items.map((eq) => (
                  <option key={eq.id} value={eq.id} className="bg-[#081526]">{eq.kode} · {eq.nama}</option>
                ))}
              </select>
              <select
                value={logTypeFilter}
                onChange={(e) => setLogTypeFilter(e.target.value as 'ALL' | EquipmentLogType)}
                className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
              >
                <option value="ALL" className="bg-[#081526]">Semua Aktivitas</option>
                <option value="Pemakaian" className="bg-[#081526]">Pemakaian</option>
                <option value="Servis" className="bg-[#081526]">Perawatan / Servis</option>
                <option value="BBM" className="bg-[#081526]">BBM / Operasional</option>
                <option value="Mobilisasi" className="bg-[#081526]">Mobilisasi</option>
              </select>
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      {tab === 'fleet' ? (
        filtered.length === 0 ? (
          <div className="kas-card rounded-xl p-10 text-center">
            <Truck className="w-8 h-8 text-slate-500 mx-auto mb-2.5" />
            <div className="text-sm font-medium text-slate-200">Tidak ada peralatan yang sesuai filter.</div>
            <button
              type="button"
              onClick={openAdd}
              className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah Alat
            </button>
          </div>
        ) : viewMode === 'cards' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 print:grid-cols-2">
            {filtered.map((eq) => {
              const unitLogs = logs.filter((l) => l.equipmentId === eq.id);
              const unitHours = unitLogs.reduce((s, l) => s + (Number(l.jamOperasi) || 0), 0);
              return (
                <div key={eq.id} className="kas-card rounded-xl p-5 flex flex-col justify-between gap-4 print:border print:border-black print:bg-white print:text-black">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-amber-400 print:text-black">{eq.kode}</span>
                      <div className="flex items-center gap-1">
                        <span className={eq.kepemilikan === 'Sewa' ? 'text-amber-300 font-medium mr-1' : 'text-sky-300 font-medium mr-1'}>
                          {eq.kepemilikan}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEdit(eq)}
                          className="p-1 rounded text-slate-400 hover:text-amber-400 cursor-pointer print:hidden"
                          aria-label={`Edit ${eq.nama}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(eq)}
                          className="p-1 rounded text-slate-400 hover:text-rose-400 cursor-pointer print:hidden"
                          aria-label={`Hapus ${eq.nama}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <h3 className="font-display font-semibold text-[15px] text-white print:text-black">{eq.nama}</h3>
                    <div className="text-xs text-slate-400 print:text-slate-700">
                      {eq.jenis} · Lokasi: {eq.lokasi}
                    </div>
                    <div className="text-xs text-slate-300 print:text-black flex items-center justify-between gap-2">
                      <span>Operator: {eq.operator}</span>
                      {unitHours > 0 && (
                        <span className="font-mono text-[11px] text-sky-300 tabular-nums">
                          {formatNumberID(unitHours, 1)} jam
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#152842] space-y-2.5 print:border-slate-400">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-mono text-xs text-slate-300 tabular-nums print:text-black">
                        {eq.biayaHarian > 0 ? `${formatRupiah(eq.biayaHarian)} / hari` : 'Tanpa biaya sewa'}
                      </div>
                      <select
                        value={eq.status}
                        onChange={(e) => {
                          const next = e.target.value as EquipmentItem['status'];
                          onUpdateItem(eq.id, { status: next });
                          onNotify(`Status ${eq.nama} diubah ke ${next}.`);
                        }}
                        className={`h-8 rounded-md bg-[#081322] border border-[#1E3552] px-2.5 text-xs font-medium focus:outline-none focus:border-[#E8831A] print:hidden ${getStatusTextClass(eq.status)}`}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s} className="bg-[#081526] text-white">{s}</option>
                        ))}
                      </select>
                      <span className="hidden print:inline text-xs font-semibold">{eq.status}</span>
                    </div>

                    <div className="flex items-center gap-2 print:hidden">
                      <button
                        type="button"
                        onClick={() => openLogModal(eq, 'Pemakaian')}
                        className="flex-1 inline-flex items-center justify-center gap-1 h-8 rounded-md border border-[#243E61] bg-[#081322] text-[11.5px] font-medium text-slate-200 hover:border-amber-400/60 hover:text-amber-300 cursor-pointer"
                      >
                        <ClipboardList className="w-3.5 h-3.5" /> Catat Pakai
                      </button>
                      <button
                        type="button"
                        onClick={() => openLogModal(eq, 'Servis')}
                        className="flex-1 inline-flex items-center justify-center gap-1 h-8 rounded-md border border-[#243E61] bg-[#081322] text-[11.5px] font-medium text-slate-200 hover:border-rose-400/60 hover:text-rose-300 cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" /> Servis / BBM
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="kas-card rounded-xl overflow-hidden print:border print:border-black print:bg-white">
            <div className="overflow-x-auto max-h-[560px] print:max-h-none">
              <table className="w-full text-left border-collapse min-w-[900px] text-[12.5px] print:text-[10px] print:min-w-0 print:text-black">
                <thead className="sticky top-0 bg-[#081424] z-10 print:bg-slate-200">
                  <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400 print:border-black print:text-black">
                    <th className="py-3 px-4 w-24">Kode</th>
                    <th className="py-3 px-4">Nama Alat &amp; Jenis</th>
                    <th className="py-3 px-4">Kepemilikan</th>
                    <th className="py-3 px-4">Lokasi &amp; Operator</th>
                    <th className="py-3 px-4 text-right">Biaya / Hari</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right w-36 print:hidden">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152842] print:divide-slate-300">
                  {filtered.map((eq) => (
                    <tr key={eq.id} className="hover:bg-[#102038] transition-colors">
                      <td className="py-2.5 px-4 font-mono text-amber-400 text-xs whitespace-nowrap print:text-black">{eq.kode}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-white print:text-black">{eq.nama}</div>
                        <div className="text-[11px] text-slate-400 print:text-slate-700">{eq.jenis}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={eq.kepemilikan === 'Sewa' ? 'text-amber-300' : 'text-sky-300'}>
                          {eq.kepemilikan}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-300 print:text-black">
                        <div>{eq.lokasi}</div>
                        <div className="text-[11px] text-slate-400 print:text-slate-700">PIC: {eq.operator}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap print:text-black">
                        {eq.biayaHarian > 0 ? formatRupiah(eq.biayaHarian) : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <select
                          value={eq.status}
                          onChange={(e) => {
                            const next = e.target.value as EquipmentItem['status'];
                            onUpdateItem(eq.id, { status: next });
                            onNotify(`Status ${eq.nama} diubah ke ${next}.`);
                          }}
                          className={`h-8 rounded-md bg-[#081322] border border-[#1E3552] px-2 text-xs font-medium print:hidden ${getStatusTextClass(eq.status)}`}
                        >
                          {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s} className="bg-[#081526] text-white">{s}</option>
                          ))}
                        </select>
                        <span className="hidden print:inline font-semibold">{eq.status}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap print:hidden">
                        <button
                          type="button"
                          onClick={() => openLogModal(eq, 'Pemakaian')}
                          className="p-1.5 rounded-md text-sky-400 hover:bg-sky-500/15 cursor-pointer"
                          title="Catat Log Pemakaian / Servis"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(eq)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                          aria-label={`Edit ${eq.nama}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(eq)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          aria-label={`Hapus ${eq.nama}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        <div className="kas-card rounded-xl overflow-hidden print:border print:border-black print:bg-white">
          <div className="overflow-x-auto max-h-[580px] print:max-h-none">
            <table className="w-full text-left border-collapse min-w-[900px] text-[12px] print:text-[10px] print:min-w-0 print:text-black">
              <thead className="sticky top-0 bg-[#081424] z-10 print:bg-slate-200">
                <tr className="border-b border-[#1B2F4A] text-[11px] font-medium text-slate-400 print:border-black print:text-black">
                  <th className="py-3 px-4 w-28">Tanggal</th>
                  <th className="py-3 px-3 w-24">Aktivitas</th>
                  <th className="py-3 px-4">Unit Alat</th>
                  <th className="py-3 px-3 text-right">Jam Operasi</th>
                  <th className="py-3 px-3 text-right">Biaya (Rp)</th>
                  <th className="py-3 px-4">Operator &amp; Lokasi</th>
                  <th className="py-3 px-4">Catatan</th>
                  <th className="py-3 px-3 text-right w-14 print:hidden">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152842] print:divide-slate-300">
                {filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#102038] transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-300 whitespace-nowrap print:text-black">
                      {formatShortDateID(l.tanggal)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          l.tipe === 'Pemakaian'
                            ? 'text-emerald-400'
                            : l.tipe === 'Servis'
                              ? 'text-rose-400'
                              : l.tipe === 'BBM'
                                ? 'text-amber-400'
                                : 'text-sky-400'
                        } print:text-black`}
                      >
                        {l.tipe}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-white print:text-black">{l.equipmentNama}</div>
                      <div className="text-[10.5px] font-mono text-amber-400/90 print:text-slate-700">{l.equipmentKode}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-300 whitespace-nowrap print:text-black">
                      {l.jamOperasi > 0 ? `${formatNumberID(l.jamOperasi, 1)} j` : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap print:text-black">
                      {l.biaya > 0 ? formatRupiah(l.biaya) : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 print:text-black">
                      <div>{l.operator}</div>
                      <div className="text-[11px] text-slate-400 print:text-slate-700">{l.lokasi}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-400 max-w-[220px] truncate print:text-black" title={l.catatan}>
                      {l.catatan || '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right print:hidden">
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(l.id)}
                        className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        aria-label="Hapus log"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400 text-xs">
                      Belum ada riwayat pemakaian, BBM, atau servis alat. Gunakan tombol Catat Pakai / Servis pada tab Armada Alat.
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
          <div className="font-semibold border-t border-black inline-block pt-1 pr-8">Koordinator Peralatan</div>
        </div>
        <div className="text-right">
          <div>Mengetahui,</div>
          <div className="h-14" />
          <div className="font-semibold border-t border-black inline-block pt-1 pl-8">Manajer Proyek</div>
        </div>
      </div>

      {/* Add / Edit Equipment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Data Peralatan' : 'Tambah Peralatan Baru'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Kode Alat</label>
              <input
                type="text"
                value={form.kode}
                onChange={(e) => setForm({ ...form, kode: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-amber-300 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Jenis Peralatan</label>
              <select
                value={form.jenis}
                onChange={(e) => setForm({ ...form, jenis: e.target.value as EquipmentItem['jenis'] })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              >
                {JENIS_OPTIONS.map((j) => (
                  <option key={j} value={j} className="bg-[#081526]">{j}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Nama Alat / Spesifikasi</label>
            <input
              required
              type="text"
              placeholder="Contoh: Excavator PC-200 / Concrete Mixer 500L"
              value={form.nama}
              onChange={(e) => setForm({ ...form, nama: e.target.value })}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Kepemilikan</label>
              <div className="grid grid-cols-2 p-1 rounded-lg bg-[#081322] border border-[#1E3552] h-10">
                {(['Milik Sendiri', 'Sewa'] as const).map((kp) => (
                  <button
                    key={kp}
                    type="button"
                    onClick={() => setForm({ ...form, kepemilikan: kp })}
                    className={`rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      form.kepemilikan === kp ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {kp}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Status Unit</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as EquipmentItem['status'] })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s} className="bg-[#081526]">{s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Operator / PIC</label>
              <input
                type="text"
                list="kas-equipment-operators"
                placeholder="Pilih atau ketik nama PIC..."
                value={form.operator}
                onChange={(e) => setForm({ ...form, operator: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
              <datalist id="kas-equipment-operators">
                {workers.map((w) => (
                  <option key={w.id} value={w.nama}>{w.jabatan}</option>
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">
                {form.kepemilikan === 'Sewa' ? 'Tarif Sewa / Hari (Rp)' : 'Biaya Operasional / Hari (Rp)'}
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={form.biayaHarian}
                onChange={(e) => setForm({ ...form, biayaHarian: e.target.value.replace(/[^\d]/g, '') })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                Est. 25 hr: {formatRupiah((Number(form.biayaHarian) || 0) * 25)}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Lokasi Penempatan</label>
            <input
              type="text"
              value={form.lokasi}
              onChange={(e) => setForm({ ...form, lokasi: e.target.value })}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
            />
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
              Simpan Alat
            </button>
          </div>
        </form>
      </Modal>

      {/* Equipment Log Modal */}
      <Modal
        open={Boolean(logTarget)}
        onClose={() => setLogTarget(null)}
        title={logTarget ? `Log Aktivitas — ${logTarget.nama}` : 'Log Aktivitas Alat'}
        subtitle={logTarget ? `${logTarget.kode} · ${logTarget.jenis} · Status: ${logTarget.status}` : undefined}
        maxWidth="max-w-lg"
      >
        {logTarget && (
          <form onSubmit={handleSaveLog} className="space-y-4">
            <div className="grid grid-cols-4 p-1 rounded-lg bg-[#081322] border border-[#1E3552]">
              {(['Pemakaian', 'Servis', 'BBM', 'Mobilisasi'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setLogForm({ ...logForm, tipe: tp })}
                  className={`py-1.5 rounded-md text-[11.5px] font-medium cursor-pointer transition-colors ${
                    logForm.tipe === tp ? 'bg-[#E8831A] text-[#110C04] font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tp}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Tanggal</label>
                <input
                  type="date"
                  required
                  value={logForm.tanggal}
                  onChange={(e) => setLogForm({ ...logForm, tanggal: e.target.value })}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#081322] border border-[#1E3552] text-xs font-mono text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Jam Operasi</label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={logForm.jamOperasi}
                  onChange={(e) => setLogForm({ ...logForm, jamOperasi: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Biaya (Rp)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={logForm.biaya}
                  onChange={(e) => setLogForm({ ...logForm, biaya: e.target.value.replace(/[^\d]/g, '') })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Operator / Teknisi</label>
                <input
                  type="text"
                  list="kas-equipment-operators"
                  value={logForm.operator}
                  onChange={(e) => setLogForm({ ...logForm, operator: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">Lokasi</label>
                <input
                  type="text"
                  value={logForm.lokasi}
                  onChange={(e) => setLogForm({ ...logForm, lokasi: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white focus:outline-none focus:border-[#E8831A]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Catatan Pekerjaan / Perawatan</label>
              <input
                type="text"
                placeholder="Contoh: Ganti oli mesin, isi solar 50L, galian fondasi..."
                value={logForm.catatan}
                onChange={(e) => setLogForm({ ...logForm, catatan: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#1B2F4A]">
              <button
                type="button"
                onClick={() => setLogTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-[#13253E] cursor-pointer"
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
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nama ?? ''}
        description="Unit peralatan akan dihapus dari daftar armada proyek ini."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteItem(deleteTarget.id);
            onNotify(`Alat "${deleteTarget.nama}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
