import { FormEvent, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  HardHat,
  LayoutGrid,
  List,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { AttendanceState, Project, WageType, WorkCategory, Worker } from '../../types';
import { exportToCsv, formatNumberID, formatRupiah } from '../../utils/format';
import {
  DEFAULT_MONTHLY_DAYS,
  formatPhoneDisplay,
  getAttendanceTextClass,
  getDivisiOptions,
  getInitials,
  getWorkerMonthlyWage,
  getWorkerWageType,
  JABATAN_PRESETS,
} from '../../utils/workforce';
import { CategorySelect } from '../CategorySelect';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

export interface WorkerCrudProps {
  workers: Worker[];
  categories: WorkCategory[];
  onAddCategory: (name: string) => WorkCategory | null;
  project?: Project;
  onAddWorker: (w: Worker) => void;
  onUpdateWorker: (id: string, patch: Partial<Worker>) => void;
  onDeleteWorker: (id: string) => void;
  onNotify: (title: string, type?: 'success' | 'info' | 'warning') => void;
}

export function useWorkerCrud({
  workers,
  categories,
  onAddCategory,
  onAddWorker,
  onUpdateWorker,
  onDeleteWorker,
  onNotify,
}: Pick<WorkerCrudProps, 'workers' | 'categories' | 'onAddCategory' | 'onAddWorker' | 'onUpdateWorker' | 'onDeleteWorker' | 'onNotify'>) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Worker | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Worker | null>(null);
  const [form, setForm] = useState({
    nip: '',
    nama: '',
    jabatan: 'Tukang Batu',
    divisi: 'Struktur' as WorkCategory | 'Manajemen',
    tipeUpah: 'Harian' as WageType,
    upahHarian: '175000',
    upahBulanan: '4500000',
    telepon: '',
    statusKehadiran: 'Belum Absen' as AttendanceState,
    hariKerjaBulanIni: '0',
    lemburJam: '0',
  });

  const divisiOptions = useMemo(() => getDivisiOptions(categories), [categories]);

  const suggestNip = () => {
    const usedNums = workers
      .map((w) => {
        const match = w.nip.match(/(\d+)$/);
        return match ? Number(match[1]) : 0;
      })
      .filter((n) => Number.isFinite(n));
    const maxNum = usedNums.length > 0 ? Math.max(...usedNums) : 100;
    return `KAS-W-${maxNum + 1}`;
  };

  const openAdd = () => {
    setEditing(null);
    setForm({
      nip: suggestNip(),
      nama: '',
      jabatan: 'Tukang Batu',
      divisi: 'Struktur',
      tipeUpah: 'Harian',
      upahHarian: '175000',
      upahBulanan: '4500000',
      telepon: '',
      statusKehadiran: 'Belum Absen',
      hariKerjaBulanIni: '0',
      lemburJam: '0',
    });
    setModalOpen(true);
  };

  const openEdit = (w: Worker) => {
    setEditing(w);
    const wageType = getWorkerWageType(w);
    const monthly = wageType === 'Bulanan' ? getWorkerMonthlyWage(w) : Math.round((w.upahHarian || 0) * DEFAULT_MONTHLY_DAYS);
    setForm({
      nip: w.nip,
      nama: w.nama,
      jabatan: w.jabatan,
      divisi: w.divisi,
      tipeUpah: wageType,
      upahHarian: String(w.upahHarian || 0),
      upahBulanan: String(monthly),
      telepon: w.telepon === '-' ? '' : w.telepon,
      statusKehadiran: w.statusKehadiran,
      hariKerjaBulanIni: String(w.hariKerjaBulanIni ?? 0),
      lemburJam: String(w.lemburJam ?? 0),
    });
    setModalOpen(true);
  };

  const applyPreset = (presetLabel: string) => {
    const found = JABATAN_PRESETS.find((p) => p.label === presetLabel);
    if (!found) return;
    setForm((prev) => ({
      ...prev,
      jabatan: found.label,
      divisi: found.defaultDivisi,
      tipeUpah: found.defaultTipeUpah,
      upahHarian:
        found.defaultTipeUpah === 'Harian'
          ? String(found.defaultUpah)
          : String(Math.round(found.defaultUpah / DEFAULT_MONTHLY_DAYS)),
      upahBulanan:
        found.defaultTipeUpah === 'Bulanan'
          ? String(found.defaultUpah)
          : String(found.defaultUpah * DEFAULT_MONTHLY_DAYS),
    }));
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!form.nama.trim()) return;
    const isBulanan = form.tipeUpah === 'Bulanan';
    const rawHarian = Number(form.upahHarian.replace(/\D/g, '')) || 0;
    const rawBulanan = Number(form.upahBulanan.replace(/\D/g, '')) || 0;
    const upahHarian = isBulanan ? Math.round(rawBulanan / DEFAULT_MONTHLY_DAYS) : rawHarian;
    const upahBulanan = isBulanan ? rawBulanan : 0;
    const hariNum = Math.max(0, Number(form.hariKerjaBulanIni.replace(',', '.')) || 0);
    const lemburNum = Math.max(0, Number(form.lemburJam.replace(',', '.')) || 0);
    const payload = {
      nip: form.nip.trim() || suggestNip(),
      nama: form.nama.trim(),
      jabatan: form.jabatan.trim() || 'Pekerja',
      divisi: form.divisi,
      tipeUpah: form.tipeUpah,
      upahHarian,
      upahBulanan,
      telepon: form.telepon.trim() || '-',
      statusKehadiran: form.statusKehadiran,
      hariKerjaBulanIni: hariNum,
      lemburJam: lemburNum,
    };
    if (editing) {
      onUpdateWorker(editing.id, payload);
      onNotify(`Data personel "${payload.nama}" diperbarui.`);
    } else {
      onAddWorker({
        id: `WRK-${Date.now()}`,
        ...payload,
      });
      onNotify(`Personel "${payload.nama}" ditambahkan.`);
    }
    setModalOpen(false);
  };

  const modals = (
    <>
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Data Personel' : 'Tambah Personel Baru'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editing && (
            <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3">
              <div className="text-[11px] font-medium text-slate-400 mb-2">
                Pilih Cepat Jabatan &amp; Standar Upah
              </div>
              <div className="flex flex-wrap gap-1.5">
                {JABATAN_PRESETS.slice(0, 10).map((preset) => {
                  const active = form.jabatan === preset.label;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyPreset(preset.label)}
                      className={`px-2 py-1 rounded-md text-[11px] cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#E8831A] text-[#110C04] font-semibold'
                          : 'bg-[#0D1E33] text-slate-300 border border-[#1E3552] hover:border-amber-400/60 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">NIP / Kode Personel</label>
              <input
                type="text"
                value={form.nip}
                onChange={(e) => setForm({ ...form, nip: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-amber-300 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <CategorySelect
                label="Divisi / Bidang"
                value={form.divisi}
                categories={divisiOptions}
                onChange={(val) => setForm({ ...form, divisi: val })}
                onAddCategory={onAddCategory}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-200 mb-1.5">Nama Lengkap</label>
            <input
              required
              type="text"
              placeholder="Contoh: Budi Santoso"
              value={form.nama}
              onChange={(e) => setForm({ ...form, nama: e.target.value })}
              className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Jabatan</label>
              <input
                type="text"
                list="kas-jabatan-list"
                value={form.jabatan}
                onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              />
              <datalist id="kas-jabatan-list">
                {JABATAN_PRESETS.map((p) => (
                  <option key={p.label} value={p.label} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Skema Upah</label>
              <div className="grid grid-cols-2 p-1 rounded-lg bg-[#081322] border border-[#1E3552] h-10">
                {(['Harian', 'Bulanan'] as const).map((tp) => {
                  const active = form.tipeUpah === tp;
                  return (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => setForm({ ...form, tipeUpah: tp })}
                      className={`rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#E8831A] text-[#110C04] font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tp}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {form.tipeUpah === 'Harian' ? (
            <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3.5">
              <label className="block text-xs font-medium text-emerald-300 mb-1.5">Upah Harian (Rp / Hari)</label>
              <input
                required
                type="text"
                inputMode="numeric"
                value={form.upahHarian}
                onChange={(e) => setForm({ ...form, upahHarian: e.target.value.replace(/[^\d]/g, '') })}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1728] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-emerald-400"
              />
              <p className="text-[11px] text-slate-400 mt-1.5 tabular-nums">
                Terbaca: <strong className="text-emerald-300">{formatRupiah(Number(form.upahHarian) || 0)}</strong> / hari · Est. {DEFAULT_MONTHLY_DAYS} hr: {formatRupiah((Number(form.upahHarian) || 0) * DEFAULT_MONTHLY_DAYS)}
              </p>
            </div>
          ) : (
            <div className="rounded-lg bg-[#081322] border border-[#1B2F4A] p-3.5">
              <label className="block text-xs font-medium text-sky-300 mb-1.5">Gaji Bulanan (Rp / Bulan)</label>
              <input
                required
                type="text"
                inputMode="numeric"
                value={form.upahBulanan}
                onChange={(e) => setForm({ ...form, upahBulanan: e.target.value.replace(/[^\d]/g, '') })}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1728] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-sky-400"
              />
              <p className="text-[11px] text-slate-400 mt-1.5 tabular-nums">
                Terbaca: <strong className="text-sky-300">{formatRupiah(Number(form.upahBulanan) || 0)}</strong> / bulan · Setara {formatRupiah(Math.round((Number(form.upahBulanan) || 0) / DEFAULT_MONTHLY_DAYS))} / hari (÷ {DEFAULT_MONTHLY_DAYS} hr)
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">No. Telepon / WhatsApp</label>
              <input
                type="text"
                placeholder="0812-3456-7890"
                value={form.telepon}
                onChange={(e) => setForm({ ...form, telepon: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1.5">Status Kehadiran Hari Ini</label>
              <select
                value={form.statusKehadiran}
                onChange={(e) => setForm({ ...form, statusKehadiran: e.target.value as AttendanceState })}
                className="w-full h-10 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] text-white focus:outline-none focus:border-[#E8831A]"
              >
                <option value="Belum Absen" className="bg-[#081526]">Belum Absen</option>
                <option value="Hadir" className="bg-[#081526]">Hadir</option>
                <option value="Izin" className="bg-[#081526]">Izin</option>
                <option value="Alpha" className="bg-[#081526]">Alpha</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5 pt-1 border-t border-[#1B2F4A]">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Hari Kerja Bulan Ini (Manual)</label>
              <input
                type="number"
                min={0}
                max={31}
                step={0.5}
                value={form.hariKerjaBulanIni}
                onChange={(e) => setForm({ ...form, hariKerjaBulanIni: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
              <p className="text-[10.5px] text-slate-500 mt-1">Otomatis terisi jika memakai Log Absensi.</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Total Jam Lembur (Manual)</label>
              <input
                type="number"
                min={0}
                step={0.5}
                value={form.lemburJam}
                onChange={(e) => setForm({ ...form, lemburJam: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#081322] border border-[#1E3552] text-[13px] font-mono tabular-nums text-white focus:outline-none focus:border-[#E8831A]"
              />
              <p className="text-[10.5px] text-slate-500 mt-1">Dipakai sebagai cadangan hitung payroll.</p>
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
              Simpan Personel
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        itemName={deleteTarget?.nama ?? ''}
        description="Data personel beserta log absensi terkait akan dihapus dari daftar aktif proyek ini."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteWorker(deleteTarget.id);
            onNotify(`Personel "${deleteTarget.nama}" dihapus.`, 'warning');
          }
          setDeleteTarget(null);
        }}
      />
    </>
  );

  return { openAdd, openEdit, setDeleteTarget, modals };
}

export function ManpowerView({
  workers,
  categories,
  onAddCategory,
  project,
  onAddWorker,
  onUpdateWorker,
  onDeleteWorker,
  onNotify,
}: WorkerCrudProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AttendanceState>('ALL');
  const [wageFilter, setWageFilter] = useState<'ALL' | WageType>('ALL');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const crud = useWorkerCrud({
    workers,
    categories,
    onAddCategory,
    onAddWorker,
    onUpdateWorker,
    onDeleteWorker,
    onNotify,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workers.filter((w) => {
      const matchStatus = statusFilter === 'ALL' || w.statusKehadiran === statusFilter;
      const matchWage = wageFilter === 'ALL' || getWorkerWageType(w) === wageFilter;
      const matchQuery =
        !q ||
        w.nama.toLowerCase().includes(q) ||
        w.jabatan.toLowerCase().includes(q) ||
        w.nip.toLowerCase().includes(q) ||
        w.telepon.toLowerCase().includes(q);
      return matchStatus && matchWage && matchQuery;
    });
  }, [workers, statusFilter, wageFilter, search]);

  const harianWorkers = workers.filter((w) => getWorkerWageType(w) === 'Harian');
  const bulananWorkers = workers.filter((w) => getWorkerWageType(w) === 'Bulanan');
  const totalUpahHarian = harianWorkers.reduce((sum, w) => sum + (Number(w.upahHarian) || 0), 0);
  const totalGajiBulanan = bulananWorkers.reduce((sum, w) => sum + getWorkerMonthlyWage(w), 0);
  const activeDivisiCount = new Set(workers.map((w) => w.divisi)).size;
  const hadirHariIni = workers.filter((w) => w.statusKehadiran === 'Hadir').length;

  const divisionBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of workers) {
      map.set(w.divisi, (map.get(w.divisi) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => `${name}: ${count}`)
      .join(' · ');
  }, [workers]);

  const handleCopyPhone = (w: Worker) => {
    if (!w.telepon || w.telepon === '-') return;
    navigator.clipboard?.writeText(w.telepon).catch(() => undefined);
    setCopiedId(w.id);
    onNotify(`Nomor ${w.nama} disalin.`, 'info');
    window.setTimeout(() => setCopiedId((prev) => (prev === w.id ? null : prev)), 1800);
  };

  const handleExportCsv = () => {
    const label = (project?.kode || 'Proyek').replace(/\s+/g, '-');
    exportToCsv(
      `Manpower-${label}.csv`,
      ['NIP', 'Nama', 'Jabatan', 'Divisi', 'Skema Upah', 'Upah Harian', 'Gaji Bulanan', 'Hari Kerja Bulan Ini', 'Jam Lembur', 'Telepon', 'Status Hari Ini'],
      filtered.map((w) => {
        const tp = getWorkerWageType(w);
        return [
          w.nip,
          w.nama,
          w.jabatan,
          w.divisi,
          tp,
          tp === 'Harian' ? w.upahHarian : 0,
          tp === 'Bulanan' ? getWorkerMonthlyWage(w) : 0,
          w.hariKerjaBulanIni,
          w.lemburJam,
          w.telepon,
          w.statusKehadiran,
        ];
      }),
    );
    onNotify('Daftar Manpower CSV berhasil diunduh.');
  };

  return (
    <div className="space-y-5 kas-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl text-white">
            Manpower &amp; Tenaga Kerja
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Kelola personel{project ? ` untuk ${project.nama}` : ''}, komposisi divisi, tarif upah harian, dan kontak lapangan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-[#243E61] bg-[#0B1728] text-xs font-medium text-slate-200 hover:border-sky-400/60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> Unduh CSV
          </button>
          <button
            type="button"
            onClick={crud.openAdd}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Tambah Personel
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Personel</span>
            <Users className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1.5">
            {workers.length}
          </div>
          <div className="text-[11px] text-emerald-400 mt-1 tabular-nums">
            {hadirHariIni} hadir hari ini
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Komposisi Divisi</span>
            <HardHat className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1.5">
            {activeDivisiCount} Divisi
          </div>
          <div className="text-[11px] text-slate-400 mt-1 truncate" title={divisionBreakdown || 'Belum ada personel'}>
            {divisionBreakdown || 'Belum ada personel'}
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Upah Harian</span>
            <Wallet className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums mt-1.5">
            {formatRupiah(totalUpahHarian)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {harianWorkers.length} personel harian
          </div>
        </div>
        <div className="kas-card rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Gaji Bulanan</span>
            <Wallet className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-mono text-xl font-bold text-sky-400 tabular-nums mt-1.5">
            {formatRupiah(totalGajiBulanan)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {bulananWorkers.length} personel bulanan
          </div>
        </div>
      </div>

      {/* Filters & View Mode */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIP, jabatan..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-[13px] text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8831A]"
            />
          </div>
          <select
            value={wageFilter}
            onChange={(e) => setWageFilter(e.target.value as 'ALL' | WageType)}
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
          >
            <option value="ALL" className="bg-[#081526]">Semua Skema Upah</option>
            <option value="Harian" className="bg-[#081526]">Harian</option>
            <option value="Bulanan" className="bg-[#081526]">Bulanan</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AttendanceState)}
            className="h-9 px-3 rounded-lg bg-[#0A1829] border border-[#1E3552] text-xs text-slate-200 focus:outline-none focus:border-[#E8831A]"
          >
            <option value="ALL" className="bg-[#081526]">Semua Status</option>
            <option value="Hadir" className="bg-[#081526]">Hadir</option>
            <option value="Izin" className="bg-[#081526]">Izin</option>
            <option value="Alpha" className="bg-[#081526]">Alpha</option>
            <option value="Belum Absen" className="bg-[#081526]">Belum Absen</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#081322] border border-[#1B2F4A]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                viewMode === 'table' ? 'bg-[#162C4A] text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
              title="Tampilan Tabel"
            >
              <List className="w-3.5 h-3.5" /> Tabel
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                viewMode === 'cards' ? 'bg-[#162C4A] text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
              title="Tampilan Kartu"
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Kartu
            </button>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="kas-card rounded-xl p-10 text-center">
          <Users className="w-8 h-8 text-slate-500 mx-auto mb-2.5" />
          <div className="text-sm font-medium text-slate-200">Tidak ada personel yang sesuai filter.</div>
          <p className="text-xs text-slate-400 mt-1">Ubah kata kunci pencarian atau tambahkan personel baru.</p>
          <button
            type="button"
            onClick={crud.openAdd}
            className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg kas-gold-btn text-xs font-semibold text-[#110C04] cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Tambah Personel
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="kas-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto max-h-[560px]">
            <table className="w-full text-left border-collapse min-w-[860px] text-[12.5px]">
              <thead className="sticky top-0 bg-[#081424] z-10">
                <tr className="border-b border-[#1B2F4A] text-[11.5px] font-medium text-slate-400">
                  <th className="py-3 px-4 w-28">NIP</th>
                  <th className="py-3 px-4">Personel</th>
                  <th className="py-3 px-4">Jabatan</th>
                  <th className="py-3 px-4">Divisi</th>
                  <th className="py-3 px-4">Kontak</th>
                  <th className="py-3 px-4">Skema</th>
                  <th className="py-3 px-4 text-right">Tarif Upah / Gaji</th>
                  <th className="py-3 px-4 text-right">Hari / OT (Bln)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right w-24">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152842]">
                {filtered.map((w) => {
                  const hasPhone = w.telepon && w.telepon !== '-';
                  const wageType = getWorkerWageType(w);
                  const isBulanan = wageType === 'Bulanan';
                  return (
                    <tr key={w.id} className="hover:bg-[#102038] transition-colors">
                      <td className="py-2.5 px-4 font-mono text-amber-400 text-xs whitespace-nowrap">{w.nip}</td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-md bg-[#122640] border border-[#243E61] text-[11px] font-semibold text-amber-300 flex items-center justify-center shrink-0">
                            {getInitials(w.nama)}
                          </div>
                          <span className="font-medium text-white">{w.nama}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-300">{w.jabatan}</td>
                      <td className="py-2.5 px-4 text-slate-400">{w.divisi}</td>
                      <td className="py-2.5 px-4">
                        {hasPhone ? (
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={`tel:${w.telepon.replace(/[^\d+]/g, '')}`}
                              className="font-mono text-xs text-slate-300 hover:text-amber-300"
                            >
                              {formatPhoneDisplay(w.telepon)}
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyPhone(w)}
                              className="p-1 rounded text-slate-500 hover:text-white cursor-pointer"
                              title="Salin nomor telepon"
                              aria-label={`Salin nomor ${w.nama}`}
                            >
                              {copiedId === w.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className={`text-xs font-medium ${isBulanan ? 'text-sky-400' : 'text-emerald-400'}`}>
                          {wageType}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {isBulanan ? (
                          <div>
                            <span className="text-sky-300 font-medium">{formatRupiah(getWorkerMonthlyWage(w))}</span>
                            <span className="text-[10.5px] text-slate-400 ml-1">/ bln</span>
                          </div>
                        ) : (
                          <div>
                            <span className="text-slate-200 font-medium">{formatRupiah(w.upahHarian)}</span>
                            <span className="text-[10.5px] text-slate-400 ml-1">/ hr</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                        {formatNumberID(w.hariKerjaBulanIni, 0)} hr · {formatNumberID(w.lemburJam, 1)} j
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className={`text-xs font-medium ${getAttendanceTextClass(w.statusKehadiran)}`}>
                          {w.statusKehadiran}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => crud.openEdit(w)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                          aria-label={`Edit ${w.nama}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => crud.setDeleteTarget(w)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          aria-label={`Hapus ${w.nama}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((w) => {
            const hasPhone = w.telepon && w.telepon !== '-';
            return (
              <div key={w.id} className="kas-card rounded-xl p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-[#122640] border border-[#243E61] text-sm font-bold text-amber-300 flex items-center justify-center shrink-0">
                      {getInitials(w.nama)}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{w.nama}</div>
                      <div className="text-xs text-slate-400 truncate">
                        {w.jabatan} · {w.divisi}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-amber-400 shrink-0">{w.nip}</span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#152842] text-xs">
                  <div>
                    <div className="text-[11px] text-slate-400">
                      {getWorkerWageType(w) === 'Bulanan' ? 'Gaji / Bulan' : 'Upah / Hari'}
                    </div>
                    <div
                      className={`font-mono font-semibold tabular-nums mt-0.5 ${
                        getWorkerWageType(w) === 'Bulanan' ? 'text-sky-300' : 'text-emerald-300'
                      }`}
                    >
                      {getWorkerWageType(w) === 'Bulanan'
                        ? formatRupiah(getWorkerMonthlyWage(w))
                        : formatRupiah(w.upahHarian)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Rekap Bulan Ini</div>
                    <div className="font-mono text-slate-200 tabular-nums mt-0.5">
                      {formatNumberID(w.hariKerjaBulanIni, 0)} hr · {formatNumberID(w.lemburJam, 1)} jam OT
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#152842] text-xs">
                  <span className={`font-medium ${getAttendanceTextClass(w.statusKehadiran)}`}>
                    {w.statusKehadiran}
                  </span>
                  <div className="flex items-center gap-1">
                    {hasPhone && (
                      <a
                        href={`tel:${w.telepon.replace(/[^\d+]/g, '')}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#1E3552] bg-[#081322] text-slate-300 hover:border-amber-400/60 hover:text-amber-300"
                      >
                        <Phone className="w-3 h-3" /> Hubungi
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => crud.openEdit(w)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-amber-400 hover:bg-[#162C4A] cursor-pointer"
                      aria-label={`Edit ${w.nama}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => crud.setDeleteTarget(w)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      aria-label={`Hapus ${w.nama}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {crud.modals}
    </div>
  );
}
